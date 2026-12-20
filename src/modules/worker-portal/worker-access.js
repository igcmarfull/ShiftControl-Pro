(function(){
'use strict';

/* Portal de trabajadoras (solo administrador): quién tiene acceso al Portal
   de la trabajadora, invitar por correo, reenviar el enlace y quitar o pausar
   el acceso. Lee public.worker_accounts (RLS: el administrador ve las de su
   empresa) e invita con la Edge Function invite-worker. Sin la migración
   20261222120000_worker_portal.sql la página lo dice y no hace nada más.
   «Invitar a las N» usa el correo de la ficha de cada persona; el cartel A4
   con el código QR de la app se imprime como PDF (QR con
   src/vendor/qrcode-generator.js, sin red). */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text)};
const initials=name=>String(name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0]).join('').toUpperCase();
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  plus:'<path d="M12 5v14M5 12h14"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  warn:'<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  phone:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  refresh:'<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  send:'<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4z"/>',
  print:'<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>'
};
const validEmail=value=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value||'').trim());
const S={accounts:[],loaded:false,loading:false,missing:false,error:'',filter:'all',layer:null,busy:false,layerError:'',bulk:null,bulkError:''};

function ago(iso){
  if(!iso)return '—';
  const ms=Date.now()-new Date(iso).getTime();
  const min=Math.round(ms/60000);
  if(min<2)return 'recién';
  if(min<60)return `hace ${min} min`;
  const h=Math.round(min/60);
  if(h<24)return `hace ${h} h`;
  const d=Math.round(h/24);
  if(d===1)return 'ayer';
  if(d<30)return `hace ${d} días`;
  return new Date(iso).toLocaleDateString('es-CL',{day:'numeric',month:'short'});
}

async function load(){
  if(S.loading)return;
  const db=client();
  if(!db||!companyId()){S.error='No hay conexión con el servidor.';render();return}
  S.loading=true;
  try{
    const {data,error}=await db.from('worker_accounts').select('user_id, employee_id, email, display_name, active, invited_at, last_seen_at').eq('company_id',companyId());
    if(error){
      if(error.code==='42P01'||error.code==='PGRST205'||/worker_accounts/.test(error.message||'')&&/not find|does not exist/i.test(error.message||'')){S.missing=true;S.accounts=[]}
      else throw error;
    }else{
      S.missing=false;S.accounts=data||[];
    }
    S.error='';
  }catch(error){
    S.error=error?.message||'No se pudieron leer los accesos.';
  }
  S.loading=false;S.loaded=true;
  render();
}

function rows(){
  const employees=(state()?.employees||[]).filter(e=>e&&e.active!==false);
  const byEmp=new Map(S.accounts.map(a=>[String(a.employee_id),a]));
  return employees.map(e=>{
    const a=byEmp.get(String(e.id))||null;
    let status=validEmail(e.email)?'ready':'none';
    if(a&&!a.active)status='paused';
    else if(a&&a.last_seen_at)status='active';
    else if(a)status='invited';
    return {e,a,status};
  }).sort((x,y)=>{
    const o={invited:0,active:1,ready:2,paused:3,none:4};
    return (o[x.status]-o[y.status])||String(x.e.name).localeCompare(String(y.e.name),'es');
  });
}
const STATUS={active:['Activa','ok'],invited:['Invitación enviada','warn'],ready:['Lista para invitar','info'],paused:['Pausada',''],none:['Falta correo','']};

function kpisHtml(list){
  const withAccess=list.filter(r=>r.status==='active'||r.status==='invited').length;
  const week=list.filter(r=>r.a?.last_seen_at&&Date.now()-new Date(r.a.last_seen_at).getTime()<7*86400000).length;
  const invited=list.filter(r=>r.status==='invited');
  const none=list.filter(r=>r.status==='none'||r.status==='ready');
  const month=new Date().toISOString().slice(0,7);
  const reqs=(state()?.requests||[]).filter(r=>String(r.requestedAt||'').slice(0,7)===month);
  const portal=reqs.filter(r=>r.source==='portal').length;
  const names=arr=>{const f=arr.slice(0,2).map(r=>r.e.name.split(/\s+/)[0]);return arr.length>2?`${f.join(', ')} y ${arr.length-2} más`:f.join(' y ')};
  return `<div class="sx-kpis">
    <div class="sx-kpi ok"><small>Con acceso</small><b>${withAccess} de ${list.length}</b><span>Entraron esta semana: ${week}</span></div>
    <div class="sx-kpi ${invited.length?'warn':''}"><small>Invitaciones sin abrir</small><b>${invited.length}</b><span>${invited.length?esc(names(invited)):'Ninguna'}</span></div>
    <div class="sx-kpi"><small>Sin acceso</small><b>${none.length}</b><span>${none.length?esc(names(none)):'Todo el equipo tiene acceso'}</span></div>
    <div class="sx-kpi"><small>Pedidas desde el portal</small><b>${portal}</b><span>solicitudes este mes (de ${reqs.length})</span></div>
  </div>`;
}

function actionsHtml(r){
  const id=esc(r.e.id);
  if(S.missing)return '';
  if(r.status==='ready')return `<button type="button" class="btn primary" data-wa-invite="${id}"${S.bulk?' disabled':''}>${svg(ICON.plus)}Invitar</button>`;
  if(r.status==='none')return `<button type="button" class="btn" data-wa-invite="${id}"${S.bulk?' disabled':''}>${svg(ICON.plus)}Agregar correo</button>`;
  if(r.status==='paused')return `<button type="button" class="btn" data-wa-active="${id}" data-on="1">Reactivar</button><button type="button" class="btn rq-no" data-wa-remove="${id}">Quitar</button>`;
  const resend=`<button type="button" class="btn" data-wa-resend="${id}">${r.status==='invited'?'Reenviar enlace':'Enviar enlace'}</button>`;
  return `${resend}<button type="button" class="btn" data-wa-active="${id}" data-on="0">Pausar</button><button type="button" class="btn rq-no" data-wa-remove="${id}">Quitar</button>`;
}

function tableHtml(list){
  const without=r=>r.status==='none'||r.status==='ready';
  const shown=S.filter==='none'?list.filter(without):S.filter==='with'?list.filter(r=>!without(r)):list;
  if(!list.length)return '<div class="sx-empty"><b>No hay personal activo</b>Agrega trabajadores en Personal para darles acceso.</div>';
  const body=shown.map(r=>{
    const [label,tone]=STATUS[r.status];
    const mail=r.a?.email||r.e.email||'';
    return `<tr><td><div class="wa-n"><span>${esc(initials(r.e.name))}</span><div><b>${esc(r.e.name)}</b><small>${esc([r.e.area,r.e.shift?`turno ${r.e.shift}`:''].filter(Boolean).join(' · '))}</small></div></div></td>
      <td>${mail?esc(mail):'<span class="sx-muted">Sin correo</span>'}${!r.a&&mail?'<small>de la ficha</small>':''}</td>
      <td><span class="sx-chip ${tone}">${esc(label)}</span></td>
      <td class="n">${esc(r.a?ago(r.a.last_seen_at||null):'—')}${r.a&&!r.a.last_seen_at?`<small>invitada ${esc(ago(r.a.invited_at))}</small>`:''}</td>
      <td><div class="wa-acts">${actionsHtml(r)}</div></td></tr>`;
  }).join('');
  const cards=shown.map(r=>{
    const [label,tone]=STATUS[r.status];
    const mail=r.a?.email||r.e.email||'';
    return `<div class="wa-card"><div class="wa-n"><span>${esc(initials(r.e.name))}</span><div><b>${esc(r.e.name)}</b><small>${esc(mail||'Sin correo')}${!r.a&&mail?' · de la ficha':''}</small></div><span class="sx-chip ${tone}">${esc(label)}</span></div>${r.a?`<p class="sx-sub">${r.a.last_seen_at?`Entró ${esc(ago(r.a.last_seen_at))}`:`Invitada ${esc(ago(r.a.invited_at))}`}</p>`:''}<div class="wa-acts">${actionsHtml(r)}</div></div>`;
  }).join('');
  return `<div class="sx-tw wa-desk"><table class="sx-table"><thead><tr><th>Persona</th><th>Correo</th><th>Estado</th><th class="n">Última vez</th><th></th></tr></thead><tbody>${body||'<tr><td colspan="5" class="sx-muted">Nadie en este filtro.</td></tr>'}</tbody></table></div>
    <div class="wa-mob">${cards||'<p class="sx-muted">Nadie en este filtro.</p>'}</div>`;
}

function render(){
  const el=$('workerAccessRoot');
  if(!el)return;
  if(!isAdmin()){el.innerHTML='<div class="sx"><div class="sx-card"><div class="sx-empty">Solo el administrador administra el portal.</div></div></div>';return}
  const list=rows();
  const head=`<div class="sx-head"><div><h1>Portal de trabajadoras</h1><p>Cada persona entra con su correo desde el celular y ve solo lo suyo: sus turnos, su saldo de vacaciones y sus solicitudes. Lo que pide llega a Solicitudes como siempre.</p></div><div class="sx-acts"><button type="button" class="btn" data-wa-reload>${svg(ICON.refresh)}Actualizar</button></div></div>`;
  const setup=S.missing?`<div class="sx-alert warn"><div><b>Falta activar el portal en Supabase</b>Aplica la migración <code>20261222120000_worker_portal.sql</code> en el SQL Editor y publica la función <code>invite-worker</code>. Mientras tanto nadie puede entrar al portal y el resto de la app sigue igual.</div></div>`:'';
  const err=S.error?`<div class="sx-alert"><div><b>No se pudieron leer los accesos</b>${esc(S.error)}</div><button type="button" class="btn" data-wa-reload>Reintentar</button></div>`:'';
  const what=`<div class="sx-card wa-what"><h3>Qué ve y qué no</h3><div class="wa-cols"><div><b class="ok">${svg(ICON.check)}Ve</b><ul><li>Sus turnos de las próximas semanas y sus horas</li><li>Su saldo de vacaciones y las que vienen</li><li>Sus solicitudes y la respuesta</li><li>Los nombres de su área, solo para pedir un cambio de turno</li></ul></div><div><b class="bad">${svg(ICON.x)}No ve</b><ul><li>Turnos ni datos de otras personas</li><li>Sueldos, RUT, teléfonos ni evaluaciones</li><li>Caja, faltantes, ventas ni Finanzas</li><li>Ninguna otra pantalla de la app</li></ul></div></div>
    <p class="sx-sub wa-how">${svg(ICON.phone)}Cómo entra: recibe un correo, crea su contraseña y queda en el portal. Después entra en esta misma dirección con su correo y contraseña.</p></div>`;
  const loading=!S.loaded?'<div class="sx-card"><div class="sx-empty">Cargando accesos…</div></div>':'';
  const tools=S.loaded?`${bulkHtml(list)}${posterCardHtml()}`:'';
  el.innerHTML=`<div class="sx wa">${head}${setup}${err}${S.loaded?kpisHtml(list):''}${loading}${tools}${S.loaded?`<div class="sx-card"><div class="sx-ph"><div><h3>Accesos</h3><p class="sx-sub">Personal activo de isla y tienda</p></div><div class="sx-seg">${[['all','Todas'],['with','Con acceso'],['none','Sin acceso']].map(([k,l])=>`<button type="button" class="${S.filter===k?'on':''}" data-wa-filter="${k}">${l}</button>`).join('')}</div></div>${tableHtml(list)}</div>`:''}${what}</div>`;
}

/* -------------------------------------------- invitar a todas y cartel */
function bulkHtml(list){
  if(S.missing)return '';
  const ready=list.filter(r=>r.status==='ready');
  const err=S.bulkError?`<div class="sx-alert"><div><b>Algunas invitaciones no salieron</b>${esc(S.bulkError)}</div><button type="button" class="btn" data-wa-bulk-ok>Entendido</button></div>`:'';
  if(S.bulk){
    const pct=Math.round(S.bulk.done/S.bulk.total*100);
    return `${err}<div class="sx-card wa-tool wa-bulk"><i class="wa-ti">${svg(ICON.send)}</i><div><b>Invitando ${Math.min(S.bulk.done+1,S.bulk.total)} de ${S.bulk.total}…</b><div class="wa-prog"><i style="width:${pct}%"></i></div></div></div>`;
  }
  if(!ready.length)return err;
  const first=ready.map(r=>String(r.e.name).split(/\s+/)[0]);
  const names=first.length>5?`${first.slice(0,5).join(', ')} y ${first.length-5} más`:first.length>1?`${first.slice(0,-1).join(', ')} y ${first[first.length-1]}`:first[0];
  return `${err}<div class="sx-card wa-tool wa-bulk"><i class="wa-ti">${svg(ICON.send)}</i><div><b>${ready.length===1?'1 persona tiene correo en su ficha y aún no tiene acceso':`${ready.length} personas tienen correo en su ficha y aún no tienen acceso`}</b><small>${esc(names)}</small></div><button type="button" class="btn primary" data-wa-bulk>${ready.length===1?'Invitarla':`Invitar a las ${ready.length}`}</button></div>`;
}

function posterCardHtml(){
  return `<div class="sx-card wa-tool wa-postc"><i class="wa-ti">${svg(ICON.print)}</i><div><b>Cartel para la estación</b><small>PDF A4 con el código QR de la app, para que entren desde el celular. Imprímelo y pégalo en la sala de descanso.</small></div><button type="button" class="btn" data-wa-poster>${svg(ICON.print)}Descargar cartel</button><div class="wa-pv" aria-hidden="true">${posterHtml()}</div></div>`;
}

function appUrl(){
  const path=location.pathname.replace(/index\.html$/,'');
  return `${location.origin}${path}`;
}
function qrSvg(text){
  if(typeof window.qrcode!=='function')return '';
  try{
    const qr=window.qrcode(0,'M');
    qr.addData(text);qr.make();
    const n=qr.getModuleCount(),q=4;
    let d='';
    for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))d+=`M${c+q} ${r+q}h1v1h-1z`;
    return `<svg viewBox="0 0 ${n+q*2} ${n+q*2}" shape-rendering="crispEdges" role="img" aria-label="Código QR de ${esc(text)}"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#0b1220"/></svg>`;
  }catch(_error){return ''}
}
function posterHtml(){
  const url=appUrl();
  const company=state()?.settings?.company||window.AuthContext?.get?.()?.companyName||'la estación';
  const host=url.replace(/^https?:\/\//,'').replace(/\/$/,'');
  const qr=qrSvg(url);
  return `<div class="wa-a4"><img class="wa-a4-logo" src="src/assets/prosercom-logo.png" alt="Prosercom">
    <h1>Revisa tus turnos<br>desde el celular</h1>
    <p class="wa-a4-sub">Turnos, vacaciones y solicitudes en un solo lugar.</p>
    <div class="wa-a4-qr">${qr||`<b>${esc(host)}</b>`}</div>
    <ol><li>Escanea el código con la cámara del celular.</li><li>Entra con el correo que te llegó de ${esc(company)} y crea tu contraseña.</li><li>Para tenerla como app: en iPhone toca Compartir → «Agregar a inicio»; en Android, menú ⋮ → «Instalar app».</li></ol>
    <div class="wa-a4-url">${esc(host)}</div>
    <div class="wa-a4-foot">Solo tú ves tu información · ${esc(company)}</div></div>`;
}
function printPoster(){
  let portal=$('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=$('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=posterHtml();
  const title=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title='Cartel portal de trabajadoras';
  const done=()=>{document.body.classList.remove('print-monthly');document.title=title;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  window.print();
}

async function inviteAll(){
  if(S.bulk||S.missing)return;
  const ready=rows().filter(r=>r.status==='ready');
  if(!ready.length)return;
  const list=ready.map(r=>`• ${r.e.name}: ${String(r.e.email).trim().toLowerCase()}`).join('\n');
  if(!confirm(`¿Invitar a ${ready.length===1?'esta persona':`estas ${ready.length} personas`}? A cada una le llega un correo para crear su contraseña.\n\n${list}`))return;
  S.bulk={done:0,total:ready.length};S.bulkError='';render();
  const failed=[];
  for(const r of ready){
    const email=String(r.e.email).trim().toLowerCase();
    try{
      const {data,error}=await client().functions.invoke('invite-worker',{body:{email,employeeId:String(r.e.id),displayName:r.e.name||''}});
      const problem=await functionError(error,data);
      if(problem)throw new Error(problem);
    }catch(error){
      failed.push(`${r.e.name}: ${error.message||'error'}`);
      if(/no está publicada/.test(error.message||'')){S.bulk.done=S.bulk.total;break}
    }
    S.bulk.done++;render();
  }
  const ok=ready.length-failed.length;
  S.bulk=null;S.bulkError=failed.join(' · ');
  if(ok>0)window.log?.(`Acceso al portal para ${ok} ${ok===1?'persona':'personas'} (invitación masiva)`);
  notify(failed.length?`Se invitó a ${ok} de ${ready.length}.`:`Invitaciones enviadas a ${ok} ${ok===1?'persona':'personas'}`);
  await load();
}

/* ---------------------------------------------------------- ventanas */
function layerHtml(){
  const L=S.layer;
  if(!L)return '';
  const emp=(state()?.employees||[]).find(e=>String(e.id)===String(L.employeeId));
  if(!emp)return '';
  return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Dar acceso al portal"><h3>Dar acceso a ${esc(emp.name)}</h3><p>Le llegará un correo para crear su contraseña. Con eso entra al portal desde el celular.${emp.email?'':' El correo no queda guardado en su ficha: agrégalo en Personal si quieres tenerlo ahí.'}</p>
    <label class="sx-f">Correo<input type="email" id="waEmail" value="${esc(L.email||emp.email||'')}" placeholder="nombre@correo.cl" autocomplete="off"></label>
    ${S.layerError?`<p class="wa-err" role="alert">${esc(S.layerError)}</p>`:''}
    <div class="sx-mod-acts"><button type="button" class="btn" data-wa-close>Cancelar</button><button type="button" class="btn primary" data-wa-send${S.busy?' disabled':''}>${S.busy?'Enviando…':'Enviar invitación'}</button></div></div>`;
}
function renderLayer(){
  let ov=document.querySelector('.wa-ov');
  if(!S.layer){ov?.remove();return}
  if(!ov){
    ov=document.createElement('div');ov.className='sx-ov wa-ov';document.body.appendChild(ov);
    ov.addEventListener('click',event=>{if(event.target===ov&&!S.busy)closeLayer();else onClick(event)});
  }
  ov.innerHTML=layerHtml();
  setTimeout(()=>$('waEmail')?.focus(),20);
}
function closeLayer(){S.layer=null;S.layerError='';renderLayer()}

async function functionError(error,data){
  if(error){
    let message=error.message||'No se pudo completar la acción.';
    try{if(error.context&&typeof error.context.json==='function'){const parsed=await error.context.json();if(parsed?.error)message=parsed.error}}catch(_e){}
    if(/Failed to send a request|404|not found/i.test(message))message='La función invite-worker no está publicada en Supabase.';
    return message;
  }
  return data?.error||'';
}

async function invite(){
  const L=S.layer;if(!L||S.busy)return;
  const email=String($('waEmail')?.value||'').trim().toLowerCase();
  L.email=email;
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){S.layerError='Escribe un correo válido.';renderLayer();return}
  const emp=(state()?.employees||[]).find(e=>String(e.id)===String(L.employeeId));
  S.busy=true;S.layerError='';renderLayer();
  try{
    const {data,error}=await client().functions.invoke('invite-worker',{body:{email,employeeId:String(L.employeeId),displayName:emp?.name||''}});
    const problem=await functionError(error,data);
    if(problem)throw new Error(problem);
    S.busy=false;closeLayer();
    notify(data?.invited===false?`${emp?.name||'La persona'} ya tenía cuenta: quedó con acceso. Usa «Enviar enlace» si no recuerda su contraseña.`:`Invitación enviada a ${email}`);
    window.log?.(`Acceso al portal para ${emp?.name||L.employeeId}`);
    load();
  }catch(error){
    S.busy=false;S.layerError=error.message||'No se pudo enviar la invitación.';renderLayer();
  }
}

const accountOf=employeeId=>S.accounts.find(a=>String(a.employee_id)===String(employeeId))||null;
const nameOf=employeeId=>(state()?.employees||[]).find(e=>String(e.id)===String(employeeId))?.name||'la persona';

async function resend(employeeId){
  const a=accountOf(employeeId);if(!a)return;
  try{
    await window.ShiftControlAuth.requestPasswordReset(a.email);
    notify(`Enlace enviado a ${a.email}`);
  }catch(error){
    notify(error?.status===429?'Ya se envió un enlace hace poco. Espera unos minutos.':`No se pudo enviar: ${error?.message||'error'}`);
  }
}
async function setActive(employeeId,on){
  const a=accountOf(employeeId);if(!a)return;
  if(!on&&!confirm(`¿Pausar el acceso de ${nameOf(employeeId)}? No podrá entrar al portal hasta que lo reactives.`))return;
  const {error}=await client().rpc('worker_account_set_active',{p_user_id:a.user_id,p_active:on});
  if(error){notify(`No se pudo cambiar: ${error.message}`);return}
  notify(on?'Acceso reactivado':'Acceso pausado');
  load();
}
async function remove(employeeId){
  const a=accountOf(employeeId);if(!a)return;
  if(!confirm(`¿Quitar el acceso al portal de ${nameOf(employeeId)}? Para volver a darlo tendrás que invitarla de nuevo.`))return;
  const {error}=await client().rpc('worker_account_remove',{p_user_id:a.user_id});
  if(error){notify(`No se pudo quitar: ${error.message}`);return}
  notify('Acceso quitado');
  window.log?.(`Acceso al portal quitado a ${nameOf(employeeId)}`);
  load();
}

function onClick(event){
  const t=event.target.closest('button');
  if(!t)return;
  const d=t.dataset;
  if(d.waFilter){S.filter=d.waFilter;render();return}
  if(d.waReload!==undefined){load();return}
  if(d.waInvite){S.layer={employeeId:d.waInvite};S.layerError='';renderLayer();return}
  if(d.waClose!==undefined){if(!S.busy)closeLayer();return}
  if(d.waSend!==undefined){invite();return}
  if(d.waResend){resend(d.waResend);return}
  if(d.waActive){setActive(d.waActive,d.on==='1');return}
  if(d.waRemove){remove(d.waRemove);return}
  if(d.waBulk!==undefined){inviteAll();return}
  if(d.waBulkOk!==undefined){S.bulkError='';render();return}
  if(d.waPoster!==undefined){printPoster();return}
}

function init(){
  const section=$('workerAccess');
  if(!section||section.dataset.waReady)return;
  section.dataset.waReady='1';
  section.addEventListener('click',onClick);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.layer&&!S.busy)closeLayer();if(event.key==='Enter'&&S.layer&&event.target?.id==='waEmail')invite()});
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was){render();if(isAdmin())load()}was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
}

window.WorkerAccessUI={init,render,load,state:S,posterHtml,appUrl};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
