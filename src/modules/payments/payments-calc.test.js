// Pruebas del calendario de pagos: node src/modules/payments/payments-calc.test.js
const assert=require('assert');
const C=require('./payments-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const today='2026-12-15';
const state={
  holidays:[{date:'2026-12-25'},'2026-12-08'],
  invoices:[
    {id:'f1',proveedor:'Copec',numeroFactura:'1',fechaEmision:'2026-11-20',fechaVencimiento:'2026-12-02',montoTotal:1850000,estado:'pendiente'},
    {id:'f2',proveedor:'Coca-Cola',fechaEmision:'2026-12-04',montoTotal:620000,estado:'pagada'},
    {id:'f3',proveedor:'Aramco',fechaVencimiento:'2026-12-16',montoTotal:38600000,estado:'pendiente'},
    {id:'f4',proveedor:'Por aprobar',fechaVencimiento:'2026-12-17',montoTotal:999,estado:'pendiente',aprobacion:'pendiente_aprobacion'},
    {id:'f5',proveedor:'Enero',fechaVencimiento:'2027-01-05',montoTotal:5,estado:'pendiente'}
  ],
  maintenance:[
    {id:'m1',name:'Seguro incendio',category:'Seguros',nextDue:'2026-12-28',cost:1450000},
    {id:'m2',name:'Fumigación',lastDone:'2026-12-10',frequencyMonths:3,cost:85000,history:[{date:'2026-12-10',cost:80000}]},
    {id:'m3',name:'Extintores',lastDone:'2025-12-31',frequencyMonths:12,cost:0}
  ],
  payments:[
    {id:'p1',type:'imposiciones',name:'Previred',date:'2026-10-13',amount:2940000,repeat:'mensual',paidMonths:['2026-12']},
    {id:'p2',type:'otro',name:'Aguinaldo',date:'2026-12-31',amount:600000},
    {id:'p3',type:'otro',name:'Arriendo',date:'2026-01-31',amount:100,repeat:'mensual'}
  ]
};
ok('días hábiles y repeticiones',()=>{
  assert.strictEqual(C.lastBusinessDay('2026-12',new Set()),'2026-12-31');
  assert.strictEqual(C.lastBusinessDay('2027-01',new Set()),'2027-01-29'); // 31 es domingo
  assert.strictEqual(C.nextBusinessDay('2026-12-13',new Set()),'2026-12-14'); // domingo → lunes
  assert.strictEqual(C.occurrence({date:'2026-01-31',repeat:'mensual'},'2027-02'),'2027-02-28');
  assert.strictEqual(C.occurrence({date:'2026-12-31',repeat:'mensual'},'2026-11'),'');
  assert.strictEqual(C.occurrence({date:'2026-12-31'},'2027-01'),'');
  assert.strictEqual(C.maintenanceDue({lastDone:'2026-11-30',frequencyMonths:3}),'2027-02-28');
  assert.strictEqual(C.weeks('2026-12').length,5);
  assert.strictEqual(C.weeks('2026-12')[0].from,'2026-11-30');
});
ok('eventos del mes',()=>{
  const e=C.events(state,'2026-12',today);
  const by=id=>e.find(x=>x.id===id);
  assert.strictEqual(by('inv:f1').status,'vencida');
  assert.strictEqual(by('inv:f2').status,'pagada');
  assert.strictEqual(by('inv:f3').status,'');
  assert.ok(!by('inv:f4')&&!by('inv:f5'));
  assert.strictEqual(by('mt:m1').kind,'seg');
  assert.strictEqual(by('mt:m2:0').amount,80000);assert.strictEqual(by('mt:m2:0').status,'pagada');
  assert.ok(!by('mt:m2')); // el próximo es en marzo
  assert.strictEqual(by('pay:p1:2026-12').status,'pagada');
  assert.strictEqual(by('pay:p1:2026-12').date,'2026-12-13');
  assert.strictEqual(by('pay:p3:2026-12').date,'2026-12-31');
  // Previred anotado: no se sugiere; sueldos y F29 sí.
  assert.deepStrictEqual(e.filter(x=>x.source==='suggest').map(x=>[x.kind,x.date]),[['tri','2026-12-21'],['sue','2026-12-31']]);
});
ok('resumen',()=>{
  const s=C.summary(state,'2026-12',today);
  assert.strictEqual(s.total,1850000+620000+38600000+1450000+80000+2940000+600000+100);
  assert.strictEqual(s.overdue,1850000);
  assert.strictEqual(s.paidCount,3);
  assert.strictEqual(s.week,38600000); // 15 al 20
  assert.strictEqual(s.remaining,38600000+1450000+600000+100);
  assert.strictEqual(s.next[0].name,'Aramco');
  assert.strictEqual(s.weeks.find(w=>w.now).from,'2026-12-14');
  assert.strictEqual(s.weeks[0].amount,1850000+620000);
});
ok('sin datos',()=>{
  const s=C.summary({},'2027-01','2026-12-15');
  assert.strictEqual(s.total,0);assert.strictEqual(s.suggestions.length,3);
  assert.strictEqual(s.suggestions[0].date,'2027-01-13');
});
console.log(n,'PASS');
