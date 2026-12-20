// Pruebas del resumen para contabilidad y del costo de extras: node src/modules/month-summary/month-summary-calc.test.js
const assert=require('assert');
const C=require('./month-summary-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

// 01-11-2026 es domingo. Feriado el 2026-11-02 (lunes, de prueba).
const st={
  settings:{A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00'},
  holidays:[{date:'2026-11-02',name:'Feriado de prueba'}],
  employees:[{id:'a',name:'Ana',rut:'11.111.111-1',area:'Isla',active:true},{id:'b',name:'Bea',area:'Isla',active:true},
    {id:'t',name:'Tere',area:'Tienda',active:true},{id:'x',name:'Xime',area:'Isla',active:false}],
  plans:[{employeeId:'a',date:'2026-11-01',code:'B'},{employeeId:'a',date:'2026-11-02',code:'C'},{employeeId:'a',date:'2026-11-03',code:'A'},
    {employeeId:'b',date:'2026-11-01',code:'C'},{employeeId:'b',date:'2026-11-04',code:'B'},{employeeId:'b',date:'2026-11-05',code:'B'}],
  executions:[
    {id:'e1',employeeId:'a',date:'2026-11-01',status:'Presente'},
    {id:'e2',employeeId:'a',date:'2026-11-02',status:'Atrasado',lateMinutes:15},
    {id:'e3',employeeId:'b',date:'2026-11-01',status:'Licencia',replacementId:'a'},
    {id:'e4',employeeId:'a',date:'2026-11-01',status:'Presente',source:'replacement-attendance',replacementShift:'C'},
    {id:'e5',employeeId:'b',date:'2026-11-04',status:'Vacaciones'},
    {id:'e6',employeeId:'x',date:'2026-11-06',status:'Presente'},
    {id:'e7',employeeId:'b',date:'2026-12-01',status:'Presente'}
  ],
  additional:[
    {id:'s1',employeeId:'a',date:'2026-11-01',source:'sunday',amount:20000,shift:'B'},
    {id:'r1',employeeId:'a',date:'2026-11-01',source:'replacement',replacedEmployeeId:'b',generatedFromExecutionId:'e3',amount:40000,shift:'C'},
    {id:'m1',employeeId:'b',date:'2026-11-07',source:'manual',reason:'Faltaba gente',amount:35000,shift:'B'},
    {id:'m2',employeeId:'t',date:'2026-10-10',source:'manual',reason:'Cubre vacaciones de Ana',amount:30000,shift:'B'},
    {id:'r2',employeeId:'a',date:'2026-10-11',source:'replacement',replacedEmployeeId:'b',amount:40000,shift:'B'}
  ],
  absences:[{employeeId:'b',type:'Vacaciones',start:'2026-10-11',end:'2026-10-12'}],
  cashShortages:[{employeeId:'a',date:'2026-11-02',amount:5000,status:'Pendiente'},{employeeId:'a',date:'2026-11-03',amount:9000,status:'Rechazado'},
    {employeeId:'b',date:'2026-11-05',amount:2000,status:'Aprobado'}]
};

ok('horas por turno con colación',()=>{
  assert.strictEqual(C.hoursOf(st.settings,'A'),7.5);
  assert.strictEqual(C.hoursOf({B:'08:00–13:00'},'B'),5);
  assert.strictEqual(C.hoursOf({},'C'),7.5);
});
ok('motivo de cada adicional',()=>{
  const m=id=>C.motive(st,st.additional.find(a=>a.id===id));
  assert.strictEqual(m('s1'),'domingo');
  assert.strictEqual(m('r1'),'licencia');
  assert.strictEqual(m('m1'),'otros');
  assert.strictEqual(m('m2'),'vacaciones');
  assert.strictEqual(m('r2'),'vacaciones');
});
ok('filas por persona',()=>{
  const r=C.rows(st,'2026-11','2026-11-20');
  assert.deepStrictEqual(r.rows.map(x=>x.name),['Ana','Bea','Tere','Xime']);
  const ana=r.rows[0];
  // Domingo 1 (B + reemplazo C cuentan como un día), feriado 2.
  assert.strictEqual(ana.shifts,2);
  assert.strictEqual(ana.hours,15);
  assert.strictEqual(ana.sundays,1);
  assert.strictEqual(ana.holidays,1);
  assert.strictEqual(ana.replacements,1);
  assert.strictEqual(ana.extras,0);
  assert.strictEqual(ana.additionalAmount,60000);
  assert.strictEqual(ana.lateMinutes,15);
  assert.strictEqual(ana.shortages,1);
  assert.strictEqual(ana.shortageAmount,5000);
  assert.deepStrictEqual(ana.review,['1 turno sin registrar','1 faltante sin resolver']);
  const bea=r.rows[1];
  assert.strictEqual(bea.medical,1);
  assert.strictEqual(bea.vacations,1);
  assert.strictEqual(bea.extras,1);
  assert.strictEqual(bea.shifts,1);
  assert.strictEqual(bea.shortageAmount,2000);
  assert.deepStrictEqual(bea.review,['1 turno sin registrar']);
  assert.strictEqual(r.rows[3].shifts,1,'la inactiva aparece si trabajó en el mes');
  assert.strictEqual(r.totals.shifts,4);
  assert.strictEqual(r.review,2);
});
ok('detalle día a día',()=>{
  const d=C.days(st,'2026-11','a','2026-11-20');
  assert.strictEqual(d.length,30);
  assert.strictEqual(d[0].dow,'dom');
  assert.strictEqual(d[0].note,'Reemplazo');
  assert.strictEqual(d[0].amount,60000);
  assert.ok(/Atraso 15 min/.test(d[1].note)&&/Feriado de prueba/.test(d[1].note));
  assert.strictEqual(d[2].missing,true);
  assert.strictEqual(d[2].note,'Sin registrar');
  assert.strictEqual(d[3].worked,false);
});
ok('hojas de faltantes y adicionales',()=>{
  assert.deepStrictEqual(C.shortagesOf(st,'2026-11').map(x=>x.amount),[5000,2000]);
  const a=C.additionalOf(st,'2026-11');
  assert.deepStrictEqual(a.map(x=>x.motive),['Pago de domingo','Licencias','Falta de gente y otros']);
  assert.strictEqual(a[1].replaced,'Bea');
});
ok('costo de extras por mes y motivo',()=>{
  const c=C.extraCost(st,{to:'2026-11',months:3});
  assert.deepStrictEqual(c.months.map(m=>m.month),['2026-09','2026-10','2026-11']);
  assert.strictEqual(c.total,165000);
  assert.deepStrictEqual(c.byMotive,{domingo:20000,licencia:40000,vacaciones:70000,otros:35000});
  assert.strictEqual(c.monthsWithData,2);
  assert.strictEqual(c.avg,82500);
  assert.strictEqual(c.shifts,4);
  assert.strictEqual(c.avgExtras,72500);
  assert.strictEqual(c.avgShiftCost,36250);
  assert.deepStrictEqual(c.top,{motive:'vacaciones',label:'Vacaciones',share:42});
  const isla=C.extraCost(st,{to:'2026-11',months:3,area:'ISLA'});
  assert.strictEqual(isla.total,135000);
  assert.strictEqual(C.extraCost({},{to:'2026-11'}).top,null);
});
console.log(`${n} pruebas`);
console.log('PASS');
