// Pruebas de las solicitudes. Sin dependencias: node src/modules/requests/requests-calc.test.js
const assert=require('assert');
const C=require('./requests-calc.js');
let n=0;
const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

ok('días entre fechas, incluidos ambos extremos',()=>assert.deepStrictEqual(C.datesBetween('2026-12-30','2027-01-02'),['2026-12-30','2026-12-31','2027-01-01','2027-01-02']));
ok('sin fecha final cuenta solo el primer día',()=>assert.deepStrictEqual(C.datesBetween('2026-12-24',''),['2026-12-24']));
ok('días hábiles: lunes 21 a domingo 27 de diciembre con feriado el 25',()=>assert.strictEqual(C.workingDays('2026-12-21','2026-12-27',[{date:'2026-12-25'}]),4));
ok('días hábiles: fin de semana = 0',()=>assert.strictEqual(C.workingDays('2026-12-19','2026-12-20'),0));

const plans=[
  {employeeId:'a',date:'2026-12-22',code:'B'},{employeeId:'b',date:'2026-12-22',code:'B'},{employeeId:'c',date:'2026-12-22',code:'C'},
  {employeeId:'a',date:'2026-12-23',code:'B'},{employeeId:'b',date:'2026-12-23',code:'D'},{employeeId:'c',date:'2026-12-23',code:'C'}
];
const ids=['a','b','c'];
ok('dotación por turno descuenta ausencias',()=>{
  assert.deepStrictEqual(C.shiftCounts({plans,absences:[],employeeIds:ids,date:'2026-12-22'}),{A:0,B:2,C:1});
  assert.deepStrictEqual(C.shiftCounts({plans,absences:[{employeeId:'b',from:'2026-12-22',to:'2026-12-22'}],employeeIds:ids,date:'2026-12-22'}),{A:0,B:1,C:1});
});
ok('vacaciones: la persona sale de su turno cada día',()=>{
  const rows=C.impact({type:'Vacaciones',employeeId:'a',from:'2026-12-22',to:'2026-12-23'},{plans,absences:[],employeeIds:ids});
  assert.strictEqual(rows.length,2);
  assert.deepStrictEqual(rows[0].after,{A:0,B:1,C:1});
  assert.deepStrictEqual(rows[1].after,{A:0,B:0,C:1});
  const w=C.warnings(rows);
  assert.deepStrictEqual(w.map(x=>`${x.date}:${x.shift}:${x.level}`),['2026-12-22:B:one','2026-12-23:B:empty']);
});
ok('cambio con otra persona intercambia los turnos',()=>{
  const rows=C.impact({type:'Cambio de turno',employeeId:'a',swapWithId:'c',from:'2026-12-22'},{plans,absences:[],employeeIds:ids});
  assert.deepStrictEqual(rows[0].after,{A:0,B:2,C:1});
  assert.strictEqual(C.warnings(rows).length,0);
});
ok('cambio a otro turno sin pareja',()=>{
  const rows=C.impact({type:'Cambio de turno',employeeId:'a',targetCode:'C',from:'2026-12-23'},{plans,absences:[],employeeIds:ids});
  assert.deepStrictEqual(rows[0].after,{A:0,B:0,C:2});
});
ok('vacaciones usadas en el año, en días hábiles',()=>{
  const abs=[{employeeId:'a',type:'Vacaciones',from:'2026-12-28',to:'2027-01-08'},{employeeId:'a',type:'Licencia',from:'2026-03-02',to:'2026-03-06'}];
  assert.strictEqual(C.vacationDaysInYear(abs,'a',2026),4);
  assert.strictEqual(C.vacationDaysInYear(abs,'a',2027),6);
});
ok('validación',()=>{
  assert.strictEqual(C.validate({employeeId:'a',type:'Vacaciones',from:'2026-12-22',to:'2026-12-26'},'2026-12-19'),'');
  assert.match(C.validate({employeeId:'a',type:'Vacaciones',from:'2026-12-18',to:'2026-12-26'},'2026-12-19'),/anterior a hoy/);
  assert.match(C.validate({employeeId:'a',type:'Vacaciones',from:'2026-12-22',to:'2026-12-20'},'2026-12-19'),/final/);
  assert.match(C.validate({employeeId:'a',type:'Cambio de turno',from:'2026-12-22'},'2026-12-19'),/con quién/);
  assert.match(C.validate({type:'Permiso',from:'2026-12-22',to:'2026-12-22'}),/persona/);
});
console.log(`${n} pruebas de solicitudes OK`);
