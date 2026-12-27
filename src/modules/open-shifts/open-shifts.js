(function(){
'use strict';

/* Turnos disponibles (administración). Se ve en Solicitudes → «Turnos disponibles».
   El administrador publica un turno sin cubrir (a mano o desde los reemplazos
   de una licencia); las trabajadoras de esa área lo ven en su portal y se
   ofrecen; el administrador elige a quién se lo da.
   Datos: state.openShifts. Las trabajadoras escriben solo con
   worker_portal_take_shift (migración 20261229120000_turnos_disponibles.sql),
   que revisa en el servidor que puedan tomarlo. Las reglas están repetidas en
   open-shifts-calc.js para mostrarlas aquí.
   Al asignar:
   - si viene de una licencia: se registra como reemplazo, igual que en
     «Reemplazos» (assignReplacementCore: asistencia y jornada adicional);
   - si no: se pone el turno en la planificación de esa persona.
   Banco de reemplazos (migración 20270129120000, relief-pool.js): al publicar se
   elige el modo (mode 'choose': elige la administración; 'first': se lo queda
   la primera que acepta, lo asigna el servidor) y el monto (amount, por área).
   Con monto, al asignar se anota la jornada adicional (id os-<turno>). Los
   turnos que el servidor asignó solos (autoAssigned) se ponen en la
   planificación apenas la administración abre la app (applyAuto, applied). */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.OpenShiftsCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const role=()=>window.ShiftControlPermissions?.getRole?.()||null;
const isAdmin=()=>role()==='ADMIN';
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const who=()=>(typeof window.authenticatedDisplayName==='function'&&window.authenticatedDisplayName())||'Administrador';
const dropSnapshot=()=>{try{if(typeof undoStack!=='undefined'&&Array.isArray(undoStack))undoStack.pop()}catch(_error){}};
const newId=()=>typeof window.safeRandomUUID==='function'?window.safeRandomUUID():crypto.randomUUID();
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const WEEK=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const longDate=iso=>{const d=new Date(`${iso}T12:00:00`);return `${WEEK[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`};
const capFirst=t=>String(t||'').charAt(0).toUpperCase()+String(t||'').slice(1);
const areaText=a=>String(a||'ISLA').toUpperCase()==='TIENDA'?'Tienda':'Isla';
const nameOf=id=>(state()?.employees||[]).find(e=>e.id===id)?.name||'Trabajadora';
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const firstName=name=>String(name||'').trim().split(/\s+/)[0]||name;
function shiftText(code){
  const s=state()?.settings||{};
  const label=String(s[code]||{A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00'}[code]||'');
  return `Turno ${code}${label?` · ${label}`:''}`;
}
function ago(iso){
  const t=Date.parse(iso||'');if(!Number.isFinite(t))return '';
  const m=Math.round((Date.now()-t)/60000);
  if(m<1)return 'recién';if(m<60)return `hace ${m} min`;
  const h=Math.round(m/60);if(h<24)return `hace ${h} h`;
  const d=Math.round(h/24);return `hace ${d} día${d===1?'':'s'}`;
}

const V={form:{date:'',code:'B',area:'ISLA',note:'',mode:'choose',amount:''},error:'',open:null};
const RP=()=>window.ReliefPool||null;
const amountOf=(area,raw)=>{const v=window.ReliefPoolCalc?.parseAmount?.(raw);return v!=null?v:(RP()?RP().amountFor(area):0)};

/* ------------------------------------------------------------ datos */
const list=()=>{const s=state();return Array.isArray(s?.openShifts)?s.openShifts:[]};
const find=id=>list().find(o=>o.id===id)||null;
function ensure(){const s=state();if(!s)return null;if(!Array.isArray(s.openShifts))s.openShifts=[];return s.openShifts}

function publish(input){
  if(!isAdmin())return {ok:false,message:'Solo el administrador publica turnos.'};
  const date=String(input?.date||''),code=String(input?.code||'').toUpperCase();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return {ok:false,message:'Elige la fecha del turno.'};
  if(date<today())return {ok:false,message:'Esa fecha ya pasó.'};
  if(!['A','B','C'].includes(code))return {ok:false,message:'Elige el turno.'};
  const area=String(input?.area||'ISLA').toUpperCase()==='TIENDA'?'TIENDA':'ISLA';
  if(list().some(o=>(o.status||'abierto')==='abierto'&&o.date===date&&o.code===code&&String(o.area||'ISLA')===area&&(o.executionId||'')===(input?.executionId||'')))
    return {ok:false,message:'Ese turno ya está publicado.'};
  const items=ensure();if(!items)return {ok:false,message:'Los datos no están cargados.'};
  if(typeof window.snapshot==='function')window.snapshot();
  const item={id:newId(),date,code,area,note:String(input?.note||'').trim().slice(0,200),status:'abierto',
    createdAt:new Date().toISOString(),createdBy:who(),takers:[]};
  if(input?.mode==='first')item.mode='first';
  const amount=amountOf(area,input?.amount);
  if(amount>0)item.amount=amount;
  ['executionId','absenceId','replacedEmployeeId'].forEach(k=>{if(input?.[k])item[k]=String(input[k])});
  items.push(item);
  window.log?.(`Turno publicado en el portal: ${shiftText(code)} del ${date} (${areaText(area)})`);
  window.save?.();
  window.ShiftControlPush?.sendAfterSave?.('open_shift_published',{shiftId:item.id});
  return {ok:true,item};
}

function assign(id,employeeId){
  if(!isAdmin())return;
  const o=find(id);
  if(!o||(o.status||'abierto')!=='abierto')return alert('Ese turno ya no está abierto.');
  if(o.date<today())return alert('La fecha de ese turno ya pasó.');
  if(typeof window.isClosed==='function'&&window.isClosed(o.date.slice(0,7)))return alert('Ese mes está cerrado. Reábrelo en Planificación para asignar el turno.');
  const name=nameOf(employeeId);
  const reason=Calc()?.check(state(),employeeId,o.date,o.code,o.area||'ISLA');
  if(reason&&!confirm(`${name}: ${reason}\n\n¿Asignarle el turno igual?`))return;
  if(typeof window.snapshot==='function')window.snapshot();
  const done=applyAssignment(o,employeeId);
  if(!done.ok){dropSnapshot();return alert(done.message)}
  Object.assign(o,{status:'asignado',assignedTo:employeeId,assignedAt:new Date().toISOString(),assignedBy:who(),applied:true});
  window.log?.(`Turno disponible asignado: ${name} toma el ${shiftText(o.code)} del ${o.date}`);
  window.save?.();
  window.renderAll?.();
  rerender();
  notify(`Turno asignado a ${firstName(name)}`);
  window.ShiftControlPush?.sendAfterSave?.('open_shift_assigned',{shiftId:id});
}

// Pone el turno en la planificación (o como reemplazo de la licencia) y anota la jornada adicional con el monto.
function applyAssignment(o,employeeId){
  if(o.executionId&&typeof window.assignReplacementCore==='function'){
    const result=window.assignReplacementCore(o.executionId,employeeId,o.date);
    if(!result.ok)return result;
    const A=window.AdditionalModule;
    const gen=Number(o.amount)>0&&A?.getAll?.().find(x=>x.generatedFromExecutionId===o.executionId);
    if(gen)A.patch(gen.id,{amount:Number(o.amount)},{save:false});
    return {ok:true};
  }
  const Planning=window.PlanningModule;
  if(!Planning)return {ok:false,message:'La planificación no está disponible.'};
  const own=Planning.find(employeeId,o.date);
  Planning.upsertMany([{id:own?.id||newId(),employeeId,date:o.date,code:o.code}],{save:false});
  const A=window.AdditionalModule;
  if(Number(o.amount)>0&&A&&!A.getAll().some(x=>x.id===`os-${o.id}`)){
    A.add({id:`os-${o.id}`,employeeId,date:o.date,shift:o.code,reason:o.mode==='first'?'Turno disponible: lo tomó primero desde el portal':'Turno disponible asignado',
      amount:Number(o.amount),paid:'Pendiente',paidDate:'',source:'open-shift',openShiftId:o.id},{save:false});
  }
  return {ok:true};
}

// Turnos que el servidor asignó a la primera que aceptó: se ponen en la planificación una sola vez.
let applying=false;
function applyAuto(){
  if(applying||!isAdmin()||!window.ReliefPoolCalc)return 0;
  const pend=window.ReliefPoolCalc.pendingAuto(list());
  if(!pend.length)return 0;
  applying=true;
  let n=0;
  try{
    pend.forEach(o=>{
      if(typeof window.isClosed==='function'&&window.isClosed(String(o.date).slice(0,7)))return;
      const r=applyAssignment(o,o.assignedTo);
      // Si ya estaba cubierto (otra administración lo aplicó), se marca igual para no repetirlo.
      if(r.ok||/cubierto/i.test(r.message||'')){o.applied=true;o.appliedAt=new Date().toISOString();n++;
        window.log?.(`Turno disponible tomado desde el portal: ${nameOf(o.assignedTo)} toma el ${shiftText(o.code)} del ${o.date}`)}
    });
    if(n){window.save?.();window.renderAll?.();rerender()}
  }finally{applying=false}
  return n;
}
setInterval(()=>{try{applyAuto()}catch(error){console.error(error)}},60000);

function cancel(id){
  if(!isAdmin())return;
  const o=find(id);if(!o)return;
  const n=(o.takers||[]).length;
  if(!confirm(`¿Quitar del portal el ${shiftText(o.code)} del ${longDate(o.date)}?${n?`\n\n${n} persona${n===1?' se había ofrecido':'s se habían ofrecido'}.`:''}`))return;
  if(typeof window.snapshot==='function')window.snapshot();
  Object.assign(o,{status:'cancelado',cancelledAt:new Date().toISOString(),cancelledBy:who()});
  window.log?.(`Turno disponible quitado del portal: ${shiftText(o.code)} del ${o.date}`);
  window.save?.();
  rerender();
  notify('Turno quitado del portal');
}

/* ------------------------------------------------------------ vista */
function rerender(){if(window.RequestsUI?.state?.view==='turnos')window.RequestsUI.render()}

function kpis(){
  const s=Calc().summary(list(),today());
  return `<div class="sx-kpis os-kpis">
    <div class="sx-kpi ${s.open?'warn':''}"><small>Publicados</small><b>${s.open}</b><span>abiertos, desde hoy</span></div>
    <div class="sx-kpi ${s.withTakers?'ok':''}"><small>Con interesadas</small><b>${s.withTakers}</b><span>esperan que elijas</span></div>
    <div class="sx-kpi"><small>Asignados</small><b>${s.assigned}</b><span>próximos</span></div>
    <div class="sx-kpi ${s.expired?'bad':''}"><small>Vencidos</small><b>${s.expired}</b><span>pasó la fecha sin asignar</span></div>
  </div>`;
}

function formHtml(){
  const f=V.form;
  const min=today();
  let hint='Elige fecha y turno para ver quién puede tomarlo.';
  if(/^\d{4}-\d{2}-\d{2}$/.test(f.date)&&f.date>=min){
    const c=Calc().candidates(state(),{date:f.date,code:f.code,area:f.area});
    const ok=c.filter(x=>!x.reason);
    hint=ok.length
      ?`Pueden tomarlo ${ok.length} de ${c.length}: ${ok.slice(0,4).map(x=>esc(firstName(x.employee.name))).join(', ')}${ok.length>4?'…':''}.`
      :`Nadie de ${areaText(f.area)} puede tomarlo sin pasar su jornada o quedar sin descanso.`;
    hint+=RP()?.formHint(f)||'';
  }
  return `<div class="sx-card os-form"><div class="sx-ph" style="margin:0"><div><h3>Publicar un turno</h3><p class="sx-sub">Lo ven en su portal las trabajadoras del área</p></div></div>
    <label class="sx-f">Fecha<input type="date" data-os-f="date" min="${min}" value="${esc(f.date)}"></label>
    <div class="os-row"><label class="sx-f">Turno<select data-os-f="code">${['B','C','A'].map(c=>`<option value="${c}" ${f.code===c?'selected':''}>${esc(shiftText(c).replace('Turno ',''))}</option>`).join('')}</select></label>
    <label class="sx-f">Área<select data-os-f="area"><option value="ISLA" ${f.area==='ISLA'?'selected':''}>Isla</option><option value="TIENDA" ${f.area==='TIENDA'?'selected':''}>Tienda</option></select></label></div>
    <div class="os-row os-row-mode"><label class="sx-f">¿Quién se lo queda?<select data-os-f="mode"><option value="choose" ${f.mode!=='first'?'selected':''}>Tú eliges</option><option value="first" ${f.mode==='first'?'selected':''}>La primera que acepta</option></select></label>
    <label class="sx-f">Pago<input inputmode="numeric" data-os-f="amount" value="${esc(f.amount)}" placeholder="${esc(String(RP()?RP().amountFor(f.area):''))}" aria-label="Pago por el turno"></label></div>
    <label class="sx-f">Nota (opcional)<input type="text" maxlength="200" data-os-f="note" value="${esc(f.note)}" placeholder="Ej.: cubre vacaciones de la noche"></label>
    <p class="os-hint" id="osHint">${hint}</p>
    <p class="sx-err" id="osErr">${esc(V.error)}</p>
    <button type="button" class="btn primary" data-os-publish style="width:100%;min-height:44px">Publicar en el portal</button>
    <p class="os-mini">Solo pueden ofrecerse quienes lo toman dentro de su jornada semanal (42 h, o la que diga su ficha), con 12 horas de descanso, sin pasar 6 días seguidos y, si es domingo, con 2 domingos libres en el mes. ${f.mode==='first'?'Se lo queda la primera que lo acepta en su portal y pasa solo a la planificación.':'Tú eliges a quién se lo das.'}</p></div>`;
}

function takerRow(o,t){
  const reason=Calc().check(state(),t.employeeId,o.date,o.code,o.area||'ISLA');
  return `<div class="os-taker"><div><b>${esc(t.name||nameOf(t.employeeId))}</b><small>se ofreció ${esc(ago(t.at))}${reason?` · <span class="os-warn">${esc(reason)}</span>`:''}</small></div>
    <button type="button" class="btn small ${reason?'':'primary'}" data-os-assign="${esc(o.id)}" data-emp="${esc(t.employeeId)}">Asignar</button></div>`;
}

function itemHtml(o){
  const st=o.status||'abierto';
  const past=o.date<today();
  const takers=o.takers||[];
  const chip=st==='asignado'?'<span class="sx-chip ok">Asignado</span>':st==='cancelado'?'<span class="sx-chip">Quitado</span>':past?'<span class="sx-chip bad">Vencido</span>':takers.length?`<span class="sx-chip info">${takers.length} interesada${takers.length===1?'':'s'}</span>`:'<span class="sx-chip warn">Esperando</span>';
  const src=o.replacedEmployeeId?`Reemplaza a ${esc(nameOf(o.replacedEmployeeId))}`:'';
  const meta=[areaText(o.area),o.amount?money(o.amount):'',o.mode==='first'?'la primera que acepta':'',src,o.note?esc(o.note):'',`publicado ${esc(ago(o.createdAt))}`].filter(Boolean).join(' · ');
  let body='';
  if(st==='asignado'){
    body=`<p class="os-done">Lo toma <b>${esc(nameOf(o.assignedTo))}</b>${o.autoAssigned?' · lo tomó primero desde su portal':''}${o.assignedAt?` · ${esc(ago(o.assignedAt))}`:''}</p>`;
  }else if(st==='abierto'&&!past){
    const extra=Calc().candidates(state(),o).filter(x=>!x.reason&&!takers.some(t=>t.employeeId===x.employee.id));
    const open=V.open===o.id;
    body=`${takers.length?`<div class="os-takers">${takers.map(t=>takerRow(o,t)).join('')}</div>`:'<p class="os-none">Nadie se ha ofrecido todavía.</p>'}
      ${extra.length?`<button type="button" class="sx-link os-more" data-os-toggle="${esc(o.id)}">${open?'Ocultar':`Asignar directo · ${extra.length} pueden tomarlo`}</button>${open?`<div class="os-takers">${extra.map(x=>`<div class="os-taker"><div><b>${esc(x.employee.name)}</b><small>no se ha ofrecido</small></div><button type="button" class="btn small" data-os-assign="${esc(o.id)}" data-emp="${esc(x.employee.id)}">Asignar</button></div>`).join('')}</div>`:''}`:''}
      <div class="os-acts"><button type="button" class="btn small" data-os-cancel="${esc(o.id)}">Quitar del portal</button></div>`;
  }
  body+=RP()?.trackHtml(o)||'';
  return `<article class="os-item ${st}"><div class="os-head"><div><b>${esc(capFirst(longDate(o.date)))}</b><span class="badge b${esc(o.code)}">${esc(o.code)}</span><small>${esc(shiftText(o.code))}</small></div>${chip}</div><p class="os-meta">${meta}</p>${body}</article>`;
}

function html(){
  if(!Calc())return '<div class="sx-card"><div class="sx-empty">Recarga la página para ver los turnos disponibles.</div></div>';
  const t=today();
  const all=list().slice();
  const open=all.filter(o=>(o.status||'abierto')==='abierto'&&o.date>=t).sort((a,b)=>a.date.localeCompare(b.date)||a.code.localeCompare(b.code));
  const rest=all.filter(o=>!open.includes(o)&&o.status!=='cancelado'&&o.date>=addDaysIso(t,-14)).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,12);
  const items=open.length?open.map(itemHtml).join(''):'<div class="sx-empty"><b>No hay turnos publicados</b>Publica un turno sin cubrir y aparece en el portal de las trabajadoras de esa área.</div>';
  applyAuto();RP()?.load();
  return `${kpis()}<div class="os-wrap"><div class="os-left">${formHtml()}${RP()?.cardHtml()||''}</div><div class="sx-card"><div class="sx-ph" style="margin:0"><div><h3>Publicados</h3><p class="sx-sub">Elige a quién le das cada turno</p></div></div>
    <div class="os-list">${items}</div>${rest.length?`<h4 class="os-sep">Últimos asignados y vencidos</h4><div class="os-list">${rest.map(itemHtml).join('')}</div>`:''}</div></div>`;
}
function addDaysIso(iso,k){return Calc().addDays(iso,k)}

function refreshHint(){
  const el=$('osHint');if(!el)return;
  const tmp=document.createElement('div');tmp.innerHTML=formHtml();
  el.innerHTML=tmp.querySelector('#osHint')?.innerHTML||'';
}

/* ------------------------------------------------------------ eventos */
function onClick(event){
  const t=event.target.closest('button');if(!t)return false;
  if(t.hasAttribute('data-os-publish')){
    const r=publish(V.form);
    if(!r.ok){V.error=r.message;const e=$('osErr');if(e)e.textContent=r.message;return true}
    V.form={...V.form,date:'',note:''};V.error='';
    rerender();notify('Turno publicado en el portal');
    return true;
  }
  if(t.dataset.osAssign){assign(t.dataset.osAssign,t.dataset.emp);return true}
  if(t.dataset.osCancel){cancel(t.dataset.osCancel);return true}
  if(t.dataset.osToggle){V.open=V.open===t.dataset.osToggle?null:t.dataset.osToggle;rerender();return true}
  if(RP()?.onClick(t))return true;
  return false;
}
document.addEventListener('input',event=>{
  const f=event.target.dataset?.osF;if(!f)return;
  V.form[f]=event.target.value;V.error='';
  const e=$('osErr');if(e)e.textContent='';
  if(f!=='note'&&f!=='amount')refreshHint();
});
document.addEventListener('change',event=>{const f=event.target.dataset?.osF;if(f&&f!=='note'&&f!=='amount'){V.form[f]=event.target.value;if(f==='area'||f==='mode')rerender();else refreshHint()}});

// Desde «Reemplazos» de una licencia: publica ese turno sin cubrir.
function publishFromAbsence(absenceId,executionId,date){
  const s=state();
  const absence=(s?.absences||[]).find(a=>a.id===absenceId);
  const exec=(s?.executions||[]).find(x=>x.id===executionId);
  if(!absence||!exec)return alert('No se encontró ese turno.');
  const emp=(s.employees||[]).find(e=>e.id===absence.employeeId);
  const code=String(exec.plannedShift||window.PlanningModule?.find?.(absence.employeeId,date)?.code||'').toUpperCase();
  const r=publish({date,code,area:Calc().areaOf(emp),executionId,absenceId,replacedEmployeeId:absence.employeeId,note:`${absence.type||'Ausencia'} de ${firstName(emp?.name||'')}`});
  if(!r.ok)return alert(r.message);
  window.renderAll?.();
  if(typeof window.renderAbsenceReplacementCenter==='function')window.renderAbsenceReplacementCenter(absenceId);
  notify('Turno publicado en el portal');
}
function publishedFor(executionId){return list().find(o=>o.executionId===executionId&&(o.status||'abierto')==='abierto')||null}

// Bandeja ADMIN: turnos con interesadas esperando que el administrador elija.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({age,jsArg})=>{
  if(!isAdmin()||!Calc())return [];
  const t=today();
  if(window.ReliefPoolCalc?.pendingAuto(list()).length)setTimeout(()=>{try{applyAuto()}catch(error){console.error(error)}},0);
  const stale=(window.ReliefPoolCalc?.stale(list(),new Date(),t,2)||[]).map(o=>({
    cat:'people',rank:1,tone:'yellow',icon:'clock',
    title:'Turno sin tomar',
    detail:`${shiftText(o.code)} del ${longDate(o.date)} · ${areaText(o.area)} · nadie lo ha tomado desde que lo publicaste`,
    tag:age(o.createdAt),
    actions:[{label:'Ver',js:`OpenShiftsUI.show(${jsArg(o.id)})`,primary:true}]
  }));
  return stale.concat(list().filter(o=>(o.status||'abierto')==='abierto'&&o.date>=t&&(o.takers||[]).length).map(o=>({
    cat:'people',rank:1,tone:'blue',icon:'userCheck',
    title:`Turno disponible · ${o.takers.length} interesada${o.takers.length===1?'':'s'}`,
    detail:`${shiftText(o.code)} del ${longDate(o.date)} · ${o.takers.map(x=>firstName(x.name||nameOf(x.employeeId))).join(', ')}`,
    tag:age(o.takers[o.takers.length-1].at),
    actions:[{label:'Elegir',js:`OpenShiftsUI.show(${jsArg(o.id)})`,primary:true}]
  })));
});
function show(id){
  if(typeof window.showView==='function')window.showView('requests');
  if(window.RequestsUI){window.RequestsUI.state.view='turnos';window.RequestsUI.render()}
  if(id)setTimeout(()=>document.querySelector(`[data-os-cancel="${CSS.escape(id)}"]`)?.closest('.os-item')?.scrollIntoView({behavior:'smooth',block:'center'}),40);
}
function pendingCount(){const t=today();return list().filter(o=>(o.status||'abierto')==='abierto'&&o.date>=t&&(o.takers||[]).length).length}

window.OpenShiftsUI={html,onClick,publish,assign,cancel,publishFromAbsence,publishedFor,show,pendingCount,applyAuto,state:V};
})();
