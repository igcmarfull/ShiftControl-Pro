(function(){
'use strict';

/* Estanques de combustible (administrador y jefa de isla).
   Configuración de cada estanque (capacidad, mínimo, tabla de aforo) en
   settings.fuelTanks, solo la edita el administrador. Varillajes y
   recepciones de camión en state.tankReadings, siempre del área ISLA
   (migración 20261219120000 para que la jefa pueda guardarlos).
   Cálculos en tanks-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.TanksCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const role=()=>window.ShiftControlPermissions?.getRole?.()||null;
const isAdmin=()=>role()==='ADMIN';
const can=action=>window.ShiftControlPermissions?.canUseAction?.(action)===true;
const canRecord=()=>isAdmin()||can('tanks.record');
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const nowTime=()=>{const d=new Date();return `${pad(d.getHours())}:${pad(d.getMinutes())}`};
const dm=iso=>iso?`${iso.slice(8,10)}-${iso.slice(5,7)}`:'—';
const dmy=iso=>iso?String(iso).split('-').reverse().join('-'):'—';
const liters=n=>n===null||n===undefined||!Number.isFinite(Number(n))?'—':`${Math.round(Number(n)).toLocaleString('es-CL')} L`;
const signed=n=>n===null||n===undefined?'—':`${n>0?'+':n<0?'−':''}${Math.abs(Math.round(n)).toLocaleString('es-CL')} L`;
const pctText=n=>n===null||n===undefined?'—':`${n>0?'+':n<0?'−':''}${Math.abs(n).toLocaleString('es-CL',{minimumFractionDigits:2,maximumFractionDigits:2})} %`;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const who=()=>(typeof window.authenticatedDisplayName==='function'&&window.authenticatedDisplayName())||(isAdmin()?'Administrador':'Jefa');
const newId=()=>typeof window.safeRandomUUID==='function'?window.safeRandomUUID():crypto.randomUUID();
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  tank:'<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 12h16M9 5V3h6v2"/>',
  ruler:'<path d="M4 17 17 4l3 3L7 20z"/><path d="m8 13 2 2M11 10l2 2M14 7l2 2"/>',
  truck:'<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>'
};
const COLORS=['#34c77b','#5b8def','#f5a623','#e0567a','#9b7bf0','#3fb6c6'];

/* ------------------------------------------------------------ datos */
window.TankModule={
  tanks(){const s=state();return Array.isArray(s?.settings?.fuelTanks)?s.settings.fuelTanks:[]},
  findTank(id){return this.tanks().find(tank=>tank.id===id)||null},
  tolerance(){const n=Number(state()?.settings?.fuelTankTolerance);return n>0?n:Calc().DEFAULT_TOLERANCE},
  getAll(){const s=state();return Array.isArray(s?.tankReadings)?s.tankReadings:[]},
  findById(id){return this.getAll().find(r=>r.id===id)||null},
  add(reading,{save=true}={}){
    const s=state();if(!s)return null;
    if(!Array.isArray(s.tankReadings))s.tankReadings=[];
    s.tankReadings.push(reading);
    if(save)window.ShiftControlState?.save?.();
    return reading;
  },
  remove(id,{save=true}={}){
    const s=state();if(!s||!Array.isArray(s.tankReadings))return null;
    const reading=this.findById(id);
    s.tankReadings=s.tankReadings.filter(r=>r.id!==id);
    if(save)window.ShiftControlState?.save?.();
    return reading;
  },
  saveTanks(tanks,{save=true}={}){
    const s=state();if(!s)return;
    const next={...(s.settings||{}),fuelTanks:tanks};
    if(window.SettingsModule?.replaceAll)window.SettingsModule.replaceAll(next,{save});
    else{s.settings=next;if(save)window.ShiftControlState?.save?.()}
  }
};

// Litros por producto que guarda Comisiones al importar el informe del POS.
const productLiters=()=>state()?.settings?.fuelProductLiters||null;
const stampOf=r=>`${r.date}T${r.time||'00:00'}`;
// Varillajes sin litros vendidos anotados toman los del informe (si el
// estanque tiene su producto configurado). No se guardan: si el informe se
// corrige, la cuadratura se corrige sola.
function withPosSales(readings,tank){
  const C=Calc(),pl=productLiters();
  if(!tank?.product||!pl)return readings;
  const sorted=readings.slice().sort((a,b)=>stampOf(a).localeCompare(stampOf(b)));
  let prev=null;
  return sorted.map(r=>{
    if(r.kind!=='varillaje')return r;
    let out=r;
    if(prev&&(r.soldLiters===null||r.soldLiters===undefined||r.soldLiters==='')){
      const auto=C.soldFromPos(pl,tank.product,prev,r);
      if(auto&&!auto.missing.length)out={...r,soldLiters:auto.liters,_pos:true};
    }
    prev=r;
    return out;
  });
}

// Resumen de un estanque: cuadratura, nivel estimado, autonomía y estado.
function tankInfo(tank){
  const C=Calc();
  const all=withPosSales(TankModule.getAll().filter(r=>r.tankId===tank.id),tank);
  const rows=C.reconcile(all,tank.id,TankModule.tolerance());
  const last=rows[rows.length-1]||null;
  const lastStamp=last?`${last.reading.date}T${last.reading.time||'00:00'}`:'';
  const receptions=all.filter(r=>r.kind==='recepcion').sort((a,b)=>`${b.date}T${b.time||''}`.localeCompare(`${a.date}T${a.time||''}`));
  const after=last?receptions.filter(r=>`${r.date}T${r.time||'00:00'}`>lastStamp).reduce((sum,r)=>sum+(C.num(r.liters)||0),0):0;
  const level=last?last.liters+after:null;
  const capacity=Number(tank.capacity)||0;
  const fill=C.fillPct(level,capacity);
  const avg=C.averageDailySales(rows,7);
  const minPct=Number(tank.minPct)>=0?Number(tank.minPct):20;
  const autonomy=C.autonomyDays(level,avg,0);
  const low=fill!==null&&fill<=minPct;
  const status=!last?'none':low?'low':(last.status==='out'||last.status==='check')?'out':'ok';
  return {tank,rows,last,level,fill,avg,autonomy,minPct,low,status,lastReception:receptions[0]||null,after};
}
const CHIP={none:['','Sin datos'],low:['bad','Pedir carga'],out:['warn','Revisar'],ok:['ok','Cuadra']};
const ROW_STATUS={ok:['ok','Cuadra'],out:['bad','Fuera'],check:['warn','Revisar'],no_sales:['','Sin venta'],first:['','Inicial']};

/* ------------------------------------------------------------ estado */
const S={tank:null,layer:null,draft:null,cfg:null,error:'',busy:false,view:null};
// Pestañas: «Varillaje» es la pantalla de siempre; las otras las dibuja fuel-reports.js con el informe
// diario del controlador. Sin ese archivo queda solo la pantalla de siempre.
const Fuel=()=>window.FuelReportsUI||null;
function tabsHtml(){
  const F=Fuel();if(!F)return '';
  return `<div class="sx-seg tk-views" role="tablist" aria-label="Vistas de Estanques">${[['varillaje','Varillaje'],...F.views].map(([k,label])=>`<button type="button" role="tab" aria-selected="${S.view===k}" class="${S.view===k?'on':''}" data-tk-view="${k}">${label}</button>`).join('')}</div>`;
}

function root(){
  const section=$('tanks');if(!section)return null;
  let el=$('tanksRoot');
  if(!el){el=document.createElement('div');el.id='tanksRoot';section.appendChild(el)}
  return el;
}

function gaugeHtml(info){
  const c=esc(info.tank.color||'#5b8def');
  if(info.fill===null)return `<div class="tk-gauge" style="--c:${c}"><div class="na">Sin varillaje</div></div>`;
  return `<div class="tk-gauge" style="--c:${c}" role="img" aria-label="${Math.round(info.fill)} % de la capacidad"><div class="lq" style="height:${info.fill.toFixed(1)}%"></div>${[75,50,25].map(p=>`<div class="mk" style="bottom:${p}%"><i>${p}</i></div>`).join('')}<div class="mk min" style="bottom:${info.minPct}%"></div></div>`;
}

function tankCard(info){
  const [tone,label]=CHIP[info.status];
  const last=info.last;
  const autonomy=info.autonomy===null?'—':info.autonomy<1?'menos de 1 día':info.autonomy>=60?'más de 60 días':`≈ ${info.autonomy.toLocaleString('es-CL',{maximumFractionDigits:1})} días`;
  const diffRow=last&&last.diff!==null?`<div><span>Diferencia ${dm(last.date)}</span><b class="${last.status}">${signed(last.diff)} · ${pctText(last.pct)}</b></div>`:'';
  return `<div class="sx-card tk-tank${S.tank===info.tank.id?' sel':''}" style="--c:${esc(info.tank.color||'#5b8def')}">${gaugeHtml(info)}
    <div style="min-width:0"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><h3 class="tk-name"><i></i>${esc(info.tank.name)}</h3><span class="sx-chip ${tone}">${label}</span></div>
      <p class="tk-big">${liters(info.level)}</p><span class="tk-cap">${info.fill===null?`Capacidad ${liters(info.tank.capacity)}`:`${Math.round(info.fill)} % de ${liters(info.tank.capacity)}`}${info.after?` · incluye carga de ${liters(info.after)}`:''}</span>
      <div class="tk-rows">
        <div><span>Autonomía</span><b class="${info.low?'bad':''}">${autonomy}</b></div>
        <div><span>Último varillaje</span><b>${last?`${dm(last.reading.date)} ${esc(last.reading.time||'')}`:'—'}</b></div>
        <div><span>Última recepción</span><b>${info.lastReception?`${dm(info.lastReception.date)} · ${liters(info.lastReception.liters)}`:'—'}</b></div>
        ${diffRow}
      </div></div></div>`;
}

function chartHtml(info){
  const tol=TankModule.tolerance();
  const rows=info.rows.filter(r=>r.pct!==null).slice(-14);
  if(!rows.length)return `<div class="sx-empty" style="padding:26px 10px">Faltan al menos dos varillajes con litros vendidos para ver diferencias.</div>`;
  const top=Math.max(tol*2,...rows.map(r=>Math.abs(r.pct)))*1.1;
  const y=v=>50-v/top*50; // % desde arriba
  const band=`<div class="band" style="top:${y(tol)}%;bottom:${100-y(-tol)}%"></div><div class="zero"></div>`;
  const cols=rows.map(r=>{
    const h=Math.abs(r.pct)/top*50;
    const pos=r.pct>=0?`bottom:50%;height:${h}%`:`top:50%;height:${h}%`;
    return `<div class="col" title="${dmy(r.date)} · ${signed(r.diff)} · ${pctText(r.pct)}"><div class="b ${r.status==='out'?'out':''}" style="${pos}"></div><span class="lb">${dm(r.date)}</span></div>`;
  }).join('');
  return `<div class="tk-chart">${band}<div class="cols${rows.length>8?' dense':''}" style="grid-template-columns:repeat(${rows.length},1fr)">${cols}</div></div>
    <div class="tk-legend"><span><i style="background:var(--sx-info)"></i>Dentro de tolerancia</span><span><i style="background:var(--sx-bad)"></i>Fuera de ±${String(tol).replace('.',',')} %</span><span><i style="background:color-mix(in srgb,var(--sx-ok) 20%,transparent);border:1px dashed var(--sx-ok)"></i>Banda permitida</span></div>`;
}

function render(){
  const el=root();if(!el||!Calc())return;
  el.className='sx';
  const tanks=TankModule.tanks();
  const record=canRecord();
  const F=Fuel();
  if(!S.view)S.view=F&&(F.has()||!tanks.length)?'informe':'varillaje';
  if(!F)S.view='varillaje';
  if(S.view!=='varillaje'){
    el.innerHTML=`<div class="sx-head"><div><h1>Estanques</h1><p>Informe diario del controlador: cuadratura de cada estanque, agua, cuándo pedir, surtidores y descargas contra la guía.</p></div><div class="sx-acts">${F.uploadButtons()}</div></div>${tabsHtml()}${F.html(S.view)}`;
    renderLayer();return;
  }
  const acts=[record&&tanks.length?`<button type="button" class="btn" data-tk-reception>${svg(ICON.truck)}Registrar recepción</button>`:'',
    record&&tanks.length?`<button type="button" class="btn primary" data-tk-reading>${svg(ICON.ruler)}Registrar varillaje</button>`:'',
    isAdmin()?`<button type="button" class="btn" data-tk-config title="Configurar estanques">${svg(ICON.gear)}${tanks.length?'<span class="sx-hide-m">Configurar</span>':'Configurar estanques'}</button>`:''].join('');
  const head=`<div class="sx-head"><div><h1>Estanques</h1><p>Nivel de cada estanque, cuadratura del varillaje contra lo vendido y recepciones de combustible.</p></div><div class="sx-acts">${acts}</div></div>${tabsHtml()}`;
  if(!tanks.length){
    el.innerHTML=`${head}<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.tank)}</span><b>Todavía no hay estanques configurados</b>${isAdmin()?'Agrega cada estanque con su capacidad y, si la tienes, la tabla de aforo (centímetros → litros) del fabricante.':'Pídele al administrador que configure los estanques para empezar a registrar varillajes.'}${isAdmin()?`<button type="button" class="btn primary" data-tk-config style="margin-top:14px">${svg(ICON.gear)}Configurar estanques</button>`:''}${Fuel()?`<span style="margin-top:12px">¿Tienes el informe diario del controlador? No hace falta configurar nada: <button type="button" class="sx-link" data-tk-view="informe">súbelo en Informe diario</button>.</span>`:''}</div></div>`;
    renderLayer();return;
  }
  const infos=tanks.map(tankInfo);
  const tol=TankModule.tolerance();
  const worst=infos.filter(i=>i.last&&i.last.status==='out').sort((a,b)=>Math.abs(b.last.pct)-Math.abs(a.last.pct))[0];
  if(!S.tank||!infos.some(i=>i.tank.id===S.tank))S.tank=(worst||infos[0]).tank.id;
  const low=infos.filter(i=>i.low);
  const alerts=[
    worst?`<div class="sx-alert"><span class="sx-ico bad">${svg(ICON.alert)}</span><div><b>${esc(worst.tank.name)}: el varillaje del ${dmy(worst.last.date)} no cuadra</b>${worst.last.diff<0?'Faltan':'Sobran'} ${liters(Math.abs(worst.last.diff))} (${pctText(worst.last.pct)} de lo vendido; tolerancia ±${String(tol).replace('.',',')} %). Revisa la venta del surtidor, posibles filtraciones o un error de lectura.</div><button type="button" class="btn" data-tk-select="${esc(worst.tank.id)}">Ver detalle</button></div>`:'',
    low.length?`<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.truck)}</span><div><b>Pedir carga: ${esc(low.map(i=>i.tank.name).join(', '))}</b>${low.map(i=>`${esc(i.tank.name)} está en ${Math.round(i.fill)} % (mínimo ${i.minPct} %)`).join(' · ')}.</div></div>`:''
  ].join('');
  const tableRows=infos.map(info=>{
    const r=info.last;
    if(!r)return `<tr><td><span class="tk-name"><i style="--c:${esc(info.tank.color)}"></i>${esc(info.tank.name)}</span></td><td colspan="8" class="sx-sub">Sin varillajes</td></tr>`;
    const [tone,label]=ROW_STATUS[r.status]||ROW_STATUS.first;
    return `<tr class="${S.tank===info.tank.id?'on':''}" data-tk-select="${esc(info.tank.id)}" style="cursor:pointer"><td><span class="tk-name" style="--c:${esc(info.tank.color)}"><i></i>${esc(info.tank.name)}</span><small>${dmy(r.date)} ${esc(r.reading.time||'')}</small></td>
      <td class="n sx-hide-m">${liters(r.previous)}</td><td class="n sx-hide-m">${r.received?`+${liters(r.received)}`:'—'}</td><td class="n sx-hide-m">${r.sold===null?'—':`−${liters(r.sold)}`}${r.reading._pos?'<small>Comisiones</small>':''}</td>
      <td class="n sx-hide-m">${liters(r.theoretical)}</td><td class="n"><b>${liters(r.liters)}</b></td><td class="n sx-hide-m ${tone==='bad'?'tk-bad':''}">${signed(r.diff)}</td><td class="n ${tone==='bad'?'tk-bad':''}">${pctText(r.pct)}</td><td><span class="sx-chip ${tone}">${label}</span></td></tr>`;
  }).join('');
  const table=`<div class="sx-card"><div class="sx-ph"><div><h3>Cuadratura del último varillaje</h3><p class="sx-sub">Teórico = varillaje anterior + recepciones − litros vendidos · tolerancia ±${String(tol).replace('.',',')} %</p></div></div><div class="sx-tw"><table class="sx-table tk-table"><thead><tr><th>Estanque</th><th class="n sx-hide-m">Anterior</th><th class="n sx-hide-m">Recepción</th><th class="n sx-hide-m">Vendidos</th><th class="n sx-hide-m">Teórico</th><th class="n">Real</th><th class="n sx-hide-m">Dif.</th><th class="n">Dif. %</th><th>Estado</th></tr></thead><tbody>${tableRows}</tbody></table></div></div>`;
  const sel=infos.find(i=>i.tank.id===S.tank);
  const seg=`<div class="sx-seg" role="tablist">${infos.map(i=>`<button type="button" role="tab" aria-selected="${i.tank.id===S.tank}" class="${i.tank.id===S.tank?'on':''}" data-tk-select="${esc(i.tank.id)}">${esc(i.tank.name)}</button>`).join('')}</div>`;
  const chart=`<div class="sx-card"><div class="sx-ph"><div><h3>Diferencias · ${esc(sel.tank.name)}</h3><p class="sx-sub">Últimos 14 varillajes, en % de lo vendido</p></div></div>${infos.length>1?seg:''}${chartHtml(sel)}</div>`;
  const recs=TankModule.getAll().filter(r=>r.kind==='recepcion').sort((a,b)=>`${b.date}T${b.time||''}`.localeCompare(`${a.date}T${a.time||''}`)).slice(0,6);
  const recCard=`<div class="sx-card"><div class="sx-ph"><div><h3>Recepciones recientes</h3><p class="sx-sub">Camiones descargados</p></div></div>${recs.length?`<div class="tk-rec">${recs.map(r=>{const tank=TankModule.findTank(r.tankId);return `<div><span class="sx-ico info">${svg(ICON.truck)}</span><span style="min-width:0"><b>${esc(tank?.name||'Estanque eliminado')} · ${liters(r.liters)}</b><small>${dmy(r.date)} ${esc(r.time||'')}${r.guide?` · Guía ${esc(r.guide)}`:''}${r.createdBy?` · ${esc(r.createdBy)}`:''}</small></span>${isAdmin()?`<button type="button" class="btn tk-del" data-tk-del="${esc(r.id)}" title="Eliminar recepción" aria-label="Eliminar recepción">${svg(ICON.x)}</button>`:'<span></span>'}</div>`}).join('')}</div>`:'<div class="sx-empty" style="padding:22px 10px">Sin recepciones registradas.</div>'}</div>`;
  const history=sel.rows.slice(-6).reverse();
  const histCard=history.length?`<div class="sx-card"><div class="sx-ph"><div><h3>Varillajes · ${esc(sel.tank.name)}</h3><p class="sx-sub">Los últimos registros de este estanque</p></div></div><div class="sx-tw"><table class="sx-table"><thead><tr><th>Fecha</th><th class="n">Altura</th><th class="n">Litros</th><th class="n sx-hide-m">Vendidos</th><th class="n">Dif.</th><th class="sx-hide-m">Registró</th>${isAdmin()?'<th></th>':''}</tr></thead><tbody>${history.map(r=>{const [tone]=ROW_STATUS[r.status]||ROW_STATUS.first;return `<tr><td>${dmy(r.date)} <small style="display:inline">${esc(r.reading.time||'')}</small></td><td class="n">${r.reading.cm!==null&&r.reading.cm!==undefined&&r.reading.cm!==''?`${String(r.reading.cm).replace('.',',')} cm`:'—'}</td><td class="n">${liters(r.liters)}</td><td class="n sx-hide-m">${r.sold===null?'—':liters(r.sold)}${r.reading._pos?' <span class="tk-pos">POS</span>':''}</td><td class="n ${tone==='bad'?'tk-bad':''}">${r.diff===null?'—':`${signed(r.diff)}`}</td><td class="sx-hide-m">${esc(r.reading.createdBy||'—')}</td>${isAdmin()?`<td><button type="button" class="btn tk-del" data-tk-del="${esc(r.reading.id)}" title="Eliminar varillaje" aria-label="Eliminar varillaje">${svg(ICON.x)}</button></td>`:''}</tr>`}).join('')}</tbody></table></div></div>`:'';
  el.innerHTML=`${head}${alerts}<div class="tk-tanks">${infos.map(tankCard).join('')}</div>${table}<div class="tk-row2">${chart}${recCard}</div>${histCard}`;
  renderLayer();
}

/* ---------------------------------------------------------- ventanas */
function lastBefore(tankId,date,time){
  const C=Calc();
  const stamp=`${date}T${time||'23:59'}`;
  const own=withPosSales(TankModule.getAll().filter(r=>r.tankId===tankId&&`${r.date}T${r.time||'00:00'}`<stamp),TankModule.findTank(tankId));
  const rows=C.reconcile(own,tankId,TankModule.tolerance());
  const prev=rows[rows.length-1]||null;
  const prevStamp=prev?`${prev.reading.date}T${prev.reading.time||'00:00'}`:'';
  const received=prev?own.filter(r=>r.kind==='recepcion'&&`${r.date}T${r.time||'00:00'}`>prevStamp).reduce((s,r)=>s+(C.num(r.liters)||0),0):0;
  return {prev,received,prevReading:prev?.reading||null};
}

function readingPreview(){
  const C=Calc(),d=S.draft,tank=TankModule.findTank(d.tankId);
  if(!tank)return {liters:null};
  const hasAforo=Array.isArray(tank.aforo)&&tank.aforo.length>=2;
  const value=hasAforo&&d.mode==='cm'?C.litersFromCm(tank.aforo,d.cm):C.num(d.liters);
  const {prev,received,prevReading}=lastBefore(tank.id,d.date,d.time);
  const auto=prevReading&&tank.product?C.soldFromPos(productLiters(),tank.product,prevReading,{date:d.date,time:d.time||'00:00'}):null;
  const autoOk=!!(auto&&!auto.missing.length&&auto.days.length);
  const useAuto=autoOk&&d.soldMode!=='manual';
  const sold=useAuto?auto.liters:C.num(d.sold);
  const theoretical=prev&&sold!==null?prev.liters+received-sold:null;
  const diff=value!==null&&theoretical!==null?value-theoretical:null;
  const pct=diff!==null&&sold>0?diff/sold*100:null;
  const out=pct!==null&&Math.abs(pct)>TankModule.tolerance();
  return {tank,hasAforo,liters:value,prev,received,sold,theoretical,diff,pct,out,auto,autoOk,useAuto};
}
function convHtml(p){
  if(!p.tank)return '';
  return `<div class="tk-conv"><div><small>${p.hasAforo&&S.draft.mode==='cm'?'Litros según aforo':'Litros'}</small><b>${liters(p.liters)}</b></div><div><small>Teórico</small><b>${liters(p.theoretical)}</b></div><div><small>Diferencia</small><b class="${p.diff===null?'':p.out?'out':'ok'}">${p.diff===null?'—':`${signed(p.diff)}`}</b>${p.pct!==null?`<small>${pctText(p.pct)}</small>`:''}</div></div>
    <p class="sx-sub" style="margin-top:8px">${p.prev?`Varillaje anterior: ${liters(p.prev.liters)} el ${dmy(p.prev.reading.date)} ${esc(p.prev.reading.time||'')}${p.received?` · recepciones después: +${liters(p.received)}`:''}.`:'Es el primer varillaje de este estanque: queda como punto de partida.'}</p>`;
}

function soldFieldHtml(p){
  const d=S.draft;
  if(p.useAuto){
    const days=p.auto.days;
    const range=days.length===1?dm(days[0]):`${dm(days[0])} al ${dm(days[days.length-1])}`;
    return `<div class="sx-f">Litros vendidos<div class="tk-auto"><b>${liters(p.auto.liters)}</b><span>Automático</span></div><small>Comisiones ${range} · ${esc(p.tank.product)} · <button type="button" class="tk-link" data-tk-manual>anotar a mano</button></small></div>`;
  }
  let help='Desde el varillaje anterior (totalizadores)';
  if(p.tank?.product&&p.auto?.missing?.length)help=`Falta el informe de Comisiones del ${p.auto.missing.map(dm).join(', ')}: anótalo o déjalo vacío y se completa al importarlo`;
  else if(p.autoOk&&d.soldMode==='manual')help=`Según Comisiones: ${liters(p.auto.liters)} · <button type="button" class="tk-link" data-tk-auto>usar automático</button>`;
  return `<label class="sx-f">Litros vendidos<input id="tkSold" inputmode="decimal" value="${esc(d.sold)}" placeholder="Ej.: 2.450"><small>${help}</small></label>`;
}

function layerHtml(){
  const C=Calc();
  if(S.layer==='reading'){
    const d=S.draft,p=readingPreview();
    const tanks=TankModule.tanks();
    return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Registrar varillaje"><h3>Registrar varillaje</h3><p>Mide con la regla y anota la altura; los litros se calculan con la tabla de aforo del estanque.</p>
      <div class="sx-f">Estanque<div class="tk-pick">${tanks.map(t=>`<button type="button" class="${t.id===d.tankId?'on':''}" data-tk-pick="${esc(t.id)}">${esc(t.name)}</button>`).join('')}</div></div>
      <div class="sx-grid2"><label class="sx-f">Fecha<input type="date" id="tkDate" max="${today()}" value="${esc(d.date)}"></label><label class="sx-f">Hora<input type="time" id="tkTime" value="${esc(d.time)}"></label></div>
      ${p.hasAforo?`<div class="sx-seg" style="margin-top:12px"><button type="button" class="${d.mode==='cm'?'on':''}" data-tk-mode="cm">Altura en cm</button><button type="button" class="${d.mode==='l'?'on':''}" data-tk-mode="l">Litros directo</button></div>`:''}
      <div class="sx-grid2">${p.hasAforo&&d.mode==='cm'?`<label class="sx-f">Altura (cm)<input id="tkCm" inputmode="decimal" value="${esc(d.cm)}" placeholder="Ej.: 148,5"></label>`:`<label class="sx-f">Litros en el estanque<input id="tkLiters" inputmode="decimal" value="${esc(d.liters)}" placeholder="Ej.: 12.450">${p.hasAforo?'':'<small>Sin tabla de aforo: anota los litros</small>'}</label>`}
        <div id="tkSoldBox">${soldFieldHtml(p)}</div></div>
      <div id="tkConv">${convHtml(p)}</div>
      <label class="sx-f">Nota (opcional)<input id="tkNote" maxlength="200" value="${esc(d.note)}" placeholder="Ej.: agua en el fondo, regla nueva…"></label>
      <div class="sx-err" id="tkErr">${esc(S.error)}</div>
      <div class="sx-mod-acts"><button type="button" class="btn" data-tk-close>Cancelar</button><button type="button" class="btn primary" data-tk-save-reading>Guardar varillaje</button></div></div>`;
  }
  if(S.layer==='reception'){
    const d=S.draft;
    return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Registrar recepción"><h3>Registrar recepción</h3><p>Descarga de camión según la guía de despacho. Se suma al teórico del próximo varillaje.</p>
      <div class="sx-f">Estanque<div class="tk-pick">${TankModule.tanks().map(t=>`<button type="button" class="${t.id===d.tankId?'on':''}" data-tk-pick="${esc(t.id)}">${esc(t.name)}</button>`).join('')}</div></div>
      <div class="sx-grid2"><label class="sx-f">Fecha<input type="date" id="tkDate" max="${today()}" value="${esc(d.date)}"></label><label class="sx-f">Hora<input type="time" id="tkTime" value="${esc(d.time)}"></label></div>
      <div class="sx-grid2"><label class="sx-f">Litros recibidos<input id="tkLiters" inputmode="decimal" value="${esc(d.liters)}" placeholder="Ej.: 15.000"></label><label class="sx-f">N° de guía<input id="tkGuide" maxlength="30" value="${esc(d.guide)}"></label></div>
      <label class="sx-f">Nota (opcional)<input id="tkNote" maxlength="200" value="${esc(d.note)}"></label>
      <div class="sx-err" id="tkErr">${esc(S.error)}</div>
      <div class="sx-mod-acts"><button type="button" class="btn" data-tk-close>Cancelar</button><button type="button" class="btn primary" data-tk-save-reception>Guardar recepción</button></div></div>`;
  }
  if(S.layer==='config'){
    const names=Calc().productNames(productLiters());
    const rows=S.cfg.map((t,i)=>`<div class="tk-cfg-row"><div class="sx-grid3" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr) minmax(0,.7fr)"><label class="sx-f">Nombre<input data-cfg="${i}" data-k="name" maxlength="40" value="${esc(t.name)}" placeholder="Ej.: Gasolina 93"></label><label class="sx-f">Capacidad (L)<input data-cfg="${i}" data-k="capacity" inputmode="numeric" value="${esc(t.capacity)}"></label><label class="sx-f">Mínimo %<input data-cfg="${i}" data-k="minPct" inputmode="numeric" value="${esc(t.minPct)}"></label></div>
      <label class="sx-f">Producto en el informe de Comisiones<select data-cfg="${i}" data-k="product"><option value="">Sin conectar (los litros vendidos se anotan a mano)</option>${[...new Set([...names,t.product].filter(Boolean))].map(n=>`<option${n===t.product?' selected':''}>${esc(n)}</option>`).join('')}</select>${names.length?'':'<small>Importa un informe del POS en Comisiones para poder elegirlo.</small>'}</label>
      <label class="sx-f">Tabla de aforo <small style="display:inline">(una fila por línea: cm;litros — puedes pegarla desde Excel)</small><textarea data-cfg="${i}" data-k="aforo" placeholder="0;0&#10;10;180&#10;20;520">${esc(t.aforo)}</textarea></label>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:10px"><span class="tk-swatches">${COLORS.map(c=>`<button type="button" class="${c===t.color?'on':''}" style="--c:${c}" data-cfg-color="${i}" data-color="${c}" aria-label="Color ${c}"></button>`).join('')}</span><button type="button" class="btn rq-no" data-cfg-del="${i}">Quitar</button></div></div>`).join('');
    return `<div class="sx-mod wide" role="dialog" aria-modal="true" aria-label="Configurar estanques"><h3>Configurar estanques</h3><p>La tabla de aforo viene del fabricante o de la calibración del estanque. Sin tabla, el varillaje se anota directo en litros.</p>
      <div class="tk-cfg">${rows||'<div class="sx-empty" style="padding:18px">Sin estanques. Agrega el primero.</div>'}</div>
      <button type="button" class="btn" data-cfg-add style="margin-top:12px">${svg(ICON.plus)}Agregar estanque</button>
      <label class="sx-f" style="max-width:260px">Tolerancia de la cuadratura (% de lo vendido)<input id="tkTol" inputmode="decimal" value="${esc(String(S.cfgTol).replace('.',','))}"></label>
      <div class="sx-err" id="tkErr">${esc(S.error)}</div>
      <div class="sx-mod-acts"><button type="button" class="btn" data-tk-close>Cancelar</button><button type="button" class="btn primary" data-tk-save-config>Guardar</button></div></div>`;
  }
  return '';
}

function renderLayer(){
  let ov=document.querySelector('.tk-ov');
  if(!S.layer){ov?.remove();return}
  if(!ov){ov=document.createElement('div');ov.className='sx-ov tk-ov';document.body.appendChild(ov)}
  ov.innerHTML=layerHtml();
}
function closeLayer(){S.layer=null;S.draft=null;S.cfg=null;S.error='';S.busy=false;renderLayer()}
function showError(text){S.error=text;const el=$('tkErr');if(el)el.textContent=text;else renderLayer()}

function openReading(tankId){
  if(!canRecord()||!TankModule.tanks().length)return;
  const tank=TankModule.findTank(tankId||S.tank)||TankModule.tanks()[0];
  S.draft={tankId:tank.id,date:today(),time:nowTime(),mode:Array.isArray(tank.aforo)&&tank.aforo.length>=2?'cm':'l',cm:'',liters:'',sold:'',soldMode:'auto',note:''};
  S.layer='reading';S.error='';renderLayer();
  setTimeout(()=>($('tkCm')||$('tkLiters'))?.focus(),30);
}
function openReception(tankId){
  if(!canRecord()||!TankModule.tanks().length)return;
  const tank=TankModule.findTank(tankId||S.tank)||TankModule.tanks()[0];
  S.draft={tankId:tank.id,date:today(),time:nowTime(),liters:'',guide:'',note:''};
  S.layer='reception';S.error='';renderLayer();
}
function openConfig(){
  if(!isAdmin())return;
  const C=Calc();
  const names=C.productNames(productLiters());
  S.cfg=TankModule.tanks().map(t=>({id:t.id,name:t.name||'',capacity:t.capacity?String(t.capacity):'',minPct:String(t.minPct??20),color:t.color||COLORS[0],aforo:C.aforoText(t.aforo||[]),product:t.product??C.guessProduct(t.name,names)}));
  if(!S.cfg.length)S.cfg.push(blankTank(0));
  S.cfgTol=TankModule.tolerance();
  S.layer='config';S.error='';renderLayer();
}
const blankTank=i=>({id:newId(),name:'',capacity:'',minPct:'20',color:COLORS[i%COLORS.length],aforo:'',product:''});

// Lee lo escrito en la ventana abierta antes de volver a dibujarla.
function readDraft(){
  const d=S.draft;if(!d)return;
  const map={tkDate:'date',tkTime:'time',tkCm:'cm',tkLiters:'liters',tkSold:'sold',tkNote:'note',tkGuide:'guide'};
  Object.entries(map).forEach(([id,key])=>{const el=$(id);if(el)d[key]=el.value});
}

function checkSaved(id){
  if(role()!=='CHIEF')return;
  setTimeout(()=>{
    if(TankModule.findById(id)||navigator.onLine===false)return;
    alert('El registro no quedó guardado en el servidor. Pídele al administrador que habilite «Estanques» en la base de datos (migración pendiente).');
  },9000);
}

function saveReading(){
  if(!canRecord())return;
  readDraft();
  const C=Calc(),d=S.draft,p=readingPreview();
  if(!p.tank)return showError('Elige el estanque.');
  if(!d.date||d.date>today())return showError('Revisa la fecha: no puede ser futura.');
  if(p.hasAforo&&d.mode==='cm'){
    const cm=C.num(d.cm);
    if(cm===null||cm<0)return showError('Escribe la altura en centímetros.');
    const maxCm=p.tank.aforo[p.tank.aforo.length-1][0];
    if(cm>maxCm)return showError(`La altura supera la tabla de aforo (máximo ${String(maxCm).replace('.',',')} cm).`);
  }
  if(p.liters===null||p.liters<0)return showError('Escribe los litros del estanque.');
  if(Number(p.tank.capacity)>0&&p.liters>Number(p.tank.capacity)*1.02)return showError(`Los litros superan la capacidad del estanque (${liters(p.tank.capacity)}).`);
  const sold=p.useAuto?null:C.num(d.sold);
  if(!p.useAuto&&d.sold.trim()&&(sold===null||sold<0))return showError('Los litros vendidos deben ser un número.');
  if(TankModule.getAll().some(r=>r.kind==='varillaje'&&r.tankId===p.tank.id&&r.date===d.date&&r.time===d.time))return showError('Ya hay un varillaje de este estanque a esa hora.');
  if(p.out&&!confirm(`La diferencia es ${signed(p.diff)} (${pctText(p.pct)}), fuera de la tolerancia. ¿Guardar igual?`))return;
  const reading={id:newId(),kind:'varillaje',tankId:p.tank.id,date:d.date,time:d.time||'00:00',cm:p.hasAforo&&d.mode==='cm'?C.num(d.cm):null,liters:Math.round(p.liters),soldLiters:sold,...(p.useAuto||(sold===null&&p.tank.product)?{soldSource:'pos'}:{}),note:d.note.trim(),createdBy:who(),createdAt:new Date().toISOString(),area:'ISLA'};
  window.snapshot?.();
  TankModule.add(reading,{save:false});
  window.log?.(`Varillaje ${p.tank.name}: ${liters(reading.liters)}${p.diff!==null?` · dif. ${signed(p.diff)} (${pctText(p.pct)})`:''}`);
  window.save?.();
  S.tank=p.tank.id;
  closeLayer();render();
  notify(p.diff===null?'Varillaje guardado':p.out?'Varillaje guardado · fuera de tolerancia':'Varillaje guardado · cuadra');
  checkSaved(reading.id);
}

function saveReception(){
  if(!canRecord())return;
  readDraft();
  const C=Calc(),d=S.draft,tank=TankModule.findTank(d.tankId);
  if(!tank)return showError('Elige el estanque.');
  if(!d.date||d.date>today())return showError('Revisa la fecha: no puede ser futura.');
  const value=C.num(d.liters);
  if(value===null||value<=0)return showError('Escribe los litros recibidos.');
  if(Number(tank.capacity)>0&&value>Number(tank.capacity))return showError(`Los litros superan la capacidad del estanque (${liters(tank.capacity)}).`);
  const reading={id:newId(),kind:'recepcion',tankId:tank.id,date:d.date,time:d.time||'00:00',guide:d.guide.trim(),liters:Math.round(value),note:d.note.trim(),createdBy:who(),createdAt:new Date().toISOString(),area:'ISLA'};
  window.snapshot?.();
  TankModule.add(reading,{save:false});
  window.log?.(`Recepción ${tank.name}: ${liters(reading.liters)}${reading.guide?` · guía ${reading.guide}`:''}`);
  window.save?.();
  closeLayer();render();
  notify('Recepción guardada');
  checkSaved(reading.id);
}

function readConfig(){
  document.querySelectorAll('.tk-ov [data-cfg]').forEach(el=>{const row=S.cfg[Number(el.dataset.cfg)];if(row)row[el.dataset.k]=el.value});
  const tol=$('tkTol');if(tol)S.cfgTol=tol.value;
}
function saveConfig(){
  if(!isAdmin())return;
  readConfig();
  const C=Calc(),tanks=[];
  for(const [i,row] of S.cfg.entries()){
    const name=row.name.trim();
    if(!name)return showError(`Falta el nombre del estanque ${i+1}.`);
    const capacity=C.num(row.capacity);
    if(!capacity||capacity<=0)return showError(`Revisa la capacidad de «${name}».`);
    const minPct=C.num(row.minPct);
    if(minPct===null||minPct<0||minPct>90)return showError(`El mínimo de «${name}» debe estar entre 0 y 90 %.`);
    const aforo=C.parseAforo(row.aforo);
    if(row.aforo.trim()&&aforo.length<2)return showError(`La tabla de aforo de «${name}» necesita al menos dos filas «cm;litros».`);
    if(aforo.some((r,k)=>k>0&&r[1]<aforo[k-1][1]))return showError(`En la tabla de «${name}» los litros deben subir con la altura.`);
    tanks.push({id:row.id,name,capacity,minPct,color:row.color,aforo,product:row.product||''});
  }
  if(new Set(tanks.map(t=>t.name.toLowerCase())).size!==tanks.length)return showError('Hay dos estanques con el mismo nombre.');
  const tol=C.num(S.cfgTol);
  if(tol===null||tol<=0||tol>10)return showError('La tolerancia debe estar entre 0,01 y 10 %.');
  const orphan=TankModule.tanks().filter(t=>!tanks.some(n=>n.id===t.id)&&TankModule.getAll().some(r=>r.tankId===t.id));
  if(orphan.length&&!confirm(`Vas a quitar ${orphan.map(t=>`«${t.name}»`).join(', ')}, que tiene registros. Sus varillajes quedan guardados pero dejan de mostrarse. ¿Continuar?`))return;
  window.snapshot?.();
  const s=state();
  if(s&&s.settings)s.settings.fuelTankTolerance=tol;
  TankModule.saveTanks(tanks,{save:false});
  if(s?.settings)s.settings.fuelTankTolerance=tol;
  window.log?.(`Estanques configurados: ${tanks.map(t=>t.name).join(', ')||'ninguno'}`);
  window.save?.();
  closeLayer();render();
  notify('Estanques guardados');
}

function removeReading(id){
  if(!isAdmin())return;
  const r=TankModule.findById(id);if(!r)return;
  const tank=TankModule.findTank(r.tankId);
  if(!confirm(`¿Eliminar ${r.kind==='recepcion'?'la recepción':'el varillaje'} de ${tank?.name||'este estanque'} del ${dmy(r.date)} (${liters(r.liters)})?`))return;
  window.snapshot?.();
  TankModule.remove(id,{save:false});
  window.log?.(`${r.kind==='recepcion'?'Recepción':'Varillaje'} eliminado: ${tank?.name||r.tankId} · ${dmy(r.date)} · ${liters(r.liters)}`);
  window.save?.();
  render();
  notify('Registro eliminado');
}

function open(tankId){
  if(typeof window.showView==='function')window.showView('tanks');
  if(tankId)S.tank=tankId;
  render();
}

/* ------------------------------------------------------------ eventos */
function onClick(event){
  const row=event.target.closest('tr[data-tk-select]');
  const t=event.target.closest('button');
  if(!t){
    if(row){S.tank=row.dataset.tkSelect;render();return}
    if(event.target.classList?.contains('tk-ov'))closeLayer();
    return;
  }
  if(t.dataset.tkView){S.view=t.dataset.tkView;render();return}
  if(t.hasAttribute('data-tk-reading'))return openReading();
  if(t.hasAttribute('data-tk-reception'))return openReception();
  if(t.hasAttribute('data-tk-config'))return openConfig();
  if(t.dataset.tkSelect){S.tank=t.dataset.tkSelect;render();if(!t.closest('.sx-seg'))document.querySelector('#tanks .tk-row2')?.scrollIntoView({behavior:'smooth',block:'start'});return}
  if(t.dataset.tkDel)return removeReading(t.dataset.tkDel);
  if(t.hasAttribute('data-tk-close'))return closeLayer();
  if(t.dataset.tkPick){readDraft();S.draft.tankId=t.dataset.tkPick;if(S.layer==='reading'){S.draft.soldMode='auto';S.draft.sold=''}const tank=TankModule.findTank(t.dataset.tkPick);if(S.layer==='reading'&&!(Array.isArray(tank?.aforo)&&tank.aforo.length>=2))S.draft.mode='l';else if(S.layer==='reading'&&S.draft.mode==='l'&&!S.draft.liters)S.draft.mode='cm';S.error='';renderLayer();return}
  if(t.hasAttribute('data-tk-manual')){readDraft();const p=readingPreview();S.draft.soldMode='manual';if(!S.draft.sold&&p.auto)S.draft.sold=String(p.auto.liters);renderLayer();$('tkSold')?.focus();return}
  if(t.hasAttribute('data-tk-auto')){readDraft();S.draft.soldMode='auto';renderLayer();return}
  if(t.dataset.tkMode){readDraft();S.draft.mode=t.dataset.tkMode;renderLayer();($('tkCm')||$('tkLiters'))?.focus();return}
  if(t.hasAttribute('data-tk-save-reading'))return saveReading();
  if(t.hasAttribute('data-tk-save-reception'))return saveReception();
  if(t.hasAttribute('data-cfg-add')){readConfig();S.cfg.push(blankTank(S.cfg.length));renderLayer();return}
  if(t.dataset.cfgDel!==undefined){readConfig();S.cfg.splice(Number(t.dataset.cfgDel),1);renderLayer();return}
  if(t.dataset.cfgColor!==undefined){readConfig();S.cfg[Number(t.dataset.cfgColor)].color=t.dataset.color;renderLayer();return}
  if(t.hasAttribute('data-tk-save-config'))return saveConfig();
}
function onInput(event){
  if(S.layer!=='reading'||!/^tk(Cm|Liters|Sold|Date|Time)$/.test(event.target.id))return;
  readDraft();
  const p=readingPreview();
  const box=$('tkConv');if(box)box.innerHTML=convHtml(p);
  if(/^tk(Date|Time)$/.test(event.target.id)){const sb=$('tkSoldBox');if(sb)sb.innerHTML=soldFieldHtml(p)}
}

function init(){
  const section=$('tanks');
  if(!section||section.dataset.tkReady)return;
  section.dataset.tkReady='1';
  root();
  document.addEventListener('click',event=>{if(event.target.closest('#tanks,.tk-ov'))onClick(event)});
  document.addEventListener('input',event=>{if(event.target.closest('.tk-ov'))onInput(event)});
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
  if(typeof previous==='function'&&!previous.__tk){
    const wrapped=function(){
      const result=previous.apply(this,arguments);
      try{if(section.classList.contains('active')&&!S.layer)render()}catch(error){console.warn('[Estanques]',error)}
      return result;
    };
    wrapped.__tk=true;
    window.renderAll=wrapped;
  }
}

// Estanques que no cuadran o con nivel bajo, en la Bandeja ADMIN.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({jsArg})=>{
  if(!isAdmin()||!Calc())return [];
  const tol=TankModule.tolerance(),rows=[];
  TankModule.tanks().map(tankInfo).forEach(info=>{
    const last=info.last;
    if(last&&last.status==='out'&&last.date>=addDays(today(),-3)){
      const big=Math.abs(last.pct)>tol*2;
      rows.push({cat:'inventory',rank:big?1:2,tone:big?'red':'orange',icon:'alert',
        title:`Varillaje no cuadra · ${info.tank.name}`,
        detail:`${dmy(last.date)} · diferencia ${signed(last.diff)} (${pctText(last.pct)}; tolerancia ±${String(tol).replace('.',',')} %)`,
        tag:pctText(last.pct),actions:[{label:'Ver estanque',js:`TanksUI.open(${jsArg(info.tank.id)})`,primary:true}]});
    }
    if(info.low)rows.push({cat:'inventory',rank:2,tone:'yellow',icon:'clock',
      title:`Pedir carga · ${info.tank.name}`,
      detail:`${liters(info.level)} (${Math.round(info.fill)} % de la capacidad; mínimo ${info.minPct} %)${info.autonomy!==null?` · autonomía ≈ ${info.autonomy.toLocaleString('es-CL',{maximumFractionDigits:1})} días`:''}`,
      tag:`${Math.round(info.fill)} %`,actions:[{label:'Ver estanque',js:`TanksUI.open(${jsArg(info.tank.id)})`,primary:true}]});
  });
  return rows;
});
function addDays(iso,days){const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+days);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}

// Cuadratura de un estanque con los litros del informe (para el informe mensual).
const reconcileRows=tank=>Calc().reconcile(withPosSales(TankModule.getAll().filter(r=>r.tankId===tank.id),tank),tank.id,TankModule.tolerance());
window.TanksUI={init,render,open,reading:openReading,reception:openReception,reconcileRows,tolerance:()=>TankModule.tolerance(),state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
