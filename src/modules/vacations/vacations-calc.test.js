// Pruebas del saldo de vacaciones. Sin dependencias: node src/modules/vacations/vacations-calc.test.js
const assert=require('assert');
const C=require('./vacations-calc.js');
let n=0;
const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const near=(a,b)=>assert.ok(Math.abs(a-b)<0.01,`${a} ≠ ${b}`);

ok('días hábiles: sin sábados, domingos ni feriados',()=>{
  // 21 al 27-12-2026: lunes a domingo, con Navidad el viernes 25.
  assert.strictEqual(C.businessDays('2026-12-21','2026-12-27',[{date:'2026-12-25'}]),4);
  assert.strictEqual(C.businessDays('2026-12-26','2026-12-27',[]),0);
  assert.strictEqual(C.businessDays('2026-12-28','2026-12-21',[]),0);
});
ok('años y meses cumplidos, aniversario de 29 de febrero',()=>{
  assert.strictEqual(C.fullYears('2020-03-08','2026-03-07'),5);
  assert.strictEqual(C.fullYears('2020-03-08','2026-03-08'),6);
  assert.strictEqual(C.fullMonths('2026-03-08','2026-12-07'),8);
  assert.strictEqual(C.anniversary('2024-02-29',1),'2025-02-28');
});
ok('feriado progresivo',()=>{
  assert.strictEqual(C.progressiveExtra(12,0),0);
  assert.strictEqual(C.progressiveExtra(13,0),1);
  assert.strictEqual(C.progressiveExtra(16,0),2);
  // Con 10 años anteriores, cada 3 años en la empresa suma 1.
  assert.strictEqual(C.progressiveExtra(3,10),1);
  assert.strictEqual(C.progressiveExtra(3,25),1); // solo cuentan 10 anteriores
  assert.strictEqual(C.daysForYear(6,10),17);
});
ok('primer año: acumula pero aún no puede tomarlas',()=>{
  const s=C.summary({id:'e',start:'2026-05-17'},{today:'2026-12-19'});
  assert.strictEqual(s.status,'first_year');
  near(s.accrued,7*1.25);
  assert.strictEqual(s.exigible,0);
  assert.strictEqual(s.firstUsable,'2027-05-17');
});
ok('sin saldo inicial: períodos desde el ingreso menos lo registrado',()=>{
  const abs=[{id:'a',employeeId:'e',type:'Vacaciones',start:'2025-03-10',end:'2025-03-14'},{id:'b',employeeId:'e',type:'Licencia',start:'2025-05-01',end:'2025-05-09'},{id:'c',employeeId:'x',type:'Vacaciones',start:'2025-03-10',end:'2025-03-14'}];
  const s=C.summary({id:'e',start:'2023-03-08'},{absences:abs,today:'2026-12-19'});
  assert.strictEqual(s.periods.length,3);
  assert.strictEqual(s.used,5);
  assert.strictEqual(s.exigible,40);
  assert.strictEqual(s.periods[0].pending,10); // descuenta el más antiguo
  near(s.accrued,9*1.25);
  assert.strictEqual(s.status,'tope');
  assert.strictEqual(s.deadline,'2027-03-08');
});
ok('con saldo inicial: solo suma aniversarios posteriores y descuenta lo posterior',()=>{
  const abs=[{id:'a',employeeId:'e',type:'Vacaciones',start:'2026-02-02',end:'2026-02-06'},{id:'b',employeeId:'e',type:'V',from:'2026-01-05',to:'2026-01-09'}];
  const s=C.summary({id:'e',start:'2022-03-08',vacationOpening:{date:'2026-01-31',days:8}},{absences:abs,today:'2026-12-19'});
  // 8 iniciales + 15 del aniversario 08-03-2026 − 5 de febrero (enero queda antes del saldo).
  assert.strictEqual(s.used,5);
  assert.strictEqual(s.exigible,18);
  assert.strictEqual(s.periods.length,2);
  assert.strictEqual(s.periods[0].kind,'opening');
  assert.strictEqual(s.periods[0].pending,3);
  assert.strictEqual(s.status,'tope');
});
ok('vacaciones futuras: descuentan y quedan como programadas',()=>{
  const abs=[{id:'a',employeeId:'e',type:'Vacaciones',start:'2027-01-11',end:'2027-01-15'}];
  const s=C.summary({id:'e',start:'2024-09-01',vacationOpening:{date:'2026-12-01',days:12}},{absences:abs,today:'2026-12-19'});
  assert.strictEqual(s.upcoming.length,1);
  assert.strictEqual(s.exigible,7);
  assert.strictEqual(s.takenYear,0);
  assert.strictEqual(s.status,'ok');
});
ok('sin fecha de ingreso',()=>{
  assert.strictEqual(C.summary({id:'e'},{today:'2026-12-19'}).status,'no_start');
});
console.log(`${n} PASS`);
