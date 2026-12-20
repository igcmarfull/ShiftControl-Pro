/* Portal de la trabajadora (pantalla completa, pensada para el celular).
   Se abre cuando la sesión es una cuenta del portal (rol WORKER, ver
   src/auth.js) en vez del panel: no carga el estado de la empresa. Lee solo
   lo suyo con worker_portal_data y envía solicitudes con
   worker_portal_request (migración 20261222120000_worker_portal.sql).
   Cálculos en worker-portal-calc.js. */
(function(){
'use strict';

const C=window.WorkerPortalCalc;
const S={data:null,error:'',loading:false,tab:'home',form:null,sending:false,formError:'',loadedAt:0,booted:false};
let root=null;
const COLORS={A:'#5b8def',B:'#e8875a',C:'#9b7bea',D:'#6b7280'};
const ICON={
  home:'<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
  cal:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  inbox:'<path d="M4 4h16v12H8l-4 4z"/><path d="m9 10 2 2 4-4"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  swap:'<path d="m17 3 4 4-4 4"/><path d="M3 7h18"/><path d="m7 21-4-4 4-4"/><path d="M21 17H3"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  bell:'<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  out:'<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4"/><path d="M6 12h10"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  refresh:'<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'
};
const svg=name=>`<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]||''}</svg>`;
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const initials=name=>String(name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0]).join('').toUpperCase();
const firstName=name=>String(name||'').trim().split(/\s+/)[0]||'';
const today=()=>C.iso(new Date());
const dmy=iso=>String(iso||'').slice(0,10).split('-').reverse().join('-');
const client=()=>window.ShiftControlAuth?.getClient?.();
const stateKey=()=>window.SHIFTCONTROL_CONFIG?.stateKey||'main';
const ctx=()=>window.AuthContext?.get?.()||{};

function friendly(error){
  const message=String(error?.message||error||'');
  if(error?.code==='PGRST202'||/worker_portal_/.test(message)&&/not find|does not exist/i.test(message))return 'El portal todavía no está activado en el servidor. Avisa al administrador.';
  if(/Failed to fetch|NetworkError|network/i.test(message))return 'No hay conexión. Revisa tu internet e inténtalo de nuevo.';
  return message||'No se pudo cargar tu información.';
}

/* ------------------------------------------------------------ datos */
async function load(){
  if(S.loading)return;
  S.loading=true;
  if(!S.data)render();
  try{
    const {data,error}=await client().rpc('worker_portal_data',{p_key:stateKey()});
    if(error)throw error;
    if(!data)throw new Error('Tu empresa todavía no tiene datos cargados.');
    S.data=data;S.error='';S.loadedAt=Date.now();
  }catch(error){
    S.error=friendly(error);
  }
  S.loading=false;
  render();
}

function model(){
  const d=S.data||{};
  const t=today();
  const plans=d.plans||[],absences=d.absences||[],shifts=d.shifts||{};
  const emp=d.employee||{};
  const now=new Date();
  const next=C.upcoming({plans,absences,shifts,now,limit:1})[0]||null;
  const vac=window.VacationsCalc&&emp.start?window.VacationsCalc.summary({...emp},{absences,holidays:d.holidays||[],today:t}):null;
  return {d,t,emp,plans,absences,shifts,now,next,
    week:C.week({plans,absences,shifts,today:t}),
    weeks:C.weeks({plans,absences,shifts,today:t}),
    vac,requests:d.requests||[],notices:C.notices(d.requests,t)};
}

/* ---------------------------------------------------------- pantalla */
function codeChip(code,small){
  const c=String(code||'').toUpperCase();
  if(!c)return `<i class="wp-code none${small?' sm':''}">·</i>`;
  return `<i class="wp-code${small?' sm':''}" style="background:${COLORS[c]||'#6b7280'}">${esc(c)}</i>`;
}

function heroHtml(m){
  if(!m.next){
    return `<section class="wp-hero idle"><small>Tu próximo turno</small><b>Sin turnos planificados</b><span>Cuando tu jefatura publique la planificación, aparecerá aquí.</span></section>`;
  }
  const n=m.next;
  const startDay=C.iso(n.start);
  const when=n.now?'Estás en turno':`${C.dayLabel(startDay,m.t)} · Turno ${n.code}`;
  const cd=n.now?`Terminas ${C.countdown(n.end-m.now)}`:`Entras ${C.countdown(n.start-m.now)}`;
  const area=m.emp.area?` · ${esc(m.emp.area)}`:'';
  return `<section class="wp-hero" style="--wp-hero:${COLORS[n.code]||'#6b4fd8'}"><small>${n.now?'Ahora':'Tu próximo turno'}</small><b>${esc(when)}</b><span>${esc(n.label.replace('–',' a '))}${area}${n.shift?.wraps&&!n.now?` · empieza la noche del ${esc(C.longDate(startDay))}`:''}</span><div class="wp-cd" data-wp-cd>${svg('clock')}${esc(cd)}</div></section>`;
}

function weekHtml(m){
  const L=['L','M','M','J','V','S','D'];
  const w=m.week;
  const pct=Math.min(100,Math.round(w.hours/w.limit*100));
  return `<section class="wp-card"><div class="wp-h"><b>Esta semana</b><span class="${w.over?'bad':''}">${esc(C.hoursText(w.hours).replace(' h',''))} h de ${w.limit}</span></div>
    <div class="wp-wk">${w.days.map((d,i)=>`<div class="${d.date===m.t?'on':''}${d.date<m.t?' past':''}" title="${esc(d.absence||(d.works?`Turno ${d.code} ${d.label}`:'Descanso'))}"><small>${L[i]}</small><span>${Number(d.date.slice(8))}</span>${d.absence?'<i class="wp-code abs">—</i>':codeChip(d.code||'',true)}</div>`).join('')}</div>
    <div class="wp-bar"><i style="width:${pct}%"></i></div></section>`;
}

function vacationHtml(m){
  const v=m.vac;
  if(!v||v.status==='no_start'){
    return `<div class="wp-card wp-k"><small>Vacaciones</small><b>—</b><span>Falta tu fecha de ingreso en la ficha</span></div>`;
  }
  const up=v.upcoming[0];
  return `<div class="wp-card wp-k"><small>Vacaciones</small><b>${esc(C.daysText(v.balance))}</b><span>disponibles hoy</span></div>
    <div class="wp-card wp-k"><small>Próximas</small>${up?`<b>${esc(C.shortRange(up.from,up.to))}</b><span class="ok">${esc(C.daysText(up.days))} hábiles</span>`:`<b>Ninguna</b><span>sin vacaciones programadas</span>`}</div>`;
}

function requestRow(r){
  const [label,tone]=C.statusOf(r.status);
  const icon=tone==='ok'?'check':tone==='bad'?'x':'clock';
  const what=r.type==='Cambio de turno'
    ?`Cambio de turno ${dmy(r.from)}`
    :`${r.type} ${C.shortRange(r.from,r.to)}`;
  const extra=r.type==='Cambio de turno'?(r.swapWith?`con ${r.swapWith}`:r.targetCode?`pasar a turno ${r.targetCode}`:''):'';
  const detail=r.status==='pendiente'
    ?['Esperando respuesta',extra].filter(Boolean).join(' · ')
    :[label,r.decidedAt?dmy(String(r.decidedAt).slice(0,10)):'',r.decisionNote||extra].filter(Boolean).join(' · ');
  return `<div class="wp-rq"><i class="${tone||'muted'}">${svg(icon)}</i><div><b>${esc(what)}</b><small>${esc(detail)}</small>${r.note?`<small class="wp-note">«${esc(r.note)}»</small>`:''}</div></div>`;
}

function homeHtml(m){
  const recent=m.requests.slice(0,3);
  const notices=m.notices.slice(0,3);
  return `${heroHtml(m)}${weekHtml(m)}
    <div class="wp-two">${vacationHtml(m)}</div>
    <div class="wp-acts">
      <button type="button" data-wp-new="Vacaciones">${svg('sun')}<span>Pedir<br>vacaciones</span></button>
      <button type="button" data-wp-new="Permiso">${svg('clock')}<span>Pedir<br>permiso</span></button>
      <button type="button" data-wp-new="Cambio de turno">${svg('swap')}<span>Cambiar<br>turno</span></button>
    </div>
    ${notices.length?`<section class="wp-card"><div class="wp-h"><b>Avisos</b></div>${notices.map(n=>`<div class="wp-rq"><i class="${n.ok?'ok':'bad'}">${svg(n.ok?'check':'x')}</i><div><b>${esc(`${n.type} ${n.type==='Cambio de turno'?dmy(n.from):C.shortRange(n.from,n.to)} ${n.ok?'aprobada':'rechazada'}`)}</b><small>${esc([dmy(n.when),n.note||(n.ok?(n.type==='Cambio de turno'?'Tu planificación ya cambió.':'Ya quedó registrada.'):'')].filter(Boolean).join(' · '))}</small></div></div>`).join('')}</section>`:''}
    <section class="wp-card"><div class="wp-h"><b>Mis solicitudes</b>${m.requests.length>3?'<button type="button" class="wp-lnk" data-wp-tab="requests">Ver todas</button>':''}</div>
      ${recent.length?recent.map(requestRow).join(''):'<p class="wp-empty">Todavía no has enviado solicitudes.</p>'}</section>`;
}

function shiftsHtml(m){
  const D=['dom','lun','mar','mié','jue','vie','sáb'];
  const blocks=m.weeks.map((w,i)=>{
    const first=w.days[0].date,last=w.days[6].date;
    const rows=w.days.map(d=>{
      const day=new Date(`${d.date}T12:00:00`);
      const status=d.absence?`<span class="wp-tag abs">${esc(d.absence)}</span>`
        :d.works?`<span>${esc(d.label.replace('–',' a '))}</span>`
        :d.code==='D'?'<span class="wp-muted">Descanso</span>'
        :d.code?`<span class="wp-muted">${esc(d.code)}</span>`:'<span class="wp-muted">Sin planificar</span>';
      return `<div class="wp-day${d.date===m.t?' on':''}${d.date<m.t?' past':''}"><div class="wp-dd"><small>${D[day.getDay()]}</small><b>${day.getDate()}</b></div>${d.absence?'<i class="wp-code abs">—</i>':codeChip(d.code)}<div class="wp-dt">${status}${d.works&&C.parseShift(m.shifts,d.code)?.wraps?`<small>Entras la noche anterior a las ${esc(d.label.split('–')[0])}</small>`:''}</div>${d.works?`<em>${esc(C.hoursText(d.hours))}</em>`:''}</div>`;
    }).join('');
    return `<section class="wp-card"><div class="wp-h"><b>${i===0?'Esta semana':i===1?'Próxima semana':`Semana del ${Number(first.slice(8))}`}</b><span class="${w.over?'bad':''}">${esc(C.shortRange(first,last))} · ${esc(C.hoursText(w.hours))}</span></div>${rows}</section>`;
  }).join('');
  return `<div class="wp-title"><h2>Mis turnos</h2><p>Lo que tu jefatura dejó planificado. Si algo cambia, se actualiza aquí.</p></div>${blocks}
    <div class="wp-legend">${['A','B','C'].map(c=>{const s=C.parseShift(m.shifts,c);return `<span>${codeChip(c,true)}${esc(s?s.label:'')}</span>`}).join('')}<span>${codeChip('D',true)}Descanso</span></div>`;
}

function requestsHtml(m){
  const list=m.requests;
  return `<div class="wp-title"><h2>Solicitudes</h2><p>Llegan a tu jefatura y al administrador. Aquí ves la respuesta.</p></div>
    <button type="button" class="wp-primary" data-wp-new="Vacaciones">${svg('plus')}Nueva solicitud</button>
    <section class="wp-card">${list.length?list.map(requestRow).join(''):'<p class="wp-empty">Todavía no has enviado solicitudes.</p>'}</section>
    <p class="wp-foot">Para anular una solicitud pendiente, avísale a tu jefatura.</p>`;
}

/* ---------------------------------------------------------- formulario */
function openForm(type){
  const t=today();
  S.form={type:type||'Vacaciones',from:C.addDays(t,1),to:C.addDays(t,1),note:'',swapWithId:'',targetCode:''};
  S.formError='';
  render();
  setTimeout(()=>root?.querySelector('[data-wp-sheet] input,[data-wp-sheet] select')?.focus({preventScroll:true}),30);
}

function formPreview(m){
  const f=S.form;
  if(!f.from)return '';
  if(f.type==='Cambio de turno'){
    const code=(m.plans.find(p=>p.date===f.from)||{}).code||'';
    return code?`Ese día tienes ${code==='D'?'descanso':`turno ${code}`}.`:'Ese día no tienes turno planificado.';
  }
  const to=f.to&&f.to>=f.from?f.to:f.from;
  const days=window.VacationsCalc?window.VacationsCalc.businessDays(f.from,to,m.d.holidays||[]):0;
  if(f.type==='Vacaciones'&&m.vac&&m.vac.balance!==null){
    const left=m.vac.balance-days;
    return `${C.daysText(days)} hábiles · tu saldo quedaría en ${C.daysText(left)}${left<0?' (no te alcanza)':''}.`;
  }
  return `${C.daysText(days)} hábiles.`;
}

function sheetHtml(m){
  const f=S.form;
  const types=['Vacaciones','Permiso','Cambio de turno'];
  const mates=m.d.teammates||[];
  const swap=f.type==='Cambio de turno';
  return `<div class="wp-sheet-bg" data-wp-close></div><div class="wp-sheet" role="dialog" aria-modal="true" aria-label="Nueva solicitud" data-wp-sheet>
    <div class="wp-sheet-h"><b>Nueva solicitud</b><button type="button" class="wp-x" data-wp-close aria-label="Cerrar">${svg('x')}</button></div>
    <div class="wp-seg">${types.map(t=>`<button type="button" class="${f.type===t?'on':''}" data-wp-type="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <div class="wp-fields">
      <label>${swap?'Día':'Desde'}<input type="date" data-wp-f="from" value="${esc(f.from)}" min="${esc(m.t)}"></label>
      ${swap?'':`<label>Hasta<input type="date" data-wp-f="to" value="${esc(f.to)}" min="${esc(f.from||m.t)}"></label>`}
    </div>
    ${swap?`<label class="wp-full">Cambiar con<select data-wp-f="swapWithId"><option value="">Nadie: solo cambio mi turno</option>${mates.map(p=>`<option value="${esc(p.id)}"${f.swapWithId===p.id?' selected':''}>${esc(p.name)}</option>`).join('')}</select></label>
      ${f.swapWithId?'':`<div class="wp-full"><span class="wp-lbl">Pasar a</span><div class="wp-seg sm">${['A','B','C','D'].map(c=>`<button type="button" class="${f.targetCode===c?'on':''}" data-wp-target="${c}">${c==='D'?'Descanso':`Turno ${c}`}</button>`).join('')}</div></div>`}`:''}
    <label class="wp-full">Motivo<textarea data-wp-f="note" maxlength="400" rows="2" placeholder="Opcional: lo verá tu jefatura">${esc(f.note)}</textarea></label>
    <p class="wp-prev" data-wp-prev>${esc(formPreview(m))}</p>
    ${S.formError?`<p class="wp-err" role="alert">${esc(S.formError)}</p>`:''}
    <button type="button" class="wp-primary" data-wp-send${S.sending?' disabled':''}>${S.sending?'Enviando…':'Enviar solicitud'}</button>
  </div>`;
}

async function send(){
  const f=S.form;
  if(!f||S.sending)return;
  const req={type:f.type,from:f.from,to:f.type==='Cambio de turno'?f.from:(f.to||f.from),note:f.note.trim(),swapWithId:f.type==='Cambio de turno'?f.swapWithId:'',targetCode:f.type==='Cambio de turno'&&!f.swapWithId?f.targetCode:''};
  const problem=C.validate(req,today());
  if(problem){S.formError=problem;render();return}
  S.sending=true;S.formError='';render();
  try{
    const {error}=await client().rpc('worker_portal_request',{p_key:stateKey(),p_request:req});
    if(error)throw error;
    S.form=null;S.sending=false;S.tab='requests';
    toast('Solicitud enviada. Te avisaremos aquí cuando la revisen.');
    await load();
  }catch(error){
    S.sending=false;S.formError=friendly(error);render();
  }
}

/* ---------------------------------------------------------- armado */
function toast(text){
  const el=document.createElement('div');
  el.className='wp-toast';el.textContent=text;
  document.body.appendChild(el);
  setTimeout(()=>el.classList.add('out'),3200);
  setTimeout(()=>el.remove(),3700);
}

function render(){
  if(!root)return;
  const c=ctx();
  const name=S.data?.employee?.name||c.displayName||'';
  const company=S.data?.company||c.companyName||'';
  let body;
  if(!S.data&&S.loading){
    body='<div class="wp-skel"><i></i><i></i><i></i></div>';
  }else if(!S.data){
    body=`<section class="wp-card wp-error"><b>No pudimos abrir tu portal</b><p>${esc(S.error||'Inténtalo de nuevo.')}</p><div><button type="button" class="wp-primary" data-wp-retry>${svg('refresh')}Reintentar</button><button type="button" class="wp-ghost" data-wp-logout>Cerrar sesión</button></div></section>`;
  }else{
    const m=model();
    body=S.tab==='shifts'?shiftsHtml(m):S.tab==='requests'?requestsHtml(m):homeHtml(m);
    if(S.error)body=`<div class="wp-warn">${esc(S.error)}</div>${body}`;
    body+=S.form?sheetHtml(m):'';
  }
  const tabs=[['home','Inicio','home'],['shifts','Mis turnos','cal'],['requests','Solicitudes','inbox']];
  const pending=(S.data?.requests||[]).filter(r=>r.status==='pendiente').length;
  const scroll=root.querySelector('.wp-main')?.scrollTop||0;
  root.innerHTML=`<div class="wp-app">
    <header class="wp-top"><div><small>${esc(company)}</small><h1>${S.tab==='home'?`Hola, ${esc(firstName(name)||'')}`:esc(firstName(name))}</h1></div>
      <button type="button" class="wp-av" data-wp-logout title="Cerrar sesión" aria-label="Cerrar sesión de ${esc(name)}"><span>${esc(initials(name))}</span>${svg('out')}</button></header>
    <main class="wp-main">${body}<p class="wp-foot">Solo tú ves esta información.</p></main>
    <nav class="wp-nav" aria-label="Portal">${tabs.map(([id,label,icon])=>`<button type="button" class="${S.tab===id?'on':''}" data-wp-tab="${id}" ${S.tab===id?'aria-current="page"':''}>${svg(icon)}${label}${id==='requests'&&pending?`<em>${pending}</em>`:''}</button>`).join('')}</nav>
  </div>`;
  const main=root.querySelector('.wp-main');
  if(main&&!S.form)main.scrollTop=scroll;
}

function tick(){
  if(!S.data||S.tab!=='home'||S.form||!root)return;
  const m=model();
  const el=root.querySelector('[data-wp-cd]');
  if(!el||!m.next){render();return}
  const n=m.next;
  el.innerHTML=`${svg('clock')}${esc(n.now?`Terminas ${C.countdown(n.end-m.now)}`:`Entras ${C.countdown(n.start-m.now)}`)}`;
  if((n.now&&n.end<=m.now)||(!n.now&&n.start<=m.now))render();
}

async function logout(){
  if(!confirm('¿Cerrar sesión en este equipo?'))return;
  if(typeof window.logoutShiftControl==='function'){window.logoutShiftControl();return}
  try{await window.ShiftControlAuth?.signOut()}catch(_error){}
  location.reload();
}

function onClick(event){
  const t=event.target.closest('button,[data-wp-close]');
  if(!t||!root.contains(t))return;
  if(t.dataset.wpTab){S.tab=t.dataset.wpTab;render();root.querySelector('.wp-main')?.scrollTo(0,0);return}
  if(t.dataset.wpNew!==undefined){openForm(t.dataset.wpNew);return}
  if(t.dataset.wpClose!==undefined){if(!S.sending){S.form=null;render()}return}
  if(t.dataset.wpType){S.form.type=t.dataset.wpType;S.formError='';render();return}
  if(t.dataset.wpTarget){S.form.targetCode=t.dataset.wpTarget;render();return}
  if(t.dataset.wpSend!==undefined){send();return}
  if(t.dataset.wpRetry!==undefined){load();return}
  if(t.dataset.wpLogout!==undefined){logout();return}
}

function onInput(event){
  const field=event.target.dataset?.wpF;
  if(!field||!S.form)return;
  S.form[field]=event.target.value;
  if(field==='from'&&S.form.to&&S.form.to<S.form.from)S.form.to=S.form.from;
  if(field==='swapWithId'||(field==='from'&&event.type==='change')){render();return}
  const prev=root.querySelector('[data-wp-prev]');
  if(prev&&S.data)prev.textContent=formPreview(model());
}

function boot(){
  if(!C)return;
  document.body.classList.add('worker-mode');
  document.body.classList.remove('auth-locked');
  document.body.dataset.authenticated='worker';
  if(!root){
    root=document.createElement('div');
    root.id='workerPortal';
    root.className='wp';
    document.body.appendChild(root);
    root.addEventListener('click',onClick);
    root.addEventListener('input',onInput);
    root.addEventListener('change',onInput);
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.form&&!S.sending){S.form=null;render()}});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&S.booted&&Date.now()-S.loadedAt>5*60000)load()});
    setInterval(tick,30000);
  }
  S.booted=true;
  render();
  load();
}

window.WorkerPortal={boot,load,render,state:S,model};
})();
