// Pruebas de la comparación de efectivo controlador contra iTam: node src/modules/cash-control/cash-controller-calc.test.js
'use strict';
const assert=require('assert');
const K=require('./cash-controller-calc.js');
const FR=require('../tanks/fuel-report-calc.js');
const F=require('../tanks/fuel-report-fixtures.js');
let n=0;
const ok=(name,fn)=>{try{fn();n++;console.log('PASS',name)}catch(e){console.log('FAIL',name);console.log(e);process.exitCode=1}};

const rep=(date,period,cash,pumps)=>({kind:'informe',id:`inf-${period}`,period,date,to:`${date}T23:03`,pay:[{name:'Efectivo',liters:1,amount:cash},{name:'Visa',liters:1,amount:5}],...(pumps?{cash:pumps}:{})});

ok('el informe del controlador trae el efectivo total y por surtidor',()=>{
  const r=FR.parseReport(F.report17);
  assert.strictEqual(FR.cashOf(r),7160719);
  assert.deepStrictEqual(r.cash,[{pump:2,liters:38.213,amount:60000}]);
  const c=FR.compact(r);
  assert.deepStrictEqual(c.cash,[[2,60000]]);
  assert.deepStrictEqual(FR.cashByPump(c),[{pump:2,amount:60000}]);
});
ok('un informe sin la tabla por surtidor se guarda como antes (sin cash)',()=>{
  const r=FR.parseReport(F.report17);r.cash=[];
  assert.strictEqual('cash' in FR.compact(r),false);
});
ok('compara por día: cuadra, controlador marca más, iTam marca más',()=>{
  const res=K.compare({from:'2026-12-01',to:'2026-12-31',
    reports:[rep('2026-12-17','7731',7160719,[[2,60000]]),rep('2026-12-18','7732',6984210),rep('2026-12-19','7733',7402880),rep('2026-12-20','7734',7000000)],
    itam:[{date:'2026-12-17',cash:7160719},{date:'2026-12-18',cash:6000000},{date:'2026-12-18',cash:984210.4},{date:'2026-12-19',cash:7260880},{date:'2026-12-20',cash:7100000}],
    rendered:{'2026-12-17':7160719}});
  assert.deepStrictEqual(res.rows.map(r=>r.status),['ok','ok','more','less']);
  assert.strictEqual(res.rows[2].diff,142000);
  assert.strictEqual(res.rows[3].diff,-100000);
  assert.strictEqual(res.rows[0].rendered,7160719);
  assert.strictEqual(res.rows[1].rendered,null);
  assert.deepStrictEqual(res.rows[0].pumps,[{pump:2,amount:60000}]);
  assert.strictEqual(res.worst.date,'2026-12-19');
  assert.strictEqual(res.totals.diff,42000);
  assert.strictEqual(res.totals.more,1);assert.strictEqual(res.totals.less,1);
});
ok('dos períodos el mismo día se suman',()=>{
  const res=K.compare({from:'2026-12-01',to:'2026-12-31',reports:[rep('2026-12-20','20',3000000,[[3,100]]),rep('2026-12-20','21',4000000,[[3,50],[4,10]])],itam:[{date:'2026-12-20',cash:7000500}]});
  assert.strictEqual(res.rows.length,1);
  assert.strictEqual(res.rows[0].controller,7000000);
  assert.strictEqual(res.rows[0].reports,2);
  assert.strictEqual(res.rows[0].status,'ok');
  assert.deepStrictEqual(res.rows[0].pumps,[{pump:3,amount:150},{pump:4,amount:10}]);
});
ok('sin iTam o sin informe se marca aparte y no entra al total',()=>{
  const res=K.compare({from:'2026-12-01',to:'2026-12-31',reports:[rep('2026-12-20','1',5)],itam:[{date:'2026-12-19',cash:9}],itamDays:['2026-12-18']});
  assert.deepStrictEqual(res.rows.map(r=>[r.date,r.status]),[['2026-12-18','noreport'],['2026-12-19','noreport'],['2026-12-20','noitam']]);
  assert.strictEqual(res.totals.days,0);
  assert.strictEqual(res.worst,null);
});
ok('fuera del tramo y guías se ignoran',()=>{
  const res=K.compare({from:'2026-12-10',to:'2026-12-20',reports:[rep('2026-12-09','1',5),{kind:'guia',date:'2026-12-12'}],itam:[{date:'2026-12-21',cash:9}]});
  assert.strictEqual(res.rows.length,0);
});
console.log(`${n} pruebas OK`);
