(function(){
'use strict';

/* Avisos al celular: suscripción push de este equipo y envío de eventos a la Edge Function notify.
   - enable(): pide permiso, registra sw.js (solo push, sin caché) y guarda la suscripción con la RPC
     push_subscribe (migración 20261225120000_push_avisos.sql).
   - send(event, datos): le pide a notify que avise a quien corresponda. La función verifica todo en el
     servidor y arma el texto; aquí solo se dice qué pasó. Si los avisos están apagados en Configuración
     o la función no está instalada, no hace nada y no molesta.
   - Turnos cambiados: al guardar la planificación compara los próximos 21 días con lo que había y, tras
     20 s sin más cambios, avisa a cada trabajadora afectada (solo administrador y jefas). */

const VAPID=()=>window.SHIFTCONTROL_CONFIG?.vapidPublicKey||'';
const client=()=>window.ShiftControlAuth?.getClient?.();
const ctx=()=>window.AuthContext?.get?.()||{};
const current=()=>window.ShiftControlState?.get?.()||window.state||{};
const stateKey=()=>window.SHIFTCONTROL_CONFIG?.stateKey||'main';
const role=()=>ctx().role||window.ShiftControlPermissions?.getRole?.()||'';
let functionMissing=false;
let lastResult=null;

function supported(){
  return 'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window&&window.isSecureContext!==false&&!!VAPID();
}
function isIos(){return /iphone|ipad|ipod/i.test(navigator.userAgent||'')}
function standalone(){return window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone===true}
function keyBytes(base64){
  const s=base64.replace(/-/g,'+').replace(/_/g,'/');
  const bin=atob(s+'==='.slice((s.length+3)%4));
  return Uint8Array.from(bin,c=>c.charCodeAt(0));
}
function swUrl(){return new URL('sw.js',document.baseURI).href}
async function registration(create){
  if(!('serviceWorker' in navigator))return null;
  const existing=await navigator.serviceWorker.getRegistration(swUrl()).catch(()=>null);
  if(existing||!create)return existing||null;
  return navigator.serviceWorker.register(swUrl(),{scope:new URL('./',document.baseURI).pathname});
}
// 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on'
async function status(){
  if(!supported())return isIos()&&!standalone()&&'serviceWorker' in navigator?'ios-install':'unsupported';
  if(Notification.permission==='denied')return 'denied';
  const reg=await registration(false);
  const sub=reg?await reg.pushManager.getSubscription().catch(()=>null):null;
  return sub?'on':'off';
}
function missing(error){
  const code=String(error?.code||'');const text=String(error?.message||'');
  return code==='PGRST202'||code==='42883'||code==='42P01'||/could not find the function|does not exist/i.test(text);
}
async function enable(){
  if(!supported())throw new Error(isIos()?'En iPhone primero instala la app en la pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde ahí.':'Este navegador no permite avisos.');
  const db=client(),companyId=ctx().companyId;
  if(!db||!companyId)throw new Error('Sin conexión con el servidor.');
  const permission=await Notification.requestPermission();
  if(permission!=='granted')throw new Error(permission==='denied'?'Bloqueaste los avisos para esta página. Actívalos en los ajustes del navegador.':'No diste permiso para los avisos.');
  const reg=await registration(true);
  await navigator.serviceWorker.ready;
  let sub=await reg.pushManager.getSubscription();
  if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(VAPID())});
  const json=sub.toJSON();
  const {data,error}=await db.rpc('push_subscribe',{p_company_id:companyId,p_endpoint:json.endpoint,p_p256dh:json.keys?.p256dh,p_auth:json.keys?.auth,p_user_agent:(navigator.userAgent||'').slice(0,200)});
  if(error){
    await sub.unsubscribe().catch(()=>{});
    if(missing(error))throw Object.assign(new Error('Falta instalar los avisos en el servidor (migración 20261225120000_push_avisos.sql).'),{missing:true});
    throw error;
  }
  return data;
}
async function disable(){
  const reg=await registration(false);
  const sub=reg?await reg.pushManager.getSubscription().catch(()=>null):null;
  if(!sub)return false;
  const endpoint=sub.endpoint;
  await sub.unsubscribe().catch(()=>{});
  await client()?.rpc('push_unsubscribe',{p_endpoint:endpoint}).catch?.(()=>{});
  return true;
}
function enabledForCompany(){
  const push=current().settings?.push;
  return !!(push&&push.enabled);
}
// Avisa a notify. Devuelve el resultado o null si no se mandó.
async function send(event,payload={},opts={}){
  if(functionMissing&&!opts.force)return null;
  if(!opts.force&&event!=='test'&&!enabledForCompany()&&role()!=='WORKER')return null;
  const db=client();
  if(!db?.functions?.invoke)return null;
  try{
    const {data,error}=await db.functions.invoke('notify',{body:{event,key:stateKey(),companyId:ctx().companyId||undefined,...payload}});
    if(error){
      const status=error.context?.status||0;
      let body=null;try{body=await error.context?.json?.()}catch(_e){}
      if(status===404||/not found|failed to send a request/i.test(String(error.message||'')))functionMissing=true;
      lastResult={ok:false,status,error:body?.error||error.message,code:body?.code||''};
      return lastResult;
    }
    lastResult={ok:true,...(data||{})};
    return lastResult;
  }catch(error){
    lastResult={ok:false,error:String(error?.message||error)};
    return lastResult;
  }
}

// Igual que send, pero primero sube a Supabase lo recién guardado: la función lee el estado del servidor.
async function sendAfterSave(event,payload={}){
  if(functionMissing)return null;
  if(role()!=='WORKER'&&!enabledForCompany())return null;
  const storage=window.ShiftControlStorage;
  try{
    if(storage?.pushState){
      await storage.pushState();
      await new Promise(resolve=>setTimeout(resolve,50));
      await storage.pushState();   // por si había una subida en curso con el estado anterior
    }
  }catch(_error){}
  return send(event,payload);
}

/* ------------------------------------------------ turnos cambiados (administrador y jefas) */
const HORIZON=21,DEBOUNCE=20000;
let baseline=null,dirty=false,timer=null;
const pad=n=>String(n).padStart(2,'0');
const isoLocal=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
function window21(){const a=new Date(),b=new Date();b.setDate(b.getDate()+HORIZON);return [isoLocal(a),isoLocal(b)]}
function snapshot(){
  const [from,to]=window21();
  const map=new Map();
  (current().plans||[]).forEach(p=>{if(p&&p.date>=from&&p.date<=to)map.set(`${p.employeeId}|${p.date}`,String(p.code||''))});
  return map;
}
function diff(before,after){
  const out=[];
  const keys=new Set([...before.keys(),...after.keys()]);
  keys.forEach(k=>{if((before.get(k)||'')!==(after.get(k)||'')){const [employeeId,date]=k.split('|');out.push({employeeId,date})}});
  return out;
}
function flush(){
  timer=null;
  if(!dirty||!baseline)return;
  const now=snapshot();
  const changes=diff(baseline,now);
  baseline=now;dirty=false;
  if(changes.length&&['ADMIN','CHIEF'].includes(role()))sendAfterSave('shifts_changed',{changes:changes.slice(0,200)});
}
function watchShifts(){
  const save=window.save;
  if(typeof save==='function'&&!save.__push){
    const wrapped=function(){
      if(!baseline)baseline=snapshot();
      const result=save.apply(this,arguments);
      if(enabledForCompany()&&['ADMIN','CHIEF'].includes(role())){
        dirty=true;
        clearTimeout(timer);timer=setTimeout(flush,DEBOUNCE);
      }else{baseline=snapshot()}
      return result;
    };
    wrapped.__push=true;
    window.save=wrapped;
  }
  const render=window.renderAll;
  if(typeof render==='function'&&!render.__push){
    const wrapped=function(){
      const result=render.apply(this,arguments);
      // cambios que llegan de otro equipo (sin guardar aquí): pasan a ser la base
      if(!dirty)try{baseline=snapshot()}catch(_e){}
      return result;
    };
    wrapped.__push=true;
    window.renderAll=wrapped;
  }
}
window.addEventListener('pagehide',()=>{if(dirty)flush()});

/* ------------------------------------------------ abrir la vista que trae el aviso */
function openView(url){
  let view='';
  try{view=new URL(url,location.href).searchParams.get('view')||''}catch(_e){}
  if(!/^[A-Za-z-]{2,40}$/.test(view))return;
  let tries=0;
  const go=()=>{
    const btn=document.querySelector(`.nav-btn[data-view="${view}"]`);
    if(window.AuthContext?.get?.()&&btn&&typeof window.showView==='function'){
      if(window.ShiftControlPermissions?.canOpenView?.(view)!==false)window.showView(view);
      return;
    }
    if(++tries<40)setTimeout(go,500);
  };
  go();
}
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',event=>{
  if(event.data?.type==='shiftcontrol-open')openView(event.data.url);
});

function init(){
  watchShifts();
  if(new URLSearchParams(location.search).get('view')){
    openView(location.href);
    try{const u=new URL(location.href);u.searchParams.delete('view');history.replaceState(null,'',u.pathname+u.search+u.hash)}catch(_e){}
  }
}

window.ShiftControlPush={supported,isIos,standalone,status,enable,disable,send,sendAfterSave,enabledForCompany,
  get lastResult(){return lastResult},get functionMissing(){return functionMissing},_diff:diff};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(init,0));else setTimeout(init,0);
})();
