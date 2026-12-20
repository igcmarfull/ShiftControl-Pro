/* Resumen del mes para contabilidad y costo de los turnos extra. Sin DOM ni
   red, para probarlo con node (month-summary-calc.test.js).

   Fuentes (todo de app_state):
   - executions: lo que pasó de verdad. Presente o Atrasado = turno trabajado
     (incluye los reemplazos, que crean su propio registro Presente).
   - additional: jornadas adicionales. source 'sunday' es el pago por domingo
     trabajado; las de reemplazo traen replacedEmployeeId; el resto son
     turnos extra cargados a mano.
   - cashShortages: faltantes de caja (los rechazados no cuentan).
   Las horas salen del horario de cada turno en Configuración (A, B, C),
   descontando 30 minutos de colación si el turno pasa de 6 horas. */
(function(root){
'use strict';

const DEFAULTS={A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00'};
const WORK=['A','B','C'];
const WORKED=['Presente','Atrasado'];
const MOTIVES=['domingo','licencia','vacaciones','otros'];
const MOTIVE_LABEL={domingo:'Pago de domingo',licencia:'Licencias',vacaciones:'Vacaciones',otros:'Falta de gente y otros'};
const REPLACEMENT_SOURCES=['replacement','replacement-attendance'];
const DOW=['dom','lun','mar','mié','jue','vie','sáb'];
const pad=n=>String(n).padStart(2,'0');
const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const inMonth=(d,month)=>isIso(d)&&d.slice(0,7)===month;
const dowOf=iso=>new Date(`${iso}T12:00:00Z`).getUTCDay();
const active=e=>e&&e.active!==false&&String(e.active)!=='false';

function daysOf(month){
  const [y,m]=month.split('-').map(Number),n=new Date(Date.UTC(y,m,0)).getUTCDate(),out=[];
  for(let d=1;d<=n;d++)out.push(`${month}-${pad(d)}`);
  return out;
}
function shiftMonth(month,k){
  const [y,m]=month.split('-').map(Number),d=new Date(Date.UTC(y,m-1+k,1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}`;
}
// Horas efectivas de un turno según su horario (colación de 30 min si pasa de 6 h).
function hoursOf(settings,code){
  const re=/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/;
  const m=String(settings?.[code]||'').match(re)||String(DEFAULTS[code]||'').match(re);
  if(!m)return 0;
  const s=+m[1]*60+ +m[2],e=+m[3]*60+ +m[4],min=e<=s?e+1440-s:e-s;
  return Math.round((min-(min>360?30:0))/60*100)/100;
}
const isReplacement=a=>REPLACEMENT_SOURCES.includes(a?.source)||Boolean(a?.replacedEmployeeId);
const isSundayPay=a=>a?.source==='sunday';

// Por qué se pagó una jornada adicional: domingo, licencia, vacaciones u otros.
function motive(state,a){
  if(isSundayPay(a))return 'domingo';
  const ex=state?.executions||[];
  let status='';
  if(a.generatedFromExecutionId)status=ex.find(x=>x.id===a.generatedFromExecutionId)?.status||'';
  if(!status&&a.replacedEmployeeId)status=ex.find(x=>x.employeeId===a.replacedEmployeeId&&x.date===a.date)?.status||'';
  if(!status&&a.replacedEmployeeId){
    const ab=(state?.absences||[]).find(x=>x.employeeId===a.replacedEmployeeId&&(x.start||x.from)<=a.date&&(x.end||x.to||x.start||x.from)>=a.date);
    status=ab?.type||'';
  }
  if(/licencia/i.test(status))return 'licencia';
  if(/vacaci/i.test(status))return 'vacaciones';
  if(!status&&!a.replacedEmployeeId){
    if(/licencia/i.test(a.reason||''))return 'licencia';
    if(/vacaci/i.test(a.reason||''))return 'vacaciones';
  }
  return 'otros';
}

// Turno (A, B o C) de un día trabajado.
function codeFor(state,emp,x){
  const c=String(x?.replacementShift||x?.plannedShift||'').toUpperCase();
  if(WORK.includes(c))return c;
  const plan=String((state?.plans||[]).find(p=>p.employeeId===emp.id&&p.date===x.date)?.code||'').toUpperCase();
  if(WORK.includes(plan))return plan;
  const add=String((state?.additional||[]).find(a=>a.employeeId===emp.id&&a.date===x.date&&!isSundayPay(a))?.shift||'').toUpperCase();
  if(WORK.includes(add))return add;
  const own=String(emp.shift||'').toUpperCase();
  return WORK.includes(own)?own:'B';
}

// Detalle día a día de una persona en el mes.
function days(state,month,employeeId,today){
  const s=state||{},emp=(s.employees||[]).find(e=>e.id===employeeId)||{id:employeeId};
  const holidays=new Map((s.holidays||[]).filter(h=>inMonth(h.date,month)).map(h=>[h.date,h.name||'Feriado']));
  const ex=(s.executions||[]).filter(x=>x.employeeId===employeeId&&inMonth(x.date,month));
  const adds=(s.additional||[]).filter(a=>a.employeeId===employeeId&&inMonth(a.date,month));
  const plans=(s.plans||[]).filter(p=>p.employeeId===employeeId&&inMonth(p.date,month));
  const shorts=(s.cashShortages||[]).filter(x=>x.employeeId===employeeId&&inMonth(x.date,month)&&x.status!=='Rechazado');
  return daysOf(month).map(date=>{
    const x=ex.find(e=>e.date===date)||null;
    const plan=String(plans.find(p=>p.date===date)?.code||'').toUpperCase();
    const dayAdds=adds.filter(a=>a.date===date);
    const extra=dayAdds.find(a=>!isSundayPay(a))||null;
    const worked=Boolean(x&&WORKED.includes(x.status))||Boolean(extra&&!x);
    const code=worked?codeFor(s,emp,x||{date,replacementShift:extra?.shift}):'';
    const notes=[];
    if(x?.source==='replacement-attendance'||(extra&&isReplacement(extra)))notes.push('Reemplazo');
    else if(extra)notes.push('Turno extra');
    if(x?.status==='Atrasado'&&num(x.lateMinutes))notes.push(`Atraso ${num(x.lateMinutes)} min`);
    if(holidays.has(date))notes.push(holidays.get(date));
    const missing=!x&&WORK.includes(plan)&&today&&date<today&&!extra;
    if(missing)notes.push('Sin registrar');
    return {date,dow:DOW[dowOf(date)],plan,status:x?.status||(extra?'Presente':''),code,
      hours:worked?hoursOf(s.settings,code):0,worked,sunday:dowOf(date)===0,holiday:holidays.has(date),
      amount:dayAdds.reduce((t,a)=>t+num(a.amount),0),shortage:shorts.filter(v=>v.date===date).reduce((t,v)=>t+num(v.amount),0),
      missing:Boolean(missing),note:notes.join(' · ')};
  });
}

// Una fila por persona: la gente activa y quien tuvo algo en el mes aunque ya no esté activa.
function rows(state,month,today){
  const s=state||{};
  const touched=new Set([...(s.executions||[]),...(s.additional||[]),...(s.cashShortages||[])].filter(x=>inMonth(x.date,month)).map(x=>x.employeeId));
  const people=(s.employees||[]).filter(e=>active(e)||touched.has(e.id));
  const out=people.map(e=>{
    const d=days(s,month,e.id,today);
    const ex=(s.executions||[]).filter(x=>x.employeeId===e.id&&inMonth(x.date,month));
    const adds=(s.additional||[]).filter(a=>a.employeeId===e.id&&inMonth(a.date,month));
    const shorts=(s.cashShortages||[]).filter(x=>x.employeeId===e.id&&inMonth(x.date,month)&&x.status!=='Rechazado');
    const count=st=>ex.filter(x=>x.status===st).length;
    const worked=d.filter(x=>x.worked);
    const replacements=adds.filter(a=>!isSundayPay(a)&&isReplacement(a)).length;
    const extras=adds.filter(a=>!isSundayPay(a)&&!isReplacement(a)).length;
    const pendingShort=shorts.filter(x=>['Pendiente','En revisión'].includes(x.status)).length;
    const missing=d.filter(x=>x.missing).length;
    const review=[missing&&`${missing} turno${missing===1?'':'s'} sin registrar`,pendingShort&&`${pendingShort} faltante${pendingShort===1?'':'s'} sin resolver`].filter(Boolean);
    return {employeeId:e.id,name:e.name||'Trabajador',rut:e.rut||'',role:e.role||e.position||'',area:e.area||'',active:active(e),
      shifts:worked.length,hours:Math.round(worked.reduce((t,x)=>t+x.hours,0)*100)/100,
      sundays:worked.filter(x=>x.sunday).length,holidays:worked.filter(x=>x.holiday).length,
      extras,replacements,additionalAmount:adds.reduce((t,a)=>t+num(a.amount),0),
      vacations:count('Vacaciones'),medical:count('Licencia'),permits:count('Permiso'),absences:count('Ausente'),
      lateMinutes:ex.filter(x=>x.status==='Atrasado').reduce((t,x)=>t+num(x.lateMinutes),0),
      shortages:shorts.length,shortageAmount:shorts.reduce((t,x)=>t+num(x.amount),0),review};
  }).sort((a,b)=>a.name.localeCompare(b.name,'es'));
  const keys=['shifts','hours','sundays','holidays','extras','replacements','additionalAmount','vacations','medical','permits','absences','lateMinutes','shortages','shortageAmount'];
  const totals=Object.fromEntries(keys.map(k=>[k,Math.round(out.reduce((t,r)=>t+r[k],0)*100)/100]));
  return {rows:out,totals,review:out.filter(r=>r.review.length).length};
}

// Faltantes y adicionales del mes, para sus hojas del Excel.
function shortagesOf(state,month){
  const names=new Map((state?.employees||[]).map(e=>[e.id,e.name]));
  return (state?.cashShortages||[]).filter(x=>inMonth(x.date,month)&&x.status!=='Rechazado')
    .map(x=>({date:x.date,name:names.get(x.employeeId)||'—',shift:x.shift||'',amount:num(x.amount),status:x.status||'Pendiente',reason:x.reason||x.notes||''}))
    .sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'es'));
}
function additionalOf(state,month){
  const names=new Map((state?.employees||[]).map(e=>[e.id,e.name]));
  return (state?.additional||[]).filter(a=>inMonth(a.date,month))
    .map(a=>({date:a.date,name:names.get(a.employeeId)||'—',shift:a.shift||'',reason:a.reason||'',motive:MOTIVE_LABEL[motive(state,a)],
      replaced:a.replacedEmployeeId?names.get(a.replacedEmployeeId)||'':'',amount:num(a.amount),paid:a.paid||'Pendiente'}))
    .sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'es'));
}

/* Lo pagado en jornadas adicionales mes a mes, por motivo. to: último mes
   (YYYY-MM); months: cuántos hacia atrás; area: 'ISLA', 'TIENDA' o vacío. */
function extraCost(state,{to,months=12,area=''}={}){
  const s=state||{};
  const areaOf=id=>/tienda/i.test(String((s.employees||[]).find(e=>e.id===id)?.area||''))?'TIENDA':'ISLA';
  const list=[];
  for(let k=months-1;k>=0;k--)list.push(shiftMonth(to,-k));
  const first=list[0];
  const rowsOut=list.map(month=>({month,amount:{domingo:0,licencia:0,vacaciones:0,otros:0},count:{domingo:0,licencia:0,vacaciones:0,otros:0},total:0,shifts:0}));
  const at=new Map(rowsOut.map(r=>[r.month,r]));
  (s.additional||[]).forEach(a=>{
    if(!isIso(a.date))return;
    const r=at.get(a.date.slice(0,7));
    if(!r||(area&&areaOf(a.employeeId)!==area))return;
    const m=motive(s,a),v=num(a.amount);
    r.amount[m]+=v;r.count[m]++;r.total+=v;
    if(m!=='domingo')r.shifts++;
  });
  const withData=rowsOut.filter(r=>r.total>0);
  const total=rowsOut.reduce((t,r)=>t+r.total,0);
  const byMotive=Object.fromEntries(MOTIVES.map(m=>[m,rowsOut.reduce((t,r)=>t+r.amount[m],0)]));
  const shifts=rowsOut.reduce((t,r)=>t+r.shifts,0);
  const n=withData.length||1;
  const extrasOnly=total-byMotive.domingo;
  const top=MOTIVES.slice().sort((a,b)=>byMotive[b]-byMotive[a])[0];
  return {from:first,to,months:rowsOut,total,byMotive,shifts,monthsWithData:withData.length,
    avg:Math.round(total/n),avgExtras:Math.round(extrasOnly/n),avgShifts:Math.round(shifts/n*10)/10,
    avgShiftCost:shifts?Math.round(extrasOnly/shifts):0,
    top:total?{motive:top,label:MOTIVE_LABEL[top],share:Math.round(byMotive[top]/total*100)}:null};
}

const api={rows,days,motive,extraCost,shortagesOf,additionalOf,hoursOf,daysOf,shiftMonth,MOTIVES,MOTIVE_LABEL};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.MonthSummaryCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
