/* Agregados del portal para la tienda (se enganchan con window.WorkerPortalExtras, ver worker-portal.js):
   1. Temperaturas: en la mañana y en la tarde, anotar la temperatura de cada refrigerador y congelador.
   2. Insumos: avisar que algo se está acabando o se acabó (vasos, café, servilletas…).
   Las listas llegan en worker_portal_items (portal_items «fridges» y «supplies», que lee worker-portal-ops.js) y se
   guardan con worker_portal_report (migración 20270131120000_tienda_incognito.sql). Sin la migración no aparece nada. */
(function(){
'use strict';

const F={temps:{},note:'',error:'',busy:'',sent:{}};
const pad=n=>String(n).padStart(2,'0');
const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const uuid=()=>crypto.randomUUID?crypto.randomUUID():'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
const P={
  thermo:'<path d="M10 4a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 9v6"/>',
  cup:'<path d="M5 8h12l-1.5 12h-9z"/><path d="M4 5h14v3H4z"/>'
};
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true">${P[k]||''}</svg>`;
const ops=()=>window.WorkerPortalOps?.state||null;
const item=kind=>{const o=ops();return o&&o.state==='ok'?(o.items||[]).find(i=>i&&i.kind===kind&&i.active):null};
const fridges=()=>{const it=item('fridges');return Array.isArray(it?.data?.fridges)?it.data.fridges:[]};
const supplies=()=>{const it=item('supplies');return Array.isArray(it?.data?.items)?it.data.items:[]};
const fmt=n=>(Number(n)||0).toLocaleString('es-CL',{maximumFractionDigits:1});

/* ------------------------------------------------------------ temperaturas */
// Qué registro toca: la mañana (hasta las 12) y la tarde (desde las 12, hasta las 20). Después sigue como atrasado.
function slotNow(){
  const o=ops();if(!o||!fridges().length)return null;
  const done=new Set((o.tempsToday||[]).map(t=>String(t.slot)));
  const h=new Date().getHours();
  if(!done.has('am'))return {key:'am',label:'de la mañana',late:h>=12,until:12};
  if(h>=12&&!done.has('pm'))return {key:'pm',label:'de la tarde',late:h>=20,until:20};
  return null;
}
// En los congeladores se anota bajo cero aunque se escriba sin el signo.
function value(f,raw){
  const s=String(raw??'').trim().replace(',','.');
  if(!/^-?\d{1,2}(\.\d)?$/.test(s))return null;
  let n=Number(s);
  if(f.kind==='congelado'&&n>0)n=-n;
  return n;
}
const outOf=(f,n)=>n!==null&&(n<Number(f.min)||n>Number(f.max));
function tempCard(api){
  const s=slotNow();if(!s)return '';
  const {esc}=api,n=fridges().length;
  return `<section class="wp-card wp-offers wp-xo wp-fr"><div class="wp-h"><b>Temperaturas</b><span class="${s.late?'bad':''}">${s.late?'atrasado':`antes de las ${s.until}:00`}</span></div>
    <div class="wp-offer"><div class="wp-offer-t"><span class="wp-sign-i">${icon('thermo')}</span><div><b>Anota la temperatura ${esc(s.label)}</b><small>${n===1?'1 equipo':`${n} equipos`}: ${esc(fridges().slice(0,3).map(f=>f.name).join(', '))}${n>3?'…':''}. Toma menos de un minuto.</small></div></div>
    <button type="button" class="wp-primary" data-wp-fr-open>${icon('thermo')}Anotar temperaturas</button></div></section>`;
}
function tempSheet(api){
  const {esc,svg}=api,s=slotNow(),list=fridges();
  if(!s)return `<p class="wp-hint">Ya está anotado. ¡Gracias!</p><div class="wp-offer-b"><button type="button" class="wp-primary" data-wp-close>${svg('check')}Cerrar</button></div>`;
  const anyOut=list.some(f=>outOf(f,value(f,F.temps[f.id])));
  const rows=list.map(f=>{
    const v=value(f,F.temps[f.id]),bad=outOf(f,v);
    return `<label class="wp-fr-row${bad?' bad':v!==null?' ok':''}"><span><b>${esc(f.name)}</b><small>${f.kind==='congelado'?'Congelado':'Refrigerado'} · ${fmt(f.min)} a ${fmt(f.max)} °C</small></span>
      <span class="wp-fr-in"><input data-wp-fr-t="${esc(f.id)}" value="${esc(F.temps[f.id]??'')}" inputmode="decimal" autocomplete="off" placeholder="${f.kind==='congelado'?'-18':'4'}" aria-label="${esc(`Temperatura de ${f.name}`)}"><em>°C</em></span>
      ${bad?`<small class="wp-fr-bad">Marca ${fmt(v)} °C: está fuera de rango. Revisa que la puerta cierre bien y avisa a tu jefatura.</small>`:''}</label>`;
  }).join('');
  return `<p class="wp-hint">Mira el termómetro de cada equipo y escribe el número. En los congeladores no hace falta el signo menos.</p>${rows}
    ${anyOut?`<label class="wp-xr-note"><span>¿Qué hiciste? (opcional)</span><input data-wp-fr-note value="${esc(F.note)}" maxlength="200" placeholder="Ej.: cerré bien la puerta y avisé"></label>`:''}
    ${F.error?`<p class="wp-xr-err">${esc(F.error)}</p>`:''}
    <div class="wp-offer-b"><button type="button" class="wp-ghost" data-wp-close>Cancelar</button><button type="button" class="wp-primary" data-wp-fr-send${F.busy?' disabled':''}>${svg('check')}${F.busy==='temp'?'Guardando…':'Guardar'}</button></div>`;
}
async function sendTemps(api){
  const s=slotNow();if(!s||F.busy)return;
  const list=fridges();
  const readings=[];
  for(const f of list){
    const v=value(f,F.temps[f.id]);
    if(v===null){F.error=`Falta la temperatura de ${f.name}.`;return api.render()}
    readings.push({id:f.id,name:f.name,temp:String(v)});
  }
  F.busy='temp';F.error='';api.render();
  try{
    const {error}=await api.client().rpc('worker_portal_report',{p_request_id:uuid(),p_kind:'temperature',p_data:{date:iso(new Date()),slot:s.key,readings,note:F.note.trim().slice(0,200)}});
    if(error)throw error;
    const o=ops();if(o){o.tempsToday=o.tempsToday||[];o.tempsToday.push({slot:s.key,name:'',at:new Date().toISOString()})}
    const bad=list.some(f=>outOf(f,value(f,F.temps[f.id])));
    F.busy='';F.temps={};F.note='';api.closeSheet();api.toast(bad?'Guardado. Avisa a tu jefatura del equipo fuera de rango.':'Listo: temperaturas anotadas');
  }catch(error){F.busy='';F.error=api.missingFunction(error)?'Esta opción todavía no está activa. Avísale a tu jefatura.':api.friendly(error);api.render()}
}

/* ------------------------------------------------------------ insumos */
const sentKey=()=>`wp.insumos.${iso(new Date())}`;
function loadSent(){try{F.sent=JSON.parse(localStorage.getItem(sentKey())||'{}')||{}}catch(_e){F.sent={}}}
function supplyCard(api){
  if(!supplies().length)return '';
  return `<section class="wp-card wp-xo-q wp-fr-q"><div class="wp-h"><b>Insumos</b></div><div class="wp-xo-qb"><button type="button" class="wp-ghost" data-wp-sp-open>${icon('cup')}Se está acabando algo</button></div></section>`;
}
function supplySheet(api){
  const {esc}=api;loadSent();
  const rows=supplies().map(s=>{
    const sent=F.sent[s.id];
    return `<div class="wp-fr-sp"><b>${esc(s.name)}</b>${sent?`<span class="wp-fr-ok">${api.svg('check')}Avisado: ${sent==='agotado'?'se acabó':'queda poco'}</span>`:`<span class="wp-fr-b"><button type="button" class="wp-ghost" data-wp-sp="${esc(s.id)}|poco"${F.busy?' disabled':''}>Queda poco</button><button type="button" class="wp-ghost wp-fr-x" data-wp-sp="${esc(s.id)}|agotado"${F.busy?' disabled':''}>Se acabó</button></span>`}</div>`;
  }).join('');
  return `<p class="wp-hint">Toca lo que se está acabando. Le llega a la administración para la lista de compras.</p>${rows}
    ${F.error?`<p class="wp-xr-err">${esc(F.error)}</p>`:''}<div class="wp-offer-b"><button type="button" class="wp-primary" data-wp-close>${api.svg('check')}Listo</button></div>`;
}
async function sendSupply(api,id,level){
  const s=supplies().find(x=>String(x.id)===String(id));if(!s||F.busy)return;
  F.busy='supply';F.error='';api.render();
  try{
    const {error}=await api.client().rpc('worker_portal_report',{p_request_id:uuid(),p_kind:'supply',p_data:{id:s.id,name:s.name,level}});
    if(error)throw error;
    loadSent();F.sent[s.id]=level;try{localStorage.setItem(sentKey(),JSON.stringify(F.sent))}catch(_e){}
    F.busy='';api.render();api.toast(`Avisado: ${s.name.toLowerCase()}`);
  }catch(error){F.busy='';F.error=api.missingFunction(error)?'Esta opción todavía no está activa. Avísale a tu jefatura.':api.friendly(error);api.render()}
}

/* ------------------------------------------------------------ enganche */
(window.WorkerPortalExtras=window.WorkerPortalExtras||[]).push({
  card(api){return tempCard(api)+supplyCard(api)},
  sheets:{
    frtemps:['Temperaturas',api=>tempSheet(api)],
    frsupply:['Insumos',api=>supplySheet(api)]
  },
  click(api,ds){
    if(ds.wpFrOpen!==undefined){F.temps={};F.note='';F.error='';api.openSheet('frtemps');return true}
    if(ds.wpFrSend!==undefined){sendTemps(api);return true}
    if(ds.wpSpOpen!==undefined){F.error='';api.openSheet('frsupply');return true}
    if(ds.wpSp){const [id,level]=ds.wpSp.split('|');sendSupply(api,id,level);return true}
    return false;
  },
  input(api,event){
    const t=event.target;
    if(t.dataset?.wpFrT!==undefined){
      F.temps[t.dataset.wpFrT]=t.value;
      // Repinta solo cuando cambia si está fuera de rango, para no perder el foco al escribir.
      const f=fridges().find(x=>String(x.id)===t.dataset.wpFrT),row=t.closest('.wp-fr-row');
      if(f&&row){const v=value(f,t.value),bad=outOf(f,v);row.classList.toggle('bad',bad);row.classList.toggle('ok',!bad&&v!==null);
        const had=Boolean(document.querySelector('[data-wp-fr-note]'));const any=fridges().some(x=>outOf(x,value(x,F.temps[x.id])));
        if(any!==had||Boolean(row.querySelector('.wp-fr-bad'))!==bad){const id=t.dataset.wpFrT,pos=t.selectionStart;api.render();const el=document.querySelector(`[data-wp-fr-t="${CSS.escape(id)}"]`);if(el){el.focus();try{el.setSelectionRange(pos,pos)}catch(_e){}}}}
      return true;
    }
    if(t.dataset?.wpFrNote!==undefined){F.note=t.value;return true}
    return false;
  }
});
window.WorkerPortalFrio={state:F};
})();
