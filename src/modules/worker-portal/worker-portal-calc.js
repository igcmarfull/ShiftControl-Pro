/* Portal de la trabajadora: cálculos sin DOM ni red, para probarlos con node
   (ver worker-portal-calc.test.js). Trabaja con los datos recortados que
   devuelve worker_portal_data (migraciones 20261222120000 y 20261223120000): mis turnos, mis
   solicitudes, mis ausencias, feriados y los horarios A/B/C.

   Convención de la planificación (igual que window.ShiftSchedule): A es el
   turno de noche (23:00–07:00) y su fecha es la del día en que TERMINA, así
   que empieza la noche anterior. */
(function(root){
'use strict';

const DEFAULTS={A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00'};
const WORK=['A','B','C'];
const WEEK_HOURS=42;
const pad=n=>String(n).padStart(2,'0');
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const toDate=iso=>new Date(`${iso}T12:00:00`);
const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
function addDays(value,days){const d=toDate(value);d.setDate(d.getDate()+days);return iso(d)}
const hhmm=m=>`${pad(Math.floor(m/60)%24)}:${pad(m%60)}`;

function parseShift(shifts,code){
  const pattern=/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/;
  const match=String(shifts?.[code]||'').match(pattern)||String(DEFAULTS[code]||'').match(pattern);
  if(!match)return null;
  const start=Number(match[1])*60+Number(match[2]);
  const end=Number(match[3])*60+Number(match[4]);
  const wraps=end<=start;
  const minutes=wraps?end+1440-start:end-start;
  return {code,start,end,wraps,minutes,hours:minutes/60,label:`${hhmm(start)}–${hhmm(end)}`};
}

// Inicio y término (Date local) del turno `code` con fecha de planificación `date`.
function shiftWindow(date,code,shifts){
  const s=parseShift(shifts,code);
  if(!s||!isIso(date))return null;
  const day=s.wraps?addDays(date,-1):date;
  const [y,m,d]=day.split('-').map(Number);
  const start=new Date(y,m-1,d,Math.floor(s.start/60),s.start%60,0,0);
  const end=new Date(start.getTime()+s.minutes*60000);
  return {start,end,shift:s};
}

const absFrom=a=>a?.start||a?.from||'';
const absTo=a=>a?.end||a?.to||absFrom(a);
function absenceOn(absences,date){
  return (absences||[]).find(a=>absFrom(a)&&date>=absFrom(a)&&date<=absTo(a))||null;
}
function codeOn(plans,date){
  const p=(plans||[]).find(x=>x?.date===date);
  return p?String(p.code||'').toUpperCase():'';
}

// Turnos de trabajo (A/B/C sin ausencia) que todavía no terminan, en orden.
function upcoming({plans,absences,shifts,now,limit=8}){
  const out=[];
  (plans||[]).slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))).forEach(p=>{
    const code=String(p?.code||'').toUpperCase();
    if(!WORK.includes(code)||absenceOn(absences,p.date))return;
    const w=shiftWindow(p.date,code,shifts);
    if(w&&w.end>now)out.push({date:p.date,code,start:w.start,end:w.end,label:w.shift.label,hours:w.shift.hours,shift:w.shift,now:w.start<=now});
  });
  return out.slice(0,limit);
}

// Semana de lunes a domingo que contiene `today`.
function weekOf(today){
  const d=toDate(today);
  const monday=addDays(today,-((d.getDay()+6)%7));
  return Array.from({length:7},(_,i)=>addDays(monday,i));
}

function dayInfo({plans,absences,shifts,date}){
  const code=codeOn(plans,date);
  const absence=absenceOn(absences,date);
  const s=WORK.includes(code)?parseShift(shifts,code):null;
  const works=Boolean(s)&&!absence;
  return {date,code,absence:absence?String(absence.type||'Ausencia'):'',works,hours:works?s.hours:0,label:s?s.label:''};
}

function week({plans,absences,shifts,today}){
  const days=weekOf(today).map(date=>dayInfo({plans,absences,shifts,date}));
  const hours=days.reduce((sum,d)=>sum+d.hours,0);
  return {days,hours,limit:WEEK_HOURS,shifts:days.filter(d=>d.works).length,over:hours>WEEK_HOURS};
}

// Semanas desde la actual hasta la última con planificación (máx. 6).
function weeks({plans,absences,shifts,today,max=6}){
  const last=(plans||[]).reduce((m,p)=>p?.date>m?p.date:m,today);
  const out=[];
  for(let i=0;i<max;i++){
    const ref=addDays(today,i*7);
    if(i>0&&weekOf(ref)[0]>last)break;
    out.push(week({plans,absences,shifts,today:ref}));
  }
  return out;
}

// «en 2 días», «en 5 h 20 min», «en 35 min».
function countdown(ms){
  const min=Math.max(0,Math.round(ms/60000));
  if(min<1)return 'ahora';
  if(min<60)return `en ${min} min`;
  const h=Math.floor(min/60),m=min%60;
  if(h<24)return m?`en ${h} h ${m} min`:`en ${h} h`;
  const days=Math.round(h/24);
  return days===1?'mañana':`en ${days} días`;
}

// Etiqueta del día de un turno respecto de hoy: «Hoy», «Mañana» o «sábado 20».
const WEEKDAYS=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
function dayLabel(date,today){
  if(date===today)return 'Hoy';
  if(date===addDays(today,1))return 'Mañana';
  const d=toDate(date);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}`;
}
function longDate(date){
  const d=toDate(date);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}
function shortRange(from,to){
  const a=toDate(from),b=toDate(to||from);
  if(from===to||!to)return `${a.getDate()} ${MONTHS[a.getMonth()].slice(0,3)}`;
  if(a.getMonth()===b.getMonth())return `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()].slice(0,3)}`;
  return `${a.getDate()} ${MONTHS[a.getMonth()].slice(0,3)} – ${b.getDate()} ${MONTHS[b.getMonth()].slice(0,3)}`;
}
const hoursText=h=>{const r=Math.round(h*10)/10;return `${String(r).replace('.',',')} h`};
const daysText=n=>{const r=Math.round(n*10)/10;return `${String(r).replace('.',',')} ${r===1?'día':'días'}`};

// Feriados: acepta ['2026-12-25'] o [{date,name}].
function holidayMap(holidays){
  const map=new Map();
  (holidays||[]).forEach(h=>{const d=typeof h==='string'?h:h?.date;if(isIso(d))map.set(d,(typeof h==='object'&&(h.name||h.label))||'Feriado')});
  return map;
}

// Mes completo para el calendario, de lunes a domingo (null = relleno).
function month({plans,absences,shifts,holidays,year,month:m,today}){
  const first=`${year}-${pad(m+1)}-01`;
  const total=new Date(year,m+1,0).getDate();
  const hol=holidayMap(holidays);
  const cells=Array((toDate(first).getDay()+6)%7).fill(null);
  const summary={shifts:0,hours:0,nights:0,sundays:0,holidays:0,byCode:{A:0,B:0,C:0}};
  for(let i=1;i<=total;i++){
    const date=`${year}-${pad(m+1)}-${pad(i)}`;
    const info=dayInfo({plans,absences,shifts,date});
    const weekday=toDate(date).getDay();
    const holiday=hol.get(date)||'';
    cells.push({...info,day:i,weekday,holiday,today:date===today,past:date<today});
    if(holiday)summary.holidays++;
    if(!info.works)continue;
    summary.shifts++;summary.hours+=info.hours;summary.byCode[info.code]++;
    if(parseShift(shifts,info.code)?.wraps)summary.nights++;
    if(weekday===0)summary.sundays++;
  }
  while(cells.length%7)cells.push(null);
  return {year,month:m,title:`${MONTHS[m]} ${year}`,cells,summary};
}

// Botones rápidos de la solicitud: devuelve [desde, hasta].
function quickRange(key,today){
  const wd=toDate(today).getDay();
  if(key==='hoy')return [today,today];
  if(key==='manana')return [addDays(today,1),addDays(today,1)];
  if(key==='finde'){
    if(wd===0)return [today,today];
    const sat=addDays(today,6-wd);
    return [sat,addDays(sat,1)];
  }
  if(key==='semana'){
    const monday=addDays(today,((8-wd)%7)||7);
    return [monday,addDays(monday,6)];
  }
  return null;
}

// Momento del día del turno, para el tema «Cielo».
function skyOf(shift){
  if(!shift)return 'rest';
  const h=Math.floor(shift.start/60);
  if(shift.wraps||h>=20||h<5)return 'night';
  return h<12?'morning':'afternoon';
}

// Anillo: en turno, cuánto lleva; antes, cuánto falta dentro de las 24 h previas.
function ringFraction(next,now){
  if(!next)return 0;
  if(next.now){const total=next.end-next.start;return total>0?Math.min(1,Math.max(0,(now-next.start)/total)):0}
  return Math.min(1,Math.max(0,1-(next.start-now)/86400000));
}

// Tiempo corto para el anillo o el número grande: «7 h 47», «35 min», «3 días».
function clock(ms){
  const min=Math.max(0,Math.round(ms/60000));
  if(min<60)return {big:String(min),unit:'min',text:`${min} min`};
  const h=Math.floor(min/60),m=min%60;
  if(h<48)return {big:`${h}:${pad(m)}`,unit:'h',text:`${h} h ${pad(m)}`};
  const days=Math.round(h/24);
  return {big:String(days),unit:'días',text:`${days} días`};
}

// Avisos: solicitudes resueltas en los últimos 14 días, la más nueva primero.
function notices(requests,today){
  const since=addDays(today,-14);
  return (requests||[])
    .filter(r=>r&&(r.status==='aprobada'||r.status==='rechazada')&&String(r.decidedAt||'').slice(0,10)>=since)
    .sort((a,b)=>String(b.decidedAt).localeCompare(String(a.decidedAt)))
    .map(r=>({id:r.id,ok:r.status==='aprobada',type:r.type,from:r.from,to:r.to,note:r.decisionNote||'',when:String(r.decidedAt).slice(0,10)}));
}

// Mismas reglas que worker_portal_request, para avisar antes de enviar.
function validate(req,today){
  const type=req?.type;
  if(!['Vacaciones','Permiso','Cambio de turno'].includes(type))return 'Elige el tipo de solicitud.';
  if(!isIso(req.from))return 'Indica la fecha.';
  if(req.from<today)return 'La fecha no puede ser anterior a hoy.';
  if(type==='Cambio de turno'){
    if(!req.swapWithId&&!['A','B','C','D'].includes(req.targetCode))return 'Indica con quién cambias el turno o a qué turno pasas.';
    return '';
  }
  const to=req.to||req.from;
  if(!isIso(to))return 'Indica la fecha final.';
  if(to<req.from)return 'La fecha final no puede ser anterior a la inicial.';
  if((toDate(to)-toDate(req.from))/86400000>61)return 'El período no puede superar 62 días.';
  return '';
}

const STATUS={pendiente:['Pendiente','warn'],aprobada:['Aprobada','ok'],rechazada:['Rechazada','bad'],anulada:['Anulada','']};
const statusOf=s=>STATUS[s]||[String(s||'Pendiente'),''];

const api={DEFAULTS,MONTHS,WEEKDAYS,holidayMap,month,quickRange,skyOf,ringFraction,clock,WEEK_HOURS,parseShift,shiftWindow,upcoming,weekOf,week,weeks,dayInfo,countdown,dayLabel,longDate,shortRange,hoursText,daysText,notices,validate,statusOf,addDays,iso};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.WorkerPortalCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
