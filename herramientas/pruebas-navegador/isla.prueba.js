// Rendición de isla: la atendedora rinde desde el portal y la administración la revisa.
// Reloj del navegador: 2026-12-20 10:00 (e0 está en el turno B). Datos de demostración.
'use strict';
const assert=require('assert');
const path=require('path');

const ir=(p,v)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(700));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const marca=p=>p.evaluate(()=>{const h=document.querySelector('.brand h1');if(h)h.textContent='Estación Demo';document.querySelectorAll('.brand img,#workerPortal img').forEach(i=>i.style.visibility='hidden')});
const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:path.join(process.env.CAPTURAS,nombre)};
  if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot(o)};
// Foto mínima (PNG 1×1) para el selector de archivos.
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const archivo=n=>({name:n,mimeType:'image/png',buffer:PNG});

const PORTAL=(info)=>`window.__ISLA=[];window.__WP_RPC={
  worker_island_info:()=>(${JSON.stringify(info)}),
  worker_island_submit:a=>{window.__ISLA.push(a);return {id:'ir1',difference:-1500,created_at:new Date().toISOString(),already:false}}
};`;

const portalTests=async function({abrir,prueba}){
  const portal=opts=>abrir({stub:'portal',movil:true,esquema:'light',...opts});

  await prueba('portal: rendición de isla con Brinks, sobre, fotos y novedades',async()=>{
    const info={area:'ISLA',prefix:'c1/u-w0',recent:[{id:'o1',shift_date:'2026-12-18',shift_code:'C',rendible:800000,brinks_total:800000,envelope_total:0,difference:0,created_at:'2026-12-18T23:05:00Z'}]};
    const p=await portal({antes:PORTAL(info)});
    await p.waitForSelector('.wp-is-card',{timeout:6000});
    let txt=await p.locator('.wp-is-card').innerText();
    assert.ok(/Rendición de isla/.test(txt)&&/Turno B · hoy/.test(txt)&&/Última: turno C de vie 18-12 · Cuadra/.test(txt),txt);
    await marca(p);await foto(p,'isla-portal-tarjeta.png','.wp-is-card');
    await p.click('[data-wp-is-open]');
    await p.waitForSelector('[data-wp-sheet="isla"]');
    // El turno va arriba: el de su planificación, y se puede cambiar (turno extra).
    let head=await p.locator('.wp-is-head').innerText();
    assert.ok(/Turno B · hoy/.test(head)&&/de tu planificación/.test(head)&&/Cambiar/.test(head),head);
    assert.strictEqual(await p.locator('.wp-is-head .wp-is-shift').count(),0);
    await p.click('[data-wp-is-pick]');
    await p.click('[data-wp-is-code="C"]');
    head=await p.locator('.wp-is-head').innerText();
    assert.ok(/Turno C · hoy/.test(head)&&/turno extra · no está en tu planificación/.test(head),head);
    await foto(p,'isla-portal-turno.png','[data-wp-sheet="isla"]');
    await p.click('[data-wp-is-code="B"]');
    await p.click('[data-wp-is-pick]');
    assert.strictEqual(await p.locator('.wp-is-head .wp-is-shift').count(),0);
    assert.ok(/de tu planificación/.test(await p.locator('.wp-is-head').innerText()));
    // Rendible con foto.
    await p.fill('[data-wp-is-f="rendible"]','1044100');
    assert.strictEqual(await p.inputValue('[data-wp-is-f="rendible"]'),'1.044.100');
    await p.setInputFiles('[data-wp-is-photo="rendible"]',archivo('papel.png'));
    await p.waitForSelector('.wp-is-rend .wp-is-cam.ok',{timeout:4000});
    // Tres depósitos Brinks, uno con foto.
    for(const [v,m] of [['884120','300000'],['884163','300000'],['884201','400000']]){
      await p.click('[data-wp-is-addb]');
      await p.locator('[data-wp-is-bf="voucher"]').last().fill(v);
      await p.locator('[data-wp-is-bf="amount"]').last().fill(m);
    }
    const firstCam=await p.locator('[data-wp-is-b] [data-wp-is-photo]').first().getAttribute('data-wp-is-photo');
    await p.setInputFiles(`[data-wp-is-photo="${firstCam}"]`,archivo('brinks.png'));
    await p.waitForSelector('[data-wp-is-b] .wp-is-cam.ok',{timeout:4000});
    // Sobre: 1×20.000 + 2×10.000 + 2×1.000 + 4×100 + 4×50 = 42.600.
    await p.fill('[data-wp-is-f="envNumber"]','0418');
    for(const [d,q] of [['20000','1'],['10000','2'],['1000','2'],['100','4'],['50','4']])await p.fill(`[data-wp-is-env="${d}"]`,q);
    assert.strictEqual(await p.locator('[data-wp-is-t="brinks"]').innerText(),'$1.000.000');
    assert.strictEqual(await p.locator('[data-wp-is-t="envelope"]').innerText(),'$42.600');
    assert.strictEqual(await p.locator('[data-wp-is-t="diff"]').innerText(),'Faltan $1.500');
    assert.ok(/warn/.test(await p.getAttribute('[data-wp-is-bar]','class')));
    await marca(p);
    await foto(p,'isla-portal-rendir.png','[data-wp-sheet="isla"]');
    const up=await p.evaluate(()=>window.__uploads);
    assert.strictEqual(up.length,2);assert.ok(up.every(u=>u.bucket==='island-cash'&&u.path.startsWith('c1/u-w0/2026-12-20/')&&u.type==='image/jpeg'),JSON.stringify(up));
    // El borrador queda en el teléfono: cerrar y volver.
    await p.click('[data-wp-sheet] .wp-x');
    txt=await p.locator('.wp-is-card').innerText();
    assert.ok(/Tienes una rendición a medias/.test(txt)&&/Seguir rendición/.test(txt),txt);
    await p.click('[data-wp-is-open]');
    assert.strictEqual(await p.inputValue('[data-wp-is-f="rendible"]'),'1.044.100');
    assert.strictEqual(await p.locator('[data-wp-is-b]').count(),3);
    // Novedades.
    await p.click('[data-wp-is-step="1"]');
    await p.click('[data-wp-is-addn="fuga"]');
    await p.fill('[data-wp-is-nf="plate"]','xy·zw·34');await p.fill('.wp-is-nov [data-wp-is-nf="amount"]','15000');await p.fill('.wp-is-nov [data-wp-is-nf="pump"]','3');
    await p.click('[data-wp-is-addn="surtidor"]');
    await p.locator('.wp-is-nov').nth(1).locator('[data-wp-is-nf="pump"]').fill('4 · Diésel');
    await p.locator('.wp-is-nov').nth(1).locator('[data-wp-is-nf="text"]').fill('Despacha lento');
    await p.fill('[data-wp-is-f="note"]','Queda poco sencillo en monedas');
    await foto(p,'isla-portal-novedades.png','[data-wp-sheet="isla"]');
    // Enviar: pide confirmar.
    await p.click('[data-wp-is-step="2"]');
    txt=await p.locator('[data-wp-sheet="isla"]').innerText();
    assert.ok(/Rendible\s+\$1\.044\.100/.test(txt)&&/Brinks \(3 depósitos\)\s+\$1\.000\.000/.test(txt)&&/Sobre N° 0418\s+\$42\.600/.test(txt)&&/Faltan \$1\.500/.test(txt),txt);
    assert.ok(/se fue sin pagar \$15\.000 · surtidor 4 · Diésel/.test(txt),txt);
    assert.ok(/Falta alguna foto/.test(txt));
    assert.strictEqual(await p.locator('.wp-is-shift').count(),0,'el turno se cambia arriba, no en Enviar');
    await p.click('[data-wp-is-send]');
    assert.ok(/Marca la confirmación/.test(await p.locator('[data-wp-sheet="isla"]').innerText()));
    await p.check('[data-wp-is-f="confirm"]');
    await foto(p,'isla-portal-enviar.png','[data-wp-sheet="isla"]');
    await p.click('[data-wp-is-send]');
    await p.waitForSelector('[data-wp-sheet="isla"]',{state:'detached',timeout:4000});
    const sent=await p.evaluate(()=>window.__ISLA);
    assert.strictEqual(sent.length,1);
    const d=sent[0].p_data;
    assert.deepStrictEqual([d.shift_date,d.shift_code,d.rendible,d.envelope_number],['2026-12-20','B','1044100','0418']);
    assert.deepStrictEqual(d.brinks.map(b=>[b.voucher,b.amount,!!b.photo]),[['884120',300000,true],['884163',300000,false],['884201',400000,false]]);
    assert.deepStrictEqual(d.envelope,{20000:1,10000:2,1000:2,100:4,50:4});
    assert.deepStrictEqual(d.novedades.map(n=>[n.type,n.plate,n.amount,n.pump]),[['fuga','xy·zw·34','15000','3'],['surtidor','',null,'4 · Diésel']]);
    assert.ok(d.rendible_photo.startsWith('c1/u-w0/2026-12-20/'));
    assert.strictEqual(d.note,'Queda poco sencillo en monedas');
    assert.ok(await p.evaluate(()=>!Object.keys(localStorage).some(k=>k.startsWith('wp-isla-')&&localStorage.getItem(k))),'el borrador debería borrarse');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal: sin la migración o en tienda no aparece la rendición',async()=>{
    let p=await portal({antes:`window.__WP_RPC={worker_island_info:()=>{const e=new Error('Could not find the function public.worker_island_info');e.code='PGRST202';throw e}};`});
    await p.waitForSelector('.wp-nav',{timeout:6000});await p.waitForTimeout(500);
    assert.strictEqual(await p.locator('.wp-is-card').count(),0);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
    p=await portal({antes:PORTAL({area:'TIENDA',prefix:'c1/u-w0',recent:[]})});
    await p.waitForSelector('.wp-nav',{timeout:6000});await p.waitForTimeout(500);
    assert.strictEqual(await p.locator('.wp-is-card').count(),0);
    await p.context().close();
  });
};

// ------------------------------------------------------------ administración
const FILAS=[
  {id:'r1',employee_id:'e0',employee_name:'Camila Rojas',shift_date:'2026-12-20',shift_code:'B',rendible:1044100,brinks_total:1000000,envelope_total:42600,difference:-1500,envelope_number:'0418',
    created_at:'2026-12-20T09:58:00',reviewed_at:null,review_note:null,links:{},
    data:{rendible_photo:'c1/u1/2026-12-20/p.jpg',brinks:[{voucher:'884120',amount:300000,time:'08:10',photo:'c1/u1/2026-12-20/b1.jpg'},{voucher:'884163',amount:300000,time:'08:45'},{voucher:'884201',amount:400000,time:'09:30'}],
      envelope:{20000:1,10000:2,1000:2,100:4,50:4},novedades:[{type:'fuga',time:'08:42',plate:'XY·ZW·34',amount:15000,pump:'3'},{type:'surtidor',time:'09:10',pump:'4 · Diésel',text:'Despacha lento'}],note:'Queda poco sencillo en monedas'}},
  {id:'r2',employee_id:'e2',employee_name:'Javiera Soto',shift_date:'2026-12-20',shift_code:'A',rendible:812400,brinks_total:800000,envelope_total:12400,difference:0,created_at:'2026-12-20T07:04:00',links:{},
    data:{brinks:[{voucher:'884001',amount:800000,time:'03:00'}],envelope:{10000:1,1000:2,100:4},novedades:[{type:'surtidor',pump:'Surtidor 4',text:'Tarda en partir'}]}},
  {id:'r3',employee_id:'e6',employee_name:'Constanza Vega',shift_date:'2026-12-20',shift_code:'A',rendible:921300,brinks_total:900000,envelope_total:8500,difference:-12800,created_at:'2026-12-20T07:10:00',links:{},data:{brinks:[{amount:900000}],envelope:{5000:1,1000:3,500:1},novedades:[]}},
  {id:'r4',employee_id:'e0',employee_name:'Camila Rojas',shift_date:'2026-12-19',shift_code:'B',rendible:700000,brinks_total:700000,envelope_total:0,difference:0,created_at:'2026-12-19T15:04:00',links:{},
    data:{brinks:[{amount:700000}],novedades:[{type:'fuga',amount:30000}]}}];

const adminTests=async function({abrir,prueba}){
  await prueba('rendiciones de isla: día, faltante, incidencia y revisión',async()=>{
    const semilla=require('./semilla.js')();
    const p=await abrir({estado:semilla,antes:`window.__REV=[];window.__TABLES={island_rendiciones:${JSON.stringify(FILAS)}};window.__RPC={
      island_rendicion_review:a=>{window.__REV.push(a);const r=window.__TABLES.island_rendiciones.find(x=>x.id===a.p_id);const l=Object.assign({},r.links||{});
        if('shortage_id' in a.p_patch)l.shortage_id=a.p_patch.shortage_id;if(a.p_patch.incidents)l.incidents=Object.assign({},l.incidents||{},a.p_patch.incidents);r.links=l;
        if('reviewed' in a.p_patch)r.reviewed_at=a.p_patch.reviewed?'2026-12-20T10:05:00Z':null;if('note' in a.p_patch)r.review_note=a.p_patch.note||null;
        return {id:r.id,reviewed_at:r.reviewed_at,review_note:r.review_note,links:l}}};`});
    await marca(p);
    // Bandeja: ayer faltaron 4 rendiciones y hoy hay un faltante grande sin revisar.
    await p.waitForTimeout(3200);
    await ir(p,'admin-inbox');
    let txt=await p.locator('#islaInboxCard').innerText();
    assert.ok(/Isla: 1 rendición con faltante por revisar · 4 atendedoras sin rendir ayer/.test(txt),txt);
    await ir(p,'rendicionesIsla');
    await p.waitForSelector('.ic-t',{timeout:5000});
    txt=await p.locator('#rendicionesIslaRoot').innerText();
    assert.ok(/Rendiciones del día\s+3 de 3\s+2 turnos más tarde/i.test(txt),txt.slice(0,900));
    assert.ok(/Diferencia del día\s+−\$14\.300/i.test(txt),txt.slice(0,900));
    assert.ok(/Depositado en Brinks\s+\$2\.700\.000\s+5 comprobantes/i.test(txt));
    assert.ok(/Fugas sin pagar del mes\s+\$45\.000\s+2 fugas/i.test(txt));
    assert.ok(/Rinde al terminar su turno/.test(txt)&&/Reportado 2 veces hoy/.test(txt)&&/Queda poco sencillo en monedas/.test(txt));
    assert.ok(/Constanza Vega\s+1 vez\s+−\$12\.800/.test(txt),txt);
    await foto(p,'isla-admin.png','#rendicionesIslaRoot');
    // Detalle con fotos; pasar a faltantes.
    await p.click('tr[data-ic-open="r1"]');
    await p.waitForSelector('.op-mod.ic-mod, .ic-mod');
    await p.waitForSelector('.ic-mod .ic-ph img',{timeout:3000});
    txt=await p.locator('.ic-mod').innerText();
    assert.ok(/Faltan \$1\.500/.test(txt)&&/Comprobante 884120/.test(txt)&&/\$20\.000 × 1/.test(txt)&&/Patente XY·ZW·34 · \$15\.000 · surtidor 3/.test(txt),txt);
    await foto(p,'isla-admin-detalle.png','.op-mod');
    await p.fill('.ic-mod [data-ic-note]','Conversado, repone el viernes');
    await p.click('.ic-mod [data-ic-short="r1"]');await p.waitForTimeout(400);
    let s=await estado(p);
    const sh=(s.cashShortages||[]).find(x=>x.sourceKey==='isla:r1');
    assert.ok(sh&&sh.amount===1500&&sh.employeeId==='e0'&&sh.shift==='B'&&sh.date==='2026-12-20'&&sh.status==='Pendiente',JSON.stringify(s.cashShortages));
    let rev=await p.evaluate(()=>window.__REV);
    assert.deepStrictEqual(rev[0].p_patch,{shortage_id:sh.id,note:'Conversado, repone el viernes'});
    assert.ok(/Ya está en Faltantes de caja/.test(await p.locator('.ic-mod').innerText()));
    assert.strictEqual(await p.locator('.ic-mod [data-ic-short]').count(),0);
    // Surtidor → incidencia.
    await p.click('.ic-mod [data-ic-inc="r1"]');await p.waitForTimeout(400);
    s=await estado(p);
    const inc=(s.incidents||[]).find(x=>x.sourceKey==='isla:r1:1');
    assert.ok(inc&&inc.type==='Equipo'&&inc.status==='open'&&/Surtidor 4 · Diésel: Despacha lento/.test(inc.title)&&inc.shift==='Mañana',JSON.stringify(s.incidents&&s.incidents[0]));
    rev=await p.evaluate(()=>window.__REV);
    assert.deepStrictEqual(rev[1].p_patch,{incidents:{1:inc.id}});
    // Marcar revisada.
    await p.click('.ic-mod [data-ic-review="r1"]');await p.waitForTimeout(400);
    rev=await p.evaluate(()=>window.__REV);
    assert.deepStrictEqual(rev[2].p_patch,{reviewed:true,note:'Conversado, repone el viernes'});
    assert.ok(/Volver a pendiente/.test(await p.locator('.ic-mod').innerText()));
    await p.click('.ic-mod [data-op-close]');await p.waitForTimeout(300);
    txt=await p.locator('tr[data-ic-open="r1"]').innerText();
    assert.ok(/revisada/.test(txt),txt);
    // Día anterior: 4 sin rendir.
    await p.click('[data-ic-day="-1"]');await p.waitForTimeout(200);
    txt=await p.locator('#rendicionesIslaRoot').innerText();
    assert.ok(/Rendiciones del día\s+1 de 5\s+4 faltan por rendir/i.test(txt),txt.slice(0,600));
    assert.strictEqual((txt.match(/No ha enviado la rendición/g)||[]).length,4);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('rendiciones de isla: marca el turno extra (no estaba en la planificación)',async()=>{
    const semilla=require('./semilla.js')();
    // e3 no tiene turno el 20-12 en la semilla: su rendición es de un turno extra.
    const filas=[FILAS[0],{...FILAS[1],id:'x1',employee_id:'e3',employee_name:'Demo Extra',shift_code:'C',reviewed_at:null,links:{}}];
    const p=await abrir({estado:semilla,antes:`window.__TABLES={island_rendiciones:${JSON.stringify(filas)}};`});
    await ir(p,'rendicionesIsla');
    await p.waitForSelector('.ic-t',{timeout:5000});
    assert.strictEqual(await p.locator('tr[data-ic-open="x1"] .ic-x').innerText(),'turno extra');
    assert.strictEqual(await p.locator('tr[data-ic-open="r1"] .ic-x').count(),0);
    await marca(p);await foto(p,'isla-admin-extra.png','.ic-t');
    await p.click('tr[data-ic-open="x1"]');
    await p.waitForSelector('.ic-mod');
    assert.ok(/turno extra: no estaba en la planificación/.test(await p.locator('.ic-mod').innerText()));
    await p.click('.ic-mod [data-op-close]');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('rendiciones de isla: sin la migración avisa y no rompe',async()=>{
    const semilla=require('./semilla.js')();
    const p=await abrir({estado:semilla,antes:`window.__MISSING_TABLES=['island_rendiciones'];`});
    await ir(p,'rendicionesIsla');await p.waitForTimeout(400);
    const txt=await p.locator('#rendicionesIslaRoot').innerText();
    assert.ok(/Falta activar la rendición/.test(txt)&&/20270127120000_rendicion_isla\.sql/.test(txt),txt);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};

module.exports=async function(t){await portalTests(t);await adminTests(t)};
