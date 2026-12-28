/* Temperaturas de refrigeradores y congeladores de la tienda (registro de la mañana y de la tarde, para la
   autoridad sanitaria). Funciones puras, sin DOM ni red (se prueban con node: fridges-calc.test.js).
   Guarda en state.fridgeTemps: {fridges:[{id,name,kind:'frio'|'congelado',min,max}], area:'TIENDA'|'TODAS',
   logs:{'YYYY-MM-DD':{am:{at,by,readings:{<id>:temp},note}, pm:{…}}}}. */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const SLOTS=[{key:'am',label:'Mañana',until:12},{key:'pm',label:'Tarde',until:20}];
const RANGES={frio:{min:0,max:5,label:'Refrigerado'},congelado:{min:-25,max:-18,label:'Congelado'}};

function parseTemp(v){
  const s=String(v??'').trim().replace(',','.').replace(/\s*°?\s*c?$/i,'');
  if(!/^-?\d{1,2}(\.\d)?$/.test(s))return NaN;
  return Number(s);
}
const range=f=>{
  const d=RANGES[f&&f.kind]||RANGES.frio;
  const min=Number.isFinite(Number(f&&f.min))&&f.min!==''&&f.min!==null?Number(f.min):d.min;
  const max=Number.isFinite(Number(f&&f.max))&&f.max!==''&&f.max!==null?Number(f.max):d.max;
  return {min:Math.min(min,max),max:Math.max(min,max)};
};
// 'ok' dentro del rango, 'alto' sobre el máximo, 'bajo' bajo el mínimo, '' sin dato.
function status(fridge,temp){
  const t=typeof temp==='number'?temp:parseTemp(temp);
  if(!Number.isFinite(t))return '';
  const r=range(fridge);
  return t>r.max?'alto':t<r.min?'bajo':'ok';
}
const ymOf=iso=>String(iso).slice(0,7);
function daysOfMonth(ym){
  const [y,m]=ym.split('-').map(Number);
  const n=new Date(y,m,0).getDate();
  return Array.from({length:n},(_,i)=>`${ym}-${pad(i+1)}`);
}

/* Qué registro toca ahora y cuáles faltan hoy. hour: hora local (0-23). */
function todayState(cfg,today,hour){
  const log=(cfg&&cfg.logs&&cfg.logs[today])||{};
  const slots=SLOTS.map(s=>{
    const e=log[s.key];
    const done=Boolean(e&&e.readings&&Object.keys(e.readings).length);
    return {key:s.key,label:s.label,until:s.until,done,late:!done&&hour>=s.until,at:e&&e.at||'',by:e&&e.by||''};
  });
  const current=slots.find(s=>!s.done&&(s.key==='am'?true:hour>=12))||null;
  return {slots,current};
}

/* Planilla del mes: una fila por día con cada equipo en la mañana y en la tarde, y el resumen.
   upTo: hasta qué día contar como «debía estar» (hoy). */
function month(cfg,ym,upTo){
  const fridges=(cfg&&cfg.fridges)||[];
  const logs=(cfg&&cfg.logs)||{};
  const days=daysOfMonth(ym);
  let expected=0,done=0,out=0;
  const outs=[];
  const rows=days.map(date=>{
    const log=logs[date]||{};
    const cells=SLOTS.map(s=>{
      const e=log[s.key]||null;
      const temps=fridges.map(f=>{
        const v=e&&e.readings?e.readings[f.id]:undefined;
        const t=v===undefined||v===null||v===''?NaN:parseTemp(v);
        const st=Number.isFinite(t)?status(f,t):'';
        if(st&&st!=='ok'){out++;outs.push({date,slot:s.key,fridge:f.name,temp:t,status:st})}
        return {id:f.id,temp:Number.isFinite(t)?t:null,status:st};
      });
      const has=temps.some(t=>t.temp!==null);
      if(date<=upTo&&fridges.length){expected++;if(has)done++}
      return {slot:s.key,at:e&&e.at||'',by:e&&e.by||'',note:e&&e.note||'',has,temps};
    });
    return {date,cells,future:date>upTo};
  });
  return {rows,expected,done,missing:expected-done,out,outs,pct:expected?Math.round(done/expected*100):null};
}

/* Guarda un registro (del portal o a mano) en la jornada y el turno. readings: {<id>: temp}. */
function record(cfg,{date,slot,readings,by,at,note}){
  if(!SLOTS.some(s=>s.key===slot))return false;
  cfg.logs=cfg.logs||{};
  const day=cfg.logs[date]=cfg.logs[date]||{};
  const prev=day[slot]||{};
  const clean={};
  Object.entries(readings||{}).forEach(([id,v])=>{const t=parseTemp(v);if(Number.isFinite(t))clean[id]=t});
  if(!Object.keys(clean).length)return false;
  day[slot]={...prev,readings:{...(prev.readings||{}),...clean},by:by||prev.by||'',at:at||prev.at||'',note:note!==undefined?note:prev.note||''};
  return true;
}

/* Lo que se publica al portal: equipos con su rango. */
function portalData(cfg){
  return {fridges:((cfg&&cfg.fridges)||[]).map(f=>{const r=range(f);return {id:f.id,name:f.name,kind:f.kind==='congelado'?'congelado':'frio',min:r.min,max:r.max}}),
    slots:SLOTS.map(s=>({key:s.key,label:s.label,until:s.until}))};
}

const api={SLOTS,RANGES,parseTemp,range,status,ymOf,daysOfMonth,todayState,month,record,portalData};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.FridgesCalc=api;
})(typeof window!=='undefined'?window:globalThis);
