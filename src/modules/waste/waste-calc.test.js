// Pruebas de waste-calc.js con datos ficticios.
// Uso: node src/modules/waste/waste-calc.test.js
const assert=require('assert');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const C=require('./waste-calc.js');
const T='2026-12-21';
const st={wasteRemovals:[{id:'r1',date:'2026-11-14',company:'Gestora de Residuos Demo',guide:'5521',kg:180}],
  wasteLevels:[{streamId:'aceite',date:'2026-11-10',level:190},{streamId:'aceite',date:'2026-11-30',level:60},{streamId:'aceite',date:'2026-12-20',level:160},{streamId:'panos',date:'2026-12-01',level:3}],
  spills:[{id:'s1',date:'2026-12-18',time:'14:20',liters:3},{id:'s2',date:'2026-11-03',liters:6},{id:'s3',date:'2025-12-01',liters:30},{id:'s4',date:'2026-07-06',liters:25}]};
t('nivel desde el último retiro, alerta al 80 % y ritmo',()=>{
  const a=C.level(st,C.STREAMS[0]);
  assert.strictEqual(a.value,160);
  assert.strictEqual(a.pct,0.8);
  assert.strictEqual(a.alert,true);
  assert.strictEqual(a.perDay,5);
  assert.strictEqual(a.fullIn,8);
  assert.strictEqual(C.level(st,C.STREAMS[2]).value,0);
});
t('resumen del año y pendientes',()=>{
  const s=C.summary(st,T);
  assert.strictEqual(s.yearSpills,3);
  assert.strictEqual(s.yearLiters,34);
  assert.strictEqual(s.big,1);
  assert.strictEqual(s.spills[0].id,'s1');
  assert.strictEqual(s.last.guide,'5521');
  assert.deepStrictEqual(C.todoItems(st,T).map(x=>x.text),['Pedir retiro de aceite usado']);
});
t('un retiro de otros residuos no vacía el aceite',()=>{
  const s2={...st,wasteRemovals:[...st.wasteRemovals,{date:'2026-12-20',streams:['panos']}]};
  assert.strictEqual(C.level(s2,C.STREAMS[0]).value,160);
  assert.strictEqual(C.level(s2,C.STREAMS[1]).value,0);
});
console.log(`${n} pruebas OK`);
