// Pruebas del resultado del mes: node src/modules/month-result/month-result-calc.test.js
const assert=require('assert');
const C=require('./month-result-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const state={
  invoices:[
    {id:'f1',fechaEmision:'2026-11-03',montoTotal:7000000},
    {id:'f2',fechaEmision:'2026-11-20',montoTotal:4900000,aprobacion:'aprobada'},
    {id:'f3',fechaEmision:'2026-11-21',montoTotal:999,aprobacion:'pendiente_aprobacion'},
    {id:'f4',fechaEmision:'2026-10-21',montoTotal:11000000},
    {id:'f5',fechaEmision:'2026-11-10',montoTotal:38600000,categoria:'Combustible'},
    {id:'f6',fechaEmision:'2026-11-12',montoTotal:120000,categoria:'Servicios'}
  ],
  payments:[
    {id:'p1',type:'sueldos',name:'Sueldos',date:'2026-06-30',amount:9860000,repeat:'mensual'},
    {id:'p2',type:'imposiciones',name:'Previred',date:'2026-06-13',amount:2940000,repeat:'mensual'},
    {id:'p3',type:'otro',name:'Luz',date:'2026-11-05',amount:900000},
    {id:'p4',type:'impuestos',name:'F29',date:'2026-12-20',amount:1}
  ],
  financeExpenses:[
    {id:'e1',date:'2026-11-10',amount:250000,status:'Rendido'},
    {id:'e2',date:'2026-11-11',amount:5000,status:'Rechazado'}
  ],
  maintenance:[{id:'m1',name:'Extintores',history:[{date:'2026-11-08',cost:305000},{date:'2026-10-02',cost:85000}]}],
  cashShortages:[
    {id:'s1',date:'2026-11-02',amount:40000,status:'Pendiente'},
    {id:'s2',date:'2026-11-05',amount:18000,status:'En revisión'},
    {id:'s3',date:'2026-11-06',amount:50000,status:'Recuperado'},
    {id:'s4',date:'2026-11-07',amount:70000,status:'Descontado de sueldo'}
  ],
  additional:[{id:'a1',date:'2026-11-15',amount:45000}]
};

ok('salidas del mes desde la app',()=>{
  const o=C.outflows(state,'2026-11');
  assert.strictEqual(o.purchases.amount,11900000);
  assert.strictEqual(o.services.amount,120000);
  assert.strictEqual(o.fuelInvoices.amount,38600000); // no se cuenta
  assert.strictEqual(o.salaries.amount,9860000);
  assert.strictEqual(o.contributions.amount,2940000);
  assert.strictEqual(o.taxes.amount,0);
  assert.strictEqual(o.expenses.amount,1150000); // gasto rendido + pago «otro»
  assert.strictEqual(o.maintenance.amount,305000);
  assert.strictEqual(o.shortages.amount,58000); // sin recuperados ni descontados
  assert.strictEqual(o.additional.amount,45000);
});

ok('resultado, margen y datos que faltan',()=>{
  const m=C.month(state,'2026-11',{sales:18400000,fuel:9850000});
  assert.strictEqual(m.income,28250000);
  assert.strictEqual(m.outcome,11900000+120000+9860000+2940000+1150000+305000+58000+45000);
  assert.strictEqual(m.fuelInvoices.count,1);
  assert.strictEqual(m.result,m.income-m.outcome);
  assert.ok(Math.abs(m.storeMargin-(18400000-11900000)/18400000)<1e-9);
  assert.deepStrictEqual(m.missing,[]);
  const sinVentas=C.month(state,'2026-11',{sales:null,fuel:9850000});
  assert.deepStrictEqual(sinVentas.missing,['sales']);
  assert.strictEqual(sinVentas.storeMargin,null);
  // Antes de anotar los sueldos (mayo) se avisa que faltan.
  assert.deepStrictEqual(C.month(state,'2026-05',{sales:1,fuel:1}).missing,['salaries','contributions']);
  const enCurso=C.month(state,'2026-12',{sales:1,fuel:1,today:'2026-12-19'});
  assert.ok(enCurso.inProgress);assert.strictEqual(enCurso.until,'2026-12-19');
});

ok('comparación, cascada y gasto',()=>{
  const now=C.month(state,'2026-11',{sales:18400000,fuel:9850000});
  const prev=C.month(state,'2026-10',{sales:17000000,fuel:9000000});
  const c=C.compare(now,prev);
  const compras=c.lines.find(l=>l.key==='purchases');
  assert.strictEqual(compras.prev,11000000);
  assert.strictEqual(compras.diff,900000);
  assert.ok(Math.abs(compras.per100-11900000/28250000*100)<1e-9);
  assert.strictEqual(c.resultDiff,now.result-prev.result);
  const w=C.waterfall(c);
  assert.strictEqual(w.steps[0].key,'sales');
  assert.strictEqual(w.steps.find(s=>s.key==='taxes'),undefined); // sin monto no sale
  assert.strictEqual(w.result,now.result);
  assert.strictEqual(w.top,28250000);
  assert.deepStrictEqual(C.spending(c).map(l=>l.key).slice(0,3),['purchases','salaries','contributions']);
});

ok('últimos 12 meses',()=>{
  const data={'2026-10':{sales:17000000,fuel:9000000},'2026-11':{sales:18400000,fuel:9850000},'2026-06':{sales:1000,fuel:0}};
  const h=C.history(state,'2026-11',data,12);
  assert.strictEqual(h.months.length,12);
  assert.strictEqual(h.months[0].month,'2025-12');
  assert.strictEqual(h.months[11].month,'2026-11');
  assert.ok(h.losses.some(x=>x.month==='2026-06'));
  assert.strictEqual(h.best.month,'2026-10'); // octubre: menos compras y mantenciones
  assert.strictEqual(C.shiftMonth('2026-01',-1),'2025-12');
});

console.log(`${n} PASS`);
