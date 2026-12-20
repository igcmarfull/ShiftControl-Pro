// Pruebas del Portal de la trabajadora. Sin dependencias: node src/modules/worker-portal/worker-portal-calc.test.js
const assert=require('assert');
const C=require('./worker-portal-calc.js');
let n=0;
const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const shifts={A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00'};

ok('el turno A empieza la noche anterior a su fecha',()=>{
  const w=C.shiftWindow('2026-12-21','A',shifts);
  assert.strictEqual(C.iso(w.start),'2026-12-20');
  assert.strictEqual(w.start.getHours(),23);
  assert.strictEqual(C.iso(w.end),'2026-12-21');
  assert.strictEqual(w.end.getHours(),7);
  assert.strictEqual(w.shift.hours,8);
});

const plans=[
  {date:'2026-12-19',code:'B'},{date:'2026-12-20',code:'D'},{date:'2026-12-21',code:'A'},
  {date:'2026-12-22',code:'C'},{date:'2026-12-23',code:'C'},{date:'2026-12-24',code:'B'},{date:'2026-12-26',code:'B'}
];
ok('próximos turnos: salta descansos, ausencias y lo que ya terminó',()=>{
  const now=new Date(2026,11,19,16,0);
  const list=C.upcoming({plans,absences:[{type:'Permiso',start:'2026-12-23',end:'2026-12-23'}],shifts,now});
  assert.deepStrictEqual(list.map(x=>`${x.date}${x.code}`),['2026-12-21A','2026-12-22C','2026-12-24B','2026-12-26B']);
  assert.strictEqual(C.countdown(list[0].start-now),'mañana');
});
ok('en turno ahora: marca now',()=>{
  const list=C.upcoming({plans,absences:[],shifts,now:new Date(2026,11,19,10,0)});
  assert.strictEqual(list[0].date,'2026-12-19');
  assert.strictEqual(list[0].now,true);
});
ok('semana de lunes a domingo con horas y tope 42',()=>{
  const w=C.week({plans,absences:[],shifts,today:'2026-12-23'});
  assert.strictEqual(w.days[0].date,'2026-12-21');
  assert.strictEqual(w.days[6].date,'2026-12-27');
  assert.strictEqual(w.shifts,5);
  assert.strictEqual(w.hours,40);
  assert.strictEqual(w.over,false);
});
ok('cuenta regresiva en texto',()=>{
  assert.strictEqual(C.countdown(35*60000),'en 35 min');
  assert.strictEqual(C.countdown((5*60+20)*60000),'en 5 h 20 min');
  assert.strictEqual(C.countdown(3*86400000),'en 3 días');
});
ok('avisos: solo lo resuelto en las últimas 2 semanas',()=>{
  const list=C.notices([
    {id:'1',status:'aprobada',type:'Vacaciones',decidedAt:'2026-12-18T10:00:00Z'},
    {id:'2',status:'rechazada',type:'Permiso',decidedAt:'2026-11-01T10:00:00Z'},
    {id:'3',status:'pendiente',type:'Permiso'}
  ],'2026-12-19');
  assert.deepStrictEqual(list.map(x=>x.id),['1']);
});
ok('validación igual que el servidor',()=>{
  assert.strictEqual(C.validate({type:'Vacaciones',from:'2026-12-18'},'2026-12-19'),'La fecha no puede ser anterior a hoy.');
  assert.strictEqual(C.validate({type:'Vacaciones',from:'2026-12-22',to:'2026-12-21'},'2026-12-19'),'La fecha final no puede ser anterior a la inicial.');
  assert.strictEqual(C.validate({type:'Cambio de turno',from:'2026-12-22'},'2026-12-19'),'Indica con quién cambias el turno o a qué turno pasas.');
  assert.strictEqual(C.validate({type:'Permiso',from:'2026-12-22',to:'2026-12-22'},'2026-12-19'),'');
});
ok('fechas en español',()=>{
  assert.strictEqual(C.dayLabel('2026-12-20','2026-12-19'),'Mañana');
  assert.strictEqual(C.longDate('2026-12-24'),'jueves 24 de diciembre');
  assert.strictEqual(C.shortRange('2026-12-30','2027-01-03'),'30 dic – 3 ene');
});
console.log(`${n} pruebas OK`);
