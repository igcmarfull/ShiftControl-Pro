/* Banco de reemplazos: cálculos sin DOM ni red (ver relief-pool-calc.test.js).
   Disponibilidad del banco (relief_pool.days = {"1":["B","C"], … "7":[…]}, 1 = lunes), monto por área, seguimiento de
   cada turno publicado con los eventos de open_shift_events y los turnos que llevan rato sin que nadie los tome.
   Migración 20270129120000_banco_reemplazos.sql. */
(function(root){
'use strict';

const DAYS=[['1','Lun'],['2','Mar'],['3','Mié'],['4','Jue'],['5','Vie'],['6','Sáb'],['7','Dom']];
const CODES=['B','C','A'];
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const isoDow=iso=>{const w=new Date(`${iso}T12:00:00Z`).getUTCDay();return String(w===0?7:w)};
const areaKey=a=>String(a||'ISLA').toUpperCase()==='TIENDA'?'TIENDA':'ISLA';

// ¿Puede ese día y turno según lo que marcó?
function fits(days,date,code){
  if(!isIso(date))return false;
  return (days?.[isoDow(date)]||[]).map(c=>String(c).toUpperCase()).includes(String(code||'').toUpperCase());
}
// «Lun B·C · Sáb A»
function summary(days){
  return DAYS.filter(([k])=>(days?.[k]||[]).length).map(([k,s])=>`${s} ${CODES.filter(c=>days[k].includes(c)).join('·')}`).join(' · ');
}
function slots(days){return DAYS.reduce((t,[k])=>t+(days?.[k]||[]).length,0)}

// Monto por turno del área: settings.reliefAmount = {ISLA, TIENDA}; si no, el pago por defecto de la jornada adicional.
function defaultAmount(settings,area){
  const raw=settings?.reliefAmount?.[areaKey(area)],v=Number(raw);
  if(raw!==''&&raw!=null&&Number.isFinite(v)&&v>=0)return Math.round(v);
  const d=Number(settings?.defaultExtraPayment);
  return Number.isFinite(d)&&d>0?Math.round(d):30000;
}
function parseAmount(v){const s=String(v??'').replace(/[^\d]/g,'');return s?Math.min(9999999,Number(s)):null}

// Del banco, quiénes son del área del turno, están activas y pueden ese día y turno.
function poolFor(pool,employees,shift){
  const emps=new Map((employees||[]).filter(e=>e&&e.active!==false).map(e=>[String(e.id),e]));
  const area=areaKey(shift?.area);
  return (pool||[]).filter(r=>r&&r.active!==false&&emps.has(String(r.employee_id))
    &&areaKey(/tienda/i.test(String(emps.get(String(r.employee_id)).area||''))?'TIENDA':'ISLA')===area
    &&fits(r.days,shift?.date,shift?.code));
}

// Seguimiento de un turno: quién lo vio, no puede, tomó o se retiró, y en cuántos minutos se tomó.
function timeline(shift,events){
  const ev=(events||[]).filter(e=>e&&String(e.shift_id)===String(shift?.id));
  const by=k=>ev.filter(e=>e.kind===k).sort((a,b)=>String(a.at).localeCompare(String(b.at)));
  const seen=by('seen'),declined=by('declined'),taken=by('taken'),withdrawn=by('withdrawn');
  const t0=Date.parse(shift?.createdAt||''),t1=Date.parse(shift?.assignedAt||'');
  const minutes=shift?.status==='asignado'&&Number.isFinite(t0)&&Number.isFinite(t1)?Math.max(0,Math.round((t1-t0)/60000)):null;
  return {seen,declined,taken,withdrawn,minutes,any:ev.length>0};
}
function minutesText(m){
  if(m==null)return '';
  if(m<1)return 'al tiro';
  if(m<60)return `en ${m} min`;
  const h=Math.floor(m/60),r=m%60;
  if(h<24)return `en ${h} h${r?` ${r} min`:''}`;
  const d=Math.round(h/24);return `en ${d} día${d===1?'':'s'}`;
}

// Turnos abiertos desde hoy, publicados hace más de `hours` horas y sin que nadie los tome.
function stale(list,now,today,hours=2){
  const lim=(now instanceof Date?now.getTime():Number(now))-hours*3600000;
  return (list||[]).filter(o=>o&&(o.status||'abierto')==='abierto'&&String(o.date||'')>=today&&!(o.takers||[]).length
    &&Number.isFinite(Date.parse(o.createdAt||''))&&Date.parse(o.createdAt)<=lim);
}

// Turnos que se asignaron solos desde el portal y la app todavía no puso en la planificación.
const pendingAuto=list=>(list||[]).filter(o=>o&&o.status==='asignado'&&o.autoAssigned&&o.assignedTo&&!o.applied);

// Cuántos turnos publicados cubrió cada persona desde `from`.
function covered(list,from){
  const out={};
  (list||[]).forEach(o=>{if(o&&o.status==='asignado'&&o.assignedTo&&String(o.date||'')>=from)out[o.assignedTo]=(out[o.assignedTo]||0)+1});
  return out;
}

const api={DAYS,CODES,fits,summary,slots,defaultAmount,parseAmount,poolFor,timeline,minutesText,stale,pendingAuto,covered};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.ReliefPoolCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
