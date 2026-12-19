(function(){
'use strict';

/* Análisis de faltantes de caja (Finanzas → Faltantes de caja → «Análisis»,
   solo administrador): totales del mes, ranking por persona con los últimos
   4 meses, mapa turno × día de la semana y aviso cuando alguien llega a 3
   faltantes en el mes (también en la Bandeja ADMIN). Solo lee
   ShortageModule; el mes es el de Finanzas (#financeMonth). Cálculo en
   shortages-analysis-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.ShortagesAnalysisCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const money=n=>'$'+Math.round(Number(n)||0).toLocaleString('es-CL');
const shortMoney=n=>n>=1e6?`$${(n/1e6).toLocaleString('es-CL',{maximumFractionDigits:1})}M`:n>=1000?`$${Math.round(n/1000)}k`:money(n);
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const monthName=m=>MONTHS[Number(m.slice(5,7))-1];
const DAY_FULL={Lun:'Lunes',Mar:'Martes','Mié':'Miércoles',Jue:'Jueves',Vie:'Viernes','Sáb':'Sábado',Dom:'Domingo'};
const SHIFT_NAME={A:'mañana',B:'tarde',C:'noche'};
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const WARN='<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17.5v.01"/>';
const initials=name=>String(name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase();
const dmw=iso=>{const d=new Date(`${iso}T12:00:00`);return `${pad(d.getDate())}-${pad(d.getMonth()+1)} ${['dom','lun','mar','mié','jue','vie','sáb'][d.getDay()]}`};
const STATUS_TONE={Recuperado:'ok',Pendiente:'warn','En revisión':'info'};

const S={mode:'list'};
const panel=()=>document.querySelector('[data-finance-panel="shortages"]');
const month=()=>{const v=$('financeMonth')?.value;return /^\d{4}-\d{2}$/.test(v||'')?v:today().slice(0,7)};
const data=()=>Calc().analyze(window.ShortageModule?.getAll?.()||state()?.cashShortages||[],state()?.employees||[],month());
const shiftLabel=e=>e?.shift?`turno ${e.shift}`:'';

function ensureUi(){
  const p=panel();if(!p||p.dataset.faReady)return p;
  p.dataset.faReady='1';
  const head=p.querySelector('.finance-module-head');
  const bar=document.createElement('div');
  bar.className='sx-seg fa-views';
  bar.innerHTML='<button type="button" data-fa-mode="list" class="on">Lista</button><button type="button" data-fa-mode="analysis">Análisis</button>';
  const rootEl=document.createElement('div');
  rootEl.id='shortageAnalysisRoot';rootEl.className='sx fa';rootEl.hidden=true;
  if(head)head.after(bar,rootEl);else p.prepend(bar,rootEl);
  p.addEventListener('click',onClick);
  return p;
}
function setMode(mode){
  S.mode=mode;
  const p=ensureUi();if(!p)return;
  p.querySelectorAll('[data-fa-mode]').forEach(b=>b.classList.toggle('on',b.dataset.faMode===mode));
  // La clase en el panel oculta la lista (ver «8. Análisis de faltantes» en ui-estacion.css).
  const analysis=mode==='analysis';
  p.classList.toggle('fa-on',analysis);
  const r=$('shortageAnalysisRoot');if(r)r.hidden=!analysis;
  if(analysis)render();
}

function render(){
  const el=$('shortageAnalysisRoot');
  if(!el||el.hidden||!Calc()||!isAdmin())return;
  const a=data(),name=monthName(a.month),prevName=monthName(Calc().prevMonth(a.month));
  if(!a.count){
    el.innerHTML=`<div class="sx-card"><div class="sx-empty"><span class="sx-ico ok">${svg('<path d="m5 12 5 5 9-10"/>')}</span><b>Sin faltantes en ${name}</b>${a.prevTotal?`En ${prevName} hubo ${money(a.prevTotal)}.`:'Cuando se registre uno, aquí verás quién, en qué turno y qué día se repiten.'}</div></div>`;
    return;
  }
  const emp=new Map((state()?.employees||[]).map(e=>[e.id,e]));
  const ch=a.change;
  const kpis=`<div class="sx-kpis">
    <div class="sx-kpi bad"><small>Faltantes del mes</small><b>${money(a.total)}</b><span>${a.count} caso${a.count===1?'':'s'}${a.prevTotal||ch?` · <em class="${ch>0?'fa-up':'fa-dn'}">${ch>0?'+':ch<0?'−':''}${money(Math.abs(ch))} vs ${prevName}</em>`:''}</span></div>
    <div class="sx-kpi ${a.openCount?'warn':''}"><small>Recuperado</small><b>${money(a.recovered)}</b><span>${a.recoveredCount} de ${a.count} casos${a.openCount?` · ${money(a.open)} por resolver`:''}</span></div>
    <div class="sx-kpi ${a.topShift?'warn':''}"><small>Turno con más</small><b>${a.topShift?`${a.topShift.shift} · ${SHIFT_NAME[a.topShift.shift]}`:'—'}</b><span>${a.topShift?`${money(a.topShift.amount)} · ${Math.round(a.topShift.amount/a.total*100)} % del total`:'Sin turno anotado'}</span></div>
    <div class="sx-kpi ${a.topDay?'warn':''}"><small>Día con más</small><b>${a.topDay?DAY_FULL[a.topDay.day]:'—'}</b><span>${a.topDay?`${money(a.topDay.amount)} en ${a.topDay.count} caso${a.topDay.count===1?'':'s'}`:''}</span></div></div>`;
  const alerts=a.alerts.map(p=>{
    const shifts=Object.entries(p.shifts).sort((x,y)=>y[1]-x[1]);
    const same=shifts.length===1?` Los ${p.count} en turno ${shifts[0][0]}.`:shifts.length?` Más en turno ${shifts[0][0]} (${shifts[0][1]}).`:'';
    return `<div class="sx-alert"><span class="sx-ico bad">${svg(WARN)}</span><div><b>${esc(p.name)} lleva ${p.count} faltantes en ${name} (${money(p.amount)})</b>${same} En los 3 meses anteriores tuvo ${p.before}.</div><button class="btn" data-fa-person="${esc(p.employeeId)}">Ver ficha</button></div>`;
  }).join('');
  const max=a.ranking[0]?.amount||1;
  const spark=p=>{const m=Math.max(1,...p.history);return `<span class="fa-sp" title="Casos por mes: ${p.history.join(' · ')}">${p.history.map((v,i)=>`<i class="${i===3?'now':''}" style="height:${4+v/m*20}px"></i>`).join('')}</span>`};
  const rank=a.ranking.map(p=>{const e=emp.get(p.employeeId);return `<button type="button" class="fa-r${p.alert?' bad':''}" ${p.employeeId?`data-fa-person="${esc(p.employeeId)}"`:'disabled'}><span class="fa-av">${esc(initials(p.name))}</span><span class="fa-n"><b>${esc(p.name)}</b><small>${esc([e?.area,shiftLabel(e)].filter(Boolean).join(' · ')||'—')}</small></span><span class="fa-b"><i style="width:${Math.max(3,p.amount/max*100)}%"></i></span><b class="fa-amt">${money(p.amount)}</b><span class="fa-c">${p.count} caso${p.count===1?'':'s'}</span>${spark(p)}</button>`}).join('');
  const D=Calc().DAYS;
  const heat=`<div class="fa-h"><span></span>${D.map(d=>`<span class="hd">${d}</span>`).join('')}${a.grid.map(g=>`<span class="hl">Turno ${g.shift}<small>${SHIFT_NAME[g.shift]}</small></span>${g.days.map((c,i)=>`<span class="hc${c.amount?' on':''}" style="--a:${c.amount?(0.22+c.amount/a.maxCell*0.78).toFixed(2):0}" title="Turno ${g.shift} · ${DAY_FULL[D[i]]}: ${c.count?`${money(c.amount)} en ${c.count} caso${c.count===1?'':'s'}`:'sin faltantes'}">${c.amount?`<b>${shortMoney(c.amount)}</b><small>${c.count} caso${c.count===1?'':'s'}</small>`:''}</span>`).join('')}`).join('')}</div>${a.unassigned?`<p class="sx-sub fa-foot">${a.unassigned} caso${a.unassigned===1?'':'s'} sin turno anotado no aparece${a.unassigned===1?'':'n'} en el mapa.</p>`:''}`;
  const cases=`<div class="sx-tw"><table class="sx-table"><thead><tr><th>Fecha</th><th>Persona</th><th>Turno</th><th class="n">Monto</th><th>Estado</th></tr></thead><tbody>${a.list.map(x=>`<tr><td>${dmw(x.date)}</td><td>${esc(emp.get(x.employeeId)?.name||'Sin asignar')}</td><td>${esc(Calc().shiftOf(x)||'—')}</td><td class="n">${money(Math.abs(Number(x.amount)||0))}</td><td><span class="sx-chip ${STATUS_TONE[x.status]||''}">${esc(x.status||'Pendiente')}</span></td></tr>`).join('')}</tbody></table></div>`;
  el.innerHTML=`${kpis}${alerts}<div class="fa-grid"><div class="sx-card"><div class="sx-ph"><div><h3>Por persona</h3><p class="sx-sub">Monto de ${name}<span class="sx-hide-m"> · barras chicas: casos de los últimos 4 meses</span></p></div></div><div class="fa-rank">${rank}</div></div>
    <div class="sx-card"><div class="sx-ph"><div><h3>Turno × día de la semana</h3><p class="sx-sub">Más oscuro = más plata</p></div></div>${heat}</div></div>
    <div class="sx-card fa-cases"><div class="sx-ph"><div><h3>Casos de ${name}</h3></div></div>${cases}</div>`;
}

function openPerson(id){
  if(window.EmployeeProfile?.open)window.EmployeeProfile.open(id);
  else if(typeof window.openWorkerDrawer==='function')window.openWorkerDrawer(id);
}
function onClick(event){
  const b=event.target.closest('[data-fa-mode],[data-fa-person]');if(!b)return;
  if(b.dataset.faMode)setMode(b.dataset.faMode);
  else if(b.dataset.faPerson)openPerson(b.dataset.faPerson);
}
function open(){
  if(typeof window.showView==='function')window.showView('finance');
  if(typeof window.switchFinanceTab==='function')window.switchFinanceTab('shortages');
  setMode('analysis');
}

function init(){
  if(!ensureUi())return;
  const previous=window.renderFinance;
  if(typeof previous==='function'&&!previous.__fa){
    const wrapped=function(){
      const result=previous.apply(this,arguments);
      try{if(S.mode==='analysis')render()}catch(error){console.warn('[Faltantes]',error)}
      return result;
    };
    wrapped.__fa=true;
    window.renderFinance=wrapped;
  }
}

// Aviso en la Bandeja ADMIN: alguien llegó a 3 faltantes este mes.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(()=>{
  if(!isAdmin()||!Calc())return [];
  const m=today().slice(0,7);
  const a=Calc().analyze(window.ShortageModule?.getAll?.()||state()?.cashShortages||[],state()?.employees||[],m);
  return a.alerts.map(p=>({cat:'money',rank:2,tone:'yellow',icon:'money',title:`${p.name} lleva ${p.count} faltantes en ${monthName(m)}`,
    detail:`${money(p.amount)} en el mes · ${p.before} en los 3 meses anteriores`,tag:'Faltantes',
    actions:[{label:'Ver análisis',js:'ShortagesAnalysisUI.open()',primary:true}]}));
});

window.ShortagesAnalysisUI={init,render,open,setMode,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
