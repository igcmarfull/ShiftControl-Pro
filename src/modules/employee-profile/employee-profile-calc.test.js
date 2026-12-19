// Pruebas de la Ficha 360: node src/modules/employee-profile/employee-profile-calc.test.js
const assert=require('assert');
const C=require('./employee-profile-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const today='2026-12-19';
const state={
  employees:[{id:'a',name:'Ana',area:'Isla',active:true,start:'2019-05-02',documents:[{name:'Contrato',type:'Contrato',date:'2019-05-02'}]},{id:'b',name:'Bea',area:'Isla',active:true},{id:'c',name:'Caro',area:'Tienda',active:true}],
  plans:[{employeeId:'a',date:'2026-12-14',code:'A'},{employeeId:'a',date:'2026-12-15',code:'A'},{employeeId:'a',date:'2026-12-16',code:'D'},{employeeId:'a',date:'2026-12-17',code:'B'},{employeeId:'a',date:'2026-12-18',code:'C'},{employeeId:'a',date:'2025-01-01',code:'A'}],
  executions:[
    {employeeId:'a',date:'2026-12-14',status:'Presente'},{employeeId:'a',date:'2026-12-15',status:'Atrasado',lateMinutes:18},
    {employeeId:'a',date:'2026-12-17',status:'Ausente',replacementId:'b'},
    {employeeId:'b',date:'2026-12-14',status:'Presente'},{employeeId:'b',date:'2026-12-15',status:'Presente'},
    {employeeId:'c',date:'2026-12-14',status:'Ausente'},
    {employeeId:'a',date:'2026-12-10',status:'Presente',generatedFromExecutionId:'z'}
  ],
  absences:[{employeeId:'a',type:'V',from:'2026-07-06',to:'2026-07-10'}],
  additional:[{employeeId:'a',date:'2026-10-20',amount:35000,paid:'Pagado'},{employeeId:'a',date:'2025-10-20',amount:99}],
  cashShortages:[{employeeId:'a',date:'2026-09-08',amount:9000,status:'Recuperado'},{employeeId:'a',date:'2026-11-08',amount:-4000,status:'Pendiente'},{employeeId:'a',date:'2026-11-09',amount:1000,status:'Rechazado'}],
  evaluations:[{employeeId:'a',period:'2026-06',scores:{x:'green',y:'yellow'}},{employeeId:'a',period:'2026-10',scores:{x:5,y:4}}],
  requests:[{employeeId:'a',type:'Vacaciones',status:'aprobada',from:'2026-12-22',to:'2026-12-26',decidedAt:'2026-12-12T10:00:00Z'}]
};
ok('antigüedad y nota de evaluación',()=>{
  assert.deepStrictEqual(C.seniority('2019-05-02',today),{years:7,months:7});
  assert.strictEqual(C.seniorityText({years:1,months:0}),'1 año');
  assert.strictEqual(C.seniorityText({years:0,months:0}),'menos de un mes');
  assert.strictEqual(C.evalScore({scores:{a:'green',b:'red'}}),60);
  assert.strictEqual(C.evalScore({scores:{a:4,b:5}}),90);
  assert.strictEqual(C.evalScore({scores:{}}),null);
});
ok('mapa de un año, turnos y asistencia',()=>{
  const r=C.build(state,'a',today);
  assert.strictEqual(r.cells.length,371);
  assert.strictEqual(new Date(r.first+'T12:00:00').getDay(),1); // parte un lunes
  const kind=d=>r.cells.find(c=>c.date===d).t;
  assert.strictEqual(kind('2026-12-14'),'p');
  assert.strictEqual(kind('2026-12-15'),'t');
  assert.strictEqual(kind('2026-12-16'),'d');
  assert.strictEqual(kind('2026-12-17'),'a');
  assert.strictEqual(kind('2026-12-18'),'s'); // planificado sin registro
  assert.strictEqual(kind('2026-07-08'),'v');
  assert.strictEqual(kind('2026-12-20'),'f');
  assert.deepStrictEqual(r.shifts,{A:2,B:1,C:1,D:1});
  assert.strictEqual(r.attendance.present,2);assert.strictEqual(r.attendance.absent,1);
  assert.strictEqual(Math.round(r.attendance.pct),67);
  assert.strictEqual(Math.round(r.teamAttendance.pct),80); // Ana 2/3 + Bea 2/2
  assert.strictEqual(r.late30,1);
  assert.strictEqual(r.worked,2);
});
ok('dinero, evaluación e historial',()=>{
  const r=C.build(state,'a',today);
  assert.deepStrictEqual(r.shortages,{count:2,amount:13000,recovered:1});
  assert.strictEqual(r.additional.amount,35000);assert.strictEqual(r.additional.covered,0);
  assert.strictEqual(r.lastEval.period,'2026-10');assert.strictEqual(r.lastEval.score,90);
  assert.strictEqual(r.events[0].title,'Ausencia cubierta');
  assert.ok(r.events.some(x=>x.title==='Vacaciones aprobada'&&x.date==='2026-12-12'));
  assert.ok(r.events.some(x=>x.title==='Atraso de 18 minutos'));
  assert.ok(r.events.some(x=>x.title==='Ausencia cubierta'));
  assert.ok(!r.events.some(x=>x.detail.amount===1000)); // rechazado fuera
  assert.strictEqual(r.events.at(-1).title,'Contrato');
  assert.strictEqual(C.build(state,'b',today).additional.covered,1);
});
ok('persona inexistente',()=>{
  assert.strictEqual(C.build(state,'zz',today),null);
  assert.strictEqual(C.build({},'a',today),null);
});
console.log(n,'PASS');
