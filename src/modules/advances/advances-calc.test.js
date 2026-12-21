// Pruebas de advances-calc.js con datos ficticios.
// Uso: node src/modules/advances/advances-calc.test.js
const assert=require('assert');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const C=require('./advances-calc.js');
const st={employees:[{id:'e0',name:'Camila Rojas',area:'Isla'},{id:'e1',name:'Valentina Muñoz',area:'Isla'},{id:'e8',name:'Paula Contreras',area:'Tienda'},{id:'e9',name:'Andrea Morales',area:'Tienda',active:false}],advances:[
  {id:'a1',employeeId:'e0',type:'anticipo',amount:100000,startMonth:'2026-12',date:'2026-12-08',signedAt:'x'},
  {id:'a2',employeeId:'e1',type:'prestamo',amount:300000,installments:6,startMonth:'2026-11',signedAt:'x'},
  {id:'a3',employeeId:'e8',type:'prestamo',amount:200000,installments:4,startMonth:'2026-12'},
  {id:'a4',employeeId:'e0',type:'prestamo',amount:100000,installments:3,startMonth:'2026-10',signedAt:'x',postponed:{'2026-11':'mes difícil'}},
  {id:'a5',employeeId:'e0',type:'anticipo',amount:50000,startMonth:'2026-11',signedAt:'x'},
  {id:'a6',employeeId:'e1',type:'anticipo',amount:9,startMonth:'2026-12',cancelledAt:'x'}]};
t('cuotas con redondeo y mes postergado',()=>{
  assert.deepStrictEqual(C.schedule({type:'prestamo',amount:100000,installments:3,startMonth:'2026-12'}).map(c=>c.amount),[33333,33333,33334]);
  assert.deepStrictEqual(C.schedule(st.advances[3]).map(c=>c.month),['2026-10','2026-12','2027-01']);
  assert.deepStrictEqual(C.schedule(st.advances[0]).map(c=>[c.month,c.amount]),[['2026-12',100000]]);
});
t('un préstamo sin firmar no se descuenta',()=>{
  const m=C.inMonth(st.advances[2],'2026-12');
  assert.strictEqual(m.deduct,0);assert.strictEqual(m.signed,false);assert.strictEqual(m.balance,200000);
  const v=C.inMonth(st.advances[1],'2026-12');
  assert.deepStrictEqual([v.deduct,v.paid,v.count,v.balance],[50000,2,6,200000]);
  assert.strictEqual(C.inMonth(st.advances[3],'2026-11').deduct,0);
});
t('descuentos del mes para contabilidad',()=>{
  assert.deepStrictEqual(C.monthDeductions(st,'2026-12'),[
    {employeeId:'e0',name:'Camila Rojas',anticipo:100000,cuota:33333,total:133333},
    {employeeId:'e1',name:'Valentina Muñoz',anticipo:0,cuota:50000,total:50000}]);
});
t('resumen del mes y datos para el portal',()=>{
  const s=C.summary(st,'2026-12');
  assert.strictEqual(s.anticipos,100000);
  assert.strictEqual(s.anticipoPeople,1);
  assert.strictEqual(s.pending.length,1);
  assert.strictEqual(s.deduct,183333);
  assert.strictEqual(s.cuotas,2);
  assert.ok(s.rows.some(r=>r.adv.id==='a3'));
  assert.ok(!s.rows.some(r=>r.adv.id==='a5'));
  const p=C.portalData(st.advances[2]);
  assert.strictEqual(p.schedule.length,4);assert.strictEqual(p.schedule[3].month,'2027-03');
});
console.log(`${n} pruebas OK`);
