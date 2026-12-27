/* Planillas de tienda (Dinero y reportes › Planillas de tienda, solo administrador).
   Lo que cada cajera envió desde el portal: el saldo de cigarros y vapers (y cuánto vendió según la planilla anterior y
   lo repuesto), el consumo interno de cada trabajadora, las compras pagadas a proveedores con plata de la caja y la caja
   como en isla (rendible del papel contra Brinks + sobre + compras). Desde el detalle se pasa la diferencia a Faltantes de
   caja (sourceKey tienda:<id>) y el saldo al Cuadre de cigarros como conteo de la vitrina (state.cigCounts).
   Lee public.tienda_planillas y guarda la revisión con tienda_planilla_review (migración 20270128120000).
   Sin la migración la vista lo explica y el resto de la app sigue igual. Usa los estilos de island-cash.css.
   Cálculos en store-sheet-calc.js. */
(function(){
'use strict';
const K=window.OpsKit;
if(!K)return;
const C=()=>window.StoreSheetCalc;
const BUCKET='island-cash';
const S={status:'idle',rows:[],date:'',loadedAt:0,message:'',busy:'',urls:{},open:'',names:{}};
const SHIFT_NAME={A:'Noche',B:'Mañana',C:'Tarde'};
const money=v=>{const n=Number(v)||0;return `${n<0?'−':''}${K.money(Math.abs(n))}`};
const signed=v=>{const n=Number(v)||0;return n>0?`+${K.money(n)}`:money(n)};
const cap=s=>String(s||'').charAt(0).toUpperCase()+String(s||'').slice(1);
const ICO={
  sheet:'<path d="M6 3.5h9l4 4V20a.5.5 0 0 1-.5.5h-12A.5.5 0 0 1 6 20z"/><path d="M9 11h7M9 14.5h7M9 18h4"/>',
  photo:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/>',
  box:'<path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/>',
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
    const {data,error}=await db.from('tienda_planillas').select('id, employee_id, employee_name, shift_date, shift_code, counts, rendible, brinks_total, envelope_total, purchases_total, consumption_total, difference, envelope_number, data, created_at, reviewed_at, reviewed_by, review_note, links')
      .eq('company_id',company).gte('shift_date',from).order('shift_date',{ascending:false}).range(0,1499);
    if(error)throw error;
    S.rows=data||[];S.status='ready';S.loadedAt=Date.now();S.message='';
    names();
  }catch(error){
    if(K.missing(error))S.status='missing';else{S.status='error';S.message='No se pudieron leer las planillas. Revisa tu conexión.'}
  }
  K.rerender();renderInbox();
}
// Nombres de los productos del inventario Cigarrillos (si no se pueden leer, se muestra el código).
async function names(){
  const A=window.InventoryApi,company=K.companyId();
  if(!A||!company||Object.keys(S.names).length)return;
  try{
    const inv=((await A.overview(company))?.inventories||[]).find(i=>/cigarr/i.test(`${i.code} ${i.name}`));
    if(!inv)return;
    ((await A.products(inv.id))||[]).forEach(p=>{S.names[String(p.code)]=p.name});
    if(S.open&&K.modalOpen())detail();
  }catch(_e){}
}
const prodName=code=>S.names[code]||`Código ${code}`;
const planned=date=>{
  const store=new Set(K.employees().filter(e=>K.areaOf(e)==='Tienda').map(e=>String(e.id)));
  const seen=new Set();
  return ((K.appState()||{}).plans||[]).filter(p=>p&&p.date===date&&/^[ABC]$/.test(String(p.code||p.shift||'').toUpperCase())&&store.has(String(p.employeeId)))
    .map(p=>({employeeId:String(p.employeeId),code:String(p.code||p.shift).toUpperCase()}))
    .filter(p=>{const k=`${p.employeeId}|${p.code}`;if(seen.has(k))return false;seen.add(k);return true})
    .sort((a,b)=>'BCA'.indexOf(a.code)-'BCA'.indexOf(b.code));
};
function due(date){
  const W=window.WorkerPortalCalc,settings=(K.appState()||{}).settings||{},now=Date.now();
  const ended=[],later=[];
  planned(date).forEach(p=>{const w=W?.shiftWindow?.(date,p.code,settings);(w&&w.end.getTime()>now?later:ended).push(p)});
  return {ended,later};
}
const extraOf=r=>!planned(String(r.shift_date).slice(0,10)).some(p=>p.employeeId===String(r.employee_id)&&p.code===String(r.shift_code).toUpperCase());
const nameOf=r=>K.empById(r.employee_id)?.name||r.employee_name||'Cajera';
const statusOf=r=>{
  if(r.reviewed_at)return ['revisada','info'];
  const d=Number(r.difference)||0,t=C().tone(d);
  return t==='ok'?[d>0?'sobra':'cuadra','ok']:t==='warn'?['diferencia chica','warn']:['revisar','bad'];
};
const rendered=r=>(Number(r.brinks_total)||0)+(Number(r.envelope_total)||0)+(Number(r.purchases_total)||0);
const sales=()=>C().withSales(S.rows,(K.appState()||{}).cigDeliveries);

/* ------------------------------------------------------------ vista */
function render(){
  const root=K.$('planillasTiendaRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  if(!S.date)S.date=K.today();
  const head=`<div class="sx-head"><div><h1>Planillas de tienda</h1><p>Lo que envió cada cajera desde su portal: el saldo de la vitrina, el consumo interno, las compras pagadas con plata de la caja y la caja contra su papel. Toca una planilla para ver las fotos, pasar la diferencia a Faltantes o el saldo al Cuadre de cigarros.</p></div>
    <div class="sx-acts ic-day"><button type="button" class="btn" data-st-day="-1" aria-label="Día anterior">${K.svg(ICO.left)}</button><input type="date" class="field" data-st-date value="${K.esc(S.date)}" max="${K.esc(K.today())}" aria-label="Día"><button type="button" class="btn" data-st-day="1" aria-label="Día siguiente"${S.date>=K.today()?' disabled':''}>${K.svg(ICO.right)}</button></div></div>`;
  if(S.status==='idle'||S.status==='loading'){root.innerHTML=`<div class="sx op ic st">${head}${window.uiSkeleton?.('Cargando planillas…',{tabs:false})||'<div class="sx-card"><p class="op-dim">Cargando…</p></div>'}</div>`;return}
  if(S.status==='missing'){root.innerHTML=`<div class="sx op ic st">${head}<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${K.svg(ICO.sheet)}</span><b>Falta activar la planilla en la base</b>Aplica la migración <code>20270128120000_planilla_tienda.sql</code> en Supabase (después de la de la rendición de isla). Mientras tanto el portal no muestra la planilla y todo lo demás funciona igual.</div></div></div>`;return}
  if(S.status==='error'){root.innerHTML=`<div class="sx op ic st">${head}<div class="sx-card"><p class="op-note op-warn">${K.esc(S.message)} <button type="button" class="btn" data-st-reload>Reintentar</button></p></div></div>`;return}
  const plan=due(S.date),day=C().day(S.rows,plan.ended,S.date),sold=sales();
  const planKeys=new Set(planned(S.date).map(p=>`${p.employeeId}|${p.code}`));
  const sentKeys=new Set(day.list.map(r=>`${r.employee_id}|${String(r.shift_code).toUpperCase()}`));
  const later=plan.later.filter(p=>!sentKeys.has(`${p.employeeId}|${p.code}`));
  const month=S.date.slice(0,7),cons=C().consumption(S.rows,month),consTotal=cons.reduce((t,p)=>t+p.amount,0);
  const cigDay=day.list.map(r=>sold.get(r.id)?.sold).filter(v=>v!=null);
  const kpis=`<div class="sx-kpis">${K.kpi('Planillas del día',`${day.list.length} de ${day.expected||day.list.length}`,day.missing.length?`${K.plural(day.missing.length,'falta','faltan')} por enviar`:later.length?`${K.plural(later.length,'turno','turnos')} más tarde`:day.list.length?'todas enviadas':'nadie de tienda con turno',day.missing.length?'warn':'')}
    ${K.kpi('Diferencia del día',signed(day.diff),`en ${K.plural(day.list.length,'planilla','planillas')}`,day.diff<0?'bad':'')}
    ${K.kpi('Cigarros vendidos',cigDay.length?K.num(cigDay.reduce((t,v)=>t+v,0)):'—',cigDay.length?'según las planillas del día':'falta la planilla anterior para comparar')}
    ${K.kpi('Consumo interno del mes',K.money(consTotal),cons.length?`${K.plural(cons.length,'trabajadora','trabajadoras')} · va a las liquidaciones`:'nadie')}</div>`;
  const rows=day.list.map(r=>{
    const [st,tone]=statusOf(r),s=sold.get(r.id);
    const extra=!planKeys.has(`${String(r.employee_id)}|${String(r.shift_code).toUpperCase()}`);
    const bits=[Number(r.purchases_total)?`compras ${K.money(r.purchases_total)}`:'',Number(r.consumption_total)?`consumo ${K.money(r.consumption_total)}`:''].filter(Boolean).join(' · ');
    return `<tr class="ic-r" data-st-open="${K.esc(r.id)}" data-op-click tabindex="0"><td><b>Turno ${K.esc(r.shift_code)}</b><small>${K.esc(SHIFT_NAME[r.shift_code]||'')}</small></td>
      <td>${K.esc(nameOf(r))}${extra?' <span class="ic-x" title="No estaba en la planificación de ese día">turno extra</span>':''}${bits?`<small class="ic-nv">${K.esc(bits)}</small>`:''}</td>
      <td class="n">${s?.sold==null?'<span class="op-dim">—</span>':K.num(s.sold)}</td>
      <td class="n">${K.money(r.rendible)}${r.data?.rendible_photo?` <span class="ic-cam" title="Con foto del papel">${K.svg(ICO.photo)}</span>`:''}</td><td class="n">${K.money(rendered(r))}</td>
      <td class="n ic-d ${C().tone(Number(r.difference)||0)}">${signed(r.difference)}</td><td class="n">${K.chip(st,tone)}</td></tr>`;
  }).join('')+day.missing.map(p=>`<tr class="ic-miss"><td><b>Turno ${K.esc(p.code)}</b><small>${K.esc(SHIFT_NAME[p.code]||'')}</small></td><td>${K.esc(K.nameOf(p.employeeId))}</td><td colspan="4" class="ic-pend">No ha enviado la planilla</td><td class="n">${K.chip('pendiente','warn')}</td></tr>`).join('')
    +later.map(p=>`<tr class="ic-miss"><td><b>Turno ${K.esc(p.code)}</b><small>${K.esc(SHIFT_NAME[p.code]||'')}</small></td><td>${K.esc(K.nameOf(p.employeeId))}</td><td colspan="4">La envía al terminar su turno</td><td class="n">${K.chip('más tarde','info')}</td></tr>`).join('');
  const table=rows?`<div class="sx-tw"><table class="sx-table ic-t"><thead><tr><th>Turno</th><th>Cajera</th><th class="n">Cigarros</th><th class="n">Rendible</th><th class="n">Rindió</th><th class="n">Diferencia</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
    :`<div class="sx-empty">No hay planillas del ${K.esc(K.wdm(S.date))}.</div>`;
  const buys=day.purchases.map(p=>`<div class="ic-nov"><span class="sx-ico info">${K.svg(ICO.box)}</span><div><b>${K.esc(p.supplier)}${p.invoice?` · ${K.esc(p.invoice)}`:''}</b><small>${K.esc(K.money(p.amount))} · ${K.esc(nameOf(p.row))}${p.photo?' · con foto':' · sin foto'}</small></div><button type="button" class="btn" data-st-open="${K.esc(p.row.id)}">Ver</button></div>`).join('');
  const notes=day.list.filter(r=>r.data?.note).map(r=>`<div class="ic-msg"><b>${K.esc(nameOf(r))} · turno ${K.esc(r.shift_code)}</b><span>${K.esc(r.data.note)}</span></div>`).join('');
  const consHtml=cons.length?`<table class="sx-table ic-p"><tbody>${cons.map(p=>`<tr><td>${K.esc(K.empById(p.employeeId)?.name||p.name)}</td><td class="n">${K.plural(p.count,'vez','veces')}</td><td class="n"><b>${K.money(p.amount)}</b></td></tr>`).join('')}</tbody></table>`:`<p class="op-dim">Nadie anotó consumo interno en ${K.esc(K.monthLabel(month))}.</p>`;
  root.innerHTML=`<div class="sx op ic st">${head}${kpis}
    <div class="ic-grid"><div class="sx-card"><div class="sx-ph"><div><h3>${K.esc(cap(K.wdm(S.date)))}</h3><p class="sx-sub">Rindió = Brinks + sobre + compras pagadas, contra el rendible de su papel. Cigarros = lo que vendió según la planilla anterior y lo repuesto.</p></div></div>${table}</div>
    <div class="ic-side"><div class="sx-card"><div class="sx-ph"><div><h3>Compras a proveedor del día</h3><p class="sx-sub">Pagadas con plata de la caja; cuentan como rendido.</p></div></div>${buys||'<p class="op-dim">Sin compras pagadas desde la caja.</p>'}</div>
      ${notes?`<div class="sx-card"><div class="sx-ph"><div><h3>Recados para el turno siguiente</h3></div></div>${notes}</div>`:''}
      <div class="sx-card"><div class="sx-ph"><div><h3>Consumo interno · ${K.esc(K.monthLabel(month))}</h3><p class="sx-sub">Para descontarlo en la liquidación de cada una.</p></div></div>${consHtml}</div></div></div></div>`;
}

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
const countOf=r=>(K.appState()?.cigCounts||[]).find(c=>c&&c.sourceKey===`tienda:${r.id}`)||null;
function detail(){
  const r=S.rows.find(x=>x.id===S.open);
  if(!r){K.closeModal();return}
  const d=r.data||{},diff=Number(r.difference)||0,s=sales().get(r.id);
  const shortKey=`tienda:${r.id}`,short=(window.ShortageModule?.getAll?.()||[]).find(x=>x.sourceKey===shortKey)||null,count=countOf(r);
  const env=C().DENOMS.filter(v=>Number(d.envelope?.[v])>0).map(v=>`<span>${K.money(v)} × ${K.num(d.envelope[v])}</span>`).join('');
  const brinks=(d.brinks||[]).map((b,i)=>`<div class="ic-li">${pic(b.photo,`Comprobante ${b.voucher||i+1}`)}<div><b>${b.voucher?`Comprobante ${K.esc(b.voucher)}`:`Depósito ${i+1}`}</b><small>${K.esc(b.time||'')}</small></div><b class="n">${K.money(b.amount)}</b></div>`).join('')||'<p class="op-dim">Sin depósitos Brinks.</p>';
  const buys=(d.compras||[]).map(c=>`<div class="ic-li">${pic(c.photo,`Factura de ${c.supplier}`)}<div><b>${K.esc(c.supplier)}</b><small>${c.invoice?`Factura ${K.esc(c.invoice)}`:'Sin número'}</small></div><b class="n">${K.money(c.amount)}</b></div>`).join('');
  const cons=(d.consumos||[]).map(c=>`<div class="ic-l"><span>${K.esc(K.empById(c.employee_id)?.name||c.name)}${c.detail?` · <small class="op-dim">${K.esc(c.detail)}</small>`:''}</span><b>${K.money(c.amount)}</b></div>`).join('');
  const ls=(s?.lines?.length?s.lines:Object.entries(r.counts||{}).map(([code,v])=>({code,had:null,added:null,saldo:Number(v)||0,sold:null})))
    .filter(l=>l.had||l.added||l.saldo||l.sold).sort((a,b)=>(b.sold||0)-(a.sold||0)||prodName(a.code).localeCompare(prodName(b.code),'es'));
  const cig=ls.length?`<div class="sx-tw"><table class="sx-table st-cig"><thead><tr><th>Producto</th><th class="n">Había</th><th class="n">Repuso</th><th class="n">Saldo</th><th class="n">Vendió</th></tr></thead><tbody>${ls.map(l=>`<tr${l.sold!=null&&l.sold<0?' class="st-odd"':''}><td>${K.esc(prodName(l.code))}</td><td class="n">${l.had==null?'—':K.num(l.had)}</td><td class="n">${l.added?`+${K.num(l.added)}`:l.added==null?'—':'0'}</td><td class="n">${l.saldo==null?'—':K.num(l.saldo)}</td><td class="n"><b>${l.sold==null?'—':K.num(l.sold)}</b></td></tr>`).join('')}</tbody></table></div>
    ${s?.prev?`<p class="sx-sub">«Había» es el saldo de ${K.esc(nameOf(s.prev))} (turno ${K.esc(s.prev.shift_code)} del ${K.esc(K.dm?K.dm(s.prev.shift_date):String(s.prev.shift_date).slice(5))}); «repuso», las entregas a la vitrina entre las dos planillas.</p>`:'<p class="sx-sub">Es la primera planilla cargada: no hay una anterior para calcular lo vendido.</p>'}`:'<p class="op-dim">Sin saldos.</p>';
  const [st,tone]=statusOf(r);
  K.modal(`<div class="op-mod ic-mod st-mod"><div class="sx-ph"><div><h3>${K.esc(nameOf(r))} · turno ${K.esc(r.shift_code)}</h3><p class="sx-sub">${K.esc(cap(K.wdm(r.shift_date)))} · enviada a las ${K.esc(K.hm(r.created_at))}${extraOf(r)?' · <b class="ic-xt">turno extra: no estaba en la planificación</b>':''}</p></div>${K.chip(st,tone)}</div>
    <div class="ic-sum"><div class="ic-li">${pic(d.rendible_photo,'Papel con el rendible')}<div><b>Rendible</b><small>Según su papel</small></div><b class="n">${K.money(r.rendible)}</b></div>
      <div class="ic-l"><span>Brinks (${(d.brinks||[]).length})</span><b>${K.money(r.brinks_total)}</b></div><div class="ic-l"><span>Sobre${r.envelope_number?` N° ${K.esc(r.envelope_number)}`:''}</span><b>${K.money(r.envelope_total)}</b></div>
      ${Number(r.purchases_total)?`<div class="ic-l"><span>Compras pagadas (${(d.compras||[]).length})</span><b>${K.money(r.purchases_total)}</b></div>`:''}
      <div class="ic-l ic-tot"><span>Diferencia</span><b class="ic-d ${C().tone(diff)}">${K.esc(C().diffText(diff,K.money))}</b></div></div>
    <h4>Cigarros y vapers${s?.sold!=null?` · vendió ${K.num(s.sold)}`:''}</h4>${cig}
    <h4>Depósitos Brinks</h4>${brinks}
    ${env?`<h4>Sobre</h4><div class="ic-env">${env}</div>`:''}
    ${buys?`<h4>Compras a proveedor</h4>${buys}`:''}
    ${cons?`<h4>Consumo interno · ${K.money(r.consumption_total)}</h4>${cons}`:''}
    ${d.note?`<h4>Para la que entra</h4><p class="ic-note">${K.esc(d.note)}</p>`:''}
    <label class="sx-f"><span>Nota de la revisión</span><textarea class="field" data-st-note rows="2" maxlength="400" placeholder="Ej.: conversado con ella, lo repone el viernes">${K.esc(r.review_note||'')}</textarea></label>
    ${diff<0?(short?`<p class="op-note">Ya está en Faltantes de caja (${K.esc(short.status||'Pendiente')}).</p>`:`<p class="op-note op-warn">Falta ${K.money(-diff)}. Puedes pasarlo a Faltantes de caja para hacerle seguimiento.</p>`):''}
    ${count?'<p class="op-note">El saldo ya está en el Cuadre de cigarros como conteo de la vitrina.</p>':''}
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cerrar</button>
      ${Object.keys(r.counts||{}).length&&!count?`<button type="button" class="btn" data-st-count="${K.esc(r.id)}"${S.busy?' disabled':''}>Pasar al cuadre de cigarros</button>`:''}
      ${diff<0&&!short?`<button type="button" class="btn" data-st-short="${K.esc(r.id)}"${S.busy?' disabled':''}>Pasar a faltantes</button>`:''}
      <button type="button" class="btn primary" data-st-review="${K.esc(r.id)}" data-v="${r.reviewed_at?'0':'1'}"${S.busy?' disabled':''}>${r.reviewed_at?'Volver a pendiente':'Marcar revisada'}</button></div></div>`,{wide:true,label:'Planilla de tienda'});
}
async function openDetail(id){
  S.open=id;detail();
  const r=S.rows.find(x=>x.id===id);if(!r)return;
  const d=r.data||{};
  const paths=[d.rendible_photo,...(d.brinks||[]).map(b=>b.photo),...(d.compras||[]).map(c=>c.photo)].filter(Boolean);
  if(paths.some(p=>!S.urls[p])){await photoUrls(paths);if(S.open===id&&K.modalOpen())detail()}
}

/* ------------------------------------------------------------ acciones */
async function review(id,patch){
  const db=K.client(),company=K.companyId();
  const {data,error}=await db.rpc('tienda_planilla_review',{p_company_id:company,p_id:id,p_patch:patch,p_by:K.who()});
  if(error)throw error;
  const r=S.rows.find(x=>x.id===id);
  if(r&&data){r.reviewed_at=data.reviewed_at;r.review_note=data.review_note;r.links=data.links||r.links}
  return data;
}
async function run(fn){
  if(S.busy)return;
  S.busy='1';
  try{await fn()}catch(error){K.toast(K.missing(error)?'Falta la migración de la planilla de tienda.':(error?.message||'No se pudo guardar.'))}
  S.busy='';
  if(S.open&&K.modalOpen())detail();
  K.rerender();renderInbox();
}
function noteValue(){return document.querySelector('.op-ov [data-st-note]')?.value??null}
function toShortage(id){
  const r=S.rows.find(x=>x.id===id),M=window.ShortageModule;
  if(!r||!M)return;
  const diff=Number(r.difference)||0;if(diff>=0)return;
  const key=`tienda:${r.id}`;
  if(M.getAll().some(x=>x.sourceKey===key))return K.toast('Ese faltante ya está registrado');
  run(async()=>{
    const now=new Date().toISOString(),sid=K.newId('sh');
    M.add({id:sid,date:String(r.shift_date).slice(0,10),shift:r.shift_code,employeeId:r.employee_id,status:'Pendiente',
      notes:`Planilla de tienda del turno ${r.shift_code}: rendible ${K.money(r.rendible)}, rindió ${K.money(rendered(r))} (Brinks ${K.money(r.brinks_total)} + sobre ${K.money(r.envelope_total)}${Number(r.purchases_total)?` + compras ${K.money(r.purchases_total)}`:''}).`,
      fileName:'',createdAt:now,updatedAt:now,amount:-diff,reason:'Diferencia de planilla de tienda',source:'store-sheet',sourceKey:key},{prepend:true,save:false});
    if(typeof window.persistCashShortages==='function'&&typeof window.financeStore==='function')window.persistCashShortages(window.financeStore());else K.save();
    const note=noteValue();
    await review(id,note!==null?{shortage_id:sid,note}:{shortage_id:sid});
    K.toast(`Faltante de ${K.money(-diff)} registrado`);
  });
}
function toCount(id){
  const r=S.rows.find(x=>x.id===id);
  if(!r)return;
  if(countOf(r))return K.toast('Ese saldo ya está en el cuadre');
  run(async()=>{
    const c={...C().toCount(r,K.newId('cc')),by:K.who(),createdAt:new Date().toISOString()};
    K.list('cigCounts').push(c);K.save();
    await review(id,{count_id:c.id});
    K.toast('Saldo pasado al Cuadre de cigarros');
  });
}
function toggleReview(id,v){
  run(async()=>{
    const note=noteValue(),patch={reviewed:v==='1'};
    if(note!==null)patch.note=note;
    await review(id,patch);
    K.toast(v==='1'?'Planilla revisada':'Planilla pendiente otra vez');
  });
}

/* ------------------------------------------------------------ bandeja */
function renderInbox(){
  const box=K.$('tiendaInboxCard');if(!box)return;
  if(!K.isAdmin()||S.status!=='ready'||!C()){box.innerHTML='';return}
  const t=K.today(),y=K.addDays(t,-1);
  const open=S.rows.filter(r=>!r.reviewed_at&&(Number(r.difference)||0)<-5000&&r.shift_date>=K.addDays(t,-7));
  const miss=C().day(S.rows,due(y).ended,y).missing;
  if(!open.length&&!miss.length){box.innerHTML='';return}
  const parts=[open.length?`${K.plural(open.length,'planilla','planillas')} con faltante por revisar`:'',miss.length?`${K.plural(miss.length,'cajera','cajeras')} sin planilla ayer`:''].filter(Boolean);
  box.innerHTML=`<div class="sx"><button type="button" class="ic-inbox" data-st-go><span class="sx-ico ${open.length?'bad':'warn'}">${K.svg(ICO.sheet)}</span><span><b>Tienda: ${K.esc(parts.join(' · '))}</b><small>Abrir Planillas de tienda</small></span></button></div>`;
}
function initInbox(){
  document.addEventListener('click',e=>{const b=e.target.closest('[data-st-go]');if(b){if(S.date!==K.today())S.date=K.today();K.go('planillasTienda')}});
  const tryLoad=()=>{if(K.isAdmin()&&K.client()&&K.companyId()&&S.status==='idle')load()};
  setTimeout(tryLoad,2600);
}

K.view('planillasTienda',{
  render,
  open(){load()},
  click(t){
    if(t.dataset.stDay){const n=Number(t.dataset.stDay);const d=K.addDays(S.date||K.today(),n);if(d<=K.today()){S.date=d;render()}return}
    if(t.hasAttribute('data-st-reload'))return load(true);
    if(t.dataset.stOpen)return openDetail(t.dataset.stOpen);
  },
  change(t){if(t.hasAttribute('data-st-date')&&/^\d{4}-\d{2}-\d{2}$/.test(t.value)){S.date=t.value>K.today()?K.today():t.value;render()}},
  key(e){const tr=e.target.closest?.('tr[data-st-open]');if(tr&&(e.key==='Enter'||e.key===' ')){e.preventDefault();openDetail(tr.dataset.stOpen)}},
  modalClick(t){
    if(t.dataset.stShort)return toShortage(t.dataset.stShort);
    if(t.dataset.stCount)return toCount(t.dataset.stCount);
    if(t.dataset.stReview)return toggleReview(t.dataset.stReview,t.dataset.v);
  }
});
initInbox();
window.StoreSheetModule={state:S,load};
})();
