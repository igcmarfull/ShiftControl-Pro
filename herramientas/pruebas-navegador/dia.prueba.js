// Mi día (daily.js), efectivo del controlador contra iTam (cash-control-controlador.js) y reclamo al distribuidor
// (fuel-reports.js). El PDF no se lee de verdad: InvoicePdf.extractText devuelve el texto de fuel-report-fixtures.js.
// El reloj está en domingo 2026-12-20 10:00, así que la jornada que se completa es la del sábado 19.
'use strict';
const assert=require('assert');
const F=require('../../src/modules/tanks/fuel-report-fixtures.js');
const C=require('../../src/modules/tanks/fuel-report-calc.js');

const stub=(tablas={})=>`
  window.__TABLES=${JSON.stringify(tablas)};
  window.__PUSH=[];
  const T=${JSON.stringify({r17:F.report17,r19:F.report19,guia:F.guide})};
  const fix=()=>{
    if(window.InvoicePdf&&!window.InvoicePdf.__fake){
      window.InvoicePdf.extractText=async file=>{const n=file.name;return n.includes('17')?T.r17:n.includes('19')?T.r19:n.includes('guia')?T.guia:'FACTURA ELECTRONICA'};
      window.InvoicePdf.__fake=true;
    }
    if(window.ShiftControlPush&&!window.ShiftControlPush.__fake){window.ShiftControlPush.sendAfterSave=async(e,b)=>{window.__PUSH.push([e,b])};window.ShiftControlPush.__fake=true}
  };
  document.addEventListener('DOMContentLoaded',()=>{fix();setInterval(fix,200)});
`;
const ir=(p,v)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(600));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const pdf=name=>({name,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 prueba')});

function conInformes({guia=false}={}){
  const s=require('./semilla.js')();
  s.tankReadings=s.tankReadings.concat([C.compact(C.parseReport(F.report17),{createdBy:'Paula'}),C.compact(C.parseReport(F.report19),{createdBy:'Paula'})]);
  if(guia){
    // La guía de ejemplo cuadra con el controlador: se le suman 400 L al 97 para que quede para reclamo.
    const g=C.parseGuide(F.guide);g.lines=g.lines.map(l=>l.product==='97'?{...l,liters:l.liters+400}:l);
    s.tankReadings.push(C.compactGuide(g));
  }
  return s;
}
// Lo de la jornada del 19 que viene de Supabase (el cliente falso no filtra: devuelve la tabla entera).
const remoto={
  sales_history:[{sold_on:'2026-12-19',pos_code:'1001',qty:3,amount:4500},{sold_on:'2026-12-12',pos_code:'1001',qty:2,amount:3000}],
  coffee_sales:[{sold_on:'2026-12-19',qty:40}],
  cash_imports:[{id:'i1',kind:'itam',operational_date:'2026-12-19',closure:'C-1',voided_at:null,created_at:'2026-12-20T09:00:00Z'}],
  cash_itam_lines:[{id:'l1',import_id:'i1',operational_date:'2026-12-19',employee_id:'e0',worker_name:'Camila Rojas',method:'Efectivo',sales:4000000,cash:3900000},
    {id:'l2',import_id:'i1',operational_date:'2026-12-19',employee_id:'e1',worker_name:'Valentina Muñoz',method:'Efectivo',sales:4000000,cash:3907924}],
  cash_brinks_tx:[]
};

module.exports=async function({abrir,prueba}){
  await prueba('mi día: lista de lo que falta, resumen y aviso al celular',async()=>{
    const p=await abrir({antes:stub(),estado:conInformes()});
    await ir(p,'dia');
    await p.waitForSelector('#diaRoot .dy-list',{timeout:5000});
    const txt=await p.locator('#diaRoot').innerText();
    assert.ok(/Mi día/.test(txt),txt.slice(0,300));
    assert.ok(/Informe del controlador/.test(txt)&&/Codiva/.test(txt),txt.slice(0,800));
    assert.ok(/Resumen del sábado 19 de diciembre/.test(txt),txt.slice(0,1500));
    assert.ok(/Aviso al celular/.test(txt),'falta el aviso');
    // Cambiar la hora del resumen queda en settings.dayPush.
    await p.selectOption('#diaRoot select[data-dy-pref="summaryHour"]','22');
    await p.waitForTimeout(200);
    const s=await estado(p);
    assert.strictEqual(s.settings.dayPush.summaryHour,22);
    // Jornada anterior y de vuelta.
    await p.click('#diaRoot [data-dy-day="-1"]');await p.waitForTimeout(300);
    assert.ok(/Resumen del viernes 18 de diciembre/.test(await p.locator('#diaRoot').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('mi día: tarjeta en la Bandeja ADMIN y en el menú',async()=>{
    const p=await abrir({antes:stub()});
    await ir(p,'admin-inbox');
    await p.waitForSelector('#dayInboxCard .dy-list',{timeout:5000});
    const txt=await p.locator('#dayInboxCard').innerText();
    assert.ok(/Informe del controlador/.test(txt),txt);
    assert.ok(await p.locator('.nav-btn[data-view="dia"]').count()>0,'falta el botón del menú');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('mi día: con lo de Supabase marca POS e iTam y compara efectivo',async()=>{
    const p=await abrir({antes:stub(remoto),estado:conInformes()});
    await ir(p,'dia');
    await p.waitForSelector('#diaRoot .dy-list',{timeout:5000});
    await p.waitForTimeout(400);
    const txt=await p.locator('#diaRoot').innerText();
    assert.ok(/40/.test(txt),'falta el café');
    assert.ok(/7\.807\.924/.test(txt),'falta el efectivo del controlador:\n'+txt.slice(0,2000));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('mi día: subir lo del día reconoce informe, guía y lo que no es',async()=>{
    const s=require('./semilla.js')();
    const p=await abrir({antes:stub(),estado:s});
    await ir(p,'dia');
    await p.waitForSelector('#diaRoot [data-dy-upload]',{timeout:5000});
    await p.click('#diaRoot [data-dy-upload]');
    await p.waitForSelector('.dy-ov #dyFile',{state:'attached'});
    await p.setInputFiles('.dy-ov #dyFile',[pdf('informe 19.pdf'),pdf('guia camion.pdf'),pdf('factura.pdf')]);
    await p.waitForSelector('.dy-ov [data-dy-save]:not([disabled])',{timeout:5000});
    const txt=await p.locator('.dy-ov').innerText();
    assert.ok(/Informe del controlador · 19-12/.test(txt),txt);
    assert.ok(/Guía de despacho N° 24533327/.test(txt),txt);
    assert.ok(/No lo reconozco/.test(txt),txt);
    assert.ok(/Guardar 2 archivos/.test(txt),txt);
    await p.click('.dy-ov [data-dy-save]');
    await p.waitForSelector('.dy-ov [data-dy-go="dia"]',{timeout:5000});
    const fin=await p.locator('.dy-ov').innerText();
    assert.ok(/1 informe · 1 guía/.test(fin),fin);
    const st=await estado(p);
    assert.ok(st.tankReadings.some(r=>r.id==='inf-7733'),'no se guardó el informe');
    assert.ok(st.tankReadings.some(r=>r.id==='guia-24533327'),'no se guardó la guía');
    await p.click('.dy-ov [data-dy-close]');
    assert.strictEqual(await p.locator('.dy-ov').count(),0);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('efectivo: pestaña Controlador compara el informe con iTam isla',async()=>{
    const p=await abrir({antes:stub(remoto),estado:conInformes()});
    await p.evaluate(()=>{window.showView('finance');window.switchFinanceTab?.('deposits')});
    await p.waitForSelector('#cashRoot [data-tab="controlador"]',{timeout:8000});
    await p.click('#cashRoot [data-tab="controlador"]');
    await p.waitForTimeout(400);
    const txt=await p.locator('#cashRoot').innerText();
    assert.ok(/7\.807\.924/.test(txt),txt.slice(0,1500));
    assert.ok(/iTam/.test(txt),txt.slice(0,800));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('estanques: reclamo al distribuidor con folio, copiar y marcar enviado',async()=>{
    const s=conInformes({guia:true});
    const p=await abrir({antes:stub()+'window.__CLIP=[];navigator.clipboard&&(navigator.clipboard.writeText=async t=>{window.__CLIP.push(t)});',estado:s});
    await ir(p,'tanks');
    await p.click('#tanksRoot [data-tk-view="descargas"]');
    await p.waitForTimeout(300);
    assert.ok(/Reclamos al distribuidor/.test(await p.locator('#tanksRoot').innerText()),'falta la tarjeta de reclamos');
    await p.locator('#tanksRoot [data-fr-claim]').first().click();
    await p.waitForSelector('.fr-claim',{timeout:3000});
    const txt=await p.locator('.fr-claim').innerText();
    assert.ok(/Faltan 426 L/.test(txt)&&/24533327/.test(txt),txt.slice(0,600));
    await p.fill('#frClaimTo','Distribuidora Demo');
    await p.click('[data-fr-claim-copy]');await p.waitForTimeout(200);
    const copiado=await p.evaluate(()=>window.__FR_CLAIM_COPY||'');
    assert.ok(/Distribuidora Demo/.test(copiado)&&/24533327/.test(copiado),copiado.slice(0,400));
    assert.ok(/REC-2026-001/.test(copiado),'el folio sale al copiar');
    await p.click('[data-fr-claim-sent]');await p.waitForTimeout(200);
    const st=await estado(p);
    const c=(st.fuelClaims||[]).find(x=>x.guide==='24533327');
    assert.ok(c&&c.sentAt&&c.folio==='REC-2026-001'&&c.to==='Distribuidora Demo',JSON.stringify(st.fuelClaims));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
