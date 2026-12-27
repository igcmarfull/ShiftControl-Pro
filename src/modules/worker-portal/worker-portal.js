/* Portal de la trabajadora (pantalla completa, pensada para el celular).
   Se abre cuando la sesión es una cuenta del portal (rol WORKER, ver
   src/auth.js) en vez del panel: no carga el estado de la empresa. Lee solo
   lo suyo con worker_portal_data, envía solicitudes con
   worker_portal_request y anula las pendientes con
   worker_portal_cancel_request (migraciones 20261222120000 y 20261223120000).
   La pestaña «Mi mes» (su evaluación aprobada y sus faltantes de caja) se lee
   aparte, al abrirla, con worker_portal_my_month (migración 20261228120000).
   «Turnos disponibles» (turnos sin cubrir que publica la administración) se
   leen con worker_portal_open_shifts y la trabajadora se ofrece con
   worker_portal_take_shift (migración 20261229120000). Sin esa migración la
   tarjeta no aparece.
   «Para leer y firmar» (reglamento interno, protocolo Ley Karin…) se lee
   con worker_portal_sign_docs y se acepta con worker_portal_sign_doc
   (migración 20261230120000); el PDF se abre con un enlace firmado del
   bucket sign-documents. Sin esa migración la tarjeta no aparece.
   Las rondas con QR y la reposición antes del peak están en worker-portal-extras.js, que se engancha aquí
   con window.WorkerPortalExtras (tarjetas, hojas y botones). Si ese archivo falla, el portal sigue igual.
   Cálculos en worker-portal-calc.js; estilos y los 6 temas en
   worker-portal.css. El tema se guarda en este equipo
   (shiftcontrol.portal.prefs, se conserva al cerrar sesión). */
(function(){
'use strict';

const C=window.WorkerPortalCalc;
const PREFS_KEY='shiftcontrol.portal.prefs';
const THEMES=[['a','Oscuro'],['b','Prosercom'],['c','Pase'],['d','Suave'],['e','Agenda'],['f','Cielo']];
const S={data:null,error:'',loading:false,tab:'home',sheet:null,form:null,sending:false,formError:'',loadedAt:0,booted:false,
  cal:null,day:null,shiftView:'cal',cancelling:'',answering:'',installHelp:false,push:null,pushBusy:false,prefs:readPrefs(),
  mine:null,mineState:'',mineError:'',mineAll:false,mineAt:0,
  open:[],openState:'',taking:'',takeId:'',
  signDocs:[],signState:'',signId:'',signRead:false,signing:'',
  qc:null,qcState:'',qcForm:{},qcReq:'',qcBusy:false};
let root=null;
let installEvent=null;
const darkQuery=window.matchMedia?window.matchMedia('(prefers-color-scheme: dark)'):null;
const EMOJI={morning:'☀️',afternoon:'🌇',night:'🌙',rest:'💤'};
const PART={morning:'de mañana',afternoon:'de tarde',night:'de noche',rest:''};
const WD3=['dom','lun','mar','mié','jue','vie','sáb'];
const ICON={
  home:'<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
  cal:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  inbox:'<path d="M4 4h16v12H8l-4 4z"/><path d="m9 10 2 2 4-4"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon:'<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  swap:'<path d="m17 3 4 4-4 4"/><path d="M3 7h18"/><path d="m7 21-4-4 4-4"/><path d="M21 17H3"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  out:'<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4"/><path d="M6 12h10"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  refresh:'<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  left:'<path d="m15 5-7 7 7 7"/>',
  right:'<path d="m9 5 7 7-7 7"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  phone:'<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  text:'<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
  bell:'<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  count:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  doc:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  star:'<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>'
};
const svg=name=>`<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]||''}</svg>`;
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const initials=name=>String(name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0]).join('').toUpperCase();
const firstName=name=>String(name||'').trim().split(/\s+/)[0]||'';
const cap=text=>String(text||'').charAt(0).toUpperCase()+String(text||'').slice(1);
const today=()=>C.iso(new Date());
const dmy=iso=>String(iso||'').slice(0,10).split('-').reverse().join('-');
const dayNum=iso=>Number(String(iso).slice(8,10));
const weekday=iso=>new Date(`${iso}T12:00:00`).getDay();
const hhmm=min=>`${String(Math.floor(min/60)%24).padStart(2,'0')}:${String(min%60).padStart(2,'0')}`;
const client=()=>window.ShiftControlAuth?.getClient?.();
const stateKey=()=>window.SHIFTCONTROL_CONFIG?.stateKey||'main';
const ctx=()=>window.AuthContext?.get?.()||{};

function readPrefs(){
  try{
    const p=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}')||{};
    return {theme:THEMES.some(t=>t[0]===p.theme)?p.theme:'b',follow:p.follow===true,big:p.big===true};
  }catch(_error){return {theme:'b',follow:false,big:false}}
}
function savePrefs(){try{localStorage.setItem(PREFS_KEY,JSON.stringify(S.prefs))}catch(_error){}}
const theme=()=>S.prefs.follow?(darkQuery?.matches?'a':'b'):S.prefs.theme;

function friendly(error){
  const message=String(error?.message||error||'');
  if(error?.code==='PGRST202'||/worker_portal_/.test(message)&&/not find|does not exist/i.test(message))return 'El portal todavía no está activado en el servidor. Avisa al administrador.';
  if(/Failed to fetch|NetworkError|network/i.test(message))return 'No hay conexión. Revisa tu internet e inténtalo de nuevo.';
  return message||'No se pudo cargar tu información.';
}
const missingFunction=error=>error?.code==='PGRST202'||/could not find|does not exist/i.test(String(error?.message||''));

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
  if(S.data){loadOpen();loadSign();loadQc();ext('load')}
}

// Agregados (worker-portal-extras.js). Un error en uno no rompe el portal.
const extApi=()=>({state:S,client,render,toast,esc,svg,missingFunction,friendly,model,
  openSheet:name=>{S.sheet=name;render();root?.querySelector('[data-wp-sheet]')?.focus({preventScroll:true})},closeSheet});
function ext(hook,...args){
  const out=[];
  (window.WorkerPortalExtras||[]).forEach(x=>{try{if(typeof x[hook]==='function')out.push(x[hook](extApi(),...args))}catch(error){console.error('Portal (agregado)',error)}});
  return out;
}

// Documentos para leer y firmar. Sin la función en el servidor, la tarjeta no aparece.
async function loadSign(){
  if(S.signState==='loading'||S.signState==='missing')return;
  S.signState='loading';
  try{
    const {data,error}=await client().rpc('worker_portal_sign_docs');
    if(error)throw error;
    S.signDocs=Array.isArray(data?.docs)?data.docs:[];S.signState='ok';
  }catch(error){
    S.signState=missingFunction(error)?'missing':'error';
  }
  render();
}

// Conteo rápido de tienda (migración 20261231120000). Sin la función en el servidor, la tarjeta no aparece.
const QC_KEY='shiftcontrol.portal.qc';
const QC_SHIFT={M:'mañana',T:'tarde',N:'noche'};
async function loadQc(){
  if(S.qcState==='loading'||S.qcState==='missing')return;
  S.qcState='loading';
  try{
    const {data,error}=await client().rpc('worker_portal_quick_count');
    if(error)throw error;
    if(S.qc?.slot!==data?.slot){S.qcForm={};S.qcReq=''}
    S.qc=data||null;S.qcState='ok';
  }catch(error){
    S.qcState=missingFunction(error)?'missing':'error';
  }
  render();
}
const qcDone=()=>{try{return localStorage.getItem(QC_KEY)||''}catch(_error){return ''}};
function qcShow(m){
  return S.qcState==='ok'&&S.qc?.active&&Array.isArray(S.qc.products)&&S.qc.products.length>0&&String(m?.emp?.area||'').toUpperCase()==='TIENDA';
}
function qcCard(m){
  if(!qcShow(m))return '';
  const turno=QC_SHIFT[String(S.qc.slot||'').slice(-1)]||'';
  if(qcDone()===S.qc.slot)return `<section class="wp-card wp-qc-done"><span>${svg('check')}</span><div><b>Conteo rápido enviado</b><small>Ya se contó el turno de ${esc(turno)}. ¡Gracias!</small></div></section>`;
  const n=S.qc.products.length;
  return `<section class="wp-card wp-offers wp-qc"><div class="wp-h"><b>Conteo rápido</b><span>Turno de ${esc(turno)}</span></div>
    <div class="wp-offer"><div class="wp-offer-t"><span class="wp-sign-i">${svg('count')}</span><div><b>${n===1?'1 producto':`${n} productos`} para contar</b><small>Cuenta lo que hay en el estante al recibir el turno. Toma un minuto.</small></div></div>
    <button type="button" class="wp-primary" data-wp-open="qc">${svg('count')}Contar</button></div></section>`;
}
function qcHtml(){
  const list=S.qc?.products||[];
  if(!list.length)return '<p class="wp-sub">No hay productos para contar ahora.</p>';
  const ready=list.every(p=>S.qcForm[p.id]!==undefined&&S.qcForm[p.id]!=='');
  return `<p class="wp-hint">Cuenta lo que ves, sin mirar el sistema. Si no queda ninguno, pon 0.</p>
    <div class="wp-qc-list">${list.map(p=>{const v=S.qcForm[p.id]??'';return `<div class="wp-qc-row"><div><b>${esc(p.name)}</b><small>${esc([p.inventory,p.unit].filter(Boolean).join(' · '))}</small></div>
      <div class="wp-qc-step"><button type="button" data-wp-qc-step="-1" data-id="${esc(p.id)}" aria-label="Uno menos de ${esc(p.name)}">−</button><input type="number" min="0" max="999999" step="1" inputmode="numeric" data-wp-qc="${esc(p.id)}" value="${esc(v)}" placeholder="—" aria-label="Cantidad de ${esc(p.name)}"><button type="button" data-wp-qc-step="1" data-id="${esc(p.id)}" aria-label="Uno más de ${esc(p.name)}">+</button></div></div>`}).join('')}</div>
    <div class="wp-offer-b"><button type="button" class="wp-ghost" data-wp-close>Después</button><button type="button" class="wp-primary" data-wp-qc-send${!ready||S.qcBusy?' disabled':''}>${svg('check')}${S.qcBusy?'Enviando…':'Enviar conteo'}</button></div>`;
}
function qcStep(id,step){
  const cur=Number(S.qcForm[id]);
  const next=Math.max(0,Math.min(999999,(Number.isFinite(cur)&&S.qcForm[id]!==''&&S.qcForm[id]!==undefined?cur:0)+step));
  S.qcForm[id]=String(next);
  render();
}
async function sendQc(){
  const list=S.qc?.products||[];
  if(S.qcBusy||!list.length)return;
  const lines=list.map(p=>({product_id:p.id,qty:Number(S.qcForm[p.id])}));
  if(lines.some(l=>!Number.isInteger(l.qty)||l.qty<0||l.qty>999999)){toast('Revisa las cantidades: solo números enteros desde 0.');return}
  if(!S.qcReq)S.qcReq=crypto.randomUUID?crypto.randomUUID():'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
  S.qcBusy=true;render();
  try{
    const {data,error}=await client().rpc('worker_portal_quick_count_submit',{p_request_id:S.qcReq,p_lines:lines});
    if(error)throw error;
    try{localStorage.setItem(QC_KEY,data?.slot||S.qc.slot)}catch(_error){}
    S.qcBusy=false;S.qcForm={};S.qcReq='';S.sheet=null;
    render();
    toast('Listo. Tu conteo quedó guardado.');
  }catch(error){
    S.qcBusy=false;render();
    toast(missingFunction(error)?'Esta opción todavía no está activa en el servidor. Avísale a tu jefatura.':friendly(error));
  }
}

// Turnos disponibles de mi área. Sin la función en el servidor, la tarjeta no aparece.
async function loadOpen(){
  if(S.openState==='loading'||S.openState==='missing')return;
  S.openState='loading';
  try{
    const {data,error}=await client().rpc('worker_portal_open_shifts',{p_key:stateKey()});
    if(error)throw error;
    S.open=Array.isArray(data?.shifts)?data.shifts:[];S.openState='ok';
  }catch(error){
    S.openState=missingFunction(error)?'missing':'error';
  }
  render();
}

// «Mi mes»: se pide al abrir la pestaña. Si el servidor no tiene la función, la pestaña lo dice y nada más cambia.
async function loadMine(){
  if(S.mineState==='loading')return;
  S.mineState='loading';S.mineError='';
  if(S.tab==='mine')render();
  try{
    const {data,error}=await client().rpc('worker_portal_my_month',{p_key:stateKey()});
    if(error)throw error;
    S.mine=data||{evaluations:[],shortages:[]};S.mineState='ok';S.mineAt=Date.now();
  }catch(error){
    S.mineState=missingFunction(error)?'missing':'error';
    S.mineError=S.mineState==='missing'?'':friendly(error);
  }
  if(S.tab==='mine')render();
}

function model(){
  const d=S.data||{};
  const t=today();
  const plans=d.plans||[],absences=d.absences||[],shifts=d.shifts||{},holidays=d.holidays||[];
  const emp=d.employee||{};
  const now=new Date();
  const list=C.upcoming({plans,absences,shifts,now,limit:6});
  const vac=window.VacationsCalc&&emp.start?window.VacationsCalc.summary({...emp},{absences,holidays,today:t}):null;
  const dates=plans.map(p=>p.date).filter(Boolean).sort();
  const range=d.range&&d.range.from?d.range:{from:dates[0]||t,to:dates[dates.length-1]||t};
  return {d,t,emp,plans,absences,shifts,holidays,now,list,next:list[0]||null,after:list[1]||null,range,crew:d.crew||{},
    week:C.week({plans,absences,shifts,today:t}),
    weeks:C.weeks({plans,absences,shifts,today:t}),
    vac,requests:(d.requests||[]).map(r=>d.swapStatus&&d.swapStatus[r.id]?{...r,...d.swapStatus[r.id]}:r),notices:C.notices(d.requests,t),
    offers:Array.isArray(d.offers)?d.offers:[]};
}

/* ------------------------------------------------------- piezas comunes */
function markOf(m,d){
  if(d.absence){
    const vac=/vac/i.test(d.absence);
    return {k:'V',letter:vac?'V':String(d.absence).charAt(0).toUpperCase(),emoji:vac?'🏖️':'📝'};
  }
  const code=d.code||'';
  if(!code)return {k:'',letter:'',emoji:''};
  if(code==='D')return {k:'D',letter:'D',emoji:EMOJI.rest};
  const shift=C.parseShift(m.shifts,code);
  return {k:code,letter:code,emoji:EMOJI[C.skyOf(shift)]||''};
}
function mark(m,d){
  const k=markOf(m,d);
  if(!k.letter)return '<i class="mk none"></i>';
  return `<i class="mk k-${k.k}" data-e="${k.emoji}">${esc(k.letter)}</i>`;
}
function chip(code,small){
  const c=String(code||'').toUpperCase();
  return `<i class="wp-code k-${esc(c||'none')}${small?' sm':''}">${esc(c||'·')}</i>`;
}

// Datos del próximo turno (o del que está en curso).
function heroInfo(m){
  const n=m.next;
  if(!n)return null;
  const startDay=C.iso(n.start);
  const ms=n.now?n.end-m.now:n.start-m.now;
  const ck=C.clock(ms);
  const lab=C.dayLabel(startDay,m.t);
  const sky=C.skyOf(n.shift);
  const dayText=lab==='Hoy'||lab==='Mañana'?`${lab} ${WD3[weekday(startDay)]} ${dayNum(startDay)}`:cap(lab);
  return {n,ck,ms,sky,startDay,dayText,lab,
    frac:C.ringFraction(n,m.now),
    label:n.label.replace('–',' a '),
    startTime:hhmm(n.shift.start),endTime:hhmm(n.shift.end),
    cdText:n.now?`Sales en ${ck.text}`:`Entras en ${ck.text}`,
    part:PART[sky]||'',
    nightNote:n.shift.wraps&&!n.now&&startDay!==n.date?`empieza la noche del ${C.longDate(startDay)}`:''};
}

function ring(frac,inner,cls){
  const r=34,len=2*Math.PI*r;
  return `<div class="wp-ring${cls?` ${cls}`:''}"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="${r}" class="tr"/><circle cx="40" cy="40" r="${r}" class="pr" stroke-dasharray="${len.toFixed(1)}" stroke-dashoffset="${(len*(1-frac)).toFixed(1)}"/></svg><div>${inner}</div></div>`;
}

function weekStrip(m){
  const L=['L','M','M','J','V','S','D'];
  return `<div class="wp-wk">${m.week.days.map((d,i)=>`<div class="${d.date===m.t?'on':''}${d.date<m.t?' past':''}" title="${esc(d.absence||(d.works?`Turno ${d.code} ${d.label}`:d.code==='D'?'Descanso':'Sin planificar'))}"><small>${L[i]}</small><span>${dayNum(d.date)}</span>${mark(m,d)}</div>`).join('')}</div>`;
}
function weekCard(m,title){
  const w=m.week;
  const pct=Math.min(100,Math.round(w.hours/w.limit*100));
  return `<section class="wp-card wp-week"><div class="wp-h"><b>${esc(title||'Esta semana')}</b><span class="${w.over?'bad':''}">${esc(C.hoursText(w.hours).replace(' h',''))} de ${w.limit} h</span></div>${weekStrip(m)}<div class="wp-bar"><i style="width:${pct}%"></i></div></section>`;
}

function vacUp(m){return m.vac&&m.vac.status!=='no_start'?m.vac.upcoming[0]:null}
function vacCards(m){
  const v=m.vac;
  if(!v||v.status==='no_start'){
    return `<div class="wp-card wp-k k-vac"><small>Vacaciones</small><b>—</b><span>Falta tu fecha de ingreso en la ficha</span></div><div class="wp-card wp-k k-up"><small>Próximas</small><b>—</b><span>sin datos</span></div>`;
  }
  const up=vacUp(m);
  return `<button type="button" class="wp-card wp-k k-vac" data-wp-open="vac"><small>Vacaciones${svg('right')}</small><b>${esc(C.daysText(v.balance))}</b><span>disponibles</span></button>
    <div class="wp-card wp-k k-up"><small>Próximas</small>${up?`<b>${esc(C.shortRange(up.from,up.to))}</b><span class="ok">${esc(C.daysText(up.days))} hábiles</span>`:'<b>Ninguna</b><span>sin vacaciones programadas</span>'}</div>`;
}
function vacWide(m){
  const v=m.vac;
  if(!v||v.status==='no_start')return `<div class="wp-card wp-vacw"><b>—</b><div><span>Vacaciones</span><em class="muted">Falta tu fecha de ingreso en la ficha</em></div></div>`;
  const up=vacUp(m);
  return `<button type="button" class="wp-card wp-vacw" data-wp-open="vac"><b>${esc(String(Math.round(v.balance*10)/10).replace('.',','))}<small>${Math.abs(v.balance-1)<0.001?'día':'días'}</small></b><div><span>de vacaciones disponibles</span>${up?`<em>${esc(C.shortRange(up.from,up.to))} programadas</em>`:'<em class="muted">Toca para ver el detalle</em>'}</div>${svg('right')}</button>`;
}

function acts(){
  return `<div class="wp-acts">
    <button type="button" data-wp-new="Vacaciones"><i>${svg('sun')}</i><span>Vacaciones</span></button>
    <button type="button" data-wp-new="Permiso"><i>${svg('clock')}</i><span>Permiso</span></button>
    <button type="button" data-wp-new="Cambio de turno"><i>${svg('swap')}</i><span>Cambio</span></button>
  </div>`;
}

function noticesCard(m){
  const list=m.notices.slice(0,3);
  if(!list.length)return '';
  return `<section class="wp-card wp-notices"><div class="wp-h"><b>Avisos</b><span>${list.length===1?'1 nuevo':`${list.length} nuevos`}</span></div>${list.map(n=>`<div class="wp-rq"><i class="${n.ok?'ok':'bad'}">${svg(n.ok?'check':'x')}</i><div><b>${esc(`${n.type} ${n.type==='Cambio de turno'?dmy(n.from):C.shortRange(n.from,n.to)} ${n.ok?'aprobada':'rechazada'}`)}</b><small>${esc([dmy(n.when),n.note||(n.ok?(n.type==='Cambio de turno'?'Tu planificación ya cambió.':'Ya quedó registrada.'):'')].filter(Boolean).join(' · '))}</small></div></div>`).join('')}</section>`;
}

function requestRow(r){
  const [label,tone]=C.statusOf(r.status||'pendiente');
  const pending=(r.status||'pendiente')==='pendiente';
  const icon=tone==='ok'?'check':tone==='bad'?'x':'clock';
  const what=r.type==='Cambio de turno'?`Cambio de turno ${dmy(r.from)}`:`${r.type} ${C.shortRange(r.from,r.to)}`;
  const extra=r.type==='Cambio de turno'?(r.swapWith?`con ${r.swapWith}`:r.targetCode?`pasar a ${r.targetCode==='D'?'descanso':`turno ${r.targetCode}`}`:''):'';
  const mate=firstName(r.swapWith||'tu compañera');
  const peer=r.peerStatus==='esperando'?`Esperando a que ${mate} acepte`:r.peerStatus==='aceptado'?`${mate} aceptó · falta tu jefatura`:'';
  const detail=pending
    ?[peer||'Esperando respuesta',peer?'':extra].filter(Boolean).join(' · ')
    :[label,r.decidedAt?dmy(String(r.decidedAt).slice(0,10)):'',r.decisionNote||extra].filter(Boolean).join(' · ');
  const busy=S.cancelling&&S.cancelling===r.id;
  return `<div class="wp-rq"><i class="${tone||'muted'}">${svg(icon)}</i><div><b>${esc(what)}</b><small>${esc(detail)}</small>${r.note?`<small class="wp-note">«${esc(r.note)}»</small>`:''}${pending&&r.id?`<button type="button" class="wp-cancel" data-wp-cancel="${esc(r.id)}"${busy?' disabled':''}>${svg('x')}${busy?'Anulando…':'Anular'}</button>`:''}</div>${pending?'<em class="wp-st warn">Pendiente</em>':''}</div>`;
}
// Cambios de turno que me ofrecen compañeras (migración 20261226120000).
function offersCard(m){
  const list=m.offers.filter(o=>o&&o.id);
  if(!list.length)return '';
  const name=c=>{const x=String(c||'').toUpperCase();return x==='D'?'descanso':x?`turno ${x}`:'sin turno'};
  const time=c=>{const sh=C.parseShift(m.shifts,String(c||'').toUpperCase());return sh?` (${sh.label})`:''};
  return `<section class="wp-card wp-offers"><div class="wp-h"><b>Te ofrecen un cambio</b><span>${list.length===1?'1 por responder':`${list.length} por responder`}</span></div>${list.map(o=>{
    const busy=S.answering===o.id;
    const waiting=o.peerStatus==='aceptado';
    return `<div class="wp-offer"><div class="wp-offer-t">${chip(o.theirCode)}<i class="wp-offer-x">${svg('swap')}</i>${chip(o.myCode)}<div><b>${esc(firstName(o.from||'Una compañera'))} · ${esc(cap(C.longDate(o.date)))}</b><small>Te da su ${esc(name(o.theirCode)+time(o.theirCode))} y toma tu ${esc(name(o.myCode)+time(o.myCode))}.</small>${o.note?`<small class="wp-note">«${esc(o.note)}»</small>`:''}</div></div>
      ${waiting?'<p class="wp-offer-ok">Aceptaste. Falta que lo apruebe tu jefatura: tu turno cambia cuando lo apruebe.</p>'
        :`<div class="wp-offer-b"><button type="button" class="wp-ghost" data-wp-swap="${esc(o.id)}" data-wp-ans="no"${busy?' disabled':''}>No puedo</button><button type="button" class="wp-primary" data-wp-swap="${esc(o.id)}" data-wp-ans="si"${busy?' disabled':''}>${svg('check')}${busy?'Enviando…':'Acepto'}</button></div>`}</div>`;
  }).join('')}</section>`;
}
// Turnos disponibles (migración 20261229120000).
function openShiftLine(o,m){
  const sh=C.parseShift(m.shifts,String(o.code||'').toUpperCase());
  const start=sh?(sh.wraps?`empieza el ${C.longDate(C.addDays(o.date,-1))} a las ${sh.label.slice(0,5)}`:sh.label):'';
  return {sh,title:`${cap(C.longDate(o.date))}`,sub:`Turno ${esc(o.code)}${sh?` · ${esc(sh.label)}`:''}${sh&&sh.wraps?` · ${esc(start)}`:''}`};
}
function openCard(m){
  if(S.openState!=='ok')return '';
  const list=S.open.filter(o=>o&&o.id);
  if(!list.length)return '';
  const rank=o=>o.assignedToMe?0:o.mine?2:o.reason?3:1;
  const sorted=list.slice().sort((a,b)=>rank(a)-rank(b)||String(a.date).localeCompare(String(b.date)));
  const can=list.filter(o=>!o.reason&&!o.mine&&!o.assignedToMe&&!o.declined).length;
  const head=can?`${can===1?'1 puedes tomar':`${can} puedes tomar`}`:list.some(o=>o.assignedToMe)?'tienes uno asignado':list.some(o=>o.mine)?'esperando respuesta':'ninguno te calza';
  return `<section class="wp-card wp-offers wp-open"><div class="wp-h"><b>Turnos disponibles</b><span>${esc(head)}</span></div>${sorted.slice(0,5).map(o=>{
    const l=openShiftLine(o,m);
    const busy=S.taking===o.id;
    let foot;
    if(o.assignedToMe)foot=o.auto?'<p class="wp-offer-ok ok">Es tuyo: lo tomaste primero. Tu jefatura ya sabe.</p>':'<p class="wp-offer-ok ok">Es tuyo: ya quedó en tu planificación.</p>';
    else if(o.mine)foot=`<div class="wp-open-b"><p class="wp-offer-ok">Te ofreciste. Tu jefatura elige y te avisamos.</p><button type="button" class="wp-ghost" data-wp-drop="${esc(o.id)}"${busy?' disabled':''}>${busy?'…':'Retirarme'}</button></div>`;
    else if(o.reason)foot=`<p class="wp-open-no">${svg('x')}${esc(o.reason)}</p>`;
    else if(o.declined)foot=`<div class="wp-open-b"><p class="wp-offer-ok">Avisaste que esta vez no puedes.</p><button type="button" class="wp-ghost" data-wp-take="${esc(o.id)}"${busy?' disabled':''}>Sí puedo</button></div>`;
    else foot=`<div class="wp-open-yn"><button type="button" class="wp-ghost" data-wp-decline="${esc(o.id)}"${busy?' disabled':''}>Esta vez no puedo</button><button type="button" class="wp-primary" data-wp-take="${esc(o.id)}"${busy?' disabled':''}>${svg(o.mode==='first'?'check':'plus')}${o.mode==='first'?'Tomo el turno':'Lo quiero'}</button></div>`;
    const others=o.takers&&!o.mine&&!o.assignedToMe&&o.mode!=='first'?`<small>${o.takers===1?'1 compañera ya se ofreció':`${o.takers} compañeras ya se ofrecieron`}</small>`:'';
    const extra=!o.assignedToMe&&!o.reason?[o.amount?`<em class="wp-open-pay">${esc(money(o.amount))}</em>`:'',o.mode==='first'?'<em class="wp-open-first">La primera que acepta se lo queda</em>':'',o.fits?'<em class="wp-open-fit">Calza con tu banco</em>':''].filter(Boolean).join(''):'';
    return `<div class="wp-offer${o.reason&&!o.mine?' off':''}"><div class="wp-offer-t">${chip(o.code)}<div><b>${esc(l.title)}</b><small>${l.sub}</small>${extra?`<span class="wp-open-tags">${extra}</span>`:''}${o.note?`<small class="wp-note">«${esc(o.note)}»</small>`:''}${others}</div></div>${foot}</div>`;
  }).join('')}</section>`;
}
function takeHtml(m){
  const o=S.open.find(x=>x.id===S.takeId);
  if(!o)return '<p class="wp-sub">Ese turno ya no está disponible.</p>';
  const l=openShiftLine(o,m);
  const busy=S.taking===o.id;
  const first=o.mode==='first';
  const pay=o.amount?`<li>${svg('check')}<span>Se paga ${esc(money(o.amount))} como jornada adicional.</span></li>`:'';
  return `<div class="wp-take">${chip(o.code)}<div><b>${esc(l.title)}</b><small>${l.sub}</small></div></div>
    <ul class="wp-take-l">${pay}
    ${first?`<li>${svg('users')}<span>La primera que acepta se lo queda: si confirmas, el turno es tuyo al tiro.</span></li>
    <li>${svg('cal')}<span>Después de tomarlo, si no puedes ir, habla con tu jefatura.</span></li>`
    :`<li>${svg('users')}<span>Pueden ofrecerse otras compañeras: tu jefatura elige y te avisamos.</span></li>
    <li>${svg('cal')}<span>Si te lo dan, aparece en tus turnos. Hasta entonces puedes retirarte.</span></li>`}</ul>
    <div class="wp-offer-b"><button type="button" class="wp-ghost" data-wp-close>Ahora no</button><button type="button" class="wp-primary" data-wp-take-ok="${esc(o.id)}"${busy?' disabled':''}>${svg('check')}${busy?'Enviando…':first?'Tomo el turno':'Me ofrezco'}</button></div>`;
}
// «Esta vez no puedo» (migración 20270129120000). Sin la función, avisa y nada más cambia.
async function declineShift(id){
  if(!id||S.taking)return;
  S.taking=id;render();
  try{
    const {error}=await client().rpc('worker_portal_decline_shift',{p_key:stateKey(),p_id:id});
    if(error)throw error;
    S.open=S.open.map(o=>o.id===id?{...o,declined:true}:o);
    toast('Listo. Gracias por avisar.');
  }catch(error){toast(missingFunction(error)?'Esta opción todavía no está activa en el servidor.':friendly(error))}
  S.taking='';render();
}
async function takeShift(id,take){
  if(!id||S.taking)return;
  if(!take&&!confirm('¿Retirarte de este turno?'))return;
  S.taking=id;render();
  try{
    const {data,error}=await client().rpc('worker_portal_take_shift',{p_key:stateKey(),p_id:id,p_take:take});
    if(error)throw error;
    const mineNow=take&&data?.status==='asignado'&&data?.assignedToMe;
    if(take)window.ShiftControlPush?.send?.(mineNow?'open_shift_assigned':'open_shift_taken',{shiftId:id});
    S.open=S.open.map(o=>o.id===id&&data?{...o,...data,declined:false}:o);
    S.taking='';
    if(S.sheet==='take'){S.sheet=null;S.takeId=''}
    toast(mineNow?'¡Listo! El turno es tuyo. Le avisamos a tu jefatura.':take?'Listo. Le avisamos a tu jefatura.':'Listo. Te retiraste de ese turno.');
    S.openState='ok';loadOpen();
  }catch(error){
    S.taking='';
    if(S.sheet==='take'){S.sheet=null;S.takeId=''}
    render();
    toast(missingFunction(error)?'Esta opción todavía no está activa en el servidor. Avísale a tu jefatura.':friendly(error));
    loadOpen();
  }
}

// Documentos para leer y firmar (migración 20261230120000).
function signCard(){
  if(S.signState!=='ok')return '';
  const pending=S.signDocs.filter(d=>d&&d.id&&!d.signed_at&&d.active!==false);
  if(!pending.length)return '';
  return `<section class="wp-card wp-offers wp-sign"><div class="wp-h"><b>Para leer y firmar</b><span>${pending.length===1?'1 documento':`${pending.length} documentos`}</span></div>${pending.map(d=>`
    <div class="wp-offer"><div class="wp-offer-t"><span class="wp-sign-i">${svg('doc')}</span><div><b>${esc(d.title)}</b><small>Publicado el ${esc(dmy(d.created_at))}. Léelo y confirma con «Leí y acepto».</small></div></div>
    <button type="button" class="wp-primary" data-wp-sign="${esc(d.id)}">${svg('doc')}Leer</button></div>`).join('')}</section>`;
}
function signedCard(){
  if(S.signState!=='ok')return '';
  const done=S.signDocs.filter(d=>d&&d.signed_at);
  if(!done.length)return '';
  return `<section class="wp-card wp-sign-done"><div class="wp-h"><b>Documentos que aceptaste</b><span>${done.length}</span></div>${done.map(d=>`
    <div class="wp-sign-row"><span>${svg('check')}</span><div><b>${esc(d.title)}</b><small>Aceptado el ${esc(stamp(d.signed_at))}</small></div>${d.file_path?`<button type="button" class="wp-ghost" data-wp-pdf="${esc(d.id)}">Ver</button>`:''}</div>`).join('')}</section>`;
}
const stamp=iso=>{const d=new Date(iso);return `${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()} a las ${hhmm(d.getHours()*60+d.getMinutes())}`};
function signHtml(){
  const d=S.signDocs.find(x=>x.id===S.signId);
  if(!d)return '<p class="wp-sub">Ese documento ya no está disponible.</p>';
  if(d.signed_at)return `<p class="wp-offer-ok ok">Ya lo aceptaste el ${esc(stamp(d.signed_at))}.</p>`;
  const busy=S.signing===d.id;
  return `<div class="wp-sign-doc"><b>${esc(d.title)}</b>${d.description?`<p>${esc(d.description)}</p>`:''}
    <button type="button" class="wp-ghost wp-sign-open" data-wp-pdf="${esc(d.id)}">${svg('doc')}Abrir el documento (PDF)</button></div>
    <button type="button" class="wp-sign-chk${S.signRead?' on':''}" role="checkbox" aria-checked="${S.signRead}" data-wp-read><i>${svg('check')}</i><span>Leí el documento completo y entendí lo que dice.</span></button>
    <p class="wp-hint">Al aceptar queda registrado tu nombre, la fecha y la hora. Si tienes dudas, pregúntale a tu jefatura antes de aceptar.</p>
    <div class="wp-offer-b"><button type="button" class="wp-ghost" data-wp-close>Después</button><button type="button" class="wp-primary" data-wp-sign-ok="${esc(d.id)}"${!S.signRead||busy?' disabled':''}>${svg('check')}${busy?'Guardando…':'Leí y acepto'}</button></div>`;
}
async function openSignPdf(id){
  const d=S.signDocs.find(x=>x.id===id);
  if(!d?.file_path)return;
  const win=window.open('','_blank');
  try{
    const {data,error}=await client().storage.from('sign-documents').createSignedUrl(d.file_path,600);
    if(error||!data?.signedUrl)throw error||new Error('sin enlace');
    if(win)win.location.href=data.signedUrl;else window.location.href=data.signedUrl;
  }catch(error){
    if(win)win.close();
    toast('No se pudo abrir el documento. Inténtalo de nuevo.');
  }
}
async function signDoc(id){
  if(!id||S.signing||!S.signRead)return;
  S.signing=id;render();
  try{
    const {data,error}=await client().rpc('worker_portal_sign_doc',{p_id:id});
    if(error)throw error;
    S.signDocs=S.signDocs.map(d=>d.id===id?{...d,signed_at:data?.signed_at||new Date().toISOString()}:d);
    S.signing='';S.sheet=null;S.signId='';S.signRead=false;
    render();
    toast('Listo. Quedó registrado que lo leíste y aceptaste.');
  }catch(error){
    S.signing='';render();
    toast(missingFunction(error)?'Esta opción todavía no está activa en el servidor. Avísale a tu jefatura.':friendly(error));
    S.signState='';loadSign();
  }
}

async function answerSwap(id,accept){
  if(!id||S.answering)return;
  if(!accept&&!confirm('¿Avisarle que no puedes hacer el cambio?'))return;
  S.answering=id;render();
  try{
    const {error}=await client().rpc('worker_portal_swap_answer',{p_key:stateKey(),p_id:id,p_accept:accept});
    if(error)throw error;
    window.ShiftControlPush?.send?.('swap_answered',{requestId:id});
    S.answering='';
    toast(accept?'Listo. Le avisamos a tu compañera y a tu jefatura.':'Listo. Le avisamos que no puedes.');
    await load();
  }catch(error){
    S.answering='';render();
    toast(missingFunction(error)?'Esta opción todavía no está activa en el servidor. Avísale a tu jefatura.':friendly(error));
  }
}

function recentCard(m){
  const recent=m.requests.slice(0,3);
  const pending=m.requests.filter(r=>(r.status||'pendiente')==='pendiente').length;
  return `<section class="wp-card"><div class="wp-h"><b>Mis solicitudes</b>${m.requests.length>3?'<button type="button" class="wp-lnk" data-wp-tab="requests">Ver todas</button>':pending?`<span>${pending===1?'1 pendiente':`${pending} pendientes`}</span>`:''}</div>
    ${recent.length?recent.map(requestRow).join(''):'<p class="wp-empty">Todavía no has enviado solicitudes.</p>'}</section>`;
}
function idleHero(){
  return `<section class="wp-hero idle"><small>Tu próximo turno</small><b>Sin turnos planificados</b><span>Cuando tu jefatura publique la planificación, aparecerá aquí.</span></section>`;
}

/* ------------------------------------------------- inicio, por tema */
function homeA(m){
  const h=heroInfo(m);
  const area=m.emp.area?` · ${esc(m.emp.area)}`:'';
  const hero=h?`<section class="wp-hero k-${h.n.code}">${ring(h.frac,`<small>${h.n.now?'Sales en':'Entras en'}</small><b data-wp-cd>${esc(h.ck.text)}</b>`)}<div class="wp-hero-t"><small>${h.n.now?'En turno ahora':'Tu próximo turno'}</small><b>${esc(h.n.now?`Turno ${h.n.code}`:`${h.dayText} · ${h.n.code}`)}</b><span>${esc(h.label)}${area}</span>${h.nightNote?`<span class="wp-hero-n">${esc(h.nightNote)}</span>`:''}</div></section>`:idleHero();
  return `${hero}${weekCard(m)}<div class="wp-two">${vacCards(m)}</div>${acts()}${noticesCard(m)}${recentCard(m)}`;
}

function homeB(m){
  const h=heroInfo(m);
  let hero=idleHero();
  if(h){
    const nx=h.n.now?m.after:null;
    const nxInfo=nx?(()=>{const day=C.iso(nx.start);const lab=C.dayLabel(day,m.t);return `${chip(nx.code,true)}<span>Próximo: <b>${esc(lab==='Hoy'||lab==='Mañana'?`${lab.toLowerCase()} ${WD3[weekday(day)]} ${dayNum(day)}`:lab)}</b> · ${esc(hhmm(nx.shift.start))}</span>`})():'';
    hero=`<section class="wp-card wp-heroB${h.n.now?' now':''}">
      <div class="wp-heroB-r">${ring(h.frac,`<b data-wp-cd>${esc(h.ck.text)}</b><small>${h.n.now?'para salir':'para entrar'}</small>`)}
        <div><small class="wp-tag${h.n.now?' live':''}">${h.n.now?'<i></i>En turno ahora':'Tu próximo turno'}</small><b>Turno ${esc(h.n.code)} · ${esc(h.n.label)}</b><span>${esc(h.n.now?cap(C.longDate(h.n.date)):h.dayText+(h.part?` · turno ${h.part}`:''))}</span>${h.nightNote?`<span class="wp-hero-n">${esc(cap(h.nightNote))}</span>`:''}</div></div>
      ${nxInfo?`<div class="wp-heroB-f">${nxInfo}</div>`:''}</section>`;
  }
  return `${hero}${weekCard(m)}${vacWide(m)}${acts()}${noticesCard(m)}${recentCard(m)}`;
}

function homeC(m){
  const h=heroInfo(m);
  let hero=idleHero();
  if(h){
    const min=Math.max(0,Math.round(h.ms/60000));
    const H=Math.floor(min/60),M=min%60;
    const boxes=H>=48?[[Math.floor(H/24),'días'],[H%24,'horas']]:[[String(H).padStart(2,'0'),'horas'],[String(M).padStart(2,'0'),'min']];
    hero=`<section class="wp-ticket"><div class="tk-top"><small>${h.n.now?'En turno · sales en':'Próximo turno'}${m.emp.area?` · ${esc(m.emp.area)}`:''}</small><div class="tk-row"><b>${esc(h.n.code)}</b><span>${esc(h.n.now?'Hoy':h.dayText)}<br>${esc(h.startTime)} → ${esc(h.endTime)}</span></div></div>
      <div class="tk-cut"></div>
      <div class="tk-boxes" data-wp-cd>${boxes.map(([v,l])=>`<div><b>${esc(v)}</b><small>${l}</small></div>`).join('')}<div><b>${esc(C.hoursText(h.n.hours))}</b><small>duración</small></div></div></section>`;
  }
  const mon=monthOf(m,m.t.slice(0,4)*1,m.t.slice(5,7)*1-1);
  const start=m.week.days[0].date;
  const days=Array.from({length:14},(_,i)=>C.dayInfo({plans:m.plans,absences:m.absences,shifts:m.shifts,date:C.addDays(start,i)}));
  const heat=`<section class="wp-card wp-heat"><div class="wp-h"><b>${esc(cap(C.MONTHS[mon.month]))}</b><span>${mon.summary.shifts} turnos · ${esc(C.hoursText(mon.summary.hours))}</span></div>
    <div class="wp-heat-g">${days.map(d=>{const k=markOf(m,d);return `<i class="${k.k&&k.k!=='D'?`k-${k.k}`:'off'}${d.date===m.t?' on':''}${d.date<m.t?' past':''}" title="${esc(C.longDate(d.date))}">${esc(k.k&&k.k!=='D'?k.letter:String(dayNum(d.date)))}</i>`}).join('')}</div></section>`;
  const max=Math.max(8,...m.week.days.map(d=>d.hours));
  const bars=`<div class="wp-card wp-k wp-hbars"><small>Horas<em>semana</em></small><div>${m.week.days.map(d=>`<i class="${d.date===m.t?'on':''}" style="height:${Math.max(10,Math.round(d.hours/max*100))}%"></i>`).join('')}</div></div>`;
  const v=m.vac;
  const vacCard=v&&v.status!=='no_start'
    ?`<button type="button" class="wp-card wp-k k-vac" data-wp-open="vac"><b>${esc(String(Math.round(v.balance*10)/10).replace('.',','))}<small> días</small></b><span>de vacaciones →</span></button>`
    :'<div class="wp-card wp-k k-vac"><b>—</b><span>vacaciones</span></div>';
  return `${hero}${heat}<div class="wp-two">${vacCard}${bars}</div>${acts()}${noticesCard(m)}${recentCard(m)}`;
}

function homeD(m){
  const h=heroInfo(m);
  const hero=h?`<section class="wp-heroD k-${h.n.code}"><small>${h.n.now?'Estás en turno':'Tu próximo turno'}</small><b>${esc(h.n.now?`Turno ${h.part||h.n.code}`:h.lab==='Hoy'||h.lab==='Mañana'?`${h.lab} ${C.WEEKDAYS[weekday(h.startDay)]} ${dayNum(h.startDay)}`:cap(h.lab))}</b><span>${esc(h.part?`Turno ${h.part}`:`Turno ${h.n.code}`)} · ${esc(h.label)}</span><em data-wp-cd>${svg('clock')}${esc(h.n.now?`Te quedan ${h.ck.text}`:`Faltan ${h.ck.text}`)}</em></section>`:idleHero();
  return `${hero}${weekCard(m,'Tu semana')}<div class="wp-two">${vacCards(m)}</div>${acts()}${noticesCard(m)}${recentCard(m)}`;
}

function homeE(m){
  const strip=`<div class="wp-wkE">${weekStrip(m)}</div>`;
  const items=[];
  m.list.slice(0,5).forEach((n,i)=>{
    const day=C.iso(n.start);
    const lab=C.dayLabel(day,m.t);
    const sky=C.skyOf(n.shift);
    const crew=(m.crew[n.date]||[]).map(firstName);
    items.push({sort:day,day:lab==='Hoy'?'Hoy':lab==='Mañana'?`${cap(WD3[weekday(day)])} ${dayNum(day)}`:`${cap(WD3[weekday(day)])} ${dayNum(day)}`,
      time:hhmm(n.shift.start),k:n.code,now:n.now,
      title:`Turno ${n.code}${sky==='night'?' · noche':m.emp.area?` · ${m.emp.area}`:''}`,
      sub:[`${n.label.replace('–',' – ')}`,i===0&&n.now?`termina en ${C.clock(n.end-m.now).text}`:C.hoursText(n.hours),crew.length?`con ${crew.join(' y ')}`:''].filter(Boolean).join(' · ')});
  });
  const v=m.vac;
  (v&&v.status!=='no_start'?v.upcoming:[]).slice(0,2).forEach(u=>{
    items.push({sort:u.from,day:`${cap(C.MONTHS[Number(u.from.slice(5,7))-1].slice(0,3))} ${dayNum(u.from)}`,time:u.to!==u.from?`–${dayNum(u.to)}`:'',k:'V',title:'Vacaciones',sub:`${C.daysText(u.days)} hábiles · aprobadas`});
  });
  items.sort((a,b)=>a.sort.localeCompare(b.sort));
  const tl=items.length?`<section class="wp-tl">${items.map(it=>`<div class="wp-tl-i"><div class="wp-tl-d"><b>${esc(it.day)}</b><small>${esc(it.time)}</small></div><div class="wp-tl-e k-${it.k}${it.now?' now':''}"><b>${esc(it.title)}</b><span${it.now?' data-wp-cd':''}>${esc(it.sub)}</span>${it.now?'<em>En turno ahora</em>':''}</div></div>`).join('')}</section>`
    :'<section class="wp-tl"><p class="wp-empty">Sin turnos planificados por ahora.</p></section>';
  return `${strip}${tl}${acts()}${noticesCard(m)}${recentCard(m)}`;
}

function homeF(m){
  const h=heroInfo(m);
  const area=m.emp.area?` · ${m.emp.area}`:'';
  const sky=h?`<section class="wp-sky"><small>${esc(h.n.now?`Ahora · turno ${h.part||h.n.code}`:`${h.lab==='Hoy'||h.lab==='Mañana'?`${h.lab} · ${C.WEEKDAYS[weekday(h.startDay)]} ${dayNum(h.startDay)}`:cap(h.lab)}`)}</small><i class="wp-orb ${h.sky}"></i><b data-wp-cd>${esc(h.ck.big)}<small>${esc(h.ck.unit)}</small></b><span>${esc(h.n.now?`para salir · ${h.endTime}`:`para tu turno ${h.part||h.n.code} · ${h.startTime}`)}${esc(area)}</span></section>`
    :'<section class="wp-sky"><small>Sin turnos planificados</small><i class="wp-orb rest"></i><b>—</b><span>Cuando tu jefatura publique la planificación, aparecerá aquí.</span></section>';
  return `${sky}${weekCard(m)}<div class="wp-two">${vacCards(m)}</div>${acts()}${noticesCard(m)}${recentCard(m)}`;
}

const HOME={a:homeA,b:homeB,c:homeC,d:homeD,e:homeE,f:homeF};

/* ------------------------------------------------------- mis turnos */
function monthOf(m,year,month){
  return C.month({plans:m.plans,absences:m.absences,shifts:m.shifts,holidays:m.holidays,year,month,today:m.t});
}
function calState(m){
  if(!S.cal)S.cal={y:Number(m.t.slice(0,4)),m:Number(m.t.slice(5,7))-1};
  return S.cal;
}
const ym=(y,mo)=>`${y}-${String(mo+1).padStart(2,'0')}`;
// Meses que se pueden ver: los que el rango cubre en al menos dos semanas
// (el servidor manda una semana extra a cada lado para la vista de lista).
function monthBounds(m){
  const from=String(m.range.from||m.t),to=String(m.range.to||m.t);
  let min=C.addDays(from,14).slice(0,7),max=C.addDays(to,-14).slice(0,7);
  const cur=m.t.slice(0,7);
  if(min>cur)min=cur;
  if(max<cur)max=cur;
  return {min,max};
}

function calendarHtml(m){
  const cal=calState(m);
  const mon=monthOf(m,cal.y,cal.m);
  const key=ym(cal.y,cal.m);
  const bounds=monthBounds(m);
  const prevOk=key>bounds.min;
  const nextOk=key<bounds.max;
  const sel=S.day&&S.day.slice(0,7)===key?S.day:(m.t.slice(0,7)===key?m.t:`${key}-01`);
  const cells=mon.cells.map(c=>{
    if(!c)return '<span class="cd pad"></span>';
    const k=markOf(m,c);
    const cls=['cd',k.k?`k-${k.k}`:'',c.today?'today':'',c.date===sel?'sel':'',c.past?'past':'',c.holiday?'hol':'',c.weekday===0?'sun':''].filter(Boolean).join(' ');
    return `<button type="button" class="${cls}" data-wp-day="${c.date}" aria-label="${esc(cap(C.longDate(c.date)))}${k.letter?` · ${c.absence?esc(c.absence):c.code==='D'?'descanso':`turno ${c.code}`}`:''}${c.holiday?` · ${esc(c.holiday)}`:''}"><span>${c.day}</span>${k.letter?`<i class="mk k-${k.k}" data-e="${k.emoji}">${esc(k.letter)}</i>`:'<i class="mk none"></i>'}</button>`;
  }).join('');
  const s=mon.summary;
  return `<section class="wp-card wp-cal">
    <div class="wp-cal-h"><button type="button" class="wp-cal-nav" data-wp-month="-1"${prevOk?'':' disabled'} aria-label="Mes anterior">${svg('left')}</button><b>${esc(cap(mon.title))}</b><button type="button" class="wp-cal-nav" data-wp-month="1"${nextOk?'':' disabled'} aria-label="Mes siguiente">${svg('right')}</button></div>
    <div class="wp-cal-g wd">${['L','M','M','J','V','S','D'].map(x=>`<small>${x}</small>`).join('')}</div>
    <div class="wp-cal-g">${cells}</div>
    <div class="wp-cal-s"><div><small>Turnos</small><b>${s.shifts}</b></div><div><small>Horas</small><b>${esc(C.hoursText(s.hours))}</b></div><div><small>Noches</small><b>${s.nights}</b></div><div><small>Domingos</small><b>${s.sundays}</b></div></div>
  </section>${dayDetail(m,sel)}`;
}

function dayDetail(m,date){
  const d=C.dayInfo({plans:m.plans,absences:m.absences,shifts:m.shifts,date});
  const hol=C.holidayMap(m.holidays).get(date)||'';
  const shift=d.works?C.parseShift(m.shifts,d.code):null;
  const sky=C.skyOf(shift);
  let rows='';
  if(d.absence){
    rows=`<div class="wp-dr"><i class="wp-code k-V">${esc(String(d.absence).charAt(0).toUpperCase())}</i><div><b>${esc(d.absence)}</b><small>No trabajas ese día</small></div></div>`;
  }else if(d.works){
    const startDay=shift.wraps?C.addDays(date,-1):date;
    rows=`<div class="wp-dr">${chip(d.code)}<div><b>${esc(d.label.replace('–',' a '))}</b><small>${esc(shift.wraps?`Entras el ${C.longDate(startDay)} en la noche`:`Turno ${PART[sky]||d.code}`)}</small></div><em>${esc(C.hoursText(d.hours))}</em></div>`;
    const crew=m.crew[date]||[];
    if(crew.length)rows+=`<div class="wp-dr"><i class="wp-ic">${svg('users')}</i><div><b>Contigo en el turno</b><small>${esc(crew.join(' · '))}</small></div></div>`;
  }else{
    rows=`<div class="wp-dr"><i class="wp-code k-D">${d.code==='D'?'D':'·'}</i><div><b>${d.code==='D'?'Descanso':d.code?`Código ${esc(d.code)}`:'Sin planificar'}</b><small>${d.code==='D'?'Ese día no trabajas':'Tu jefatura todavía no publica este día'}</small></div></div>`;
  }
  if(hol)rows+=`<div class="wp-dr"><i class="wp-ic hol">★</i><div><b>Feriado</b><small>${esc(hol)}</small></div></div>`;
  return `<section class="wp-card wp-dd"><div class="wp-h"><b>${esc(cap(C.longDate(date)))}</b><span>${d.works?`Turno ${esc(d.code)}`:''}</span></div>${rows}</section>`;
}

function listHtml(m){
  const D=['dom','lun','mar','mié','jue','vie','sáb'];
  return m.weeks.map((w,i)=>{
    const first=w.days[0].date,last=w.days[6].date;
    const rows=w.days.map(d=>{
      const day=new Date(`${d.date}T12:00:00`);
      const status=d.absence?`<span class="wp-tag abs">${esc(d.absence)}</span>`
        :d.works?`<span>${esc(d.label.replace('–',' a '))}</span>`
        :d.code==='D'?'<span class="wp-muted">Descanso</span>'
        :d.code?`<span class="wp-muted">${esc(d.code)}</span>`:'<span class="wp-muted">Sin planificar</span>';
      return `<div class="wp-day${d.date===m.t?' on':''}${d.date<m.t?' past':''}"><div class="wp-dd2"><small>${D[day.getDay()]}</small><b>${day.getDate()}</b></div>${d.absence?'<i class="wp-code k-V">—</i>':chip(d.code)}<div class="wp-dt">${status}${d.works&&C.parseShift(m.shifts,d.code)?.wraps?`<small>Entras la noche anterior a las ${esc(d.label.split('–')[0])}</small>`:''}</div>${d.works?`<em>${esc(C.hoursText(d.hours))}</em>`:''}</div>`;
    }).join('');
    return `<section class="wp-card"><div class="wp-h"><b>${i===0?'Esta semana':i===1?'Próxima semana':`Semana del ${dayNum(first)}`}</b><span class="${w.over?'bad':''}">${esc(C.shortRange(first,last))} · ${esc(C.hoursText(w.hours))}</span></div>${rows}</section>`;
  }).join('');
}

function shiftsHtml(m){
  const legend=`<div class="wp-legend">${['A','B','C'].map(c=>{const s=C.parseShift(m.shifts,c);return `<span>${chip(c,true)}${esc(s?s.label:'')}</span>`}).join('')}<span>${chip('D',true)}Descanso</span><span><i class="wp-hol-dot"></i>Feriado</span></div>`;
  return `<div class="wp-seg wp-view"><button type="button" class="${S.shiftView==='cal'?'on':''}" data-wp-view="cal">Calendario</button><button type="button" class="${S.shiftView==='list'?'on':''}" data-wp-view="list">Lista</button></div>
    ${S.shiftView==='list'?listHtml(m):calendarHtml(m)}${legend}`;
}

function requestsHtml(m){
  const list=m.requests;
  return `<button type="button" class="wp-primary" data-wp-new="Vacaciones">${svg('plus')}Nueva solicitud</button>
    <section class="wp-card">${list.length?list.map(requestRow).join(''):'<p class="wp-empty">Todavía no has enviado solicitudes.</p>'}</section>
    <p class="wp-foot">Mientras está pendiente puedes anularla. Cuando tu jefatura responde, la respuesta aparece aquí.</p>`;
}

/* ------------------------------------------------------- mi mes */
const money=n=>`$${Math.round(Number(n)||0).toLocaleString('es-CL')}`;
function bars(items,{tone='ok',max,text=v=>String(v)}){
  const top=Math.max(1,max??Math.max(...items.map(i=>i.value)));
  return `<div class="wp-mm-bars ${tone}">${items.map((i,idx)=>`<div class="${idx===items.length-1?'on':''}${i.value?'':' zero'}"><b>${i.value?esc(text(i.value)):'—'}</b><span><i style="height:${i.value?Math.max(6,Math.round(i.value/top*100)):0}%"></i></span><small>${esc(i.label)}</small></div>`).join('')}</div>`;
}
function mineEvalHtml(r){
  const e=r.latest;
  if(!e)return `<section class="wp-card wp-mm"><div class="wp-h"><b>Mi evaluación</b></div><p class="wp-empty">Todavía no tienes evaluaciones aprobadas. Cuando tu jefatura apruebe la del mes, aparecerá aquí.</p></section>`;
  const diff=r.diff===null?'':r.diff>0?`<span class="wp-mm-diff up">▲ ${r.diff} ${r.diff===1?'destacado':'destacados'} más que en ${esc(r.prev.month)}</span>`
    :r.diff<0?`<span class="wp-mm-diff down">▼ ${-r.diff} ${r.diff===-1?'destacado':'destacados'} menos que en ${esc(r.prev.month)}</span>`
    :`<span class="wp-mm-diff">Igual que en ${esc(r.prev.month)}</span>`;
  const max=Math.max(...r.chart.map(c=>c.total));
  const quotes=[['ok','Lo que haces bien',e.strengths],['warn','Para mejorar',e.improvements],['acc',`Meta${r.nextGoalMonth?` para ${r.nextGoalMonth}`:''}`,e.goal]].filter(q=>q[2]);
  return `<section class="wp-card wp-mm"><div class="wp-h"><b>Evaluación de ${esc(e.month)}</b><em class="wp-st ok">Aprobada</em></div>
      <div class="wp-mm-big"><b>${e.counts.g} de ${e.counts.total}</b><span>puntos destacados</span></div>${diff}
      ${r.chart.length>1?bars(r.chart,{max}):''}
      <div class="wp-mm-dots"><span><i class="g"></i>${e.counts.g} destacado</span><span><i class="y"></i>${e.counts.y} cumple</span>${e.counts.r?`<span><i class="r"></i>${e.counts.r} requiere apoyo</span>`:''}</div></section>
    ${quotes.length?`<section class="wp-card">${quotes.map(([tone,title,text])=>`<div class="wp-mm-q ${tone}"><small>${esc(title)}</small>${esc(text)}</div>`).join('')}</section>`:''}
    <section class="wp-card"><div class="wp-h"><b>Detalle por punto</b>${e.evaluator?`<span>Evaluó ${esc(e.evaluator)}</span>`:''}</div>
      <div class="wp-mm-crit">${e.sections.map(sec=>`<h4>${esc(sec.title)}</h4>${sec.items.map(i=>`<div><span>${esc(i.name)}</span><em><i class="${i.level}"></i>${esc(i.label)}</em></div>`).join('')}`).join('')}</div></section>`;
}
function mineCashHtml(r){
  const s=r.shortages;
  if(!s.list.length)return `<section class="wp-card wp-mm"><div class="wp-h"><b>Faltantes de caja</b><span>Últimos 12 meses</span></div><p class="wp-empty">No tienes faltantes de caja en los últimos 12 meses. ¡Bien!</p></section>`;
  const shown=S.mineAll?s.list:s.list.slice(0,5);
  const tone=x=>x.closed?'ok':/revisi/i.test(x.status)?'mut':'warn';
  return `<section class="wp-card wp-mm"><div class="wp-h"><b>Faltantes de caja</b><span>Últimos 12 meses</span></div>
      <div class="wp-mm-kpis"><div><small>Por resolver</small><b class="${s.pendingAmount?'warn':''}">${money(s.pendingAmount)}</b><em>${s.pendingCount===1?'1 faltante':`${s.pendingCount} faltantes`}</em></div>
        <div><small>Resuelto</small><b class="${s.closedAmount?'ok':''}">${money(s.closedAmount)}</b><em>${s.closedCount===1?'1 faltante':`${s.closedCount} faltantes`}</em></div></div>
      ${bars(s.months,{tone:'warn',text:money})}</section>
    <section class="wp-card"><div class="wp-h"><b>Detalle</b>${s.list.length>5?`<button type="button" class="wp-lnk" data-wp-mine-all>${S.mineAll?'Ver menos':`Ver los ${s.list.length}`}</button>`:''}</div>
      ${shown.map(x=>`<div class="wp-mm-f">${/^[ABCD]$/.test(x.shift)?chip(x.shift,true):'<i class="wp-code sm k-none"></i>'}<div><b>${esc(cap(C.longDate(x.date)))}</b><small>${esc(x.reason)}${x.shift?` · turno ${esc(x.shift)}`:''}</small></div><div class="wp-mm-amt"><strong>${money(x.amount)}</strong><em class="wp-st ${tone(x)}">${esc(x.status)}</em></div></div>`).join('')}</section>
    <p class="wp-foot">Si no estás de acuerdo con un faltante, conversa con tu jefatura.</p>`;
}
function mineHtml(m){
  if(S.mineState==='missing')return `<section class="wp-card"><b>Todavía no está disponible</b><p class="wp-empty">Falta activar esta sección en el servidor. Avisa al administrador.</p></section>`;
  if(S.mineState==='error')return `<section class="wp-card wp-error"><b>No pudimos abrir Mi mes</b><p>${esc(S.mineError)}</p><div><button type="button" class="wp-primary" data-wp-mine-retry>${svg('refresh')}Reintentar</button></div></section>`;
  if(!S.mine)return '<div class="wp-skel"><i></i><i></i><i></i></div>';
  const r=C.myMonth({evaluations:S.mine.evaluations,shortages:S.mine.shortages,today:m.t});
  return mineEvalHtml(r)+mineCashHtml(r);
}

/* ------------------------------------------------------- formulario */
const QUICK={
  'Vacaciones':[['manana','Mañana'],['finde','Este finde'],['semana','1 semana'],['otra','Otra fecha']],
  'Permiso':[['hoy','Hoy'],['manana','Mañana'],['finde','Este finde'],['otra','Otra fecha']],
  'Cambio de turno':[['hoy','Hoy'],['manana','Mañana'],['otra','Otra fecha']]
};
function openForm(type){
  const t=today();
  S.form={type:type||'Vacaciones',from:C.addDays(t,1),to:C.addDays(t,1),quick:'manana',note:'',swapWithId:'',targetCode:''};
  S.formError='';S.sheet='form';
  render();
}
function applyQuick(key){
  const f=S.form;
  f.quick=key;
  const r=C.quickRange(key,today());
  if(r){f.from=r[0];f.to=f.type==='Cambio de turno'?r[0]:r[1]}
}

function formPreview(m){
  const f=S.form;
  if(!f.from)return '';
  if(f.type==='Cambio de turno'){
    const code=(m.plans.find(p=>p.date===f.from)||{}).code||'';
    return code?`${cap(C.longDate(f.from))}: tienes ${code==='D'?'descanso':`turno ${code}`}.`:`${cap(C.longDate(f.from))}: no tienes turno planificado.`;
  }
  const to=f.to&&f.to>=f.from?f.to:f.from;
  const days=window.VacationsCalc?window.VacationsCalc.businessDays(f.from,to,m.holidays):0;
  const range=f.from===to?cap(C.longDate(f.from)):`Del ${C.longDate(f.from)} al ${C.longDate(to)}`;
  if(f.type==='Permiso'){
    const days=[];
    for(let d=f.from;d<=to&&days.length<70;d=C.addDays(d,1))days.push(C.dayInfo({plans:m.plans,absences:m.absences,shifts:m.shifts,date:d}));
    const work=days.filter(d=>d.works);
    if(f.from===to)return `${range}: ${work.length?`tienes turno ${work[0].code} (${work[0].label}).`:days[0]?.code==='D'?'es tu día de descanso.':'no tienes turno planificado.'}`;
    return `${range} · ${work.length===1?'1 turno planificado':`${work.length} turnos planificados`}.`;
  }
  if(f.type==='Vacaciones'&&m.vac&&m.vac.balance!==null){
    const left=m.vac.balance-days;
    return `${range} · ${C.daysText(days)} hábiles. Tu saldo quedaría en ${C.daysText(left)}${left<0?' (no te alcanza)':''}.`;
  }
  return `${range} · ${C.daysText(days)} hábiles.`;
}

function formHtml(m){
  const f=S.form;
  const types=[['Vacaciones','sun'],['Permiso','clock'],['Cambio de turno','swap']];
  const mates=m.d.teammates||[];
  const swap=f.type==='Cambio de turno';
  return `<div class="wp-seg wp-types">${types.map(([t,ic])=>`<button type="button" class="${f.type===t?'on':''}" data-wp-type="${esc(t)}"><i>${svg(ic)}</i>${esc(t==='Cambio de turno'?'Cambio':t)}</button>`).join('')}</div>
    <div class="wp-quick">${QUICK[f.type].map(([k,l])=>`<button type="button" class="${f.quick===k?'on':''}" data-wp-quick="${k}">${l}</button>`).join('')}</div>
    <div class="wp-fields${swap?' one':''}">
      <label>${swap?'Día':'Desde'}<input type="date" data-wp-f="from" value="${esc(f.from)}" min="${esc(m.t)}"></label>
      ${swap?'':`<label>Hasta<input type="date" data-wp-f="to" value="${esc(f.to)}" min="${esc(f.from||m.t)}"></label>`}
    </div>
    <p class="wp-prev" data-wp-prev>${esc(formPreview(m))}</p>
    ${swap?`<label class="wp-full">Cambiar con<select data-wp-f="swapWithId"><option value="">Nadie: solo cambio mi turno</option>${mates.map(p=>`<option value="${esc(p.id)}"${f.swapWithId===p.id?' selected':''}>${esc(p.name)}</option>`).join('')}</select></label>
      ${f.swapWithId?`<p class="wp-full wp-hint">Primero le preguntamos a ${esc(firstName((mates.find(p=>p.id===f.swapWithId)||{}).name||'tu compañera'))}. Si acepta, pasa a tu jefatura para que lo apruebe.</p>`:''}
      ${f.swapWithId?'':`<div class="wp-full"><span class="wp-lbl">Pasar a</span><div class="wp-seg sm">${['A','B','C','D'].map(c=>`<button type="button" class="${f.targetCode===c?'on':''}" data-wp-target="${c}">${c==='D'?'Descanso':`Turno ${c}`}</button>`).join('')}</div></div>`}`:''}
    <label class="wp-full">Motivo<textarea data-wp-f="note" maxlength="400" rows="2" placeholder="Opcional: lo verá tu jefatura">${esc(f.note)}</textarea></label>
    ${S.formError?`<p class="wp-err" role="alert">${esc(S.formError)}</p>`:''}
    <button type="button" class="wp-primary" data-wp-send${S.sending?' disabled':''}>${S.sending?'Enviando…':'Enviar solicitud'}</button>`;
}

async function send(){
  const f=S.form;
  if(!f||S.sending)return;
  const req={type:f.type,from:f.from,to:f.type==='Cambio de turno'?f.from:(f.to||f.from),note:f.note.trim(),swapWithId:f.type==='Cambio de turno'?f.swapWithId:'',targetCode:f.type==='Cambio de turno'&&!f.swapWithId?f.targetCode:''};
  const problem=C.validate(req,today());
  if(problem){S.formError=problem;render();return}
  S.sending=true;S.formError='';render();
  try{
    const {data:saved,error}=await client().rpc('worker_portal_request',{p_key:stateKey(),p_request:req});
    if(error)throw error;
    if(saved?.id){
      // aviso al celular de la jefatura (o, si es un cambio con una compañera, a ella primero)
      const event=saved.peerStatus==='esperando'?'swap_offer':'request_new';
      window.ShiftControlPush?.send?.(event,{requestId:saved.id});
    }
    S.form=null;S.sheet=null;S.sending=false;S.tab='requests';
    toast('Solicitud enviada. Te avisaremos aquí cuando la revisen.');
    await load();
  }catch(error){
    S.sending=false;S.formError=friendly(error);render();
  }
}

async function cancelRequest(id){
  if(!id||S.cancelling)return;
  if(!confirm('¿Anular esta solicitud? Se borra y tu jefatura ya no la verá.'))return;
  S.cancelling=id;render();
  try{
    const {error}=await client().rpc('worker_portal_cancel_request',{p_key:stateKey(),p_id:id});
    if(error)throw error;
    S.cancelling='';
    toast('Solicitud anulada.');
    await load();
  }catch(error){
    S.cancelling='';render();
    toast(missingFunction(error)?'Para anularla, avísale a tu jefatura (falta actualizar el servidor).':friendly(error));
  }
}

/* ------------------------------------------------- menú y vacaciones */
function menuHtml(m){
  const c=ctx();
  const emp=m.emp;
  const name=emp.name||c.displayName||'';
  const th=theme();
  const standalone=window.matchMedia?.('(display-mode: standalone)').matches||window.navigator.standalone===true;
  const facts=[['Cargo',emp.position],['Área',emp.area],['Turno base',emp.shift?`Turno ${emp.shift}`:''],['Ingreso',emp.start?dmy(emp.start):'']].filter(x=>x[1]);
  return `<div class="wp-me"><span class="wp-av big">${esc(initials(name))}</span><div><b>${esc(name)}</b><small>${esc([emp.position,emp.area].filter(Boolean).join(' · '))}</small><small>${esc(c.email||'')}</small></div></div>
    ${facts.length?`<div class="wp-facts">${facts.map(([k,v])=>`<div><small>${k}</small><b>${esc(v)}</b></div>`).join('')}</div>`:''}
    <div class="wp-sec">Apariencia</div>
    <div class="wp-themes">${THEMES.map(([id,label])=>`<button type="button" class="wp-swatch sw-${id}${!S.prefs.follow&&S.prefs.theme===id?' on':''}" data-wp-theme="${id}" aria-pressed="${!S.prefs.follow&&S.prefs.theme===id}"><span><i></i><i></i><i></i><i></i></span>${id.toUpperCase()} · ${label}</button>`).join('')}</div>
    <div class="wp-rows">
      <button type="button" class="wp-row" data-wp-pref="follow" role="switch" aria-checked="${S.prefs.follow}"><i class="wp-ic">${svg('moon')}</i><span>Seguir al celular<small>Oscuro de noche, Prosercom de día${S.prefs.follow?` · ahora ${th==='a'?'Oscuro':'Prosercom'}`:''}</small></span><em class="wp-sw-t${S.prefs.follow?' on':''}"></em></button>
      <button type="button" class="wp-row" data-wp-pref="big" role="switch" aria-checked="${S.prefs.big}"><i class="wp-ic">${svg('text')}</i><span>Letra más grande<small>${S.prefs.big?'Grande':'Normal'}</small></span><em class="wp-sw-t${S.prefs.big?' on':''}"></em></button>
      ${pushRow()}
      <button type="button" class="wp-row" data-wp-install><i class="wp-ic">${svg('phone')}</i><span>Instalar en el celular<small>${standalone?'Ya la abres como app':'Para abrirla como una app, sin el navegador'}</small></span></button>
      ${S.installHelp?`<div class="wp-help"><b>iPhone (Safari):</b> toca Compartir y luego «Agregar a inicio».<br><b>Android (Chrome):</b> toca el menú ⋮ y luego «Instalar app» o «Agregar a la pantalla principal».</div>`:''}
      <button type="button" class="wp-row bad" data-wp-logout><i class="wp-ic">${svg('out')}</i><span>Cerrar sesión</span></button>
    </div>
    <p class="wp-foot">El tema se guarda en este celular. Lo puedes cambiar cuando quieras.</p>`;
}

// Avisos al celular de este equipo (push-client.js). El estado se lee al abrir Mi cuenta.
function pushRow(){
  const P=window.ShiftControlPush;
  if(!P)return '';
  if(S.push===null){S.push='';P.status().then(st=>{S.push=st;if(S.sheet==='menu')render()}).catch(()=>{S.push='unsupported'})}
  const st=S.push;
  const on=st==='on';
  const sub={on:'Te avisamos cuando respondan tus solicitudes, te cambien un turno o te toque trabajar',
    off:'Para enterarte sin abrir el portal',denied:'Bloqueados: actívalos en los ajustes del navegador',
    'ios-install':'Primero instala el portal en la pantalla de inicio (abajo)',unsupported:'Este navegador no permite avisos'}[st]||'Revisando…';
  const can=st==='on'||st==='off';
  return `<button type="button" class="wp-row" data-wp-push role="switch" aria-checked="${on}" ${can&&!S.pushBusy?'':'disabled'}><i class="wp-ic">${svg('bell')}</i><span>Avisos en este celular<small>${esc(S.pushBusy?'Un momento…':sub)}</small></span><em class="wp-sw-t${on?' on':''}"></em></button>`;
}
async function togglePush(){
  const P=window.ShiftControlPush;
  if(!P||S.pushBusy)return;
  S.pushBusy=true;render();
  try{
    if(S.push==='on'){await P.disable();toast('Avisos desactivados en este celular.')}
    else{await P.enable();toast('Listo: te avisaremos en este celular.')}
  }catch(error){toast(String(error?.message||error))}
  S.pushBusy=false;
  S.push=await P.status().catch(()=>'unsupported');
  render();
}

function vacHtml(m){
  const v=m.vac;
  if(!v||v.status==='no_start')return '<p class="wp-empty">Falta tu fecha de ingreso en la ficha. Pídele a tu jefatura que la complete.</p>';
  const num=x=>String(Math.round(x*10)/10).replace('.',',');
  const old=Math.max(0,v.exigible),now=Math.max(0,v.accrued);
  const prog=(v.upcoming||[]).reduce((s,u)=>s+u.days,0);
  const total=Math.max(1,old+now+prog);
  const bar=`<div class="wp-vbar"><i class="o" style="width:${old/total*100}%"></i><i class="n" style="width:${now/total*100}%"></i><i class="p" style="width:${prog/total*100}%"></i></div>
    <div class="wp-vleg"><span><i class="o"></i><b>${num(old)}</b> de períodos cumplidos</span><span><i class="n"></i><b>${num(now)}</b> ganados este año</span>${prog?`<span><i class="p"></i><b>${num(prog)}</b> ya programados</span>`:''}</div>`;
  const periods=(v.periods||[]).filter(p=>p.pending>0||p.taken>0).slice(-3).map(p=>`<div class="wp-pr"><div><b>${esc(p.label)}</b><small>${num(p.days)} días · tomaste ${num(p.taken||0)}</small></div><em class="${p.pending>0?'warn':'muted'}">${p.pending>0?`quedan ${num(p.pending)}`:'tomados'}</em></div>`).join('');
  const cur=v.current?`<div class="wp-pr"><div><b>${esc(v.current.from.slice(0,4))} – ${esc(v.current.to.slice(0,4))} (en curso)</b><small>ganas ${num(v.current.perYear/12)} por mes</small></div><em class="ok">${num(v.current.accrued)}</em></div>`:'';
  const ups=(v.upcoming||[]).map(u=>`<div class="wp-pr"><div><b>Programadas</b><small>${esc(C.shortRange(u.from,u.to))}</small></div><em class="bad">−${num(u.days)}</em></div>`).join('');
  const when=v.status==='tope'&&v.deadline?`Tienes más de un período sin tomar. Para no acumular de más, toma días antes del ${dmy(v.deadline)}, cuando cumples otro año.`
    :v.status==='first_year'&&v.firstUsable?`Tus primeras vacaciones se pueden tomar desde el ${dmy(v.firstUsable)}.`
    :'Puedes acumular hasta 2 períodos. Lo que tomas descuenta primero el período más antiguo.';
  return `<div class="wp-vbig"><b>${num(v.balance)}</b><span>días hábiles disponibles</span></div>${bar}
    <div class="wp-sec">Por período</div><div class="wp-prs">${periods}${cur}${ups}</div>
    <div class="wp-sec">¿Cuándo vence?</div><p class="wp-when">${esc(when)}</p>
    <button type="button" class="wp-primary" data-wp-new="Vacaciones">${svg('sun')}Pedir vacaciones</button>`;
}

function sheetHtml(m){
  const map={form:['Nueva solicitud',()=>formHtml(m)],menu:['Mi cuenta',()=>menuHtml(m)],vac:['Tus vacaciones',()=>vacHtml(m)],take:['¿Tomas este turno?',()=>takeHtml(m)],sign:['Para leer y firmar',()=>signHtml()],qc:['Conteo rápido',()=>qcHtml()]};
  (window.WorkerPortalExtras||[]).forEach(x=>{const sh=x.sheets?.[S.sheet];if(sh&&!map[S.sheet])map[S.sheet]=[sh[0],()=>{try{return sh[1](extApi(),m)}catch(error){console.error(error);return ''}}]});
  const [title,body]=map[S.sheet]||[];
  if(!body)return '';
  return `<div class="wp-sheet-bg" data-wp-close></div><div class="wp-sheet sh-${S.sheet}" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1" data-wp-sheet="${esc(S.sheet)}">
    <div class="wp-sheet-h"><b>${esc(title)}</b><button type="button" class="wp-x" data-wp-close aria-label="Cerrar">${svg('x')}</button></div>${body()}</div>`;
}

/* ---------------------------------------------------------- armado */
function toast(text){
  const el=document.createElement('div');
  el.className='wp-toast';el.textContent=text;
  document.body.appendChild(el);
  setTimeout(()=>el.classList.add('out'),3200);
  setTimeout(()=>el.remove(),3700);
}

function topHtml(m,th){
  const c=ctx();
  const name=m?.emp?.name||c.displayName||'';
  const company=S.data?.company||c.companyName||'';
  const first=firstName(name);
  const logo='<span class="wp-logo"><img src="src/assets/prosercom-logo.png" alt="Prosercom"></span>';
  const av=`<button type="button" class="wp-av" data-wp-open="menu" aria-label="Mi cuenta: ${esc(name)}"><span>${esc(initials(name))}</span><i>${svg('right')}</i></button>`;
  const longToday=cap(C.longDate(m?.t||today()));
  let greet='';
  if(S.tab==='home'){
    const h=m&&S.data?heroInfo(m):null;
    if(th==='c'){
      const line=!h?'Sin turnos por ahora.':h.n.now?'Estás en turno.':h.lab==='Hoy'?'Hoy trabajas.':h.lab==='Mañana'?'Mañana trabajas.':`Vuelves el ${h.lab}.`;
      greet=`<h1>Hola, ${esc(first)}.<span>${esc(line)}</span></h1>`;
    }else if(th==='d')greet=`<h1>Hola, ${esc(first)} 👋</h1><p class="wp-sub">${esc(longToday)}${company?` · ${esc(company)}`:''}</p>`;
    else if(th==='e')greet=`<small class="wp-eye">${esc(longToday)}</small><h1>Hola, ${esc(first)}</h1>`;
    else if(th==='f')greet='';
    else greet=`<small class="wp-co2">${esc(company)}${th==='b'&&m?.emp?.area?` · ${esc(m.emp.area)}`:''}</small><h1>Hola, ${esc(first)}</h1>`;
  }else{
    const [title,sub,eye]=S.tab==='shifts'?['Mis turnos','Toca un día para ver el detalle.','Turnos y horas']
      :S.tab==='mine'?['Mi mes','Tu evaluación y tus faltantes de caja.','Solo tú lo ves']
      :['Solicitudes','Llegan a tu jefatura y al administrador.','Vacaciones, permisos y cambios'];
    greet=`<small class="wp-eye">${eye}</small><h1>${title}</h1><p class="wp-sub">${sub}</p>`;
  }
  return `<header class="wp-top"><div class="wp-bar1">${logo}<small class="wp-co">${esc(company)}</small>${av}</div>${greet?`<div class="wp-greet">${greet}</div>`:''}</header>`;
}

function render(){
  if(!root)return;
  const th=theme();
  let m=null,body;
  if(!S.data&&S.loading){
    body='<div class="wp-skel"><i></i><i></i><i></i></div>';
  }else if(!S.data){
    body=`<section class="wp-card wp-error"><b>No pudimos abrir tu portal</b><p>${esc(S.error||'Inténtalo de nuevo.')}</p><div><button type="button" class="wp-primary" data-wp-retry>${svg('refresh')}Reintentar</button><button type="button" class="wp-ghost" data-wp-logout>Cerrar sesión</button></div></section>`;
  }else{
    m=model();
    body=S.tab==='shifts'?shiftsHtml(m):S.tab==='requests'?offersCard(m)+openCard(m)+ext('requests',m).join('')+requestsHtml(m):S.tab==='mine'?mineHtml(m)+ext('mine',m).join('')+signedCard():signCard()+qcCard(m)+ext('card',m).join('')+offersCard(m)+openCard(m)+(HOME[th]||homeB)(m);
    if(S.error)body=`<div class="wp-warn">${esc(S.error)}</div>${body}`;
  }
  const sky=m&&th==='f'?(m.next?C.skyOf(m.next.shift):'rest'):'';
  root.className=`wp th-${th} tab-${S.tab}${S.prefs.big?' big':''}${sky?` sky-${sky}`:''}`;
  const tabs=[['home','Inicio','home'],['shifts','Turnos','cal'],['requests','Solicitudes','inbox'],['mine','Mi mes','star']];
  const pending=(S.data?.requests||[]).filter(r=>(r.status||'pendiente')==='pendiente').length;
  const scroll=root.querySelector('.wp-main')?.scrollTop||0;
  const oldSheet=root.querySelector('[data-wp-sheet]');
  const sheetScroll=oldSheet&&oldSheet.dataset.wpSheet===S.sheet?oldSheet.scrollTop:0;
  const sheetOpen=Boolean(S.sheet&&m);
  root.innerHTML=`<div class="wp-app">
    <main class="wp-main">${topHtml(m,th)}<div class="wp-body">${body}</div><p class="wp-foot">Solo tú ves esta información.</p></main>
    <nav class="wp-nav" aria-label="Portal">${tabs.map(([id,label,icon])=>`<button type="button" class="${S.tab===id?'on':''}" data-wp-tab="${id}" ${S.tab===id?'aria-current="page"':''}>${svg(icon)}<span>${label}</span>${id==='requests'&&pending?`<em>${pending}</em>`:''}</button>`).join('')}</nav>
    ${sheetOpen?sheetHtml(m):''}
  </div>`;
  const main=root.querySelector('.wp-main');
  if(main)main.scrollTop=scroll;
  const sheet=root.querySelector('[data-wp-sheet]');
  if(sheet&&sheetScroll)sheet.scrollTop=sheetScroll;
}

function closeSheet(){
  if(S.sending)return;
  S.sheet=null;S.form=null;S.installHelp=false;S.signId='';S.signRead=false;render();
}

function tick(){
  if(!S.data||S.sheet||S.tab!=='home'||!root||document.hidden)return;
  render();
}

async function logout(){
  if(!confirm('¿Cerrar sesión en este equipo?'))return;
  if(typeof window.logoutShiftControl==='function'){window.logoutShiftControl();return}
  try{await window.ShiftControlAuth?.signOut()}catch(_error){}
  location.reload();
}

async function install(){
  if(installEvent){
    const ev=installEvent;installEvent=null;
    try{await ev.prompt();await ev.userChoice}catch(_error){}
    return;
  }
  if(window.matchMedia?.('(display-mode: standalone)').matches||window.navigator.standalone===true){toast('Ya la tienes instalada.');return}
  S.installHelp=!S.installHelp;render();
}

function moveMonth(step){
  const m=model();
  const cal=calState(m);
  const d=new Date(cal.y,cal.m+step,1);
  const key=ym(d.getFullYear(),d.getMonth());
  const bounds=monthBounds(m);
  if(key<bounds.min||key>bounds.max)return;
  S.cal={y:d.getFullYear(),m:d.getMonth()};
  S.day=null;
  render();
}

function onClick(event){
  const t=event.target.closest('button,[data-wp-close]');
  if(!t||!root.contains(t))return;
  const ds=t.dataset;
  if(ext('click',ds,t).some(Boolean))return;
  if(ds.wpTab){S.tab=ds.wpTab;S.sheet=null;if(S.tab==='mine'&&(!S.mine||Date.now()-S.mineAt>5*60000))loadMine();render();root.querySelector('.wp-main')?.scrollTo(0,0);return}
  if(ds.wpMineRetry!==undefined){loadMine();return}
  if(ds.wpMineAll!==undefined){S.mineAll=!S.mineAll;render();return}
  if(ds.wpNew!==undefined){openForm(ds.wpNew);return}
  if(ds.wpClose!==undefined){closeSheet();return}
  if(ds.wpOpen){S.sheet=ds.wpOpen;S.installHelp=false;render();root.querySelector('[data-wp-sheet]')?.focus({preventScroll:true});return}
  if(ds.wpType){S.form.type=ds.wpType;S.formError='';if(!QUICK[ds.wpType].some(q=>q[0]===S.form.quick))applyQuick('manana');else if(S.form.quick!=='otra')applyQuick(S.form.quick);if(ds.wpType==='Cambio de turno')S.form.to=S.form.from;render();return}
  if(ds.wpQuick){applyQuick(ds.wpQuick);S.formError='';render();if(ds.wpQuick==='otra')root.querySelector('[data-wp-f="from"]')?.focus();return}
  if(ds.wpTarget){S.form.targetCode=ds.wpTarget;render();return}
  if(ds.wpSend!==undefined){send();return}
  if(ds.wpCancel){cancelRequest(ds.wpCancel);return}
  if(ds.wpTheme){S.prefs.theme=ds.wpTheme;S.prefs.follow=false;savePrefs();render();return}
  if(ds.wpPref){S.prefs[ds.wpPref]=!S.prefs[ds.wpPref];savePrefs();render();return}
  if(ds.wpSwap){answerSwap(ds.wpSwap,ds.wpAns==='si');return}
  if(ds.wpTake){S.takeId=ds.wpTake;S.sheet='take';render();root.querySelector('[data-wp-sheet]')?.focus({preventScroll:true});return}
  if(ds.wpTakeOk){takeShift(ds.wpTakeOk,true);return}
  if(ds.wpDecline){declineShift(ds.wpDecline);return}
  if(ds.wpSign){S.signId=ds.wpSign;S.signRead=false;S.sheet='sign';render();root.querySelector('[data-wp-sheet]')?.focus({preventScroll:true});return}
  if(ds.wpRead!==undefined){S.signRead=!S.signRead;render();return}
  if(ds.wpSignOk){signDoc(ds.wpSignOk);return}
  if(ds.wpPdf){openSignPdf(ds.wpPdf);return}
  if(ds.wpQcStep){qcStep(ds.id,Number(ds.wpQcStep));return}
  if(ds.wpQcSend!==undefined){sendQc();return}
  if(ds.wpDrop){takeShift(ds.wpDrop,false);return}
  if(ds.wpPush!==undefined){togglePush();return}
  if(ds.wpInstall!==undefined){install();return}
  if(ds.wpView){S.shiftView=ds.wpView;render();return}
  if(ds.wpMonth){moveMonth(Number(ds.wpMonth));return}
  if(ds.wpDay){S.day=ds.wpDay;render();return}
  if(ds.wpRetry!==undefined){load();return}
  if(ds.wpLogout!==undefined){logout();return}
}

function onInput(event){
  if(ext('input',event).some(Boolean))return;
  const qcId=event.target.dataset?.wpQc;
  if(qcId){
    S.qcForm[qcId]=event.target.value;
    const btn=root.querySelector('[data-wp-qc-send]');
    if(btn)btn.disabled=S.qcBusy||!(S.qc?.products||[]).every(p=>S.qcForm[p.id]!==undefined&&S.qcForm[p.id]!=='');
    return;
  }
  const field=event.target.dataset?.wpF;
  if(!field||!S.form)return;
  S.form[field]=event.target.value;
  if(field==='from'||field==='to')S.form.quick='otra';
  if(field==='from'&&(S.form.type==='Cambio de turno'||(S.form.to&&S.form.to<S.form.from)))S.form.to=S.form.from;
  if(field==='swapWithId'||((field==='from'||field==='to')&&event.type==='change')){render();return}
  const prev=root.querySelector('[data-wp-prev]');
  if(prev&&S.data)prev.textContent=formPreview(model());
}

window.addEventListener('beforeinstallprompt',event=>{installEvent=event});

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
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.sheet)closeSheet()});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&S.booted&&Date.now()-S.loadedAt>5*60000)load();else if(!document.hidden&&S.booted&&S.openState==='ok'){loadOpen();if(S.signState==='ok')loadSign();if(S.qcState==='ok')loadQc();ext('load')}if(!document.hidden&&S.tab==='mine'&&Date.now()-S.mineAt>5*60000)loadMine()});
    darkQuery?.addEventListener?.('change',()=>{if(S.prefs.follow)render()});
    setInterval(tick,30000);
  }
  S.booted=true;
  render();
  load();
}

window.WorkerPortal={boot,load,render,state:S,model,themes:THEMES};
})();
