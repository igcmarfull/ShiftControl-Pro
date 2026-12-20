(function(){
'use strict';

/* Costo de turnos extra (vista extraCost, solo administrador). Lo pagado en
   jornadas adicionales los últimos 12 meses, por motivo (MonthSummaryCalc.extraCost),
   y al lado lo que costaría la gente que se probó en el simulador de
   Planificación rol (¿Cuánta gente necesito?), con sus sueldos guardados en
   este navegador. PDF de una hoja para el abogado o el contador con
   #monthlyPrintSheet, igual que Resultado del mes. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.MonthSummaryCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||{};
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const SHORT=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const mLabel=m=>`${MONTHS[Number(m.slice(5,7))-1]} ${m.slice(0,4)}`;
const mShort=m=>SHORT[Number(m.slice(5,7))-1];
const money=v=>'$ '+Math.round(Number(v)||0).toLocaleString('es-CL');
const mil=v=>`$${Math.round((Number(v)||0)/1000).toLocaleString('es-CL')} mil`;
const dec=v=>(Math.round((Number(v)||0)*10)/10).toLocaleString('es-CL');
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={doc:'<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'};
const ORDER=['domingo','licencia','vacaciones','otros'];
const PREFS_KEY='shiftcontrol.rolPlanning.prefs';
const AREAS=[['ISLA','Isla'],['TIENDA','Tienda'],['','Todo']];

const S={area:'ISLA'};
const root=()=>{const section=$('extraCost');if(!section)return null;let el=$('extraCostRoot');if(!el){el=document.createElement('div');el.id='extraCostRoot';section.appendChild(el)}return el};
// Último mes completo: el anterior al de hoy.
const lastMonth=()=>Calc().shiftMonth(today().slice(0,7),-1);

/* ------------------------------------------------------------ comparación con el simulador */
function simPrefs(){
  try{const g=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}').sim||{};return {sJ:Number(g.sueldoJornada)||0,sF:Number(g.sueldoFinde)||0,filas:Array.isArray(g.filas)?g.filas:[]}}
  catch(_){return {sJ:0,sF:0,filas:[]}}
}
const areaOf=e=>/tienda/i.test(String(e?.area||''))?'TIENDA':'ISLA';
const weekly=e=>/^\d+(\.\d+)?$/.test(String(e?.weeklyHours??''))?Number(e.weeklyHours):42;
function staff(area){
  const list=(state().employees||[]).filter(e=>e&&e.active!==false&&String(e.active)!=='false'&&(!area||areaOf(e)===area));
  return {ft:list.filter(e=>weekly(e)>20).length,pt:list.filter(e=>weekly(e)<=20).length};
}
const altName=c=>`${c.ft} jornada completa${c.pt?` + ${c.pt} part-time`:''}`;
// «Hoy» = sueldos de la planta actual + extras reales sin licencias ni pago de domingo
// (las licencias y el pago de domingo se pagan igual con cualquier dotación).
function compare(cost,area){
  const p=simPrefs(),R=window.RolPlanningCalc;
  if(!p.sJ)return {ready:false,why:'sueldos'};
  const st=staff(area);
  const n=cost.monthsWithData||1;
  const real=Math.round((cost.byMotive.vacaciones+cost.byMotive.otros)/n);
  const now={label:'Hoy',sub:`${altName(st)} · extras reales sin licencias`,planta:st.ft*p.sJ+st.pt*p.sF,extra:real};
  now.total=now.planta+now.extra;
  const alts=R?p.filas.filter(f=>f&&f.cfg&&f.faltan!==null&&f.faltan!==undefined).map(f=>{
    const c=R.costoSimulacion({faltan:f.faltan,ft:f.cfg.ft,pt:f.cfg.pt,sueldoJornada:p.sJ,sueldoFinde:p.sF});
    return {label:altName(f.cfg),sub:f.faltan?`~${dec(f.faltan/12)} turnos extra al mes${f.domingos?` · ${f.domingos} de ${f.faltan} al año en domingo`:''}`:'Sin turnos extra: rol completo dentro de la ley',
      planta:c.planta,extra:c.extra,total:c.total,faltan:f.faltan,cfg:f.cfg,art2:!!f.cfg.art2};
  }).filter((a,i,all)=>all.findIndex(b=>b.label===a.label&&b.faltan===a.faltan)===i):[];
  alts.sort((a,b)=>a.total-b.total);
  const best=alts.find(a=>a.label!==altName(st)&&!a.art2)||null;
  return {ready:true,today:now,alts,best,sunday:Math.round(cost.byMotive.domingo/n),licencia:Math.round(cost.byMotive.licencia/n),noSim:!alts.length};
}

/* ------------------------------------------------------------ gráfico */
function niceMax(v){
  if(v<=0)return 100000;
  const steps=[50000,100000,200000,250000,500000,1000000,2000000,2500000,5000000,10000000];
  for(const s of steps)if(v/s<=4)return Math.ceil(v/s)*s;
  return Math.ceil(v/10000000)*10000000;
}
function chart(cost){
  const max=niceMax(Math.max(...cost.months.map(m=>m.total)));
  const ticks=[];for(let i=0;i<=4;i++)ticks.push(max/4*i);
  const avg=cost.avg;
  const cols=cost.months.map((m,i)=>{
    const segs=ORDER.filter(k=>m.amount[k]>0).map(k=>`<i class="xc-s ${k}" style="height:${m.amount[k]/max*100}%"></i>`).join('');
    return `<div class="xc-col" data-i="${i}" tabindex="0" aria-label="${esc(`${mLabel(m.month)}: ${money(m.total)}`)}"><div class="xc-bar" style="height:${m.total/max*100}%">${m.total?`<b>${Math.round(m.total/1000).toLocaleString('es-CL')}</b>`:''}${segs}</div></div>`;
  }).join('');
  return `<div class="xc-chart"><div class="xc-y">${ticks.slice().reverse().map(t=>`<span>${t?mil(t):'0'}</span>`).join('')}</div>
    <div class="xc-plot"><div class="xc-grid">${ticks.map(t=>`<em style="bottom:${t/max*100}%"></em>`).join('')}</div>
      ${avg?`<div class="xc-avg" style="bottom:${avg/max*100}%"></div>`:''}
      <div class="xc-cols">${colsOrEmpty(cols,cost)}</div><div class="xc-tip" hidden></div></div>
    <div></div><div class="xc-x">${cost.months.map(m=>`<span>${mShort(m.month)}</span>`).join('')}</div></div>`;
}
const colsOrEmpty=(cols,cost)=>cost.total?cols:`${cols}<div class="xc-none">Sin jornadas adicionales en estos meses.</div>`;
function tipHtml(m){
  return `<b>${esc(mLabel(m.month).replace(/^./,c=>c.toUpperCase()))}</b>${ORDER.map(k=>`<div><i class="${k}"></i>${esc(Calc().MOTIVE_LABEL[k])}<span>${money(m.amount[k])}</span></div>`).join('')}<div class="t"><i></i>Total<span>${money(m.total)}</span></div>`;
}

/* ------------------------------------------------------------ pantalla */
function render(){
  const el=root();if(!el||!Calc())return;
  el.className='sx xc';
  if(!isAdmin()){el.innerHTML='<div class="sx-card"><div class="sx-empty"><b>Solo el administrador ve los costos.</b></div></div>';return}
  const to=lastMonth(),cost=Calc().extraCost(state(),{to,months:12,area:S.area});
  const cmp=compare(cost,S.area);
  S.cost=cost;
  const areaName=AREAS.find(a=>a[0]===S.area)[1];
  const head=`<div class="sx-head"><div><h1>Cuánto te cuestan los turnos extra</h1><p>Lo pagado en jornadas adicionales y reemplazos de ${mLabel(cost.from)} a ${mLabel(to)}, separado por motivo. Al lado, lo que costaría la gente que pruebes en el simulador del rol.</p></div>
    <div class="sx-acts"><div class="sx-seg" role="group" aria-label="Área">${AREAS.map(([k,t])=>`<button class="${S.area===k?'on':''}" data-xc-area="${k}">${t}</button>`).join('')}</div>
    <button class="btn" data-xc-pdf>${svg(ICON.doc)}PDF para el abogado</button></div></div>`;
  const diff=cmp.ready&&cmp.best?cmp.best.total-cmp.today.total:null;
  const kpis=`<div class="sx-kpis">
    <div class="sx-kpi warn"><small>Últimos 12 meses</small><b>${money(cost.total)}</b><span>${cost.shifts} turno${cost.shifts===1?'':'s'} extra o reemplazo${cost.shifts===1?'':'s'} · ${areaName.toLowerCase()}</span></div>
    <div class="sx-kpi"><small>Promedio al mes</small><b>${money(cost.avg)}</b><span>${cost.monthsWithData?`${dec(cost.avgShifts)} turnos · en ${cost.monthsWithData} mes${cost.monthsWithData===1?'':'es'} con pagos`:'sin pagos registrados'}</span></div>
    <div class="sx-kpi${cost.top?' warn':''}"><small>Motivo que más pesa</small><b>${cost.top?`${cost.top.share} %`:'—'}</b><span>${cost.top?esc(cost.top.label):'sin datos'}</span></div>
    <div class="sx-kpi${diff===null?'':diff<=0?' ok':''}"><small>Si contratas</small><b>${diff===null?'—':`${diff>0?'+ ':'− '}${money(Math.abs(diff))}`}</b><span>${diff===null?(cmp.ready?'prueba alternativas en el simulador':'pon los sueldos en el simulador'):`al mes vs hoy, con ${esc(cmp.best.label)}`}</span></div></div>`;
  const legend=`<div class="xc-leg">${ORDER.map(k=>`<span><i class="${k}"></i>${esc(Calc().MOTIVE_LABEL[k])}</span>`).join('')}${cost.avg?`<span><i class="avg"></i>Promedio ${mil(cost.avg)}</span>`:''}</div>`;
  const table=`<details class="xc-tbl"><summary>Ver como tabla</summary><div class="sx-tw"><table class="sx-table"><thead><tr><th>Mes</th>${ORDER.map(k=>`<th class="n">${esc(Calc().MOTIVE_LABEL[k])}</th>`).join('')}<th class="n">Total</th></tr></thead><tbody>
    ${cost.months.map(m=>`<tr><td>${esc(mLabel(m.month))}</td>${ORDER.map(k=>`<td class="n">${m.amount[k]?money(m.amount[k]):'—'}</td>`).join('')}<td class="n"><b>${money(m.total)}</b></td></tr>`).join('')}
    </tbody><tfoot><tr><td><b>Total</b></td>${ORDER.map(k=>`<td class="n"><b>${money(cost.byMotive[k])}</b></td>`).join('')}<td class="n"><b>${money(cost.total)}</b></td></tr></tfoot></table></div></details>`;
  const main=`<div class="sx-card xc-main"><div class="sx-ph"><div><h3>Pagado en jornadas adicionales por mes</h3><p class="sx-sub">${esc(mLabel(cost.from))} a ${esc(mLabel(to))} · pesos brutos · miles de $ sobre cada barra</p></div></div>
    ${legend}${chart(cost)}${table}</div>`;
  el.innerHTML=`${head}${kpis}<div class="xc-g">${main}${side(cmp,cost)}</div>`;
}
function side(cmp,cost){
  const goSim=`<button class="btn" data-xc-sim>Abrir el simulador</button>`;
  if(!cmp.ready)return `<div class="sx-card xc-side"><h3>¿Extras o contratar?</h3><p class="sx-sub">Compara lo que pagas con lo que costaría contratar.</p>
    <div class="sx-empty"><b>Faltan los sueldos</b>Ponlos en Planificación rol → ¿Cuánta gente necesito? (sueldo bruto de jornada completa y de part-time). Se guardan en este navegador.${goSim}</div></div>`;
  const all=[cmp.today,...cmp.alts.filter(a=>a.label!==cmp.today.label||a.faltan)];
  const max=Math.max(...all.map(a=>a.total),1);
  const row=(a,cls)=>`<div class="xc-alt ${cls}"><div class="xc-alt-h"><span>${esc(a.label)}${a.art2?' <small>(N° 2)</small>':''}</span><b>${money(a.total)}</b></div>
    <div class="xc-meter"><i class="p" style="width:${a.planta/max*100}%"></i><i class="e" style="width:${a.extra/max*100}%"></i></div>
    <small>${money(a.planta)} sueldos + ${money(a.extra)} extras · ${esc(a.sub)}</small></div>`;
  const rows=row(cmp.today,'now')+cmp.alts.map(a=>row(a,a===cmp.best?'best':'')).join('');
  let verdict='';
  if(cmp.best){
    const d=cmp.best.total-cmp.today.total,pct=cmp.today.total?Math.abs(d)/cmp.today.total*100:0;
    verdict=d<=0?`<b>Con ${esc(cmp.best.label)} te ahorras ${money(-d)} al mes</b>${cmp.best.faltan?'':' y el rol queda completo, sin turnos extra'}.`
      :pct<=5?`<b>Con ${esc(cmp.best.label)} pagas casi lo mismo</b> (${money(d)} más al mes)${cmp.best.faltan?'':', pero el rol queda completo y los domingos los cubre gente contratada en vez de turnos extra'}.`
      :`Con ${esc(cmp.best.label)} pagas ${money(d)} más al mes${cmp.best.faltan?'':', pero el rol queda completo y sin turnos extra'}.`;
  }
  return `<div class="sx-card xc-side"><h3>¿Extras o contratar?</h3><p class="sx-sub">Costo al mes: sueldos brutos + turnos extra</p>
    <div class="xc-key"><span><i class="p"></i>Sueldos</span><span><i class="e"></i>Turnos extra</span></div>
    ${rows}
    ${cmp.noSim?`<div class="xc-hint">Prueba combinaciones en el simulador del rol: cada «Probar» aparece aquí para compararla con lo que pagas hoy. ${goSim}</div>`:''}
    <p class="xc-mini">«Hoy» usa las vacaciones y faltas de gente que pagaste de verdad. Aparte quedan las licencias (${money(cmp.licencia)} al mes) y el pago de domingos (${money(cmp.sunday)} al mes): se pagan igual con cualquier dotación. Los sueldos son los del simulador, sin cotizaciones del empleador. Es una estimación: revisa los montos con el contador.</p>
    ${verdict?`<div class="xc-verdict">${verdict}</div>`:''}</div>`;
}

/* ------------------------------------------------------------ PDF */
function pdfPage(){
  const st=state(),cost=S.cost||Calc().extraCost(st,{to:lastMonth(),months:12,area:S.area}),cmp=compare(cost,S.area);
  const company=st.settings?.company||'Estación de servicio';
  const areaName=AREAS.find(a=>a[0]===S.area)[1];
  const dot={domingo:'#257de0',licencia:'#f47230',vacaciones:'#00b894',otros:'#f2a600'};
  const max=Math.max(...cost.months.map(m=>m.total),1);
  const bars=cost.months.map(m=>`<div class="xc-pb"><b>${m.total?Math.round(m.total/1000).toLocaleString('es-CL'):''}</b>${ORDER.filter(k=>m.amount[k]>0).map(k=>`<i style="height:${m.amount[k]/max*112}px;background:${dot[k]}"></i>`).join('')}</div>`).join('');
  const rows=cost.months.map(m=>`<tr><td>${esc(mLabel(m.month))}</td>${ORDER.map(k=>`<td>${m.amount[k]?money(m.amount[k]):'—'}</td>`).join('')}<td><b>${money(m.total)}</b></td></tr>`).join('');
  const cmpRows=cmp.ready?[cmp.today,...cmp.alts].map(a=>`<tr><td>${esc(a.label)}</td><td>${money(a.planta)}</td><td>${money(a.extra)}</td><td><b>${money(a.total)}</b></td></tr>`).join(''):'';
  return `<div class="mr-a4 xc-a4"><div class="mr-ph"><img src="src/assets/prosercom-logo.png" alt=""><div><b>Costo de turnos extra · ${esc(areaName)}</b><span>${esc(company)} · ${esc(mLabel(cost.from))} a ${esc(mLabel(cost.to))} · generado el ${esc(localToday().split('-').reverse().join('-'))}</span></div></div>
    <div class="mr-hero"><div><small>Últimos 12 meses</small><b>${money(cost.total)}</b><span>${cost.shifts} turnos extra o reemplazos</span></div>
      <div><small>Promedio al mes</small><b>${money(cost.avg)}</b><span>${dec(cost.avgShifts)} turnos al mes</span></div>
      <div><small>Motivo que más pesa</small><b>${cost.top?`${cost.top.share} %`:'—'}</b><span>${cost.top?esc(cost.top.label):'sin datos'}</span></div>
      <div><small>Valor promedio por turno</small><b>${cost.avgShiftCost?money(cost.avgShiftCost):'—'}</b><span>sin contar pago de domingo</span></div></div>
    <h5>Pagado por mes (miles de $)</h5><div class="xc-pc">${bars}</div><div class="mr-pcl">${cost.months.map(m=>`<span>${mShort(m.month)}</span>`).join('')}</div>
    <p class="mr-note">${ORDER.map(k=>`<i class="xc-pd" style="background:${dot[k]}"></i>${esc(Calc().MOTIVE_LABEL[k])}`).join(' &nbsp; ')}</p>
    <h5>Detalle por motivo</h5><table class="mr-pt"><thead><tr><th>Mes</th>${ORDER.map(k=>`<th>${esc(Calc().MOTIVE_LABEL[k])}</th>`).join('')}<th>Total</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><td>Total</td>${ORDER.map(k=>`<td>${money(cost.byMotive[k])}</td>`).join('')}<td>${money(cost.total)}</td></tr></tfoot></table>
    ${cmp.ready&&!cmp.noSim?`<h5>Si se contrata más gente (simulación del rol anual)</h5><table class="mr-pt"><thead><tr><th>Dotación</th><th>Sueldos al mes</th><th>Turnos extra al mes</th><th>Total al mes</th></tr></thead><tbody>${cmpRows}</tbody></table>
      <p class="mr-note">«Hoy» = sueldos de la planta actual + vacaciones y faltas de gente pagadas como extra (promedio real). Las alternativas salen del simulador: arma el rol del año cumpliendo el Código del Trabajo y paga como extra los turnos que no alcanza a cubrir (7,5 h con 50 % de recargo). Licencias y pago de domingos se excluyen porque se pagan igual con cualquier dotación.</p>`:''}
    <p class="mr-note">Fuente: jornadas adicionales registradas en ShiftControl Pro. Motivo: pago de domingo trabajado; reemplazo de una licencia o de vacaciones (según el registro de la persona reemplazada); el resto, falta de gente u otros. Montos brutos, sin cotizaciones del empleador.</p>
    <div class="mr-pf">ShiftControl Pro · Costo de turnos extra · ${esc(company)}</div></div>`;
}
function printPdf(){
  let portal=$('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=$('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=pdfPage();
  const title=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title=`Costo turnos extra ${lastMonth()}`;
  const done=()=>{document.body.classList.remove('print-monthly');document.title=title;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  window.print();
}

/* ------------------------------------------------------------ eventos */
function showTip(col){
  const plot=col.closest('.xc-plot'),tip=plot?.querySelector('.xc-tip'),m=S.cost?.months?.[Number(col.dataset.i)];
  if(!tip||!m)return;
  tip.innerHTML=tipHtml(m);tip.hidden=false;
  // Al lado de la barra, para no taparla: a la derecha si cabe, si no a la izquierda.
  const pr=plot.getBoundingClientRect(),cr=col.getBoundingClientRect(),w=tip.offsetWidth;
  const right=cr.right-pr.left+6,left=cr.left-pr.left-w-6;
  tip.style.left=`${right+w<=pr.width?right:Math.max(left,0)}px`;
  plot.querySelectorAll('.xc-col').forEach(c=>c.classList.toggle('dim',c!==col));
}
function hideTip(plot){
  if(!plot)return;
  const tip=plot.querySelector('.xc-tip');if(tip)tip.hidden=true;
  plot.querySelectorAll('.xc-col').forEach(c=>c.classList.remove('dim'));
}
function onClick(event){
  const t=event.target.closest('button');if(!t)return;
  if(t.dataset.xcArea!==undefined){S.area=t.dataset.xcArea;render()}
  else if(t.hasAttribute('data-xc-pdf'))printPdf();
  else if(t.hasAttribute('data-xc-sim')){
    window.showView?.('rolPlanning');
    const R=window.RolPlanningUI;if(R?.state){R.state.vista='sim';R.render?.()}
  }
}
function open(){window.showView?.('extraCost');render()}
function init(){
  const section=$('extraCost');
  if(!section||section.dataset.xcReady)return;
  section.dataset.xcReady='1';
  root();
  section.addEventListener('click',onClick);
  section.addEventListener('mouseover',e=>{const c=e.target.closest('.xc-col');if(c)showTip(c)});
  section.addEventListener('focusin',e=>{const c=e.target.closest('.xc-col');if(c)showTip(c)});
  section.addEventListener('mouseleave',()=>hideTip(section.querySelector('.xc-plot')));
  section.addEventListener('mouseout',e=>{if(e.target.closest('.xc-plot')&&!e.relatedTarget?.closest?.('.xc-plot'))hideTip(section.querySelector('.xc-plot'))});
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was)render();was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
}

window.ExtraCostUI={init,render,open,print:printPdf,state:S,compare};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
