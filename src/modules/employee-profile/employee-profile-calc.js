/* Ficha 360 del trabajador: un año completo de una persona en una sola
   vista. Sin DOM, para probarlo con node (employee-profile-calc.test.js).
   Lee el estado tal como está (employees, plans, executions, absences,
   additional, cashShortages, evaluations, requests) y no escribe nada. */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
function addDays(iso,n){const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+n);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const WORK=['A','B','C'];
const PRESENT=['Presente','Atrasado'];
const absFrom=a=>a?.from||a?.start||'';
const absTo=a=>a?.to||a?.end||absFrom(a);

// Tipo de día para el mapa de asistencia.
// p presente · t atraso · a ausente · v vacaciones · l licencia · m permiso · d descanso · s sin registro · '' sin turno
function absenceKind(type){
  const t=String(type||'').toLowerCase();
  if(t==='v'||t.startsWith('vac'))return 'v';
  if(t==='l'||t.startsWith('lic'))return 'l';
  if(t==='p'||t.startsWith('perm'))return 'm';
  return 'a';
}
const EXEC_KIND={Presente:'p',Atrasado:'t',Ausente:'a',Licencia:'l',Vacaciones:'v',Permiso:'m'};
const PLAN_KIND={D:'d',L:'l',V:'v',P:'m',X:'a'};

function seniority(start,today){
  if(!isIso(start)||!isIso(today)||start>today)return null;
  const [y1,m1,d1]=start.split('-').map(Number),[y2,m2,d2]=today.split('-').map(Number);
  let months=(y2-y1)*12+(m2-m1)-(d2<d1?1:0);
  return {years:Math.floor(months/12),months:months%12};
}
function seniorityText(s){
  if(!s)return '';
  const y=s.years?`${s.years} año${s.years===1?'':'s'}`:'';
  const m=s.months?`${s.months} mes${s.months===1?'':'es'}`:'';
  return [y,m].filter(Boolean).join(' ')||'menos de un mes';
}

// Nota de una evaluación de 0 a 100: semáforo (verde 100, amarillo 60,
// rojo 20) o números de 1 a 5 (× 20).
function evalScore(evaluation){
  const vals=Object.values(evaluation?.scores||{}).map(v=>v==='green'?100:v==='yellow'?60:v==='red'?20:Number.isFinite(Number(v))&&v!==''&&v!==null?Number(v)*20:null).filter(v=>v!==null);
  return vals.length?Math.round(vals.reduce((a,b)=>a+b,0)/vals.length):null;
}

// Asistencia de una persona en [from,to]: presentes sobre presentes + ausencias
// injustificadas (licencias, vacaciones y permisos no cuentan en contra).
function attendance(execs,from,to){
  const list=execs.filter(x=>x.date>=from&&x.date<=to&&!x.generatedFromExecutionId&&!x.replacedEmployeeId);
  const present=list.filter(x=>PRESENT.includes(x.status)).length;
  const absent=list.filter(x=>x.status==='Ausente').length;
  return {present,absent,late:list.filter(x=>x.status==='Atrasado').length,pct:present+absent?present/(present+absent)*100:null};
}

function build(state,id,today,{vacation=null}={}){
  const e=(state?.employees||[]).find(x=>x.id===id);
  if(!e||!isIso(today))return null;
  const yearAgo=addDays(today,-364);
  const mine=list=>(list||[]).filter(x=>x&&x.employeeId===id);
  const plans=mine(state.plans),execs=mine(state.executions),absences=mine(state.absences);
  const additional=mine(state.additional),shortages=mine(state.cashShortages).filter(x=>x.status!=='Rechazado');
  const evaluations=mine(state.evaluations),requests=mine(state.requests);

  // Mapa: 53 semanas que terminan en la semana de hoy, de lunes a domingo.
  const dow=(new Date(`${today}T12:00:00`).getDay()+6)%7;
  const first=addDays(today,-dow-52*7);
  const planBy=new Map(plans.map(p=>[p.date,p]));
  const execBy=new Map();execs.filter(x=>!x.generatedFromExecutionId&&!x.replacedEmployeeId).forEach(x=>execBy.set(x.date,x));
  const absList=absences.filter(a=>isIso(absFrom(a)));
  const cells=[];
  for(let i=0;i<53*7;i++){
    const date=addDays(first,i);
    let t='';
    if(date>today)t='f';
    else{
      const x=execBy.get(date),p=planBy.get(date);
      const ab=absList.find(a=>absFrom(a)<=date&&absTo(a)>=date);
      if(x&&EXEC_KIND[x.status])t=EXEC_KIND[x.status];
      else if(ab)t=absenceKind(ab.type);
      else if(p&&PLAN_KIND[p.code])t=PLAN_KIND[p.code];
      else if(p&&WORK.includes(p.code))t=date<today?'s':'';
    }
    cells.push({date,t});
  }

  // Turnos del último año según la planificación.
  const shifts={A:0,B:0,C:0,D:0};
  plans.filter(p=>p.date>=yearAgo&&p.date<=today&&shifts[p.code]!==undefined).forEach(p=>shifts[p.code]++);

  // Asistencia del año y del equipo (misma área, activos) hasta ayer.
  const yesterday=addDays(today,-1);
  const att=attendance(execs,yearAgo,yesterday);
  const team=(state.employees||[]).filter(x=>x.active!==false&&x.area===e.area);
  const teamIds=new Set(team.map(x=>x.id));
  const teamAtt=attendance((state.executions||[]).filter(x=>teamIds.has(x.employeeId)),yearAgo,yesterday);
  const late30=execs.filter(x=>x.status==='Atrasado'&&x.date>=addDays(today,-29)&&x.date<=today).length;

  const yearShort=shortages.filter(x=>isIso(x.date)&&x.date>=yearAgo&&x.date<=today);
  const yearAdd=additional.filter(x=>isIso(x.date)&&x.date>=yearAgo&&x.date<=today);
  const evals=evaluations.map(x=>({...x,score:evalScore(x)})).filter(x=>x.score!==null).sort((a,b)=>String(b.period||'').localeCompare(String(a.period||'')));

  // Historial: lo que pasó con la persona, del más nuevo al más viejo.
  const events=[];
  const push=(date,cat,tone,icon,title,detail)=>{if(isIso(date))events.push({date,cat,tone,icon,title,detail})};
  requests.forEach(r=>{
    const st=String(r.status||'').toLowerCase();
    const tone=st==='aprobada'?'info':st==='rechazada'?'bad':'warn';
    const word=st==='aprobada'?'aprobada':st==='rechazada'?'rechazada':'pendiente';
    const range=r.from&&r.to&&r.to!==r.from?`${r.from} al ${r.to}`:(r.from||'');
    push(String(r.decidedAt||r.requestedAt||r.from||'').slice(0,10),'att',tone,'cal',`${r.type||'Solicitud'} ${word}`,{range,note:r.decisionNote||r.note||''});
  });
  evals.forEach(x=>push(isIso(x.period)?x.period:/^\d{4}-\d{2}$/.test(String(x.period||''))?`${x.period}-01`:'', 'other',x.score>=80?'ok':x.score>=60?'warn':'bad','star',`Evaluación: ${x.score} / 100`,{note:x.evaluator?`Evaluó ${x.evaluator}`:''}));
  execs.filter(x=>x.date>=yearAgo&&x.date<=today&&!x.generatedFromExecutionId&&!x.replacedEmployeeId).forEach(x=>{
    if(x.status==='Atrasado')push(x.date,'att','warn','clock',num(x.lateMinutes)?`Atraso de ${num(x.lateMinutes)} minutos`:'Atraso',{shift:x.code||x.shift||'',note:x.note||''});
    else if(x.status==='Ausente')push(x.date,'att','bad','x',x.replacementId?'Ausencia cubierta':'Ausencia',{shift:x.code||x.shift||'',note:x.note||''});
  });
  absences.forEach(a=>{const k=absenceKind(a.type);if(k==='a')return;push(absFrom(a),'att','info',k==='l'?'plus':'sun',k==='v'?'Vacaciones':k==='l'?'Licencia médica':'Permiso',{range:absTo(a)!==absFrom(a)?`${absFrom(a)} al ${absTo(a)}`:absFrom(a),note:a.note||''})});
  shortages.forEach(x=>push(x.date,'money',x.status==='Recuperado'?'ok':'bad','cash','Faltante de caja',{amount:Math.abs(num(x.amount)),shift:x.shift||'',note:x.status||'Pendiente'}));
  additional.forEach(x=>push(x.date,'money','ok','plus','Jornada adicional',{amount:num(x.amount),shift:x.shift||'',note:[x.reason,x.paid==='Pagado'?'pagada':'por pagar'].filter(Boolean).join(' · ')}));
  (e.documents||[]).forEach(d=>push(d.date,'other','info','doc',d.name||'Documento',{note:d.type||''}));
  events.sort((a,b)=>b.date.localeCompare(a.date));

  return {
    employee:e,today,seniority:seniority(e.start,today),cells,first,shifts,
    attendance:att,teamAttendance:teamAtt,late30,
    shortages:{count:yearShort.length,amount:yearShort.reduce((t,x)=>t+Math.abs(num(x.amount)),0),recovered:yearShort.filter(x=>x.status==='Recuperado').length},
    additional:{count:yearAdd.length,amount:yearAdd.reduce((t,x)=>t+num(x.amount),0),covered:(state.executions||[]).filter(x=>x.replacementId===id&&x.date>=yearAgo&&x.date<=today).length},
    lastEval:evals[0]||null,vacation,
    worked:cells.filter(c=>c.t==='p'||c.t==='t').length,
    events,documents:(e.documents||[]).slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')))
  };
}

const api={addDays,seniority,seniorityText,evalScore,attendance,absenceKind,build};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.EmployeeProfileCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
