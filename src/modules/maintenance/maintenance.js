(function(){
'use strict';

/* Mantenciones y vencimientos de la estación (solo administrador).
   Extintores, calibraciones, SEC, seguros, etc. con su frecuencia, último
   servicio, próximo vencimiento y certificado. Se guardan en
   state.maintenance; los certificados van al bucket de evidencia en
   <empresa>/maintenance/GENERAL/<año>/ (migración 20261219120000).
   Cálculos en maintenance-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.MaintenanceCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const dmy=iso=>iso?String(iso).split('-').reverse().join('-'):'—';
const money=n=>'$'+Math.round(Number(n)||0).toLocaleString('es-CL');
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const who=()=>(typeof window.authenticatedDisplayName==='function'&&window.authenticatedDisplayName())||'Administrador';
const newId=()=>typeof window.safeRandomUUID==='function'?window.safeRandomUUID():crypto.randomUUID();
const MONTHS=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  drop:'<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  fire:'<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 1.5 1 2.5 2 3 3 0-2 0-4 0-6z"/>',
  bolt:'<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  bug:'<path d="M8 8h8v8a4 4 0 0 1-8 0z"/><path d="M12 8V5M4 12h4M16 12h4M5 18l3-2M19 18l-3-2"/>',
  doc:'<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
  wrench:'<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  list:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  phone:'<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'
};
const CAT_ICON={Combustible:'drop',Seguridad:'fire','Eléctrico':'bolt',Sanitario:'bug',Administrativo:'doc'};
const TONE={vencido:'bad',por_vencer:'warn',al_dia:'ok',sin_fecha:''};

/* ------------------------------------------------------------ datos */
window.MaintenanceModule={
  getAll(){const s=state();return Array.isArray(s?.maintenance)?s.maintenance:[]},
  findById(id){return this.getAll().find(item=>item.id===id)||null},
  add(item,{save=true}={}){
    const s=state();if(!s)return null;
    if(!Array.isArray(s.maintenance))s.maintenance=[];
    s.maintenance.push(item);
    if(save)window.ShiftControlState?.save?.();
    return item;
  },
  patch(id,changes,{save=true}={}){
    const item=this.findById(id);if(!item)return null;
    Object.assign(item,changes);
    if(save)window.ShiftControlState?.save?.();
    return item;
  },
  remove(id,{save=true}={}){
    const s=state();if(!s||!Array.isArray(s.maintenance))return null;
    const item=this.findById(id);
    s.maintenance=s.maintenance.filter(x=>x.id!==id);
    if(save)window.ShiftControlState?.save?.();
    return item;
  }
};

/* ------------------------------------------------------------ estado */
const S={layer:null,id:null,error:'',busy:false};

function root(){
  const section=$('maintenance');if(!section)return null;
  let el=$('maintenanceRoot');
  if(!el){el=document.createElement('div');el.id='maintenanceRoot';section.appendChild(el)}
  return el;
}

const iconFor=item=>ICON[CAT_ICON[item.category]]||ICON.wrench;
function certHtml(item){
  if(item.certificate?.path)return `<button type="button" class="mt-file" data-mt-file="${esc(item.id)}" title="${esc(item.certificate.name||'Certificado')}">${svg(ICON.doc)}Certificado</button>`;
  return '<span class="mt-file none">Sin respaldo</span>';
}
// Cuánto del período ya pasó, para la barra de las tarjetas del celular.
function elapsedPct(item,st){
  if(st.key==='vencido')return 100;
  if(st.key==='sin_fecha')return 0;
  const C=Calc();
  const last=item.lastDone||(Number(item.frequencyMonths)>0?C.addMonths(st.due,-Number(item.frequencyMonths)):'');
  if(!last)return 50;
  const total=C.daysBetween(last,st.due);
  return total>0?Math.max(4,Math.min(100,Math.round(C.daysBetween(last,today())/total*100))):50;
}

function render(){
  const el=root();if(!el||!Calc())return;
  el.className='sx';
  const C=Calc(),t=today();
  const items=C.sorted(MaintenanceModule.getAll(),t);
  const sum=C.summary(items,t);
  const head=`<div class="sx-head"><div><h1>Mantenciones</h1><p>Vencimientos de la estación: SEC, extintores, calibraciones, seguros y sus certificados.</p></div><div class="sx-acts">${items.length?'':`<button type="button" class="btn" data-mt-suggest>${svg(ICON.list)}Cargar lista sugerida</button>`}<button type="button" class="btn primary" data-mt-new>${svg(ICON.plus)}Nueva mantención</button></div></div>`;
  if(!items.length){
    el.innerHTML=`${head}<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.wrench)}</span><b>Todavía no hay mantenciones registradas</b>Carga la lista sugerida (extintores, calibración de surtidores, SEC, seguros…) y completa las fechas, o agrega una por una.</div></div>`;
    renderLayer();return;
  }
  const yearly=items.reduce((total,item)=>total+(Number(item.cost)>0&&Number(item.frequencyMonths)>0?Number(item.cost)*12/Number(item.frequencyMonths):0),0);
  const first=items.find(item=>C.status(item,t).key==='vencido');
  const kpis=`<div class="sx-kpis">
    <div class="sx-kpi ${sum.vencido?'bad':''}"><small>Vencidas</small><b>${sum.vencido}</b><span>${first?esc(first.name):'Nada vencido'}</span></div>
    <div class="sx-kpi ${sum.por_vencer?'warn':''}"><small>Por vencer · ${C.SOON_DAYS} días</small><b>${sum.por_vencer}</b><span>${sum.por_vencer?esc(items.filter(i=>C.status(i,t).key==='por_vencer').map(i=>i.name).slice(0,2).join(' y ')):'Ninguna en el mes'}</span></div>
    <div class="sx-kpi ok"><small>Al día</small><b>${sum.al_dia}</b><span>de ${sum.total} ítems</span></div>
    ${yearly?`<div class="sx-kpi"><small>Costo anual estimado</small><b>${money(yearly)}</b><span>Según el último valor de cada una</span></div>`:`<div class="sx-kpi"><small>Sin fecha</small><b>${sum.sin_fecha}</b><span>${sum.sin_fecha?'Completa el último servicio':'Todas con fecha'}</span></div>`}
  </div>`;
  const alert=first?(()=>{const st=C.status(first,t);return `<div class="sx-alert"><span class="sx-ico bad">${svg(iconFor(first))}</span><div><b>${esc(first.name)}: venció el ${dmy(st.due)}</b>${esc(C.dueText(st))}.${first.provider?` Proveedor: ${esc(first.provider)}${first.phone?` · <a href="tel:${esc(String(first.phone).replace(/\s/g,''))}">${esc(first.phone)}</a>`:''}.`:''}</div><button type="button" class="btn" data-mt-done="${esc(first.id)}">Marcar como hecha</button></div>`})():'';
  const buckets=C.timeline(items,t,12);
  const timeline=`<div class="sx-card mt-tlcard"><div class="sx-ph"><div><h3>Próximos 12 meses</h3><p class="sx-sub">Qué vence cada mes (las periódicas se repiten)</p></div></div><div class="mt-tl">${buckets.map((b,i)=>`<div class="m${i===0?' now':''}"><small>${MONTHS[Number(b.month.slice(5))-1]}${i===0?' · hoy':` ${b.month.slice(2,4)}`}</small><div class="cell">${b.items.map(x=>{const k=x.overdue?'bad':(i===0||C.status({nextDue:x.due},t).key==='por_vencer')?'warn':'';return `<span class="ev ${k}" title="${esc(x.item.name)} · ${dmy(x.due)}">${esc(x.item.name)}</span>`}).join('')}</div></div>`).join('')}</div></div>`;
  const rows=items.map(item=>{
    const st=C.status(item,t);
    return `<tr><td><div class="mt-item"><span class="sx-ico ${TONE[st.key]}">${svg(iconFor(item))}</span><span><b>${esc(item.name)}</b><small>${esc(item.category||'Otro')} · ${esc(C.frequencyLabel(item.frequencyMonths))}</small></span></div></td>
      <td>${esc(item.provider||'—')}${item.phone?`<small>${esc(item.phone)}</small>`:''}</td>
      <td class="n">${dmy(item.lastDone)}</td>
      <td><div class="mt-due ${st.key}"><b>${dmy(st.due)}</b><small>${esc(C.dueText(st))}</small></div></td>
      <td><span class="sx-chip ${TONE[st.key]}">${st.label}</span></td>
      <td>${certHtml(item)}</td>
      <td><div class="mt-row-acts"><button type="button" class="btn" data-mt-done="${esc(item.id)}">Hecha</button><button type="button" class="btn" data-mt-edit="${esc(item.id)}">Editar</button></div></td></tr>`;
  }).join('');
  const table=`<div class="sx-card mt-tablecard"><div class="sx-ph"><div><h3>Todas las mantenciones</h3><p class="sx-sub">Primero lo vencido y lo que vence antes</p></div></div><div class="sx-tw"><table class="sx-table"><thead><tr><th>Ítem</th><th>Proveedor</th><th class="n">Último</th><th>Próximo</th><th>Estado</th><th>Respaldo</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  const cards=`<div class="mt-cards">${items.map(item=>{const st=C.status(item,t);return `<button type="button" class="mt-card" data-mt-edit="${esc(item.id)}"><span class="sx-ico ${TONE[st.key]}">${svg(iconFor(item))}</span><span style="min-width:0"><h4>${esc(item.name)}</h4><p>${esc(C.frequencyLabel(item.frequencyMonths))}${item.provider?` · ${esc(item.provider)}`:''}</p><div class="mt-bar"><i class="${st.key}" style="width:${elapsedPct(item,st)}%"></i></div></span><span class="r"><span class="sx-chip ${TONE[st.key]}">${st.label}</span><span class="mt-due ${st.key}"><b>${dmy(st.due)}</b></span></span></button>`}).join('')}</div>`;
  el.innerHTML=`${head}${kpis}${alert}${timeline}${table}${cards}`;
  renderLayer();
}

/* ---------------------------------------------------------- ventanas */
function layerHtml(){
  const C=Calc();
  const item=S.id?MaintenanceModule.findById(S.id):null;
  if(S.layer==='done'&&item){
    const next=C.markDone(item,today()).nextDue;
    return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Marcar como hecha"><h3>${esc(item.name)}</h3><p>Registra el servicio: el próximo vencimiento se calcula solo${Number(item.frequencyMonths)>0?` (${esc(C.frequencyLabel(item.frequencyMonths).toLowerCase())})`:''}.</p>
      <div class="sx-grid2"><label class="sx-f">Fecha del servicio<input type="date" id="mtDoneDate" max="${today()}" value="${today()}"></label><label class="sx-f">Costo (opcional)<input id="mtDoneCost" inputmode="numeric" placeholder="$" value=""></label></div>
      <label class="sx-f">Certificado o respaldo (PDF o foto, opcional)<input type="file" id="mtDoneFile" accept="application/pdf,image/*"></label>
      <label class="sx-f">Nota (opcional)<input id="mtDoneNote" maxlength="200" placeholder="N° de certificado, técnico…"></label>
      <p class="sx-sub" id="mtDoneNext" style="margin-top:12px">${next?`Próximo vencimiento: <b>${dmy(next)}</b>`:'Sin próximo vencimiento (se hace una sola vez).'}</p>
      <div class="sx-err" id="mtErr">${esc(S.error)}</div>
      <div class="sx-mod-acts"><button type="button" class="btn" data-mt-close>Cancelar</button><button type="button" class="btn sx-approve" data-mt-save-done${S.busy?' disabled':''}>${S.busy?'Guardando…':'Marcar como hecha'}</button></div></div>`;
  }
  const v=item||{category:'Combustible',frequencyMonths:12};
  const cats=C.CATEGORIES.map(c=>`<option${c===(v.category||'Otro')?' selected':''}>${c}</option>`).join('');
  const freqs=C.FREQUENCIES.map(([m,l])=>`<option value="${m}"${Number(v.frequencyMonths)===m?' selected':''}>${l}</option>`).join('');
  return `<div class="sx-mod wide" role="dialog" aria-modal="true" aria-label="${item?'Editar mantención':'Nueva mantención'}"><h3>${item?'Editar mantención':'Nueva mantención'}</h3><p>El próximo vencimiento se calcula con el último servicio y la frecuencia. Si tienes una fecha exacta (por ejemplo, la del certificado), escríbela.</p>
    <label class="sx-f">Nombre<input id="mtName" maxlength="80" value="${esc(v.name||'')}" placeholder="Ej.: Extintores (8 equipos)"></label>
    <div class="sx-grid2"><label class="sx-f">Categoría<select id="mtCat">${cats}</select></label><label class="sx-f">Frecuencia<select id="mtFreq">${freqs}</select></label></div>
    <div class="sx-grid2"><label class="sx-f">Proveedor<input id="mtProv" maxlength="80" value="${esc(v.provider||'')}"></label><label class="sx-f">Teléfono<input id="mtPhone" maxlength="30" inputmode="tel" value="${esc(v.phone||'')}"></label></div>
    <div class="sx-grid3"><label class="sx-f">Último servicio<input type="date" id="mtLast" value="${esc(v.lastDone||'')}"></label><label class="sx-f">Próximo vencimiento<input type="date" id="mtNext" value="${esc(v.nextDue||'')}"><small>Vacío = se calcula</small></label><label class="sx-f">Costo<input id="mtCost" inputmode="numeric" value="${v.cost?esc(Math.round(v.cost)):''}" placeholder="$"></label></div>
    <label class="sx-f">${item?.certificate?.path?`Reemplazar certificado (actual: ${esc(item.certificate.name||'archivo')})`:'Certificado o respaldo (PDF o foto)'}<input type="file" id="mtFile" accept="application/pdf,image/*"></label>
    <label class="sx-f">Notas<textarea id="mtNotes" maxlength="400">${esc(v.notes||'')}</textarea></label>
    <div class="sx-err" id="mtErr">${esc(S.error)}</div>
    <div class="sx-mod-acts">${item?`<button type="button" class="btn rq-no" data-mt-delete="${esc(item.id)}" style="margin-right:auto">Eliminar</button><button type="button" class="btn" data-mt-done="${esc(item.id)}">Marcar como hecha</button>`:''}<button type="button" class="btn" data-mt-close>Cancelar</button><button type="button" class="btn primary" data-mt-save${S.busy?' disabled':''}>${S.busy?'Guardando…':'Guardar'}</button></div></div>`;
}

function renderLayer(){
  let ov=document.querySelector('.mt-ov');
  if(!S.layer){ov?.remove();return}
  if(!ov){ov=document.createElement('div');ov.className='sx-ov mt-ov';document.body.appendChild(ov)}
  ov.innerHTML=layerHtml();
}
function openLayer(layer,id=null){S.layer=layer;S.id=id;S.error='';S.busy=false;renderLayer()}
function closeLayer(){S.layer=null;S.id=null;S.error='';S.busy=false;renderLayer()}
function showError(text){S.error=text;S.busy=false;renderLayer()}

const digits=value=>{const n=Number(String(value||'').replace(/[^\d]/g,''));return Number.isFinite(n)&&n>0?n:null};

async function upload(file){
  if(!file)return null;
  if(typeof window.uploadEvidenceFile!=='function')throw new Error('No se pueden subir archivos en este momento.');
  try{
    return await window.uploadEvidenceFile(file,`maintenance/GENERAL/${today().slice(0,4)}`);
  }catch(error){
    const raw=String(error?.message||error||'');
    if(/row-level security|policy|permission|403|Unauthorized/i.test(raw))throw new Error('El servidor no permite subir certificados todavía (falta aplicar la migración de Mantenciones). Guarda sin archivo y súbelo después.');
    throw new Error(`No se pudo subir el archivo: ${raw||'error desconocido'}`);
  }
}

async function saveItem(){
  if(!isAdmin()||S.busy)return;
  const name=$('mtName').value.trim();
  if(!name)return showError('Escribe el nombre.');
  const last=$('mtLast').value,next=$('mtNext').value;
  if(next&&last&&next<last)return showError('El próximo vencimiento no puede ser anterior al último servicio.');
  const fields={name,category:$('mtCat').value,frequencyMonths:Number($('mtFreq').value)||0,provider:$('mtProv').value.trim(),phone:$('mtPhone').value.trim(),lastDone:last,nextDue:next,cost:digits($('mtCost').value),notes:$('mtNotes').value.trim()};
  const file=$('mtFile').files?.[0]||null;
  S.busy=true;renderLayerKeep(fields);
  let certificate=null;
  try{certificate=await upload(file)}catch(error){return showErrorKeep(error.message,fields)}
  window.snapshot?.();
  const existing=S.id?MaintenanceModule.findById(S.id):null;
  if(certificate)fields.certificate=certificate;
  if(existing){
    MaintenanceModule.patch(existing.id,fields,{save:false});
    window.log?.(`Mantención actualizada: ${name}`);
  }else{
    MaintenanceModule.add({id:newId(),...fields,createdAt:new Date().toISOString(),history:[]},{save:false});
    window.log?.(`Mantención agregada: ${name}`);
  }
  window.save?.();
  closeLayer();render();
  notify('Mantención guardada');
}

// Mientras se sube un archivo el formulario se vuelve a dibujar: se
// conservan los valores escritos.
function renderLayerKeep(fields){
  renderLayer();
  if(S.layer!=='edit')return;
  const map={mtName:'name',mtCat:'category',mtFreq:'frequencyMonths',mtProv:'provider',mtPhone:'phone',mtLast:'lastDone',mtNext:'nextDue',mtCost:'cost',mtNotes:'notes'};
  Object.entries(map).forEach(([id,key])=>{const el=$(id);if(el&&fields[key]!=null)el.value=fields[key]});
}
function showErrorKeep(text,fields){S.error=text;S.busy=false;renderLayerKeep(fields)}

async function saveDone(){
  if(!isAdmin()||S.busy)return;
  const item=MaintenanceModule.findById(S.id);if(!item)return closeLayer();
  const date=$('mtDoneDate').value;
  if(!date)return showError('Indica la fecha del servicio.');
  if(date>today())return showError('La fecha no puede ser futura.');
  const cost=digits($('mtDoneCost').value),note=$('mtDoneNote').value.trim();
  const file=$('mtDoneFile').files?.[0]||null;
  S.busy=true;
  const btn=document.querySelector('[data-mt-save-done]');if(btn){btn.disabled=true;btn.textContent='Guardando…'}
  let certificate=null;
  try{certificate=await upload(file)}catch(error){S.busy=false;const err=$('mtErr');if(err)err.textContent=error.message;if(btn){btn.disabled=false;btn.textContent='Marcar como hecha'}return}
  window.snapshot?.();
  const changes=Calc().markDone(item,date);
  if(cost)changes.cost=cost;
  if(certificate)changes.certificate=certificate;
  changes.history=[{date,cost:cost||null,note,by:who(),certificate:certificate||null,at:new Date().toISOString()},...(Array.isArray(item.history)?item.history:[])].slice(0,30);
  MaintenanceModule.patch(item.id,changes,{save:false});
  window.log?.(`Mantención hecha: ${item.name} · ${dmy(date)}${changes.nextDue?` · próxima ${dmy(changes.nextDue)}`:''}`);
  window.save?.();
  closeLayer();render();
  notify(changes.nextDue?`Listo · próxima: ${dmy(changes.nextDue)}`:'Mantención registrada');
}

function removeItem(id){
  const item=MaintenanceModule.findById(id);if(!item)return;
  if(!confirm(`¿Eliminar «${item.name}»? Se pierde su historial (los archivos subidos quedan en el respaldo).`))return;
  window.snapshot?.();
  MaintenanceModule.remove(id,{save:false});
  window.log?.(`Mantención eliminada: ${item.name}`);
  window.save?.();
  closeLayer();render();
  notify('Mantención eliminada');
}

function loadSuggested(){
  if(!isAdmin()||MaintenanceModule.getAll().length)return;
  window.snapshot?.();
  Calc().SUGGESTED.forEach(item=>MaintenanceModule.add({id:newId(),...item,provider:'',phone:'',lastDone:'',nextDue:'',createdAt:new Date().toISOString(),history:[]},{save:false}));
  window.log?.('Mantenciones: lista sugerida cargada');
  window.save?.();
  render();
  notify('Lista cargada · completa las fechas de cada una');
}

function open(id){
  if(typeof window.showView==='function')window.showView('maintenance');
  render();
  if(id&&MaintenanceModule.findById(id))openLayer('edit',id);
}
function done(id){
  if(typeof window.showView==='function')window.showView('maintenance');
  render();
  if(MaintenanceModule.findById(id))openLayer('done',id);
}

/* ------------------------------------------------------------ eventos */
function onClick(event){
  const t=event.target.closest('button');
  if(!t){if(event.target.classList?.contains('mt-ov'))closeLayer();return}
  if(t.hasAttribute('data-mt-new'))return openLayer('edit');
  if(t.hasAttribute('data-mt-suggest'))return loadSuggested();
  if(t.dataset.mtEdit)return openLayer('edit',t.dataset.mtEdit);
  if(t.dataset.mtDone)return openLayer('done',t.dataset.mtDone);
  if(t.dataset.mtFile){const item=MaintenanceModule.findById(t.dataset.mtFile);if(item?.certificate?.path&&typeof window.openEvidenceFile==='function')window.openEvidenceFile(item.certificate.path);return}
  if(t.hasAttribute('data-mt-close'))return closeLayer();
  if(t.hasAttribute('data-mt-save'))return saveItem();
  if(t.hasAttribute('data-mt-save-done'))return saveDone();
  if(t.dataset.mtDelete)return removeItem(t.dataset.mtDelete);
}
function onChange(event){
  if(event.target.id==='mtDoneDate'){
    const item=MaintenanceModule.findById(S.id);const box=$('mtDoneNext');
    if(item&&box){const next=Calc().markDone(item,event.target.value).nextDue;box.innerHTML=next?`Próximo vencimiento: <b>${dmy(next)}</b>`:'Sin próximo vencimiento.'}
  }
}

function init(){
  const section=$('maintenance');
  if(!section||section.dataset.mtReady)return;
  section.dataset.mtReady='1';
  root();
  document.addEventListener('click',event=>{if(event.target.closest('#maintenance,.mt-ov'))onClick(event)});
  document.addEventListener('change',event=>{if(event.target.closest('.mt-ov'))onChange(event)});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.layer&&!S.busy)closeLayer()});
  let was=false;
  const sync=()=>{
    const active=section.classList.contains('active');
    if(active&&!was)render();
    if(!active&&was&&S.layer&&!S.busy)closeLayer();
    was=active;
  };
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__mt){
    const wrapped=function(){
      const result=previous.apply(this,arguments);
      try{if(section.classList.contains('active')&&!S.layer)render()}catch(error){console.warn('[Mantenciones]',error)}
      return result;
    };
    wrapped.__mt=true;
    window.renderAll=wrapped;
  }
}

// Vencidas y por vencer en la Bandeja ADMIN.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({jsArg})=>{
  if(!isAdmin()||!Calc())return [];
  const C=Calc(),t=today();
  return MaintenanceModule.getAll().map(item=>({item,st:C.status(item,t)}))
    .filter(x=>x.st.key==='vencido'||(x.st.key==='por_vencer'))
    .map(({item,st})=>({cat:'ops',rank:st.key==='vencido'?1:(st.days<=7?2:3),tone:st.key==='vencido'?'red':(st.days<=7?'yellow':'blue'),icon:'clipboard',
      title:`${st.key==='vencido'?'Mantención vencida':'Mantención por vencer'} · ${item.name}`,
      detail:[`${C.dueText(st)} (${dmy(st.due)})`,item.provider||''].filter(Boolean).join(' · '),
      tag:st.key==='vencido'?'Vencida':(st.days===0?'Hoy':`${st.days} días`),
      actions:[{label:'Ver',js:`MaintenanceUI.open(${jsArg(item.id)})`},{label:'Marcar hecha',js:`MaintenanceUI.done(${jsArg(item.id)})`,primary:true}]}));
});

window.MaintenanceUI={init,render,open,done,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
