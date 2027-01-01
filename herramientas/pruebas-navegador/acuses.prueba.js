// Confirmación del rol del mes (Planificación) y Liquidaciones (Personas), con su botón en el portal.
// Reloj: domingo 2026-12-20. Portal falso: __TABLES.portal_items y __RPC.portal_item_save.
'use strict';
const assert=require('assert');
const path=require('path');
const marca=p=>p.evaluate(()=>{const h=document.querySelector('.brand h1');if(h)h.textContent='Estación Demo';document.querySelectorAll('.brand img,#workerPortal img').forEach(i=>i.style.visibility='hidden')});
const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:path.join(process.env.CAPTURAS,nombre)};
  if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot(o)};
const FAKE=`window.__SAVED=[];window.__PUSH=[];window.__TABLES={portal_items:[]};
window.__RPC={portal_item_save:a=>{window.__SAVED.push(a.p_item);const id='pi-'+window.__SAVED.length;const t=window.__TABLES.portal_items;const i=t.findIndex(x=>x.ref===a.p_item.ref);const row={id,ref:a.p_item.ref,active:a.p_item.active!==false,created_at:new Date().toISOString(),portal_acks:[]};if(i>=0)t[i]={...t[i],active:row.active};else t.push(row);return id}};
document.addEventListener('DOMContentLoaded',()=>setInterval(()=>{const P=window.ShiftControlPush;if(P&&!P.__fakeA){P.send=async(e,b)=>{window.__PUSH.push([e,b]);return {ok:true,sent:1}};P.__fakeA=true}},50));`;

module.exports=async function({abrir,prueba}){
  await prueba('confirmación del rol: envía el rol a cada una, marca quién confirmó y avisa si cambió',async()=>{
    const p=await abrir({antes:FAKE});
    // dos personas con turnos en diciembre; el resto sin turnos este mes
    await p.evaluate(()=>{const s=window.ShiftControlState.get();s.plans=(s.plans||[]).filter(x=>!String(x.date).startsWith('2026-12'));
      ['2026-12-21','2026-12-22'].forEach(d=>{s.plans.push({employeeId:'e0',date:d,code:'B'});s.plans.push({employeeId:'e1',date:d,code:'C'})});window.showView('planning')});
    await p.waitForTimeout(500);
    assert.ok(await p.locator('[data-act="confirmar-rol"]').count()>0,'falta en Herramientas');
    await p.evaluate(()=>window.RolConfirm.open());
    await p.waitForTimeout(600);
    let txt=await p.locator('#rolConfirmModal').innerText();
    assert.ok(/0 de 2/.test(txt)&&/2 por enviar/.test(txt)&&/diciembre 2026/.test(txt),txt);
    await p.click('[data-rcf="todas"]');
    await p.waitForTimeout(800);
    const saved=await p.evaluate(()=>window.__SAVED);
    assert.strictEqual(saved.length,2,JSON.stringify(saved));
    assert.ok(saved.every(x=>x.kind==='notice'&&x.data.tipo==='rol'&&x.ack_required),JSON.stringify(saved));
    assert.ok(/Lun 21: Mañana 07:00–15:00/.test(saved.find(x=>x.employee_id==='e0').body),saved[0].body);
    assert.strictEqual((await p.evaluate(()=>window.__PUSH)).length,2);
    txt=await p.locator('#rolConfirmModal').innerText();
    assert.ok(/Enviado, sin confirmar/.test(txt),txt);
    // Camila confirma en su portal
    await p.evaluate(()=>{const r=window.__TABLES.portal_items.find(x=>x.ref.startsWith('rol:2026-12:e0:'));r.portal_acks=[{employee_id:'e0',employee_name:'Camila Rojas',acked_at:'2026-12-20T13:10:00Z'}];window.RolConfirm.open()});
    await p.waitForTimeout(600);
    txt=await p.locator('#rolConfirmModal').innerText();
    assert.ok(/1 de 2/.test(txt)&&/Confirmó/.test(txt),txt);
    await foto(p,'acuses-rol.png','#rolConfirmModal .modal-card');
    // cambia el rol de Camila: queda «Su rol cambió» y al reenviar se archiva el anterior
    await p.evaluate(()=>{const s=window.ShiftControlState.get();s.plans.find(x=>x.employeeId==='e0'&&x.date==='2026-12-22').code='C';window.RolConfirm.open()});
    await p.waitForTimeout(600);
    txt=await p.locator('#rolConfirmModal').innerText();
    assert.ok(/Su rol cambió/.test(txt),txt);
    await p.click('[data-rcf-uno="e0"]');
    await p.waitForTimeout(800);
    const s2=await p.evaluate(()=>window.__SAVED.slice(2));
    assert.deepStrictEqual(s2.map(x=>x.active),[false,true],JSON.stringify(s2));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
  await prueba('confirmación del rol: sin portal lo dice y no envía nada',async()=>{
    const p=await abrir({antes:`window.__MISSING_TABLES=['portal_items','portal_acks'];window.__RPC_MISSING=true;`});
    await p.evaluate(()=>{window.showView('planning');window.RolConfirm.open()});
    await p.waitForTimeout(700);
    const txt=await p.locator('#rolConfirmModal').innerText();
    assert.ok(/no está disponible/.test(txt),txt);
    assert.ok(await p.locator('[data-rcf="todas"]').isDisabled());
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
  await prueba('liquidaciones: entrega, firma en papel y confirmación del portal',async()=>{
    const p=await abrir({antes:FAKE});
    await p.evaluate(()=>window.showView('liquidaciones'));
    await p.waitForTimeout(700);
    assert.ok(await p.locator('.nav-btn[data-view="liquidaciones"]').count()>0,'falta en el menú');
    let txt=await p.locator('#liquidacionesRoot').innerText();
    assert.ok(/Liquidaciones/.test(txt)&&/noviembre 2026/i.test(txt),txt.slice(0,400));
    await p.click('[data-ps-todas]');
    await p.waitForTimeout(300);
    await p.locator('[data-ps-papel="e0"]').check();
    await p.fill('[data-ps-liq="e1"]','512345');await p.locator('[data-ps-liq="e1"]').dispatchEvent('change');
    await p.waitForTimeout(300);
    let s=await p.evaluate(()=>window.ShiftControlState.get().payslips['2026-11']);
    assert.strictEqual(s.e0.firmaPapel,true);assert.strictEqual(s.e0.entregada,'2026-12-20');assert.strictEqual(s.e1.liquido,512345);
    await p.click('[data-ps-uno="e1"]');
    await p.waitForTimeout(700);
    const saved=await p.evaluate(()=>window.__SAVED);
    assert.strictEqual(saved[0].ref,'liq:2026-11:e1');assert.ok(/\$512\.345/.test(saved[0].body),saved[0].body);
    await p.evaluate(()=>{window.__TABLES.portal_items[0].portal_acks=[{employee_id:'e1',acked_at:'2026-12-20T15:00:00Z'}]});
    await p.evaluate(()=>{window.showView('today');});await p.waitForTimeout(300);
    await p.evaluate(()=>window.showView('liquidaciones'));await p.waitForTimeout(700);
    txt=await p.locator('#liquidacionesRoot').innerText();
    assert.ok(/Recibió 20-12-2026/.test(txt),txt);
    assert.ok(/2 de 12/.test(txt),txt);
    await marca(p);await foto(p,'acuses-liquidaciones.png','#liquidacionesRoot');
    assert.deepStrictEqual(p.errores,[],JSON.stringify(p.errores));
    await p.context().close();
  });
  await prueba('portal: «Vi mi rol» y «Recibí mi liquidación»',async()=>{
    const p=await abrir({stub:'portal',movil:true,esquema:'light',antes:`window.__ACKS=[];window.__WP_RPC={
      worker_portal_items:()=>({area:'ISLA',production_today:[],items:[
        {id:'r1',kind:'notice',title:'Tu rol de enero 2027',body:'Estos son tus turnos de enero 2027 (2 turnos).\\n\\nVie 01: Mañana 07:00–15:00',data:{tipo:'rol',mes:'2027-01'},ack_required:true,active:true,created_at:'2026-12-20T12:00:00Z',acked_at:null},
        {id:'l1',kind:'notice',title:'Tu liquidación de noviembre 2026',body:'Tu liquidación de sueldo de noviembre 2026 está lista.',data:{tipo:'liquidacion',mes:'2026-11'},ack_required:true,active:true,created_at:'2026-12-20T11:00:00Z',acked_at:null}]}),
      worker_portal_ack:a=>{window.__ACKS.push(a.p_item_id);return {item_id:a.p_item_id,acked_at:new Date().toISOString()}}};`});
    await p.waitForSelector('.wp-xo',{timeout:5000});
    let home=await p.locator('#workerPortal').innerText();
    assert.ok(/Tu rol de enero 2027/.test(home),home.slice(0,800));
    await p.click('[data-wp-op-notice="r1"]');
    await p.waitForSelector('[data-wp-op-ack="r1"]');
    assert.ok(/Vi mi rol/.test(await p.locator('[data-wp-op-ack="r1"]').innerText()));
    await p.click('[data-wp-op-ack="r1"]');
    await p.waitForTimeout(400);
    assert.ok(/Confirmaste tu rol el/.test(await p.locator('#workerPortal').innerText()));
    await marca(p);await foto(p,'acuses-portal-rol.png');
    await p.click('.wp-xo-prev[data-wp-op-notice="l1"]');
    await p.waitForTimeout(300);
    assert.ok(/Recibí mi liquidación/.test(await p.locator('[data-wp-op-ack="l1"]').innerText()));
    await p.click('[data-wp-op-ack="l1"]');
    await p.waitForTimeout(400);
    assert.deepStrictEqual(await p.evaluate(()=>window.__ACKS),['r1','l1']);
    assert.deepStrictEqual(p.errores,[],JSON.stringify(p.errores));
    await p.context().close();
  });
  await prueba('vista del socio: crea el link, publica el resumen y se anula',async()=>{
    const p=await abrir({antes:`window.__PUB=[];window.__MADE=[];window.__REV=[];window.__OPENED=[];window.open=u=>{window.__OPENED.push(u);return null};
      window.__TABLES={partner_links:[],partner_snapshots:[]};
      window.__RPC={partner_link_create:a=>{window.__MADE.push(a);const r={id:'pl-1',token:'TOKEN',label:a.p_label,created_at:'2026-12-20T13:00:00Z',revoked_at:null,last_seen_at:null,views:0};window.__TABLES.partner_links=[r];return {id:r.id,token:r.token,created_at:r.created_at}},
        partner_snapshot_publish:a=>{window.__PUB.push(a.p_data);window.__TABLES.partner_snapshots=[{published_at:'2026-12-20T13:01:00Z'}];return '2026-12-20T13:01:00Z'},
        partner_link_revoke:a=>{window.__REV.push(a.p_id);window.__TABLES.partner_links[0].revoked_at='2026-12-20T14:00:00Z';return true}};`});
    await p.evaluate(()=>window.showView('socio'));
    await p.waitForTimeout(900);
    assert.ok(await p.locator('.nav-btn[data-view="socio"]').count()>0,'falta en el menú');
    let txt=await p.locator('#socioRoot').innerText();
    assert.ok(/Vista del socio/.test(txt)&&/Todavía no hay links/.test(txt),txt.slice(0,600));
    assert.ok(/Así lo ve el socio/.test(txt)&&/Equipo/.test(txt),'vista previa');
    await p.fill('[data-pv-label]','Socio Demo');
    await p.click('[data-pv-create]');
    await p.waitForSelector('.pv-url-in');
    assert.strictEqual((await p.evaluate(()=>window.__MADE[0].p_label)),'Socio Demo');
    const url=await p.inputValue('.pv-url-in');
    assert.ok(/\/socio\.html\?t=TOKEN$/.test(url),url);
    const pub=await p.evaluate(()=>window.__PUB);
    assert.strictEqual(pub.length,1,'publica al crear el primer link');
    assert.ok(pub[0].team&&pub[0].team.active===12,JSON.stringify(pub[0].team));
    assert.ok(!/Camila|Valentina|Javiera/.test(JSON.stringify(pub[0])),'sin nombres');
    await p.click('[data-pv-wa="TOKEN"]');
    const wa=await p.evaluate(()=>window.__OPENED[0]);
    assert.ok(/^https:\/\/wa\.me\/\?text=/.test(wa)&&decodeURIComponent(wa).includes('socio.html?t=TOKEN'),wa);
    txt=await p.locator('#socioRoot').innerText();
    assert.ok(/Socio Demo/.test(txt)&&/Todavía no lo abre/.test(txt),txt.slice(0,900));
    await marca(p);await foto(p,'socio-admin.png','#socioRoot');
    await p.click('[data-pv-publish]');
    await p.waitForTimeout(700);
    assert.strictEqual((await p.evaluate(()=>window.__PUB.length)),2);
    await p.click('[data-pv-revoke="pl-1"]');
    await p.waitForTimeout(600);
    assert.deepStrictEqual(await p.evaluate(()=>window.__REV),['pl-1']);
    assert.ok(/Todavía no hay links/.test(await p.locator('#socioRoot').innerText()));
    assert.deepStrictEqual(p.errores,[],JSON.stringify(p.errores));
    await p.context().close();
  });
  await prueba('vista del socio: sin la migración lo dice y no ofrece links',async()=>{
    const p=await abrir({antes:`window.__MISSING_TABLES=['partner_links','partner_snapshots'];`});
    await p.evaluate(()=>window.showView('socio'));
    await p.waitForTimeout(900);
    const txt=await p.locator('#socioRoot').innerText();
    assert.ok(/todavía no están activos/.test(txt)&&!(await p.locator('[data-pv-create]').count()),txt.slice(0,600));
    assert.deepStrictEqual(p.errores,[],JSON.stringify(p.errores));
    await p.context().close();
  });
  await prueba('vista del socio: la página pública solo muestra el resumen',async()=>{
    const data={v:1,company:'Estación Demo',generatedAt:'2026-12-20T13:00:00Z',today:'2026-12-20',month:'2026-12',
      statement:{sales:5000000,fuel:3000000,purchases:3500000,people:2500000,operations:800000,taxes:null,income:8000000,gross:4500000,result:1200000,resultPct:0.15},
      prevStatement:{sales:4800000,fuel:2900000,purchases:3300000,people:2500000,operations:700000,taxes:null,income:7700000,gross:4400000,result:1200000,resultPct:0.16},
      months:[['2026-01',6.9,0.5],['2026-02',6.4,0.3],['2026-03',7.1,0.8],['2026-04',7.0,0.6],['2026-05',7.4,0.9],['2026-06',6.8,-0.2],['2026-07',7.2,0.7],['2026-08',7.5,1.0],['2026-09',7.3,0.8],['2026-10',7.6,1.1],['2026-11',7.7,1.2],['2026-12',8.0,1.2]].map(([month,i,r])=>({month,income:i*1e6,result:r*1e6,liters:null})),
      highlights:[{tone:'ok',text:'Ingresos del mes: $8.000.000, 6 % sobre el promedio de los meses anteriores ($7.191.000).'},{tone:'ok',text:'Quedaron $1.200.000 después de todos los gastos: 15 % de lo que entró.'}],
      liters:118500,team:{active:12,working:5,absent:{Licencia:1,Vacaciones:1},shiftsMonth:310,shiftsDone:200}};
    const p=await abrir({movil:true,esquema:'light',antes:`window.__RPC={partner_view:a=>a.p_token==='${'b'.repeat(64)}'?{status:'revoked'}:{status:'ok',label:'Socio',published_at:'2026-12-20T13:00:00Z',data:${JSON.stringify(data)}}};`});
    await p.route(/\/socio\.html(\?.*)?$/,async r=>{const res=await r.fetch();r.fulfill({response:res,body:(await res.text()).replace(/ integrity="sha384-[^"]+"/g,'')})});
    const base=new URL(p.url()).origin;
    await p.goto(`${base}/socio.html?t=${'c'.repeat(64)}`,{waitUntil:'networkidle'});
    await p.waitForSelector('.pv-kpi');
    let txt=await p.locator('#pv').innerText();
    assert.ok(/Estación Demo/.test(txt)&&/\$8\.000\.000/.test(txt)&&/Estado de resultados/.test(txt)&&/1 con licencia/.test(txt),txt);
    assert.ok(!(await p.locator('#pv input, #pv button, #pv select').count()),'no tiene nada para cambiar');
    await p.evaluate(()=>{document.querySelectorAll('.pv-col').forEach(()=>{})});await foto(p,'socio-publica.png');
    await p.goto(`${base}/socio.html?t=${'b'.repeat(64)}`,{waitUntil:'networkidle'});
    await p.waitForSelector('.pv-msg');
    assert.ok(/ya no está disponible/.test(await p.locator('#pv').innerText()));
    await p.goto(`${base}/socio.html?t=corto`,{waitUntil:'networkidle'});
    assert.ok(/Link incompleto/.test(await p.locator('#pv').innerText()));
    assert.deepStrictEqual(p.errores,[],JSON.stringify(p.errores));
    await p.context().close();
  });
};
