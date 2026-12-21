/* Comunicados con lectura confirmada: cálculo puro (sin DOM). Lo usan notices.js y las pruebas (notices-calc.test.js).
   state.notices = [{id, title, body, to:'todas'|'Isla'|'Tienda', ack (pedir «Entendido»), push, createdAt, by, readBy:{employeeId: fecha}}]
   readBy se llena con las confirmaciones del portal (portal_acks) y también se puede marcar a mano. */
(function(root){
'use strict';

const TO={todas:'Todas',Isla:'Isla',Tienda:'Tienda'};
const areaOf=e=>/tienda/i.test(String(e?.area||''))?'Tienda':'Isla';
const absentOn=(state,empId,date)=>(state?.absences||[]).some(a=>a&&String(a.employeeId)===String(empId)&&String(a.start||a.from||'')<=date&&String(a.end||a.to||a.start||a.from||'')>=date);

/* Personas a las que va un comunicado (activas, del área elegida). */
function audience(state,to){
  return (state?.employees||[]).filter(e=>e&&e.active!==false&&(to==='todas'||!to||areaOf(e)===to)).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
}
/* Quién lo leyó y a quién le falta (con su motivo si está con licencia o vacaciones). */
function readers(state,notice,today){
  const read=notice?.readBy||{};
  const people=audience(state,notice?.to);
  const done=people.filter(e=>read[e.id]);
  const left=people.filter(e=>!read[e.id]).map(e=>({emp:e,away:absentOn(state,e.id,today)}));
  return {total:people.length,read:done.length,done,left,pct:people.length?done.length/people.length:0};
}
function list(state,today){
  return (state?.notices||[]).filter(Boolean).slice().sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).map(n=>({notice:n,...readers(state,n,today)}));
}

const api={TO,audience,readers,list};
if(typeof module==='object'&&module.exports)module.exports=api;
root.NoticesCalc=api;
})(typeof window!=='undefined'?window:globalThis);
