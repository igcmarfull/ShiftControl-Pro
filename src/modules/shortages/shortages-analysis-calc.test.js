// Pruebas del análisis de faltantes: node src/modules/shortages/shortages-analysis-calc.test.js
const assert=require('assert');
const C=require('./shortages-analysis-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const emps=[{id:'d',name:'Daniela',area:'Isla'},{id:'f',name:'Francisca',area:'Isla'}];
const list=[
  {date:'2026-11-13',amount:42000,employeeId:'d',shift:'C',status:'Recuperado'}, // viernes
  {date:'2026-11-14',amount:18500,employeeId:'d',shift:'Turno C',status:'Pendiente'}, // sábado
  {date:'2026-11-05',amount:10000,employeeId:'d',shift:'c',status:'Recuperado'}, // jueves
  {date:'2026-11-11',amount:-16000,employeeId:'f',shift:'B',status:'En revisión'}, // miércoles, monto negativo
  {date:'2026-11-12',amount:9999,employeeId:'f',shift:'A',status:'Rechazado'},
  {date:'2026-10-02',amount:5000,employeeId:'d',shift:'C',status:'Recuperado'},
  {date:'2026-08-02',amount:7000,employeeId:'f',shift:'A',status:'Recuperado'}
];
ok('día de la semana y turno',()=>{
  assert.strictEqual(C.weekday('2026-11-16'),0);assert.strictEqual(C.weekday('2026-11-22'),6);
  assert.strictEqual(C.shiftOf({shift:'Turno B'}),'B');assert.strictEqual(C.shiftOf({shift:''}),'');
  assert.strictEqual(C.prevMonth('2026-01'),'2025-12');
});
ok('totales del mes sin los rechazados',()=>{
  const a=C.analyze(list,emps,'2026-11');
  assert.strictEqual(a.total,86500);assert.strictEqual(a.count,4);
  assert.strictEqual(a.prevTotal,5000);assert.strictEqual(a.change,81500);
  assert.strictEqual(a.recovered,52000);assert.strictEqual(a.recoveredCount,2);
  assert.strictEqual(a.open,34500);assert.strictEqual(a.openCount,2);
});
ok('ranking, historia y aviso a los 3',()=>{
  const a=C.analyze(list,emps,'2026-11');
  assert.deepStrictEqual(a.ranking.map(p=>[p.name,p.amount,p.count]),[['Daniela',70500,3],['Francisca',16000,1]]);
  assert.deepStrictEqual(a.ranking[0].history,[0,0,1,3]);assert.strictEqual(a.ranking[0].before,1);
  assert.deepStrictEqual(a.ranking[1].history,[1,0,0,1]);
  assert.strictEqual(a.alerts.length,1);assert.strictEqual(a.alerts[0].employeeId,'d');
});
ok('mapa turno × día',()=>{
  const a=C.analyze(list,emps,'2026-11');
  assert.strictEqual(a.grid[2].days[4].amount,42000);assert.strictEqual(a.grid[2].days[5].amount,18500);
  assert.strictEqual(a.grid[2].days[3].amount,10000);assert.strictEqual(a.grid[1].days[2].amount,16000);
  assert.strictEqual(a.topShift.shift,'C');assert.strictEqual(a.topShift.amount,70500);
  assert.strictEqual(a.topDay.day,'Vie');assert.strictEqual(a.maxCell,42000);
});
console.log(`${n} PASS`);
