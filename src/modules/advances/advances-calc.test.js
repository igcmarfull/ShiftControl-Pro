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
t('portal: tope del anticipo según reglas, sueldo y lo ya entregado',()=>{
  const st={advanceRules:{enabled:true,maxAmount:150000,pct:50,dayFrom:1,dayTo:20,perMonth:1,salaries:{e2:600000}},
    advances:[{id:'x1',employeeId:'e2',type:'anticipo',amount:20000,startMonth:'2026-12'},{id:'x2',employeeId:'e2',type:'anticipo',amount:9000,startMonth:'2026-11'}]};
  const a=C.limitFor(st,'e1','2026-12-15');
  assert.deepStrictEqual([a.cap,a.available,a.bySalary,a.open],[150000,150000,false,true]);
  const b=C.limitFor(st,'e2','2026-12-15',5000);
  // 600.000 × 50 % × 15/31 = 145.161 → menos 20.000 entregado y 5.000 pendiente = 120.161 → 120.000.
  assert.deepStrictEqual([b.cap,b.used,b.count,b.available],[145161,20000,1,120000]);
  assert.strictEqual(C.limitFor(st,'e1','2026-12-25').open,false);
  assert.strictEqual(C.rules({}).enabled,false);
  const ad=C.fromRequest({id:'r1',employee_id:'e1',amount:60000,note:'Colegio',month:'2026-12',created_at:'2026-12-15T12:00:00Z'},{id:'ad9',amount:50000,by:'Admin',today:'2026-12-16',now:'2026-12-16T10:00:00Z'});
  assert.deepStrictEqual([ad.type,ad.amount,ad.startMonth,ad.signedVia,ad.note],['anticipo',50000,'2026-12','portal','Pedido desde el portal: Colegio']);
  assert.strictEqual(C.inMonth(ad,'2026-12').deduct,50000);
});
t('informe del mes: origen, parte del sueldo y cuotas del préstamo',()=>{
  const s2={...st,advanceRules:{salaries:{e0:500000}},advances:st.advances.map(a=>a.id==='a1'?{...a,portalRequestId:'r1'}:a)};
  const r=C.report(s2,'2026-12');
  assert.deepStrictEqual(r.totals,{anticipos:100000,cuotas:83333,total:183333,people:2,owed:r.totals.owed,loans:r.totals.loans,portal:1});
  const cam=r.deductions.find(d=>d.employeeId==='e0');
  assert.strictEqual(cam.share,27);   // 133.333 de 500.000
  assert.strictEqual(r.deductions.find(d=>d.employeeId==='e1').share,null);
  assert.strictEqual(r.rows.find(x=>x.adv.id==='a1').origin,'portal');
  assert.strictEqual(C.origin(st.advances[1]),'admin');
  assert.deepStrictEqual(C.loanTimeline(st.advances[3],'2026-12').map(c=>c.status),['paid','post','now','next']);
  assert.ok(r.loans.some(l=>l.adv.id==='a3'&&!l.signed));
});
console.log(`${n} pruebas OK`);
