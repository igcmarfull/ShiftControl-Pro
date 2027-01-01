/* Pruebas de la Vista del socio. Ejecutar: node src/modules/partner-view/partner-view-calc.test.js */
const assert=require('assert');
const V=require('./partner-view-calc.js');
let fallas=0;
function prueba(nombre,fn){try{fn();console.log('PASS',nombre)}catch(e){fallas++;console.log('FAIL',nombre,'\n ',e.message)}}

const state={employees:[{id:'e0',name:'Camila Rojas'},{id:'e1',name:'Valentina Muñoz'},{id:'e2',name:'Javiera Soto'},{id:'e3',name:'Inactiva Demo',active:false}],
  plans:[{employeeId:'e0',date:'2027-03-10',code:'B'},{employeeId:'e1',date:'2027-03-10',code:'L'},{employeeId:'e2',date:'2027-03-10',code:'A'},
    {employeeId:'e0',date:'2027-03-11',code:'C'},{employeeId:'e3',date:'2027-03-10',code:'B'},{employeeId:'e0',date:'2027-02-10',code:'B'}]};
const b={month:'2027-03',statement:{sales:5000000,fuel:3000000,purchases:3500000,people:2500000,operations:800000,taxes:null,income:8000000,gross:4500000,result:1200000,resultPct:0.15,detail:{}},
  prevStatement:{sales:4800000,fuel:2900000,income:7700000,result:900000},liters:120000,
  months:[{month:'2027-02',income:7700000,result:900000,hasData:true,liters:110000},{month:'2027-03',income:8000000,result:-200000,hasData:true}],
  highlights:[{tone:'ok',key:'income',text:'Ingresos del mes: $8.000.000.'},{tone:'ok',key:'capacity',text:'Capacidad de pago estimada…'}]};

prueba('equipo: solo cantidades, sin inactivas',()=>{
  const t=V.team(state,'2027-03-10');
  assert.deepStrictEqual(t,{active:3,working:2,absent:{Licencia:1},shiftsMonth:3,shiftsDone:2});
});
prueba('resumen: sin nombres de personas ni capacidad de pago',()=>{
  const d=V.snapshot({b,company:'Estación Demo',state,today:'2027-03-10',now:'2027-03-10T12:00:00Z'});
  assert.strictEqual(d.statement.income,8000000);assert.strictEqual(d.statement.taxes,null);
  assert.strictEqual(d.highlights.length,1);
  assert.strictEqual(d.months[1].result,-200000);
  const json=JSON.stringify(d);
  assert.ok(!/Camila|Valentina|Javiera|e0|e1/.test(json),json);
});
prueba('dibujo: escapa el texto y muestra los números',()=>{
  const d=V.snapshot({b,company:'<b>Demo</b>',state,today:'2027-03-10'});
  const h=V.render(d);
  assert.ok(h.includes('&lt;b&gt;Demo&lt;/b&gt;')&&!h.includes('<b>Demo</b>'));
  assert.ok(h.includes('$8.000.000')&&h.includes('$1.200.000')&&h.includes('15 % de lo que entró'));
  assert.ok(h.includes('1 con licencia')&&h.includes('2 de 3'));
  assert.ok(h.includes('class="pv-bar neg"'),'resultado negativo en rojo');
  assert.ok(V.render(null).includes('Todavía no hay'));
  assert.ok(V.render(V.snapshot({state,today:'2027-03-10'})).includes('Equipo'),'sin números del mes igual muestra el equipo');
});
if(fallas){console.log(`${fallas} prueba(s) fallaron`);process.exit(1)}
console.log('Todas las pruebas de la vista del socio pasaron');
