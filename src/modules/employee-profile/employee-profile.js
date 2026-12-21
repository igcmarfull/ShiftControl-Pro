(function(){
'use strict';

/* Ficha 360 del trabajador (vista oculta «profile»): el último año de una
   persona en una página. Se abre con EmployeeProfile.open(id) desde el
   perfil del mes (botón «Ficha 360»), desde el análisis de faltantes o desde
   cualquier otro lado. La jefa la ve sin montos de dinero. Solo lee; el PDF
   usa #monthlyPrintSheet y body.print-monthly, igual que el informe
   mensual. Cálculo en employee-profile-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.EmployeeProfileCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const money=n=>'$'+Math.round(Number(n)||0).toLocaleString('es-CL');
const dec=n=>Number(n).toLocaleString('es-CL',{maximumFractionDigits:1});
const dmy=iso=>iso?iso.split('-').reverse().join('-'):'';
const MON=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const monthYear=iso=>`${MONTHS[Number(iso.slice(5,7))-1]} ${iso.slice(0,4)}`;
const initials=name=>String(name||'?').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase();
function notify(text){if(typeof window.toast==='function')window.toast(text);else alert(text)}

const P={
  cal:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  star:'<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  x:'<circle cx="12" cy="12" r="8.5"/><path d="m9 9 6 6M15 9l-6 6"/>',
  plus:'<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  cash:'<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v.01M18 14.5v.01"/>',
  doc:'<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  down:'<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/>',
  back:'<path d="M15 5l-7 7 7 7"/>',
  edit:'<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  month:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 14h2M14 14h2M8 17h2"/>'
};
const ic=(k,cls='')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[k]||''}</svg>`;

const S={id:null,from:'employees',filter:'all',tab:'summary',more:false};
const KIND_LABEL={p:'Presente',t:'Atraso',a:'Ausente',v:'Vacaciones',l:'Licencia',m:'Permiso',d:'Descanso',s:'Sin registro'};
const SHIFT_COLOR={A:'#5b8def',B:'#e8875a',C:'#9b7bea',D:'#6b7280'};
const SHIFT_NAME={A:'Mañana',B:'Tarde',C:'Noche',D:'Descanso'};

function model(){
  const st=state();if(!st||!Calc()||!S.id)return null;
  const e=(st.employees||[]).find(x=>x.id===S.id);if(!e)return null;
  let vacation=null;
  try{vacation=window.VacationsUI?.summaryOf?.(e)||null}catch(error){vacation=null}
  return Calc().build(st,S.id,today(),{vacation});
}

function heat(m){
  // Etiqueta de mes sobre la primera semana que empieza en ese mes.
  const labels=[];
  for(let w=0;w<53;w++){const d=m.cells[w*7].date;if(w===0||d.slice(8)<='07')labels.push(`<span style="grid-column:${w+1}">${MON[Number(d.slice(5,7))-1]}</span>`)}
  const cells=m.cells.map(c=>`<i class="${c.t}"${c.t&&c.t!=='f'?` title="${dmy(c.date)} · ${KIND_LABEL[c.t]}"`:''}></i>`).join('');
  const legend=['p','t','a','v','l','m','d'].map(k=>`<span><i class="${k}"></i>${KIND_LABEL[k]}</span>`).join('');
  return `<div class="ep-heat"><div class="ep-hm">${labels.join('')}</div><div class="ep-hg">${cells}</div><div class="ep-leg">${legend}</div></div>`;
}
function turns(m){
  return `<div class="ep-turns">${['A','B','C','D'].map(k=>`<div><span style="background:${SHIFT_COLOR[k]}">${k}</span><b>${m.shifts[k]}</b><small>${SHIFT_NAME[k]}</small></div>`).join('')}</div>`;
}
function kpis(m,admin){
  const k=(label,value,sub,tone='')=>`<div class="ep-k ${tone}"><small>${label}</small><b>${value}</b><span>${sub}</span></div>`;
  const a=m.attendance,t=m.teamAttendance;
  const att=a.pct===null?k('Asistencia 12 meses','—','Sin registros en el año')
    :k('Asistencia 12 meses',`${dec(a.pct)} %`,t.pct!==null?`Equipo ${esc(m.employee.area||'')} ${dec(t.pct)} %`:`${a.present} jornadas`,t.pct!==null&&a.pct+0.05<t.pct-3?'warn':a.pct>=95?'ok':'');
  const late=k('Atrasos',String(a.late),m.late30?`${m.late30} en los últimos 30 días`:'Ninguno en los últimos 30 días',m.late30>=2?'warn':'');
  const v=m.vacation;
  const vac=!v||v.balance===null?k('Saldo vacaciones','—',v?.status==='no_start'?'Falta la fecha de ingreso':'Sin datos')
    :k('Saldo vacaciones',`${dec(v.balance)} días`,v.status==='tope'?`Dos períodos · salir antes del ${dmy(v.deadline)}`:v.status==='first_year'?'Primer año: aún no puede tomar':v.last?`Última vez ${MON[Number(v.last.from.slice(5,7))-1]} ${v.last.from.slice(0,4)}`:'Sin vacaciones registradas',v.status==='tope'?'bad':v.status==='acumulando'?'warn':'');
  const ev=m.lastEval?k('Evaluación',`${m.lastEval.score} / 100`,esc(/^\d{4}-\d{2}/.test(String(m.lastEval.period||''))?monthYear(String(m.lastEval.period).slice(0,7)+'-01'):m.lastEval.period||''),m.lastEval.score>=80?'ok':m.lastEval.score<60?'bad':'warn'):k('Evaluación','—','Sin evaluaciones');
  const covered=m.additional.covered;
  const add=admin?k('Adicionales',`${m.additional.count} · ${money(m.additional.amount)}`,covered?`Cubrió ${covered} ausencia${covered===1?'':'s'}`:'En los últimos 12 meses')
    :k('Adicionales',String(m.additional.count),covered?`Cubrió ${covered} ausencia${covered===1?'':'s'}`:'En los últimos 12 meses');
  const sh=m.shortages;
  const falt=admin?k('Faltantes de caja',money(sh.amount),sh.count?`${sh.count} caso${sh.count===1?'':'s'}${sh.recovered?` · ${sh.recovered} recuperado${sh.recovered===1?'':'s'}`:''}`:'Ninguno en el año',sh.count>=3?'bad':sh.count?'warn':'ok'):'';
  return `<div class="ep-ks${admin?'':' five'}">${att}${late}${falt}${vac}${add}${ev}</div>`;
}
function eventDetail(x,admin){
  const d=x.detail||{};
  return [dmy(x.date),d.range&&d.range!==x.date?d.range.split(' al ').map(dmy).join(' al '):'',d.shift?`Turno ${esc(d.shift)}`:'',admin&&d.amount?money(d.amount):'',esc(d.note||'')].filter(Boolean).join(' · ');
}
function timeline(m,admin,limit){
  let list=m.events.filter(x=>admin||x.cat!=='money');
  if(S.filter!=='all')list=list.filter(x=>x.cat===S.filter);
  if(!list.length)return '<div class="sx-empty">Nada que mostrar en este filtro.</div>';
  const shown=limit&&!S.more?list.slice(0,limit):list;
  return `<ul class="ep-tl">${shown.map(x=>`<li class="${x.tone}"><span class="ep-ti">${ic(x.icon)}</span><div><b>${esc(x.title)}</b><small>${eventDetail(x,admin)}</small></div></li>`).join('')}</ul>${shown.length<list.length?`<button class="sx-link ep-more" data-ep-more>Ver ${list.length-shown.length} más</button>`:''}`;
}
function docs(m){
  if(!m.documents.length)return '<div class="sx-empty">Aún no hay documentos en esta ficha.</div>';
  return `<div class="ep-docs">${m.documents.map(d=>`<div class="ep-doc"><span class="sx-ico">${ic('doc')}</span><div><b>${esc(d.name||'Documento')}</b><small>${esc(d.type||'Archivo')}${d.date?` · ${dmy(d.date)}`:''}${d.expires&&!d.done?` · vence ${dmy(d.expires)}`:''}</small></div></div>`).join('')}</div>`;
}

/* Capacitaciones, uniformes y préstamos de la persona (Inducción y capacitaciones, Uniformes, Anticipos y
   préstamos). Solo administración; si los módulos no están cargados, no aparece. */
function opsCard(e,admin){
  if(!admin)return '';
  const st=window.ShiftControlState?.get?.()||{},t=localToday(),rows=[];
  try{
    const T=window.TrainingCalc;
    if(T)T.courses(st).forEach(c=>{const x=T.status(st,e,c,t);if(x.status==='na')return;
      const tone=x.status==='ok'?'ok':x.status==='soon'?'warn':x.status==='expired'?'bad':'';
      const text=x.status==='ok'?`vigente${x.expires?` hasta ${dmy(x.expires)}`:''}`:x.status==='soon'?`vence ${dmy(x.expires)}`:x.status==='expired'?`venció ${dmy(x.expires)}`:x.status==='induction'?'en inducción':'pendiente';
      rows.push(`<div class="ep-doc"><span class="sx-ico">${ic('doc')}</span><div><b>${esc(c.name)}</b><small>Capacitación</small></div><span class="sx-chip ${tone}">${esc(text)}</span></div>`)});
    const ind=T?.openInduction?.(st,e.id);
    if(ind){const p=T.progress(ind,t);rows.unshift(`<div class="ep-doc"><span class="sx-ico">${ic('doc')}</span><div><b>Inducción</b><small>desde el ${dmy(ind.start)}</small></div><span class="sx-chip info">${p.done} de ${p.total}</span></div>`)}
  }catch(_e){}
  try{
    const U=window.UniformsCalc;
    if(U)U.items(st).forEach(i=>{const c=U.cell(st,e,i,t);if(c.status==='na'||c.status==='none')return;
      rows.push(`<div class="ep-doc"><span class="sx-ico">${ic('doc')}</span><div><b>${esc(i.name)}</b><small>Entregada el ${dmy(c.date)}</small></div><span class="sx-chip ${c.status==='ok'?'ok':c.status==='due'?'bad':'warn'}">${c.status==='ok'?'al día':c.status==='due'?'reponer':'sin firmar'}</span></div>`)});
  }catch(_e){}
  try{
    const A=window.AdvancesCalc,ym=t.slice(0,7);
    if(A)(st.advances||[]).filter(a=>a&&!a.cancelledAt&&String(a.employeeId)===String(e.id)).forEach(a=>{const x=A.inMonth(a,ym);if(a.type==='anticipo'&&!x.deduct)return;if(a.type==='prestamo'&&!x.balance&&!x.deduct)return;
      rows.push(`<div class="ep-doc"><span class="sx-ico">${ic('doc')}</span><div><b>${a.type==='prestamo'?'Préstamo':'Anticipo'} $${Math.round(a.amount).toLocaleString('es-CL')}</b><small>${a.type==='prestamo'?`${x.paid} de ${x.count} cuotas`:'se descuenta este mes'}</small></div><span class="sx-chip ${x.signed?'':'warn'}">${x.signed?`saldo $${Math.round(x.balance).toLocaleString('es-CL')}`:'sin firmar'}</span></div>`)});
  }catch(_e){}
  if(!rows.length)return '';
  return `<div class="sx-card ep-docs-card"><div class="sx-ph"><div><h3>Capacitaciones, uniformes y préstamos</h3><p class="sx-sub">De Inducción y capacitaciones, Uniformes y Anticipos</p></div></div><div class="ep-docs">${rows.join('')}</div></div>`;
}

function render(){
  const root=$('profileRoot');if(!root)return;
  const m=model();
  if(!m){root.innerHTML=`<div class="sx ep"><button class="sx-link ep-back" data-ep-back>${ic('back')}Volver</button><div class="sx-card"><div class="sx-empty">No se encontró a la persona. Puede que ya no esté en tu equipo.</div></div></div>`;return}
  const admin=isAdmin(),e=m.employee;
  const sen=Calc().seniorityText(m.seniority);
  const role=e.role||e.position||'Sin cargo';
  const filters=[['all','Todo'],['att','Asistencia'],...(admin?[['money','Dinero']]:[]),['other','Otros']];
  const seg=`<div class="sx-seg ep-filter">${filters.map(([k,l])=>`<button type="button" data-ep-filter="${k}" class="${S.filter===k?'on':''}">${l}</button>`).join('')}</div>`;
  const backTo=S.from==='finance'?'Finanzas':S.from==='dashboard'||S.from==='executive'?'Inicio':'Trabajadores';
  const tabs=[['summary','Resumen'],['history','Historial'],['docs','Documentos']];
  root.innerHTML=`<div class="sx ep" data-tab="${S.tab}">
    <button class="sx-link ep-back" data-ep-back>${ic('back')}${backTo}</button>
    <div class="ep-hero"><span class="ep-av">${esc(initials(e.name))}</span>
      <div class="ep-id"><h1>${esc(e.name)}</h1><p>${esc([e.area,role].filter(Boolean).join(' · '))}${e.start?` · ingresó el ${dmy(e.start)} <b>(${sen})</b>`:''}</p>
        <div class="ep-tags"><span class="sx-chip ${e.active!==false?'ok':'bad'}">${e.active!==false?'Activo':'Inactivo'}</span>${e.shift?`<span class="sx-chip">Turno base ${esc(e.shift)}</span>`:''}${e.rut?`<span class="sx-chip">${esc(e.rut)}</span>`:''}</div></div>
      <div class="sx-acts ep-acts"><button class="btn" data-ep-month>${ic('month')}<span>Perfil del mes</span></button><button class="btn" data-ep-pdf>${ic('down')}<span>Ficha en PDF</span></button>${admin?`<button class="btn primary" data-ep-edit>${ic('edit')}<span>Editar</span></button>`:''}</div></div>
    <div class="sx-seg ep-tabs">${tabs.map(([k,l])=>`<button type="button" data-ep-tab="${k}" class="${S.tab===k?'on':''}">${l}</button>`).join('')}</div>
    <div class="ep-sum">${kpis(m,admin)}</div>
    <div class="ep-grid"><div class="ep-col">
      <div class="sx-card ep-sum"><div class="sx-ph"><div><h3>Asistencia del último año</h3><p class="sx-sub">Cada cuadro es un día · ${m.worked} jornada${m.worked===1?'':'s'} trabajada${m.worked===1?'':'s'}</p></div></div>${heat(m)}${turns(m)}</div>
      <div class="sx-card ep-docs-card"><div class="sx-ph"><div><h3>Documentos</h3><p class="sx-sub">${m.documents.length} en la ficha</p></div></div>${docs(m)}</div>${opsCard(e,admin)}
    </div>
    <div class="sx-card ep-hist"><div class="sx-ph"><div><h3>Historial</h3><p class="sx-sub">Lo que pasó con ${esc(e.name.split(' ')[0])} en la app</p></div>${seg}</div>${timeline(m,admin,25)}</div></div>
  </div>`;
}

/* ------------------------------------------------------------- PDF */
function pdfPage(m){
  const admin=isAdmin(),e=m.employee,a=m.attendance,v=m.vacation;
  const row=(k,val)=>`<tr><td>${k}</td><td>${val}</td></tr>`;
  const data=[['RUT',esc(e.rut||'—')],['Cargo',esc(e.role||e.position||'—')],['Área',esc(e.area||'—')],['Turno base',esc(e.shift||'—')],['Ingreso',e.start?`${dmy(e.start)} (${Calc().seniorityText(m.seniority)})`:'—'],['Estado',e.active!==false?'Activo':'Inactivo']];
  const nums=[
    ['Asistencia 12 meses',a.pct===null?'—':`${dec(a.pct)} %${m.teamAttendance.pct!==null?` (equipo ${dec(m.teamAttendance.pct)} %)`:''}`],
    ['Jornadas trabajadas',String(m.worked)],['Atrasos',`${a.late} (${m.late30} en 30 días)`],['Ausencias injustificadas',String(a.absent)],
    ['Saldo de vacaciones',v&&v.balance!==null?`${dec(v.balance)} días`:'—'],
    ['Adicionales',admin?`${m.additional.count} · ${money(m.additional.amount)}`:String(m.additional.count)],
    ...(admin?[['Faltantes de caja',`${m.shortages.count} · ${money(m.shortages.amount)}`]]:[]),
    ['Última evaluación',m.lastEval?`${m.lastEval.score} / 100 (${esc(m.lastEval.period||'')})`:'—']
  ];
  const weeks=[];for(let w=0;w<53;w++)weeks.push(`<div>${m.cells.slice(w*7,w*7+7).map(c=>`<i class="${c.t}"></i>`).join('')}</div>`);
  const events=m.events.filter(x=>admin||x.cat!=='money').slice(0,16);
  return `<div class="mr-a4 ep-a4">
    <div class="ep-pa"><div class="ep-pav">${esc(initials(e.name))}</div><div><h1>${esc(e.name)}</h1><p>Ficha del trabajador · últimos 12 meses al ${dmy(m.today)}</p></div></div>
    <div class="ep-p2"><div><h2>Datos</h2><table class="mr-kv">${data.map(([k,v2])=>row(k,v2)).join('')}</table></div><div><h2>Resumen del año</h2><table class="mr-kv">${nums.map(([k,v2])=>row(k,v2)).join('')}</table></div></div>
    <h2>Asistencia</h2><div class="ep-phm">${weeks.join('')}</div>
    <div class="ep-pleg">${['p','t','a','v','l','m','d'].map(k=>`<span><i class="${k}"></i>${KIND_LABEL[k]}</span>`).join('')}<span class="ep-pt">Turnos: ${['A','B','C','D'].map(k=>`${k} ${m.shifts[k]}`).join(' · ')}</span></div>
    <h2>Últimos movimientos</h2>
    ${events.length?`<table class="ep-pe">${events.map(x=>`<tr><td>${dmy(x.date)}</td><td><b>${esc(x.title)}</b></td><td>${eventDetail({...x,date:''},admin).replace(/^ · /,'')}</td></tr>`).join('')}</table>`:'<div class="mr-empty">Sin movimientos registrados.</div>'}
    <div class="mr-sign"><div><span></span>Firma trabajador</div><div><span></span>Firma empleador</div></div>
    <div class="mr-pf">ShiftControl Pro · generado el ${dmy(today())}</div>
  </div>`;
}
function printPdf(){
  const m=model();if(!m)return;
  let portal=$('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=$('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=pdfPage(m);
  const title=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title=`Ficha · ${m.employee.name}`;
  const done=()=>{document.body.classList.remove('print-monthly');document.title=title;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  window.print();
}

/* ------------------------------------------------------------- acciones */
function currentView(){return document.querySelector('.view.active')?.id||'employees'}
function open(id){
  if(!id)return;
  const st=state();
  if(!(st?.employees||[]).some(e=>e.id===id)){notify('No se encontró a la persona.');return}
  const from=currentView();
  if(from!=='profile')S.from=from;
  S.id=id;S.filter='all';S.tab='summary';S.more=false;
  if(typeof window.closeWorkerDrawer==='function'&&document.querySelector('.worker-drawer.open,#workerDrawer.open'))window.closeWorkerDrawer();
  if(typeof window.showView==='function')window.showView('profile');
  render();
  window.scrollTo?.({top:0});
}
function onClick(event){
  const t=event.target.closest('[data-ep-back],[data-ep-filter],[data-ep-tab],[data-ep-more],[data-ep-pdf],[data-ep-edit],[data-ep-month]');if(!t)return;
  if(t.hasAttribute('data-ep-back')){if(typeof window.showView==='function')window.showView(S.from||'employees');return}
  if(t.dataset.epFilter){S.filter=t.dataset.epFilter;S.more=false;render();return}
  if(t.dataset.epTab){S.tab=t.dataset.epTab;render();return}
  if(t.hasAttribute('data-ep-more')){S.more=true;render();return}
  if(t.hasAttribute('data-ep-pdf')){printPdf();return}
  if(t.hasAttribute('data-ep-edit')&&typeof window.editEmployee==='function'){window.editEmployee(S.id);return}
  if(t.hasAttribute('data-ep-month')&&typeof window.openWorkerDrawer==='function')window.openWorkerDrawer(S.id);
}

// Botón «Ficha 360» en el perfil del mes.
function hookDrawer(){
  const previous=window.renderWorkerProfile;
  if(typeof previous!=='function'||previous.__ep)return;
  const wrapped=function(id){
    const result=previous.apply(this,arguments);
    try{
      const hero=document.querySelector('#workerDrawerBody .wp-hero');
      if(hero&&!hero.querySelector('[data-ep-open]')){
        const b=document.createElement('button');
        b.type='button';b.className='btn wp-360';b.dataset.epOpen=id;b.textContent='Ficha 360';
        b.addEventListener('click',()=>open(id));
        const edit=[...hero.querySelectorAll(':scope > .btn')].pop();
        if(edit)hero.insertBefore(b,edit);else hero.appendChild(b);
      }
    }catch(error){console.warn('[Ficha 360]',error)}
    return result;
  };
  wrapped.__ep=true;
  window.renderWorkerProfile=wrapped;
}

function init(){
  const section=$('profile');if(!section)return;
  if(!section.dataset.epReady){
    section.dataset.epReady='1';
    section.addEventListener('click',onClick);
    new MutationObserver(()=>{if(section.classList.contains('active'))render()}).observe(section,{attributes:true,attributeFilter:['class']});
  }
  hookDrawer();
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__ep){
    const wrapped=function(){const r=previous.apply(this,arguments);try{if(section.classList.contains('active'))render()}catch(error){console.warn('[Ficha 360]',error)}return r};
    wrapped.__ep=true;window.renderAll=wrapped;
  }
}

window.EmployeeProfile={init,render,open,print:printPdf,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
