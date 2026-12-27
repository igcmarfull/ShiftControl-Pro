/* Portal de la trabajadora: contratos, anexos y amonestaciones para firmar (Gestión de personas).
   Llegan como portal_items contract / annex / warning dirigidos a ella (migración 20270130120000), y los lee
   worker-portal-ops.js con worker_portal_items. Aquí:
   - En Inicio, «Para firmar» con lo pendiente. La hoja muestra el texto completo; tiene que marcar que lo leyó
     y después toca «Firmo» (contrato o anexo) o «Recibí copia» (amonestación): worker_portal_ack.
   - En Solicitudes, «Mis documentos» con lo ya firmado, para volver a leerlo.
   Sin la migración no llega nada y el portal queda igual. */
(function(){
'use strict';

const KINDS={contract:'Contrato',annex:'Anexo de contrato',warning:'Amonestación'};
const R={id:'',read:false,busy:false};
const pad=n=>String(n).padStart(2,'0');
const dmy=s=>{const d=new Date(s);return Number.isNaN(d.getTime())?'':`${pad(d.getDate())}-${pad(d.getMonth()+1)}-${d.getFullYear()}`};
const hm=s=>{const d=new Date(s);return Number.isNaN(d.getTime())?'':`${pad(d.getHours())}:${pad(d.getMinutes())}`};
const items=()=>{const O=window.WorkerPortalOps?.state;return O&&O.state==='ok'?(O.items||[]).filter(i=>i&&KINDS[i.kind]):[]};
const pending=()=>items().filter(i=>i.active&&i.ack_required&&!i.acked_at);
const signed=()=>items().filter(i=>i.acked_at);
const verb=i=>i.kind==='warning'?'Recibí copia':'Firmo';
const icon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M9.5 13h5M9.5 16.5h5"/></svg>';

function card(api){
  const list=pending();if(!list.length)return '';
  const {esc}=api;
  return `<section class="wp-card wp-offers wp-rr"><div class="wp-h"><b>Para firmar</b><span>${list.length===1?'1 documento':`${list.length} documentos`}</span></div>
    ${list.map(i=>`<div class="wp-offer"><div class="wp-offer-t"><span class="wp-sign-i">${icon}</span><div><b>${esc(i.title)}</b><small>${esc(KINDS[i.kind])}${i.data?.date?` · ${esc(dmy(`${i.data.date}T12:00:00`))}`:''}${i.body?` · ${esc(String(i.body).slice(0,90))}${String(i.body).length>90?'…':''}`:''}</small></div></div>
      <button type="button" class="wp-primary" data-wp-rr-open="${esc(i.id)}">${icon}${i.kind==='warning'?'Leer':'Leer y firmar'}</button></div>`).join('')}</section>`;
}
function mine(api){
  const list=signed();if(!list.length)return '';
  const {esc}=api;
  return `<section class="wp-card wp-rr"><div class="wp-h"><b>Mis documentos</b><span>${list.length}</span></div>
    ${list.map(i=>`<button type="button" class="wp-rr-row" data-wp-rr-open="${esc(i.id)}"><b>${esc(i.title)}</b><small>${i.kind==='warning'?'Recibiste copia':'Firmaste'} el ${esc(dmy(i.acked_at))}</small></button>`).join('')}</section>`;
}
function sheet(api){
  const i=items().find(x=>x.id===R.id);
  if(!i)return '<p class="wp-sub">Este documento ya no está disponible.</p>';
  const {esc}=api,done=Boolean(i.acked_at);
  const text=String(i.data?.text||i.body||'');
  return `<p class="wp-sub">${esc(KINDS[i.kind])}${i.author?` · de ${esc(i.author)}`:''}</p>
    <div class="wp-rr-text" tabindex="0">${esc(text)}</div>
    ${done?`<p class="wp-rr-ok">${api.svg('check')}${i.kind==='warning'?'Recibiste copia':'Lo firmaste'} el ${esc(dmy(i.acked_at))} a las ${esc(hm(i.acked_at))}.</p>`
    :`${i.kind==='warning'?'<p class="wp-hint">Firmar es decir que la recibiste, no que estás de acuerdo. Si no lo estás, puedes hablarlo con tu jefatura o con la Inspección del Trabajo.</p>':'<p class="wp-hint">Tu firma queda con tu nombre, la fecha y la hora. Si algo no está bien, no firmes y habla con tu jefatura.</p>'}
      <label class="wp-rr-chk"><input type="checkbox" data-wp-rr-read${R.read?' checked':''}> Leí el documento completo</label>
      <div class="wp-offer-b"><button type="button" class="wp-ghost" data-wp-close>Ahora no</button><button type="button" class="wp-primary" data-wp-rr-sign="${esc(i.id)}"${!R.read||R.busy?' disabled':''}>${api.svg('check')}${R.busy?'Guardando…':verb(i)}</button></div>`}`;
}
async function sign(api,id){
  if(R.busy)return;
  R.busy=true;api.render();
  try{
    const {data,error}=await api.client().rpc('worker_portal_ack',{p_item_id:id});
    if(error)throw error;
    const it=items().find(x=>x.id===id);if(it)it.acked_at=data?.acked_at||new Date().toISOString();
    R.busy=false;api.closeSheet();api.toast(it?.kind==='warning'?'Listo: quedó que recibiste copia':'Listo: quedó firmado');api.render();
  }catch(error){R.busy=false;api.render();api.toast(api.missingFunction(error)?'Esta opción todavía no está activa. Avísale a tu jefatura.':api.friendly(error))}
}

(window.WorkerPortalExtras=window.WorkerPortalExtras||[]).push({
  card(api){return card(api)},
  requests(api){return mine(api)},
  sheets:{rrdoc:['Documento',api=>sheet(api)]},
  click(api,ds){
    if(ds.wpRrOpen){R.id=ds.wpRrOpen;R.read=false;R.busy=false;api.openSheet('rrdoc');return true}
    if(ds.wpRrSign){sign(api,ds.wpRrSign);return true}
    return false;
  },
  input(api,event){
    if(event.target.hasAttribute?.('data-wp-rr-read')){R.read=event.target.checked;api.render();return true}
    return false;
  }
});
window.WorkerPortalRRHH={state:R};
})();
