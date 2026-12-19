(function(){
'use strict';

/* Calendario de pagos (solo administrador): facturas aprobadas, mantenciones
   con costo, y pagos anotados a mano (sueldos, imposiciones, impuestos,
   otros) en un calendario mensual, con lo que hay que tener por semana.
   Los pagos a mano se guardan en state.payments (colección solo del
   administrador: la jefa no la recibe ni la escribe). Las facturas se
   marcan pagadas con toggleInvoicePaid y las mantenciones se abren en su
   módulo. Cálculo en payments-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.PaymentsCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const money=n=>'$'+Math.round(Number(n)||0).toLocaleString('es-CL');
const short=n=>n>=1e6?`$${(n/1e6).toLocaleString('es-CL',{maximumFractionDigits:1})}M`:n>=1000?`$${Math.round(n/1000)}k`:money(n);
const dmy=iso=>iso?String(iso).split('-').reverse().join('-'):'—';
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const newId=()=>typeof window.safeRandomUUID==='function'?window.safeRandomUUID():crypto.randomUUID();
const digits=value=>{const n=Number(String(value||'').replace(/[^\d]/g,''));return Number.isFinite(n)&&n>0?n:null};
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const MON=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const monthLabel=m=>`${cap(MONTHS[Number(m.slice(5))-1])} ${m.slice(0,4)}`;
const dayMon=iso=>`${Number(iso.slice(8))} ${MON[Number(iso.slice(5,7))-1]}`;
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  left:'<path d="M15 5l-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',plus:'<path d="M12 5v14M5 12h14"/>',
  cal:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  check:'<path d="m5 12 5 5 9-10"/>'
};

/* ------------------------------------------------------------ datos */
window.PaymentModule={
  getAll(){const s=state();return Array.isArray(s?.payments)?s.payments:[]},
  findById(id){return this.getAll().find(item=>item.id===id)||null},
  add(item,{save=true}={}){
    const s=state();if(!s)return null;
    if(!Array.isArray(s.payments))s.payments=[];
    s.payments.push(item);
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
    const s=state();if(!s||!Array.isArray(s.payments))return null;
    const item=this.findById(id);
    s.payments=s.payments.filter(x=>x.id!==id);
    if(save)window.ShiftControlState?.save?.();
    return item;
  }
};

/* ------------------------------------------------------------ vista */
const S={month:null,layer:null,id:null,draft:null,error:''};
function root(){
  const section=$('payments');if(!section)return null;
  let el=$('paymentsRoot');
  if(!el){el=document.createElement('div');el.id='paymentsRoot';section.appendChild(el)}
  return el;
}
const kindOf=k=>Calc().KINDS[k]||Calc().KINDS.otr;
function pill(x){
  const k=kindOf(x.kind);
  const amount=x.amount===null?'<em>Sin monto</em>':`<em>${short(x.amount)}</em>`;
  return `<button type="button" class="cp-e ${x.status}${x.source==='suggest'?' sug':''}" style="--c:${k.color}" data-cp-ev="${esc(x.id)}" title="${esc(`${x.name} · ${k.label}${x.amount!==null?` · ${money(x.amount)}`:''}${x.status==='vencida'?' · vencida':x.status==='pagada'?' · pagada':''}`)}"><b>${esc(x.name)}</b>${amount}</button>`;
}
function row(x){
  const k=kindOf(x.kind);
  const sub=[k.label,x.detail&&x.detail!==k.label?x.detail:'',x.status==='vencida'?'vencida':x.status==='pagada'?'pagada':''].filter(Boolean).join(' · ');
  return `<button type="button" class="cp-n ${x.status}${x.source==='suggest'?' sug':''}" data-cp-ev="${esc(x.id)}"><span class="cp-dt"><b>${Number(x.date.slice(8))}</b>${MON[Number(x.date.slice(5,7))-1]}</span><i style="background:${k.color}"></i><span class="cp-tx"><b>${esc(x.name)}</b><small>${esc(sub)}</small></span><em>${x.amount===null?'Agregar monto':money(x.amount)}</em></button>`;
}

function render(){
  const el=root();if(!el||!Calc())return;
  el.className='sx cp';
  if(!isAdmin()){el.innerHTML='<div class="sx-card"><div class="sx-empty">Solo el administrador ve el calendario de pagos.</div></div>';return}
  const t=today();
  if(!S.month)S.month=t.slice(0,7);
  const C=Calc(),s=C.summary(state(),S.month,t),m=S.month;
  const current=m===t.slice(0,7);
  const head=`<div class="sx-head"><div><h1>Calendario de pagos</h1><p>Facturas, sueldos, imposiciones, impuestos y mantenciones del mes en un solo lugar, con lo que necesitas por semana.</p></div>
    <div class="sx-acts"><div class="cp-nav"><button type="button" class="btn" data-cp-move="-1" aria-label="Mes anterior">${svg(ICON.left)}</button><b>${monthLabel(m)}</b><button type="button" class="btn" data-cp-move="1" aria-label="Mes siguiente">${svg(ICON.right)}</button></div>${current?'':`<button type="button" class="btn" data-cp-today>Hoy</button>`}<button type="button" class="btn primary" data-cp-new>${svg(ICON.plus)}Agregar pago</button></div></div>`;
  const firstOverdue=s.overdueList[0];
  const nextWeek=s.weekList[0];
  const kpis=`<div class="sx-kpis">
    <div class="sx-kpi"><small>Total del mes</small><b>${money(s.total)}</b><span>${s.count} pago${s.count===1?'':'s'}${s.paidCount?` · ${s.paidCount} ya pagado${s.paidCount===1?'':'s'}`:''}</span></div>
    <div class="sx-kpi ${s.overdue?'bad':'ok'}"><small>Vencido</small><b>${money(s.overdue)}</b><span>${firstOverdue?`${esc(firstOverdue.name)} · desde el ${dmy(firstOverdue.date).slice(0,5)}${s.overdueList.length>1?` y ${s.overdueList.length-1} más`:''}`:'Nada vencido'}</span></div>
    <div class="sx-kpi ${s.week?'warn':''}"><small>${current?'Esta semana':'Semana actual'}</small><b>${current?money(s.week):'—'}</b><span>${current?(nextWeek?`${esc(nextWeek.name)} el ${dayMon(nextWeek.date)}`:'Nada pendiente esta semana'):'El mes elegido no es el actual'}</span></div>
    <div class="sx-kpi"><small>${m<t.slice(0,7)?'Quedó sin pagar':'Lo que queda'}</small><b>${money(s.remaining)}</b><span>${s.remainingCount} pago${s.remainingCount===1?'':'s'} por hacer</span></div></div>`;
  const sug=s.suggestions.length?`<div class="sx-alert info cp-sug"><span class="sx-ico info">${svg(ICON.cal)}</span><div><b>${s.suggestions.map(x=>x.name.split(' ')[0]).join(', ').replace(/, ([^,]*)$/,' y $1')} sin monto</b>Están en su fecha habitual. Toca uno para anotar cuánto es; si es todos los meses, márcalo como mensual.</div></div>`:'';

  // Calendario de lunes a domingo.
  const weeks=C.weeks(m);
  const byDate=new Map();s.events.forEach(x=>{if(!byDate.has(x.date))byDate.set(x.date,[]);byDate.get(x.date).push(x)});
  const days=[];
  weeks.forEach(w=>{for(let i=0;i<7;i++){const d=C.addDays(w.from,i);const out=d.slice(0,7)!==m;const ev=out?[]:(byDate.get(d)||[]);
    days.push(`<div class="cp-d${out?' out':''}${d===t?' today':''}${d<t&&!out?' past':''}"><span>${Number(d.slice(8))}</span>${ev.slice(0,3).map(pill).join('')}${ev.length>3?`<button type="button" class="cp-more" data-cp-day="${d}">+${ev.length-3} más</button>`:''}</div>`)}});
  const legend=`<div class="cp-leg">${Object.entries(C.KINDS).map(([,k])=>`<span><i style="background:${k.color}"></i>${k.label}</span>`).join('')}<span class="cp-st"><i class="v"></i>Vencida</span><span class="cp-st"><i class="p"></i>Pagada</span></div>`;
  const cal=`<div class="sx-card cp-cal"><div class="cp-hd">${['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=>`<span>${d}</span>`).join('')}</div><div class="cp-days">${days.join('')}</div>${legend}</div>`;

  const wmax=Math.max(1,...s.weeks.map(w=>w.amount));
  const wk=s.weeks.map(w=>`<div class="cp-w${w.now?' now':''}"><span>${dayMon(w.from)} – ${dayMon(w.to)}</span><div class="cp-wb"><i style="width:${w.amount?Math.max(3,w.amount/wmax*100):0}%"></i></div><b>${w.amount?short(w.amount):'—'}</b></div>`).join('');
  const nx=s.next.length?s.next.map(row).join(''):'<div class="sx-empty">Nada pendiente en el mes.</div>';
  const side=`<div class="cp-side"><div class="sx-card"><h3>Por semana</h3><p class="sx-sub">Plata que tienes que tener disponible</p><div class="cp-ws">${wk}</div></div>
    <div class="sx-card"><div class="sx-ph"><div><h3>${current?'Próximos pagos':'Por pagar'}</h3></div>${s.next.length?`<span class="sx-chip ${s.overdue?'bad':'warn'}">${s.remainingCount} pendiente${s.remainingCount===1?'':'s'}</span>`:''}</div>${nx}</div></div>`;

  // Celular: agenda por semana.
  const groups=[];
  if(s.overdueList.length)groups.push(['Vencido',s.overdueList]);
  s.weeks.forEach(w=>{const list=s.events.filter(x=>x.date>=w.from&&x.date<=w.to&&x.status!=='vencida');if(list.length)groups.push([`${w.now?'Esta semana · ':''}${dayMon(w.from<`${m}-01`?`${m}-01`:w.from)} al ${dayMon(w.to.slice(0,7)!==m?`${m}-${pad(C.lastDay(m))}`:w.to)}`,list])});
  const agenda=`<div class="cp-agenda">${groups.map(([title,list])=>`<div class="cp-g"><div class="cp-gh"><b>${title}</b><span>${money(list.reduce((t2,x)=>t2+(Number(x.amount)||0),0))}</span></div>${list.map(row).join('')}</div>`).join('')||'<div class="sx-card"><div class="sx-empty">Sin pagos en el mes.</div></div>'}</div>`;

  el.innerHTML=`${head}${kpis}${sug}<div class="cp-grid">${cal}${side}</div>${agenda}`;
  renderLayer();
}

/* ---------------------------------------------------------- ventanas */
function findEvent(id){
  const C=Calc();
  return C.events(state(),S.month,today()).find(x=>x.id===id)||null;
}
function layerHtml(){
  const C=Calc();
  if(S.layer==='invoice'){
    const x=findEvent(S.id);if(!x)return '';
    const paid=x.status==='pagada';
    return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Factura"><h3>${esc(x.name)}</h3><p>${esc([x.detail?`Factura ${x.detail}`:'Factura',`vence el ${dmy(x.date)}`].join(' · '))}</p>
      <div class="cp-big"><b>${money(x.amount)}</b><span class="sx-chip ${paid?'ok':x.status==='vencida'?'bad':'warn'}">${paid?'Pagada':x.status==='vencida'?'Vencida':'Por pagar'}</span></div>
      <div class="sx-mod-acts"><button type="button" class="btn" data-cp-open-inv style="margin-right:auto">Ver en Facturas</button><button type="button" class="btn" data-cp-close>Cerrar</button><button type="button" class="btn ${paid?'':'primary'}" data-cp-inv-paid>${paid?'Marcar pendiente':'Marcar pagada'}</button></div></div>`;
  }
  if(S.layer==='day'){
    const list=C.events(state(),S.month,today()).filter(x=>x.date===S.id);
    return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Pagos del día"><h3>Pagos del ${dmy(S.id)}</h3><div class="cp-daylist">${list.map(row).join('')}</div><div class="sx-mod-acts"><button type="button" class="btn" data-cp-close>Cerrar</button></div></div>`;
  }
  if(S.layer!=='edit')return '';
  const item=S.id?PaymentModule.findById(S.id):null;
  const v=item||S.draft||{type:'otro',date:today()};
  const types=C.TYPES.map(([k,l])=>`<option value="${k}"${v.type===k?' selected':''}>${l}</option>`).join('');
  const paidHere=item?(item.paidMonths||[]).includes(S.month):false;
  const occ=item?C.occurrence(item,S.month):'';
  return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="${item?'Editar pago':'Nuevo pago'}"><h3>${item?'Editar pago':'Nuevo pago'}</h3><p>Sueldos, imposiciones, impuestos, arriendo o cualquier pago que no sea una factura. Las facturas y mantenciones aparecen solas.</p>
    <div class="sx-grid2"><label class="sx-f">Tipo<select id="cpType">${types}</select></label><label class="sx-f">Fecha<input type="date" id="cpDate" value="${esc(v.date||'')}"></label></div>
    <label class="sx-f">Nombre<input id="cpName" maxlength="60" value="${esc(v.name||'')}" placeholder="Ej.: Sueldos, Previred, Arriendo"></label>
    <div class="sx-grid2"><label class="sx-f">Monto<input id="cpAmount" inputmode="numeric" value="${v.amount?esc(Math.round(v.amount)):''}" placeholder="$"></label><label class="sx-f">Se repite<select id="cpRepeat"><option value="">Una vez</option><option value="mensual"${v.repeat==='mensual'?' selected':''}>Todos los meses</option></select></label></div>
    ${occ?`<label class="sx-check cp-paid"><input type="checkbox" id="cpPaid"${paidHere?' checked':''}> Pagado en ${MONTHS[Number(S.month.slice(5))-1]} (${dmy(occ)})</label>`:''}
    <div class="sx-err">${esc(S.error)}</div>
    <div class="sx-mod-acts">${item?`<button type="button" class="btn rq-no" data-cp-delete style="margin-right:auto">Eliminar</button>`:''}<button type="button" class="btn" data-cp-close>Cancelar</button><button type="button" class="btn primary" data-cp-save>Guardar</button></div></div>`;
}
function renderLayer(){
  let ov=document.querySelector('.cp-ov');
  if(!S.layer){ov?.remove();return}
  if(!ov){ov=document.createElement('div');ov.className='sx-ov cp-ov';document.body.appendChild(ov)}
  ov.innerHTML=layerHtml();
}
function openLayer(layer,id=null,draft=null){S.layer=layer;S.id=id;S.draft=draft;S.error='';renderLayer()}
function closeLayer(){S.layer=null;S.id=null;S.draft=null;S.error='';renderLayer()}

function savePayment(){
  if(!isAdmin())return;
  const name=$('cpName').value.trim(),date=$('cpDate').value,type=$('cpType').value;
  const amount=digits($('cpAmount').value),repeat=$('cpRepeat').value||null;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){S.error='Elige la fecha.';renderLayerKeep();return}
  if(!name){S.error='Escribe el nombre.';renderLayerKeep();return}
  if(!amount){S.error='Escribe el monto.';renderLayerKeep();return}
  window.snapshot?.();
  const existing=S.id?PaymentModule.findById(S.id):null;
  const fields={type,name,date,amount,repeat};
  const paidBox=$('cpPaid');
  if(existing){
    let paidMonths=(existing.paidMonths||[]).filter(x=>x!==S.month);
    if(paidBox?.checked)paidMonths.push(S.month);
    PaymentModule.patch(existing.id,{...fields,paidMonths,updatedAt:new Date().toISOString()},{save:false});
    window.log?.(`Pago actualizado: ${name}`);
  }else{
    PaymentModule.add({id:newId(),...fields,paidMonths:[],createdAt:new Date().toISOString()},{save:false});
    window.log?.(`Pago agregado al calendario: ${name}`);
  }
  window.save?.();
  closeLayer();render();
  notify('Pago guardado');
}
function renderLayerKeep(){
  const keep={cpType:$('cpType')?.value,cpDate:$('cpDate')?.value,cpName:$('cpName')?.value,cpAmount:$('cpAmount')?.value,cpRepeat:$('cpRepeat')?.value,cpPaid:$('cpPaid')?.checked};
  renderLayer();
  Object.entries(keep).forEach(([id,val])=>{const el=$(id);if(!el||val==null)return;if(el.type==='checkbox')el.checked=val;else el.value=val});
}
function deletePayment(){
  const item=PaymentModule.findById(S.id);if(!item)return;
  if(!confirm(`¿Eliminar «${item.name}» del calendario${item.repeat==='mensual'?' (todos los meses)':''}?`))return;
  window.snapshot?.();
  PaymentModule.remove(item.id,{save:false});
  window.log?.(`Pago eliminado del calendario: ${item.name}`);
  window.save?.();
  closeLayer();render();
  notify('Pago eliminado');
}
function onEvent(id){
  const x=findEvent(id);if(!x)return;
  if(x.source==='invoice'){openLayer('invoice',id);return}
  if(x.source==='maintenance'){window.MaintenanceUI?.open?.(x.ref);return}
  if(x.source==='manual'){openLayer('edit',x.ref);return}
  if(x.source==='suggest')openLayer('edit',null,{type:x.type,date:x.date,name:x.name,repeat:'mensual'});
}
function onClick(event){
  const t=event.target.closest('[data-cp-move],[data-cp-today],[data-cp-new],[data-cp-ev],[data-cp-day],[data-cp-close],[data-cp-save],[data-cp-delete],[data-cp-inv-paid],[data-cp-open-inv]');
  if(!t){if(event.target.classList?.contains('cp-ov'))closeLayer();return}
  if(t.dataset.cpMove){S.month=Calc().shiftMonth(S.month,Number(t.dataset.cpMove));render();return}
  if(t.hasAttribute('data-cp-today')){S.month=today().slice(0,7);render();return}
  if(t.hasAttribute('data-cp-new')){openLayer('edit');return}
  if(t.dataset.cpEv){if(S.layer==='day')closeLayer();onEvent(t.dataset.cpEv);return}
  if(t.dataset.cpDay){openLayer('day',t.dataset.cpDay);return}
  if(t.hasAttribute('data-cp-close')){closeLayer();return}
  if(t.hasAttribute('data-cp-save')){savePayment();return}
  if(t.hasAttribute('data-cp-delete')){deletePayment();return}
  if(t.hasAttribute('data-cp-inv-paid')){
    const x=findEvent(S.id);if(!x)return;
    if(typeof window.toggleInvoicePaid==='function')window.toggleInvoicePaid(x.ref);
    closeLayer();render();return;
  }
  if(t.hasAttribute('data-cp-open-inv')){closeLayer();window.showView?.('invoices');}
}

function open(month){
  if(month&&/^\d{4}-\d{2}$/.test(month))S.month=month;
  if(typeof window.showView==='function')window.showView('payments');
  render();
}

function init(){
  const section=$('payments');
  if(!section||section.dataset.cpReady)return;
  section.dataset.cpReady='1';
  root();
  document.addEventListener('click',event=>{if(event.target.closest('#payments,.cp-ov'))onClick(event)});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.layer)closeLayer()});
  let was=false;
  const sync=()=>{
    const active=section.classList.contains('active');
    if(active&&!was)render();
    if(!active&&was&&S.layer)closeLayer();
    was=active;
  };
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__cp){
    const wrapped=function(){
      const result=previous.apply(this,arguments);
      try{if(section.classList.contains('active')&&!S.layer)render()}catch(error){console.warn('[Pagos]',error)}
      return result;
    };
    wrapped.__cp=true;
    window.renderAll=wrapped;
  }
}

// Pagos vencidos y los de mañana en la Bandeja ADMIN (facturas y
// mantenciones ya avisan en su propio módulo: aquí van los anotados a mano).
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({jsArg})=>{
  if(!isAdmin()||!Calc())return [];
  const t=today(),C=Calc(),tomorrow=C.addDays(t,1);
  const months=[...new Set([t.slice(0,7),tomorrow.slice(0,7),C.shiftMonth(t.slice(0,7),-1)])];
  const list=months.flatMap(m=>C.events(state(),m,t).map(x=>({...x,month:m}))).filter(x=>x.source==='manual'&&x.status!=='pagada'&&x.date<=tomorrow);
  return list.map(x=>({cat:'money',rank:x.status==='vencida'?1:2,tone:x.status==='vencida'?'red':'yellow',icon:'money',
    title:`${x.status==='vencida'?'Pago vencido':x.date===t?'Pago para hoy':'Pago para mañana'} · ${x.name}`,
    detail:`${money(x.amount)} · ${dmy(x.date)}`,tag:x.status==='vencida'?'Vencido':x.date===t?'Hoy':'Mañana',
    actions:[{label:'Ver calendario',js:`PaymentsUI.open(${jsArg(x.month)})`,primary:true}]}));
});

window.PaymentsUI={init,render,open,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
