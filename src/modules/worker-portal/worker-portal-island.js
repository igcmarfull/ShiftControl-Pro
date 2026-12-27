/* Portal de la trabajadora · Rendición de isla (Inicio, solo atendedoras de isla).
   Tres pasos: Rendir (rendible del papel con foto, depósitos Brinks y sobre), Novedades (se fue sin pagar, surtidor
   con problema, otra, y un recado para la que entra) y Enviar. El borrador queda en el teléfono hasta que se envía.
   Usa worker_island_info / worker_island_submit y el bucket island-cash (migración 20270127120000_rendicion_isla.sql).
   Sin la migración la tarjeta no aparece y el portal queda igual. Cálculos en island-cash-calc.js.
   Se engancha con window.WorkerPortalExtras (ver worker-portal.js). */
(function(){
'use strict';

const BUCKET='island-cash';
const R={state:'',info:null,step:0,d:null,busy:'',error:'',up:{},pick:false};
const Calc=()=>window.IslandCashCalc;
const WPC=()=>window.WorkerPortalCalc;
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const digits=v=>String(v??'').replace(/[^\d]/g,'');
const fmt=v=>{const s=digits(v);return s?Number(s).toLocaleString('es-CL'):''};
const pad=n=>String(n).padStart(2,'0');
const isoOf=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const hhmm=d=>`${pad(d.getHours())}:${pad(d.getMinutes())}`;
const WD=['dom','lun','mar','mié','jue','vie','sáb'];
const dayText=iso=>{const t=isoOf(new Date());if(iso===t)return 'hoy';const d=new Date(`${iso}T12:00:00`);return `${WD[d.getDay()]} ${iso.slice(8,10)}-${iso.slice(5,7)}`};
function uuid(){
  if(crypto.randomUUID)return crypto.randomUUID();
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
const I=p=>`<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const ICON={
  cash:I('<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>'),
  cam:I('<path d="M4 8h3l1.6-2.2h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.4"/>'),
  car:I('<path d="M5 16.5V12l1.8-4.4A2 2 0 0 1 8.7 6.3h6.6a2 2 0 0 1 1.9 1.3L19 12v4.5M3.5 12h17"/><circle cx="7.5" cy="16.5" r="1.7"/><circle cx="16.5" cy="16.5" r="1.7"/>'),
  pump:I('<path d="M5 20V5.5A1.5 1.5 0 0 1 6.5 4h6A1.5 1.5 0 0 1 14 5.5V20M3.5 20h12M7 8h5M14 9l3 2.5V17a1.5 1.5 0 0 0 3 0V9.5L17.5 7"/>'),
  note:I('<path d="M6 3.5h9l4 4V20a.5.5 0 0 1-.5.5h-12A.5.5 0 0 1 6 20z"/><path d="M9 11h7M9 14.5h7M9 18h4"/>'),
  trash:I('<path d="M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7"/>')
};
const NOV={fuga:['Se fue sin pagar',ICON.car,'bad'],surtidor:['Surtidor con problema',ICON.pump,'warn'],otra:['Otra novedad',ICON.note,'']};

/* ------------------------------------------------------------ datos */
const draftKey=api=>`wp-isla-${api.model()?.emp?.id||'yo'}`;
function emptyDraft(api){
  const m=api.model(),C=WPC();
  const s=m&&C?Calc().pickShift(m.plans,new Date(),(date,code)=>C.shiftWindow(date,code,m.shifts)):null;
  const t=isoOf(new Date());
  return {request:uuid(),date:s?.date||t,code:s?.code||String(m?.emp?.shift||'').toUpperCase().replace(/[^ABC]/g,'')||'B',
    rendible:'',rendiblePhoto:'',brinks:[],envNumber:'',env:{},novedades:[],note:'',confirm:false};
}
function saveDraft(api){try{localStorage.setItem(draftKey(api),JSON.stringify(R.d))}catch(_e){}}
function loadDraft(api){try{const d=JSON.parse(localStorage.getItem(draftKey(api))||'null');return d&&d.request?d:null}catch(_e){return null}}
function clearDraft(api){try{localStorage.removeItem(draftKey(api))}catch(_e){}}
const hasDraft=d=>Boolean(d&&(digits(d.rendible)||d.brinks.length||Object.values(d.env||{}).some(v=>digits(v))||d.novedades.length));

async function load(api){
  if(R.state==='loading'||R.state==='missing')return;
  R.state=R.state==='ok'?'ok':'loading';
  try{
    const {data,error}=await api.client().rpc('worker_island_info');
    if(error)throw error;
    R.info=data||null;R.state='ok';
  }catch(error){R.state=api.missingFunction(error)?'missing':'error'}
  api.render();
}
const isIsland=api=>{
  if(R.state!=='ok'||!R.info||!Calc())return false;
  const area=String(R.info.area||api.model()?.emp?.area||'').toUpperCase();
  return !/TIENDA/.test(area);
};
const inPlan=(api,date,code)=>(api.model()?.plans||[]).some(p=>p&&p.date===date&&String(p.code||'').toUpperCase()===code);
const sentFor=(date,code)=>(R.info?.recent||[]).find(r=>String(r.shift_date).slice(0,10)===date&&String(r.shift_code).toUpperCase()===code)||null;

/* ------------------------------------------------------------ tarjeta en Inicio */
function card(api){
  if(!isIsland(api))return '';
  const {esc}=api;
  const draft=R.d||loadDraft(api);
  const base=draft||emptyDraft(api);
  const sent=sentFor(base.date,base.code);
  const last=(R.info.recent||[])[0];
  if(sent&&!hasDraft(draft)){
    const t=Calc().tone(Number(sent.difference)||0);
    return `<section class="wp-card wp-is-card"><div class="wp-h"><b>Rendición de isla</b><em class="wp-st ${t==='bad'?'warn':t}">Enviada</em></div>
      <div class="wp-is-top"><span class="wp-sign-i">${ICON.cash}</span><div><b>Turno ${esc(sent.shift_code)} de ${esc(dayText(String(sent.shift_date).slice(0,10)))}</b>
      <small>Enviada a las ${esc(hhmm(new Date(sent.created_at)))} · ${esc(Calc().diffText(Number(sent.difference)||0,money))}${sent.reviewed_at?' · revisada':''}</small></div></div></section>`;
  }
  const lastTxt=last?`Última: turno ${esc(last.shift_code)} de ${esc(dayText(String(last.shift_date).slice(0,10)))} · ${esc(Calc().diffText(Number(last.difference)||0,money))}`:'Rinde el efectivo de tu turno desde aquí.';
  return `<section class="wp-card wp-is-card"><div class="wp-h"><b>Rendición de isla</b><span>Turno ${esc(base.code)} · ${esc(dayText(base.date))}</span></div>
    <div class="wp-is-top"><span class="wp-sign-i">${ICON.cash}</span><div><b>${hasDraft(draft)?'Tienes una rendición a medias':'¿Terminaste tu turno?'}</b><small>${hasDraft(draft)?'Quedó guardada en este teléfono.':lastTxt}</small></div></div>
    <button type="button" class="wp-primary wp-is-go" data-wp-is-open>${ICON.cash}${hasDraft(draft)?'Seguir rendición':'Rendir turno'}</button></section>`;
}

/* ------------------------------------------------------------ hoja */
const cam=(key,path,api)=>`<label class="wp-is-cam${path?' ok':''}${R.up[key]?' up':''}" aria-label="${path?'Foto lista. Toca para cambiarla':'Sacar foto'}">
  <input type="file" accept="image/*" capture="environment" data-wp-is-photo="${api.esc(key)}">${R.up[key]?'<i class="wp-is-spin"></i>':path?api.svg('check'):ICON.cam}</label>`;
const numIn=(field,value,label,cls='')=>`<input class="wp-is-n ${cls}" inputmode="numeric" autocomplete="off" data-wp-is-f="${field}" value="${fmt(value)}" aria-label="${label}" placeholder="$">`;

function totalsBar(api){
  const t=Calc().totals(R.d),tone=Calc().tone(t.diff);
  return `<div class="wp-is-bar ${!t.rendible&&!t.rendered?'':tone}" data-wp-is-bar><span>Rendiste <b data-wp-is-t="rendered">${money(t.rendered)}</b></span><b data-wp-is-t="diff">${t.rendible?api.esc(Calc().diffText(t.diff,money)):'Falta el rendible'}</b></div>`;
}
function stepRendir(api){
  const {esc}=api,d=R.d,t=Calc().totals(d);
  const brinks=d.brinks.map((b,i)=>`<div class="wp-is-row" data-wp-is-b="${esc(b.id)}">${cam(`b:${b.id}`,b.photo,api)}
      <div class="wp-is-rf"><input class="wp-is-v" data-wp-is-bf="voucher" data-id="${esc(b.id)}" value="${esc(b.voucher)}" maxlength="40" placeholder="N° comprobante" aria-label="Comprobante del depósito ${i+1}"><small>${esc(b.time)}</small></div>
      <input class="wp-is-n" inputmode="numeric" data-wp-is-bf="amount" data-id="${esc(b.id)}" value="${fmt(b.amount)}" placeholder="$" aria-label="Monto del depósito ${i+1}">
      <button type="button" class="wp-is-del" data-wp-is-del="b:${esc(b.id)}" aria-label="Quitar depósito">${ICON.trash}</button></div>`).join('');
  const den=Calc().DENOMS.map(v=>`<label class="wp-is-den"><span>${money(v)}</span><i>×</i><input inputmode="numeric" data-wp-is-env="${v}" value="${esc(digits(d.env[v]))}" aria-label="Cantidad de ${money(v)}"></label>`).join('');
  return `<section class="wp-is-box"><div class="wp-is-row wp-is-rend">${cam('rendible',d.rendiblePhoto,api)}<div class="wp-is-rf"><b>Rendible</b><small>El efectivo que dice tu papel · con foto</small></div>${numIn('rendible',d.rendible,'Rendible','big')}</div></section>
    <section class="wp-is-box"><div class="wp-is-bh"><b>Depósitos Brinks</b><button type="button" class="wp-is-add" data-wp-is-addb>${api.svg('plus')}Depósito</button></div>
      ${brinks||'<p class="wp-is-empty">Toca «Depósito» por cada comprobante de Brinks.</p>'}
      <div class="wp-is-tot"><span>Total Brinks</span><b data-wp-is-t="brinks">${money(t.brinks)}</b></div></section>
    <section class="wp-is-box"><div class="wp-is-bh"><b>Efectivo en sobre</b><label class="wp-is-sn"><span>Sobre N°</span><input data-wp-is-f="envNumber" value="${esc(d.envNumber)}" maxlength="20" inputmode="numeric" aria-label="Número del sobre"></label></div>
      <div class="wp-is-dens">${den}</div>
      <div class="wp-is-tot"><span>Total sobre</span><b data-wp-is-t="envelope">${money(t.envelope)}</b></div></section>
    ${totalsBar(api)}
    <button type="button" class="wp-primary wp-is-next" data-wp-is-step="1">Siguiente: novedades</button>`;
}
function stepNovedades(api){
  const {esc}=api,d=R.d;
  const items=d.novedades.map((n,i)=>{
    const [label,icon,tone]=NOV[n.type]||NOV.otra;
    const k=`n:${n.id}`;
    let fields='';
    if(n.type==='fuga')fields=`<div class="wp-is-g2"><input data-wp-is-nf="plate" data-id="${esc(n.id)}" value="${esc(n.plate)}" maxlength="12" placeholder="Patente" aria-label="Patente"><input inputmode="numeric" data-wp-is-nf="amount" data-id="${esc(n.id)}" value="${fmt(n.amount)}" placeholder="Monto $" aria-label="Monto"></div>
      <input data-wp-is-nf="pump" data-id="${esc(n.id)}" value="${esc(n.pump)}" maxlength="30" placeholder="Surtidor" aria-label="Surtidor">`;
    else if(n.type==='surtidor')fields=`<input data-wp-is-nf="pump" data-id="${esc(n.id)}" value="${esc(n.pump)}" maxlength="30" placeholder="¿Qué surtidor? Ej.: 4 · Diésel" aria-label="Surtidor">
      <textarea data-wp-is-nf="text" data-id="${esc(n.id)}" maxlength="400" rows="2" placeholder="¿Qué le pasa?" aria-label="Qué le pasa">${esc(n.text)}</textarea>`;
    else fields=`<textarea data-wp-is-nf="text" data-id="${esc(n.id)}" maxlength="400" rows="2" placeholder="Cuéntalo en corto" aria-label="Novedad">${esc(n.text)}</textarea>`;
    return `<section class="wp-is-box wp-is-nov"><div class="wp-is-nh"><span class="wp-is-ni ${tone}">${icon}</span><div><b>${esc(label)}</b><small>${esc(n.time)}${n.type==='surtidor'?' · le llega a administración':''}</small></div>
      ${cam(k,n.photo,api)}<button type="button" class="wp-is-del" data-wp-is-del="${esc(k)}" aria-label="Quitar novedad">${ICON.trash}</button></div>${fields}</section>`;
  }).join('');
  return `<div class="wp-is-opts">${Object.entries(NOV).map(([k,[l,ic,t]])=>`<button type="button" class="wp-is-opt ${t}" data-wp-is-addn="${k}">${ic}<span>${esc(l)}</span></button>`).join('')}</div>
    ${items||'<p class="wp-is-empty">¿Pasó algo en el turno? Toca una opción. Si no, sigue.</p>'}
    <section class="wp-is-box"><b>Para la que entra</b><textarea data-wp-is-f="note" maxlength="400" rows="2" placeholder="Ej.: queda poco sencillo en monedas" aria-label="Recado para la que entra">${esc(d.note)}</textarea></section>
    <button type="button" class="wp-primary wp-is-next" data-wp-is-step="2">Siguiente: enviar</button>`;
}
function stepEnviar(api){
  const {esc,svg}=api,d=R.d,t=Calc().totals(d),tone=Calc().tone(t.diff);
  const line=(a,b,cls='')=>`<div class="wp-is-l ${cls}"><span>${a}</span><b>${b}</b></div>`;
  const nov=d.novedades.map(n=>n.type==='fuga'?`se fue sin pagar${digits(n.amount)?` ${money(digits(n.amount))}`:''}`:n.type==='surtidor'?`surtidor ${String(n.pump||'').replace(/^surtidor\s*/i,'')}`.trim():'otra novedad');
  const noPhoto=!d.rendiblePhoto||d.brinks.some(b=>!b.photo);
  return `<p class="wp-hint">Revisa antes de enviar, también el turno de arriba. Después de enviada ya no se puede cambiar.</p>
    <section class="wp-is-box">${line('Rendible',money(t.rendible))}${line(`Brinks (${d.brinks.length} ${d.brinks.length===1?'depósito':'depósitos'})`,money(t.brinks))}${line(`Sobre${d.envNumber?` N° ${esc(d.envNumber)}`:''}`,money(t.envelope))}
      ${line('Diferencia',esc(t.rendible?Calc().diffText(t.diff,money):'Falta el rendible'),`wp-is-dif ${tone}`)}</section>
    <section class="wp-is-box">${line('Novedades',String(d.novedades.length))}${nov.length?`<small class="wp-is-sm">${esc(nov.join(' · '))}</small>`:''}</section>
    ${noPhoto?'<p class="wp-is-warn">Falta alguna foto (papel o comprobante). Puedes enviar igual, pero es mejor que vaya con foto.</p>':''}
    <label class="wp-is-ok"><input type="checkbox" data-wp-is-f="confirm"${d.confirm?' checked':''}><span>Confirmo que deposité y entregué el sobre con lo que anoté.</span></label>
    ${R.error?`<p class="wp-is-err" role="alert">${esc(R.error)}</p>`:''}
    <button type="button" class="wp-primary wp-is-next" data-wp-is-send${R.busy||Object.values(R.up).some(Boolean)?' disabled':''}>${svg('check')}${R.busy==='send'?'Enviando…':'Enviar rendición'}</button>`;
}
function shiftHead(api){
  const {esc}=api,d=R.d,planned=inPlan(api,d.date,d.code);
  const tag=planned?'<small class="wp-is-tag">de tu planificación</small>':'<small class="wp-is-tag extra">turno extra · no está en tu planificación</small>';
  const picker=R.pick?`<div class="wp-is-shift">${['A','B','C'].map(c=>`<button type="button" class="${d.code===c?'on':''}" data-wp-is-code="${c}">Turno ${c}</button>`).join('')}
      <select data-wp-is-f="date" aria-label="Fecha del turno">${[-1,0,1].map(o=>{const v=Calc().addDays(isoOf(new Date()),o);return `<option value="${v}"${d.date===v?' selected':''}>${esc(dayText(v))}</option>`}).join('')}</select></div>`:'';
  return `<section class="wp-is-box wp-is-head"><div class="wp-is-hrow"><div><b data-wp-is-cur>Turno ${esc(d.code)} · ${esc(dayText(d.date))}</b>${tag}</div>
      <button type="button" class="wp-is-chg" data-wp-is-pick aria-expanded="${!!R.pick}">${R.pick?'Listo':'Cambiar'}</button></div>${picker}
    ${sentFor(d.date,d.code)?`<p class="wp-is-err">Ya enviaste la rendición del turno ${esc(d.code)} de ${esc(dayText(d.date))}. Elige otro turno.</p>`:''}</section>`;
}
function sheet(api){
  if(!R.d)R.d=loadDraft(api)||emptyDraft(api);
  const steps=['Rendir','Novedades','Enviar'];
  const tabs=`<div class="wp-is-tabs" role="tablist">${steps.map((s,i)=>`<button type="button" role="tab" class="${R.step===i?'on':''}" aria-selected="${R.step===i}" data-wp-is-step="${i}">${i<R.step?api.svg('check'):''}${s}</button>`).join('')}</div>`;
  return `<div class="wp-is">${tabs}${shiftHead(api)}${[stepRendir,stepNovedades,stepEnviar][R.step](api)}</div>`;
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
  if(key==='rendible')R.d.rendiblePhoto=path;
  else{const [kind,id]=key.split(':');const x=(kind==='b'?R.d.brinks:R.d.novedades).find(v=>v.id===id);if(x)x.photo=path}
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
function liveTotals(){
  const root=document.querySelector('#workerPortal [data-wp-sheet="isla"]');
  if(!root||!R.d)return;
  const t=Calc().totals(R.d),tone=Calc().tone(t.diff);
  const set=(k,v)=>{const el=root.querySelector(`[data-wp-is-t="${k}"]`);if(el)el.textContent=v};
  set('brinks',money(t.brinks));set('envelope',money(t.envelope));set('rendered',money(t.rendered));
  set('diff',t.rendible?Calc().diffText(t.diff,money):'Falta el rendible');
  const bar=root.querySelector('[data-wp-is-bar]');
  if(bar)bar.className=`wp-is-bar ${!t.rendible&&!t.rendered?'':tone}`;
}
async function send(api){
  if(R.busy)return;
  const d=R.d,t=Calc().totals(d);
  const fail=msg=>{R.error=msg;api.render()};
  if(!digits(d.rendible))return fail('Anota el rendible que dice tu papel (paso Rendir).');
  if(d.brinks.some(b=>!Number(digits(b.amount))))return fail('A un depósito Brinks le falta el monto.');
  if(sentFor(d.date,d.code))return fail(`Ya enviaste la rendición del turno ${d.code} de ${dayText(d.date)}.`);
  if(!d.confirm)return fail('Marca la confirmación para enviar.');
  R.busy='send';R.error='';api.render();
  try{
    const payload={shift_date:d.date,shift_code:d.code,rendible:String(t.rendible),rendible_photo:d.rendiblePhoto||null,envelope_number:d.envNumber.trim()||null,
      brinks:d.brinks.map(b=>({voucher:b.voucher.trim(),amount:Number(digits(b.amount)),time:b.time,photo:b.photo||null})),
      envelope:Object.fromEntries(Calc().DENOMS.map(v=>[String(v),Number(digits(d.env[v]))||0]).filter(([,q])=>q>0)),
      novedades:d.novedades.map(n=>({type:n.type,time:n.time,plate:n.plate||'',amount:digits(n.amount)||null,pump:n.pump||'',text:n.text||'',photo:n.photo||null})),
      note:d.note.trim()||null};
    const {data,error}=await api.client().rpc('worker_island_submit',{p_request_id:d.request,p_data:payload});
    if(error)throw error;
    clearDraft(api);R.d=null;R.step=0;R.busy='';api.closeSheet();
    api.toast(`Rendición enviada · ${Calc().diffText(Number(data?.difference??t.diff)||0,money)}`);
    R.state='ok';load(api);
  }catch(error){R.busy='';R.error=api.missingFunction(error)?'Esta opción todavía no está activa. Avísale a tu jefatura.':api.friendly(error);api.render()}
}
function removeItem(api,key){
  const [kind,id]=key.split(':');
  if(kind==='b')R.d.brinks=R.d.brinks.filter(x=>x.id!==id);
  else R.d.novedades=R.d.novedades.filter(x=>x.id!==id);
  saveDraft(api);api.render();
}

(window.WorkerPortalExtras=window.WorkerPortalExtras||[]).push({
  load(api){load(api)},
  card(api){return card(api)},
  sheets:{isla:['Rendición de isla',api=>sheet(api)]},
  click(api,ds){
    if(ds.wpIsOpen!==undefined){R.d=loadDraft(api)||emptyDraft(api);R.step=0;R.error='';R.pick=!inPlan(api,R.d.date,R.d.code);api.openSheet('isla');return true}
    if(ds.wpIsStep!==undefined){R.step=Number(ds.wpIsStep)||0;R.error='';api.render();document.querySelector('#workerPortal [data-wp-sheet]')?.scrollTo(0,0);return true}
    if(ds.wpIsAddb!==undefined){R.d.brinks.push({id:uuid().slice(0,8),voucher:'',amount:'',time:hhmm(new Date()),photo:''});saveDraft(api);api.render();return true}
    if(ds.wpIsAddn){R.d.novedades.push({id:uuid().slice(0,8),type:ds.wpIsAddn,time:hhmm(new Date()),plate:'',amount:'',pump:'',text:'',photo:''});saveDraft(api);api.render();return true}
    if(ds.wpIsDel){removeItem(api,ds.wpIsDel);return true}
    if(ds.wpIsPick!==undefined){R.pick=!R.pick;api.render();return true}
    if(ds.wpIsCode){R.d.code=ds.wpIsCode;R.error='';saveDraft(api);api.render();return true}
    if(ds.wpIsSend!==undefined){send(api);return true}
    return false;
  },
  input(api,event){
    const el=event.target,ds=el.dataset||{};
    if(!R.d)return false;
    if(ds.wpIsPhoto){if(event.type==='change'&&el.files?.[0]){upload(api,ds.wpIsPhoto,el.files[0]);el.value=''}return true}
    if(ds.wpIsF){
      const k=ds.wpIsF;
      if(k==='confirm'){R.d.confirm=el.checked;R.error='';saveDraft(api);api.render();return true}
      if(k==='date'){R.d.date=el.value;R.error='';saveDraft(api);api.render();return true}
      R.d[k]=k==='rendible'?digits(el.value):el.value;
      if(k==='rendible'){const f=fmt(el.value);if(el.value!==f)el.value=f;liveTotals()}
      saveDraft(api);return true;
    }
    if(ds.wpIsEnv){R.d.env[ds.wpIsEnv]=digits(el.value);if(el.value!==digits(el.value))el.value=digits(el.value);liveTotals();saveDraft(api);return true}
    if(ds.wpIsBf){
      const b=R.d.brinks.find(x=>x.id===ds.id);if(!b)return true;
      if(ds.wpIsBf==='amount'){b.amount=digits(el.value);const f=fmt(el.value);if(el.value!==f)el.value=f;liveTotals()}else b.voucher=el.value;
      saveDraft(api);return true;
    }
    if(ds.wpIsNf){
      const n=R.d.novedades.find(x=>x.id===ds.id);if(!n)return true;
      if(ds.wpIsNf==='amount'){n.amount=digits(el.value);const f=fmt(el.value);if(el.value!==f)el.value=f}else n[ds.wpIsNf]=el.value;
      saveDraft(api);return true;
    }
    return false;
  }
});
window.WorkerPortalIsland={state:R,load};
})();
