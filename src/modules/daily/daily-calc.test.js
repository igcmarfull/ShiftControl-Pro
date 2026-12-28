// Pruebas del resumen del día: node src/modules/daily/daily-calc.test.js
'use strict';
const assert=require('assert');
const D=require('./daily-calc.js');
let n=0;
const ok=(name,fn)=>{try{fn();n++;console.log('PASS',name)}catch(e){console.log('FAIL',name);console.log(e);process.exitCode=1}};

const rep=(date,period,extra={})=>({kind:'informe',id:`inf-${period}`,period,date,from:`${D.addDays(date,-1)}T23:02`,to:`${date}T23:03`,total:15000,amount:24000000,
  pay:[{name:'Efectivo',liters:4000,amount:7160719},{name:'Visa',liters:1,amount:5}],createdAt:'2026-12-21T08:55:00.000Z',createdBy:'Usuario Demo',...extra});

ok('la jornada es la de ayer hasta las 23:00 y la de hoy desde las 23:00',()=>{
  assert.strictEqual(D.jornadaOf('2026-12-21T10:00'),'2026-12-20');
  assert.strictEqual(D.jornadaOf('2026-12-21T22:59'),'2026-12-20');
  assert.strictEqual(D.jornadaOf('2026-12-21T23:10'),'2026-12-21');
  assert.strictEqual(D.jornadaOf('2027-01-01T08:00'),'2026-12-31');
});
ok('lista por defecto y elegida en Configuración',()=>{
  assert.deepStrictEqual(D.enabledItems({}),['informe','pos','itam','brinks','codiva']);
  assert.deepStrictEqual(D.enabledItems({dayChecklist:['informe','varillaje','nada']}),['informe','varillaje']);
  assert.deepStrictEqual(D.enabledItems({dayChecklist:[]}),D.DEFAULT_ITEMS);
});
ok('¿qué me falta?: 4 de 6 con Brink\'s y Codiva pendientes',()=>{
  const c=D.checklist({date:'2026-12-20',enabled:['informe','pos','varillaje','itam','brinks','codiva'],
    readings:[rep('2026-12-20','7734'),{kind:'varillaje',date:'2026-12-20'}],posDays:{'2026-12-20':159},itamDays:{'2026-12-20':['371-1']},brinksLast:'2026-12-19',codivaUntil:'2026-12-18'});
  assert.deepStrictEqual(c.items.map(i=>[i.key,i.status]),[['informe','ok'],['pos','ok'],['varillaje','ok'],['itam','ok'],['brinks','todo'],['codiva','todo']]);
  assert.strictEqual(c.done,4);assert.strictEqual(c.total,6);
  assert.match(c.items[0].detail,/Período 7734 · subido 21-12 08:55 por Usuario Demo/);
  assert.match(c.items[1].detail,/159 productos/);
  assert.match(c.items[3].detail,/Cierre 371-1/);
  assert.match(c.items[4].detail,/Último cargado: 19-12/);
  assert.match(c.items[5].detail,/Copiado hasta el 18-12: faltan del 19-12 al 20-12/);
});
ok('lo que no se pudo revisar no cuenta como hecho ni como falta',()=>{
  const c=D.checklist({date:'2026-12-20',readings:[],posDays:null,itamDays:null});
  assert.deepStrictEqual(c.items.map(i=>i.status),['todo','na','na','na','todo']);
  assert.strictEqual(c.missing.length,2);
  assert.match(c.items[4].detail,/Primero sube el informe/);
});
ok('dos períodos el mismo día y Codiva al día',()=>{
  const c=D.checklist({date:'2026-12-20',enabled:['informe','codiva'],readings:[rep('2026-12-20','20',{to:'2026-12-20T12:00'}),rep('2026-12-20','21')],codivaUntil:'2026-12-20'});
  assert.match(c.items[0].detail,/Períodos 20, 21/);
  assert.strictEqual(c.items[1].status,'ok');
});
ok('combustible del día suma los períodos',()=>{
  const f=D.fuelDay([rep('2026-12-20','20'),rep('2026-12-20','21'),rep('2026-12-19','19')],'2026-12-20');
  assert.strictEqual(f.liters,30000);assert.strictEqual(f.cash,7160719*2);assert.deepStrictEqual(f.periods,['20','21']);
  assert.strictEqual(D.fuelDay([],'2026-12-20'),null);
});
ok('texto del aviso',()=>{
  const t=D.pushText({date:'2026-12-19',fuel:{liters:15802,prev:15194},pos:{amount:1284300},coffee:{qty:214},cash:{controller:7402880,itam:7260880},low:{label:'Diésel',days:1.8},water:[],missing:['Historial de Brink\'s']});
  assert.strictEqual(t.title,'Resumen del sábado 19-12');
  assert.strictEqual(t.body,'Combustible 15.802 L (+4 % vs sáb. pasado) · POS $1.284.300 · café 214 vasos · efectivo +$142.000 vs iTam · Diésel alcanza para 1,8 días · falta: historial de brink\'s.');
  assert.match(D.pushText({date:'2026-12-19',cash:{controller:5,itam:5}}).body,/efectivo cuadra con iTam/);
  assert.match(D.pushText({date:'2026-12-19'}).body,/Todavía no se ha subido nada/);
});
ok('los 5 números: asistencia, faltantes, pendientes y comparación',()=>{
  const st={
    employees:[{id:'a',name:'Ana'},{id:'b',name:'Bea'},{id:'c',name:'Caro',active:false}],
    plans:[{employeeId:'a',date:'2026-12-20',code:'A'},{employeeId:'b',date:'2026-12-20',code:'B'},{employeeId:'c',date:'2026-12-20',code:'C'},
      {employeeId:'a',date:'2026-12-13',code:'A'},{employeeId:'b',date:'2026-12-13',code:'L'}],
    executions:[{employeeId:'a',date:'2026-12-20',status:'Presente'},{employeeId:'b',date:'2026-12-20',status:'Ausente'},{employeeId:'a',date:'2026-12-13',status:'Atrasado'}],
    cashShortages:[{date:'2026-12-20',amount:-15000,status:'Pendiente'},{date:'2026-12-20',amount:9000,status:'Rechazado'},{date:'2026-12-13',amount:4000,status:'Recuperado'}],
    todos:[{text:'Pagar luz',date:'2026-12-21'},{text:'Llamar técnico',date:'2026-12-18'},{text:'Listo',date:'2026-12-18',doneAt:'x'},{text:'Después',date:'2026-12-30'}],
    tankReadings:[rep('2026-12-20','20'),rep('2026-12-13','13',{total:12000})]
  };
  assert.deepStrictEqual(D.attendanceOf(st,'2026-12-20'),{planned:2,present:1});
  assert.deepStrictEqual(D.attendanceOf(st,'2026-12-13'),{planned:1,present:1});
  assert.deepStrictEqual(D.shortagesOf(st,'2026-12-20'),{amount:15000,count:1});
  assert.deepStrictEqual(D.urgentOf(st,'2026-12-21'),{count:2,late:1});
  const f=D.five(st,{date:'2026-12-20',today:'2026-12-21',pos:{amount:1100000,prev:1000000}});
  assert.deepStrictEqual(f.map(x=>x.key),['liters','store','shortages','attendance','urgent']);
  assert.strictEqual(f[0].value,15000);assert.strictEqual(Math.round(f[0].change),25);
  assert.strictEqual(Math.round(f[1].change),10);
  assert.strictEqual(f[2].value,15000);assert.strictEqual(f[2].prev,4000);
  assert.strictEqual(f[3].value,1);assert.strictEqual(f[3].planned,2);assert.strictEqual(f[3].prev,1);
  assert.strictEqual(f[4].value,2);
  const t=D.fiveText(f,'2026-12-20',['Codiva']);
  assert.strictEqual(t.title,'Los 5 números del domingo 20-12');
  assert.strictEqual(t.body,'Litros 15.000 (+25 %) · Tienda $1.100.000 (+10 %) · Faltantes $15.000 · Asistencia 1 de 2 · 2 pendientes urgentes · falta subir: codiva.');
});
ok('los 5 números sin datos: omite lo que no se pudo leer',()=>{
  const f=D.five({},{date:'2026-12-20'});
  assert.strictEqual(f[0].value,null);assert.strictEqual(f[1].value,null);
  assert.strictEqual(D.fiveText(f,'2026-12-20').body,'Sin faltantes · Sin pendientes urgentes.');
});
console.log(`${n} pruebas OK`);
