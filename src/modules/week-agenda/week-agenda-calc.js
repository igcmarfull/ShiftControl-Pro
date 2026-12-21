/* La semana: los próximos 7 días en una sola agenda.
   Junta lo que ya está en la app: pagos (Calendario de pagos), mantenciones, documentos y contratos que
   vencen, observaciones de fiscalizaciones, feriados, solicitudes y ausencias, la dotación planificada de
   cada día y cuándo pedir combustible. No guarda nada.
   Los pagos, los vencimientos de documentos y el combustible los calcula la pantalla con sus módulos
   (PaymentsCalc, ExpiriesCalc, FuelReportCalc) y llegan ya armados; lo demás se lee aquí del estado.
   Funciones puras (se prueban con node: week-agenda-calc.test.js). */
(function(root){
'use strict';

const KINDS={fuel:'Combustible',pay:'Pagos',due:'Vencimientos y feriados',people:'Personas',todo:'Mis pendientes'};
const OFF=new Set(['D','P','L','V','X']);
const WD=['dom','lun','mar','mié','jue','vie','sáb'];
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
function addDays(iso,n){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const dow=iso=>new Date(`${iso}T12:00:00Z`).getUTCDay();
const dm=iso=>`${iso.slice(8,10)}-${iso.slice(5,7)}`;
const areaOf=e=>/tienda/i.test(String(e?.area||''))?'tienda':'isla';
const num=v=>Number.isFinite(Number(v))?Number(v):0;

/* Meses que tocan los 7 días (para pedirle los pagos a PaymentsCalc). */
function months(today){const set=new Set();for(let i=0;i<7;i++)set.add(addDays(today,i).slice(0,7));return [...set]}

/* Dotación planificada de un día: personas con turno, por área, y quiénes están fuera (vacaciones, licencia, permiso). */
function staffOf(state,date){
  const emps=new Map((state?.employees||[]).filter(e=>e&&e.active!==false).map(e=>[e.id,e]));
  const out={total:0,isla:0,tienda:0,off:[],byCode:{}};
  (state?.plans||[]).forEach(p=>{
    if(!p||p.date!==date)return;
    const e=emps.get(p.employeeId);if(!e)return;
    const code=String(p.code||'').toUpperCase();
    if(['V','L','P'].includes(code)){out.off.push({name:e.name,code});return}
    if(!code||OFF.has(code))return;
    out.total++;out[areaOf(e)]++;out.byCode[code]=(out.byCode[code]||0)+1;
  });
  return out;
}

/* input: {state, today, payments:[{id,date,name,detail,amount,status,source,kind}], docs:[{key,date,name,title,kind}],
           fuel:[{label,date,days}] (día en que conviene pedir cada producto), orderDays,
           todos:[{title,date,detail,view}] (Mis pendientes abiertos; TodosUI.forWeek)} */
function build(input){
  const st=input.state||{},today=input.today;
  const end=addDays(today,6);
  const inRange=d=>isIso(d)&&d>=today&&d<=end;
  const days=Array.from({length:7},(_,i)=>{const date=addDays(today,i);return {date,label:`${WD[dow(date)]} ${Number(date.slice(8,10))}`,today:i===0,events:[],staff:staffOf(st,date)}});
  const at=d=>days.find(x=>x.date===d);
  const add=(date,ev)=>{const day=at(date);if(day)day.events.push(ev)};
  const urgent=[];
  const emps=new Map((st.employees||[]).map(e=>[e.id,e]));
  const nameOf=id=>emps.get(id)?.name||'Trabajador';

  // Pagos (y mantenciones con fecha, que vienen del Calendario de pagos).
  const money=[];
  (input.payments||[]).forEach(p=>{
    if(!p||p.status==='pagada')return;
    if(p.status==='vencida'){urgent.push({rank:1,kind:'pay',title:`Venció ${p.name}`,detail:`${dm(p.date)}${p.amount?` · $${Math.round(p.amount).toLocaleString('es-CL')}`:''}`,view:p.source==='maintenance'?'maintenance':'payments'});return}
    if(!inRange(p.date))return;
    const isMaint=p.source==='maintenance';
    add(p.date,{kind:isMaint?'due':'pay',title:p.name,detail:p.detail||'',amount:p.amount??null,view:isMaint?'maintenance':'payments'});
    if(p.amount)money.push({date:p.date,name:p.name,amount:num(p.amount),suggest:p.source==='suggest'});
  });
  // Documentos y contratos.
  (input.docs||[]).forEach(x=>{
    if(!x)return;
    if(x.date<today){urgent.push({rank:1,kind:'due',title:`Venció ${x.title}`,detail:x.name,view:'expiries'});return}
    if(inRange(x.date))add(x.date,{kind:'due',title:x.title,detail:x.name,view:'expiries'});
  });
  // Fiscalizaciones: plazos de observaciones abiertas.
  (st.inspections||[]).forEach(v=>(v?.observations||[]).forEach(o=>{
    if(!o||o.done||!isIso(o.due))return;
    if(o.due<today){urgent.push({rank:0,kind:'due',title:`Observación vencida · ${v.entity}`,detail:o.text,view:'inspections'});return}
    if(inRange(o.due))add(o.due,{kind:'due',title:`Corregir: ${o.text}`,detail:`${v.entity}${o.owner?` · ${o.owner}`:''}`,view:'inspections'});
  }));
  // Feriados.
  (st.holidays||[]).forEach(h=>{const d=typeof h==='string'?h:h?.date;if(inRange(d))add(d,{kind:'due',title:'Feriado',detail:typeof h==='object'?String(h.name||h.title||''):'',view:'holidays'})});
  // Solicitudes pendientes que tocan la semana; ausencias que empiezan.
  (st.requests||[]).forEach(r=>{
    if(!r||(r.status||'pendiente')!=='pendiente'||!isIso(r.from))return;
    const to=isIso(r.to)?r.to:r.from;
    if(to<today||r.from>end)return;
    const first=r.from<today?today:r.from;
    add(first,{kind:'people',title:`${r.type||'Solicitud'} por responder`,detail:nameOf(r.employeeId),view:'requests'});
    urgent.push({rank:r.from<=addDays(today,2)?0:2,kind:'people',title:`Responder ${String(r.type||'solicitud').toLowerCase()}`,detail:`${nameOf(r.employeeId)} · desde el ${dm(r.from)}`,view:'requests'});
  });
  (st.absences||[]).forEach(a=>{
    const from=a?.start||a?.from;if(!inRange(from))return;
    add(from,{kind:'people',title:`Empieza: ${a.type||'ausencia'}`,detail:nameOf(a.employeeId),view:'absences'});
  });
  // Combustible: el día en que conviene pedir.
  (input.fuel||[]).forEach(f=>{
    if(!f||!isIso(f.date))return;
    const date=f.date<today?today:f.date;
    if(!inRange(date))return;
    add(date,{kind:'fuel',title:`Pedir ${f.label}`,detail:`alcanza para ${Math.max(0,Math.round(num(f.days)*10)/10).toLocaleString('es-CL')} días`,view:'tanks'});
    if(date<=addDays(today,1))urgent.push({rank:0,kind:'fuel',title:`Pedir ${f.label}`,detail:date===today?'hoy':'mañana',view:'tanks'});
  });
  // Mis pendientes: los atrasados suben a «Lo más urgente».
  (input.todos||[]).forEach(x=>{
    if(!x||!isIso(x.date))return;
    if(x.date<today){urgent.push({rank:0,kind:'todo',title:x.title,detail:`atrasado desde el ${dm(x.date)}`,view:x.view||'pendientes'});return}
    if(inRange(x.date))add(x.date,{kind:'todo',title:x.title,detail:x.detail||'',view:x.view||'pendientes'});
  });
  // Reclamos al distribuidor sin enviar.
  const claims=(st.fuelClaims||[]).filter(c=>c&&!c.sentAt);
  if(claims.length)urgent.push({rank:1,kind:'fuel',title:`${claims.length===1?'Un reclamo':`${claims.length} reclamos`} al distribuidor sin enviar`,detail:claims.map(c=>c.folio||c.guide).filter(Boolean).join(' · '),view:'tanks'});

  const order={todo:0,fuel:1,pay:2,due:3,people:4};
  days.forEach(d=>d.events.sort((a,b)=>order[a.kind]-order[b.kind]));
  urgent.sort((a,b)=>a.rank-b.rank);
  const withStaff=days.filter(d=>d.staff.total>0);
  const low=withStaff.length?withStaff.reduce((m,d)=>d.staff.total<m.staff.total?d:m):null;
  const avg=withStaff.length?withStaff.reduce((s,d)=>s+d.staff.total,0)/withStaff.length:0;
  return {today,end,days,urgent,money:money.sort((a,b)=>a.date.localeCompare(b.date)),moneyTotal:money.filter(m=>!m.suggest).reduce((s,m)=>s+m.amount,0),
    staff:{low:low&&low.staff.total<avg*0.85?low:null,avg,unplanned:days.filter(d=>d.staff.total===0).map(d=>d.date)},
    counts:Object.fromEntries(Object.keys(KINDS).map(k=>[k,days.reduce((s,d)=>s+d.events.filter(e=>e.kind===k).length,0)]))};
}

/* Día en que conviene pedir cada combustible: fecha del último informe + (días que alcanza − días que demora el camión). */
function fuelOrderDates(tanks,reportDate,orderDays=2.5){
  if(!isIso(reportDate))return [];
  return (tanks||[]).filter(t=>t&&Number.isFinite(Number(t.days))).map(t=>({label:t.label,days:Number(t.days),
    date:addDays(reportDate,Math.max(0,Math.floor(Number(t.days)-orderDays)))}));
}

const api={KINDS,addDays,months,staffOf,build,fuelOrderDates};
if(typeof module==='object'&&module.exports)module.exports=api;
root.WeekAgendaCalc=api;
})(typeof window!=='undefined'?window:globalThis);
