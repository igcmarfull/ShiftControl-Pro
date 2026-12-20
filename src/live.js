(function(){
'use strict';

/* Edición en vivo (administración y jefas). Usa un canal privado de Supabase Realtime por empresa,
   "sc-live:<company_id>" (migración 20261227120000_edicion_en_vivo.sql):
   - presencia: quién más está conectado y en qué vista;
   - broadcast "saved": quien termina de guardar avisa, y los demás traen el estado al tiro
     (ShiftControlStorage.pullRemote) en vez de esperar la consulta cada 15 segundos.
   Por el canal no viajan datos de la empresa: solo nombre, vista y hora.
   Si llega un cambio de turnos aparece un aviso "X cambió N turnos" con Ver y Deshacer, y las
   celdas cambiadas se marcan un momento en Planificación.
   Si el canal no conecta (migración sin aplicar, sin red), la app sigue igual: consulta cada 15 s. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const ctx=()=>window.AuthContext?.get?.()||null;
const current=()=>window.ShiftControlState?.get?.()||window.state||{};
const storage=()=>window.ShiftControlStorage;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text)};
const firstName=name=>String(name||'Alguien').trim().split(/\s+/)[0]||'Alguien';
const initials=name=>String(name||'?').trim().split(/\s+/).slice(0,2).map(w=>w[0]||'').join('').toUpperCase()||'?';
const COLORS=['#2f6fe0','#0f9d74','#c2410c','#7c3aed','#be185d','#0e7490','#a16207'];
const colorOf=id=>{let h=0;String(id||'').split('').forEach(c=>{h=(h*31+c.charCodeAt(0))|0});return COLORS[Math.abs(h)%COLORS.length]};
const MONTHS=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const dayText=iso=>`${Number(iso.slice(8,10))} ${MONTHS[Number(iso.slice(5,7))-1]}`;

const S={channel:null,topic:null,status:'off',others:[],lastSaving:false,pending:null,toastTimer:null,undo:null,tries:0};

function viewId(){return document.querySelector('section.view.active')?.id||''}
function viewName(id){
  if(!id)return '';
  const btn=document.querySelector(`.nav-btn[data-view="${CSS.escape(id)}"]`);
  if(!btn)return id;
  const copy=btn.cloneNode(true);
  copy.querySelectorAll('span,svg,i,b').forEach(n=>n.remove());
  return copy.textContent.replace(/\s+/g,' ').trim()||id;
}
function me(){const c=ctx();return {id:c?.userId||'',name:c?.displayName||c?.email||'Alguien'}}

/* ------------------------------------------------ plan antes y después */
function planMap(){
  const m=new Map();
  (current().plans||[]).forEach(p=>{if(p&&p.employeeId&&p.date)m.set(`${p.employeeId}|${p.date}`,JSON.parse(JSON.stringify(p)))});
  return m;
}
function planDiff(before,after){
  const out=[];
  new Set([...before.keys(),...after.keys()]).forEach(k=>{
    const a=before.get(k),b=after.get(k);
    if(String(a?.code||'')!==String(b?.code||'')){const [employeeId,date]=k.split('|');out.push({employeeId,date,before:a||null,after:b||null})}
  });
  return out;
}

/* ------------------------------------------------ canal */
function start(){
  const c=ctx();
  if(!c||!['ADMIN','CHIEF'].includes(c.role)||!c.companyId)return;
  const db=window.ShiftControlAuth?.getClient?.();
  if(!db||typeof db.channel!=='function')return;
  const topic=`sc-live:${c.companyId}`;
  if(S.topic===topic&&S.channel)return;
  stop();
  S.topic=topic;
  let channel;
  try{
    channel=db.channel(topic,{config:{private:true,broadcast:{self:false},presence:{key:c.userId}}});
  }catch(_e){return}
  S.channel=channel;
  channel.on('presence',{event:'sync'},()=>{
    const all=channel.presenceState?.()||{};
    const mine=me().id;
    S.others=Object.entries(all).filter(([k])=>k!==mine).map(([k,list])=>({id:k,...(list[list.length-1]||{})}))
      .filter(o=>o.name).sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
    renderWho();
  });
  channel.on('broadcast',{event:'saved'},({payload})=>onRemoteSaved(payload||{}));
  const subscribe=async()=>{
    try{if(db.realtime?.setAuth)await db.realtime.setAuth()}catch(_e){}
    channel.subscribe(status=>{
      S.status=status;
      if(status==='SUBSCRIBED'){S.tries=0;track()}
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){S.others=[];renderWho()}
    });
  };
  subscribe();
}
function stop(){
  if(S.channel){try{S.channel.unsubscribe()}catch(_e){}try{window.ShiftControlAuth?.getClient?.()?.removeChannel?.(S.channel)}catch(_e){}}
  S.channel=null;S.topic=null;S.status='off';S.others=[];renderWho();
}
function track(){
  if(!S.channel||S.status!=='SUBSCRIBED')return;
  const c=ctx(),m=me();
  try{S.channel.track({name:m.name,role:c?.role||'',area:c?.area||'',view:viewId(),at:new Date().toISOString()})}catch(_e){}
}
function broadcastSaved(){
  if(!S.channel||S.status!=='SUBSCRIBED')return;
  const m=me();
  try{S.channel.send({type:'broadcast',event:'saved',payload:{id:m.id,name:m.name,view:viewId(),at:new Date().toISOString()}})}catch(_e){}
}

/* ------------------------------------------------ llegó un guardado de otra persona */
async function onRemoteSaved(payload,attempt=0){
  const st=storage();
  if(!st?.pullRemote)return;
  const before=planMap();
  let changed=false;
  try{changed=await st.pullRemote()}catch(_e){}
  if(!changed){
    // Ocupado guardando o con un campo abierto: se reintenta un par de veces; si no, la consulta de 15 s lo trae.
    if(attempt<3)setTimeout(()=>onRemoteSaved(payload,attempt+1),2500);
    return;
  }
  const changes=planDiff(before,planMap());
  showChange(payload,changes);
}

/* ------------------------------------------------ aviso */
function toastRoot(){
  let el=$('lvToast');
  if(!el){el=document.createElement('div');el.id='lvToast';el.className='lv-toast';el.setAttribute('role','status');el.setAttribute('aria-live','polite');document.body.appendChild(el);el.addEventListener('click',onToastClick)}
  return el;
}
function describe(changes){
  const emps=new Map((current().employees||[]).map(e=>[String(e.id),e.name]));
  const one=changes[0];
  if(changes.length===1){
    const name=firstName(emps.get(String(one.employeeId)));
    return `${name}, ${dayText(one.date)}: ${one.before?.code||'libre'} → ${one.after?.code||'sin turno'}`;
  }
  if(changes.length<=3)return changes.map(c=>`${firstName(emps.get(String(c.employeeId)))} ${dayText(c.date)}`).join(', ');
  const people=[...new Set(changes.map(c=>firstName(emps.get(String(c.employeeId)))))];
  return `${people.slice(0,3).join(', ')}${people.length>3?` y ${people.length-3} más`:''}`;
}
function showChange(payload,changes){
  const el=toastRoot();
  const who=firstName(payload.name);
  const color=colorOf(payload.id);
  S.undo=changes.length?{changes,who}:null;
  const title=changes.length?`${esc(who)} cambió ${changes.length} turno${changes.length===1?'':'s'}`:`${esc(who)} guardó cambios`;
  const detail=changes.length?esc(describe(changes)):(payload.view?`En ${esc(viewName(payload.view))} · ya tienes la versión nueva`:'Ya tienes la versión nueva');
  const canUndo=changes.length&&canPlan();
  el.innerHTML=`<span class="lv-av" style="background:${color}">${esc(initials(payload.name))}</span>
    <div class="lv-tx"><b>${title}</b><small>${detail}</small></div>
    <div class="lv-ac">${changes.length?'<button type="button" data-lv="ver">Ver</button>':''}${canUndo?'<button type="button" data-lv="undo">Deshacer</button>':''}<button type="button" class="x" data-lv="close" aria-label="Cerrar">×</button></div>`;
  el.classList.add('show');
  clearTimeout(S.toastTimer);
  S.toastTimer=setTimeout(hideToast,changes.length?14000:6000);
  if(changes.length)mark(changes);
}
function hideToast(){const el=$('lvToast');if(el)el.classList.remove('show');clearTimeout(S.toastTimer)}
function canPlan(){
  const P=window.ShiftControlPermissions;
  try{if(P?.canUseAction)return P.canUseAction('planning.manage')!==false}catch(_e){}
  return true;
}
function mark(changes,reveal=false){
  const paint=()=>{
    let first=null;
    changes.forEach(c=>{
      const cell=document.querySelector(`#planningGrid .cal-cell[data-employee="${CSS.escape(String(c.employeeId))}"][data-date="${CSS.escape(c.date)}"]`);
      if(cell){first=first||cell;cell.classList.remove('lv-mark');void cell.offsetWidth;cell.classList.add('lv-mark');setTimeout(()=>cell.classList.remove('lv-mark'),6000)}
    });
    if(reveal&&first)first.scrollIntoView({block:'center',inline:'center',behavior:'smooth'});
  };
  requestAnimationFrame(paint);
}
function onToastClick(event){
  const b=event.target.closest('button[data-lv]');if(!b)return;
  const what=b.dataset.lv;
  if(what==='close'){hideToast();return}
  if(what==='ver'){
    const changes=S.undo?.changes||[];
    const btn=document.querySelector('.nav-btn[data-view="planning"]');
    if(btn&&btn.offsetParent)btn.click();else window.showView?.('planning');
    const month=changes[0]?.date?.slice(0,7);
    // Planificación muestra un mes: si el cambio es de otro, se cambia el mes antes de marcar.
    const mSel=$('planMonth'),ySel=$('planYear');
    if(month&&mSel&&ySel&&`${ySel.value}-${mSel.value}`!==month&&[...ySel.options].some(o=>o.value===month.slice(0,4))){
      ySel.value=month.slice(0,4);mSel.value=month.slice(5,7);
      if(typeof window.renderPlanning==='function')window.renderPlanning();
    }
    setTimeout(()=>mark(changes,true),250);
    hideToast();return;
  }
  if(what==='undo')undo();
}
function undo(){
  const u=S.undo;if(!u)return;
  if(window.ShiftControlPermissions?.requireAction&&!window.ShiftControlPermissions.requireAction('planning.manage','Solo quien planifica puede cambiar turnos.'))return;
  const closed=iso=>typeof window.isClosed==='function'&&window.isClosed(iso.slice(0,7));
  const list=u.changes.filter(c=>!closed(c.date));
  if(!list.length){notify('Esos turnos son de un mes cerrado');return}
  if(typeof window.snapshot==='function')window.snapshot();
  const st=current();
  st.plans=st.plans||[];
  list.forEach(c=>{
    const idx=st.plans.findIndex(p=>p&&String(p.employeeId)===String(c.employeeId)&&p.date===c.date);
    if(c.before){if(idx>=0)st.plans[idx]=JSON.parse(JSON.stringify(c.before));else st.plans.push(JSON.parse(JSON.stringify(c.before)))}
    else if(idx>=0)st.plans.splice(idx,1);
  });
  if(typeof window.log==='function')window.log(`Deshizo ${list.length} cambio(s) de turno de ${u.who}`);
  if(typeof window.save==='function')window.save();
  if(typeof window.renderAll==='function')window.renderAll();
  S.undo=null;
  hideToast();
  notify(`Se deshicieron ${list.length} cambio${list.length===1?'':'s'} de ${u.who}`);
  mark(list);
}

/* ------------------------------------------------ quién más está */
function renderWho(){
  const anchor=document.querySelector('.sidebar .save-status')||document.querySelector('.save-status');
  let el=$('lvWho');
  if(!S.others.length){if(el)el.remove();return}
  if(!el){
    if(!anchor)return;
    el=document.createElement('div');el.id='lvWho';el.className='lv-who';
    anchor.insertAdjacentElement('afterend',el);
  }
  const view=viewId();
  const same=S.others.filter(o=>o.view&&o.view===view);
  const avatars=S.others.slice(0,4).map(o=>`<span class="lv-av${o.view===view?' same':''}" style="background:${colorOf(o.id)}" title="${esc(o.name)} · ${esc(viewName(o.view)||'conectada')}">${esc(initials(o.name))}</span>`).join('');
  const text=same.length?`${esc(same.map(o=>firstName(o.name)).join(', '))} también ${same.length===1?'está':'están'} aquí`
    :S.others.length===1?`${esc(firstName(S.others[0].name))} en ${esc(viewName(S.others[0].view)||'línea')}`:`${S.others.length} personas más conectadas`;
  el.innerHTML=`<div class="lv-avs">${avatars}${S.others.length>4?`<span class="lv-av more">+${S.others.length-4}</span>`:''}</div><span class="lv-wt">${text}</span>`;
  el.title=S.others.map(o=>`${o.name} · ${viewName(o.view)||'conectada'}`).join('\n');
}

/* ------------------------------------------------ enganches */
function watchSaveStatus(){
  const el=document.querySelector('.save-status');
  if(!el||el.dataset.lvWatch)return;
  el.dataset.lvWatch='1';
  new MutationObserver(()=>{
    const status=el.dataset.syncStatus;
    if(status==='saving')S.lastSaving=true;
    else if(status==='synced'&&S.lastSaving){S.lastSaving=false;broadcastSaved()}
    else if(status==='offline')S.lastSaving=false;
  }).observe(el,{attributes:true,attributeFilter:['data-sync-status']});
}
function watchViews(){
  const previous=window.showView;
  if(typeof previous!=='function'||previous.__lv)return;
  const wrapped=function(){
    const out=previous.apply(this,arguments);
    try{track();renderWho()}catch(_e){}
    return out;
  };
  wrapped.__lv=true;
  window.showView=wrapped;
}
function boot(){
  watchSaveStatus();
  const tick=()=>{
    if(storage()?.isReady?.()&&ctx()?.companyId){start();watchSaveStatus()}
    else if(S.channel&&!ctx()?.companyId)stop();
  };
  tick();
  setInterval(tick,3000);
  watchViews();
  window.addEventListener('pagehide',()=>{try{S.channel?.untrack?.()}catch(_e){}});
}

window.ShiftControlLive={start,stop,state:S,_planDiff:planDiff,_showChange:showChange,_onRemoteSaved:onRemoteSaved};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
