(function(){
'use strict';

/* Fiscalizaciones y auditorías (solo administrador).
   Cada visita (SEC, auditoría del distribuidor, Dirección del Trabajo, cliente incógnito, SEREMI…) queda
   con su fecha, resultado, multa o nota, el acta (PDF o foto) y sus observaciones: qué hay que corregir,
   quién y para cuándo. Al corregir, se marca con una foto o nota. Lo vencido y lo que vence pronto aparece
   en la Bandeja ADMIN y en La semana.
   Se guarda en state.inspections; el acta y las fotos van al bucket de evidencia en
   <empresa>/maintenance/INSPECCIONES/<año>/ (mismo permiso que Mantenciones, migración 20261219120000).
   Cálculos en inspections-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const C=()=>window.InspectionsCalc;
const appState=()=>window.ShiftControlState?.get?.()||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const pad=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
const dmy=iso=>String(iso||'').slice(0,10).split('-').reverse().join('-');
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const who=()=>{try{return (typeof window.authenticatedDisplayName==='function'&&window.authenticatedDisplayName())||window.AuthContext?.get?.()?.displayName||'Administración'}catch(_e){return 'Administración'}};
const newId=()=>crypto.randomUUID?crypto.randomUUID():`insp-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  plus:'<path d="M12 5v14M5 12h14"/>',doc:'<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>',
  ok:'<path d="m5 12 5 5 9-10"/>',shield:'<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',x:'<path d="M6 6l12 12M18 6 6 18"/>'
};

const S={layer:null,busy:false,error:'',form:null,all:false};
const list=()=>{const s=appState();if(!s)return [];if(!Array.isArray(s.inspections))s.inspections=[];return s.inspections};
const save=()=>{window.ShiftControlState?.save?.();window.snapshot?.()};

/* ------------------------------------------------------------ pantalla */
const kpi=(label,value,note,tone='')=>`<div class="sx-kpi ${tone}"><small>${esc(label)}</small><b>${value}</b><span>${note}</span></div>`;
const chipOf=st=>st.key==='overdue'?'bad':st.key==='soon'?'warn':st.key==='done'?'ok':'';
function itemsHtml(sum){
  if(!sum.items.length)return `<div class="sx-card"><div class="sx-ph"><div><h3>Lo que hay que corregir</h3></div></div><div class="sx-empty" style="padding:16px 8px"><span class="sx-ico ok">${svg(ICON.ok)}</span><b>Nada pendiente</b>Todas las observaciones están corregidas.</div></div>`;
  const rows=sum.items.map(({visit,obs,st})=>`<div class="in-ob ${st.key}"><button type="button" class="in-chk" data-in-fix="${esc(visit.id)}|${esc(obs.id)}" aria-label="Marcar corregida: ${esc(obs.text)}"></button>
    <div><b>${esc(obs.text)}</b><small>${esc([`${visit.entity} · ${dmy(visit.date)}`,obs.owner?`Responsable: ${obs.owner}`:''].filter(Boolean).join(' · '))}</small></div>
    <span class="sx-chip ${chipOf(st)}">${esc(C().dueText(st))}</span></div>`).join('');
  return `<div class="sx-card"><div class="sx-ph"><div><h3>Lo que hay que corregir</h3><p class="sx-sub">De todas las visitas, lo más urgente primero. Marca cada una al corregirla (con foto si quieres).</p></div></div><div class="in-obs">${rows}</div></div>`;
}
function visitsHtml(sum){
  if(!sum.visits.length)return '';
  const shown=S.all?sum.visits:sum.visits.slice(0,8);
  const rows=shown.map(v=>{
    const open=C().visitOpen(v),total=(v.observations||[]).length;
    const chips=[v.result==='multa'?`<span class="sx-chip bad">Multa${v.fine?` ${money(v.fine)}`:''}</span>`:'',
      v.result==='ok'?'<span class="sx-chip ok">Sin observaciones</span>':open?`<span class="sx-chip warn">${open} abierta${open===1?'':'s'}</span>`:total?'<span class="sx-chip ok">Todo corregido</span>':'',
      v.score!==null&&v.score!==undefined&&v.score!==''?`<span class="sx-chip">Nota ${esc(String(v.score).replace('.',','))}</span>`:''].join('');
    return `<div class="in-v"><span class="in-vi">${svg(ICON.shield)}</span><div><b>${esc(v.entity)}</b><small>${esc([dmy(v.date),v.inspector,v.summary].filter(Boolean).join(' · '))}</small><div class="in-ch">${chips}</div></div>
      <div class="in-va">${v.file?.path?`<button type="button" class="btn" data-in-file="${esc(v.id)}">${svg(ICON.doc)}Ver acta</button>`:''}<button type="button" class="btn" data-in-edit="${esc(v.id)}">Editar</button></div></div>`;
  }).join('');
  return `<div class="sx-card"><div class="sx-ph"><div><h3>Visitas</h3><p class="sx-sub">Cada fiscalización o auditoría con su resultado y su acta.</p></div></div><div class="in-vs">${rows}</div>
    ${sum.visits.length>8?`<button type="button" class="btn in-more" data-in-all>${S.all?'Ver menos':`Ver las ${sum.visits.length}`}</button>`:''}</div>`;
}
function render(){
  const root=$('inspectionsRoot');
  if(!root||!$('inspections')?.classList.contains('active'))return;
  if(!isAdmin()||!C()){root.innerHTML='<div class="sx"><div class="sx-card"><div class="sx-empty">Solo administración.</div></div></div>';return}
  const t=today(),sum=C().summary(list(),t);
  const head=`<div class="sx-head"><div><h1>Fiscalizaciones y auditorías</h1><p>Quién vino, qué observó y qué falta corregir, con su plazo. Para llegar a la próxima visita con todo resuelto.</p></div>
    <div class="sx-acts"><button type="button" class="btn primary" data-in-new>${svg(ICON.plus)}Registrar visita</button></div></div>`;
  if(!sum.visits.length){
    root.innerHTML=`<div class="sx in">${head}<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.shield)}</span><b>Todavía no hay visitas registradas</b>Cuando venga la SEC, la auditoría del distribuidor, la Dirección del Trabajo o un cliente incógnito, regístrala con sus observaciones: la app te recuerda los plazos.</div></div></div>`;
    return;
  }
  const ls=sum.lastScore;
  const kp=[
    kpi('Observaciones abiertas',String(sum.open),sum.overdue?`${sum.overdue} vencida${sum.overdue===1?'':'s'}`:'ninguna vencida',sum.overdue?'bad':sum.open?'warn':'ok'),
    kpi('Vencen pronto',String(sum.soon),`en ${C().SOON_DAYS} días o menos`,sum.soon?'warn':''),
    kpi('Visitas este año',String(sum.year),sum.fines?`multas ${money(sum.fines)}`:'sin multas'),
    kpi('Auditoría del distribuidor',ls?String(ls.score).replace('.',','):'—',ls?`${dmy(ls.date)}${ls.prev!==null?` · antes ${String(ls.prev).replace('.',',')}`:''}`:'sin nota registrada',ls&&ls.prev!==null?(ls.score>=ls.prev?'ok':'warn'):'')
  ].join('');
  root.innerHTML=`<div class="sx in">${head}<div class="sx-kpis">${kp}</div>${itemsHtml(sum)}${visitsHtml(sum)}</div>`;
}

/* ------------------------------------------------------------ formularios */
function visitForm(){
  const f=S.form;
  const opt=(arr,cur)=>arr.map(([v,l])=>`<option value="${esc(v)}"${v===cur?' selected':''}>${esc(l)}</option>`).join('');
  const obs=f.observations.map((o,i)=>`<div class="in-fo"><input data-in-o="text" data-i="${i}" maxlength="240" value="${esc(o.text)}" placeholder="Qué hay que corregir" aria-label="Observación ${i+1}">
    <input data-in-o="owner" data-i="${i}" maxlength="80" value="${esc(o.owner)}" placeholder="Responsable" aria-label="Responsable ${i+1}">
    <input type="date" data-in-o="due" data-i="${i}" value="${esc(o.due)}" aria-label="Plazo ${i+1}">
    <button type="button" class="btn in-x" data-in-orm="${i}" aria-label="Quitar observación ${i+1}">${svg(ICON.x)}</button>${o.done?'<span class="sx-chip ok">Corregida</span>':''}</div>`).join('');
  return `<div class="sx-mod wide" role="dialog" aria-modal="true" aria-label="${f.id?'Editar visita':'Registrar visita'}"><h3>${f.id?'Editar visita':'Registrar visita'}</h3><p>Anota lo que dejó el fiscalizador o el auditor. Cada observación queda con responsable y plazo.</p>
    <div class="sx-grid2"><label class="sx-f">Quién vino<select data-in-f="entity">${opt(C().ENTITIES.map(e=>[e,e]),f.entity)}</select></label><label class="sx-f">Fecha<input type="date" data-in-f="date" value="${esc(f.date)}"></label></div>
    <div class="sx-grid3"><label class="sx-f">Resultado<select data-in-f="result">${opt(Object.entries(C().RESULTS),f.result)}</select></label>
      <label class="sx-f">Multa${f.result==='multa'?'':' (si hubo)'}<input data-in-f="fine" inputmode="numeric" value="${f.fine?esc(f.fine):''}" placeholder="$"${f.result==='multa'?'':' disabled'}></label>
      <label class="sx-f">Nota o puntaje<input data-in-f="score" inputmode="decimal" value="${esc(f.score??'')}" placeholder="Ej.: 88"></label></div>
    <div class="sx-grid2"><label class="sx-f">Fiscalizador o auditor<input data-in-f="inspector" maxlength="80" value="${esc(f.inspector)}" placeholder="Opcional"></label>
      <label class="sx-f">${f.file?.path?`Reemplazar acta (actual: ${esc(f.file.name||'archivo')})`:'Acta (PDF o foto)'}<input type="file" id="inFile" accept="application/pdf,image/*"></label></div>
    <label class="sx-f">Resumen<textarea data-in-f="summary" maxlength="600" placeholder="Ej.: revisión de extintores, baños y señalética">${esc(f.summary)}</textarea></label>
    <div class="in-fh"><b>Observaciones</b><button type="button" class="btn" data-in-oadd>${svg(ICON.plus)}Agregar</button></div>
    <div class="in-fos">${obs||'<p class="rd-note">Sin observaciones.</p>'}</div>
    <div class="sx-err">${esc(S.error)}</div>
    <div class="sx-mod-acts">${f.id?`<button type="button" class="btn rq-no" data-in-del style="margin-right:auto">Eliminar</button>`:''}<button type="button" class="btn" data-in-close>Cancelar</button><button type="button" class="btn primary" data-in-save${S.busy?' disabled':''}>${S.busy?'Guardando…':'Guardar'}</button></div></div>`;
}
function fixForm(){
  const {visit,obs}=S.layer;
  return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Marcar corregida"><h3>Marcar corregida</h3><p><b>${esc(obs.text)}</b><br>${esc(visit.entity)} · ${esc(dmy(visit.date))}</p>
    <label class="sx-f">Foto o respaldo (opcional)<input type="file" id="inFixFile" accept="image/*,application/pdf"></label>
    <label class="sx-f">Nota (opcional)<input id="inFixNote" maxlength="200" placeholder="Ej.: se cambió el extintor el 18-12"></label>
    <div class="sx-err">${esc(S.error)}</div>
    <div class="sx-mod-acts"><button type="button" class="btn" data-in-close>Cancelar</button><button type="button" class="btn sx-approve" data-in-fix-ok${S.busy?' disabled':''}>${S.busy?'Guardando…':'Corregida'}</button></div></div>`;
}
function renderLayer(){
  let ov=document.querySelector('.in-ov');
  if(!S.layer){ov?.remove();return}
  if(!ov){ov=document.createElement('div');ov.className='sx-ov in-ov';document.body.appendChild(ov)}
  ov.innerHTML=S.layer.kind==='fix'?fixForm():visitForm();
}
function openVisit(id){
  const v=id?list().find(x=>x.id===id):null;
  S.form=v?JSON.parse(JSON.stringify({...v,fine:v.fine||'',score:v.score??''})):{entity:'SEC',date:today(),result:'obs',fine:'',score:'',inspector:'',summary:'',file:null,observations:[{text:'',owner:'',due:''}]};
  S.layer={kind:'visit'};S.error='';S.busy=false;renderLayer();
}
function closeLayer(){if(S.busy)return;S.layer=null;S.form=null;S.error='';renderLayer()}
function layerError(text){S.error=text;S.busy=false;renderLayer()}
async function upload(file){
  if(!file)return null;
  if(typeof window.uploadEvidenceFile!=='function')throw new Error('No se pueden subir archivos en este momento.');
  try{
    const out=await window.uploadEvidenceFile(file,`maintenance/INSPECCIONES/${today().slice(0,4)}`);
    return out&&typeof out==='object'?out:{path:out,name:file.name};
  }catch(error){
    const raw=String(error?.message||error||'');
    if(/row-level security|policy|permission|403|Unauthorized/i.test(raw))throw new Error('El servidor no permite subir el archivo. Guarda sin archivo y súbelo después.');
    throw new Error(`No se pudo subir el archivo: ${raw||'error desconocido'}`);
  }
}
async function saveVisit(){
  if(!isAdmin()||S.busy||!S.form)return;
  const id=S.form.id||newId();
  const r=C().clean(S.form,{id,now:new Date().toISOString(),by:who()});
  if(r.error)return layerError(r.error);
  const file=$('inFile')?.files?.[0]||null;
  S.busy=true;renderLayer();
  let uploaded=null;
  try{uploaded=await upload(file)}catch(error){return layerError(error.message)}
  if(uploaded)r.visit.file=uploaded;
  const all=list(),i=all.findIndex(x=>x.id===id);
  if(i>=0)all[i]=r.visit;else all.unshift(r.visit);
  window.log?.(`${i>=0?'Editó':'Registró'} la visita ${r.visit.entity} del ${dmy(r.visit.date)}`);
  save();
  S.busy=false;S.layer=null;S.form=null;renderLayer();render();
  notify(i>=0?'Visita guardada':'Visita registrada');
}
function removeVisit(){
  const id=S.form?.id;if(!id)return;
  if(!confirm('¿Eliminar esta visita y sus observaciones?'))return;
  const s=appState();s.inspections=list().filter(x=>x.id!==id);
  window.log?.('Eliminó una visita de fiscalización');
  save();S.layer=null;S.form=null;renderLayer();render();
}
async function saveFix(){
  const L=S.layer;if(!L||S.busy)return;
  const file=$('inFixFile')?.files?.[0]||null,note=String($('inFixNote')?.value||'').trim().slice(0,200);
  S.busy=true;renderLayer();
  let fix=null;
  try{fix=await upload(file)}catch(error){return layerError(error.message)}
  const v=list().find(x=>x.id===L.visit.id),o=v?.observations?.find(x=>x.id===L.obs.id);
  if(o)Object.assign(o,{done:true,doneAt:new Date().toISOString(),doneBy:who(),note,fix:fix||null});
  window.log?.(`Marcó corregida una observación de ${L.visit.entity}`);
  save();
  S.busy=false;S.layer=null;renderLayer();render();notify('Marcada como corregida');
}

/* ------------------------------------------------------------ eventos */
document.addEventListener('click',event=>{
  const t=event.target.closest('#inspections button,.in-ov button');
  if(!t){if(event.target.classList?.contains('in-ov'))closeLayer();return}
  const d=t.dataset;
  if(d.inNew!==undefined){openVisit(null);return}
  if(d.inEdit){openVisit(d.inEdit);return}
  if(d.inAll!==undefined){S.all=!S.all;render();return}
  if(d.inFile){const v=list().find(x=>x.id===d.inFile);if(v?.file?.path&&typeof window.openEvidenceFile==='function')window.openEvidenceFile(v.file.path);return}
  if(d.inFix){const [vid,oid]=d.inFix.split('|');const v=list().find(x=>x.id===vid),o=v?.observations?.find(x=>x.id===oid);if(v&&o){S.layer={kind:'fix',visit:v,obs:o};S.error='';S.busy=false;renderLayer()}return}
  if(d.inClose!==undefined){closeLayer();return}
  if(d.inSave!==undefined){saveVisit();return}
  if(d.inDel!==undefined){removeVisit();return}
  if(d.inFixOk!==undefined){saveFix();return}
  if(d.inOadd!==undefined&&S.form){S.form.observations.push({text:'',owner:'',due:''});renderLayer();document.querySelector(`.in-ov [data-in-o="text"][data-i="${S.form.observations.length-1}"]`)?.focus();return}
  if(d.inOrm!==undefined&&S.form){S.form.observations.splice(Number(d.inOrm),1);renderLayer();return}
});
const onField=event=>{
  const t=event.target;if(!S.form||!t.closest?.('.in-ov'))return;
  if(t.dataset.inF){S.form[t.dataset.inF]=t.value;if(t.dataset.inF==='result'&&event.type==='change')renderLayer();return}
  if(t.dataset.inO){const o=S.form.observations[Number(t.dataset.i)];if(o)o[t.dataset.inO]=t.value}
};
document.addEventListener('input',onField);
document.addEventListener('change',onField);
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.layer&&!S.busy)closeLayer()});

// Observaciones vencidas o que vencen pronto, en la Bandeja ADMIN.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({jsArg})=>{
  if(!isAdmin()||!C())return [];
  return C().openItems(list(),today()).filter(x=>x.st.key==='overdue'||(x.st.key==='soon'&&x.st.days<=3)).slice(0,6).map(({visit,obs,st})=>({
    cat:'ops',rank:st.key==='overdue'?1:2,tone:st.key==='overdue'?'red':'yellow',icon:'clipboard',
    title:`Observación ${st.key==='overdue'?'vencida':'por vencer'} · ${visit.entity}`,
    detail:[obs.text,obs.owner?`Responsable: ${obs.owner}`:''].filter(Boolean).join(' · '),
    tag:C().dueText(st).replace(/^Venció /,'').replace(/^Vence /,''),
    actions:[{label:'Ver',js:`showView(${jsArg('inspections')})`,primary:true}]}));
});

function init(){
  const section=$('inspections');
  if(!section||section.dataset.inReady)return;
  section.dataset.inReady='1';
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was)render();if(!active&&was&&S.layer&&!S.busy)closeLayer();was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__in){
    const wrapped=function(){const out=previous.apply(this,arguments);try{if(section.classList.contains('active')&&!S.layer)render()}catch(_e){}return out};
    wrapped.__in=true;window.renderAll=wrapped;
  }
}
window.InspectionsUI={init,render,state:S,open:openVisit};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
