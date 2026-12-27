/* Gestión de personas: cálculos sin DOM ni red (hr-calc.test.js).
   - Finiquito estimado según el Código del Trabajo (arts. 159, 160, 161, 163, 172, 73).
   - Licencias médicas por persona y año; rotación; costo de cada ausencia; nuevas sin inducción;
     evaluación de 6 meses a partir de las evaluaciones mensuales; postulantes y referidas.
   - Texto plano de un documento (bloques de documents-data.js) para firmarlo en el portal.
   Fechas ISO 'AAAA-MM-DD'. */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const toDate=iso=>new Date(`${iso}T12:00:00`);
const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const addDays=(v,n)=>{const d=toDate(v);d.setDate(d.getDate()+n);return iso(d)};
const daysBetween=(a,b)=>Math.round((toDate(b)-toDate(a))/864e5);
const absFrom=a=>a?.start||a?.from||'';
const absTo=a=>a?.end||a?.to||absFrom(a);
const isLicense=a=>/licen/i.test(String(a?.type||''))||String(a?.type||'')==='L';
const active=e=>e&&e.active!==false&&e.active!=='false';
const monthAdd=(m,k)=>{const [y,mm]=m.split('-').map(Number);const d=new Date(y,mm-1+k,1);return `${d.getFullYear()}-${pad(d.getMonth()+1)}`};

/* ------------------------------------------------------------ finiquito */
const CAUSES=[
  ['159-1','Mutuo acuerdo (art. 159 N°1)'],
  ['159-2','Renuncia (art. 159 N°2)'],
  ['159-4','Vencimiento del plazo (art. 159 N°4)'],
  ['159-5','Conclusión del trabajo (art. 159 N°5)'],
  ['160','Despido por falta grave (art. 160)'],
  ['161','Necesidades de la empresa (art. 161)']
];
// Años de servicio para la indemnización: la fracción de más de seis meses cuenta como año (art. 163).
function serviceYears(start,end){
  if(!isIso(start)||!isIso(end)||end<start)return {years:0,months:0,days:0,counted:0};
  const [y1,m1,d1]=start.split('-').map(Number),[y2,m2,d2]=end.split('-').map(Number);
  let months=(y2-y1)*12+(m2-m1);if(d2<d1)months--;
  months=Math.max(0,months);
  const years=Math.floor(months/12),rest=months%12;
  const anchor=(()=>{const d=new Date(y1,m1-1+months,1);const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(Math.min(d1,last))}`})();
  const days=daysBetween(anchor,end);
  const counted=years+((rest>6||(rest===6&&days>0))?1:0);
  return {years,months:rest,days,counted};
}
// Días hábiles de feriado → días corridos que se pagan, contando desde el día siguiente al término (art. 73):
// se suman los sábados, domingos y feriados que caen mientras se cuentan los hábiles.
function vacationCalendarDays(end,businessDays,holidays){
  const set=new Set((holidays||[]).map(h=>typeof h==='string'?h:h?.date).filter(Boolean));
  const whole=Math.floor(Math.max(0,num(businessDays))),frac=Math.max(0,num(businessDays))-whole;
  let d=end,count=0,cal=0;
  while(count<whole){d=addDays(d,1);cal++;const w=toDate(d).getDay();if(w!==0&&w!==6&&!set.has(d))count++}
  return Math.round((cal+frac)*100)/100;
}
/* input: {start, end, cause, salary (remuneración mensual fija), variableAvg (promedio de lo variable de los últimos
   3 meses), noticeGiven (aviso con 30 días), vacationBusinessDays, holidays, uf, workedDays (días del último mes por
   pagar; null = el día del mes del término)}. */
function severance(input){
  const i=input||{};
  const salary=Math.max(0,num(i.salary)),variable=Math.max(0,num(i.variableAvg));
  const monthly=salary+variable;
  const cap=i.uf>0?90*num(i.uf):Infinity;
  const base=Math.min(monthly,cap);
  const sy=serviceYears(i.start,i.end);
  const lines=[];
  const day=salary/30;
  const worked=i.workedDays==null?(isIso(i.end)?Number(i.end.slice(8)):0):Math.max(0,num(i.workedDays));
  if(worked>0)lines.push({key:'worked',label:`Remuneración de ${worked} día${worked===1?'':'s'} trabajado${worked===1?'':'s'} del último mes`,amount:Math.round(day*worked)});
  const vacDays=Math.max(0,num(i.vacationBusinessDays));
  if(vacDays>0&&isIso(i.end)){
    const cal=vacationCalendarDays(i.end,vacDays,i.holidays);
    lines.push({key:'vacation',label:`Feriado pendiente y proporcional: ${String(Math.round(vacDays*100)/100).replace('.',',')} días hábiles = ${String(cal).replace('.',',')} días corridos`,amount:Math.round(day*cal)});
  }
  const company=i.cause==='161';
  if(company&&!i.noticeGiven)lines.push({key:'notice',label:'Indemnización sustitutiva del aviso previo (30 días)',amount:Math.round(base)});
  let yearsPaid=0;
  if(company&&sy.counted>=1){
    yearsPaid=Math.min(11,sy.counted);
    lines.push({key:'years',label:`Indemnización por años de servicio: ${yearsPaid} año${yearsPaid===1?'':'s'} × 30 días${sy.counted>11?' (tope de 11 años)':''}`,amount:Math.round(base*yearsPaid)});
  }
  const total=lines.reduce((s,l)=>s+l.amount,0);
  const warnings=[];
  if(!salary)warnings.push('Falta la remuneración mensual.');
  if(monthly>cap)warnings.push('La remuneración pasa del tope de 90 UF: las indemnizaciones se calculan con el tope.');
  if(i.cause==='160')warnings.push('Con falta grave no hay indemnizaciones. Si la trabajadora reclama y el juzgado no acoge la causal, se pagan con recargo.');
  if(company&&sy.counted<1)warnings.push('Con menos de un año no corresponde indemnización por años de servicio.');
  return {service:sy,monthly,base,capped:monthly>cap,yearsPaid,lines,total,warnings};
}

/* ------------------------------------------------------------ licencias médicas */
function overlapDays(from,to,a,b){const s=from>a?from:a,e=to<b?to:b;return e<s?0:daysBetween(s,e)+1}
function licenses(state,year){
  const s=state||{},a=`${year}-01-01`,b=`${year}-12-31`;
  const byEmp=new Map();
  (s.absences||[]).filter(isLicense).forEach(x=>{
    const f=absFrom(x),t=absTo(x);if(!isIso(f)||!isIso(t))return;
    const d=overlapDays(f,t,a,b);if(!d)return;
    const r=byEmp.get(x.employeeId)||{employeeId:x.employeeId,count:0,days:0,longest:0,short:0,list:[]};
    const len=daysBetween(f,t)+1;
    r.count++;r.days+=d;r.longest=Math.max(r.longest,len);if(len<=3)r.short++;
    r.list.push({id:x.id,from:f,to:t,days:len,folio:x.folio||'',note:x.note||''});
    byEmp.set(x.employeeId,r);
  });
  const rows=[...byEmp.values()].map(r=>({...r,list:r.list.sort((p,q)=>p.from.localeCompare(q.from)),repeated:r.short>=3})).sort((p,q)=>q.days-p.days);
  return {year,rows,days:rows.reduce((t,r)=>t+r.days,0),count:rows.reduce((t,r)=>t+r.count,0)};
}

/* ------------------------------------------------------------ rotación */
const EXIT_REASONS=[['renuncia','Renuncia'],['despido','Despido'],['plazo','Término de plazo'],['mutuo','Mutuo acuerdo'],['abandono','Abandono'],['otra','Otra']];
const endOf=e=>isIso(e?.endDate)?e.endDate:'';
function headcount(emps,date){return emps.filter(e=>(!isIso(e.start)||e.start<=date)&&(endOf(e)?endOf(e)>=date:active(e))).length}
function turnover(state,year){
  const emps=(state?.employees||[]).filter(Boolean);
  const a=`${year}-01-01`,b=`${year}-12-31`;
  const hires=emps.filter(e=>isIso(e.start)&&e.start>=a&&e.start<=b);
  const exits=emps.filter(e=>endOf(e)>=a&&endOf(e)<=b);
  const startN=headcount(emps,a),endN=headcount(emps,b);
  const avg=(startN+endN)/2;
  const reasons={};exits.forEach(e=>{const k=e.exitReason||'otra';reasons[k]=(reasons[k]||0)+1});
  const tenure=exits.filter(e=>isIso(e.start)).map(e=>daysBetween(e.start,endOf(e)));
  const early=exits.filter(e=>isIso(e.start)&&daysBetween(e.start,endOf(e))<90);
  const noDate=emps.filter(e=>!active(e)&&!endOf(e));
  return {year,hires,exits,start:startN,end:endN,rate:avg>0?exits.length/avg:0,reasons,
    avgTenureMonths:tenure.length?Math.round(tenure.reduce((t,x)=>t+x,0)/tenure.length/30.4*10)/10:null,early,noDate};
}

/* ------------------------------------------------------------ costo de cada ausencia */
function absenceCosts(state,from,to){
  const s=state||{};
  const execs=s.executions||[],add=s.additional||[];
  const rows=(s.absences||[]).filter(a=>{const f=absFrom(a),t=absTo(a);return isIso(f)&&isIso(t)&&t>=from&&f<=to}).map(a=>{
    const f=absFrom(a),t=absTo(a);
    const ex=execs.filter(x=>x&&x.absenceId===a.id);
    const ids=new Set(ex.map(x=>x.id));
    const paid=add.filter(x=>x&&(ids.has(x.generatedFromExecutionId)||(x.replacedEmployeeId===a.employeeId&&isIso(x.date)&&x.date>=f&&x.date<=t)));
    const cost=paid.reduce((t,x)=>t+num(x.amount),0);
    const covered=new Set(paid.map(x=>x.generatedFromExecutionId).filter(Boolean)).size||paid.length;
    return {absence:a,employeeId:a.employeeId,type:String(a.type||'Ausencia'),from:f,to:t,days:daysBetween(f,t)+1,shifts:ex.length,covered,uncovered:Math.max(0,ex.length-covered),cost,extras:paid.length};
  }).sort((p,q)=>q.cost-p.cost||q.from.localeCompare(p.from));
  const byType={};
  rows.forEach(r=>{const k=isLicense(r.absence)?'Licencia':/vac/i.test(r.type)||r.type==='V'?'Vacaciones':/perm/i.test(r.type)||r.type==='P'?'Permiso':'Ausencia';
    const x=byType[k]||(byType[k]={type:k,count:0,days:0,cost:0});x.count++;x.days+=r.days;x.cost+=r.cost});
  return {rows,byType:Object.values(byType).sort((p,q)=>q.cost-p.cost),total:rows.reduce((t,r)=>t+r.cost,0),uncovered:rows.reduce((t,r)=>t+r.uncovered,0)};
}

/* ------------------------------------------------------------ nuevas sin inducción */
function newHires(state,today,days=90){
  const s=state||{},from=addDays(today,-days);
  const withInduction=new Set((s.inductions||[]).map(i=>String(i.employeeId)));
  return (s.employees||[]).filter(e=>active(e)&&isIso(e.start)&&e.start>=from&&e.start<=addDays(today,30)&&!withInduction.has(String(e.id)))
    .sort((a,b)=>b.start.localeCompare(a.start));
}

/* ------------------------------------------------------------ evaluación de 6 meses */
const semesterOf=date=>`${date.slice(0,4)}-S${Number(date.slice(5,7))<=6?1:2}`;
const semesterMonths=sem=>{const [y,s]=sem.split('-S');const first=s==='1'?1:7;return Array.from({length:6},(_,i)=>`${y}-${pad(first+i)}`)};
function reviewWindow(state,employeeId,semester){
  const months=semesterMonths(semester);
  const evals=(state?.evaluations||[]).filter(e=>String(e.employeeId)===String(employeeId)&&e.status==='approved');
  const list=months.map(m=>{
    const e=evals.find(x=>x.period===m);
    if(!e)return {period:m,has:false};
    const v=Object.values(e.scores||{});
    const g=v.filter(x=>x==='green').length,yv=v.filter(x=>x==='yellow').length,r=v.filter(x=>x==='red').length;
    return {period:m,has:true,green:g,yellow:yv,red:r,pct:v.length?g/v.length:0,goal:e.goal||''};
  });
  const done=list.filter(x=>x.has);
  return {semester,months:list,count:done.length,avg:done.length?done.reduce((t,x)=>t+x.pct,0)/done.length:null,
    trend:done.length>=2?done[done.length-1].pct-done[0].pct:null,goals:done.map(x=>x.goal).filter(Boolean)};
}
const GOAL_RESULTS=[['logrado','Logrado'],['parcial','En parte'],['no','No logrado']];

/* ------------------------------------------------------------ postulantes y referidas */
const STAGES=[['nueva','Nueva'],['entrevista','Entrevista'],['prueba','A prueba'],['contratada','Contratada'],['descartada','Descartada']];
const SOURCES=[['referida','Referida por alguien del equipo'],['aviso','Aviso o redes'],['llego','Llegó a dejar su CV'],['otra','Otra']];
function pipeline(list){
  const out=Object.fromEntries(STAGES.map(([k])=>[k,[]]));
  (list||[]).forEach(a=>{(out[a.stage]||out.nueva).push(a)});
  Object.values(out).forEach(l=>l.sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))));
  return out;
}
// Referidas: quién recomendó a quién y si siguen (3 meses desde el ingreso).
function referrals(state,today){
  const s=state||{},emps=s.employees||[];
  const byId=new Map(emps.map(e=>[String(e.id),e]));
  const rows=[];
  emps.filter(e=>e.referredBy).forEach(e=>{
    const months=isIso(e.start)?Math.floor(daysBetween(e.start,endOf(e)||today)/30.4):null;
    rows.push({employee:e,by:byId.get(String(e.referredBy))||null,byName:byId.get(String(e.referredBy))?.name||e.referredByName||'',
      start:e.start||'',stays:active(e),months,passed:months!=null&&months>=3,left:!active(e)});
  });
  (s.hrApplicants||[]).filter(a=>a.source==='referida'&&a.stage!=='contratada').forEach(a=>{
    rows.push({applicant:a,by:byId.get(String(a.referredBy))||null,byName:byId.get(String(a.referredBy))?.name||'',stage:a.stage});
  });
  return rows;
}

/* ------------------------------------------------------------ documento → texto */
function docText(doc){
  const out=[];
  (doc?.blocks||[]).forEach(b=>{
    switch(b.t){
      case 'title':out.push(String(b.text||'').toUpperCase(),'');break;
      case 'heading':out.push(String(b.text||''),'');break;
      case 'p':out.push((b.runs||[]).map(r=>r.text).join(''),'');break;
      case 'table':out.push(b.head.join(' | '));b.body.forEach(r=>out.push(r.join(' | ')));out.push('');break;
      case 'amounts':b.rows.forEach(r=>out.push(`${r.label}: ${r.amount}`));out.push('');break;
      case 'sign':out.push(b.cols.map(c=>c.filter(Boolean).join(' · ')).join('      '),'');break;
      default:break;
    }
  });
  return out.join('\n').replace(/\n{3,}/g,'\n\n').trim();
}

const api={CAUSES,EXIT_REASONS,STAGES,SOURCES,GOAL_RESULTS,isLicense,serviceYears,vacationCalendarDays,severance,licenses,turnover,headcount,
  absenceCosts,newHires,semesterOf,semesterMonths,reviewWindow,pipeline,referrals,docText,addDays,daysBetween,monthAdd};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.HRCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
