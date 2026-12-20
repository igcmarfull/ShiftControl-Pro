// Pruebas de sales-hourly-calc.js con datos ficticios.
// Uso: node src/modules/sales-analysis/sales-hourly-calc.test.js
const assert=require('assert');
const C=require('./sales-hourly-calc.js');

let pass=0;
const test=(name,fn)=>{fn();pass++;console.log('PASS',name)};

test('cuenta por hora sin anuladas ni el día de hoy',()=>{
  const t=[
    {date:'2026-12-01',minutes:8*60+5},{date:'2026-12-01',minutes:8*60+59},{date:'2026-12-01',minutes:9*60,cancelled:true},
    {date:'2026-12-01',minutes:23*60+30},{date:'2026-12-20',minutes:10*60}
  ];
  const out=C.countsFrom(t,'2026-12-20');
  assert.deepStrictEqual(Object.keys(out),['2026-12-01']);
  assert.strictEqual(out['2026-12-01'][8],2);
  assert.strictEqual(out['2026-12-01'][9],0);
  assert.strictEqual(out['2026-12-01'][23],1);
});

test('guarda texto, se queda con el día más completo y recorta a 400 días',()=>{
  const a=Array(24).fill(0);a[10]=5;
  const b=Array(24).fill(0);b[10]=3;
  let r=C.merge({},{'2026-12-01':a});
  assert.strictEqual(typeof r.value['2026-12-01'],'string');
  assert.strictEqual(r.added,1);
  r=C.merge(r.value,{'2026-12-01':b});
  assert.strictEqual(C.decode(r.value['2026-12-01'])[10],5);
  assert.strictEqual(r.updated,0);
  const many={};
  for(let i=0;i<420;i++){const d=C.addDays('2025-06-01',i);many[d]=a}
  r=C.merge({},many);
  assert.strictEqual(Object.keys(r.value).length,400);
  assert.ok(!('2025-06-01' in r.value));
});

test('promedio por día de la semana y hora, hora punta y hora tranquila',()=>{
  const stored={};
  // Dos lunes y un martes. Lunes 18h: 10 y 20 → promedio 15.
  const mk=(h,n)=>{const c=Array(24).fill(1);c[h]=n;c[3]=0;c[4]=0;c[5]=0;return C.encode(c)};
  stored['2026-11-30']=mk(18,10);
  stored['2026-12-07']=mk(18,20);
  stored['2026-12-08']=mk(12,6);
  const h=C.heat(stored,{weeks:8});
  assert.strictEqual(h.days[1],2);
  assert.strictEqual(h.grid[1][18],15);
  assert.strictEqual(h.grid[0][10],null);
  assert.deepStrictEqual([h.peak.dow,h.peak.hour],[1,18]);
  assert.strictEqual(h.calm.hour,3);
  const one=C.heat(stored,{weeks:1});
  assert.deepStrictEqual(one.dates,['2026-12-07','2026-12-08']);
  assert.strictEqual(C.heat({},{}),null);
});

test('horas de cada turno, también el que pasa la medianoche',()=>{
  assert.deepStrictEqual(C.hoursOf({start:7*60,end:15*60}).map(x=>x.hour),[7,8,9,10,11,12,13,14]);
  const n=C.hoursOf({start:23*60,end:7*60});
  assert.deepStrictEqual(n.map(x=>x.hour),[23,0,1,2,3,4,5,6]);
  assert.deepStrictEqual(n.map(x=>x.next),[false,true,true,true,true,true,true,true]);
});

test('ventas por hora por persona según la planificación y el área',()=>{
  const c=Array(24).fill(0);
  for(let h=7;h<15;h++)c[h]=24;   // mañana: 24 ventas por hora
  for(let h=15;h<23;h++)c[h]=40;  // tarde: 40
  c[23]=8;for(let h=0;h<7;h++)c[h]=8; // noche: 8
  const stored={'2026-12-05':C.encode(c),'2026-12-06':C.encode(c)}; // sábado y domingo
  const state={
    employees:[{id:'a',area:'Isla'},{id:'b',area:'Isla'},{id:'c',area:'Isla'},{id:'d',area:'Isla'},{id:'t',area:'Tienda'}],
    plans:[
      {employeeId:'a',date:'2026-12-05',code:'B'},{employeeId:'b',date:'2026-12-05',code:'B'},
      {employeeId:'c',date:'2026-12-05',code:'C'},{employeeId:'d',date:'2026-12-05',code:'C'},
      {employeeId:'t',date:'2026-12-05',code:'C'},
      {employeeId:'a',date:'2026-12-05',code:'A'},
      {employeeId:'a',date:'2026-12-06',code:'B'},{employeeId:'b',date:'2026-12-06',code:'B'},{employeeId:'c',date:'2026-12-06',code:'B'},
      {employeeId:'d',date:'2026-12-06',code:'A'}
    ]
  };
  const schedule=[{code:'B',letter:'M',start:420,end:900},{code:'C',letter:'T',start:900,end:1380},{code:'A',letter:'N',start:1380,end:420}];
  const h=C.heat(stored,{weeks:8});
  const [m,t,n]=C.shifts(state,h,schedule,{area:'ISLA'});
  assert.strictEqual(m.byDow[6].perPerson,12);  // sábado: 24/2
  assert.strictEqual(m.byDow[0].perPerson,8);   // domingo: 24/3
  assert.strictEqual(m.perPerson,10);
  assert.strictEqual(m.people,2.5);
  assert.strictEqual(t.perPerson,20);           // 40/2, la de tienda no cuenta
  assert.strictEqual(t.samples,1);
  // Noche del sábado: 23h del sábado + 0–6h del domingo, 1 persona. La del domingo no tiene lunes guardado.
  assert.strictEqual(n.samples,1);
  assert.strictEqual(n.perPerson,8);
  const all=C.shifts(state,h,schedule,{area:''});
  assert.ok(Math.abs(all[1].perPerson-40/3)<1e-9);
  const best=C.busiest([m,t,n]);
  assert.strictEqual(best.shift.letter,'T');
  assert.strictEqual(best.dow,6);
});

console.log(`${pass} pruebas OK`);
