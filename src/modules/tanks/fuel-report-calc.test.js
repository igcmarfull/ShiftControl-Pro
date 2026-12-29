// Pruebas del lector del informe del controlador y de la guía. Sin dependencias:
// node src/modules/tanks/fuel-report-calc.test.js
const assert=require('assert');
const C=require('./fuel-report-calc.js');
const F=require('./fuel-report-fixtures.js');
let n=0;
const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const near=(a,b,eps=0.01)=>assert.ok(Math.abs(a-b)<eps,`${a} ≠ ${b}`);

const r17=C.parseReport(F.report17);
const r19=C.parseReport(F.report19);
const guide=C.parseGuide(F.guide);
const list=[C.compact(r19,{createdAt:'x'}),C.compact(r17)]; // desordenados a propósito

ok('números del informe',()=>{
  assert.strictEqual(C.num('15.025,925'),15025.925);
  assert.strictEqual(C.num('-9.922,165'),-9922.165);
  assert.strictEqual(C.num(''),null);
  assert.deepStrictEqual(['DIESEL B','GAS93','GAS95B','GAS97','KEROSENE','Gasolina 93 S/P'].map(C.productKey),['DIESEL','93','95','97','KERO','93']);
});
ok('cabecera, totales y formas de pago',()=>{
  assert.ok(r17.ok&&r19.ok);
  assert.deepStrictEqual([r17.period,r17.from,r17.to,r17.date],['7731','2026-12-16T23:02','2026-12-17T23:03','2026-12-17']);
  assert.strictEqual(r19.date,'2026-12-19');
  assert.strictEqual(r19.total,15025.925);assert.strictEqual(r19.amount,23439953);
  assert.strictEqual(r19.pay.length,9);
  assert.deepStrictEqual(r19.pay.find(p=>p.name==='Flota'),{name:'Flota',liters:1305.305,amount:1986801});
  assert.ok(r17.pay.some(p=>p.name==='FLEET'));
  near(r19.pay.reduce((s,p)=>s+p.liters,0),15025.925);
  assert.deepStrictEqual(r19.products.map(p=>p.key),['DIESEL','93','95','97','KERO']);
});
ok('totalizadores por manguera',()=>{
  assert.strictEqual(r19.hoses.length,26);
  assert.deepStrictEqual(r19.hoses.find(h=>h.pump===3&&h.hose===1),{pump:3,hose:1,product:'93',start:694394.6,end:695595.8,sold:1201.2});
  near(r19.hoses.reduce((s,h)=>s+h.sold,0),15025.92);
  assert.deepStrictEqual(r19.noControl,[]);assert.deepStrictEqual(r19.tests,[]);
});
ok('estanques: reconciliación y stock (nombre cortado en dos líneas)',()=>{
  assert.deepStrictEqual(r19.tanks.map(t=>t.product),['93','97','DIESEL','KERO']);
  const d=r19.tanks[2];
  assert.deepStrictEqual([d.start,d.disch,d.end,d.byStock,d.byPump,d.capacity,d.waterL,d.waterMmEnd],[10892.135,9922.165,14812.266,6002.034,6072.907,30000,29.798,16.512]);
  assert.strictEqual(r19.tanks[3].capacity,11000);
});
ok('no confunde otro PDF con un informe',()=>{
  assert.strictEqual(C.parseReport('FACTURA ELECTRONICA\nTotal 1.000').ok,false);
  assert.strictEqual(C.parseGuide('FACTURA ELECTRONICA\nTotal 1.000').ok,false);
});
ok('guía de despacho: número, fecha, m³ a litros y neto',()=>{
  assert.ok(guide.ok);
  assert.deepStrictEqual([guide.number,guide.issued,guide.supplier,guide.net],['24533327','2026-12-17','DISTRIBUIDORA DEMO SPA',17430494]);
  assert.deepStrictEqual(guide.lines,[{product:'DIESEL',liters:4999},{product:'93',liters:5001},{product:'97',liters:5003}]);
});
ok('guía de despacho: cantidad entera sin decimales («5 M3»)',()=>{
  const g=C.parseGuide(`DISTRIBUIDORA DEMO SPA   R.U.T.: 11.111.111-1
Guia de Despacho Electronica
Nº 24500001
Fecha de Emisión: 22-12-2026
1 INTERNO 0001000001 DIESEL B - GRANEL (3,0/ NU - 1202) 10,001 M3 1.300.000 0 0 13.001.300
2 INTERNO 0001000002 Gasolina 93 S/P ADITIVADO - GRANEL (3,1/ NU 1203) 5 M3 1.000.000 0 0 5.000.000
Monto Neto $ 18.001.300`);
  assert.ok(g.ok);
  assert.deepStrictEqual(g.lines,[{product:'DIESEL',liters:10001},{product:'93',liters:5000}]);
});
ok('cuadratura por estanque: diésel −0,50 % y 97 fuera de tolerancia',()=>{
  const rec=C.reconcile(r17,0.5);
  const d=rec.find(t=>t.product==='DIESEL');
  near(d.diff,-38.917);near(d.pct,-0.5005,0.001);assert.strictEqual(d.status,'out');
  assert.strictEqual(rec.find(t=>t.product==='93').status,'ok');
  assert.strictEqual(rec.find(t=>t.product==='KERO').status,'na');
  // Día de descarga: la sonda mide corto y la diferencia queda explicada por la descarga.
  const rec19=C.reconcile(r19,0.5);
  assert.strictEqual(rec19.find(t=>t.product==='DIESEL').status,'disch');
});
ok('lo guardado ocupa poco y se lee igual',()=>{
  const item=C.compact(r19);
  assert.strictEqual(item.id,'inf-7733');assert.strictEqual(item.kind,'informe');assert.strictEqual(item.area,'ISLA');
  assert.ok(JSON.stringify(item).length<3500);
  assert.ok(Array.isArray(item.hoses[0]));
  const back=C.sortReports([item])[0];
  assert.deepStrictEqual(back.hoses[8],r19.hoses[8]);
  assert.strictEqual(back.tanks[0].tempStart,undefined);
});
ok('día faltante reconstruido con totalizadores',()=>{
  const tl=C.timeline(list);
  assert.deepStrictEqual(tl.map(x=>x.type),['report','gap','report']);
  const gap=tl[1];
  assert.strictEqual(gap.date,'2026-12-18');near(gap.hours,24.1);
  const d=gap.tanks.find(t=>t.product==='DIESEL');
  near(d.received,4997.145);
  near(gap.tanks.find(t=>t.product==='93').received,4986.353);
  assert.strictEqual(gap.tanks.find(t=>t.product==='KERO').received,0);
});
ok('salto de totalizador entre informes seguidos = venta fuera del sistema',()=>{
  const a=C.compact(r17);
  const b=JSON.parse(JSON.stringify(C.compact(r19)));
  b.from=a.to;b.id='x';
  b.hoses=b.hoses.map((h,i)=>{const prev=a.hoses[i];return [h[0],h[1],h[2],prev[4]+(i===10?12.5:0),h[4],h[5]]});
  const jumps=C.timeline([a,b]).filter(x=>x.type==='jump');
  assert.strictEqual(jumps.length,1);
  assert.strictEqual(jumps[0].hoses.length,1);near(jumps[0].hoses[0].sold,12.5);
  assert.strictEqual(C.pumps([a,b]).jumps.length,1);
});
ok('agua: límite y subida brusca',()=>{
  let w=C.water(list);
  assert.strictEqual(w.date,'2026-12-19');
  const d=w.tanks.find(t=>t.product==='DIESEL');
  near(d.liters,29.798);near(d.delta,-3.269);assert.strictEqual(d.status,'some');
  assert.strictEqual(w.alerts.length,0);
  assert.strictEqual(w.series[3].length,2);
  const wet=JSON.parse(JSON.stringify(list));wet[0].tanks[2].waterL=41;
  w=C.water(wet,{limit:40});assert.strictEqual(w.alerts[0].status,'bad');
  wet[0].tanks[2].waterL=39;w=C.water(wet,{limit:40,jump:5});assert.strictEqual(w.alerts[0].status,'warn');
  assert.deepStrictEqual(C.water([]),{tanks:[],series:{},alerts:[]});
});
ok('cuándo pedir: días que alcanzan y cuánto cabe',()=>{
  const a=C.autonomy(list,{orderDays:2.5,fill:95});
  const d=a.tanks.find(t=>t.product==='DIESEL');
  near(d.perDay,7551.96,1);near(d.days,1.96,0.01);assert.strictEqual(d.status,'today');
  near(d.room,30000*0.95-14812.266);
  assert.strictEqual(a.tanks.find(t=>t.product==='93').status,'soon');
  assert.strictEqual(a.tanks.find(t=>t.product==='97').status,'ok');
  assert.strictEqual(d.runsOut,'2026-12-21T22:06');
  assert.strictEqual(C.autonomy([]).tanks.length,0);
});
ok('litros para comisiones: total − flota (también FLEET) − kerosene',()=>{
  const c=C.commissionLiters(r19);
  assert.deepStrictEqual([c.total,c.flota,c.kerosene,c.retail],[15025.925,1305.305,5,13715.62]);
  const c17=C.commissionLiters(r17);
  near(c17.flota,2774.066);near(c17.retail,15546.473-2774.066-11.333);
});
ok('surtidores: grilla, mangueras sin uso y surtidores parados',()=>{
  const p=C.pumps(list);
  assert.strictEqual(p.count,2);assert.strictEqual(p.from,'2026-12-17');
  assert.deepStrictEqual(p.pumpsIdle,[1,2]);
  assert.ok(p.idle.every(h=>h.pump<=2||h.product==='KERO'));
  near(p.grid[6].DIESEL,7048.82,0.05);
  assert.ok(p.gaps.length===1);
});
ok('descargas contra guía: el camión del día faltante cuadra (−26 L)',()=>{
  const res=C.discharges(list,[C.compactGuide(guide)],{tolerance:0.5});
  assert.strictEqual(res.guides.length,1);
  const g=res.guides[0];
  assert.strictEqual(g.guide,15003);near(g.diff,-25.797);near(g.pct,-0.172,0.001);assert.strictEqual(g.status,'ok');
  const day19=res.list.filter(d=>d.date==='2026-12-19');
  assert.deepStrictEqual(day19.map(d=>d.status),['noguide','noguide']);
  near(day19.find(d=>d.product==='93').real,9924.072);
  near(day19.find(d=>d.product==='DIESEL').real,9993.038);
  assert.strictEqual(res.unmatched.length,0);
  // Guía con más litros de los que entraron: se marca para reclamar.
  const big=C.compactGuide({...guide,number:'1',lines:[{product:'DIESEL',liters:10200}],issued:'2026-12-19'});
  const r=C.discharges(list,[big]);
  assert.strictEqual(r.list.find(d=>d.guide&&d.guide.number==='1').status,'claim');
  // Guía sin descarga que calce.
  const lost=C.compactGuide({...guide,number:'2',issued:'2026-11-01'});
  assert.strictEqual(C.discharges(list,[lost]).unmatched.length,3);
});
ok('estanques con el número bajo sus cifras (otra forma de imprimir el informe)',()=>{
  // Como sale al imprimir desde Chrome: «1 (GAS93)» queda en la línea de abajo de sus números.
  const below=F.report17.replace(/^(\d) (\(\S+\)|\(DIESEL) ([\d.,]+ Ltr.*)$/gm,'$3\n$1 $2').replace(/^4   (7\.093,553 Ltr.*)$/m,'$1\n4');
  assert.ok(/^24\.384,820 Ltr/m.test(below)&&/^1 \(GAS93\)$/m.test(below),'el texto de prueba debería tener el número abajo');
  const a=C.parseReport(F.report17),b=C.parseReport(below);
  assert.deepStrictEqual(b.tanks.map(t=>[t.n,t.product,t.start,t.end]),a.tanks.map(t=>[t.n,t.product,t.start,t.end]));
  assert.deepStrictEqual(b.tanks.map(t=>t.n),[1,2,3,4]);
});
ok('informe impreso más angosto: sin «Ventas por Surtidor» por estanque, la toma de la reconciliación por producto',()=>{
  const narrow=`Reconciliación de Combustible - Por Tanque
Tanque   Stock Inicial Altura Agua Inicial Temp. Inicial Descargas Stock Final Altura Final Agua Temp. Final Ventas según Stock Ventas
24.384,820 Ltr   0,000 MM   23,992 C 0,000 Ltr 17.960,738 Ltr   0,000 MM   23,415 C 6.424,082 Ltr
1 (GAS93)
20.994,869 Ltr   0,000 MM   22,341 C 0,000 Ltr 19.665,820 Ltr   0,000 MM   22,624 C 1.329,049 Ltr
2 (GAS97)
22.439,059 Ltr   17,901 MM   24,146 C 0,000 Ltr 14.702,620 Ltr   17,856 MM   23,510 C 7.736,439 Ltr
3 (DIESEL
B)
7.093,553 Ltr   0,000 MM   22,314 C 0,000 Ltr 7.083,104 Ltr   0,000 MM   22,413 C 10,449 Ltr
4
(KEROSENE)
`;
  const a=F.report17.indexOf('Reconciliación de Combustible - Por Tanque'),b=F.report17.indexOf('Reconciliación de Combustible - Por Producto');
  assert.ok(a>0&&b>a);
  const text=F.report17.slice(0,a)+narrow+F.report17.slice(b);
  const r=C.parseReport(text),full=C.parseReport(F.report17);
  assert.ok(r.ok,JSON.stringify(r.warnings));
  assert.deepStrictEqual(r.warnings,[]);
  assert.deepStrictEqual(r.tanks.map(t=>[t.n,t.product,t.start,t.end,t.byStock,t.byPump]),
    [[1,'93',24384.82,17960.738,6424.082,6423.468],[2,'97',20994.869,19665.82,1329.049,1336.319],
     [3,'DIESEL',22439.059,14702.62,7736.439,7775.356],[4,'KERO',7093.553,7083.104,10.449,11.333]]);
  assert.deepStrictEqual(r.tanks.map(t=>t.byPump),full.tanks.map(t=>t.byPump));
});
console.log(`${n} pruebas OK`);
