(function(){
'use strict';

/* Historial y restaurar (solo administrador). Supabase guarda copias del
   estado de la empresa (migración 20261224120000_app_state_history.sql):
   aquí se listan, se compara una copia con lo de hoy y se recupera lo
   borrado (una persona con todo lo suyo, o los registros de una lista) o se
   vuelve todo a esa copia. Recuperar lo borrado solo agrega: no toca lo
   demás. Volver todo guarda antes una copia de cómo está ahora.
   Cálculos en history-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const H=()=>window.HistoryCalc;
const current=()=>window.ShiftControlState?.get?.()||window.state||{};
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const stateKey=()=>window.SHIFTCONTROL_CONFIG?.stateKey||'main';
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  shield:'<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  warn:'<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  chev:'<path d="m9 6 6 6-6 6"/>',refresh:'<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>'
};
const WEEK=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const pad=n=>String(n).padStart(2,'0');
const dayKey=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const hm=iso=>{const d=new Date(iso);return `${pad(d.getHours())}:${pad(d.getMinutes())}`};
function dayTitle(iso){
  const d=new Date(iso),t=new Date(),y=new Date();y.setDate(t.getDate()-1);
  const base=`${WEEK[d.getDay()]} ${d.getDate()}`;
  if(dayKey(d)===dayKey(t))return `Hoy, ${base}`;
  if(dayKey(d)===dayKey(y))return `Ayer, ${base}`;
  return `${base} de ${MONTHS[d.getMonth()]}`;
}
function longWhen(iso){const d=new Date(iso);return `${WEEK[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]} a las ${hm(iso)}`}
function ago(iso){
  const min=Math.round((Date.now()-new Date(iso).getTime())/60000);
  if(min<1)return 'recién';if(min<60)return `hace ${min} min`;
  const h=Math.round(min/60);if(h<24)return `hace ${h} h`;
  const d=Math.round(h/24);return `hace ${d} día${d===1?'':'s'}`;
}
function isMissing(error){
  const code=String(error?.code||'');const text=String(error?.message||'');
  return code==='PGRST202'||code==='42883'||/could not find the function|does not exist/i.test(text);
}

const S={list:null,loading:false,error:'',missing:false,selected:null,version:null,versionLoading:false,busy:false,filter:'todo'};

async function load(){
  if(S.loading)return;
  const db=client();
  if(!db||!companyId()){S.error='Sin conexión con el servidor: el historial se guarda en Supabase.';render();return}
  S.loading=true;S.error='';render();
  try{
    const {data,error}=await db.rpc('app_state_history',{p_company_id:companyId(),p_key:stateKey()});
    if(error)throw error;
    S.list=Array.isArray(data)?data:[];S.missing=false;
    if(S.selected&&!S.list.some(x=>x.id===S.selected)){S.selected=null;S.version=null}
  }catch(error){
    if(isMissing(error)){S.missing=true;S.list=[]}
    else S.error=error?.message||'No se pudo cargar el historial.';
  }finally{S.loading=false;render()}
}

async function select(id){
  S.selected=id;S.version=null;S.versionLoading=true;render();
  try{
    const {data,error}=await client().rpc('app_state_version',{p_company_id:companyId(),p_id:id});
    if(error)throw error;
    if(S.selected===id)S.version=data;
  }catch(error){notify(error?.message||'No se pudo abrir la copia.');S.selected=null}
  finally{S.versionLoading=false;render()}
}

function recover(items,what){
  const C=H();
  const out=C.restore(current(),items);
  if(!out.added){notify('Eso ya está en la app: no había nada que recuperar.');return}
  window.ShiftControlState.replace(out.state);
  window.log?.(`Historial: se recuperó ${what} (${out.added} registro${out.added===1?'':'s'})`);
  if(typeof window.save==='function')window.save();
  if(typeof window.renderAll==='function')window.renderAll();
  notify(`Listo: se recuperó ${what}.`);
  render();
}

async function restoreAll(){
  const v=S.version;if(!v||S.busy)return;
  if(!confirm(`¿Volver TODO a como estaba el ${longWhen(v.savedAt)}?\n\nSe pierde lo que se hizo después en toda la app (turnos, asistencias, pagos, etc.). Antes se guarda una copia de cómo está ahora, así que se puede deshacer desde esta misma pantalla.`))return;
  S.busy=true;render();
  try{
    await window.ShiftControlStorage?.pushState?.();
    const {error}=await client().rpc('app_state_restore',{p_company_id:companyId(),p_key:stateKey(),p_id:v.id});
    if(error)throw error;
    notify('Listo: la app volvió a esa copia. Cargando…');
    const pulled=await window.ShiftControlStorage?.pullRemote?.();
    if(!pulled){setTimeout(()=>location.reload(),600);return}
    S.selected=null;S.version=null;await load();
  }catch(error){notify(error?.message||'No se pudo restaurar.')}
  finally{S.busy=false;render()}
}

/* --------------------------------------------------------------- vista */
function root(){
  const section=$('history');if(!section)return null;
  let el=$('historyRoot');
  if(!el){el=document.createElement('div');el.id='historyRoot';section.appendChild(el)}
  return el;
}
const chip=(text,cls='')=>`<span class="sx-chip ${cls}">${esc(text)}</span>`;
function deltaChips(list){
  const C=H();
  return list.slice(0,2).map(x=>chip(`${x.delta>0?'+':'−'}${C.count(x.key,Math.abs(x.delta))}`,x.delta<0?'bad':'ok')).join('');
}
function filtered(){
  const keys={personas:['employees','evaluations'],turnos:['plans','executions','absences','additional','requests','holidays'],dinero:['invoices','cashShortages','payments','expenses','deposits','additional']}[S.filter];
  if(!keys)return S.list;
  return S.list.filter((v,i)=>{
    const next=i?S.list[i-1].stats:statsNow();
    return H().statsDelta(v.stats,next).some(x=>keys.includes(x.key))||v.reason!=='auto';
  });
}
function statsNow(){
  const s=current(),out={};
  Object.keys(s).forEach(k=>{if(Array.isArray(s[k]))out[k]=s[k].length});
  return out;
}
function listHtml(){
  const C=H();
  const rows=[];let lastDay='';
  const all=S.list;
  filtered().forEach(v=>{
    const i=all.indexOf(v);
    const next=i?all[i-1].stats:statsNow();
    const delta=C.statsDelta(v.stats,next);
    const d=dayKey(new Date(v.savedAt));
    if(d!==lastDay){rows.push(`<div class="hx-day">${esc(dayTitle(v.savedAt))}</div>`);lastDay=d}
    const what=v.reason==='borrado'?`Antes de un borrado de ${v.savedBy}`:v.reason==='antes de restaurar'?`Antes de restaurar · ${v.savedBy}`:`Antes de cambios de ${v.savedBy}`;
    const reason=v.reason==='borrado'?chip('Borrado','bad'):v.reason==='antes de restaurar'?chip('Restauración','info'):'';
    rows.push(`<button type="button" class="hx-row${S.selected===v.id?' on':''}${v.reason==='borrado'?' del':''}" data-hx-pick="${v.id}"><time>${hm(v.savedAt)}</time><div class="hx-tx"><b>${esc(what)}</b><small>${delta.length?'Después cambió: '+esc(delta.slice(0,3).map(x=>`${x.delta>0?'+':'−'}${C.count(x.key,Math.abs(x.delta))}`).join(' · ')):'Después cambiaron datos sin agregar ni borrar registros'}</small></div><div class="hx-chips">${reason}${deltaChips(delta)}</div>${svg(ICON.chev)}</button>`);
  });
  if(!rows.length)rows.push('<div class="sx-empty">No hay copias con cambios de ese tipo.</div>');
  return `<div class="sx-card hx-list">${rows.join('')}</div>`;
}
function previewHtml(){
  if(!S.selected)return `<div class="sx-card hx-prev hx-hint"><div class="sx-empty">${svg(ICON.undo)}<b>Elige una copia</b>Verás qué cambió desde entonces y qué se puede recuperar.</div></div>`;
  if(S.versionLoading||!S.version)return '<div class="sx-card hx-prev"><div class="sx-empty">Abriendo la copia…</div></div>';
  const C=H(),v=S.version,cmp=C.compare(v.data||{},current());
  const people=cmp.people.map((p,i)=>`<div class="hx-person"><span class="hx-av">${esc((p.employee.name||'?').split(/\s+/).map(w=>w[0]).slice(0,2).join(''))}</span><div><b>${esc(p.employee.name||'Sin nombre')}</b><small>Ya no está${p.total?` · con ${esc(Object.entries(p.related).map(([k,l])=>C.count(k,l.length)).join(', '))}`:''}</small></div><button type="button" class="btn primary" data-hx-person="${i}"${S.busy?' disabled':''}>${svg(ICON.user)}Recuperar</button></div>`).join('');
  const lists=cmp.collections.filter(c=>c.key!=='employees'&&!c.skip&&c.missing.length).map(c=>`<div class="hx-dl"><span>${esc(c.label)}</span><b>${c.then.toLocaleString('es-CL')} <i>→</i> ${c.now.toLocaleString('es-CL')}</b><em class="bad">${esc(C.count(c.key,c.missing.length))} de esta copia ya no ${c.missing.length===1?'está':'están'}${c.added?` · ${c.added.toLocaleString('es-CL')} nuevo${c.added===1?'':'s'} después`:''}</em><button type="button" class="btn" data-hx-list="${esc(c.key)}"${S.busy?' disabled':''}>Recuperar ${c.missing.length===1?'el borrado':`los ${c.missing.length.toLocaleString('es-CL')}`}</button></div>`).join('');
  const onlyAdded=cmp.collections.filter(c=>!c.skip&&!c.missing.length&&c.added).map(c=>`${C.count(c.key,c.added)}`);
  const nothing=!people&&!lists;
  return `<div class="sx-card hx-prev">
    <div class="sx-ph"><div><h3>Copia del ${esc(longWhen(v.savedAt))}</h3><p class="sx-sub">${v.reason==='borrado'?'Justo antes de un borrado':v.reason==='antes de restaurar'?'Guardada antes de una restauración':'Así estaba la app en ese momento'}</p></div></div>
    ${people?`<div class="hx-sec"><h4>Personas borradas después</h4>${people}</div>`:''}
    ${lists?`<div class="hx-sec"><h4>Registros borrados después</h4><div class="hx-diff">${lists}</div></div>`:''}
    ${nothing?`<div class="sx-alert ok"><span class="sx-ico ok">${svg(ICON.shield)}</span><div><b>Nada de esta copia se ha borrado</b>${onlyAdded.length?`Después solo se agregó: ${esc(onlyAdded.slice(0,4).join(', '))}.`:'Desde entonces solo hubo cambios de datos.'}</div></div>`:`<div class="sx-alert info"><span class="sx-ico info">${svg(ICON.info)}</span><div><b>Recuperar solo agrega</b>Trae de vuelta lo borrado y deja todo lo demás como está ahora.</div></div>`}
    <div class="hx-all"><button type="button" class="btn" data-hx-all${S.busy?' disabled':''}>${svg(ICON.undo)}${S.busy?'Restaurando…':'Volver todo a esta copia'}</button><small>Reemplaza todo lo que se hizo después. Antes se guarda una copia de cómo está ahora.</small></div>
  </div>`;
}
function render(){
  const el=root();if(!el||!H())return;
  el.className='sx hx';
  if(!isAdmin()){el.innerHTML='<div class="sx-card"><div class="sx-empty">Solo el administrador ve el historial y restaura.</div></div>';return}
  if(S.list===null&&!S.loading&&!S.error)load();
  const head=`<div class="sx-head"><div><h1>Historial y restaurar</h1><p>Supabase guarda copias de toda la app mientras se trabaja. Si algo se borra o sale mal, aquí se ve qué cambió y se recupera.</p></div>
    <div class="sx-acts"><div class="sx-seg">${[['todo','Todo'],['personas','Personas'],['turnos','Turnos'],['dinero','Dinero']].map(([k,l])=>`<button type="button" class="${S.filter===k?'on':''}" data-hx-filter="${k}">${l}</button>`).join('')}</div><button type="button" class="btn" data-hx-reload${S.loading?' disabled':''}>${svg(ICON.refresh)}Actualizar</button></div></div>`;
  if(S.missing){el.innerHTML=`${head}<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.warn)}</span><div><b>Falta activar el historial en Supabase</b>Pega en el SQL Editor la migración <code>20261224120000_app_state_history.sql</code>. Desde ese momento se empiezan a guardar las copias.</div></div>`;return}
  if(S.error){el.innerHTML=`${head}<div class="sx-alert bad"><span class="sx-ico bad">${svg(ICON.warn)}</span><div><b>No se pudo cargar el historial</b>${esc(S.error)}</div></div>`;return}
  if(!S.list){el.innerHTML=`${head}<div class="sx-kpis">${'<div class="sx-kpi"><small>&nbsp;</small><b>&nbsp;</b><span>&nbsp;</span></div>'.repeat(4)}</div><div class="sx-card"><div class="sx-empty">Cargando copias…</div></div>`;return}
  const list=S.list;
  const last=list[0];
  const deletes=list.filter(v=>v.reason==='borrado');
  const days=new Set(list.map(v=>dayKey(new Date(v.savedAt)))).size;
  const kpis=`<div class="sx-kpis">
    <div class="sx-kpi ${last?'ok':''}"><small>Última copia</small><b>${last?esc(ago(last.savedAt)):'—'}</b><span>${last?'Se guardan solas al trabajar':'Aparecerá con el próximo cambio'}</span></div>
    <div class="sx-kpi"><small>Copias guardadas</small><b>${list.length.toLocaleString('es-CL')}</b><span>De ${days} día${days===1?'':'s'} · se guardan 30 días</span></div>
    <div class="sx-kpi ${deletes.length?'warn':''}"><small>Borrados</small><b>${deletes.length}</b><span>${deletes.length?`Último ${esc(ago(deletes[0].savedAt))}`:'Ninguno en el historial'}</span></div>
    <div class="sx-kpi"><small>Cómo se guardan</small><b>15 min</b><span>Una copia cada 15 min y al tiro si se borra algo</span></div></div>`;
  if(!list.length){el.innerHTML=`${head}${kpis}<div class="sx-card"><div class="sx-empty">Todavía no hay copias: la primera se guarda con el próximo cambio en la app.</div></div>`;return}
  el.innerHTML=`${head}${kpis}<div class="hx-grid">${listHtml()}${previewHtml()}</div>`;
}

function onClick(event){
  const t=event.target.closest('button');if(!t||!root()?.contains(t))return;
  if(t.dataset.hxPick){select(Number(t.dataset.hxPick));return}
  if(t.dataset.hxFilter){S.filter=t.dataset.hxFilter;render();return}
  if(t.hasAttribute('data-hx-reload')){load();return}
  if(t.hasAttribute('data-hx-all')){restoreAll();return}
  const C=H();
  if(t.dataset.hxPerson!==undefined&&S.version){
    const p=C.compare(S.version.data||{},current()).people[Number(t.dataset.hxPerson)];
    if(p&&confirm(`¿Recuperar a ${p.employee.name}${p.total?' con lo suyo':''}?\n\nSe agrega a la app sin cambiar nada más.`))recover(C.personItems(p),p.employee.name||'la persona');
    return;
  }
  if(t.dataset.hxList&&S.version){
    const c=C.compare(S.version.data||{},current()).collections.find(x=>x.key===t.dataset.hxList);
    if(c&&confirm(`¿Recuperar ${C.count(c.key,c.missing.length)} de ${c.label}?\n\nSe agrega${c.missing.length===1?'':'n'} a la app sin cambiar nada más.`))recover({[c.key]:c.missing},C.count(c.key,c.missing.length));
  }
}
function init(){
  const section=$('history');
  if(!section||section.dataset.hxReady)return;
  section.dataset.hxReady='1';
  root();
  section.addEventListener('click',onClick);
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was){S.list=null;render()}was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
}

window.HistoryUI={init,render,load,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
