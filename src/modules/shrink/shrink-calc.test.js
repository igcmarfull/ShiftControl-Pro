// Pruebas de shrink-calc.js con datos ficticios.
// Uso: node src/modules/shrink/shrink-calc.test.js
const assert=require('assert');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const C=require('./shrink-calc.js');
const T='2026-12-21';
const st={expiryItems:[
  {id:'a',product:'Yogur batido frutilla',date:'2026-12-22',qty:6,unitCost:700},
  {id:'b',product:'Pan de molde integral',date:'2026-12-24',qty:4,unitCost:1500},
  {id:'c',product:'Jugo naranja 1 L',date:'2026-12-27',qty:5,unitCost:900,action:'Dejar adelante'},
  {id:'d',product:'Leche',date:'2026-12-20',qty:2,unitCost:500},
  {id:'e',product:'Vendido',date:'2026-12-20',status:'sold'},
  {id:'f',product:'Lejos',date:'2027-02-01'}],
  shrinkLog:[
    {date:'2026-12-02',product:'Sándwich jamón queso',qty:10,unitCost:1500,reason:'preparado'},
    {date:'2026-12-03',product:'Yogur batido frutilla',qty:4,unitCost:700,reason:'vencido',source:'portal'},
    {date:'2026-12-10',product:'Yogur batido frutilla',qty:3,unitCost:700,reason:'vencido'},
    {date:'2026-12-17',product:'Yogur batido frutilla',qty:2,amount:1400,reason:'vencido'},
    {date:'2026-12-05',product:'Botella rota',qty:1,unitCost:2000,reason:'danado'},
    {date:'2026-11-30',product:'Otro mes',qty:1,unitCost:9999,reason:'vencido'}]};
t('qué hacer según los días',()=>{
  assert.deepStrictEqual([-1,0,1,2,3,4,6].map(C.suggest),['Retirar hoy','Retirar hoy al cierre','Retirar mañana a primera hora','Ofrecer en combo','Bajar 30 % desde hoy','Ofrecer con el café','Dejar adelante en la góndola']);
});
t('por vencer y vencidos sin responder',()=>{
  const u=C.upcoming(st,T,7);
  assert.deepStrictEqual(u.map(i=>i.id),['d','a','b','c']);
  assert.strictEqual(u[1].todo,'Retirar mañana a primera hora');
  assert.strictEqual(u[3].todo,'Dejar adelante');
  assert.strictEqual(u[2].value,6000);
  assert.deepStrictEqual(C.toAsk(st,T).map(i=>i.id),['d']);
  assert.strictEqual(C.todoItems(st,T).length,1);
});
t('merma del mes por motivo y porcentaje de la venta',()=>{
  const m=C.month(st,'2026-12',1500000);
  assert.strictEqual(m.total,15000+2800+2100+1400+2000);
  assert.strictEqual(m.byReason.find(r=>r.key==='vencido').amount,6300);
  assert.strictEqual(m.top.product,'Sándwich jamón queso');
  assert.strictEqual(m.count,5);
  assert.strictEqual(m.fromPortal,1);
  assert.strictEqual(Math.round(m.pct*100)/100,1.55);
  assert.strictEqual(C.month(st,'2026-12').pct,null);
});
t('para el próximo pedido: se bota 3 semanas',()=>{
  assert.deepStrictEqual(C.hints(st,T).map(h=>[h.product,h.weeks]),[['Yogur batido frutilla',3]]);
});
console.log(`${n} pruebas OK`);
