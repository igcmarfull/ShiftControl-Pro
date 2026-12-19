/* Solicitudes de vacaciones, permisos y cambios de turno: cálculos sin DOM ni
   red, para probarlos con node (ver requests-calc.test.js). Las fechas son
   textos ISO (AAAA-MM-DD) y los turnos los códigos de la planificación
   (A, B, C; D es descanso). */
(function(root){
'use strict';

const SHIFTS=Object.freeze(['A','B','C']);
const TYPES=Object.freeze(['Vacaciones','Permiso','Cambio de turno']);
const pad=n=>String(n).padStart(2,'0');
const isIso=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));
const toDate=iso=>new Date(`${iso}T12:00:00`);
const toIso=date=>`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`;

function datesBetween(from,to,limit=400){
  if(!isIso(from))return [];
  const end=isIso(to)&&to>=from?to:from;
  const out=[];
  for(let d=toDate(from);toIso(d)<=end&&out.length<limit;d.setDate(d.getDate()+1))out.push(toIso(d));
  return out;
}

// Lunes a viernes que no son feriado. holidays: lista de fechas o de
// registros con .date.
function workingDays(from,to,holidays=[]){
  const off=new Set((holidays||[]).map(h=>typeof h==='string'?h:h?.date).filter(Boolean));
  return datesBetween(from,to).filter(iso=>{
    const day=toDate(iso).getDay();
    return day!==0&&day!==6&&!off.has(iso);
  }).length;
}

const absenceFrom=a=>a?.from||a?.start||'';
const absenceTo=a=>a?.to||a?.end||absenceFrom(a);
function isAbsent(absences,employeeId,date){
  return (absences||[]).some(a=>a?.employeeId===employeeId&&absenceFrom(a)&&date>=absenceFrom(a)&&date<=absenceTo(a));
}

function planCode(plans,employeeId,date){
  const plan=(plans||[]).find(p=>p?.employeeId===employeeId&&p?.date===date);
  return plan?String(plan.code||'').toUpperCase():'';
}

// Personas por turno en una fecha: planificadas en A, B o C y sin ausencia.
// override: {employeeId: código} reemplaza el turno planificado ('' = no está).
function shiftCounts({plans,absences,employeeIds,date,override={}}){
  const counts={A:0,B:0,C:0};
  (employeeIds||[]).forEach(id=>{
    const code=Object.prototype.hasOwnProperty.call(override,id)?override[id]:planCode(plans,id,date);
    if(SHIFTS.includes(code)&&!isAbsent(absences,id,date))counts[code]++;
  });
  return counts;
}

// Cómo queda la dotación de cada día si se aprueba la solicitud.
function impact(request,{plans,absences,employeeIds}){
  if(!request)return [];
  const ids=(employeeIds||[]).slice();
  if(request.employeeId&&!ids.includes(request.employeeId))ids.push(request.employeeId);
  if(request.swapWithId&&!ids.includes(request.swapWithId))ids.push(request.swapWithId);
  const dates=request.type==='Cambio de turno'?(isIso(request.from)?[request.from]:[]):datesBetween(request.from,request.to,62);
  return dates.map(date=>{
    const before=shiftCounts({plans,absences,employeeIds:ids,date});
    const override={};
    if(request.type==='Cambio de turno'){
      const own=planCode(plans,request.employeeId,date);
      if(request.swapWithId){
        override[request.employeeId]=planCode(plans,request.swapWithId,date);
        override[request.swapWithId]=own;
      }else if(request.targetCode){
        override[request.employeeId]=String(request.targetCode).toUpperCase();
      }
    }else{
      override[request.employeeId]='';
    }
    const after=shiftCounts({plans,absences,employeeIds:ids,date,override});
    return {date,own:planCode(plans,request.employeeId,date),before,after};
  });
}

// Turnos que bajan y quedan con una persona o sin nadie.
function warnings(rows){
  const list=[];
  (rows||[]).forEach(row=>SHIFTS.forEach(shift=>{
    const b=row.before[shift],a=row.after[shift];
    if(a<b&&a<=1)list.push({date:row.date,shift,before:b,after:a,level:a===0?'empty':'one'});
  }));
  return list;
}

// Días hábiles de vacaciones registradas en un año (para mostrar lo usado).
function vacationDaysInYear(absences,employeeId,year,holidays=[]){
  const start=`${year}-01-01`,end=`${year}-12-31`;
  return (absences||[]).filter(a=>a?.employeeId===employeeId&&/vac/i.test(String(a?.type||'')))
    .reduce((sum,a)=>{
      const from=absenceFrom(a)<start?start:absenceFrom(a);
      const to=absenceTo(a)>end?end:absenceTo(a);
      return from&&to&&from<=to?sum+workingDays(from,to,holidays):sum;
    },0);
}

// Validación de lo que escribe la jefa. Devuelve el texto del problema o ''.
function validate(request,today){
  if(!request?.employeeId)return 'Elige a la persona.';
  if(!TYPES.includes(request.type))return 'Elige el tipo de solicitud.';
  if(!isIso(request.from))return 'Indica la fecha.';
  if(today&&request.from<today)return 'La fecha no puede ser anterior a hoy.';
  if(request.type==='Cambio de turno'){
    if(!request.swapWithId&&!request.targetCode)return 'Indica con quién cambia el turno o a qué turno pasa.';
    if(request.swapWithId===request.employeeId)return 'Elige a otra persona para el cambio.';
    return '';
  }
  if(!isIso(request.to))return 'Indica hasta qué fecha.';
  if(request.to<request.from)return 'La fecha final no puede ser anterior a la inicial.';
  if(datesBetween(request.from,request.to).length>62)return 'El período no puede superar 62 días.';
  return '';
}

const api={SHIFTS,TYPES,datesBetween,workingDays,isAbsent,planCode,shiftCounts,impact,warnings,vacationDaysInYear,validate};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.RequestsCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
