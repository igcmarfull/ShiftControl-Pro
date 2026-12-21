(function(){
'use strict';

/* Reposición antes del peak (administración y jefa de tienda).
   La administración elige qué productos se reponen en sala, cuánto cabe en la góndola y dónde están.
   Cada día el servidor arma la lista con lo que se vende ese mismo día de la semana (promedio de las
   últimas semanas del POS) frente a lo que cabe: entra si se vende al menos el 30 % de la góndola.
   La trabajadora de tienda marca cada producto en su portal; aquí también se puede marcar. Lo que no
   esté listo a la hora límite se avisa al celular (Edge Function notify, corrida de cada hora «day»).
   La hora límite sugerida sale del mapa de ventas por hora (Análisis de ventas): una hora antes del peak.
   Datos en Supabase (migración 20270101120000_rondas_reposicion.sql); sin ella, la pantalla lo dice. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const role=()=>window.ShiftControlPermissions?.getRole?.()||null;
const isAdmin=()=>role()==='ADMIN';
const canSee=()=>isAdmin()||(role()==='CHIEF'&&window.ShiftControlPermissions?.getArea?.()==='TIENDA');
const appState=()=>window.ShiftControlState?.get?.()||null;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const pad=n=>String(n).padStart(2,'0');
const num=(v,d=0)=>Number(v||0).toLocaleString('es-CL',{maximumFractionDigits:d});
const hm=iso=>{const d=new Date(iso);return `${pad(d.getHours())}:${pad(d.getMinutes())}`};
const WD=['domingos','lunes','martes','miércoles','jueves','viernes','sábados'];
const missing=error=>['PGRST202','PGRST205','42P01','42883'].includes(error?.code)||/could not find|does not exist|schema cache/i.test(String(error?.message||''));
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  box:'<path d="M3 7.5 12 3l9 4.5-9 4.5z"/><path d="M3 7.5V17l9 4.5 9-4.5V7.5M12 12v9.5"/>',
  ok:'<path d="m5 12 5 5 9-10"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',x:'<path d="M6 6l12 12M18 6 6 18"/>'
};

const S={status:'idle',error:'',data:null,products:[],draft:null,busy:'',saving:false,seq:0,loadedAt:0};

/* ------------------------------------------------------------ datos */
async function load(){
  const db=client(),company=companyId(),seq=++S.seq;
  if(!db||!company){S.status='error';S.error='No hay sesión activa.';return}
  S.status='loading';
  try{
    const res=await db.rpc('inv_restock_today',{p_company_id:company});
    if(seq!==S.seq)return;
    if(res.error)throw res.error;
    S.data=res.data||null;S.status='ready';S.error='';S.loadedAt=Date.now();
    if(isAdmin()){
      const [p,i]=await Promise.all([
        db.from('inv_products').select('id, name, code, inventory_id, control_unit').eq('company_id',company).eq('active',true).order('name').range(0,4999),
        db.from('inv_inventories').select('id, name').eq('company_id',company).eq('active',true)
      ]);
      const inv=new Map((i.data||[]).map(x=>[x.id,x.name]));
      S.products=(p.data||[]).filter(x=>inv.has(x.inventory_id)).map(x=>({...x,inventoryName:inv.get(x.inventory_id)}));
    }
  }catch(error){
    if(seq!==S.seq)return;
    S.status=missing(error)?'missing':'error';S.error=String(error?.message||'No se pudo leer la reposición.');
  }
}
async function refresh(){S.status='loading';render();await load();render()}

// Hora del peak de ventas para un día de la semana (mapa de ventas por hora), o null.
function peakHour(dow){
  try{
    const H=window.SalesHourlyCalc,h=H?.heat?.(appState()?.salesHourly||{},{weeks:8});
    const row=h?.grid?.[dow];if(!row)return null;
    let best=null;row.forEach((v,hour)=>{if(v!==null&&hour>=8&&hour<=22&&(best===null||v>row[best]))best=hour});
    return best;
  }catch(_e){return null}
}

/* ------------------------------------------------------------ pantalla */
const kpi=(label,value,note,tone='')=>`<div class="sx-kpi ${tone}"><small>${esc(label)}</small><b>${value}</b><span>${note}</span></div>`;
function listHtml(d){
  const items=Array.isArray(d.items)?d.items:[];
  if(!items.length){
    const why=!d.configured?(isAdmin()?'Elige abajo qué productos se reponen y cuánto cabe en sala.':'La administración todavía no elige los productos.')
      :!d.days_with_sales?`No hay ventas del POS cargadas de los ${WD[d.dow]} anteriores.`:`Hoy ningún producto vende lo suficiente para reponer antes del peak.`;
    return `<div class="sx-card"><div class="sx-empty"><span class="sx-ico ${d.configured&&d.days_with_sales?'ok':'info'}">${svg(d.configured&&d.days_with_sales?ICON.ok:ICON.info)}</span><b>Nada que reponer hoy</b>${esc(why)}</div></div>`;
  }
  const groups=[];
  items.forEach(i=>{const k=i.place||'Sala';let g=groups.find(x=>x.k===k);if(!g){g={k,list:[]};groups.push(g)}g.list.push(i)});
  const late=new Date().getHours()>=Number(d.ready_by);
  const rows=groups.map(g=>`<tr class="rs-gh"><td colspan="4">${esc(g.k)}</td></tr>${g.list.map(i=>{
    const on=Boolean(i.done_at),busy=S.busy===i.product_id;
    const chip=on?`<span class="sx-chip ok">Hecho ${esc(hm(i.done_at))}${i.done_by?` · ${esc(String(i.done_by).split(' ')[0])}`:''}</span>`:`<span class="sx-chip ${late?'bad':'warn'}">${late?'Atrasado':'Pendiente'}</span>`;
    return `<tr><td><b>${esc(i.name)}</b><small>${esc([i.code,i.unit].filter(Boolean).join(' · '))}</small></td><td class="n">${num(i.capacity)}</td><td class="n">~${num(i.avg,1)}</td>
      <td class="rs-st">${chip}<button type="button" class="btn" data-rs-mark="${esc(i.product_id)}"${busy?' disabled':''}>${on?'Desmarcar':'Marcar'}</button></td></tr>`;
  }).join('')}`).join('');
  return `<div class="sx-card"><div class="sx-ph"><div><h3>Lista de hoy</h3><p class="sx-sub">Llenar cada producto hasta lo que cabe en sala. Lista antes de las ${pad(d.ready_by)}:00.</p></div></div>
    <div class="sx-tw rs-t"><table class="sx-table"><thead><tr><th>Producto</th><th class="n">Cabe en sala</th><th class="n">Se venden los ${esc(WD[d.dow])}</th><th>Estado</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function whyHtml(d,peak){
  return `<div class="sx-card rs-why"><h3>Por qué estos productos</h3><ul>
    <li>Se compara lo que se vende los ${esc(WD[d.dow])} (promedio de las últimas ${d.weeks} semanas del POS, ${d.days_with_sales} con ventas cargadas) con lo que cabe en la góndola.</li>
    <li>Entra a la lista si se vende al menos el 30 % de lo que cabe: si no se repone antes, es fácil que se acabe en sala con stock en bodega.</li>
    <li>${peak!==null?`El peak de los ${esc(WD[d.dow])} es cerca de las ${pad(peak)}:00 (mapa de ventas por hora).`:'Para sugerir la hora límite, sube el reporte de ventas por hora en Análisis de ventas.'} Lo que no esté listo a las ${pad(d.ready_by)}:00 se avisa al celular de la jefa de tienda y de la administración.</li></ul></div>`;
}
function configHtml(d){
  if(!isAdmin())return '';
  const draft=S.draft||{active:Boolean(d.active),ready_by:Number(d.ready_by)||17,weeks:Number(d.weeks)||6,items:(d.config_items||[]).map(x=>({...x}))};
  S.draft=draft;
  const byId=new Map(S.products.map(p=>[p.id,p]));
  const chosen=new Set(draft.items.map(x=>x.product_id));
  const options=S.products.filter(p=>!chosen.has(p.id)).sort((a,b)=>a.inventoryName.localeCompare(b.inventoryName)||a.name.localeCompare(b.name));
  const peak=peakHour(Number(d.dow));
  const hours=Array.from({length:24},(_,h)=>`<option value="${h}"${h===draft.ready_by?' selected':''}>${pad(h)}:00</option>`).join('');
  const rows=draft.items.map((x,i)=>{const p=byId.get(x.product_id);return `<div class="rs-ci"><div><b>${esc(p?.name||'Producto')}</b><small>${esc(p?.inventoryName||'')}</small></div>
    <label>Cabe en sala<input type="number" min="1" max="9999" step="1" inputmode="numeric" data-rs-cap="${i}" value="${esc(x.capacity)}"></label>
    <label>Dónde<input maxlength="60" data-rs-place="${i}" value="${esc(x.place||'')}" placeholder="Ej.: Bebidas"></label>
    <button type="button" class="btn rs-x" data-rs-rm="${i}" aria-label="Quitar ${esc(p?.name||'producto')}">${svg(ICON.x)}</button></div>`}).join('');
  return `<details class="sx-card rs-cfg"${!d.configured?' open':''}><summary><h3>Qué se repone</h3><span class="sx-chip ${draft.active?'ok':''}">${draft.active?'Activo':'Apagado'}</span></summary>
    <label class="rs-sw"><input type="checkbox" data-rs-cfg="active"${draft.active?' checked':''}> Mostrar la lista en el portal de las trabajadoras de tienda y avisar a la hora límite</label>
    <div class="sx-grid2"><label class="sx-f">Hora límite<select data-rs-cfg="ready_by">${hours}</select>${peak!==null?`<small>El peak de los ${esc(WD[d.dow])} es cerca de las ${pad(peak)}:00: sugerido ${pad(Math.max(0,peak-1))}:00.</small>`:''}</label>
      <label class="sx-f">Semanas para el promedio<select data-rs-cfg="weeks">${[4,6,8,10,12].map(w=>`<option value="${w}"${w===draft.weeks?' selected':''}>${w} semanas</option>`).join('')}</select></label></div>
    <div class="rs-cis">${rows||'<p class="rd-note">Todavía no hay productos.</p>'}</div>
    <select class="rs-add" data-rs-add><option value="">Agregar producto…</option>${options.map(p=>`<option value="${esc(p.id)}">${esc(`${p.inventoryName} · ${p.name}`)}</option>`).join('')}</select>
    <div class="sx-mod-acts"><button type="button" class="btn primary" data-rs-save${S.saving?' disabled':''}>${S.saving?'Guardando…':'Guardar'}</button></div></details>`;
}
function render(){
  const root=$('reposicionRoot');
  if(!root||!$('reposicion')?.classList.contains('active'))return;
  if(!canSee()){root.innerHTML='<div class="sx"><div class="sx-card"><div class="sx-empty">Solo para administración y jefa de tienda.</div></div></div>';return}
  if(S.status==='idle'){refresh();return}
  const head=`<div class="sx-head"><div><h1>Reposición antes del peak</h1><p>La góndola llena antes de la hora de más venta: la lista sale de lo que se vende cada día de la semana.</p></div><div class="sx-acts"><button type="button" class="btn" data-rs-reload>Actualizar</button></div></div>`;
  let body='';
  if(S.status==='loading'&&!S.data)body='<div class="inv-skel" aria-busy="true"><div class="inv-stats"><i></i><i></i><i></i><i></i></div><div class="inv-cards"><i class="c"></i></div></div>';
  else if(S.status==='missing')body=`<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.info)}</span><b>La reposición todavía no está activada en el servidor</b>${isAdmin()?'Falta aplicar la migración <code>20270101120000_rondas_reposicion.sql</code> en Supabase. El resto de la app sigue igual.':'Avísale a la administración.'}</div></div>`;
  else if(S.status==='error'&&!S.data)body=`<div class="sx-alert"><span class="sx-ico bad">${svg(ICON.alert)}</span><div><b>No se pudo leer la reposición</b>${esc(S.error)}</div><button type="button" class="btn" data-rs-reload>Reintentar</button></div>`;
  else{
    const d=S.data||{};
    const items=Array.isArray(d.items)?d.items:[];
    const done=items.filter(i=>i.done_at).length;
    const late=new Date().getHours()>=Number(d.ready_by)&&done<items.length;
    const peak=peakHour(Number(d.dow));
    body=`${d.active?'':`<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.info)}</span><div><b>Apagada</b>${isAdmin()?' Actívala abajo para que la lista aparezca en el portal de tienda.':' La administración todavía no la activa.'}</div></div>`}
      <div class="sx-kpis">${kpi('Para llevar hoy',String(items.length),`de ${d.configured||0} productos elegidos`)}
      ${kpi('Listos',`${done} de ${items.length}`,late?'pasó la hora límite':'se marcan en el portal',late?'bad':done===items.length&&items.length?'ok':'')}
      ${kpi('Hora límite',`${pad(d.ready_by??17)}:00`,peak!==null?`peak cerca de las ${pad(peak)}:00`:'sin mapa de ventas por hora')}
      ${kpi('Basado en',`${d.days_with_sales||0} ${WD[d.dow]||''}`,`últimas ${d.weeks||6} semanas del POS`)}</div>
      ${listHtml(d)}${whyHtml(d,peak)}${configHtml(d)}`;
  }
  root.innerHTML=`<div class="sx rd rs">${head}${body}</div>`;
}

/* ------------------------------------------------------------ acciones */
async function mark(id){
  const item=(S.data?.items||[]).find(i=>i.product_id===id);
  if(!item||S.busy)return;
  S.busy=id;render();
  try{
    const res=await client().rpc('inv_restock_mark',{p_company_id:companyId(),p_product_id:id,p_done:!item.done_at});
    if(res.error)throw res.error;
    S.data=res.data||S.data;
  }catch(error){notify(missing(error)?'La reposición todavía no está activada en el servidor.':String(error?.message||'No se pudo marcar.'))}
  S.busy='';render();
}
async function save(){
  const d=S.draft;if(!d||!isAdmin()||S.saving)return;
  if(d.items.some(x=>!(Number(x.capacity)>=1&&Number(x.capacity)<=9999))){notify('Revisa «Cabe en sala»: un número entero desde 1.');return}
  S.saving=true;render();
  try{
    const res=await client().rpc('inv_restock_config_save',{p_company_id:companyId(),p_config:{active:d.active,ready_by:d.ready_by,weeks:d.weeks,
      items:d.items.map(x=>({product_id:x.product_id,capacity:Math.round(Number(x.capacity)),place:String(x.place||'').trim().slice(0,60)}))}});
    if(res.error)throw res.error;
    S.data=res.data;S.draft=null;notify('Reposición guardada');
  }catch(error){notify(missing(error)?'La reposición todavía no está activada en el servidor.':String(error?.message||'No se pudo guardar.'))}
  S.saving=false;render();
}

document.addEventListener('click',event=>{
  const t=event.target.closest('#reposicion button');if(!t)return;
  const d=t.dataset;
  if(d.rsReload!==undefined){S.draft=null;refresh();return}
  if(d.rsMark){mark(d.rsMark);return}
  if(d.rsRm!==undefined&&S.draft){S.draft.items.splice(Number(d.rsRm),1);render();return}
  if(d.rsSave!==undefined){save();return}
});
document.addEventListener('change',event=>{
  const t=event.target;if(!t.closest?.('#reposicion')||!S.draft)return;
  const d=t.dataset;
  if(d.rsCfg==='active'){S.draft.active=t.checked;render();return}
  if(d.rsCfg==='ready_by'||d.rsCfg==='weeks'){S.draft[d.rsCfg]=Number(t.value);return}
  if(d.rsAdd!==undefined&&t.value){
    const last=S.draft.items[S.draft.items.length-1];
    S.draft.items.push({product_id:t.value,capacity:'',place:last?.place||''});render();
    document.querySelector(`#reposicion [data-rs-cap="${S.draft.items.length-1}"]`)?.focus();return;
  }
});
document.addEventListener('input',event=>{
  const t=event.target;if(!t.closest?.('#reposicion')||!S.draft)return;
  if(t.dataset.rsCap!==undefined){const x=S.draft.items[Number(t.dataset.rsCap)];if(x)x.capacity=t.value;return}
  if(t.dataset.rsPlace!==undefined){const x=S.draft.items[Number(t.dataset.rsPlace)];if(x)x.place=t.value;return}
});

function init(){
  const section=$('reposicion');
  if(!section||section.dataset.rsReady)return;
  section.dataset.rsReady='1';
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was){if(Date.now()-S.loadedAt>60000)S.status='idle';render()}was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
}
window.RestockUI={init,render,refresh,state:S,peakHour};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
