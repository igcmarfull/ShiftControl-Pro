(function(){
'use strict';

/* Inducción y capacitaciones (solo administrador): cada persona nueva tiene su plan para el primer día, la primera
   semana y el primer mes, con quién la acompaña (sale de una plantilla por cargo que se puede editar). La matriz del
   equipo muestra qué capacitación está vigente, por vencer o vencida; cada una guarda fecha, quién la dictó y el
   certificado. Lo que vence sale en Vencimientos, en La semana y en la ficha 360.
   La trabajadora ve su inducción en el portal y firma al terminar (portal_items «induction», migración 20270102120000).
   Guarda en state.inductions, inductionTemplates, trainingCourses y trainingRecords; certificados en
   <empresa>/maintenance/CAPACITACIONES/<año>/. Cálculos en training-calc.js. */

const K=window.OpsKit;
const C=()=>window.TrainingCalc;
const S={form:null,error:'',busy:false,synced:0,pub:null};
const ROLE={tienda:'Tienda',isla:'Isla'};

function inductionHtml(ind){
  const t=K.today(),p=C().progress(ind,t),e=K.empById(ind.employeeId);
  const phases=p.phases.map(f=>`<div class="op-phase"><div class="op-phase-h"><b>${K.esc(f.label)}</b>${f.total&&f.done===f.total?K.chip('Listo','ok'):`<span>${f.done} de ${f.total}</span>`}</div>
    ${f.tasks.map(x=>`<button type="button" class="op-task${x.done?' on':''}" data-tr-task="${K.esc(`${ind.id}|${x.id}`)}" aria-pressed="${x.done}"><i>${K.svg(K.ICON.ok)}</i><span>${K.esc(x.text)}${x.sign&&ind.signedAt?`<small>firmó en el portal ${K.esc(K.dm(ind.signedAt))}</small>`:x.done&&x.doneAt?`<small>${K.esc(K.wdm(x.doneAt))}</small>`:''}</span></button>`).join('')}</div>`).join('');
  return `<div class="sx-card op-ind"><div class="sx-ph"><div><h3>Inducción de ${K.esc(e?.name||'—')}</h3><p class="sx-sub">${K.esc([`${ROLE[ind.role]||''}`,`entró el ${K.wdm(ind.start)}`,ind.buddyId?`la acompaña ${K.nameOf(ind.buddyId)}`:''].filter(Boolean).join(' · '))}</p></div>
    <div class="op-ind-n"><b>${p.done} de ${p.total}</b><div class="op-bar-t"><i style="width:${p.total?Math.round(p.done/p.total*100):0}%"></i></div></div></div>
    <div class="op-phases">${phases}</div>
    <div class="op-ind-f"><p class="op-note">${ind.signedAt?`Firmó el término de la inducción el ${K.esc(K.dmy(String(ind.signedAt).slice(0,10)))}.`:p.ready?'Todo listo: en el portal le aparece «Firmo el término de la inducción».':'La trabajadora ve su lista en el portal y firma al terminar.'}</p>
      <div class="op-acts"><button type="button" class="op-link" data-tr-edit-ind="${K.esc(ind.id)}">Editar</button><button type="button" class="btn" data-tr-close-ind="${K.esc(ind.id)}">${ind.signedAt||p.ready?'Cerrar inducción':'Terminar sin firma'}</button></div></div></div>`;
}
const CELL={ok:['vigente','ok'],soon:['vence','warn'],expired:['venció','bad'],missing:['pendiente',''],induction:['en inducción','info'],na:['no aplica','']};
function matrixHtml(m){
  const rows=m.rows.map(r=>`<tr><td><b>${K.esc(r.emp.name)}</b></td>${r.cells.map(c=>{
    const [label,tone]=CELL[c.status]||['—',''];
    const text=c.status==='soon'?`vence ${K.dm(c.expires).slice(3)}-${String(c.expires).slice(0,4)}`:c.status==='expired'?`venció ${String(c.expires).slice(5,7)}-${String(c.expires).slice(0,4)}`:label;
    return c.status==='na'?`<td><span class="op-dim">no aplica</span></td>`:`<td><button type="button" class="op-cell" data-tr-cell="${K.esc(`${r.emp.id}|${c.course.id}`)}" title="${K.esc(c.date?`Hecha ${K.dmy(c.date)}${c.record?.by?` · ${c.record.by}`:''}`:'Registrar capacitación')}">${K.chip(text,tone)}${c.record?.file?.path?K.svg(K.ICON.doc):''}</button></td>`;
  }).join('')}</tr>`).join('');
  return `<div class="op-tw"><table class="op-t op-grid"><thead><tr><th>Persona</th>${m.courses.map(c=>`<th>${K.esc(c.name)}<small>${c.months?`cada ${c.months} meses`:'no vence'}</small></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
function render(){
  const root=K.$('capacitacionesRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const st=K.appState()||{},t=K.today(),m=C().matrix(st,t);
  const open=(st.inductions||[]).filter(i=>i&&!i.closedAt);
  const kp=[
    K.kpi('En inducción',String(open.length),open.length?K.esc(open.map(i=>K.nameOf(i.employeeId)).join(' · ')):'nadie nueva',open.length?'':''),
    K.kpi('Capacitaciones vencidas',String(m.expired.length),m.expired.length?K.esc(m.expired.slice(0,2).map(c=>`${c.course.name} · ${m.rows.find(r=>r.cells.includes(c))?.emp.name||''}`).join('; ')):'ninguna',m.expired.length?'bad':'ok'),
    K.kpi(`Vencen en ${C().SOON} días`,String(m.soon.length),m.soon.length?K.esc([...new Set(m.soon.map(c=>c.course.name.toLowerCase()))].join(', ')):'nada por vencer',m.soon.length?'warn':''),
    K.kpi('Al día',`${m.upToDate} de ${m.total}`,'con todo vigente')
  ].join('');
  root.innerHTML=`<div class="sx op">
    <div class="sx-head"><div><h1>Inducción y capacitaciones</h1><p>Cada persona nueva tiene su plan para el primer día, la primera semana y el primer mes, con quién la acompaña. Las capacitaciones que vencen avisan antes. Todo queda en la ficha 360.</p></div>
      <div class="sx-acts"><button type="button" class="btn" data-tr-new-ind>${K.svg(K.ICON.user)}Nueva inducción</button><button type="button" class="btn primary" data-tr-new-rec>${K.svg(K.ICON.plus)}Registrar capacitación</button></div></div>
    <div class="sx-kpis">${kp}</div>
    ${open.map(inductionHtml).join('')}
    <div class="sx-card"><div class="sx-ph"><div><h3>Capacitaciones del equipo</h3><p class="sx-sub">Toca una celda para registrar la capacitación con fecha, quién la dictó y el certificado (PDF o foto).</p></div><div class="op-acts"><button type="button" class="op-link" data-tr-courses>Cursos</button><button type="button" class="op-link" data-tr-tpl="tienda">Plantilla tienda</button><button type="button" class="op-link" data-tr-tpl="isla">Plantilla isla</button></div></div>
      ${matrixHtml(m)}<p class="op-note">Las que vencen salen en La semana y en Vencimientos.</p>${K.portal.note()}</div></div>`;
}
/* ---------------------------------------------------------- portal */
const findInd=id=>K.list('inductions').find(i=>i.id===id);
function publishInd(ind){
  // Una espera por inducción: si se marcan tareas de dos personas seguidas, se publican las dos.
  S.pub=S.pub&&typeof S.pub==='object'?S.pub:{};
  clearTimeout(S.pub[ind.id]);
  S.pub[ind.id]=setTimeout(()=>{
    const p=C().progress(ind,K.today());
    K.portal.save({kind:'induction',ref:ind.id,employee_id:String(ind.employeeId),title:'Tu inducción',
      body:ind.buddyId?`Te acompaña ${K.nameOf(ind.buddyId)}.`:'',ack_required:true,active:!ind.closedAt,
      data:{start:ind.start,buddy:ind.buddyId?K.nameOf(ind.buddyId):'',ready:p.ready,tasks:(ind.tasks||[]).map(t=>({phase:t.phase,text:t.text,done:Boolean(t.done),sign:Boolean(t.sign)}))}});
  },600);
}
async function syncAcks(){
  if(Date.now()-S.synced<20000)return;S.synced=Date.now();
  const map=await K.portal.items('induction');if(!map){if(K.portal.status==='missing')render();return}
  let changed=0;
  K.list('inductions').forEach(ind=>{const a=map.get(String(ind.id))?.acks?.[0];if(a&&!ind.signedAt){ind.signedAt=a.acked_at;(ind.tasks||[]).filter(t=>t.sign).forEach(t=>{t.done=true;t.doneAt=a.acked_at});changed++}});
  if(changed){K.save();render()}
}
/* ---------------------------------------------------------- formularios */
function indForm(){
  const f=S.form;
  return `<h3>${f.id?'Editar inducción':'Nueva inducción'}</h3><p>${f.id?'':'El plan sale de la plantilla del cargo; después puedes editarlo.'}</p>
    <div class="sx-grid2"><label class="sx-f">Persona<select data-f="employeeId"${f.id?' disabled':''}>${K.empOptions(f.employeeId)}</select></label><label class="sx-f">Cargo<select data-f="role">${K.opt(Object.entries(ROLE),f.role)}</select></label></div>
    <div class="sx-grid2"><label class="sx-f">Entró el<input type="date" data-f="start" value="${K.esc(f.start)}"></label><label class="sx-f">La acompaña<select data-f="buddyId">${K.empOptions(f.buddyId,{blank:'—'})}</select></label></div>
    ${f.id?`<label class="sx-f">Tareas (una por línea; empieza con «D1:», «S1:» o «M1:»)<textarea data-f="tasksText" rows="8">${K.esc(f.tasksText)}</textarea></label>`:''}
    <div class="sx-err">${K.esc(S.error)}</div>
    <div class="sx-mod-acts">${f.id?'<button type="button" class="btn rq-no" data-tr-del-ind style="margin-right:auto">Eliminar</button>':''}<button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-tr-save-ind>Guardar</button></div>`;
}
const PFX={d1:'D1',w1:'S1',m1:'M1'};
const toText=tasks=>tasks.map(t=>`${PFX[t.phase]||'D1'}: ${t.text}${t.sign?' (firma)':''}`).join('\n');
const fromText=(text,old=[])=>String(text||'').split('\n').map(l=>l.trim()).filter(Boolean).map((l,i)=>{
  const m=/^(D1|S1|M1)\s*:\s*(.+)$/i.exec(l),phase=m?{D1:'d1',S1:'w1',M1:'m1'}[m[1].toUpperCase()]:'d1';
  let txt=(m?m[2]:l).trim();const sign=/\(firma\)$/i.test(txt);txt=txt.replace(/\s*\(firma\)$/i,'');
  const prev=old.find(o=>o.text===txt&&o.phase===phase);
  return {id:prev?.id||`t${Date.now().toString(36)}${i}`,phase,text:txt.slice(0,120),sign,done:Boolean(prev?.done),doneAt:prev?.doneAt||null};
});
function recForm(){
  const f=S.form,st=K.appState();
  return `<h3>Registrar capacitación</h3><p>Con la fecha se calcula cuándo vence.</p>
    <div class="sx-grid2"><label class="sx-f">Persona<select data-f="employeeId">${K.empOptions(f.employeeId)}</select></label><label class="sx-f">Capacitación<select data-f="courseId">${K.opt(C().courses(st).map(c=>[c.id,c.name]),f.courseId)}</select></label></div>
    <div class="sx-grid2"><label class="sx-f">Fecha<input type="date" data-f="date" value="${K.esc(f.date)}"></label><label class="sx-f">Quién la dictó<input data-f="by" maxlength="80" value="${K.esc(f.by)}" placeholder="Ej.: Mutual, bomberos, la jefa"></label></div>
    <label class="sx-f">Certificado (PDF o foto)<input type="file" id="trFile" accept="application/pdf,image/*"></label>
    ${f.prev?`<p class="op-note">Última: ${K.esc(K.dmy(f.prev.date))}${f.prev.by?` · ${K.esc(f.prev.by)}`:''}${f.prev.file?.path?' · <button type="button" class="op-link" data-tr-file>ver certificado</button>':''}</p>`:''}
    <div class="sx-err">${K.esc(S.error)}</div>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-tr-save-rec${S.busy?' disabled':''}>${S.busy?'Guardando…':'Guardar'}</button></div>`;
}
function coursesForm(){
  const rows=S.form.courses.map((c,i)=>`<div class="op-row4"><input data-tr-c="name" data-i="${i}" value="${K.esc(c.name)}" maxlength="60" aria-label="Capacitación"><input data-tr-c="months" data-i="${i}" value="${K.esc(c.months)}" inputmode="numeric" aria-label="Meses (0 = no vence)"><select data-tr-c="area" data-i="${i}" aria-label="Aplica a">${K.opt([['ambas','Isla y tienda'],['isla','Solo isla'],['tienda','Solo tienda']],c.area)}</select><button type="button" class="btn" data-tr-crm="${i}" aria-label="Quitar">${K.svg(K.ICON.x)}</button></div>`).join('');
  return `<h3>Capacitaciones</h3><p>Nombre, cada cuántos meses se renueva (0 = no vence) y a quién aplica.</p>${rows}<button type="button" class="btn" data-tr-cadd>${K.svg(K.ICON.plus)}Agregar</button>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-tr-save-courses>Guardar</button></div>`;
}
function tplForm(){
  return `<h3>Plantilla de inducción · ${K.esc(ROLE[S.form.role])}</h3><p>Una tarea por línea. Empieza con «D1:» (día 1), «S1:» (semana 1) o «M1:» (mes 1). Agrega «(firma)» a la tarea que firma la trabajadora en el portal.</p>
    <textarea class="op-claim" data-f="text" rows="14">${K.esc(S.form.text)}</textarea>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-tr-save-tpl>Guardar</button></div>`;
}
function show(){const k=S.form.kind;K.modal(k==='ind'?indForm():k==='rec'?recForm():k==='courses'?coursesForm():tplForm(),{wide:true,label:'Capacitaciones'})}
function openRec(empId,courseId){
  const st=K.appState(),cs=C().courses(st);
  const e=empId?K.empById(empId):null,c=cs.find(x=>x.id===courseId)||cs[0];
  const prev=e&&c?C().status(st,e,c,K.today()).record:null;
  S.form={kind:'rec',employeeId:empId||'',courseId:c?.id||'',date:K.today(),by:'',prev};S.error='';S.busy=false;show();
}
async function saveRec(){
  const f=S.form;
  if(!f.employeeId||!f.courseId||!f.date){S.error='Elige persona, capacitación y fecha.';return show()}
  S.busy=true;show();
  try{
    const file=document.getElementById('trFile')?.files?.[0];
    const up=file?await K.upload(file,'CAPACITACIONES'):null;
    K.list('trainingRecords').push({id:K.newId('tr'),employeeId:f.employeeId,courseId:f.courseId,date:f.date,by:String(f.by||'').trim(),file:up,createdAt:new Date().toISOString()});
    K.save();K.closeModal();render();K.toast('Capacitación registrada');
  }catch(error){S.busy=false;S.error=error.message||'No se pudo guardar.';show()}
}
function saveInd(){
  const f=S.form;
  if(!f.employeeId||!f.start){S.error='Elige a la persona y la fecha en que entró.';return show()}
  let ind=f.id?findInd(f.id):null;
  if(ind){Object.assign(ind,{role:f.role,start:f.start,buddyId:f.buddyId,tasks:fromText(f.tasksText,ind.tasks)})}
  else{
    if(C().openInduction(K.appState(),f.employeeId)){S.error='Esa persona ya tiene una inducción abierta.';return show()}
    ind={id:K.newId('in'),employeeId:f.employeeId,role:f.role,start:f.start,buddyId:f.buddyId,tasks:C().newTasks(K.appState(),f.role,i=>`t${Date.now().toString(36)}${i}`),createdAt:new Date().toISOString()};
    K.list('inductions').push(ind);
  }
  K.save();publishInd(ind);K.closeModal();render();
}
K.view('capacitaciones',{
  render,
  open(){syncAcks()},
  click(t){
    if(t.hasAttribute('data-tr-new-rec'))return openRec('','');
    if(t.dataset.trCell){const [e,c]=t.dataset.trCell.split('|');return openRec(e,c)}
    if(t.hasAttribute('data-tr-new-ind')){S.form={kind:'ind',employeeId:'',role:'tienda',start:K.today(),buddyId:''};S.error='';return show()}
    if(t.dataset.trEditInd){const i=findInd(t.dataset.trEditInd);if(i){S.form={kind:'ind',id:i.id,employeeId:i.employeeId,role:i.role,start:i.start,buddyId:i.buddyId||'',tasksText:toText(i.tasks||[])};S.error='';show()}return}
    if(t.dataset.trTask){const [iid,tid]=t.dataset.trTask.split('|');const i=findInd(iid),x=i?.tasks?.find(z=>z.id===tid);if(x){x.done=!x.done;x.doneAt=x.done?K.today():null;K.save();publishInd(i);render()}return}
    if(t.dataset.trCloseInd){const i=findInd(t.dataset.trCloseInd);if(i&&confirm(i.signedAt?'¿Cerrar la inducción?':'¿Terminar la inducción sin la firma del portal?')){i.closedAt=new Date().toISOString();K.save();publishInd(i);render()}return}
    if(t.hasAttribute('data-tr-courses')){S.form={kind:'courses',courses:JSON.parse(JSON.stringify(C().courses(K.appState())))};return show()}
    if(t.dataset.trTpl){S.form={kind:'tpl',role:t.dataset.trTpl,text:toText(C().template(K.appState(),t.dataset.trTpl))};return show()}
  },
  modalInput(t){if(t.dataset.f&&S.form)S.form[t.dataset.f]=t.value;if(t.dataset.trC&&S.form)S.form.courses[Number(t.dataset.i)][t.dataset.trC]=t.value},
  modalChange(t){
    if(t.dataset.trC&&S.form){S.form.courses[Number(t.dataset.i)][t.dataset.trC]=t.value;return}
    if(t.dataset.f&&S.form){S.form[t.dataset.f]=t.value;
      if(S.form.kind==='ind'&&t.dataset.f==='employeeId'&&!S.form.id){const e=K.empById(t.value);if(e){S.form.role=/tienda/i.test(e.area||'')?'tienda':'isla';if(/^\d{4}-\d{2}-\d{2}$/.test(e.start||'')&&e.start>=K.addDays(K.today(),-60))S.form.start=e.start;show()}}
      if(S.form.kind==='rec'&&(t.dataset.f==='employeeId'||t.dataset.f==='courseId')){const st=K.appState(),e=K.empById(S.form.employeeId),c=C().courses(st).find(x=>x.id===S.form.courseId);S.form.prev=e&&c?C().status(st,e,c,K.today()).record:null;show()}
    }
  },
  modalClick(t){
    if(t.hasAttribute('data-tr-save-rec'))return saveRec();
    if(t.hasAttribute('data-tr-file')){if(S.form?.prev?.file)K.openFile(S.form.prev.file.path);return}
    if(t.hasAttribute('data-tr-save-ind'))return saveInd();
    if(t.hasAttribute('data-tr-del-ind')){const i=findInd(S.form.id);const st=K.appState();st.inductions=K.list('inductions').filter(x=>x.id!==S.form.id);if(i){i.closedAt=new Date().toISOString();publishInd(i)}K.save();K.closeModal();render();return}
    if(t.hasAttribute('data-tr-cadd')){S.form.courses.push({id:K.newId('co'),name:'',months:12,area:'ambas'});show();return}
    if(t.dataset.trCrm!==undefined){S.form.courses.splice(Number(t.dataset.trCrm),1);show();return}
    if(t.hasAttribute('data-tr-save-courses')){K.appState().trainingCourses=S.form.courses.filter(c=>String(c.name).trim()).map(c=>({id:c.id||K.newId('co'),name:String(c.name).trim(),months:Math.max(0,Math.round(K.parseNum(c.months)||0)),area:c.area||'ambas'}));K.save();K.closeModal();render();return}
    if(t.hasAttribute('data-tr-save-tpl')){const tpl=K.obj('inductionTemplates');tpl[S.form.role]=fromText(S.form.text).map(x=>({phase:x.phase,text:x.text,sign:x.sign}));K.save();K.closeModal();render();K.toast('Plantilla guardada: se usa en las inducciones nuevas');return}
  }
});
// Desde Gestión de personas: abre la inducción nueva de esa persona (área y fecha de ingreso desde su ficha).
function newInduction(empId){
  K.go('capacitaciones');
  const e=K.empById(empId);
  S.form={kind:'ind',employeeId:empId||'',role:/tienda/i.test(e?.area||'')?'tienda':'isla',start:/^\d{4}-\d{2}-\d{2}$/.test(e?.start||'')?e.start:K.today(),buddyId:''};S.error='';
  setTimeout(show,80);
}
window.TrainingUI={render,syncAcks,newInduction};
})();
