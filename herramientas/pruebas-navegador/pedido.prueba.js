// Inventarios › Pedido sugerido: venta sin quiebres, días a cubrir (fiestas), catálogo del
// proveedor pegado del portal, tope de plata, copiar para el portal, revisar el carro y
// comparar lo que llegó con lo pedido. Datos ficticios; el reloj está en 2026-12-20.
// Con CAPTURAS=<carpeta> guarda capturas de las pantallas.
'use strict';
const assert=require('assert');
const path=require('path');

const I1='22222222-2222-4222-8222-222222222222';
const P={azul:'bbbbbbbb-0000-4000-8000-000000000001',rojo:'bbbbbbbb-0000-4000-8000-000000000002',sc:'bbbbbbbb-0000-4000-8000-000000000003',
  menta:'bbbbbbbb-0000-4000-8000-000000000004',tab:'bbbbbbbb-0000-4000-8000-000000000005'};
function addDays(iso,n){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}

function datos(extra=false){
  const today='2026-12-20';
  const prod=(id,code,name,extra={})=>({id,code,barcode:null,name,category:'Cigarrillos',brand:null,control_unit:'cajetilla',presentation:'',
    min_stock:0,tracks_expiry:false,receive_unit:'cartón',receive_factor:10,attrs:{},active:true,version:1,created_at:'2026-09-01T12:00:00Z',
    stock:0,stock_detail:[],next_expiry:null,status:'ok',expiry:null,...extra});
  const products=[
    prod(P.azul,'CAZ20','CIGARRILLO DEMO AZUL HL 20',{stock:0,status:'out'}),
    prod(P.rojo,'CRO20','CIGARRILLO DEMO ROJO HL 20',{stock:30}),
    prod(P.sc,'CSC20','CIGARRILLO DEMO AZUL SC 20',{stock:12}),
    prod(P.menta,'CME10','CIGARRILLO DEMO MENTA HL 10',{stock:10,receive_factor:20}),
    prod(P.tab,'TAB01','TABACO DEMO PICADO',{stock:1,control_unit:'unidad',receive_unit:null,receive_factor:1})
  ];
  if(extra)products.push(
    prod('cccccccc-0000-4000-8000-000000000001','BEB15','BEBIDA COLA 1,5 L',{category:'Bebidas',control_unit:'unidad',receive_unit:'paquete',receive_factor:6,stock:0}),
    prod('cccccccc-0000-4000-8000-000000000002','AGU50','AGUA SIN GAS 500 ML',{category:'Bebidas',control_unit:'unidad',receive_unit:'paquete',receive_factor:12,stock:6}),
    prod('cccccccc-0000-4000-8000-000000000003','ENE47','ENERGÉTICA LATA 473 ML',{category:'Bebidas',control_unit:'unidad',receive_unit:'paquete',receive_factor:24,stock:40}),
    prod('cccccccc-0000-4000-8000-000000000004','PAP11','PAPAS FRITAS 110 G',{category:'Snacks',control_unit:'unidad',receive_unit:'caja',receive_factor:12,stock:4}),
    prod('cccccccc-0000-4000-8000-000000000005','GAL01','GALLETAS DE VINO',{category:'Snacks',control_unit:'unidad',receive_unit:'caja',receive_factor:24,stock:30}),
    prod('cccccccc-0000-4000-8000-000000000006','LEC20','LECHE CHOCOLATE 200 ML',{category:'Lácteos',control_unit:'unidad',receive_unit:'bandeja',receive_factor:24,stock:14}));
  const venta={CAZ20:[15,4900],CRO20:[8,4900],CSC20:[6,4300],CME10:[3,3000],TAB01:[0.5,7900],...(extra?{BEB15:[14,2290],AGU50:[11,990],ENE47:[6,1990],PAP11:[5,1890],GAL01:[3,1190],LEC20:[6,890]}:{})};
  const rows=[],applied=[];
  for(let i=1;i<=28;i++){
    const d=addDays(today,-i);
    Object.entries(venta).forEach(([code,[q,price]])=>{
      // El azul se agotó hace 6 días: esos días no vendió nada.
      if(code==='CAZ20'&&i<=6)return;
      const qty=code==='TAB01'?(i%2?1:0):q;if(!qty)return;
      rows.push({sold_on:d,pos_code:code,qty,amount:qty*price});
      const id=products.find(p=>p.code===code).id;
      applied.push({product_id:id,sold_on:d,qty_applied:qty});
    });
  }
  const moves=Object.values(P).map((id,k)=>({id:`m${k}`,product_id:id,kind:'opening',qty:500,reason:null,created_at:'2026-09-01T12:00:00Z',reverses_id:null}));
  const linea=(code,qty)=>({product_code:code,product_name:products.find(p=>p.code===code).name,qty_input:qty/10,input_unit:'cartón',factor:10,qty_base:qty});
  const receipts=[
    {id:'r1',supplier:'Tabacalera Demo',received_on:'2026-12-03',status:'confirmed',lines:[linea('CAZ20',100),linea('CRO20',60)]},
    {id:'r2',supplier:'Tabacalera Demo',received_on:'2026-12-10',status:'confirmed',lines:[linea('CAZ20',100),linea('CSC20',50)]},
    {id:'r3',supplier:'Tabacalera Demo',received_on:'2026-12-17',status:'confirmed',lines:[linea('CRO20',60),linea('CSC20',30)]}
  ];
  if(extra)receipts.push(
    {id:'r4',supplier:'Bebidas Demo',received_on:'2026-12-12',status:'confirmed',lines:[linea('BEB15',60),linea('AGU50',48),linea('ENE47',48)]},
    {id:'r5',supplier:'Bebidas Demo',received_on:'2026-12-16',status:'confirmed',lines:[linea('BEB15',60)]},
    {id:'r6',supplier:'Snacks Demo',received_on:'2026-12-08',status:'confirmed',lines:[linea('PAP11',36),linea('GAL01',48)]},
    {id:'r7',supplier:'Lácteos Demo',received_on:'2026-12-15',status:'confirmed',lines:[linea('LEC20',48)]},
    {id:'r8',supplier:'Lácteos Demo',received_on:'2026-12-18',status:'confirmed',lines:[linea('LEC20',24)]});
  return {products,rows,applied,moves,receipts};
}

function stub(extra=false){
  const d=datos(extra);
  return `
    window.__ROLE='ADMIN';
    window.__TABLES={sales_history:${JSON.stringify(d.rows)},inv_movements:${JSON.stringify(d.moves)},inv_sales_lines:${JSON.stringify(d.applied)}};
    window.__CLIP=[];
    try{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:t=>{window.__CLIP.push(t);return Promise.resolve()}}})}catch(e){}
    const inv={id:'${I1}',code:'cigarros',name:'Cigarrillos',area:'TIENDA',control_unit:'cajetilla',active:true,expiry_alert_days:10,auto_approve_max_abs:0,
      refs:5,stock_total:53,low:0,out:1,expiring:0,expired:0,pending_adjustments:0,waste_month:0,open_count:false,locations:[{id:'loc1',name:'Mueble',active:true}]};
    window.__RPC={
      inv_my_role:()=>({role:'ADMIN',area:null}),
      inv_overview:()=>({inventories:[inv],pending_total:0,server_time:new Date().toISOString()}),
      inv_list_products:()=>${JSON.stringify(d.products)},
      inv_list_receipts:()=>${JSON.stringify(d.receipts)},
      inv_list_movements:()=>[],
      inv_report_waste:()=>({total:0,by_reason:[],by_product:[]}),
      inv_report_shortages:()=>[],
      inv_list_adjustments:()=>[]
    };`;
}

// Lo que se copia del portal del proveedor (formato del portal: nombre, código, precio, cantidades).
const item=(name,ref,price,qty,sug,off)=>`favorite_border\n${off?'NO DISPONIBLE\n':''}${name}\n${ref}\nPrecio unitario:\n$${price.toLocaleString('es-CL')}\n${qty?`$${(price*qty).toLocaleString('es-CL')}\n`:''}remove_circle\n${qty}\nadd_circle\n${sug?`Cantidad sugerida: ${sug}\n`:''}Informa tu stock\nCartones\n-\nCajetillas\n-`;
const portal=q=>['Todos Productos',
  item('Demo Azul 20s','PM-00090001',44000,q[0],6),
  item('Demo Rojo 20s','PM-00090002',44000,q[1],3),
  item('Demo Patterson Azul (Blando) 20s','PM-00090003',38500,q[2],4),
  item('Demo Menta 10s','PM-00090004',52000,q[3],1),
  item('Demo Tabaco Picado','PM-00090005',6900,q[4],2),
  item('Demo Papelillo x25','PM-00090006',12000,0,1,true)].join('\n');

const ir=(p,v)=>p.evaluate(x=>{window.showView(x);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(400));
const marca=p=>p.evaluate(()=>{const h=document.querySelector('.brand h1');if(h)h.textContent='Estación Demo';document.querySelectorAll('.brand img').forEach(i=>i.style.display='none')});
const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:path.join(process.env.CAPTURAS,nombre)};
  if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot(o)};
const texto=p=>p.locator('#inventoryRoot').innerText();

async function abrirPedido(abrir,{movil=false,ordenes=true,esquema}={}){
  const semilla=require('./semilla.js')();
  // Un pedido copiado el 15-12 para comparar con la recepción del 17-12.
  if(ordenes)semilla.supplierOrders={'tabacalera demo':{date:'2026-12-15',name:'Tabacalera Demo',lines:{CRO20:{name:'CIGARRILLO DEMO ROJO HL 20',qty:60},CSC20:{name:'CIGARRILLO DEMO AZUL SC 20',qty:40}}}};
  const p=await abrir({antes:stub(),estado:semilla,movil,esquema});
  await ir(p,'inventory');
  await p.waitForSelector('#inventoryRoot [data-go="ped"]',{timeout:6000});
  await p.click('#inventoryRoot [data-go="ped"]');
  await p.waitForSelector('#inventoryRoot .po-g',{timeout:6000});
  await marca(p);
  return p;
}

module.exports=async function({abrir,prueba}){
  await prueba('pedido sugerido: quiebres, fiestas y lo que llegó contra lo pedido',async()=>{
    const p=await abrirPedido(abrir);
    let txt=await texto(p);
    assert.ok(/1 producto estuvo agotado algunos días/.test(txt),txt.slice(600,2400));
    assert.ok(/con quiebres 11,8/.test(txt),'el azul debería mostrar la venta con quiebres (330/28)');
    assert.ok(/Se vienen Navidad y Año Nuevo/.test(txt),'falta el aviso de fiestas');
    assert.ok(/Llegó el 17-12: 1 de 2 como se pidió/.test(txt),txt.slice(0,2000));
    assert.ok(/pedido 40 · llegó 30/.test(txt),'falta la diferencia del azul SC');
    // Hasta la entrega (7+1 días): azul 15 × 8 = 120 → 12 cartones.
    const antes=await p.$eval('#inventoryRoot .po-li',r=>r.innerText);
    assert.ok(/12 cartones de 10/.test(antes),antes);
    await foto(p,'1-pedido-quiebres.png');
    await p.click('#inventoryRoot .po-fest [data-po-cover="14"]');
    await p.waitForTimeout(300);
    txt=await texto(p);
    assert.ok(!/Se vienen Navidad/.test(txt),'el aviso se va al elegir 14 días');
    assert.ok(/21 cartones de 10/.test(txt),'azul para 14 días: 15 × 14 = 210');
    assert.strictEqual(await p.evaluate(()=>localStorage.getItem('sc.pedido.cobertura')),'14');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('pedido sugerido: catálogo del portal, tope, copiar para el portal y revisar el carro',async()=>{
    const p=await abrirPedido(abrir,{ordenes:false});
    await p.click('#inventoryRoot [data-po-cover="14"]');
    await p.waitForTimeout(250);
    await p.click('#inventoryRoot [data-po-cat]');
    await p.waitForSelector('#poCatText');
    await p.fill('#poCatText',portal([0,0,0,0,0]));
    await foto(p,'2-pegar-catalogo.png','#invMdl');
    await p.click('#invMdl [data-po-catread]');
    await p.waitForSelector('#invMdl [data-po-link]');
    const links=await p.$$eval('#invMdl [data-po-link]',s=>s.map(x=>x.value));
    // Azul, Rojo, Blando = SC, Menta 10s y el tabaco se emparejan solos; el papelillo no lo vendo.
    assert.deepStrictEqual(links,[...Object.values(P),'']);
    await foto(p,'3-emparejar-catalogo.png','#invMdl');
    await p.click('#invMdl [data-po-catsave]');
    await p.waitForTimeout(400);
    const st=await p.evaluate(()=>window.ShiftControlState.get().supplierCatalogs);
    const cat=st['tabacalera demo'];
    assert.ok(cat&&cat.items.length===6&&cat.ivaCost,JSON.stringify(st).slice(0,300));
    assert.strictEqual(cat.items[2].productId,P.sc);
    let txt=await texto(p);
    assert.ok(/5 de 6 en catálogo/.test(txt),txt.slice(0,1500));
    assert.ok(/Demo Azul 20s · PM-00090001/.test(txt),'falta el nombre y código del portal');
    assert.ok(/Pagas\s+\$[\d.]+/.test(txt)&&/Ganas\s+\$[\d.]+/.test(txt)&&/Total\s+\$/i.test(txt),'faltan lo que se paga y la ganancia');
    await foto(p,'4-pedido-catalogo.png');
    // Tope de plata.
    await p.fill('#inventoryRoot [data-po-cap]','1500000');
    await p.press('#inventoryRoot [data-po-cap]','Enter');
    await p.waitForTimeout(300);
    txt=await texto(p);
    assert.ok(/Recortado de \$[\d.]+ a \$1\.[\d.]+: se sacaron \d+ cajas? de los que más días alcanzan/.test(txt),txt.match(/Recortado.*|No alcanza.*/)?.[0]||txt.slice(-800));
    await foto(p,'5-tope.png','#inventoryRoot .po-det');
    // Copiar para el portal: en su orden, con los 0, y queda guardado para la recepción.
    await p.click('#inventoryRoot [data-po-portal]');
    await p.waitForTimeout(300);
    const clip=await p.evaluate(()=>window.__CLIP.slice(-1)[0]||'');
    const lineas=clip.split('\n');
    assert.strictEqual(lineas.length,6,clip);
    assert.ok(/^Demo Azul 20s \(PM-00090001\): \d+$/.test(lineas[0]),clip);
    assert.strictEqual(lineas[5],'Demo Papelillo x25 (PM-00090006): 0');
    const ord=await p.evaluate(()=>window.ShiftControlState.get().supplierOrders?.['tabacalera demo']);
    assert.ok(ord&&ord.date==='2026-12-20'&&ord.lines.CAZ20,JSON.stringify(ord));
    txt=await texto(p);
    assert.ok(/Pedido copiado el 20-12/.test(txt),'falta el aviso de pedido copiado');
    // Revisar el carro: el azul con 10 cartones de más.
    const sug=await p.evaluate(()=>window.InventoryOrder.state.result.items.find(i=>i.code==='CAZ20').packs);
    await p.click('#inventoryRoot [data-po-cart]');
    await p.waitForSelector('#poCartText');
    const az=sug+10;
    const r=await p.evaluate(()=>{const it=window.InventoryOrder.state.result.items;const q=c=>it.find(i=>i.code===c)?.packs??it.find(i=>i.code===c)?.qty??0;return ['CAZ20','CRO20','CSC20','CME10','TAB01'].map(q)});
    await p.fill('#poCartText',portal([az,r[1],r[2],r[3],r[4]]));
    await p.click('#invMdl [data-po-cartread]');
    await p.waitForTimeout(200);
    const out=await p.locator('#poCartOut').innerText();
    assert.ok(/Mucho más de lo sugerido/.test(out)&&new RegExp(`Pusiste ${az} · sugerido ${sug}`).test(out),out);
    assert.ok(/\$440\.000 de más/.test(out),out);
    await foto(p,'6-revisar-carro.png','#invMdl');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('pedido sugerido: tablero con varios proveedores, elegir uno abre su pedido',async()=>{
    const semilla=require('./semilla.js')();
    semilla.productCosts={'cccccccc-0000-4000-8000-000000000001':'1600|2026-12-01||','cccccccc-0000-4000-8000-000000000002':'560|2026-12-01||','cccccccc-0000-4000-8000-000000000003':'1250|2026-12-01||','cccccccc-0000-4000-8000-000000000004':'1100|2026-12-01||','cccccccc-0000-4000-8000-000000000005':'700|2026-12-01||','cccccccc-0000-4000-8000-000000000006':'520|2026-12-01||'};
    semilla.supplierCatalogs={'tabacalera demo':{name:'Tabacalera Demo',ivaCost:true,updated:'2026-12-20',items:[
      {ref:'PM-00090001',name:'Demo Azul 20s',price:44000,productId:P.azul},{ref:'PM-00090002',name:'Demo Rojo 20s',price:44000,productId:P.rojo},{ref:'PM-00090003',name:'Demo Patterson Azul (Blando) 20s',price:38500,prev:35000,since:'2026-12-15',productId:P.sc}]}};
    const p=await abrir({antes:stub(true),estado:semilla});
    await ir(p,'inventory');
    await p.waitForSelector('#inventoryRoot [data-go="ped"]',{timeout:6000});
    await p.click('#inventoryRoot [data-go="ped"]');
    await p.waitForSelector('#inventoryRoot .po-tile',{timeout:6000});
    await marca(p);
    await p.click('#inventoryRoot [data-po-cover="14"]');await p.waitForTimeout(250);
    const tiles=await p.$$eval('#inventoryRoot .po-tile',t=>t.map(x=>x.querySelector('.po-th b').textContent));
    assert.ok(tiles.length===5&&tiles[4]==='Sin proveedor'&&tiles.includes('Bebidas Demo')&&tiles.includes('Snacks Demo'),JSON.stringify(tiles));
    await foto(p,'8-tablero.png');
    await p.click('#inventoryRoot [data-po-sel="bebidas demo"]');await p.waitForTimeout(250);
    const det=await p.locator('#inventoryRoot .po-det').innerText();
    assert.ok(/Enviar a Bebidas Demo/.test(det)&&/BEBIDA COLA 1,5 L/.test(det)&&!/CIGARRILLO/.test(det),det.slice(0,600));
    assert.ok(await p.$eval('#inventoryRoot [data-po-sel="bebidas demo"]',b=>b.classList.contains('on')));
    await foto(p,'9-tablero-bebidas.png');
    await p.click('#inventoryRoot [data-po-sel="tabacalera demo"]');await p.waitForTimeout(250);
    assert.ok(/Subieron 1 precio en el catálogo/.test(await p.locator('#inventoryRoot .po-side').innerText()));
    await p.click('#inventoryRoot [data-po-prices]');
    await p.waitForSelector('#inventoryRoot [data-si-sec-now="prices"]',{timeout:6000});
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('pedido sugerido en el celular: catálogo y tope',async()=>{
    const semilla=require('./semilla.js')();
    semilla.supplierCatalogs={'tabacalera demo':{name:'Tabacalera Demo',ivaCost:true,updated:'2026-12-20',items:[
      {ref:'PM-00090001',name:'Demo Azul 20s',price:44000,productId:P.azul},{ref:'PM-00090002',name:'Demo Rojo 20s',price:44000,productId:P.rojo}]}};
    const p=await abrir({antes:stub(),estado:semilla,movil:true});
    await ir(p,'inventory');
    await p.waitForSelector('#inventoryRoot [data-go="ped"]',{timeout:6000});
    await p.click('#inventoryRoot [data-go="ped"]');
    await p.waitForSelector('#inventoryRoot .po-g',{timeout:6000});
    await marca(p);
    const txt=await texto(p);
    assert.ok(/2 de 2 en catálogo/.test(txt)&&/Demo Azul 20s · PM-00090001/.test(txt),txt.slice(0,1500));
    await foto(p,'7-celular.png');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
