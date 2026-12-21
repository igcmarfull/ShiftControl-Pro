/* Inducción y capacitaciones: cálculo puro (sin DOM). Lo usan training.js, Vencimientos (ExpiriesCalc), la ficha 360
   y las pruebas (training-calc.test.js).
   state.trainingCourses = [{id, name, months (cada cuánto se renueva; 0 = no vence), area:'ambas'|'isla'|'tienda'}]
   state.trainingRecords = [{id, employeeId, courseId, date, by (quién la dictó), file}]
   state.inductions      = [{id, employeeId, start, buddyId, role:'tienda'|'isla', tasks:[{id, phase:'d1'|'w1'|'m1', text, done, doneAt, sign}],
                             signedAt, closedAt}]
   state.inductionTemplates = {tienda:[{phase,text}], isla:[{phase,text}]} (si no hay, se usan las de TEMPLATES). */
(function(root){
'use strict';

const COURSES=[
  {id:'extintores',name:'Uso de extintores',months:12,area:'ambas'},
  {id:'auxilios',name:'Primeros auxilios',months:24,area:'ambas'},
  {id:'combustible',name:'Manejo de combustible',months:24,area:'isla'}
];
const PHASES=[['d1','Día 1'],['w1','Semana 1'],['m1','Mes 1']];
const COMMON_D1=['Recorrido y plano de emergencia','Uniforme y elementos de seguridad firmado en el portal','Reglamento interno leído y firmado'];
const TEMPLATES={
  tienda:[...COMMON_D1.map(text=>({phase:'d1',text})),{phase:'d1',text:'Abrir y cerrar caja con apoyo'},
    ...['Protocolo de atención','Cobro con tarjeta y vuelto','Recepción de proveedores','Rondas y reposición','Café y vitrina caliente','Cierre de caja sola'].map(text=>({phase:'w1',text})),
    ...['Uso de extintor (práctica)','Qué hacer en un asalto','Conteo e inventario','Conversación con la jefa: cómo le ha ido'].map(text=>({phase:'m1',text})),{phase:'m1',text:'Firma de término de inducción',sign:true}],
  isla:[...COMMON_D1.map(text=>({phase:'d1',text})),{phase:'d1',text:'Despacho acompañada en la isla'},
    ...['Protocolo de atención','Cobro y cuadratura del turno','Qué hacer ante un derrame','Varillaje y descarga del camión','Rondas de baños y patio','Turno sola con supervisión'].map(text=>({phase:'w1',text})),
    ...['Uso de extintor (práctica)','Qué hacer en un asalto','Corte de emergencia de surtidores','Conversación con la jefa: cómo le ha ido'].map(text=>({phase:'m1',text})),{phase:'m1',text:'Firma de término de inducción',sign:true}]
};
const SOON=60;
const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const daysBetween=(a,b)=>Math.round((Date.parse(`${b}T12:00:00Z`)-Date.parse(`${a}T12:00:00Z`))/864e5);
function addMonths(iso,k){const [y,m,d]=iso.split('-').map(Number);const t=new Date(Date.UTC(y,m-1+k,1));const last=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,0)).getUTCDate();t.setUTCDate(Math.min(d,last));return t.toISOString().slice(0,10)}
const areaKey=e=>/tienda/i.test(String(e?.area||''))?'tienda':'isla';
const courses=state=>Array.isArray(state?.trainingCourses)&&state.trainingCourses.length?state.trainingCourses:COURSES;
const applies=(c,emp)=>!c.area||c.area==='ambas'||c.area===areaKey(emp);
const activeEmps=state=>(state?.employees||[]).filter(e=>e&&e.active!==false);
const openInduction=(state,empId)=>(state?.inductions||[]).find(i=>i&&String(i.employeeId)===String(empId)&&!i.closedAt)||null;

/* Estado de una capacitación para una persona. */
function status(state,emp,course,today){
  if(!applies(course,emp))return {status:'na'};
  const last=(state?.trainingRecords||[]).filter(r=>r&&String(r.employeeId)===String(emp.id)&&r.courseId===course.id&&/^\d{4}-\d{2}-\d{2}$/.test(r.date||''))
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)))[0];
  if(!last)return {status:openInduction(state,emp.id)?'induction':'missing'};
  if(!n(course.months))return {status:'ok',date:last.date,record:last};
  const expires=addMonths(last.date,n(course.months)),days=daysBetween(today,expires);
  return {status:days<0?'expired':days<=SOON?'soon':'ok',date:last.date,expires,days,record:last};
}
function matrix(state,today){
  const cs=courses(state);
  const rows=activeEmps(state).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es')).map(e=>({emp:e,cells:cs.map(c=>({course:c,...status(state,e,c,today)}))}));
  const all=rows.flatMap(r=>r.cells);
  const upToDate=rows.filter(r=>r.cells.every(c=>c.status==='ok'||c.status==='na'||c.status==='soon')).length;
  return {courses:cs,rows,expired:all.filter(c=>c.status==='expired'),soon:all.filter(c=>c.status==='soon'),upToDate,total:rows.length};
}
/* Para Vencimientos y La semana: capacitaciones que vencen en `horizon` días o ya vencieron. */
function expiring(state,today,horizon=90){
  const out=[];
  activeEmps(state).forEach(e=>courses(state).forEach(c=>{
    const s=status(state,e,c,today);
    if(!s.expires||s.days>horizon)return;
    out.push({key:`cap:${e.id}:${c.id}`,employeeId:e.id,name:e.name||'Trabajador',title:c.name,date:s.expires,days:s.days});
  }));
  return out;
}
/* Plan de inducción a partir de la plantilla del cargo. */
function template(state,role){
  const t=state?.inductionTemplates?.[role];
  return Array.isArray(t)&&t.length?t:TEMPLATES[role]||TEMPLATES.tienda;
}
function newTasks(state,role,idFn){return template(state,role).map((t,i)=>({id:idFn?idFn(i):`t${i+1}`,phase:t.phase,text:t.text,sign:Boolean(t.sign),done:false}))}
function progress(ind,today){
  const tasks=ind?.tasks||[];
  const phases=PHASES.map(([key,label])=>{const list=tasks.filter(t=>t.phase===key);return {key,label,tasks:list,done:list.filter(t=>t.done).length,total:list.length}});
  const done=tasks.filter(t=>t.done).length;
  const ready=tasks.filter(t=>!t.sign).every(t=>t.done);
  return {phases,done,total:tasks.length,ready,days:ind?.start&&today?daysBetween(ind.start,today):0};
}

const api={COURSES,PHASES,TEMPLATES,SOON,courses,applies,status,matrix,expiring,template,newTasks,progress,openInduction,addMonths};
if(typeof module==='object'&&module.exports)module.exports=api;
root.TrainingCalc=api;
})(typeof window!=='undefined'?window:globalThis);
