// Pruebas de la planilla de tienda: node src/modules/store-sheet/store-sheet-calc.test.js
const assert=require('assert');
const C=require('./store-sheet-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

const info={
  products:[{code:'AZUL',name:'Demo Azul 20',vaper:false,order:1},{code:'ROJO',name:'Demo Rojo 20',vaper:false,order:2},
    {code:'GO1',name:'GO 1000 Demo Menta',vaper:true,order:null},{code:'NEW',name:'Demo Nuevo 20',vaper:false,order:null},
    {code:'ZZZ',name:'Demo Sin Movimiento',vaper:false,order:null}],
  prev:{counts:{AZUL:3,ROJO:5,GO1:1}},
  deliveries:[{date:'2026-12-19',time:'16:00',items:[{code:'ROJO',cartons:1,factor:10},{code:'NEW',qty:10}]},{date:'2026-12-19',time:'18:00',items:[{code:'ROJO',packs:2}]}]
};

ok('entregas en cajetillas',()=>{
  assert.deepStrictEqual(C.delivered(info.deliveries),{ROJO:12,NEW:10});
  assert.strictEqual(C.delQty({cartons:2,factor:10,packs:3}),23);
});
ok('líneas: orden de la planilla, vapers y los que tienen movimiento',()=>{
  const ls=C.lines(info,{AZUL:'2',ROJO:'10',GO1:''});
  assert.deepStrictEqual(ls.map(l=>l.code),['AZUL','ROJO','GO1','NEW']);
  assert.deepStrictEqual(ls.map(l=>[l.had,l.added,l.saldo,l.sold]),[[3,0,2,1],[5,12,10,7],[1,0,null,null],[0,10,null,null]]);
  const s=C.shelf(ls);
  assert.deepStrictEqual([s.cig,s.vap,s.done,s.total,s.cigSold,s.vapSold,s.added],[3,1,2,4,8,0,22]);
  // Sin orden de planilla: todos los productos.
  assert.strictEqual(C.lines({...info,products:info.products.map(p=>({...p,order:null}))},{}).length,5);
  // Vendió negativo (anotó más de lo que había): se avisa.
  assert.deepStrictEqual(C.shelf(C.lines(info,{AZUL:'9'})).odd.map(l=>l.code),['AZUL']);
});
ok('caja: compras cuentan como rendido, el consumo no',()=>{
  const t=C.totals({rendible:'300.000',brinks:[{amount:'100.000'}],env:{20000:2,1000:3},compras:[{amount:'141.700'}],consumos:[{amount:'2.690'},{amount:2390}]});
  assert.deepStrictEqual(t,{rendible:300000,brinks:100000,envelope:43000,purchases:141700,consumption:5080,rendered:284700,diff:-15300});
  assert.strictEqual(C.diffText(t.diff),'Faltan $15.300');
});
ok('administración: vendió por planilla, día y consumo del mes',()=>{
  const rows=[
    {id:'p1',employee_id:'e8',shift_date:'2026-12-19',shift_code:'B',created_at:'2026-12-19T15:05:00',counts:{ROJO:5,AZUL:3},difference:0,brinks_total:100000,purchases_total:0,consumption_total:0,data:{consumos:[{employee_id:'e9',name:'Demo B',amount:2690}]}},
    {id:'p2',employee_id:'e9',shift_date:'2026-12-19',shift_code:'C',created_at:'2026-12-19T23:04:00',counts:{ROJO:10,AZUL:1},difference:-1500,brinks_total:200000,purchases_total:141700,consumption_total:7240,
      data:{compras:[{supplier:'Proveedor Demo',amount:141700}],consumos:[{employee_id:'e9',name:'Demo B',amount:2390},{employee_id:'e10',name:'Demo C',amount:7240}]}}];
  const s=C.withSales(rows,info.deliveries);
  assert.strictEqual(s.get('p1').sold,null);
  assert.deepStrictEqual([s.get('p2').sold,s.get('p2').added],[9,22]); // ROJO 5+12−10=7, AZUL 3−1=2; NEW +10 sin saldo
  const d=C.day(rows,[{employeeId:'e8',code:'B'},{employeeId:'e9',code:'C'},{employeeId:'e10',code:'A'}],'2026-12-19');
  assert.deepStrictEqual([d.list.length,d.missing.length,d.expected,d.diff,d.brinks,d.purchasesTotal,d.consumption,d.purchases.length],[2,1,3,-1500,300000,141700,7240,1]);
  assert.deepStrictEqual(C.consumption(rows,'2026-12').map(p=>[p.name,p.amount,p.count]),[['Demo C',7240,1],['Demo B',5080,2]]);
  const c=C.toCount(rows[1],'cc1');
  assert.deepStrictEqual(c,{id:'cc1',date:'2026-12-19',time:'23:04',moment:'close',counts:{ROJO:10,AZUL:1},source:'planilla-tienda',sourceKey:'tienda:p2'});
});
console.log(`${n} PASS`);
