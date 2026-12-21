// Pruebas de Codiva: node src/modules/codiva/codiva-calc.test.js
'use strict';
const assert=require('assert');
const X=require('./codiva-calc.js');
const F=require('../tanks/fuel-report-fixtures.js');
const C=require('../tanks/fuel-report-calc.js');

let n=0;
const t=(name,fn)=>{fn();n++;};
const r17=C.compact(C.parseReport(F.report17));
const r19=C.compact(C.parseReport(F.report19));

t('columnas de Excel por día',()=>{
  assert.deepStrictEqual([X.column(0),X.column(1),X.column(16),X.column(23),X.column(24),X.column(31)],['C','D','S','Z','AA','AH']);
});
t('código de la manguera como en la planilla',()=>{
  assert.strictEqual(X.codeOf({pump:3,hose:1,product:'93'}),'30101');
  assert.strictEqual(X.codeOf({pump:1,hose:2,product:'95'}),'10203');
  assert.strictEqual(X.codeOf({pump:6,hose:4,product:'DIESEL'}),'60406');
  assert.strictEqual(X.codeOf({pump:8,hose:1,product:'KERO'}),'80107');
  assert.strictEqual(X.labelOf('95'),'GAS95 BL');
});
t('sin decimales: se corta, no se redondea',()=>{
  assert.deepStrictEqual([X.trunc(692498.62),X.trunc(741675.6),X.trunc(632.97),X.trunc(10.9999999),X.trunc(null)],[692498,741675,632,11,null]);
});
t('el día lleva el numeral final de su informe, en el orden de la planilla',()=>{
  const m=X.month([r17,r19],'2026-12');
  assert.strictEqual(m.hoses[0].code,'10101');
  assert.strictEqual(m.hoses[8].code,'30101');
  const d17=m.days[16];
  assert.strictEqual(d17.source,'final');assert.strictEqual(d17.cell,'T13');
  assert.strictEqual(d17.values[8],693503);
  assert.strictEqual(d17.values[4],632);
  assert.strictEqual(d17.values.length,m.hoses.length);
});
t('el día sin informe sale del inicial del informe siguiente',()=>{
  const m=X.month([r17,r19],'2026-12');
  const d16=m.days[15],d18=m.days[17];
  assert.strictEqual(d16.source,'inicial');assert.strictEqual(d16.values[8],692498);assert.strictEqual(d16.cell,'S13');
  assert.strictEqual(d18.source,'inicial');assert.strictEqual(d18.values[8],694394);
  assert.strictEqual(m.days[14].source,null);
  assert.ok(m.days[14].values.every(v=>v===null));
});
t('calce del inicial con el final del día anterior',()=>{
  const r18={...r19,id:'inf-x',period:'7732',from:'2026-12-17T23:03',to:'2026-12-18T23:09',date:'2026-12-18',
    hoses:r17.hoses.map(h=>[h[0],h[1],h[2],h[4],h[4]+10,10])};
  r18.hoses[8]=[3,1,'93',693500.2,693600,99.8];
  const m=X.month([r17,r18],'2026-12');
  const d18=m.days[17];
  assert.strictEqual(d18.source,'final');
  assert.deepStrictEqual(d18.mismatch.map(x=>[x.code,x.diff]),[['30101',-3]]);
  assert.strictEqual(m.days[16].check,undefined);
});
t('dos informes el mismo día: vale el que termina más tarde',()=>{
  const early={...r17,id:'inf-a',to:'2026-12-17T08:00',hoses:r17.hoses.map(h=>[h[0],h[1],h[2],h[3],h[3]+1,1])};
  const m=X.month([early,r17],'2026-12');
  assert.strictEqual(m.days[16].values[8],693503);
  assert.strictEqual(m.days[16].count,2);
});
t('dos períodos el mismo día: final del último, inicial del primero, se suma lo vendido y la descarga',()=>{
  // 23:02 → 17:10 (con la descarga del 93) y 17:10 → 23:01, los dos del día 20. El 19 no tiene informe.
  const a={...r17,id:'inf-a',period:'7734',from:'2026-12-19T23:02',to:'2026-12-20T17:10',date:'2026-12-20',
    hoses:r17.hoses.map(h=>[h[0],h[1],h[2],h[3],h[3]+100,100]),
    tanks:r17.tanks.map(t=>({...t,start:t.start,end:t.start+5000,disch:t.n===1?9000:0}))};
  const b={...r17,id:'inf-b',period:'7735',from:'2026-12-20T17:10',to:'2026-12-20T23:01',date:'2026-12-20',
    hoses:r17.hoses.map(h=>[h[0],h[1],h[2],h[3]+100,h[3]+150,50]),
    tanks:r17.tanks.map(t=>({...t,start:t.start+5000,end:t.start+4000,disch:t.n===3?8000:0}))};
  const m=X.month([b,a],'2026-12');
  const d20=m.days[19],d19=m.days[18];
  assert.strictEqual(d20.count,2);
  assert.strictEqual(d20.values[8],X.trunc(r17.hoses[8][3]+150));
  assert.strictEqual(d20.sold[8],150);
  assert.deepStrictEqual(d20.mismatch,[],'los dos períodos calzan entre sí');
  assert.strictEqual(d19.source,'inicial');
  assert.strictEqual(d19.values[8],X.trunc(r17.hoses[8][3]),'el inicial sale del período que empieza primero');
  // Si el segundo período no empieza donde terminó el primero, se avisa.
  const b2={...b,hoses:b.hoses.map((h,i)=>i===8?[h[0],h[1],h[2],h[3]+7,h[4],h[5]]:h)};
  assert.deepStrictEqual(X.month([a,b2],'2026-12').days[19].mismatch.map(x=>[x.code,x.diff]),[['30101',7]]);
  const tk=X.tankMonth([a,b],'2026-12');
  const t20=tk.days[19].tanks;
  assert.strictEqual(t20.find(t=>t.n===1).disch,9000,'la descarga del primer período no se pierde');
  assert.strictEqual(t20.find(t=>t.n===3).disch,8000);
  assert.strictEqual(t20.find(t=>t.n===1).stock,r17.tanks.find(t=>t.n===1).start+4000);
  assert.strictEqual(tk.days[18].tanks.find(t=>t.n===1).stock,r17.tanks.find(t=>t.n===1).start);
  // Comisiones: una fila por jornada con los dos períodos sumados.
  const cd=C.commissionDays([a,b]);
  assert.strictEqual(cd.length,1);
  assert.deepStrictEqual(cd[0].periods,['7734','7735']);
  assert.strictEqual(cd[0].total,Math.round(C.commissionLiters(a).total*2*1000)/1000);
});
t('texto para pegar: columna y varios días',()=>{
  const m=X.month([r17,r19],'2026-12');
  const col=X.columnText(m.days[16].values).split('\r\n');
  assert.strictEqual(col.length,m.hoses.length);assert.strictEqual(col[8],'693503');
  const grid=X.gridText(m.days.slice(15,19)).split('\r\n');
  assert.strictEqual(grid[8],'692498\t693503\t694394\t695595');
  assert.deepStrictEqual(X.runEnding(m,19),{from:16,to:19});
  assert.strictEqual(X.runEnding(m,15),null);
});
t('inicio de mes y meses con informes',()=>{
  const r1={...r17,id:'inf-e',date:'2027-01-01',from:'2026-12-31T23:00',to:'2027-01-01T23:00'};
  const m=X.month([r1],'2027-01');
  assert.strictEqual(m.begin.source,'inicial');assert.strictEqual(m.begin.cell,'C13');assert.strictEqual(m.begin.values[8],692498);
  assert.deepStrictEqual(X.months([r17,r19,r1]),['2027-01','2026-12']);
  assert.strictEqual(X.month([],'2026-12').count,0);
});
t('decimales con punto (o coma) y sin miles',()=>{
  assert.deepStrictEqual([X.decimal(17960.738),X.decimal(15601.23),X.decimal(7083.104,','),X.decimal(15000),X.decimal(null)],['17960.738','15601.23','7083,104','15000','']);
});
t('hojas TK: inventario físico del día, del inicial si falta el informe, y descarga',()=>{
  const m=X.tankMonth([r17,r19],'2026-12');
  assert.deepStrictEqual(m.tanks.map(t=>[t.n,t.label]),[[1,'GAS93'],[2,'GAS97'],[3,'DIESEL'],[4,'KEROSENE']]);
  const d17=m.days[16];
  assert.strictEqual(d17.row,27);assert.strictEqual(d17.source,'final');
  assert.strictEqual(d17.tanks[0].stock,17960.738);assert.strictEqual(d17.tanks[2].stock,14702.62);
  assert.strictEqual(d17.tanks[0].disch,null);
  const d16=m.days[15];
  assert.strictEqual(d16.source,'inicial');assert.strictEqual(d16.tanks[0].stock,24384.82);
  const d19=m.days[18];
  assert.ok(d19.tanks.some(t=>t.disch>0),'el 19-12 llegó camión');
  assert.strictEqual(d19.tanks.find(t=>t.n===3).waterL,29.798);
  assert.deepStrictEqual(X.tankRun(m,19),{from:16,to:19});
  assert.strictEqual(m.days[14].source,null);
});
t('hoja DESPACHOS: una fila por guía con litros por estanque',()=>{
  const g=C.compactGuide(C.parseGuide(F.guide));
  const tankOf=p=>({'93':1,'97':2,DIESEL:3,KERO:4})[p]||null;
  let rows=X.despachos([r17,g],'2026-12',{tankOf});
  assert.strictEqual(rows.length,1);
  assert.deepStrictEqual([rows[0].day,rows[0].number,rows[0].liters],[17,'24533327',[5001,5003,4999,null]]);
  rows=X.despachos([g],'2026-12',{tankOf,dischargeDate:n=>n==='24533327'?'2026-12-19':null});
  assert.strictEqual(rows[0].day,19);assert.ok(rows[0].matched);
  assert.strictEqual(X.despachoText(rows),'19\t24533327\t5001\t5003\t4999\t');
  assert.strictEqual(X.despachos([g],'2026-11',{tankOf}).length,0);
});
console.log(`codiva-calc: ${n} pruebas OK`);
