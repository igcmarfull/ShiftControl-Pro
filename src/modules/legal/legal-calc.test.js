// Pruebas del control legal: node src/modules/legal/legal-calc.test.js
const assert=require('assert');
const L=require('./legal-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const {dayNum,isoOf,weekday}=L._interno;
const emp=[{id:'e1',name:'Ana Demo'}];
const shifts={A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00'};
// plan de una persona desde una fecha con una secuencia de códigos
function plan(from,codes,id='e1'){return [...codes].map((c,i)=>({employeeId:id,date:isoOf(dayNum(from)+i),code:c}))}
const run=(plans,from,to,extra={})=>L.review({employees:emp,plans,shifts,from,to,...extra});
const kinds=r=>r.issues.map(i=>i.kind);

ok('fechas base: 07-12-2026 es lunes',()=>{
  assert.strictEqual(weekday(dayNum('2026-12-07')),0);
  assert.strictEqual(weekday(dayNum('2026-12-06')),6);
});

ok('máximo semanal: 42 h hoy y 40 h desde el 26-04-2028',()=>{
  assert.strictEqual(L.legalWeekMinutes('2026-12-01'),42*60);
  assert.strictEqual(L.legalWeekMinutes('2028-04-25'),42*60);
  assert.strictEqual(L.legalWeekMinutes('2028-04-26'),40*60);
});

ok('la noche A empieza el día anterior',()=>{
  const iv=L.shiftInterval('2026-12-08','A',shifts);
  assert.strictEqual(Math.floor(iv.start/1440),dayNum('2026-12-07'));
  assert.strictEqual(iv.minutes,480);
});

ok('rol limpio (5 mañanas y 2 libres) no tiene hallazgos',()=>{
  const p=plan('2026-11-30','BBBBBDD'.repeat(5));
  const r=run(p,'2026-12-01','2026-12-31');
  assert.deepStrictEqual(r.issues,[]);
  assert.strictEqual(r.people[0].weeks[1].minutes,5*450);   // 7,5 h efectivas por turno
});

ok('6 turnos en la semana: 45 h > 42 h y se sugiere el último día como libre',()=>{
  const p=plan('2026-12-07','BBBBBBD');
  const r=run(p,'2026-12-07','2026-12-13');
  const w=r.issues.find(i=>i.kind==='semana');
  assert.ok(w&&w.severity==='bad');
  assert.strictEqual(w.fix.date,'2026-12-12');
  assert.match(w.detail,/45 h/);
});

ok('tarde y noche seguidas (C y luego A): descanso ilegal',()=>{
  // C del 08 termina a las 23:00 y A del 09 empieza a las 23:00 del 08: 0 h de descanso.
  // A del 09 termina el 09 a las 07:00 y B del 10 empieza el 10 a las 07:00: 24 h, bien.
  const p=[{employeeId:'e1',date:'2026-12-08',code:'C'},{employeeId:'e1',date:'2026-12-09',code:'A'},
    {employeeId:'e1',date:'2026-12-10',code:'B'}];
  const r=run(p,'2026-12-07','2026-12-13');
  const bad=r.issues.filter(i=>i.kind==='descanso');
  assert.strictEqual(bad.length,1);
  assert.strictEqual(bad[0].date,'2026-12-09');
  assert.match(bad[0].detail,/^0 h entre C del 08-12 y A del 09-12/);
  assert.deepStrictEqual(bad[0].fix,{date:'2026-12-09',code:'D'});
});

ok('8 a 16 h de descanso: legal, solo alerta de 12 h',()=>{
  // B del 08 termina 15:00, A del 09 empieza 23:00 del 08: 8 h = jornada anterior → legal, alerta interna
  const p=[{employeeId:'e1',date:'2026-12-08',code:'B'},{employeeId:'e1',date:'2026-12-09',code:'A'}];
  const r=run(p,'2026-12-07','2026-12-13');
  assert.deepStrictEqual(kinds(r),['descanso12']);
  assert.strictEqual(r.issues[0].severity,'warn');
});

ok('7 días seguidos con presencia, contando la entrada de la noche',()=>{
  // B lun-vie, D el sábado, A el domingo (empieza el sábado 23:00): el sábado no queda libre
  const p=plan('2026-12-07','BBBBBDA');
  const r=run(p,'2026-12-07','2026-12-13');
  const racha=r.issues.find(i=>i.kind==='racha');
  assert.ok(racha,'hay racha');
  assert.strictEqual(racha.date,'2026-12-13','el domingo es el 7.º día con presencia');
  assert.strictEqual(racha.fix.date,'2026-12-13','el arreglo es la noche que ocupa el sábado');
  assert.ok(!run(plan('2026-12-07','BBBBBDD'),'2026-12-07','2026-12-13').issues.some(i=>i.kind==='racha'));
});

ok('2 domingos libres: la salida de la noche el domingo no cuenta como libre',()=>{
  // diciembre 2026 tiene domingos 6, 13, 20 y 27. Trabaja tres y el cuarto sale de noche (A el lunes 28 empieza el 27)
  const p=[...['06','13','20'].map(d=>({employeeId:'e1',date:`2026-12-${d}`,code:'B'})),
    {employeeId:'e1',date:'2026-12-28',code:'A'}];
  const r=run(p,'2026-12-01','2026-12-31');
  const dom=r.issues.find(i=>i.kind==='domingos');
  assert.ok(dom);
  assert.strictEqual(dom.detail,'0 de 4 domingos completos libres en diciembre');
  const p2=p.filter(x=>x.date!=='2026-12-28');
  assert.match(run(p2,'2026-12-01','2026-12-31').issues.find(i=>i.kind==='domingos').detail,/^1 de 4 domingos/);
  const p3=p2.filter(x=>x.date!=='2026-12-20');
  assert.ok(!run(p3,'2026-12-01','2026-12-31').issues.some(i=>i.kind==='domingos'));
});

ok('los domingos se cuentan en el mes completo aunque la revisión sea de una semana',()=>{
  const p=['06','13','20','27'].map(d=>({employeeId:'e1',date:`2026-12-${d}`,code:'B'}));
  const r=run(p,'2026-12-07','2026-12-13');
  const dom=r.issues.find(i=>i.kind==='domingos');
  assert.ok(dom);
  assert.strictEqual(dom.fix.date,'2026-12-13','sugiere el domingo dentro de la semana revisada');
});

ok('turno durante ausencia: alerta y no cuenta como jornada',()=>{
  const p=plan('2026-12-07','BBBBBBD');
  const r=run(p,'2026-12-07','2026-12-13',{absences:[{employeeId:'e1',start:'2026-12-12',end:'2026-12-12',type:'Licencia'}]});
  assert.deepStrictEqual(kinds(r),['ausencia']);
});

ok('horarios propios de la empresa (turnos de 10 h): supera 10 h efectivas por día',()=>{
  const r=L.review({employees:emp,plans:[{employeeId:'e1',date:'2026-12-08',code:'B'}],shifts:{B:'07:00–18:00'},from:'2026-12-07',to:'2026-12-13'});
  assert.deepStrictEqual(kinds(r),['dia']);
});

ok('cellMarks marca la celda a corregir',()=>{
  const r=run(plan('2026-12-07','BBBBBBD'),'2026-12-07','2026-12-13');
  assert.strictEqual(L.cellMarks(r)['e1|2026-12-12'],'bad');
});

console.log(`legal-calc: ${n} pruebas OK`);
