/* Portal de la trabajadora · Banco de reemplazos.
   La trabajadora que quiere turnos extra se anota y marca qué días y turnos puede. Cuando la administración publica un
   turno sin cubrir, se avisa primero a las del banco que pueden ese día, y en «Turnos disponibles» le sale «Calza con tu
   banco». En Solicitudes aparece siempre la tarjeta (para anotarse); en Inicio solo si ya está en el banco.
   Usa worker_relief_get / worker_relief_set (migración 20270129120000_banco_reemplazos.sql). Sin la migración la
   tarjeta no aparece y el portal queda igual. Se engancha con window.WorkerPortalExtras. */
(function(){
'use strict';

const R={state:'',info:null,busy:false,error:'',f:null};
const DAYS=[['1','Lunes','Lun'],['2','Martes','Mar'],['3','Miércoles','Mié'],['4','Jueves','Jue'],['5','Viernes','Vie'],['6','Sábado','Sáb'],['7','Domingo','Dom']];
const CODES=['B','C','A'];
const I=p=>`<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const ICON=I('<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 8.5h5M18.5 6v5"/>');

async function load(api){
  if(R.state==='loading'||R.state==='missing')return;
  R.state=R.state==='ok'?'ok':'loading';
  try{
    const {data,error}=await api.client().rpc('worker_relief_get');
    if(error)throw error;
    R.info=data||{};R.state='ok';
  }catch(error){R.state=api.missingFunction(error)?'missing':(R.state==='ok'?'ok':'error')}
  api.render();
}
const codeLabel=(api,code)=>{
  const m=api.model(),sh=window.WorkerPortalCalc?.parseShift?.(m?.shifts,code);
  return sh?.label||{A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00'}[code];
};
const summary=days=>DAYS.filter(([k])=>(days?.[k]||[]).length).map(([k,,s])=>`${s} ${CODES.filter(c=>days[k].includes(c)).join('·')}`).join(' · ');

/* ------------------------------------------------------------ tarjetas */
function cardHtml(api,full){
  const {esc}=api,i=R.info||{};
  if(i.inPool){
    const cov=i.coveredMonth?`Este mes cubriste ${i.coveredMonth===1?'1 turno':`${i.coveredMonth} turnos`}.`:'Te avisamos primero cuando falte alguien.';
    return `<section class="wp-card wp-rb-card"><div class="wp-h"><b>Banco de reemplazos</b><em class="wp-st ok">Anotada</em></div>
      <div class="wp-is-top"><span class="wp-sign-i">${ICON}</span><div><b>${esc(summary(i.days)||'Sin días marcados')}</b><small>${esc(cov)}</small></div></div>
      ${i.adminNote?`<p class="wp-rb-note">«${esc(i.adminNote)}» · tu jefatura</p>`:''}
      <button type="button" class="wp-ghost wp-rb-go" data-wp-rb-open>Cambiar días</button></section>`;
  }
  if(!full)return '';
  return `<section class="wp-card wp-rb-card"><div class="wp-h"><b>Banco de reemplazos</b></div>
    <div class="wp-is-top"><span class="wp-sign-i">${ICON}</span><div><b>¿Quieres turnos extra?</b><small>Marca qué días y turnos puedes. Cuando falte alguien, te avisamos primero.</small></div></div>
    ${i.adminNote?`<p class="wp-rb-note">«${esc(i.adminNote)}» · tu jefatura</p>`:''}
    <button type="button" class="wp-primary wp-rb-go" data-wp-rb-open>${ICON}Anotarme</button></section>`;
}

/* ------------------------------------------------------------ hoja */
function sheet(api){
  const {esc}=api;
  if(!R.f){const i=R.info||{};R.f={active:i.inPool!==false,days:JSON.parse(JSON.stringify(i.days||{})),note:i.note||''}}
  const f=R.f,on=(k,c)=>(f.days[k]||[]).includes(c);
  const n=DAYS.reduce((t,[k])=>t+(f.days[k]||[]).length,0);
  const grid=`<div class="wp-rb-grid" role="group" aria-label="Días y turnos que puedes"><span></span>${CODES.map(c=>`<b>${c}<small>${esc(codeLabel(api,c))}</small></b>`).join('')}
    ${DAYS.map(([k,name,s])=>`<span title="${esc(name)}">${esc(s)}</span>${CODES.map(c=>`<button type="button" class="${on(k,c)?'on':''}" aria-pressed="${on(k,c)}" aria-label="${esc(name)} turno ${c}" data-wp-rb-cell="${k}:${c}">${on(k,c)?api.svg('check'):''}</button>`).join('')}`).join('')}</div>`;
  return `<div class="wp-rb">
    <p class="wp-hint">Cuando la administración publique un turno sin cubrir que calce con lo que marcaste, te llega primero el aviso. Igual puedes tomar cualquier turno disponible que te quepa.</p>
    <section class="wp-is-box"><div class="wp-is-bh"><b>¿Qué días y turnos puedes?</b><small>${n?`${n} marcado${n===1?'':'s'}`:'ninguno'}</small></div>
      ${grid}
      <div class="wp-rb-quick"><button type="button" data-wp-rb-q="all">Todo</button><button type="button" data-wp-rb-q="week">Lunes a viernes</button><button type="button" data-wp-rb-q="end">Fin de semana</button><button type="button" data-wp-rb-q="none">Limpiar</button></div></section>
    <section class="wp-is-box"><b>Algo que deba saber tu jefatura</b><textarea data-wp-rb-note maxlength="200" rows="2" placeholder="Ej.: con un día de aviso">${esc(f.note)}</textarea></section>
    ${R.error?`<p class="wp-is-err" role="alert">${esc(R.error)}</p>`:''}
    <button type="button" class="wp-primary wp-is-next" data-wp-rb-save${R.busy?' disabled':''}>${api.svg('check')}${R.busy?'Guardando…':R.info?.inPool?'Guardar cambios':'Anotarme en el banco'}</button>
    ${R.info?.inPool?`<button type="button" class="wp-ghost wp-rb-out" data-wp-rb-out${R.busy?' disabled':''}>Salir del banco</button>`:''}</div>`;
}

async function save(api,active){
  if(R.busy)return;
  const f=R.f;
  if(active&&!DAYS.some(([k])=>(f.days[k]||[]).length)){R.error='Marca al menos un día y turno que puedas.';api.render();return}
  if(!active&&!confirm('¿Salir del banco de reemplazos? Ya no te llegarán primero los avisos.'))return;
  R.busy=true;R.error='';api.render();
  try{
    const {data,error}=await api.client().rpc('worker_relief_set',{p_active:active,p_days:f.days,p_note:f.note.trim()||null});
    if(error)throw error;
    R.info=data||R.info;R.busy=false;R.f=null;api.closeSheet();
    api.toast(active?'Listo. Quedaste en el banco de reemplazos.':'Listo. Saliste del banco.');
    api.render();
  }catch(error){R.busy=false;R.error=api.missingFunction(error)?'Esta opción todavía no está activa. Avísale a tu jefatura.':api.friendly(error);api.render()}
}
function quick(q){
  const set=keys=>{R.f.days={};keys.forEach(k=>{R.f.days[k]=CODES.slice()})};
  if(q==='all')set(['1','2','3','4','5','6','7']);else if(q==='week')set(['1','2','3','4','5']);else if(q==='end')set(['6','7']);else R.f.days={};
}

(window.WorkerPortalExtras=window.WorkerPortalExtras||[]).push({
  load(api){load(api)},
  card(api){return R.state==='ok'?cardHtml(api,false):''},
  requests(api){return R.state==='ok'?cardHtml(api,true):''},
  sheets:{banco:['Banco de reemplazos',api=>sheet(api)]},
  click(api,ds){
    if(ds.wpRbOpen!==undefined){R.f=null;R.error='';api.openSheet('banco');return true}
    if(ds.wpRbCell){const [k,c]=ds.wpRbCell.split(':');const l=R.f.days[k]||[];R.f.days[k]=l.includes(c)?l.filter(x=>x!==c):[...l,c];if(!R.f.days[k].length)delete R.f.days[k];R.error='';api.render();return true}
    if(ds.wpRbQ){quick(ds.wpRbQ);R.error='';api.render();return true}
    if(ds.wpRbSave!==undefined){save(api,true);return true}
    if(ds.wpRbOut!==undefined){save(api,false);return true}
    return false;
  },
  input(api,event){
    const el=event.target;
    if(el.dataset?.wpRbNote!==undefined&&R.f){R.f.note=el.value;return true}
    return false;
  }
});
window.WorkerPortalBanco={state:R,load};
})();
