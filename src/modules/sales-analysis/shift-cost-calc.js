/* ¿Cuánto cuesta cada turno? Sueldos de cada turno (personas de la planificación × costo de un turno) contra las
   ventas de ese turno (conteo por hora del POS en state.salesHourly y, si está, el monto en state.salesHourlyAmount).
   Funciones puras, sin DOM ni red. Usa hoursOf, heat y addDays de sales-hourly-calc.js. */
(function(root){
'use strict';

const IMM=553553;                 // ingreso mínimo mensual desde el 1-5-2026 (Ley 21.830)
const WEEK_HOURS=42;              // jornada ordinaria desde el 26-4-2026 (Ley 21.561)
const SHIFT_HOURS=7.5;            // horas pagadas de un turno (8 h con 30 min de colación)
const SHIFTS_PER_MONTH=WEEK_HOURS/SHIFT_HOURS*52/12; // ≈ 24,3 turnos al mes de una persona de jornada completa
const WEEKS_PER_MONTH=52/12;
const sum=list=>list.reduce((a,b)=>a+b,0);
const num=v=>Math.max(0,Number(v)||0);

/* Lo que cuesta una persona de jornada completa al mes: sueldo base + gratificación (25 %, con tope de 4,75 IMM al año)
   + aportes del empleador (seguro de cesantía, SIS, mutual, etc.) como porcentaje del imponible. */
function monthlyCost({base=IMM,aportes=6,imm=IMM}={}){
  const b=num(base);
  const grat=Math.min(b*0.25,4.75*num(imm)/12);
  const imponible=b+grat;
  const extra=imponible*num(aportes)/100;
  return {base:b,grat,aportes:extra,total:imponible+extra,shift:(imponible+extra)/SHIFTS_PER_MONTH};
}

/* Monto vendido por hora de cada día (pesos, redondeado). Mismo formato que countsFrom. */
function amountsFrom(transactions,today){
  const out={};
  (transactions||[]).forEach(t=>{
    if(!t||t.cancelled||!/^\d{4}-\d{2}-\d{2}$/.test(t.date||''))return;
    if(today&&t.date>=today)return;
    const hour=Math.floor((Number(t.minutes)||0)/60);
    if(hour<0||hour>23)return;
    const amount=Number(t.total)||0;
    if(amount<=0)return;
    (out[t.date]||(out[t.date]=Array(24).fill(0)))[hour]+=amount;
  });
  Object.keys(out).forEach(d=>{out[d]=out[d].map(n=>Math.round(n))});
  return out;
}

/* Costo y ventas de cada turno y día de la semana.
   H: SalesHourlyCalc. stored/amounts: state.salesHourly / state.salesHourlyAmount. schedule: [{code,letter,name,start,end,range}].
   cost: resultado de monthlyCost. area: 'ISLA', 'TIENDA' o '' (todas). */
function compute({H,state,stored,amounts,schedule,weeks=8,area='ISLA',cost}){
  if(!H)return null;
  const h=H.heat(stored||{},{weeks});
  if(!h)return null;
  const amountOf=date=>{const t=amounts&&amounts[date];return t?H.decode(t):null};
  const employees=new Map((state?.employees||[]).map(e=>[e.id,e]));
  const areaOf=e=>/tienda/i.test(String(e?.area||''))?'TIENDA':'ISLA';
  const people={};
  (state?.plans||[]).forEach(p=>{
    if(!p)return;
    const e=employees.get(p.employeeId);
    if(!e||(area&&areaOf(e)!==area))return;
    const key=`${p.date}|${String(p.code||'').toUpperCase()}`;
    people[key]=(people[key]||0)+1;
  });
  const perShift=cost?.shift||0;
  const samples=[];
  const rows=(schedule||[]).map(shift=>{
    const hours=H.hoursOf(shift);
    const list=[];
    h.dates.forEach(date=>{
      const n=people[`${date}|${shift.code}`]||0;
      if(!n)return;
      let sales=0,amount=0,hasAmount=true,ok=true;
      hours.forEach(({hour,next})=>{
        const day=next?H.addDays(date,1):date;
        const counts=h.byDate[day];
        if(!counts){ok=false;return}
        sales+=counts[hour];
        const a=amountOf(day);
        if(a)amount+=a[hour];else hasAmount=false;
      });
      if(!ok)return;
      const s={code:shift.code,date,dow:H.dowOf(date),people:n,cost:n*perShift,sales,amount:hasAmount?amount:null};
      list.push(s);samples.push(s);
    });
    const byDow=Array.from({length:7},(_,dow)=>cell(list.filter(x=>x.dow===dow),dow));
    return {...shift,byDow,all:cell(list,null)};
  });
  const total=cell(samples,null);
  const cells=[];
  rows.forEach(r=>r.byDow.forEach(c=>{if(c.n)cells.push({shift:r,...c})}));
  const ranked=cells.filter(c=>c.perSale!==null).sort((a,b)=>b.perSale-a.perSale);
  // Dónde sobra gente: turnos con 2 o más personas y el costo por venta más alto. Sacar 1 persona de ese turno ese día
  // de la semana ahorra un turno por semana (≈ 4,3 al mes).
  const save=ranked.filter(c=>c.people>=1.5).slice(0,3).map(c=>({...c,monthly:perShift*WEEKS_PER_MONTH,
    perSaleWith:c.sales?(c.cost-perShift)/c.sales:null}));
  const max=ranked.length?ranked[0].perSale:0;
  return {h,rows,total,ranked,save,max,perShift,cost,days:h.dates.length,
    withAmount:samples.some(s=>s.amount!==null)};
}

/* Promedios de un grupo de turnos. perSale: sueldo por cada venta. share: sueldos como % de lo vendido. */
function cell(list,dow){
  const n=list.length;
  if(!n)return {dow,n:0,people:null,cost:null,sales:null,amount:null,perSale:null,share:null,totalCost:0,totalSales:0};
  const withA=list.filter(x=>x.amount!==null);
  const totalCost=sum(list.map(x=>x.cost)),totalSales=sum(list.map(x=>x.sales));
  const amountCost=sum(withA.map(x=>x.cost)),totalAmount=sum(withA.map(x=>x.amount));
  return {dow,n,people:sum(list.map(x=>x.people))/n,cost:totalCost/n,sales:totalSales/n,
    amount:withA.length?totalAmount/withA.length:null,
    perSale:totalSales?totalCost/totalSales:null,
    share:totalAmount?amountCost/totalAmount*100:null,totalCost,totalSales,totalAmount};
}

const api={IMM,WEEK_HOURS,SHIFT_HOURS,SHIFTS_PER_MONTH,WEEKS_PER_MONTH,monthlyCost,amountsFrom,compute};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.ShiftCostCalc=api;
})(typeof window!=='undefined'?window:globalThis);
