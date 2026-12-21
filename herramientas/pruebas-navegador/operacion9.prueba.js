// Operación 9: Mis pendientes, Recepción del camión, Residuos, Mermas, Producción, Uniformes, Comunicados,
// Capacitaciones y Anticipos (administración) y sus tarjetas en el portal. Reloj: domingo 2026-12-20 10:00.
'use strict';
const assert=require('assert');

const ir=(p,v)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(700));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const VISTAS=[['pendientes','Mis pendientes'],['recepcion','Recepción'],['residuos','Residuos'],['mermas','Mermas'],['produccion','Producción'],
  ['uniformes','Uniformes'],['comunicados','Comunicados'],['capacitaciones','Capacitaciones'],['anticipos','Anticipos']];

module.exports=async function({abrir,prueba}){
  await prueba('las 9 pantallas abren sin errores y están en el menú',async()=>{
    const p=await abrir();
    for(const [v,t] of VISTAS){
      await ir(p,v);
      const txt=await p.locator(`#${v}Root`).innerText();
      assert.ok(new RegExp(t,"i").test(txt),`${v}: ${txt.slice(0,300)}`);
      assert.ok(await p.locator(`.nav-btn[data-view="${v}"]`).count()>0,`${v} falta en el menú`);
    }
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
  await prueba('mis pendientes: se agrega, sale en La semana y se marca hecho',async()=>{
    const p=await abrir();
    await ir(p,'pendientes');
    await p.fill('#tdText','Llamar al técnico del compresor');
    await p.locator('[data-td-form] button[type="submit"], [data-td-form] .btn.primary').first().click();
    await p.waitForTimeout(300);
    let s=await estado(p);
    assert.strictEqual((s.todos||[]).length,1,JSON.stringify(s.todos));
    assert.strictEqual(s.todos[0].date,'2026-12-20');
    await ir(p,'semana');
    assert.ok(/Llamar al técnico del compresor/.test(await p.locator('#semanaRoot').innerText()),'no sale en La semana');
    await ir(p,'pendientes');
    await p.locator(`[data-td-done="own:${s.todos[0].id}"]`).click();
    await p.waitForTimeout(300);
    s=await estado(p);
    assert.ok(s.todos[0].doneAt,'no quedó hecho');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('recepción del camión: sello distinto arma el reclamo con folio',async()=>{
    const p=await abrir();
    await ir(p,'recepcion');
    await p.click('[data-rc-new]');
    await p.waitForTimeout(300);
    const set=async(k,v)=>{await p.fill(`[data-k="${k}"]`,v);await p.locator(`[data-k="${k}"]`).press('Tab');await p.waitForTimeout(150)};
    await set('plate','ab-cd-12');await set('guide','778899');
    await set('seal.0.guide','1001');await set('seal.0.truck','1009');
    await set('dip.0.before','5000');await set('dip.0.after','9900');await set('dip.0.guide','5000');
    let txt=await p.locator('#recepcionRoot').innerText();
    assert.ok(/Distinto/.test(txt),txt.slice(0,800));
    await p.click('[data-rc-claim]');
    await p.waitForSelector('.op-mod textarea.op-claim');
    const claim=await p.locator('.op-mod textarea.op-claim').inputValue();
    assert.ok(/778899/.test(claim)&&/AB-CD-12/.test(claim),claim);
    await p.click('.op-mod [data-rc-sent]');
    await p.waitForTimeout(300);
    const s=await estado(p);
    const c=s.fuelClaims.find(x=>x.id==='rec-778899');
    assert.ok(c&&/^REC-2026-\d{3}$/.test(c.folio)&&c.sentAt,JSON.stringify(s.fuelClaims));
    assert.strictEqual(s.truckReceptions[0].plate,'AB-CD-12');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('anticipos: préstamo en cuotas, firma en papel y descuento del mes',async()=>{
    const p=await abrir();
    p.respuesta='';
    await ir(p,'anticipos');
    await p.click('[data-ad-new]');
    await p.waitForSelector('.op-mod');
    await p.selectOption('.op-mod [data-f="employeeId"]','e0');
    await p.selectOption('.op-mod [data-f="type"]','prestamo');
    await p.fill('.op-mod [data-f="amount"]','200.000');
    await p.fill('.op-mod [data-f="installments"]','4');
    await p.locator('.op-mod [data-f="installments"]').press('Tab');
    assert.ok(/4 cuotas de \$\s?50\.000/.test(await p.locator('.op-mod').innerText()),await p.locator('.op-mod').innerText());
    await p.click('.op-mod [data-ad-save]');
    await p.waitForTimeout(400);
    let s=await estado(p);
    assert.strictEqual(s.advances.length,1);
    assert.strictEqual(s.advances[0].amount,200000);
    assert.ok(!s.advances[0].signedAt,'un préstamo parte sin firmar');
    let txt=await p.locator('#anticiposRoot').innerText();
    assert.ok(/sin firmar/i.test(txt),txt.slice(0,900));
    await p.click('[data-ad-paper]');
    await p.waitForTimeout(300);
    s=await estado(p);
    assert.strictEqual(s.advances[0].signedVia,'papel');
    txt=await p.locator('#anticiposRoot').innerText();
    assert.ok(/Camila Rojas/.test(txt)&&/50\.000/.test(txt),txt.slice(0,1500));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('comunicados: se publica al portal, avisa al celular y muestra quién lo leyó',async()=>{
    const p=await abrir({antes:`window.__RPC={portal_item_save:a=>{(window.__SAVED=window.__SAVED||[]).push(a.p_item);return 'it-1'}};
      window.__TABLES={portal_items:[]};window.__PUSH=[];
      document.addEventListener('DOMContentLoaded',()=>setInterval(()=>{const P=window.ShiftControlPush;if(P&&!P.__fake){P.send=async(e,b)=>{window.__PUSH.push([e,b]);return {ok:true,sent:3}};P.__fake=true}},100));`});
    await ir(p,'comunicados');
    await p.fill('[data-k="nt.title"]','Simulacro de emergencia el jueves');
    await p.fill('[data-k="nt.body"]','A las 15:00, todas en la zona segura.');
    await p.selectOption('[data-k="nt.to"]','Isla');
    await p.click('[data-nt-publish]');
    await p.waitForTimeout(600);
    const saved=await p.evaluate(()=>window.__SAVED);
    assert.ok(saved&&saved[0].kind==='notice'&&saved[0].area==='ISLA'&&saved[0].ack_required===true,JSON.stringify(saved));
    const calls=await p.evaluate(()=>window.__PUSH);
    assert.ok(calls.some(([e,b])=>e==='notice'&&b.itemId==='it-1'),JSON.stringify(calls));
    const s=await estado(p);
    const n=s.notices[0];
    // Dos leyeron en el portal.
    await p.evaluate(id=>{window.__TABLES.portal_items=[{id:'it-1',ref:id,active:true,created_at:new Date().toISOString(),portal_acks:[{employee_id:'e0',employee_name:'Camila Rojas',acked_at:new Date().toISOString()},{employee_id:'e1',employee_name:'Valentina Muñoz',acked_at:new Date().toISOString()}]}]},n.id);
    await p.evaluate(()=>window.NoticesUI.syncAcks(true));
    await p.waitForTimeout(400);
    const txt=await p.locator('#comunicadosRoot').innerText();
    assert.ok(/2 de 8/.test(txt),JSON.stringify(txt.slice(200,1500)));
    assert.ok(/Recordar a las 5/.test(txt)&&/\(fuera\)/.test(txt),JSON.stringify(txt.slice(200,1500)));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('uniformes: entrega descuenta stock y la firma del portal vuelve',async()=>{
    const p=await abrir({antes:`window.__RPC={portal_item_save:a=>{(window.__SAVED=window.__SAVED||[]).push(a.p_item);return 'u-1'}};window.__TABLES={portal_items:[]};`});
    await ir(p,'uniformes');
    await p.fill('[data-k="stock.polera.M"]','5');
    await p.locator('[data-k="stock.polera.M"]').press('Tab');
    await p.waitForTimeout(200);
    await p.click('[data-un-new]');
    await p.waitForSelector('.op-mod');
    await p.selectOption('.op-mod [data-f="employeeId"]','e0');
    await p.selectOption('.op-mod [data-f="size"]','M');
    await p.fill('.op-mod [data-f="qty"]','2');
    await p.click('.op-mod [data-un-save]');
    await p.waitForTimeout(500);
    let s=await estado(p);
    assert.strictEqual(s.uniformStock.polera.M,3);
    assert.strictEqual(s.uniformDeliveries.length,1);
    const saved=await p.evaluate(()=>window.__SAVED);
    assert.ok(saved[0].kind==='uniform'&&saved[0].employee_id==='e0'&&/polera \(M\)/.test(saved[0].title),JSON.stringify(saved));
    assert.ok(/Sin firmar/i.test(await p.locator('#uniformesRoot .sx-kpis').innerText()));
    // Firmó en el portal.
    await p.evaluate(ref=>{window.__TABLES.portal_items=[{id:'u-1',ref,active:true,created_at:new Date().toISOString(),portal_acks:[{employee_id:'e0',employee_name:'Camila Rojas',acked_at:'2026-12-20T13:00:00Z'}]}]},s.uniformDeliveries[0].id);
    await p.evaluate(()=>window.UniformsUI.syncAcks(true));
    await p.waitForTimeout(300);
    s=await estado(p);
    assert.strictEqual(s.uniformDeliveries[0].signedVia,'portal');
    assert.strictEqual(s.uniformDeliveries[0].signedAt,'2026-12-20T13:00:00Z');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('sin la migración nueva: las pantallas siguen funcionando y lo dicen',async()=>{
    const p=await abrir({antes:`window.__MISSING_TABLES=['portal_items','portal_reports','portal_acks'];window.__RPC_MISSING=true;`});
    for(const v of ['comunicados','uniformes','anticipos','capacitaciones','residuos','mermas','produccion']){
      await ir(p,v);
      assert.ok((await p.locator(`#${v}Root`).innerText()).length>50,v);
    }
    await ir(p,'comunicados');
    await p.fill('[data-k="nt.title"]','Aviso sin portal');
    await p.click('[data-nt-publish]');
    await p.waitForTimeout(500);
    const s=await estado(p);
    assert.strictEqual(s.notices.length,1,'se guarda igual');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
  await prueba('capacitaciones: inducción con plantilla y capacitación que vence en Vencimientos',async()=>{
    const p=await abrir({antes:`window.__RPC={portal_item_save:a=>{(window.__SAVED=window.__SAVED||[]).push(a.p_item);return 'in-1'}};window.__TABLES={portal_items:[]};`});
    await ir(p,'capacitaciones');
    await p.click('[data-tr-new-ind]');
    await p.waitForSelector('.op-mod');
    await p.selectOption('.op-mod [data-f="employeeId"]','e8');
    await p.waitForTimeout(200);
    await p.click('.op-mod [data-tr-save-ind]');
    await p.waitForTimeout(500);
    let s=await estado(p);
    assert.strictEqual(s.inductions.length,1);
    assert.strictEqual(s.inductions[0].role,'tienda');
    assert.strictEqual(s.inductions[0].tasks.length,15);
    const first=s.inductions[0].tasks[0].id;
    await p.click(`[data-tr-task="${s.inductions[0].id}|${first}"]`);
    await p.waitForTimeout(300);
    s=await estado(p);
    assert.ok(s.inductions[0].tasks[0].done);
    await p.waitForTimeout(900);
    const saved=await p.evaluate(()=>window.__SAVED||[]);
    assert.ok(saved.some(x=>x.kind==='induction'&&x.employee_id==='e8'),JSON.stringify(saved).slice(0,400));
    // Extintores hace 11 meses y medio: vence pronto y sale en Vencimientos.
    await p.click('[data-tr-new-rec]');
    await p.waitForSelector('.op-mod');
    await p.selectOption('.op-mod [data-f="employeeId"]','e0');
    await p.selectOption('.op-mod [data-f="courseId"]','extintores');
    await p.fill('.op-mod [data-f="date"]','2026-01-10');
    await p.click('.op-mod [data-tr-save-rec]');
    await p.waitForTimeout(400);
    s=await estado(p);
    assert.strictEqual(s.trainingRecords.length,1);
    await ir(p,'expiries');
    const txt=await p.locator('#expiries').innerText();
    assert.ok(/Capacitaci/.test(txt)&&/Camila Rojas/.test(txt),txt.slice(0,1500));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('mermas: por vencer desde el portal, se botó y queda en el mes',async()=>{
    const p=await abrir({antes:`window.__TABLES={portal_reports:[{id:'r1',kind:'expiry',employee_id:'e8',employee_name:'Paula Contreras',data:{product:'Yogur frutilla',place:'Refrigerador 1',date:'2026-12-22',qty:6},created_at:'2026-12-20T12:00:00Z'}]};
      window.__RPC={portal_report_handle:a=>{window.__HANDLED=a.p_ids;return a.p_ids.length}};`});
    await ir(p,'mermas');
    await p.waitForTimeout(500);
    let s=await estado(p);
    const it=(s.expiryItems||[]).find(x=>x.reportId==='r1');
    assert.ok(it&&it.product==='Yogur frutilla'&&it.source==='portal',JSON.stringify(s.expiryItems));
    assert.deepStrictEqual(await p.evaluate(()=>window.__HANDLED),['r1']);
    await p.evaluate(()=>{window.__TABLES.portal_reports=[]});
    await p.click(`[data-sh-thrown="${it.id}"]`);
    await p.waitForTimeout(300);
    s=await estado(p);
    assert.ok(s.shrinkLog.some(x=>x.ref===it.id&&x.reason==='vencido'&&x.qty===6),JSON.stringify(s.shrinkLog));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('residuos: derrame grande desde el portal y nivel del contenedor',async()=>{
    const p=await abrir({antes:`window.__TABLES={portal_reports:[{id:'d1',kind:'spill',employee_id:'e0',employee_name:'Camila Rojas',data:{liters:25,place:'Isla 2',cause:'manguera suelta',action:'arena absorbente'},created_at:'2026-12-20T12:30:00Z'}]};
      window.__RPC={portal_report_handle:a=>a.p_ids.length};`});
    await ir(p,'residuos');
    await p.waitForTimeout(500);
    const s=await estado(p);
    const sp=JSON.stringify(s.spills||s.wasteSpills||s);
    assert.ok(/Isla 2/.test(sp)&&/25/.test(sp),sp.slice(0,500));
    const txt=await p.locator('#residuosRoot').innerText();
    assert.ok(/Isla 2/.test(txt),txt.slice(0,1200));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('producción: sugerido por tramo desde las ventas y lo que sobró pasa a Mermas',async()=>{
    const semilla=require('./semilla.js')();
    semilla.production={factor:1,logs:{},products:[{id:'hd',name:'Hot dog',code:'HD01',perDay:'',unitCost:900}]};
    const ventas=['2026-12-13','2026-12-06','2026-11-29','2026-11-22'].map(d=>({sold_on:d,pos_code:'HD01',qty:40}));
    const p=await abrir({estado:semilla,antes:`window.__TABLES={sales_history:${JSON.stringify(ventas)}};window.__RPC={portal_item_save:a=>{(window.__SAVED=window.__SAVED||[]).push(a.p_item);return 'pr-1'}};`});
    await ir(p,'produccion');
    await p.waitForTimeout(600);
    const txt=await p.locator('#produccionRoot').innerText();
    assert.ok(/se venden ~40 los domingos/.test(txt),txt.slice(0,1500));
    const sug=await p.locator('#produccionRoot td small').allInnerTexts();
    const total=sug.filter(x=>/^sug\./.test(x)).reduce((a,x)=>a+Number(x.replace(/\D/g,'')),0);
    assert.strictEqual(total,40,sug.join('|'));
    const saved=await p.evaluate(()=>window.__SAVED||[]);
    assert.ok(saved.some(x=>x.kind==='production'&&x.area==='TIENDA'&&x.ref==='plan'),JSON.stringify(saved).slice(0,300));
    await p.fill('[data-k="left.hd"]','3');
    await p.locator('[data-k="left.hd"]').press('Tab');
    await p.waitForTimeout(300);
    const s=await estado(p);
    const m=s.shrinkLog.find(x=>x.ref==='prod:2026-12-20:hd');
    assert.ok(m&&m.qty===3&&m.reason==='preparado'&&m.unitCost===900,JSON.stringify(s.shrinkLog));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};

/* ------------------------------------------------------------ portal */
const ITEMS_ISLA=`window.__ACKS=[];window.__REPORTS=[];window.__WP_RPC={
  worker_portal_items:()=>({area:'ISLA',production_today:[],items:[
    {id:'n1',kind:'notice',title:'Simulacro de emergencia el jueves',body:'A las 15:00, todas en la zona segura.',ack_required:true,active:true,created_at:'2026-12-20T12:00:00Z',author:'Admin Demo',acked_at:null},
    {id:'u1',kind:'uniform',title:'Recibiste: polera (M)',body:'Entregada por Admin Demo el dom 20-12.',ack_required:true,active:true,created_at:'2026-12-20T12:00:00Z',acked_at:null},
    {id:'a1',kind:'advance',title:'Préstamo por $200.000',body:'',ack_required:true,active:true,created_at:'2026-12-20T12:00:00Z',acked_at:null,
      data:{type:'prestamo',amount:200000,schedule:[{month:'2026-12',index:1,amount:50000},{month:'2027-01',index:2,amount:50000},{month:'2027-02',index:3,amount:50000},{month:'2027-03',index:4,amount:50000}]}},
    {id:'i1',kind:'induction',title:'Tu inducción',body:'',ack_required:true,active:true,created_at:'2026-12-20T12:00:00Z',acked_at:null,
      data:{buddy:'Valentina Muñoz',ready:true,tasks:[{phase:'d1',text:'Recorrido por la estación',done:true},{phase:'w1',text:'Uso del extintor',done:true},{phase:'m1',text:'Firma del término',done:true,sign:true}]}}
  ]}),
  worker_portal_ack:a=>{window.__ACKS.push(a.p_item_id);return {item_id:a.p_item_id,acked_at:new Date().toISOString()}},
  worker_portal_report:a=>{window.__REPORTS.push(a);return {id:'rep-'+window.__REPORTS.length}}
};
document.addEventListener('DOMContentLoaded',()=>setInterval(()=>{const P=window.ShiftControlPush;if(P&&!P.__fake9){window.__PUSH=[];P.send=async(e,b)=>{window.__PUSH.push([e,b]);return {ok:true,sent:1}};P.__fake9=true}},100));`;

module.exports.portal=true;
const base=module.exports;
module.exports=async function(t){
  await base(t);
  const {abrir,prueba}=t;
  const portal=opts=>abrir({stub:'portal',movil:true,esquema:'light',...opts});

  await prueba('portal: comunicado, uniforme, préstamo e inducción se confirman',async()=>{
    const p=await portal({antes:ITEMS_ISLA});
    await p.waitForSelector('.wp-xo',{timeout:5000});
    const home=await p.locator('#workerPortal').innerText();
    assert.ok(/Simulacro de emergencia el jueves/.test(home)&&/Recibiste: polera \(M\)/.test(home)&&/Préstamo por \$200\.000/.test(home)&&/Tu inducción/.test(home),home.slice(0,1500));
    assert.ok(/4 cuotas de \$50\.000, de diciembre a marzo/.test(home),home.slice(0,1500));
    // Comunicado: se lee y «Entendido».
    await p.click('[data-wp-op-notice="n1"]');
    await p.waitForSelector('[data-wp-op-ack="n1"]');
    await p.click('[data-wp-op-ack="n1"]');
    await p.waitForTimeout(400);
    assert.ok(/Leído el/.test(await p.locator('#workerPortal').innerText()));
    await p.click('.wp-x[data-wp-close]');
    await p.waitForTimeout(300);
    // Uniforme y préstamo.
    await p.click('[data-wp-op-ack="u1"]');await p.waitForTimeout(300);
    await p.click('[data-wp-op-ack="a1"]');await p.waitForTimeout(300);
    // Inducción terminada: firma.
    await p.click('[data-wp-op-open="induction"]');
    await p.waitForSelector('[data-wp-op-ack="i1"]');
    assert.ok(/Recorrido por la estación/.test(await p.locator('#workerPortal').innerText()));
    await p.click('[data-wp-op-ack="i1"]');await p.waitForTimeout(400);
    assert.deepStrictEqual(await p.evaluate(()=>window.__ACKS),['n1','u1','a1','i1']);
    await p.click('.wp-x[data-wp-close]');
    await p.waitForTimeout(300);
    const after=await p.locator('#workerPortal').innerText();
    assert.ok(!/Confirmo que la recibí/.test(after)&&!/Acepto el préstamo/.test(after),after.slice(0,1200));
    // Mi mes: saldo del préstamo.
    await p.click('[data-wp-tab=mine]');await p.waitForTimeout(400);
    const mine=await p.locator('#workerPortal').innerText();
    assert.ok(/Saldo por pagar/.test(mine)&&/\$200\.000/.test(mine)&&/Cuota 1 de 4/.test(mine),mine.slice(0,2000));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal: derrame grande avisa a la administración; la isla no ve «por vencer»',async()=>{
    const p=await portal({antes:ITEMS_ISLA});
    await p.waitForSelector('[data-wp-op-open="spill"]',{timeout:5000});
    assert.strictEqual(await p.locator('[data-wp-op-open="expiry"]').count(),0);
    assert.strictEqual(await p.locator('[data-wp-op-open="production"]').count(),0);
    await p.click('[data-wp-op-open="spill"]');
    await p.waitForSelector('[data-wp-op-send="spill"]');
    await p.click('[data-wp-op-send="spill"]');await p.waitForTimeout(200);
    assert.ok(/Indica dónde fue/.test(await p.locator('#workerPortal').innerText()));
    await p.fill('[data-wp-op-f="place"]','Isla 2 · surtidor 3');
    await p.fill('[data-wp-op-f="liters"]','25');
    await p.fill('[data-wp-op-f="action"]','arena absorbente');
    await p.click('[data-wp-op-send="spill"]');await p.waitForTimeout(500);
    const r=await p.evaluate(()=>window.__REPORTS);
    assert.strictEqual(r.length,1);
    assert.strictEqual(r[0].p_kind,'spill');
    assert.strictEqual(r[0].p_data.liters,'25');
    assert.ok(/^[0-9a-f-]{36}$/.test(r[0].p_request_id));
    assert.deepStrictEqual(await p.evaluate(()=>window.__PUSH),[['spill',{reportId:'rep-1'}]]);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal tienda: producción del tramo y producto por vencer',async()=>{
    const plan={byDow:{0:[{id:'hd',name:'Hot dog',tramos:[4,12,14,10]},{id:'cr',name:'Croissant',tramos:[8,6,2,0]}]},
      tramos:[{key:'06',label:'06–10',start:6,end:10},{key:'10',label:'10–14',start:10,end:14},{key:'14',label:'14–18',start:14,end:18},{key:'18',label:'18–22',start:18,end:22}]};
    const p=await portal({antes:`window.__WORKER_EMP='e8';window.__REPORTS=[];window.__WP_RPC={
      worker_portal_items:()=>({area:'TIENDA',production_today:[],items:[{id:'pl',kind:'production',title:'Producción del día',ack_required:false,active:true,created_at:'2026-12-20T09:00:00Z',data:${JSON.stringify(plan)}}]}),
      worker_portal_report:a=>{window.__REPORTS.push(a);return {id:'rep-'+window.__REPORTS.length}}};`});
    await p.waitForSelector('[data-wp-op-open="production"]',{timeout:5000});
    const home=await p.locator('#workerPortal').innerText();
    assert.ok(/Preparar a las 10:00/.test(home)&&/12 hot dog, 6 croissant/.test(home),home.slice(0,1500));
    await p.click('[data-wp-op-open="production"]');
    await p.waitForSelector('[data-wp-op-prod]');
    await p.click('[data-wp-op-q="hd|1"]');await p.click('[data-wp-op-q="hd|1"]');await p.click('[data-wp-op-q="cr|-1"]');
    await p.click('[data-wp-op-prod]');await p.waitForTimeout(500);
    let r=await p.evaluate(()=>window.__REPORTS);
    assert.strictEqual(r[0].p_kind,'production');
    assert.strictEqual(r[0].p_data.tramo,'10');
    assert.deepStrictEqual(r[0].p_data.items.map(i=>[i.id,i.qty]),[['hd',14],['cr',5]]);
    // El siguiente tramo queda para las 14:00.
    assert.ok(/Preparar a las 14:00/.test(await p.locator('#workerPortal').innerText()));
    await p.click('[data-wp-op-open="expiry"]');
    await p.waitForSelector('[data-wp-op-send="expiry"]');
    await p.fill('[data-wp-op-f="product"]','Yogur frutilla');
    await p.fill('[data-wp-op-f="qty"]','6');
    await p.click('[data-wp-op-send="expiry"]');await p.waitForTimeout(500);
    r=await p.evaluate(()=>window.__REPORTS);
    assert.strictEqual(r[1].p_kind,'expiry');
    assert.strictEqual(r[1].p_data.product,'Yogur frutilla');
    assert.strictEqual(r[1].p_data.date,'2026-12-23');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal sin la migración nueva: queda igual que antes',async()=>{
    const p=await portal({antes:`window.__WP_RPC={worker_portal_items:()=>{const e=new Error('Could not find the function public.worker_portal_items');e.code='PGRST202';throw e}};`});
    await p.waitForTimeout(800);
    assert.strictEqual(await p.locator('.wp-xo, .wp-xo-q').count(),0);
    await p.click('[data-wp-tab=mine]');await p.waitForTimeout(300);
    assert.strictEqual(await p.locator('.wp-xo-m').count(),0);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
