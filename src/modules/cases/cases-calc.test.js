// Pruebas de cases-calc.js con datos ficticios.
// Uso: node src/modules/cases/cases-calc.test.js
const assert=require('assert');
const C=require('./cases-calc.js');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const T='2026-12-20';
const state={employees:[{id:'e3',name:'Fernanda Díaz'},{id:'e5',name:'Daniela Torres'}],
  cashShortages:[
    {date:'2026-12-04',amount:52000,employeeId:'e3',shift:'C',status:'Descontado'},
    {date:'2026-12-11',amount:18500,employeeId:'e5',shift:'B',status:'Pendiente'},
    {date:'2026-12-15',amount:4500,employeeId:'e3',shift:'C',status:'Pendiente'},
    {date:'2026-11-28',amount:3000,employeeId:'e3',shift:'A',status:'Recuperado'},
    {date:'2026-12-09',amount:800,employeeId:'e5',shift:'B',status:'Rechazado'},
    {date:'2026-08-01',amount:9000,employeeId:'e3',shift:'C',status:'Descontado'}]};

t('señales de cada módulo',()=>{
  const s=C.shortageSignals(state,'2026-11-21',T);
  assert.strictEqual(s.length,4,'sin el rechazado ni el antiguo');
  assert.match(s[0].detail,/Fernanda Díaz · turno tarde/);
  const cash=C.cashSignals([{date:'2026-12-11',status:'more',diff:25000},{date:'2026-12-12',status:'ok',diff:300},{date:'2026-12-13',status:'less',diff:-800}]);
  assert.strictEqual(cash.length,1);assert.match(cash[0].title,/controlador marca \$25\.000 más/);
  const p=C.pumpSignals({noControl:[{date:'2026-12-11',text:'Surtidor 3 manguera 2 40 L'}],jumps:[{date:'2026-12-15',hoses:[{},{}]}]});
  assert.deepStrictEqual(p.map(x=>x.kind),['sincontrol','salto']);
  const tk=C.tankSignals([{label:'Diésel',rows:[{date:'2026-12-15',status:'out',diff:-420,pct:-1.4},{date:'2026-12-16',status:'ok',diff:2}]}]);
  assert.strictEqual(tk.length,1);assert.match(tk[0].title,/Diésel: faltan 420 L/);
  const f=C.fuelSignals({date:'2026-12-19',alerts:[{label:'Gasolina 97',liters:55.2,delta:6}]},[{guide:'884512',folio:'REC-2026-001',date:'2026-12-13',diff:400}]);
  assert.deepStrictEqual(f.map(x=>`${x.kind}:${x.date}`),['agua:2026-12-19','descarga:2026-12-13']);
});

t('casos: dos tipos el mismo día o monto alto; lo demás queda suelto',()=>{
  const signals=[...C.shortageSignals(state,'2026-11-21',T),
    ...C.cashSignals([{date:'2026-12-11',status:'more',diff:25000}]),
    ...C.pumpSignals({noControl:[{date:'2026-12-11',text:'x'}]}),
    ...C.fuelSignals({date:'2026-12-19',alerts:[{label:'Gasolina 97',liters:55}]},[])];
  const g=C.group(signals,{from:'2026-11-21',to:T});
  assert.deepStrictEqual(g.cases.map(c=>c.date),['2026-12-11','2026-12-04']);
  assert.deepStrictEqual(g.cases[0].kinds.sort(),['efectivo','faltante','sincontrol']);
  assert.strictEqual(g.cases[0].amount,43500);
  assert.deepStrictEqual(g.loose.map(c=>c.date),['2026-12-19','2026-12-15','2026-11-28']);
  assert.strictEqual(g.open.length,2);
  assert.strictEqual(g.amount,95500);
  const r=C.group(signals,{from:'2026-11-21',to:T,reviews:{'2026-12-11':{n:3,by:'Admin Demo'},'2026-12-04':{n:0}}});
  assert.deepStrictEqual(r.reviewed.map(c=>c.date),['2026-12-11']);
  assert.deepStrictEqual(r.open.map(c=>c.date),['2026-12-04'],'una revisión con menos señales que ahora no cuenta');
});

t('patrones por persona',()=>{
  const p=C.patterns(state,T,{days:60});
  assert.strictEqual(p.length,1);
  assert.strictEqual(p[0].name,'Fernanda Díaz');
  assert.strictEqual(p[0].count,3);
  assert.strictEqual(p[0].shift,'C');
  assert.strictEqual(p[0].amount,59500);
  assert.strictEqual(C.patterns(state,T,{days:10}).length,0);
});

console.log(`${n} pruebas OK`);
