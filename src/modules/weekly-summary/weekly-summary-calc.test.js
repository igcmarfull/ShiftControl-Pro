// Pruebas del resumen semanal: node src/modules/weekly-summary/weekly-summary-calc.test.js
const assert=require('assert');
const W=require('./weekly-summary-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

const state={
  employees:[{id:'e1',name:'Ana Demo',documents:[{name:'Contrato plazo fijo',type:'Contrato',expires:'2026-12-29'}]},{id:'e2',name:'Bea Demo'},{id:'e3',name:'Cata Demo'}],
  additional:[{date:'2026-12-15',employeeId:'e2',amount:35000,paid:'Pendiente'},{date:'2026-12-16',employeeId:'e2',amount:35000,paid:'Pagado'},{date:'2026-12-09',employeeId:'e1',amount:35000}],
  cashShortages:[{date:'2026-12-18',employeeId:'e3',shift:'C',amount:12400},{date:'2026-12-19',employeeId:'e1',shift:'C',amount:23300},{date:'2026-12-20',employeeId:'e2',shift:'A',amount:6600}],
  executions:[{date:'2026-12-14',employeeId:'e1',status:'Presente'},{date:'2026-12-14',employeeId:'e2',status:'Atrasado'},{date:'2026-12-15',employeeId:'e3',status:'Ausente'},{date:'2026-12-15',employeeId:'e1',status:'Presente'},
    {date:'2026-12-08',employeeId:'e1',status:'Presente'}],
  absences:[{employeeId:'e3',type:'L',start:'2026-12-15',end:'2026-12-22'}],
  requests:[{type:'Permiso',employeeId:'e2',status:'pendiente'},{type:'Vacaciones',employeeId:'e1',status:'aprobada',decidedAt:'2026-12-16T10:00:00Z'}]
};
const sales={};['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'].forEach((d,i)=>sales[d]=2e6+i*1e5);
['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20'].forEach((d,i)=>sales[d]=2.1e6+i*1e5+(i===5?1e6:0));

ok('semana de lunes a domingo, aunque se pida un miércoles',()=>{
  assert.deepStrictEqual(W.weekRange('2026-12-16'),{from:'2026-12-14',to:'2026-12-20'});
  assert.deepStrictEqual(W.weekRange('2026-12-20'),{from:'2026-12-14',to:'2026-12-20'});
});

ok('KPIs contra la semana anterior',()=>{
  const r=W.summarize({state,from:'2026-12-14',sales,liters:null,today:'2026-12-21',holidays:{'2026-12-25':'Navidad'}});
  assert.strictEqual(r.kpis.sales.now,2.1e6*7+21e5+1e6);
  assert.strictEqual(r.kpis.sales.prev,2e6*7+21e5);
  assert.ok(r.kpis.sales.change>0.1);
  assert.strictEqual(r.kpis.liters.now,null,'sin litros: null, no 0');
  assert.deepStrictEqual([r.kpis.additional.count,r.kpis.additional.amount,r.kpis.additional.prevAmount,r.kpis.additional.pending],[2,70000,35000,1]);
  assert.deepStrictEqual([r.kpis.shortages.count,r.kpis.shortages.amount],[3,42300]);
  assert.strictEqual(r.kpis.attendance.pct,3/4);
  assert.strictEqual(r.kpis.attendance.late,1);
});

ok('lo que pasó: mejor día, faltantes por turno, adicionales, ausencias',()=>{
  const r=W.summarize({state,from:'2026-12-14',sales,today:'2026-12-21'});
  const t=r.happened.map(x=>x.title);
  assert.strictEqual(t[0],'Mejor día: sábado 19');
  assert.ok(t.includes('3 faltantes de caja: $42.300'));
  assert.match(r.happened.find(x=>x.title.startsWith('3 faltantes')).detail,/2 de 3 en el turno C/);
  assert.ok(t.includes('2 jornadas adicionales: $70.000'));
  assert.ok(t.includes('Cata Demo con licencia'));
  assert.ok(t.includes('1 solicitud respondida'));
});

ok('lo que viene: feriado, solicitudes, contrato, regreso y fin de mes',()=>{
  const r=W.summarize({state,from:'2026-12-21',sales,today:'2026-12-21',holidays:{'2026-12-25':'Navidad','2027-01-01':'Año Nuevo'},legalNext:2});
  const t=r.upcoming.map(x=>x.title);
  assert.ok(t.includes('Año Nuevo: viernes 1'),t.join(' | '));
  assert.ok(!t.some(x=>x.startsWith('Navidad')),'Navidad es de esta semana, no de la siguiente');
  assert.ok(t.includes('1 solicitud por responder'));
  assert.ok(t.includes('2 problemas legales en el rol'));
  assert.ok(t.includes('Fin de mes el jueves 31'));
  const r2=W.summarize({state,from:'2026-12-14',sales,today:'2026-12-21'});
  assert.ok(r2.upcoming.some(x=>x.title==='Vence Contrato plazo fijo de Ana Demo'));
  assert.ok(r2.upcoming.some(x=>x.title==='Vuelve Cata'&&/miércoles 23/.test(x.detail)));
});

ok('semana vacía: sin hallazgos ni errores',()=>{
  const r=W.summarize({state:{},from:'2026-12-14',sales:null,today:'2026-12-16'});
  assert.deepStrictEqual(r.happened,[]);
  assert.strictEqual(r.kpis.attendance.pct,null);
  assert.strictEqual(r.done,false);
});

ok('semana en curso: compara con los mismos días de la anterior',()=>{
  const part={};Object.keys(sales).filter(d=>d<'2026-12-17').forEach(d=>part[d]=sales[d]);
  const r=W.summarize({state,from:'2026-12-14',sales:part,today:'2026-12-17'});
  assert.strictEqual(r.kpis.sales.days,3);
  assert.strictEqual(r.kpis.sales.prev,2e6*3+3e5);
  assert.strictEqual(r.kpis.sales.now,2.1e6*3+3e5);
  assert.ok(r.kpis.sales.change>0);
});

console.log(`weekly-summary-calc: ${n} pruebas OK`);
