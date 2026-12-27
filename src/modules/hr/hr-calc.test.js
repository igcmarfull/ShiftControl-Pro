// Pruebas de hr-calc.js: node src/modules/hr/hr-calc.test.js
'use strict';
const assert=require('assert');
const C=require('./hr-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

ok('años de servicio: la fracción de más de 6 meses cuenta',()=>{
  assert.deepStrictEqual(C.serviceYears('2020-03-10','2026-12-20'),{years:6,months:9,days:10,counted:7});
  assert.strictEqual(C.serviceYears('2026-01-01','2026-07-01').counted,0);
  assert.strictEqual(C.serviceYears('2026-01-01','2026-07-02').counted,1);
  assert.strictEqual(C.serviceYears('2026-01-01','2026-12-31').counted,1);
});

ok('feriado: días hábiles a corridos desde el día siguiente',()=>{
  // 20-12-2026 es domingo; 25-12 feriado.
  assert.strictEqual(C.vacationCalendarDays('2026-12-20',10,[{date:'2026-12-25'}]),15);
  assert.strictEqual(C.vacationCalendarDays('2026-12-20',2.5,[]),2.5);
});

ok('finiquito por necesidades de la empresa sin aviso',()=>{
  const r=C.severance({start:'2020-03-10',end:'2026-12-20',cause:'161',salary:600000,variableAvg:60000,noticeGiven:false,vacationBusinessDays:10,holidays:['2026-12-25'],uf:39000});
  assert.deepStrictEqual(r.lines.map(l=>[l.key,l.amount]),[['worked',400000],['vacation',300000],['notice',660000],['years',4620000]]);
  assert.strictEqual(r.total,5980000);
  assert.strictEqual(r.yearsPaid,7);
});

ok('finiquito: renuncia sin indemnización, tope 90 UF y 11 años',()=>{
  const ren=C.severance({start:'2010-01-01',end:'2026-12-31',cause:'159-2',salary:900000,vacationBusinessDays:0,uf:39000,workedDays:0});
  assert.strictEqual(ren.total,0);
  const big=C.severance({start:'2005-01-01',end:'2026-12-31',cause:'161',salary:4000000,noticeGiven:true,uf:39000,workedDays:0});
  assert.strictEqual(big.base,3510000);
  assert.strictEqual(big.yearsPaid,11);
  assert.strictEqual(big.total,3510000*11);
  assert.ok(big.warnings.some(w=>/90 UF/.test(w)));
  const grave=C.severance({start:'2020-01-01',end:'2026-06-15',cause:'160',salary:600000,uf:39000});
  assert.deepStrictEqual(grave.lines.map(l=>l.key),['worked']);
});

ok('licencias por persona y año, cortas repetidas',()=>{
  const st={absences:[
    {id:'a',employeeId:'e1',type:'Licencia',start:'2026-01-05',end:'2026-01-06'},
    {id:'b',employeeId:'e1',type:'Licencia médica',start:'2026-03-02',end:'2026-03-04'},
    {id:'c',employeeId:'e1',type:'Licencia',start:'2026-12-30',end:'2027-01-03'},
    {id:'d',employeeId:'e2',type:'Vacaciones',start:'2026-02-01',end:'2026-02-10'},
    {id:'e',employeeId:'e2',type:'L',start:'2026-05-01',end:'2026-05-20'}]};
  const r=C.licenses(st,2026);
  assert.deepStrictEqual(r.rows.map(x=>[x.employeeId,x.count,x.days,x.longest,x.short]),[['e2',1,20,20,0],['e1',3,7,5,2]]);
  assert.strictEqual(r.days,27);
});

ok('rotación del año',()=>{
  const st={employees:[
    {id:'e1',start:'2020-01-01'},{id:'e2',start:'2026-03-01'},
    {id:'e3',start:'2025-06-01',active:false,endDate:'2026-04-30',exitReason:'renuncia'},
    {id:'e4',start:'2026-05-01',active:false,endDate:'2026-06-15',exitReason:'plazo'},
    {id:'e5',start:'2019-01-01',active:false}]};
  const r=C.turnover(st,2026);
  assert.deepStrictEqual([r.hires.length,r.exits.length,r.start,r.end],[2,2,2,2]);
  assert.strictEqual(r.rate,1);
  assert.deepStrictEqual(r.reasons,{renuncia:1,plazo:1});
  assert.deepStrictEqual(r.early.map(e=>e.id),['e4']);
  assert.deepStrictEqual(r.noDate.map(e=>e.id),['e5']);
});

ok('costo de cada ausencia: jornadas adicionales que la cubrieron',()=>{
  const st={absences:[{id:'ab',employeeId:'e1',type:'Licencia',start:'2026-12-01',end:'2026-12-03'},{id:'ac',employeeId:'e2',type:'Permiso',start:'2026-12-10',end:'2026-12-10'}],
    executions:[{id:'x1',absenceId:'ab'},{id:'x2',absenceId:'ab'},{id:'x3',absenceId:'ab'},{id:'x4',absenceId:'ac'}],
    additional:[{id:'a1',generatedFromExecutionId:'x1',amount:35000},{id:'a2',generatedFromExecutionId:'x2',amount:35000},{id:'a3',replacedEmployeeId:'e2',date:'2026-12-10',amount:30000}]};
  const r=C.absenceCosts(st,'2026-12-01','2026-12-31');
  assert.deepStrictEqual(r.rows.map(x=>[x.absence.id,x.shifts,x.covered,x.uncovered,x.cost]),[['ab',3,2,1,70000],['ac',1,1,0,30000]]);
  assert.strictEqual(r.total,100000);
  assert.deepStrictEqual(r.byType.map(t=>[t.type,t.cost]),[['Licencia',70000],['Permiso',30000]]);
});

ok('nuevas sin inducción y evaluación del semestre',()=>{
  const st={employees:[{id:'e1',start:'2026-12-01'},{id:'e2',start:'2026-11-15'},{id:'e3',start:'2025-01-01'}],inductions:[{employeeId:'e2'}],
    evaluations:[{employeeId:'e1',period:'2026-07',status:'approved',scores:{a:'green',b:'yellow'}},{employeeId:'e1',period:'2026-12',status:'approved',scores:{a:'green',b:'green'},goal:'Cuadrar caja'},
      {employeeId:'e1',period:'2026-09',status:'draft',scores:{a:'red'}}]};
  assert.deepStrictEqual(C.newHires(st,'2026-12-20').map(e=>e.id),['e1']);
  assert.strictEqual(C.semesterOf('2026-12-20'),'2026-S2');
  const r=C.reviewWindow(st,'e1','2026-S2');
  assert.strictEqual(r.count,2);
  assert.strictEqual(r.avg,0.75);
  assert.strictEqual(r.trend,0.5);
  assert.deepStrictEqual(r.goals,['Cuadrar caja']);
});

ok('postulantes por etapa y referidas',()=>{
  const p=C.pipeline([{id:'a',stage:'entrevista'},{id:'b'},{id:'c',stage:'descartada'}]);
  assert.deepStrictEqual(Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v.map(x=>x.id)])),{nueva:['b'],entrevista:['a'],prueba:[],contratada:[],descartada:['c']});
  const st={employees:[{id:'e1',name:'Ana Demo'},{id:'e2',name:'Bea Demo',referredBy:'e1',start:'2026-08-01'},{id:'e3',name:'Cata Demo',referredBy:'e1',start:'2026-11-01'}],
    hrApplicants:[{id:'p1',name:'Dani Demo',source:'referida',referredBy:'e1',stage:'entrevista'}]};
  const r=C.referrals(st,'2026-12-20');
  assert.deepStrictEqual(r.map(x=>[x.employee?.id||x.applicant.id,x.byName,x.passed??null]),[['e2','Ana Demo',true],['e3','Ana Demo',false],['p1','Ana Demo',null]]);
});

ok('documento a texto plano',()=>{
  const t=C.docText({blocks:[{t:'title',text:'Anexo'},{t:'p',runs:[{text:'Entre '},{text:'Ana',b:true},{text:' y la empresa.'}]},{t:'amounts',rows:[{label:'Total',amount:'$1.000'}]},{t:'sign',cols:[['Ana Demo','RUT 1-9'],['Empresa']]}]});
  assert.strictEqual(t,'ANEXO\n\nEntre Ana y la empresa.\n\nTotal: $1.000\n\nAna Demo · RUT 1-9      Empresa');
});

console.log(`hr-calc: ${n} pruebas OK`);
