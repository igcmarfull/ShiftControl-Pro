// Pruebas del cierre de mes guiado: node src/modules/month-close/month-close-calc.test.js
const assert=require('assert');
const C=require('./month-close-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const base={
  employees:[{id:'a',name:'Ana',active:true},{id:'b',name:'Bea',active:true},{id:'x',name:'Inactiva',active:false}],
  plans:[{employeeId:'a',date:'2026-11-02',code:'A'},{employeeId:'b',date:'2026-11-02',code:'B'},{employeeId:'a',date:'2026-11-03',code:'D'},{employeeId:'x',date:'2026-11-03',code:'C'},{employeeId:'b',date:'2026-11-30',code:'C'}],
  executions:[{employeeId:'a',date:'2026-11-02',status:'Presente'}],
  requests:[{status:'pendiente',type:'Vacaciones',from:'2026-11-28',to:'2026-12-02'},{status:'pendiente',type:'Permiso',from:'2026-12-05',to:'2026-12-05'},{status:'aprobada',type:'Permiso',from:'2026-11-05'}],
  cashShortages:[{date:'2026-11-10',amount:10000,status:'Pendiente',employeeId:'b'},{date:'2026-11-11',amount:5000,status:'Recuperado'}],
  additional:[{date:'2026-11-04',amount:35000,paid:'Pendiente'}],
  invoices:[{fechaEmision:'2026-11-03',montoTotal:100,aprobacion:'pendiente_aprobacion'},{fechaEmision:'2026-11-04',montoTotal:50}],
  settings:{fuelTanks:[{id:'t',name:'93'}]},
  tankReadings:[{tankId:'t',kind:'varillaje',date:'2026-11-01'}]
};
ok('días y mes sugerido',()=>{
  assert.strictEqual(C.daysOf('2026-02').length,28);
  assert.deepStrictEqual(C.daysOf('2026-11','2026-11-03'),['2026-11-01','2026-11-02','2026-11-03']);
  assert.strictEqual(C.suggestedMonth('2026-12-05'),'2026-11');
  assert.strictEqual(C.suggestedMonth('2026-01-03'),'2025-12');
  assert.strictEqual(C.suggestedMonth('2026-12-19'),'2026-12');
});
ok('turnos sin registrar: solo A/B/C, activos y antes de hoy',()=>{
  const u=C.unregistered(base,'2026-11','2026-12-01');
  assert.deepStrictEqual(u.map(x=>`${x.name}${x.date}${x.code}`),['Bea2026-11-02B','Bea2026-11-30C']);
  assert.strictEqual(C.unregistered(base,'2026-11','2026-11-30').length,1);
});
ok('lista del mes terminado',()=>{
  const days=C.daysOf('2026-11').filter(d=>d!=='2026-11-14');
  const r=C.checks({state:base,month:'2026-11',today:'2026-12-01',fuelDays:days});
  const by=Object.fromEntries(r.items.map(i=>[i.key,i]));
  assert.strictEqual(by.attendance.tone,'bad');assert.ok(by.attendance.detail.includes('Bea 02-11 B'));
  assert.strictEqual(by.requests.tone,'bad');assert.strictEqual(by.requests.title,'1 solicitud pendiente');
  assert.strictEqual(by.fuel.tone,'warn');assert.ok(by.fuel.detail.includes('14-11'));
  assert.strictEqual(by.tanks.tone,'warn');assert.strictEqual(by.tanks.detail,'93: 29');
  assert.strictEqual(by.shortages.tone,'warn');assert.ok(by.shortages.detail.includes('$10.000 · Bea'));
  assert.ok(by.additional.detail.includes('1 por pagar'));
  assert.strictEqual(by.invoices.tone,'warn');
  assert.strictEqual(r.bad,2);assert.strictEqual(r.inProgress,false);
});
ok('sin datos de Comisiones no se revisa y todo listo da cero en rojo',()=>{
  const clean={employees:[],plans:[],executions:[],settings:{}};
  const r=C.checks({state:clean,month:'2026-11',today:'2026-12-01',fuelDays:null});
  assert.ok(!r.items.some(i=>i.key==='fuel'||i.key==='tanks'));
  assert.strictEqual(r.bad,0);assert.strictEqual(r.warn,0);
});
console.log(`${n} PASS`);
