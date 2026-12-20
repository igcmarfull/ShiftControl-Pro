// Importar ventas del POS por período del controlador (Inventarios › Importar ventas).
// Cliente falso: stub-admin.js. El lector de Excel se reemplaza por uno falso que entrega las filas de window.__XROWS.
// El reloj del navegador está en 2026-12-20 10:00.
'use strict';
const assert=require('assert');

const I1='11111111-1111-4111-8111-111111111111';
const P370='2026-12-18T22:58/2026-12-19T22:56';
const titulo=['Tienda','Fecha contable','Código','Descripción','Cantidad','lts Magnitud','$ Venta Total Neta'];
const cabecera=(desde,hasta)=>[['Informe de Ventas por Articulos 20-12-2026'],[`Informe de Ventas por Articulos |  Tienda : 0001 - Estación Demo Periodo desde : ${desde} Periodo hasta : ${hasta||desde} Usuario solicito : Usuario Demo`],titulo];
const fila=(fecha,codigo,nombre,cant,monto)=>['0001 Estación Demo',fecha,codigo,nombre,cant,0,monto];

function stub({faltaColumna=false,extra=[]}={}){
  const producto=(id,code,name)=>({id,code,barcode:null,name,category:'Bebidas',brand:null,control_unit:'unidad',presentation:'',min_stock:6,
    tracks_expiry:false,receive_unit:null,receive_factor:1,attrs:{},active:true,version:1,created_at:'2026-09-01T12:00:00Z',stock:50,stock_detail:[],
    next_expiry:null,status:'ok',expiry:null});
  return `
    window.__ROLE='ADMIN';
    ${faltaColumna?"window.__MISSING_COLUMNS=['period'];":''}
    window.XLSX={read:()=>({SheetNames:['S'],Sheets:{S:{}}}),utils:{sheet_to_json:()=>window.__XROWS}};
    window.__TABLES={
      inv_sales_lines:[{sold_on:'2026-12-19',pos_code:'COCA',qty_reported:5,period:'${P370}'},{sold_on:'2026-12-19',pos_code:'GAL',qty_reported:2,period:'${P370}'},...${JSON.stringify(extra)}],
      coffee_machine_codes:[{pos_code:'CAFE1'}],
      coffee_sales:[{sold_on:'2026-12-19',pos_code:'CAFE1',qty:9,amount:9000,description:'Café chico',period:'${P370}'}]
    };
    window.__SENT={};
    const inv={id:'${I1}',code:'tienda',name:'Tienda',area:'TIENDA',control_unit:'unidad',active:true,refs:2,stock_total:100,low:0,out:0,expiring:0,expired:0,
      pending_adjustments:0,waste_month:0,open_count:false,locations:[]};
    window.__RPC={
      inv_my_role:()=>({role:'ADMIN',area:null}),
      inv_overview:()=>({inventories:[inv],pending_total:0,server_time:new Date().toISOString()}),
      inv_list_products:()=>${JSON.stringify([producto('p1','COCA','Bebida cola 1,5 L'),producto('p2','GAL','Galletas de vino')])},
      inv_list_movements:()=>[],inv_report_waste:()=>({total:0,by_reason:[],by_product:[]}),inv_report_shortages:()=>[],inv_list_adjustments:()=>[],
      inv_apply_sales:a=>{window.__SENT.apply=a;return {applied_lines:3,units_applied:4,already:0,changed:[],topped:0,overlap:0,no_product:0,no_access:0,before_opening:0,shortfalls:[],machine_lines:1,machine_units:3}},
      sales_history_save:a=>{window.__SENT.hist=a;return {saved:3}}
    };
  `;
}

async function importar(abrir,filas,opts={}){
  const p=await abrir({antes:stub(opts)});
  await p.evaluate(f=>{window.__XROWS=f;window.InventorySales.open()},filas);
  await p.waitForSelector('#svFile',{state:'attached',timeout:5000});
  await p.setInputFiles('#svFile',{name:'Informe de Ventas por Articulos 20-12-2026.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('x')});
  await p.waitForSelector('#invSalesRoot [data-sv="apply"]',{timeout:5000});
  return p;
}
const texto=p=>p.$eval('#invSalesRoot .sv-m',el=>el.innerText);

module.exports=async function({abrir,prueba}){
  const periodo371=cabecera('371 - 1(19/12/26 22:56 >> 20/12/26 06:30)');
  const filas371=[...periodo371,
    fila('19/12/2026','COCA','BEBIDA COLA',1,1600),
    fila('19/12/2026','CAFE1','CAFE CHICO',2,2000),
    fila('20/12/2026','COCA','BEBIDA COLA',2,3200),
    fila('20/12/2026','GAL','GALLETAS',1,900),
    fila('20/12/2026','CAFE1','CAFE CHICO',3,3000),
    fila('20/12/2026',1,'Combustible 93',0,5000000),
    fila('20/12/2026','999','SIN PRODUCTO',4,4000),
    ['TOTAL',null,null,null,13,0,0]];

  await prueba('ventas: el período siguiente suma la última hora del día anterior sin chocar',async()=>{
    const p=await importar(abrir,filas371);
    const t=await texto(p);
    assert.match(t,/Período 371 - 1/);
    assert.match(t,/19-12 22:56 → 20-12 06:30/);
    assert.doesNotMatch(t,/otra cantidad/i,t);
    assert.match(t,/3 líneas con producto \(4 unidades\)/,t);
    assert.match(t,/2 líneas de máquinas de café \(5 vasos/,t);
    await p.click('#invSalesRoot [data-sv="apply"]');
    await p.waitForFunction(()=>window.__SENT.hist,null,{timeout:5000});
    const sent=await p.evaluate(()=>window.__SENT);
    const lines=sent.apply.p_lines;
    assert.ok(lines.length===6&&lines.every(l=>l.period==='2026-12-19T22:56/2026-12-20T06:30'),JSON.stringify(lines));
    assert.ok(sent.hist.p_lines.every(l=>l.period==='2026-12-19T22:56/2026-12-20T06:30'));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('ventas: avisa si el período parece seguir abierto',async()=>{
    const p=await importar(abrir,[...cabecera('371 - 1(19/12/26 22:56 >> 20/12/26 09:40)'),fila('20/12/2026','COCA','BEBIDA COLA',2,3200)]);
    assert.match(await texto(p),/parece seguir abierto \(termina 09:40\)/);
    await p.context().close();
  });

  const juntos=[...cabecera('370 - 1(18/12/26 22:58 >> 19/12/26 22:56)','371 - 1(19/12/26 22:56 >> 20/12/26 06:30)'),
    fila('19/12/2026','COCA','BEBIDA COLA',6,9600),fila('20/12/2026','COCA','BEBIDA COLA',2,3200)];
  await prueba('ventas: un archivo que sigue a un período ya subido descuenta solo lo que faltaba',async()=>{
    const p=await importar(abrir,juntos);
    const t=await texto(p);
    assert.match(t,/1 ya cargadas en parte \(se descuenta solo lo que faltaba\)/,t);
    assert.match(t,/2 líneas con producto \(3 unidades\)/,t);
    await p.context().close();
  });

  await prueba('ventas: un archivo que junta períodos ya subidos no se aplica',async()=>{
    const p=await importar(abrir,juntos,{extra:[{sold_on:'2026-12-19',pos_code:'COCA',qty_reported:1,period:'2026-12-19T22:56/2026-12-20T06:30'}]});
    const t=await texto(p);
    assert.match(t,/Períodos 370 - 1 a 371 - 1/);
    assert.match(t,/1 línea se cruza con períodos que ya subiste por separado/,t);
    assert.match(t,/1 líneas con producto \(2 unidades\)/,t);
    await p.context().close();
  });

  await prueba('ventas: sin la migración se importa como antes, sin período',async()=>{
    const p=await importar(abrir,filas371,{faltaColumna:true});
    const t=await texto(p);
    assert.match(t,/se guarda sin período hasta aplicar la actualización de Supabase/);
    assert.match(t,/1 con otra cantidad \(no se tocan\)/,t);
    await p.click('#invSalesRoot [data-sv="apply"]');
    await p.waitForFunction(()=>window.__SENT.hist,null,{timeout:5000});
    const sent=await p.evaluate(()=>window.__SENT);
    assert.ok(sent.apply.p_lines.every(l=>!('period' in l)),JSON.stringify(sent.apply.p_lines));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
