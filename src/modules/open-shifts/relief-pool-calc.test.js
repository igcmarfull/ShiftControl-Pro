'use strict';
// node src/modules/open-shifts/relief-pool-calc.test.js
const assert=require('assert');
const C=require('./relief-pool-calc.js');
let n=0;
const t=(name,fn)=>{fn();n++;console.log('PASS',name)};

const days={'1':['B','C'],'6':['A']};   // lunes B y C; sábado A
t('disponibilidad por día y turno',()=>{
  assert.strictEqual(C.fits(days,'2027-03-08','B'),true);    // lunes
  assert.strictEqual(C.fits(days,'2027-03-08','a'),false);
  assert.strictEqual(C.fits(days,'2027-03-13','A'),true);    // sábado
  assert.strictEqual(C.fits(days,'2027-03-14','A'),false);   // domingo
  assert.strictEqual(C.fits(null,'2027-03-08','B'),false);
  assert.strictEqual(C.summary(days),'Lun B·C · Sáb A');
  assert.strictEqual(C.slots(days),3);
});

t('monto por área',()=>{
  assert.strictEqual(C.defaultAmount({reliefAmount:{ISLA:35000,TIENDA:30000}},'TIENDA'),30000);
  assert.strictEqual(C.defaultAmount({reliefAmount:{ISLA:35000},defaultExtraPayment:28000},'Tienda'),28000);
  assert.strictEqual(C.defaultAmount({defaultExtraPayment:28000},'ISLA'),28000);
  assert.strictEqual(C.defaultAmount({},'ISLA'),30000);
  assert.strictEqual(C.defaultAmount({reliefAmount:{ISLA:0}},'ISLA'),0);
  assert.strictEqual(C.parseAmount('$35.000'),35000);
  assert.strictEqual(C.parseAmount(''),null);
});

t('del banco, las del área que pueden ese turno',()=>{
  const emps=[{id:'e1',area:'Isla'},{id:'e2',area:'Isla'},{id:'e3',area:'Tienda'},{id:'e4',area:'Isla',active:false}];
  const pool=[{employee_id:'e1',days},{employee_id:'e2',days:{'2':['B']}},{employee_id:'e3',days},{employee_id:'e4',days},{employee_id:'e9',days}];
  assert.deepStrictEqual(C.poolFor(pool,emps,{date:'2027-03-08',code:'B',area:'ISLA'}).map(r=>r.employee_id),['e1']);
  assert.deepStrictEqual(C.poolFor(pool,emps,{date:'2027-03-08',code:'C',area:'TIENDA'}).map(r=>r.employee_id),['e3']);
});

t('seguimiento y minutos hasta que lo tomaron',()=>{
  const o={id:'s1',status:'asignado',createdAt:'2027-03-01T10:00:00Z',assignedAt:'2027-03-01T10:12:30Z'};
  const ev=[{shift_id:'s1',employee_id:'e1',kind:'seen',at:'2027-03-01T10:05:00Z'},{shift_id:'s1',employee_id:'e2',kind:'seen',at:'2027-03-01T10:01:00Z'},
    {shift_id:'s1',employee_id:'e2',kind:'declined',at:'2027-03-01T10:02:00Z'},{shift_id:'s1',employee_id:'e1',kind:'taken',at:'2027-03-01T10:12:30Z'},
    {shift_id:'s2',employee_id:'e1',kind:'seen',at:'2027-03-01T10:00:00Z'}];
  const r=C.timeline(o,ev);
  assert.deepStrictEqual(r.seen.map(e=>e.employee_id),['e2','e1']);
  assert.deepStrictEqual([r.declined.length,r.taken.length,r.minutes],[1,1,13]);
  assert.strictEqual(C.minutesText(13),'en 13 min');
  assert.strictEqual(C.minutesText(0),'al tiro');
  assert.strictEqual(C.minutesText(135),'en 2 h 15 min');
  assert.strictEqual(C.timeline({id:'s3',status:'abierto'},ev).minutes,null);
});

t('sin tomar en 2 horas, asignados solos y cubiertos',()=>{
  const now=new Date('2027-03-01T13:00:00Z');
  const list=[
    {id:'a',status:'abierto',date:'2027-03-02',createdAt:'2027-03-01T10:00:00Z',takers:[]},
    {id:'b',status:'abierto',date:'2027-03-02',createdAt:'2027-03-01T12:30:00Z',takers:[]},
    {id:'c',status:'abierto',date:'2027-03-02',createdAt:'2027-03-01T09:00:00Z',takers:[{employeeId:'e1'}]},
    {id:'d',status:'abierto',date:'2027-02-28',createdAt:'2027-02-27T09:00:00Z',takers:[]},
    {id:'e',status:'asignado',date:'2027-03-03',assignedTo:'e1',autoAssigned:true},
    {id:'f',status:'asignado',date:'2027-03-04',assignedTo:'e1',autoAssigned:true,applied:true},
    {id:'g',status:'asignado',date:'2027-03-04',assignedTo:'e2'}];
  assert.deepStrictEqual(C.stale(list,now,'2027-03-01').map(o=>o.id),['a']);
  assert.deepStrictEqual(C.pendingAuto(list).map(o=>o.id),['e']);
  assert.deepStrictEqual(C.covered(list,'2027-03-01'),{e1:2,e2:1});
});

console.log(`${n} PASS`);
