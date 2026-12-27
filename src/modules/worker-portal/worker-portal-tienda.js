/* Portal de la trabajadora · Planilla de tienda (Inicio, solo cajeras de tienda).
   Cuatro pasos: Cigarros (saldo de cada cajetilla; ve lo que había y lo que le repusieron), Vapers y más (saldo de
   vapers, consumo interno de cada trabajadora y compras pagadas a proveedores con foto de la factura), Caja (como
   en isla: rendible del papel con foto, depósitos Brinks y sobre) y Enviar. Diferencia = Brinks + sobre + compras −
   rendible; el consumo interno solo se anota. El borrador queda en el teléfono hasta que se envía.
   Usa worker_tienda_info / worker_tienda_submit (migración 20270128120000_planilla_tienda.sql) y las fotos del
   bucket island-cash. Sin la migración la tarjeta no aparece y el portal queda igual. Cálculos en store-sheet-calc.js.
   Reutiliza los estilos wp-is-* de la rendición de isla. Se engancha con window.WorkerPortalExtras. */
(function(){
'use strict';

const BUCKET='island-cash';
const R={state:'',info:null,step:0,d:null,busy:'',error:'',up:{},pick:false};
const Calc=()=>window.StoreSheetCalc;
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const digits=v=>String(v??'').replace(/[^\d]/g,'');
const fmt=v=>{const s=digits(v);return s?Number(s).toLocaleString('es-CL'):''};
const pad=n=>String(n).padStart(2,'0');
const isoOf=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const hhmm=d=>`${pad(d.getHours())}:${pad(d.getMinutes())}`;
const WD=['dom','lun','mar','mié','jue','vie','sáb'];
const dayText=iso=>{const t=isoOf(new Date());if(iso===t)return 'hoy';const d=new Date(`${iso}T12:00:00`);return `${WD[d.getDay()]} ${iso.slice(8,10)}-${iso.slice(5,7)}`};
const plural=(n,a,b)=>`${n} ${n===1?a:b}`;
function uuid(){
  if(crypto.randomUUID)return crypto.randomUUID();
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
const I=p=>`<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const ICON={
  sheet:I('<path d="M6 3.5h9l4 4V20a.5.5 0 0 1-.5.5h-12A.5.5 0 0 1 6 20z"/><path d="M9 11h7M9 14.5h7M9 18h4"/>'),
  cam:I('<path d="M4 8h3l1.6-2.2h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.4"/>'),
  trash:I('<path d="M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7"/>')
};

/* ------------------------------------------------------------ datos */
const draftKey=api=>`wp-tienda-${api.model()?.emp?.id||'yo'}`;
function emptyDraft(api){
  const m=api.model(),C=window.WorkerPortalCalc;
  const s=m&&C?Calc().pickShift(m.plans,new Date(),(date,code)=>C.shiftWindow(date,code,m.shifts)):null;
  const t=isoOf(new Date());
  return {request:uuid(),date:s?.date||t,code:s?.code||String(m?.emp?.shift||'').toUpperCase().replace(/[^ABC]/g,'')||'B',
    counts:{},rendible:'',rendiblePhoto:'',brinks:[],envNumber:'',env:{},consumos:[],compras:[],note:'',confirm:false};
}
function saveDraft(api){try{localStorage.setItem(draftKey(api),JSON.stringify(R.d))}catch(_e){}}
function loadDraft(api){try{const d=JSON.parse(localStorage.getItem(draftKey(api))||'null');return d&&d.request?d:null}catch(_e){return null}}
function clearDraft(api){try{localStorage.removeItem(draftKey(api))}catch(_e){}}
const hasDraft=d=>Boolean(d&&(Object.values(d.counts||{}).some(v=>v!==''&&v!=null)||digits(d.rendible)||d.brinks.length||d.consumos.length||d.compras.length||Object.values(d.env||{}).some(v=>digits(v))));

async function load(api){
  if(R.state==='loading'||R.state==='missing')return;
  R.state=R.state==='ok'?'ok':'loading';
  try{
    const {data,error}=await api.client().rpc('worker_tienda_info');
    if(error)throw error;
    R.info=data||null;R.state='ok';
  }catch(error){R.state=api.missingFunction(error)?'missing':(R.state==='ok'?'ok':'error')}
  api.render();
}
const isStore=api=>{
  if(R.state!=='ok'||!R.info||!Calc())return false;
  return /TIENDA/.test(String(R.info.area||api.model()?.emp?.area||'').toUpperCase());
};
const inPlan=(api,date,code)=>(api.model()?.plans||[]).some(p=>p&&p.date===date&&String(p.code||'').toUpperCase()===code);
const sentFor=(date,code)=>(R.info?.recent||[]).find(r=>String(r.shift_date).slice(0,10)===date&&String(r.shift_code).toUpperCase()===code)||null;
const lines=()=>Calc().lines(R.info,R.d?.counts);

/* ------------------------------------------------------------ tarjeta en Inicio */
function card(api){
  if(!isStore(api))return '';
  const {esc}=api;
  const draft=R.d||loadDraft(api);
  const base=draft||emptyDraft(api);
  const sent=sentFor(base.date,base.code);
  const last=(R.info.recent||[])[0];
  if(sent&&!hasDraft(draft)){
    const t=Calc().tone(Number(sent.difference)||0);
    return `<section class="wp-card wp-ts-card"><div class="wp-h"><b>Planilla de tienda</b><em class="wp-st ${t==='bad'?'warn':t}">Enviada</em></div>
      <div class="wp-is-top"><span class="wp-sign-i">${ICON.sheet}</span><div><b>Turno ${esc(sent.shift_code)} de ${esc(dayText(String(sent.shift_date).slice(0,10)))}</b>
      <small>Enviada a las ${esc(hhmm(new Date(sent.created_at)))} · ${esc(Calc().diffText(Number(sent.difference)||0,money))}${sent.reviewed_at?' · revisada':''}</small></div></div></section>`;
  }
  const lastTxt=last?`Última: turno ${esc(last.shift_code)} de ${esc(dayText(String(last.shift_date).slice(0,10)))} · ${esc(Calc().diffText(Number(last.difference)||0,money))}`:'Cuenta la vitrina y rinde la caja desde aquí.';
  return `<section class="wp-card wp-ts-card"><div class="wp-h"><b>Planilla de tienda</b><span>Turno ${esc(base.code)} · ${esc(dayText(base.date))}</span></div>
    <div class="wp-is-top"><span class="wp-sign-i">${ICON.sheet}</span><div><b>${hasDraft(draft)?'Tienes una planilla a medias':'¿Terminaste tu turno?'}</b><small>${hasDraft(draft)?'Quedó guardada en este teléfono.':lastTxt}</small></div></div>
    <button type="button" class="wp-primary wp-is-go" data-wp-ts-open>${ICON.sheet}${hasDraft(draft)?'Seguir planilla':'Llenar planilla'}</button></section>`;
}

/* ------------------------------------------------------------ hoja */
const cam=(key,path,api)=>`<label class="wp-is-cam${path?' ok':''}${R.up[key]?' up':''}" aria-label="${path?'Foto lista. Toca para cambiarla':'Sacar foto'}">
  <input type="file" accept="image/*" capture="environment" data-wp-ts-photo="${api.esc(key)}">${R.up[key]?'<i class="wp-is-spin"></i>':path?api.svg('check'):ICON.cam}</label>`;
const soldText=l=>l.saldo==null?'':l.sold<0?`+${-l.sold}`:l.sold?`−${l.sold}`:'—';

function itemRows(api,ls){
  const {esc}=api;
  return ls.map(l=>`<div class="wp-ts-it${l.sold!=null&&l.sold<0?' odd':''}" data-wp-ts-row="${esc(l.code)}"><div class="wp-ts-nm"><b>${esc(l.name)}</b><small>había ${l.had}${l.added?` · <em>+${l.added} repuso</em>`:''}</small></div>
    <input inputmode="numeric" autocomplete="off" data-wp-ts-c="${esc(l.code)}" value="${esc(l.saldo==null?'':String(l.saldo))}" aria-label="Saldo de ${esc(l.name)}">
    <span class="wp-ts-sold" data-wp-ts-sold="${esc(l.code)}">${soldText(l)}</span></div>`).join('');
}
function stepCig(api){
  const ls=lines().filter(l=>!l.vaper),s=Calc().shelf(lines());
  const done=ls.filter(l=>l.saldo!=null).length;
  const src=R.info?.prev?.source==='planilla'?`«Había» es lo que dejó ${api.esc(R.info.prev.by||'el turno anterior')}`:R.info?.prev?.source==='conteo'?'«Había» es el último conteo de la vitrina':'Todavía no hay un saldo anterior: «había» parte en 0';
  return `<section class="wp-is-box"><div class="wp-is-bh"><b>Cuenta la vitrina</b><small class="wp-ts-prog" data-wp-ts-prog>${done} de ${ls.length}</small></div>
      <div class="wp-ts-pbar"><i data-wp-ts-pbar style="width:${ls.length?Math.round(done*100/ls.length):0}%"></i></div>
      ${ls.length?`<div class="wp-ts-hd"><span>Cigarro</span><span>Saldo</span><span>Venta</span></div>${itemRows(api,ls)}`:'<p class="wp-is-empty">No hay cigarros en el inventario. Avísale a tu jefatura.</p>'}</section>
    <p class="wp-hint">${src}; «repuso», lo que te entregaron. Tú solo anotas el saldo (si no queda, anota 0).</p>
    <button type="button" class="wp-primary wp-is-next" data-wp-ts-step="1">Siguiente: vapers y más<small data-wp-ts-cigsold>${s.cigSold?` · ${plural(s.cigSold,'vendido','vendidos')}`:''}</small></button>`;
}
function stepMore(api){
  const {esc}=api,d=R.d,vs=lines().filter(l=>l.vaper),t=Calc().totals(d);
  const people=(R.info?.people||[]);
  const cons=d.consumos.map((c,i)=>`<div class="wp-ts-cons" data-wp-ts-cr="${esc(c.id)}">
      <select data-wp-ts-cf="employee_id" data-id="${esc(c.id)}" aria-label="Trabajadora del consumo ${i+1}"><option value="">¿Quién?</option>${people.map(p=>`<option value="${esc(p.id)}"${String(p.id)===String(c.employee_id)?' selected':''}>${esc(p.name)}</option>`).join('')}</select>
      <input class="wp-is-n" inputmode="numeric" data-wp-ts-cf="amount" data-id="${esc(c.id)}" value="${fmt(c.amount)}" placeholder="$" aria-label="Monto del consumo ${i+1}">
      <button type="button" class="wp-is-del" data-wp-ts-del="c:${esc(c.id)}" aria-label="Quitar consumo">${ICON.trash}</button>
      <input class="wp-ts-det" data-wp-ts-cf="detail" data-id="${esc(c.id)}" value="${esc(c.detail)}" maxlength="120" placeholder="Qué sacó (opcional)" aria-label="Detalle del consumo ${i+1}"></div>`).join('');
  const buys=d.compras.map((c,i)=>`<div class="wp-ts-buy" data-wp-ts-br="${esc(c.id)}">${cam(`p:${c.id}`,c.photo,api)}
      <div class="wp-ts-bf"><input data-wp-ts-pf="supplier" data-id="${esc(c.id)}" value="${esc(c.supplier)}" maxlength="80" placeholder="Proveedor" aria-label="Proveedor de la compra ${i+1}">
        <input data-wp-ts-pf="invoice" data-id="${esc(c.id)}" value="${esc(c.invoice)}" maxlength="40" placeholder="N° factura o boleta" aria-label="Factura de la compra ${i+1}"></div>
      <input class="wp-is-n" inputmode="numeric" data-wp-ts-pf="amount" data-id="${esc(c.id)}" value="${fmt(c.amount)}" placeholder="$" aria-label="Monto de la compra ${i+1}">
      <button type="button" class="wp-is-del" data-wp-ts-del="p:${esc(c.id)}" aria-label="Quitar compra">${ICON.trash}</button></div>`).join('');
  return `<section class="wp-is-box"><b>Vapers</b>${vs.length?`<div class="wp-ts-hd"><span>Vaper</span><span>Saldo</span><span>Venta</span></div>${itemRows(api,vs)}`:'<p class="wp-is-empty">No hay vapers en el inventario.</p>'}</section>
    <section class="wp-is-box"><div class="wp-is-bh"><b>Consumo interno</b><button type="button" class="wp-is-add" data-wp-ts-addc>${api.svg('plus')}Agregar</button></div>
      <small class="wp-is-sm">Lo que sacó cada trabajadora. Se descuenta en su liquidación; no cambia tu caja.</small>
      ${cons||'<p class="wp-is-empty">Nadie sacó nada en tu turno.</p>'}
      ${d.consumos.length?`<div class="wp-is-tot"><span>Total consumo</span><b data-wp-ts-t="consumption">${money(t.consumption)}</b></div>`:''}</section>
    <section class="wp-is-box"><div class="wp-is-bh"><b>Compra a proveedor</b><button type="button" class="wp-is-add" data-wp-ts-addp>${api.svg('plus')}Agregar</button></div>
      <small class="wp-is-sm">Si pagaste a un proveedor con plata de la caja. Saca foto de la factura: cuenta como rendido.</small>
      ${buys||'<p class="wp-is-empty">No pagaste compras con plata de la caja.</p>'}
      ${d.compras.length?`<div class="wp-is-tot"><span>Total compras</span><b data-wp-ts-t="purchases">${money(t.purchases)}</b></div>`:''}</section>
    <button type="button" class="wp-primary wp-is-next" data-wp-ts-step="2">Siguiente: caja</button>`;
}
function totalsBar(api){
  const t=Calc().totals(R.d),tone=Calc().tone(t.diff);
  return `<div class="wp-is-bar ${!t.rendible&&!t.rendered?'':tone}" data-wp-ts-bar><span>Rendiste <b data-wp-ts-t="rendered">${money(t.rendered)}</b></span><b data-wp-ts-t="diff">${t.rendible?api.esc(Calc().diffText(t.diff,money)):'Falta el rendible'}</b></div>`;
}
function stepCaja(api){
  const {esc}=api,d=R.d,t=Calc().totals(d);
  const brinks=d.brinks.map((b,i)=>`<div class="wp-is-row">${cam(`b:${b.id}`,b.photo,api)}
      <div class="wp-is-rf"><input class="wp-is-v" data-wp-ts-bf="voucher" data-id="${esc(b.id)}" value="${esc(b.voucher)}" maxlength="40" placeholder="N° comprobante" aria-label="Comprobante del depósito ${i+1}"><small>${esc(b.time)}</small></div>
      <input class="wp-is-n" inputmode="numeric" data-wp-ts-bf="amount" data-id="${esc(b.id)}" value="${fmt(b.amount)}" placeholder="$" aria-label="Monto del depósito ${i+1}">
      <button type="button" class="wp-is-del" data-wp-ts-del="b:${esc(b.id)}" aria-label="Quitar depósito">${ICON.trash}</button></div>`).join('');
  const den=Calc().DENOMS.map(v=>`<label class="wp-is-den"><span>${money(v)}</span><i>×</i><input inputmode="numeric" data-wp-ts-env="${v}" value="${esc(digits(d.env[v]))}" aria-label="Cantidad de ${money(v)}"></label>`).join('');
  return `<section class="wp-is-box"><div class="wp-is-row wp-is-rend">${cam('rendible',d.rendiblePhoto,api)}<div class="wp-is-rf"><b>Rendible</b><small>El efectivo que dice tu papel · con foto</small></div>
      <input class="wp-is-n big" inputmode="numeric" autocomplete="off" data-wp-ts-f="rendible" value="${fmt(d.rendible)}" aria-label="Rendible" placeholder="$"></div></section>
    <section class="wp-is-box"><div class="wp-is-bh"><b>Depósitos Brinks</b><button type="button" class="wp-is-add" data-wp-ts-addb>${api.svg('plus')}Depósito</button></div>
      ${brinks||'<p class="wp-is-empty">Toca «Depósito» por cada comprobante de Brinks.</p>'}
      <div class="wp-is-tot"><span>Total Brinks</span><b data-wp-ts-t="brinks">${money(t.brinks)}</b></div></section>
    <section class="wp-is-box"><div class="wp-is-bh"><b>Efectivo en sobre</b><label class="wp-is-sn"><span>Sobre N°</span><input data-wp-ts-f="envNumber" value="${esc(d.envNumber)}" maxlength="20" inputmode="numeric" aria-label="Número del sobre"></label></div>
      <div class="wp-is-dens">${den}</div>
      <div class="wp-is-tot"><span>Total sobre</span><b data-wp-ts-t="envelope">${money(t.envelope)}</b></div></section>
    ${t.purchases?`<div class="wp-is-l wp-ts-pl"><span>Compras pagadas (cuentan como rendido)</span><b>${money(t.purchases)}</b></div>`:''}
    ${totalsBar(api)}
    <section class="wp-is-box"><b>Para la que entra</b><textarea data-wp-ts-f="note" maxlength="400" rows="2" placeholder="Ej.: queda poco sencillo en monedas" aria-label="Recado para la que entra">${esc(d.note)}</textarea></section>
    <button type="button" class="wp-primary wp-is-next" data-wp-ts-step="3">Siguiente: enviar</button>`;
}
function stepEnviar(api){
  const {esc,svg}=api,d=R.d,t=Calc().totals(d),tone=Calc().tone(t.diff),ls=lines(),s=Calc().shelf(ls);
  const line=(a,b,cls='')=>`<div class="wp-is-l ${cls}"><span>${a}</span><b>${b}</b></div>`;
  const missing=ls.filter(l=>l.saldo==null);
  const noPhoto=!d.rendiblePhoto||d.brinks.some(b=>!b.photo)||d.compras.some(c=>!c.photo);
  return `<p class="wp-hint">Revisa antes de enviar, también el turno de arriba. Después de enviada ya no se puede cambiar.</p>
    <section class="wp-is-box">${line('Cigarros vendidos',plural(s.cigSold,'cajetilla','cajetillas'))}${line('Repuestos en el turno',plural(s.added,'cajetilla','cajetillas'))}${line('Vapers vendidos',String(s.vapSold))}
      ${line('Consumo interno',money(t.consumption))}</section>
    <section class="wp-is-box">${line('Rendible',money(t.rendible))}${line(`Brinks (${plural(d.brinks.length,'depósito','depósitos')})`,money(t.brinks))}${line(`Sobre${d.envNumber?` N° ${esc(d.envNumber)}`:''}`,money(t.envelope))}
      ${t.purchases?line(`Compras (${d.compras.length})`,money(t.purchases)):''}
      ${line('Diferencia',esc(t.rendible?Calc().diffText(t.diff,money):'Falta el rendible'),`wp-is-dif ${tone}`)}</section>
    ${missing.length?`<p class="wp-is-warn">Te ${missing.length===1?'falta 1 producto':`faltan ${missing.length} productos`} por anotar: ${esc(missing.slice(0,4).map(l=>l.name).join(', '))}${missing.length>4?'…':''}.</p>`:''}
    ${s.odd.length?`<p class="wp-is-warn">Anotaste más de lo que había en ${esc(s.odd.slice(0,3).map(l=>l.name).join(', '))}. Revisa el saldo.</p>`:''}
    ${noPhoto?'<p class="wp-is-warn">Falta alguna foto (papel, comprobante o factura). Puedes enviar igual, pero es mejor que vaya con foto.</p>':''}
    <label class="wp-is-ok"><input type="checkbox" data-wp-ts-f="confirm"${d.confirm?' checked':''}><span>Confirmo que conté la vitrina y la caja, y que deposité y entregué el sobre con lo que anoté.</span></label>
    ${R.error?`<p class="wp-is-err" role="alert">${esc(R.error)}</p>`:''}
    <button type="button" class="wp-primary wp-is-next" data-wp-ts-send${R.busy||Object.values(R.up).some(Boolean)?' disabled':''}>${svg('check')}${R.busy==='send'?'Enviando…':'Enviar planilla'}</button>`;
}
function shiftHead(api){
  const {esc}=api,d=R.d,planned=inPlan(api,d.date,d.code);
  const tag=planned?'<small class="wp-is-tag">de tu planificación</small>':'<small class="wp-is-tag extra">turno extra · no está en tu planificación</small>';
  const picker=R.pick?`<div class="wp-is-shift">${['A','B','C'].map(c=>`<button type="button" class="${d.code===c?'on':''}" data-wp-ts-code="${c}">Turno ${c}</button>`).join('')}
      <select data-wp-ts-f="date" aria-label="Fecha del turno">${[-1,0,1].map(o=>{const v=Calc().addDays(isoOf(new Date()),o);return `<option value="${v}"${d.date===v?' selected':''}>${esc(dayText(v))}</option>`}).join('')}</select></div>`:'';
  return `<section class="wp-is-box wp-is-head"><div class="wp-is-hrow"><div><b>Turno ${esc(d.code)} · ${esc(dayText(d.date))}</b>${tag}</div>
      <button type="button" class="wp-is-chg" data-wp-ts-pick aria-expanded="${!!R.pick}">${R.pick?'Listo':'Cambiar'}</button></div>${picker}
    ${sentFor(d.date,d.code)?`<p class="wp-is-err">Ya enviaste la planilla del turno ${esc(d.code)} de ${esc(dayText(d.date))}. Elige otro turno.</p>`:''}</section>`;
}
function sheet(api){
  if(!R.d)R.d=loadDraft(api)||emptyDraft(api);
  const steps=['Cigarros','Vapers y más','Caja','Enviar'];
  const tabs=`<div class="wp-is-tabs" role="tablist">${steps.map((s,i)=>`<button type="button" role="tab" class="${R.step===i?'on':''}" aria-selected="${R.step===i}" data-wp-ts-step="${i}">${i<R.step?api.svg('check'):''}${s}</button>`).join('')}</div>`;
  return `<div class="wp-is wp-ts">${tabs}${shiftHead(api)}${[stepCig,stepMore,stepCaja,stepEnviar][R.step](api)}</div>`;
}

/* ------------------------------------------------------------ acciones */
async function photoBlob(file){
  if(!/^image\//.test(file.type))throw new Error('Tiene que ser una foto.');
  const url=URL.createObjectURL(file);
  try{
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('No se pudo leer la foto.'));i.src=url});
    const k=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(img.naturalWidth*k));c.height=Math.max(1,Math.round(img.naturalHeight*k));
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    let blob=await new Promise(res=>c.toBlob(res,'image/jpeg',0.8));
    if(blob&&blob.size>5*1024*1024)blob=await new Promise(res=>c.toBlob(res,'image/jpeg',0.55));
    if(!blob)throw new Error('No se pudo preparar la foto.');
    return blob;
  }finally{URL.revokeObjectURL(url)}
}
function setPhoto(key,path){
  if(key==='rendible'){R.d.rendiblePhoto=path;return}
  const [kind,id]=key.split(':');const x=(kind==='b'?R.d.brinks:R.d.compras).find(v=>v.id===id);if(x)x.photo=path;
}
async function upload(api,key,file){
  if(!file||!R.info?.prefix)return;
  R.up[key]=true;R.error='';api.render();
  try{
    const blob=await photoBlob(file);
    const path=`${R.info.prefix}/${R.d.date}/${uuid()}.jpg`;
    const {error}=await api.client().storage.from(BUCKET).upload(path,blob,{contentType:'image/jpeg',cacheControl:'31536000',upsert:false});
    if(error)throw new Error('No se pudo subir la foto. Revisa tu conexión e inténtalo de nuevo.');
    setPhoto(key,path);saveDraft(api);
  }catch(error){api.toast(error.message||'No se pudo subir la foto.')}
  R.up[key]=false;api.render();
}
// Actualiza totales y ventas sin redibujar (no se pierde el foco del campo).
function live(){
  const root=document.querySelector('#workerPortal [data-wp-sheet="tienda"]');
  if(!root||!R.d)return;
  const set=(k,v)=>{const el=root.querySelector(k);if(el)el.textContent=v};
  const ls=lines(),s=Calc().shelf(ls),cig=ls.filter(l=>!l.vaper);
  ls.forEach(l=>{set(`[data-wp-ts-sold="${CSS.escape(l.code)}"]`,soldText(l));root.querySelector(`[data-wp-ts-row="${CSS.escape(l.code)}"]`)?.classList.toggle('odd',l.sold!=null&&l.sold<0)});
  const done=cig.filter(l=>l.saldo!=null).length;
  set('[data-wp-ts-prog]',`${done} de ${cig.length}`);
  const pb=root.querySelector('[data-wp-ts-pbar]');if(pb)pb.style.width=`${cig.length?Math.round(done*100/cig.length):0}%`;
  set('[data-wp-ts-cigsold]',s.cigSold?` · ${plural(s.cigSold,'vendido','vendidos')}`:'');
  const t=Calc().totals(R.d),tone=Calc().tone(t.diff);
  set('[data-wp-ts-t="brinks"]',money(t.brinks));set('[data-wp-ts-t="envelope"]',money(t.envelope));set('[data-wp-ts-t="rendered"]',money(t.rendered));
  set('[data-wp-ts-t="consumption"]',money(t.consumption));set('[data-wp-ts-t="purchases"]',money(t.purchases));
  set('[data-wp-ts-t="diff"]',t.rendible?Calc().diffText(t.diff,money):'Falta el rendible');
  const bar=root.querySelector('[data-wp-ts-bar]');if(bar)bar.className=`wp-is-bar ${!t.rendible&&!t.rendered?'':tone}`;
}
async function send(api){
  if(R.busy)return;
  const d=R.d,t=Calc().totals(d),ls=lines();
  const fail=msg=>{R.error=msg;api.render()};
  const missing=ls.filter(l=>l.saldo==null);
  if(missing.length)return fail(`Anota el saldo de todos los productos (si no queda, anota 0). ${missing.length===1?'Falta 1':`Faltan ${missing.length}`}.`);
  if(!digits(d.rendible))return fail('Anota el rendible que dice tu papel (paso Caja).');
  if(d.brinks.some(b=>!Number(digits(b.amount))))return fail('A un depósito Brinks le falta el monto.');
  if(d.consumos.some(c=>!c.employee_id||!Number(digits(c.amount))))return fail('A un consumo interno le falta la trabajadora o el monto.');
  if(d.compras.some(c=>!String(c.supplier||'').trim()||!Number(digits(c.amount))))return fail('A una compra le falta el proveedor o el monto.');
  if(sentFor(d.date,d.code))return fail(`Ya enviaste la planilla del turno ${d.code} de ${dayText(d.date)}.`);
  if(!d.confirm)return fail('Marca la confirmación para enviar.');
  R.busy='send';R.error='';api.render();
  try{
    const payload={shift_date:d.date,shift_code:d.code,counts:Object.fromEntries(ls.map(l=>[l.code,l.saldo])),
      rendible:String(t.rendible),rendible_photo:d.rendiblePhoto||null,envelope_number:d.envNumber.trim()||null,
      brinks:d.brinks.map(b=>({voucher:b.voucher.trim(),amount:Number(digits(b.amount)),time:b.time,photo:b.photo||null})),
      envelope:Object.fromEntries(Calc().DENOMS.map(v=>[String(v),Number(digits(d.env[v]))||0]).filter(([,q])=>q>0)),
      consumos:d.consumos.map(c=>({employee_id:String(c.employee_id),amount:Number(digits(c.amount)),detail:String(c.detail||'').trim()})),
      compras:d.compras.map(c=>({supplier:c.supplier.trim(),invoice:String(c.invoice||'').trim(),amount:Number(digits(c.amount)),photo:c.photo||null})),
      note:d.note.trim()||null};
    const {data,error}=await api.client().rpc('worker_tienda_submit',{p_request_id:d.request,p_data:payload});
    if(error)throw error;
    clearDraft(api);R.d=null;R.step=0;R.busy='';api.closeSheet();
    api.toast(`Planilla enviada · ${Calc().diffText(Number(data?.difference??t.diff)||0,money)}`);
    R.state='ok';load(api);
  }catch(error){R.busy='';R.error=api.missingFunction(error)?'Esta opción todavía no está activa. Avísale a tu jefatura.':api.friendly(error);api.render()}
}
function removeItem(api,key){
  const [kind,id]=key.split(':');
  if(kind==='b')R.d.brinks=R.d.brinks.filter(x=>x.id!==id);
  else if(kind==='c')R.d.consumos=R.d.consumos.filter(x=>x.id!==id);
  else R.d.compras=R.d.compras.filter(x=>x.id!==id);
  saveDraft(api);api.render();
}
const money2=(el,obj,k)=>{obj[k]=digits(el.value);const f=fmt(el.value);if(el.value!==f)el.value=f};

(window.WorkerPortalExtras=window.WorkerPortalExtras||[]).push({
  load(api){load(api)},
  card(api){return card(api)},
  sheets:{tienda:['Planilla de tienda',api=>sheet(api)]},
  click(api,ds){
    if(ds.wpTsOpen!==undefined){R.d=loadDraft(api)||emptyDraft(api);R.step=0;R.error='';R.pick=!inPlan(api,R.d.date,R.d.code);api.openSheet('tienda');load(api);return true}
    if(ds.wpTsStep!==undefined){R.step=Number(ds.wpTsStep)||0;R.error='';api.render();document.querySelector('#workerPortal [data-wp-sheet]')?.scrollTo(0,0);return true}
    if(ds.wpTsAddb!==undefined){R.d.brinks.push({id:uuid().slice(0,8),voucher:'',amount:'',time:hhmm(new Date()),photo:''});saveDraft(api);api.render();return true}
    if(ds.wpTsAddc!==undefined){R.d.consumos.push({id:uuid().slice(0,8),employee_id:'',amount:'',detail:''});saveDraft(api);api.render();return true}
    if(ds.wpTsAddp!==undefined){R.d.compras.push({id:uuid().slice(0,8),supplier:'',invoice:'',amount:'',photo:''});saveDraft(api);api.render();return true}
    if(ds.wpTsDel){removeItem(api,ds.wpTsDel);return true}
    if(ds.wpTsPick!==undefined){R.pick=!R.pick;api.render();return true}
    if(ds.wpTsCode){R.d.code=ds.wpTsCode;R.error='';saveDraft(api);api.render();return true}
    if(ds.wpTsSend!==undefined){send(api);return true}
    return false;
  },
  input(api,event){
    const el=event.target,ds=el.dataset||{};
    if(!R.d)return false;
    if(ds.wpTsPhoto){if(event.type==='change'&&el.files?.[0]){upload(api,ds.wpTsPhoto,el.files[0]);el.value=''}return true}
    if(ds.wpTsC!==undefined){const v=digits(el.value).slice(0,4);if(el.value!==v)el.value=v;R.d.counts[ds.wpTsC]=v;live();saveDraft(api);return true}
    if(ds.wpTsF){
      const k=ds.wpTsF;
      if(k==='confirm'){R.d.confirm=el.checked;R.error='';saveDraft(api);api.render();return true}
      if(k==='date'){R.d.date=el.value;R.error='';saveDraft(api);api.render();return true}
      if(k==='rendible')money2(el,R.d,'rendible');else R.d[k]=el.value;
      live();saveDraft(api);return true;
    }
    if(ds.wpTsEnv){R.d.env[ds.wpTsEnv]=digits(el.value);if(el.value!==digits(el.value))el.value=digits(el.value);live();saveDraft(api);return true}
    const item=(list,id)=>list.find(x=>x.id===id);
    if(ds.wpTsBf){const b=item(R.d.brinks,ds.id);if(b){if(ds.wpTsBf==='amount')money2(el,b,'amount');else b.voucher=el.value}live();saveDraft(api);return true}
    if(ds.wpTsCf){const c=item(R.d.consumos,ds.id);if(c){if(ds.wpTsCf==='amount')money2(el,c,'amount');else c[ds.wpTsCf]=el.value}live();saveDraft(api);return true}
    if(ds.wpTsPf){const c=item(R.d.compras,ds.id);if(c){if(ds.wpTsPf==='amount')money2(el,c,'amount');else c[ds.wpTsPf]=el.value}live();saveDraft(api);return true}
    return false;
  }
});
window.WorkerPortalTienda={state:R,load};
})();
