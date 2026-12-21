(function(){
'use strict';

/* Comunicados con lectura confirmada (solo administrador): un aviso corto que llega al portal (y al celular si se
   pide). Se ve quién lo leyó y a las que faltan se les manda un recordatorio. Para lo del día a día; los documentos
   formales siguen en «Para leer y firmar».
   Guarda en state.notices; en el portal va como portal_items «notice» y las lecturas llegan de portal_acks
   (migración 20270102120000). El aviso al celular usa notify (evento «notice»). Cálculos en notices-calc.js. */

const K=window.OpsKit;
const C=()=>window.NoticesCalc;
const S={draft:{title:'',body:'',to:'todas',ack:true,push:true},busy:false,synced:0,all:false};

function composeHtml(){
  const d=S.draft,st=K.appState()||{};
  const count=k=>C().audience(st,k).length;
  return `<div class="sx-card op-compose"><h3>Nuevo comunicado</h3>
    <label class="sx-f">Título<input data-k="nt.title" maxlength="120" value="${K.esc(d.title)}" placeholder="Ej.: Desde el lunes cambia el pago con tarjeta"></label>
    <label class="sx-f">Mensaje<textarea data-k="nt.body" maxlength="1200" rows="3" placeholder="Corto y claro: qué cambia, desde cuándo y a quién preguntar.">${K.esc(d.body)}</textarea></label>
    <div class="op-compose-b"><label class="sx-f">Para<select data-k="nt.to">${K.opt(Object.entries(C().TO).map(([k,l])=>[k,`${l} (${count(k)})`]),d.to)}</select></label>
      <label class="op-chk"><input type="checkbox" data-k="nt.ack"${d.ack?' checked':''}>Pedir «Entendido»</label>
      <label class="op-chk"><input type="checkbox" data-k="nt.push"${d.push?' checked':''}>Aviso al celular</label>
      <button type="button" class="btn primary" data-nt-publish${S.busy?' disabled':''}>${K.svg(K.ICON.send)}${S.busy?'Publicando…':'Publicar'}</button></div></div>`;
}
function itemHtml(x){
  const n=x.notice,pct=Math.round(x.pct*100);
  const left=x.left.map(l=>`${l.emp.name}${l.away?' (fuera)':''}`);
  const remind=x.left.filter(l=>!l.away).length;
  return `<div class="op-notice${n.archived?' arch':''}"><div class="op-notice-h"><div><b>${K.esc(n.title)}</b><small>${K.esc(`${K.wdm(n.createdAt)} · ${C().TO[n.to]||'Todas'}${n.ack?'':' · sin «Entendido»'}`)}</small></div>
    ${n.ack?`<span class="op-notice-n ${x.read===x.total?'ok':''}">${x.read} de ${x.total}</span>`:`<span class="op-notice-n">${x.total} personas</span>`}</div>
    ${n.ack?`<div class="op-bar-t ${x.read===x.total?'ok':''}" role="img" aria-label="${pct} % leído"><i style="width:${pct}%"></i></div>`:''}
    ${n.ack&&left.length?`<p class="op-left"><b>Falta:</b> ${K.esc(left.join(', '))}</p>`:''}
    <div class="op-notice-a">${n.ack&&remind&&!n.archived?`<button type="button" class="btn" data-nt-remind="${K.esc(n.id)}">${K.svg(K.ICON.bell)}Recordar a ${remind===1?'1':`las ${remind}`}</button>`:''}
      <button type="button" class="op-link" data-nt-archive="${K.esc(n.id)}">${n.archived?'Volver a mostrar':'Archivar'}</button></div></div>`;
}
function render(){
  const root=K.$('comunicadosRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const st=K.appState()||{},t=K.today();
  const list=C().list(st,t);
  const shown=S.all?list:list.filter(x=>!x.notice.archived).slice(0,10);
  root.innerHTML=`<div class="sx op">
    <div class="sx-head"><div><h1>Comunicados</h1><p>Un aviso corto que llega al portal y al celular. Ves quién lo leyó y a las que no les llega un recordatorio. Los documentos formales siguen en «Para leer y firmar».</p></div></div>
    <div class="op-two">${composeHtml()}<div class="sx-card"><div class="sx-ph"><div><h3>Publicados</h3></div>${list.some(x=>x.notice.archived)?`<button type="button" class="op-link" data-nt-all>${S.all?'Ocultar archivados':'Ver archivados'}</button>`:''}</div>
      ${shown.length?shown.map(itemHtml).join(''):'<div class="sx-empty">Todavía no hay comunicados.</div>'}${K.portal.note()}</div></div></div>`;
}
async function publish(){
  const d=S.draft;
  if(!d.title.trim()){K.toast('Falta el título');document.querySelector('[data-k="nt.title"]')?.focus();return}
  S.busy=true;render();
  const n={id:K.newId('nt'),title:d.title.trim(),body:d.body.trim(),to:d.to,ack:d.ack,push:d.push,createdAt:new Date().toISOString(),by:K.who(),readBy:{}};
  K.list('notices').push(n);K.save();
  const id=await K.portal.save({kind:'notice',ref:n.id,area:n.to==='todas'?null:n.to.toUpperCase(),title:n.title,body:n.body,data:{},ack_required:n.ack});
  let pushed=null;
  if(id&&n.push)pushed=await K.push('notice',{itemId:id});
  S.busy=false;S.draft={title:'',body:'',to:d.to,ack:d.ack,push:d.push};render();
  K.toast(!id?'Comunicado guardado. El portal todavía no tiene activos los comunicados.':pushed?.sent?`Publicado: aviso enviado a ${pushed.sent} celular${pushed.sent===1?'':'es'}`:'Publicado en el portal');
}
async function remind(id){
  const n=K.list('notices').find(x=>x.id===id);if(!n)return;
  const map=await K.portal.items('notice');const it=map?.get(String(id));
  if(!it){K.toast('El portal todavía no tiene activos los comunicados.');return}
  const r=await K.push('notice',{itemId:it.id,remind:true});
  K.toast(r?.sent?`Recordatorio enviado a ${r.sent} celular${r.sent===1?'':'es'}`:r?.error?`No se pudo enviar: ${r.error}`:'Nadie más tiene el aviso al celular activo');
}
/* Lecturas del portal → readBy. */
async function syncAcks(force){
  if(!force&&Date.now()-S.synced<20000)return;S.synced=Date.now();
  const map=await K.portal.items('notice');if(!map){if(K.portal.status==='missing')render();return}
  let changed=0;
  K.list('notices').forEach(n=>{const it=map.get(String(n.id));(it?.acks||[]).forEach(a=>{n.readBy=n.readBy||{};if(!n.readBy[a.employee_id]){n.readBy[a.employee_id]=a.acked_at;changed++}})});
  if(changed)K.save();
  render();
}
K.view('comunicados',{
  render,
  open(){syncAcks()},
  click(t){
    if(t.hasAttribute('data-nt-publish'))return publish();
    if(t.dataset.ntRemind)return remind(t.dataset.ntRemind);
    if(t.dataset.ntArchive){const n=K.list('notices').find(x=>x.id===t.dataset.ntArchive);if(n){n.archived=!n.archived;K.save();K.portal.save({kind:'notice',ref:n.id,area:n.to==='todas'?null:n.to.toUpperCase(),title:n.title,body:n.body,ack_required:n.ack,active:!n.archived});render()}return}
    if(t.hasAttribute('data-nt-all')){S.all=!S.all;render()}
  },
  input(t){const m=/^nt\.(title|body)$/.exec(t.dataset.k||'');if(m)S.draft[m[1]]=t.value},
  change(t){const m=/^nt\.(to|ack|push)$/.exec(t.dataset.k||'');if(m){S.draft[m[1]]=t.type==='checkbox'?t.checked:t.value;if(m[1]==='to')K.keep(render)}}
});
window.NoticesUI={render,syncAcks};
})();
