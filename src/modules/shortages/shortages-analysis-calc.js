/* Análisis de faltantes de caja por persona, turno y día de la semana. Sin
   DOM, para probarlo con node (shortages-analysis-calc.test.js).
   Cuenta los faltantes del mes que no fueron rechazados (state.cashShortages:
   {date, amount, employeeId, shift, status}). */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const num=v=>{const x=Number(v);return Number.isFinite(x)?Math.abs(x):0};
const DAYS=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
const SHIFTS=['A','B','C'];
const ALERT_AT=3;
const counts=x=>x&&x.status!=='Rechazado'&&num(x.amount)>0&&/^\d{4}-\d{2}-\d{2}$/.test(String(x.date||''));
const weekday=iso=>(new Date(`${iso}T12:00:00`).getDay()+6)%7; // lunes = 0
function shiftOf(x){const s=String(x.shift||'').trim().toUpperCase().replace(/^TURNO\s*/,'');return SHIFTS.includes(s[0])?s[0]:''}
function prevMonth(month,back=1){const [y,m]=month.split('-').map(Number);const d=new Date(y,m-1-back,1);return `${d.getFullYear()}-${pad(d.getMonth()+1)}`}

function analyze(shortages,employees,month){
  const all=(shortages||[]).filter(counts);
  const list=all.filter(x=>x.date.slice(0,7)===month);
  const prev=all.filter(x=>x.date.slice(0,7)===prevMonth(month));
  const sum=l=>l.reduce((t,x)=>t+num(x.amount),0);
  const total=sum(list),prevTotal=sum(prev);
  const recovered=list.filter(x=>x.status==='Recuperado');
  const open=list.filter(x=>['Pendiente','En revisión'].includes(x.status));
  const names=new Map((employees||[]).map(e=>[e.id,e]));
  const months=[3,2,1,0].map(b=>prevMonth(month,b));

  // Por persona: monto y casos del mes, y casos de los últimos 4 meses.
  const people=new Map();
  all.filter(x=>months.includes(x.date.slice(0,7))).forEach(x=>{
    const id=x.employeeId||'';
    if(!people.has(id)){const e=names.get(id);people.set(id,{employeeId:id,name:e?.name||'Sin asignar',area:e?.area||'',shift:e?.shift||'',amount:0,count:0,history:months.map(()=>0),historyAmount:months.map(()=>0),shifts:{}})}
    const p=people.get(id),i=months.indexOf(x.date.slice(0,7));
    p.history[i]++;p.historyAmount[i]+=num(x.amount);
    if(i===3){p.amount+=num(x.amount);p.count++;const s=shiftOf(x);if(s)p.shifts[s]=(p.shifts[s]||0)+1}
  });
  const ranking=[...people.values()].filter(p=>p.count>0).sort((a,b)=>b.amount-a.amount||b.count-a.count||a.name.localeCompare(b.name));
  ranking.forEach(p=>{p.before=p.history.slice(0,3).reduce((t,v)=>t+v,0);p.alert=p.count>=ALERT_AT});

  // Turno × día de la semana.
  const grid=SHIFTS.map(s=>({shift:s,days:DAYS.map(()=>({amount:0,count:0}))}));
  list.forEach(x=>{const s=SHIFTS.indexOf(shiftOf(x));if(s<0)return;const c=grid[s].days[weekday(x.date)];c.amount+=num(x.amount);c.count++});
  const byShift=grid.map(g=>({shift:g.shift,amount:g.days.reduce((t,c)=>t+c.amount,0),count:g.days.reduce((t,c)=>t+c.count,0)}));
  const byDay=DAYS.map((d,i)=>({day:d,amount:list.filter(x=>weekday(x.date)===i).reduce((t,x)=>t+num(x.amount),0),count:list.filter(x=>weekday(x.date)===i).length}));
  const topShift=byShift.filter(x=>x.amount>0).sort((a,b)=>b.amount-a.amount)[0]||null;
  const topDay=byDay.filter(x=>x.amount>0).sort((a,b)=>b.amount-a.amount)[0]||null;
  const maxCell=Math.max(0,...grid.flatMap(g=>g.days.map(c=>c.amount)));

  return {month,total,count:list.length,prevTotal,change:total-prevTotal,
    recovered:sum(recovered),recoveredCount:recovered.length,open:sum(open),openCount:open.length,
    ranking,grid,maxCell,topShift,topDay,byDay,months,
    unassigned:list.filter(x=>!shiftOf(x)).length,
    alerts:ranking.filter(p=>p.alert&&p.employeeId),list:list.slice().sort((a,b)=>b.date.localeCompare(a.date))};
}

const api={DAYS,SHIFTS,ALERT_AT,weekday,shiftOf,prevMonth,analyze};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.ShortagesAnalysisCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
