// Pruebas de production-calc.js con datos ficticios.
// Uso: node src/modules/production/production-calc.test.js
const assert=require('assert');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const C=require('./production-calc.js');
const T='2026-12-21'; // lunes
const rows=[];
for(let w=1;w<=6;w++){const d=C.addDays(T,-7*w);rows.push({sold_on:d,pos_code:'HD',qty:40+w},{sold_on:d,pos_code:'OTRO',qty:5})}
rows.push({sold_on:C.addDays(T,-1),pos_code:'HD',qty:999});
const hourly={};
for(let w=1;w<=3;w++){const h=Array(24).fill(0);h[8]=10;h[12]=30;h[16]=40;h[20]=20;hourly[C.addDays(T,-7*w)]=h.join(',')}
const cfg={factor:0.9,products:[{id:'hd',name:'Hot dog',code:'HD',unitCost:900},{id:'sj',name:'Sándwich',perDay:20,unitCost:1500},{id:'x',name:''}],
  logs:{'2026-12-20':{hd:{made:{'06':6,'10':12},left:0,outAt:'19:10'},sj:{made:{'06':6,'10':8},left:5}},
        '2026-12-15':{sj:{made:{'06':10},left:1}},'2026-11-17':{sj:{made:{'06':10},left:2}}}};
t('partes del día según las ventas por hora',()=>{
  const s=C.shares(hourly,1);
  assert.strictEqual(s.days,3);
  assert.deepStrictEqual(s.shares,[0.1,0.3,0.4,0.2]);
  assert.deepStrictEqual(C.shares({},1).shares,[0.25,0.25,0.25,0.25]);
});
t('plan del día: promedio del mismo día de la semana × tramo × factor',()=>{
  const p=C.plan(cfg,rows,hourly,T);
  assert.strictEqual(p.basedOn,6);
  assert.strictEqual(p.products.length,2);
  const hd=p.products[0];
  assert.strictEqual(hd.perDay,44);
  assert.deepStrictEqual(hd.tramos,[4,12,16,8]);
  assert.strictEqual(p.products[1].fromSales,false);
  assert.deepStrictEqual(p.products[1].tramos,[2,5,7,4]);
  assert.strictEqual(Object.keys(C.weekPlan(cfg,rows,hourly,T)).length,7);
});
t('tramo actual, indicadores y nota del día',()=>{
  assert.strictEqual(C.currentTramo(13).key,'10');
  assert.strictEqual(C.currentTramo(23),null);
  const s=C.stats(cfg,T);
  assert.strictEqual(Math.round(s.week*10)/10,Math.round(6/42*1000)/10);
  assert.strictEqual(s.prev,20);
  assert.strictEqual(s.outs.length,1);
  assert.strictEqual(s.merma,6*1500);
  assert.strictEqual(C.dayNote(cfg,'2026-12-20'),'Sobraron 5 sándwich · se agotó hot dog a las 19:10');
});
console.log(`${n} pruebas OK`);
