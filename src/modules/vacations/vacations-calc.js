/* Saldo de vacaciones (feriado anual) según el Código del Trabajo de Chile.
   - 15 días hábiles por año de servicio (art. 67), 1,25 por mes en el año en curso.
   - Días hábiles: lunes a viernes que no sean feriado (el sábado es inhábil, art. 69).
   - Feriado progresivo (art. 68): con 10 años de trabajo (hasta 10 con empleadores
     anteriores) suma 1 día por cada 3 años nuevos con el empleador actual.
   - Se pueden acumular hasta dos períodos (art. 70).
   Sin DOM ni red, para probarlo con node (ver vacations-calc.test.js). Fechas ISO. */
(function(root){
'use strict';

const BASE_DAYS=15;
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const pad=n=>String(n).padStart(2,'0');
const toDate=iso=>new Date(`${iso}T12:00:00`);
const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const round=n=>Math.round(n*100)/100;

function addDays(value,days){const d=toDate(value);d.setDate(d.getDate()+days);return iso(d)}

// Misma fecha N años después (29-02 pasa a 28-02 en años no bisiestos).
function anniversary(start,years){
  const [y,m,d]=start.split('-').map(Number);
  const last=new Date(y+years,m,0).getDate();
  return `${y+years}-${pad(m)}-${pad(Math.min(d,last))}`;
}

function holidaySet(holidays){
  return new Set((holidays||[]).map(h=>typeof h==='string'?h:h?.date).filter(Boolean));
}

function businessDays(from,to,holidays){
  if(!isIso(from)||!isIso(to)||to<from)return 0;
  const set=holidays instanceof Set?holidays:holidaySet(holidays);
  let n=0;
  for(let d=from;d<=to;d=addDays(d,1)){
    const w=toDate(d).getDay();
    if(w!==0&&w!==6&&!set.has(d))n++;
  }
  return n;
}

function fullYears(start,date){
  if(!isIso(start)||!isIso(date)||date<start)return 0;
  let years=Number(date.slice(0,4))-Number(start.slice(0,4));
  if(anniversary(start,years)>date)years--;
  return Math.max(0,years);
}

function fullMonths(from,to){
  if(!isIso(from)||!isIso(to)||to<from)return 0;
  let months=(Number(to.slice(0,4))-Number(from.slice(0,4)))*12+Number(to.slice(5,7))-Number(from.slice(5,7));
  if(Number(to.slice(8,10))<Number(from.slice(8,10)))months--;
  return Math.max(0,months);
}

// Días adicionales del feriado progresivo con `years` años en la empresa.
function progressiveExtra(years,priorYears=0){
  const prior=Math.min(10,Math.max(0,Number(priorYears)||0));
  const need=10-prior;
  return years>need?Math.floor((years-need)/3):0;
}
const daysForYear=(years,priorYears)=>BASE_DAYS+progressiveExtra(years,priorYears);

const isVacation=a=>/vac/i.test(String(a?.type||''))||String(a?.type||'')==='V';
const absFrom=a=>a?.start||a?.from||'';
const absTo=a=>a?.end||a?.to||absFrom(a);

/* Resumen de una persona a la fecha `today`.
   employee.start: fecha de ingreso.
   employee.vacationOpening: {date, days, priorYears} saldo de años ya cumplidos
   que tenía en esa fecha (lo que dice la liquidación o el registro anterior). */
function summary(employee,{absences=[],holidays=[],today}={}){
  const start=employee?.start;
  if(!isIso(start)||!isIso(today))return {status:'no_start',balance:null,periods:[],taken:[],upcoming:[]};
  const set=holidaySet(holidays);
  const opening=employee.vacationOpening&&isIso(employee.vacationOpening.date)?employee.vacationOpening:null;
  const prior=Number(opening?.priorYears)||Number(employee.priorYears)||0;
  const base=opening?opening.date:start;
  const years=fullYears(start,today);

  // Períodos ganados desde la base: el saldo inicial y cada aniversario cumplido.
  const periods=[];
  if(opening)periods.push({kind:'opening',label:`Saldo al ${opening.date.split('-').reverse().join('-')}`,from:start,to:opening.date,days:Number(opening.days)||0});
  for(let k=1;k<=years;k++){
    const to=anniversary(start,k);
    if(to<=base&&opening)continue;
    periods.push({kind:'period',label:`${anniversary(start,k-1).slice(0,4)} – ${to.slice(0,4)}`,from:anniversary(start,k-1),to,days:daysForYear(k,prior)});
  }
  const currentFrom=anniversary(start,years);
  const perYear=daysForYear(years+1,prior);
  const months=fullMonths(currentFrom,today);
  const accrued=round(Math.min(months,12)*perYear/12);

  // Vacaciones registradas desde la base (las futuras cuentan como programadas).
  const taken=[];
  (absences||[]).filter(a=>a?.employeeId===employee.id&&isVacation(a)).forEach(a=>{
    const from=absFrom(a),to=absTo(a);
    if(!isIso(from)||!isIso(to)||to<base)return;
    const f=opening&&from<=base?addDays(base,1):from;
    const days=businessDays(f,to,set);
    if(days>0)taken.push({id:a.id,from,to,days,future:from>today});
  });
  taken.sort((a,b)=>a.from.localeCompare(b.from));
  const used=taken.reduce((s,t)=>s+t.days,0);

  // Lo tomado descuenta primero el período más antiguo.
  let left=used;
  periods.forEach(p=>{const t=Math.min(p.days,Math.max(0,left));p.taken=t;p.pending=round(p.days-t);left-=t});
  const earned=periods.reduce((s,p)=>s+p.days,0);
  const exigible=round(earned-used);
  const balance=round(exigible+accrued);
  const year=today.slice(0,4);
  const takenYear=taken.filter(t=>t.from.slice(0,4)===year&&!t.future).reduce((s,t)=>s+t.days,0);
  const last=taken.filter(t=>!t.future).slice(-1)[0]||null;
  const upcoming=taken.filter(t=>t.future);
  let status='ok',deadline=null;
  if(years<1&&!opening)status='first_year';
  else if(exigible>perYear+0.001){status='tope';deadline=anniversary(start,years+1)}
  else if(balance>perYear+0.001)status='acumulando';
  return {status,deadline,start,years,months:fullMonths(start,today)%12,perYear,progressive:perYear-BASE_DAYS,
    periods,current:{from:currentFrom,to:anniversary(start,years+1),accrued,perYear},
    exigible,accrued,balance,used,takenYear,last,taken,upcoming,opening,firstUsable:years<1?anniversary(start,1):null};
}

const api={BASE_DAYS,anniversary,businessDays,fullYears,fullMonths,progressiveExtra,daysForYear,isVacation,summary,addDays};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.VacationsCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
