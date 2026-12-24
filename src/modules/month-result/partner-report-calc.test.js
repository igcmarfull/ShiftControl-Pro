// Pruebas del informe para el banco o un socio: node src/modules/month-result/partner-report-calc.test.js
const assert=require('assert');
const C=require('./month-result-calc.js');
const P=require('./partner-report-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

const state={
  invoices:[{id:'f1',fechaEmision:'2026-11-03',montoTotal:7000000},{id:'f2',fechaEmision:'2026-11-12',montoTotal:120000,categoria:'Servicios'}],
  payments:[
    {id:'p1',type:'sueldos',name:'Sueldos',date:'2025-01-30',amount:4000000,repeat:'mensual'},
    {id:'p2',type:'imposiciones',name:'Previred',date:'2025-01-13',amount:1000000,repeat:'mensual'},
    {id:'p3',type:'impuestos',name:'F29',date:'2026-11-20',amount:300000}
  ],
  financeExpenses:[{id:'e1',date:'2026-11-10',amount:250000,status:'Rendido'}],
  maintenance:[{id:'m1',name:'Extintores',history:[{date:'2026-11-08',cost:80000}]}],
  cashShortages:[{id:'s1',date:'2026-11-02',amount:50000,status:'Pendiente'}]
};

ok('estado de resultados agrupado',()=>{
  const r=C.month(state,'2026-11',{sales:10000000,fuel:3000000});
  const s=P.statement(r.lines);
  assert.strictEqual(s.income,13000000);
  assert.strictEqual(s.purchases,7000000);
  assert.strictEqual(s.gross,6000000);
  assert.strictEqual(s.people,5000000);
  assert.strictEqual(s.operations,120000+250000+80000+50000);
  assert.strictEqual(s.taxes,300000);
  assert.strictEqual(s.result,r.result,'el resultado agrupado es el mismo del Resultado del mes');
  assert.deepStrictEqual(s.detail.people.map(x=>x.key),['salaries','contributions']);
});

ok('frases, tendencia, litros y capacidad de pago',()=>{
  const data={},lines={};
  const inc=[9,9,9,9,9,9,10,10,10,11,11,11];
  for(let i=0;i<12;i++){
    const m=C.shiftMonth('2026-11',i-11);
    data[m]={sales:inc[i]*1e6,fuel:3e6};
  }
  const h=C.history(state,'2026-11',data,12);
  const months=h.months.map((x,i)=>({...x,liters:i===11?110000:100000}));
  h.months.forEach(x=>{lines[x.month]=C.month(state,x.month,data[x.month]).lines});
  const now=C.compare(C.month(state,'2026-11',data['2026-11']),C.month(state,'2026-10',data['2026-10']));
  const r=P.build({now,months,lines,recipient:'banco'});
  assert.strictEqual(r.count,12);
  assert.ok(Math.abs(r.trend-1/13)<1e-9,String(r.trend));
  const keys=r.highlights.map(x=>x.key);
  assert.deepStrictEqual(keys,['income','result','streak','trend','liters','margin','capacity']);
  assert.ok(/Se vendieron 110\.000 litros de combustible, 10 % más que el promedio \(100\.000 L\)/.test(r.highlights[4].text),r.highlights[4].text);
  assert.ok(/Capacidad de pago estimada: hasta \$/.test(r.highlights[6].text));
  assert.strictEqual(r.avgGroups.people,5000000);
  // Para un socio no va la capacidad de pago.
  assert.ok(!P.build({now,months,lines,recipient:'socio'}).highlights.some(x=>x.key==='capacity'));
});

ok('sin datos no inventa frases',()=>{
  const r=P.build({now:null,months:[]});
  assert.deepStrictEqual(r.highlights,[]);
  assert.strictEqual(r.avgResult,null);
});

console.log(`\n${n} pruebas OK`);
