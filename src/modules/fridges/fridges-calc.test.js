// Pruebas de temperaturas: node src/modules/fridges/fridges-calc.test.js
const assert=require('assert');
const C=require('./fridges-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

const cfg=()=>({fridges:[{id:'f1',name:'Bebidas',kind:'frio'},{id:'f2',name:'Helados',kind:'congelado'},{id:'f3',name:'Lácteos',kind:'frio',min:1,max:4}],logs:{}});

ok('lee temperaturas escritas de varias formas',()=>{
  assert.strictEqual(C.parseTemp('3,5'),3.5);assert.strictEqual(C.parseTemp('-18'),-18);assert.strictEqual(C.parseTemp(' 4 °C'),4);
  assert.ok(Number.isNaN(C.parseTemp('frío')));assert.ok(Number.isNaN(C.parseTemp('')));assert.ok(Number.isNaN(C.parseTemp('123')));
});
ok('rango por tipo y rango propio',()=>{
  const c=cfg();
  assert.deepStrictEqual(C.range(c.fridges[0]),{min:0,max:5});
  assert.deepStrictEqual(C.range(c.fridges[1]),{min:-25,max:-18});
  assert.deepStrictEqual(C.range(c.fridges[2]),{min:1,max:4});
  assert.strictEqual(C.status(c.fridges[0],'6'),'alto');assert.strictEqual(C.status(c.fridges[0],-1),'bajo');assert.strictEqual(C.status(c.fridges[0],'4,9'),'ok');
  assert.strictEqual(C.status(c.fridges[1],'-15'),'alto');assert.strictEqual(C.status(c.fridges[1],''),'');
});
ok('guardar un registro solo con números válidos y sin pisar lo anterior',()=>{
  const c=cfg();
  assert.strictEqual(C.record(c,{date:'2027-01-10',slot:'am',readings:{f1:'3',f2:'x'},by:'Tina'}),true);
  assert.deepStrictEqual(c.logs['2027-01-10'].am.readings,{f1:3});
  C.record(c,{date:'2027-01-10',slot:'am',readings:{f2:'-20'}});
  assert.deepStrictEqual(c.logs['2027-01-10'].am.readings,{f1:3,f2:-20});
  assert.strictEqual(c.logs['2027-01-10'].am.by,'Tina');
  assert.strictEqual(C.record(c,{date:'2027-01-10',slot:'noche',readings:{f1:'3'}}),false);
  assert.strictEqual(C.record(c,{date:'2027-01-10',slot:'pm',readings:{f1:''}}),false);
});
ok('qué toca hoy: mañana hasta las 12, tarde hasta las 20',()=>{
  const c=cfg();
  let t=C.todayState(c,'2027-01-10',9);
  assert.strictEqual(t.current.key,'am');assert.strictEqual(t.slots[0].late,false);
  t=C.todayState(c,'2027-01-10',13);
  assert.strictEqual(t.current.key,'am');assert.strictEqual(t.slots[0].late,true);
  C.record(c,{date:'2027-01-10',slot:'am',readings:{f1:'3'}});
  t=C.todayState(c,'2027-01-10',10);
  assert.strictEqual(t.current,null);
  t=C.todayState(c,'2027-01-10',15);
  assert.strictEqual(t.current.key,'pm');assert.strictEqual(t.slots[1].late,false);
  t=C.todayState(c,'2027-01-10',21);
  assert.strictEqual(t.slots[1].late,true);
});
ok('planilla del mes: cumplimiento y fuera de rango hasta hoy',()=>{
  const c=cfg();
  C.record(c,{date:'2027-01-01',slot:'am',readings:{f1:'3',f2:'-20',f3:'2'}});
  C.record(c,{date:'2027-01-01',slot:'pm',readings:{f1:'7',f2:'-19',f3:'5'}});
  C.record(c,{date:'2027-01-02',slot:'am',readings:{f1:'4'}});
  const m=C.month(c,'2027-01','2027-01-02');
  assert.strictEqual(m.rows.length,31);
  assert.strictEqual(m.expected,4);assert.strictEqual(m.done,3);assert.strictEqual(m.missing,1);assert.strictEqual(m.pct,75);
  assert.strictEqual(m.out,2);
  assert.deepStrictEqual(m.outs.map(o=>`${o.fridge} ${o.status}`),['Bebidas alto','Lácteos alto']);
  assert.strictEqual(m.rows[0].cells[1].temps[0].status,'alto');
  assert.strictEqual(m.rows[2].future,true);
  assert.strictEqual(C.month({fridges:[]},'2027-02','2027-02-10').pct,null);
  assert.strictEqual(C.daysOfMonth('2028-02').length,29);
});
ok('lo que se publica al portal',()=>{
  const d=C.portalData(cfg());
  assert.deepStrictEqual(d.fridges[1],{id:'f2',name:'Helados',kind:'congelado',min:-25,max:-18});
  assert.deepStrictEqual(d.slots.map(s=>s.key),['am','pm']);
});
console.log(`${n} pruebas OK`);
