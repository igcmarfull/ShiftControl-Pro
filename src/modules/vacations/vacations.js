(function(){
'use strict';

/* Saldo de vacaciones: pestaña «Saldos» de Solicitudes (administrador y
   jefas; la jefa ve solo su área y no ajusta saldos). Cálculo legal en
   vacations-calc.js. El saldo inicial de cada persona se guarda en
   employee.vacationOpening {date, days, priorYears} con EmployeeModule. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.VacationsCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const dmy=iso=>iso?String(iso).split('-').reverse().join('-'):'—';
const dm=iso=>iso?`${iso.slice(8,10)}-${iso.slice(5,7)}`:'—';
const num=n=>n===null||n===undefined?'—':(Math.round(n*10)/10).toLocaleString('es-CL',{maximumFractionDigits:1});
const plural=(n,one,many)=>`${num(n)} ${Math.abs(n-1)<0.001?one:many}`;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const initials=name=>String(name||'?').trim().split(/\s+/).slice(0,2).map(w=>w[0]||'').join('').toUpperCase();
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'
};
const STATUS={tope:['bad','2 períodos'],acumulando:['warn','Acumulando'],ok:['ok','Al día'],first_year:['','Primer año'],no_start:['','Sin ingreso']};
const RANK={tope:0,acumulando:1,ok:2,first_year:3,no_start:4};
const areaOf=e=>/tienda/i.test(String(e?.area||''))?'Tienda':'Isla';

const V={area:'todas',selected:null,layer:null,error:''};

function activeEmployees(){
  return (state()?.employees||[]).filter(e=>e&&e.active!==false&&String(e.active)!=='false');
}
function summaryOf(e){
  const s=state()||{};
  return Calc().summary(e,{absences:s.absences||[],holidays:s.holidays||[],today:today()});
}
function rows(){
  return activeEmployees().map(e=>({e,s:summaryOf(e)}))
    .sort((a,b)=>(RANK[a.s.status]-RANK[b.s.status])||((b.s.balance??-1)-(a.s.balance??-1))||String(a.e.name).localeCompare(String(b.e.name)));
}
const seniority=s=>s.status==='no_start'?'—':s.years?`${s.years} a ${s.months} m`:`${s.months} m`;

function noteFor(s){
  if(s.status==='tope')return `Debe salir antes del ${dmy(s.deadline)}`;
  if(s.status==='first_year')return `Puede tomarlas desde el ${dmy(s.firstUsable)}`;
  if(s.status==='no_start')return 'Falta la fecha de ingreso';
  if(s.upcoming.length)return `${plural(s.upcoming.reduce((t,u)=>t+u.days,0),'día programado','días programados')} desde el ${dm(s.upcoming[0].from)}`;
  if(s.status==='acumulando')return s.last?`Última vez: ${dmy(s.last.from)}`:'Sin vacaciones registradas';
  if(s.progressive)return `Progresivo: +${s.progressive} día${s.progressive===1?'':'s'}`;
  return '';
}
function bar(s){
  const t=STATUS[s.status]?.[0]||'';
  const pct=s.balance===null?0:Math.max(0,Math.min(100,s.balance/(s.perYear*2)*100));
  return `<div class="vc-bar" title="La marca es un período (${s.perYear} días)"><i class="${t}" style="width:${pct}%"></i><span></span></div>`;
}

/* ------------------------------------------------------------ vista */
function html(){
  if(!Calc())return '';
  let list=rows();
  const all=list;
  if(V.area!=='todas')list=list.filter(r=>areaOf(r.e)===V.area);
  if(!V.selected||!all.some(r=>r.e.id===V.selected))V.selected=(list[0]||all[0])?.e.id||null;
  const sel=all.find(r=>r.e.id===V.selected)||null;
  const valid=all.filter(r=>r.s.balance!==null);
  const total=valid.reduce((t,r)=>t+Math.max(0,r.s.balance),0);
  const tope=all.filter(r=>r.s.status==='tope');
  const acum=all.filter(r=>r.s.status==='acumulando');
  const soon=all.flatMap(r=>r.s.upcoming.filter(u=>u.from<=Calc().addDays(today(),30)).map(u=>({...u,name:r.e.name})));
  const missing=all.filter(r=>!r.e.vacationOpening&&r.s.status!=='no_start'&&r.s.status!=='first_year').length;
  const kpis=`<div class="sx-kpis">
    <div class="sx-kpi"><small>Saldo total</small><b>${num(total)} días</b><span>${valid.length} persona${valid.length===1?'':'s'}${valid.length?` · promedio ${num(total/valid.length)}`:''}</span></div>
    <div class="sx-kpi ${tope.length?'bad':''}"><small>Con 2 períodos</small><b>${tope.length}</b><span>${tope.length?esc(tope.slice(0,2).map(r=>r.e.name).join(', ')):'Nadie en el tope legal'}</span></div>
    <div class="sx-kpi ${acum.length?'warn':''}"><small>Acumulando</small><b>${acum.length}</b><span>Más de un año de días por tomar</span></div>
    <div class="sx-kpi"><small>Próximos 30 días</small><b>${soon.length}</b><span>${soon.length?esc(soon.slice(0,2).map(u=>`${u.name.split(' ')[0]} ${dm(u.from)}`).join(' · ')):'Sin vacaciones registradas'}</span></div></div>`;
  const notice=missing&&isAdmin()?`<div class="sx-alert info"><span class="sx-ico info">${svg(ICON.info)}</span><div><b>${missing} persona${missing===1?'':'s'} sin saldo inicial</b>Mientras no lo cargues, el saldo se calcula desde la fecha de ingreso y solo descuenta las vacaciones registradas en la app. Abre a cada persona y usa «Ajustar saldo inicial» con lo que dice su último registro.</div></div>`:'';
  const counts={todas:all.length,Isla:all.filter(r=>areaOf(r.e)==='Isla').length,Tienda:all.filter(r=>areaOf(r.e)==='Tienda').length};
  const seg=isAdmin()?`<div class="sx-seg">${['todas','Isla','Tienda'].map(a=>`<button type="button" class="${V.area===a?'on':''}" data-vc-area="${a}">${a==='todas'?'Todas':a} · ${counts[a]}</button>`).join('')}</div>`:'';
  if(!all.length)return `${kpis}<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.sun)}</span><b>Sin trabajadores activos</b>Agrega personas en Trabajadores con su fecha de ingreso.</div></div>`;
  const table=`<div class="sx-card vc-tablecard"><div class="sx-ph"><div><h3>Por trabajador</h3><p class="sx-sub">Primero quien debe salir · la marca de la barra es un período</p></div>${seg}</div><div class="sx-tw"><table class="sx-table vc-table"><thead><tr><th>Trabajador</th><th class="n">Ingreso</th><th class="n">Tomados ${today().slice(0,4)}</th><th>Saldo</th><th>Estado</th></tr></thead><tbody>${list.map(({e,s})=>{
    const [tone,label]=STATUS[s.status];
    return `<tr class="${e.id===V.selected?'on':''}" data-vc-sel="${esc(e.id)}"><td><div class="vc-who"><span class="rq-av">${esc(initials(e.name))}</span><span><b>${esc(e.name)}</b><small>${esc(areaOf(e))}${e.role||e.position?` · ${esc(e.role||e.position)}`:''}</small></span></div></td>
      <td class="n">${dmy(s.start)}<small>${seniority(s)}</small></td><td class="n">${s.status==='no_start'?'—':num(s.takenYear)}</td>
      <td class="vc-bal"><div><b class="${tone}">${num(s.balance)}</b>${s.balance===null?'':bar(s)}</div></td>
      <td><span class="sx-chip ${tone}">${label}</span>${noteFor(s)?`<small class="vc-note">${esc(noteFor(s))}</small>`:''}${!e.vacationOpening&&s.status!=='no_start'&&s.status!=='first_year'?'<small class="vc-note">Sin saldo inicial</small>':''}</td></tr>`;
  }).join('')}</tbody></table></div></div>`;
  const cards=`<div class="vc-cards">${seg}${list.map(({e,s})=>{const [tone]=STATUS[s.status];return `<button type="button" class="vc-card${e.id===V.selected?' on':''}" data-vc-sel="${esc(e.id)}"><span class="rq-av">${esc(initials(e.name))}</span><span style="min-width:0"><b>${esc(e.name)}</b><small>${esc(areaOf(e))} · ${seniority(s)}</small>${s.balance===null?'':bar(s)}${noteFor(s)?`<small class="${tone}">${esc(noteFor(s))}</small>`:''}</span><span class="r"><b class="${tone}">${num(s.balance)}</b><small>días</small></span></button>`}).join('')}</div>`;
  return `${kpis}${notice}<div class="vc-grid">${table}${cards}${sel?detailHtml(sel.e,sel.s):''}</div>`;
}

function detailHtml(e,s){
  const [tone,label]=STATUS[s.status];
  const head=`<div class="rq-head"><span class="rq-av big">${esc(initials(e.name))}</span><div><h2>${esc(e.name)}</h2><p>${esc([e.role||e.position||'',areaOf(e),s.start?`ingresó el ${dmy(s.start)}`:''].filter(Boolean).join(' · '))}</p></div><span class="sx-chip ${tone}">${label}</span></div>`;
  if(s.status==='no_start')return `<div class="sx-card vc-detail">${head}<div class="sx-empty" style="padding:24px 8px">Falta la fecha de ingreso en Trabajadores para calcular el saldo.</div></div>`;
  const big=`<div class="vc-big"><div><small>Saldo</small><b class="${tone}">${num(s.balance)}</b><span>días hábiles</span></div><div><small>Exigibles</small><b>${num(s.exigible)}</b><span>${s.periods.length?`de años cumplidos`:'aún no cumple el año'}</span></div><div><small>Año en curso</small><b>${num(s.accrued)}</b><span>proporcional · ${s.perYear} al año</span></div></div>`;
  const alert=s.status==='tope'
    ?`<div class="sx-alert"><span class="sx-ico bad">${svg(ICON.alert)}</span><div><b>Tiene dos períodos acumulados</b>La ley permite acumular hasta dos: el más antiguo debe tomarse antes del ${dmy(s.deadline)}, cuando cumple otro año.</div></div>`
    :s.status==='first_year'?`<div class="sx-alert info"><span class="sx-ico info">${svg(ICON.info)}</span><div><b>Primer año de trabajo</b>Acumula 1,25 días por mes. Puede tomar sus vacaciones desde el ${dmy(s.firstUsable)} (antes, solo de común acuerdo).</div></div>`:'';
  const periods=s.periods.slice(-4).map((p,i,arr)=>{
    const oldest=p.pending>0&&!arr.slice(0,i).some(x=>x.pending>0);
    return `<div class="vc-per${oldest&&s.status==='tope'?' old':''}"><div><b>${esc(p.label)}</b><small>${p.kind==='opening'?'Saldo inicial cargado':`Cumplido el ${dmy(p.to)}`}</small></div><span>${num(p.days)} ganados</span><span>${num(p.taken)} tomados</span><b class="pv">${num(p.pending)}</b></div>`;
  }).join('')+`<div class="vc-per cur"><div><b>${s.current.from.slice(0,4)} – ${s.current.to.slice(0,4)}</b><small>En curso · se cumple el ${dmy(s.current.to)}</small></div><span>${num(s.accrued)} de ${s.perYear}</span><span></span><b class="pv">${num(s.accrued)}</b></div>`;
  const hidden=s.periods.length>4?`<p class="sx-sub" style="margin-top:6px">${s.periods.length-4} período${s.periods.length-4===1?'':'s'} anterior${s.periods.length-4===1?'':'es'} sin saldo pendiente.</p>`:'';
  const taken=s.taken.slice(-5).reverse();
  const moves=taken.length?`<h4>Vacaciones registradas</h4>${taken.map(t=>`<div class="vc-move"><span>${t.from===t.to?dmy(t.from):`${dm(t.from)} al ${dmy(t.to)}`}</span><b>−${num(t.days)}</b>${t.future?'<span class="sx-chip">Programada</span>':''}</div>`).join('')}`:'';
  const sugg=suggestions(e,s);
  const acts=isAdmin()?`<div class="vc-acts"><button type="button" class="btn" data-vc-open="${esc(e.id)}">Ajustar saldo inicial</button></div>`:'';
  const openingNote=e.vacationOpening?`<p class="sx-sub" style="margin-top:12px">Saldo inicial: ${num(Number(e.vacationOpening.days)||0)} días al ${dmy(e.vacationOpening.date)}${Number(e.vacationOpening.priorYears)?` · ${e.vacationOpening.priorYears} años con empleadores anteriores`:''}.</p>`:'';
  return `<div class="sx-card vc-detail">${head}${big}${alert}<h4>Períodos</h4>${periods}${hidden}${sugg}${moves}${openingNote}${acts}</div>`;
}

// Semanas de lunes a viernes en las próximas 12 donde su salida no deja
// turnos con una persona o vacíos (usa la planificación ya hecha).
function suggestions(e,s){
  if(s.status==='first_year'||!(s.balance>=3)||!window.RequestsCalc||!window.RequestsUI?.ctxFor)return '';
  const R=window.RequestsCalc,C=Calc(),ctx=window.RequestsUI.ctxFor(e.id);
  const hol=state()?.holidays||[];
  let d=C.addDays(today(),7);
  while(new Date(`${d}T12:00:00`).getDay()!==1)d=C.addDays(d,1);
  const found=[];let planned=0;
  for(let w=0;w<12&&found.length<2;w++){
    const from=C.addDays(d,w*7),to=C.addDays(from,4);
    const rows=R.impact({type:'Vacaciones',employeeId:e.id,from,to},ctx);
    const own=rows.filter(r=>['A','B','C'].includes(r.own));
    if(!own.length)continue;
    planned++;
    if(rows.some(r=>R.isAbsent(ctx.absences,e.id,r.date)))continue;
    if(R.warnings(rows).length)continue;
    const days=C.businessDays(from,to,hol);
    const min=Math.min(...own.map(r=>r.after[r.own]));
    found.push({from,to,days,text:`${days} días hábiles · ${min>=3?'la dotación queda completa':`su turno queda con ${min} personas como mínimo`}`});
  }
  if(!found.length)return `<h4>Mejor semana para salir</h4><p class="sx-sub">${planned?`En ${planned===1?'la semana planificada':`las ${planned} semanas planificadas`} su salida deja algún turno con una persona o sin personal. Revisa la planificación o busca reemplazo.`:'Cuando la planificación de las próximas semanas esté hecha, aquí aparece la semana en que su salida afecta menos.'}</p>`;
  return `<h4>Mejor semana para salir</h4>${found.map((f,i)=>`<div class="vc-sug"><div><b>${dm(f.from)} al ${dmy(f.to)}</b><small>${esc(f.text)}</small></div><button type="button" class="btn${i?'':' primary'}" data-vc-req="${esc(e.id)}" data-from="${f.from}" data-to="${f.to}">Crear solicitud</button></div>`).join('')}`;
}

/* ---------------------------------------------------------- saldo inicial */
function layerHtml(){
  const e=(state()?.employees||[]).find(x=>x.id===V.layer);
  if(!e)return '';
  const o=e.vacationOpening||{};
  return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Saldo inicial de vacaciones"><h3>Saldo inicial · ${esc(e.name)}</h3><p>Los días pendientes de años ya cumplidos que tenía en esa fecha (según su liquidación o el registro que llevaban). Desde ahí la app suma cada aniversario y descuenta las vacaciones registradas después.</p>
    <div class="sx-grid2"><label class="sx-f">Fecha<input type="date" id="vcDate" max="${today()}" value="${esc(o.date||today())}"></label><label class="sx-f">Días pendientes<input id="vcDays" inputmode="decimal" value="${o.days!==undefined?esc(String(o.days).replace('.',',')):''}" placeholder="Ej.: 12,5"></label></div>
    <label class="sx-f">Años trabajados con empleadores anteriores (opcional)<input id="vcPrior" inputmode="numeric" value="${o.priorYears?esc(o.priorYears):''}" placeholder="Para el feriado progresivo, con certificado de cotizaciones"><small>Solo cuentan hasta 10 años.</small></label>
    <div class="sx-err" id="vcErr">${esc(V.error)}</div>
    <div class="sx-mod-acts">${e.vacationOpening?`<button type="button" class="btn rq-no" data-vc-clear style="margin-right:auto">Quitar saldo inicial</button>`:''}<button type="button" class="btn" data-vc-close>Cancelar</button><button type="button" class="btn primary" data-vc-save>Guardar</button></div></div>`;
}
function renderLayer(){
  let ov=document.querySelector('.vc-ov');
  if(!V.layer){ov?.remove();return}
  if(!ov){ov=document.createElement('div');ov.className='sx-ov vc-ov';document.body.appendChild(ov)}
  ov.innerHTML=layerHtml();
}
function close(){V.layer=null;V.error='';renderLayer()}
function refresh(){window.RequestsUI?.render?.()}

function saveOpening(clear){
  if(!isAdmin())return;
  const e=(state()?.employees||[]).find(x=>x.id===V.layer);if(!e)return close();
  let value=null;
  if(!clear){
    const date=$('vcDate').value;
    const days=Number(String($('vcDays').value).trim().replace(/\./g,'').replace(',','.'));
    const prior=String($('vcPrior').value).trim()===''?0:Number($('vcPrior').value);
    const fail=text=>{V.error=text;const el=$('vcErr');if(el)el.textContent=text};
    if(!date||date>today())return fail('Revisa la fecha: no puede ser futura.');
    if(e.start&&date<e.start)return fail('La fecha no puede ser anterior al ingreso.');
    if(!Number.isFinite(days)||days<0||days>90)return fail('Escribe los días pendientes (entre 0 y 90).');
    if(!Number.isFinite(prior)||prior<0||prior>50)return fail('Los años anteriores deben ser un número.');
    value={date,days:Math.round(days*100)/100,priorYears:Math.round(prior)};
  }
  window.snapshot?.();
  if(window.EmployeeModule?.update)window.EmployeeModule.update(e.id,{vacationOpening:value});
  else{e.vacationOpening=value;window.save?.()}
  window.log?.(value?`Saldo inicial de vacaciones: ${e.name} · ${num(value.days)} días al ${dmy(value.date)}`:`Saldo inicial de vacaciones quitado: ${e.name}`);
  close();refresh();
  notify('Saldo guardado');
}

/* ------------------------------------------------------------ eventos */
function onClick(event){
  const t=event.target.closest('[data-vc-sel],[data-vc-area],[data-vc-open],[data-vc-req],[data-vc-close],[data-vc-save],[data-vc-clear]');
  if(!t){if(event.target.classList?.contains('vc-ov')){close();return true}return false}
  if(t.dataset.vcArea){V.area=t.dataset.vcArea;refresh();return true}
  if(t.dataset.vcSel){V.selected=t.dataset.vcSel;refresh();if(window.innerWidth<=1100)setTimeout(()=>document.querySelector('#requests .vc-detail')?.scrollIntoView({behavior:'smooth',block:'start'}),30);return true}
  if(t.dataset.vcOpen){V.layer=t.dataset.vcOpen;V.error='';renderLayer();return true}
  if(t.dataset.vcReq){window.RequestsUI?.newRequest?.({employeeId:t.dataset.vcReq,type:'Vacaciones',from:t.dataset.from,to:t.dataset.to});return true}
  if(t.hasAttribute('data-vc-close')){close();return true}
  if(t.hasAttribute('data-vc-save')){saveOpening(false);return true}
  if(t.hasAttribute('data-vc-clear')){if(confirm('¿Quitar el saldo inicial? El saldo vuelve a calcularse desde la fecha de ingreso.'))saveOpening(true);return true}
  return false;
}
document.addEventListener('click',event=>{if(event.target.closest('.vc-ov'))onClick(event)});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&V.layer)close()});

// Texto para el formulario de solicitud: saldo antes y después.
function balanceHint(employeeId,days){
  if(!Calc())return '';
  const e=(state()?.employees||[]).find(x=>x.id===employeeId);if(!e)return '';
  const s=summaryOf(e);
  if(s.balance===null)return '';
  const after=s.balance-days;
  return `saldo ${num(s.balance)} día${Math.abs(s.balance-1)<0.001?'':'s'}${days?` · ${after>=0?`le quedan ${num(after)}`:`le faltan ${num(-after)}`}`:''}`;
}

// Personas en el tope legal, en la Bandeja ADMIN.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({jsArg})=>{
  if(!isAdmin()||!Calc())return [];
  return rows().filter(r=>r.s.status==='tope').map(({e,s})=>({cat:'people',rank:2,tone:'yellow',icon:'userCheck',
    title:`Vacaciones acumuladas · ${e.name}`,detail:`${num(s.balance)} días · dos períodos; debe salir antes del ${dmy(s.deadline)}`,
    tag:'2 períodos',actions:[{label:'Ver saldo',js:`RequestsUI.openBalance(${jsArg(e.id)})`,primary:true}]}));
});

// Totales para el informe mensual.
function totals(){
  if(!Calc())return null;
  const all=rows();
  return {total:all.filter(r=>r.s.balance!==null).reduce((t,r)=>t+Math.max(0,r.s.balance),0),tope:all.filter(r=>r.s.status==='tope').length};
}
window.VacationsUI={html,onClick,balanceHint,summaryOf,totals,select(id){V.selected=id;V.area='todas'},state:V};
})();
