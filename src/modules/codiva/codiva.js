(function(){
'use strict';

/* Codiva (solo administrador): los numerales finales de cada manguera, listos para copiar y pegar en la
   planilla Codiva, hoja NUMERALES. Salen de los informes del controlador que se suben en Estanques
   (state.tankReadings, kind 'informe'); no guarda nada propio. Cálculo en codiva-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const X=()=>window.CodivaCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const readings=()=>{const s=state();return Array.isArray(s?.tankReadings)?s.tankReadings:[]};
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const fmt=v=>v===null||v===undefined?'—':Number(v).toLocaleString('es-CL');
const liters=v=>v===null||v===undefined?'—':`${Number(v).toLocaleString('es-CL',{minimumFractionDigits:0,maximumFractionDigits:2})} L`;
const dm=iso=>iso?`${String(iso).slice(8,10)}-${String(iso).slice(5,7)}`:'—';
const hm=stamp=>stamp?String(stamp).slice(11,16):'';
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const WEEK=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const monthName=ym=>{const [y,m]=ym.split('-').map(Number);return `${MONTHS[m-1]} ${y}`};
const weekday=iso=>WEEK[new Date(`${iso}T12:00:00`).getDay()];
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  up:'<path d="M12 20V9M7 14l5-5 5 5"/><path d="M5 4h14"/>',
  ok:'<path d="m5 12 5 5 9-10"/>',
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
  sheet:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 4v16M15 4v16"/>'
};

const TABS=[['num','Numerales'],['tk','Estanques (TK)'],['desp','Despachos']];
const SEP_KEY='codiva.decimal';
const S={ym:null,day:null,copied:'',tab:'num',sep:(()=>{try{return localStorage.getItem(SEP_KEY)===','?',':'.'}catch(_e){return '.'}})()};
const liters3=v=>v===null||v===undefined?'—':`${Number(v).toLocaleString('es-CL',{minimumFractionDigits:0,maximumFractionDigits:3})} L`;
const FR=()=>window.FuelReportCalc;
// Guías de despacho: día de la descarga que les calzó en Estanques y estanque de cada producto.
function guideContext(list,tm){
  const tankOf=product=>tm.tanks.find(t=>t.product===X().productKey(product))?.n||null;
  let dates=new Map();
  try{(FR()?.discharges?.(list,list.filter(r=>r&&r.kind==='guia'))?.list||[]).forEach(d=>{if(d.guide&&!dates.has(String(d.guide.number)))dates.set(String(d.guide.number),d.date)})}catch(_e){}
  return {tankOf,dischargeDate:number=>dates.get(String(number))||null,tanks:Math.max(4,...tm.tanks.map(t=>t.n))};
}

function root(){
  const section=$('codiva');if(!section)return null;
  let el=$('codivaRoot');
  if(!el){el=document.createElement('div');el.id='codivaRoot';section.appendChild(el)}
  return el;
}
// Mes y día por defecto: el último día con numerales.
function pick(m){
  if(S.day&&m.days[S.day-1])return;
  const finals=m.days.filter(d=>d.source==='final');
  S.day=(finals[finals.length-1]||m.days.filter(d=>d.source).slice(-1)[0]||m.days[0]).day;
}
function sourceText(d){
  if(!d.source)return 'No hay informe de este día ni del día siguiente. Súbelo en Estanques › Informe diario o aquí con «Subir informe».';
  const r=d.report;
  const per=`período ${esc(r.period)} (${dm(r.from)} ${hm(r.from)} → ${dm(r.to)} ${hm(r.to)})`;
  if(d.source==='final')return `Numeral final del informe del controlador, ${per}.${d.count>1?` Ese día hay ${d.count} períodos: el numeral es el del que termina más tarde y lo vendido suma los ${d.count}.`:''}`;
  return `Falta el informe de este día: sale del numeral <b>inicial</b> del informe del ${dm(r.date)}, ${per}, que es el final de este día.`;
}
function checkHtml(d){
  if(d.source!=='final')return '';
  if(!d.check)return '<span class="sx-chip">Sin informe del día anterior para comparar</span>';
  if(!d.mismatch.length)return `<span class="sx-chip ok">El inicial calza con el final del día anterior en las ${d.check.filter(v=>v!==null).length} mangueras</span>`;
  return `<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.alert)}</span><div><b>${d.mismatch.length===1?'Una manguera no calza':`${d.mismatch.length} mangueras no calzan`} con el final del día anterior</b><br>${d.mismatch.map(x=>`${esc(x.code)} (${esc(x.label)}, surtidor ${x.pump}): ${x.diff>0?'+':''}${fmt(x.diff)} L`).join(' · ')}. Puede faltar un informe entremedio: revisa en Estanques antes de pegar.</div></div>`;
}
function daysHtml(m){
  return `<div class="cv-days" role="tablist" aria-label="Día">${m.days.map(d=>{
    const cls=[d.source==='final'?'has':d.source==='inicial'?'ini':'none',S.day===d.day?'on':'',d.mismatch?.length?'bad':''].filter(Boolean).join(' ');
    const title=d.source==='final'?'Con informe':d.source==='inicial'?'Del inicial del informe siguiente':'Sin informe';
    return `<button type="button" role="tab" class="${cls}" data-cv-day="${d.day}" aria-selected="${S.day===d.day}" title="${title}"><b>${d.day}</b><small>${esc(weekday(d.date).slice(0,2))}</small></button>`;
  }).join('')}</div>`;
}

function render(){
  const el=root();if(!el)return;
  if(!X()){el.innerHTML='<div class="sx cv"><div class="sx-empty">No se pudo cargar Codiva.</div></div>';return}
  const list=readings();
  const months=X().months(list);
  const canUpload=!!window.FuelReportsUI?.pick;
  const upload=canUpload?`<button type="button" class="btn" data-cv-upload>${svg(ICON.up)}Subir informe</button>`:'';
  const intro='Lo que va en la planilla Codiva, listo para copiar y pegar: numerales (hoja NUMERALES), inventario físico y descargas (hojas TK) y guías (hoja DESPACHOS). Sale de los informes del controlador y de las guías que se suben en Estanques.';
  if(!months.length){
    el.innerHTML=`<div class="sx cv"><div class="sx-head"><div><h1>Codiva</h1><p>${intro}</p></div></div>
      <div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.sheet)}</span><b>Todavía no hay informes del controlador</b>Sube el PDF del informe del período (el mismo de Estanques › Informe diario) y aquí aparecen los numerales de ese día para copiar.${canUpload?`<div style="margin-top:14px"><button type="button" class="btn primary" data-cv-upload>${svg(ICON.up)}Subir informe del controlador</button></div>`:''}</div></div></div>`;
    return;
  }
  if(!S.ym||!months.includes(S.ym)){S.ym=months[0];S.day=null}
  const m=X().month(list,S.ym);
  pick(m);
  const d=m.days[S.day-1];
  const prev=S.day>1?m.days[S.day-2]:null;
  const run=X().runEnding(m,S.day);
  const monthSel=`<select class="cv-month" data-cv-month aria-label="Mes">${months.map(ym=>`<option value="${ym}"${ym===S.ym?' selected':''}>${esc(monthName(ym)[0].toUpperCase()+monthName(ym).slice(1))}</option>`).join('')}</select>`;
  const head=`<div class="sx-head"><div><h1>Codiva</h1><p>${intro}</p></div><div class="sx-acts">${monthSel}${upload}</div></div>`
    +`<div class="cv-tabs"><div class="sx-seg" role="tablist">${TABS.map(([k,t])=>`<button type="button" role="tab" class="${S.tab===k?'on':''}" data-cv-tab="${k}" aria-selected="${S.tab===k}">${t}</button>`).join('')}</div>`
    +(S.tab==='num'?'':`<div class="cv-sep"><span>Decimales con</span><div class="sx-seg">${[['.','punto'],[',','coma']].map(([v,t])=>`<button type="button" class="${S.sep===v?'on':''}" data-cv-sep="${v}">${t}</button>`).join('')}</div></div>`)+'</div>';
  const copied=key=>S.copied===key?` <span class="cv-ok">${svg(ICON.ok)}Copiado</span>`:'';
  if(S.tab==='tk'){el.innerHTML=`<div class="sx cv">${head}${daysHtml(m)}${tkHtml(list,m,copied)}</div>`;return}
  if(S.tab==='desp'){el.innerHTML=`<div class="sx cv">${head}${despHtml(list,copied)}</div>`;return}
  const extra=[
    run&&run.to-run.from>0?`<button type="button" class="btn" data-cv-copy="run">${svg(ICON.copy)}Copiar días ${run.from} al ${run.to}<small>pegar en ${m.days[run.from-1].cell}</small></button>${copied('run')}`:'',
    S.day===1&&m.begin?`<button type="button" class="btn" data-cv-copy="begin">${svg(ICON.copy)}Inicio de mes<small>pegar en C13</small></button>${copied('begin')}`:''
  ].filter(Boolean).join('');
  const main=`<div class="sx-card cv-main">
    <div class="cv-cell"><small>Hoja NUMERALES</small><b>${esc(d.cell)}</b><span>columna DÍA ${d.day}</span></div>
    <div class="cv-what"><h2>Día ${d.day} <span>· ${esc(weekday(d.date))} ${dm(d.date)}</span></h2>
      <p>${sourceText(d)}</p>${checkHtml(d)}
      <ol class="cv-steps"><li>Aprieta <b>Copiar numerales</b>.</li><li>En la planilla, haz clic en la celda <b>${esc(d.cell)}</b> de la hoja NUMERALES.</li><li>Pega con <b>Ctrl+V</b>: se llenan las ${m.hoses.length} mangueras hacia abajo.</li></ol></div>
    <div class="cv-go"><button type="button" class="btn primary cv-big" data-cv-copy="day" ${d.source?'':'disabled'}>${svg(ICON.copy)}Copiar numerales</button>${copied('day')}${extra?`<div class="cv-extra">${extra}</div>`:''}</div>
  </div>`;
  const rows=m.hoses.map((h,i)=>{
    const v=d.values[i],p=prev?prev.values[i]:null;
    const bad=d.mismatch?.some(x=>x.code===h.code);
    const sold=d.sold?d.sold[i]:(v!==null&&p!==null?v-p:null);
    return `<tr class="${bad?'cv-bad':''}"><td><b>${esc(h.code)}</b></td><td>${esc(h.label)}</td><td class="sx-muted">${h.pump} · ${h.hose}</td><td class="n sx-muted">${fmt(p)}</td><td class="n"><b>${fmt(v)}</b></td><td class="n">${liters(sold)}</td></tr>`;
  }).join('');
  const table=`<div class="sx-card cv-tablecard"><div class="sx-tw"><table class="sx-table cv-table cv-num"><thead><tr><th>Código</th><th>Producto</th><th>Surtidor · manguera</th><th class="n">Día ${prev?prev.day:'anterior'}</th><th class="n">Día ${d.day} (se pega)</th><th class="n">Vendido</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="cv-foot">Sin decimales, como en la planilla (692.498,620 queda 692498). Mismo orden que las filas 13 a ${12+m.hoses.length} de la hoja NUMERALES.</p></div>`;
  el.innerHTML=`<div class="sx cv">${head}${daysHtml(m)}${main}${table}</div>`;
}

/* ------------------------------------------------------ hojas TK */
function tkHtml(list,m,copied){
  const tm=X().tankMonth(list,S.ym);
  const d=tm.days[S.day-1];
  const run=X().tankRun(tm,S.day);
  const num=v=>X().decimal(v,S.sep);
  if(!tm.tanks.length)return '<div class="sx-card"><div class="sx-empty">Los informes de este mes no traen estanques.</div></div>';
  const src=!d.source?'No hay informe de este día ni del día siguiente.':d.source==='final'
    ?`Stock final de cada estanque en el informe del controlador, período ${esc(d.report.period)} (${dm(d.report.from)} ${hm(d.report.from)} → ${dm(d.report.to)} ${hm(d.report.to)}).`
    :`Falta el informe de este día: sale del stock <b>inicial</b> del informe del ${dm(d.report.date)}, que es el final de este día. La descarga de ese día no se puede saber sin su informe.`;
  const rows=tm.tanks.map((t,i)=>{
    const x=d.tanks[i];
    const water=x.waterL||x.waterMm?`${liters3(x.waterL)}${x.waterMm?` · ${fmt(x.waterMm)} mm`:''}`:'—';
    return `<tr><td><b>TK ${t.n}</b></td><td>${esc(t.label)}</td>
      <td class="n"><span class="cv-celltag">K${d.row}</span> <b>${liters3(x.stock)}</b></td>
      <td><button type="button" class="btn cv-mini" data-cv-copy="tk:${t.n}" ${x.stock===null?'disabled':''} title="Copia ${esc(num(x.stock))}">${svg(ICON.copy)}Copiar</button>${copied('tk:'+t.n)}</td>
      <td class="n">${x.disch?`<span class="cv-celltag">R${d.row}</span> <b>${liters3(x.disch)}</b>`:'<span class="sx-muted">sin descarga</span>'}</td>
      <td>${x.disch?`<button type="button" class="btn cv-mini" data-cv-copy="tkr:${t.n}" title="Copia ${esc(num(x.disch))}">${svg(ICON.copy)}Copiar</button>${copied('tkr:'+t.n)}`:''}</td>
      <td class="n sx-muted">${water==='—'?'':`Agua: ${water}`}</td>
      <td>${run&&run.to>run.from?`<button type="button" class="btn cv-mini ghost" data-cv-copy="tkrun:${t.n}">Días ${run.from}–${run.to}<small>K${10+run.from}</small></button>${copied('tkrun:'+t.n)}`:''}${S.day===1&&tm.begin?` <button type="button" class="btn cv-mini ghost" data-cv-copy="tkbegin:${t.n}">Inv. inicial<small>D11</small></button>${copied('tkbegin:'+t.n)}`:''}</td></tr>`;
  }).join('');
  return `<div class="sx-card cv-main cv-tkhead">
    <div class="cv-cell"><small>Hojas TK 1 a TK ${tm.tanks.length}</small><b>Fila ${d.row}</b><span>día ${d.day}</span></div>
    <div class="cv-what"><h2>Día ${d.day} <span>· ${esc(weekday(d.date))} ${dm(d.date)}</span></h2><p>${src}</p>
      <ol class="cv-steps"><li>En cada estanque aprieta <b>Copiar</b> del inventario físico.</li><li>Ve a su hoja (TK 1, TK 2…) y pega en la celda <b>K${d.row}</b> con <b>Ctrl+V</b>.</li><li>Si hubo descarga, cópiala igual y pégala en <b>R${d.row}</b>.</li></ol></div></div>
    <div class="sx-card cv-tablecard"><div class="sx-tw"><table class="sx-table cv-table cv-tk"><thead><tr><th>Hoja</th><th>Producto</th><th class="n">Inventario físico</th><th></th><th class="n">Descarga</th><th></th><th class="n">Agua (informativo)</th><th>Varios días</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="cv-foot">Con decimales, como los escribes en la planilla (17.960,738 L se copia ${esc(num(17960.738))}). Si al pegar Excel muestra un número gigante o lo deja como texto, cambia «Decimales con». El agua no se copia: hoy la planilla lleva 0 en las columnas L y M.</p></div>`;
}

/* --------------------------------------------------- hoja DESPACHOS */
function despHtml(list,copied){
  const tm=X().tankMonth(list,S.ym);
  const ctx=guideContext(list,tm);
  const rows=X().despachos(list,S.ym,ctx);
  const n=Math.min(ctx.tanks,4);
  const names=Array.from({length:n},(_,i)=>{const t=tm.tanks.find(x=>x.n===i+1);return `TK ${i+1}${t?` · ${t.label}`:''}`});
  if(!rows.length)return `<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.sheet)}</span><b>No hay guías de despacho en ${esc(monthName(S.ym))}</b>Sube la guía del camión (PDF) en Estanques › Descargas y guías, o con «Subir informe» aquí: la app reconoce si es informe o guía.</div></div>`;
  const body=rows.map((r,i)=>`<tr><td class="n"><b>${r.day}</b></td><td><b>${esc(r.number)}</b>${r.matched?'':'<small class="sx-muted"> · día de emisión</small>'}</td>${r.liters.slice(0,n).map(v=>`<td class="n">${v===null?'<span class="sx-muted">—</span>':fmt(v)}</td>`).join('')}<td><button type="button" class="btn cv-mini" data-cv-copy="desp:${i}">${svg(ICON.copy)}Copiar fila</button>${copied('desp:'+i)}</td></tr>`).join('');
  const loose=rows.filter(r=>r.loose.length);
  return `<div class="sx-card cv-main cv-tkhead">
    <div class="cv-cell"><small>Hoja DESPACHOS</small><b>D7</b><span>primera fila</span></div>
    <div class="cv-what"><h2>Guías de ${esc(monthName(S.ym))}</h2><p>Una fila por guía: día, guía Nº y litros de cada estanque (columnas D a ${String.fromCharCode(67+2+n)}). El día es el de la descarga que le calzó en Estanques; si no calzó, el de emisión.</p>
      <ol class="cv-steps"><li>Para todas: aprieta <b>Copiar todas</b> y pega en <b>D7</b>.</li><li>Para una sola: <b>Copiar fila</b> y pega en la columna <b>D</b> de la primera fila libre.</li></ol></div>
    <div class="cv-go"><button type="button" class="btn primary cv-big" data-cv-copy="despall">${svg(ICON.copy)}Copiar todas</button>${copied('despall')}</div></div>
    <div class="sx-card cv-tablecard"><div class="sx-tw"><table class="sx-table cv-table"><thead><tr><th class="n">Día</th><th>Guía Nº</th>${names.map(t=>`<th class="n">${esc(t)}</th>`).join('')}<th></th></tr></thead><tbody>${body}</tbody></table></div>
    ${loose.length?`<p class="cv-foot">Sin estanque para: ${loose.map(r=>`${esc(r.number)} (${r.loose.map(l=>esc(l.product)).join(', ')})`).join(' · ')}.</p>`:''}<p class="cv-foot">Litros enteros, como en la guía (5,001 m³ = 5001). Las columnas de devoluciones (P en adelante) no se tocan.</p></div>`;
}

/* ------------------------------------------------------------ copiar */
async function writeClipboard(text){
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return true}}catch(_e){}
  const area=document.createElement('textarea');
  area.value=text;area.setAttribute('readonly','');area.style.position='fixed';area.style.opacity='0';
  document.body.appendChild(area);area.select();
  let ok=false;try{ok=document.execCommand('copy')}catch(_e){}
  area.remove();
  return ok;
}
// Último día de numerales copiado a la planilla: lo mira «¿Qué me falta hoy?» (Mi día). Solo avanza.
function markCopied(iso){
  const st=window.ShiftControlState?.get?.()||window.state;
  if(!st||!/^\d{4}-\d{2}-\d{2}$/.test(iso))return;
  const prev=String(st.settings?.codivaCopiedUntil||'');
  if(prev>=iso)return;
  st.settings={...(st.settings||{}),codivaCopiedUntil:iso};
  window.save?.();
  try{window.dispatchEvent(new CustomEvent('codiva:copied',{detail:{date:iso}}))}catch(_e){}
}
async function copy(kind){
  const m=X().month(readings(),S.ym);
  const d=m.days[S.day-1];
  let text='',msg='';
  if(kind==='day'){if(!d.source)return;text=X().columnText(d.values);msg=`Numerales del día ${d.day} copiados: pega en ${d.cell}`}
  if(kind==='run'){const r=X().runEnding(m,S.day);if(!r)return;text=X().gridText(m.days.slice(r.from-1,r.to));msg=`Días ${r.from} al ${r.to} copiados: pega en ${m.days[r.from-1].cell}`}
  if(kind==='begin'){if(!m.begin)return;text=X().columnText(m.begin.values);msg='Inicio de mes copiado: pega en C13'}
  const [k,arg]=kind.split(':');
  if(k==='tk'||k==='tkr'||k==='tkrun'||k==='tkbegin'){
    const tm=X().tankMonth(readings(),S.ym),td=tm.days[S.day-1],i=tm.tanks.findIndex(t=>t.n===Number(arg));
    if(i<0)return;
    const tk=`TK ${arg}`;
    if(k==='tk'){const v=td.tanks[i].stock;if(v===null)return;text=X().decimal(v,S.sep);msg=`${tk}: inventario copiado, pega en K${td.row}`}
    if(k==='tkr'){const v=td.tanks[i].disch;if(!v)return;text=X().decimal(v,S.sep);msg=`${tk}: descarga copiada, pega en R${td.row}`}
    if(k==='tkrun'){const r=X().tankRun(tm,S.day);if(!r)return;text=tm.days.slice(r.from-1,r.to).map(x=>X().decimal(x.tanks[i].stock,S.sep)).join('\r\n');msg=`${tk}: días ${r.from} al ${r.to} copiados, pega en K${10+r.from}`}
    if(k==='tkbegin'){if(!tm.begin)return;text=X().decimal(tm.begin[i],S.sep);msg=`${tk}: inventario inicial copiado, pega en D11`}
  }
  if(k==='desp'||k==='despall'){
    const list=readings(),tm=X().tankMonth(list,S.ym),ctx=guideContext(list,tm);
    const rows=X().despachos(list,S.ym,{...ctx,tanks:Math.min(ctx.tanks,4)});
    const pickRows=k==='despall'?rows:rows.slice(Number(arg),Number(arg)+1);
    if(!pickRows.length)return;
    text=X().despachoText(pickRows);msg=k==='despall'?`${rows.length===1?'Guía copiada':`${rows.length} guías copiadas`}: pega en D7 de DESPACHOS`:`Guía ${pickRows[0].number} copiada: pega en la columna D de la primera fila libre`;
  }
  if(!text)return;
  window.__CODIVA_COPY=text;
  const ok=await writeClipboard(text);
  if(!ok){notify('No se pudo copiar. Inténtalo de nuevo.');return}
  S.copied=kind;
  if(kind==='day'||kind==='run')markCopied(`${S.ym}-${String(kind==='day'?d.day:X().runEnding(m,S.day).to).padStart(2,'0')}`);
  render();notify(msg);
  clearTimeout(copy.t);copy.t=setTimeout(()=>{S.copied='';if($('codiva')?.classList.contains('active'))render()},4000);
}

/* ----------------------------------------------------------- eventos */
function onClick(event){
  const t=event.target.closest('button');if(!t)return;
  if(t.dataset.cvDay){S.day=Number(t.dataset.cvDay);S.copied='';render();return}
  if(t.dataset.cvTab){S.tab=t.dataset.cvTab;S.copied='';render();return}
  if(t.dataset.cvSep){S.sep=t.dataset.cvSep===','?',':'.';try{localStorage.setItem(SEP_KEY,S.sep)}catch(_e){}S.copied='';render();return}
  if(t.dataset.cvCopy){copy(t.dataset.cvCopy);return}
  if(t.hasAttribute('data-cv-upload')){window.FuelReportsUI?.pick?.('informe');return}
}
function onChange(event){
  if(event.target.matches('[data-cv-month]')){S.ym=event.target.value;S.day=null;S.copied='';render()}
}
function init(){
  const section=$('codiva');
  if(!section||section.dataset.cvReady)return;
  section.dataset.cvReady='1';
  root();
  section.addEventListener('click',onClick);
  section.addEventListener('change',onChange);
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was)render();was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  // Un informe recién subido (aquí o en Estanques) o un cambio que llega del servidor: se redibuja.
  window.addEventListener('fuel-reports:saved',()=>{S.ym=null;S.day=null;if(section.classList.contains('active'))render()});
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__cv){
    const wrapped=function(){const out=previous.apply(this,arguments);try{if(section.classList.contains('active'))render()}catch(_e){}return out};
    wrapped.__cv=true;window.renderAll=wrapped;
  }
}

window.CodivaUI={init,render,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
