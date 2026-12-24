'use strict';
const assert=require('assert');
const C=require('./cigarettes-calc.js');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok',name)};

const products=[{code:'ROJO',name:'Cigarrillo Demo Rojo 20',factor:10},{code:'AZUL',name:'Cigarrillo Demo Azul 20',factor:10},{code:'VAPER',name:'Vaper Demo Menta',factor:1}];
const sale=(d,code,qty,price)=>({sold_on:d,pos_code:code,qty,amount:qty*price});

t('había + entregado − vendido = debería haber, y la diferencia en plata',()=>{
  const st={cigCounts:[{id:'c1',date:'2026-12-16',time:'22:00',counts:{ROJO:14,AZUL:9}},{id:'c2',date:'2026-12-23',time:'22:00',counts:{ROJO:5,AZUL:7}}],
    cigDeliveries:[{id:'d1',date:'2026-12-17',time:'08:10',employeeId:'e1',items:[{code:'ROJO',cartons:4,packs:0,qty:40},{code:'AZUL',cartons:3,packs:0,qty:30}]},
      {id:'d0',date:'2026-12-16',time:'21:00',items:[{code:'ROJO',cartons:9,qty:90}]}]};
  const sales=[sale('2026-12-16','ROJO',5,4400),sale('2026-12-17','ROJO',20,4400),sale('2026-12-23','ROJO',27,4400),sale('2026-12-20','AZUL',33,5700),sale('2026-12-24','AZUL',4,5700)];
  const r=C.compute(st,{products,sales});
  assert.strictEqual(r.closed.length,1);
  const w=r.closed[0];
  const rojo=w.rows.find(x=>x.code==='ROJO'),azul=w.rows.find(x=>x.code==='AZUL');
  // La venta del 16 ya está en el conteo de cierre del 16; la entrega del 16 a las 21:00 también.
  assert.deepStrictEqual([rojo.had,rojo.delivered,rojo.sold,rojo.expected,rojo.counted,rojo.diff,rojo.money],[14,40,47,7,5,-2,-8800]);
  assert.deepStrictEqual([azul.expected,azul.counted,azul.diff,azul.money],[6,7,1,5700]);
  assert.strictEqual(w.totals.short,2);assert.strictEqual(w.totals.shortMoney,8800);assert.strictEqual(w.totals.over,1);
  assert.strictEqual(w.totals.money,-3100);
  assert.strictEqual(w.rows[0].code,'ROJO','lo que más plata descuadra va primero');
  assert.deepStrictEqual(w.missing,['2026-12-18','2026-12-19','2026-12-21','2026-12-22'],'días sin ventas guardadas');
  // El cuadre abierto empieza después del 23 y lleva la venta del 24.
  assert.strictEqual(r.open.rows.find(x=>x.code==='AZUL').expected,3);
  assert.strictEqual(r.open.lastSale,'2026-12-24');
  assert.strictEqual(C.expectedNow(r).get('ROJO'),5);
});

t('un conteo antes de abrir deja las ventas de ese día para el cuadre siguiente',()=>{
  const st={cigCounts:[{date:'2026-12-10',time:'07:30',moment:'open',counts:{ROJO:10}},{date:'2026-12-11',time:'07:30',moment:'open',counts:{ROJO:6}}],cigDeliveries:[]};
  const r=C.compute(st,{products,sales:[sale('2026-12-10','ROJO',4,4400),sale('2026-12-11','ROJO',3,4400)]});
  const w=r.closed[0];
  assert.strictEqual(w.rows[0].sold,4);assert.strictEqual(w.rows[0].diff,0);
  assert.strictEqual(r.open.rows[0].sold,3);
});

t('sin conteos no hay cuadre: las entregas quedan esperando el primer conteo',()=>{
  const r=C.compute({cigDeliveries:[{date:'2026-12-01',items:[{code:'ROJO',cartons:1,qty:10}]}]},{products,sales:[]});
  assert.strictEqual(r.open,null);assert.strictEqual(r.closed.length,0);assert.strictEqual(r.pending.length,1);
});

t('cajetillas sueltas y factor por producto',()=>{
  assert.strictEqual(C.delQty({cartons:2,packs:3,factor:10}),23);
  assert.strictEqual(C.factorOf({factor:1}),10);assert.strictEqual(C.factorOf({factor:20}),20);
});
console.log(`${n} pruebas OK`);
