(function(){
'use strict';

/* Cierre de mes guiado (vista monthClose, solo administrador). Revisa si
   falta algo antes de cerrar el mes (month-close-calc.js), lleva a cada
   pantalla para arreglarlo, ofrece los documentos del mes (liquidación,
   informe mensual y respaldo) y cierra con el mismo MonthClosureModule que
   usa «Cerrar mes» en Planificación. Los documentos generados se anotan en
   state.monthCloseSteps[mes] = {payroll, report, backup} (fecha y hora). */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.MonthCloseCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const monthName=m=>MONTHS[Number(m.slice(5,7))-1];
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={check:'<path d="m5 12 5 5 9-10"/>',x:'<path d="M6 6l12 12M18 6 6 18"/>',warn:'<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17.5v.01"/>',
  doc:'<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',unlock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>'};
const ACTION={attendance:'Registrar',requests:'Revisar',fuel:'Importar',tanks:'Ver estanques',shortages:'Resolver',invoices:'Revisar'};

const S={month:'',fuel:{},loading:{}};
const root=()=>{const section=$('monthClose');if(!section)return null;let el=$('monthCloseRoot');if(!el){el=document.createElement('div');el.id='monthCloseRoot';section.appendChild(el)}return el};
const closed=month=>Boolean(window.MonthClosureModule?.isClosed?.(month));
const steps=month=>state()?.monthCloseSteps?.[month]||{};

async function loadFuel(month){
  if(S.fuel[month]!==undefined||S.loading[month])return;
  const db=client(),company=companyId();
  if(!db||!company){S.fuel[month]=null;return}
  S.loading[month]=true;
  try{
    const b=Calc().bounds(month);
    const res=await db.from('fuel_sales').select('sold_on').eq('company_id',company).gte('sold_on',b.from).lte('sold_on',b.to);
    S.fuel[month]=res.error?null:(res.data||[]).map(r=>r.sold_on);
  }catch(error){S.fuel[month]=null}
  finally{S.loading[month]=false;if($('monthClose')?.classList.contains('active'))render()}
}

function monthOptions(){
  const [y,m]=today().split('-').map(Number),out=[];
  for(let i=0;i<13;i++){const d=new Date(y,m-1-i,1);out.push(`${d.getFullYear()}-${pad(d.getMonth()+1)}`)}
  return out;
}
const ring=(v,t)=>{const r=34,c=2*Math.PI*r;return `<svg viewBox="0 0 80 80" class="mc-ring" aria-hidden="true"><circle cx="40" cy="40" r="${r}" class="bg"/><circle cx="40" cy="40" r="${r}" class="fg" stroke-dasharray="${t?c*v/t:0} ${c}"/></svg>`};
const stamp=iso=>{if(!iso)return '';const d=new Date(iso);const same=iso.slice(0,10)===today();return same?`hoy a las ${pad(d.getHours())}:${pad(d.getMinutes())}`:`el ${pad(d.getDate())}-${pad(d.getMonth()+1)} a las ${pad(d.getHours())}:${pad(d.getMinutes())}`};

function row(item){
  const ico=item.tone==='ok'||item.tone==='done'?'check':item.tone==='bad'?'x':item.tone==='todo'?'doc':'warn';
  const btn=item.doc?`<button class="btn${item.tone==='todo'?' primary':''} mc-go" data-mc-doc="${item.doc}">${item.tone==='done'?'Otra vez':'Generar'}</button>`
    :item.action?`<button class="btn${item.tone==='bad'?' primary':''} mc-go" data-mc-act="${item.action}">${ACTION[item.action]||'Ver'}</button>`:'';
  return `<div class="mc-row ${item.tone}"><span class="mc-st">${svg(ICON[ico])}</span><div class="mc-tx"><b>${esc(item.title)}</b><small>${esc(item.detail)}</small></div>${btn}</div>`;
}

function render(){
  const el=root();if(!el||!Calc())return;
  el.className='sx mc';
  if(!isAdmin()){el.innerHTML='<div class="sx-card"><div class="sx-empty"><b>Solo el administrador cierra el mes.</b></div></div>';return}
  if(!S.month)S.month=Calc().suggestedMonth(today());
  const month=S.month,isClosed=closed(month);
  loadFuel(month);
  const r=Calc().checks({state:state()||{},month,today:today(),fuelDays:S.fuel[month],closed:isClosed});
  const st=steps(month);
  const docs=[
    {doc:'payroll',title:'Liquidación mensual',detail:st.payroll?`Generada ${stamp(st.payroll)}`:'Remuneraciones del mes para imprimir o guardar en PDF',tone:st.payroll?'done':'todo'},
    {doc:'report',title:'Informe mensual',detail:st.report?`Generado ${stamp(st.report)}`:'PDF de 2 páginas para el dueño o la empresa',tone:st.report?'done':'todo'},
    {doc:'summary',title:'Resumen para contabilidad',detail:st.summary?`Descargado ${stamp(st.summary)}`:'Excel por persona: turnos, horas, domingos, festivos, extras, ausencias y faltantes',tone:st.summary?'done':'todo'},
    {doc:'backup',title:'Respaldo de la app',detail:st.backup?`Descargado ${stamp(st.backup)}`:'Archivo con todos los datos, por si se necesita volver atrás',tone:st.backup?'done':'todo'}
  ].filter(d=>d.doc!=='summary'||window.MonthSummaryExcel);
  const total=r.items.length+docs.length,ready=r.ok+docs.filter(d=>d.tone==='done').length;
  const name=monthName(month);
  const loadingFuel=S.fuel[month]===undefined;
  const head=`<div class="sx-head"><div><h1>Cierre de ${name} ${month.slice(0,4)}</h1><p>Revisa que no falte nada, genera los documentos y cierra el mes. La lista se revisa sola con lo que hay en la app.</p></div>
    <div class="sx-acts"><label class="mc-month"><span class="sx-hide-m">Mes</span><select id="mcMonth">${monthOptions().map(m=>`<option value="${m}"${m===month?' selected':''}>${monthName(m).replace(/^./,c=>c.toUpperCase())} ${m.slice(0,4)}${closed(m)?' · cerrado':''}</option>`).join('')}</select></label></div></div>`;
  const stepsBar=`<div class="mc-steps"><div class="${isClosed?'done':'on'}"><i>1</i><span>Revisar datos<small>${r.ok} de ${r.items.length} listos</small></span></div><em></em><div class="${isClosed?'done':''}"><i>2</i><span>Documentos<small>${docs.filter(d=>d.tone==='done').length} de ${docs.length}</small></span></div><em></em><div class="${isClosed?'done':''}"><i>${svg(ICON.lock)}</i><span>Cerrar mes<small>${isClosed?'Cerrado':'Bloquea cambios'}</small></span></div></div>`;
  const alertClosed=isClosed?`<div class="sx-alert info"><span class="sx-ico info">${svg(ICON.lock)}</span><div><b>${name.replace(/^./,c=>c.toUpperCase())} está cerrado</b>No se pueden cambiar turnos, ausencias ni jornadas de este mes. Si necesitas corregir algo, reábrelo.</div><button class="btn" data-mc-reopen>${svg(ICON.unlock)}Reabrir</button></div>`:'';
  const inProgress=r.inProgress&&!isClosed?`<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.warn)}</span><div><b>El mes todavía no termina</b>La lista revisa hasta hoy. Lo normal es cerrar ${name} en los primeros días del mes siguiente.</div></div>`:'';
  const list1=`<div class="sx-card mc-list"><div class="sx-ph"><div><h3>1 · Revisar datos</h3><p class="sx-sub">Rojo bloquea el cierre · amarillo es un aviso${loadingFuel?' · revisando Comisiones…':''}</p></div>${r.bad?`<span class="sx-chip bad">${r.bad} por resolver</span>`:'<span class="sx-chip ok">Sin bloqueos</span>'}</div>${r.items.map(row).join('')}</div>`;
  const list2=`<div class="sx-card mc-list"><div class="sx-ph"><div><h3>2 · Documentos del mes</h3><p class="sx-sub">Se generan con los datos ya revisados</p></div></div>${docs.map(row).join('')}</div>`;
  const closeBtn=isClosed?`<button class="btn mc-close" data-mc-reopen>${svg(ICON.unlock)}Reabrir ${name}</button>`
    :`<button class="btn primary mc-close" data-mc-close${r.bad?' disabled':''}>${svg(ICON.lock)}Cerrar ${name}</button>`;
  const note=isClosed?'Al reabrir, el mes vuelve a quedar editable y el cambio queda en el Historial.'
    :r.bad?`Falta${r.bad===1?'':'n'} ${r.bad} cosa${r.bad===1?'':'s'} en rojo.${r.warn?' Las amarillas no bloquean: puedes cerrar igual.':''}`
    :r.warn?'Quedan avisos en amarillo: no bloquean, puedes cerrar igual.':'Todo listo para cerrar.';
  const side=`<div class="sx-card mc-side"><div class="mc-prog">${ring(isClosed?total:ready,total)}<div><b>${isClosed?'Cerrado':`${ready} de ${total}`}</b><span>${isClosed?`${name} ${month.slice(0,4)}`:'listos para cerrar'}</span></div></div>
    ${closeBtn}<p class="mc-note">${note}</p>
    <div class="mc-what"><b>Al cerrar</b><ul><li>No se pueden cambiar turnos, ausencias ni jornadas de ${name}.</li><li>Las jefas ven el mes como solo lectura.</li><li>Solo el administrador puede reabrirlo, y queda en el Historial.</li></ul></div></div>`;
  el.innerHTML=`${head}${stepsBar}${alertClosed}${inProgress}<div class="mc-grid"><div class="mc-main">${list1}${list2}</div>${side}</div>${summaryCard(month)}`;
}

// Resumen para contabilidad: una fila por persona (MonthSummaryCalc). El Excel trae además el detalle día a día.
const fmtH=v=>String(Math.round(v*10)/10).replace('.',',');
const money=v=>'$'+Math.round(Number(v)||0).toLocaleString('es-CL');
const z=v=>v?v:'<span class="sx-muted">0</span>';
function summaryCard(month){
  const C=window.MonthSummaryCalc;
  if(!C)return '';
  const data=C.rows(state()||{},month,today());
  if(!data.rows.length)return '';
  const t=data.totals;
  const tr=data.rows.map(r=>`<tr><td><b>${esc(r.name)}</b><small>${esc([r.area,r.active?'':'inactiva'].filter(Boolean).join(' · '))}</small></td>
    <td class="n">${z(r.shifts)}</td><td class="n">${r.hours?fmtH(r.hours):z(0)}</td><td class="n">${z(r.sundays)}</td><td class="n">${z(r.holidays)}</td>
    <td class="n">${z(r.extras)}</td><td class="n">${z(r.replacements)}</td><td class="n">${z(r.vacations)}</td><td class="n">${z(r.medical)}</td><td class="n">${z(r.permits)}</td>
    <td class="n">${r.shortageAmount?money(r.shortageAmount):z(0)}</td>
    <td>${r.review.length?`<span class="sx-chip warn" title="${esc(r.review.join(' · '))}">Revisar</span>`:'<span class="sx-chip ok">Listo</span>'}</td></tr>`).join('');
  return `<div class="sx-card ms-card"><div class="sx-ph"><div><h3>Resumen para contabilidad</h3><p class="sx-sub">${data.rows.length} personas · sin sueldos: eso lo calcula contabilidad${data.review?` · ${data.review} para revisar`:''}</p></div>
    <button class="btn primary" data-mc-doc="summary">${svg(ICON.doc)}Descargar Excel</button></div>
    <div class="sx-tw"><table class="sx-table ms-table"><thead><tr><th>Trabajador</th><th class="n">Turnos</th><th class="n">Horas</th><th class="n">Dom.</th><th class="n">Fest.</th><th class="n">Extras</th><th class="n">Reempl.</th><th class="n">Vac.</th><th class="n">Lic.</th><th class="n">Perm.</th><th class="n">Faltantes</th><th></th></tr></thead>
    <tbody>${tr}</tbody><tfoot><tr><td><b>Total</b></td><td class="n">${t.shifts}</td><td class="n">${fmtH(t.hours)}</td><td class="n">${t.sundays}</td><td class="n">${t.holidays}</td><td class="n">${t.extras}</td><td class="n">${t.replacements}</td><td class="n">${t.vacations}</td><td class="n">${t.medical}</td><td class="n">${t.permits}</td><td class="n">${money(t.shortageAmount)}</td><td></td></tr></tfoot></table></div>
    <p class="ms-foot">El Excel trae una hoja por persona con el detalle de cada día, más las hojas Faltantes y Adicionales. «Revisar» marca turnos sin registrar o faltantes sin resolver.</p></div>`;
}

function markStep(key){
  const st=state();if(!st)return;
  const all={...(st.monthCloseSteps||{})};
  all[S.month]={...(all[S.month]||{}),[key]:new Date().toISOString()};
  // Solo los últimos 24 meses.
  Object.keys(all).sort().slice(0,-24).forEach(k=>delete all[k]);
  st.monthCloseSteps=all;
  window.ShiftControlState?.save?.();
}
function runDoc(key){
  const month=S.month;
  if(key==='report'){
    if(!window.MonthlyReport?.open)return notify('No se pudo abrir el informe mensual.');
    window.MonthlyReport.open(month);markStep('report');render();return;
  }
  if(key==='summary'){
    if(!window.MonthSummaryExcel)return notify('No se pudo generar el resumen.');
    window.MonthSummaryExcel.download(month).then(done=>{if(done){markStep('summary');render()}});
    return;
  }
  if(key==='backup'){
    if(typeof window.exportBackup!=='function')return notify('No se pudo descargar el respaldo.');
    window.exportBackup();markStep('backup');render();return;
  }
  if(key==='payroll'){
    const m=$('reportMonth'),y=$('reportYear');
    if(!m||!y||typeof window.generatePayrollLiquidation!=='function')return notify('No se pudo generar la liquidación.');
    m.value=month.slice(5,7);
    if(![...y.options].some(o=>o.value===month.slice(0,4)))y.add(new Option(month.slice(0,4),month.slice(0,4)));
    y.value=month.slice(0,4);
    m.dispatchEvent(new Event('change',{bubbles:true}));
    markStep('payroll');render();
    setTimeout(()=>window.generatePayrollLiquidation(),50);
  }
}
function goAction(action){
  const go=v=>typeof window.showView==='function'&&window.showView(v);
  if(action==='attendance')go('actual');
  else if(action==='requests'){if(window.RequestsUI?.open)window.RequestsUI.open();else go('requests')}
  else if(action==='fuel')go('fuel');
  else if(action==='tanks')go('tanks');
  else if(action==='shortages'){go('finance');if(typeof window.switchFinanceTab==='function')window.switchFinanceTab('shortages')}
  else if(action==='invoices')go('invoices');
}
function setClosed(close){
  const month=S.month,M=window.MonthClosureModule;
  if(!M||!isAdmin())return;
  if(close){
    const r=Calc().checks({state:state()||{},month,today:today(),fuelDays:S.fuel[month]});
    if(r.bad)return notify('Primero resuelve lo que está en rojo.');
    if(!confirm(`¿Cerrar ${monthName(month)} ${month.slice(0,4)}? Nadie podrá cambiar turnos, ausencias ni jornadas de ese mes hasta que lo reabras.`))return;
  }else if(!confirm(`¿Reabrir ${monthName(month)} ${month.slice(0,4)}? Se podrá volver a editar.`))return;
  if(typeof window.snapshot==='function')window.snapshot();
  if(close)M.add(month,{save:false});else M.remove(month,{save:false});
  if(typeof window.log==='function')window.log(`Mes ${month} ${close?'cerrado':'reabierto'} desde el cierre guiado`);
  window.ShiftControlState?.save?.();
  if(typeof window.renderAll==='function')window.renderAll();else render();
  notify(close?`${monthName(month).replace(/^./,c=>c.toUpperCase())} quedó cerrado.`:'El mes quedó abierto.');
}

function onClick(event){
  const t=event.target.closest('button');if(!t)return;
  if(t.dataset.mcAct)goAction(t.dataset.mcAct);
  else if(t.dataset.mcDoc)runDoc(t.dataset.mcDoc);
  else if(t.hasAttribute('data-mc-close'))setClosed(true);
  else if(t.hasAttribute('data-mc-reopen'))setClosed(false);
}
function open(month){
  if(month)S.month=month;
  if(typeof window.showView==='function')window.showView('monthClose');
  render();
}

function init(){
  const section=$('monthClose');
  if(!section||section.dataset.mcReady)return;
  section.dataset.mcReady='1';
  root();
  section.addEventListener('click',onClick);
  section.addEventListener('change',event=>{if(event.target.id==='mcMonth'){S.month=event.target.value;render()}});
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was){S.fuel={};render()}was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__mc){
    const wrapped=function(){
      const result=previous.apply(this,arguments);
      try{if(section.classList.contains('active'))render()}catch(error){console.warn('[Cierre de mes]',error)}
      return result;
    };
    wrapped.__mc=true;
    window.renderAll=wrapped;
  }
}

// Recordatorio en la Bandeja ADMIN: del 1 al 10, si el mes anterior sigue abierto.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(()=>{
  if(!isAdmin()||!Calc())return [];
  const t=today();
  if(Number(t.slice(8))>10)return [];
  const month=Calc().suggestedMonth(t);
  if(closed(month))return [];
  const r=Calc().checks({state:state()||{},month,today:t,fuelDays:null});
  return [{cat:'ops',rank:2,tone:'blue',icon:'clipboard',title:`Cerrar ${monthName(month)}`,
    detail:r.bad?`${r.bad} cosa${r.bad===1?'':'s'} por resolver antes de cerrar`:'Todo listo para cerrar el mes',tag:'Cierre',
    actions:[{label:'Ir al cierre',js:`MonthCloseUI.open(${JSON.stringify(month).replace(/"/g,"'")})`,primary:true}]}];
});

window.MonthCloseUI={init,render,open,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
