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

console.log(`${n} PASS`);
