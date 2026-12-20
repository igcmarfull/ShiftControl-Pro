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
ok('mes del calendario: empieza en lunes, cuenta turnos, noches, domingos y feriados',()=>{
  const m=C.month({plans,absences:[],shifts,holidays:[{date:'2026-12-25',name:'Navidad'},'2026-12-08'],year:2026,month:11,today:'2026-12-20'});
  assert.strictEqual(m.title,'diciembre 2026');
  assert.strictEqual(m.cells[0],null);
  assert.strictEqual(m.cells[1].date,'2026-12-01');
  assert.strictEqual(m.cells.length%7,0);
  assert.strictEqual(m.summary.shifts,6);
  assert.strictEqual(m.summary.hours,48);
  assert.strictEqual(m.summary.nights,1);
  assert.strictEqual(m.summary.holidays,2);
  assert.strictEqual(m.cells.find(c=>c&&c.date==='2026-12-25').holiday,'Navidad');
  assert.strictEqual(m.cells.find(c=>c&&c.date==='2026-12-20').today,true);
});
ok('botones rápidos de fechas',()=>{
  assert.deepStrictEqual(C.quickRange('manana','2026-12-19'),['2026-12-20','2026-12-20']);
  assert.deepStrictEqual(C.quickRange('finde','2026-12-16'),['2026-12-19','2026-12-20']);
  assert.deepStrictEqual(C.quickRange('finde','2026-12-20'),['2026-12-20','2026-12-20']);
  assert.deepStrictEqual(C.quickRange('semana','2026-12-16'),['2026-12-21','2026-12-27']);
  assert.deepStrictEqual(C.quickRange('semana','2026-12-21'),['2026-12-28','2027-01-03']);
});
ok('cielo según el horario y anillo',()=>{
  assert.strictEqual(C.skyOf(C.parseShift(shifts,'A')),'night');
  assert.strictEqual(C.skyOf(C.parseShift(shifts,'B')),'morning');
  assert.strictEqual(C.skyOf(C.parseShift(shifts,'C')),'afternoon');
  assert.strictEqual(C.skyOf(null),'rest');
  const now=new Date(2026,11,19,11,0);
  const [n]=C.upcoming({plans,absences:[],shifts,now});
  assert.strictEqual(C.ringFraction(n,now),0.5);
  assert.strictEqual(C.clock((7*60+47)*60000).big,'7:47');
  assert.strictEqual(C.clock(35*60000).text,'35 min');
});
console.log(`${n} pruebas OK`);
