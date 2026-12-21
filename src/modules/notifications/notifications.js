(function(){
'use strict';

/* Avisos al celular (administrador y jefas). Activa los avisos en este equipo y, para el administrador,
   define qué se avisa y el horario silencioso (app_state.settings.push), muestra quién tiene avisos
   activos y qué falta instalar en Supabase. El envío lo hace push-client.js + Edge Function notify. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const P=()=>window.ShiftControlPush;
const current=()=>window.ShiftControlState?.get?.()||window.state||{};
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  bell:'<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  phone:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  moon:'<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  check:'<path d="m5 12 5 5 9-10"/>',send:'<path d="M4 12 20 4l-6 16-3-7z"/>',
  warn:'<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>'
};
// [clave en settings.push.events, título, detalle, a quién]
const EVENTS=[
  ['requests','Solicitud nueva','Vacaciones, permiso o cambio de turno pedido desde el portal o por la jefa','Administración y jefa del área'],
  ['answers','Solicitud respondida','Aprobada o rechazada, con el comentario','La trabajadora'],
  ['shifts','Te cambiaron un turno','Cuando se mueve su rol de los próximos 21 días','La trabajadora'],
  ['swaps','Cambio entre compañeras','Ofrecimiento, respuesta y aviso a la jefatura para aprobar','Las dos y la jefatura'],
  ['reminders','Recordatorio del turno','Una vez al día: «Mañana a las 07:00: turno B»','La trabajadora'],
  ['expiries','Documento por vencer','Contratos y documentos con fecha de vencimiento: a 30, 7, 1 y 0 días','Administración'],
  ['fuel','Combustible','Al subir el informe del controlador: agua en un estanque o un combustible que alcanza para pocos días','Administración y jefa de isla'],
  ['notices','Comunicados','Al publicar un comunicado y al recordar a las que no lo han leído','Las trabajadoras'],
  ['spills','Derrame grande','Cuando se registra en el portal un derrame de más de 20 litros','Administración y jefa de isla'],
  ['todos','Mis pendientes','A las 08:00: «Hoy tienes 2 pendientes»','Administración']
];
const S={device:null,busy:false,devices:null,devicesError:'',missing:false,test:null};

function prefs(){
  const p=current().settings?.push||{};
  const ev=p.events||{};
  return {enabled:!!p.enabled,events:Object.fromEntries(EVENTS.map(([k])=>[k,ev[k]!==false])),
    quietFrom:typeof p.quietFrom==='string'?p.quietFrom:'22:00',quietTo:typeof p.quietTo==='string'?p.quietTo:'07:00'};
}
function savePrefs(next){
  const st=current();
  st.settings=st.settings||{};
  st.settings.push={...(st.settings.push||{}),...next};
  if(typeof window.save==='function')window.save();
}
async function refreshDevice(){
  S.device=P()?await P().status():'unsupported';
  render();
}
async function loadDevices(){
  if(!isAdmin())return;
  const db=client();
  if(!db||!companyId())return;
  try{
    const {data,error}=await db.rpc('push_devices',{p_company_id:companyId()});
    if(error)throw error;
    S.devices=Array.isArray(data)?data:[];S.devicesError='';S.missing=false;
  }catch(error){
    const code=String(error?.code||'');
    S.missing=code==='PGRST202'||code==='42883'||/could not find the function|does not exist/i.test(String(error?.message||''));
    S.devices=null;S.devicesError=S.missing?'':String(error?.message||error);
  }
  render();
}

/* --------------------------------------------------------------- vista */
function root(){
  const section=$('pushAlerts');if(!section)return null;
  let el=$('pushAlertsRoot');
  if(!el){el=document.createElement('div');el.id='pushAlertsRoot';section.appendChild(el)}
  return el;
}
const tg=(on,attrs,label)=>`<button type="button" class="nv-tg${on?' on':''}" role="switch" aria-checked="${on}" aria-label="${esc(label)}" ${attrs}><i></i></button>`;
function deviceCard(){
  const st=S.device;
  const text={
    unsupported:['bad','Este navegador no permite avisos','Usa Chrome, Edge o Firefox en el computador, Chrome en Android o la app instalada en iPhone (iOS 16.4 o más).'],
    'ios-install':['warn','En iPhone, primero instala la app','Toca Compartir y luego «Agregar a inicio». Abre ShiftControl desde ese ícono y vuelve aquí a activar los avisos.'],
    denied:['bad','Bloqueaste los avisos para esta página','Ábrelos en el candado de la barra de direcciones (o en Ajustes del celular) y vuelve a intentar.'],
    off:['','Este equipo no recibe avisos','Actívalos para que te lleguen aunque la app esté cerrada.'],
    on:['ok','Este equipo recibe avisos','Te llegan a este navegador aunque la app esté cerrada.']
  }[st]||['','Revisando este equipo…',''];
  const btn=st==='on'
    ?`<button type="button" class="btn" data-nv-test ${S.busy?'disabled':''}>${svg(ICON.send)}Mandar una prueba</button><button type="button" class="btn" data-nv-off ${S.busy?'disabled':''}>Desactivar aquí</button>`
    :st==='off'?`<button type="button" class="btn primary" data-nv-on ${S.busy?'disabled':''}>${svg(ICON.bell)}Activar avisos aquí</button>`:'';
  const test=S.test?`<div class="sx-alert ${S.test.cls}" style="margin-top:12px"><span class="sx-ico ${S.test.cls}">${svg(S.test.cls==='ok'?ICON.check:ICON.warn)}</span><div><b>${esc(S.test.title)}</b>${esc(S.test.text)}</div></div>`:'';
  return `<div class="sx-card nv-dev"><div class="nv-devh"><span class="nv-ico ${text[0]}">${svg(ICON.phone)}</span><div><b>${esc(text[1])}</b><small>${esc(text[2])}</small></div></div>
    ${btn?`<div class="nv-acts">${btn}</div>`:''}${test}</div>`;
}
function configCard(){
  const p=prefs();
  const rows=EVENTS.map(([k,t,d,who])=>`<div class="nv-r"><div><b>${esc(t)}</b><small>${esc(d)}</small></div><span class="nv-who">${esc(who)}</span><span>${tg(p.events[k],`data-nv-ev="${k}" ${p.enabled?'':'disabled'}`,t)}</span></div>`).join('');
  return `<div class="sx-card"><div class="sx-ph"><div><h3>Qué avisa y a quién</h3><p class="sx-sub">Cada persona recibe solo lo suyo. Las trabajadoras activan los avisos desde su portal (Mi cuenta).</p></div>${tg(p.enabled,'data-nv-master','Avisos de la empresa')}</div>
    ${p.enabled?'':`<div class="sx-alert info"><span class="sx-ico info">${svg(ICON.info)}</span><div><b>Avisos apagados para la empresa</b>Enciéndelos arriba a la derecha cuando ya esté instalado lo de Supabase (abajo).</div></div>`}
    <div class="nv-t${p.enabled?'':' off'}"><div class="nv-r nv-hd"><div>Aviso</div><span>Para</span><span></span></div>${rows}</div>
    <div class="nv-quiet">${svg(ICON.moon)}<div><b>Silencio de noche</b><small>Entre esas horas los avisos llegan sin sonido ni vibración</small></div>
      <label>De <input type="time" value="${esc(p.quietFrom)}" data-nv-q="quietFrom" ${p.enabled?'':'disabled'}></label><label>a <input type="time" value="${esc(p.quietTo)}" data-nv-q="quietTo" ${p.enabled?'':'disabled'}></label></div></div>`;
}
function devicesCard(){
  let body;
  if(S.missing)body='<div class="sx-empty">Aún no está la tabla de avisos en Supabase (paso 1).</div>';
  else if(S.devicesError)body=`<div class="sx-empty">No se pudo leer: ${esc(S.devicesError)}</div>`;
  else if(!S.devices)body='<div class="sx-empty">Cargando…</div>';
  else if(!S.devices.length)body='<div class="sx-empty">Nadie ha activado los avisos todavía.</div>';
  else body=S.devices.map(d=>`<div class="nv-who-r"><span class="nv-av">${esc(String(d.label||'?').split(/\s+/).map(x=>x[0]).slice(0,2).join('').toUpperCase())}</span><div><b>${esc(d.label)}</b><small>${esc(d.kind)} · ${d.devices} equipo${d.devices===1?'':'s'}${d.lastOk?` · último aviso ${new Date(d.lastOk).toLocaleDateString('es-CL')}`:''}</small></div>${d.failing?`<span class="sx-chip warn">${d.failing} con error</span>`:''}</div>`).join('');
  return `<div class="sx-card"><div class="sx-ph"><div><h3>Quién tiene avisos</h3><p class="sx-sub">Equipos donde alguien activó los avisos</p></div><span class="sx-ico">${svg(ICON.users)}</span></div>${body}</div>`;
}
function setupCard(){
  const step=(ok,t,d)=>`<li class="${ok===true?'ok':ok===false?'bad':''}"><i>${ok===true?svg(ICON.check):''}</i><div><b>${t}</b><small>${d}</small></div></li>`;
  const table=S.missing?false:S.devices?true:null;
  const fn=P()?.lastResult;
  const fnOk=fn?fn.ok===true:null;
  const fnText=fn&&!fn.ok?(fn.code==='sin_vapid'?'Faltan los secretos VAPID en Edge Functions → Secrets.':P()?.functionMissing?'La función notify no está publicada.':esc(fn.error||'Error')):'Se comprueba con «Mandar una prueba».';
  return `<div class="sx-card nv-setup"><div class="sx-ph"><div><h3>Para que funcione</h3><p class="sx-sub">Se instala una vez en Supabase. Los pasos están en docs/avisos-celular.md</p></div></div>
    <ol>${step(table,'1. Migración 20261225120000_push_avisos.sql','SQL Editor → pegar y ejecutar')}
    ${step(fnOk,'2. Edge Function notify y sus secretos',fnText)}
    ${step(null,'3. Aviso diario (opcional)','Un cron a las 18:00 llama a notify con el evento daily: recordatorio del turno y documentos por vencer')}</ol></div>`;
}
function phoneCard(){
  const emps=(current().employees||[]).filter(e=>e&&e.active!==false);
  const a=emps[0]?.name||'Valentina Muñoz',b=emps[1]?.name||'Catalina Pérez';
  const note=(t,body,when)=>`<div class="nv-n"><div class="nv-nh"><img src="src/assets/app/icon-192.png" alt=""><span>ShiftControl</span><em>${when}</em></div><b>${esc(t)}</b><p>${esc(body)}</p></div>`;
  return `<div class="nv-ph"><div class="nv-scr"><div class="nv-isl"></div><div class="nv-time">18:42</div>
    ${note('Nueva solicitud',`${a} pide permiso del jue 24-12.`,'ahora')}
    ${note('Cambio de turno para aprobar',`${a} y ${b} acordaron cambiar el sáb 26-12. Falta tu aprobación.`,'hace 5 min')}
    ${note('Tu próximo turno','Mañana a las 07:00: turno B (07:00–15:00).','ayer')}<div class="nv-bar"></div></div><div class="nv-cap">Así se ven en el celular</div></div>`;
}
function render(){
  const el=root();if(!el)return;
  if(S.device===null){S.device='';refreshDevice()}
  const head=`<div class="sx-head"><div><h1>Avisos al celular</h1><p>La app avisa sola lo importante: a la jefatura cuando hay algo que decidir y a cada trabajadora cuando le responden, le cambian el turno o le toca trabajar.</p></div></div>`;
  const left=isAdmin()?`${deviceCard()}${configCard()}${devicesCard()}`:deviceCard();
  const right=isAdmin()?`${phoneCard()}${setupCard()}`:phoneCard();
  el.innerHTML=`<div class="sx nv">${head}<div class="nv-grid"><div class="nv-col">${left}</div><div class="nv-col">${right}</div></div></div>`;
}

/* --------------------------------------------------------------- acciones */
async function act(fn){
  if(S.busy)return;
  S.busy=true;render();
  try{await fn()}catch(error){S.test={cls:'bad',title:'No se pudo',text:String(error?.message||error)};if(error?.missing)S.missing=true}
  S.busy=false;
  await refreshDevice();
}
function onClick(event){
  const t=event.target.closest('button');if(!t||t.disabled)return;
  if(t.dataset.nvOn!==undefined)act(async()=>{await P().enable();S.test={cls:'ok',title:'Avisos activados en este equipo',text:'Toca «Mandar una prueba» para comprobar que llegan.'};loadDevices()});
  else if(t.dataset.nvOff!==undefined)act(async()=>{await P().disable();S.test=null;notify('Avisos desactivados en este equipo');loadDevices()});
  else if(t.dataset.nvTest!==undefined)act(async()=>{
    const r=await P().send('test',{},{force:true});
    if(r?.ok&&r.sent)S.test={cls:'ok',title:'Prueba enviada',text:'Debería llegarte en unos segundos.'};
    else if(r?.ok)S.test={cls:'warn',title:'No había equipos para avisar',text:'Vuelve a activar los avisos en este equipo.'};
    else S.test={cls:'bad',title:'La prueba no salió',text:r?.code==='sin_vapid'?'Faltan los secretos VAPID de la función notify en Supabase.':P()?.functionMissing?'Falta publicar la Edge Function notify en Supabase.':String(r?.error||'Error desconocido')};
  });
  else if(t.dataset.nvMaster!==undefined){if(!isAdmin())return;savePrefs({enabled:!prefs().enabled});render()}
  else if(t.dataset.nvEv){if(!isAdmin())return;const p=prefs();savePrefs({events:{...p.events,[t.dataset.nvEv]:!p.events[t.dataset.nvEv]}});render()}
}
function onChange(event){
  const k=event.target.dataset?.nvQ;
  if(!k||!isAdmin())return;
  if(/^\d{2}:\d{2}$/.test(event.target.value)){savePrefs({[k]:event.target.value});notify('Horario silencioso guardado')}
}
function init(){
  const section=$('pushAlerts');
  if(!section||section.dataset.nvReady)return;
  section.dataset.nvReady='1';
  root();
  section.addEventListener('click',onClick);
  section.addEventListener('change',onChange);
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was){S.test=null;render();refreshDevice();loadDevices()}was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
}

window.NotificationsUI={init,render,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
