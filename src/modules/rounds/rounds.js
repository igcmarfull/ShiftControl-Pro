(function(){
'use strict';

/* Rondas con QR (administración y jefas).
   Cada punto de la estación tiene un cartel con un código QR. Al pasar, la trabajadora lo escanea con la
   cámara del celular: se abre su portal (worker-portal-extras.js), marca cómo está y queda la hora. Si quien
   escanea es la administración o una jefa, se abre la app y marca desde aquí mismo.
   Esta pantalla muestra, hora por hora, qué rondas se hicieron a tiempo, cuáles atrasadas y cuáles no; lo
   que se reportó (con «Crear incidencia»); y, solo para el administrador, los puntos y sus carteles.
   Datos en Supabase (migración 20270101120000_rondas_reposicion.sql). Sin la migración, la pantalla lo
   dice y el resto de la app sigue igual. Cálculos en rounds-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const C=()=>window.RoundsCalc;
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const role=()=>window.ShiftControlPermissions?.getRole?.()||null;
const isAdmin=()=>role()==='ADMIN';
const isStaff=()=>role()==='ADMIN'||role()==='CHIEF';
const appState=()=>window.ShiftControlState?.get?.()||null;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const pad=n=>String(n).padStart(2,'0');
const isoOf=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const today=()=>isoOf(new Date());
const nowMin=date=>{const d=new Date();const base=d.getHours()*60+d.getMinutes();const t=isoOf(d);return t===date?base:t===C().addDays(date,1)?base+1440:t>date?null:-1};
const dmy=iso=>String(iso||'').slice(0,10).split('-').reverse().join('-');
const WD=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const longDate=iso=>{const d=new Date(`${iso}T12:00:00`);return `${WD[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`};
const stamp=iso=>{const d=new Date(iso);return `${pad(d.getDate())}-${pad(d.getMonth()+1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`};
const missing=error=>['PGRST202','PGRST205','42P01','42883'].includes(error?.code)||/could not find|does not exist|schema cache/i.test(String(error?.message||''));
const uuid=()=>crypto.randomUUID?crypto.randomUUID():'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  qr:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
  print:'<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',
  ok:'<path d="m5 12 5 5 9-10"/>',
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'
};
const AREAS=[['TODAS','Toda la estación'],['TIENDA','Tienda'],['ISLA','Isla']];
const FREQ=[[30,'Cada 30 minutos'],[60,'Cada 1 hora'],[90,'Cada 1 hora y media'],[120,'Cada 2 horas'],[180,'Cada 3 horas'],[240,'Cada 4 horas'],[360,'Cada 6 horas'],[480,'Cada 8 horas']];
const SUGGEST=[['Baño de clientes','TIENDA',60],['Baño del personal','TODAS',120],['Cafetería y mesas','TIENDA',60],['Exterior y surtidores','ISLA',120]];
const SCAN_KEY='shiftcontrol.ronda';

const S={date:null,points:[],scans:[],status:'idle',error:'',seq:0,loadedFor:null,layer:null,busy:false,scan:null};
const date=()=>S.date||today();

/* ------------------------------------------------------------ código en la dirección */
// ?ronda=<código>: se guarda para después de iniciar sesión y se saca de la dirección (recargar no repite).
(function capture(){
  try{
    const token=window.RoundsCalc?.tokenFrom?.(location.search)||'';
    if(!token)return;
    sessionStorage.setItem(SCAN_KEY,token);
    const url=new URL(location.href);url.searchParams.delete('ronda');
    history.replaceState(history.state,'',url.pathname+(url.search||'')+url.hash);
  }catch(_e){}
})();
const pendingToken=()=>{try{return sessionStorage.getItem(SCAN_KEY)||''}catch(_e){return ''}};
const clearToken=()=>{try{sessionStorage.removeItem(SCAN_KEY)}catch(_e){}};

/* ------------------------------------------------------------ datos */
async function load(){
  const db=client(),company=companyId(),d=date(),seq=++S.seq;
  if(!db||!company){S.status='error';S.error='No hay sesión activa.';return}
  S.status='loading';
  const from=new Date(`${C().addDays(d,-7)}T00:00:00`).toISOString(),to=new Date(`${C().addDays(d,2)}T00:00:00`).toISOString();
  try{
    const [p,s]=await Promise.all([
      db.from('round_points').select('id, name, area, every_minutes, start_time, end_time, token, active, sort').eq('company_id',company).order('sort').order('name'),
      db.from('round_scans').select('id, point_id, scanned_at, name, status, note, source').eq('company_id',company).gte('scanned_at',from).lt('scanned_at',to).order('scanned_at').range(0,4999)
    ]);
    if(seq!==S.seq)return;
    if(p.error)throw p.error;
    if(s.error)throw s.error;
    S.points=(p.data||[]).map(x=>({...x,start_time:String(x.start_time||'').slice(0,5),end_time:String(x.end_time||'').slice(0,5)}));
    S.scans=s.data||[];S.status='ready';S.error='';
  }catch(error){
    if(seq!==S.seq)return;
    S.status=missing(error)?'missing':'error';S.error=String(error?.message||'No se pudieron leer las rondas.');
  }
  S.loadedFor=d;
}
async function refresh(){S.loadedFor=date();S.status='loading';render();await load();render()}

/* ------------------------------------------------------------ piezas */
const kpi=(label,value,note,tone='')=>`<div class="sx-kpi ${tone}"><small>${esc(label)}</small><b>${value}</b><span>${note}</span></div>`;
const statusName=k=>C().STATUS[k]||k;
const CELL={ok:'A tiempo',late:'Atrasada',miss:'No hecha',now:'Ahora',next:'Más tarde'};
function gridHtml(sum){
  if(!sum.points.length)return '';
  const hours=sum.hours;
  const head=`<div class="rd-gh"></div>${hours.map(h=>`<div class="rd-gh">${pad(h%24)}</div>`).join('')}`;
  const rows=sum.points.map(({point,rounds})=>{
    const cells=hours.map(h=>{
      const list=rounds.filter(r=>Math.floor(r.min/60)===h);
      return `<div class="rd-c">${list.map(r=>`<i class="rd-d ${r.status}" title="${esc(`${r.label} · ${CELL[r.status]}${r.scan?` · ${stamp(r.scan.scanned_at)}${r.scan.name?` · ${r.scan.name}`:''}`:''}`)}"></i>`).join('')}</div>`;
    }).join('');
    return `<div class="rd-pn"><b>${esc(point.name)}</b><small>${esc(freqText(point.every_minutes))}</small></div>${cells}`;
  }).join('');
  return `<div class="sx-card"><div class="sx-ph"><div><h3>Hora por hora</h3><p class="sx-sub">Cada punto es una ronda. A tiempo: hasta ${C().GRACE} minutos después de su hora.</p></div></div>
    <div class="rd-gw"><div class="rd-grid" style="grid-template-columns:minmax(150px,1.4fr) repeat(${hours.length},minmax(22px,1fr))">${head}${rows}</div></div>
    <div class="rd-leg"><span><i class="rd-d ok"></i>A tiempo</span><span><i class="rd-d late"></i>Atrasada</span><span><i class="rd-d miss"></i>No hecha</span><span><i class="rd-d now"></i>Ahora</span><span><i class="rd-d next"></i>Más tarde</span></div>
    <p class="rd-note">Una ronda no hecha no es una falta automática: puede que hubiera mucha gente en caja. Sirve para ver qué horas cuestan y conversarlo.</p></div>`;
}
const freqText=min=>{const f=FREQ.find(x=>x[0]===Number(min));if(f)return f[1];const m=Number(min)||0;return m%60?`Cada ${m} minutos`:`Cada ${m/60} horas`};
function reportsHtml(){
  const ids=new Set(S.points.map(p=>p.id));
  const since=new Date(`${C().addDays(date(),-6)}T00:00:00`).getTime(),until=new Date(`${C().addDays(date(),1)}T06:00:00`).getTime();
  const list=S.scans.filter(s=>ids.has(s.point_id)&&s.status!=='ok'&&new Date(s.scanned_at).getTime()>=since&&new Date(s.scanned_at).getTime()<until)
    .sort((a,b)=>String(b.scanned_at).localeCompare(String(a.scanned_at))).slice(0,30);
  const canIncident=window.ShiftControlPermissions?.canOpenView?.('incidents')===true;
  const body=list.length?list.map(s=>{
    const p=S.points.find(x=>x.id===s.point_id);
    return `<div class="rd-rep"><span class="sx-ico ${s.status==='roto'?'bad':'warn'}">${svg(ICON.alert)}</span><div><b>${esc(statusName(s.status))} · ${esc(p?.name||'Punto')}</b><small>${esc([stamp(s.scanned_at),s.name,s.note].filter(Boolean).join(' · '))}</small></div>${canIncident?`<button type="button" class="btn" data-rd-incident="${esc(s.id)}">Crear incidencia</button>`:''}</div>`;
  }).join(''):'<div class="sx-empty" style="padding:16px 8px"><span class="sx-ico ok">'+svg(ICON.ok)+'</span><b>Nada reportado</b>En los últimos 7 días todas las rondas dijeron «Todo bien».</div>';
  return `<div class="sx-card"><div class="sx-ph"><div><h3>Reportado en las rondas</h3><p class="sx-sub">Últimos 7 días. Lo que la trabajadora marcó al escanear.</p></div></div><div class="rd-reps">${body}</div></div>`;
}
function pointsHtml(){
  if(!isAdmin())return '';
  const rows=S.points.map(p=>`<div class="rd-pt${p.active?'':' off'}"><div><b>${esc(p.name)}</b><small>${esc([AREAS.find(a=>a[0]===p.area)?.[1]||p.area,freqText(p.every_minutes),`de ${p.start_time} a ${p.end_time}`].join(' · '))}${p.active?'':' · apagado'}</small></div>
    <div class="rd-pa"><button type="button" class="btn" data-rd-poster="${esc(p.id)}"${p.active?'':' disabled'}>${svg(ICON.print)}Cartel</button><button type="button" class="btn" data-rd-edit="${esc(p.id)}">Editar</button></div></div>`).join('');
  const active=S.points.filter(p=>p.active).length;
  return `<div class="sx-card"><div class="sx-ph"><div><h3>Puntos y carteles</h3><p class="sx-sub">Imprime el cartel de cada punto y pégalo donde se revisa. Si un cartel se pierde, en «Editar» haz un código nuevo: el anterior deja de servir.</p></div>
    <div class="sx-acts">${active?`<button type="button" class="btn" data-rd-poster="all">${svg(ICON.print)}Imprimir los ${active}</button>`:''}<button type="button" class="btn primary" data-rd-new>${svg(ICON.plus)}Agregar punto</button></div></div>
    <div class="rd-pts">${rows||'<p class="rd-note">Todavía no hay puntos.</p>'}</div></div>`;
}
function emptyHtml(){
  return `<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.qr)}</span><b>Todavía no hay puntos de ronda</b>
    ${isAdmin()?`Agrega los lugares que se revisan (baños, cafetería, exterior), imprime su cartel y pégalo ahí. Al pasar, la trabajadora lo escanea con la cámara del celular.
    <div class="rd-sug">${SUGGEST.map(([n,a,e],i)=>`<button type="button" class="btn" data-rd-suggest="${i}">${svg(ICON.plus)}${esc(n)}</button>`).join('')}</div>`:'La administración todavía no configura los puntos.'}</div></div>`;
}
function missingHtml(){
  return `<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.info)}</span><b>Las rondas todavía no están activadas en el servidor</b>${isAdmin()?'Falta aplicar la migración <code>20270101120000_rondas_reposicion.sql</code> en Supabase. El resto de la app sigue igual.':'Avísale a la administración.'}</div></div>`;
}

/* ------------------------------------------------------------ pantalla */
function render(){
  const root=$('rondasRoot');
  if(!root||!$('rondas')?.classList.contains('active'))return;
  if(!isStaff()||!C()){root.innerHTML='<div class="sx"><div class="sx-card"><div class="sx-empty">Solo para administración y jefaturas.</div></div></div>';return}
  if(S.loadedFor!==date()&&S.status!=='loading'){refresh();return}
  const d=date(),t=today();
  const nav=`<div class="rd-nav"><button type="button" class="btn" data-rd-day="-1" aria-label="Día anterior">${svg(ICON.left)}</button><span>${d===t?'Hoy':esc(dmy(d).slice(0,5))}</span><button type="button" class="btn" data-rd-day="1" aria-label="Día siguiente" ${d>=t?'disabled':''}>${svg(ICON.right)}</button></div>`;
  const head=`<div class="sx-head"><div><h1>Rondas</h1><p>Baños, cafetería y exterior revisados a su hora, con un código QR en cada punto. ${esc(longDate(d).replace(/^./,c=>c.toUpperCase()))}.</p></div><div class="sx-acts">${nav}</div></div>`;
  let body='';
  if(S.status==='loading'&&!S.points.length)body='<div class="inv-skel" aria-busy="true"><div class="inv-stats"><i></i><i></i><i></i><i></i></div><div class="inv-cards"><i class="c"></i></div></div>';
  else if(S.status==='missing')body=missingHtml();
  else if(S.status==='error')body=`<div class="sx-alert"><span class="sx-ico bad">${svg(ICON.alert)}</span><div><b>No se pudieron leer las rondas</b>${esc(S.error)}</div><button type="button" class="btn" data-rd-reload>Reintentar</button></div>`;
  else if(!S.points.length)body=emptyHtml();
  else{
    const sum=C().day(S.points,d,S.scans,nowMin(d));
    const pct=sum.onTime===null?'—':`${Math.round(sum.onTime*100)} %`;
    const kp=[
      kpi('Hechas',`${sum.done} de ${sum.due}`,sum.due?`${pct} a tiempo`:'todavía no toca ninguna',sum.due&&sum.done<sum.due?'warn':''),
      kpi('Atrasadas',String(sum.late),`más de ${C().GRACE} min después`,sum.late?'warn':''),
      kpi('No hechas',String(sum.miss),sum.total>sum.due?`quedan ${sum.total-sum.due} por hacer hoy`:'del día',sum.miss?'bad':''),
      kpi('Reportes',String(sum.reports.length),'falta papel, sucio, roto…',sum.reports.length?'warn':'')
    ].join('');
    body=`<div class="sx-kpis">${kp}</div>${gridHtml(sum)}${reportsHtml()}`;
  }
  const config=S.status==='ready'&&S.points.length?pointsHtml():'';
  root.innerHTML=`<div class="sx rd">${head}${body}${config}</div>`;
}

/* ------------------------------------------------------------ editar puntos (administrador) */
function layerHtml(){
  if(S.layer?.kind==='scan')return scanHtml();
  const p=S.layer?.point||{area:'TODAS',every_minutes:60,start_time:'07:00',end_time:'23:00',active:true};
  const isNew=!p.id;
  const opt=(list,cur)=>list.map(([v,l])=>`<option value="${esc(v)}"${String(v)===String(cur)?' selected':''}>${esc(l)}</option>`).join('');
  const freq=FREQ.some(f=>f[0]===Number(p.every_minutes))?FREQ:[...FREQ,[Number(p.every_minutes),freqText(p.every_minutes)]];
  return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="${isNew?'Nuevo punto de ronda':'Editar punto de ronda'}"><h3>${isNew?'Nuevo punto de ronda':'Editar punto'}</h3><p>Un lugar que se revisa cada cierto tiempo. Cada punto tiene su propio cartel con código QR.</p>
    <label class="sx-f">Nombre<input id="rdName" maxlength="80" value="${esc(p.name||'')}" placeholder="Ej.: Baño de clientes"></label>
    <div class="sx-grid2"><label class="sx-f">Lo revisa<select id="rdArea">${opt(AREAS,p.area)}</select></label><label class="sx-f">Cada cuánto<select id="rdEvery">${opt(freq,p.every_minutes)}</select></label></div>
    <div class="sx-grid2"><label class="sx-f">Primera ronda<input type="time" id="rdStart" value="${esc(p.start_time)}" step="900"></label><label class="sx-f">Hasta<input type="time" id="rdEnd" value="${esc(p.end_time)}" step="900"><small>Si es menor que la primera, sigue después de medianoche.</small></label></div>
    ${isNew?'':`<label class="rd-ck"><input type="checkbox" id="rdActive"${p.active?' checked':''}> Punto activo (apagado no cuenta rondas y su código no sirve)</label>`}
    <div class="sx-err" id="rdErr">${esc(S.error)}</div>
    <div class="sx-mod-acts">${isNew?'':`<button type="button" class="btn" data-rd-code style="margin-right:auto"${S.busy?' disabled':''}>Código nuevo</button>`}<button type="button" class="btn" data-rd-close>Cancelar</button><button type="button" class="btn primary" data-rd-save${S.busy?' disabled':''}>${S.busy?'Guardando…':'Guardar'}</button></div></div>`;
}
function renderLayer(){
  let ov=document.querySelector('.rd-ov');
  if(!S.layer){ov?.remove();return}
  if(!ov){ov=document.createElement('div');ov.className='sx-ov rd-ov';document.body.appendChild(ov)}
  ov.innerHTML=layerHtml();
}
function openLayer(layer){S.layer=layer;S.error='';S.busy=false;renderLayer()}
function closeLayer(){if(S.busy)return;S.layer=null;S.error='';renderLayer()}
function layerError(text){S.error=text;S.busy=false;renderLayer()}
const friendly=error=>missing(error)?'Las rondas todavía no están activadas en el servidor.':String(error?.message||'No se pudo guardar.');

async function savePoint(){
  if(!isAdmin()||S.busy)return;
  const p=S.layer?.point||{};
  const point={id:p.id||undefined,name:$('rdName').value.trim(),area:$('rdArea').value,every_minutes:Number($('rdEvery').value),
    start_time:$('rdStart').value||'07:00',end_time:$('rdEnd').value||'23:00',active:p.id?$('rdActive').checked:true};
  if(!point.name)return layerError('Escribe el nombre del punto.');
  S.busy=true;renderLayer();
  try{
    const {error}=await client().rpc('round_point_save',{p_company_id:companyId(),p_point:point});
    if(error)throw error;
    S.busy=false;S.layer=null;renderLayer();notify(p.id?'Punto guardado':'Punto agregado. Imprime su cartel.');
    await refresh();
  }catch(error){layerError(friendly(error))}
}
async function newCode(){
  const p=S.layer?.point;
  if(!isAdmin()||S.busy||!p?.id)return;
  if(!confirm(`¿Hacer un código nuevo para «${p.name}»? El cartel que está pegado deja de servir y hay que imprimir el nuevo.`))return;
  S.busy=true;renderLayer();
  try{
    const {error}=await client().rpc('round_point_new_code',{p_company_id:companyId(),p_id:p.id});
    if(error)throw error;
    S.busy=false;S.layer=null;renderLayer();notify('Código nuevo listo. Imprime el cartel y reemplaza el anterior.');
    await refresh();
    printPosters([p.id]);
  }catch(error){layerError(friendly(error))}
}
async function addSuggested(i){
  const s=SUGGEST[i];if(!s||!isAdmin())return;
  try{
    const {error}=await client().rpc('round_point_save',{p_company_id:companyId(),p_point:{name:s[0],area:s[1],every_minutes:s[2],start_time:'07:00',end_time:'23:00'}});
    if(error)throw error;
    notify(`«${s[0]}» agregado`);await refresh();
  }catch(error){notify(friendly(error))}
}

/* ------------------------------------------------------------ carteles */
function appUrl(){return `${location.origin}${location.pathname.replace(/index\.html$/,'')}`}
function qrSvg(text){
  if(typeof window.qrcode!=='function')return '';
  try{
    const qr=window.qrcode(0,'M');qr.addData(text);qr.make();
    const n=qr.getModuleCount(),q=4;let d='';
    for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))d+=`M${c+q} ${r+q}h1v1h-1z`;
    return `<svg viewBox="0 0 ${n+q*2} ${n+q*2}" shape-rendering="crispEdges" role="img" aria-label="Código QR"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#0b1220"/></svg>`;
  }catch(_e){return ''}
}
function posterHtml(p){
  const company=appState()?.settings?.company||window.AuthContext?.get?.()?.companyName||'la estación';
  return `<div class="rd-a4"><small class="rd-a4-k">Ronda</small><h1>${esc(p.name)}</h1><p class="rd-a4-f">${esc(freqText(p.every_minutes))} · de ${esc(p.start_time)} a ${esc(p.end_time)}</p>
    <div class="rd-a4-qr">${qrSvg(C().codeUrl(appUrl(),p.token))}</div>
    <p class="rd-a4-s">Escanea al revisar</p><ol><li>Abre la cámara del celular y apunta al código.</li><li>Toca el aviso: se abre tu portal.</li><li>Marca cómo está y toca «Listo».</li></ol>
    <div class="rd-a4-foot">${esc(company)}</div></div>`;
}
function printPosters(ids){
  const list=ids==='all'?S.points.filter(p=>p.active):S.points.filter(p=>ids.includes(p.id));
  if(!list.length)return;
  if(typeof window.qrcode!=='function'){notify('No se pudo cargar el generador de códigos QR.');return}
  let portal=$('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=$('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=list.map(posterHtml).join('');
  const title=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title=list.length===1?`Cartel de ronda · ${list[0].name}`:'Carteles de rondas';
  const done=()=>{document.body.classList.remove('print-monthly');document.title=title;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  window.print();
}

/* ------------------------------------------------------------ escanear con la sesión de administración o jefatura */
function scanHtml(){
  const L=S.layer,p=L.point;
  if(!p)return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Ronda"><h3>Código de ronda</h3><p>${esc(L.error||'Buscando el punto…')}</p><div class="sx-mod-acts"><button type="button" class="btn" data-rd-close>Cerrar</button></div></div>`;
  const opts=Object.entries(C().STATUS).map(([k,l])=>`<button type="button" class="rd-opt${L.status===k?' on':''}" data-rd-st="${k}" aria-pressed="${L.status===k}">${esc(l)}</button>`).join('');
  const last=p.last?.at?`Última ronda: ${stamp(p.last.at)}${p.last.name?` · ${p.last.name}`:''}`:'Primera ronda de este punto.';
  return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Ronda ${esc(p.name)}"><h3>${esc(p.name)}</h3><p>${esc(last)}</p>
    <b class="rd-q">¿Cómo está?</b><div class="rd-opts">${opts}</div>
    <label class="sx-f">Nota (opcional)<input id="rdNote" maxlength="300" placeholder="Ej.: falta papel en el baño 2" value="${esc(L.note||'')}"></label>
    <div class="sx-err">${esc(S.error)}</div>
    <div class="sx-mod-acts"><button type="button" class="btn" data-rd-close>Cancelar</button><button type="button" class="btn primary" data-rd-scan-ok${!L.status||S.busy?' disabled':''}>${S.busy?'Guardando…':'Listo'}</button></div></div>`;
}
async function openScan(token){
  clearToken();
  if(!C()||!isStaff())return;
  openLayer({kind:'scan',token,point:null,status:'ok',note:'',request:uuid()});
  try{
    const {data,error}=await client().rpc('round_point_by_code',{p_company_id:companyId(),p_token:token});
    if(error)throw error;
    if(!data){S.layer.error='Este código no es de esta estación o ya no se usa (se hizo uno nuevo).';renderLayer();return}
    S.layer.point=data;renderLayer();
  }catch(error){S.layer.error=missing(error)?'Las rondas todavía no están activadas en el servidor.':String(error?.message||'No se pudo leer el código.');renderLayer()}
}
async function sendScan(){
  const L=S.layer;if(!L?.point||!L.status||S.busy)return;
  L.note=$('rdNote')?.value||'';
  S.busy=true;renderLayer();
  try{
    const {data,error}=await client().rpc('round_scan_submit',{p_request_id:L.request,p_company_id:companyId(),p_token:L.token,p_status:L.status,p_note:L.note});
    if(error)throw error;
    S.busy=false;S.layer=null;renderLayer();
    const next=C().nextAfter(L.point,new Date().getHours()*60+new Date().getMinutes());
    notify(`${data?.already?'Esa ronda ya estaba marcada':'Ronda marcada'}: ${L.point.name}.${next?` Próxima: ${next}.`:''}`);
    if($('rondas')?.classList.contains('active'))refresh();
  }catch(error){layerError(friendly(error))}
}
function checkPending(){
  const token=pendingToken();
  if(!token||S.layer||!isStaff()||!companyId()||!client())return;
  openScan(token);
}

/* ------------------------------------------------------------ incidencia desde un reporte */
function incident(id){
  const s=S.scans.find(x=>x.id===id);if(!s)return;
  const p=S.points.find(x=>x.id===s.point_id);
  if(typeof window.showView!=='function')return;
  window.showView('incidents');
  setTimeout(()=>{
    const set=(elId,v)=>{const el=$(elId);if(el)el.value=v};
    set('incidentTitle',`Ronda: ${statusName(s.status)} en ${p?.name||'un punto'}`);
    set('incidentDescription',`Reportado en la ronda del ${stamp(s.scanned_at)}${s.name?` por ${s.name}`:''}.${s.note?` Nota: ${s.note}`:''}`);
    set('incidentType','Instalaciones');
    $('incidentTitle')?.focus();
  },80);
}

/* ------------------------------------------------------------ eventos */
document.addEventListener('click',event=>{
  const t=event.target.closest('#rondas button,.rd-ov button');
  if(!t){if(event.target.classList?.contains('rd-ov'))closeLayer();return}
  const d=t.dataset;
  if(d.rdDay){const next=C().addDays(date(),Number(d.rdDay));if(next<=today()){S.date=next===today()?null:next;S.loadedFor=null;render()}return}
  if(d.rdReload!==undefined){refresh();return}
  if(d.rdNew!==undefined){openLayer({kind:'edit',point:null});return}
  if(d.rdEdit){const p=S.points.find(x=>x.id===d.rdEdit);if(p)openLayer({kind:'edit',point:p});return}
  if(d.rdSuggest!==undefined){addSuggested(Number(d.rdSuggest));return}
  if(d.rdPoster){printPosters(d.rdPoster==='all'?'all':[d.rdPoster]);return}
  if(d.rdIncident){incident(d.rdIncident);return}
  if(d.rdClose!==undefined){closeLayer();return}
  if(d.rdSave!==undefined){savePoint();return}
  if(d.rdCode!==undefined){newCode();return}
  if(d.rdSt){if(S.layer){S.layer.note=$('rdNote')?.value||'';S.layer.status=d.rdSt;renderLayer()}return}
  if(d.rdScanOk!==undefined){sendScan();return}
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.layer&&!S.busy)closeLayer()});

function init(){
  const section=$('rondas');
  if(section&&!section.dataset.rdReady){
    section.dataset.rdReady='1';
    let was=false;
    const sync=()=>{const active=section.classList.contains('active');if(active&&!was){S.loadedFor=null;render()}was=active};
    new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
    sync();
  }
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__rd){
    const wrapped=function(){const out=previous.apply(this,arguments);try{if($('rondas')?.classList.contains('active')&&!S.layer)render();checkPending()}catch(_e){}return out};
    wrapped.__rd=true;window.renderAll=wrapped;
  }
  setTimeout(checkPending,1500);
}

window.RoundsUI={init,render,refresh,state:S,printPosters,checkPending};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
