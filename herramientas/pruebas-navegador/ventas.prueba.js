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

function stub({faltaColumna=false,extra=[],jefa=false}={}){
  const producto=(id,code,name)=>({id,code,barcode:null,name,category:'Bebidas',brand:null,control_unit:'unidad',presentation:'',min_stock:6,
    tracks_expiry:false,receive_unit:null,receive_factor:1,attrs:{},active:true,version:1,created_at:'2026-09-01T12:00:00Z',stock:50,stock_detail:[],
    next_expiry:null,status:'ok',expiry:null});
  return `
    window.__ROLE='${jefa?'CHIEF':'ADMIN'}';${jefa?"window.__AREA='TIENDA';":''}
    ${faltaColumna?"window.__MISSING_COLUMNS=['period'];":''}
    window.XLSX={read:()=>({SheetNames:['S'],Sheets:{S:{}}}),utils:{sheet_to_json:()=>window.__XROWS}};
    window.__TABLES={
      inv_sales_lines:[{sold_on:'2026-12-19',pos_code:'COCA',qty_reported:5,period:'${P370}'},{sold_on:'2026-12-19',pos_code:'GAL',qty_reported:2,period:'${P370}'},...${JSON.stringify(extra)}],
      coffee_machine_codes:[{pos_code:'CAFE1'}],
      coffee_sales:[{sold_on:'2026-12-19',pos_code:'CAFE1',qty:9,amount:9000,description:'Café chico',period:'${P370}'}]
    };
    window.__SENT={};
    const base={control_unit:'unidad',active:true,refs:2,stock_total:100,low:0,out:0,expiring:0,expired:0,pending_adjustments:0,waste_month:0,open_count:false,locations:[]};
    const inv={...base,id:'${I1}',code:'tienda',name:'Tienda',area:'TIENDA'};
    const cig={...base,id:'cig-1',code:'cigarrillos',name:'Cigarrillos',area:'TIENDA',control_unit:'cajetilla'};
    window.__PRODS=${JSON.stringify([producto('p1','COCA','Bebida cola 1,5 L'),producto('p2','GAL','Galletas de vino')].map(x=>({...x,inventory_id:I1})))};
    window.__CREATED=[];
    window.__RPC={
      inv_my_role:()=>({role:'ADMIN',area:null}),
      inv_overview:()=>({inventories:[inv,cig],pending_total:0,server_time:new Date().toISOString()}),
      inv_list_products:a=>window.__PRODS.filter(x=>x.inventory_id===a.p_inventory_id),
      inv_save_product:a=>{
        if(a.p_product.code==='DUP')throw new Error('Ese código ya existe en el inventario Tienda.');
        window.__CREATED.push(a);
        const row={...window.__PRODS[0],id:'n'+window.__CREATED.length,code:a.p_product.code,name:a.p_product.name,category:a.p_product.category,stock:0,inventory_id:a.p_inventory_id};
        window.__PRODS.push(row);return row;
      },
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

  const nuevos=[...periodo371,
    fila('20/12/2026','COCA','BEBIDA COLA',2,3200),
    fila('20/12/2026','17303','LUCKY STRIKE RED HL 20',1,6000),
    fila('20/12/2026','214835','RED BULL TRADICIONAL LATA 473ML',2,5980),
    fila('20/12/2026','17242','HOT DOG SALSA',30,54640),
    fila('20/12/2026','DUP','PRODUCTO REPETIDO',1,1000),
    fila('20/12/2026','77777','CODIGO QUE NO QUIERO',4,4000),
    fila('20/12/2026','88888','MARLEY LATTE 9OZ',6,15000)];

  await prueba('ventas: el administrador crea los productos que faltan y sus ventas cuentan',async()=>{
    const p=await importar(abrir,nuevos);
    let t=await texto(p);
    assert.match(t,/1 líneas con producto \(2 unidades\)/,t);
    assert.match(t,/6 sin producto en Inventarios/,t);
    await p.click('#invSalesRoot [data-sv="create"]');
    await p.waitForSelector('#invSalesRoot [data-sv="create-go"]');
    t=await texto(p);
    assert.match(t,/6 códigos vendidos no existen en Inventarios/);
    assert.match(t,/5 de 6 marcados/);
    assert.match(t,/¿vaso de café\? Asócialo a su máquina/);
    assert.strictEqual(await p.$eval('#invSalesRoot .sv-cr:has(em) input[type=checkbox]',el=>el.checked),false);
    const fila_=code=>p.evaluate(c=>{
      const r=[...document.querySelectorAll('#invSalesRoot .sv-cr')].find(x=>x.innerText.includes('código '+c));
      return {inv:r.querySelector('select').value,cat:r.querySelector('input.inv-in').value,i:r.querySelector('input[type=checkbox]').dataset.crOn};
    },code);
    const lucky=await fila_('17303'),rb=await fila_('214835'),hd=await fila_('17242'),no=await fila_('77777');
    assert.deepStrictEqual([lucky.inv,lucky.cat],['cig-1','']);
    assert.deepStrictEqual([rb.inv,rb.cat],[I1,'Energéticas']);
    assert.strictEqual(hd.cat,'Hot dog');
    await p.click(`#invSalesRoot [data-cr-on="${no.i}"]`);
    assert.match(await texto(p),/4 de 6 marcados/);
    await p.fill(`#invSalesRoot [data-cr-cat="${lucky.i}"]`,'Cigarros');
    await p.click('#invSalesRoot [data-sv="create-go"]');
    await p.waitForSelector('#invSalesRoot [data-sv="apply"]',{timeout:8000});
    const created=await p.evaluate(()=>window.__CREATED);
    assert.strictEqual(created.length,3,JSON.stringify(created));
    const cLucky=created.find(c=>c.p_product.code==='17303');
    assert.deepStrictEqual([cLucky.p_inventory_id,cLucky.p_product.category,cLucky.p_product.name],['cig-1','Cigarros','LUCKY STRIKE RED HL 20']);
    assert.ok(!created.some(c=>c.p_product.code==='77777'));
    t=await texto(p);
    assert.match(t,/Se crearon 3 productos/,t);
    assert.match(t,/No se pudo crear 1 producto: PRODUCTO REPETIDO \(DUP\)/,t);
    assert.match(t,/4 líneas con producto \(35 unidades\)/,t);
    assert.match(t,/recién creado/);assert.doesNotMatch(t,/sin stock suficiente/,t);
    assert.match(t,/3 sin producto en Inventarios/,t);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('ventas: la jefa no ve el botón para crear productos',async()=>{
    const p=await importar(abrir,nuevos,{jefa:true});
    assert.match(await texto(p),/sin producto en Inventarios/);
    assert.strictEqual(await p.$('#invSalesRoot [data-sv="create"]'),null);
    await p.context().close();
  });
  await prueba('ventas: Tienda muestra el total y sub-pestañas por categoría',async()=>{
    const prod=(code,name,category)=>({id:'v'+code,code,barcode:null,name,category,brand:null,control_unit:'unidad',presentation:'',min_stock:0,tracks_expiry:false,
      receive_unit:null,receive_factor:1,attrs:{},active:true,version:1,created_at:'2026-09-01T12:00:00Z',stock:10,stock_detail:[],next_expiry:null,status:'ok',expiry:null,inventory_id:I1});
    const prods=[prod('COCA','Bebida cola 1,5 L','Bebidas'),prod('RB','Energética 250 ml','Energéticas'),prod('HD','Hot dog italiano','Hot dog'),
      prod('PROMO','Promo hot dog + bebida','Comida'),prod('SUELTO','Producto suelto',''),prod('CAFE1','Café chico','Café')];
    const h=(sold_on,pos_code,qty,amount)=>({sold_on,pos_code,qty,amount});
    const p=await abrir({antes:`
      window.__ROLE='ADMIN';
      window.__TABLES={coffee_machine_codes:[],coffee_machines:[],sales_history:${JSON.stringify([
        h('2026-12-18','COCA',4,8000),h('2026-12-18','RB',2,3000),h('2026-12-19','HD',3,6000),h('2026-12-19','PROMO',1,2500),h('2026-12-19','CAFE1',9,9000),h('2026-12-20','RB',1,1500)])}};
      const base={control_unit:'unidad',active:true,refs:2,stock_total:100,low:0,out:0,expiring:0,expired:0,pending_adjustments:0,waste_month:0,open_count:false,locations:[]};
      window.__RPC={
        inv_my_role:()=>({role:'ADMIN',area:null}),
        inv_overview:()=>({inventories:[{...base,id:'${I1}',code:'tienda',name:'Tienda',area:'TIENDA'}],pending_total:0,server_time:new Date().toISOString()}),
        inv_list_products:()=>${JSON.stringify(prods)}
      };`});
    await p.evaluate(()=>{window.showView('sales');window.scrollTo(0,0)});
    await p.waitForSelector('#salesRoot .sl-sub',{timeout:8000});
    const tabs=await p.$$eval('#salesRoot .sl-tabs.top button',els=>els.map(el=>el.textContent));
    assert.deepStrictEqual(tabs,['Tienda'],JSON.stringify(tabs));
    const subs=()=>p.$$eval('#salesRoot .sl-sub button',els=>els.map(el=>el.innerText.replace(/\s+/g,' ').trim()));
    assert.deepStrictEqual(await subs(),['Toda la tienda $21.000','Bebidas $8.000','Energéticas $4.500','Hot dog $8.500','Sin categoría —'],JSON.stringify(await subs()));
    // La cifra se anima al cambiar: se espera a que llegue al valor final.
    const vendido=async v=>{await p.waitForFunction(x=>document.querySelector('#salesRoot .sl-k.big b')?.textContent===x,v,{timeout:4000}).catch(()=>{});return p.$eval('#salesRoot .sl-k.big b',el=>el.textContent)};
    assert.strictEqual(await vendido('$21.000'),'$21.000');
    await p.click('#salesRoot .sl-sub button[data-v="Energéticas"]');
    assert.strictEqual(await vendido('$4.500'),'$4.500');
    assert.match(await p.$eval('#salesRoot .sl-sub button.on',el=>el.innerText),/Energéticas/);
    assert.match(await p.$eval('#salesRoot .sl-table',el=>el.innerText),/Energética 250 ml/);
    await p.click('#salesRoot .sl-sub button[data-v="Hot dog"]');
    const tabla=await p.$eval('#salesRoot .sl-table',el=>el.innerText);
    assert.match(tabla,/Hot dog italiano/);assert.match(tabla,/Promo hot dog/);assert.doesNotMatch(tabla,/Bebida cola/);
    await p.click('#salesRoot .sl-sub button[data-v=""]');
    assert.strictEqual(await vendido('$21.000'),'$21.000');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
  await prueba('ventas: el CSV del POS (dd/mm, cifras chilenas, más de 3.000 líneas) se lee bien y se manda por tramos',async()=>{
    // 21 días × 160 códigos = 3.360 líneas: el servidor recibe hasta 3.000 por vez.
    const dias=['30/11/2026',...Array.from({length:20},(_,i)=>`${String(i+1).padStart(2,'0')}/12/2026`)];
    const lineas=['Tienda;Fecha Contable;Codigo;Descripcion;Cantidad;Magnitud;Venta.Total.Neta;Venta.Total.Neta.Sin.Impuestos;IVA'];
    dias.forEach(d=>{
      lineas.push(`0001 Tienda Demo;${d} 00:00:00;COCA;BEBIDA COLA;${d.startsWith('01/12')?'1.200':'2'};0,00;1.290,00;1.084,00;206,00`);
      lineas.push(`0001 Tienda Demo;${d} 00:00:00;GAL;GALLETAS;1;0,00;990,00;832,00;158,00`);
      for(let k=0;k<158;k++)lineas.push(`0001 Tienda Demo;${d} 00:00:00;X${k};PRODUCTO DEMO ${k};1;0,00;500,00;420,00;80,00`);
    });
    lineas.push('TOTAL;;;;3.402;0,00;1.000.000,00;0,00;0,00');
    const p=await abrir({antes:stub()+"window.__APPLY=[];window.__HIST=[];window.__RPC.inv_apply_sales=a=>{window.__APPLY.push(a);return {applied_lines:a.p_lines.length,units_applied:a.p_lines.reduce((s,l)=>s+l.qty,0),already:0,changed:[],shortfalls:[{code:'COCA',name:'Bebida',date:a.p_lines[0].date,sold:1,applied:0}]}};window.__RPC.sales_history_save=a=>{window.__HIST.push(a);return {saved:a.p_lines.length}};"});
    await p.evaluate(()=>window.InventorySales.open());
    await p.waitForSelector('#svFile',{state:'attached',timeout:5000});
    assert.ok(/\.csv/.test(await p.$eval('#svFile',el=>el.accept)),'el selector no acepta .csv');
    await p.setInputFiles('#svFile',{name:'REPORTE_DE_VENTAS_POR_ARTICULO_20261220.csv',mimeType:'text/csv',buffer:Buffer.from(lineas.join('\r\n'))});
    await p.waitForSelector('#invSalesRoot [data-sv="apply"]',{timeout:8000});
    await p.click('#invSalesRoot [data-sv="apply"]');
    await p.waitForFunction(()=>window.__HIST.length>=2,null,{timeout:8000});
    const r=await p.evaluate(()=>({apply:window.__APPLY.map(a=>a.p_lines),hist:window.__HIST.map(a=>a.p_lines),ids:window.__APPLY.map(a=>a.p_request_id)}));
    assert.strictEqual(r.apply.length,2,'debían ser 2 tramos');
    assert.ok(r.apply.every(l=>l.length<=3000));
    assert.notStrictEqual(r.ids[0],r.ids[1]);
    const todas=r.hist.flat();
    assert.strictEqual(todas.length,3360);
    const fechas=[...new Set(todas.map(l=>l.date))].sort();
    assert.deepStrictEqual([fechas[0],fechas[fechas.length-1],fechas.length],['2026-11-30','2026-12-20',21]);
    // un día no queda partido entre dos tramos
    const d0=new Set(r.apply[0].map(l=>l.date)),d1=new Set(r.apply[1].map(l=>l.date));
    assert.ok([...d0].every(d=>!d1.has(d)));
    const coca=todas.find(l=>l.date==='2026-12-01'&&l.code==='COCA');
    assert.strictEqual(coca.qty,1200);
    assert.strictEqual(coca.amount,1290);
    const txt=await texto(p);
    assert.ok(/3\.360 líneas/.test(txt),txt.slice(0,300));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
  // Pantalla Ventas: tocar un día filtra la lista y cada producto se abre con su venta día por día.
  const dia=(code,d,base)=>{const wd=new Date(2026,11,d).getDay();return Math.max(0,base+(wd===5||wd===6?2:0)+((d*7+code.length*3)%3)-1)};
  const ventasMes=()=>{
    const precios={AZUL:5700,ROJO:4400,VAPER:12990};
    const base={AZUL:5,ROJO:7,VAPER:1};
    const rows=[];
    for(let d=1;d<=19;d++)Object.keys(precios).forEach(code=>{
      const q=code==='VAPER'&&d===16?0:dia(code,d,base[code]);
      if(q)rows.push({sold_on:`2026-12-${String(d).padStart(2,'0')}`,pos_code:code,qty:q,amount:q*precios[code]});
    });
    return rows;
  };
  const abrirVentas=async(movil)=>{
    const prod=(code,name,category)=>({id:'c'+code,code,barcode:null,name,category,brand:null,control_unit:'cajetilla',presentation:'',min_stock:0,tracks_expiry:false,
      receive_unit:null,receive_factor:1,attrs:{},active:true,version:1,created_at:'2026-09-01T12:00:00Z',stock:10,stock_detail:[],next_expiry:null,status:'ok',expiry:null,inventory_id:'cig-1'});
    const prods=[prod('AZUL','Cigarrillo Demo Azul 20','Cigarrillos'),prod('ROJO','Cigarrillo Demo Rojo 20','Cigarrillos'),prod('VAPER','Vaper Demo Menta','Vapers')];
    const p=await abrir({movil,antes:`
      window.__ROLE='ADMIN';
      window.__TABLES={coffee_machine_codes:[],coffee_machines:[],sales_history:${JSON.stringify(ventasMes())}};
      const base={control_unit:'cajetilla',active:true,refs:3,stock_total:30,low:0,out:0,expiring:0,expired:0,pending_adjustments:0,waste_month:0,open_count:false,locations:[]};
      window.__RPC={
        inv_my_role:()=>({role:'ADMIN',area:null}),
        inv_overview:()=>({inventories:[{...base,id:'cig-1',code:'cigarrillos',name:'Cigarrillos',area:'TIENDA'}],pending_total:0,server_time:new Date().toISOString()}),
        inv_list_products:()=>${JSON.stringify(prods)}
      };`});
    await p.evaluate(()=>{window.showView('sales');window.scrollTo(0,0)});
    await p.waitForSelector('#salesRoot .sl-table',{timeout:8000});
    return p;
  };
  const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:require('path').join(process.env.CAPTURAS,nombre)};
    if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot({...o,fullPage:true})};

  await prueba('ventas: tocar un día muestra lo vendido ese día y cada producto abre su mes',async()=>{
    const p=await abrirVentas(false);
    const tabla=()=>p.$eval('#salesRoot .sl-table',el=>el.innerText);
    assert.doesNotMatch(await tabla(),/Mostrando/);
    assert.match(await p.$eval('#salesRoot .sl-dsel',el=>el.innerText),/Mejor día/);
    // Miércoles 16-12: el vaper no se vendió; se compara con el miércoles 09-12.
    await p.click('#salesRoot .sl-dchart [data-sl="bar"][data-i="15"]');
    let t=await tabla();
    assert.match(t,/Mostrando el miércoles 16-12/,t);
    const az=dia('AZUL',16,5),az9=dia('AZUL',9,5),ro=dia('ROJO',16,7);
    const total=az*5700+ro*4400;
    assert.ok(t.includes('$'+total.toLocaleString('es-CL')),t);
    assert.match(t,/contra el mié 09-12/,t);
    const fila=code=>p.$eval(`#salesRoot .sl-r[data-code="${code}"]`,el=>el.innerText.replace(/\s+/g,' '));
    const fAzul=await fila('AZUL');
    assert.ok(fAzul.includes(`${az9} el mié 09`),fAzul);
    assert.match(fAzul,/por día/);
    assert.strictEqual(await p.$('#salesRoot .sl-r[data-code="VAPER"]'),null);
    assert.match(t,/1 producto que se vende en el mes no se vendió este día/,t);
    await foto(p,'ventas-dia.png','#salesRoot .sl-table');
    // Se abre un producto: su mes día por día con el 16 marcado y el promedio por día de la semana.
    await p.click('#salesRoot .sl-r[data-code="AZUL"]');
    await p.waitForSelector('#salesRoot .sl-pp[data-pp="AZUL"]');
    assert.strictEqual(await p.$eval('#salesRoot .sl-r[data-code="AZUL"]',el=>el.getAttribute('aria-expanded')),'true');
    const panel=await p.$eval('#salesRoot .sl-pp',el=>el.innerText.replace(/\s+/g,' '));
    assert.match(panel,/Diciembre 2026 día por día · unidades/,panel);
    assert.match(panel,/Promedio por día de la semana/,panel);
    assert.strictEqual(await p.$$eval('#salesRoot .sl-pp .sl-pc',els=>els.length),19);
    assert.strictEqual(await p.$eval('#salesRoot .sl-pp .sl-pc.sel',el=>el.dataset.i),'15');
    assert.strictEqual(await p.$$eval('#salesRoot .sl-wk em.hi',els=>els.map(el=>el.innerText.split('\n')[0]).join(',')),'Vi,Sá');
    await foto(p,'ventas-dia-producto.png','#salesRoot .sl-table');
    await foto(p,'ventas-pantalla.png');
    // Tocar una barra del producto cambia el día de toda la lista; las flechas avanzan.
    await p.click('#salesRoot .sl-pp .sl-pc[data-i="17"]');
    assert.match(await tabla(),/Mostrando el viernes 18-12/);
    assert.ok(await p.$('#salesRoot .sl-pp[data-pp="AZUL"] .sl-pc.sel[data-i="17"]'));
    await p.click('#salesRoot [data-sl="step"][data-d="1"]');
    assert.match(await tabla(),/Mostrando el sábado 19-12/);
    assert.ok(await p.$eval('#salesRoot [data-sl="step"][data-d="1"]',el=>el.disabled));
    // Con el teclado también se abre y se cierra.
    await p.focus('#salesRoot .sl-r[data-code="AZUL"]');
    await p.keyboard.press('Enter');
    assert.strictEqual(await p.$('#salesRoot .sl-pp'),null);
    // «Ver todo el mes» vuelve a la lista de siempre.
    await p.click('#salesRoot [data-sl="all"]');
    t=await tabla();
    assert.doesNotMatch(t,/Mostrando/);
    assert.match(t,/Vaper Demo Menta/);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('ventas: en el celular el día y el producto abierto se leen sin desbordar',async()=>{
    const p=await abrirVentas(true);
    await p.click('#salesRoot .sl-dchart [data-sl="bar"][data-i="15"]');
    await p.click('#salesRoot .sl-r[data-code="ROJO"]');
    await p.waitForSelector('#salesRoot .sl-pp');
    const ancho=await p.evaluate(()=>({doc:document.documentElement.scrollWidth,win:window.innerWidth,pp:document.querySelector('#salesRoot .sl-pp').scrollWidth,ppw:document.querySelector('#salesRoot .sl-pp').clientWidth}));
    assert.ok(ancho.doc<=ancho.win&&ancho.pp<=ancho.ppw,JSON.stringify(ancho));
    await foto(p,'ventas-movil.png','#salesRoot .sl-table');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
