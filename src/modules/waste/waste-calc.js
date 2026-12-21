/* Residuos y derrames: cálculo puro (sin DOM). Lo usan waste.js y las pruebas (waste-calc.test.js).
   state.wasteStreams = [{id, name, unit, capacity}] (si no hay, se usan los de STREAMS).
   state.wasteLevels  = [{id, streamId, date, level}]   cuánto hay acumulado (se anota al mirar el tambor o el contenedor).
   state.wasteRemovals= [{id, date, company, guide, kg, detail, streams:[ids], file}]  al retirar, el nivel vuelve a 0.
   state.spills       = [{id, date, time, place, liters, action, by, byName, photos, source, reportId}] */
(function(root){
'use strict';

const STREAMS=[
  {id:'aceite',name:'Aceite usado',unit:'L',capacity:200},
  {id:'panos',name:'Paños y arena',unit:'sacos',capacity:6},
  {id:'filtros',name:'Filtros usados',unit:'u.',capacity:8},
  {id:'envases',name:'Envases de lubricante',unit:'u.',capacity:40}
];
const ALERT=0.8;
const BIG_SPILL=20;
const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const daysBetween=(a,b)=>Math.round((Date.parse(`${b}T12:00:00Z`)-Date.parse(`${a}T12:00:00Z`))/864e5);

const streams=state=>Array.isArray(state?.wasteStreams)&&state.wasteStreams.length?state.wasteStreams:STREAMS;

/* Nivel actual de un residuo: la última medición después del último retiro que lo incluyó. */
function level(state,stream){
  const removals=(state?.wasteRemovals||[]).filter(r=>r&&(!Array.isArray(r.streams)||!r.streams.length||r.streams.includes(stream.id)));
  const lastRemoval=removals.map(r=>r.date).sort().slice(-1)[0]||'';
  const levels=(state?.wasteLevels||[]).filter(l=>l&&l.streamId===stream.id&&String(l.date)>=lastRemoval).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const last=levels[levels.length-1]||null;
  const value=last?n(last.level):0;
  const cap=n(stream.capacity)||1;
  // Ritmo: entre la primera y la última medición desde el retiro.
  let perDay=null,fullIn=null;
  const first=levels[0];
  if(first&&last&&last.date>first.date&&n(last.level)>n(first.level)){
    perDay=(n(last.level)-n(first.level))/daysBetween(first.date,last.date);
  }else if(last&&lastRemoval&&last.date>lastRemoval&&value>0){
    perDay=value/daysBetween(lastRemoval,last.date);
  }
  if(perDay&&perDay>0)fullIn=Math.max(0,Math.ceil((cap-value)/perDay));
  return {...stream,value,pct:Math.min(1.5,value/cap),date:last?.date||'',perDay,fullIn,alert:value/cap>=ALERT};
}
function summary(state,today){
  const year=String(today).slice(0,4);
  const all=streams(state).map(s=>level(state,s));
  const spills=(state?.spills||[]).filter(Boolean).slice().sort((a,b)=>`${b.date} ${b.time||''}`.localeCompare(`${a.date} ${a.time||''}`));
  const yearSpills=spills.filter(s=>String(s.date).startsWith(year));
  const removals=(state?.wasteRemovals||[]).filter(Boolean).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  return {streams:all,spills,yearSpills:yearSpills.length,yearLiters:yearSpills.reduce((a,s)=>a+n(s.liters),0),
    big:yearSpills.filter(s=>n(s.liters)>BIG_SPILL).length,removals,last:removals[0]||null,alerts:all.filter(s=>s.alert)};
}
/* Pendientes automáticos: lo que pasó del 80 %. */
function todoItems(state,today){
  return summary(state,today).alerts.map(s=>({key:`waste:${s.id}:${s.date}`,text:`Pedir retiro de ${s.name.toLowerCase()}`,
    detail:`desde Residuos · está al ${Math.round(s.pct*100)} %`,date:today,view:'residuos',tag:'Residuos'}));
}

const api={STREAMS,ALERT,BIG_SPILL,streams,level,summary,todoItems};
if(typeof module==='object'&&module.exports)module.exports=api;
root.WasteCalc=api;
})(typeof window!=='undefined'?window:globalThis);
