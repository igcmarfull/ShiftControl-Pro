// Pruebas de inspections-calc.js con datos ficticios.
// Uso: node src/modules/inspections/inspections-calc.test.js
const assert=require('assert');
const C=require('./inspections-calc.js');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const T='2026-12-20';

t('estado y texto del plazo de una observación',()=>{
  assert.strictEqual(C.obsStatus({due:'2026-12-18'},T).key,'overdue');
  assert.strictEqual(C.dueText(C.obsStatus({due:'2026-12-19'},T)),'Venció ayer');
  assert.strictEqual(C.dueText(C.obsStatus({due:'2026-12-20'},T)),'Vence hoy');
  assert.strictEqual(C.obsStatus({due:'2026-12-27'},T).key,'soon');
  assert.strictEqual(C.obsStatus({due:'2026-12-28'},T).key,'open');
  assert.strictEqual(C.obsStatus({},T).key,'nodate');
  assert.strictEqual(C.obsStatus({done:true,due:'2026-12-01'},T).key,'done');
});

t('resumen: abiertas en orden, visitas del año, multas y última nota',()=>{
  const list=[
    {id:'v1',entity:'SEC',date:'2026-11-10',result:'obs',observations:[{id:'a',text:'Extintor vencido',due:'2026-12-25'},{id:'b',text:'Señalética',done:true}]},
    {id:'v2',entity:'Auditoría del distribuidor',date:'2026-12-05',result:'obs',score:88,observations:[{id:'c',text:'Baño sin jabón',due:'2026-12-10'},{id:'d',text:'Pintar líneas'}]},
    {id:'v3',entity:'Auditoría del distribuidor',date:'2026-09-05',result:'ok',score:'81',observations:[]},
    {id:'v4',entity:'Dirección del Trabajo',date:'2026-06-01',result:'multa',fine:450000,observations:[]},
    {id:'v5',entity:'SEC',date:'2025-12-01',result:'multa',fine:100000,observations:[]}
  ];
  const s=C.summary(list,T);
  assert.deepStrictEqual(s.items.map(x=>x.obs.id),['c','a','d']);
  assert.deepStrictEqual([s.open,s.overdue,s.soon,s.year],[3,1,1,4]);
  assert.strictEqual(s.fines,450000);
  assert.deepStrictEqual(s.lastScore,{score:88,date:'2026-12-05',prev:81});
  assert.strictEqual(C.visitOpen(list[1]),2);
});

t('limpiar el formulario',()=>{
  assert.match(C.clean({entity:'Nadie',date:T,result:'ok'}).error,/quién/);
  assert.match(C.clean({entity:'SEC',date:'',result:'ok'}).error,/fecha/);
  assert.match(C.clean({entity:'SEC',date:T,result:'obs',observations:[{text:'  '}]}).error,/observación/);
  assert.match(C.clean({entity:'SEC',date:T,result:'ok',score:'ochenta'}).error,/número/);
  const r=C.clean({entity:'SEC',date:T,result:'multa',fine:'$ 1.200.000',score:'7,5',observations:[{text:' Cambiar manguera ',due:'2027-01-05',owner:'Mantención'},{text:''}]},{id:'v9',now:'2026-12-20T10:00:00Z',by:'Admin Demo'});
  assert.strictEqual(r.visit.fine,1200000);
  assert.strictEqual(r.visit.score,7.5);
  assert.strictEqual(r.visit.observations.length,1);
  assert.strictEqual(r.visit.observations[0].text,'Cambiar manguera');
  assert.strictEqual(r.visit.observations[0].done,false);
  assert.strictEqual(r.visit.createdBy,'Admin Demo');
  assert.strictEqual(C.clean({entity:'SEC',date:T,result:'ok',fine:5000}).visit.fine,0);
});

console.log(`${n} pruebas OK`);
