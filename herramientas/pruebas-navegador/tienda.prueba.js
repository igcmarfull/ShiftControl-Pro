// Inventarios › Números de tienda (margen, venta perdida, vencimientos, plata parada, mermas, conteo rápido, costos).
// Cliente falso: stub-admin.js con window.__RPC y window.__TABLES. El reloj del navegador está en 2026-12-20.
'use strict';
const assert=require('assert');

const ir=(p,vista)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},vista).then(()=>p.waitForTimeout(400));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());

const I1='11111111-1111-4111-8111-111111111111';
const P={agua:'aaaaaaaa-0000-4000-8000-000000000001',coca:'aaaaaaaa-0000-4000-8000-000000000002',gal:'aaaaaaaa-0000-4000-8000-000000000003',chicle:'aaaaaaaa-0000-4000-8000-000000000004'};

function addDays(iso,n){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}

function datos(){
  const today='2026-12-20';
  const producto=(id,code,name,extra={})=>({id,code,barcode:null,name,category:'Bebidas',brand:null,control_unit:'unidad',presentation:'',
    min_stock:6,tracks_expiry:false,receive_unit:null,receive_factor:1,attrs:{},active:true,version:1,created_at:'2026-09-01T12:00:00Z',
    stock:20,stock_detail:[],next_expiry:null,status:'ok',expiry:null,...extra});
  const products=[
    producto(P.agua,'AGUA','Agua sin gas 500 ml',{stock:0,status:'out',barcode:'100002'}),
    producto(P.coca,'COCA','Bebida cola 1,5 L',{stock:40}),
    producto(P.gal,'GAL','Galletas de vino',{category:'Snacks',tracks_expiry:true,stock:30,next_expiry:'2026-12-28',expiry:'soon',
      stock_detail:[{location:'Bodega',lot_id:'l1',lot_code:'L-1',expires_on:'2026-12-28',qty:30}]}),
    producto(P.chicle,'CHI','Chicle menta',{category:'Dulces',stock:50})
  ];
  const rows=[],applied=[];
  for(let i=1;i<=90;i++){
    const d=addDays(today,-i);
    rows.push({sold_on:d,pos_code:'COCA',qty:4,amount:4*1600});
    rows.push({sold_on:d,pos_code:'GAL',qty:1,amount:900});
    if(i>6){rows.push({sold_on:d,pos_code:'AGUA',qty:3,amount:3*700});applied.push({product_id:P.agua,sold_on:d,qty_applied:3})}
    applied.push({product_id:P.coca,sold_on:d,qty_applied:4},{product_id:P.gal,sold_on:d,qty_applied:1});
  }
  const moves=[
    ...Object.values(P).map((id,k)=>({id:`m${k}`,product_id:id,kind:'opening',qty:200,reason:null,created_at:'2026-09-01T12:00:00Z',reverses_id:null})),
    {id:'w1',product_id:P.gal,kind:'waste',qty:-5,reason:'Vencimiento',created_at:'2026-12-10T15:00:00Z',reverses_id:null},
    {id:'w2',product_id:P.coca,kind:'waste',qty:-2,reason:'Daño',created_at:'2026-12-12T15:00:00Z',reverses_id:null}
  ];
  const counts=[
    {id:'q1',counted_at:'2026-12-19T11:00:00Z',slot:'2026-12-19 M',counted_by_name:'Ana',lines:[{product_id:P.coca,qty:48}]},
    {id:'q2',counted_at:'2026-12-19T19:00:00Z',slot:'2026-12-19 T',counted_by_name:'Bea',lines:[{product_id:P.coca,qty:43}]}
  ];
  return {products,rows,applied,moves,counts};
}

function stub({missing=false}={}){
  const d=datos();
  return `
    window.__ROLE='ADMIN';
    window.__TABLES={sales_history:${JSON.stringify(d.rows)},inv_movements:${JSON.stringify(d.moves)},inv_sales_lines:${JSON.stringify(d.applied)}${missing?'':`,inv_quick_counts:${JSON.stringify(d.counts)}`}};
    window.__QC_SENT=[];window.__QC_CFG=[];
    const inv={id:'${I1}',code:'tienda',name:'Tienda',area:'TIENDA',control_unit:'unidad',active:true,expiry_alert_days:10,auto_approve_max_abs:0,
      refs:4,stock_total:140,low:0,out:1,expiring:1,expired:0,pending_adjustments:0,waste_month:7,open_count:false,locations:[{id:'loc1',name:'Bodega',active:true}]};
    window.__RPC={
      inv_my_role:()=>({role:'ADMIN',area:null}),
      inv_overview:()=>({inventories:[inv],pending_total:0,server_time:new Date().toISOString()}),
      inv_list_products:()=>${JSON.stringify(d.products)},
      inv_list_movements:()=>[],
      inv_report_waste:()=>({total:0,by_reason:[],by_product:[]}),
      inv_report_shortages:()=>[],
      inv_list_adjustments:()=>[]
    };
    ${missing?'window.__RPC_MISSING=true;':`
    window.__RPC.inv_quick_count_today=()=>({active:true,slot:'2026-12-20 M',
      products:[{id:'${P.coca}',code:'COCA',name:'Bebida cola 1,5 L',inventory:'Tienda',unit:'unidad',fixed:true},{id:'${P.gal}',code:'GAL',name:'Galletas de vino',inventory:'Tienda',unit:'unidad',fixed:false}],
      config:{active:true,fixed_products:['${P.coca}'],rotate_inventories:['${I1}'],rotate_count:4}});
    window.__RPC.inv_quick_count_submit=a=>{window.__QC_SENT.push(a);return {id:'q3',counted_at:new Date().toISOString(),slot:'2026-12-20 M',already:false}};
    window.__RPC.inv_quick_count_config_save=a=>{window.__QC_CFG.push(a);return window.__RPC.inv_quick_count_today()};`}
  `;
}

async function abrirTienda(abrir,opts={}){
  const semilla=require('./semilla.js')();
  semilla.productCosts=opts.costs||{[P.coca]:'1000|2026-08-01||',[P.gal]:'500|2026-08-01||'};
  if(opts.catalogs)semilla.supplierCatalogs=opts.catalogs;
  const p=await abrir({antes:stub(opts),estado:semilla,esquema:opts.esquema});
  await ir(p,'inventory');
  await p.waitForSelector('#inventoryRoot [data-go="num"]',{timeout:5000});
  await p.click('#inventoryRoot [data-go="num"]');
  await p.waitForTimeout(500);
  return p;
}
// Factura ficticia (la misma de invoice-cost-calc.test.js).
const FACTURA=`Proveedor de Prueba S.A.                                           R.U.T.: 76.000.000-0
Factura Electronica
Nº 1234567
Fecha de Emisión: 09-10-2026
Item      Tipo Cod.     Código       Nombre Item          Cantidad    Un.     Precio Unit.      Descto.      Recargo      Monto
   0001             0        100001    Gaseosa Cola PT1,5 x 6           4       PAC            7.000         7.000        3.000       24.000
   0002             0        100002    Agua Mineral PT600 x 12          3       PAC            5.000         3.000        2.000       14.000
   0003             0        100003    Gaseosa Light LT350 pack x 1*6   2       PAC            3.000         0            600          6.600
Impuestos Adicionales
        (18.00 %)                      ILA (10.00 %)
        $ 5.000                         $ 2.440
                                      Monto Exento             $                                      0
                                      Monto Neto               $                                 44.600
                                      IVA (19.00%)             $                                  8.474
                                      Total                    $                                 60.514
                                      Total a Pagar            $`;
const sec=async(p,k)=>{await p.click(`#inventoryRoot [data-si-sec="${k}"]`);await p.waitForTimeout(250);return p.locator('#inventoryRoot').innerText()};

module.exports=async function({abrir,prueba}){
  await prueba('números de tienda: las 7 secciones abren con datos y sin errores',async()=>{
    const p=await abrirTienda(abrir);
    let txt=await p.locator('#inventoryRoot').innerText();
    assert.ok(/Margen de la tienda/i.test(txt),txt.slice(0,1500));
    assert.ok(/Bebida cola/.test(txt),'falta el producto en el ranking');
    txt=await sec(p,'lost');
    assert.ok(/Agua sin gas/.test(txt),'el agua sin stock debería salir como venta perdida');
    txt=await sec(p,'expiry');
    assert.ok(/Galletas de vino/.test(txt),'faltan las galletas por vencer');
    txt=await sec(p,'idle');
    assert.ok(/Chicle menta/.test(txt),'el chicle sin ventas es plata parada');
    txt=await sec(p,'waste');
    assert.ok(/Vencido/.test(txt)&&/Roto o dañado/.test(txt),txt.slice(0,600));
    txt=await sec(p,'count');
    assert.ok(/Contar ahora/.test(txt),txt.slice(0,400));
    txt=await sec(p,'costs');
    assert.ok(/Agua sin gas/.test(txt));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('números de tienda: precio sugerido cuando sube el costo (factura y catálogo)',async()=>{
    const p=await abrirTienda(abrir,{
      costs:{[P.coca]:'1150|2026-12-05|1000|2026-08-01',[P.gal]:'500|2026-08-01||'},
      catalogs:{'snacks demo':{name:'Snacks Demo',ivaCost:false,updated:'2026-12-12',items:[{ref:'SD-10001',name:'Galletas vino x1',price:714,prev:595,since:'2026-12-12',productId:P.gal}]}}
    });
    await p.evaluate(()=>{const h=document.querySelector('.brand h1');if(h)h.textContent='Estación Demo';document.querySelectorAll('.brand img').forEach(i=>i.style.display='none')});
    let txt=await p.locator('#inventoryRoot').innerText();
    assert.ok(/Ver precio sugerido/i.test(txt),'el margen debería llevar al precio sugerido');
    txt=await sec(p,'prices');
    assert.ok(/Bebida cola 1,5 L/.test(txt)&&/Galletas de vino/.test(txt),txt.slice(0,1500));
    assert.ok(/catálogo · Snacks Demo/.test(txt)&&/factura/.test(txt));
    // Cola: costo 1.000 → 1.150, precio 1.600 neto (margen 37,5 %): sugerido 1.150/0,625×1,19 = 2.189,6 → $2.190.
    assert.ok(/\$2\.190/.test(txt),'falta el precio sugerido de la cola');
    if(process.env.CAPTURAS)await p.screenshot({path:require('path').join(process.env.CAPTURAS,'precio-sugerido.png')});
    await p.click('#inventoryRoot [data-si-target="0.3"]');await p.waitForTimeout(200);
    txt=await p.locator('#inventoryRoot').innerText();
    assert.ok(/30 %/.test(txt));
    await p.evaluate(()=>{window.__CLIP='';navigator.clipboard.writeText=t=>{window.__CLIP=t;return Promise.resolve()}});
    await p.click('#inventoryRoot [data-si-copyp]');await p.waitForTimeout(150);
    const clip=await p.evaluate(()=>window.__CLIP);
    assert.ok(/^Bebida cola 1,5 L \(COCA\): \$[\d.]+$/m.test(clip)&&/Galletas de vino \(GAL\)/.test(clip),clip);
    await p.click(`#inventoryRoot [data-si-done="${P.coca}"]`);await p.waitForTimeout(250);
    txt=await p.locator('#inventoryRoot').innerText();
    assert.ok(!/Bebida cola 1,5 L/.test(txt.split('Precios para subir')[1]||''),'la cola debería salir de la lista');
    const st=await estado(p);
    assert.ok(/^factura\|115000\|2026-12-05$/.test(st.priceDone[P.coca]),JSON.stringify(st.priceDone));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('números de tienda: guardar un costo queda en productCosts',async()=>{
    const p=await abrirTienda(abrir);
    await sec(p,'costs');
    const input=p.locator(`[data-si-cost="${P.agua}"]`);
    await input.fill('420');
    await input.dispatchEvent('change');
    await p.waitForTimeout(300);
    const st=await estado(p);
    assert.ok(/^420\|2026-12-20/.test(st.productCosts[P.agua]||''),JSON.stringify(st.productCosts));
    assert.strictEqual(st.productCosts[P.coca],'1000|2026-08-01||');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('números de tienda: conteo rápido envía las cantidades una sola vez',async()=>{
    const p=await abrirTienda(abrir);
    await sec(p,'count');
    await p.fill(`[data-si-qc="${P.coca}"]`,'40');
    await p.fill(`[data-si-qc="${P.gal}"]`,'29');
    await p.click('[data-si-qc-send]');
    await p.waitForTimeout(400);
    const sent=await p.evaluate(()=>window.__QC_SENT);
    assert.strictEqual(sent.length,1);
    assert.deepStrictEqual(sent[0].p_lines,[{product_id:P.coca,qty:40},{product_id:P.gal,qty:29}]);
    assert.ok(/^[0-9a-f-]{36}$/.test(sent[0].p_request_id));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('números de tienda: sin la migración muestra "Falta activarlo en Supabase"',async()=>{
    const p=await abrirTienda(abrir,{missing:true});
    const txt=await sec(p,'count');
    assert.ok(/Falta activarlo en Supabase/.test(txt),txt.slice(0,400));
    // Lo demás sigue funcionando.
    assert.ok(/Galletas de vino/.test(await sec(p,'expiry')));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('costo de facturas: guarda el costo por unidad en Inventarios y recuerda el enlace',async()=>{
    const p=await abrirTienda(abrir);
    await ir(p,'invcost');
    await p.evaluate(t=>{window.InvoicePdf={extractText:async()=>t}},FACTURA);
    await p.setInputFiles('#icFile',{name:'factura.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')});
    await p.waitForTimeout(300);
    await p.click('[data-ic=costs]');await p.waitForTimeout(400);
    assert.strictEqual(await p.locator('[data-ic-link="1"]').inputValue(),P.agua,'el código de barras no enlazó el agua');
    await p.selectOption('[data-ic-link="0"]',P.coca);
    await p.selectOption('[data-ic-link="2"]','');
    assert.ok(/Guardar 2 costos/.test(await p.locator('[data-ic=link-save]').innerText()));
    await p.click('[data-ic=link-save]');await p.waitForTimeout(300);
    const st=await estado(p);
    assert.ok(/^\d+(\.\d+)?\|2026-10-09\|1000\|2026-08-01$/.test(st.productCosts[P.coca]),st.productCosts[P.coca]);
    assert.ok(/^\d+(\.\d+)?\|2026-10-09\|\|$/.test(st.productCosts[P.agua]),st.productCosts[P.agua]);
    assert.deepStrictEqual(st.productCostLinks,{'100001':P.coca});
    assert.strictEqual(await p.locator('.ifc-link').count(),0);
    // La próxima factura ya trae la cola enlazada.
    await p.click('[data-ic=costs]');await p.waitForTimeout(400);
    assert.strictEqual(await p.locator('[data-ic-link="0"]').inputValue(),P.coca);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('números de tienda: la jefa de tienda ve solo vencimientos y conteo',async()=>{
    const p=await abrir({antes:stub().replace("window.__ROLE='ADMIN';","window.__ROLE='CHIEF';window.__AREA='TIENDA';").replace("inv_my_role:()=>({role:'ADMIN',area:null})","inv_my_role:()=>({role:'CHIEF',area:'TIENDA'})")});
    await ir(p,'inventory');
    await p.waitForSelector('#inventoryRoot [data-go="num"]',{timeout:5000});
    await p.click('#inventoryRoot [data-go="num"]');await p.waitForTimeout(500);
    const secs=await p.evaluate(()=>[...document.querySelectorAll('#inventoryRoot [data-si-sec]')].map(b=>b.dataset.siSec));
    assert.deepStrictEqual([...new Set(secs)].sort(),['count','expiry']);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('números de tienda: la jefa de isla no ve la pestaña',async()=>{
    const p=await abrir({antes:stub().replace("window.__ROLE='ADMIN';","window.__ROLE='CHIEF';window.__AREA='ISLA';").replace("inv_my_role:()=>({role:'ADMIN',area:null})","inv_my_role:()=>({role:'CHIEF',area:'ISLA'})")});
    await ir(p,'inventory');
    await p.waitForSelector('#inventoryRoot [data-go="home"]',{timeout:5000});
    assert.strictEqual(await p.locator('#inventoryRoot [data-go="num"]').count(),0);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
module.exports.abrirTienda=abrirTienda;
module.exports.sec=sec;
