/* Agregados del portal de la trabajadora para la operación (se enganchan con window.WorkerPortalExtras, ver
   worker-portal.js). Todo viene de worker_portal_items / worker_portal_ack / worker_portal_report (migración
   20270102120000_portal_operacion.sql). Sin ella, nada de esto aparece y el portal queda igual.
   1. Comunicados: «Entendido» y los anteriores ya leídos.
   2. Uniformes: «Recibiste: … · Confirmo que la recibí».
   3. Préstamos: «Acepto el préstamo»; en «Mi mes», el saldo y las cuotas por mes.
   4. Inducción: la lista del primer día, semana y mes; al terminar, «Firmo el término de la inducción».
   5. Producción del día (tienda): qué preparar en el tramo y «Listo, preparado».
   6. Registrar un derrame (isla) o un producto por vencer (tienda) en el momento. */
(function(){
'use strict';

const O={state:'',items:[],area:'',prodToday:[],tempsToday:[],busy:'',sheet:null,form:null,error:'',noticeId:'',qty:{}};
const pad=n=>String(n).padStart(2,'0');
const MON=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const MONL=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const WD=['dom','lun','mar','mié','jue','vie','sáb'];
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const when=s=>{const d=new Date(s);return Number.isNaN(d.getTime())?'':`${WD[d.getDay()]} ${pad(d.getDate())}-${pad(d.getMonth()+1)}`};
const hm=s=>{const d=new Date(s);return `${pad(d.getHours())}:${pad(d.getMinutes())}`};
const uuid=()=>crypto.randomUUID?crypto.randomUUID():'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
const P={
  bell:'<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',vest:'<path d="M8 3 4 6v14h6v-6h4v6h6V6l-4-3-2 3h-4z"/>',pack:'<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M6 9h12M9 4v5M12 4v5M15 4v5"/>',
  coin:'<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.5"/>',grad:'<path d="m2.5 9 9.5-4.5L21.5 9 12 13.5z"/><path d="M6.5 11v4.5c1.5 1.5 3.5 2 5.5 2s4-.5 5.5-2V11"/>',
  oven:'<rect x="3" y="5" width="18" height="15" rx="2.5"/><path d="M3 9h18"/><rect x="7" y="12" width="10" height="5" rx="1"/>',drop:'<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',minus:'<path d="M5 12h14"/>',plus:'<path d="M12 5v14M5 12h14"/>'
};
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true">${P[k]||''}</svg>`;
const of=kind=>O.items.filter(i=>i&&i.kind===kind);
const pending=i=>i.active&&i.ack_required&&!i.acked_at;
// Rol del mes y liquidación llegan como «notice» con data.tipo: cambian el título de la tarjeta y el botón.
const NTIPO={rol:{h:'Tu rol',btn:'Vi mi rol',ok:'Listo: quedó confirmado que viste tu rol',done:'Confirmaste tu rol'},liquidacion:{h:'Liquidación',btn:'Recibí mi liquidación',ok:'Listo: quedó confirmado',done:'Confirmaste que la recibiste'}};
const ntipo=n=>NTIPO[n?.data?.tipo]||null;

async function load(api){
  if(O.state==='loading'||O.state==='missing')return;
  O.state=O.state==='ok'?'ok':'loading';
  try{
    const {data,error}=await api.client().rpc('worker_portal_items');
    if(error)throw error;
    O.items=Array.isArray(data?.items)?data.items:[];O.area=String(data?.area||'');O.prodToday=Array.isArray(data?.production_today)?data.production_today:[];O.tempsToday=Array.isArray(data?.temps_today)?data.temps_today:[];
    O.state='ok';
  }catch(error){O.state=api.missingFunction(error)?'missing':'error'}
  api.render();
}
async function ack(api,id,okText){
  if(O.busy)return;
  O.busy=id;api.render();
  try{
    const {data,error}=await api.client().rpc('worker_portal_ack',{p_item_id:id});
    if(error)throw error;
    const it=O.items.find(i=>i.id===id);if(it)it.acked_at=data?.acked_at||new Date().toISOString();
    O.busy='';api.render();if(okText)api.toast(okText);
    return true;
  }catch(error){O.busy='';api.render();api.toast(api.missingFunction(error)?'Esta opción todavía no está activa. Avísale a tu jefatura.':api.friendly(error));return false}
}

/* ------------------------------------------------------------ producción */
const isTienda=m=>(O.area||String(m?.emp?.area||'').toUpperCase()).toUpperCase().includes('TIENDA');
function prodNow(){
  const it=of('production').find(i=>i.active);if(!it)return null;
  const now=new Date(),dow=now.getDay(),hour=now.getHours();
  const plan=it.data?.byDow?.[dow]||it.data?.byDow?.[String(dow)];
  const tramos=Array.isArray(it.data?.tramos)?it.data.tramos:[];
  if(!Array.isArray(plan)||!plan.length||!tramos.length)return null;
  const done=new Set(O.prodToday.map(p=>String(p.tramo)));
  const idx=tramos.findIndex(t=>hour<Number(t.end)&&!done.has(String(t.key)));
  if(idx<0)return null;
  const t=tramos[idx];
  const items=plan.map(p=>({id:p.id,name:p.name,qty:Number(p.tramos?.[idx])||0})).filter(p=>p.qty>0||plan.length<=6);
  return items.length?{item:it,tramo:t,idx,items}:null;
}
function prodCard(api){
  const p=prodNow();if(!p)return '';
  const {esc}=api,start=`${pad(p.tramo.start)}:00`;
  const late=new Date().getHours()>=Number(p.tramo.start);
  return `<section class="wp-card wp-offers wp-xo"><div class="wp-h"><b>Producción del día</b><span class="${late?'bad':''}">${late?'en curso':`a las ${esc(start)}`}</span></div>
    <div class="wp-offer"><div class="wp-offer-t"><span class="wp-sign-i">${icon('oven')}</span><div><b>Preparar a las ${esc(start)}</b><small>Para el tramo de ${esc(start)} a ${pad(p.tramo.end)}:00: ${esc(p.items.slice(0,3).map(i=>`${i.qty} ${i.name.toLowerCase()}`).join(', '))}${p.items.length>3?'…':''}.</small></div></div>
    <button type="button" class="wp-primary" data-wp-op-open="production">${icon('oven')}Ver qué preparar</button></div></section>`;
}
function prodHtml(api){
  const {esc,svg}=api,p=prodNow();
  if(!p)return `<p class="wp-hint">No hay nada más que preparar hoy. ¡Gracias!</p><div class="wp-offer-b"><button type="button" class="wp-primary" data-wp-close>${svg('check')}Cerrar</button></div>`;
  const key=`${p.tramo.key}`;
  if(O.qty.key!==key){O.qty={key};p.items.forEach(i=>{O.qty[i.id]=i.qty})}
  return `<p class="wp-hint">Para el tramo de ${pad(p.tramo.start)}:00 a ${pad(p.tramo.end)}:00. Lo sugerido es lo que se vende normalmente; ajusta si preparas otra cantidad.</p>
    ${p.items.map(i=>`<div class="wp-xo-st"><div><b>${esc(i.name)}</b><small>sug. ${i.qty}</small></div><div class="wp-xo-sp"><button type="button" data-wp-op-q="${esc(i.id)}|-1" aria-label="Menos ${esc(i.name)}">${icon('minus')}</button><b>${Number(O.qty[i.id])||0}</b><button type="button" data-wp-op-q="${esc(i.id)}|1" aria-label="Más ${esc(i.name)}">${icon('plus')}</button></div></div>`).join('')}
    <div class="wp-offer-b"><button type="button" class="wp-ghost" data-wp-close>Cancelar</button><button type="button" class="wp-primary" data-wp-op-prod${O.busy?' disabled':''}>${svg('check')}${O.busy==='prod'?'Guardando…':'Listo, preparado'}</button></div>`;
}
async function sendProd(api){
  const p=prodNow();if(!p||O.busy)return;
  O.busy='prod';api.render();
  try{
    const data={date:iso(new Date()),tramo:String(p.tramo.key),items:p.items.map(i=>({id:i.id,name:i.name,qty:Number(O.qty[i.id])||0}))};
    const {error}=await api.client().rpc('worker_portal_report',{p_request_id:uuid(),p_kind:'production',p_data:data});
    if(error)throw error;
    O.prodToday.push({tramo:data.tramo,name:'',at:new Date().toISOString()});
    O.busy='';O.qty={};api.closeSheet();api.toast('Listo: quedó anotado lo preparado');
  }catch(error){O.busy='';api.render();api.toast(api.missingFunction(error)?'Esta opción todavía no está activa.':api.friendly(error))}
}

/* ------------------------------------------------------------ tarjetas de inicio */
function card(api,m){
  if(O.state!=='ok')return '';
  const {esc}=api;
  const out=[];
  // Comunicado sin leer.
  const unread=of('notice').filter(pending);
  if(unread.length){
    const n=unread[0];
    const nt=ntipo(n);
    out.push(`<section class="wp-card wp-offers wp-xo"><div class="wp-h"><b>${nt?nt.h:'Comunicado'}</b><span>${unread.length===1?'nuevo':`${unread.length} nuevos`}</span></div>
      <div class="wp-offer"><div class="wp-offer-t"><span class="wp-sign-i">${icon('bell')}</span><div><b>${esc(n.title)}</b><small>${esc(String(n.body||'').slice(0,110))}${String(n.body||'').length>110?'…':''}</small></div></div>
      <button type="button" class="wp-primary" data-wp-op-notice="${esc(n.id)}">${icon('bell')}${nt?'Ver':'Leer'}</button></div></section>`);
  }
  // Uniformes por confirmar.
  // Las entregas de cigarros llegan como «uniform» con data.type «cigarros» (sin tocar la base).
  of('uniform').filter(pending).forEach(u=>{const cig=u.data?.type==='cigarros';out.push(`<section class="wp-card wp-offers wp-xo"><div class="wp-offer"><div class="wp-offer-t"><span class="wp-sign-i">${icon(cig?'pack':'vest')}</span><div><b>${esc(u.title)}</b><small>${esc(u.body||'')}</small></div></div>
    <button type="button" class="wp-primary" data-wp-op-ack="${esc(u.id)}" data-ok="Gracias: quedó confirmado"${O.busy===u.id?' disabled':''}>${api.svg('check')}${O.busy===u.id?'Guardando…':cig?'Recibí conforme':'Confirmo que la recibí'}</button></div></section>`)});
  // Préstamo por aceptar.
  of('advance').filter(pending).forEach(a=>out.push(advanceCard(api,a)));
  // Inducción.
  const ind=of('induction').find(i=>i.active);
  if(ind){
    const tasks=Array.isArray(ind.data?.tasks)?ind.data.tasks:[],done=tasks.filter(t=>t.done).length;
    const canSign=ind.data?.ready&&!ind.acked_at;
    out.push(`<section class="wp-card wp-offers wp-xo"><div class="wp-h"><b>Tu inducción</b><span>${done} de ${tasks.length}</span></div>
      <div class="wp-offer"><div class="wp-offer-t"><span class="wp-sign-i">${icon('grad')}</span><div><b>${canSign?'¡Terminaste! Falta tu firma':ind.acked_at?'Inducción firmada':'Tu plan de los primeros días'}</b><small>${esc(ind.data?.buddy?`Te acompaña ${ind.data.buddy}.`:'Lo que vas a aprender el primer día, la primera semana y el primer mes.')}</small></div></div>
      <div class="wp-xp-bar"><i style="width:${tasks.length?Math.round(done/tasks.length*100):0}%"></i></div>
      <button type="button" class="wp-primary" data-wp-op-open="induction">${icon('grad')}${canSign?'Revisar y firmar':'Ver mi lista'}</button></div></section>`);
  }
  if(isTienda(m))out.push(prodCard(api));
  // Registrar algo en el momento.
  out.push(`<section class="wp-card wp-xo-q"><div class="wp-h"><b>¿Pasó algo?</b></div><div class="wp-xo-qb">${isTienda(m)?`<button type="button" class="wp-ghost" data-wp-op-open="expiry">${icon('clock')}Producto por vencer</button>`:''}<button type="button" class="wp-ghost" data-wp-op-open="spill">${icon('drop')}Registrar derrame</button></div></section>`);
  return out.join('');
}
function advanceCard(api,a){
  const {esc}=api,d=a.data||{},sch=Array.isArray(d.schedule)?d.schedule:[];
  const range=sch.length>1?`, de ${MONL[Number(sch[0].month.slice(5,7))-1]} a ${MONL[Number(sch[sch.length-1].month.slice(5,7))-1]}`:sch[0]?`, en ${MONL[Number(sch[0].month.slice(5,7))-1]}`:'';
  return `<section class="wp-card wp-offers wp-xo"><div class="wp-h"><b>Anticipos y préstamos</b><span>por aceptar</span></div><div class="wp-offer"><div class="wp-offer-t"><span class="wp-sign-i">${icon('coin')}</span><div><b>${esc(a.title)}</b><small>${sch.length} cuota${sch.length===1?'':'s'} de ${money(sch[0]?.amount)}${esc(range)}. Se descuentan de tu sueldo.${a.body?` ${esc(a.body)}`:''}</small></div></div>
    <button type="button" class="wp-primary" data-wp-op-ack="${esc(a.id)}" data-ok="Listo: préstamo aceptado"${O.busy===a.id?' disabled':''}>${api.svg('check')}${O.busy===a.id?'Guardando…':'Acepto el préstamo'}</button></div></section>`;
}
/* «Mi mes»: saldo y cuotas. */
function mine(api){
  if(O.state!=='ok')return '';
  const list=of('advance').filter(a=>a.active);
  if(!list.length)return '';
  const {esc}=api,ym=iso(new Date()).slice(0,7);
  return list.map(a=>{
    const d=a.data||{},sch=Array.isArray(d.schedule)?d.schedule:[];
    const ok=!a.ack_required||a.acked_at;
    const paid=ok?sch.filter(c=>c.month<ym).reduce((s,c)=>s+Number(c.amount||0),0):0;
    const rows=sch.map(c=>`<div class="wp-xo-c${c.month<ym&&ok?' done':''}${c.month===ym?' now':''}"><span>${MON[Number(c.month.slice(5,7))-1]}</span><b>${d.type==='prestamo'?`Cuota ${c.index} de ${sch.length}`:'Anticipo'}</b><em>${money(c.amount)}</em></div>`).join('');
    return `<section class="wp-card wp-xo-m"><div class="wp-h"><b>${esc(a.title)}</b><span>${ok?'aceptado':'por aceptar'}</span></div>
      <div class="wp-xo-sal"><small>Saldo por pagar</small><b>${money(Math.max(0,Number(d.amount||0)-paid))}</b></div>${rows}
      ${ok?'':`<button type="button" class="wp-primary" data-wp-op-ack="${esc(a.id)}" data-ok="Listo: préstamo aceptado">${api.svg('check')}Acepto el préstamo</button>`}</section>`;
  }).join('');
}

/* ------------------------------------------------------------ hojas */
function noticeHtml(api){
  const {esc,svg}=api,list=of('notice');
  const n=list.find(i=>i.id===O.noticeId)||list.find(pending)||list[0];
  if(!n)return '<p class="wp-hint">No hay comunicados.</p>';
  const others=list.filter(i=>i.id!==n.id&&!(i.data?.anterior&&!i.acked_at)).slice(0,8);
  const nt=ntipo(n);
  return `<div class="wp-xo-nh"><small>${nt?nt.h:'Comunicado'} · ${esc(when(n.created_at))} ${esc(hm(n.created_at))}</small><b>${esc(n.title)}</b></div>
    <p class="wp-xo-nb">${esc(n.body||'').replace(/\n/g,'<br>')}</p><p class="wp-hint">De: ${esc(n.author||'Administración')}</p>
    ${pending(n)?`<button type="button" class="wp-primary wp-xo-full" data-wp-op-ack="${esc(n.id)}" data-ok="${nt?nt.ok:'Gracias'}"${O.busy===n.id?' disabled':''}>${svg('check')}${O.busy===n.id?'Guardando…':nt?nt.btn:'Entendido'}</button><p class="wp-hint wp-xo-c2">Queda la hora en que lo leíste.</p>`:n.acked_at?`<p class="wp-hint">${svg('check')} ${nt?nt.done:'Leído'} el ${esc(when(n.acked_at))} a las ${esc(hm(n.acked_at))}.</p>`:''}
    ${others.length?`<div class="wp-xp-g"><small>Comunicados anteriores</small>${others.map(o=>`<button type="button" class="wp-xo-prev" data-wp-op-notice="${esc(o.id)}"><span class="${o.acked_at||!o.ack_required?'ok':'new'}">${o.acked_at?'Leído':o.ack_required?'Nuevo':''}</span><b>${esc(o.title)}</b></button>`).join('')}</div>`:''}`;
}
function inductionHtml(api){
  const {esc,svg}=api,ind=of('induction').find(i=>i.active);
  if(!ind)return '<p class="wp-hint">No tienes una inducción abierta.</p>';
  const tasks=Array.isArray(ind.data?.tasks)?ind.data.tasks:[];
  const ph=[['d1','Día 1'],['w1','Semana 1'],['m1','Mes 1']];
  return `<p class="wp-hint">${esc(ind.data?.buddy?`Te acompaña ${ind.data.buddy}. `:'')}Tu jefatura marca cada tarea cuando la completas.</p>
    ${ph.map(([k,l])=>{const t=tasks.filter(x=>x.phase===k);return t.length?`<div class="wp-xp-g"><small>${l} · ${t.filter(x=>x.done).length} de ${t.length}</small>${t.map(x=>`<div class="wp-xp-row${x.done?' on':''}" role="listitem"><i>${svg('check')}</i><span><b>${esc(x.text)}</b></span><em></em></div>`).join('')}</div>`:''}).join('')}
    ${ind.acked_at?`<p class="wp-hint">${svg('check')} Firmaste el término el ${esc(when(ind.acked_at))}.</p>`:ind.data?.ready?`<button type="button" class="wp-primary wp-xo-full" data-wp-op-ack="${esc(ind.id)}" data-ok="¡Bienvenida al equipo!">${svg('check')}Firmo el término de la inducción</button>`:''}`;
}
function formHtml(api,kind){
  const {esc,svg}=api,f=O.form||{};
  const field=(k,label,attrs='')=>`<label class="wp-xr-note"><span>${label}</span><input data-wp-op-f="${k}" value="${esc(f[k]??'')}" ${attrs}></label>`;
  const body=kind==='spill'
    ?`${field('place','Dónde','maxlength="80" placeholder="Ej.: Isla 2 · surtidor 3"')}${field('liters','Litros (aprox.)','inputmode="decimal" placeholder="Ej.: 3"')}${field('cause','Qué pasó','maxlength="160" placeholder="Ej.: cliente sacó la pistola andando"')}${field('action','Qué se hizo','maxlength="200" placeholder="Ej.: arena absorbente y se barrió"')}`
    :`${field('product','Producto','maxlength="80" placeholder="Ej.: Yogur batido frutilla"')}${field('place','Dónde','maxlength="60" placeholder="Ej.: Refrigerador 2"')}${field('date','Vence','type="date"')}${field('qty','Unidades','inputmode="numeric"')}`;
  return `${kind==='spill'?'<p class="wp-hint">Si pasa de 20 litros, le llega un aviso a la administración.</p>':'<p class="wp-hint">La administración ve qué hacer con cada producto antes de que venza.</p>'}${body}
    ${O.error?`<p class="wp-xr-err">${esc(O.error)}</p>`:''}
    <div class="wp-offer-b"><button type="button" class="wp-ghost" data-wp-close>Cancelar</button><button type="button" class="wp-primary" data-wp-op-send="${kind}"${O.busy?' disabled':''}>${svg('check')}${O.busy==='send'?'Guardando…':'Guardar'}</button></div>`;
}
async function sendForm(api,kind){
  if(O.busy)return;
  const f=O.form||{};
  const liters=Number(String(f.liters||'').replace(',','.'));
  if(kind==='spill'&&(!String(f.place||'').trim()||!Number.isFinite(liters)||liters<0)){O.error='Indica dónde fue y los litros aproximados.';return api.render()}
  if(kind==='expiry'&&(!String(f.product||'').trim()||!/^\d{4}-\d{2}-\d{2}$/.test(f.date||''))){O.error='Indica el producto y la fecha de vencimiento.';return api.render()}
  O.busy='send';O.error='';api.render();
  try{
    const now=new Date();
    const data=kind==='spill'?{date:iso(now),time:`${pad(now.getHours())}:${pad(now.getMinutes())}`,place:f.place.trim(),liters:String(liters),cause:String(f.cause||'').trim(),action:String(f.action||'').trim()}
      :{product:f.product.trim(),place:String(f.place||'').trim(),date:f.date,qty:Number(f.qty)||0};
    const {data:res,error}=await api.client().rpc('worker_portal_report',{p_request_id:f.request||uuid(),p_kind:kind,p_data:data});
    if(error)throw error;
    if(kind==='spill'&&liters>20)window.ShiftControlPush?.send?.('spill',{reportId:res?.id});
    O.busy='';O.form=null;api.closeSheet();api.toast(kind==='spill'?'Derrame registrado':'Producto anotado');
  }catch(error){O.busy='';O.error=api.missingFunction(error)?'Esta opción todavía no está activa. Avísale a tu jefatura.':api.friendly(error);api.render()}
}

/* ------------------------------------------------------------ enganche */
(window.WorkerPortalExtras=window.WorkerPortalExtras||[]).push({
  load(api){load(api)},
  card(api,m){return card(api,m)},
  mine(api){return mine(api)},
  sheets:{
    opnotice:['Comunicado',api=>noticeHtml(api)],
    opinduction:['Tu inducción',api=>inductionHtml(api)],
    opproduction:['Producción',api=>prodHtml(api)],
    opspill:['Registrar derrame',api=>formHtml(api,'spill')],
    opexpiry:['Producto por vencer',api=>formHtml(api,'expiry')]
  },
  click(api,ds,t){
    if(ds.wpOpNotice){O.noticeId=ds.wpOpNotice;api.openSheet('opnotice');return true}
    if(ds.wpOpAck){ack(api,ds.wpOpAck,t?.dataset?.ok||'');return true}
    if(ds.wpOpOpen){
      const k=ds.wpOpOpen;
      if(k==='spill'||k==='expiry'){O.form={request:uuid(),date:k==='expiry'?iso(new Date(Date.now()+3*864e5)):''};O.error=''}
      api.openSheet(`op${k}`);return true;
    }
    if(ds.wpOpQ){const [id,d]=ds.wpOpQ.split('|');O.qty[id]=Math.max(0,(Number(O.qty[id])||0)+Number(d));api.render();return true}
    if(ds.wpOpProd!==undefined){sendProd(api);return true}
    if(ds.wpOpSend){sendForm(api,ds.wpOpSend);return true}
    return false;
  },
  input(api,event){
    const k=event.target.dataset?.wpOpF;
    if(k!==undefined){O.form=O.form||{};O.form[k]=event.target.value;return true}
    return false;
  }
});
window.WorkerPortalOps={state:O,load};
})();
