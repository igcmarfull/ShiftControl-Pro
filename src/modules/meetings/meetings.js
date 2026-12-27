/* Reuniones (solo administración), vista «reuniones»: notas de cada reunión con quiénes estuvieron y sus tareas,
   cada una con responsable y fecha. Las tareas vencidas aparecen en la Bandeja.
   state.meetings = [{id, date, title, attendees:[employeeId|texto], notes, tasks:[{id, text, owner, ownerId, due, doneAt}],
     createdAt, by}]. El responsable puede ser alguien de la dotación (ownerId) o un nombre libre (owner, p. ej. el
   contador). */
(function(){
'use strict';

const K=window.OpsKit;
const S={filter:'open',form:null,error:'',q:''};
const st=()=>K.appState()||{};
const esc=v=>K.esc(v);
const list=()=>K.list('meetings');
const ownerName=t=>t.ownerId?K.nameOf(t.ownerId):(t.owner||'Sin responsable');
function allTasks(){
  return list().flatMap(m=>(m.tasks||[]).map(t=>({...t,meeting:m})));
}
function taskState(t,today){
  if(t.doneAt)return 'done';
  if(t.due&&t.due<today)return 'late';
  if(t.due&&t.due<=K.addDays(today,3))return 'soon';
  return 'open';
}
function late(today=K.today()){return allTasks().filter(t=>taskState(t,today)==='late')}

function taskRow(t,today){
  const s=taskState(t,today);
  return `<li class="mt-task mt-${s}"><label class="op-chk"><input type="checkbox" data-mt-done="${esc(t.meeting.id)}|${esc(t.id)}"${t.doneAt?' checked':''}><span>${esc(t.text)}</span></label>
    <small>${esc(ownerName(t))}${t.due?` · ${s==='late'?'venció':'para el'} ${esc(K.wdm(t.due))}`:''}${t.doneAt?` · lista el ${esc(K.dmy(t.doneAt))}`:''}</small></li>`;
}
function render(){
  const root=K.$('reunionesRoot');if(!root)return;
  if(!K.isAdmin())return K.adminOnly(root);
  const today=K.today(),tasks=allTasks();
  const open=tasks.filter(t=>!t.doneAt),lateList=open.filter(t=>taskState(t,today)==='late');
  const q=S.q.trim().toLowerCase();
  const shown=tasks.filter(t=>S.filter==='all'||(S.filter==='open'?!t.doneAt:S.filter==='late'?taskState(t,today)==='late':Boolean(t.doneAt)))
    .filter(t=>!q||`${t.text} ${ownerName(t)}`.toLowerCase().includes(q))
    .sort((a,b)=>(a.doneAt?1:0)-(b.doneAt?1:0)||String(a.due||'9').localeCompare(String(b.due||'9')));
  const byOwner={};open.forEach(t=>{const n=ownerName(t);byOwner[n]=(byOwner[n]||0)+1});
  const meetings=list().slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  root.innerHTML=`<div class="sx op mt">
    <div class="sx-head"><div><h1>Reuniones</h1><p>Lo que se habló, quiénes estuvieron y las tareas con responsable y fecha. Lo vencido aparece en la Bandeja.</p></div>
      <div class="sx-acts"><button type="button" class="btn primary" data-mt-new>${K.svg(K.ICON.plus)}Nueva reunión</button></div></div>
    <div class="hr-kpis">${K.kpi('Tareas abiertas',K.num(open.length),Object.entries(byOwner).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([n,c])=>`${esc(n)} ${c}`).join(' · ')||'—')}${K.kpi('Vencidas',K.num(lateList.length),'pasó la fecha',lateList.length?'bad':'')}${K.kpi('Reuniones',K.num(meetings.length),meetings[0]?`última ${K.dmy(meetings[0].date)}`:'—')}</div>
    <div class="hr-two mt-two"><div class="sx-card"><div class="sx-ph"><div><h3>Tareas</h3></div><div class="sx-seg mt-seg">${[['open','Abiertas'],['late','Vencidas'],['done','Listas'],['all','Todas']].map(([k,l])=>`<button type="button" class="${S.filter===k?'on':''}" data-mt-filter="${k}">${l}</button>`).join('')}</div></div>
      <input class="mt-q" data-mt-q data-k="mt-q" placeholder="Buscar tarea o responsable" value="${esc(S.q)}">
      ${shown.length?`<ul class="mt-tasks">${shown.map(t=>taskRow(t,today)).join('')}</ul>`:'<div class="sx-empty">No hay tareas aquí.</div>'}</div>
    <div class="sx-card"><h3>Reuniones</h3>${meetings.length?meetings.map(m=>{const d=(m.tasks||[]).filter(t=>t.doneAt).length,n=(m.tasks||[]).length;
      return `<div class="mt-meet"><div><b>${esc(m.title||'Reunión')}</b><small>${esc(K.wdm(m.date))} · ${(m.attendees||[]).length} persona${(m.attendees||[]).length===1?'':'s'}${n?` · ${d} de ${n} tareas listas`:''}</small>${m.notes?`<p>${esc(String(m.notes).slice(0,160))}${String(m.notes).length>160?'…':''}</p>`:''}</div>
        <div class="hr-acts"><button type="button" class="btn small" data-mt-edit="${esc(m.id)}">Abrir</button><button type="button" class="btn small" data-mt-print="${esc(m.id)}">Imprimir</button></div></div>`}).join(''):'<div class="sx-empty">Todavía no hay reuniones. Anota la próxima con sus tareas.</div>'}</div></div></div>`;
}
function openForm(id){
  const m=id?list().find(x=>x.id===id):null;
  S.form=m?JSON.parse(JSON.stringify(m)):{id:'',date:K.today(),title:'',attendees:[],notes:'',tasks:[]};
  if(!S.form.tasks.length)S.form.tasks.push({id:K.newId('tk'),text:'',ownerId:'',owner:'',due:''});
  S.error='';show();
}
function formHtml(){
  const f=S.form,people=K.employees().slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
  return `<h3>${f.id?'Reunión':'Nueva reunión'}</h3>
    <div class="hr-row"><label class="sx-f">Tema<input data-mf="title" maxlength="120" value="${esc(f.title)}" placeholder="Ej.: Reunión de jefas de turno"></label><label class="sx-f">Fecha<input type="date" data-mf="date" value="${esc(f.date)}"></label></div>
    <h4 class="hr-h4">Estuvieron</h4><div class="hr-checks">${people.map(e=>`<label class="op-chk"><input type="checkbox" data-mt-att="${esc(e.id)}"${f.attendees.includes(String(e.id))?' checked':''}>${esc(e.name)}</label>`).join('')}</div>
    <label class="sx-f">Notas<textarea data-mf="notes" rows="4" maxlength="4000" placeholder="Lo que se habló y se acordó">${esc(f.notes)}</textarea></label>
    <h4 class="hr-h4">Tareas</h4>
    ${f.tasks.map((t,i)=>`<div class="mt-row"><input data-mt-t="text" data-i="${i}" value="${esc(t.text)}" placeholder="Qué hay que hacer" maxlength="200">
      <select data-mt-t="ownerId" data-i="${i}"><option value="">Responsable…</option>${people.map(e=>`<option value="${esc(e.id)}"${String(t.ownerId)===String(e.id)?' selected':''}>${esc(e.name)}</option>`).join('')}<option value="__otro"${!t.ownerId&&t.owner?' selected':''}>Otra persona…</option></select>
      ${!t.ownerId&&(t.owner||t.other)?`<input data-mt-t="owner" data-i="${i}" value="${esc(t.owner||'')}" placeholder="Nombre" maxlength="80">`:''}
      <input type="date" data-mt-t="due" data-i="${i}" value="${esc(t.due||'')}" aria-label="Fecha límite"><button type="button" class="hr-x" data-mt-del="${i}" aria-label="Quitar tarea">×</button></div>`).join('')}
    <button type="button" class="op-link" data-mt-add>+ Agregar tarea</button>
    ${S.error?`<p class="op-note op-warn">${esc(S.error)}</p>`:''}
    <div class="sx-mod-acts">${f.id?'<button type="button" class="op-link" data-mt-remove>Eliminar</button>':''}<button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-mt-save>Guardar</button></div>`;
}
function show(){K.modal(formHtml(),{wide:true,label:'Reunión'})}
function save(){
  const f=S.form;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(f.date)){S.error='Falta la fecha.';return show()}
  const tasks=f.tasks.filter(t=>String(t.text).trim()).map(t=>({id:t.id||K.newId('tk'),text:String(t.text).trim(),ownerId:t.ownerId||'',owner:t.ownerId?'':String(t.owner||'').trim(),due:t.due||'',doneAt:t.doneAt||null}));
  const data={date:f.date,title:String(f.title).trim()||'Reunión',attendees:[...f.attendees],notes:String(f.notes).trim(),tasks};
  const all=list();let m=f.id?all.find(x=>x.id===f.id):null;
  if(m)Object.assign(m,data,{updatedAt:new Date().toISOString()});
  else{m={id:K.newId('mt'),...data,createdAt:new Date().toISOString(),by:K.who()};all.push(m)}
  K.save();K.closeModal();render();K.toast('Reunión guardada');
}
function printMeeting(id){
  const m=list().find(x=>x.id===id),P=window.OpsPrint;if(!m||!P)return;
  P.pages(`${m.title} · ${K.dmy(m.date)}`,[`${P.head(m.title||'Reunión',K.wdm(m.date))}
    <p><b>Estuvieron:</b> ${esc((m.attendees||[]).map(id=>K.nameOf(id)).join(', ')||'—')}</p>
    ${m.notes?`<h2>Notas</h2><div class="opp-pre">${esc(m.notes)}</div>`:''}
    <h2>Tareas</h2><table><thead><tr><th>Tarea</th><th>Responsable</th><th>Fecha</th><th>Lista</th></tr></thead><tbody>${(m.tasks||[]).map(t=>`<tr><td>${esc(t.text)}</td><td>${esc(ownerName(t))}</td><td>${esc(t.due?K.dmy(t.due):'—')}</td><td>${t.doneAt?esc(K.dmy(t.doneAt)):''}</td></tr>`).join('')||'<tr><td colspan="4">Sin tareas.</td></tr>'}</tbody></table>`]);
}
K.view('reuniones',{
  render,
  click(t){
    const d=t.dataset;
    if(t.hasAttribute('data-mt-new'))return openForm('');
    if(d.mtEdit)return openForm(d.mtEdit);
    if(d.mtPrint)return printMeeting(d.mtPrint);
    if(d.mtFilter){S.filter=d.mtFilter;render()}
  },
  input(t){if(t.hasAttribute('data-mt-q')){S.q=t.value;K.keep(render)}},
  change(t){
    if(t.dataset.mtDone){const [mid,tid]=t.dataset.mtDone.split('|');const m=list().find(x=>x.id===mid),task=m?.tasks?.find(x=>x.id===tid);
      if(task){task.doneAt=t.checked?K.today():null;K.save();render()}}
  },
  modalInput(t){
    if(!S.form)return;
    if(t.dataset.mf)S.form[t.dataset.mf]=t.value;
    else if(t.dataset.mtT&&t.tagName!=='SELECT')S.form.tasks[Number(t.dataset.i)][t.dataset.mtT]=t.value;
  },
  modalChange(t){
    if(!S.form)return;
    if(t.dataset.mtAtt){const id=t.dataset.mtAtt;S.form.attendees=t.checked?[...new Set([...S.form.attendees,id])]:S.form.attendees.filter(x=>x!==id);return}
    if(t.dataset.mtT==='ownerId'){const task=S.form.tasks[Number(t.dataset.i)];if(t.value==='__otro'){task.ownerId='';task.other=true}else{task.ownerId=t.value;task.owner='';task.other=false}show();return}
    if(t.dataset.mtT)S.form.tasks[Number(t.dataset.i)][t.dataset.mtT]=t.value;
    if(t.dataset.mf)S.form[t.dataset.mf]=t.value;
  },
  modalClick(t){
    if(t.hasAttribute('data-mt-save'))return save();
    if(t.hasAttribute('data-mt-add')){S.form.tasks.push({id:K.newId('tk'),text:'',ownerId:'',owner:'',due:''});show();return}
    if(t.dataset.mtDel!==undefined){S.form.tasks.splice(Number(t.dataset.mtDel),1);show();return}
    if(t.hasAttribute('data-mt-remove')){if(!confirm('¿Eliminar esta reunión y sus tareas?'))return;const all=list(),i=all.findIndex(x=>x.id===S.form.id);if(i>=0)all.splice(i,1);K.save();K.closeModal();render()}
  }
});

// Tareas vencidas en la Bandeja.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({jsArg})=>{
  if(!K.isAdmin())return [];
  const l=late();if(!l.length)return [];
  return [{cat:'ops',rank:3,tone:'yellow',icon:'clock',title:l.length===1?'Una tarea de reunión vencida':`${l.length} tareas de reuniones vencidas`,
    detail:l.slice(0,3).map(t=>`${t.text} (${ownerName(t)})`).join(' · '),tag:'Reuniones',actions:[{label:'Ver',js:`showView(${jsArg('reuniones')})`,primary:true}]}];
});
window.MeetingsUI={render,late};
})();
