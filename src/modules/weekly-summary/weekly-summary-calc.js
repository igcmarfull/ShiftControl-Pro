/* Resumen de la semana: cálculo puro (sin DOM ni red). Lo usan weekly-summary.js y las pruebas
   (node src/modules/weekly-summary/weekly-summary-calc.test.js).
   Semana de lunes a domingo, comparada con la anterior. Las ventas de la tienda y los litros llegan
   por día desde Supabase (pueden faltar: null). Lo demás sale del estado de la app. */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
function addDays(iso,n){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
function mondayOf(iso){const d=new Date(`${iso}T12:00:00Z`);return addDays(iso,-((d.getUTCDay()+6)%7))}
const WD=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const MON=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const weekday=iso=>WD[new Date(`${iso}T12:00:00Z`).getUTCDay()];
const dayText=iso=>`${weekday(iso)} ${Number(iso.slice(8,10))}`;
const between=(d,from,to)=>isIso(d)&&d>=from&&d<=to;
const sum=(list,f)=>list.reduce((s,x)=>s+(Number(f(x))||0),0);
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const mill=v=>{const a=Math.abs(Number(v)||0);return a>=1e6?`$${(a/1e6).toLocaleString('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1})} M`:money(a)};
const change=(now,prev)=>prev?((now-prev)/prev):null;
const absFrom=a=>a?.start||a?.from||'';
const absTo=a=>a?.end||a?.to||absFrom(a);
const ABS_NAMES={L:'licencia',V:'vacaciones',P:'permiso',X:'ausencia',Licencia:'licencia',Vacaciones:'vacaciones',Permiso:'permiso'};

function weekRange(iso){const from=mondayOf(iso);return {from,to:addDays(from,6)}}
function daysOf(from){return [0,1,2,3,4,5,6].map(i=>addDays(from,i))}

/* input = {state, from:'AAAA-MM-DD' (lunes), sales:{fecha:monto}|null, liters:{fecha:litros}|null, today,
            holidays:{fecha:nombre} (feriados legales y registrados), legalNext:número|null} */
function summarize(input){
  const st=input.state||{};
  const week=weekRange(input.from);
  const prev={from:addDays(week.from,-7),to:addDays(week.from,-1)};
  const next={from:addDays(week.to,1),to:addDays(week.to,7)};
  const days=daysOf(week.from),prevDays=daysOf(prev.from);
  const emps=new Map((st.employees||[]).map(e=>[e.id,e]));
  const nameOf=id=>emps.get(id)?.name||'Trabajador';
  const first=id=>String(nameOf(id)).split(/\s+/)[0];
  const today=input.today||week.to;
  const done=today>week.to;   // semana terminada

  // ventas y litros
  const daily=(map,list)=>map?list.map(d=>Number(map[d])||0):null;
  const salesNow=daily(input.sales,days),salesPrev=daily(input.sales,prevDays);
  const litNow=daily(input.liters,days),litPrev=daily(input.liters,prevDays);
  const has=arr=>Array.isArray(arr)&&arr.some(v=>v>0);
  const total=arr=>arr?arr.reduce((s,v)=>s+v,0):null;

  // jornadas adicionales (horas extra) y faltantes
  const addl=r=>(st.additional||[]).filter(x=>between(x.date,r.from,r.to));
  const short=r=>(st.cashShortages||[]).filter(x=>between(x.date,r.from,r.to));
  const aNow=addl(week),aPrev=addl(prev),sNow=short(week),sPrev=short(prev);

  // asistencia según el registro real
  const att=r=>{
    const list=(st.executions||[]).filter(x=>between(x.date,r.from,r.to)&&x.status);
    const present=list.filter(x=>x.status==='Presente'||x.status==='Atrasado').length;
    const absent=list.filter(x=>x.status==='Ausente');
    const late=list.filter(x=>x.status==='Atrasado').length;
    return {count:list.length,pct:list.length?present/list.length:null,absent,late};
  };
  const attNow=att(week),attPrev=att(prev);

  // Semana en curso: se compara con los mismos días de la semana anterior (los que ya tienen datos).
  const same=(now,prev)=>{
    if(!now||!prev)return {now:has(now)?total(now):null,prev:has(prev)?total(prev):null,days:null};
    if(done)return {now:has(now)?total(now):null,prev:has(prev)?total(prev):null,days:null};
    const idx=now.map((v,i)=>v>0?i:-1).filter(i=>i>=0);
    if(!idx.length)return {now:null,prev:has(prev)?total(prev):null,days:null};
    const p=idx.reduce((t,i)=>t+prev[i],0);
    return {now:total(now),prev:p>0?p:null,days:idx.length<7?idx.length:null};
  };
  const kpis={
    sales:same(salesNow,salesPrev),
    liters:same(litNow,litPrev),
    additional:{count:aNow.length,amount:sum(aNow,x=>x.amount),prevAmount:sum(aPrev,x=>x.amount),pending:aNow.filter(x=>!/pagad/i.test(String(x.paid||''))).length},
    shortages:{count:sNow.length,amount:sum(sNow,x=>x.amount),prevAmount:sum(sPrev,x=>x.amount)},
    attendance:{pct:attNow.pct,prevPct:attPrev.pct,absent:attNow.absent.length,late:attNow.late,count:attNow.count}
  };
  kpis.sales.change=kpis.sales.now!==null&&kpis.sales.prev?change(kpis.sales.now,kpis.sales.prev):null;
  kpis.liters.change=kpis.liters.now!==null&&kpis.liters.prev?change(kpis.liters.now,kpis.liters.prev):null;

  // Lo que pasó
  const happened=[];
  if(has(salesNow)){
    let best=0;salesNow.forEach((v,i)=>{if(v>salesNow[best])best=i});
    const avg=total(salesNow)/salesNow.filter(v=>v>0).length;
    const over=avg?salesNow[best]/avg-1:0;
    happened.push({tone:'ok',title:`Mejor día: ${dayText(days[best])}`,detail:`${mill(salesNow[best])} en la tienda${over>0.02?`, ${Math.round(over*100)} % sobre el promedio de la semana`:''}`});
  }
  if(sNow.length){
    const byShift={};sNow.forEach(x=>{const k=x.shift||'?';byShift[k]=(byShift[k]||0)+1});
    const top=Object.entries(byShift).sort((a,b)=>b[1]-a[1])[0];
    const conc=top&&top[1]>=2&&top[0]!=='?'?` · ${top[1]} de ${sNow.length} en el turno ${top[0]}`:'';
    happened.push({tone:'bad',title:`${sNow.length} faltante${sNow.length===1?'':'s'} de caja: ${money(kpis.shortages.amount)}`,
      detail:`${[...new Set(sNow.map(x=>first(x.employeeId)))].join(', ')}${conc}`});
  }
  if(aNow.length){
    const who={};aNow.forEach(x=>{who[x.employeeId]=(who[x.employeeId]||0)+1});
    happened.push({tone:'warn',title:`${aNow.length} jornada${aNow.length===1?'':'s'} adicional${aNow.length===1?'':'es'}: ${money(kpis.additional.amount)}`,
      detail:Object.entries(who).sort((a,b)=>b[1]-a[1]).map(([id,n])=>`${first(id)}${n>1?` (${n})`:''}`).join(', ')+(kpis.additional.pending?` · ${kpis.additional.pending} por pagar`:'')});
  }
  if(attNow.absent.length){
    const names=[...new Set(attNow.absent.map(x=>first(x.employeeId)))];
    happened.push({tone:'bad',title:`${attNow.absent.length} ausencia${attNow.absent.length===1?'':'s'} sin aviso en el registro`,detail:names.join(', ')});
  }
  const absStart=(st.absences||[]).filter(a=>between(absFrom(a),week.from,week.to));
  absStart.slice(0,3).forEach(a=>happened.push({tone:'',title:`${nameOf(a.employeeId)} con ${ABS_NAMES[a.type]||String(a.type||'ausencia').toLowerCase()}`,
    detail:`Del ${dayText(absFrom(a))} al ${dayText(absTo(a))}${absTo(a)>week.to?` (sigue hasta el ${Number(absTo(a).slice(8,10))} de ${MON[Number(absTo(a).slice(5,7))-1]})`:''}`}));
  const decided=(st.requests||[]).filter(r=>between(String(r.decidedAt||'').slice(0,10),week.from,week.to));
  if(decided.length)happened.push({tone:'',title:`${decided.length} solicitud${decided.length===1?'':'es'} respondida${decided.length===1?'':'s'}`,
    detail:`${decided.filter(r=>r.status==='aprobada').length} aprobada(s), ${decided.filter(r=>r.status==='rechazada').length} rechazada(s)`});

  // Lo que viene (semana siguiente)
  const upcoming=[];
  Object.entries(input.holidays||{}).filter(([d])=>between(d,next.from,next.to)).sort().forEach(([d,name])=>
    upcoming.push({tone:'warn',title:`${name||'Feriado'}: ${dayText(d)}`,detail:'Revisa la dotación de ese día en Planificación'}));
  const pending=(st.requests||[]).filter(r=>(r.status||'pendiente')==='pendiente');
  if(pending.length)upcoming.push({tone:'',title:`${pending.length} solicitud${pending.length===1?'':'es'} por responder`,
    detail:pending.slice(0,3).map(r=>`${String(r.type||'').toLowerCase()} de ${first(r.employeeId)}`).join(', ')+(pending.length>3?'…':''),view:'requests'});
  if(input.legalNext)upcoming.push({tone:'bad',title:`${input.legalNext} problema${input.legalNext===1?'':'s'} legal${input.legalNext===1?'':'es'} en el rol`,detail:'Horas, domingos o descansos fuera de la ley la próxima semana',view:'legal'});
  (st.employees||[]).filter(e=>e&&e.active!==false).forEach(e=>(e.documents||[]).forEach(d=>{
    if(d&&!d.done&&isIso(d.expires)&&d.expires>=next.from&&d.expires<=addDays(next.to,7))
      upcoming.push({tone:'warn',title:`Vence ${d.name||d.type||'un documento'} de ${e.name}`,detail:`El ${dayText(d.expires)}${/contrato/i.test(`${d.type} ${d.name}`)?': renovar, terminar o pasar a indefinido':''}`,view:'expiries'});
  }));
  (st.absences||[]).filter(a=>between(addDays(absTo(a),1),next.from,next.to)&&absFrom(a)<=week.to).slice(0,3).forEach(a=>
    upcoming.push({tone:'ok',title:`Vuelve ${first(a.employeeId)}`,detail:`El ${dayText(addDays(absTo(a),1))}, después de ${ABS_NAMES[a.type]||'su ausencia'}`}));
  const lastOfMonth=d=>addDays(d,1).slice(8,10)==='01';
  const closeDay=daysOf(next.from).find(lastOfMonth);
  if(closeDay)upcoming.push({tone:'',title:`Fin de mes el ${dayText(closeDay)}`,detail:'Cierre de mes guiado y pagos del mes',view:'monthClose'});

  return {week,prev,next,done,days:days.map((d,i)=>({date:d,label:WD[new Date(`${d}T12:00:00Z`).getUTCDay()].slice(0,2),sales:salesNow?salesNow[i]:null,prevSales:salesPrev?salesPrev[i]:null,
    liters:litNow?litNow[i]:null})),kpis,happened,upcoming};
}

const api={summarize,weekRange,mondayOf,addDays,daysOf,dayText};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.WeeklySummaryCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
