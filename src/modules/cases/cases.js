(function(){
'use strict';

/* Casos para revisar (solo administrador).
   Junta por día las señales que ya muestran otros módulos: faltantes de caja, efectivo del controlador
   contra iTam, ventas sin control y saltos de totalizador, varillajes fuera de tolerancia, agua y descargas
   con reclamo. Un día con señales de dos tipos o más (o una de monto alto) es un caso. Un caso no acusa a
   nadie: es para revisar con calma y, si hace falta, crear una incidencia.
   «Marcar revisado» se guarda en state.caseReviews. El efectivo de iTam se lee de Supabase (como en Mi día);
   si no se puede leer, esa señal no aparece y lo demás sigue igual. Cálculos en cases-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const K=()=>window.CasesCalc;
const appState=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const pad=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
const money=v=>`$${Math.round(Math.abs(Number(v)||0)).toLocaleString('es-CL')}`;
const WD=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const longDate=iso=>{const d=new Date(`${iso}T12:00:00`);return `${WD[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`};
const who=()=>{try{return (typeof window.authenticatedDisplayName==='function'&&window.authenticatedDisplayName())||'Administración'}catch(_e){return 'Administración'}};
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={ok:'<path d="m5 12 5 5 9-10"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',search:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'};
const TONE={faltante:'bad',efectivo:'warn',sincontrol:'bad',salto:'warn',estanque:'bad',agua:'warn',descarga:'warn'};

const S={days:30,itam:null,itamDays:null,loadedFor:'',loading:false,showLoose:false,showReviewed:false,seq:0};

/* ------------------------------------------------------------ efectivo de iTam (Supabase) */
async function loadItam(){
  const db=client(),company=companyId(),t=today(),key=`${t}|${S.days}`,seq=++S.seq;
  if(!db||!company){S.itam=null;S.itamDays=null;S.loadedFor=key;return}
  S.loading=true;
  const from=K().addDays(t,-S.days);
  try{
    const imps=await db.from('cash_imports').select('id, operational_date').eq('company_id',company).eq('kind','itam').is('voided_at',null).gte('operational_date',from).lte('operational_date',t).limit(500);
    if(imps.error)throw imps.error;
    const list=imps.data||[];
    const days=[...new Set(list.map(i=>i.operational_date))];
    let lines=[];
    if(list.length){
      const r=await db.from('cash_itam_lines').select('import_id, cash, employee_id').eq('company_id',company).in('import_id',list.map(i=>i.id)).range(0,9999);
      if(r.error)throw r.error;
      lines=r.data||[];
    }
    const emps=appState()?.employees||[];
    const tienda=id=>/tienda/i.test(String(emps.find(e=>e&&e.id===id)?.area||''));
    const dateOf=new Map(list.map(i=>[i.id,i.operational_date]));
    if(seq!==S.seq)return;
    S.itam=lines.filter(l=>!tienda(l.employee_id)).map(l=>({date:dateOf.get(l.import_id),cash:Number(l.cash)||0}));S.itamDays=days;
  }catch(_e){if(seq!==S.seq)return;S.itam=null;S.itamDays=null}
  S.loading=false;S.loadedFor=key;
}

/* ------------------------------------------------------------ señales */
function signals(){
  const st=appState()||{},C=K(),t=today(),from=C.addDays(t,-S.days+1);
  const out=[...C.shortageSignals(st,from,t)];
  const readings=(st.tankReadings||[]).filter(Boolean);
  const FR=window.FuelReportCalc;
  try{if(S.itam&&window.CashControllerCalc)out.push(...C.cashSignals(window.CashControllerCalc.compare({reports:readings,itam:S.itam,itamDays:S.itamDays||[],from,to:t})))}catch(_e){}
  try{if(FR)out.push(...C.pumpSignals(FR.pumps(readings)))}catch(_e){}
  try{out.push(...C.tankSignals((st.settings?.fuelTanks||[]).map(tank=>({label:tank.name||'Estanque',rows:window.TanksUI?.reconcileRows?.(tank)||[]}))))}catch(_e){}
  try{
    const limit=Number(st.settings?.fuelWaterLimit)>0?Number(st.settings.fuelWaterLimit):40;
    const guides=new Map(readings.filter(r=>r.kind==='guia').map(g=>[String(g.number),g.issued]));
    const claims=(st.fuelClaims||[]).map(c=>({...c,date:guides.get(String(c.guide))||String(c.createdAt||'').slice(0,10)}));
    out.push(...C.fuelSignals(FR?FR.water(readings,{limit}):null,claims));
  }catch(_e){}
  return out;
}

/* ------------------------------------------------------------ pantalla */
const kpi=(label,value,note,tone='')=>`<div class="sx-kpi ${tone}"><small>${esc(label)}</small><b>${value}</b><span>${note}</span></div>`;
function caseHtml(c,{loose=false}={}){
  const C=K();
  const shifts=c.shifts.length?` · turno ${c.shifts.map(s=>C.SHIFT[s]||s).join(' y ')}`:'';
  const sig=c.signals.map(s=>`<div class="cs-s"><span class="sx-chip ${TONE[s.kind]||''}">${esc(C.KINDS[s.kind]||s.kind)}</span><div><b>${esc(s.title)}</b>${s.detail?`<small>${esc(s.detail)}</small>`:''}</div>${s.view?`<button type="button" class="btn" data-cs-go="${esc(s.view)}">Ver</button>`:''}</div>`).join('');
  const rv=c.review;
  const foot=loose?'':c.reviewed
    ?`<div class="cs-f"><span class="sx-chip ok">Revisado${rv?.by?` por ${esc(rv.by)}`:''}</span>${rv?.note?`<small>${esc(rv.note)}</small>`:''}<button type="button" class="btn" data-cs-reopen="${esc(c.date)}">Volver a abrir</button></div>`
    :`<div class="cs-f"><button type="button" class="btn sx-approve" data-cs-done="${esc(c.date)}">${svg(ICON.ok)}Marcar revisado</button><button type="button" class="btn" data-cs-incident="${esc(c.date)}">Crear incidencia</button></div>`;
  return `<div class="sx-card cs-c${c.reviewed?' done':''}"><div class="cs-h"><div><h3>${esc(longDate(c.date).replace(/^./,x=>x.toUpperCase()))}</h3><p class="sx-sub">${c.signals.length} señal${c.signals.length===1?'':'es'}${c.kinds.length>1?` de ${c.kinds.length} tipos`:''}${shifts}</p></div>${c.amount?`<b class="cs-m">${money(c.amount)}</b>`:''}</div>
    <div class="cs-ss">${sig}</div>${foot}</div>`;
}
function render(){
  const root=$('casosRoot');
  if(!root||!$('casos')?.classList.contains('active'))return;
  if(!isAdmin()||!K()){root.innerHTML='<div class="sx"><div class="sx-card"><div class="sx-empty">Solo administración.</div></div></div>';return}
  const key=`${today()}|${S.days}`;
  if(S.loadedFor!==key&&!S.loading){loadItam().then(render);}
  const C=K(),st=appState()||{};
  const g=C.group(signals(),{reviews:st.caseReviews||{},from:C.addDays(today(),-S.days+1),to:today()});
  const pats=C.patterns(st,today(),{days:60});
  const seg=`<div class="sx-seg">${[[14,'14 días'],[30,'30 días'],[60,'60 días']].map(([d,l])=>`<button type="button" data-cs-days="${d}" class="${S.days===d?'on':''}">${l}</button>`).join('')}</div>`;
  const head=`<div class="sx-head"><div><h1>Casos para revisar</h1><p>Los días en que coinciden señales de distintos módulos: faltantes, efectivo, surtidores, estanques y descargas. Un caso no acusa a nadie: es para revisar con calma.</p></div><div class="sx-acts">${seg}</div></div>`;
  const kp=[
    kpi('Casos abiertos',String(g.open.length),g.open.length?'por revisar':'todo revisado',g.open.length?'warn':'ok'),
    kpi('Revisados',String(g.reviewed.length),`en ${S.days} días`),
    kpi('Monto en juego',money(g.amount),'faltantes y efectivo de casos abiertos',g.amount?'bad':''),
    kpi('Señales sueltas',String(g.loose.reduce((t,c)=>t+c.signals.length,0)),'días con una sola señal menor')
  ].join('');
  const note=S.itam===null&&!S.loading?`<div class="sx-alert info"><span class="sx-ico info">${svg(ICON.info)}</span><div><b>Sin el efectivo de iTam</b> No se pudo leer de Supabase: los casos se arman sin comparar el controlador con iTam.</div></div>`:'';
  const open=g.open.length?g.open.map(c=>caseHtml(c)).join(''):`<div class="sx-card"><div class="sx-empty"><span class="sx-ico ok">${svg(ICON.ok)}</span><b>No hay casos abiertos</b>En los últimos ${S.days} días ningún día junta señales de distintos tipos sin revisar.</div></div>`;
  const pat=pats.length?`<div class="sx-card"><h3>Para conversar</h3><p class="sx-sub">Personas con tres faltantes o más en 60 días. Puede ser mala suerte, un turno difícil o algo que enseñar: conversarlo antes de concluir.</p>
    ${pats.map(p=>`<div class="cs-p"><b>${esc(p.name)}</b><span>${p.count} faltantes · ${money(p.amount)}${p.shift?` · ${p.shiftCount} en el turno de ${esc(C.SHIFT[p.shift]||p.shift)}`:''}</span><button type="button" class="btn" data-cs-go="finance">Ver faltantes</button></div>`).join('')}</div>`:'';
  const reviewed=g.reviewed.length?`<button type="button" class="btn cs-tg" data-cs-toggle="reviewed">${S.showReviewed?'Ocultar':'Ver'} los ${g.reviewed.length} revisados</button>${S.showReviewed?g.reviewed.map(c=>caseHtml(c)).join(''):''}`:'';
  const loose=g.loose.length?`<button type="button" class="btn cs-tg" data-cs-toggle="loose">${S.showLoose?'Ocultar':'Ver'} las señales sueltas (${g.loose.length} días)</button>${S.showLoose?g.loose.map(c=>caseHtml(c,{loose:true})).join(''):''}`:'';
  root.innerHTML=`<div class="sx cs">${head}<div class="sx-kpis">${kp}</div>${note}${open}${pat}${reviewed}${loose}</div>`;
}

/* ------------------------------------------------------------ acciones */
function markReviewed(date){
  const st=appState();if(!st||!isAdmin())return;
  const C=K(),list=signals().filter(s=>s.date===date);
  const note=prompt('Nota de la revisión (opcional):','');
  if(note===null)return;
  st.caseReviews=st.caseReviews&&typeof st.caseReviews==='object'?st.caseReviews:{};
  st.caseReviews[date]={at:new Date().toISOString(),by:who(),note:String(note).trim().slice(0,200),n:list.length};
  // No crece sin fin: se guardan los últimos 120 días.
  const cut=C.addDays(today(),-120);
  Object.keys(st.caseReviews).forEach(k=>{if(k<cut)delete st.caseReviews[k]});
  window.log?.(`Marcó revisado el caso del ${date}`);
  window.ShiftControlState?.save?.();
  notify('Caso marcado como revisado');render();
}
function reopen(date){
  const st=appState();if(!st?.caseReviews?.[date])return;
  delete st.caseReviews[date];window.ShiftControlState?.save?.();render();
}
function incident(date){
  const list=signals().filter(s=>s.date===date);
  if(typeof window.showView!=='function')return;
  window.showView('incidents');
  setTimeout(()=>{
    const set=(id,v)=>{const el=$(id);if(el)el.value=v};
    set('incidentTitle',`Revisar el ${longDate(date)}`);
    set('incidentDescription',`Señales del día:\n${list.map(s=>`- ${K().KINDS[s.kind]}: ${s.title}${s.detail?` (${s.detail})`:''}`).join('\n')}`);
    set('incidentType','Otro');
    $('incidentTitle')?.focus();
  },80);
}

document.addEventListener('click',event=>{
  const t=event.target.closest('#casos button');if(!t)return;
  const d=t.dataset;
  if(d.csDays){S.days=Number(d.csDays);render();return}
  if(d.csDone){markReviewed(d.csDone);return}
  if(d.csReopen){reopen(d.csReopen);return}
  if(d.csIncident){incident(d.csIncident);return}
  if(d.csToggle==='loose'){S.showLoose=!S.showLoose;render();return}
  if(d.csToggle==='reviewed'){S.showReviewed=!S.showReviewed;render();return}
  if(d.csGo&&typeof window.showView==='function'&&document.getElementById(d.csGo)){window.showView(d.csGo);return}
});

// Casos abiertos en la Bandeja ADMIN (sin el efectivo de iTam si todavía no se leyó).
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({jsArg})=>{
  if(!isAdmin()||!K())return [];
  const C=K(),st=appState()||{};
  const g=C.group(signals(),{reviews:st.caseReviews||{},from:C.addDays(today(),-13),to:today()});
  if(!g.open.length)return [];
  return [{cat:'ops',rank:2,tone:'yellow',icon:'alert',title:`${g.open.length===1?'Un caso':`${g.open.length} casos`} para revisar`,
    detail:g.open.slice(0,3).map(c=>`${c.date.slice(8,10)}-${c.date.slice(5,7)}: ${c.kinds.map(k=>C.KINDS[k].toLowerCase()).join(', ')}`).join(' · '),
    tag:'14 días',actions:[{label:'Revisar',js:`showView(${jsArg('casos')})`,primary:true}]}];
});

function init(){
  const section=$('casos');
  if(!section||section.dataset.csReady)return;
  section.dataset.csReady='1';
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was){S.loadedFor='';render()}was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__cs){
    const wrapped=function(){const out=previous.apply(this,arguments);try{if(section.classList.contains('active'))render()}catch(_e){}return out};
    wrapped.__cs=true;window.renderAll=wrapped;
  }
}
window.CasesUI={init,render,state:S,signals};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
