/* Turnos disponibles: cálculos sin DOM ni red (ver open-shifts-calc.test.js).
   Las mismas reglas que sc_open_shift_check en Supabase
   (migración 20261229120000_turnos_disponibles.sql). El servidor es el que
   manda cuando una trabajadora se ofrece; aquí se usan para que la
   administración vea quién puede tomarlo antes de asignarlo.

   Convención de la planificación: A es la noche (23:00–07:00) y su fecha es la
   del día en que TERMINA. */
(function(root){
'use strict';

const DEFAULTS={A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00'};
const WORK=['A','B','C'];
const pad=n=>String(n).padStart(2,'0');
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const dayNum=iso=>Math.round(Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10))/864e5);
const fromNum=n=>{const d=new Date(n*864e5);return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`};
const addDays=(iso,k)=>fromNum(dayNum(iso)+k);
const isoDow=iso=>{const w=new Date(dayNum(iso)*864e5).getUTCDay();return w===0?7:w};
const absFrom=a=>a?.start||a?.from||a?.date||'';
const absTo=a=>a?.end||a?.to||absFrom(a);
const areaOf=e=>/tienda/i.test(String(e?.area||''))?'TIENDA':'ISLA';

// Inicio y término en minutos desde el 1970-01-01 (hora local de la planificación) y horas efectivas.
function bounds(settings,code,date){
  const re=/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/;
  const m=String(settings?.[code]||'').match(re)||String(DEFAULTS[code]||'').match(re);
  if(!m||!isIso(date))return null;
  const s=+m[1]*60+ +m[2],e=+m[3]*60+ +m[4];
  const wraps=e<=s,min=wraps?e+1440-s:e-s;
  const start=(dayNum(date)-(wraps?1:0))*1440+s;
  return {start,end:start+min,hours:Math.round((min-(min>360?30:0))/60*100)/100};
}

// Turnos que la persona ya trabaja: planificación sin ausencia, reemplazos que cubre y adicionales.
function worked(state,empId,from,to){
  const absences=(state?.absences||[]).filter(a=>a?.employeeId===empId);
  const absent=d=>absences.some(a=>absFrom(a)&&d>=absFrom(a)&&d<=absTo(a));
  const plans=state?.plans||[];
  const codeOf=(id,d)=>String(plans.find(p=>p?.employeeId===id&&p?.date===d)?.code||'').toUpperCase();
  const out=new Map();
  const add=(d,c)=>{c=String(c||'').toUpperCase();if(isIso(d)&&WORK.includes(c)&&d>=from&&d<=to)out.set(`${d}|${c}`,{date:d,code:c})};
  plans.forEach(p=>{if(p?.employeeId===empId&&!absent(p.date))add(p.date,p.code)});
  (state?.executions||[]).forEach(x=>{if(x?.replacementId===empId)add(x.date,x.plannedShift||codeOf(x.employeeId,x.date))});
  (state?.additional||[]).forEach(a=>{if(a?.employeeId===empId)add(a.date,a.shift)});
  return [...out.values()];
}

// null si puede tomar el turno; si no, el motivo (mismos textos que el servidor).
function check(state,empId,date,code,area){
  const emp=(state?.employees||[]).find(e=>e?.id===empId);
  if(!emp||emp.active===false||emp.active==='false')return 'Tu ficha no está activa.';
  if(area&&areaOf(emp)!==String(area).toUpperCase())return 'Es de otra área.';
  code=String(code||'').toUpperCase();
  if(!WORK.includes(code))return 'Turno no válido.';
  if((state?.absences||[]).some(a=>a?.employeeId===empId&&absFrom(a)&&date>=absFrom(a)&&date<=absTo(a)))return 'Ese día tienes una ausencia registrada.';
  const all=worked(state,empId,addDays(date,-40),addDays(date,40));
  const days=new Set(all.map(w=>w.date));
  if(days.has(date))return 'Ese día ya tienes turno.';
  const settings=state?.settings||{};
  const nb=bounds(settings,code,date);
  for(const w of all){
    if(w.date<addDays(date,-1)||w.date>addDays(date,1))continue;
    const b=bounds(settings,w.code,w.date);
    if(b&&Math.max(nb.start-b.end,b.start-nb.end)<720)return 'Quedarías con menos de 12 horas de descanso entre turnos.';
  }
  const cap=/^\d+(\.\d+)?$/.test(String(emp.weeklyHours??''))?Number(emp.weeklyHours):42;
  const mon=addDays(date,1-isoDow(date)),sun=addDays(mon,6);
  const hours=all.filter(w=>w.date>=mon&&w.date<=sun).reduce((s,w)=>s+(bounds(settings,w.code,w.date)?.hours||0),0);
  if(hours+nb.hours>cap+1e-9)return `Pasarías tus ${String(cap).replace('.',',')} horas semanales.`;
  let run=0;
  for(let d=addDays(date,-1);days.has(d);d=addDays(d,-1))run++;
  for(let d=addDays(date,1);days.has(d);d=addDays(d,1))run++;
  if(run+1>6)return 'Serían más de 6 días seguidos sin descanso.';
  if(isoDow(date)===7&&cap>20){
    let free=0;
    for(let d=`${date.slice(0,7)}-01`;d.slice(0,7)===date.slice(0,7);d=addDays(d,1)){
      if(isoDow(d)===7&&d!==date&&!days.has(d))free++;
    }
    if(free<2)return 'Te quedarías con menos de 2 domingos libres este mes.';
  }
  return null;
}

// Personas de esa área que podrían tomar el turno, y las que no con su motivo.
function candidates(state,shift){
  const area=String(shift?.area||'ISLA').toUpperCase();
  return (state?.employees||[])
    .filter(e=>e&&e.active!==false&&e.active!=='false'&&areaOf(e)===area&&e.id!==shift?.replacedEmployeeId)
    .map(e=>({employee:e,reason:check(state,e.id,shift.date,shift.code,area)}))
    .sort((a,b)=>(!!a.reason-!!b.reason)||String(a.employee.name||'').localeCompare(String(b.employee.name||''),'es'));
}

// Turnos publicados por estado: abiertos con o sin postulantes, asignados y cancelados.
function summary(list,today){
  const open=(list||[]).filter(o=>(o?.status||'abierto')==='abierto'&&String(o?.date||'')>=today);
  return {
    open:open.length,
    withTakers:open.filter(o=>(o.takers||[]).length).length,
    assigned:(list||[]).filter(o=>o?.status==='asignado'&&String(o?.date||'')>=today).length,
    expired:(list||[]).filter(o=>(o?.status||'abierto')==='abierto'&&String(o?.date||'')<today).length
  };
}

const api={bounds,worked,check,candidates,summary,areaOf,addDays,isoDow};
if(typeof module==='object'&&module.exports)module.exports=api;
root.OpenShiftsCalc=api;
})(typeof window!=='undefined'?window:globalThis);
