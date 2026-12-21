// Estanques › informe diario del controlador y guías (fuel-reports.js).
// El PDF no se lee de verdad: InvoicePdf.extractText devuelve el texto de fuel-report-fixtures.js según el nombre.
'use strict';
const assert=require('assert');
const F=require('../../src/modules/tanks/fuel-report-fixtures.js');
const C=require('../../src/modules/tanks/fuel-report-calc.js');

const ir=p=>p.evaluate(()=>{window.showView('tanks');window.scrollTo(0,0)}).then(()=>p.waitForTimeout(400));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const texto=p=>p.locator('#tanksRoot').innerText();
const vista=async(p,k)=>{await p.click(`#tanksRoot [data-tk-view="${k}"]`);await p.waitForTimeout(250);return texto(p)};

// Lector falso y avisos anotados.
const stub=({role='ADMIN',area=''}={})=>`
  window.__ROLE=${JSON.stringify(role)};${area?`window.__AREA=${JSON.stringify(area)};`:''}
  window.__PUSH=[];
  const T=${JSON.stringify({r17:F.report17,r19:F.report19,guia:F.guide})};
  const fix=()=>{
    if(window.InvoicePdf&&!window.InvoicePdf.__fake){
      window.InvoicePdf.extractText=async(file,max)=>{window.__MAX=max;const n=file.name;return n.includes('17')?T.r17:n.includes('19')?T.r19:n.includes('guia')?T.guia:'FACTURA ELECTRONICA'};
      window.InvoicePdf.__fake=true;
    }
    if(window.ShiftControlPush&&!window.ShiftControlPush.__fake){window.ShiftControlPush.sendAfterSave=async(e,b)=>{window.__PUSH.push([e,b])};window.ShiftControlPush.__fake=true}
  };
  document.addEventListener('DOMContentLoaded',()=>{fix();setInterval(fix,200)});
`;
function conInformes(){
  const s=require('./semilla.js')();
  s.tankReadings=s.tankReadings.concat([C.compact(C.parseReport(F.report17),{createdBy:'Paula'}),C.compact(C.parseReport(F.report19),{createdBy:'Paula'}),C.compactGuide(C.parseGuide(F.guide))]);
  return s;
}
async function subir(p,boton,nombres){
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.click(boton)]);
  await chooser.setFiles(nombres.map(name=>({name,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 prueba')})));
  await p.waitForSelector('.fr-ov [data-fr-save]:not([disabled])',{timeout:5000}).catch(()=>{});
  return p.locator('.fr-ov').innerText();
}

module.exports=async function({abrir,prueba}){
  await prueba('estanques: sin informes queda la pantalla de varillaje de siempre',async()=>{
    const p=await abrir({antes:stub()});
    await ir(p);
    const txt=await texto(p);
    assert.ok(/Cuadratura del último varillaje/.test(txt),txt.slice(0,500));
    assert.ok(/Informe diario/.test(txt),'faltan las pestañas');
    const t2=await vista(p,'informe');
    assert.ok(/Todavía no hay informes del controlador/.test(t2),t2.slice(0,500));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('estanques: sin estanques configurados abre en Informe diario con el botón para subir',async()=>{
    const s=require('./semilla.js')();s.settings.fuelTanks=[];s.tankReadings=[];
    const p=await abrir({antes:stub(),estado:s});
    await ir(p);
    let txt=await texto(p);
    assert.ok(/Todavía no hay informes del controlador/.test(txt),txt.slice(0,600));
    assert.ok(await p.locator('#tanksRoot [data-fr-upload="informe"]').count()>0,'falta el botón Subir informe del día');
    await vista(p,'varillaje');
    await p.click('#tanksRoot [data-tk-view="informe"].sx-link');await p.waitForTimeout(250);
    assert.ok(/Todavía no hay informes del controlador/.test(await texto(p)));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('estanques: con informes abre en Informe diario y las 5 vistas muestran los números',async()=>{
    const p=await abrir({antes:stub(),estado:conInformes()});
    await ir(p);
    let txt=await texto(p);
    assert.ok(/Cuadratura del 19-12/.test(txt),txt.slice(0,800));
    assert.ok(/Día con descarga/.test(txt),'el 19-12 llegó camión de diésel y 93');
    assert.ok(/Falta el informe del 18-12/.test(txt),'debería avisar el día sin informe');
    await p.click('#tanksRoot [data-fr-report="inf-7731"]');await p.waitForTimeout(200);
    txt=await texto(p);
    assert.ok(/Cuadratura del 17-12/.test(txt)&&/−0,50 %/.test(txt),'diésel del 17-12: −0,50 %');
    txt=await vista(p,'agua');
    assert.ok(/29,8 L/.test(txt)&&/Bajo el aviso/.test(txt),txt.slice(0,800));
    txt=await vista(p,'pedir');
    assert.ok(/Pedir hoy/.test(txt)&&/Pedir mañana/.test(txt),txt.slice(0,800));
    txt=await vista(p,'surtidores');
    assert.ok(/Surtidores 1 y 2/.test(txt)&&/se reconstruye sin informe/.test(txt),txt.slice(0,900));
    txt=await vista(p,'descargas');
    assert.ok(/Guía 24533327/i.test(txt)&&/Cuadra/.test(txt)&&/−26 L/.test(txt),txt.slice(0,900));
    assert.ok(/Falta guía/.test(txt),'las descargas del 19-12 no tienen guía');
    txt=await vista(p,'varillaje');
    assert.ok(/Cuadratura del último varillaje/.test(txt));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('estanques: subir dos informes y la guía, revisar y guardar',async()=>{
    const p=await abrir({antes:stub()});
    await ir(p);
    await vista(p,'informe');
    const leido=await subir(p,'#tanksRoot [data-fr-upload="informe"]',['informe-17.pdf','informe-19.pdf','guia.pdf','factura.pdf']);
    assert.ok(/Informe del 17-12/.test(leido)&&/Informe del 19-12/.test(leido),leido);
    assert.ok(/Guía N° 24533327/.test(leido)&&/4\.999 L/.test(leido),leido);
    assert.ok(/No es un informe del controlador ni una guía/.test(leido),leido);
    assert.strictEqual(await p.evaluate(()=>window.__MAX),12,'debe leer más de 4 páginas');
    await p.click('.fr-ov [data-fr-save]');
    await p.waitForTimeout(400);
    const st=await estado(p);
    const ids=st.tankReadings.filter(r=>r.kind==='informe'||r.kind==='guia').map(r=>r.id).sort();
    assert.deepStrictEqual(ids,['guia-24533327','inf-7731','inf-7733']);
    assert.ok(st.tankReadings.filter(r=>r.kind==='informe').every(r=>r.area==='ISLA'&&r.createdAt));
    assert.deepStrictEqual(await p.evaluate(()=>window.__PUSH),[['fuel_report',{reportId:'inf-7733'}]]);
    assert.ok(/Cuadratura del 19-12/.test(await texto(p)));
    // Subir otra vez el mismo informe lo reemplaza, no lo duplica.
    const otra=await subir(p,'#tanksRoot [data-fr-upload="informe"]',['informe-19.pdf']);
    assert.ok(/ya estaba: se reemplaza/.test(otra),otra);
    await p.click('.fr-ov [data-fr-save]');await p.waitForTimeout(300);
    assert.strictEqual((await estado(p)).tankReadings.filter(r=>r.id==='inf-7733').length,1);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('estanques: la jefa de isla sube la guía desde el celular',async()=>{
    const p=await abrir({antes:stub({role:'CHIEF',area:'ISLA'}),estado:conInformes(),movil:true});
    await ir(p);
    const t=await vista(p,'descargas');
    assert.ok(/¿Llegó camión\?/.test(t),t.slice(0,600));
    assert.strictEqual(await p.locator('#tanksRoot [data-fr-del]').count(),0,'la jefa no elimina');
    const leido=await subir(p,'#tanksRoot .fr-up [data-fr-upload="guia"]',['guia.pdf']);
    assert.ok(/ya estaba: se reemplaza/i.test(leido),leido);
    await p.click('.fr-ov [data-fr-save]');await p.waitForTimeout(300);
    assert.ok(/Guía 24533327/i.test(await texto(p)));
    const ancho=await p.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
    assert.ok(ancho<=1,`la pantalla se sale ${ancho}px de ancho`);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('estanques: el administrador cambia cuándo avisa',async()=>{
    const p=await abrir({antes:stub(),estado:conInformes()});
    await ir(p);
    await vista(p,'agua');
    await p.click('#tanksRoot [data-fr-settings]');
    await p.fill('#frWater','25');
    await p.fill('#frDays','3');
    await p.click('.fr-ov [data-fr-save-settings]');await p.waitForTimeout(300);
    const st=await estado(p);
    assert.strictEqual(st.settings.fuelWaterLimit,25);assert.strictEqual(st.settings.fuelOrderDays,3);
    assert.ok(/Sobre el aviso/.test(await texto(p)),'con 25 L el diésel (29,8 L) queda sobre el aviso');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('comisiones: el informe del controlador contra el POS (modo prueba)',async()=>{
    const tablas=`window.__TABLES={fuel_sales:[{sold_on:'2026-12-17',retail_l:12750,flota_l:2774,kerosene_l:11}]};window.__SAVED=[];
      window.__RPC={fuel_sales_save:a=>{window.__SAVED.push(a);return null}};`;
    const p=await abrir({antes:stub()+tablas,estado:conInformes()});
    await p.evaluate(()=>{window.showView('fuel');window.scrollTo(0,0)});await p.waitForTimeout(600);
    const txt=await p.locator('#fuelRoot').innerText();
    assert.ok(/Informe del controlador vs\. POS/i.test(txt),txt.slice(0,900));
    assert.ok(/Cuadra/.test(txt)&&/12\.761/.test(txt)&&/\+11/.test(txt),'17-12: 12.761 del informe contra 12.750 del POS');
    assert.ok(/Visa Electron/.test(txt),'falta el detalle por forma de pago');
    await p.click('#fuelRoot [data-fu="rep-load"][data-date="2026-12-19"]');await p.waitForTimeout(200);
    assert.strictEqual(await p.inputValue('#fuRetail'),'13.716');
    assert.strictEqual(await p.inputValue('#fuFlota'),'1.305');
    await p.click('#fuSave');await p.waitForTimeout(400);
    assert.deepStrictEqual((await p.evaluate(()=>window.__SAVED)).map(a=>[a.p_sold_on,a.p_retail,a.p_flota,a.p_kerosene]),[['2026-12-19',13716,1305,5]]);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
  await prueba('codiva: numerales del día para pegar, y el día sin informe sale del inicial del siguiente',async()=>{
    const p=await abrir({antes:stub(),estado:conInformes()});
    await p.evaluate(()=>{window.showView('codiva');window.scrollTo(0,0)});
    await p.waitForSelector('#codivaRoot .cv-main',{timeout:5000});
    const txt=()=>p.locator('#codivaRoot').innerText();
    let t=await txt();
    assert.match(t,/Día 19/,t.slice(0,600));
    assert.match(t,/V13/);
    assert.match(t,/30101/);
    await p.click('#codivaRoot [data-cv-copy="day"]');await p.waitForTimeout(200);
    let col=(await p.evaluate(()=>window.__CODIVA_COPY)).split('\r\n');
    assert.strictEqual(col.length,26);assert.strictEqual(col[0],'495');assert.strictEqual(col[8],'695595');
    await p.click('#codivaRoot [data-cv-day="18"]');await p.waitForTimeout(150);
    t=await txt();
    assert.match(t,/U13/);assert.match(t,/Falta el informe de este día/);
    await p.click('#codivaRoot [data-cv-copy="day"]');await p.waitForTimeout(150);
    col=(await p.evaluate(()=>window.__CODIVA_COPY)).split('\r\n');
    assert.strictEqual(col[8],'694394');
    await p.click('#codivaRoot [data-cv-day="19"]');await p.waitForTimeout(150);
    await p.click('#codivaRoot [data-cv-copy="run"]');await p.waitForTimeout(150);
    const grid=(await p.evaluate(()=>window.__CODIVA_COPY)).split('\r\n');
    assert.strictEqual(grid[8],'692498\t693503\t694394\t695595');
    assert.match(await txt(),/Copiar días 16 al 19/);
    await p.click('#codivaRoot [data-cv-day="15"]');await p.waitForTimeout(150);
    assert.ok(await p.locator('#codivaRoot [data-cv-copy="day"][disabled]').count()===1,'día sin informe: botón apagado');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('codiva: sin informes ofrece subirlo y al guardarlo aparecen los numerales',async()=>{
    const s=require('./semilla.js')();s.tankReadings=[];
    const p=await abrir({antes:stub(),estado:s});
    await p.evaluate(()=>{window.showView('codiva');window.scrollTo(0,0)});
    await p.waitForSelector('#codivaRoot [data-cv-upload]',{timeout:5000});
    assert.match(await p.locator('#codivaRoot').innerText(),/Todavía no hay informes del controlador/);
    const leido=await subir(p,'#codivaRoot .sx-empty [data-cv-upload]',['informe 17.pdf']);
    assert.match(leido,/Informe del 17-12/);
    await p.click('.fr-ov [data-fr-save]');
    await p.waitForSelector('#codivaRoot .cv-main',{timeout:5000});
    const t=await p.locator('#codivaRoot').innerText();
    assert.match(t,/Día 17/);assert.match(t,/T13/);assert.match(t,/693\.503/);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
  await prueba('codiva: hojas TK (inventario físico y descarga) y DESPACHOS (guías)',async()=>{
    const p=await abrir({antes:stub(),estado:conInformes()});
    await p.evaluate(()=>{try{localStorage.removeItem('codiva.decimal')}catch(_e){}window.showView('codiva');window.scrollTo(0,0)});
    await p.waitForSelector('#codivaRoot .cv-main',{timeout:5000});
    await p.click('#codivaRoot [data-cv-tab="tk"]');await p.waitForTimeout(150);
    let t=await p.locator('#codivaRoot').innerText();
    assert.match(t,/Fila 29/,t.slice(0,800));
    assert.match(t,/TK 1/);assert.match(t,/GAS93/);assert.match(t,/K29/);
    await p.click('#codivaRoot [data-cv-copy="tk:1"]');await p.waitForTimeout(150);
    const k=await p.evaluate(()=>window.__CODIVA_COPY);
    assert.match(k,/^\d+\.\d+$|^\d+$/,k);assert.ok(!k.includes(','),k);
    assert.ok(await p.locator('#codivaRoot [data-cv-copy^="tkr:"]').count()>0,'el 19-12 hubo descarga');
    await p.click('#codivaRoot [data-cv-day="17"]');await p.waitForTimeout(150);
    await p.click('#codivaRoot [data-cv-copy="tk:1"]');await p.waitForTimeout(150);
    assert.strictEqual(await p.evaluate(()=>window.__CODIVA_COPY),'17960.738');
    await p.click('#codivaRoot [data-cv-sep=","]');await p.waitForTimeout(100);
    await p.click('#codivaRoot [data-cv-copy="tk:1"]');await p.waitForTimeout(150);
    assert.strictEqual(await p.evaluate(()=>window.__CODIVA_COPY),'17960,738');
    assert.strictEqual(await p.evaluate(()=>localStorage.getItem('codiva.decimal')),',');
    await p.click('#codivaRoot [data-cv-day="16"]');await p.waitForTimeout(150);
    await p.click('#codivaRoot [data-cv-copy="tk:1"]');await p.waitForTimeout(150);
    assert.strictEqual(await p.evaluate(()=>window.__CODIVA_COPY),'24384,82');
    await p.click('#codivaRoot [data-cv-tab="desp"]');await p.waitForTimeout(150);
    t=await p.locator('#codivaRoot').innerText();
    assert.match(t,/24533327/,t.slice(0,800));
    await p.click('#codivaRoot [data-cv-copy="despall"]');await p.waitForTimeout(150);
    assert.strictEqual(await p.evaluate(()=>window.__CODIVA_COPY),'18\t24533327\t5001\t5003\t4999\t');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
