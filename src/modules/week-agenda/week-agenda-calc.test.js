// Pruebas de week-agenda-calc.js con datos ficticios.
// Uso: node src/modules/week-agenda/week-agenda-calc.test.js
const assert=require('assert');
const C=require('./week-agenda-calc.js');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const T='2026-12-21';

t('meses que toca la semana',()=>{
  assert.deepStrictEqual(C.months('2026-12-28'),['2026-12','2027-01']);
  assert.deepStrictEqual(C.months(T),['2026-12']);
});

t('dotación del día por área y quién está fuera',()=>{
  const state={employees:[{id:'e0',name:'Camila Rojas',area:'Isla'},{id:'e1',name:'Valentina Muñoz',area:'Tienda'},{id:'e2',name:'Javiera Soto',area:'Isla'},{id:'e3',name:'Fernanda Díaz',area:'Isla',active:false}],
    plans:[{employeeId:'e0',date:T,code:'B'},{employeeId:'e1',date:T,code:'C'},{employeeId:'e2',date:T,code:'V'},{employeeId:'e3',date:T,code:'B'},{employeeId:'e0',date:'2026-12-22',code:'D'}]};
  const s=C.staffOf(state,T);
  assert.deepStrictEqual([s.total,s.isla,s.tienda],[2,1,1]);
  assert.deepStrictEqual(s.off,[{name:'Javiera Soto',code:'V'}]);
  assert.strictEqual(C.staffOf(state,'2026-12-22').total,0);
});

t('agenda: cada cosa en su día, lo vencido arriba y la plata de la semana',()=>{
  const state={employees:[{id:'e1',name:'Valentina Muñoz'}],
    requests:[{id:'r1',employeeId:'e1',type:'Vacaciones',from:'2026-12-22',to:'2026-12-26',status:'pendiente'},{id:'r2',employeeId:'e1',type:'Permiso',from:'2026-12-01',to:'2026-12-01',status:'pendiente'}],
    absences:[{employeeId:'e1',type:'Licencia',start:'2026-12-24',end:'2026-12-30'}],
    holidays:[{date:'2026-12-25',name:'Navidad'}],
    inspections:[{entity:'SEC',observations:[{text:'Extintor',due:'2026-12-23'},{text:'Señalética',due:'2026-12-10'},{text:'Listo',due:'2026-12-22',done:true}]}],
    fuelClaims:[{folio:'REC-2026-001',guide:'884512'},{folio:'REC-2026-002',sentAt:'x'}]};
  const payments=[{name:'Previred',date:'2026-12-14',amount:900000,status:'vencida',source:'suggest'},
    {name:'Arriendo',date:'2026-12-24',amount:1500000,status:'',source:'manual'},
    {name:'Sueldos diciembre',date:'2026-12-31',amount:null,status:'',source:'suggest'},
    {name:'Extintores',date:'2026-12-26',amount:85000,status:'',source:'maintenance'},
    {name:'Factura pagada',date:'2026-12-22',amount:10,status:'pagada',source:'invoice'}];
  const docs=[{title:'Contrato a plazo',name:'Valentina Muñoz',date:'2026-12-23'},{title:'Licencia de conducir',name:'X',date:'2026-12-01'}];
  const fuel=C.fuelOrderDates([{label:'Diésel',days:3.4},{label:'Gasolina 93',days:12}],'2026-12-20',2.5);
  assert.deepStrictEqual(fuel.map(f=>f.date),['2026-12-20','2026-12-29']);
  const w=C.build({state,today:T,payments,docs,fuel});
  assert.strictEqual(w.days.length,7);
  assert.strictEqual(w.end,'2026-12-27');
  const ev=d=>w.days.find(x=>x.date===d).events.map(e=>`${e.kind}:${e.title}`);
  assert.deepStrictEqual(ev(T),['fuel:Pedir Diésel']);
  assert.deepStrictEqual(ev('2026-12-22'),['people:Vacaciones por responder']);
  assert.deepStrictEqual(ev('2026-12-23'),['due:Contrato a plazo','due:Corregir: Extintor']);
  assert.deepStrictEqual(ev('2026-12-24'),['pay:Arriendo','people:Empieza: Licencia']);
  assert.deepStrictEqual(ev('2026-12-25'),['due:Feriado']);
  assert.deepStrictEqual(ev('2026-12-26'),['due:Extintores']);
  assert.strictEqual(w.urgent[0].rank,0);
  const titles=w.urgent.map(u=>u.title);
  ['Pedir Diésel','Observación vencida · SEC','Venció Previred','Venció Licencia de conducir','Un reclamo al distribuidor sin enviar','Responder vacaciones'].forEach(x=>assert.ok(titles.includes(x),x));
  assert.ok(!titles.some(x=>/permiso/i.test(x)),'la solicitud que ya pasó no aparece');
  assert.deepStrictEqual(w.money.map(m=>m.name),['Arriendo','Extintores']);
  assert.strictEqual(w.moneyTotal,1585000);
  assert.deepStrictEqual(w.counts,{fuel:1,pay:1,due:4,people:2,todo:0});
  assert.strictEqual(w.staff.unplanned.length,7);
});

console.log(`${n} pruebas OK`);
