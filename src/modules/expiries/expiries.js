(function(){
'use strict';

/* Vencimientos (administrador): documentos de la ficha con fecha "Vence", términos de contrato y
   licencias o vacaciones que terminan, en los próximos 90 días. Acciones: renovar (nueva fecha),
   pasar a indefinido (contratos) y marcar listo. Para plazo fijo muestra la regla del art. 159 N°4.
   La fecha "Vence" se carga en la ficha del trabajador (pestaña Documentos).
   Si los avisos al celular están activos, administración recibe un aviso a 30, 7, 1 y 0 días.
   Cálculos en expiries-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const X=()=>window.ExpiriesCalc;
const current=()=>window.ShiftControlState?.get?.()||window.state||{};
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const pad=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
const dmy=iso=>iso?iso.split('-').reverse().join('-'):'';
const MON=['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'];
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  doc:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  bell:'<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'
};
const GROUPS=[['vencido','Vencidos','bad'],['semana','Esta semana','warn'],['mes','Próximos 30 días',''],['luego','Hasta 90 días','']];
const FILTERS=[['todo','Todo'],['contrato','Contratos'],['documento','Documentos'],['ausencia','Licencias'],['capacitacion','Capacitaciones']];

const S={filter:'todo',renewing:null};

function root(){
  const section=$('expiries');if(!section)return null;
  let el=$('expiriesRoot');
  if(!el){el=document.createElement('div');el.id='expiriesRoot';section.appendChild(el)}
  return el;
}
function model(){return X().collect({state:current(),today:today(),horizon:90})}
function whenText(days,kind){const v=kind==='ausencia'?'Termina':'Vence';return days<0?`Venció hace ${-days} día${days===-1?'':'s'}`:days===0?`${v} hoy`:days===1?`${v} mañana`:`En ${days} días`}
function initials(name){return String(name||'?').trim().split(/\s+/).slice(0,2).map(w=>w[0]||'').join('').toUpperCase()}

function row(it){
  const tone=it.bucket==='vencido'?'bad':it.bucket==='semana'?'warn':'';
  const chips=[
    it.kind==='contrato'?`<span class="sx-chip ${it.fixed?'warn':''}">${it.fixed?'Plazo fijo':'Contrato'}</span>`:it.kind==='ausencia'?`<span class="sx-chip info">${esc(it.type)}</span>`:it.kind==='capacitacion'?'<span class="sx-chip info">Capacitación</span>':`<span class="sx-chip">${esc(it.type||'Documento')}</span>`,
    it.renewals?`<span class="sx-chip">Renovado ${it.renewals} vez</span>`:''
  ].join('');
  const acts=S.renewing===it.key
    ?`<div class="dc-renew"><label>Nueva fecha<input type="date" class="field" data-dc-date min="${esc(X().addDays(today(),1))}" value="${esc(X().addDays(it.date<today()?today():it.date,it.kind==='documento'?365:90))}"></label><button type="button" class="btn primary" data-dc-save="${esc(it.key)}">Guardar</button><button type="button" class="btn" data-dc-cancel>Cancelar</button></div>`
    :`<div class="dc-acts">${it.actions.map(a=>a==='renovar'?`<button type="button" class="btn" data-dc-act="renovar" data-key="${esc(it.key)}">Renovar</button>`
      :a==='indefinido'?`<button type="button" class="btn" data-dc-act="indefinido" data-key="${esc(it.key)}">Pasar a indefinido</button>`
      :a==='listo'?`<button type="button" class="btn ghost" data-dc-act="listo" data-key="${esc(it.key)}">Listo</button>`
      :a==='rol'?`<button type="button" class="btn" data-dc-act="rol" data-key="${esc(it.key)}">Ver rol</button>`
      :a==='capacitacion'?'<button type="button" class="btn" data-dc-go="capacitaciones">Ver capacitaciones</button>':'').join('')}</div>`;
  return `<div class="dc-row ${tone}" data-key="${esc(it.key)}">
    <div class="dc-date ${tone}"><b>${Number(it.date.slice(8,10))}</b><small>${MON[Number(it.date.slice(5,7))-1]}</small></div>
    <div class="dc-main"><div class="dc-t"><b>${esc(it.title)}</b>${chips}</div>
      <p><button type="button" class="dc-who" data-dc-emp="${esc(it.employeeId)}">${esc(it.name)}</button> · <span class="dc-when ${tone}">${esc(whenText(it.days,it.kind))}</span> · ${esc(dmy(it.date))}</p>
      ${it.advice?`<p class="dc-adv">${esc(it.advice)}</p>`:''}</div>
    ${acts}</div>`;
}

function render(){
  const el=root();if(!el)return;
  if(!X()){el.innerHTML='<div class="sx dc"><div class="sx-empty">No se pudo cargar Vencimientos.</div></div>';return}
  const r=model();
  const list=r.items.filter(i=>S.filter==='todo'||i.kind===S.filter);
  const head=`<div class="sx-head"><div><h1>Vencimientos</h1><p>Contratos, documentos y licencias que vencen en los próximos 90 días. La fecha "Vence" se carga en la ficha de cada trabajador, pestaña "Datos y documentos".</p></div>
    <div class="sx-acts"><div class="sx-seg">${FILTERS.map(([k,t])=>`<button type="button" class="${S.filter===k?'on':''}" data-dc-filter="${k}">${t}</button>`).join('')}</div></div></div>`;
  const c=r.counts;
  const kpis=`<div class="sx-kpis">
    <div class="sx-kpi ${c.vencido?'bad':'ok'}"><small>Vencidos</small><b>${c.vencido}</b><span>${c.vencido?'Hay que resolverlos':'Nada vencido'}</span></div>
    <div class="sx-kpi ${c.semana?'warn':''}"><small>Esta semana</small><b>${c.semana}</b><span>En los próximos 7 días</span></div>
    <div class="sx-kpi"><small>Este mes</small><b>${c.mes}</b><span>De 8 a 30 días</span></div>
    <div class="sx-kpi"><small>Más adelante</small><b>${c.luego}</b><span>Hasta 90 días</span></div></div>`;
  const groups=GROUPS.map(([k,t,tone])=>{
    const items=list.filter(i=>i.bucket===k);
    if(!items.length)return '';
    return `<div class="dc-g"><div class="dc-gh ${tone}"><span>${t}</span><em>${items.length}</em></div>${items.map(row).join('')}</div>`;
  }).join('');
  const main=`<div class="sx-card dc-list">${groups||`<div class="sx-empty">${r.items.length?'Nada de este tipo en los próximos 90 días.':'No vence nada en los próximos 90 días. Para que aparezca algo aquí, agrega la fecha "Vence" a los documentos en la ficha del trabajador.'}</div>`}</div>`;
  const missing=r.missing.length?`<div class="sx-card"><div class="sx-ph"><div><h3>Plazo fijo sin fecha de término</h3><p class="sx-sub">Agrégala en la ficha para que aparezca aquí y llegue el aviso.</p></div></div>
    ${r.missing.map(m=>`<button type="button" class="dc-miss" data-dc-emp="${esc(m.employeeId)}"><span class="dc-av">${esc(initials(m.name))}</span><div><b>${esc(m.name)}</b><small>${esc(m.doc)}</small></div><span class="dc-go">Abrir ficha</span></button>`).join('')}</div>`:'';
  const pushOn=!!current().settings?.push?.enabled&&current().settings?.push?.events?.expiries!==false;
  const help=`<div class="sx-card"><div class="sx-ph"><div><h3>Cómo funciona</h3></div></div>
    <div class="dc-help"><span class="sx-ico">${svg(ICON.doc)}</span><div><b>Fecha "Vence"</b><small>En la ficha del trabajador, al agregar un documento, completa la fecha en que vence (contrato a plazo fijo, curso OS10, licencia de conducir, etc.).</small></div></div>
    <div class="dc-help"><span class="sx-ico ${pushOn?'ok':''}">${svg(ICON.bell)}</span><div><b>Aviso al celular ${pushOn?'activo':'apagado'}</b><small>${pushOn?'Administración recibe un aviso 30, 7 y 1 día antes, y el mismo día.':'Actívalo en Avisos al celular para recibir un aviso 30, 7 y 1 día antes.'}</small></div></div>
    <div class="dc-help"><span class="sx-ico warn">${svg(ICON.info)}</span><div><b>Plazo fijo (art. 159 N°4)</b><small>Se renueva una sola vez. La segunda renovación, o seguir trabajando después del vencimiento, lo deja indefinido. Máximo un año (dos para profesionales o técnicos).</small></div></div></div>`;
  el.innerHTML=`<div class="sx dc">${head}${kpis}<div class="dc-grid">${main}<div class="dc-side">${missing}${help}</div></div></div>`;
  if(S.renewing)el.querySelector('[data-dc-date]')?.focus();
}

/* ------------------------------------------------ acciones */
function find(key){
  const st=current();
  const [kind,empId,index]=String(key).split(':');
  const emp=(st.employees||[]).find(e=>String(e.id)===empId);
  const item=model().items.find(i=>i.key===key);
  return {st,kind,emp,doc:kind==='doc'&&emp?(emp.documents||[])[Number(index)]:null,item};
}
function commit(message){
  if(typeof window.log==='function')window.log(message);
  if(typeof window.save==='function')window.save();
  if(typeof window.renderAll==='function')window.renderAll();
  render();
}
function canEdit(){
  const P=window.ShiftControlPermissions;
  if(P?.getRole&&P.getRole()!=='ADMIN'){notify('Solo administración puede cambiar vencimientos');return false}
  return true;
}
function act(what,key,opts={}){
  const {kind,emp,doc,item}=find(key);
  if(!item)return;
  if(what==='rol'){const b=document.querySelector('.nav-btn[data-view="planning"]');if(b&&b.offsetParent)b.click();else window.showView?.('planning');return}
  if(!canEdit()||!emp)return;
  if(what==='renovar'){S.renewing=key;render();return}
  if(typeof window.snapshot==='function')window.snapshot();
  if(what==='indefinido'){
    if(!opts.confirmed&&!confirm(`¿Pasar el contrato de ${emp.name} a indefinido? Dejará de aparecer en Vencimientos.`))return;
    if(doc){doc.done=true;doc.indefinite=true;doc.doneAt=today();delete doc.expires}
    if(kind==='end'||emp.contractEnd===item.date)delete emp.contractEnd;
    emp.contractType='Indefinido';
    commit(`Vencimientos: contrato de ${emp.name} pasa a indefinido`);
    notify(`${emp.name}: contrato indefinido`);
    return;
  }
  if(what==='listo'){
    if(doc){doc.done=true;doc.doneAt=today()}
    else if(kind==='end')emp.contractEndDone=true;
    commit(`Vencimientos: ${item.title} de ${emp.name} marcado como resuelto`);
    notify('Marcado como resuelto');
  }
}
function saveRenewal(key){
  const {kind,emp,doc,item}=find(key);
  const input=root()?.querySelector('[data-dc-date]');
  if(!item||!emp||!input)return;
  const out=X().renewOutcome(item,input.value);
  if(!out.ok){notify(out.error);return}
  if(out.becomesIndefinite){
    if(!confirm(`Este contrato a plazo fijo ya se renovó una vez. Por ley (art. 159 N°4) una segunda renovación lo deja indefinido.\n\n¿Pasarlo a indefinido?`))return;
    S.renewing=null;
    act('indefinido',key,{confirmed:true});
    return;
  }
  if(typeof window.snapshot==='function')window.snapshot();
  if(doc){
    doc.expires=input.value;
    if(item.fixed)doc.renewals=(Number(doc.renewals)||0)+1;
    doc.renewedAt=today();
    if(kind==='doc'&&emp.contractEnd===item.date)emp.contractEnd=input.value;
  }else if(kind==='end'){emp.contractEnd=input.value;emp.contractRenewals=(Number(emp.contractRenewals)||0)+1}
  S.renewing=null;
  commit(`Vencimientos: ${item.title} de ${emp.name} renovado hasta ${dmy(input.value)}`);
  notify(`Renovado hasta el ${dmy(input.value)}`);
}
function onClick(event){
  const t=event.target.closest('button');if(!t)return;
  if(t.dataset.dcFilter){S.filter=t.dataset.dcFilter;render();return}
  if(t.dataset.dcGo){if(typeof window.showView==='function')window.showView(t.dataset.dcGo);return}
  if(t.dataset.dcAct){act(t.dataset.dcAct,t.dataset.key);return}
  if(t.dataset.dcSave){saveRenewal(t.dataset.dcSave);return}
  if(t.hasAttribute('data-dc-cancel')){S.renewing=null;render();return}
  if(t.dataset.dcEmp&&typeof window.openWorkerDrawer==='function'){window.openWorkerDrawer(t.dataset.dcEmp);if(typeof window.switchWorkerProfileTab==='function')window.switchWorkerProfileTab('data')}
}
function onKey(event){
  if(event.key==='Enter'&&event.target.matches('[data-dc-date]')){event.preventDefault();saveRenewal(S.renewing)}
  if(event.key==='Escape'&&S.renewing){S.renewing=null;render()}
}
function init(){
  const section=$('expiries');
  if(!section||section.dataset.dcReady)return;
  section.dataset.dcReady='1';
  root();
  section.addEventListener('click',onClick);
  section.addEventListener('keydown',onKey);
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was)render();was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__dc){
    const wrapped=function(){const out=previous.apply(this,arguments);try{if(section.classList.contains('active')&&!S.renewing)render()}catch(_e){}return out};
    wrapped.__dc=true;window.renderAll=wrapped;
  }
}
function count(){try{const c=model().counts;return c.vencido+c.semana}catch(_e){return 0}}

window.ExpiriesUI={init,render,state:S,count};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
