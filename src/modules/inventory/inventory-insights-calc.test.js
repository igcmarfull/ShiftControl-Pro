// Pruebas de Números de tienda: node src/modules/inventory/inventory-insights-calc.test.js
const assert=require('assert');
const C=require('./inventory-insights-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const today='2026-12-20';
const iso=(d,m=12)=>`2026-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
const near=(a,b,e=1e-6)=>Math.abs(a-b)<e;

ok('costos: guarda el anterior y no deja que una factura vieja lo pise',()=>{
  let t=C.setCost('',812,'2026-11-02');
  assert.deepStrictEqual(C.decodeCost(t),{cost:812,date:'2026-11-02',prev:null,prevDate:''});
  t=C.setCost(t,903,'2026-12-05');
  assert.deepStrictEqual(C.decodeCost(t),{cost:903,date:'2026-12-05',prev:812,prevDate:'2026-11-02'});
  assert.strictEqual(C.setCost(t,700,'2026-10-01'),t);
  const e=C.decodeCost(t);
  assert.strictEqual(C.costAt(e,'2026-12-01'),812);
  assert.strictEqual(C.costAt(e,'2026-12-10'),903);
  assert.strictEqual(C.setCost(t,0,'2026-12-20'),t);
});

// Energética: costo subió de 812 a 903 el 05-12 y el precio quedó en 1.300 neto.
const products=[
  {id:'p1',code:'EN250',name:'Energética 250',category:'Bebidas',stock:40,min_stock:10,created_at:'2026-01-01'},
  {id:'p2',code:'AG600',name:'Agua 600',category:'Bebidas',stock:0,min_stock:6,created_at:'2026-01-01'},
  {id:'p3',code:'LUB',name:'Lubricante 20W50',category:'Lubricantes',stock:14,min_stock:2,created_at:'2026-01-01'},
  {id:'p4',code:'YOG',name:'Yogur',category:'Lácteos',stock:30,min_stock:0,created_at:'2026-01-01',
    stock_detail:[{lot_code:'L1',expires_on:'2026-12-25',qty:10},{lot_code:'L2',expires_on:'2027-01-09',qty:20}]}
];
const rows=[];
for(let d=1;d<=19;d++){
  rows.push({sold_on:iso(d),pos_code:'EN250',qty:10,amount:13000});
  rows.push({sold_on:iso(d),pos_code:'YOG',qty:1,amount:900});
  if(d<=10)rows.push({sold_on:iso(d),pos_code:'AG600',qty:4,amount:2400});
}
for(let d=1;d<=30;d++)rows.push({sold_on:iso(d,11),pos_code:'EN250',qty:10,amount:13000},{sold_on:iso(d,11),pos_code:'YOG',qty:1,amount:900});
rows.push({sold_on:'2026-08-15',pos_code:'LUB',qty:1,amount:9000});
const costs={p1:C.setCost(C.setCost('',812,'2026-11-01'),903,'2026-12-05'),p3:'9800|2026-06-01||',p4:'380|2026-11-01||'};

ok('margen: plata, margen y costo según la fecha',()=>{
  const r=C.margin({products,rows,costs,today,days:60});
  const en=r.items.find(i=>i.id==='p1');
  assert.strictEqual(en.qty,490);
  // 4 días de diciembre con 812 (1 al 4) y el resto con 903; noviembre completo con 812.
  const expectedCost=(30+4)*10*812+15*10*903;
  assert.ok(near(en.costTotal,expectedCost));
  assert.ok(near(en.profit,en.amount-expectedCost));
  assert.strictEqual(r.withCost,2); // energética y yogur; el agua no tiene costo
  assert.strictEqual(r.byProfit[0].id,'p1');
});

ok('margen: avisa cuando sube el costo y el precio no',()=>{
  const r=C.margin({products,rows,costs,today});
  assert.strictEqual(r.alerts.length,1);
  const a=r.alerts[0];
  assert.strictEqual(a.id,'p1');
  assert.ok(near(a.marginBefore,(1300-812)/1300));
  assert.ok(near(a.marginNow,(1300-903)/1300));
});

ok('precio sugerido: redondeo hacia arriba',()=>{
  assert.deepStrictEqual([C.roundPrice(851),C.roundPrice(990),C.roundPrice(1000),C.roundPrice(1234),C.roundPrice(1290),C.roundPrice(2010)],[860,990,1090,1290,1290,2090]);
});
ok('precio sugerido: mantiene el margen de antes del alza de la factura',()=>{
  const r=C.priceSuggestions({products,rows,costs,catalogs:{},today});
  assert.strictEqual(r.items.length,1);
  const a=r.items[0];
  assert.strictEqual(a.id,'p1');assert.strictEqual(a.source,'factura');
  const goal=(1300-812)/1300;
  assert.ok(near(a.marginBefore,goal));
  assert.strictEqual(a.suggested,C.roundPrice(903/(1-goal)*1.19));
  assert.ok(near(a.priceNow,1300*1.19,1e-6));
  assert.ok(a.extra>0&&a.marginNew>=goal-1e-9);
  // Con «ya lo cambié» desaparece hasta la próxima alza.
  assert.strictEqual(C.priceSuggestions({products,rows,costs,catalogs:{},today,done:{p1:a.sign}}).items.length,0);
  // Margen fijo del 40 %.
  const f=C.priceSuggestions({products,rows,costs,catalogs:{},today,target:0.4}).items[0];
  assert.strictEqual(f.suggested,C.roundPrice(903/0.6*1.19));
});
ok('precio sugerido: alza en el catálogo del proveedor (por caja, con IVA de costo)',()=>{
  const prods=products.map(p=>p.id==='p1'?{...p,receive_factor:10}:p);
  const cats={'tabacalera demo':{name:'Tabacalera Demo',ivaCost:true,updated:'2026-12-10',items:[{ref:'PM-1',name:'Energética x10',price:10600,prev:9600,since:'2026-12-10',productId:'p1'}]}};
  const r=C.priceSuggestions({products:prods,rows,costs:{},catalogs:cats,today});
  const a=r.items[0];
  assert.strictEqual(a.source,'catálogo');assert.ok(a.taxIn);
  assert.ok(near(a.cost,1060)&&near(a.prev,960));
  assert.ok(near(a.priceNow,1300));
  assert.strictEqual(a.suggested,C.roundPrice(1060/(1-(1300-960)/1300)));
  assert.match(C.priceListText(r.items),/^Energética 250 \(EN250\): \$1\.\d{3}$/);
});

ok('venta perdida: días que empezaron en 0 y no vendieron',()=>{
  // Agua: 40 al 01-11 por saldo inicial; vende 4 al día del 1 al 10 de diciembre (queda en 0 el 10). Stock hoy 0.
  const moves=[{product_id:'p2',kind:'opening',qty:40,created_at:'2026-11-30T10:00:00'}];
  const applied=[];for(let d=1;d<=10;d++)applied.push({product_id:'p2',sold_on:iso(d),qty_applied:4});
  const r=C.lost({products:[products[1]],rows,moves,applied,today,month:'2026-12'});
  assert.strictEqual(r.items.length,1);
  const it=r.items[0];
  assert.strictEqual(it.outDays,9); // 11 al 19
  assert.ok(near(it.rate,4));
  assert.ok(near(it.lost,9*4*600));
  assert.strictEqual(it.strip.filter(x=>x==='z').length,9);
  assert.strictEqual(it.strip[19],''); // hoy todavía no cuenta
});

ok('venta perdida: antes del saldo inicial no cuenta',()=>{
  const moves=[{product_id:'p2',kind:'opening',qty:40,created_at:'2026-12-05T10:00:00'}];
  const r=C.lost({products:[{...products[1],stock:40}],rows:rows.filter(x=>x.pos_code!=='AG600'),moves,applied:[],today,month:'2026-12'});
  assert.strictEqual(r.items.length,0);
});

ok('vencimientos: se vende primero lo que vence primero',()=>{
  const r=C.expiry({products,rows,costs,today,horizon:45});
  // Yogur vende 1 al día: el lote L1 (5 días) vende 5 de 10, sobran 5; L2 (20 días) tiene 20 días pero 10 ya se usaron en L1.
  const l1=r.lots.find(l=>l.lot==='L1'),l2=r.lots.find(l=>l.lot==='L2');
  assert.strictEqual(l1.sellable,5);assert.strictEqual(l1.left,5);assert.strictEqual(l1.action,'price');
  assert.strictEqual(l2.sellable,10);assert.strictEqual(l2.left,10);assert.strictEqual(l2.action,'offer');
  assert.strictEqual(r.units,15);
  assert.strictEqual(r.value,15*380);
});

ok('plata parada: sin venta hace más de 90 días, a costo',()=>{
  const r=C.idle({products,rows,costs,today});
  const lub=r.items.find(i=>i.id==='p3');
  assert.strictEqual(lub.bucket,'old');
  assert.strictEqual(lub.value,14*9800);
  assert.ok(!r.items.find(i=>i.id==='p1'));
  assert.strictEqual(r.buckets.old,14*9800);
});

ok('mermas: en plata por mes y motivo, sin las corregidas',()=>{
  const moves=[
    {id:'w1',product_id:'p4',kind:'waste',qty:-10,reason:'Vencimiento',created_at:'2026-12-03T12:00:00'},
    {id:'w2',product_id:'p1',kind:'waste',qty:-2,reason:'Daño',created_at:'2026-12-04T12:00:00'},
    {id:'w3',product_id:'p1',kind:'waste',qty:-5,reason:'Daño',created_at:'2026-12-06T12:00:00'},
    {id:'r3',product_id:'p1',kind:'reversal',qty:5,reverses_id:'w3',created_at:'2026-12-06T13:00:00'},
    {id:'w4',product_id:'p1',kind:'waste',qty:-1,reason:'Otra causa justificada',created_at:'2026-11-20T12:00:00'},
    {id:'w5',product_id:'p2',kind:'waste',qty:-3,reason:'Daño',created_at:'2026-12-07T12:00:00'}
  ];
  const r=C.waste({moves,products,costs,rows,today,months:6});
  assert.strictEqual(r.months[5],'2026-12');
  assert.strictEqual(r.grid[5][0],3800);
  assert.strictEqual(r.grid[5][1],2*812);
  assert.strictEqual(r.current,3800+1624);
  assert.strictEqual(r.previous,812);
  assert.strictEqual(r.noCost,1);
  assert.strictEqual(r.top[0].name,'Yogur');
  assert.strictEqual(r.main.name,'Vencido');
});

ok('turno de una hora: la noche es del día en que termina',()=>{
  assert.deepStrictEqual(C.slotOf(new Date('2026-12-19T23:30:00')),{date:'2026-12-20',shift:'N'});
  assert.deepStrictEqual(C.slotOf(new Date('2026-12-20T03:00:00')),{date:'2026-12-20',shift:'N'});
  assert.deepStrictEqual(C.slotOf(new Date('2026-12-20T11:00:00')),{date:'2026-12-20',shift:'M'});
  assert.deepStrictEqual(C.slotOf(new Date('2026-12-20T19:00:00')),{date:'2026-12-20',shift:'T'});
});

ok('conteo rápido: diferencia entre dos conteos con ventas repartidas por hora',()=>{
  // Mapa por hora del 18-12: todas las ventas entre 15 y 23. Cigarro vende 16 ese día.
  const hourly={'2026-12-18':Array.from({length:24},(_,h)=>h>=15&&h<23?5:0).join(',')};
  const cig={id:'c1',code:'CIG',name:'Cigarro A',stock:20};
  const r2=[{sold_on:'2026-12-18',pos_code:'CIG',qty:16,amount:16*4000}];
  const counts=[
    {id:'k1',counted_at:new Date('2026-12-18T15:00:00').toISOString(),counted_by_name:'Ana',lines:[{product_id:'c1',qty:40}]},
    {id:'k2',counted_at:new Date('2026-12-18T23:00:00').toISOString(),counted_by_name:'Bea',lines:[{product_id:'c1',qty:21}]}
  ];
  const moves=[{product_id:'c1',kind:'receipt',qty:0+0,created_at:'2026-12-18T16:00:00'}];
  const r=C.quickDiffs({counts,moves,rows:r2,products:[cig],costs:{c1:'4900|2026-12-01||'},hourly,today:'2026-12-20'});
  assert.strictEqual(r.pairs.length,1);
  const x=r.pairs[0];
  assert.ok(near(x.sold,16));
  assert.ok(near(x.expected,24));
  assert.strictEqual(x.round,-3);
  assert.strictEqual(x.status,'short');
  assert.strictEqual(x.shift,'T');
  assert.strictEqual(x.date,'2026-12-18');
  assert.strictEqual(x.value,-3*4900);
  assert.strictEqual(r.grid['2026-12-18|T'].status,'short');
});

ok('conteo rápido: sin ventas importadas del día queda pendiente',()=>{
  const cig={id:'c1',code:'CIG',name:'Cigarro A'};
  const counts=[
    {id:'k1',counted_at:new Date('2026-12-19T07:00:00').toISOString(),lines:[{product_id:'c1',qty:40}]},
    {id:'k2',counted_at:new Date('2026-12-19T15:00:00').toISOString(),lines:[{product_id:'c1',qty:30}]}
  ];
  const r=C.quickDiffs({counts,moves:[],rows:[],products:[cig],costs:{},hourly:{},today:'2026-12-20'});
  assert.strictEqual(r.pairs[0].status,'pending');
  assert.strictEqual(r.pairs[0].value,null);
});

ok('factura: empareja por código, por enlace guardado o por nombre',()=>{
  const list=[{id:'a',code:'7801',barcode:'780123',name:'Energética lata 250 ml',brand:'Red'},{id:'b',code:'X2',name:'Agua mineral sin gas 600 ml'}];
  assert.deepStrictEqual(C.matchLine({code:'780123',name:'cualquier cosa'},list,{}),{id:'a',how:'code'});
  assert.deepStrictEqual(C.matchLine({code:'PROV9',name:'zzz'},list,{PROV9:'b'}),{id:'b',how:'link'});
  assert.strictEqual(C.matchLine({code:'',name:'AGUA MINERAL SIN GAS 600ML X 6'},list,{}).id,'b');
  assert.strictEqual(C.matchLine({code:'',name:'Pan amasado'},list,{}),null);
});

console.log(`${n} PASS`);
