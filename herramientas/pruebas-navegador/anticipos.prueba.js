// Anticipos pedidos desde el portal: la trabajadora pide con tope y la administración aprueba o rechaza.
// Reloj del navegador: 2026-12-20. Datos de demostración.
'use strict';
const assert=require('assert');
const path=require('path');

const ir=(p,v)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(700));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const marca=p=>p.evaluate(()=>{const h=document.querySelector('.brand h1');if(h)h.textContent='Estación Demo';document.querySelectorAll('.brand img,#workerPortal img').forEach(i=>i.style.visibility='hidden')});
const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:path.join(process.env.CAPTURAS,nombre)};
  if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot(o)};

const PEDIDOS=[
  {id:'r1',employee_id:'e1',employee_name:'Valentina Muñoz',amount:60000,note:'Matrícula del colegio',month:'2026-12',status:'pendiente',created_at:'2026-12-20T12:10:00Z'},
  {id:'r2',employee_id:'e0',employee_name:'Camila Rojas',amount:40000,note:null,month:'2026-12',status:'pendiente',created_at:'2026-12-20T13:30:00Z'},
  {id:'r0',employee_id:'e0',employee_name:'Camila Rojas',amount:30000,note:null,month:'2026-11',status:'aprobado',created_at:'2026-11-15T13:30:00Z',decision_note:'Transferido'}
];

const PORTAL=(info)=>`window.__ADV=[];window.__WP_RPC={
  worker_advance_info:()=>(${JSON.stringify(info)}),
  worker_advance_request:a=>{window.__ADV.push(a);return {id:'nr1',amount:a.p_amount,status:'pendiente'}},
  worker_advance_cancel:a=>({ok:true})
};`;

module.exports=async function({abrir,prueba}){
  await prueba('anticipos: reglas del portal y aprobar o rechazar lo que piden',async()=>{
    const semilla=require('./semilla.js')();
    const ids=(semilla.employees||[]).map(e=>e.id);
    assert.ok(ids.includes('e0')&&ids.includes('e1'),'la semilla debería traer e0 y e1');
    const p=await abrir({estado:semilla,antes:`window.__DEC=[];window.__TABLES={advance_requests:${JSON.stringify(PEDIDOS)}};window.__RPC={
      portal_item_save:a=>{(window.__SAVED=window.__SAVED||[]).push(a.p_item);return 'pi-1'},
      advance_request_decide:a=>{window.__DEC.push(a);return {id:a.p_id,status:a.p_status,amount:a.p_amount}}};`});
    await marca(p);
    await ir(p,'anticipos');
    let txt=await p.locator('#anticiposRoot').innerText();
    assert.ok(/Pedidos desde el portal/.test(txt)&&/2 por revisar/.test(txt),txt.slice(0,1200));
    assert.ok(/Matrícula del colegio/.test(txt)&&/\$60\.000/.test(txt));
    assert.ok(/Desactivado/.test(txt));
    // Reglas: activar con máximo $120.000 y sueldo para una persona.
    await p.click('[data-ad-rules]');
    await p.waitForSelector('.op-mod [data-ad-rules-save]');
    await p.check('.op-mod [data-ad-r="enabled"]');
    await p.fill('.op-mod [data-ad-r="maxAmount"]','120000');
    await p.fill('.op-mod [data-ad-r="dayFrom"]','1');await p.fill('.op-mod [data-ad-r="dayTo"]','25');
    await p.fill('.op-mod [data-ad-sal="e1"]','200000');
    // «Podría pedir hoy» se recalcula al escribir: 200.000 × 50 % × 20/31 = 64.516 → $64.000.
    assert.strictEqual(await p.locator('.op-mod tr:has([data-ad-sal="e1"]) .op-n').innerText(),'$64.000');
    assert.strictEqual(await p.locator('.op-mod tr:has([data-ad-sal="e0"]) .op-n').innerText(),'$120.000');
    await foto(p,'anticipos-reglas.png','.op-mod');
    await p.click('.op-mod [data-ad-rules-save]');await p.waitForTimeout(300);
    let s=await estado(p);
    assert.deepStrictEqual([s.advanceRules.enabled,s.advanceRules.maxAmount,s.advanceRules.dayFrom,s.advanceRules.dayTo,s.advanceRules.salaries.e1],[true,120000,1,25,200000]);
    txt=await p.locator('#anticiposRoot').innerText();
    assert.ok(/Activado: hasta \$120\.000/.test(txt),txt.slice(0,800));
    await foto(p,'anticipos-admin.png');
    // Aprobar con otro monto.
    await p.click('[data-ad-rq-ok="r1"]');
    await p.waitForSelector('.op-mod [data-ad-ap-save]');
    await p.fill('.op-mod [data-ad-ap="amount"]','50000');
    await p.fill('.op-mod [data-ad-ap="note"]','Se transfiere el lunes');
    assert.ok(/Aprobar \$50\.000/.test(await p.locator('.op-mod [data-ad-ap-save]').innerText()));
    await p.click('.op-mod [data-ad-ap-save]');await p.waitForTimeout(500);
    s=await estado(p);
    const a=s.advances.find(x=>x.portalRequestId==='r1');
    assert.ok(a&&a.type==='anticipo'&&a.amount===50000&&a.startMonth==='2026-12'&&a.signedVia==='portal',JSON.stringify(s.advances));
    let dec=await p.evaluate(()=>window.__DEC);
    assert.deepStrictEqual([dec[0].p_id,dec[0].p_status,dec[0].p_amount,dec[0].p_advance_id],['r1','aprobado',50000,a.id]);
    // Rechazar con motivo.
    p.respuesta='Ya tiene un préstamo vigente';
    await p.click('[data-ad-rq-no="r2"]');await p.waitForTimeout(400);
    dec=await p.evaluate(()=>window.__DEC);
    assert.deepStrictEqual([dec[1].p_id,dec[1].p_status,dec[1].p_note],['r2','rechazado','Ya tiene un préstamo vigente']);
    assert.strictEqual(s.advances.filter(x=>x.portalRequestId==='r2').length,0);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('anticipos: una sola tabla con total del mes y PDF con comprobantes',async()=>{
    const semilla=require('./semilla.js')();
    semilla.advanceRules={enabled:true,maxAmount:200000,salaries:{e0:640000,e2:600000,e3:650000}};
    semilla.advances=[
      {id:'x1',employeeId:'e0',type:'anticipo',amount:150000,startMonth:'2026-12',date:'2026-12-15',signedAt:'2026-12-15T12:00:00Z',signedVia:'portal',portalRequestId:'r9',note:'Pedido desde el portal'},
      {id:'x2',employeeId:'e1',type:'anticipo',amount:100000,startMonth:'2026-12',date:'2026-12-12',signedAt:'2026-12-12T12:00:00Z',signedVia:'entrega'},
      {id:'x3',employeeId:'e2',type:'anticipo',amount:200000,startMonth:'2026-12',date:'2026-12-18',signedAt:'2026-12-18T12:00:00Z',signedVia:'portal',portalRequestId:'r8'},
      {id:'x4',employeeId:'e3',type:'prestamo',amount:600000,installments:6,startMonth:'2026-10',date:'2026-10-02',signedAt:'2026-10-02T12:00:00Z',signedVia:'papel'},
      {id:'x5',employeeId:'e4',type:'prestamo',amount:300000,installments:3,startMonth:'2026-11',date:'2026-11-03',signedAt:'2026-11-03T12:00:00Z',signedVia:'portal',postponed:{'2026-12':'Gastos médicos'}},
      {id:'x6',employeeId:'e5',type:'prestamo',amount:200000,installments:4,startMonth:'2026-12',date:'2026-12-19'}];
    const p=await abrir({estado:semilla,antes:`window.__TABLES={advance_requests:[]};`});
    await marca(p);
    await ir(p,'anticipos');
    const txt=await p.locator('#anticiposRoot').innerText();
    // Una sola lista (ya no la repetida «En el resumen para contabilidad») y el total al pie.
    assert.ok(!/En el resumen para contabilidad/.test(txt),txt.slice(0,1500));
    assert.ok(/Total a descontar en la liquidación de diciembre/i.test(txt),txt.slice(0,2000));
    // 150.000 + 100.000 + 200.000 + cuota de 100.000 (Fernanda); la de Catalina está postergada y la de Daniela sin firmar.
    assert.strictEqual(await p.locator('.ad-t tfoot td.op-n').innerText(),'$550.000');
    assert.ok(/Portal/.test(txt)&&/Admin/.test(txt)&&/Sin firmar/.test(txt)&&/postergada/i.test(txt));
    // «Del sueldo»: 150.000 de 640.000 = 23 %.
    assert.ok(/23 %/.test(await p.locator('.ad-t tr:has-text("Camila Rojas")').innerText()));
    // Los encabezados de montos van a la derecha, igual que los montos.
    assert.strictEqual(await p.locator('.ad-t th.op-n').first().evaluate(e=>getComputedStyle(e).textAlign),'right');
    await foto(p,'anticipos-tabla.png');
    // PDF: una hoja con el resumen; con comprobantes se agregan dos por hoja.
    await p.click('[data-ad-pdf]');
    await p.waitForSelector('.ad-pdf-prev .mr-a4');
    assert.strictEqual(await p.locator('.ad-pdf-prev .mr-a4').count(),1);
    const hoja=await p.locator('.ad-pdf-prev .mr-a4').first().innerText();
    assert.ok(/Anticipos y préstamos · Diciembre 2026/.test(hoja)&&/Estación Demo/.test(hoja)&&/\$550\.000/.test(hoja)&&/Préstamos vigentes/i.test(hoja),hoja);
    await p.evaluate(()=>document.querySelectorAll('.ad-logo').forEach(i=>i.style.visibility='hidden'));
    await foto(p,'anticipos-pdf.png','.op-mod');
    await p.check('[data-ad-pdf-rc]');await p.waitForTimeout(200);
    assert.strictEqual(await p.locator('.ad-pdf-prev .mr-a4').count(),3);   // 4 personas con descuento → 2 hojas de comprobantes
    assert.strictEqual(await p.locator('.ad-pdf-prev .ad-rc').count(),4);
    assert.ok(/autorizo que se descuenten/.test(await p.locator('.ad-pdf-prev .ad-rc').first().innerText()));
    if(process.env.CAPTURAS){
      await p.evaluate(()=>{const box=document.createElement('div');box.id='adShot';box.style.cssText='position:fixed;left:0;top:0;z-index:99999;background:#fff';
        box.innerHTML=[...document.querySelectorAll('.ad-pdf-prev .mr-a4')].slice(0,2).map(x=>x.outerHTML).join('');box.querySelectorAll('.ad-logo').forEach(i=>i.style.visibility='hidden');document.body.appendChild(box)});
      await p.setViewportSize({width:800,height:2300});
      await foto(p,'anticipos-pdf-hoja1.png','#adShot .mr-a4:nth-child(1)');await foto(p,'anticipos-pdf-hoja2.png','#adShot .mr-a4:nth-child(2)');
      await p.evaluate(()=>document.getElementById('adShot').remove());
    }
    // Imprimir arma la hoja de impresión sin errores.
    await p.evaluate(()=>{window.print=()=>{window.__PRINTED=document.querySelectorAll('#monthlyPrintSheet .mr-a4').length}});
    await p.click('[data-ad-pdf-print]');await p.waitForTimeout(1700);
    assert.strictEqual(await p.evaluate(()=>window.__PRINTED),3);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('anticipos: sin la migración avisa y lo demás sigue igual',async()=>{
    const p=await abrir({antes:`window.__MISSING_TABLES=['advance_requests'];`});
    await ir(p,'anticipos');
    const txt=await p.locator('#anticiposRoot').innerText();
    assert.ok(/falta aplicar en Supabase la migración 20270108120000/.test(txt),txt.slice(0,800));
    assert.ok(/Anticipo o préstamo/.test(txt));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  const portal=opts=>abrir({stub:'portal',movil:true,esquema:'light',...opts});
  await prueba('portal: pedir anticipo con tope, montos rápidos y estado del pedido',async()=>{
    const info={enabled:true,open:true,month:'2026-12',day:20,days:31,max:120000,cap:96774,by_salary:true,used:0,pending:0,count:0,per_month:1,available:96000,day_from:1,day_to:25,
      requests:[{id:'old1',amount:30000,status:'aprobado',month:'2026-11',created_at:'2026-11-15T13:30:00Z',decision_note:'Transferido'}]};
    const p=await portal({antes:PORTAL(info)});
    await p.waitForSelector('[data-wp-tab=requests]',{timeout:6000});
    await p.click('[data-wp-tab=requests]');
    await p.waitForSelector('.wp-adv',{timeout:5000});
    let txt=await p.locator('.wp-adv').innerText();
    assert.ok(/Puedes pedir hasta/.test(txt)&&/\$96\.000/.test(txt)&&/Aprobado/.test(txt)&&/Transferido/.test(txt),txt);
    await marca(p);
    await foto(p,'anticipos-portal.png');
    await p.click('[data-wp-adv-open]');
    await p.waitForSelector('[data-wp-adv-send]');
    // Más que el tope: avisa sin enviar.
    await p.fill('[data-wp-adv-f="amount"]','150000');
    await p.click('[data-wp-adv-send]');await p.waitForTimeout(200);
    assert.ok(/Hoy puedes pedir hasta \$96\.000/.test(await p.locator('#workerPortal').innerText()));
    assert.strictEqual((await p.evaluate(()=>window.__ADV)).length,0);
    // Monto rápido (la mitad) y motivo.
    await p.click('[data-wp-adv-q="48000"]');await p.waitForTimeout(150);
    await p.fill('[data-wp-adv-f="note"]','Matrícula');
    await marca(p);
    await foto(p,'anticipos-pedir.png');
    await p.click('[data-wp-adv-send]');await p.waitForTimeout(400);
    const sent=await p.evaluate(()=>window.__ADV);
    assert.strictEqual(sent.length,1);
    assert.deepStrictEqual([sent[0].p_amount,sent[0].p_note,sent[0].p_key],[48000,'Matrícula','main']);
    assert.ok(/^[0-9a-f-]{36}$/.test(sent[0].p_request_id));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal: fuera de los días o desactivado no deja pedir',async()=>{
    let p=await portal({antes:PORTAL({enabled:true,open:false,month:'2026-12',count:0,per_month:1,available:96000,day_from:10,day_to:15,requests:[]})});
    await p.waitForSelector('[data-wp-tab=requests]',{timeout:6000});
    await p.click('[data-wp-tab=requests]');
    await p.waitForSelector('.wp-adv',{timeout:5000});
    assert.ok(/Los anticipos se piden del 10 al 15 de cada mes/.test(await p.locator('.wp-adv').innerText()));
    assert.strictEqual(await p.locator('[data-wp-adv-open]').count(),0);
    await p.context().close();
    p=await portal({antes:PORTAL({enabled:false})});
    await p.waitForSelector('[data-wp-tab=requests]',{timeout:6000});
    await p.click('[data-wp-tab=requests]');await p.waitForTimeout(500);
    assert.strictEqual(await p.locator('.wp-adv').count(),0);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
