// Pruebas de vencimientos: node src/modules/expiries/expiries-calc.test.js
const assert=require('assert');
const X=require('./expiries-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const today='2026-12-20';
const state={
  employees:[
    {id:'a',name:'Ana Demo',documents:[{name:'Contrato plazo fijo',type:'Contrato',date:'2026-10-01',expires:'2026-12-31'},{name:'Curso OS10',type:'Curso',expires:'2026-12-18'},{name:'Mutual',type:'Mutual',expires:'2027-06-01'}]},
    {id:'b',name:'Bea Demo',documents:[{name:'Contrato plazo fijo',type:'Contrato',expires:'2027-01-10',renewals:1},{name:'Anexo',type:'Anexo',expires:'2026-12-22',done:true}]},
    {id:'c',name:'Cata Demo',contractEnd:'2027-01-15',documents:[{name:'Contrato a plazo fijo',type:'Contrato'}]},
    {id:'d',name:'Dani Demo',active:false,documents:[{name:'Curso',expires:'2026-12-21'}]}
  ],
  absences:[{id:'x1',employeeId:'b',type:'L',start:'2026-12-10',end:'2026-12-24'},{id:'x2',employeeId:'a',type:'V',start:'2027-01-05',end:'2027-01-20'}]
};

ok('junta documentos, término de contrato y licencias que terminan; ordena por fecha',()=>{
  const r=X.collect({state,today});
  assert.deepStrictEqual(r.items.map(i=>i.key),['doc:a:1','abs:x1','doc:a:0','doc:b:0','end:c']);
  assert.strictEqual(r.items[0].days,-2);
  assert.strictEqual(r.items[0].bucket,'vencido');
  assert.deepStrictEqual([r.counts.vencido,r.counts.semana,r.counts.mes,r.counts.luego],[1,1,3,0]);
});

ok('no muestra lo hecho, lo inactivo ni lo que está lejos',()=>{
  const keys=X.collect({state,today}).items.map(i=>i.key);
  assert.ok(!keys.includes('doc:b:1'));
  assert.ok(!keys.some(k=>k.startsWith('doc:d')));
  assert.ok(!keys.includes('doc:a:2'));
  assert.ok(X.collect({state,today,horizon:200}).items.some(i=>i.key==='doc:a:2'));
});

ok('plazo fijo: consejo según renovaciones y vencimiento',()=>{
  const r=X.collect({state,today});
  const a=r.items.find(i=>i.key==='doc:a:0'),b=r.items.find(i=>i.key==='doc:b:0');
  assert.ok(a.fixed&&/una sola vez/.test(a.advice));
  assert.ok(/segunda renovación lo deja indefinido/.test(b.advice));
  assert.match(X.fixedTermAdvice({},-1),/ya es indefinido/);
  assert.deepStrictEqual(a.actions,['renovar','indefinido','listo']);
});

ok('contrato a plazo fijo sin fecha queda como pendiente de cargar',()=>{
  const r=X.collect({state,today});
  assert.deepStrictEqual(r.missing.map(m=>m.employeeId),['c']);
});

ok('renovar: valida fecha y avisa la segunda renovación',()=>{
  const r=X.collect({state,today});
  const a=r.items.find(i=>i.key==='doc:a:0'),b=r.items.find(i=>i.key==='doc:b:0');
  assert.strictEqual(X.renewOutcome(a,'2026-12-01').ok,false);
  assert.strictEqual(X.renewOutcome(a,'nope').ok,false);
  assert.deepStrictEqual(X.renewOutcome(a,'2027-03-31'),{ok:true,becomesIndefinite:false});
  assert.deepStrictEqual(X.renewOutcome(b,'2027-06-30'),{ok:true,becomesIndefinite:true});
});

console.log(`expiries-calc: ${n} pruebas OK`);
