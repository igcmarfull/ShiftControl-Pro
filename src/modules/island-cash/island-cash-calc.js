/* Rendición de isla: cálculos sin DOM ni red, para probarlos con node (island-cash-calc.test.js).
   Los usan el portal (worker-portal-island.js) y la vista de administración (island-cash.js).
   El rendible es el efectivo que dice el papel de la atendedora; se rinde con depósitos Brinks y el sobre.
   Diferencia = Brinks + sobre − rendible (negativa = faltante). El servidor la vuelve a calcular al guardar. */
(function(root){
'use strict';

const DENOMS=[20000,10000,5000,2000,1000,500,100,50,10];
const WORK=['A','B','C'];
const digits=v=>{const n=Number(String(v??'').replace(/[^\d]/g,''));return Number.isFinite(n)?n:0};
const pad=n=>String(n).padStart(2,'0');
const isoOf=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
function addDays(iso,n){const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+n);return isoOf(d)}

function envelopeTotal(counts){
  return DENOMS.reduce((t,d)=>t+d*digits(counts?.[d]??counts?.[String(d)]),0);
}
function totals(d){
  const rendible=digits(d?.rendible);
  const brinks=(d?.brinks||[]).reduce((t,b)=>t+digits(b?.amount),0);
  const envelope=envelopeTotal(d?.env||d?.envelope);
  const rendered=brinks+envelope;
  return {rendible,brinks,envelope,rendered,diff:rendered-rendible};
}
// Texto corto de la diferencia: «Cuadra», «Faltan $1.500», «Sobran $2.000».
function diffText(diff,money){
  const m=money||(v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`);
  if(!diff)return 'Cuadra';
  return diff<0?`Faltan ${m(-diff)}`:`Sobran ${m(diff)}`;
}
// Tono: ok (cuadra o sobra), warn (falta hasta $5.000), bad (falta más).
function tone(diff,small=5000){return diff>=0?'ok':-diff<=small?'warn':'bad'}

// Turno que se está rindiendo: el que está en curso o el último que terminó (hasta 12 h atrás).
// windowOf(date, code) → {start, end} (Date). Devuelve {date, code, start, end} o null.
function pickShift(plans,now,windowOf){
  const t=isoOf(now),cands=[];
  (plans||[]).forEach(p=>{
    const code=String(p?.code||'').toUpperCase();
    if(!WORK.includes(code)||!p.date||p.date<addDays(t,-1)||p.date>addDays(t,1))return;
    const w=windowOf(p.date,code);
    if(!w)return;
    if(w.start.getTime()-60*60000<=now.getTime()&&now.getTime()-w.end.getTime()<=12*3600000)cands.push({date:p.date,code,start:w.start,end:w.end});
  });
  cands.sort((a,b)=>b.start-a.start);
  return cands[0]||null;
}

// Administración: rendiciones de un día y quién falta.
// rows: filas de island_rendiciones; planned: [{employeeId, code}] de isla con turno ese día.
function day(rows,planned,date){
  const list=(rows||[]).filter(r=>String(r.shift_date).slice(0,10)===date)
    .sort((a,b)=>String(a.shift_code).localeCompare(String(b.shift_code))||String(a.created_at).localeCompare(String(b.created_at)));
  const sent=new Set(list.map(r=>`${r.employee_id}|${String(r.shift_code).toUpperCase()}`));
  const missing=(planned||[]).filter(p=>!sent.has(`${p.employeeId}|${String(p.code).toUpperCase()}`));
  const diff=list.reduce((t,r)=>t+(Number(r.difference)||0),0);
  const brinks=list.reduce((t,r)=>t+(Number(r.brinks_total)||0),0);
  const vouchers=list.reduce((t,r)=>t+((r.data?.brinks||[]).length),0);
  const novedades=[];
  list.forEach(r=>(r.data?.novedades||[]).forEach((n,i)=>novedades.push({...n,index:i,row:r})));
  // Mismo surtidor reportado por más de un turno.
  const pumps={};
  novedades.filter(n=>n.type==='surtidor'&&n.pump).forEach(n=>{const k=String(n.pump).match(/\d+/)?.[0]||String(n.pump).toLowerCase();pumps[k]=(pumps[k]||0)+1});
  novedades.forEach(n=>{if(n.type==='surtidor'){const k=String(n.pump||'').match(/\d+/)?.[0]||String(n.pump||'').toLowerCase();n.repeated=pumps[k]>1?pumps[k]:0}});
  return {list,missing,diff,brinks,vouchers,novedades,expected:list.length+missing.length};
}
// Fugas sin pagar del mes (YYYY-MM).
function fugas(rows,month){
  const out=[];
  (rows||[]).filter(r=>String(r.shift_date).slice(0,7)===month).forEach(r=>(r.data?.novedades||[]).forEach(n=>{if(n.type==='fuga')out.push({...n,row:r})}));
  return {count:out.length,amount:out.reduce((t,n)=>t+(Number(n.amount)||0),0),list:out};
}
// Faltantes del mes por atendedora (solo diferencias negativas).
function byPerson(rows,month){
  const map=new Map();
  (rows||[]).filter(r=>String(r.shift_date).slice(0,7)===month).forEach(r=>{
    const k=r.employee_id;const p=map.get(k)||{employeeId:k,name:r.employee_name||'',count:0,short:0,shortCount:0,diff:0};
    p.count++;p.diff+=Number(r.difference)||0;
    if(Number(r.difference)<0){p.short+=-Number(r.difference);p.shortCount++}
    map.set(k,p);
  });
  return [...map.values()].sort((a,b)=>b.short-a.short||a.name.localeCompare(b.name));
}

const api={DENOMS,digits,addDays,envelopeTotal,totals,diffText,tone,pickShift,day,fugas,byPerson};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.IslandCashCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
