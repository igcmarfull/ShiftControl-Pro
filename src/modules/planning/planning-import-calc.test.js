/* Pruebas de Importar rol desde Excel. Ejecutar: node src/modules/planning/planning-import-calc.test.js */
const assert=require('assert');
const I=require('./planning-import-calc.js');
let fallas=0;
function prueba(nombre,fn){try{fn();console.log('PASS',nombre)}catch(e){fallas++;console.log('FAIL',nombre,'\n ',e.message)}}

// malla de demostración con el formato «Publicar» (nombres ficticios)
const dias=n=>[...Array(n)].map((_,i)=>String(i+1));
const fila=(nombre,codigos)=>[nombre,...codigos.split(' ')];
const filler=s=>s.split(' ').concat(Array(31).fill('L')).slice(0,31).join(' ');
const publicar={nombre:'Publicar',rows:[
  ['TURNOS ISLA: MARZO 2027'],
  ['Nombre','Lun','Mar'],
  ['',...dias(31)],
  fila('Camila Rojas',filler('S M M T* N N S L C M*')),
  fila('V. Muñoz',filler('N N L T T')),
  fila('Part-time 1',filler('').replace(/L/g,'_')).map(v=>v==='_'?'':v),
  ['N','Noche 23:00 a 07:00'],
  ['L','Libre'],
]};
publicar.rows[5][3]='T';
const horarios={nombre:'Horarios',rows:[['Turnos cortos'],['Nombre','Día de marzo','Turno','Horario ese día'],['V. Muñoz','4','T','16:00-23:00'],['','','','']]};
const empleados=[{id:'e0',name:'Camila Rojas'},{id:'e1',name:'Valentina Muñoz Soto'},{id:'e2',name:'Javiera Soto'},{id:'e9',name:'Camila Rojas',active:false}];

prueba('lee la hoja, el mes del título y los turnos cortos de la otra hoja',()=>{
  const L=I.leerLibro([horarios,publicar],'x.xlsx');
  assert.strictEqual(L.hoja,'Publicar');
  assert.deepStrictEqual(L.mes,{anio:2027,mes:3});
  assert.strictEqual(L.personas.length,3);
  assert.deepStrictEqual(L.cortos,[{nombre:'V. Muñoz',dia:4,horario:'16:00–23:00'}]);
  assert.deepStrictEqual(L.avisos,[]);
});

prueba('empareja nombres abreviados y prefiere la trabajadora activa',()=>{
  const L=I.leerLibro([publicar],'');
  assert.deepStrictEqual(I.emparejar(L.personas,empleados),['e0','e1',null]);
});

prueba('convierte a códigos de la app: noche el día que sale, L del Excel = libre, cortos con horario',()=>{
  const L=I.leerLibro([publicar,horarios],'');
  const pl=I.aPlanes(L,2027,3,['e0','e1','e2']);
  const de=id=>pl.filter(p=>p.employeeId===id);
  const e0=de('e0');
  assert.strictEqual(e0.slice(0,10).map(p=>p.code+(p.horario?'*':'')).join(''),'ABBC*DAADDB*');
  assert.strictEqual(e0[3].horario,'16:00–23:00');
  assert.strictEqual(e0[9].horario,'07:00–14:00');
  assert.strictEqual(e0[0].date,'2027-03-01');
  assert.strictEqual(e0.length,31);
  const e1=de('e1');
  assert.strictEqual(e1.slice(0,5).map(p=>p.code+(p.horario?'*':'')).join(''),'DAAC*C');
  assert.strictEqual(e1[3].horario,'16:00–23:00','corto de la hoja Horarios');
  // part-time: solo el día con turno; los vacíos no se escriben
  assert.deepStrictEqual(de('e2').map(p=>p.date+p.code),['2027-03-03C']);
});

prueba('una noche el último día sale el 1 del mes siguiente',()=>{
  const L={personas:[{nombre:'X',dias:{31:'N'}}],cortos:[],nDias:31};
  const pl=I.aPlanes(L,2027,12,['e0']);
  assert.deepStrictEqual(pl.slice(-2).map(p=>p.date+p.code),['2027-12-31D','2028-01-01A']);
});

prueba('códigos desconocidos avisan y un Excel sin tabla da error',()=>{
  const p=JSON.parse(JSON.stringify(publicar));p.rows[3][5]='XX';
  assert.ok(/XX/.test(I.leerLibro([p],'').avisos[0]));
  assert.ok(I.leerLibro([{nombre:'Hoja1',rows:[['hola']]}],'').error);
});

if(fallas){console.log(`\n${fallas} prueba(s) fallaron`);process.exit(1)}
console.log('\nTodas las pruebas pasaron');
