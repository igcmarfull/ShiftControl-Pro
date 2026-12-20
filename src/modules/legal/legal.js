(function(){
'use strict';

/* Control legal del rol (administrador y jefas). Revisa la planificación de dos semanas contra las reglas
   de jornada (horas semanales, domingos libres, descanso entre turnos, días seguidos) y propone el arreglo:
   pasar un día a descanso con "Aplicar". La jefa ve solo su área (el estado ya llega recortado).
   Cálculos en legal-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const L=()=>window.LegalCalc;
const current=()=>window.ShiftControlState?.get?.()||window.state||{};
const role=()=>window.ShiftControlPermissions?.getRole?.()||'ADMIN';
const isAdmin=()=>role()==='ADMIN';
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  shield:'<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  check:'<path d="m5 12 5 5 9-10"/>',left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',
  grid:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 4v17"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'
};
const DAYS=['L','M','X','J','V','S','D'];
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const WEEK=['lunes','martes','miércoles','jueves','viernes','sábado','domingo'];
const pad=n=>String(n).padStart(2,'0');
const isoLocal=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const addDays=(iso,n)=>{const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+n);return isoLocal(d)};
const mondayOf=iso=>{const d=new Date(`${iso}T12:00:00`);return addDays(iso,-((d.getDay()+6)%7))};
const dayLabel=iso=>{const d=new Date(`${iso}T12:00:00`);return `${WEEK[(d.getDay()+6)%7]} ${d.getDate()}`};
const hours=min=>String(Math.round(min/6)/10).replace('.',',');

const S={start:null,area:'ISLA'};

function employees(){
  const st=current();
  const list=(st.employees||[]).filter(e=>e&&e.active!==false);
  const areas=window.ShiftControlAreas;
  if(!isAdmin()||!areas)return list;
  return areas.employeesForArea(list,S.area);
}
function period(){
  if(!S.start)S.start=mondayOf(isoLocal(new Date()));
  return {from:S.start,to:addDays(S.start,13)};
}
function compute(){
  const st=current(),{from,to}=period();
  const emps=employees();
  const result=L().review({employees:emps.map(e=>({id:e.id,name:e.name})),plans:st.plans||[],absences:st.absences||[],
    shifts:st.settings||{},from,to});
  return {st,from,to,emps,result};
}

/* --------------------------------------------------------------- textos */
const KIND_CHIP={semana:i=>i.detail.match(/^([\d,]+ h)/)?.[1]||'Horas',semana7:()=>'7 días',dia:()=>'+10 h',
  descanso:i=>i.detail.match(/^([\d,]+ h)/)?.[1]||'Descanso',descanso12:i=>i.detail.match(/^([\d,]+ h)/)?.[1]||'Descanso',
  racha:()=>'7 seguidos',domingos:i=>`${i.detail.match(/^(\d+)/)?.[1]||0} de 2 domingos`,ausencia:()=>'Ausencia'};
function fixText(issue,st){
  if(!issue.fix)return issue.kind==='descanso12'?'Es solo una preferencia: el descanso cumple la ley.':'Revísalo en Planificación.';
  const plan=(st.plans||[]).find(p=>p.employeeId===issue.employeeId&&p.date===issue.fix.date);
  const code=plan?.code?` (hoy ${plan.code})`:'';
  return `Pasar el ${dayLabel(issue.fix.date)}${code} a descanso`;
}
const closed=iso=>typeof window.isClosed==='function'&&window.isClosed(iso.slice(0,7));
const canEdit=()=>window.ShiftControlPermissions?.canUseAction?.('planning.manage')!==false;

/* --------------------------------------------------------------- vista */
function root(){
  const section=$('legal');if(!section)return null;
  let el=$('legalRoot');
  if(!el){el=document.createElement('div');el.id='legalRoot';section.appendChild(el)}
  return el;
}
function render(){
  const el=root();if(!el)return;
  if(!L()){el.innerHTML='<div class="sx lg"><div class="sx-empty">No se pudo cargar el control legal.</div></div>';return}
  const {st,from,to,emps,result}=compute();
  const days=[];for(let i=0;i<14;i++)days.push(addDays(from,i));
  const marks=L().cellMarks(result);
  const plan=new Map();(st.plans||[]).forEach(p=>{if(p&&p.date>=from&&p.date<=to)plan.set(`${p.employeeId}|${p.date}`,String(p.code||'').toUpperCase())});
  const people=new Map(result.people.map(p=>[p.employeeId,p]));
  const badPeople=new Set(result.issues.filter(i=>i.severity==='bad').map(i=>i.employeeId));
  const warnPeople=new Set(result.issues.map(i=>i.employeeId));
  const monthKey=to.slice(0,7);
  const legal=L().legalWeekMinutes(to)/60;
  const d0=new Date(`${from}T12:00:00`),d1=new Date(`${to}T12:00:00`);
  const range=d0.getMonth()===d1.getMonth()?`${d0.getDate()} al ${d1.getDate()} de ${MONTHS[d1.getMonth()]}`:`${d0.getDate()} de ${MONTHS[d0.getMonth()]} al ${d1.getDate()} de ${MONTHS[d1.getMonth()]}`;
  const byKind=k=>result.issues.filter(i=>i.severity==='bad'&&i.kind.startsWith(k)).length;
  const breakdown=[[byKind('semana')+byKind('dia'),'de horas'],[byKind('domingos'),'de domingos'],[byKind('descanso'),'de descanso'],[byKind('racha'),'de días seguidos']]
    .filter(x=>x[0]).map(x=>`${x[0]} ${x[1]}`).join(', ')||'Sin infracciones';
  const ok=emps.filter(e=>!warnPeople.has(e.id)).length;
  const areaLabel=isAdmin()?(S.area==='TIENDA'?'Tienda':'Isla'):(window.ShiftControlAreas?.getSessionArea?.()==='TIENDA'?'Tienda':'Isla');
  const head=`<div class="sx-head"><div><h1>Control legal del rol</h1><p>Revisa horas semanales, domingos libres y descanso entre turnos de la planificación. Te dice quién queda fuera de la ley y cómo arreglarlo con un toque.</p></div>
    <div class="sx-acts">${isAdmin()?`<div class="sx-seg">${['ISLA','TIENDA'].map(a=>`<button type="button" data-lg-area="${a}" class="${S.area===a?'on':''}">${a==='ISLA'?'Isla':'Tienda'}</button>`).join('')}</div>`:''}
    <div class="sx-seg lg-nav"><button type="button" data-lg-nav="-14" aria-label="Semanas anteriores">${svg(ICON.left)}</button><button type="button" data-lg-nav="0">Hoy</button><button type="button" data-lg-nav="14" aria-label="Semanas siguientes">${svg(ICON.right)}</button></div>
    <button type="button" class="btn" data-lg-go>${svg(ICON.grid)}Ir a Planificación</button></div></div>`;
  const kpis=`<div class="sx-kpis">
    <div class="sx-kpi ${result.counts.bad?'bad':'ok'}"><small>Infracciones</small><b>${result.counts.bad}</b><span>${esc(breakdown)}</span></div>
    <div class="sx-kpi ${result.counts.warn?'warn':''}"><small>Para revisar</small><b>${result.counts.warn}</b><span>${result.counts.warn?'Descanso corto o turno en ausencia':'Nada pendiente'}</span></div>
    <div class="sx-kpi ${ok===emps.length?'ok':''}"><small>Cumplen todo</small><b>${ok} de ${emps.length}</b><span>${esc(areaLabel)}, ${esc(range)}</span></div>
    <div class="sx-kpi"><small>Tope semanal</small><b>${legal} h</b><span>${legal>40?'Baja a 40 h el 26-04-2028':'Desde el 26-04-2028'}</span></div></div>`;
  const hcls=(m,lim)=>m>lim?'bad':m>lim-120?'warn':'ok';
  const head2=days.map((d,i)=>{const dt=new Date(`${d}T12:00:00`);return `<th class="${i%7===6?'dom':''}${d===isoLocal(new Date())?' hoy':''}">${DAYS[i%7]}<br>${dt.getDate()}</th>${i===6?'<th class="lg-sep"></th>':''}`}).join('');
  const rows=emps.map(e=>{
    const p=people.get(e.id);
    const cells=days.map((d,i)=>{
      const code=plan.get(`${e.id}|${d}`)||'';
      const mark=marks[`${e.id}|${d}`];
      return `<td><span class="lg-c k${esc(code||'0')}${mark?' x'+mark:''}">${esc(code||'·')}</span></td>${i===6?'<td class="lg-sep"></td>':''}`;
    }).join('');
    const w=p?.weeks||[];
    const wk=i=>w[i]?`<span class="lg-h ${hcls(w[i].minutes,w[i].limit)}">${hours(w[i].minutes)} h</span>`:'—';
    const sun=p?.sundays?.[monthKey];
    const dot=badPeople.has(e.id)?'bad':warnPeople.has(e.id)?'warn':'ok';
    return `<tr class="${dot!=='ok'?'has':''}"><th><span class="lg-dot ${dot}"></span>${esc(e.name)}</th>${cells}<td>${wk(0)}</td><td>${wk(1)}</td><td>${sun?`<span class="lg-h ${sun.free<2?'bad':'ok'}">${sun.free}</span>`:'—'}</td></tr>`;
  }).join('');
  const table=`<div class="sx-card lg-card"><div class="sx-ph"><div><h3>Semanas del ${esc(range)}</h3><p class="sx-sub">Horas efectivas (sin la colación de 30 min) · máximo ${legal} h por semana · mínimo 2 domingos libres al mes</p></div>
    <div class="lg-leg"><span><i class="ok"></i>Cumple</span><span><i class="warn"></i>Revisar</span><span><i class="bad"></i>Infracción</span></div></div>
    ${emps.length?`<div class="sx-tw"><table class="lg-t"><thead><tr><th>Trabajador(a)</th>${head2}<th>Sem. 1</th><th>Sem. 2</th><th>Dom.<br>${esc(MONTHS[d1.getMonth()].slice(0,3))}</th></tr></thead><tbody>${rows}</tbody></table></div>`
      :'<div class="sx-empty">No hay trabajadores activos en esta área.</div>'}</div>`;
  const editable=canEdit();
  const issues=result.issues.map(i=>{
    const chip=(KIND_CHIP[i.kind]||(()=>i.rule))(i);
    const fixable=i.fix&&editable&&!closed(i.fix.date);
    return `<div class="lg-is ${i.severity}"><div class="lg-ih"><span class="sx-chip ${i.severity}">${esc(chip)}</span><b>${esc(i.name)}</b><small>${esc(i.norma)}</small></div>
      <p><strong>${esc(i.rule)}.</strong> ${esc(i.detail)}.</p>
      <div class="lg-fix">${svg(ICON.check)}<span>${esc(fixText(i,st))}${i.fix&&closed(i.fix.date)?' (mes cerrado)':''}</span>${fixable?`<button type="button" class="btn" data-lg-fix="${esc(i.id)}">Aplicar</button>`:''}</div></div>`;
  }).join('');
  const side=`<div class="sx-card lg-side"><div class="sx-ph"><div><h3>${result.issues.length?`${result.issues.length} ${result.issues.length===1?'punto':'puntos'} en el rol`:'El rol cumple'}</h3><p class="sx-sub">Se revisa solo cada vez que cambias un turno</p></div></div>
    ${issues||`<div class="sx-alert ok"><span class="sx-ico ok">${svg(ICON.check)}</span><div><b>Sin problemas en estas dos semanas</b>Horas, domingos, descansos y días seguidos dentro de la ley.</div></div>`}
    <div class="sx-alert info"><span class="sx-ico info">${svg(ICON.shield)}</span><div><b>Reglas que revisa</b>Ley 21.561: 42 h semanales desde el 26-04-2026 y 40 h desde el 26-04-2028 (cambia sola). Art. 28: máximo 10 h al día, 6 días por semana y descanso entre turnos de al menos lo que duró el anterior. Art. 38: máximo 6 días seguidos y 2 domingos completos libres al mes; la noche que sale el domingo a las 07:00 no deja ese domingo libre. Menos de 12 h de descanso queda como aviso.</div></div></div>`;
  el.innerHTML=`<div class="sx lg">${head}${kpis}<div class="lg-grid">${table}${side}</div></div>`;
}

/* --------------------------------------------------------------- acciones */
function applyFix(id){
  const {result,st}=compute();
  const issue=result.issues.find(i=>i.id===id);
  if(!issue?.fix)return;
  if(window.ShiftControlPermissions?.requireAction&&!window.ShiftControlPermissions.requireAction('planning.manage','Solo quien planifica puede cambiar turnos.'))return;
  if(closed(issue.fix.date)){notify('Ese mes está cerrado');return}
  const existing=(st.plans||[]).find(p=>p.employeeId===issue.employeeId&&p.date===issue.fix.date);
  if(typeof window.snapshot==='function')window.snapshot();
  const data={employeeId:issue.employeeId,date:issue.fix.date,code:'D'};
  if(existing)data.id=existing.id;
  if(window.PlanningModule?.create)window.PlanningModule.create(data);
  else if(existing)existing.code='D';
  else (st.plans=st.plans||[]).push({id:(crypto.randomUUID?.()||String(Date.now())),...data});
  if(typeof window.log==='function')window.log(`Control legal: ${issue.name}, ${issue.fix.date} pasa a descanso (${issue.rule})`);
  if(typeof window.save==='function')window.save();
  if(typeof window.renderAll==='function')window.renderAll();else render();
  notify(`${issue.name}: ${dayLabel(issue.fix.date)} quedó como descanso`);
}
function onClick(event){
  const t=event.target.closest('button');if(!t)return;
  if(t.dataset.lgArea){S.area=t.dataset.lgArea;render();return}
  if(t.dataset.lgNav!==undefined){const n=Number(t.dataset.lgNav);S.start=n?addDays(period().from,n):mondayOf(isoLocal(new Date()));render();return}
  if(t.dataset.lgGo!==undefined){
    const btn=document.querySelector('.nav-btn[data-view="planning"]');
    if(btn)btn.click();
    return;
  }
  if(t.dataset.lgFix)applyFix(t.dataset.lgFix);
}

/* Resumen para Planificación ("Alertas de carga"): infracciones del mes visible. */
function monthSummary(prefix){
  if(!L())return null;
  const st=current();
  const [y,m]=String(prefix).split('-').map(Number);
  if(!y||!m)return null;
  const last=new Date(y,m,0).getDate();
  const emps=(st.employees||[]).filter(e=>e&&e.active!==false);
  const r=L().review({employees:emps.map(e=>({id:e.id,name:e.name})),plans:st.plans||[],absences:st.absences||[],shifts:st.settings||{},
    from:`${prefix}-01`,to:`${prefix}-${pad(last)}`});
  return {bad:r.counts.bad,warn:r.counts.warn,people:r.counts.people,first:r.issues.find(i=>i.severity==='bad')||null};
}
function open(){const btn=document.querySelector('.nav-btn[data-view="legal"]');if(btn)btn.click()}

function init(){
  const section=$('legal');
  if(!section||section.dataset.lgReady)return;
  section.dataset.lgReady='1';
  root();
  section.addEventListener('click',onClick);
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was)render();was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  // se vuelve a revisar cuando cambia la planificación (otra pestaña, sincronización o "Aplicar")
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__lg){
    const wrapped=function(){
      const result=previous.apply(this,arguments);
      try{if(section.classList.contains('active'))render()}catch(error){console.warn('[Control legal]',error)}
      return result;
    };
    wrapped.__lg=true;
    window.renderAll=wrapped;
  }
}

window.LegalUI={init,render,monthSummary,open,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
