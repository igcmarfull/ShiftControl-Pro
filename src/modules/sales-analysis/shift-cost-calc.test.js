// Pruebas de shift-cost-calc.js con datos ficticios.
// Uso: node src/modules/sales-analysis/shift-cost-calc.test.js
const assert=require('assert');
const H=require('./sales-hourly-calc.js');
const C=require('./shift-cost-calc.js');

let pass=0;
const test=(name,fn)=>{fn();pass++;console.log('PASS',name)};
const near=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,`${a} ≠ ${b}`);

test('costo de una persona: base + 25 % gratificación + aportes; turno = mes / 24,3',()=>{
  const c=C.monthlyCost({base:553553,aportes:6});
  near(c.grat,553553*0.25);
  near(c.total,553553*1.25*1.06);
  near(c.shift,c.total/(42/7.5*52/12));
  // Con sueldo alto, la gratificación queda en el tope de 4,75 ingresos mínimos al año.
  const alto=C.monthlyCost({base:2000000,aportes:0});
  near(alto.grat,4.75*553553/12);
});

test('monto por hora sin anuladas, sin el día de hoy y sin montos negativos',()=>{
  const t=[{date:'2026-12-01',minutes:8*60,total:10000.4},{date:'2026-12-01',minutes:8*60+30,total:5000},
    {date:'2026-12-01',minutes:9*60,total:7000,cancelled:true},{date:'2026-12-01',minutes:10*60,total:-300},
    {date:'2026-12-20',minutes:8*60,total:9000}];
  const out=C.amountsFrom(t,'2026-12-20');
  assert.deepStrictEqual(Object.keys(out),['2026-12-01']);
  assert.strictEqual(out['2026-12-01'][8],15000);
  assert.strictEqual(out['2026-12-01'][9],0);
  assert.strictEqual(out['2026-12-01'][10],0);
});

test('sueldo por venta y % de lo vendido por turno y día; dónde sobra gente',()=>{
  const c=Array(24).fill(0),a=Array(24).fill(0);
  for(let h=7;h<15;h++){c[h]=10;a[h]=100000}   // mañana: 80 ventas, $800.000
  for(let h=15;h<23;h++){c[h]=20;a[h]=200000}  // tarde: 160 ventas, $1.600.000
  c[23]=1;for(let h=0;h<7;h++)c[h]=1;            // noche: 8 ventas, sin monto guardado
  const stored={'2026-12-07':H.encode(c),'2026-12-08':H.encode(c)}; // lunes y martes
  const amounts={'2026-12-07':H.encode(a)};                          // monto solo del lunes
  const state={
    employees:[{id:'a',area:'Isla'},{id:'b',area:'Isla'},{id:'c',area:'Isla'},{id:'t',area:'Tienda'}],
    plans:[
      {employeeId:'a',date:'2026-12-07',code:'B'},{employeeId:'b',date:'2026-12-07',code:'B'},
      {employeeId:'c',date:'2026-12-07',code:'C'},{employeeId:'t',date:'2026-12-07',code:'C'},
      {employeeId:'a',date:'2026-12-07',code:'A'},{employeeId:'b',date:'2026-12-07',code:'A'}
    ]
  };
  const schedule=[{code:'B',letter:'M',name:'Mañana',start:420,end:900},{code:'C',letter:'T',name:'Tarde',start:900,end:1380},
    {code:'A',letter:'N',name:'Noche',start:1380,end:420}];
  const cost={shift:24000,total:24000*24.27};
  const r=C.compute({H,state,stored,amounts,schedule,weeks:8,area:'ISLA',cost});
  const [m,t,n]=r.rows;
  const lun=1;
  assert.strictEqual(m.byDow[lun].people,2);
  assert.strictEqual(m.byDow[lun].cost,48000);
  assert.strictEqual(m.byDow[lun].sales,80);
  near(m.byDow[lun].perSale,600);                 // 48.000 / 80
  near(m.byDow[lun].share,6);                     // 48.000 / 800.000
  assert.strictEqual(t.byDow[lun].people,1);      // la de tienda no cuenta en Isla
  near(t.byDow[lun].perSale,150);
  // Noche del lunes: 23 h del lunes + 0–6 h del martes, 2 personas, 8 ventas. El martes no tiene monto.
  assert.strictEqual(n.byDow[lun].sales,8);
  near(n.byDow[lun].perSale,6000);
  assert.strictEqual(n.byDow[lun].amount,null);
  assert.strictEqual(m.byDow[2].n,0);             // martes sin planificación
  assert.strictEqual(r.ranked[0].shift.code,'A');
  assert.strictEqual(r.save.length,2);            // noche y mañana tienen 2 personas
  near(r.save[0].monthly,24000*52/12);
  near(r.save[0].perSaleWith,3000);               // con 1 persona: 24.000 / 8
  assert.strictEqual(r.total.totalCost,24000*5);
  assert.strictEqual(r.total.totalSales,80+160+8);
  assert.ok(r.withAmount);
  // Todas las áreas: la de tienda suma en la tarde.
  const all=C.compute({H,state,stored,amounts,schedule,weeks:8,area:'',cost});
  assert.strictEqual(all.rows[1].byDow[lun].people,2);
  assert.strictEqual(C.compute({H,state,stored:{},amounts,schedule,cost}),null);
});

console.log(`${pass} pruebas OK`);
