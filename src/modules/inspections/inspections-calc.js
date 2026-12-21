/* Fiscalizaciones y auditorías: visitas (SEC, auditoría del distribuidor, Dirección del Trabajo, cliente
   incógnito, SEREMI…) con sus observaciones, quién las corrige y para cuándo.
   state.inspections = [{id, entity, date, inspector, result:'ok'|'obs'|'multa', fine, score, summary, file,
     observations:[{id, text, owner, due, done, doneAt, doneBy, note, fix}]}]
   Funciones puras (se prueban con node: inspections-calc.test.js). */
(function(root){
'use strict';

const ENTITIES=['SEC','Auditoría del distribuidor','Dirección del Trabajo','Cliente incógnito','SEREMI de Salud','Municipalidad','SII','Bomberos','Otra'];
const RESULTS={ok:'Sin observaciones',obs:'Con observaciones',multa:'Multa o sanción'};
const SOON_DAYS=7;
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
function daysBetween(a,b){return Math.round((Date.parse(`${b}T12:00:00Z`)-Date.parse(`${a}T12:00:00Z`))/864e5)}

/* Estado de una observación: done, overdue (vencida), soon (vence en 7 días o menos), open, nodate. */
function obsStatus(o,today){
  if(o?.done)return {key:'done',days:null};
  if(!isIso(o?.due))return {key:'nodate',days:null};
  const days=daysBetween(today,o.due);
  return {key:days<0?'overdue':days<=SOON_DAYS?'soon':'open',days};
}
function dueText(st){
  if(st.key==='done')return 'Corregida';
  if(st.key==='nodate')return 'Sin plazo';
  if(st.days<0)return st.days===-1?'Venció ayer':`Venció hace ${-st.days} días`;
  if(st.days===0)return 'Vence hoy';
  if(st.days===1)return 'Vence mañana';
  return `Vence en ${st.days} días`;
}

/* Todas las observaciones abiertas, de la más urgente a la menos. */
function openItems(list,today){
  const out=[];
  (list||[]).forEach(v=>(v?.observations||[]).forEach(o=>{
    if(!o||o.done)return;
    out.push({visit:v,obs:o,st:obsStatus(o,today)});
  }));
  const rank={overdue:0,soon:1,open:2,nodate:3};
  return out.sort((a,b)=>rank[a.st.key]-rank[b.st.key]||String(a.obs.due||'9999').localeCompare(String(b.obs.due||'9999'))||String(b.visit.date).localeCompare(String(a.visit.date)));
}

function summary(list,today){
  const visits=(list||[]).filter(v=>v&&isIso(v.date)).slice().sort((a,b)=>b.date.localeCompare(a.date)||String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
  const items=openItems(visits,today);
  const year=today.slice(0,4);
  const audits=visits.filter(v=>v.entity==='Auditoría del distribuidor'&&v.score!==null&&v.score!==undefined&&v.score!==''&&Number.isFinite(Number(v.score)));
  const fines=visits.filter(v=>v.date.slice(0,4)===year&&Number(v.fine)>0).reduce((s,v)=>s+Number(v.fine),0);
  return {visits,items,open:items.length,overdue:items.filter(x=>x.st.key==='overdue').length,soon:items.filter(x=>x.st.key==='soon').length,
    year:visits.filter(v=>v.date.slice(0,4)===year).length,fines,
    lastScore:audits[0]?{score:Number(audits[0].score),date:audits[0].date,prev:audits[1]?Number(audits[1].score):null}:null};
}

/* Cuántas observaciones de una visita siguen abiertas. */
function visitOpen(v){return (v?.observations||[]).filter(o=>o&&!o.done).length}

/* Limpia una visita que viene del formulario. Devuelve {visit} o {error}. */
function clean(input,{id,now,by}={}){
  const v=input||{};
  if(!ENTITIES.includes(v.entity))return {error:'Elige quién vino.'};
  if(!isIso(v.date))return {error:'Escribe la fecha de la visita.'};
  if(!RESULTS[v.result])return {error:'Elige el resultado.'};
  const fine=v.result==='multa'?Math.max(0,Math.round(Number(String(v.fine||'').replace(/[^\d]/g,''))||0)):0;
  const scoreRaw=String(v.score??'').replace(',','.').trim();
  const score=scoreRaw===''?null:Number(scoreRaw);
  if(score!==null&&!Number.isFinite(score))return {error:'La nota o puntaje debe ser un número.'};
  const observations=(v.observations||[]).map(o=>({...o,text:String(o?.text||'').trim().slice(0,240),owner:String(o?.owner||'').trim().slice(0,80),due:isIso(o?.due)?o.due:''}))
    .filter(o=>o.text);
  if(v.result!=='ok'&&!observations.length&&v.result==='obs')return {error:'Agrega al menos una observación (o marca «Sin observaciones»).'};
  return {visit:{id:v.id||id,entity:v.entity,date:v.date,inspector:String(v.inspector||'').trim().slice(0,80),result:v.result,fine,score,
    summary:String(v.summary||'').trim().slice(0,600),file:v.file||null,
    observations:observations.map((o,i)=>({id:o.id||`${id||v.id}-o${i+1}-${Math.random().toString(36).slice(2,6)}`,text:o.text,owner:o.owner,due:o.due,
      done:Boolean(o.done),doneAt:o.doneAt||null,doneBy:o.doneBy||null,note:o.note||'',fix:o.fix||null})),
    createdAt:v.createdAt||now||null,createdBy:v.createdBy||by||null,updatedAt:now||null}};
}

const api={ENTITIES,RESULTS,SOON_DAYS,isIso,daysBetween,obsStatus,dueText,openItems,summary,visitOpen,clean};
if(typeof module==='object'&&module.exports)module.exports=api;
root.InspectionsCalc=api;
})(typeof window!=='undefined'?window:globalThis);
