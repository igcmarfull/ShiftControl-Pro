/* Pruebas de acuses en el portal (rol del mes y liquidaciones). Ejecutar: node src/modules/acuses/acuses-calc.test.js */
const assert=require('assert');
const A=require('./acuses-calc.js');
let fallas=0;
function prueba(nombre,fn){try{fn();console.log('PASS',nombre)}catch(e){fallas++;console.log('FAIL',nombre,'\n ',e.message)}}

const emp=[{id:'e0',name:'Camila Rojas'},{id:'e1',name:'Valentina Muñoz'},{id:'e2',name:'Javiera Soto'}];
const plans=[
  {employeeId:'e0',date:'2027-03-01',code:'B'},{employeeId:'e0',date:'2027-03-02',code:'C',horario:'16:00–23:00'},
  {employeeId:'e0',date:'2027-03-03',code:'D'},{employeeId:'e0',date:'2027-03-05',code:'A'},
  {employeeId:'e0',date:'2027-04-01',code:'B'},
  {employeeId:'e1',date:'2027-03-10',code:'Vacaciones'}
];
const horas={A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00'};

prueba('turnos del mes, solo de esa persona y ese mes, en orden',()=>{
  const t=A.turnosMes(plans,'e0','2027-03');
  assert.deepStrictEqual(t.map(x=>x.d+x.c),['2027-03-01B','2027-03-02C','2027-03-03D','2027-03-05A']);
  assert.strictEqual(A.turnosMes(plans,'e1','2027-03')[0].c,'V');
});
prueba('la huella cambia si cambia un turno o un horario',()=>{
  const a=A.huella(A.turnosMes(plans,'e0','2027-03'));
  const otro=plans.map(p=>p.date==='2027-03-02'&&p.employeeId==='e0'?{...p,horario:''}:p);
  assert.notStrictEqual(a,A.huella(A.turnosMes(otro,'e0','2027-03')));
  assert.strictEqual(a,A.huella(A.turnosMes(plans.slice().reverse(),'e0','2027-03')));
});
prueba('texto del rol: día por línea con horario y turno corto',()=>{
  const it=A.avisoRol(emp[0],plans,'2027-03',horas);
  assert.strictEqual(it.kind,'notice');assert.strictEqual(it.employee_id,'e0');assert.strictEqual(it.data.tipo,'rol');
  assert.ok(it.ref.startsWith('rol:2027-03:e0:'));
  assert.ok(it.body.includes('Lun 01: Mañana 07:00–15:00'),it.body);
  assert.ok(it.body.includes('Mar 02: Tarde 16:00–23:00 (turno corto)'));
  assert.ok(it.body.includes('Mié 03: Libre'));
  assert.ok(it.body.includes('(3 turnos)'));
  assert.ok(it.title.includes('marzo 2027'));
});
prueba('estado por persona: confirmado, pendiente, cambió, sin enviar, sin turnos',()=>{
  const h0=A.huella(A.turnosMes(plans,'e0','2027-03')),h1=A.huella(A.turnosMes(plans,'e1','2027-03'));
  let items=new Map([[A.rolRef('2027-03','e0',h0),{acks:[{employee_id:'e0',acked_at:'2027-03-01T10:00:00Z'}]}],[A.rolRef('2027-03','e1',h1),{acks:[]}]]);
  const est=A.estadoRol(emp,plans,'2027-03',items);
  assert.deepStrictEqual(est.map(e=>e.estado),['confirmado','pendiente','sin-turnos']);
  assert.strictEqual(est[0].at,'2027-03-01T10:00:00Z');
  items=new Map([[A.rolRef('2027-03','e0','viejo'),{active:true,acks:[{employee_id:'e0',acked_at:'x'}]}]]);
  assert.strictEqual(A.estadoRol(emp,plans,'2027-03',items)[0].estado,'cambio');
  assert.deepStrictEqual(A.refsViejas(items,'2027-03','e0',h0),['rol:2027-03:e0:viejo']);
  assert.strictEqual(A.estadoRol(emp,plans,'2027-03',null)[1].estado,'sin-enviar');
});
prueba('liquidaciones: estado, resumen y mes anterior',()=>{
  const f=[A.filaLiquidacion(emp[0],{entregada:'2027-02-05',firmaPapel:true}),A.filaLiquidacion(emp[1],{entregada:'2027-02-05'},''),
    A.filaLiquidacion(emp[2],{enviada:'2027-02-05T10:00:00Z'},'2027-02-06T09:00:00Z')];
  assert.deepStrictEqual(f.map(x=>x.estado),['firmada','entregada','firmada']);
  const r=A.resumenLiquidaciones(f);
  assert.deepStrictEqual([r.total,r.entregadas,r.firmadas,r.pendientes],[3,3,2,['Valentina Muñoz']]);
  assert.strictEqual(A.mesAnterior('2027-01-10'),'2026-12');assert.strictEqual(A.mesAnterior('2027-03-01'),'2027-02');
  const it=A.avisoLiquidacion(emp[1],'2027-02',512345);
  assert.strictEqual(it.ref,'liq:2027-02:e1');assert.ok(it.body.includes('$512.345'));assert.strictEqual(it.data.tipo,'liquidacion');
  assert.ok(!A.avisoLiquidacion(emp[1],'2027-02','').body.includes('Líquido'));
});
if(fallas){console.log(`${fallas} prueba(s) fallaron`);process.exit(1)}
console.log('Todas las pruebas de acuses pasaron');
