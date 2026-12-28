(function(){
'use strict';

/* ¿Cuándo hay más pega? (dentro de Análisis de ventas, solo administrador).
   Al subir el reporte del POS, sales-analysis.js llama a store(): se guarda en state.salesHourly solo el número de
   ventas por hora de cada día. Con eso se dibuja un mapa de calor día × hora y, con la planificación, cuántas ventas
   por hora le tocan a cada persona en cada turno. El cálculo está en sales-hourly-calc.js. */

const PREFS_KEY='shiftcontrol.salesHourly.prefs';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fmt=n=>Math.round(Number(n)||0).toLocaleString('es-CL');
const per=n=>Number(n)>=10?fmt(n):fmt1(n);
const ventas=n=>`${n} venta${n==='1'?'':'s'}`;
const fmt1=n=>{const v=Math.round((Number(n)||0)*10)/10;return v.toLocaleString('es-CL',{maximumFractionDigits:1})};
const pad=n=>String(n).padStart(2,'0');
const dm=iso=>{const [,m,d]=String(iso||'').split('-');return `${d}-${m}`};
const C=()=>window.SalesHourlyCalc;
const appState=()=>window.ShiftControlState?.get?.()||window.state||{};
const DOW_LONG={0:'domingos',1:'lunes',2:'martes',3:'miércoles',4:'jueves',5:'viernes',6:'sábados'};
const WEEKS=[[8,'8 semanas'],[4,'4 semanas'],[0,'Todo']];
const AREAS=[['ISLA','Isla'],['TIENDA','Tienda'],['','Todas']];
const SHIFT_DEF=[['B','M','Mañana'],['C','T','Tarde'],['A','N','Noche']];

const S={weeks:8,area:'ISLA',message:''};
try{const p=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}');if([8,4,0].includes(p.weeks))S.weeks=p.weeks;if(['ISLA','TIENDA',''].includes(p.area))S.area=p.area}catch{}
function savePrefs(){try{localStorage.setItem(PREFS_KEY,JSON.stringify({weeks:S.weeks,area:S.area}))}catch{}}

function todayIso(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}

/* Guarda el conteo por hora del archivo recién leído. Devuelve {added, updated} o null. */
function store(transactions){
  const st=appState();
  if(!C()||!st)return null;
  const fresh=C().countsFrom(transactions,todayIso());
  if(!Object.keys(fresh).length)return {added:0,updated:0};
  const result=C().merge(st.salesHourly,fresh);
  let changed=false;
  if(result.added||result.updated){st.salesHourly=result.value;changed=true}
  // Monto vendido por hora para «¿Cuánto cuesta cada turno?» (shift-cost.js). Si falla, el conteo queda igual.
  try{
    const A=window.ShiftCostCalc;
    if(A){const m=C().merge(st.salesHourlyAmount,A.amountsFrom(transactions,todayIso()));if(m.added||m.updated){st.salesHourlyAmount=m.value;changed=true}}
  }catch(error){console.error(error)}
  if(changed)window.ShiftControlState?.save?.();
  const n=result.added+result.updated;
  S.message=n?`Se sumaron ${n} día${n===1?'':'s'} al mapa de ventas por hora.`:'';
  return result;
}

function schedule(){
  const sched=window.ShiftSchedule;
  return SHIFT_DEF.map(([code,letter,name])=>{
    const p=sched?.parse?sched.parse(code):{start:{A:1380,B:420,C:900}[code],end:{A:420,B:900,C:1380}[code]};
    const hh=m=>pad(Math.floor(m/60)%24);
    return {code,letter,name,start:p.start,end:p.end,range:`${hh(p.start)}–${hh(p.end)}`};
  });
}

function compute(){
  const st=appState();
  const h=C()?.heat(st.salesHourly||{},{weeks:S.weeks});
  if(!h)return null;
  const list=C().shifts(st,h,schedule(),{area:S.area});
  return {h,list,best:C().busiest(list)};
}

/* 0 = sin ventas, 1..7 = escalones de la rampa azul. null = sin datos ese día. */
function level(value,max){
  if(value===null)return 'x';
  if(!value||!max)return 0;
  return Math.min(7,Math.max(1,Math.ceil(value/max*7)));
}

function seg(name,options,current){
  return `<div class="sh-seg" role="group">${options.map(([value,label])=>`<button type="button" class="${String(value)===String(current)?'on':''}" data-sh-${name}="${esc(value)}" aria-pressed="${String(value)===String(current)}">${esc(label)}</button>`).join('')}</div>`;
}

function emptyHtml(){
  return `<section class="sh" id="salesHourly"><div class="sh-head"><h2>¿Cuándo hay más pega?</h2>
    <p>Cuando subas el reporte de transacciones, aquí aparece un mapa con las ventas promedio por día y hora, y cuántas ventas por hora le tocan a cada persona en cada turno según la planificación. Se guarda solo el número y el monto de ventas por hora, sin clientes ni RUT.</p></div>
    <div class="sh-empty">Todavía no hay ventas por hora guardadas.</div></section>`;
}

function kpisHtml(data){
  const {h,best}=data;
  const D=C().DOW;
  const peak=h.peak;
  let bestLabel='Sin planificación',bestSub='No hay turnos planificados en esas fechas';
  if(best){
    let days=D[best.dow];
    if(best.dow===0||best.dow===6){
      const other=best.shift.byDow[best.dow===6?0:6];
      if(other.perPerson!==null&&other.perPerson>=best.perPerson*.9)days='sáb y dom';
    }
    bestLabel=`${best.shift.letter} ${days}`;
    bestSub=`${per(best.perPerson)} ventas/h por persona`;
  }
  const calmEnd=(h.calm.hour+3)%24;
  const k=(label,value,sub,cls='')=>`<div class="sh-k"><span>${label}</span><b class="${cls}">${esc(value)}</b><small>${esc(sub)}</small></div>`;
  return `<div class="sh-kpis">
    ${k('Datos',`${h.weeks} semana${h.weeks===1?'':'s'}`,`${dm(h.from)} al ${dm(h.to)} · ${fmt(h.sales)} ventas`)}
    ${k('Hora más cargada',peak?`${D[peak.dow]} ${peak.hour}–${peak.hour+1} h`:'—',peak?`${ventas(fmt(peak.value))} por hora`:'',peak?'warm':'')}
    ${k('Turno más exigido',bestLabel,bestSub,best?'warm':'')}
    ${k('Más tranquilo',`${h.calm.hour}–${calmEnd||24} h`,`${ventas(fmt1(h.calm.value))} por hora en promedio`,'calm')}
  </div>`;
}

function gridHtml(data){
  const {h,list}=data;
  const D=C().DOW;
  const hours=Array.from({length:24},(_,i)=>i);
  const head=`<div class="sh-lab"></div>${hours.map(i=>`<div class="sh-hh">${i%3===0?`${i}h`:''}</div>`).join('')}`;
  const rows=C().ORDER.map(dow=>`<div class="sh-lab">${D[dow]}</div>${hours.map(hour=>{
    const v=h.grid[dow][hour];
    const tip=v===null?`${D[dow]} ${pad(hour)}:00 · sin datos`:`${D[dow]} ${pad(hour)}:00–${pad(hour+1)}:00 · ${fmt1(v)} ventas (promedio de ${h.days[dow]} ${DOW_LONG[dow]})`;
    return `<div class="sh-c l${level(v,h.max)}" data-tip="${esc(tip)}"></div>`;
  }).join('')}`).join('');
  const starts=new Map(list.map(s=>[Math.floor(s.start/60),s]));
  const owner=hour=>list.find(s=>s.hours.includes(hour));
  const band=`<div class="sh-lab">turno</div>${hours.map(hour=>{
    const s=starts.get(hour);
    const o=owner(hour);
    const tip=o?`${o.name} (${o.letter}, ${o.range}) · ${o.people!==null?`${fmt1(o.people)} persona${o.people===1?'':'s'} en promedio`:'sin planificación'}`:'';
    const hot=o&&data.best&&data.best.shift.code===o.code;
    return `<div class="sh-t${hot?' hot':''}" data-tip="${esc(tip)}">${s?`${s.letter}${s.people!==null?` · ${fmt1(s.people)}`:''}`:''}</div>`;
  }).join('')}`;
  const legend=`<div class="sh-leg"><span>0</span>${[1,2,3,4,5,6,7].map(i=>`<i class="sh-c l${i}"></i>`).join('')}<span>${fmt(h.max)} ventas/hora</span></div>`;
  return `<div class="sh-scroll"><div class="sh-grid">${head}${rows}${band}</div></div>${legend}`;
}

function cardsHtml(data){
  const {list,best}=data;
  return `<div class="sh-cards">${list.map(s=>{
    const hot=best&&best.shift.code===s.code;
    let line='Sin planificación para estas fechas';
    if(s.perPerson!==null){
      line=`${fmt1(s.people)} persona${s.people===1?'':'s'} · ${per(s.perPerson)} ventas/h por persona`;
      if(s.weekend!==null&&s.weekday!==null&&s.weekend>s.weekday*1.15)line+=`; <em>sáb y dom ${per(s.weekend)}</em>`;
    }
    return `<div class="sh-card${hot?' hot':''}"><b>${esc(s.name)} (${s.letter}, ${s.range})</b><small>${line}</small></div>`;
  }).join('')}</div>`;
}

function tableHtml(data){
  const {h}=data;
  const D=C().DOW;
  return `<details class="sh-tv"><summary>Ver como tabla</summary><div class="sh-tw"><table><thead><tr><th>Hora</th>${C().ORDER.map(d=>`<th>${D[d]}</th>`).join('')}</tr></thead>
    <tbody>${Array.from({length:24},(_,hour)=>`<tr><td>${pad(hour)}:00</td>${C().ORDER.map(dow=>{const v=h.grid[dow][hour];return `<td>${v===null?'—':fmt1(v)}</td>`}).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}

function html(){
  if(!C())return '';
  const data=compute();
  if(!data)return emptyHtml();
  return `<section class="sh" id="salesHourly"><div class="sh-head"><h2>¿Cuándo hay más pega?</h2>
    <p>Ventas promedio por día y hora, de los reportes del POS que has subido (se guarda solo el conteo y el monto por hora, sin clientes ni RUT). Abajo, cuántas personas hay en cada turno según la planificación.</p></div>
    ${S.message?`<div class="sh-msg">${esc(S.message)}</div>`:''}
    ${kpisHtml(data)}
    <div class="sh-box"><div class="sh-bh"><div><h3>Ventas por hora (promedio)</h3><small>Más intenso = más ventas · toca o pasa el mouse sobre un cuadro para ver el número</small></div>
      <div class="sh-ctl">${seg('weeks',WEEKS,S.weeks)}<label class="sh-ctl-l">Personas de ${seg('area',AREAS,S.area)}</label></div></div>
      <div class="sh-plot">${gridHtml(data)}<div class="sh-tip" hidden></div></div>
      ${cardsHtml(data)}${tableHtml(data)}</div></section>`;
}

function rerender(){
  const el=document.getElementById('salesHourly');
  if(el)el.outerHTML=html();
}

function onClick(event){
  const w=event.target.closest('[data-sh-weeks]');
  if(w){S.weeks=Number(w.dataset.shWeeks);savePrefs();rerender();return}
  const a=event.target.closest('[data-sh-area]');
  if(a){S.area=a.dataset.shArea;savePrefs();rerender();return}
  if(event.target.closest('#salesHourly [data-tip]'))onOver(event);
}
function onOver(event){
  const cell=event.target.closest?.('#salesHourly [data-tip]');
  const plot=event.target.closest?.('#salesHourly .sh-plot');
  const tip=plot?.querySelector('.sh-tip');
  if(!tip)return;
  if(!cell||!cell.dataset.tip){tip.hidden=true;return}
  tip.textContent=cell.dataset.tip;
  tip.hidden=false;
  const pr=plot.getBoundingClientRect(),cr=cell.getBoundingClientRect();
  const left=Math.min(Math.max(0,cr.left-pr.left+cr.width/2-tip.offsetWidth/2),pr.width-tip.offsetWidth);
  tip.style.left=`${left}px`;
  tip.style.top=`${cr.top-pr.top-tip.offsetHeight-8}px`;
}
function onLeave(event){
  if(event.target.closest?.('#salesHourly .sh-plot')&&!event.relatedTarget?.closest?.('#salesHourly .sh-plot')){
    const tip=document.querySelector('#salesHourly .sh-tip');if(tip)tip.hidden=true;
  }
}

let bound=false;
function bind(){
  if(bound)return;
  const section=document.getElementById('salesAnalysis');
  if(!section)return;
  bound=true;
  section.addEventListener('click',onClick);
  section.addEventListener('mouseover',onOver);
  section.addEventListener('mouseout',onLeave);
}

window.SalesHourlyUI={html,store,bind,compute,state:S,schedule};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind);
else bind();
})();
