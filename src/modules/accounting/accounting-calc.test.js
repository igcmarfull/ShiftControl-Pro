// Pruebas de accounting-calc.js: node src/modules/accounting/accounting-calc.test.js
'use strict';
const assert=require('assert');
const C=require('./accounting-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

const state={
  invoices:[
    {id:'f1',proveedor:'Distribuidora Uno',rutProveedor:'76.000.000-1',numeroFactura:'100',categoria:'Mercadería tienda',fechaEmision:'2026-11-03',montoTotal:119000,aprobacion:'aprobada'},
    {id:'f2',proveedor:'Servicios Dos',numeroFactura:'7',categoria:'Mantención',fechaEmision:'2026-11-10',montoTotal:50000,neto:42017,iva:7983},
    {id:'f3',proveedor:'Combustibles',numeroFactura:'9',categoria:'Combustible',fechaEmision:'2026-11-12',montoTotal:1190000},
    {id:'f4',proveedor:'Otra',numeroFactura:'1',categoria:'Mercadería tienda',fechaEmision:'2026-11-15',montoTotal:11900,aprobacion:'pendiente'},
    {id:'f5',proveedor:'Fuera',numeroFactura:'2',categoria:'Mercadería tienda',fechaEmision:'2026-10-30',montoTotal:11900}
  ],
  additional:[{date:'2026-11-05',amount:25000},{date:'2025-11-05',amount:10000}],
  cashShortages:[{date:'2026-11-07',amount:3000,status:'Aprobado'},{date:'2026-11-08',amount:9000,status:'Rechazado'}],
  absences:[{type:'Licencia',start:'2026-10-28',end:'2026-11-03'}],
  employees:[{id:'a',start:'2020-01-01',active:true},{id:'b',start:'2026-12-01',active:true},{id:'c',start:'2020-01-01',active:false,endDate:'2026-11-10'}]
};

ok('IVA incluido: neto e IVA cuadran con el total',()=>{
  assert.deepStrictEqual(C.split(119000),{gross:119000,net:100000,iva:19000});
  const s=C.split(12345);assert.strictEqual(s.net+s.iva,12345);
});

ok('compras: solo aprobadas del mes; combustible sin crédito; desglose de la factura cuando existe',()=>{
  const p=C.purchases(state,'2026-11');
  assert.strictEqual(p.rows.length,3);
  assert.strictEqual(p.count,2);
  assert.strictEqual(p.iva,19000+7983);
  assert.strictEqual(p.noCredit.length,1);
  assert.strictEqual(p.estimated,2);
  const inv={...state.invoices[2],credit:true};
  assert.strictEqual(C.invoiceTax(inv).credit,true);
});

ok('F29: débito boletas + factura de comisión, crédito, PPM y remanente',()=>{
  const r=C.f29(state,'2026-11',{storeSales:5950000,commission:{net:2000000,iva:380000},ppmRate:0.25});
  assert.strictEqual(r.store.iva,950000);
  assert.strictEqual(r.debit,1330000);
  assert.strictEqual(r.credit,26983);
  assert.strictEqual(r.pay,1330000-26983);
  assert.strictEqual(r.ppmBase,5000000+2000000);
  assert.strictEqual(r.ppm,17500);
  assert.strictEqual(r.lines.find(l=>l.code==='538').value,1330000);
  assert.strictEqual(r.missing.length,0);
  const big=C.f29(state,'2026-11',{storeSales:0,commission:{net:0,iva:0},carry:30000,ppmRate:0});
  assert.strictEqual(big.pay,0);assert.strictEqual(big.remanente,56983);
  assert.ok(big.warnings.some(w=>/PPM/.test(w)));
});

ok('F29 sin ventas cargadas: lo avisa y no inventa',()=>{
  const r=C.f29(state,'2026-11',{storeSales:null,commission:null,ppmRate:0.25});
  assert.deepStrictEqual(r.missing,['ventas de la tienda sin cargar','comisión de combustible sin calcular']);
  assert.strictEqual(r.lines.find(l=>l.code==='111').value,null);
});

ok('libro de ventas: un renglón por día y la factura de comisión',()=>{
  const b=C.salesBook('2026-11',{'2026-11-01':119000,'2026-11-02':0,'2026-11-03':238000},{net:100,iva:19});
  assert.strictEqual(b.rows.length,3);
  assert.strictEqual(b.rows[2].date,'2026-11-30');
  assert.strictEqual(b.gross,119000+238000+119);
});

ok('mes desde el estado y año contra año',()=>{
  const m=C.stateMonth(state,'2026-11');
  assert.strictEqual(m.additional,25000);
  assert.strictEqual(m.shortages,3000);
  assert.strictEqual(m.purchases,119000+50000+1190000);
  assert.strictEqual(m.licenseDays,3);
  assert.strictEqual(m.headcount,1);
  const y=C.yoy({storeSales:110,additional:5},{storeSales:100,additional:null});
  const s=y.find(r=>r.key==='storeSales');assert.strictEqual(s.diff,10);assert.ok(Math.abs(s.pct-0.1)<1e-9);
  assert.strictEqual(y.find(r=>r.key==='additional').diff,null);
});

ok('informe anual y para la distribuidora',()=>{
  const months=[{month:'2026-01',income:100,outcome:60,result:40,hasData:true,storeSales:119,liters:10},{month:'2026-02',income:0,outcome:0,result:0,hasData:false,storeSales:0,liters:0}];
  const a=C.annual(2026,months,null);
  assert.strictEqual(a.total.result,40);assert.strictEqual(a.complete,1);assert.strictEqual(a.best.month,'2026-01');
  const d=C.distributor('2026-11',{rows:[{sold_on:'2026-11-01',retail_l:100,flota_l:10,kerosene_l:0},{sold_on:'2026-11-02',retail_l:300,flota_l:0,kerosene_l:5},{sold_on:'2026-10-31',retail_l:999}],
    claims:[{createdAt:'2026-11-03T10:00:00Z',folio:'R-1'}],inspections:[{date:'2026-11-04',entity:'Auditoría del distribuidor'},{date:'2026-11-04',entity:'SEC'}],
    aramcoDays:[{day:'2026-11-01',venta_consignada:500,efectivo_depositado:200,deuda_efectivo:10}]});
  assert.strictEqual(d.days.length,2);assert.strictEqual(d.total.total,415);assert.strictEqual(d.best.date,'2026-11-02');
  assert.strictEqual(d.claims.length,1);assert.strictEqual(d.inspections.length,1);assert.strictEqual(d.cash.deuda,10);
});

console.log(`accounting-calc: ${n} PASS`);
