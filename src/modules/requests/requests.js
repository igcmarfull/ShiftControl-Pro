(function(){
'use strict';

/* Solicitudes de vacaciones, permisos y cambios de turno.
   La jefa las pide para su personal; el administrador ve cómo queda la
   dotación y las aprueba o rechaza. Al aprobar, una vacación o permiso se
   registra como ausencia con commitAbsenceRecord() (el mismo camino del
   formulario de Ausencias) y un cambio de turno actualiza la planificación.
   Se guardan en state.requests; en Supabase la jefa escribe con
   save_area_app_state (migración 20261219120000). */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.RequestsCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const role=()=>window.ShiftControlPermissions?.getRole?.()||null;
const isAdmin=()=>role()==='ADMIN';
const can=action=>window.ShiftControlPermissions?.canUseAction?.(action)===true;
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const dmy=iso=>iso?String(iso).split('-').reverse().join('-'):'—';
const dm=iso=>iso?String(iso).split('-').reverse().slice(0,2).join('-'):'—';
const WEEK=['Do','Lu','Ma','Mi','Ju','Vi','Sá'];
const WEEK_LONG=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const dayName=iso=>WEEK_LONG[new Date(`${iso}T12:00:00`).getDay()];
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const who=()=>(typeof window.authenticatedDisplayName==='function'&&window.authenticatedDisplayName())||(isAdmin()?'Administrador':'Jefatura');
// undoStack es un let de index.html: no está en window.
const dropSnapshot=()=>{try{if(typeof undoStack!=='undefined'&&Array.isArray(undoStack))undoStack.pop()}catch(_error){}};
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  swap:'<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  alert:'<path d="M12 9v4M12 17h.01"/><circle cx="12" cy="12" r="9"/>',
  inbox:'<path d="M4 4h16v12H8l-4 4z"/><path d="m9 10 2 2 4-4"/>'
};
const TYPE_ICON={'Vacaciones':'sun','Permiso':'clock','Cambio de turno':'swap'};
const STATUS={pendiente:['warn','Pendiente'],aprobada:['ok','Aprobada'],rechazada:['bad','Rechazada']};

/* ------------------------------------------------------------ datos */
window.RequestModule={
  getAll(){const s=state();return Array.isArray(s?.requests)?s.requests:[]},
  findById(id){return this.getAll().find(item=>item.id===id)||null},
  add(item,{save=true}={}){
    const s=state();if(!s)return null;
    if(!Array.isArray(s.requests))s.requests=[];
    s.requests.push(item);
    if(save)window.ShiftControlState?.save?.();
    return item;
  },
  patch(id,changes,{save=true}={}){
    const item=this.findById(id);if(!item)return null;
    Object.assign(item,changes);
    if(save)window.ShiftControlState?.save?.();
    return item;
  },
  remove(id,{save=true}={}){
    const s=state();if(!s||!Array.isArray(s.requests))return null;
    const item=this.findById(id);
    s.requests=s.requests.filter(r=>r.id!==id);
    if(save)window.ShiftControlState?.save?.();
    return item;
  }
};

/* --------------------------------------------------------- ayudantes */
const employees=()=>(state()?.employees||[]);
const employee=id=>employees().find(e=>e.id===id)||null;
const nameOf=id=>employee(id)?.name||'Trabajador';
const initials=name=>String(name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0]).join('').toUpperCase();
const activeEmployees=()=>employees().filter(e=>e.active!==false).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
function areaOf(emp){
  const Areas=window.ShiftControlAreas;
  return Areas?.employeeArea?.(emp)||(Areas?.getSessionArea?.()||'ISLA');
}
// Personas con las que se compara la dotación: las de la misma área.
function teamIds(emp){
  const Areas=window.ShiftControlAreas;
  const list=Areas?.employeesForArea?Areas.employeesForArea(employees(),areaOf(emp)):employees();
  return list.filter(e=>e.active!==false).map(e=>e.id);
}
function ctx(request){
  const s=state()||{};
  return {plans:s.plans||[],absences:s.absences||[],employeeIds:teamIds(employee(request.employeeId))};
}
const holidays=()=>(state()?.holidays||[]);
function dateRange(r){
  if(r.type==='Cambio de turno')return dmy(r.from);
  if(r.from===r.to)return dmy(r.from);
  if(r.from.slice(0,7)===String(r.to).slice(0,7))return `${r.from.slice(8)} al ${dmy(r.to)}`;
  return `${dm(r.from)} al ${dmy(r.to)}`;
}
// Respuesta de la compañera en un cambio pedido desde el portal (migración 20261226120000).
function peerText(r){
  const first=String(nameOf(r.swapWithId)||'').split(/\s+/)[0]||'la compañera';
  return r.peerStatus==='esperando'?`esperando que ${esc(first)} acepte`:r.peerStatus==='aceptado'?`${esc(first)} aceptó`:r.peerStatus==='rechazado'?`${esc(first)} no aceptó`:'';
}
function summary(r){
  if(r.type==='Cambio de turno'){
    if(r.swapWithId)return `Cambio de turno · ${dm(r.from)} con ${nameOf(r.swapWithId)}${peerText(r)?` · ${peerText(r)}`:''}`;
    return `Cambio de turno · ${dm(r.from)} a turno ${esc(r.targetCode||'—')}`;
  }
  return `${r.type} · ${r.from===r.to?dm(r.from):`${dm(r.from)} al ${dm(r.to)}`}`;
}
function ago(iso){
  if(!iso)return '';
  const minutes=Math.round((Date.now()-new Date(iso).getTime())/60000);
  if(!Number.isFinite(minutes))return '';
  if(minutes<60)return minutes<=1?'recién':`hace ${minutes} min`;
  const hours=Math.round(minutes/60);
  if(hours<24)return `hace ${hours} h`;
  const days=Math.round(hours/24);
  return days===1?'ayer':`hace ${days} días`;
}
const pendingCount=()=>RequestModule.getAll().filter(r=>(r.status||'pendiente')==='pendiente').length;
const shiftLabel=code=>({A:'Turno A',B:'Turno B',C:'Turno C',D:'Descanso'})[code]||(code?`«${code}»`:'Sin turno');

/* ------------------------------------------------------------ estado */
const blankForm=()=>({type:'Vacaciones',employeeId:'',from:'',to:'',swapWithId:'',targetCode:'',note:''});
const S={view:'bandeja',tab:'pendiente',selected:null,form:blankForm(),error:'',modal:false};

/* ------------------------------------------------------------ vista */
function root(){
  const section=$('requests');if(!section)return null;
  let el=$('requestsRoot');
  if(!el){el=document.createElement('div');el.id='requestsRoot';section.appendChild(el)}
  return el;
}

function formHtml(){
  const f=S.form;
  const list=activeEmployees();
  const opts=(selected,skip)=>`<option value="">Elegir…</option>${list.filter(e=>e.id!==skip).map(e=>`<option value="${esc(e.id)}"${e.id===selected?' selected':''}>${esc(e.name)}</option>`).join('')}`;
  const types=Calc().TYPES.map(t=>`<button type="button" data-rq-type="${esc(t)}" class="${f.type===t?'on':''}">${svg(ICON[TYPE_ICON[t]])}${t==='Cambio de turno'?'Cambio turno':t}</button>`).join('');
  const dates=f.type==='Cambio de turno'
    ?`<label class="sx-f">Fecha<input type="date" data-rq-f="from" min="${today()}" value="${esc(f.from)}"></label>
      <div class="sx-grid2"><label class="sx-f">Cambia con<select data-rq-f="swapWithId">${opts(f.swapWithId,f.employeeId).replace('Elegir…','Nadie (solo cambia de turno)')}</select></label>
      <label class="sx-f">O pasa a<select data-rq-f="targetCode"${f.swapWithId?' disabled':''}><option value="">—</option>${['A','B','C','D'].map(c=>`<option value="${c}"${f.targetCode===c?' selected':''}>${shiftLabel(c)}</option>`).join('')}</select></label></div>`
    :`<div class="sx-grid2"><label class="sx-f">Desde<input type="date" data-rq-f="from" min="${today()}" value="${esc(f.from)}"></label><label class="sx-f">Hasta<input type="date" data-rq-f="to" min="${esc(f.from||today())}" value="${esc(f.to)}"></label></div>`;
  return `<div class="rq-types" role="group" aria-label="Tipo de solicitud">${types}</div>
    <label class="sx-f">Trabajador<select data-rq-f="employeeId">${opts(f.employeeId)}</select></label>
    ${dates}
    <div id="rqHint">${hintHtml()}</div>
    <label class="sx-f">Motivo<textarea data-rq-f="note" maxlength="400" placeholder="Opcional: lo verá el administrador">${esc(f.note)}</textarea></label>
    <div class="sx-err" id="rqErr">${esc(S.error)}</div>`;
}

function hintHtml(){
  const f=S.form,C=Calc();
  if(!f.employeeId||!f.from)return '';
  if(f.type==='Cambio de turno'){
    const plans=state()?.plans||[];
    const own=C.planCode(plans,f.employeeId,f.from);
    const other=f.swapWithId?C.planCode(plans,f.swapWithId,f.from):'';
    const text=f.swapWithId
      ?`${esc(nameOf(f.employeeId))}: ${shiftLabel(own)} · ${esc(nameOf(f.swapWithId))}: ${shiftLabel(other)}`
      :`${esc(nameOf(f.employeeId))} tiene ${shiftLabel(own).toLowerCase()} ese día`;
    const warn=!own||(f.swapWithId&&!other);
    return `<div class="rq-hint${warn?' warn':''}">${svg(warn?ICON.alert:ICON.swap)}${text}</div>`;
  }
  if(!f.to||f.to<f.from)return '';
  const days=C.workingDays(f.from,f.to,holidays());
  const shifts=C.datesBetween(f.from,f.to).filter(d=>['A','B','C'].includes(C.planCode(state()?.plans||[],f.employeeId,d))).length;
  const parts=[`${days} día${days===1?'':'s'} hábil${days===1?'':'es'}`,`${shifts} turno${shifts===1?'':'s'} planificado${shifts===1?'':'s'}`];
  if(f.type==='Vacaciones'){
    const balance=window.VacationsUI?.balanceHint?.(f.employeeId,days);
    if(balance)parts.push(esc(balance));
    else parts.push(`ya usó ${C.vacationDaysInYear(state()?.absences||[],f.employeeId,Number(f.from.slice(0,4)),holidays())} días de vacaciones en ${f.from.slice(0,4)}`);
  }
  return `<div class="rq-hint">${svg(ICON.check)}${parts.join(' · ')}</div>`;
}

function itemHtml(r){
  const [tone,label]=STATUS[r.status||'pendiente']||STATUS.pendiente;
  return `<button type="button" class="rq-it${r.id===S.selected?' on':''}" data-rq-open="${esc(r.id)}"><span class="rq-av">${esc(initials(nameOf(r.employeeId)))}</span><span style="min-width:0"><b>${esc(nameOf(r.employeeId))}</b><small>${summary(r)}</small><small>${r.requestedBy?`Pide ${esc(r.requestedBy)}`:''}${r.note?` · ${esc(r.note)}`:''}</small></span><span class="r"><span class="sx-chip ${tone}">${label}</span>${esc(ago(r.requestedAt))}</span></button>`;
}

function coverageHtml(r,rows){
  if(!rows.length)return '';
  const shown=rows.slice(0,14);
  const cols=`70px repeat(${shown.length},minmax(34px,1fr))`;
  const head=shown.map(row=>`<span class="h">${WEEK[new Date(`${row.date}T12:00:00`).getDay()]} ${row.date.slice(8)}</span>`).join('');
  const body=['A','B','C'].map(shift=>`<span class="l">Turno ${shift}</span>${shown.map(row=>{
    const b=row.before[shift],a=row.after[shift];
    if(!b&&!a)return '<span class="c none">—</span>';
    const cls=a<b?(a===0?'zero down':a===1?'one down':'down'):'';
    return `<span class="c ${cls}" title="Antes ${b} · después ${a}">${a}${a!==b?`<small>${a>b?'+':''}${a-b}</small>`:''}</span>`;
  }).join('')}`).join('');
  const more=rows.length>shown.length?`<p class="sx-sub">Y ${rows.length-shown.length} día(s) más.</p>`:'';
  return `<div style="margin-top:18px"><h3>${r.status==='aprobada'?'Así quedó la dotación':'Si apruebas, así queda la dotación'}</h3><p class="sx-sub">Personas por turno de ${esc(areaOf(employee(r.employeeId))==='TIENDA'?'la tienda':'la isla')} · borde punteado = turno que baja</p><div class="rq-cov" style="grid-template-columns:${cols}"><span></span>${head}${body}</div>${more}</div>`;
}

function warningsHtml(r,rows){
  if((r.status||'pendiente')!=='pendiente')return '';
  const list=Calc().warnings(rows);
  if(!list.length)return '';
  return list.slice(0,3).map(w=>{
    let tip='';
    if(r.type!=='Cambio de turno'&&typeof window.findReplacementCandidates==='function'){
      try{
        const best=window.findReplacementCandidates(r.employeeId,w.date,{includeConflicts:true}).find(c=>!c.blocked);
        if(best?.employee?.name)tip=` Puede cubrir: ${esc(best.employee.name)}.`;
      }catch(_error){}
    }
    const text=w.after===0?'queda sin personal':'queda 1 persona';
    return `<div class="sx-alert ${w.after===0?'':'warn'}" style="margin-top:10px"><span class="sx-ico ${w.after===0?'bad':'warn'}">${svg(ICON.alert)}</span><div><b>El ${dayName(w.date)} ${dm(w.date)} el turno ${w.shift} ${text}</b>Hay ${w.before} planificada${w.before===1?'':'s'} en ese turno.${tip}</div></div>`;
  }).join('')+(list.length>3?`<p class="sx-sub" style="margin-top:6px">Y ${list.length-3} aviso(s) más en el período.</p>`:'');
}

function detailHtml(r){
  if(!r)return `<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.inbox)}</span><b>Elige una solicitud</b>Aquí verás el detalle y cómo queda la dotación.</div></div>`;
  const C=Calc(),status=r.status||'pendiente';
  const [tone,label]=STATUS[status]||STATUS.pendiente;
  const emp=employee(r.employeeId);
  const rows=C.impact(r,ctx(r));
  let facts;
  if(r.type==='Cambio de turno'){
    const plans=state()?.plans||[];
    const own=C.planCode(plans,r.employeeId,r.from);
    facts=[['Tipo','Cambio de turno'],['Fecha',dmy(r.from)],['Su turno',shiftLabel(own)],r.swapWithId?['Cambia con',`${nameOf(r.swapWithId)} (${C.planCode(plans,r.swapWithId,r.from)||'—'})`]:['Pasa a',shiftLabel(r.targetCode)]];
    if(r.swapWithId&&r.peerStatus)facts.push(['La compañera',r.peerStatus==='aceptado'?'Aceptó el cambio':r.peerStatus==='rechazado'?'No aceptó':'Todavía no responde']);
  }else{
    const days=C.workingDays(r.from,r.to,holidays());
    const shifts=rows.filter(row=>['A','B','C'].includes(row.own)).length;
    const vac=r.type==='Vacaciones'&&status==='pendiente'&&emp&&window.VacationsUI?window.VacationsUI.summaryOf(emp):null;
    facts=[['Tipo',r.type],['Fechas',dateRange(r)],['Días hábiles',String(days)],vac&&vac.balance!==null
      ?['Saldo',`${String(Math.round(vac.balance*10)/10).replace('.',',')} → ${String(Math.round((vac.balance-days)*10)/10).replace('.',',')} días`]
      :r.type==='Vacaciones'
      ?[`Vacaciones ${r.from.slice(0,4)}`,`${C.vacationDaysInYear(state()?.absences||[],r.employeeId,Number(r.from.slice(0,4)),holidays())} días usados`]
      :['Turnos que deja',String(shifts)]];
  }
  const decided=status!=='pendiente'
    ?`<div class="sx-alert ${status==='aprobada'?'info':''}" style="margin-top:14px"><div><b>${status==='aprobada'?'Aprobada':'Rechazada'} por ${esc(r.decidedBy||'el administrador')}${r.decidedAt?` el ${dmy(String(r.decidedAt).slice(0,10))}`:''}</b>${r.decisionNote?esc(r.decisionNote):(status==='aprobada'?(r.type==='Cambio de turno'?'La planificación quedó actualizada.':'Quedó registrada en Ausencias y en Registro real.'):'Sin comentario.')}</div></div>`:'';
  let actions='';
  if(status==='pendiente'&&isAdmin()){
    actions=`<div class="rq-acts"><button type="button" class="btn rq-no" data-rq-reject="${esc(r.id)}">Rechazar</button><button type="button" class="btn sx-approve" data-rq-approve="${esc(r.id)}">${svg(ICON.check)}${r.type==='Cambio de turno'?'Aprobar y cambiar turnos':'Aprobar y registrar ausencia'}</button></div>`;
  }else if(status==='pendiente'&&can('requests.create')){
    actions=`<div class="rq-acts"><button type="button" class="btn rq-no" data-rq-cancel="${esc(r.id)}">Anular solicitud</button></div>`;
  }
  return `<div class="sx-card"><div class="rq-head"><span class="rq-av big">${esc(initials(emp?.name))}</span><div><h2>${esc(emp?.name||'Trabajador')}</h2><p>${esc([emp?.role||emp?.position||'',r.requestedBy?`pide ${r.requestedBy}`:'',ago(r.requestedAt)].filter(Boolean).join(' · '))}</p></div><span class="sx-chip ${tone}">${label}</span></div>
    <div class="rq-facts">${facts.map(([k,v])=>`<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join('')}</div>
    ${r.note?`<div class="rq-msg"><small>Motivo</small>${esc(r.note)}</div>`:''}
    ${coverageHtml(r,rows)}
    ${warningsHtml(r,rows)}
    ${decided}
    ${actions}</div>`;
}

function listFor(tab){
  const all=RequestModule.getAll().slice();
  const list=tab==='todas'?all:all.filter(r=>(r.status||'pendiente')===tab);
  return list.sort((a,b)=>String(b.requestedAt||'').localeCompare(String(a.requestedAt||'')));
}

function listCard(title,subtitle){
  const counts={pendiente:listFor('pendiente').length,aprobada:listFor('aprobada').length,rechazada:listFor('rechazada').length};
  const list=listFor(S.tab);
  const tabs=[['pendiente',`Pendientes${counts.pendiente?` · ${counts.pendiente}`:''}`],['aprobada','Aprobadas'],['rechazada','Rechazadas']];
  const empty={pendiente:['Nada por revisar','Cuando una jefa pida vacaciones, un permiso o un cambio de turno, aparece aquí.'],aprobada:['Sin solicitudes aprobadas',''],rechazada:['Sin solicitudes rechazadas','']}[S.tab];
  return `<div class="sx-card"><div class="sx-ph" style="margin:0"><div><h3>${title}</h3><p class="sx-sub">${subtitle}</p></div></div>
    <div class="sx-seg" style="margin-top:12px" role="tablist">${tabs.map(([k,l])=>`<button type="button" data-rq-tab="${k}" class="${S.tab===k?'on':''}">${l}</button>`).join('')}</div>
    <div class="rq-list">${list.length?list.map(itemHtml).join(''):`<div class="sx-empty"><span class="sx-ico ok">${svg(ICON.check)}</span><b>${empty[0]}</b>${empty[1]}</div>`}</div></div>`;
}

function render(){
  const el=root();if(!el||!Calc())return;
  el.className='sx';
  const admin=isAdmin();
  const list=listFor(S.tab);
  if(S.selected&&!RequestModule.findById(S.selected))S.selected=null;
  if(!S.selected&&list.length&&(admin||window.innerWidth>767))S.selected=list[0].id;
  const selected=S.selected?RequestModule.findById(S.selected):null;
  const balances=!!window.VacationsUI;
  const turnos=admin&&!!window.OpenShiftsUI;
  if((S.view==='saldos'&&!balances)||(S.view==='turnos'&&!turnos))S.view='bandeja';
  const osN=turnos?window.OpenShiftsUI.pendingCount():0;
  const views=balances||turnos?`<div class="sx-seg rq-views" role="tablist"><button type="button" role="tab" data-rq-view="bandeja" class="${S.view==='bandeja'?'on':''}">Solicitudes${pendingCount()?` · ${pendingCount()}`:''}</button>${turnos?`<button type="button" role="tab" data-rq-view="turnos" class="${S.view==='turnos'?'on':''}">Turnos<span class="sx-hide-m"> disponibles</span>${osN?` · ${osN}`:''}</button>`:''}${balances?`<button type="button" role="tab" data-rq-view="saldos" class="${S.view==='saldos'?'on':''}">Saldos<span class="sx-hide-m"> de vacaciones</span></button>`:''}</div>`:'';
  const head=`<div class="sx-head"><div><h1>${S.view==='saldos'?'Saldo de vacaciones':S.view==='turnos'?'Turnos disponibles':'Solicitudes'}</h1><p>${S.view==='turnos'
    ?'Publica turnos sin cubrir: las trabajadoras del área los ven en su portal y se ofrecen. Solo pueden ofrecerse si les cabe en su jornada y con descanso; tú eliges a quién se lo das.'
    :S.view==='saldos'
    ?'Días que le quedan a cada persona según su fecha de ingreso: 15 días hábiles por año (1,25 por mes), feriado progresivo y tope de dos períodos.'
    :admin
    ?'Vacaciones, permisos y cambios de turno que piden las jefas. Al aprobar, la ausencia o el cambio quedan registrados solos.'
    :'Pide vacaciones, permisos o cambios de turno para tu personal. El administrador las aprueba.'}</p></div><div class="sx-acts">${views}${admin&&S.view==='bandeja'?`<button type="button" class="btn primary" data-rq-new>${svg(ICON.plus)}Nueva solicitud</button>`:''}</div></div>`;
  if(S.view==='saldos'){
    el.innerHTML=`${head}${window.VacationsUI.html()}`;
  }else if(S.view==='turnos'){
    el.innerHTML=`${head}${window.OpenShiftsUI.html()}`;
  }else if(admin){
    el.innerHTML=`${head}<div class="rq-wrap">${listCard('Bandeja de solicitudes','Enviadas por las jefas de turno')}${detailHtml(selected)}</div>`;
  }else{
    const form=can('requests.create')?`<div class="sx-card"><div class="sx-ph" style="margin:0 0 4px"><div><h3>Nueva solicitud</h3><p class="sx-sub">Llega a la Bandeja del administrador para aprobar</p></div></div><div id="rqForm">${formHtml()}</div><button type="button" class="btn primary" data-rq-send style="width:100%;min-height:46px;margin-top:14px">Enviar solicitud</button></div>`:'';
    el.innerHTML=`${head}<div class="rq-chief">${form}${listCard('Mis solicitudes','Estado de lo que enviaste')}</div>${selected?detailHtml(selected):''}`;
  }
  renderModal();
  updateBadge();
}

function renderModal(){
  let ov=document.querySelector('.rq-ov');
  if(!S.modal){ov?.remove();return}
  if(!ov){ov=document.createElement('div');ov.className='sx-ov rq-ov';document.body.appendChild(ov)}
  ov.innerHTML=`<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Nueva solicitud"><h3>Nueva solicitud</h3><p>Queda pendiente para que la apruebes aquí mismo.</p><div id="rqForm">${formHtml()}</div><div class="sx-mod-acts"><button type="button" class="btn" data-rq-close>Cancelar</button><button type="button" class="btn primary" data-rq-send>Guardar solicitud</button></div></div>`;
}

function refreshForm(){
  const box=$('rqForm');if(!box)return;
  box.innerHTML=formHtml();
}

function updateBadge(){
  const badge=$('requestsNavBadge');if(!badge)return;
  const n=pendingCount();
  badge.textContent=String(n);
  badge.style.display=n?'':'none';
}

/* ---------------------------------------------------------- acciones */
function send(){
  if(!can('requests.create'))return;
  const f=S.form,C=Calc();
  const request={
    id:typeof window.safeRandomUUID==='function'?window.safeRandomUUID():crypto.randomUUID(),
    employeeId:f.employeeId,
    type:f.type,
    from:f.from,
    to:f.type==='Cambio de turno'?f.from:f.to,
    note:f.note.trim(),
    status:'pendiente',
    requestedBy:who(),
    requestedAt:new Date().toISOString()
  };
  if(f.type==='Cambio de turno'){
    if(f.swapWithId)request.swapWithId=f.swapWithId;
    else if(f.targetCode)request.targetCode=f.targetCode;
  }
  const problem=C.validate(request,today());
  if(problem){S.error=problem;const err=$('rqErr');if(err)err.textContent=problem;return}
  const emp=employee(request.employeeId);
  request.area=areaOf(emp);
  RequestModule.add(request,{save:false});
  if(typeof window.log==='function')window.log(`Solicitud de ${request.type.toLowerCase()} enviada: ${emp?.name||'Trabajador'} · ${dateRange(request)}`);
  window.save?.();
  S.form=blankForm();S.error='';S.modal=false;S.tab='pendiente';S.selected=request.id;
  render();
  notify(isAdmin()?'Solicitud guardada':'Solicitud enviada al administrador');
  if(role()==='CHIEF'){checkSaved(request.id);window.ShiftControlPush?.sendAfterSave?.('request_new',{requestId:request.id})}
}

// Sin la migración 20261219120000 el servidor no guarda lo que envía una
// jefa y la solicitud desaparece al sincronizar: se avisa en vez de callar.
function checkSaved(id){
  setTimeout(()=>{
    if(RequestModule.findById(id)||navigator.onLine===false)return;
    alert('La solicitud no quedó guardada en el servidor. Pídele al administrador que habilite «Solicitudes» en la base de datos (migración pendiente).');
  },9000);
}

function approve(id){
  if(!isAdmin())return;
  const r=RequestModule.findById(id);
  if(!r||(r.status||'pendiente')!=='pendiente')return;
  const C=Calc();
  const dates=r.type==='Cambio de turno'?[r.from]:C.datesBetween(r.from,r.to);
  if(typeof window.isClosed==='function'&&dates.some(d=>window.isClosed(d.slice(0,7))))return alert('El mes de esta solicitud está cerrado. Reábrelo en Planificación para aprobarla.');
  if(r.type==='Cambio de turno'&&r.from<today())return alert('La fecha del cambio ya pasó. Rechaza la solicitud o corrige la planificación a mano.');
  if(r.type==='Cambio de turno'&&r.peerStatus==='esperando'&&!confirm(`${nameOf(r.swapWithId)} todavía no responde si acepta el cambio.\n\n¿Aprobarlo igual?`))return;
  const name=nameOf(r.employeeId);
  if(typeof window.snapshot==='function')window.snapshot();
  const changes={status:'aprobada',decidedBy:who(),decidedAt:new Date().toISOString()};
  if(r.type==='Cambio de turno'){
    const result=applyShiftChange(r);
    if(!result.ok){dropSnapshot();return alert(result.message)}
  }else{
    if(typeof window.commitAbsenceRecord!=='function'){dropSnapshot();return alert('No se pudo registrar la ausencia. Recarga la página e inténtalo de nuevo.')}
    const result=window.commitAbsenceRecord({employeeId:r.employeeId,type:r.type,start:r.from,end:r.to,note:`Solicitud aprobada${r.note?`: ${r.note}`:''}`});
    if(!result.ok){dropSnapshot();if(result.synced===false)window.renderAll?.();return}
    changes.appliedAbsenceId=result.record.id;
  }
  RequestModule.patch(id,changes,{save:false});
  window.log?.(`Solicitud aprobada: ${r.type} de ${name} · ${dateRange(r)}`);
  window.save?.();
  window.renderAll?.();
  render();
  notify(r.type==='Cambio de turno'?'Solicitud aprobada · planificación actualizada':'Solicitud aprobada · ausencia registrada');
  window.ShiftControlPush?.sendAfterSave?.('request_answered',{requestId:id});
}

function applyShiftChange(r){
  const Planning=window.PlanningModule;
  if(!Planning)return {ok:false,message:'La planificación no está disponible.'};
  const own=Planning.find(r.employeeId,r.from);
  const newId=()=>typeof window.safeRandomUUID==='function'?window.safeRandomUUID():crypto.randomUUID();
  if(!own?.code)return {ok:false,message:`${nameOf(r.employeeId)} no tiene turno planificado el ${dmy(r.from)}.`};
  if(r.swapWithId){
    const other=Planning.find(r.swapWithId,r.from);
    if(!other?.code)return {ok:false,message:`${nameOf(r.swapWithId)} no tiene turno planificado el ${dmy(r.from)}.`};
    Planning.upsertMany([
      {id:own.id,employeeId:r.employeeId,date:r.from,code:other.code},
      {id:other.id,employeeId:r.swapWithId,date:r.from,code:own.code}
    ],{save:false});
    window.log?.(`Cambio de turno ${dmy(r.from)}: ${nameOf(r.employeeId)} pasa a ${other.code} y ${nameOf(r.swapWithId)} a ${own.code}`);
  }else{
    if(!r.targetCode)return {ok:false,message:'La solicitud no indica el turno nuevo.'};
    Planning.upsertMany([{id:own.id||newId(),employeeId:r.employeeId,date:r.from,code:r.targetCode}],{save:false});
    window.log?.(`Cambio de turno ${dmy(r.from)}: ${nameOf(r.employeeId)} pasa de ${own.code} a ${r.targetCode}`);
  }
  return {ok:true};
}

function reject(id){
  if(!isAdmin())return;
  const r=RequestModule.findById(id);
  if(!r||(r.status||'pendiente')!=='pendiente')return;
  const note=prompt('Motivo del rechazo (lo verá la jefa):','');
  if(note===null)return;
  window.snapshot?.();
  RequestModule.patch(id,{status:'rechazada',decidedBy:who(),decidedAt:new Date().toISOString(),decisionNote:note.trim()},{save:false});
  window.log?.(`Solicitud rechazada: ${r.type} de ${nameOf(r.employeeId)} · ${dateRange(r)}`);
  window.save?.();
  render();
  notify('Solicitud rechazada');
  window.ShiftControlPush?.sendAfterSave?.('request_answered',{requestId:id});
}

function cancelRequest(id){
  const r=RequestModule.findById(id);
  if(!r||(r.status||'pendiente')!=='pendiente')return;
  if(!confirm('¿Anular esta solicitud? Se borra y el administrador ya no la verá.'))return;
  window.snapshot?.();
  RequestModule.remove(id,{save:false});
  window.log?.(`Solicitud anulada: ${r.type} de ${nameOf(r.employeeId)} · ${dateRange(r)}`);
  window.save?.();
  S.selected=null;
  render();
  notify('Solicitud anulada');
}

function open(id){
  if(typeof window.showView==='function')window.showView('requests');
  const r=id?RequestModule.findById(id):null;
  if(r){S.tab=r.status||'pendiente';S.selected=id}
  S.view='bandeja';
  render();
}

// Datos de dotación para calcular el efecto de una salida (lo usa Saldos).
function ctxFor(employeeId){return ctx({employeeId})}
// Formulario de solicitud con datos ya puestos (desde Saldos).
function newRequest(prefill){
  S.form={...blankForm(),...prefill};S.error='';S.view='bandeja';
  if(isAdmin()){render();S.modal=true;renderModal()}
  else{render();setTimeout(()=>$('rqForm')?.scrollIntoView({behavior:'smooth',block:'center'}),30)}
}
function openBalance(employeeId){
  if(typeof window.showView==='function')window.showView('requests');
  window.VacationsUI?.select?.(employeeId);
  S.view='saldos';render();
}

/* ------------------------------------------------------------ eventos */
function onClick(event){
  const v=event.target.closest('[data-rq-view]');
  if(v){S.view=v.dataset.rqView;render();return}
  if(S.view==='saldos'&&event.target.closest('#requests')&&window.VacationsUI?.onClick(event))return;
  if(S.view==='turnos'&&event.target.closest('#requests')&&window.OpenShiftsUI?.onClick(event))return;
  const t=event.target.closest('button');if(!t)return;
  if(t.dataset.rqType){S.form.type=t.dataset.rqType;S.error='';refreshForm();return}
  if(t.dataset.rqTab){S.tab=t.dataset.rqTab;S.selected=null;render();return}
  if(t.dataset.rqOpen){S.selected=t.dataset.rqOpen;render();if(window.innerWidth<=1100)document.querySelector('#requestsRoot .rq-head')?.scrollIntoView({behavior:'smooth',block:'start'});return}
  if(t.hasAttribute('data-rq-new')){S.form=blankForm();S.error='';S.modal=true;renderModal();return}
  if(t.hasAttribute('data-rq-close')){S.modal=false;renderModal();return}
  if(t.hasAttribute('data-rq-send')){send();return}
  if(t.dataset.rqApprove){approve(t.dataset.rqApprove);return}
  if(t.dataset.rqReject){reject(t.dataset.rqReject);return}
  if(t.dataset.rqCancel){cancelRequest(t.dataset.rqCancel)}
}
function onField(event){
  const field=event.target.dataset?.rqF;if(!field)return;
  S.form[field]=event.target.value;
  S.error='';
  if(field==='from'&&S.form.to&&S.form.to<S.form.from)S.form.to=S.form.from;
  if(field==='from'&&!S.form.to&&S.form.type!=='Cambio de turno')S.form.to=S.form.from;
  if(event.type==='change'&&['from','swapWithId','employeeId'].includes(field)){refreshForm();return}
  const hint=$('rqHint');if(hint)hint.innerHTML=hintHtml();
  const err=$('rqErr');if(err)err.textContent='';
}

function init(){
  const section=$('requests');
  if(!section||section.dataset.rqReady)return;
  section.dataset.rqReady='1';
  root();
  document.addEventListener('click',event=>{if(event.target.closest('#requests,.rq-ov'))onClick(event)});
  document.addEventListener('input',event=>{if(event.target.closest('#requests,.rq-ov'))onField(event)});
  document.addEventListener('change',event=>{if(event.target.closest('#requests,.rq-ov'))onField(event)});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.modal){S.modal=false;renderModal()}});
  let was=false;
  const sync=()=>{
    const active=section.classList.contains('active');
    if(active&&!was)render();
    if(!active&&was&&S.modal){S.modal=false;renderModal()}
    was=active;
  };
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  // Cambios de otros usuarios (sincronización) y de otras pantallas.
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__rq){
    const wrapped=function(){
      const result=previous.apply(this,arguments);
      try{if(section.classList.contains('active')&&!document.activeElement?.closest?.('#requests,.rq-ov'))render();updateBadge()}catch(error){console.warn('[Solicitudes]',error)}
      return result;
    };
    wrapped.__rq=true;
    window.renderAll=wrapped;
  }
  setTimeout(updateBadge,0);
}

// Pendientes en la Bandeja ADMIN.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({age,jsArg})=>{
  if(!isAdmin()||!Calc())return [];
  return listFor('pendiente').map(r=>{
    const w=Calc().warnings(Calc().impact(r,ctx(r)));
    return {cat:'people',rank:w.some(x=>x.after===0)?0:1,tone:w.length?'orange':'blue',icon:'userCheck',
      title:`Solicitud de ${r.type.toLowerCase()} · ${nameOf(r.employeeId)}`,
      detail:[dateRange(r),r.requestedBy?`pide ${r.requestedBy}`:'',w.length?`deja ${w[0].after===0?'sin personal':'1 persona'} el turno ${w[0].shift} el ${dm(w[0].date)}`:'dotación sin problemas'].filter(Boolean).join(' · '),
      tag:age(r.requestedAt),
      actions:[{label:'Revisar',js:`RequestsUI.open(${jsArg(r.id)})`,primary:true}]};
  });
});

window.RequestsUI={init,render,open,ctxFor,newRequest,openBalance,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
