(function(){
'use strict';

/* Recepción del camión con sellos (solo administrador): al llegar el camión se anota la patente, la guía, los sellos
   de cada compartimento contra los de la guía y la varilla antes y después de cada estanque. Si algo no cuadra, el
   reclamo al distribuidor se arma con todo esto (state.fuelClaims, el mismo de Estanques › Descargas, folio REC-año-n).
   Guarda en state.truckReceptions; las fotos van al bucket de evidencia (<empresa>/maintenance/RECEPCIONES/<año>/).
   Cálculos en reception-calc.js. */

const K=window.OpsKit;
const C=()=>window.ReceptionCalc;
const S={id:'',claim:null};
const tol=()=>window.TankModule?.tolerance?.()||0.5;
const tanks=()=>{const t=K.appState()?.settings?.fuelTanks;return Array.isArray(t)&&t.length?t:[{id:'g93',name:'Gasolina 93'},{id:'g97',name:'Gasolina 97'},{id:'die',name:'Diésel'}]};
const list=()=>K.list('truckReceptions');
const sorted=()=>list().filter(Boolean).slice().sort((a,b)=>`${b.date} ${b.arrival||''}`.localeCompare(`${a.date} ${a.arrival||''}`));
const current=()=>list().find(r=>r.id===S.id)||sorted()[0]||null;
const L=v=>`${K.num(v)} L`;
const nowHm=()=>{const d=new Date();return `${K.pad(d.getHours())}:${K.pad(d.getMinutes())}`};

function create(){
  const ts=tanks();
  const r={id:K.newId('rc'),date:K.today(),arrival:nowHm(),departure:'',plate:'',guide:'',driver:'',receivedBy:'',note:'',photos:[],
    seals:ts.map((t,i)=>({n:i+1,product:t.name||t.product||`Estanque ${i+1}`,guide:'',truck:''})),
    dips:ts.map(t=>({tankId:t.id,product:t.name||t.product||'Estanque',before:'',after:'',guide:''})),createdAt:new Date().toISOString(),by:K.who()};
  list().push(r);S.id=r.id;K.save();render();
  setTimeout(()=>document.querySelector('[data-k="plate"]')?.focus(),0);
}
const field=(k,v,attrs='')=>`<input data-k="${K.esc(k)}" value="${K.esc(v??'')}" ${attrs}>`;
function stepsHtml(sm){
  return `<div class="op-steps">${sm.steps.map((s,i)=>`<div class="op-step ${s.bad?'bad':s.done?'ok':''}"><i>${s.bad?'!':s.done?K.svg(K.ICON.ok):i+1}</i><div><b>${K.esc(s.label)}</b><small>${K.esc(s.text||'—')}</small></div></div>`).join('')}</div>`;
}
function sealsHtml(sm){
  const rows=sm.seals.map((s,i)=>`<tr><td>${K.esc(`${s.n} · ${s.product}`)}</td><td>${field(`seal.${i}.guide`,s.guide,'inputmode="numeric" maxlength="20" aria-label="Sello en la guía"')}</td>
    <td>${field(`seal.${i}.truck`,s.truck,'inputmode="numeric" maxlength="20" aria-label="Sello en el camión"')}</td>
    <td>${s.status==='ok'?K.chip('Coincide','ok'):s.status==='bad'?K.chip('Distinto','bad'):'<span class="op-dim">—</span>'}</td></tr>`).join('');
  return `<div class="sx-card"><div class="sx-ph"><div><h3>Sellos del camión</h3></div></div><div class="op-tw"><table class="op-t"><thead><tr><th>Compartimento</th><th>En la guía</th><th>En el camión</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="op-note">Se anota el número que trae el camión (o se toma una foto del sello). Si no coincide con la guía, se pide al chofer que lo anote en la guía antes de descargar.</p></div>`;
}
function dipsHtml(sm){
  const rows=sm.dips.map((d,i)=>`<tr><td>${K.esc(d.product)}</td><td>${field(`dip.${i}.before`,d.before,'inputmode="numeric" aria-label="Litros antes"')}</td><td>${field(`dip.${i}.after`,d.after,'inputmode="numeric" aria-label="Litros después"')}</td>
    <td class="op-n">${d.received===null?'—':L(d.received)}</td><td>${field(`dip.${i}.guide`,d.guide,'inputmode="numeric" aria-label="Litros de la guía"')}</td>
    <td class="op-n ${d.status==='bad'?'op-bad':d.status==='warn'?'op-warnc':''}">${d.diff===null?'—':`${d.diff>0?'+':d.diff<0?'−':''}${K.num(Math.abs(d.diff))} L · ${K.num(Math.abs(d.pct),1)} %`}</td></tr>`).join('');
  return `<div class="sx-card"><div class="sx-ph"><div><h3>Varilla antes y después</h3><p class="sx-sub">En litros, según la tabla de aforo. Tolerancia ${K.num(tol(),1)} % (Configuración de Estanques).</p></div></div>
    <div class="op-tw"><table class="op-t"><thead><tr><th>Estanque</th><th>Antes</th><th>Después</th><th>Recibido</th><th>Guía</th><th>Diferencia</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function alertHtml(r,sm){
  if(!sm.claim)return sm.steps[3].done&&sm.steps[2].done?`<div class="op-alert ok">${K.svg(K.ICON.ok)}<div><b>Todo cuadra</b><small>Sellos iguales a la guía y diferencias dentro de la tolerancia.</small></div></div>`:'';
  const claim=(K.appState()?.fuelClaims||[]).find(c=>c.id===r.claimId);
  const main=sm.alerts[0];
  return `<div class="op-alert bad">${K.svg(K.ICON.alert)}<div><b>${K.esc(main?main.text:'Algo no cuadra')}</b><small>${main?.both?'Las dos cosas en el mismo compartimento. ':''}Conviene reclamar hoy con las fotos.</small></div>
    <button type="button" class="btn ${claim?'':'primary'}" data-rc-claim>${K.svg(K.ICON.send)}${claim?`Ver reclamo ${K.esc(claim.folio)}${claim.sentAt?' · enviado':''}`:'Crear reclamo al distribuidor'}</button></div>`;
}
function sideHtml(r){
  const photos=(r.photos||[]).map((p,i)=>`<button type="button" class="op-file" data-rc-photo="${i}">${K.svg(K.ICON.cam)}${K.esc(p.name||`Foto ${i+1}`)}</button>`).join('');
  const hist=sorted().filter(x=>x.id!==r.id).slice(0,5).map(x=>`<button type="button" class="op-hist" data-rc-open="${K.esc(x.id)}"><b>${K.esc(K.wdm(x.date))}</b><small>${K.esc(C().line(x,tol()))}</small></button>`).join('');
  return `<div class="sx-card"><h3>Quién recibió</h3>
      <label class="sx-f">Recibió<select data-k="receivedBy">${K.empOptions(r.receivedBy,{blank:'Elige…',area:'Isla'})}</select></label>
      <label class="sx-f">Chofer<input data-k="driver" maxlength="80" value="${K.esc(r.driver)}" placeholder="Nombre del chofer"></label>
      <label class="sx-f">Nota<input data-k="note" maxlength="200" value="${K.esc(r.note)}" placeholder="Ej.: anotó el sello en la guía"></label>
      <div class="op-files">${photos}<label class="btn op-up">${K.svg(K.ICON.cam)}Agregar fotos<input type="file" id="rcPhotos" accept="image/*,application/pdf" multiple hidden></label></div>
      <button type="button" class="btn rq-no op-del" data-rc-del>Eliminar esta recepción</button></div>
    ${hist?`<div class="sx-card"><h3>Últimas recepciones</h3><div class="op-hists">${hist}</div></div>`:''}`;
}
function render(){
  const root=K.$('recepcionRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const r=current();
  const pick=sorted().length>1?`<select class="op-sel" data-rc-pick aria-label="Recepción">${sorted().slice(0,30).map(x=>`<option value="${K.esc(x.id)}"${x.id===r?.id?' selected':''}>${K.esc(`${x.date===K.today()?'Hoy':K.wdm(x.date)} · guía ${x.guide||'—'}`)}</option>`).join('')}</select>`:'';
  const head=`<div class="sx-head"><div><h1>Recepción del camión</h1><p>Al llegar el camión: patente, sellos contra la guía y la varilla antes y después. Si algo no cuadra, el reclamo al distribuidor se arma con todo esto.</p></div>
    <div class="sx-acts">${pick}<button type="button" class="btn primary" data-rc-new>${K.svg(K.ICON.plus)}Nueva recepción</button></div></div>`;
  if(!r){root.innerHTML=`<div class="sx op">${head}<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${K.svg(K.ICON.truck)}</span><b>Todavía no hay recepciones</b>Cuando llegue el camión, toca «Nueva recepción» y anota los sellos y la varilla antes de descargar.</div></div></div>`;return}
  S.id=r.id;
  const sm=C().summary(r,tol());
  const top=`<div class="sx-card op-rc-top"><div class="sx-grid3">
      <label class="sx-f">Fecha<input type="date" data-k="date" value="${K.esc(r.date)}"></label>
      <label class="sx-f">Llegada<input type="time" data-k="arrival" value="${K.esc(r.arrival)}"></label>
      <label class="sx-f">Patente<input data-k="plate" maxlength="10" value="${K.esc(r.plate)}" placeholder="AA-BB-12"></label>
      <label class="sx-f">Guía N°<input data-k="guide" inputmode="numeric" maxlength="20" value="${K.esc(r.guide)}"></label>
      <label class="sx-f">Salida<input type="time" data-k="departure" value="${K.esc(r.departure)}"></label></div>${stepsHtml(sm)}</div>`;
  root.innerHTML=`<div class="sx op">${head}${top}<div class="op-two"><div>${sealsHtml(sm)}${dipsHtml(sm)}${alertHtml(r,sm)}</div><div>${sideHtml(r)}</div></div></div>`;
}
function setField(k,v){
  const r=current();if(!r)return;
  const m=/^(seal|dip)\.(\d+)\.(\w+)$/.exec(k);
  if(m){const arr=m[1]==='seal'?r.seals:r.dips;const row=arr?.[Number(m[2])];if(!row)return;row[m[3]]=m[1]==='dip'?(Number.isFinite(K.parseNum(v))?K.parseNum(v):''):String(v).trim()}
  else if(['date','arrival','departure','plate','guide','driver','receivedBy','note'].includes(k))r[k]=k==='plate'?String(v).toUpperCase().trim():String(v).trim();
  else return;
  r.updatedAt=new Date().toISOString();
  K.save();K.keep(render);
}
function claimModal(){
  const r=current();if(!r)return;
  const st=K.appState(),sm=C().summary(r,tol());
  if(!Array.isArray(st.fuelClaims))st.fuelClaims=[];
  let c=st.fuelClaims.find(x=>x.id===r.claimId)||(r.guide?st.fuelClaims.find(x=>String(x.guide)===String(r.guide)):null);
  if(!c){
    const now=new Date().toISOString();
    c={id:r.guide?`rec-${r.guide}`:K.newId('rec'),guide:r.guide||'',folio:C().nextFolio(st.fuelClaims,now.slice(0,4)),createdAt:now,createdBy:K.who(),
      diff:Math.round(sm.diffL),pct:sm.pct===null?null:Math.round(sm.pct*100)/100,products:sm.alerts.map(a=>a.product),source:'recepcion',receptionId:r.id};
    st.fuelClaims.push(c);window.log?.(`Reclamo ${c.folio} armado desde Recepción del camión (guía ${r.guide||'—'})`);
  }
  r.claimId=c.id;K.save();
  const station=window.AuthContext?.get?.()?.companyName||st.settings?.stationName||'';
  S.claim=C().claimText(r,sm,station);
  K.modal(`<h3>Reclamo ${K.esc(c.folio)}</h3><p>Guía ${K.esc(r.guide||'—')} · ${K.esc(K.dmy(r.date))}. Copia el texto en el correo al distribuidor y adjunta las fotos.</p>
    <textarea class="op-claim" readonly>${K.esc(S.claim)}</textarea>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cerrar</button><button type="button" class="btn" data-rc-copy>${K.svg(K.ICON.copy)}Copiar texto</button>${c.sentAt?K.chip(`Enviado ${K.dm(c.sentAt)}`,'ok'):`<button type="button" class="btn primary" data-rc-sent>${K.svg(K.ICON.ok)}Marcar como enviado</button>`}</div>`,{wide:true,label:'Reclamo al distribuidor'});
  render();
}
async function addPhotos(input){
  const r=current();if(!r||!input.files?.length)return;
  try{
    for(const f of [...input.files].slice(0,6)){const up=await K.upload(f,'RECEPCIONES');if(up)(r.photos=r.photos||[]).push(up)}
    K.save();render();K.toast('Fotos guardadas');
  }catch(error){K.toast(error.message||'No se pudo subir la foto.')}
}
K.view('recepcion',{
  render,
  click(t){
    if(t.hasAttribute('data-rc-new')){create();return}
    if(t.dataset.rcOpen){S.id=t.dataset.rcOpen;render();return}
    if(t.hasAttribute('data-rc-claim')){claimModal();return}
    if(t.dataset.rcPhoto!==undefined){const p=current()?.photos?.[Number(t.dataset.rcPhoto)];if(p)K.openFile(p.path);return}
    if(t.hasAttribute('data-rc-del')){const r=current();if(r&&confirm('¿Eliminar esta recepción?')){const st=K.appState();st.truckReceptions=list().filter(x=>x.id!==r.id);S.id='';K.save();render()}return}
  },
  change(t){
    if(t.matches('[data-rc-pick]')){S.id=t.value;render();return}
    if(t.id==='rcPhotos'){addPhotos(t);return}
    if(t.dataset.k)setField(t.dataset.k,t.value);
  },
  modalClick(t){
    if(t.hasAttribute('data-rc-copy')){navigator.clipboard?.writeText(S.claim||'').then(()=>K.toast('Texto copiado'),()=>K.toast('No se pudo copiar'));return}
    if(t.hasAttribute('data-rc-sent')){const c=(K.appState()?.fuelClaims||[]).find(x=>x.id===current()?.claimId);if(c){c.sentAt=new Date().toISOString();c.sentBy=K.who();K.save();window.log?.(`Reclamo ${c.folio} marcado como enviado`)}K.closeModal();render();K.toast('Reclamo marcado como enviado');return}
  }
});
window.ReceptionUI={render,state:S};
})();
