/* Banco de reemplazos (administración), dentro de Solicitudes → Turnos disponibles.
   Lee public.relief_pool (quién está en el banco y qué días y turnos puede) y public.open_shift_events (quién vio, no
   puede o tomó cada turno publicado), y guarda el pago por turno de cada área en state.settings.reliefAmount.
   La administración puede sacar a alguien del banco o dejarle una nota (relief_pool_admin_set).
   Migración 20270129120000_banco_reemplazos.sql. Sin ella, la tarjeta lo dice y Turnos disponibles sigue igual.
   Cálculos en relief-pool-calc.js. */
(function(){
'use strict';

const S={status:'idle',pool:[],events:[],loadedAt:0,busy:''};
const C=()=>window.ReliefPoolCalc;
const client=()=>window.ShiftControlAuth?.getClient?.()||null;
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const nameOf=id=>(state()?.employees||[]).find(e=>String(e.id)===String(id))?.name||'Trabajadora';
const firstName=n=>String(n||'').trim().split(/\s+/)[0]||n;
const missing=e=>{const t=`${e?.code||''} ${e?.message||''}`;return /PGRST20[2-5]|42P01|42883|does not exist|Could not find/i.test(t)};
const toast=t=>{if(typeof window.showToast==='function')window.showToast(t);else if(typeof window.toast==='function')window.toast(t)};
const rerender=()=>{if(window.RequestsUI?.state?.view==='turnos')window.RequestsUI.render()};

async function load(force){
  const db=client(),company=companyId();
  if(!db||!company||!isAdmin())return;
  if(S.status==='loading'||S.status==='missing')return;
  if(!force&&S.status==='ready'&&Date.now()-S.loadedAt<60000)return;
  S.status=S.status==='ready'?'ready':'loading';
  try{
    const since=new Date(Date.now()-45*864e5).toISOString();
    const [p,e]=await Promise.all([
      db.from('relief_pool').select('employee_id, active, days, note, admin_note, updated_at').eq('company_id',company).range(0,499),
      db.from('open_shift_events').select('shift_id, employee_id, kind, at').eq('company_id',company).gte('at',since).order('at',{ascending:true}).range(0,2999)
    ]);
    if(p.error)throw p.error;
    if(e.error)throw e.error;
    S.pool=p.data||[];S.events=e.data||[];S.status='ready';S.loadedAt=Date.now();
  }catch(error){S.status=missing(error)?'missing':(S.status==='ready'?'ready':'error')}
  rerender();
}
const ready=()=>S.status==='ready'&&!!C();
const active=()=>S.pool.filter(r=>r.active!==false&&(state()?.employees||[]).some(e=>String(e.id)===String(r.employee_id)&&e.active!==false));

/* ------------------------------------------------------------ partes para Turnos disponibles */
function amountFor(area){return C()?C().defaultAmount(state()?.settings||{},area):Number(state()?.settings?.defaultExtraPayment||30000)}

// Línea del formulario: cuántas del banco pueden ese turno.
function formHint(form){
  if(!ready()||!/^\d{4}-\d{2}-\d{2}$/.test(form?.date||''))return '';
  const fit=C().poolFor(active(),state()?.employees,form);
  return fit.length?` Del banco de reemplazos pueden ${fit.length}: ${fit.slice(0,4).map(r=>esc(firstName(nameOf(r.employee_id)))).join(', ')}${fit.length>4?'…':''}; a ellas les llega primero el aviso.`
    :' Nadie del banco marcó ese día y turno: el aviso les llega a todas las del área.';
}

// Seguimiento bajo cada turno publicado.
function trackHtml(o){
  if(!ready())return '';
  const tl=C().timeline(o,S.events);
  const bits=[];
  if(o.status==='asignado'&&o.autoAssigned)bits.push(`<b>${esc(firstName(nameOf(o.assignedTo)))}</b> lo tomó primero${tl.minutes!=null?` ${esc(C().minutesText(tl.minutes))}`:''}`);
  else if(o.status==='asignado'&&tl.minutes!=null)bits.push(`Asignado ${esc(C().minutesText(tl.minutes))} después de publicarlo`);
  if(tl.seen.length)bits.push(`Lo vieron ${tl.seen.length}`);
  if(tl.declined.length)bits.push(`No pueden: ${tl.declined.map(e=>esc(firstName(nameOf(e.employee_id)))).join(', ')}`);
  if(tl.withdrawn.length&&o.status!=='asignado')bits.push(`Se retiraron: ${tl.withdrawn.map(e=>esc(firstName(nameOf(e.employee_id)))).join(', ')}`);
  if((o.status||'abierto')==='abierto'){
    const fit=C().poolFor(active(),state()?.employees,o);
    if(fit.length)bits.push(`Banco: ${fit.length} pueden ese turno`);
  }
  return bits.length?`<p class="os-track">${bits.join(' · ')}</p>`:'';
}

// Tarjeta del banco: pago por turno de cada área y quiénes están.
function cardHtml(){
  if(!isAdmin()||!C())return '';
  const set=state()?.settings||{};
  const amt=a=>{const raw=set.reliefAmount?.[a];return raw===''||raw==null?'':String(raw)};
  const amounts=`<div class="os-row rp-amounts"><label class="sx-f">Pago por turno · Isla<input inputmode="numeric" data-rp-amount="ISLA" value="${esc(amt('ISLA'))}" placeholder="${esc(String(amountFor('ISLA')))}"></label>
    <label class="sx-f">Tienda<input inputmode="numeric" data-rp-amount="TIENDA" value="${esc(amt('TIENDA'))}" placeholder="${esc(String(amountFor('TIENDA')))}"></label></div>`;
  let body='';
  if(S.status==='missing')body='<p class="os-mini">Para el banco falta aplicar la migración <code>20270129120000_banco_reemplazos.sql</code> en Supabase. Mientras tanto, los turnos disponibles funcionan como antes.</p>';
  else if(S.status!=='ready')body='<p class="os-mini">Cargando el banco…</p>';
  else{
    const from=new Date(Date.now()-90*864e5).toISOString().slice(0,10);
    const cov=C().covered(state()?.openShifts,from);
    const emps=state()?.employees||[];
    const rows=S.pool.filter(r=>emps.some(e=>String(e.id)===String(r.employee_id)&&e.active!==false))
      .sort((a,b)=>Number(b.active!==false)-Number(a.active!==false)||nameOf(a.employee_id).localeCompare(nameOf(b.employee_id),'es'));
    const on=rows.filter(r=>r.active!==false),off=rows.filter(r=>r.active===false);
    const area=id=>/tienda/i.test(String(emps.find(e=>String(e.id)===String(id))?.area||''))?'Tienda':'Isla';
    const row=r=>`<div class="rp-row${r.active===false?' off':''}"><div><b>${esc(nameOf(r.employee_id))}</b><span class="sx-chip">${area(r.employee_id)}</span>
        <small>${esc(C().summary(r.days)||'sin días marcados')}${cov[r.employee_id]?` · cubrió ${cov[r.employee_id]} en 90 días`:''}</small>
        ${r.note?`<small class="rp-note">«${esc(r.note)}»</small>`:''}${r.admin_note?`<small class="rp-anote">Tu nota: ${esc(r.admin_note)}</small>`:''}</div>
      <div class="rp-acts"><button type="button" class="btn small" data-rp-note="${esc(r.employee_id)}"${S.busy?' disabled':''}>Nota</button>
        <button type="button" class="btn small" data-rp-set="${esc(r.employee_id)}" data-v="${r.active===false?'1':'0'}"${S.busy?' disabled':''}>${r.active===false?'Volver al banco':'Sacar'}</button></div></div>`;
    body=on.length?`<div class="rp-list">${on.map(row).join('')}</div>`:'<p class="os-none">Nadie se ha anotado todavía. Desde su portal, en Solicitudes, tocan «Anotarme» y marcan qué días y turnos pueden.</p>';
    if(off.length)body+=`<h4 class="os-sep">Fuera del banco</h4><div class="rp-list">${off.map(row).join('')}</div>`;
  }
  return `<div class="sx-card rp-card"><div class="sx-ph" style="margin:0"><div><h3>Banco de reemplazos</h3><p class="sx-sub">Las que quieren turnos extra. Se anotan desde su portal y les avisamos primero.</p></div>${S.status==='ready'?`<span class="sx-chip info">${active().length}</span>`:''}</div>
    ${amounts}<p class="os-mini">El monto sale en el aviso y queda como jornada adicional cuando se asigna el turno. Vacío = el pago por defecto de jornada adicional.</p>${body}</div>`;
}

/* ------------------------------------------------------------ acciones */
async function setAdmin(employeeId,activeV,note){
  const db=client(),company=companyId();
  if(!db||!company||S.busy)return;
  S.busy='1';rerender();
  try{
    const {data,error}=await db.rpc('relief_pool_admin_set',{p_company_id:company,p_employee_id:employeeId,p_active:activeV,p_admin_note:note});
    if(error)throw error;
    const i=S.pool.findIndex(r=>String(r.employee_id)===String(employeeId));
    if(i>=0)S.pool[i]={...S.pool[i],...data};else if(data)S.pool.push(data);
    toast(activeV?'Listo':'Sacada del banco');
  }catch(error){toast(missing(error)?'Falta la migración del banco de reemplazos.':(error?.message||'No se pudo guardar.'))}
  S.busy='';rerender();
}
function onClick(t){
  if(t.dataset.rpSet){
    const r=S.pool.find(x=>String(x.employee_id)===t.dataset.rpSet);
    const on=t.dataset.v==='1';
    if(!on&&!confirm(`¿Sacar a ${nameOf(t.dataset.rpSet)} del banco? Ya no le llegarán primero los avisos (puede volver a anotarse).`))return true;
    setAdmin(t.dataset.rpSet,on,r?.admin_note||null);return true;
  }
  if(t.dataset.rpNote){
    const r=S.pool.find(x=>String(x.employee_id)===t.dataset.rpNote);
    const v=prompt(`Nota para ${nameOf(t.dataset.rpNote)} (la ve en su portal):`,r?.admin_note||'');
    if(v===null)return true;
    setAdmin(t.dataset.rpNote,r?.active!==false,v.trim().slice(0,200)||null);return true;
  }
  return false;
}
document.addEventListener('change',event=>{
  const a=event.target?.dataset?.rpAmount;if(!a||!isAdmin())return;
  const s=state();if(!s)return;
  const v=C()?.parseAmount(event.target.value);
  s.settings=s.settings||{};
  s.settings.reliefAmount={...(s.settings.reliefAmount||{}),[a]:v==null?'':v};
  event.target.value=v==null?'':String(v);
  window.save?.();
  toast(`Pago por turno de ${a==='TIENDA'?'tienda':'isla'}: ${v==null?'el de jornada adicional':money(v)}`);
  rerender();
});

window.ReliefPool={state:S,load,amountFor,formHint,trackHtml,cardHtml,onClick,setAdmin};
})();
