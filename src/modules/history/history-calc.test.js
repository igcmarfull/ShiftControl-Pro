// Pruebas del historial: node src/modules/history/history-calc.test.js
const assert=require('assert');
const H=require('./history-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

const then={
  settings:{company:'Demo'},
  employees:[{id:'e1',name:'Uno'},{id:'e2',name:'Dos'}],
  plans:[{id:'p1',employeeId:'e1',date:'2026-12-01',code:'A'},{id:'p2',employeeId:'e2',date:'2026-12-01',code:'B'},{id:'p3',employeeId:'e2',date:'2026-12-02',code:'C'}],
  executions:[{id:'x1',employeeId:'e2',date:'2026-12-01',status:'Presente'},{id:'x2',employeeId:'e1',date:'2026-12-01',replacementId:'e2',status:'Ausente'}],
  invoices:[{id:'f1',numero:1},{id:'f2',numero:2}],
  audit:[{id:'a1'}]
};
const now={
  settings:{company:'Demo'},
  employees:[{id:'e1',name:'Uno'}],
  // p1 se volvió a crear con otro id: mismo turno (persona y fecha), no cuenta como borrado.
  plans:[{id:'p1-bis',employeeId:'e1',date:'2026-12-01',code:'B'},{id:'p9',employeeId:'e1',date:'2026-12-03',code:'A'}],
  executions:[],
  invoices:[{id:'f1',numero:1}],
  audit:[{id:'a1'},{id:'a2'}]
};

ok('compare: lo borrado por lista y lo agregado después',()=>{
  const r=H.compare(then,now);
  const c=k=>r.collections.find(x=>x.key===k);
  assert.deepStrictEqual(c('plans').missing.map(x=>x.id),['p2','p3']);
  assert.strictEqual(c('plans').added,1);
  assert.deepStrictEqual(c('invoices').missing.map(x=>x.id),['f2']);
  assert.strictEqual(c('employees').missing.length,1);
  assert.strictEqual(c('audit').skip,true);
});

ok('compare: persona borrada con sus turnos y asistencias (también como reemplazo)',()=>{
  const r=H.compare(then,now);
  assert.strictEqual(r.people.length,1);
  const p=r.people[0];
  assert.strictEqual(p.employee.id,'e2');
  assert.deepStrictEqual(p.related.plans.map(x=>x.id),['p2','p3']);
  assert.deepStrictEqual(p.related.executions.map(x=>x.id).sort(),['x1','x2']);
  assert.strictEqual(p.total,4);
  assert.ok(!p.related.invoices);
});

ok('restore: agrega solo lo que falta y no modifica el estado actual',()=>{
  const r=H.compare(then,now);
  const before=JSON.stringify(now);
  const out=H.restore(now,H.personItems(r.people[0]));
  assert.strictEqual(JSON.stringify(now),before);
  assert.strictEqual(out.added,5);
  assert.deepStrictEqual(out.state.employees.map(e=>e.id),['e1','e2']);
  assert.strictEqual(out.state.plans.length,4);
  const again=H.restore(out.state,H.personItems(r.people[0]));
  assert.strictEqual(again.added,0);
});

ok('restore: no pisa un turno que se volvió a planificar y nunca recupera el historial',()=>{
  const out=H.restore(now,{plans:[{id:'p1',employeeId:'e1',date:'2026-12-01',code:'A'}],audit:[{id:'a0'}]});
  assert.strictEqual(out.added,0);
  assert.strictEqual(out.state.plans.find(p=>p.date==='2026-12-01').code,'B');
  assert.strictEqual(out.state.audit.length,2);
});

ok('statsDelta y textos',()=>{
  const d=H.statsDelta({employees:2,plans:3,audit:1},{employees:1,plans:5,audit:9});
  assert.deepStrictEqual(d.map(x=>[x.key,x.delta]),[['plans',2],['employees',-1]]);
  assert.strictEqual(H.count('employees',1),'1 trabajador');
  assert.strictEqual(H.count('plans',1200),'1.200 turnos');
  assert.strictEqual(H.count('otraLista',2),'2 otraLista');
});

console.log(`${n} pruebas del historial: OK`);
