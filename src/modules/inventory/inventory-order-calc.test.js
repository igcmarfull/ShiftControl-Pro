// Pruebas del pedido sugerido: node src/modules/inventory/inventory-order-calc.test.js
const assert=require('assert');
const C=require('./inventory-order-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const today='2026-12-19';

const rows=[];
// 10 días con ventas importadas (del 9 al 18): Coca-Cola 6 al día, Marlboro 2 al día.
for(let d=9;d<=18;d++){const iso=`2026-12-${String(d).padStart(2,'0')}`;rows.push({sold_on:iso,pos_code:'CC591',qty:6,amount:6*1500},{sold_on:iso,pos_code:'MRL20',qty:2,amount:2*5200})}
rows.push({sold_on:'2026-11-01',pos_code:'CC591',qty:500,amount:1}); // fuera de los 28 días
rows.push({sold_on:'2026-12-19',pos_code:'CC591',qty:99,amount:1}); // hoy (incompleto) no cuenta

const receipts=[
  {supplier:'CCU / Coca-Cola Andina',received_on:'2026-12-01',status:'confirmed',lines:[{product_code:'CC591'}]},
  {supplier:'ccu / coca-cola andina ',received_on:'2026-12-04',status:'confirmed',lines:[{product_code:'CC591'}]},
  {supplier:'CCU / Coca-Cola Andina',received_on:'2026-12-08',status:'confirmed',lines:[{product_code:'CC591'}]},
  {supplier:'CCU / Coca-Cola Andina',received_on:'2026-12-11',status:'confirmed',lines:[{product_code:'CC591'}]},
  {supplier:'Tabacos Sur',received_on:'2026-12-15',status:'confirmed',lines:[{product_code:'MRL20'}]},
  {supplier:'Anulada',received_on:'2026-12-16',status:'voided',lines:[{product_code:'MRL20'}]}
];
const products=[
  {id:'p1',code:'CC591',name:'Coca-Cola 591 ml',stock:9,min_stock:12,receive_unit:'paquete',receive_factor:12,control_unit:'unidad',inventory_code:'tienda'},
  {id:'p2',code:'MRL20',name:'Marlboro Red 20',stock:0,min_stock:10,receive_unit:'cartón',receive_factor:10,control_unit:'cajetilla',inventory_code:'cigarrillos'},
  {id:'p3',code:'AGUA',name:'Agua 500',stock:40,min_stock:10,receive_factor:1,control_unit:'unidad'},
  {id:'p4',code:'LUB',name:'Aceite 10W-40',stock:1,min_stock:3,receive_factor:1,control_unit:'unidad'},
  {id:'p5',code:'OFF',name:'Inactivo',stock:0,min_stock:5,active:false}
];

ok('venta por día con los días importados',()=>{
  const s=C.salesStats(rows,today);
  assert.strictEqual(s.days,10);
  assert.strictEqual(s.byCode.CC591.qty,60);
  assert.strictEqual(s.last,'2026-12-18');
});

ok('proveedor y cada cuánto llega',()=>{
  const sup=C.suppliers(receipts);
  const key=sup.byProduct.CC591;
  assert.strictEqual(sup.info[key].receipts,4);
  assert.strictEqual(sup.info[key].cycle,3); // mediana de 3, 4 y 3 días
  assert.strictEqual(sup.info[sup.byProduct.MRL20].cycle,null); // una sola recepción válida
  assert.strictEqual(sup.info[sup.byProduct.MRL20].name,'Tabacos Sur');
});

ok('cuánto pedir, redondeado a la caja',()=>{
  const r=C.suggest({products,sales:C.salesStats(rows,today),sup:C.suppliers(receipts),today});
  const cc=r.items.find(i=>i.code==='CC591');
  // 6 al día × (3 + 1) días + 12 de mínimo = 36; hay 9 → faltan 27 → 3 paquetes de 12.
  assert.strictEqual(cc.target,36);assert.strictEqual(cc.need,27);
  assert.strictEqual(cc.packs,3);assert.strictEqual(cc.qty,36);
  assert.strictEqual(cc.status,'soon'); // 9 / 6 = 1,5 días
  assert.strictEqual(cc.value,36*1500);
  assert.strictEqual(C.unitsText(cc),'3 paquetes de 12');
  const mr=r.items.find(i=>i.code==='MRL20');
  // 2 al día × (7 + 1) + 10 = 26 → 3 cartones de 10.
  assert.strictEqual(mr.status,'out');assert.strictEqual(mr.packs,3);
  assert.strictEqual(C.unitsText(mr),'3 cartones de 10');
  // Sin ventas pero bajo el mínimo: se pide hasta el mínimo, sin proveedor.
  const lub=r.items.find(i=>i.code==='LUB');
  assert.strictEqual(lub.qty,2);assert.strictEqual(lub.status,'low');assert.strictEqual(lub.supplier,null);
  assert.ok(!r.items.some(i=>i.code==='AGUA'||i.code==='OFF'));
  assert.strictEqual(r.out,1);assert.strictEqual(r.soon,1);assert.strictEqual(r.suppliers,2);
  assert.strictEqual(r.groups[r.groups.length-1].name,'Sin proveedor');
  assert.strictEqual(r.groups[0].items[0].code,'MRL20'); // el agotado primero
});

ok('mensaje para el proveedor',()=>{
  const r=C.suggest({products,sales:C.salesStats(rows,today),sup:C.suppliers(receipts),today});
  const g=r.groups.find(x=>x.name.startsWith('CCU'));
  assert.strictEqual(g.next,'2026-12-20'); // 11 + 3 = 14, 17, 20
  assert.ok(C.message(g,{today}).includes('¿Lo pueden traer el domingo 20?'));
  const text=C.message(g,{company:'Estación Demo',today});
  assert.ok(text.startsWith('Hola, les dejo el pedido de Estación Demo:'));
  assert.ok(text.includes('• Coca-Cola 591 ml: 3 paquetes de 12'));
  assert.ok(text.endsWith('Gracias.'));
  assert.strictEqual(C.pluralWord('cartón'),'cartones');
});

ok('venta sin quiebres: los días que empezó en 0 no cuentan',()=>{
  // 10 días: los 6 primeros con stock vende 4; los 4 últimos empezó en 0 y no vendió.
  const rs=[];for(let d=9;d<=18;d++){const iso=`2026-12-${String(d).padStart(2,'0')}`;rs.push({sold_on:iso,pos_code:'KT20',qty:d<=14?4:0,amount:d<=14?4*5000:0},{sold_on:iso,pos_code:'X',qty:1,amount:1})}
  const sales=C.salesStats(rs,today);
  const end={};for(let d=8;d<=18;d++)end[`2026-12-${String(d).padStart(2,'0')}`]=d<=13?40:0;
  const r=C.rateWithStock('KT20',sales,end);
  assert.strictEqual(r.outDays,4);assert.strictEqual(r.base,2.4);assert.strictEqual(r.rate,4);
  // Sin movimientos queda el promedio de siempre.
  assert.strictEqual(C.rateWithStock('KT20',sales,null).rate,2.4);
  const p=[{id:'k',code:'KT20',name:'Kent Demo 20',stock:0,min_stock:0,receive_unit:'cartón',receive_factor:10,control_unit:'cajetilla'}];
  const a=C.suggest({products:p,sales,sup:C.suppliers([]),today,stockEnd:{k:end},cover:14});
  assert.strictEqual(a.items[0].coverDays,14);assert.strictEqual(a.items[0].need,56);assert.strictEqual(a.items[0].packs,6);
  assert.strictEqual(a.outFixed,1);
});

ok('tope de plata: saca cajas de lo que más alcanza',()=>{
  const items=[
    {name:'A',stock:0,rate:10,qty:100,packs:10,factor:10,price:500,payUnit:400,costUnit:400},
    {name:'B',stock:50,rate:2,qty:20,packs:2,factor:10,price:500,payUnit:400,costUnit:400}
  ].map(i=>({...i,value:i.qty*i.price,pay:i.qty*i.payUnit,profit:i.qty*(i.price-i.payUnit)}));
  const t=C.trim(items,30000);
  // B alcanza (50+20)/2 = 35 días: se van sus 2 cajas; luego A baja a 7 cajas (28.000).
  assert.strictEqual(t.items.length,1);assert.strictEqual(t.items[0].packs,7);
  assert.strictEqual(t.removed,5);assert.ok(t.reached);assert.strictEqual(t.before,48000);
  assert.strictEqual(C.totals(t.items).pay,28000);assert.strictEqual(C.totals(t.items).profit,7000);
  // Lo agotado que se vende guarda una caja aunque no alcance el tope.
  const u=C.trim(items,1000);assert.strictEqual(u.items[0].packs,1);assert.ok(!u.reached);
});

ok('fiestas: sugiere 14 días',()=>{
  assert.strictEqual(C.festive('2026-12-20').days,14);
  assert.strictEqual(C.festive('2026-09-10').name,'Fiestas Patrias');
  assert.strictEqual(C.festive('2026-11-20'),null);
});

const PORTAL=`Todos Productos
favorite_border
Kent Demo Azul 20s
PM-00010001
Precio unitario:
$50.000
$100.000
remove_circle
2
add_circle
Cantidad sugerida: 6
Informa tu stock
Cartones
-
favorite_border
Lucky Patterson Rojo (Blando) 20s
PM-00010002
Precio unitario:
$35.000
remove_circle
10
add_circle
Cantidad sugerida: 4
favorite_border
NO DISPONIBLE
Papelillo Demo x25
PM-00010003
Precio unitario:
$13.000
remove_circle
0
add_circle`;

ok('catálogo pegado del portal',()=>{
  const c=C.parseCatalog(PORTAL);
  assert.strictEqual(c.length,3);
  assert.deepStrictEqual(c[0],{ref:'PM-00010001',name:'Kent Demo Azul 20s',price:50000,qty:2,suggested:6,unavailable:false});
  assert.strictEqual(c[1].qty,10);assert.strictEqual(c[1].price,35000);
  assert.ok(c[2].unavailable);assert.strictEqual(c[2].qty,0);
});

ok('emparejar el catálogo con los productos',()=>{
  const c=C.parseCatalog(PORTAL);
  const prods=[{id:'a',name:'KENT DEMO BLUE HL 20',price:5600},{id:'b',name:'LUCKY STRIKE RED SIN ADITIVOS SC 20',price:3900},
    {id:'c',name:'LUCKY STRIKE RED SIN ADITIVOS HL 20',price:4400},{id:'d',name:'KENT DEMO HL 10',price:3500}];
  const m=C.matchAll(c,prods,()=>10);
  assert.strictEqual(m[0].productId,'a');assert.ok(m[0].sure);
  assert.strictEqual(m[1].productId,'b'); // «Blando» es la SC, no la HL
  assert.strictEqual(m[2],null);
});

ok('revisar el carro contra lo sugerido',()=>{
  const c=C.parseCatalog(PORTAL);
  const items=[{ref:'PM-00010001',packs:2,qty:20},{ref:'PM-00010002',packs:1,qty:10}];
  const r=C.checkCart(c,items,{items:c});
  assert.strictEqual(r.total,2*50000+10*35000);assert.strictEqual(r.count,2);
  assert.strictEqual(r.rows.length,1);assert.strictEqual(r.rows[0].kind,'big');
  assert.strictEqual(r.rows[0].put,10);assert.strictEqual(r.rows[0].sug,1);assert.strictEqual(r.big,1);
});

ok('texto para el portal, en su orden y con los 0',()=>{
  const c=C.parseCatalog(PORTAL);
  const g={items:[{ref:'PM-00010002',packs:3,qty:30},{name:'Encendedor',qty:5,base:'unidad'}]};
  const t=C.portalText(g,{items:c}).split('\n');
  assert.deepStrictEqual(t,['Kent Demo Azul 20s (PM-00010001): 0','Lucky Patterson Rojo (Blando) 20s (PM-00010002): 3','Papelillo Demo x25 (PM-00010003): 0','Encendedor: 5 unidades (no está en el catálogo)']);
});

ok('lo que llegó contra lo pedido',()=>{
  const order={date:'2026-12-15',name:'Tabacos Sur',lines:{MRL20:{name:'Marlboro Red 20',qty:30},CC1:{name:'Otro',qty:10}}};
  assert.ok(C.compareReceipt(order,[]).pending);
  const r=C.compareReceipt(order,[{supplier:'TABACOS SUR S.A.',received_on:'2026-12-17',status:'confirmed',lines:[{product_code:'MRL20',qty_base:20},{product_code:'ZZ',product_name:'Extra',qty_base:5}]}]);
  assert.strictEqual(r.pending,false);assert.deepStrictEqual(r.dates,['2026-12-17']);
  assert.strictEqual(r.rows.length,3);assert.strictEqual(r.okCount,0);
  assert.deepStrictEqual(r.rows.find(x=>x.code==='MRL20'),{code:'MRL20',name:'Marlboro Red 20',ordered:30,received:20});
});

ok('catálogo: nombre, código y lo que se paga',()=>{
  const catalogs={bat:{name:'Proveedor Demo',ivaCost:true,items:[{ref:'PM-00010001',name:'Marlboro Portal 20s',price:40000,productId:'p2'}]}};
  const r=C.suggest({products,sales:C.salesStats(rows,today),sup:C.suppliers(receipts),today,catalogs,costs:{p1:'1000|2026-12-01||'}});
  const mr=r.items.find(i=>i.code==='MRL20');
  assert.strictEqual(mr.ref,'PM-00010001');assert.strictEqual(mr.payUnit,4000);assert.strictEqual(mr.pay,120000);
  assert.strictEqual(mr.profit,30*5200-120000);
  const cc=r.items.find(i=>i.code==='CC591');
  assert.strictEqual(cc.pay,Math.round(36*1000*1.19));assert.strictEqual(cc.profit,36*1500-36000);
  const g=r.groups.find(x=>x.items.includes(mr));
  assert.ok(C.message(g,{today}).includes('• Marlboro Portal 20s (PM-00010001): 3 cartones de 10'));
  // Con tope: el grupo se recorta.
  const t=C.suggest({products,sales:C.salesStats(rows,today),sup:C.suppliers(receipts),today,catalogs,caps:{[g.key]:80000}});
  const tg=t.groups.find(x=>x.key===g.key);
  assert.ok(tg.trim);assert.strictEqual(tg.pay,80000);
});

console.log(`${n} PASS`);
