/* Mis pendientes: cálculo puro (sin DOM). Lo usan todos.js, La semana y las pruebas (todos-calc.test.js).
   state.todos = [{id, text, date:'YYYY-MM-DD'|'', createdAt, doneAt}]. Los pendientes automáticos (los que llegan de
   Recepción del camión, Residuos, Uniformes, Vencimientos y mermas…) no se guardan: se calculan cada vez y, al marcarlos
   hechos, se guarda su clave en state.todoDone = {clave: fecha} para no volver a mostrarlos. */
(function(root){
'use strict';

const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
function addDays(iso,n){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const daysBetween=(a,b)=>Math.round((Date.parse(`${b}T12:00:00Z`)-Date.parse(`${a}T12:00:00Z`))/864e5);
const GROUPS=[['overdue','Atrasados'],['today','Hoy'],['week','Esta semana'],['later','Más adelante']];

/* Pendientes abiertos (propios + automáticos no descartados), cada uno con su grupo. */
function open(state,auto,today){
  const st=state||{},done=st.todoDone&&typeof st.todoDone==='object'?st.todoDone:{};
  const own=(st.todos||[]).filter(t=>t&&!t.doneAt&&String(t.text||'').trim()).map(t=>({key:`own:${t.id}`,id:t.id,text:String(t.text).trim(),date:isIso(t.date)?t.date:'',detail:t.detail||'',view:'',tag:'',auto:false}));
  const autos=(auto||[]).filter(a=>a&&a.key&&!done[a.key]).map(a=>({key:a.key,id:'',text:a.text,date:isIso(a.date)?a.date:today,detail:a.detail||'',view:a.view||'',tag:a.tag||'',auto:true}));
  const end=addDays(today,6);
  return [...own,...autos].map(t=>{
    const g=!t.date?'later':t.date<today?'overdue':t.date===today?'today':t.date<=end?'week':'later';
    return {...t,group:g,late:t.date&&t.date<today?daysBetween(t.date,today):0};
  }).sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||Number(a.auto)-Number(b.auto)||a.text.localeCompare(b.text,'es'));
}
function groups(state,auto,today){
  const list=open(state,auto,today);
  return GROUPS.map(([key,label])=>({key,label,items:list.filter(t=>t.group===key)})).filter(g=>g.items.length);
}
/* Hechos hace poco (últimos 7 días), para mostrarlos tachados al final. */
function recentDone(state,today){
  const from=addDays(today,-7);
  return (state?.todos||[]).filter(t=>t&&t.doneAt&&String(t.doneAt).slice(0,10)>=from).sort((a,b)=>String(b.doneAt).localeCompare(String(a.doneAt)));
}
function counts(state,auto,today){
  const list=open(state,auto,today);
  return {total:list.length,overdue:list.filter(t=>t.group==='overdue').length,today:list.filter(t=>t.group==='today').length};
}
/* Texto del aviso de las 08:00 (también lo arma notify con la misma regla). */
function morningText(state,today){
  const list=open(state,[],today),hoy=list.filter(t=>t.group==='today'),late=list.filter(t=>t.group==='overdue');
  if(!hoy.length&&!late.length)return null;
  const title=hoy.length?`Hoy tienes ${hoy.length} pendiente${hoy.length===1?'':'s'}`:`Tienes ${late.length} pendiente${late.length===1?'':'s'} atrasado${late.length===1?'':'s'}`;
  const body=[hoy.slice(0,3).map(t=>t.text).join(' · '),hoy.length&&late.length?`Y ${late.length} atrasado${late.length===1?'':'s'}.`:''].filter(Boolean).join('. ');
  return {title,body:body||late.slice(0,3).map(t=>t.text).join(' · ')};
}

const api={GROUPS,open,groups,recentDone,counts,morningText,addDays};
if(typeof module==='object'&&module.exports)module.exports=api;
root.TodosCalc=api;
})(typeof window!=='undefined'?window:globalThis);
