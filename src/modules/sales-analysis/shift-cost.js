(function(){
'use strict';

/* ¿Cuánto cuesta cada turno? (dentro de Análisis de ventas, debajo de «¿Cuándo hay más pega?», solo administrador).
   Sueldos de cada turno según la planificación contra las ventas de ese turno (conteo y monto por hora que guarda
   sales-hourly.js al subir el reporte del POS). El cálculo está en shift-cost-calc.js. Si algo falla, no se muestra. */

const PREFS_KEY='shiftcontrol.shiftCost.prefs';
const SIM_KEY='shiftcontrol.rolPlanning.prefs';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fmt=n=>Math.round(Number(n)||0).toLocaleString('es-CL');
const fmt1=n=>(Math.round((Number(n)||0)*10)/10).toLocaleString('es-CL',{maximumFractionDigits:1});
const money=n=>`$ ${fmt(n)}`;
const big=n=>{const v=Number(n)||0;return v>=1e6?`$ ${(Math.round(v/1e5)/10).toLocaleString('es-CL')} M`:money(v)};
const pct=n=>`${(Math.round((Number(n)||0)*10)/10).toLocaleString('es-CL')} %`;
const C=()=>window.ShiftCostCalc;
const H=()=>window.SalesHourlyCalc;
const appState=()=>window.ShiftControlState?.get?.()||window.state||{};
const DOW_LONG=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const WEEKS=[[8,'8 semanas'],[4,'4 semanas'],[0,'Todo']];
const AREAS=[['ISLA','Isla'],['TIENDA','Tienda'],['','Todas']];

const S={weeks:8,area:'ISLA',base:0,aportes:6};
try{
  const p=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}');
  if([8,4,0].includes(p.weeks))S.weeks=p.weeks;
  if(['ISLA','TIENDA',''].includes(p.area))S.area=p.area;
  if(Number(p.base)>0)S.base=Number(p.base);
  if(Number(p.aportes)>=0&&Number(p.aportes)<=40)S.aportes=Number(p.aportes);
}catch{}
function savePrefs(){try{localStorage.setItem(PREFS_KEY,JSON.stringify({weeks:S.weeks,area:S.area,base:S.base,aportes:S.aportes}))}catch{}}

/* Sueldo base: el que puso aquí, o el del simulador de Planificación rol, o el mínimo. */
function base(){
  if(S.base>0)return S.base;
  try{const g=JSON.parse(localStorage.getItem(SIM_KEY)||'{}').sim||{};if(Number(g.sueldoJornada)>0)return Number(g.sueldoJornada)}catch{}
  return C().IMM;
}

function compute(){
  const st=appState();
  const schedule=window.SalesHourlyUI?.schedule?.();
  if(!schedule||!H())return null;
  const cost=C().monthlyCost({base:base(),aportes:S.aportes});
  return C().compute({H:H(),state:st,stored:st.salesHourly||{},amounts:st.salesHourlyAmount||{},schedule,weeks:S.weeks,area:S.area,cost});
}

function seg(name,options,current){
  return `<div class="sh-seg" role="group">${options.map(([value,label])=>`<button type="button" class="${String(value)===String(current)?'on':''}" data-sc-${name}="${esc(value)}" aria-pressed="${String(value)===String(current)}">${esc(label)}</button>`).join('')}</div>`;
}

function level(value,max){
  if(value===null||!max)return 'x';
  return Math.min(5,Math.max(1,Math.ceil(value/max*5)));
}

function controlsHtml(d){
  const c=d.cost;
  return `<div class="sc-ctl">
    <label class="sc-in"><span>Sueldo base</span><input type="text" inputmode="numeric" data-sc-input="base" value="${esc(fmt(base()))}" aria-label="Sueldo base mensual"></label>
    <label class="sc-in sm"><span>Aportes del empleador</span><span class="sc-pct"><input type="text" inputmode="decimal" data-sc-input="aportes" value="${esc(String(S.aportes).replace('.',','))}" aria-label="Aportes del empleador en porcentaje"><em>%</em></span></label>
    <div class="sc-eq">${money(c.base)} + ${money(c.grat)} gratificación + ${money(c.aportes)} aportes = <b>${money(c.total)} al mes</b> por persona ÷ ${fmt1(C().SHIFTS_PER_MONTH)} turnos = <b>${money(c.shift)} por turno</b></div>
    <div class="sh-ctl">${seg('weeks',WEEKS,S.weeks)}<label class="sh-ctl-l">Personas de ${seg('area',AREAS,S.area)}</label></div>
  </div>`;
}

function kpisHtml(d){
  const t=d.total;
  const worst=d.ranked[0];
  const k=(label,value,sub,cls='')=>`<div class="sh-k"><span>${label}</span><b class="${cls}">${esc(value)}</b><small>${esc(sub)}</small></div>`;
  return `<div class="sh-kpis">
    ${k('Sueldos de esos turnos',big(t.totalCost),`${fmt(t.n)} turnos planificados con ventas`)}
    ${k('Ventas',`${fmt(t.totalSales)}`,d.withAmount&&t.totalAmount?`${big(t.totalAmount)} vendidos`:'Sube un reporte nuevo para ver los montos')}
    ${k('Sueldo por venta',t.perSale===null?'—':money(t.perSale),t.share!==null?`${pct(t.share)} de lo vendido`:'lo que pagas en sueldos por cada venta')}
    ${k('Turno más caro',worst?`${worst.shift.letter} ${H().DOW[worst.dow]}`:'—',worst?`${money(worst.perSale)} por venta · ${fmt1(worst.people)} pers.`:'',worst?'warm':'')}
  </div>`;
}

function tip(r,c){
  if(!c.n)return `${r.name} ${c.dow===null?'':DOW_LONG[c.dow]} · sin planificación`;
  const where=c.dow===null?`${r.name}, todos los días`:`${r.name} del ${DOW_LONG[c.dow]}`;
  return `${where} (promedio de ${c.n}): ${fmt1(c.people)} persona${c.people===1?'':'s'}, ${money(c.cost)} en sueldos, ${fmt(c.sales)} ventas${c.amount!==null?` por ${money(c.amount)}`:''}. ${c.perSale!==null?`${money(c.perSale)} por venta`:''}${c.share!==null?`, ${pct(c.share)} de lo vendido`:''}.`;
}

function tableHtml(d){
  const order=H().ORDER;
  const cellHtml=(r,c,avg)=>{
    if(!c.n)return `<td class="sc-c lx" title="${esc(tip(r,c))}"><b>—</b></td>`;
    return `<td class="sc-c l${avg?'a':level(c.perSale,d.max)}" title="${esc(tip(r,c))}"><b>${c.perSale===null?'—':money(c.perSale)}</b><small>${fmt1(c.people)} pers · ${fmt(c.sales)} vtas</small></td>`;
  };
  const rows=d.rows.map(r=>`<tr><th scope="row"><b>${esc(r.name)}</b><small>${esc(r.letter)} · ${esc(r.range)} h</small></th>${order.map(dow=>cellHtml(r,r.byDow[dow])).join('')}${cellHtml(r,r.all,true)}</tr>`).join('');
  return `<div class="sc-tw"><table class="sc-t"><thead><tr><th>Sueldo por venta</th>${order.map(dow=>`<th>${H().DOW[dow]}</th>`).join('')}<th>Promedio</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="sc-leg"><span>barato</span>${[1,2,3,4,5].map(i=>`<i class="sc-c l${i}"></i>`).join('')}<span>caro</span><small>Más oscuro = pagas más sueldo por cada venta. Toca o pasa el mouse sobre un cuadro para ver el detalle.</small></div>`;
}

function saveHtml(d){
  if(!d.save.length)return `<div class="sc-save"><h3>Dónde podrías ahorrar</h3><p class="sc-none">Ningún turno tiene 2 o más personas con pocas ventas. Bien ajustado.</p></div>`;
  const items=d.save.map(c=>{
    const night=c.shift.code==='A';
    return `<li><b>${esc(c.shift.name)} del ${DOW_LONG[c.dow]}</b>: ${fmt1(c.people)} personas para ${fmt(c.sales)} ventas (${money(c.perSale)} por venta).
      Con 1 persona menos ahorras <b>${money(c.monthly)} al mes</b>${c.perSaleWith!==null?` y quedaría en ${money(c.perSaleWith)} por venta`:''}.${night?' <em>Ojo: de noche, quedarse sola tiene riesgo de asalto.</em>':''}</li>`;
  }).join('');
  const week=C().SHIFTS_PER_MONTH/C().WEEKS_PER_MONTH;
  return `<div class="sc-save"><h3>Dónde podrías ahorrar</h3><ol>${items}</ol>
    <p class="sc-note">Un turno menos a la semana son ${fmt1(C().WEEKS_PER_MONTH)} turnos al mes. Recién con unos ${fmt1(week)} turnos menos a la semana te sobra una persona de jornada completa; antes de eso, el ahorro está en no pagar turnos extra ni reemplazos. Pruébalo en Planificación rol → ¿Cuánta gente necesito?</p></div>`;
}

function html(){
  try{
    if(!C()||!H())return '';
    const d=compute();
    if(!d)return '';
    const head=`<div class="sh-head"><h2>¿Cuánto cuesta cada turno?</h2>
      <p>Lo que pagas en sueldos en cada turno (personas de la planificación × costo de un turno) contra lo que se vende en ese turno, según los reportes del POS. Sirve para ver dónde sobra gente y dónde falta.</p></div>`;
    if(!d.total.n)return `<section class="sh sc" id="shiftCost">${head}${controlsHtml(d)}<div class="sh-empty">No hay turnos planificados en las fechas con ventas guardadas. Revisa la Planificación o el área elegida.</div></section>`;
    return `<section class="sh sc" id="shiftCost">${head}${controlsHtml(d)}${kpisHtml(d)}
      <div class="sh-box">${tableHtml(d)}</div>${saveHtml(d)}
      <p class="sc-foot">El costo usa la jornada de ${C().WEEK_HOURS} h semanales y turnos de ${fmt1(C().SHIFT_HOURS)} h pagadas, sin horas extra ni pago de domingos. Los montos son del reporte del POS que subiste (con IVA). Es una estimación: revisa los aportes con tu contador.</p></section>`;
  }catch(error){console.error(error);return ''}
}

// Se dibuja después del evento: al cambiar un campo, quitarlo de la página dispara otro «change» al perder el foco.
let pending=false;
function rerender(){
  if(pending)return;
  pending=true;
  setTimeout(()=>{pending=false;const el=document.getElementById('shiftCost');if(el)el.outerHTML=html()},0);
}

const parseNum=v=>Number(String(v||'').replace(/[^\d,]/g,'').replace(',','.'));
function onClick(event){
  const w=event.target.closest('[data-sc-weeks]');
  if(w){S.weeks=Number(w.dataset.scWeeks);savePrefs();rerender();return}
  const a=event.target.closest('[data-sc-area]');
  if(a){S.area=a.dataset.scArea;savePrefs();rerender()}
}
function onChange(event){
  const input=event.target.closest?.('[data-sc-input]');
  if(!input)return;
  const v=parseNum(input.value);
  if(input.dataset.scInput==='base'){if(v>0)S.base=Math.round(v)}
  else if(v>=0&&v<=40)S.aportes=v;
  savePrefs();rerender();
}

let bound=false;
function bind(){
  if(bound)return;
  const section=document.getElementById('salesAnalysis');
  if(!section)return;
  bound=true;
  section.addEventListener('click',onClick);
  section.addEventListener('change',onChange);
}

window.ShiftCostUI={html,compute,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind);
else bind();
})();
