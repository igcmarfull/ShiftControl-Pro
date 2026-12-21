// Pruebas de todos-calc.js con datos ficticios.
// Uso: node src/modules/todos/todos-calc.test.js
const assert=require('assert');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const C=require('./todos-calc.js');
const T='2026-12-21';
const st={todos:[
  {id:'a',text:'Llamar al técnico del surtidor 4',date:'2026-12-18'},
  {id:'b',text:'Pagar la patente comercial',date:'2026-12-24'},
  {id:'c',text:'Renovar el seguro de incendio',date:'2027-01-05'},
  {id:'d',text:'Firmar el préstamo',date:'2026-12-21',doneAt:'2026-12-21T09:30:00'},
  {id:'e',text:'Sin fecha'},{id:'f',text:'  '}
],todoDone:{'waste:aceite':'2026-12-20'}};
const auto=[{key:'rec:1',text:'Revisar la diferencia del diésel',date:T,view:'recepcion',tag:'Estanques'},{key:'waste:aceite',text:'Pedir retiro',date:T}];

t('agrupa en atrasados, hoy, esta semana y más adelante',()=>{
  const g=C.groups(st,auto,T);
  assert.deepStrictEqual(g.map(x=>x.key),['overdue','today','week','later']);
  assert.strictEqual(g[0].items[0].late,3);
  assert.deepStrictEqual(g[1].items.map(x=>x.key),['rec:1']);
  assert.deepStrictEqual(g[3].items.map(x=>x.id),['c','e']);
});
t('los automáticos descartados y los hechos no aparecen',()=>{
  const keys=C.open(st,auto,T).map(x=>x.key);
  assert.ok(!keys.includes('waste:aceite'));
  assert.ok(!keys.includes('own:d'));
  assert.ok(!keys.includes('own:f'));
  assert.deepStrictEqual(C.counts(st,auto,T),{total:5,overdue:1,today:1});
});
t('hechos de la última semana y aviso de la mañana',()=>{
  assert.deepStrictEqual(C.recentDone(st,T).map(x=>x.id),['d']);
  const m=C.morningText({todos:[{id:'1',text:'Uno',date:T},{id:'2',text:'Dos',date:T},{id:'3',text:'Viejo',date:'2026-12-01'}]},T);
  assert.strictEqual(m.title,'Hoy tienes 2 pendientes');
  assert.strictEqual(m.body,'Dos · Uno. Y 1 atrasado.');
  assert.strictEqual(C.morningText({todos:[]},T),null);
});
console.log(`${n} pruebas OK`);
