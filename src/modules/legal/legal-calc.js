/* Control legal del rol: revisa la planificación real (códigos A/B/C/D de la aplicación) contra las reglas
   de jornada de la legislación chilena. Cálculo puro, sin DOM: lo usan legal.js y las pruebas
   (node src/modules/legal/legal-calc.test.js).

   Convención de la planificación: A es el turno de noche y su fecha es la del día en que TERMINA (empieza
   la noche anterior). B y C empiezan y terminan el mismo día. Los horarios salen de settings.A/B/C.

   Reglas (mismas que usa Planificación rol, ver rol-planning-calc.js):
   - Jornada semanal (lunes a domingo) <= máximo legal: 42 h desde el 26-04-2026, 40 h desde el 26-04-2028
     (Ley 21.561). Cuentan las horas efectivas: la colación de 30 min no es jornada.
   - Máx. 10 h ordinarias por día calendario (art. 28).
   - Descanso entre jornadas >= jornada anterior (doctrina DT, ORD 3686/2016). Por debajo de 12 h es solo
     una alerta de política interna.
   - Máx. 6 días con trabajo por semana (art. 28) y máx. 6 días seguidos (art. 38 inc. 3). Un día cuenta
     como trabajado si tiene cualquier minuto de presencia: la noche que empieza a las 23:00 ocupa ese día.
   - 2 domingos completos libres por mes (art. 38 inc. 4). La salida de una noche el domingo a las 07:00
     NO deja ese domingo libre, ni la entrada a las 23:00.
   - Sin turno durante una ausencia registrada (licencia, vacaciones, permiso). */
(function(root){
'use strict';

const WORK=['A','B','C'];
const DEFAULT_SHIFTS={A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00'};
const COLACION_MIN=30,COLACION_OFFSET=210;     // colación de 30 min, 3,5 h después de la entrada
const DAY=1440;
const DEFAULTS=Object.freeze({minRest:12*60,maxDay:600,maxRun:6,maxWeekDays:6,sundaysFree:2});

const dayNum=iso=>{const [y,m,d]=String(iso).split('-').map(Number);return Math.round(Date.UTC(y,m-1,d)/864e5)};
const isoOf=n=>new Date(n*864e5).toISOString().slice(0,10);
const weekday=n=>(n+3)%7;                      // 0 = lunes … 6 = domingo
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const dmy=iso=>String(iso).slice(5).split('-').reverse().join('-');   // dd-mm
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const h1=min=>{const v=Math.round(min/6)/10;return String(v).replace('.',',')};

function legalWeekMinutes(iso){
  const n=dayNum(iso);
  if(n>=dayNum('2028-04-26'))return 40*60;
  if(n>=dayNum('2026-04-26'))return 42*60;
  if(n>=dayNum('2024-04-26'))return 44*60;
  return 45*60;
}

function parseShift(shifts,code){
  const pattern=/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/;
  const match=String(shifts?.[code]||'').match(pattern)||String(DEFAULT_SHIFTS[code]||'').match(pattern);
  if(!match)return null;
  const start=Number(match[1])*60+Number(match[2]),end=Number(match[3])*60+Number(match[4]);
  const wraps=end<=start;
  return {code,start,end,wraps,minutes:wraps?end+DAY-start:end-start};
}

// Turno de la planificación -> intervalo en minutos absolutos (día * 1440 + minuto, hora local sin cambio de hora).
function shiftInterval(date,code,shifts){
  const s=parseShift(shifts,code);
  if(!s||!isIso(date))return null;
  const startDay=dayNum(date)-(s.wraps?1:0);
  const start=startDay*DAY+s.start;
  return {date,code,start,end:start+s.minutes,minutes:s.minutes};
}

const absFrom=a=>a?.start||a?.startDate||a?.from||a?.date||'';
const absTo=a=>a?.end||a?.endDate||a?.to||absFrom(a);
function absenceOn(absences,employeeId,date){
  return (absences||[]).find(a=>a&&a.employeeId===employeeId&&absFrom(a)&&date>=absFrom(a)&&date<=absTo(a))||null;
}

/* input = {employees:[{id,name}], plans:[{employeeId,date,code}], absences:[{employeeId,start,end,type}],
            shifts:settings, from:'AAAA-MM-DD', to:'AAAA-MM-DD', minRest?:minutos}
   Devuelve {issues, people, counts}. Cada issue: {id, kind, severity:'bad'|'warn', employeeId, name, date,
   rule, norma, detail, fix:{date,code:'D'}|null}. */
function review(input){
  const opts={...DEFAULTS,...(input.options||{})};
  if(Number(input.minRest)>0)opts.minRest=Number(input.minRest);
  const from=dayNum(input.from),to=dayNum(input.to);
  const shifts=input.shifts||{};
  const issues=[];
  const people=[];
  const add=(kind,severity,emp,date,rule,norma,detail,fixDate)=>issues.push({
    id:`${kind}|${emp.id}|${date}`,kind,severity,employeeId:emp.id,name:emp.name||emp.id,date,rule,norma,detail,
    fix:fixDate?{date:fixDate,code:'D'}:null});
  // se mira una semana hacia atrás y una hacia adelante para no cortar rachas ni descansos en el borde, y los
  // meses completos para contar los domingos libres
  const monthStart=n=>dayNum(isoOf(n).slice(0,8)+'01');
  const monthEnd=n=>{const [y,m]=isoOf(n).split('-').map(Number);return dayNum(`${y}-${String(m).padStart(2,'0')}-01`)+new Date(Date.UTC(y,m,0)).getUTCDate()-1};
  const lo=Math.min(from-7,monthStart(from)),hi=Math.max(to+7,monthEnd(to));
  const byEmp=new Map();
  (input.plans||[]).forEach(p=>{
    if(!p||!isIso(p.date))return;
    const n=dayNum(p.date);
    if(n<lo||n>hi+1)return;
    if(!byEmp.has(p.employeeId))byEmp.set(p.employeeId,new Map());
    byEmp.get(p.employeeId).set(p.date,String(p.code||'').toUpperCase());
  });

  (input.employees||[]).forEach(emp=>{
    const codes=byEmp.get(emp.id)||new Map();
    const codeOn=n=>codes.get(isoOf(n))||'';
    const list=[];
    codes.forEach((code,date)=>{
      if(!WORK.includes(code))return;
      if(absenceOn(input.absences,emp.id,date)){
        const n=dayNum(date);
        if(n>=from&&n<=to)add('ausencia','warn',emp,date,'Sin turno durante una ausencia','Registro de ausencias',
          `Tiene turno ${code} el ${dmy(date)} y una ausencia registrada ese día`,null);
        return;
      }
      const iv=shiftInterval(date,code,shifts);
      if(iv)list.push(iv);
    });
    list.sort((a,b)=>a.start-b.start);
    // presencia y minutos efectivos por día calendario
    const pres=new Map(),efe=new Map(),owner=new Map();
    const addMin=(map,n,m)=>map.set(n,(map.get(n)||0)+m);
    list.forEach(iv=>{
      for(let t=iv.start;t<iv.end;){
        const n=Math.floor(t/DAY),cut=Math.min(iv.end,(n+1)*DAY);
        addMin(pres,n,cut-t);addMin(efe,n,cut-t);
        if(!owner.has(n))owner.set(n,[]);
        owner.get(n).push(iv.date);
        t=cut;
      }
      if(iv.minutes>=360){
        const c=iv.start+COLACION_OFFSET;
        addMin(efe,Math.floor(c/DAY),-COLACION_MIN);
      }
    });
    const works=n=>(pres.get(n)||0)>0;
    // el turno que provoca la presencia en el día n (para sugerir el arreglo)
    const culprit=n=>{const own=owner.get(n)||[];return own.includes(isoOf(n))?isoOf(n):own[own.length-1]||null};
    const inRange=n=>n>=from&&n<=to;

    // 10 h por día
    efe.forEach((m,n)=>{if(inRange(n)&&m>opts.maxDay)add('dia','bad',emp,isoOf(n),'Máx. 10 h por día','Art. 28 inc. 2',
      `${h1(m)} h efectivas el ${dmy(isoOf(n))}`,culprit(n))});

    // descanso entre jornadas
    for(let i=1;i<list.length;i++){
      const a=list[i-1],b=list[i];
      const n=dayNum(b.date);
      if(!inRange(n))continue;
      const gap=b.start-a.end;
      if(gap<a.minutes)add('descanso','bad',emp,b.date,'Descanso entre jornadas','Art. 28 + DT ORD 3686/2016',
        `${h1(Math.max(0,gap))} h entre ${a.code} del ${dmy(a.date)} y ${b.code} del ${dmy(b.date)} (mínimo ${h1(a.minutes)} h)`,b.date);
      else if(gap<opts.minRest)add('descanso12','warn',emp,b.date,'Descanso de 12 h','Política interna (no legal)',
        `${h1(gap)} h entre ${a.code} del ${dmy(a.date)} y ${b.code} del ${dmy(b.date)}`,null);
    }

    // días seguidos
    let run=0;
    for(let n=lo;n<=hi;n++){
      run=works(n)?run+1:0;
      if(run===opts.maxRun+1&&inRange(n)){
        const fix=WORK.includes(codeOn(n))?isoOf(n):culprit(n);
        add('racha','bad',emp,isoOf(n),'Máx. 6 días seguidos','Art. 38 inc. 3',`${run} días seguidos con presencia hasta el ${dmy(isoOf(n))}`,fix);
      }
    }

    // semanas lunes a domingo
    const weeks=[];
    for(let m=from-weekday(from);m<=to;m+=7){
      const ns=[0,1,2,3,4,5,6].map(i=>m+i);
      const minutes=ns.reduce((s,n)=>s+(efe.get(n)||0),0);
      const limit=Math.min(...ns.map(n=>legalWeekMinutes(isoOf(n))));
      const days=ns.filter(works).length;
      weeks.push({monday:isoOf(m),minutes,limit,days});
      if(minutes>limit){
        const last=[...ns].reverse().find(n=>WORK.includes(codeOn(n))&&inRange(n));
        add('semana','bad',emp,isoOf(m),'Jornada semanal','Art. 22, Ley 21.561',
          `${h1(minutes)} h en la semana del ${dmy(isoOf(m))} (máximo ${limit/60} h)`,last!=null?isoOf(last):null);
      }
      if(days>opts.maxWeekDays){
        const last=[...ns].reverse().find(n=>WORK.includes(codeOn(n))&&inRange(n));
        add('semana7','bad',emp,isoOf(m),'Máx. 6 días por semana','Art. 28 inc. 1',
          `${days} días con trabajo en la semana del ${dmy(isoOf(m))}`,last!=null?isoOf(last):null);
      }
    }

    // domingos libres por mes (solo meses cuyos domingos caen en el período)
    const months=new Map();
    for(let n=from;n<=to;n++)if(weekday(n)===6){const k=isoOf(n).slice(0,7);if(!months.has(k))months.set(k,[]);}
    const sundays={};
    months.forEach((_,ym)=>{
      const [y,m]=ym.split('-').map(Number);
      const first=dayNum(`${ym}-01`),last=dayNum(`${ym}-${String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,'0')}`);
      const all=[];for(let n=first;n<=last;n++)if(weekday(n)===6)all.push(n);
      const free=all.filter(n=>!works(n));
      sundays[ym]={total:all.length,free:free.length};
      if(free.length<opts.sundaysFree){
        const worked=all.filter(works);
        // sugerir liberar el domingo trabajado más cercano al período revisado
        const target=worked.find(inRange)??worked[0];
        add('domingos','bad',emp,ym,'2 domingos libres al mes','Art. 38 inc. 4',
          `${free.length} de ${all.length} domingos completos libres en ${MONTHS[m-1]}`,target!=null?culprit(target):null);
      }
    });
    people.push({employeeId:emp.id,name:emp.name||emp.id,weeks,sundays,shifts:list.filter(iv=>inRange(dayNum(iv.date))).length});
  });
  issues.sort((a,b)=>(a.severity===b.severity?0:a.severity==='bad'?-1:1)||String(a.date).localeCompare(String(b.date))||a.name.localeCompare(b.name,'es'));
  const counts={bad:issues.filter(i=>i.severity==='bad').length,warn:issues.filter(i=>i.severity==='warn').length,
    people:new Set(issues.filter(i=>i.severity==='bad').map(i=>i.employeeId)).size};
  return {issues,people,counts};
}

// Estado por celda para pintar la grilla: {'id|fecha': 'bad'|'warn'}
function cellMarks(result){
  const out={};
  (result?.issues||[]).forEach(i=>{
    const d=i.fix?.date||(/^\d{4}-\d{2}-\d{2}$/.test(i.date)?i.date:null);
    if(!d)return;
    const k=`${i.employeeId}|${d}`;
    if(out[k]!=='bad')out[k]=i.severity;
  });
  return out;
}

const API={DEFAULTS,WORK,legalWeekMinutes,parseShift,shiftInterval,review,cellMarks,_interno:{dayNum,isoOf,weekday}};
if(typeof module!=='undefined'&&module.exports)module.exports=API;
root.LegalCalc=API;
})(typeof window!=='undefined'?window:globalThis);
