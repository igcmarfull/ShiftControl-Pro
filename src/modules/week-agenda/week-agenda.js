(function(){
'use strict';

/* La semana (solo administrador): los próximos 7 días en una agenda.
   Pagos, mantenciones, documentos que vencen, plazos de fiscalizaciones, feriados, solicitudes,
   ausencias, cuándo pedir combustible y la dotación planificada de cada día. Lo vencido y lo que no puede
   esperar va arriba en «Lo más urgente». No guarda nada: todo sale de los otros módulos.
   Cálculos en week-agenda-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const W=()=>window.WeekAgendaCalc;
const appState=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const pad=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const dm=iso=>`${iso.slice(8,10)}-${iso.slice(5,7)}`;
const WD=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const wd=iso=>WD[new Date(`${iso}T12:00:00`).getDay()];
const LEGEND=[['todo','Mis pendientes'],['fuel','Combustible'],['pay','Pagos'],['due','Vencimientos y feriados'],['people','Personas']];

function gather(){
  const st=appState()||{},t=today();
  let payments=[],docs=[],fuel=[];
  try{payments=W().months(t).flatMap(m=>window.PaymentsCalc?.events?.(st,m,t)||[])}catch(_e){}
  try{docs=(window.ExpiriesCalc?.collect?.({state:st,today:t,horizon:7})?.items||[]).map(x=>({title:x.title,name:x.name,date:x.date}))}catch(_e){}
  try{
    const FR=window.FuelReportCalc;
    if(FR){
      const orderDays=Number(st.settings?.fuelOrderDays)>0?Number(st.settings.fuelOrderDays):2.5;
      const au=FR.autonomy((st.tankReadings||[]).filter(Boolean),{orderDays});
      fuel=W().fuelOrderDates(au.tanks.filter(x=>x.product!=='KERO'&&x.days!==null).map(x=>({label:FR.productName?.(x.product)||x.label,days:x.days})),au.date,orderDays);
    }
  }catch(_e){}
  let todos=[];
  try{todos=window.TodosUI?.forWeek?.()||[]}catch(_e){}
  return W().build({state:st,today:t,payments,docs,fuel,todos});
}

function dayHtml(d){
  const ev=d.events.map(e=>`<button type="button" class="wk-ev ${e.kind}" data-wk-go="${esc(e.view||'')}"><b>${esc(e.title)}</b>${e.detail||e.amount?`<small>${esc([e.detail,e.amount?money(e.amount):''].filter(Boolean).join(' · '))}</small>`:''}</button>`).join('');
  const s=d.staff;
  return `<div class="wk-day${d.today?' today':''}"><div class="wk-dh"><b>${esc(d.label)}</b><span title="Personas con turno planificado">${s.total?`${s.total} en turno`:'sin planificar'}</span></div>
    <div class="wk-evs">${ev||'<p class="wk-none">Nada agendado</p>'}</div></div>`;
}
function urgentHtml(w){
  const list=w.urgent.slice(0,8);
  const body=list.length?list.map(u=>`<div class="wk-u ${u.rank===0?'bad':'warn'}"><span class="wk-k ${u.kind}" aria-hidden="true"></span><div><b>${esc(u.title)}</b>${u.detail?`<small>${esc(u.detail)}</small>`:''}</div>${u.view?`<button type="button" class="btn" data-wk-go="${esc(u.view)}">Ver</button>`:''}</div>`).join('')
    :'<p class="wk-ok">Nada vencido ni urgente.</p>';
  return `<div class="sx-card"><h3>Lo más urgente</h3>${body}${w.urgent.length>8?`<p class="wk-none">Y ${w.urgent.length-8} más.</p>`:''}</div>`;
}
function moneyHtml(w){
  const body=w.money.length?w.money.map(m=>`<div class="wk-m"><span>${esc(dm(m.date))}</span><b>${esc(m.name)}${m.suggest?' <em>(sugerido)</em>':''}</b><i>${money(m.amount)}</i></div>`).join(''):'<p class="wk-none">No hay pagos con monto esta semana.</p>';
  return `<div class="sx-card"><h3>Dinero que sale</h3>${body}<div class="wk-mt"><span>Total de la semana</span><b>${money(w.moneyTotal)}</b></div><p class="wk-note">Del Calendario de pagos, sin lo ya pagado.</p></div>`;
}
function staffHtml(w){
  const max=Math.max(1,...w.days.map(d=>d.staff.total));
  const bars=w.days.map(d=>`<div class="wk-b${w.staff.low?.date===d.date?' low':''}"><i style="height:${Math.round(d.staff.total/max*100)}%"></i><b>${d.staff.total||'—'}</b><small>${esc(d.label.split(' ')[0])}</small></div>`).join('');
  const off=w.days.flatMap(d=>d.staff.off.map(o=>`${o.name.split(' ')[0]} (${o.code==='V'?'vacaciones':o.code==='L'?'licencia':'permiso'})`));
  const uniq=[...new Set(off)];
  const notes=[w.staff.low?`El ${esc(wd(w.staff.low.date))} es el día con menos gente (${w.staff.low.staff.total}).`:'',
    w.staff.unplanned.length&&w.staff.unplanned.length<7?`Sin planificar: ${esc(w.staff.unplanned.map(dm).join(', '))}.`:w.staff.unplanned.length===7?'La semana todavía no está planificada.':'',
    uniq.length?`Fuera: ${esc(uniq.slice(0,6).join(', '))}${uniq.length>6?'…':''}.`:''].filter(Boolean);
  return `<div class="sx-card"><h3>Dotación</h3><div class="wk-bars" role="img" aria-label="Personas con turno cada día">${bars}</div>${notes.map(n=>`<p class="wk-note">${n}</p>`).join('')}</div>`;
}
function render(){
  const root=$('semanaRoot');
  if(!root||!$('semana')?.classList.contains('active'))return;
  if(!isAdmin()||!W()){root.innerHTML='<div class="sx"><div class="sx-card"><div class="sx-empty">Solo administración.</div></div></div>';return}
  const w=gather();
  const legend=LEGEND.map(([k,l])=>`<span><i class="wk-k ${k}"></i>${esc(l)} <b>${w.counts[k]||0}</b></span>`).join('');
  root.innerHTML=`<div class="sx wk"><div class="sx-head"><div><h1>La semana</h1><p>Del ${esc(wd(w.today))} ${Number(w.today.slice(8,10))} al ${esc(wd(w.end))} ${Number(w.end.slice(8,10))}: pagos, vencimientos, personas y combustible en una sola vista.</p></div></div>
    <div class="wk-leg">${legend}</div>
    <div class="wk-days">${w.days.map(dayHtml).join('')}</div>
    <div class="wk-cards">${urgentHtml(w)}${moneyHtml(w)}${staffHtml(w)}</div></div>`;
}

document.addEventListener('click',event=>{
  const t=event.target.closest('#semana [data-wk-go]');
  if(!t||!t.dataset.wkGo)return;
  const view=t.dataset.wkGo;
  if(typeof window.showView==='function'&&document.getElementById(view))window.showView(view);
});

function init(){
  const section=$('semana');
  if(!section||section.dataset.wkReady)return;
  section.dataset.wkReady='1';
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was)render();was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__wk){
    const wrapped=function(){const out=previous.apply(this,arguments);try{if(section.classList.contains('active'))render()}catch(_e){}return out};
    wrapped.__wk=true;window.renderAll=wrapped;
  }
}
window.WeekAgendaUI={init,render,gather};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
