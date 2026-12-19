// Pruebas de mantenciones. Sin dependencias: node src/modules/maintenance/maintenance-calc.test.js
const assert=require('assert');
const C=require('./maintenance-calc.js');
let n=0;
const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const today='2026-12-19';

ok('sumar meses respeta el fin de mes',()=>{
  assert.strictEqual(C.addMonths('2026-01-31',1),'2026-02-28');
  assert.strictEqual(C.addMonths('2027-11-30',3),'2028-02-29');
  assert.strictEqual(C.addMonths('2026-12-19',12),'2027-12-19');
  assert.strictEqual(C.addMonths('2022-01-10',60),'2027-01-10');
});
ok('próximo vencimiento: manual o último + frecuencia',()=>{
  assert.strictEqual(C.nextDue({lastDone:'2026-06-30',frequencyMonths:6}),'2026-12-30');
  assert.strictEqual(C.nextDue({lastDone:'2026-06-30',frequencyMonths:6,nextDue:'2027-01-15'}),'2027-01-15');
  assert.strictEqual(C.nextDue({frequencyMonths:12}),'');
  assert.strictEqual(C.nextDue({lastDone:'2026-06-30',frequencyMonths:0}),'');
});
ok('estados: vencido, por vencer (30 días), al día, sin fecha',()=>{
  assert.strictEqual(C.status({nextDue:'2026-11-14'},today).key,'vencido');
  assert.strictEqual(C.status({nextDue:'2026-11-14'},today).days,-35);
  assert.strictEqual(C.status({nextDue:'2027-01-18'},today).key,'por_vencer');
  assert.strictEqual(C.status({nextDue:'2027-01-19'},today).key,'al_dia');
  assert.strictEqual(C.status({nextDue:today},today).key,'por_vencer');
  assert.strictEqual(C.status({},today).key,'sin_fecha');
});
ok('textos de plazo',()=>{
  assert.strictEqual(C.dueText(C.status({nextDue:'2026-11-14'},today)),'Venció hace 35 días');
  assert.strictEqual(C.dueText(C.status({nextDue:today},today)),'Vence hoy');
  assert.strictEqual(C.dueText(C.status({nextDue:'2027-01-02'},today)),'En 14 días');
});
ok('marcar hecho calcula el siguiente',()=>{
  assert.deepStrictEqual(C.markDone({frequencyMonths:3},'2026-12-19'),{lastDone:'2026-12-19',nextDue:'2027-03-19'});
  assert.deepStrictEqual(C.markDone({frequencyMonths:0},'2026-12-19'),{lastDone:'2026-12-19',nextDue:''});
});
ok('orden: vencidos primero',()=>{
  const list=C.sorted([{name:'b',nextDue:'2027-06-01'},{name:'a',nextDue:'2026-12-01'},{name:'c'},{name:'d',nextDue:'2026-12-30'}],today);
  assert.deepStrictEqual(list.map(x=>x.name),['a','d','c','b']);
});
ok('calendario de 12 meses repite los periódicos y deja lo vencido en el mes actual',()=>{
  const buckets=C.timeline([{name:'Fumigación',nextDue:'2027-01-05',frequencyMonths:3},{name:'Extintores',nextDue:'2026-11-14',frequencyMonths:12}],today);
  assert.strictEqual(buckets.length,12);
  assert.strictEqual(buckets[0].month,'2026-12');
  assert.deepStrictEqual(buckets[0].items.map(x=>x.item.name),['Extintores']);
  assert.ok(buckets[0].items[0].overdue);
  assert.deepStrictEqual(buckets.filter(b=>b.items.some(x=>x.item.name==='Fumigación')).map(b=>b.month),['2027-01','2027-04','2027-07','2027-10']);
  assert.deepStrictEqual(buckets.filter(b=>b.items.some(x=>x.item.name==='Extintores')).map(b=>b.month),['2026-12','2027-11']);
});
ok('resumen',()=>{
  assert.deepStrictEqual(C.summary([{nextDue:'2026-11-01'},{nextDue:'2027-01-01'},{nextDue:'2027-09-01'},{}],today),{vencido:1,por_vencer:1,al_dia:1,sin_fecha:1,total:4});
});
console.log(`${n} pruebas de mantenciones OK`);
