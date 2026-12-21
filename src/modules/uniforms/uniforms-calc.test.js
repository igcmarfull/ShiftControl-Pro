// Pruebas de uniforms-calc.js con datos ficticios.
// Uso: node src/modules/uniforms/uniforms-calc.test.js
const assert=require('assert');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const C=require('./uniforms-calc.js');
const T='2026-12-21';
const st={employees:[{id:'e0',name:'Camila Rojas',area:'Isla'},{id:'e1',name:'Valentina Muñoz',area:'Isla'},{id:'e8',name:'Paula Contreras',area:'Tienda'},{id:'e9',name:'Andrea Morales',area:'Tienda',active:false}],uniformSizes:{e0:{top:'M',shoe:'38'},e8:{top:'S',shoe:'36'}},
  uniformDeliveries:[
    {employeeId:'e0',itemId:'polera',date:'2026-03-10',signedAt:'x'},{employeeId:'e0',itemId:'polera',date:'2026-09-10',signedAt:'x'},
    {employeeId:'e0',itemId:'zapatos',date:'2025-11-02',signedAt:'x'},
    {employeeId:'e1',itemId:'polera',date:'2026-12-14'},
    {employeeId:'e8',itemId:'polera',date:'2026-06-21',signedAt:'x'}],
  uniformStock:{polera:{S:0,M:6},zapatos:{'38':0}}};
t('estado de cada prenda',()=>{
  const g=C.grid(st,T);
  assert.deepStrictEqual(g.rows.map(r=>r.emp.id),['e0','e8','e1']);
  const cam=g.rows[0].cells;
  assert.strictEqual(cam[0].status,'ok');
  assert.strictEqual(cam[0].until,'2027-03-10');
  assert.strictEqual(cam[2].status,'due');
  assert.strictEqual(cam[1].status,'none');
  assert.strictEqual(g.rows[1].cells[2].status,'na');
  assert.strictEqual(g.rows[1].cells[0].status,'due');
  assert.strictEqual(g.rows[2].cells[0].status,'unsigned');
  assert.strictEqual(C.addMonths('2026-08-31',6),'2027-02-28');
});
t('stock por talla y lo que hay que comprar',()=>{
  const s=C.stock(st,T);
  const low=s.low.map(l=>`${l.item.id} ${l.size}`);
  assert.ok(low.includes('zapatos 38'));
  assert.ok(low.includes('polera S'));
  assert.ok(!low.includes('polera M'));
  assert.strictEqual(C.todoItems(st,T).length,1);
  const sum=C.summary(st,T);
  assert.strictEqual(sum.deliveries,4);
  assert.strictEqual(sum.people,3);
  assert.strictEqual(sum.unsigned,1);
});
console.log(`${n} pruebas OK`);
