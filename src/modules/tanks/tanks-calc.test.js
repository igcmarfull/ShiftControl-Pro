// Pruebas de estanques. Sin dependencias: node src/modules/tanks/tanks-calc.test.js
const assert=require('assert');
const C=require('./tanks-calc.js');
let n=0;
const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const near=(a,b)=>assert.ok(Math.abs(a-b)<0.01,`${a} ≠ ${b}`);

ok('números con coma o punto',()=>{
  assert.strictEqual(C.num('1.234,5'),1234.5);assert.strictEqual(C.num('148,5'),148.5);
  assert.strictEqual(C.num('1234.5'),1234.5);assert.strictEqual(C.num('8.000'),8000);assert.strictEqual(C.num('21.900'),21900);assert.strictEqual(C.num('148.5'),148.5);assert.strictEqual(C.num(''),null);assert.strictEqual(C.num('abc'),null);
});
ok('tabla de aforo: separadores, orden y filas malas',()=>{
  const rows=C.parseAforo('100;8.000\n0;0\n50\t3500\nhola;1\n150 12500\n150;99');
  assert.deepStrictEqual(rows,[[0,0],[50,3500],[100,8000],[150,12500]]);
  assert.strictEqual(C.aforoText([[148.5,21900]]),'148,5;21900');
});
const table=[[0,0],[50,3500],[100,8000],[150,12500]];
ok('litros por centímetro, interpolando',()=>{
  near(C.litersFromCm(table,75),5750);
  near(C.litersFromCm(table,'148,5'),12365);
  assert.strictEqual(C.litersFromCm(table,200),12500);
  assert.strictEqual(C.litersFromCm(table,-3),0);
  assert.strictEqual(C.litersFromCm([],50),null);
});
ok('cuadratura con recepción entre varillajes',()=>{
  const readings=[
    {kind:'varillaje',tankId:'d',date:'2026-12-17',time:'07:00',liters:9860},
    {kind:'recepcion',tankId:'d',date:'2026-12-17',time:'22:40',liters:15000},
    {kind:'varillaje',tankId:'d',date:'2026-12-18',time:'07:00',liters:21900,soldLiters:2774},
    {kind:'varillaje',tankId:'x',date:'2026-12-18',time:'07:00',liters:1}
  ];
  const rows=C.reconcile(readings,'d');
  assert.strictEqual(rows.length,2);
  assert.strictEqual(rows[0].status,'first');
  near(rows[1].theoretical,22086);near(rows[1].diff,-186);near(rows[1].pct,-6.705);
  assert.strictEqual(rows[1].status,'out');
});
ok('dentro de tolerancia',()=>{
  const rows=C.reconcile([
    {kind:'varillaje',tankId:'g',date:'2026-12-18',time:'07:00',liters:12300},
    {kind:'varillaje',tankId:'g',date:'2026-12-19',time:'07:00',liters:10165,soldLiters:2140}
  ],'g');
  near(rows[1].diff,5);assert.strictEqual(rows[1].status,'ok');
});
ok('sin litros vendidos no se cuadra',()=>{
  const rows=C.reconcile([
    {kind:'varillaje',tankId:'g',date:'2026-12-18',liters:100},
    {kind:'varillaje',tankId:'g',date:'2026-12-19',liters:90}
  ],'g');
  assert.strictEqual(rows[1].status,'no_sales');assert.strictEqual(rows[1].diff,null);
});
ok('promedio diario y autonomía',()=>{
  const rows=[{sold:null,previous:null},{sold:2000,previous:1},{sold:3000,previous:1}];
  assert.strictEqual(C.averageDailySales(rows),2500);
  near(C.autonomyDays(10000,2500),4);near(C.autonomyDays(10000,2500,2500),3);
  assert.strictEqual(C.autonomyDays(10000,null),null);
  near(C.fillPct(3150,15000),21);assert.strictEqual(C.fillPct(99999,15000),100);
});
console.log(`${n} pruebas de estanques OK`);
