/* Portal de la trabajadora · Pedir anticipo (pestaña Solicitudes).
   Usa worker_advance_info / worker_advance_request / worker_advance_cancel (migración
   20270108120000_anticipos_portal.sql). El tope lo calcula el servidor con las reglas que guarda la
   administración en Anticipos y préstamos. Sin la migración, o con los anticipos desactivados, la tarjeta no
   aparece y el portal queda igual. Se engancha con window.WorkerPortalExtras (ver worker-portal.js). */
(function(){
'use strict';

const A={state:'',info:null,amount:'',note:'',request:'',busy:'',error:''};
const MONL=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const num=v=>Number(String(v??'').replace(/[^\d]/g,''))||0;
const stateKey=()=>window.SHIFTCONTROL_CONFIG?.stateKey||'main';
function uuid(){
  if(crypto.randomUUID)return crypto.randomUUID();
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
const COIN='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.5"/></svg>';
const ST={pendiente:['Pendiente','warn'],aprobado:['Aprobado','ok'],rechazado:['Rechazado','bad'],anulado:['Anulado','']};
const dm=s=>{const d=new Date(s);return Number.isNaN(d.getTime())?'':`${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}`};

async function load(api){
  if(A.state==='loading'||A.state==='missing')return;
  A.state=A.state==='ok'?'ok':'loading';
  try{
    const {data,error}=await api.client().rpc('worker_advance_info',{p_key:stateKey()});
    if(error)throw error;
    A.info=data||null;A.state='ok';
  }catch(error){A.state=api.missingFunction(error)?'missing':'error'}
  api.render();
}
const canAsk=i=>Boolean(i&&i.enabled&&i.open&&Number(i.count)<Number(i.per_month)&&Number(i.available)>=1000);
function why(i){
  if(!i.open)return `Los anticipos se piden del ${i.day_from} al ${i.day_to} de cada mes.`;
  if(Number(i.count)>=Number(i.per_month))return Number(i.per_month)===1?'Ya pediste tu anticipo de este mes.':`Ya pediste los ${i.per_month} anticipos de este mes.`;
  if(Number(i.available)<1000)return 'Este mes ya no te queda monto para pedir.';
  return '';
}
function card(api){
  if(A.state!=='ok'||!A.info?.enabled)return '';
  const {esc}=api,i=A.info,list=Array.isArray(i.requests)?i.requests:[];
  const month=MONL[Number(String(i.month||'').slice(5,7))-1]||'';
  const rows=list.slice(0,4).map(r=>{
    const [l,t]=ST[r.status]||[r.status,''];
    return `<div class="wp-adv-r"><div><b>${money(r.amount)}</b><small>Pedido el ${esc(dm(r.created_at))}${r.decision_note?` · ${esc(r.decision_note)}`:''}</small></div><em class="wp-st ${t}">${esc(l)}</em>${r.status==='pendiente'?`<button type="button" class="wp-adv-x" data-wp-adv-cancel="${esc(r.id)}"${A.busy===r.id?' disabled':''}>Anular</button>`:'<span></span>'}</div>`;
  }).join('');
  const ok=canAsk(i);
  return `<section class="wp-card wp-adv"><div class="wp-h"><b>Anticipo de sueldo</b><span>${esc(month)}</span></div>
    <div class="wp-adv-top"><span class="wp-sign-i">${COIN}</span><div><small>${ok?'Puedes pedir hasta':'Disponible'}</small><b>${money(ok?i.available:0)}</b><small>${ok?`${i.by_salary?'según lo que llevas del mes · ':''}se descuenta de tu sueldo de ${esc(month)}`:esc(why(i))}</small></div></div>
    ${ok?`<button type="button" class="wp-primary wp-adv-go" data-wp-adv-open>${COIN}Pedir anticipo</button>`:''}
    ${rows?`<div class="wp-adv-l">${rows}</div>`:''}</section>`;
}
function sheet(api){
  const {esc,svg}=api,i=A.info||{},max=Number(i.available)||0;
  const quick=[0.25,0.5,1].map(f=>Math.floor(max*f/1000)*1000).filter((v,k,a)=>v>=1000&&a.indexOf(v)===k);
  const amount=num(A.amount);
  return `<p class="wp-hint">Hoy puedes pedir hasta <b>${money(max)}</b>. Se descuenta entero de tu sueldo de este mes. Tu jefatura lo revisa y la respuesta te llega aquí.</p>
    <div class="wp-adv-q">${quick.map(v=>`<button type="button" class="wp-ghost${amount===v?' on':''}" data-wp-adv-q="${v}">${money(v)}</button>`).join('')}</div>
    <label class="wp-xr-note"><span>Monto</span><input data-wp-adv-f="amount" inputmode="numeric" placeholder="$" value="${esc(A.amount?money(amount):'')}" aria-label="Monto del anticipo"></label>
    <label class="wp-xr-note"><span>Motivo (opcional)</span><input data-wp-adv-f="note" maxlength="200" value="${esc(A.note)}" placeholder="Ej.: matrícula del colegio"></label>
    ${A.error?`<p class="wp-xr-err">${esc(A.error)}</p>`:''}
    <div class="wp-offer-b"><button type="button" class="wp-ghost" data-wp-close>Cancelar</button><button type="button" class="wp-primary" data-wp-adv-send${A.busy?' disabled':''}>${svg('check')}${A.busy==='send'?'Enviando…':'Pedir anticipo'}</button></div>`;
}
async function send(api){
  if(A.busy)return;
  const amount=num(A.amount),max=Number(A.info?.available)||0;
  if(amount<1000){A.error='Indica el monto (mínimo $1.000).';return api.render()}
  if(amount>max){A.error=`Hoy puedes pedir hasta ${money(max)}.`;return api.render()}
  A.busy='send';A.error='';api.render();
  try{
    const {error}=await api.client().rpc('worker_advance_request',{p_key:stateKey(),p_request_id:A.request||uuid(),p_amount:amount,p_note:A.note.trim()||null});
    if(error)throw error;
    A.busy='';A.amount='';A.note='';A.request='';api.closeSheet();api.toast('Listo: tu pedido le llegó a tu jefatura');
    load(api);
  }catch(error){A.busy='';A.error=api.missingFunction(error)?'Esta opción todavía no está activa. Avísale a tu jefatura.':api.friendly(error);api.render()}
}
async function cancel(api,id){
  if(A.busy||!confirm('¿Anular este pedido de anticipo?'))return;
  A.busy=id;api.render();
  try{
    const {error}=await api.client().rpc('worker_advance_cancel',{p_id:id});
    if(error)throw error;
    A.busy='';api.toast('Pedido anulado');load(api);
  }catch(error){A.busy='';api.render();api.toast(api.friendly(error))}
}

(window.WorkerPortalExtras=window.WorkerPortalExtras||[]).push({
  load(api){load(api)},
  requests(api){return card(api)},
  sheets:{advreq:['Pedir anticipo',api=>sheet(api)]},
  click(api,ds){
    if(ds.wpAdvOpen!==undefined){A.amount='';A.note='';A.error='';A.request=uuid();api.openSheet('advreq');return true}
    if(ds.wpAdvQ){A.amount=String(ds.wpAdvQ);A.error='';api.render();return true}
    if(ds.wpAdvSend!==undefined){send(api);return true}
    if(ds.wpAdvCancel){cancel(api,ds.wpAdvCancel);return true}
    return false;
  },
  input(api,event){
    const k=event.target.dataset?.wpAdvF;
    if(k==='amount'){A.amount=String(num(event.target.value)||'');return true}
    if(k==='note'){A.note=event.target.value;return true}
    return false;
  }
});
window.WorkerPortalAdvance={state:A,load};
})();
