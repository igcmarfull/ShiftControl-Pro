// Informe para el banco o un socio (desde Resultado del mes). Reloj: 2026-12-20. Datos de demostración.
'use strict';
const assert=require('assert');
const path=require('path');

const meses=[];
for(let i=11;i>=0;i--){const d=new Date(2026,10-i,1);meses.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`)}
const VENTAS=meses.map((m,i)=>({sold_on:`${m}-15`,amount:(9+Math.floor(i/3))*1e6}));
const LITROS=meses.map((m,i)=>({sold_on:`${m}-15`,retail_l:380000+i*5000,flota_l:20000,kerosene_l:0}));
const CONTRATO={valid_from:'2025-01-01',valid_to:'2027-12-31',pivot_l:450000,low_rate:19.9,low_fixed:5000000,high_rate:35,high_fixed:13956000,kero_rate:30,flota_rate:5,iva_pct:19};

module.exports=async function({abrir,prueba}){
  await prueba('informe para banco o socio: 2 hojas con frases, 12 meses y estado de resultados',async()=>{
    const semilla=require('./semilla.js')();
    semilla.payments=[
      {id:'p1',type:'sueldos',name:'Sueldos',date:'2025-01-30',amount:4000000,repeat:'mensual'},
      {id:'p2',type:'imposiciones',name:'Previred',date:'2025-01-13',amount:1000000,repeat:'mensual'}];
    semilla.invoices=meses.map((m,i)=>({id:'f'+i,fechaEmision:`${m}-05`,montoTotal:6500000,proveedor:'Bebidas Demo'}));
    semilla.financeExpenses=[{id:'e1',date:'2026-11-10',amount:450000,status:'Rendido'}];
    const p=await abrir({estado:semilla,antes:`window.__TABLES={sales_history:${JSON.stringify(VENTAS)},fuel_sales:${JSON.stringify(LITROS)},fuel_contract:[${JSON.stringify(CONTRATO)}]};`});
    await p.evaluate(()=>window.MonthResultUI.open('2026-11'));
    await p.waitForSelector('[data-rs-partner]:not([disabled])',{timeout:6000});
    if(process.env.CAPTURAS)await p.locator('#monthResultRoot .sx-head').screenshot({path:path.join(process.env.CAPTURAS,'informe-banco-boton.png')});
    await p.click('[data-rs-partner]');
    await p.waitForSelector('#prPreview .mr-a4',{timeout:8000});
    await p.waitForFunction(()=>/Mes a mes/i.test(document.querySelector('#prPreview').innerText)&&/Litros de combustible/i.test(document.querySelector('#prPreview').innerText),null,{timeout:8000});
    let txt=await p.locator('#prPreview').innerText();
    assert.strictEqual(await p.locator('#prPreview .mr-a4').count(),2);
    assert.ok(/Informe para el banco · Noviembre 2026/.test(txt),txt.slice(0,400));
    assert.ok(/Ingresos del mes/.test(txt)&&/Lo más importante/i.test(txt)&&/Capacidad de pago estimada/.test(txt),txt.slice(0,2000));
    assert.ok(/12 de 12 meses con resultado positivo/.test(txt),txt.slice(0,2000));
    assert.ok(/Se vendieron 455\.000 litros/.test(txt),txt.slice(0,2000));
    assert.ok(/Estado de resultados/i.test(txt)&&/Margen bruto/.test(txt)&&/Sueldos/.test(txt)&&/Imposiciones/.test(txt),txt.slice(2000,5000));
    // Para un socio: sin capacidad de pago; nombre y comentario.
    await p.click('[data-pr-to="socio"]');
    await p.waitForTimeout(300);
    await p.fill('#prTo','Socio Demo');
    await p.fill('#prComment','Las ventas de la tienda vienen subiendo desde agosto.');
    await p.waitForTimeout(500);
    txt=await p.locator('#prPreview').innerText();
    assert.ok(/Informe para socios/.test(txt)&&/preparado para Socio Demo/.test(txt)&&!/Capacidad de pago/.test(txt),txt.slice(0,1500));
    assert.ok(/vienen subiendo desde agosto/.test(txt));
    // Sin detalle: no salen Sueldos ni Imposiciones por separado.
    await p.uncheck('#prDetail');await p.waitForTimeout(300);
    assert.ok(!/Imposiciones/.test(await p.locator('#prPreview').innerText()));
    await p.check('#prDetail');await p.waitForTimeout(300);
    const s=await p.evaluate(()=>window.ShiftControlState.get().settings.partnerReport);
    assert.deepStrictEqual([s.recipient,s.to,s.detail],['socio','Socio Demo',true]);
    if(process.env.CAPTURAS){
      await p.evaluate(()=>{document.querySelectorAll('img').forEach(i=>i.style.visibility='hidden')});
      await p.locator('.pr-mod').screenshot({path:path.join(process.env.CAPTURAS,'informe-banco-ventana.png')});
      // Las dos hojas a tamaño real.
      await p.evaluate(()=>{const m=window.PartnerReportUI.model();const d=document.createElement('div');d.id='prShots';d.style.cssText='position:fixed;left:0;top:0;z-index:99999;background:#888;display:flex;gap:20px;padding:20px';
        d.innerHTML=window.PartnerReportUI.pages(m).join('');d.querySelectorAll('img').forEach(i=>i.style.visibility='hidden');document.body.appendChild(d)});
      await p.setViewportSize({width:1700,height:1200});
      const hojas=p.locator('#prShots .mr-a4');
      await hojas.nth(0).screenshot({path:path.join(process.env.CAPTURAS,'informe-banco-1.png')});
      await hojas.nth(1).screenshot({path:path.join(process.env.CAPTURAS,'informe-banco-2.png')});
      await p.evaluate(()=>document.getElementById('prShots').remove());
    }
    // Imprimir: deja las 2 hojas en #monthlyPrintSheet.
    await p.evaluate(()=>{window.__PRINTED=0;window.print=()=>{window.__PRINTED++}});
    await p.click('[data-pr="print"]');
    await p.waitForTimeout(1700);
    assert.strictEqual(await p.evaluate(()=>window.__PRINTED),1);
    assert.strictEqual(await p.locator('#monthlyPrintSheet .mr-a4').count(),2);
    assert.ok(await p.evaluate(()=>document.body.classList.contains('print-monthly')));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
