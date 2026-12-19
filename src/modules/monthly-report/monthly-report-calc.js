/* Informe mensual: junta lo del mes desde el estado de la app y lo que se
   trae de Supabase (combustible y ventas). Sin DOM ni red, para probarlo con
   node (ver monthly-report-calc.test.js). Mes como 'AAAA-MM'. */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
function monthBounds(month){
  const [y,m]=month.split('-').map(Number);
  const last=new Date(y,m,0).getDate();
  return {from:`${month}-01`,to:`${month}-${pad(last)}`,days:last,year:y,month:m};
}
function previousMonth(month){
  const [y,m]=month.split('-').map(Number);
  const d=new Date(y,m-2,1);
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}`;
}
function addDays(iso,days){const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+days);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const inRange=(d,from,to)=>isIso(d)&&d>=from&&d<=to;
const change=(now,before)=>before>0?(now-before)/before:null;
const absFrom=a=>a?.start||a?.from||'';
const absTo=a=>a?.end||a?.to||absFrom(a);
const areaOf=e=>/tienda/i.test(String(e?.area||''))?'Tienda':'Isla';
const activeEmployee=e=>e&&e.active!==false&&String(e.active)!=='false';

function overlapDays(from,to,a,b){
  const s=from>a?from:a,e=to<b?to:b;
  if(!isIso(s)||!isIso(e)||e<s)return 0;
  return Math.round((new Date(`${e}T12:00:00`)-new Date(`${s}T12:00:00`))/86400000)+1;
}

function personnel(state,month,today){
  const {from,to}=monthBounds(month);
  const until=today&&today<to?today:to;
  const employees=(state.employees||[]).filter(activeEmployee);
  const plans=(state.plans||[]).filter(p=>inRange(p.date,from,to)&&['A','B','C'].includes(String(p.code||'').toUpperCase()));
  const ex=(state.executions||[]).filter(e=>inRange(e.date,from,until));
  const present=ex.filter(e=>e.status==='Presente').length;
  const late=ex.filter(e=>e.status==='Atrasado');
  const absent=ex.filter(e=>e.status==='Ausente').length;
  const worked=present+late.length;
  const absences={};
  (state.absences||[]).forEach(a=>{
    const d=overlapDays(from,to,absFrom(a),absTo(a));
    if(!d)return;
    const type=/vac/i.test(a.type)||a.type==='V'?'Vacaciones':/lic/i.test(a.type)||a.type==='L'?'Licencia':/perm/i.test(a.type)||a.type==='P'?'Permiso':'Ausencia';
    absences[type]=(absences[type]||0)+d;
  });
  const additional=(state.additional||[]).filter(x=>inRange(x.date,from,to));
  const requests=(state.requests||[]).filter(r=>r.decidedAt&&String(r.decidedAt).slice(0,7)===month);
  return {
    staff:employees.length,isla:employees.filter(e=>areaOf(e)==='Isla').length,tienda:employees.filter(e=>areaOf(e)==='Tienda').length,
    planned:plans.length,attendance:worked+absent?worked/(worked+absent):null,
    late:late.length,latePeople:new Set(late.map(e=>e.employeeId)).size,unjustified:absent,
    absences,absenceDays:Object.values(absences).reduce((s,v)=>s+v,0),
    additional:additional.length,additionalAmount:additional.reduce((s,x)=>s+n(x.amount),0),
    approved:requests.filter(r=>r.status==='aprobada').length,rejected:requests.filter(r=>r.status==='rechazada').length
  };
}

function cash(state,month,today){
  const {from,to}=monthBounds(month);
  const shortages=(state.cashShortages||[]).filter(s=>inRange(s.date,from,to)&&n(s.amount)>0);
  const biggest=shortages.slice().sort((a,b)=>n(b.amount)-n(a.amount))[0]||null;
  const approved=(state.invoices||[]).filter(i=>(i.aprobacion||'aprobada')==='aprobada');
  const month_=approved.filter(i=>inRange(i.fechaEmision,from,to));
  const unpaid=approved.filter(i=>i.estado!=='pagada'&&n(i.montoTotal)>0);
  const overdue=unpaid.filter(i=>isIso(i.fechaVencimiento)&&i.fechaVencimiento<(today||to));
  return {
    shortages:shortages.length,shortageAmount:shortages.reduce((s,x)=>s+n(x.amount),0),
    biggest:biggest?{amount:n(biggest.amount),date:biggest.date,shift:biggest.shift||''}:null,
    discounted:shortages.filter(s=>/descont/i.test(String(s.status||''))).length,
    invoices:month_.length,invoiceAmount:month_.reduce((s,i)=>s+n(i.montoTotal),0),
    unpaid:unpaid.length,unpaidAmount:unpaid.reduce((s,i)=>s+n(i.montoTotal),0),overdue:overdue.length
  };
}

// Estanques: lo vendido, recibido y la diferencia de los varillajes del mes.
// rowsByTank: {tankId: filas de TanksCalc.reconcile}.
function tanks(state,month,rowsByTank,tolerance){
  const {from,to}=monthBounds(month);
  return (state.settings?.fuelTanks||[]).map(tank=>{
    const rows=(rowsByTank?.[tank.id]||[]).filter(r=>inRange(r.date,from,to));
    const measured=rows.filter(r=>r.diff!==null);
    const sold=measured.reduce((s,r)=>s+n(r.sold),0);
    const diff=measured.reduce((s,r)=>s+n(r.diff),0);
    const receptions=(state.tankReadings||[]).filter(r=>r.tankId===tank.id&&r.kind==='recepcion'&&inRange(r.date,from,to));
    return {id:tank.id,name:tank.name,color:tank.color,readings:rows.length,sold,diff,pct:sold>0?diff/sold*100:null,
      outDays:measured.filter(r=>r.status==='out').length,receptions:receptions.length,received:receptions.reduce((s,r)=>s+n(r.liters),0),tolerance};
  });
}

function maintenance(state,month,today,statusFn){
  const {from,to}=monthBounds(month);
  const at=today&&today<to?today:to;
  const items=state.maintenance||[];
  const done=[];
  items.forEach(item=>(item.history||[]).forEach(h=>{if(inRange(h.date,from,to))done.push({name:item.name,date:h.date,cost:n(h.cost)||null})}));
  // Ítems creados con su último servicio ya anotado (sin historial).
  items.forEach(item=>{if(inRange(item.lastDone,from,to)&&!(item.history||[]).some(h=>h.date===item.lastDone))done.push({name:item.name,date:item.lastDone,cost:null})});
  const withStatus=statusFn?items.map(item=>({item,st:statusFn(item,at)})):[];
  const overdue=withStatus.filter(x=>x.st.key==='vencido').map(x=>({name:x.item.name,due:x.st.due,provider:x.item.provider||''}));
  const soon=withStatus.filter(x=>x.st.due&&x.st.due>at&&x.st.due<=addDays(at,45)).map(x=>({name:x.item.name,due:x.st.due,cost:n(x.item.cost)||null}));
  return {done:done.sort((a,b)=>a.date.localeCompare(b.date)),overdue,soon:soon.sort((a,b)=>a.due.localeCompare(b.due))};
}

// Combustible desde fuel_sales (litros por día) del mes y del anterior.
function fuel(rows,prevRows,month,untilDay){
  const {from,to,days}=monthBounds(month);
  const inMonth=(rows||[]).filter(r=>inRange(r.sold_on,from,to));
  if(!inMonth.length)return null;
  const daily=[];
  for(let d=1;d<=days;d++){
    const date=`${month}-${pad(d)}`;
    const r=inMonth.find(x=>x.sold_on===date);
    daily.push({date,liters:r?n(r.retail_l)+n(r.flota_l)+n(r.kerosene_l):null});
  }
  const sum=list=>list.reduce((t,r)=>({retail:t.retail+n(r.retail_l),flota:t.flota+n(r.flota_l),kerosene:t.kerosene+n(r.kerosene_l)}),{retail:0,flota:0,kerosene:0});
  // Mes en curso: se compara con los mismos días del mes anterior.
  const lastDay=Number(inMonth.map(r=>r.sold_on).sort().pop().slice(8));
  const partial=Boolean(untilDay)&&lastDay<days;
  const prevList=(prevRows||[]).filter(r=>!partial||Number(String(r.sold_on).slice(8))<=lastDay);
  const totals=sum(inMonth),prev=sum(prevList);
  const total=totals.retail+totals.flota+totals.kerosene,prevTotal=prev.retail+prev.flota+prev.kerosene;
  const best=daily.filter(d=>d.liters!==null).sort((a,b)=>b.liters-a.liters)[0]||null;
  return {totals,total,prevTotal,change:change(total,prevTotal),daily,best,loadedDays:inMonth.length,partial,lastDay};
}

// Litros del mes por producto desde lo que guardó Comisiones al importar
// (settings.fuelProductLiters: {fecha:{general:{producto:L},flota:{…}}}).
function products(productLiters,month){
  const prev=previousMonth(month),out={};
  Object.entries(productLiters||{}).forEach(([date,kinds])=>{
    const key=date.slice(0,7);
    if(key!==month&&key!==prev)return;
    ['general','flota'].forEach(kind=>Object.entries(kinds?.[kind]||{}).forEach(([name,liters])=>{
      out[name]=out[name]||{name,liters:0,prev:0};
      out[name][key===month?'liters':'prev']+=n(liters);
    }));
  });
  return Object.values(out).filter(p=>p.liters>0||p.prev>0).sort((a,b)=>b.liters-a.liters);
}

// Una fila por estanque (con los litros de su producto si el informe los
// trae) y otra por producto sin estanque; sin nada de eso, los totales de
// fuel_sales.
function fuelTable({tanks:tankRows,products:prods,fuel:f,tankSettings}){
  const rows=[],used=new Set();
  const byName=Object.fromEntries((prods||[]).map(p=>[p.name,p]));
  (tankRows||[]).forEach(t=>{
    const product=(tankSettings||[]).find(x=>x.id===t.id)?.product||'';
    const p=product&&!used.has(product)?byName[product]:null;
    if(p)used.add(product);
    const liters=p?p.liters:(t.readings?t.sold:null);
    rows.push({name:t.name,color:t.color,liters,prev:p?p.prev:null,receptions:t.receptions,received:t.received,diff:t.readings?t.diff:null,pct:t.pct,outDays:t.outDays});
  });
  (prods||[]).filter(p=>!used.has(p.name)).forEach(p=>rows.push({name:p.name,liters:p.liters,prev:p.prev,receptions:null,received:null,diff:null,pct:null}));
  if(!rows.length&&f){
    const prevBy={retail:null,flota:null,kerosene:null};
    [['retail','Venta pública'],['flota','Flota'],['kerosene','Kerosene']].forEach(([k,name])=>{if(f.totals[k])rows.push({name,liters:f.totals[k],prev:prevBy[k],receptions:null,received:null,diff:null,pct:null})});
  }
  rows.forEach(r=>{r.change=r.liters!==null&&r.prev?change(r.liters,r.prev):null});
  const sum=key=>rows.reduce((s,r)=>s+n(r[key]),0);
  const measured=rows.filter(r=>r.diff!==null);
  const soldMeasured=(tankRows||[]).filter(t=>t.readings).reduce((s,t)=>s+n(t.sold),0);
  const total={liters:f?f.total:sum('liters'),change:f?f.change:null,receptions:sum('receptions'),received:sum('received'),
    diff:measured.length?sum('diff'):null,pct:measured.length&&soldMeasured>0?sum('diff')/soldMeasured*100:null};
  return {rows,total};
}

function highlights(model){
  const list=[];
  const m=model.maintenance,t=model.tanks,p=model.personnel,c=model.cash,f=model.fuel;
  if(m?.overdue.length)list.push({tone:'bad',title:m.overdue.length===1?`${m.overdue[0].name}: vencida desde el ${m.overdue[0].due.split('-').reverse().join('-')}.`:`${m.overdue.length} mantenciones vencidas.`,text:m.overdue.length===1?(m.overdue[0].provider?`Proveedor: ${m.overdue[0].provider}.`:''):m.overdue.slice(0,3).map(x=>x.name).join(', ')+'.'});
  const badTanks=(t||[]).filter(x=>x.outDays>0).sort((a,b)=>Math.abs(n(b.pct))-Math.abs(n(a.pct)));
  if(badTanks.length)list.push({tone:'warn',title:`${badTanks[0].name} no cuadró ${badTanks[0].outDays} día${badTanks[0].outDays===1?'':'s'}`,text:`(${Math.round(badTanks[0].diff).toLocaleString('es-CL')} L en el mes, ${n(badTanks[0].pct).toLocaleString('es-CL',{maximumFractionDigits:2})} % de lo vendido).${badTanks.length>1?` También: ${badTanks.slice(1).map(x=>x.name).join(', ')}.`:''}`});
  else if((t||[]).some(x=>x.readings))list.push({tone:'ok',title:'Todos los estanques cuadraron',text:'dentro de la tolerancia.'});
  if(c?.shortages)list.push({tone:'warn',title:`Faltantes de caja: $${Math.round(c.shortageAmount).toLocaleString('es-CL')}`,text:`en ${c.shortages} caso${c.shortages===1?'':'s'}.`});
  if(p?.attendance!==null&&p?.attendance!==undefined)list.push({tone:p.attendance>=0.95?'ok':'warn',title:`Asistencia ${(p.attendance*100).toLocaleString('es-CL',{maximumFractionDigits:1})} %`,text:`${p.late} atraso${p.late===1?'':'s'}${p.additional?` · ${p.additional} jornada${p.additional===1?'':'s'} adicional${p.additional===1?'':'es'} ($${Math.round(p.additionalAmount).toLocaleString('es-CL')})`:''}.`});
  if(f?.best)list.push({tone:'ok',title:`Día de más litros: ${f.best.date.split('-').reverse().slice(0,2).join('-')}`,text:`${Math.round(f.best.liters).toLocaleString('es-CL')} L.`});
  if(model.vacations?.tope)list.push({tone:'warn',title:`${model.vacations.tope} persona${model.vacations.tope===1?'':'s'} con dos períodos de vacaciones`,text:'deben salir antes de cumplir el tercero.'});
  return list.slice(0,5);
}

function build({state,month,today,fuelRows,prevFuelRows,commission,prevCommission,sales,prevSales,tankRows,tolerance,maintenanceStatus,vacations}){
  const s=state||{};
  const model={month,bounds:monthBounds(month),company:s.settings?.company||'',
    inProgress:Boolean(today)&&today>=monthBounds(month).from&&today<monthBounds(month).to,
    fuel:fuel(fuelRows,prevFuelRows,month,today&&today<monthBounds(month).to?Number(today.slice(8)):null),
    commission:commission===null||commission===undefined?null:{amount:commission,prev:prevCommission??null,change:change(commission,n(prevCommission))},
    sales:sales===null||sales===undefined?null:{amount:sales,prev:prevSales??null,change:change(sales,n(prevSales))},
    personnel:personnel(s,month,today),cash:cash(s,month,today),
    tanks:tanks(s,month,tankRows,tolerance),maintenance:maintenance(s,month,today,maintenanceStatus),
    vacations:vacations||null,notes:s.settings?.monthlyReportNotes?.[month]||''};
  model.products=products(s.settings?.fuelProductLiters,month);
  model.fuelTable=fuelTable({tanks:model.tanks,products:model.products,fuel:model.fuel,tankSettings:s.settings?.fuelTanks});
  model.highlights=highlights(model);
  return model;
}

const api={monthBounds,previousMonth,overlapDays,personnel,cash,tanks,maintenance,fuel,products,fuelTable,highlights,build};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.MonthlyReportCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
