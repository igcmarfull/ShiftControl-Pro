/* Producción del día en tienda: cálculo puro (sin DOM). Lo usan production.js, el portal y las pruebas (production-calc.test.js).
   state.production = {products:[{id, name, code (código del POS), unitCost, perDay (estimado a mano si no hay ventas)}],
                       factor (0.9: un poco menos de lo que se vende), logs:{'YYYY-MM-DD':{productId:{made:{tramo:n}, left, outAt}}}}
   Lo sugerido por tramo = venta promedio de ese producto los mismos días de la semana (sales_history, últimas 8 semanas)
   × la parte del día que cae en el tramo (ventas por hora del POS, state.salesHourly) × factor. */
(function(root){
'use strict';

const TRAMOS=[{key:'06',label:'06–10',start:6,end:10},{key:'10',label:'10–14',start:10,end:14},{key:'14',label:'14–18',start:14,end:18},{key:'18',label:'18–22',start:18,end:22}];
const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const dow=iso=>new Date(`${iso}T12:00:00Z`).getUTCDay();
function addDays(iso,k){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+k);return d.toISOString().slice(0,10)}
const decode=text=>{const l=String(text||'').split(',').map(x=>Math.max(0,Number(x)||0));return Array.from({length:24},(_,h)=>l[h]||0)};

/* Parte del día de cada tramo según las ventas por hora de ese día de la semana. Sin datos: partes iguales. */
function shares(salesHourly,weekday){
  const tot=Array(24).fill(0);let days=0;
  Object.entries(salesHourly||{}).forEach(([date,text])=>{if(/^\d{4}-\d{2}-\d{2}$/.test(date)&&dow(date)===weekday){decode(text).forEach((c,h)=>{tot[h]+=c});days++}});
  const inT=TRAMOS.map(t=>tot.slice(t.start,t.end).reduce((a,b)=>a+b,0));
  const sum=inT.reduce((a,b)=>a+b,0);
  return {days,shares:sum>0?inT.map(x=>x/sum):TRAMOS.map(()=>1/TRAMOS.length)};
}
/* Venta promedio por día del producto los mismos días de la semana (solo días con ventas registradas en la tienda). */
function dailyAvg(rows,code,weekday,today,weeks=8){
  const from=addDays(today,-7*weeks);
  const days=new Set(),byDay=new Map();
  (rows||[]).forEach(r=>{
    const d=String(r.sold_on||'');if(d<from||d>=today||dow(d)!==weekday)return;
    days.add(d);
    if(String(r.pos_code)===String(code))byDay.set(d,(byDay.get(d)||0)+n(r.qty));
  });
  if(!days.size)return {avg:null,days:0};
  return {avg:[...byDay.values()].reduce((a,b)=>a+b,0)/days.size,days:days.size};
}
/* Plan de un día: por producto, lo sugerido en cada tramo. */
function plan(config,rows,salesHourly,date){
  const wd=dow(date),sh=shares(salesHourly,wd),factor=n(config?.factor)||0.9;
  let basedOn=0;
  const products=(config?.products||[]).filter(p=>p&&String(p.name||'').trim()).map(p=>{
    const a=p.code?dailyAvg(rows,p.code,wd,date):{avg:null,days:0};
    basedOn=Math.max(basedOn,a.days);
    const perDay=a.avg!==null?a.avg:n(p.perDay)||0;
    const tramos=sh.shares.map(s=>Math.round(perDay*s*factor));
    return {id:p.id,name:p.name,unitCost:n(p.unitCost),perDay:Math.round(perDay),fromSales:a.avg!==null,tramos};
  });
  return {date,weekday:wd,basedOn,hourlyDays:sh.days,shares:sh.shares,products};
}
/* Plan de los 7 días de la semana (para el portal: cada día toma el suyo). */
function weekPlan(config,rows,salesHourly,today){
  const out={};
  for(let i=0;i<7;i++){const d=addDays(today,i);const p=plan(config,rows,salesHourly,d);out[p.weekday]=p.products.map(x=>({id:x.id,name:x.name,tramos:x.tramos}))}
  return out;
}
/* Tramo en curso o el próximo a preparar según la hora. */
function currentTramo(hour){const t=TRAMOS.find(x=>hour<x.end);return t||null}

/* Indicadores: lo que sobró (% de lo preparado) la última semana y el mes anterior, cuántas veces se agotó antes de
   tiempo y la merma en plata del mes. */
function stats(config,today){
  const logs=config?.logs||{},cost=new Map((config?.products||[]).map(p=>[p.id,n(p.unitCost)]));
  const names=new Map((config?.products||[]).map(p=>[p.id,p.name]));
  const range=(from,to)=>{let made=0,left=0;Object.entries(logs).forEach(([d,day])=>{if(d<from||d>to)return;Object.values(day||{}).forEach(x=>{made+=Object.values(x?.made||{}).reduce((a,b)=>a+n(b),0);left+=n(x?.left)})});return made?left/made*100:null};
  const week=range(addDays(today,-7),addDays(today,-1));
  const prev=range(addDays(today,-35),addDays(today,-28));
  const outs=[];
  Object.entries(logs).forEach(([d,day])=>{if(d<addDays(today,-7)||d>today)return;Object.entries(day||{}).forEach(([id,x])=>{if(x?.outAt)outs.push({date:d,id,name:names.get(id)||'Producto',at:x.outAt})})});
  const ym=today.slice(0,7);
  let merma=0;
  Object.entries(logs).forEach(([d,day])=>{if(d.slice(0,7)!==ym)return;Object.entries(day||{}).forEach(([id,x])=>{merma+=n(x?.left)*(cost.get(id)||0)})});
  return {week,prev,outs,merma};
}
/* Resumen de ayer (u otro día): qué sobró y qué se agotó. */
function dayNote(config,date){
  const day=config?.logs?.[date]||{},names=new Map((config?.products||[]).map(p=>[p.id,p.name]));
  const left=Object.entries(day).filter(([,x])=>n(x?.left)>0).map(([id,x])=>`${n(x.left)} ${String(names.get(id)||'').toLowerCase()}`);
  const out=Object.entries(day).filter(([,x])=>x?.outAt).map(([id,x])=>`se agotó ${String(names.get(id)||'').toLowerCase()} a las ${x.outAt}`);
  return [left.length?`Sobraron ${left.join(', ')}`:'',out.join(' · ')].filter(Boolean).join(' · ');
}

const api={TRAMOS,shares,dailyAvg,plan,weekPlan,currentTramo,stats,dayNote,addDays,dow};
if(typeof module==='object'&&module.exports)module.exports=api;
root.ProductionCalc=api;
})(typeof window!=='undefined'?window:globalThis);
