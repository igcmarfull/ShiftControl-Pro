// Pruebas del informe mensual. Sin dependencias: node src/modules/monthly-report/monthly-report-calc.test.js
const assert=require('assert');
const C=require('./monthly-report-calc.js');
let n=0;
const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

ok('límites y mes anterior',()=>{
  assert.deepStrictEqual(C.monthBounds('2026-02'),{from:'2026-02-01',to:'2026-02-28',days:28,year:2026,month:2});
  assert.strictEqual(C.previousMonth('2026-01'),'2025-12');
  assert.strictEqual(C.overlapDays('2026-11-01','2026-11-30','2026-10-28','2026-11-03'),3);
  assert.strictEqual(C.overlapDays('2026-11-01','2026-11-30','2026-12-01','2026-12-03'),0);
});
const state={
  employees:[{id:'a',area:'Isla',active:true},{id:'b',area:'Tienda',active:true},{id:'c',active:false}],
  plans:[{employeeId:'a',date:'2026-11-02',code:'A'},{employeeId:'b',date:'2026-11-02',code:'D'},{employeeId:'a',date:'2026-12-01',code:'A'}],
  executions:[{employeeId:'a',date:'2026-11-02',status:'Presente'},{employeeId:'a',date:'2026-11-03',status:'Atrasado'},{employeeId:'b',date:'2026-11-03',status:'Ausente'},{employeeId:'b',date:'2026-11-04',status:'Licencia'}],
  absences:[{employeeId:'a',type:'Vacaciones',start:'2026-10-30',end:'2026-11-02'},{employeeId:'b',type:'Licencia',from:'2026-11-10',to:'2026-11-11'}],
  additional:[{date:'2026-11-05',amount:35000},{date:'2026-10-05',amount:1}],
  requests:[{status:'aprobada',decidedAt:'2026-11-20T10:00:00Z'},{status:'rechazada',decidedAt:'2026-11-21T10:00:00Z'},{status:'pendiente'}],
  cashShortages:[{date:'2026-11-12',amount:52000,shift:'C',status:'Descontado'},{date:'2026-11-13',amount:4000},{date:'2026-10-01',amount:9}],
  invoices:[{fechaEmision:'2026-11-03',montoTotal:100,estado:'pagada'},{fechaEmision:'2026-11-04',montoTotal:50,fechaVencimiento:'2026-11-20'},{fechaEmision:'2026-11-05',montoTotal:70,aprobacion:'pendiente_aprobacion'}],
  maintenance:[{name:'Extintores',history:[{date:'2026-11-05',cost:85000}],nextDue:'2026-11-14'},{name:'SEC',nextDue:'2027-01-02',cost:300}],
  tankReadings:[{tankId:'t',kind:'recepcion',date:'2026-11-09',liters:10000}],
  settings:{company:'Demo',fuelTanks:[{id:'t',name:'93'}],monthlyReportNotes:{'2026-11':'Nota'}}
};
ok('personal del mes',()=>{
  const p=C.personnel(state,'2026-11','2026-12-19');
  assert.strictEqual(p.staff,2);assert.strictEqual(p.planned,1);
  assert.strictEqual(p.attendance,2/3);assert.strictEqual(p.late,1);assert.strictEqual(p.unjustified,1);
  assert.deepStrictEqual(p.absences,{Vacaciones:2,Licencia:2});
  assert.strictEqual(p.additional,1);assert.strictEqual(p.additionalAmount,35000);
  assert.strictEqual(p.approved,1);assert.strictEqual(p.rejected,1);
});
ok('caja y facturas',()=>{
  const c=C.cash(state,'2026-11','2026-12-19');
  assert.strictEqual(c.shortages,2);assert.strictEqual(c.shortageAmount,56000);assert.strictEqual(c.biggest.amount,52000);assert.strictEqual(c.discounted,1);
  assert.strictEqual(c.invoices,2);assert.strictEqual(c.invoiceAmount,150);assert.strictEqual(c.unpaid,1);assert.strictEqual(c.overdue,1);
});
ok('estanques y mantenciones',()=>{
  const rows={t:[{date:'2026-11-08',diff:null,sold:null,status:'first'},{date:'2026-11-09',diff:-10,sold:1000,status:'out'},{date:'2026-11-10',diff:4,sold:1000,status:'ok'},{date:'2026-12-01',diff:-99,sold:1,status:'out'}]};
  const t=C.tanks(state,'2026-11',rows,0.5)[0];
  assert.strictEqual(t.sold,2000);assert.strictEqual(t.diff,-6);assert.strictEqual(t.pct,-0.3);assert.strictEqual(t.outDays,1);assert.strictEqual(t.received,10000);
  const st=(item,at)=>({key:item.nextDue<at?'vencido':'al_dia',due:item.nextDue});
  const m=C.maintenance(state,'2026-11','2026-12-19',st);
  assert.strictEqual(m.done.length,1);assert.strictEqual(m.overdue[0].name,'Extintores');assert.strictEqual(m.soon[0].name,'SEC');
});
ok('combustible del mes contra el anterior',()=>{
  const rows=[{sold_on:'2026-11-01',retail_l:100,flota_l:10,kerosene_l:0},{sold_on:'2026-11-03',retail_l:300,flota_l:0,kerosene_l:5}];
  const f=C.fuel(rows,[{sold_on:'2026-10-01',retail_l:300}],'2026-11',null);
  assert.strictEqual(f.total,415);assert.strictEqual(f.daily.length,30);assert.strictEqual(f.daily[1].liters,null);
  assert.strictEqual(f.best.date,'2026-11-03');assert.ok(Math.abs(f.change-115/300)<1e-9);
  assert.strictEqual(C.fuel([],[],'2026-11'),null);
  // Mes en curso: solo los mismos días del mes anterior.
  const part=C.fuel([{sold_on:'2026-12-01',retail_l:100},{sold_on:'2026-12-02',retail_l:100}],[{sold_on:'2026-11-01',retail_l:100},{sold_on:'2026-11-02',retail_l:100},{sold_on:'2026-11-03',retail_l:900}],'2026-12',3);
  assert.strictEqual(part.partial,true);assert.strictEqual(part.prevTotal,200);assert.strictEqual(part.change,0);
});
ok('modelo completo y lo más importante',()=>{
  const st=(item,at)=>({key:item.nextDue<at?'vencido':'al_dia',due:item.nextDue});
  const m=C.build({state,month:'2026-11',today:'2026-12-19',fuelRows:[{sold_on:'2026-11-01',retail_l:100}],commission:300,prevCommission:200,sales:2000,prevSales:1000,tankRows:{},maintenanceStatus:st,vacations:{total:10,tope:1}});
  assert.strictEqual(m.notes,'Nota');assert.strictEqual(m.sales.change,1);assert.strictEqual(m.commission.change,0.5);assert.strictEqual(m.fuelTable.total.liters,100);
  assert.strictEqual(m.highlights[0].tone,'bad');
  assert.ok(m.highlights.length<=5);
});
ok('litros por producto y tabla de combustible',()=>{
  const pl={'2026-11-01':{general:{'G93':100,'Diesel':50},flota:{'Diesel':20}},'2026-11-02':{general:{'G93':10,'Kerosene':5}},'2026-10-30':{general:{'G93':200}},'2026-09-01':{general:{'G93':999}}};
  const p=C.products(pl,'2026-11');
  assert.deepStrictEqual(p.map(x=>[x.name,x.liters,x.prev]),[['G93',110,200],['Diesel',70,0],['Kerosene',5,0]]);
  const tanks=[{id:'t1',name:'Estanque 93',readings:3,sold:108,diff:-2,pct:-1.85,outDays:1,receptions:1,received:5000},{id:'t2',name:'Diésel',readings:0,sold:0,diff:0,pct:null,outDays:0,receptions:0,received:0}];
  const tbl=C.fuelTable({tanks,products:p,fuel:null,tankSettings:[{id:'t1',product:'G93'},{id:'t2',product:'Diesel'}]});
  assert.deepStrictEqual(tbl.rows.map(r=>[r.name,r.liters,r.diff]),[['Estanque 93',110,-2],['Diésel',70,null],['Kerosene',5,null]]);
  assert.strictEqual(tbl.rows[0].change,-0.45);assert.strictEqual(tbl.total.liters,185);assert.strictEqual(tbl.total.diff,-2);
  const f=C.fuel([{sold_on:'2026-11-01',retail_l:100,flota_l:0,kerosene_l:3}],[],'2026-11');
  const only=C.fuelTable({tanks:[],products:[],fuel:f});
  assert.deepStrictEqual(only.rows.map(r=>r.name),['Venta pública','Kerosene']);assert.strictEqual(only.total.liters,103);
});
console.log(`${n} PASS`);
