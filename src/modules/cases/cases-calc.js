/* Casos para revisar: junta por día las señales que ya muestran otros módulos (faltantes de caja, efectivo
   del controlador contra iTam, ventas sin control y saltos de totalizador, varillajes fuera de tolerancia,
   agua en estanques, descargas con reclamo) para ver juntas las que caen el mismo día.
   Un caso es un día con señales de dos tipos o más, o con una sola de monto alto. Un caso no acusa a nadie:
   es una lista para revisar con calma. La revisión se guarda en state.caseReviews[fecha] = {at, by, note, n};
   si después aparece una señal nueva ese día, el caso vuelve a quedar abierto.
   Patrones: una misma persona con tres faltantes o más en 60 días.
   Funciones puras (se prueban con node: cases-calc.test.js). */
(function(root){
'use strict';

const KINDS={faltante:'Faltante de caja',efectivo:'Efectivo controlador vs iTam',sincontrol:'Venta sin control',salto:'Salto de totalizador',
  estanque:'Estanque fuera de tolerancia',agua:'Agua en estanque',descarga:'Descarga con diferencia'};
const SHIFT={A:'noche',B:'mañana',C:'tarde',M:'mañana',T:'tarde',N:'noche'};
const BIG=20000;
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
function addDays(iso,n){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const num=v=>Number.isFinite(Number(v))?Number(v):0;
const money=v=>`$${Math.round(Math.abs(num(v))).toLocaleString('es-CL')}`;

/* Señales de los faltantes de caja (state.cashShortages), sin los rechazados. */
function shortageSignals(state,from,to){
  const emps=new Map((state?.employees||[]).map(e=>[e.id,e]));
  return (state?.cashShortages||[]).filter(s=>s&&isIso(s.date)&&s.date>=from&&s.date<=to&&String(s.status||'')!=='Rechazado'&&num(s.amount)>0)
    .map(s=>({date:s.date,shift:s.shift||null,kind:'faltante',amount:num(s.amount),employeeId:s.employeeId||null,view:'finance',
      title:`Faltante de ${money(s.amount)}`,detail:[emps.get(s.employeeId)?.name,s.shift?`turno ${SHIFT[s.shift]||s.shift}`:'',s.reason,s.status].filter(Boolean).join(' · ')}));
}
/* Días en que el efectivo del controlador no cuadra con iTam (filas de CashControllerCalc.compare). */
function cashSignals(rows,tolerance=1000){
  return (rows||[]).filter(r=>r&&(r.status==='more'||r.status==='less')&&Math.abs(num(r.diff))>tolerance)
    .map(r=>({date:r.date,kind:'efectivo',amount:Math.abs(num(r.diff)),view:'finance',
      title:`Efectivo: el ${r.diff>0?'controlador':'iTam'} marca ${money(r.diff)} más`,detail:'Finanzas › Control de efectivo › Controlador'}));
}
/* Surtidores (FuelReportCalc.pumps): ventas sin control y saltos de totalizador. */
function pumpSignals(p){
  const out=[];
  (p?.noControl||[]).forEach(x=>{if(isIso(x.date))out.push({date:x.date,kind:'sincontrol',view:'tanks',title:'Venta sin control en surtidor',detail:String(x.text||'').slice(0,140)})});
  (p?.jumps||[]).forEach(x=>{if(isIso(x.date))out.push({date:x.date,kind:'salto',view:'tanks',title:'Salto de totalizador entre informes',detail:`${(x.hoses||[]).length} manguera${(x.hoses||[]).length===1?'':'s'} vendieron fuera de los informes`})});
  return out;
}
/* Varillajes fuera de tolerancia: [{label, rows}] con las filas de TanksUI.reconcileRows. */
function tankSignals(tanks){
  const out=[];
  (tanks||[]).forEach(t=>(t?.rows||[]).forEach(r=>{
    if(r?.status!=='out'||!isIso(r.date))return;
    out.push({date:r.date,kind:'estanque',view:'tanks',title:`${t.label}: ${r.diff>0?'sobran':'faltan'} ${Math.round(Math.abs(num(r.diff))).toLocaleString('es-CL')} L`,
      detail:`${r.pct!==null&&r.pct!==undefined?`${(Math.round(Math.abs(r.pct)*100)/100).toLocaleString('es-CL')} % de lo vendido · `:''}varillaje contra venta`});
  }));
  return out;
}
/* Agua (FuelReportCalc.water) y reclamos al distribuidor (state.fuelClaims). */
function fuelSignals(water,claims){
  const out=[];
  (water?.alerts||[]).forEach(a=>{if(isIso(water.date))out.push({date:water.date,kind:'agua',view:'tanks',title:`Agua en ${a.label}`,detail:`${num(a.liters).toLocaleString('es-CL',{maximumFractionDigits:1})} L${a.delta?` (+${num(a.delta).toLocaleString('es-CL',{maximumFractionDigits:1})} L desde el informe anterior)`:''}`})});
  (claims||[]).forEach(c=>{const d=String(c?.date||c?.createdAt||'').slice(0,10);if(isIso(d))out.push({date:d,kind:'descarga',view:'tanks',title:`Descarga con diferencia · guía ${c.guide||'—'}`,detail:`${c.folio||''}${c.diff?` · ${Math.round(num(c.diff)).toLocaleString('es-CL')} L`:''}${c.sentAt?' · reclamo enviado':' · reclamo sin enviar'}`})});
  return out;
}

/* Agrupa por día. reviews: state.caseReviews. */
function group(signals,{reviews={},from,to}={}){
  const byDay=new Map();
  (signals||[]).forEach(s=>{
    if(!s||!isIso(s.date)||(from&&s.date<from)||(to&&s.date>to))return;
    if(!byDay.has(s.date))byDay.set(s.date,[]);
    byDay.get(s.date).push(s);
  });
  const cases=[],loose=[];
  [...byDay.entries()].sort((a,b)=>b[0].localeCompare(a[0])).forEach(([date,list])=>{
    const kinds=[...new Set(list.map(s=>s.kind))];
    const amount=list.reduce((t,s)=>t+num(s.amount),0);
    const strong=kinds.length>=2||amount>=BIG||kinds.includes('estanque')||kinds.includes('sincontrol');
    const rv=reviews&&reviews[date];
    const reviewed=Boolean(rv&&num(rv.n)>=list.length);
    const item={date,signals:list,kinds,amount,reviewed,review:rv||null,shifts:[...new Set(list.map(s=>s.shift).filter(Boolean))]};
    (strong?cases:loose).push(item);
  });
  return {cases,loose,open:cases.filter(c=>!c.reviewed),reviewed:cases.filter(c=>c.reviewed),
    amount:cases.filter(c=>!c.reviewed).reduce((t,c)=>t+c.amount,0)};
}

/* Personas con tres faltantes o más en los últimos «days» días, y el turno en que más se repiten. */
function patterns(state,today,{days=60,min=3}={}){
  const from=addDays(today,-days+1);
  const emps=new Map((state?.employees||[]).map(e=>[e.id,e]));
  const by=new Map();
  (state?.cashShortages||[]).forEach(s=>{
    if(!s?.employeeId||!isIso(s.date)||s.date<from||s.date>today||String(s.status||'')==='Rechazado'||!(num(s.amount)>0))return;
    if(!by.has(s.employeeId))by.set(s.employeeId,[]);
    by.get(s.employeeId).push(s);
  });
  return [...by.entries()].filter(([,l])=>l.length>=min).map(([id,l])=>{
    const shifts={};l.forEach(s=>{if(s.shift)shifts[s.shift]=(shifts[s.shift]||0)+1});
    const top=Object.entries(shifts).sort((a,b)=>b[1]-a[1])[0]||null;
    return {employeeId:id,name:emps.get(id)?.name||'Trabajador',count:l.length,amount:l.reduce((t,s)=>t+num(s.amount),0),
      shift:top&&top[1]>=2?top[0]:null,shiftCount:top?top[1]:0,last:l.map(s=>s.date).sort().pop()};
  }).sort((a,b)=>b.count-a.count||b.amount-a.amount);
}

const api={KINDS,SHIFT,BIG,addDays,shortageSignals,cashSignals,pumpSignals,tankSignals,fuelSignals,group,patterns};
if(typeof module==='object'&&module.exports)module.exports=api;
root.CasesCalc=api;
})(typeof window!=='undefined'?window:globalThis);
