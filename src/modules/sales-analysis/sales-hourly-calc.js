/* ¿Cuándo hay más pega? Ventas por día de la semana y hora, y cuántas personas hay en cada turno.
   Funciones puras, sin DOM ni red. Al subir el «Reporte de Transacciones Realizadas» se guarda en el estado de la app
   solo el número de ventas por hora de cada día (state.salesHourly = {'2026-12-01':'0,0,3,…'}): sin clientes, RUT ni montos.
   Se guarda como texto para que la combinación con otros navegadores trate cada día como un dato entero. */
(function(root){
'use strict';

const KEEP_DAYS=400;
const DOW=['dom','lun','mar','mié','jue','vie','sáb'];
const ORDER=[1,2,3,4,5,6,0]; // lunes primero
const pad=n=>String(n).padStart(2,'0');
const isoOf=date=>`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`;
function addDays(iso,days){const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+days);return isoOf(d)}
const dowOf=iso=>new Date(`${iso}T12:00:00`).getDay();
const sum=list=>list.reduce((a,b)=>a+b,0);

function decode(text){
  const list=String(text||'').split(',').map(n=>Math.max(0,Math.round(Number(n)||0)));
  return Array.from({length:24},(_,h)=>list[h]||0);
}
const encode=counts=>counts.map(n=>Math.max(0,Math.round(Number(n)||0))).join(',');

/* Conteo por hora de las ventas no anuladas. Los días desde `today` no se guardan: pueden estar a medias. */
function countsFrom(transactions,today){
  const out={};
  (transactions||[]).forEach(t=>{
    if(!t||t.cancelled||!/^\d{4}-\d{2}-\d{2}$/.test(t.date||''))return;
    if(today&&t.date>=today)return;
    const hour=Math.floor((Number(t.minutes)||0)/60);
    if(hour<0||hour>23)return;
    (out[t.date]||(out[t.date]=Array(24).fill(0)))[hour]++;
  });
  return out;
}

/* Junta lo nuevo con lo guardado. Si un día ya estaba, queda la versión con más ventas
   (un archivo que corta a media tarde no pisa uno con el día completo). Guarda solo los últimos 400 días. */
function merge(stored,fresh){
  const out={...(stored&&typeof stored==='object'?stored:{})};
  let added=0,updated=0;
  Object.entries(fresh||{}).forEach(([date,counts])=>{
    const total=sum(counts);
    if(!total)return;
    if(!(date in out)){out[date]=encode(counts);added++;return}
    if(total>sum(decode(out[date]))){out[date]=encode(counts);updated++}
  });
  Object.keys(out).sort().slice(0,-KEEP_DAYS).forEach(key=>delete out[key]);
  return {value:out,added,updated};
}

function datesOf(stored){return Object.keys(stored||{}).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort()}

/* Promedio por día de la semana y hora. weeks: cuántas semanas hacia atrás desde el último día con datos (0 = todo). */
function heat(stored,{weeks=8}={}){
  const all=datesOf(stored);
  if(!all.length)return null;
  const to=all[all.length-1];
  const from=weeks?addDays(to,-(weeks*7-1)):all[0];
  const dates=all.filter(d=>d>=from);
  const totals=Array.from({length:7},()=>Array(24).fill(0));
  const days=Array(7).fill(0);
  const byDate={};
  dates.forEach(date=>{
    const counts=decode(stored[date]);
    byDate[date]=counts;
    const dow=dowOf(date);
    days[dow]++;
    counts.forEach((n,h)=>{totals[dow][h]+=n});
  });
  const grid=totals.map((row,dow)=>row.map(n=>days[dow]?n/days[dow]:null));
  let max=0,peak=null;
  grid.forEach((row,dow)=>row.forEach((v,h)=>{if(v!==null&&v>max){max=v;peak={dow,hour:h,value:v}}}));
  // Hora más tranquila: tres horas seguidas con el menor promedio, mirando todos los días juntos.
  const hourAvg=Array.from({length:24},(_,h)=>{
    const vals=grid.map(row=>row[h]).filter(v=>v!==null);
    return vals.length?sum(vals)/vals.length:0;
  });
  let calm=null;
  for(let h=0;h<24;h++){
    const value=(hourAvg[h]+hourAvg[(h+1)%24]+hourAvg[(h+2)%24])/3;
    if(!calm||value<calm.value)calm={hour:h,value};
  }
  return {from:dates[0],to,dates,days,grid,max,peak,calm,hourAvg,byDate,
    sales:sum(dates.map(d=>sum(byDate[d]))),weeks:Math.max(1,Math.round(dates.length/7))};
}

/* Horas (0..23) que cubre un turno que parte en start y termina en end (minutos). Las que pasan la medianoche van al día siguiente. */
function hoursOf(shift){
  const out=[];
  const startH=Math.floor(shift.start/60),endH=Math.ceil(shift.end/60)%24;
  let h=startH,guard=0;
  do{out.push({hour:h,next:h<startH});h=(h+1)%24;guard++}while(h!==endH&&guard<24);
  return out;
}

/* Personas por turno según la planificación y ventas por hora por persona.
   schedule: [{code:'B',letter:'M',name:'Mañana',start,end}], minutos desde medianoche.
   area: 'ISLA', 'TIENDA' o '' (todas). */
function shifts(state,h,schedule,{area='ISLA'}={}){
  if(!h)return [];
  const employees=new Map((state?.employees||[]).map(e=>[e.id,e]));
  const areaOf=e=>/tienda/i.test(String(e?.area||''))?'TIENDA':'ISLA';
  const people={};
  (state?.plans||[]).forEach(p=>{
    if(!p||!h.byDate[p.date]&&!h.byDate[addDays(p.date,1)])return;
    const e=employees.get(p.employeeId);
    if(!e||(area&&areaOf(e)!==area))return;
    const code=String(p.code||'').toUpperCase();
    const key=`${p.date}|${code}`;
    people[key]=(people[key]||0)+1;
  });
  return (schedule||[]).map(shift=>{
    const hours=hoursOf(shift);
    const samples=[];
    h.dates.forEach(date=>{
      const n=people[`${date}|${shift.code}`]||0;
      if(!n)return;
      let sales=0,ok=true;
      hours.forEach(({hour,next})=>{
        const counts=h.byDate[next?addDays(date,1):date];
        if(!counts){ok=false;return}
        sales+=counts[hour];
      });
      if(!ok)return;
      samples.push({date,dow:dowOf(date),people:n,perPerson:sales/hours.length/n,perHour:sales/hours.length});
    });
    const avg=(list,key)=>list.length?sum(list.map(x=>x[key]))/list.length:null;
    const byDow=Array.from({length:7},(_,dow)=>{
      const list=samples.filter(x=>x.dow===dow);
      return {dow,people:avg(list,'people'),perPerson:avg(list,'perPerson'),n:list.length};
    });
    const weekend=samples.filter(x=>x.dow===0||x.dow===6);
    const weekday=samples.filter(x=>x.dow!==0&&x.dow!==6);
    return {...shift,hours:hours.map(x=>x.hour),samples:samples.length,people:avg(samples,'people'),
      perPerson:avg(samples,'perPerson'),weekday:avg(weekday,'perPerson'),weekend:avg(weekend,'perPerson'),byDow};
  });
}

/* El turno y día de la semana con más ventas por hora por persona. */
function busiest(list){
  let best=null;
  (list||[]).forEach(shift=>shift.byDow.forEach(d=>{
    if(d.perPerson!==null&&(!best||d.perPerson>best.perPerson))best={shift,dow:d.dow,perPerson:d.perPerson};
  }));
  return best;
}

const api={KEEP_DAYS,DOW,ORDER,decode,encode,countsFrom,merge,heat,hoursOf,shifts,busiest,addDays,dowOf};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.SalesHourlyCalc=api;
})(typeof window!=='undefined'?window:globalThis);
