// Pruebas del motor de conciliación y custodia. Sin dependencias: node src/modules/cash-control/cash-calc.test.js
'use strict';
const assert=require('assert');
const C=require('./cash-calc.js');
const I=require('./cash-import.js');
const F=require('./cash-fixtures.js');
let n=0;
const ok=(name,fn)=>{try{fn();n++;console.log('PASS',name)}catch(e){console.log('FAIL',name);console.log(e);process.exitCode=1}};

/* ------------------------------------------------------------------ turnos y fecha operativa */
ok('el turno A se registra en la fecha en que termina',()=>{
  const w=C.shiftWindow('2026-12-10','A');
  assert.strictEqual(C.localIsoOf(w.start),'2026-12-09T23:00:00');
  assert.strictEqual(C.localIsoOf(w.end),'2026-12-10T07:00:00');
});
ok('las 23:30 pertenecen a la jornada del día siguiente (turno A)',()=>{
  assert.deepStrictEqual(C.shiftAt('2026-12-09T23:30:00'),{date:'2026-12-10',shift:'A'});
  assert.deepStrictEqual(C.shiftAt('2026-12-10T06:59:00'),{date:'2026-12-10',shift:'A'});
  assert.deepStrictEqual(C.shiftAt('2026-12-10T07:00:00'),{date:'2026-12-10',shift:'B'});
  assert.deepStrictEqual(C.shiftAt('2026-12-10T22:59:00'),{date:'2026-12-10',shift:'C'});
});
ok('cruza fin de mes y de año',()=>{
  assert.deepStrictEqual(C.shiftAt('2026-12-31T23:10:00'),{date:'2027-01-01',shift:'A'});
  assert.strictEqual(C.addDays('2027-03-01',-1),'2027-02-28');
});
ok('depósito al salir del turno C se asigna al C de ese día, no a la A siguiente',()=>{
  const r=C.assignShift('2026-12-09T23:04:46',null);
  assert.strictEqual(r.date,'2026-12-09');assert.strictEqual(r.shift,'C');assert.strictEqual(r.how,'reloj');
});
ok('depósito al salir del turno A queda en la fecha de término de la A',()=>{
  const r=C.assignShift('2026-12-10T07:20:00',null);
  assert.deepStrictEqual([r.date,r.shift],['2026-12-10','A']);
});
ok('con planificación manda el turno planificado de la persona',()=>{
  const planned=[{date:'2026-12-10',shift:'A'}];
  const r=C.assignShift('2026-12-10T05:40:00',planned);
  assert.deepStrictEqual([r.date,r.shift,r.how],['2026-12-10','A','plan']);
  assert.deepStrictEqual(r.notes,[]);
});
ok('la planificación sirve aunque deposite después del fin (con aviso)',()=>{
  const r=C.assignShift('2026-12-09T16:20:00',[{date:'2026-12-09',shift:'B'}]);
  assert.deepStrictEqual([r.shift,r.how],['B','plan']);
  assert.strictEqual(r.notes.length,1);
});
ok('un depósito antes del inicio de su A planificada no se corre a la jornada siguiente',()=>{
  // Trabaja C el 06 (reemplazo, fuera de su rol) y su rol dice A el 07: lo depositado a las 22:xx es del C del 06.
  const pl=[{date:'2026-12-07',shift:'A'}];
  ['2026-12-06T22:02:26','2026-12-06T22:44:00','2026-12-06T22:59:59'].forEach(t=>{
    const r=C.assignShift(t,pl);
    assert.deepStrictEqual([r.date,r.shift,r.how],['2026-12-06','C','reloj'],t);
  });
  const r=C.assignShift('2026-12-06T23:00:00',pl);
  assert.deepStrictEqual([r.date,r.shift,r.how],['2026-12-07','A','plan']);
});
ok('el C que deposita pasadas las 23:00 sigue en el C aunque su rol diga A al día siguiente',()=>{
  const pl=[{date:'2026-12-07',shift:'A'}];
  const others=['2026-12-06T22:02:26','2026-12-06T22:44:00'];
  ['2026-12-06T23:05:00','2026-12-06T23:59:59'].forEach(t=>{
    const r=C.assignShift(t,pl,{others});
    assert.deepStrictEqual([r.date,r.shift,r.how],['2026-12-06','C','continuidad'],t);
    r.notes.forEach(n=>assert.ok(!/falta|ausen|inasist/i.test(n),n));
  });
  // sin depósitos suyos durante el C manda su A planificada
  assert.deepStrictEqual(C.assignShift('2026-12-06T23:05:00',pl).shift,'A');
  // desde las 00:00 las del C ya se fueron: aunque deposite corrido (turno extra), es plata de la A
  ['2026-12-07T00:00:00','2026-12-07T00:40:00','2026-12-07T02:39:00'].forEach(t=>{
    const r=C.assignShift(t,pl,{others});
    assert.deepStrictEqual([r.date,r.shift,r.how],['2026-12-07','A','plan'],t);
  });
});
ok('el C planificado que deposita pasadas las 23:00 queda en su C',()=>{
  const r=C.assignShift('2026-12-06T23:40:00',[{date:'2026-12-06',shift:'C'}],{others:['2026-12-06T20:00:00']});
  assert.deepStrictEqual([r.date,r.shift,r.how],['2026-12-06','C','plan']);
  const r2=C.assignShift('2026-12-06T23:40:00',[{date:'2026-12-06',shift:'C'}]);
  assert.deepStrictEqual([r2.date,r2.shift,r2.how],['2026-12-06','C','plan']);
  const r3=C.assignShift('2026-12-06T23:40:00',null);
  assert.deepStrictEqual([r3.date,r3.shift],['2026-12-06','C']);
  // a las 00:10 ya es la A, con o sin rol C
  assert.deepStrictEqual(C.assignShift('2026-12-07T00:10:00',null).shift,'A');
  const r4=C.assignShift('2026-12-07T00:10:00',[{date:'2026-12-06',shift:'C'}],{others:['2026-12-06T20:00:00']});
  assert.deepStrictEqual([r4.date,r4.shift,r4.how],['2026-12-07','A','reloj']);
  // los otros turnos mantienen su margen de 2 horas
  assert.deepStrictEqual(C.assignShift('2026-12-10T08:30:00',null).shift,'A');
  assert.deepStrictEqual(C.assignShift('2026-12-09T16:30:00',null).shift,'B');
});
ok('detecta una asignación guardada a un turno que aún no empezaba',()=>{
  assert.strictEqual(C.beforeShiftStart('2026-12-06T22:02:26','2026-12-07','A'),true);
  assert.strictEqual(C.beforeShiftStart('2026-12-06T22:02:26','2026-12-06','C'),false);
  assert.strictEqual(C.beforeShiftStart('2026-12-07T07:20:00','2026-12-07','A'),false);
  assert.strictEqual(C.beforeShiftStart('2026-12-06T14:30:00','2026-12-06','C'),true);
});
ok('la hora de un depósito nunca genera una falta laboral',()=>{
  const r=C.assignShift('2026-12-09T13:00:00',[{date:'2026-12-09',shift:'C'}]);
  assert.ok(r.notes.length>=1);
  r.notes.forEach(t=>assert.ok(!/falta|ausen|inasist/i.test(t),t));
});
ok('lee los turnos planificados desde Planificación (D y libres no cuentan)',()=>{
  const plans=[{employeeId:'e01',date:'2026-12-09',code:'B'},{employeeId:'e01',date:'2026-12-10',code:'D'},
    {employeeId:'e01',date:'2026-12-11',code:'L'},{employeeId:'e02',date:'2026-12-09',code:'A'}];
  assert.deepStrictEqual(C.plannedShifts(plans,'e01'),[{date:'2026-12-09',shift:'B'}]);
});

/* ------------------------------------------------------------------ escenario de referencia */
function reference({aliases=F.aliases,closed=false,extra={}}={}){
  const it=I.parseItam(F.itamRows()),br=I.parseBrinks(F.brinksRows());
  const date='2026-12-09';
  const itam=it.lines.map(l=>({date,worker:l.worker,method:l.method,sales:l.sales,cash:l.cash,
    employeeId:I.matchPerson({source:'itam',name:l.worker},F.people,aliases).employeeId}));
  const brinks=br.txs.map(t=>{
    const who=I.matchPerson({source:'brinks',name:t.userName,rut:t.userId},F.people,aliases).employeeId;
    const s=C.assignShift(t.startedAt,null);
    return {txId:t.txId,amount:t.amount,date:s.date,shift:s.shift,employeeId:who,kind:who?'trabajadora':'sin_atribuir'};
  });
  return {itam,itamDays:[date],brinks,envelopes:[],adjustments:[],period:{from:date,to:date,closed},...extra};
}
ok('reproduce los totales de referencia',()=>{
  const r=C.reconcile(reference());
  assert.strictEqual(r.totals.expected,7726672);
  assert.strictEqual(r.totals.brinksTotal,7873000);
  assert.strictEqual(r.totals.identified,5010000);
  assert.strictEqual(r.totals.unattributed,2863000);
  assert.strictEqual(r.totals.preliminary,2716672);
});
ok('los totales son reproducibles: mismo resultado en cada cálculo',()=>{
  assert.deepStrictEqual(C.reconcile(reference()),C.reconcile(reference()));
});
ok('con depósitos por atribuir nadie queda como faltante y el período no está conciliado',()=>{
  const r=C.reconcile(reference({closed:true}));
  assert.strictEqual(r.status,'pendiente');
  assert.ok(r.rows.every(x=>x.status==='pendiente'),JSON.stringify(r.rows.map(x=>x.status)));
  assert.strictEqual(r.totals.reconciledPct,0);
  assert.ok(r.pending.some(t=>/sin atribuir/.test(t)));
});
ok('un período sin confirmar nunca aparece como conciliado',()=>{
  const d=reference();
  d.brinks=d.brinks.filter(t=>t.kind==='trabajadora');
  const r=C.reconcile(d);
  assert.notStrictEqual(r.status,'cuadrada');
  assert.ok(r.pending.includes('Período operativo sin confirmar'));
});
ok('una jornada sin reporte iTam deja el período pendiente',()=>{
  const d=reference({closed:true});d.period.to='2026-12-10';
  d.brinks=d.brinks.filter(t=>t.kind==='trabajadora');
  const r=C.reconcile(d);
  assert.deepStrictEqual(r.missingDays,['2026-12-10']);assert.strictEqual(r.status,'pendiente');
});
ok('un sobre sin verificar deja a la persona pendiente aunque el resto esté resuelto',()=>{
  const d=reference({closed:true});d.brinks=d.brinks.filter(t=>t.kind==='trabajadora');
  d.envelopes=[{id:'s1',employeeId:'e07',date:'2026-12-09',shift:'B',declared:400000,counted:null,status:'recibido'}];
  const g=C.reconcile(d).rows.find(x=>x.employeeId==='e07');
  assert.strictEqual(g.status,'pendiente');assert.strictEqual(g.envelopesPending,400000);assert.strictEqual(g.difference,400000);
});
ok('al verificar el sobre y sin pendientes, la persona queda cuadrada',()=>{
  const d=reference({closed:true});d.brinks=d.brinks.filter(t=>t.kind==='trabajadora');
  d.envelopes=[{id:'s1',employeeId:'e07',date:'2026-12-09',shift:'B',declared:400000,counted:400000,status:'verificado'}];
  const g=C.reconcile(d).rows.find(x=>x.employeeId==='e07');
  assert.strictEqual(g.difference,0);assert.strictEqual(g.status,'cuadrada');
});
ok('solo con todo resuelto se informa un faltante, y un ajuste aprobado lo rebaja',()=>{
  const d=reference({closed:true});d.brinks=d.brinks.filter(t=>t.kind==='trabajadora');
  const pre=C.reconcile(d).rows.find(x=>x.employeeId==='e11');          // Karen: 296.672 sin depósitos
  assert.deepStrictEqual([pre.difference,pre.status],[296672,'faltante']);
  d.adjustments=[{id:'j1',employeeId:'e11',date:'2026-12-09',amount:296672,status:'pendiente'}];
  assert.strictEqual(C.reconcile(d).rows.find(x=>x.employeeId==='e11').status,'pendiente');
  d.adjustments[0].status='aprobado';
  const post=C.reconcile(d).rows.find(x=>x.employeeId==='e11');
  assert.deepStrictEqual([post.difference,post.status],[0,'cuadrada']);
});
ok('sin la equivalencia confirmada, el depósito de la persona queda por atribuir',()=>{
  const r=C.reconcile(reference({aliases:[]}));
  assert.strictEqual(r.totals.identified,5010000-920000);assert.strictEqual(r.totals.unattributed,2863000+920000);
});
ok('un período cuadrado completo da 100 % conciliado',()=>{
  const d=reference({closed:true});
  d.brinks=d.itam.filter(l=>l.cash).map((l,i)=>({txId:'t'+i,amount:l.cash,date:'2026-12-09',shift:'C',employeeId:l.employeeId,kind:'trabajadora'}));
  const r=C.reconcile(d);
  assert.strictEqual(r.status,'cuadrada');assert.strictEqual(r.totals.reconciledPct,100);
});
ok('sin datos la jornada queda «Sin información»',()=>{
  const r=C.reconcile({period:{from:'2026-12-01',to:'2026-12-01',closed:false}});
  assert.strictEqual(r.status,'sin_informacion');
});
ok('conserva las ventas por medio de pago',()=>{
  const r=C.reconcile(reference());
  assert.ok(r.totals.salesByMethod.Efectivo===7726672&&r.totals.salesByMethod['Visa Electron']>0);
});

/* ------------------------------------------------------------------ custodia y transferencias */
const sobres=[
  {id:'s1',employeeId:'e07',date:'2026-12-09',declared:400000,counted:400000,status:'verificado'},
  {id:'s2',employeeId:'e09',date:'2026-12-09',declared:230000,counted:225000,status:'verificado'},
  {id:'s3',employeeId:'e10',date:'2026-12-10',declared:210000,counted:null,status:'recibido'},
  {id:'s4',employeeId:'e10',date:'2026-12-10',declared:999999,counted:null,status:'anulado'}
];
ok('custodia: saldo inicial + sobres − transferencias − salidas',()=>{
  const r=C.custody({moves:[{id:'m0',date:'2026-12-01',type:'inicial',amount:50000},{id:'m1',date:'2026-12-10',type:'salida',amount:10000,reason:'cambio'}],
    envelopes:sobres,transfers:[{txId:'T1',date:'2026-12-10',amount:500000}],
    links:[{txId:'T1',envelopeId:'s1',amount:400000},{txId:'T1',envelopeId:'s2',amount:100000}]});
  assert.deepStrictEqual(r.errors,[]);
  assert.strictEqual(r.balance,50000+400000+225000+210000-500000-10000);
  assert.strictEqual(r.byEnvelope.s2.inCustody,125000);            // transferencia parcial
  assert.strictEqual(r.byEnvelope.s1.inCustody,0);
  assert.ok(!r.byEnvelope.s4,'el sobre anulado no entra');
  assert.deepStrictEqual(r.series.map(x=>x.date),['2026-12-01','2026-12-09','2026-12-10']);
});
ok('la transferencia de custodia a Brink\'s no duplica el efectivo rendido',()=>{
  const d=reference({closed:true});d.brinks=d.brinks.filter(t=>t.kind==='trabajadora');
  d.envelopes=sobres.slice(0,1);
  const before=C.reconcile(d);
  d.brinks.push({txId:'T1',amount:400000,date:'2026-12-09',shift:'C',employeeId:null,kind:'custodia'});
  const after=C.reconcile(d);
  assert.strictEqual(after.rows.find(x=>x.employeeId==='e07').difference,before.rows.find(x=>x.employeeId==='e07').difference);
  assert.strictEqual(after.totals.identified,before.totals.identified);
  assert.strictEqual(after.totals.custodyTransfers,400000);
  assert.strictEqual(after.totals.unattributed,0);
});
ok('custodia: avisa si se transfiere más de lo que tenía un sobre o la transacción',()=>{
  const r=C.custody({envelopes:sobres,transfers:[{txId:'T1',date:'2026-12-10',amount:300000}],
    links:[{txId:'T1',envelopeId:'s2',amount:230000},{txId:'T1',envelopeId:'s1',amount:100000}]});
  assert.ok(r.errors.some(e=>/sobre s2/.test(e)));
  assert.ok(r.errors.some(e=>/transferencia T1/.test(e)));
});
ok('custodia: un enlace a una transacción que no es de custodia es un error',()=>{
  const r=C.custody({envelopes:sobres,transfers:[],links:[{txId:'X',envelopeId:'s1',amount:1}]});
  assert.strictEqual(r.errors.length,1);
});
ok('custodia: un saldo negativo se informa',()=>{
  const r=C.custody({transfers:[{txId:'T1',date:'2026-12-10',amount:1000}]});
  assert.strictEqual(r.balance,-1000);assert.ok(r.errors.some(e=>/negativo/.test(e)));
});

/* ------------------------------------------------------------------ sugerencia de enlaces */
const E=(id,remaining,date='2026-12-09',receivedDate=date,folio=id)=>({id,folio,date,receivedDate,remaining});
ok('sugiere el sobre con el mismo monto',()=>{
  const r=C.suggestLinks([{txId:'T1',date:'2026-12-10',amount:400000}],[E('s1',230000),E('s2',400000)]);
  assert.deepStrictEqual(r.T1,{envelopeId:'s2',amount:400000,alternatives:0});
});
ok('con montos repetidos usa cada sobre una vez, del más antiguo al más nuevo',()=>{
  const r=C.suggestLinks([{txId:'T1',date:'2026-12-10',amount:100000},{txId:'T2',date:'2026-12-10',amount:100000}],
    [E('s2',100000,'2026-12-09'),E('s1',100000,'2026-12-08')]);
  assert.strictEqual(r.T1.envelopeId,'s1');assert.strictEqual(r.T1.alternatives,1);
  assert.strictEqual(r.T2.envelopeId,'s2');
});
ok('no sugiere un sobre recibido después del depósito',()=>{
  const r=C.suggestLinks([{txId:'T1',date:'2026-12-09',amount:50000}],[E('s1',50000,'2026-12-09','2026-12-10')]);
  assert.strictEqual(r.T1.envelopeId,null);
});
ok('sin coincidencia exacta no sugiere nada',()=>{
  const r=C.suggestLinks([{txId:'T1',date:'2026-12-10',amount:630000}],[E('s1',400000),E('s2',230000)]);
  assert.strictEqual(r.T1.envelopeId,null);
});
ok('usa lo que falta enlazar de una transferencia parcial',()=>{
  const r=C.suggestLinks([{txId:'T1',date:'2026-12-10',amount:630000,remaining:230000}],[E('s1',230000)]);
  assert.deepStrictEqual(r.T1,{envelopeId:'s1',amount:230000,alternatives:0});
});

/* ------------------------------------------------------------------ estados de jornada */
ok('una jornada cerrada sigue cerrada aunque cambien los datos',()=>{
  assert.strictEqual(C.dayState('cerrada','pendiente'),'cerrada');
  assert.strictEqual(C.dayState('en_revision','cuadrada'),'en_revision');
  assert.strictEqual(C.dayState(null,'cuadrada'),'cuadrada');
  assert.strictEqual(C.dayState(null,'pendiente'),'pendiente');
  assert.strictEqual(C.DAY_LABEL.cerrada,'Cerrada por gerencia');
});
ok('sobres que suman justo un depósito del banco ya registrado',()=>{
  const S=(id,rem,date)=>({id,folio:id,remaining:rem,date,receivedDate:date});
  const envs=[S('a',300000,'2026-12-08'),S('b',500000,'2026-12-09'),S('c',700000,'2026-12-10'),S('d',200000,'2026-12-10'),S('e',900000,'2026-12-12')];
  const r=C.suggestBankEnvelopes(envs,1400000,'2026-12-11');
  assert.ok(r,'sin sugerencia');
  assert.deepStrictEqual(r.ids.slice().sort(),['b','c','d']);
  // el sobre del 12 es de una jornada posterior al depósito: no entra
  assert.strictEqual(C.suggestBankEnvelopes(envs,900000,'2026-12-11')?.ids.includes('e')||false,false);
  assert.strictEqual(C.suggestBankEnvelopes(envs,123,'2026-12-11'),null);
  assert.strictEqual(C.suggestBankEnvelopes(envs,0,'2026-12-11'),null);
});

ok('formatea pesos',()=>{
  assert.strictEqual(C.money(2716672),'$2.716.672');assert.strictEqual(C.money(-5000),'-$5.000');
});

console.log(`${n} pruebas OK`);
