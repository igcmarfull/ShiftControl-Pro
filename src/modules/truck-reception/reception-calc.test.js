// Pruebas de reception-calc.js con datos ficticios.
// Uso: node src/modules/truck-reception/reception-calc.test.js
const assert=require('assert');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const C=require('./reception-calc.js');
const r={id:'r1',date:'2026-12-21',arrival:'07:42',departure:'08:31',plate:'ZZ-TT-34',guide:'24533327',
  seals:[{n:1,product:'Gasolina 93',guide:'1184401',truck:'1184401'},{n:2,product:'Gasolina 97',guide:'1184402',truck:' 1184402'},{n:3,product:'Diésel',guide:'1184403',truck:'1184430'}],
  dips:[{product:'Gasolina 93',before:6120,after:16070,guide:10000},{product:'Gasolina 97',before:'3.480',after:'8.460',guide:'5.000'},{product:'Diésel',before:9300,after:23710,guide:15000}]};
t('sellos: coincide, distinto y pendiente',()=>{
  assert.deepStrictEqual(C.seals(r.seals).map(s=>s.status),['ok','ok','bad']);
  assert.strictEqual(C.seals([{guide:'1',truck:''}])[0].status,'pending');
});
t('varilla: recibido, diferencia y porcentaje',()=>{
  const d=C.dips(r.dips,0.5);
  assert.deepStrictEqual(d.map(x=>x.received),[9950,4980,14410]);
  assert.deepStrictEqual(d.map(x=>x.diff),[-50,-20,-590]);
  assert.deepStrictEqual(d.map(x=>x.status),['ok','ok','bad']);
  assert.strictEqual(Math.round(d[2].pct*10)/10,-3.9);
  assert.strictEqual(C.dips([{before:'',after:10,guide:5}])[0].status,'pending');
});
t('resumen, pasos y alerta del mismo compartimento',()=>{
  const s=C.summary(r,0.5);
  assert.strictEqual(s.duration,49);
  assert.strictEqual(s.claim,true);
  assert.strictEqual(s.alerts[0].text,'Diésel: sello distinto y faltan 590 L');
  assert.strictEqual(s.alerts[0].both,true);
  assert.deepStrictEqual(s.steps.map(x=>x.done),[true,true,true,true,true]);
  assert.strictEqual(C.duration({arrival:'23:50',departure:'00:20'}),30);
});
t('pendientes, folio y texto del reclamo',()=>{
  assert.strictEqual(C.todoItems({truckReceptions:[r]},'2026-12-22').length,1);
  assert.strictEqual(C.todoItems({truckReceptions:[{...r,claimId:'x'}]},'2026-12-22').length,0);
  assert.strictEqual(C.nextFolio([{folio:'REC-2026-004'}],'2026'),'REC-2026-005');
  const txt=C.claimText(r,C.summary(r),'Estación Demo');
  assert.ok(txt.includes('Compartimento 3 (Diésel): sello en la guía 1184403, en el camión 1184430.'));
  assert.ok(txt.includes('recibido 14.410 L contra 15.000 L de la guía (-590 L)'));
  assert.ok(C.line(r).startsWith('guía 24533327 · 1 sello distinto'));
});
console.log(`${n} pruebas OK`);
