// Pruebas de notices-calc.js con datos ficticios.
// Uso: node src/modules/notices/notices-calc.test.js
const assert=require('assert');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const C=require('./notices-calc.js');
const st={employees:[{id:'e0',name:'Camila Rojas',area:'Isla'},{id:'e1',name:'Valentina Muñoz',area:'Isla'},{id:'e8',name:'Paula Contreras',area:'Tienda'},{id:'e9',name:'Andrea Morales',area:'Tienda',active:false}],absences:[{employeeId:'e1',type:'L',start:'2026-12-01',end:'2026-12-31'}],
  notices:[{id:'n1',title:'Simulacro',to:'todas',createdAt:'2026-12-21T10:12:00',readBy:{e0:'x'}},{id:'n2',title:'Café',to:'Tienda',createdAt:'2026-12-15T10:00:00',readBy:{e8:'x'}}]};
t('a quién va y quién falta',()=>{
  assert.deepStrictEqual(C.audience(st,'Tienda').map(e=>e.id),['e8']);
  const r=C.readers(st,st.notices[0],'2026-12-21');
  assert.strictEqual(r.total,3);assert.strictEqual(r.read,1);
  assert.deepStrictEqual(r.left.map(x=>[x.emp.id,x.away]),[['e8',false],['e1',true]]);
  const l=C.list(st,'2026-12-21');
  assert.strictEqual(l[0].notice.id,'n1');assert.strictEqual(l[1].pct,1);
});
console.log(`${n} pruebas OK`);
