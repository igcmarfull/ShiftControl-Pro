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
console.log(`codiva-calc: ${n} pruebas OK`);
