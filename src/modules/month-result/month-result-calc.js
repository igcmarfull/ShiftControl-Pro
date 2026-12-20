/* Resultado del mes: lo que entró, lo que salió y cuánto quedó. Sin DOM ni
   red, para probarlo con node (month-result-calc.test.js). Mes 'AAAA-MM'.
   Entra:
   - ventas de la tienda (sales_history, se pasan ya sumadas por mes);
   - comisión de combustible (FuelCalc, se pasa ya calculada por mes).
   Sale (todo desde el estado de la app, sin copiar nada):
   - compras de la tienda: facturas aprobadas por fecha de emisión
     (state.invoices); las de categoría Servicios o Mantención van aparte y
     las de Combustible no se cuentan, porque el combustible ya entra como
     comisión (se informan en fuelInvoices);
   - sueldos, imposiciones e impuestos: pagos del Calendario de pagos
     (state.payments) que caen en el mes, pagados o no;
   - jornadas adicionales (state.additional);
   - gastos: gastos operativos de Finanzas (state.financeExpenses, menos los
     rechazados) más los pagos «otro» del Calendario de pagos;
   - mantenciones hechas en el mes con su costo (state.maintenance);
   - faltantes de caja no recuperados (state.cashShortages).
   Montos con IVA, tal como se registran. Un dato que no se pudo leer
   (ventas o comisión en null) o que no está anotado (sueldos) sale como
   «falta» para que el resultado no parezca mejor de lo que es. */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const lastDay=month=>{const [y,m]=month.split('-').map(Number);return new Date(y,m,0).getDate()};
function shiftMonth(month,n){const [y,m]=month.split('-').map(Number);const d=new Date(y,m-1+n,1);return `${d.getFullYear()}-${pad(d.getMonth()+1)}`}
const inMonth=(d,month)=>isIso(d)&&d.slice(0,7)===month;
const sum=(list,fn)=>list.reduce((t,x)=>t+num(fn(x)),0);

// Fecha de un pago del Calendario dentro del mes (los mensuales repiten el día).
function occurrence(p,month){
  if(!isIso(p?.date))return '';
  if(p.repeat==='mensual'){
    if(month<p.date.slice(0,7))return '';
    if(p.until&&month>p.until)return '';
    return `${month}-${pad(Math.min(Number(p.date.slice(8)),lastDay(month)))}`;
  }
  return p.date.slice(0,7)===month?p.date:'';
}
const approved=inv=>(inv?.aprobacion||'aprobada')==='aprobada';
const recovered=s=>['Recuperado','Rechazado'].includes(s?.status)||/descont/i.test(String(s?.status||''));

const LINES=[
  ['sales','in','Ventas tienda'],
  ['fuel','in','Comisión combustible'],
  ['purchases','out','Compras tienda'],
  ['services','out','Servicios (facturas)'],
  ['salaries','out','Sueldos'],
  ['additional','out','Jornadas adicionales'],
  ['contributions','out','Imposiciones'],
  ['taxes','out','Impuestos'],
  ['expenses','out','Gastos y otros pagos'],
  ['maintenance','out','Mantenciones'],
  ['shortages','out','Faltantes no recuperados']
];

function outflows(state,month){
  const s=state||{};
  const pays=(s.payments||[]).filter(p=>occurrence(p,month));
  const byType=type=>pays.filter(p=>p.type===type);
  const all=(s.invoices||[]).filter(i=>approved(i)&&inMonth(i.fechaEmision,month));
  const cat=i=>String(i.categoria||'').trim().toLowerCase();
  // Sin categoría se reconoce por el nombre del proveedor («Aramco combustible»).
  const fuelInv=all.filter(i=>cat(i)==='combustible'||(!cat(i)&&/\bcombustibles?\b/i.test(String(i.proveedor||''))));
  const services=all.filter(i=>['servicios','mantención','mantencion'].includes(cat(i)));
  const invoices=all.filter(i=>!fuelInv.includes(i)&&!services.includes(i));
  const expenses=(s.financeExpenses||[]).filter(x=>inMonth(x.date,month)&&x.status!=='Rechazado');
  const maint=[];
  (s.maintenance||[]).forEach(item=>(Array.isArray(item.history)?item.history:[]).forEach(h=>{if(inMonth(h?.date,month)&&num(h.cost)>0)maint.push({name:item.name,cost:num(h.cost)})}));
  const shortages=(s.cashShortages||[]).filter(x=>inMonth(x.date,month)&&num(x.amount)>0&&!recovered(x));
  const additional=(s.additional||[]).filter(x=>inMonth(x.date,month));
  return {
    purchases:{amount:sum(invoices,i=>i.montoTotal),count:invoices.length},
    services:{amount:sum(services,i=>i.montoTotal),count:services.length},
    fuelInvoices:{amount:sum(fuelInv,i=>i.montoTotal),count:fuelInv.length},
    salaries:{amount:sum(byType('sueldos'),p=>p.amount),count:byType('sueldos').length},
    additional:{amount:sum(additional,x=>x.amount),count:additional.length},
    contributions:{amount:sum(byType('imposiciones'),p=>p.amount),count:byType('imposiciones').length},
    taxes:{amount:sum(byType('impuestos'),p=>p.amount),count:byType('impuestos').length},
    expenses:{amount:sum(expenses,x=>x.amount)+sum(byType('otro'),p=>p.amount),count:expenses.length+byType('otro').length},
    maintenance:{amount:sum(maint,x=>x.cost),count:maint.length},
    shortages:{amount:sum(shortages,x=>x.amount),count:shortages.length}
  };
}

// month: 'AAAA-MM'. sales y fuel: monto del mes o null si no se pudo leer.
function month(state,monthKey,{sales=null,fuel=null,today=''}={}){
  const out=outflows(state,monthKey);
  const lines=LINES.map(([key,dir,label])=>{
    if(key==='sales')return {key,dir,label,amount:sales===null||sales===undefined?null:num(sales),count:null};
    if(key==='fuel')return {key,dir,label,amount:fuel===null||fuel===undefined?null:num(fuel),count:null};
    return {key,dir,label,...out[key]};
  });
  const value=key=>lines.find(l=>l.key===key).amount;
  const income=sum(lines.filter(l=>l.dir==='in'),l=>l.amount);
  const outcome=sum(lines.filter(l=>l.dir==='out'),l=>l.amount);
  const missing=[];
  if(value('sales')===null)missing.push('sales');
  if(value('fuel')===null)missing.push('fuel');
  if(!out.salaries.count)missing.push('salaries');
  if(!out.contributions.count)missing.push('contributions');
  const salesAmount=value('sales');
  const until=today&&inMonth(today,monthKey)&&Number(today.slice(8))<lastDay(monthKey)?today:'';
  return {month:monthKey,lines,income,outcome,result:income-outcome,
    pct:income>0?(income-outcome)/income:null,
    storeMargin:salesAmount>0?(salesAmount-out.purchases.amount)/salesAmount:null,
    missing,inProgress:Boolean(until),until,fuelInvoices:out.fuelInvoices,
    hasData:income>0||outcome>0};
}

// Lo de cada línea: de cada $100 que entran, y la diferencia con el mes anterior.
function compare(now,prev){
  const lines=now.lines.map(l=>{
    const p=prev?.lines.find(x=>x.key===l.key);
    const before=p&&p.amount!==null?p.amount:null;
    return {...l,per100:now.income>0&&l.amount!==null?l.amount/now.income*100:null,prev:before,
      diff:l.amount!==null&&before!==null?l.amount-before:null,
      change:l.amount!==null&&before>0?(l.amount-before)/before:null};
  });
  return {...now,lines,prev:prev||null,resultDiff:prev&&prev.hasData?now.result-prev.result:null};
}

// Cascada de lo que entra a lo que queda: cada línea con monto, en orden.
function waterfall(model){
  let acc=0;
  const steps=model.lines.filter(l=>l.amount).map(l=>{
    const v=l.dir==='in'?l.amount:-l.amount;
    const from=acc;acc+=v;
    return {key:l.key,label:l.label,dir:l.dir,amount:l.amount,from,to:acc};
  });
  return {steps,result:acc,top:Math.max(0,...steps.map(s=>Math.max(s.from,s.to))),bottom:Math.min(0,...steps.map(s=>Math.min(s.from,s.to)))};
}

// Los últimos n meses hasta monthKey. data: {mes:{sales,fuel}}.
function history(state,monthKey,data,n=12){
  const list=[];
  for(let i=n-1;i>=0;i--){
    const m=shiftMonth(monthKey,-i),d=data?.[m]||{};
    const r=month(state,m,{sales:d.sales??null,fuel:d.fuel??null});
    list.push({month:m,result:r.result,income:r.income,outcome:r.outcome,hasData:r.hasData,missing:r.missing});
  }
  const withData=list.filter(x=>x.hasData);
  const losses=withData.filter(x=>x.result<0);
  return {months:list,total:sum(withData,x=>x.result),losses,best:withData.slice().sort((a,b)=>b.result-a.result)[0]||null};
}

// Las líneas de salida ordenadas de mayor a menor (para «en qué se fue la plata»).
function spending(model){
  return model.lines.filter(l=>l.dir==='out'&&l.amount>0).sort((a,b)=>b.amount-a.amount);
}

const api={LINES,shiftMonth,occurrence,outflows,month,compare,waterfall,history,spending};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.MonthResultCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
