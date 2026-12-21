// Pruebas de training-calc.js con datos ficticios.
// Uso: node src/modules/training/training-calc.test.js
const assert=require('assert');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const C=require('./training-calc.js');
const T='2026-12-21';
const st={employees:[{id:'e0',name:'Camila Rojas',area:'Isla'},{id:'e1',name:'Valentina Muñoz',area:'Isla'},{id:'e8',name:'Paula Contreras',area:'Tienda'},{id:'e9',name:'Andrea Morales',area:'Tienda',active:false}],
  trainingRecords:[{employeeId:'e0',courseId:'extintores',date:'2026-02-10'},{employeeId:'e0',courseId:'auxilios',date:'2026-01-05'},{employeeId:'e0',courseId:'combustible',date:'2025-05-01'},
    {employeeId:'e1',courseId:'auxilios',date:'2024-11-10'},{employeeId:'e1',courseId:'auxilios',date:'2023-01-01'}],
  inductions:[{id:'i1',employeeId:'e8',start:'2026-12-14',tasks:[{phase:'d1',text:'a',done:true},{phase:'w1',text:'b',done:false},{phase:'m1',text:'Firma',sign:true,done:false}]}]};
t('vigente, vence pronto, vencida, no aplica y en inducción',()=>{
  const m=C.matrix(st,T);
  const cam=m.rows.find(r=>r.emp.id==='e0').cells.map(c=>c.status);
  assert.deepStrictEqual(cam,['soon','ok','ok']);
  const val=m.rows.find(r=>r.emp.id==='e1').cells.map(c=>c.status);
  assert.deepStrictEqual(val,['missing','expired','missing']);
  const pau=m.rows.find(r=>r.emp.id==='e8').cells.map(c=>c.status);
  assert.deepStrictEqual(pau,['induction','induction','na']);
  assert.strictEqual(m.expired.length,1);
  assert.strictEqual(m.upToDate,1);
});
t('vencimientos para la pantalla Vencimientos',()=>{
  const x=C.expiring(st,T,90);
  assert.deepStrictEqual(x.map(i=>[i.name,i.title,i.date]),[['Camila Rojas','Uso de extintores','2027-02-10'],['Valentina Muñoz','Primeros auxilios','2026-11-10']]);
});
t('plantilla y avance de la inducción',()=>{
  const tasks=C.newTasks({},'tienda');
  assert.strictEqual(tasks.length,15);
  assert.strictEqual(tasks.filter(t=>t.sign).length,1);
  assert.strictEqual(C.newTasks({inductionTemplates:{isla:[{phase:'d1',text:'x'}]}},'isla').length,1);
  const p=C.progress(st.inductions[0],T);
  assert.strictEqual(p.done,1);assert.strictEqual(p.total,3);assert.strictEqual(p.ready,false);assert.strictEqual(p.days,7);
  assert.deepStrictEqual(p.phases.map(f=>f.total),[1,1,1]);
});
console.log(`${n} pruebas OK`);
