/* Agregados del portal de la trabajadora (se enganchan con window.WorkerPortalExtras, ver worker-portal.js).
   1. Rondas con QR: al escanear el cartel de un punto, la cámara abre la app con ?ronda=<código> (rounds.js
      lo guarda para después del inicio de sesión). Aquí se abre la hoja «Ronda»: cómo está, nota y «Listo».
      Se guarda con worker_portal_round_scan.
   2. Reposición antes del peak (solo trabajadoras de tienda): la lista del día con lo que hay que llevar a
      sala; cada producto se marca al reponerlo (worker_portal_restock / worker_portal_restock_mark).
   Las dos usan la migración 20270101120000_rondas_reposicion.sql. Sin ella, las rondas avisan que no están
   activas y la tarjeta de reposición no aparece. */
(function(){
'use strict';

const SCAN_KEY='shiftcontrol.ronda';
const STATUS=[['ok','Todo bien'],['papel','Falta papel'],['jabon','Falta jabón'],['sucio','Sucio'],['roto','Algo roto'],['otro','Otro']];
const WD=['domingos','lunes','martes','miércoles','jueves','viernes','sábados'];
const pad=n=>String(n).padStart(2,'0');
const hm=iso=>{const d=new Date(iso);return `${pad(d.getHours())}:${pad(d.getMinutes())}`};
const dm=iso=>{const d=new Date(iso);return `${pad(d.getDate())}-${pad(d.getMonth()+1)}`};
const num=v=>Number(v||0).toLocaleString('es-CL',{maximumFractionDigits:0});
const uuid=()=>crypto.randomUUID?crypto.randomUUID():'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
const QR='<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>';
const BOX='<path d="M3 7.5 12 3l9 4.5-9 4.5z"/><path d="M3 7.5V17l9 4.5 9-4.5V7.5M12 12v9.5"/>';
const icon=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;

/* ------------------------------------------------------------ rondas */
const R={token:'',point:null,state:'',error:'',status:'ok',note:'',busy:false,done:null,request:''};
const pending=()=>{try{return sessionStorage.getItem(SCAN_KEY)||''}catch(_e){return ''}};
const clear=()=>{try{sessionStorage.removeItem(SCAN_KEY)}catch(_e){}};
async function openRound(api,token){
  clear();
  Object.assign(R,{token,point:null,state:'loading',error:'',status:'ok',note:'',busy:false,done:null,request:uuid()});
  api.openSheet('ronda');
  try{
    const {data,error}=await api.client().rpc('worker_portal_round_point',{p_token:token});
    if(error)throw error;
    if(!data){R.state='error';R.error='Este código no es de tu estación o ya no se usa. Avísale a tu jefatura para que cambie el cartel.'}
    else{R.point=data;R.state='ok'}
  }catch(error){
    R.state='error';
    R.error=api.missingFunction(error)?'Las rondas todavía no están activas en el servidor. Avísale a tu jefatura.':api.friendly(error);
  }
  api.render();
}
// Próxima ronda después de ahora, según la frecuencia del punto.
function nextRound(p){
  const toMin=t=>{const m=/^(\d{1,2}):(\d{2})/.exec(String(t||''));return m?Number(m[1])*60+Number(m[2]):null};
  const start=toMin(p.start_time),every=Number(p.every_minutes)||0;let end=toMin(p.end_time);
  if(start===null||end===null||every<15)return '';
  if(end<=start)end+=1440;
  const d=new Date();let now=d.getHours()*60+d.getMinutes();
  if(now<start-15&&end>1440)now+=1440;
  for(let m=start;m<end;m+=every)if(m-15>now)return `${pad(Math.floor(m/60)%24)}:${pad(m%60)}`;
  return '';
}
function roundHtml(api){
  const {esc,svg}=api;
  if(R.state==='loading')return '<div class="wp-skel"><i></i><i></i></div>';
  if(R.state==='error')return `<p class="wp-xr-err">${esc(R.error)}</p><div class="wp-offer-b"><button type="button" class="wp-primary" data-wp-close>Entendido</button></div>`;
  const p=R.point||{};
  if(R.done){
    const next=nextRound(p);
    return `<div class="wp-xr-ok"><span>${svg('check')}</span><b>${R.done.already?'Esta ronda ya estaba marcada':'Ronda marcada'}</b><small>${esc(p.name)} · ${esc(hm(R.done.scanned_at||new Date().toISOString()))}</small>${next?`<em>Próxima ronda: ${esc(next)}</em>`:''}</div>
      <div class="wp-offer-b"><button type="button" class="wp-primary" data-wp-close>${svg('check')}Listo</button></div>`;
  }
  const last=p.last?.at?`Última ronda: ${dm(p.last.at)} a las ${hm(p.last.at)}${p.last.name?` · ${p.last.name}`:''}`:'Es la primera ronda de este punto.';
  return `<div class="wp-xr-pt"><span class="wp-sign-i">${icon(QR)}</span><div><b>${esc(p.name)}</b><small>${esc(last)}</small></div></div>
    <p class="wp-xr-q">¿Cómo está?</p>
    <div class="wp-xr-opts">${STATUS.map(([k,l])=>`<button type="button" class="${R.status===k?'on':''}" data-wp-xr-st="${k}" aria-pressed="${R.status===k}">${esc(l)}</button>`).join('')}</div>
    <label class="wp-xr-note"><span>Nota (opcional)</span><input type="text" maxlength="300" data-wp-xr-note value="${esc(R.note)}" placeholder="Ej.: falta papel en el baño 2"></label>
    <div class="wp-offer-b"><button type="button" class="wp-ghost" data-wp-close>Cancelar</button><button type="button" class="wp-primary" data-wp-xr-send${R.busy?' disabled':''}>${svg('check')}${R.busy?'Guardando…':'Listo'}</button></div>`;
}
async function sendRound(api){
  if(R.busy||!R.point)return;
  R.busy=true;api.render();
  try{
    const {data,error}=await api.client().rpc('worker_portal_round_scan',{p_request_id:R.request,p_token:R.token,p_status:R.status,p_note:R.note});
    if(error)throw error;
    R.busy=false;R.done=data||{scanned_at:new Date().toISOString()};api.render();
  }catch(error){
    R.busy=false;api.render();
    api.toast(api.missingFunction(error)?'Las rondas todavía no están activas en el servidor.':api.friendly(error));
  }
}

/* ------------------------------------------------------------ reposición */
const P={data:null,state:'',busy:''};
async function loadRestock(api){
  if(P.state==='loading'||P.state==='missing')return;
  P.state='loading';
  try{
    const {data,error}=await api.client().rpc('worker_portal_restock');
    if(error)throw error;
    P.data=data||null;P.state='ok';
  }catch(error){P.state=api.missingFunction(error)?'missing':'error'}
  api.render();
}
const restockItems=()=>Array.isArray(P.data?.items)?P.data.items:[];
function restockShow(m){
  return P.state==='ok'&&P.data?.active&&restockItems().length>0&&String(m?.emp?.area||'').toUpperCase()==='TIENDA';
}
const readyBy=()=>`${pad(Number(P.data?.ready_by)||0)}:00`;
function restockCard(api,m){
  if(!restockShow(m))return '';
  const {esc,svg}=api;
  const items=restockItems(),done=items.filter(i=>i.done_at).length;
  const hour=new Date().getHours(),late=hour>=(Number(P.data.ready_by)||0)&&done<items.length;
  if(done===items.length)return `<section class="wp-card wp-qc-done"><span>${svg('check')}</span><div><b>Reposición lista</b><small>Los ${items.length} productos quedaron en sala. ¡Gracias!</small></div></section>`;
  return `<section class="wp-card wp-offers wp-qc wp-xp"><div class="wp-h"><b>Reposición antes del peak</b><span class="${late?'bad':''}">${late?'atrasada':`antes de las ${esc(readyBy())}`}</span></div>
    <div class="wp-offer"><div class="wp-offer-t"><span class="wp-sign-i">${icon(BOX)}</span><div><b>${done} de ${items.length} listos</b><small>Lleva a sala lo que más se vende los ${esc(WD[Number(P.data.dow)||0])}. Marca cada producto al reponerlo.</small></div></div>
    <div class="wp-xp-bar"><i style="width:${Math.round(done/items.length*100)}%"></i></div>
    <button type="button" class="wp-primary" data-wp-open="restock">${icon(BOX)}Ver la lista</button></div></section>`;
}
function restockHtml(api){
  const {esc,svg}=api;
  const items=restockItems();
  if(!items.length)return '<p class="wp-sub">Hoy no hay nada que reponer.</p>';
  const groups=[];
  items.forEach(i=>{const k=i.place||'Sala';let g=groups.find(x=>x.k===k);if(!g){g={k,list:[]};groups.push(g)}g.list.push(i)});
  return `<p class="wp-hint">Llena cada producto hasta lo que cabe en la góndola. Todo listo antes de las ${esc(readyBy())}.</p>
    ${groups.map(g=>`<div class="wp-xp-g"><small>${esc(g.k)}</small>${g.list.map(i=>{
      const on=Boolean(i.done_at),busy=P.busy===i.product_id;
      return `<button type="button" class="wp-xp-row${on?' on':''}" data-wp-xp="${esc(i.product_id)}" aria-pressed="${on}"${busy?' disabled':''}><i>${svg('check')}</i><span><b>${esc(i.name)}</b><small>Llenar hasta ${num(i.capacity)} · se venden ~${num(i.avg)} los ${esc(WD[Number(P.data.dow)||0])}</small></span><em>${on?`Hecho ${esc(hm(i.done_at))}`:'Marcar'}</em></button>`;
    }).join('')}</div>`).join('')}
    <div class="wp-offer-b"><button type="button" class="wp-primary" data-wp-close>${svg('check')}Cerrar</button></div>`;
}
async function toggleRestock(api,id){
  const item=restockItems().find(i=>i.product_id===id);
  if(!item||P.busy)return;
  P.busy=id;api.render();
  try{
    const {data,error}=await api.client().rpc('worker_portal_restock_mark',{p_product_id:id,p_done:!item.done_at});
    if(error)throw error;
    if(data)P.data=data;
    P.busy='';api.render();
  }catch(error){
    P.busy='';api.render();
    api.toast(api.missingFunction(error)?'Esta opción todavía no está activa en el servidor. Avísale a tu jefatura.':api.friendly(error));
  }
}

/* ------------------------------------------------------------ enganche */
(window.WorkerPortalExtras=window.WorkerPortalExtras||[]).push({
  load(api){
    const token=pending();
    if(token&&api.state.sheet!=='ronda')openRound(api,token);
    loadRestock(api);
  },
  card(api,m){return restockCard(api,m)},
  sheets:{ronda:['Ronda',api=>roundHtml(api)],restock:['Reposición',api=>restockHtml(api)]},
  click(api,ds){
    if(ds.wpXrSt){R.status=ds.wpXrSt;api.render();return true}
    if(ds.wpXrSend!==undefined){sendRound(api);return true}
    if(ds.wpXp){toggleRestock(api,ds.wpXp);return true}
    return false;
  },
  input(api,event){
    if(event.target.dataset?.wpXrNote!==undefined){R.note=event.target.value;return true}
    return false;
  }
});
window.WorkerPortalExtrasState={rounds:R,restock:P};
})();
