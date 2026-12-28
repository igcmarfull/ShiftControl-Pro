// Pruebas de cliente incógnito: node src/modules/mystery/mystery-calc.test.js
const assert=require('assert');
const C=require('./mystery-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const Q=[{id:'a',section:'Isla',text:'¿Saludaron?',type:'yesno'},{id:'b',section:'Isla',text:'¿Uniforme?',type:'yesno'},
  {id:'c',section:'Baño',text:'Limpieza del baño',type:'score'},{id:'d',section:'General',text:'Comentario',type:'text'}];

ok('el checklist por defecto tiene secciones y tipos válidos',()=>{
  assert.ok(C.DEFAULT_QUESTIONS.length>=15);
  assert.deepStrictEqual(C.cleanQuestions(C.DEFAULT_QUESTIONS).length,C.DEFAULT_QUESTIONS.length);
  assert.ok(C.sections(C.DEFAULT_QUESTIONS).includes('Baño'));
});
ok('nota: sí vale 1, no 0, no aplica no cuenta, 1 a 5 entre 0 y 1',()=>{
  assert.strictEqual(C.score(Q,{a:'si',b:'no',c:5,d:'Bien'}),67);
  assert.strictEqual(C.score(Q,{a:'si',b:'na',c:3}),75);
  assert.strictEqual(C.score(Q,{d:'solo texto'}),null);
  assert.deepStrictEqual(C.bySection(Q,{a:'si',b:'no',c:1}),[{section:'Isla',pct:50},{section:'Baño',pct:0}]);
});
ok('lo que salió mal y cuántas respondió',()=>{
  assert.deepStrictEqual(C.fails(Q,{a:'no',b:'si',c:2}),['¿Saludaron?','Limpieza del baño']);
  assert.strictEqual(C.answered(Q,{a:'no',d:'  '}),1);
});
ok('mes a mes: promedio por mes y últimos 12',()=>{
  const m=C.monthly([{date:'2027-01-10',score:80},{date:'2027-01-25',score:60},{date:'2026-12-05',score:90},{date:'2027-02-01',score:null},{date:'',score:50}]);
  assert.deepStrictEqual(m,[{ym:'2026-12',score:90,visits:1},{ym:'2027-01',score:70,visits:2}]);
});
ok('limpia preguntas y respuestas',()=>{
  const q=C.cleanQuestions([{id:'x',text:' Hola ',type:'raro'},{id:'x',text:'repetida'},{id:'',text:'sin id'},{id:'y',text:''}]);
  assert.deepStrictEqual(q,[{id:'x',section:'General',text:'Hola',type:'yesno'}]);
  assert.deepStrictEqual(C.cleanAnswers(Q,{a:'si',b:'tal vez',c:'4',d:' ok ',z:'si'}),{a:'si',c:4,d:'ok'});
});
ok('dirección del link',()=>{
  assert.strictEqual(C.linkUrl('https://demo.example/app/index.html','abc'),'https://demo.example/app/incognito.html?t=abc');
  assert.strictEqual(C.linkUrl('https://demo.example/','abc'),'https://demo.example/incognito.html?t=abc');
});
console.log(`${n} pruebas OK`);
