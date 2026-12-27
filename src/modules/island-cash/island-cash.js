/* Rendiciones de isla (Dinero y reportes › Rendiciones de isla, solo administrador).
   Lo que cada atendedora rindió desde el portal: el rendible de su papel contra los depósitos Brinks y el sobre,
   quién falta por rendir, las novedades del turno y las fotos. Desde el detalle se pasa la diferencia a Faltantes de caja
   (state.cashShortages, sourceKey isla:<id>) y un surtidor con problema a Incidencias (state.incidents).
   Lee public.island_rendiciones y guarda la revisión con island_rendicion_review (migración 20270127120000).
   Sin la migración la vista lo explica y el resto de la app sigue igual. Cálculos en island-cash-calc.js. */
(function(){
'use strict';
const K=window.OpsKit;
if(!K)return;
const C=()=>window.IslandCashCalc;
const BUCKET='island-cash';
const S={status:'idle',rows:[],date:'',loadedAt:0,message:'',busy:'',urls:{},open:''};
const SHIFT_NAME={A:'Noche',B:'Mañana',C:'Tarde'};
const NOV={fuga:'Se fue sin pagar',surtidor:'Surtidor con problema',otra:'Novedad'};
const money=v=>{const n=Number(v)||0;return `${n<0?'−':''}${K.money(Math.abs(n))}`};
const signed=v=>{const n=Number(v)||0;return n>0?`+${K.money(n)}`:money(n)};
const ICO={
  cash:'<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/>',
  car:'<path d="M5 16.5V12l1.8-4.4A2 2 0 0 1 8.7 6.3h6.6a2 2 0 0 1 1.9 1.3L19 12v4.5M3.5 12h17"/><circle cx="7.5" cy="16.5" r="1.7"/><circle cx="16.5" cy="16.5" r="1.7"/>',
  pump:'<path d="M5 20V5.5A1.5 1.5 0 0 1 6.5 4h6A1.5 1.5 0 0 1 14 5.5V20M3.5 20h12M7 8h5M14 9l3 2.5V17a1.5 1.5 0 0 0 3 0V9.5L17.5 7"/>',
  note:'<path d="M6 3.5h9l4 4V20a.5.5 0 0 1-.5.5h-12A.5.5 0 0 1 6 20z"/><path d="M9 11h7M9 14.5h7"/>',
  photo:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/>',
  left:'<path d="M15 6l-6 6 6 6"/>',right:'<path d="M9 6l6 6-6 6"/>'
};

/* ------------------------------------------------------------ datos */
async function load(force){
  const db=K.client(),company=K.companyId();
  if(!db||!company){S.status='error';S.message='Sin conexión con la base.';return K.rerender()}
  if(S.status==='loading'||(!force&&S.status==='ready'&&Date.now()-S.loadedAt<60000))return;
  if(S.status!=='ready')S.status='loading';
  K.rerender();
  try{
    const from=K.addDays(K.today(),-75);
    const {data,error}=await db.from('island_rendiciones').select('id, employee_id, employee_name, shift_date, shift_code, rendible, brinks_total, envelope_total, difference, envelope_number, data, created_at, reviewed_at, reviewed_by, review_note, links')
      .eq('company_id',company).gte('shift_date',from).order('shift_date',{ascending:false}).range(0,1499);
    if(error)throw error;
    S.rows=data||[];S.status='ready';S.loadedAt=Date.now();S.message='';
  }catch(error){
    if(K.missing(error))S.status='missing';else{S.status='error';S.message='No se pudieron leer las rendiciones. Revisa tu conexión.'}
  }
  K.rerender();renderInbox();
}
const planned=date=>{
  const isla=new Set(K.employees().filter(e=>K.areaOf(e)==='Isla').map(e=>String(e.id)));
  const seen=new Set();
  return ((K.appState()||{}).plans||[]).filter(p=>p&&p.date===date&&/^[ABC]$/.test(String(p.code||p.shift||'').toUpperCase())&&isla.has(String(p.employeeId)))
    .map(p=>({employeeId:String(p.employeeId),code:String(p.code||p.shift).toUpperCase()}))
    .filter(p=>{const k=`${p.employeeId}|${p.code}`;if(seen.has(k))return false;seen.add(k);return true})
    .sort((a,b)=>'BCA'.indexOf(a.code)-'BCA'.indexOf(b.code));
};
// Turnos que ya terminaron (se les pide la rendición) y los que todavía no.
function due(date){
  const W=window.WorkerPortalCalc,settings=(K.appState()||{}).settings||{},now=Date.now();
  const all=planned(date),ended=[],later=[];
  all.forEach(p=>{const w=W?.shiftWindow?.(date,p.code,settings);(w&&w.end.getTime()>now?later:ended).push(p)});
  return {ended,later};
}
const extraOf=r=>!planned(String(r.shift_date).slice(0,10)).some(p=>p.employeeId===String(r.employee_id)&&p.code===String(r.shift_code).toUpperCase());
const nameOf=r=>K.empById(r.employee_id)?.name||r.employee_name||'Atendedora';
const statusOf=r=>{
  if(r.reviewed_at)return ['revisada','info'];
  const d=Number(r.difference)||0,t=C().tone(d);
  return t==='ok'?[d>0?'sobra':'cuadra','ok']:t==='warn'?['diferencia chica','warn']:['revisar','bad'];
};
const pumpOf=n=>String(n.pump||'').replace(/^surtidor\s*/i,'').trim();
const novText=n=>n.type==='fuga'?`fuga${n.amount?` ${K.money(n.amount)}`:''}`:n.type==='surtidor'?`surtidor ${pumpOf(n)}`.trim():'novedad';

/* ------------------------------------------------------------ vista */
function render(){
  const root=K.$('rendicionesIslaRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  if(!S.date)S.date=K.today();
  const head=`<div class="sx-head"><div><h1>Rendiciones de isla</h1><p>Lo que rindió cada atendedora desde su portal: el rendible de su papel contra los depósitos Brinks y el sobre. Toca una rendición para ver las fotos, pasar la diferencia a Faltantes o crear una incidencia.</p></div>
    <div class="sx-acts ic-day"><button type="button" class="btn" data-ic-day="-1" aria-label="Día anterior">${K.svg(ICO.left)}</button><input type="date" class="field" data-ic-date value="${K.esc(S.date)}" max="${K.esc(K.addDays(K.today(),1))}" aria-label="Día"><button type="button" class="btn" data-ic-day="1" aria-label="Día siguiente"${S.date>=K.today()?' disabled':''}>${K.svg(ICO.right)}</button></div></div>`;
  if(S.status==='idle'||S.status==='loading'){root.innerHTML=`<div class="sx op ic">${head}${window.uiSkeleton?.('Cargando rendiciones…',{tabs:false})||'<div class="sx-card"><p class="op-dim">Cargando…</p></div>'}</div>`;return}
  if(S.status==='missing'){root.innerHTML=`<div class="sx op ic">${head}<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${K.svg(ICO.cash)}</span><b>Falta activar la rendición en la base</b>Aplica la migración <code>20270127120000_rendicion_isla.sql</code> en Supabase. Mientras tanto el portal no muestra la rendición y todo lo demás funciona igual.</div></div></div>`;return}
  if(S.status==='error'){root.innerHTML=`<div class="sx op ic">${head}<div class="sx-card"><p class="op-note op-warn">${K.esc(S.message)} <button type="button" class="btn" data-ic-reload>Reintentar</button></p></div></div>`;return}
  const plan=due(S.date),day=C().day(S.rows,plan.ended,S.date);
  const planKeys=new Set(planned(S.date).map(p=>`${p.employeeId}|${p.code}`));
  const isExtra=r=>!planKeys.has(`${String(r.employee_id)}|${String(r.shift_code).toUpperCase()}`);
  const sentKeys=new Set(day.list.map(r=>`${r.employee_id}|${String(r.shift_code).toUpperCase()}`));
  const later=plan.later.filter(p=>!sentKeys.has(`${p.employeeId}|${p.code}`));
  const month=S.date.slice(0,7),fg=C().fugas(S.rows,month);
  const kpis=`<div class="sx-kpis">${K.kpi('Rendiciones del día',`${day.list.length} de ${day.expected||day.list.length}`,day.missing.length?`${K.plural(day.missing.length,'falta','faltan')} por rendir`:later.length?`${K.plural(later.length,'turno','turnos')} más tarde`:day.list.length?'todas enviadas':'nadie de isla con turno',day.missing.length?'warn':'')}
    ${K.kpi('Diferencia del día',signed(day.diff),`en ${K.plural(day.list.length,'rendición','rendiciones')}`,day.diff<0?'bad':'')}
    ${K.kpi('Depositado en Brinks',K.money(day.brinks),K.plural(day.vouchers,'comprobante','comprobantes'))}
    ${K.kpi('Fugas sin pagar del mes',K.money(fg.amount),fg.count?K.plural(fg.count,'fuga','fugas'):'ninguna',fg.count?'bad':'')}</div>`;
  const rows=day.list.map(r=>{
    const [st,tone]=statusOf(r),nov=(r.data?.novedades||[]).map(novText).join(' · ');
    return `<tr class="ic-r" data-ic-open="${K.esc(r.id)}" data-op-click tabindex="0"><td><b>Turno ${K.esc(r.shift_code)}</b><small>${K.esc(SHIFT_NAME[r.shift_code]||'')}</small></td><td>${K.esc(nameOf(r))}${isExtra(r)?' <span class="ic-x" title="No estaba en la planificación de ese día">turno extra</span>':''}${nov?`<small class="ic-nv${/fuga/.test(nov)?' bad':''}">${K.esc(nov)}</small>`:''}</td>
      <td class="n">${K.money(r.rendible)}${r.data?.rendible_photo?` <span class="ic-cam" title="Con foto del papel">${K.svg(ICO.photo)}</span>`:''}</td><td class="n">${K.money(r.brinks_total)}</td><td class="n">${K.money(r.envelope_total)}</td>
      <td class="n ic-d ${C().tone(Number(r.difference)||0)}">${signed(r.difference)}</td><td class="n">${K.chip(st,tone)}</td></tr>`;
  }).join('')+day.missing.map(p=>`<tr class="ic-miss"><td><b>Turno ${K.esc(p.code)}</b><small>${K.esc(SHIFT_NAME[p.code]||'')}</small></td><td>${K.esc(K.nameOf(p.employeeId))}</td><td colspan="4" class="ic-pend">No ha enviado la rendición</td><td class="n">${K.chip('pendiente','warn')}</td></tr>`).join('')
    +later.map(p=>`<tr class="ic-miss ic-later"><td><b>Turno ${K.esc(p.code)}</b><small>${K.esc(SHIFT_NAME[p.code]||'')}</small></td><td>${K.esc(K.nameOf(p.employeeId))}</td><td colspan="4">Rinde al terminar su turno</td><td class="n">${K.chip('más tarde','info')}</td></tr>`).join('');
  const table=rows?`<div class="sx-tw"><table class="sx-table ic-t"><thead><tr><th>Turno</th><th>Atendedora</th><th class="n">Rendible</th><th class="n">Brinks</th><th class="n">Sobre</th><th class="n">Diferencia</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
    :`<div class="sx-empty">No hay rendiciones del ${K.esc(K.wdm(S.date))}.</div>`;
  const novs=day.novedades.map(n=>{
    const inc=n.row.links?.incidents?.[n.index];
    const icon=n.type==='fuga'?ICO.car:n.type==='surtidor'?ICO.pump:ICO.note,tone=n.type==='fuga'?'bad':n.type==='surtidor'?'warn':'info';
    const title=n.type==='fuga'?`Se fue sin pagar${n.time?` · ${n.time}`:''}`:n.type==='surtidor'?`Surtidor ${pumpOf(n)||'sin indicar'}`:'Novedad';
    const sub=n.type==='fuga'?[n.plate,n.amount?K.money(n.amount):'',n.pump?`surtidor ${n.pump}`:'',nameOf(n.row)].filter(Boolean).join(' · '):[n.text,nameOf(n.row)].filter(Boolean).join(' · ');
    const act=n.type==='surtidor'?(inc?K.chip('incidencia creada','ok'):`<button type="button" class="btn" data-ic-inc="${K.esc(n.row.id)}" data-i="${n.index}">Crear incidencia</button>`):`<button type="button" class="btn" data-ic-open="${K.esc(n.row.id)}">Ver</button>`;
    return `<div class="ic-nov"><span class="sx-ico ${tone}">${K.svg(icon)}</span><div><b>${K.esc(title)}</b><small>${K.esc(sub)}</small>${n.repeated?`<em class="ic-rep">Reportado ${n.repeated} veces hoy</em>`:''}</div>${act}</div>`;
  }).join('');
  const notes=day.list.filter(r=>r.data?.note).map(r=>`<div class="ic-msg"><b>${K.esc(nameOf(r))} · turno ${K.esc(r.shift_code)}</b><span>${K.esc(r.data.note)}</span></div>`).join('');
  const people=C().byPerson(S.rows,month).filter(p=>p.short>0);
  const peopleHtml=people.length?`<table class="sx-table ic-p"><tbody>${people.map(p=>`<tr><td>${K.esc(K.empById(p.employeeId)?.name||p.name)}</td><td class="n">${K.plural(p.shortCount,'vez','veces')}</td><td class="n ic-d bad">${money(-p.short)}</td></tr>`).join('')}</tbody></table>`:`<p class="op-dim">Nadie con faltantes en ${K.esc(K.monthLabel(month))}.</p>`;
  root.innerHTML=`<div class="sx op ic">${head}${kpis}
    <div class="ic-grid"><div class="sx-card"><div class="sx-ph"><div><h3>${K.esc(cap(K.wdm(S.date)))}</h3><p class="sx-sub">Rendible contra Brinks + sobre. La diferencia negativa es faltante.</p></div></div>${table}</div>
    <div class="ic-side"><div class="sx-card"><div class="sx-ph"><div><h3>Novedades del día</h3></div></div>${novs||'<p class="op-dim">Sin novedades.</p>'}</div>
      ${notes?`<div class="sx-card"><div class="sx-ph"><div><h3>Recados para el turno siguiente</h3></div></div>${notes}</div>`:''}
      <div class="sx-card"><div class="sx-ph"><div><h3>Faltantes de isla · ${K.esc(K.monthLabel(month))}</h3><p class="sx-sub">Suma de las diferencias negativas de cada atendedora.</p></div></div>${peopleHtml}</div></div></div></div>`;
}
const cap=s=>String(s||'').charAt(0).toUpperCase()+String(s||'').slice(1);

/* ------------------------------------------------------------ detalle */
async function photoUrls(paths){
  const list=paths.filter(p=>p&&!S.urls[p]);
  if(!list.length)return;
  try{
    const {data}=await K.client().storage.from(BUCKET).createSignedUrls(list,600);
    (data||[]).forEach(x=>{if(x?.signedUrl&&x.path)S.urls[x.path]=x.signedUrl});
  }catch(_e){}
}
const pic=(path,label)=>path?(S.urls[path]?`<a class="ic-ph" href="${K.esc(S.urls[path])}" target="_blank" rel="noopener" aria-label="Ver foto: ${K.esc(label)}"><img src="${K.esc(S.urls[path])}" alt="${K.esc(label)}" loading="lazy"></a>`:`<span class="ic-ph ic-ph0">${K.svg(ICO.photo)}</span>`):'<span class="ic-ph ic-ph0 none">sin foto</span>';
function detail(){
  const r=S.rows.find(x=>x.id===S.open);
  if(!r){K.closeModal();return}
  const d=r.data||{},diff=Number(r.difference)||0;
  const shortKey=`isla:${r.id}`,short=(window.ShortageModule?.getAll?.()||[]).find(x=>x.sourceKey===shortKey)||null;
  const env=C().DENOMS.filter(v=>Number(d.envelope?.[v])>0).map(v=>`<span>${K.money(v)} × ${K.num(d.envelope[v])}</span>`).join('');
  const brinks=(d.brinks||[]).map((b,i)=>`<div class="ic-li">${pic(b.photo,`Comprobante ${b.voucher||i+1}`)}<div><b>${b.voucher?`Comprobante ${K.esc(b.voucher)}`:`Depósito ${i+1}`}</b><small>${K.esc(b.time||'')}</small></div><b class="n">${K.money(b.amount)}</b></div>`).join('')||'<p class="op-dim">Sin depósitos Brinks.</p>';
  const novs=(d.novedades||[]).map((n,i)=>{
    const inc=r.links?.incidents?.[i];
    const body=n.type==='fuga'?[n.plate?`Patente ${n.plate}`:'',n.amount?K.money(n.amount):'',n.pump?`surtidor ${n.pump}`:''].filter(Boolean).join(' · '):[pumpOf(n)?`Surtidor ${pumpOf(n)}`:'',n.text].filter(Boolean).join(' · ');
    return `<div class="ic-li">${pic(n.photo,NOV[n.type]||'Novedad')}<div><b>${K.esc(NOV[n.type]||'Novedad')}${n.time?` · ${K.esc(n.time)}`:''}</b><small>${K.esc(body)}</small></div>${n.type==='surtidor'?(inc?K.chip('incidencia creada','ok'):`<button type="button" class="btn" data-ic-inc="${K.esc(r.id)}" data-i="${i}">Crear incidencia</button>`):''}</div>`;
  }).join('');
  const [st,tone]=statusOf(r);
  K.modal(`<div class="op-mod ic-mod"><div class="sx-ph"><div><h3>${K.esc(nameOf(r))} · turno ${K.esc(r.shift_code)}</h3><p class="sx-sub">${K.esc(cap(K.wdm(r.shift_date)))} · enviada a las ${K.esc(K.hm(r.created_at))}${extraOf(r)?' · <b class="ic-xt">turno extra: no estaba en la planificación</b>':''}</p></div>${K.chip(st,tone)}</div>
    <div class="ic-sum"><div class="ic-li">${pic(d.rendible_photo,'Papel con el rendible')}<div><b>Rendible</b><small>Según su papel</small></div><b class="n">${K.money(r.rendible)}</b></div>
      <div class="ic-l"><span>Brinks (${(d.brinks||[]).length})</span><b>${K.money(r.brinks_total)}</b></div><div class="ic-l"><span>Sobre${r.envelope_number?` N° ${K.esc(r.envelope_number)}`:''}</span><b>${K.money(r.envelope_total)}</b></div>
      <div class="ic-l ic-tot"><span>Diferencia</span><b class="ic-d ${C().tone(diff)}">${K.esc(C().diffText(diff,K.money))}</b></div></div>
    <h4>Depósitos Brinks</h4>${brinks}
    ${env?`<h4>Sobre</h4><div class="ic-env">${env}</div>`:''}
    ${novs?`<h4>Novedades</h4>${novs}`:''}
    ${d.note?`<h4>Para la que entra</h4><p class="ic-note">${K.esc(d.note)}</p>`:''}
    <label class="sx-f"><span>Nota de la revisión</span><textarea class="field" data-ic-note rows="2" maxlength="400" placeholder="Ej.: conversado con ella, lo repone el viernes">${K.esc(r.review_note||'')}</textarea></label>
    ${diff<0?(short?`<p class="op-note">Ya está en Faltantes de caja (${K.esc(short.status||'Pendiente')}).</p>`:`<p class="op-note op-warn">Falta ${K.money(-diff)}. Puedes pasarlo a Faltantes de caja para hacerle seguimiento.</p>`):''}
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cerrar</button>
      ${diff<0&&!short?`<button type="button" class="btn" data-ic-short="${K.esc(r.id)}"${S.busy?' disabled':''}>Pasar a faltantes</button>`:''}
      <button type="button" class="btn primary" data-ic-review="${K.esc(r.id)}" data-v="${r.reviewed_at?'0':'1'}"${S.busy?' disabled':''}>${r.reviewed_at?'Volver a pendiente':'Marcar revisada'}</button></div></div>`,{wide:true,label:'Rendición de isla'});
}
async function openDetail(id){
  S.open=id;detail();
  const r=S.rows.find(x=>x.id===id);if(!r)return;
  const d=r.data||{};
  const paths=[d.rendible_photo,...(d.brinks||[]).map(b=>b.photo),...(d.novedades||[]).map(n=>n.photo)].filter(Boolean);
  if(paths.some(p=>!S.urls[p])){await photoUrls(paths);if(S.open===id&&K.modalOpen())detail()}
}

/* ------------------------------------------------------------ acciones */
async function review(id,patch){
  const db=K.client(),company=K.companyId();
  const {data,error}=await db.rpc('island_rendicion_review',{p_company_id:company,p_id:id,p_patch:patch,p_by:K.who()});
  if(error)throw error;
  const r=S.rows.find(x=>x.id===id);
  if(r&&data){r.reviewed_at=data.reviewed_at;r.review_note=data.review_note;r.links=data.links||r.links}
  return data;
}
async function run(fn){
  if(S.busy)return;
  S.busy='1';
  try{await fn()}catch(error){K.toast(K.missing(error)?'Falta la migración de la rendición de isla.':(error?.message||'No se pudo guardar.'))}
  S.busy='';
  if(S.open&&K.modalOpen())detail();
  K.rerender();renderInbox();
}
function noteValue(){return document.querySelector('.op-ov [data-ic-note]')?.value??null}
function toShortage(id){
  const r=S.rows.find(x=>x.id===id),M=window.ShortageModule;
  if(!r||!M)return;
  const diff=Number(r.difference)||0;if(diff>=0)return;
  const key=`isla:${r.id}`;
  if(M.getAll().some(x=>x.sourceKey===key))return K.toast('Ese faltante ya está registrado');
  run(async()=>{
    const now=new Date().toISOString(),sid=K.newId('sh');
    M.add({id:sid,date:String(r.shift_date).slice(0,10),shift:r.shift_code,employeeId:r.employee_id,status:'Pendiente',
      notes:`Rendición de isla del turno ${r.shift_code}: rendible ${K.money(r.rendible)}, rindió ${K.money(r.brinks_total+r.envelope_total)} (Brinks ${K.money(r.brinks_total)} + sobre ${K.money(r.envelope_total)}).`,
      fileName:'',createdAt:now,updatedAt:now,amount:-diff,reason:'Diferencia de rendición de isla',source:'island-cash',sourceKey:key},{prepend:true,save:false});
    if(typeof window.persistCashShortages==='function'&&typeof window.financeStore==='function')window.persistCashShortages(window.financeStore());else K.save();
    const note=noteValue();
    await review(id,note!==null?{shortage_id:sid,note}:{shortage_id:sid});
    K.toast(`Faltante de ${K.money(-diff)} registrado`);
  });
}
function toIncident(id,i){
  const r=S.rows.find(x=>x.id===id),M=window.IncidentModule,n=r?.data?.novedades?.[i];
  if(!r||!n||!M)return;
  if(r.links?.incidents?.[i])return K.toast('Esa incidencia ya está creada');
  run(async()=>{
    const iid=K.newId('inc'),title=`Surtidor ${pumpOf(n)||'sin indicar'}${n.text?`: ${n.text}`:''}`.slice(0,120);
    M.add({id:iid,title,type:'Equipo',priority:'Media',shift:SHIFT_NAME[r.shift_code]||'Mañana',reporter:nameOf(r),owner:'Sin asignar',dueDate:'',
      description:`${n.text||'Surtidor con problema'}. Reportado en la rendición de isla del ${K.dmy(r.shift_date)}, turno ${r.shift_code}${n.time?` a las ${n.time}`:''}.`,
      file:n.photo||'',status:'open',archived:false,area:'ISLA',createdAt:new Date().toISOString(),createdBy:K.who(),updates:[],source:'island-cash',sourceKey:`isla:${r.id}:${i}`},{prepend:true,save:false});
    if(typeof window.persistOpsIncidents==='function')window.persistOpsIncidents();else K.save();
    await review(id,{incidents:{[i]:iid}});
    K.toast('Incidencia creada en Incidencias');
  });
}
function toggleReview(id,v){
  run(async()=>{
    const note=noteValue(),patch={reviewed:v==='1'};
    if(note!==null)patch.note=note;
    await review(id,patch);
    K.toast(v==='1'?'Rendición revisada':'Rendición pendiente otra vez');
  });
}

/* ------------------------------------------------------------ bandeja */
function renderInbox(){
  const box=K.$('islaInboxCard');if(!box)return;
  if(!K.isAdmin()||S.status!=='ready'||!C()){box.innerHTML='';return}
  const t=K.today(),y=K.addDays(t,-1);
  const open=S.rows.filter(r=>!r.reviewed_at&&(Number(r.difference)||0)<-5000&&r.shift_date>=K.addDays(t,-7));
  const miss=C().day(S.rows,due(y).ended,y).missing;
  if(!open.length&&!miss.length){box.innerHTML='';return}
  const parts=[open.length?`${K.plural(open.length,'rendición','rendiciones')} con faltante por revisar`:'',miss.length?`${K.plural(miss.length,'atendedora','atendedoras')} sin rendir ayer`:''].filter(Boolean);
  box.innerHTML=`<div class="sx"><button type="button" class="ic-inbox" data-ic-go><span class="sx-ico ${open.length?'bad':'warn'}">${K.svg(ICO.cash)}</span><span><b>Isla: ${K.esc(parts.join(' · '))}</b><small>Abrir Rendiciones de isla</small></span></button></div>`;
}
function initInbox(){
  document.addEventListener('click',e=>{const b=e.target.closest('[data-ic-go]');if(b){if(S.date!==K.today())S.date=K.today();K.go('rendicionesIsla')}});
  const tryLoad=()=>{if(K.isAdmin()&&K.client()&&K.companyId()&&S.status==='idle')load()};
  setTimeout(tryLoad,2500);
}

K.view('rendicionesIsla',{
  render,
  open(){load()},
  click(t){
    if(t.dataset.icDay){const n=Number(t.dataset.icDay);const d=K.addDays(S.date||K.today(),n);if(d<=K.today()){S.date=d;render()}return}
    if(t.hasAttribute('data-ic-reload'))return load(true);
    if(t.dataset.icOpen)return openDetail(t.dataset.icOpen);
    if(t.dataset.icInc)return toIncident(t.dataset.icInc,Number(t.dataset.i));
  },
  change(t){if(t.hasAttribute('data-ic-date')&&/^\d{4}-\d{2}-\d{2}$/.test(t.value)){S.date=t.value>K.today()?K.today():t.value;render()}},
  key(e){const tr=e.target.closest?.('tr[data-ic-open]');if(tr&&(e.key==='Enter'||e.key===' ')){e.preventDefault();openDetail(tr.dataset.icOpen)}},
  modalClick(t){
    if(t.dataset.icShort)return toShortage(t.dataset.icShort);
    if(t.dataset.icReview)return toggleReview(t.dataset.icReview,t.dataset.v);
    if(t.dataset.icInc)return toIncident(t.dataset.icInc,Number(t.dataset.i));
  }
});
initInbox();
window.IslandCashUI={render,load,renderInbox,state:S};
})();
