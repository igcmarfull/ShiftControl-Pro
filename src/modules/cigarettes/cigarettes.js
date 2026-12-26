(function(){
'use strict';

/* Cuadre de cigarros (vista «cigarros», solo administrador). Cada entrega de cartones a la vitrina se anota (quién
   recibe y cuántos de cada uno) y, al contar la vitrina, se cuadra: había + entregado − vendido por el POS =
   debería haber, contra lo contado. Las ventas salen de sales_history (inventario Cigarrillos), las mismas que
   llena «Importar ventas». Sin migración: entregas y conteos se guardan en state.cigDeliveries y state.cigCounts.
   Con la migración 20270102120000 a quien recibe le llega al portal «Te entregaron cigarros · Recibí conforme»
   (portal_items «uniform» con data.type «cigarros», para no tocar la base); sin ella, se marca «firmó en papel».
   Cálculos en cigarettes-calc.js. */

const K=window.OpsKit;
const C=()=>window.CigarCalc;
const S={status:'idle',message:'',inv:null,products:[],sales:[],sel:null,form:null,error:'',busy:false,synced:0,loadedAt:0};
const PAGE=1000;

/* ------------------------------------------------------------ datos */
async function load(force,maxAge=60000){
  if(!force&&S.status==='ready'&&Date.now()-S.loadedAt<maxAge)return;
  if(S.status==='loading')return;
  const company=K.companyId(),db=K.client(),A=window.InventoryApi;
  if(!company||!db||!A){S.status='error';S.message='Sin conexión con el servidor.';return K.rerender()}
  if(S.status!=='ready')S.status='loading';
  K.rerender();
  try{
    const overview=await A.overview(company);
    const inv=(overview?.inventories||[]).find(i=>i.active&&/cigarr/i.test(`${i.code} ${i.name}`));
    if(!inv){S.status='missing';return}
    const prods=((await A.products(inv.id))||[]).filter(p=>p.active);
    const counts=C().compute(K.appState()||{},{}).counts;
    let since=K.addDays(K.today(),-90);
    if(counts[0]){const first=K.addDays(C().salesThrough(counts[0]),1);if(first<since)since=first}
    const rows=[];
    for(let from=0;;from+=PAGE){
      const r=await db.from('sales_history').select('sold_on, pos_code, qty, amount').eq('company_id',company).eq('inventory_id',inv.id).gte('sold_on',since).order('sold_on',{ascending:true}).range(from,from+PAGE-1);
      if(r.error)throw r.error;
      rows.push(...(r.data||[]));
      if((r.data||[]).length<PAGE)break;
    }
    S.inv=inv;
    S.products=prods.map(p=>({code:String(p.code),name:p.name,factor:Number(p.receive_factor)>1?Number(p.receive_factor):10}));
    S.sales=rows.map(r=>({...r,pos_code:String(r.pos_code)}));
    S.status='ready';S.loadedAt=Date.now();S.message='';
  }catch(error){
    S.status=K.missing(error)?'missing':'error';
    S.message=K.missing(error)?'':'No se pudieron cargar las ventas. Revisa tu conexión e inténtalo de nuevo.';
  }finally{K.rerender();renderInbox()}
}
const result=()=>C().compute(K.appState()||{},{products:S.products,sales:S.sales});
const quiebre=res=>C().stockout(res||result(),{sales:S.sales,today:K.today(),products:S.products});
const rate=v=>v.toLocaleString('es-CL',{maximumFractionDigits:1});
const whenChip=r=>r.when==='zero'?K.chip('en 0','bad'):r.when==='today'?K.chip('se acaba hoy','bad'):r.when==='tomorrow'?K.chip('se acaba mañana','warn'):K.chip(`se acaba en ${r.inDays} días`,'warn');
const prodName=code=>S.products.find(p=>p.code===String(code))?.name||`Código ${code}`;
const shortName=name=>String(name).replace(/^cigarr(illo|o)s?\s+/i,'');
const when=r=>`${K.wdm(r.date)}${r.time?` · ${r.time}`:''}`;
const cart=n=>`${K.num(n)} ${n===1?'cartón':'cartones'}`;

/* ------------------------------------------------------------ dibujo */
function current(res){
  if(S.sel&&S.sel!=='open'){const w=res.closed.find(x=>x.end.id===S.sel);if(w)return w}
  if(S.sel==='open'&&res.open)return res.open;
  // Recién contado (sin entregas ni ventas nuevas): se muestra el último cuadre cerrado.
  if(res.open&&!res.open.deliveries.length&&!res.open.rows.some(r=>r.sold)&&res.closed[0])return res.closed[0];
  return res.open||res.closed[0]||null;
}
function verdict(diff,money){
  if(!diff)return K.chip('cuadra','ok');
  return diff<0?K.chip(`faltan ${K.num(-diff)}`,'bad'):K.chip(`sobran ${K.num(diff)}`,'warn');
}
const n=v=>v<0?`−${K.num(-v)}`:K.num(v);
const signed=v=>v<0?`−${K.money(-v)}`:v>0?`+${K.money(v)}`:K.money(0);
function tabs(res,w){
  const items=[];
  if(res.open)items.push(`<button type="button" class="cg-tab${w===res.open?' on':''}" data-cg-sel="open"><b>En curso</b><small>desde ${K.esc(K.dm(res.open.start.date))}</small></button>`);
  res.closed.slice(0,8).forEach(x=>{
    const t=x.totals;
    items.push(`<button type="button" class="cg-tab${w===x?' on':''}" data-cg-sel="${K.esc(x.end.id)}"><b>${K.esc(K.dm(x.start.date))} → ${K.esc(K.dm(x.end.date))}</b><small class="${t.diff<0?'bad':t.diff>0?'warn':'ok'}">${t.diff<0?`faltan ${K.num(-t.diff)} · ${K.money(-t.money)}`:t.diff>0?`sobran ${K.num(t.diff)}`:'cuadró'}</small></button>`);
  });
  return items.length>1?`<div class="cg-tabs" role="tablist" aria-label="Cuadres">${items.join('')}</div>`:'';
}
function flow(w){
  const t=w.totals,closed=Boolean(w.end);
  const box=(label,value,sub,tone='')=>`<div class="cg-box ${tone}"><small>${label}</small><b>${value}</b><span>${sub}</span></div>`;
  const op=s=>`<i class="cg-op" aria-hidden="true">${s}</i>`;
  const sold=w.salesTo&&w.salesTo>=w.salesFrom?`${K.esc(K.dm(w.salesFrom))} al ${K.esc(K.dm(w.salesTo))}`:'sin ventas todavía';
  const last=closed
    ?box('Contaste',K.num(t.counted),t.diff?`${t.diff<0?`faltan ${K.num(-t.diff)}`:`sobran ${K.num(t.diff)}`} · ${signed(t.money)}`:'cuadra justo',t.diff<0?'bad':t.diff>0?'warn':'ok')
    :`<button type="button" class="cg-box cg-cta" data-cg-count><small>Para cerrar</small><b>Contar</b><span>la vitrina y ver si cuadra</span></button>`;
  return `<div class="cg-flow">${box('Había en la vitrina',K.num(t.had),`contado el ${K.esc(when(w.start))}`)}${op('+')}
    ${box('Entregaste',K.num(t.delivered),`${cart(t.cartons)} en ${K.plural(w.deliveries.length,'entrega','entregas')}`,'info')}${op('−')}
    ${box('Vendió el POS',K.num(t.sold),sold)}${op('=')}
    ${box(closed?'Debería haber':'Debería haber ahora',n(t.expected),'cajetillas en la vitrina')}${op('→')}${last}</div>`;
}
function table(w){
  const closed=Boolean(w.end);
  const head=`<tr><th>Producto</th><th class="op-n">Había</th><th class="op-n">Entregado</th><th class="op-n">Vendido POS</th><th class="op-n">${closed?'Debería haber':'Debería haber ahora'}</th>${closed?'<th class="op-n">Contado</th><th class="op-n">Cuadre</th><th class="op-n">En plata</th>':''}</tr>`;
  const rows=w.rows.map(r=>`<tr><td><b>${/^cigarr/i.test(r.name)?`<span class="cg-pre">${K.esc(r.name.split(' ')[0])} </span>${K.esc(shortName(r.name))}`:K.esc(r.name)}</b><small class="cg-sub">${r.price?`${K.money(r.price)} la cajetilla`:'sin precio en el POS'}</small></td>
    <td class="op-n">${K.num(r.had)}</td><td class="op-n cg-in">${r.delivered?`+${K.num(r.delivered)}${r.cartons?` <small>(${K.num(r.cartons)} cart.)</small>`:''}`:'—'}</td><td class="op-n cg-dim">${r.sold?`−${K.num(r.sold)}`:'—'}</td>
    <td class="op-n"><b class="${!closed&&r.expected<0?'cg-neg':''}">${n(r.expected)}</b></td>
    ${closed?`<td class="op-n"><b>${K.num(r.counted)}</b></td><td class="op-n">${verdict(r.diff)}</td><td class="op-n"><b class="${r.money<0?'cg-neg':r.money>0?'cg-pos':''}">${signed(r.money)}</b></td>`:''}</tr>`).join('');
  const t=w.totals;
  const foot=w.rows.length?`<tfoot><tr><td>Total cajetillas</td><td class="op-n">${K.num(t.had)}</td><td class="op-n">+${K.num(t.delivered)}</td><td class="op-n">−${K.num(t.sold)}</td><td class="op-n">${n(t.expected)}</td>${closed?`<td class="op-n">${K.num(t.counted)}</td><td class="op-n">${verdict(t.diff)}</td><td class="op-n"><b class="${t.money<0?'cg-neg':t.money>0?'cg-pos':''}">${signed(t.money)}</b></td>`:''}</tr></tfoot>`:'';
  const neg=!closed&&w.rows.some(r=>r.expected<0)?'<p class="op-note op-warn">Un número negativo quiere decir que el POS vendió más de lo que había más lo entregado: falta anotar una entrega o el conteo anterior quedó corto.</p>':'';
  const split=closed&&(t.short||t.over)?`<p class="op-note">${t.short?`Faltan ${K.plural(t.short,'cajetilla','cajetillas')} (${K.money(t.shortMoney)})`:''}${t.short&&t.over?' y ':''}${t.over?`sobran ${K.plural(t.over,'cajetilla','cajetillas')} (${K.money(t.overMoney)})`:''}.${t.over?' Una sobra suele ser una venta que no pasó por el POS o un conteo anterior corto.':''}</p>`:'';
  return `<div class="op-tw"><table class="op-t cg-t"><thead>${head}</thead><tbody>${rows||`<tr><td colspan="${closed?8:5}" class="op-dim">Sin movimientos en este cuadre.</td></tr>`}</tbody>${foot}</table></div>${neg}${split}`;
}
function signChip(d){
  if(!d.employeeId)return '<span class="op-dim">a la vitrina</span>';
  if(d.signedAt)return K.chip(d.signedVia==='papel'?'firmó en papel':'firmó en el portal','ok');
  return K.chip('sin firmar','warn');
}
function deliveriesHtml(list){
  if(!list.length)return '<p class="op-dim">Todavía no hay entregas en este cuadre.</p>';
  return list.slice().reverse().map(d=>{
    const total=(d.items||[]).reduce((s,it)=>s+C().delQty(it),0),cartons=(d.items||[]).reduce((s,it)=>s+(Number(it.cartons)||0),0);
    const what=(d.items||[]).map(it=>`${it.cartons?`${K.num(it.cartons)} ${K.esc(shortName(prodName(it.code)))}`:''}${it.packs?`${it.cartons?' + ':''}${K.num(it.packs)} suelt.${it.cartons?'':` ${K.esc(shortName(prodName(it.code)))}`}`:''}`).join(' · ');
    return `<button type="button" class="cg-row" data-cg-del="${K.esc(d.id)}"><span class="cg-when"><b>${K.esc(K.wdm(d.date))}</b><small>${K.esc(d.time||'')}</small></span>
      <span class="cg-what"><b>${cartons?cart(cartons):K.plural(total,'cajetilla','cajetillas')}</b> <span class="op-dim">· ${what}</span><small>${d.employeeId?`Recibió ${K.esc(K.nameOf(d.employeeId))}`:'Sin persona'} · ${K.plural(total,'cajetilla','cajetillas')}</small></span>${signChip(d)}</button>`;
  }).join('');
}
function countsHtml(res){
  const list=res.counts.slice().reverse().slice(0,8);
  if(!list.length)return '';
  return list.map(c=>{
    const total=Object.values(c.counts||{}).reduce((s,v)=>s+(Number(v)||0),0);
    return `<button type="button" class="cg-row" data-cg-cnt="${K.esc(c.id)}"><span class="cg-when"><b>${K.esc(K.wdm(c.date))}</b><small>${K.esc(c.time||'')}</small></span><span class="cg-what"><b>${K.plural(total,'cajetilla','cajetillas')}</b><small>${c.moment==='open'?'antes de abrir':'al cierre'} · ${K.esc(c.by||'')}</small></span></button>`;
  }).join('');
}
function alertCard(res){
  const q=quiebre(res);
  if(!q.rows.length)return '';
  const zero=q.rows.filter(r=>r.when==='zero').length,soon=q.rows.length-zero;
  const rows=q.rows.slice(0,8).map(r=>`<div class="cg-al"><span class="cg-what"><b>${K.esc(r.name)}</b><small>${r.left>0?`quedan ~${K.num(r.left)}`:'en 0 según el cuadre'}${r.rate?` · vende ${rate(r.rate)} al día`:''}</small></span>${whenChip(r)}</div>`).join('');
  const more=q.rows.length>8?`<p class="op-dim">y ${K.plural(q.rows.length-8,'producto más','productos más')}.</p>`:'';
  return `<div class="sx-card cg-alert"><div class="sx-ph"><div><h3>Se están quedando sin stock</h3><p class="sx-sub">Lo que debería haber (último conteo + entregas − ventas del POS) contra lo que vende cada uno al día.${q.gap?` Faltan ventas del POS de ${K.plural(q.gap,'día','días')}: se descontó lo que se habría vendido.`:''}</p></div><button type="button" class="btn primary" data-cg-refill>${K.svg(K.ICON.plus)}Entregar ${q.rows.length===1?'este':`estos ${q.rows.length}`}</button></div>
    <p class="op-note op-warn"><b>${[zero?`${K.plural(zero,'producto','productos')} en 0`:'',soon?`${K.plural(soon,'se acaba','se acaban')} en 3 días o menos`:''].filter(Boolean).join(' · ')}</b>${q.lostPerDay?` · cada día en 0 se dejan de vender ≈ ${K.money(q.lostPerDay)}`:''}</p>
    <div class="cg-als">${rows}</div>${more}</div>`;
}
function render(){
  const root=K.$('cigarrosRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const acts=`<div class="sx-acts"><button type="button" class="btn" data-cg-count${S.status==='ready'?'':' disabled'}>${K.svg(K.ICON.box)}Contar vitrina</button><button type="button" class="btn primary" data-cg-new${S.status==='ready'?'':' disabled'}>${K.svg(K.ICON.plus)}Entregar cartones</button></div>`;
  const head=`<div class="sx-head"><div><h1>Cuadre de cigarros</h1><p>Lo que entregas a la vitrina contra lo que vende el POS. Anota cada entrega de cartones y cuenta la vitrina: la app suma lo que había y lo entregado, resta lo vendido y te dice cuántas cajetillas faltan o sobran.</p></div>${acts}</div>`;
  if(S.status==='idle'||S.status==='loading'){root.innerHTML=`<div class="sx op cg">${head}${window.uiSkeleton?.('Cargando ventas de cigarros…',{tabs:false})||'<div class="sx-card"><p class="op-dim">Cargando…</p></div>'}</div>`;return}
  if(S.status==='missing'){root.innerHTML=`<div class="sx op cg">${head}<div class="sx-card"><div class="sx-empty">Para cuadrar se necesita el inventario <b>Cigarrillos</b> con sus productos (en Inventarios) y las ventas del POS subidas con «Importar ventas».</div></div></div>`;return}
  if(S.status==='error'){root.innerHTML=`<div class="sx op cg">${head}<div class="sx-card"><p class="op-note op-warn">${K.esc(S.message)} <button type="button" class="btn" data-cg-reload>Reintentar</button></p></div></div>`;return}
  const res=result();
  if(!res.counts.length){
    const p=res.pending.length;
    root.innerHTML=`<div class="sx op cg">${head}<div class="sx-card cg-start"><h3>Empieza contando la vitrina</h3><p>Ese primer conteo es el punto de partida: desde ahí se suman las entregas y se restan las ventas del POS. Cuenta siempre al mismo momento (mejor al cierre del día, porque el POS entrega las ventas por día).</p>
      <button type="button" class="btn primary" data-cg-count>${K.svg(K.ICON.box)}Contar vitrina</button>${p?`<p class="op-note">Hay ${K.plural(p,'entrega anotada','entregas anotadas')} antes del primer conteo: no entran al cuadre.</p>`:''}</div></div>`;
    return;
  }
  const w=current(res);
  const warn=w.missing.length?`<p class="op-note op-warn">No hay ventas de cigarros guardadas del ${K.esc(w.missing.map(K.dm).join(', '))}. Si se vendió esos días, sube el informe del POS con «Importar ventas» y el cuadre se corrige solo.</p>`
    :!w.end?`<p class="op-note">${w.lastSale?`Ventas del POS cargadas hasta el ${K.esc(K.wdm(w.lastSale))}.`:'Todavía no hay ventas del POS después del último conteo.'} Al contar, asegúrate de haber subido el informe del día.</p>`:'';
  root.innerHTML=`<div class="sx op cg">${head}${res.open?alertCard(res):''}${tabs(res,w)}${flow(w)}
    <div class="sx-card"><div class="sx-ph"><div><h3>Por producto <small class="op-dim">en cajetillas</small></h3><p class="sx-sub">Había + entregado − vendido = debería haber${w.end?', y se compara con lo contado':'. Cuenta la vitrina para cerrar el cuadre'}.</p></div></div>${table(w)}${warn}</div>
    <div class="op-two"><div><div class="sx-card"><div class="sx-ph"><div><h3>Entregas de este cuadre</h3><p class="sx-sub">Toca una para verla, marcar la firma en papel o borrarla.</p></div></div><div class="cg-list">${deliveriesHtml(w.deliveries)}</div>${K.portal.note()}</div></div>
      <div><div class="sx-card"><div class="sx-ph"><div><h3>Conteos de la vitrina</h3><p class="sx-sub">Cada conteo cierra un cuadre y abre el siguiente.</p></div></div><div class="cg-list">${countsHtml(res)}</div></div></div></div></div>`;
}

/* ------------------------------------------------------------ productos para las hojas */
function sheetProducts(extra){
  const res=result(),exp=C().expectedNow(res);
  const since=K.addDays(K.today(),-60),sold=new Map();
  S.sales.forEach(r=>{if(r.sold_on>=since)sold.set(r.pos_code,(sold.get(r.pos_code)||0)+(Number(r.qty)||0))});
  const order=K.appState()?.cigOrder;
  if(Array.isArray(order)&&order.length){
    const first=C().ordered(S.products,order,{all:false}),inList=new Set(first.map(p=>p.code));
    const rest=S.products.filter(p=>!inList.has(p.code)&&(S.form?.all||(extra&&extra.has(p.code)))).sort((a,b)=>a.name.localeCompare(b.name,'es'));
    const list=first.concat(rest);
    return {list,exp,hidden:S.products.length-list.length,ordered:true};
  }
  const list=S.products.filter(p=>S.form?.all||sold.get(p.code)||exp.get(p.code)||(extra&&extra.has(p.code)));
  return {list:list.sort((a,b)=>(sold.get(b.code)||0)-(sold.get(a.code)||0)||a.name.localeCompare(b.name,'es')),exp,hidden:S.products.length-list.length,ordered:false};
}
function filterBox(hidden){
  return `<div class="cg-find"><input data-cg-q value="${K.esc(S.form.q||'')}" placeholder="Buscar producto…" aria-label="Buscar producto">${hidden&&!S.form.all?`<button type="button" class="btn" data-cg-all>Ver todos (${K.num(hidden)} más)</button>`:''}</div>`;
}
const match=p=>!S.form.q||p.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').includes(String(S.form.q).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,''));

/* ------------------------------------------------------------ entregar cartones */
const totalText=t=>`${t.marked?`${K.plural(t.marked,'marcado','marcados')} · `:''}${t.cartons?cart(t.cartons):'0 cartones'} · ${K.plural(t.packs,'cajetilla','cajetillas')}`;
function deliveryTotals(){
  const its=Object.entries(S.form.items).map(([code,v])=>({code,cartons:Number(v.cartons)||0,packs:Number(v.packs)||0,factor:S.products.find(p=>p.code===code)?.factor||10}));
  const cartons=its.reduce((s,i)=>s+i.cartons,0),packs=its.reduce((s,i)=>s+i.cartons*i.factor+i.packs,0);
  return {its,cartons,packs,marked:its.filter(i=>i.cartons||i.packs).length};
}
function deliveryForm(){
  const f=S.form;
  const {list,exp,hidden}=sheetProducts(new Set(Object.keys(f.items)));
  const q=new Map(quiebre().rows.map(r=>[r.code,r]));
  const rows=list.filter(match).map(p=>{
    const v=f.items[p.code]||{cartons:0,packs:0},e=exp.get(p.code),a=q.get(p.code),on=(v.cartons||v.packs)>0;
    const info=a?(a.when==='zero'?'<b class="cg-neg">en 0 en la vitrina</b>':`<b class="${a.when==='today'?'cg-neg':'cg-warn'}">${a.when==='today'?'se acaba hoy':a.when==='tomorrow'?'se acaba mañana':`se acaba en ${a.inDays} días`}</b> · quedan ~${K.num(a.left)}`)
      :e===undefined?'sin conteo todavía':`debería haber ${n(e)} en la vitrina`;
    return `<div class="cg-line${on?' on':''}"><button type="button" class="cg-chk${on?' on':''}" data-cg-tick="${K.esc(p.code)}" aria-pressed="${on}" aria-label="Entregar ${K.esc(p.name)}">${on?K.svg(K.ICON.ok):''}</button><div class="cg-ln"><b>${K.esc(p.name)}</b><small>${info}${p.factor!==10?` · cartón de ${K.num(p.factor)}`:''}</small></div>
      <div class="cg-step"><button type="button" data-cg-step="${K.esc(p.code)}" data-d="-1" aria-label="Un cartón menos de ${K.esc(p.name)}">−</button><input data-cg-c="${K.esc(p.code)}" value="${v.cartons||''}" placeholder="0" inputmode="numeric" aria-label="Cartones de ${K.esc(p.name)}"><button type="button" data-cg-step="${K.esc(p.code)}" data-d="1" aria-label="Un cartón más de ${K.esc(p.name)}">+</button></div>
      <label class="cg-loose"><input data-cg-p="${K.esc(p.code)}" value="${v.packs||''}" placeholder="0" inputmode="numeric" aria-label="Cajetillas sueltas de ${K.esc(p.name)}"><small>sueltas</small></label></div>`;
  }).join('');
  const t=deliveryTotals(),zero=list.filter(p=>q.get(p.code)?.when==='zero').length;
  return `<h3>Entregar cartones</h3><p>Marca con el ticket lo que repones: cada ticket es 1 cartón (con − y + cambias la cantidad). Se suma a lo que debería haber en la vitrina${K.portal.status==='missing'?'':' y a quien recibe le llega al portal para firmar'}.</p>
    <div class="sx-grid3"><label class="sx-f">Recibe<select data-f="employeeId">${K.empOptions(f.employeeId,{blank:'Nadie en particular (a la vitrina)'})}</select></label>
      <label class="sx-f">Fecha<input type="date" data-f="date" value="${K.esc(f.date)}"></label><label class="sx-f">Hora<input type="time" data-f="time" value="${K.esc(f.time)}"></label></div>
    ${filterBox(hidden)}<div class="cg-bulk">${zero?`<button type="button" class="btn" data-cg-mark="zero">Marcar los en 0 (${K.num(zero)})</button>`:''}${q.size>zero?`<button type="button" class="btn" data-cg-mark="alert">Marcar los que se acaban (${K.num(q.size)})</button>`:''}<button type="button" class="btn" data-cg-mark="all">Marcar todos</button><button type="button" class="btn" data-cg-mark="none">Ninguno</button></div>
    <div class="cg-lines">${rows||'<p class="op-dim">No hay productos que coincidan.</p>'}</div>
    <div class="sx-err">${K.esc(S.error)}</div>
    <div class="sx-mod-acts"><span class="cg-total" data-cg-total>${totalText(t)}</span><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-cg-save${S.busy?' disabled':''}>${S.busy?'Guardando…':'Guardar entrega'}</button></div>`;
}
async function saveDelivery(){
  const f=S.form,t=deliveryTotals();
  const items=t.its.filter(i=>i.cartons>0||i.packs>0).map(i=>({code:i.code,cartons:i.cartons,packs:i.packs,factor:i.factor,qty:i.cartons*i.factor+i.packs}));
  if(!items.length){S.error='Anota al menos un cartón o una cajetilla.';return show()}
  const d={id:K.newId('cd'),date:f.date||K.today(),time:f.time||'',employeeId:f.employeeId||'',items,by:K.who(),createdAt:new Date().toISOString()};
  K.list('cigDeliveries').push(d);K.save();
  S.sel='open';S.busy=true;show();
  let sent=null;
  if(d.employeeId){
    const what=items.map(i=>`${i.cartons?`${i.cartons} cart.`:''}${i.packs?`${i.cartons?' + ':''}${i.packs} suelt.`:''} ${shortName(prodName(i.code))}`).join(' · ');
    sent=await K.portal.save({kind:'uniform',ref:d.id,employee_id:String(d.employeeId),title:`Te entregaron cigarros: ${t.cartons?cart(t.cartons):K.plural(t.packs,'cajetilla','cajetillas')}`,
      body:`${what}. Entregados por ${K.who()} el ${K.wdm(d.date)}${d.time?` a las ${d.time}`:''}.`,data:{type:'cigarros',items},ack_required:true});
  }
  S.busy=false;K.closeModal();render();
  K.toast(sent?'Entrega anotada: le llegó al portal para firmar':'Entrega anotada');
}
function deliveryView(){
  const d=K.list('cigDeliveries').find(x=>x.id===S.form.id);if(!d)return '<p>No encontrada.</p>';
  const rows=(d.items||[]).map(it=>`<tr><td>${K.esc(prodName(it.code))}</td><td class="op-n">${it.cartons?cart(it.cartons):'—'}</td><td class="op-n">${it.packs?K.num(it.packs):'—'}</td><td class="op-n"><b>${K.num(C().delQty(it))}</b></td></tr>`).join('');
  return `<h3>Entrega del ${K.esc(when(d))}</h3><p>${d.employeeId?`Recibió ${K.esc(K.nameOf(d.employeeId))}`:'Sin persona (a la vitrina)'} · anotó ${K.esc(d.by||'')}. ${d.signedAt?`Firmó ${d.signedVia==='papel'?'en papel':'en el portal'} el ${K.esc(K.dmy(String(d.signedAt).slice(0,10)))}.`:d.employeeId?'Todavía sin firmar.':''}</p>
    <div class="op-tw"><table class="op-t"><thead><tr><th>Producto</th><th class="op-n">Cartones</th><th class="op-n">Sueltas</th><th class="op-n">Cajetillas</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="sx-mod-acts"><button type="button" class="btn rq-no" data-cg-rm style="margin-right:auto">Borrar entrega</button>${d.employeeId&&!d.signedAt?'<button type="button" class="btn" data-cg-paper>Firmó en papel</button>':''}<button type="button" class="btn" data-op-close>Cerrar</button></div>`;
}

/* ------------------------------------------------------------ contar vitrina */
const countTotal=()=>K.plural(Object.values(S.form?.counts||{}).reduce((s,v)=>s+Math.max(0,Math.round(K.parseNum(v)||0)),0),'cajetilla contada','cajetillas contadas');
function countForm(){
  const f=S.form;
  const {list,hidden,ordered}=sheetProducts(new Set(Object.keys(f.counts)));
  const rows=list.filter(match).map(p=>`<div class="cg-line"><div class="cg-ln"><b>${K.esc(p.name)}</b></div><label class="cg-cnt"><input data-cg-n="${K.esc(p.code)}" value="${K.esc(f.counts[p.code]??'')}" placeholder="0" inputmode="numeric" aria-label="Cajetillas de ${K.esc(p.name)} en la vitrina"><small>cajetillas</small></label></div>`).join('');
  return `<h3>Contar vitrina</h3><p>Cuenta las cajetillas de cada producto que hay en la vitrina. Aquí no se muestra lo esperado, para que el conteo sea limpio. Lo que dejes vacío cuenta como 0.</p>
    <div class="sx-grid3"><label class="sx-f">Fecha<input type="date" data-f="date" value="${K.esc(f.date)}"></label><label class="sx-f">Hora<input type="time" data-f="time" value="${K.esc(f.time)}"></label>
      <label class="sx-f">Las ventas del POS de ese día<select data-f="moment">${K.opt([['close','Ya salieron: cuento al cierre'],['open','Van después: cuento antes de abrir']],f.moment)}</select></label></div>
    ${filterBox(hidden)}<div class="cg-bulk"><button type="button" class="btn" data-cg-order>${ordered?'Cambiar el orden de mi planilla':'Ordenar como mi planilla'}</button><span class="op-dim">${ordered?'En el orden de tu planilla. ':''}Con Enter pasas al siguiente.</span></div>
    <div class="cg-lines">${rows||'<p class="op-dim">No hay productos que coincidan.</p>'}</div>
    <div class="sx-err">${K.esc(S.error)}</div>
    <div class="sx-mod-acts"><span class="cg-total" data-cg-ctotal>${countTotal()}</span><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-cg-save-count>Guardar conteo</button></div>`;
}
function saveCount(){
  const f=S.form,counts={};
  Object.entries(f.counts).forEach(([code,v])=>{const n=K.parseNum(v);if(Number.isFinite(n)&&n>0)counts[code]=Math.round(n)});
  const res=result();
  const last=res.counts[res.counts.length-1];
  const c={id:K.newId('cc'),date:f.date||K.today(),time:f.time||'',moment:f.moment==='open'?'open':'close',counts,by:K.who(),createdAt:new Date().toISOString()};
  if(last&&C().stampOf(c)<=C().stampOf(last)){S.error=`Ya hay un conteo del ${when(last)}. El nuevo tiene que ser después.`;return show()}
  K.list('cigCounts').push(c);K.save();
  S.sel=last?c.id:'open';K.closeModal();render();
  if(!last)return K.toast('Conteo guardado: desde aquí empieza el cuadre');
  const w=result().closed.find(x=>x.end.id===c.id),t=w?.totals;
  K.toast(!t||!t.diff?'Cuadre cerrado: cuadra justo':t.diff<0?`Cuadre cerrado: faltan ${K.plural(-t.diff,'cajetilla','cajetillas')} (${K.money(-t.money)})`:`Cuadre cerrado: sobran ${K.plural(t.diff,'cajetilla','cajetillas')}`);
}
function countView(){
  const c=K.list('cigCounts').find(x=>x.id===S.form.id);if(!c)return '<p>No encontrado.</p>';
  const rows=Object.entries(c.counts||{}).sort((a,b)=>prodName(a[0]).localeCompare(prodName(b[0]),'es')).map(([code,n])=>`<tr><td>${K.esc(prodName(code))}</td><td class="op-n"><b>${K.num(n)}</b></td></tr>`).join('');
  return `<h3>Conteo del ${K.esc(when(c))}</h3><p>${c.moment==='open'?'Antes de abrir':'Al cierre'} · contó ${K.esc(c.by||'')}. Borrarlo junta los dos cuadres que separaba.</p>
    <div class="op-tw"><table class="op-t"><thead><tr><th>Producto</th><th class="op-n">Cajetillas</th></tr></thead><tbody>${rows||'<tr><td colspan="2" class="op-dim">Todo en 0.</td></tr>'}</tbody></table></div>
    <div class="sx-mod-acts"><button type="button" class="btn rq-no" data-cg-rm-count style="margin-right:auto">Borrar conteo</button><button type="button" class="btn" data-op-close>Cerrar</button></div>`;
}

/* ------------------------------------------------------------ orden de la planilla */
function orderForm(){
  const f=S.form,by=new Map(S.products.map(p=>[p.code,p]));
  const inList=f.order.filter(c=>by.has(c));
  const rows=inList.map((c,i)=>`<div class="cg-line"><span class="cg-pos">${i+1}</span><div class="cg-ln"><b>${K.esc(by.get(c).name)}</b></div><div class="cg-ord"><button type="button" class="btn" data-cg-mv="${K.esc(c)}" data-d="-1" aria-label="Subir ${K.esc(by.get(c).name)}"${i?'':' disabled'}>↑</button><button type="button" class="btn" data-cg-mv="${K.esc(c)}" data-d="1" aria-label="Bajar ${K.esc(by.get(c).name)}"${i<inList.length-1?'':' disabled'}>↓</button><button type="button" class="btn" data-cg-rmo="${K.esc(c)}" aria-label="Sacar ${K.esc(by.get(c).name)}">✕</button></div></div>`).join('');
  const set=new Set(inList);
  const left=S.products.filter(p=>!set.has(p.code)&&match(p)).sort((a,b)=>a.name.localeCompare(b.name,'es'));
  const add=left.map(p=>`<button type="button" class="cg-add" data-cg-add="${K.esc(p.code)}">${K.svg(K.ICON.plus)}${K.esc(p.name)}</button>`).join('');
  return `<h3>Orden de mi planilla</h3><p>Toca los productos en el mismo orden en que salen en tu planilla de papel. Ese orden se usa al contar y al entregar.</p>
    <div class="op-two cg-order"><div><h4>Mi planilla (${K.num(inList.length)})</h4><div class="cg-lines">${rows||'<p class="op-dim">Todavía vacía: toca los productos de la derecha, de arriba hacia abajo.</p>'}</div></div>
      <div><h4>Toca para agregar al final</h4><div class="cg-find"><input data-cg-q value="${K.esc(f.q||'')}" placeholder="Buscar producto…" aria-label="Buscar producto"></div><div class="cg-lines cg-adds">${add||'<p class="op-dim">Están todos en la planilla.</p>'}</div></div></div>
    <div class="sx-mod-acts">${inList.length?'<button type="button" class="btn rq-no" data-cg-clear style="margin-right:auto">Empezar de cero</button>':''}<button type="button" class="btn" data-cg-back>Volver</button><button type="button" class="btn primary" data-cg-save-order>Guardar orden</button></div>`;
}

/* ------------------------------------------------------------ ventana */
const show=()=>{
  const f=S.form;
  const html=f.kind==='delivery'?deliveryForm():f.kind==='count'?countForm():f.kind==='order'?orderForm():f.kind==='dview'?deliveryView():countView();
  K.modal(html,{wide:true,label:'Cuadre de cigarros'});
};
const nowHM=()=>{const d=new Date();return `${K.pad(d.getHours())}:${K.pad(d.getMinutes())}`};
function openDelivery(codes){
  S.error='';S.busy=false;
  // Los que están en 0 (o los del aviso) parten marcados con 1 cartón.
  const mark=codes||quiebre().rows.filter(r=>r.when==='zero').map(r=>r.code),items={};
  mark.forEach(c=>{items[c]={cartons:1,packs:0}});
  S.form={kind:'delivery',employeeId:'',date:K.today(),time:nowHM(),items,q:'',all:false};show();
}
function openCount(){S.error='';const h=new Date().getHours();S.form={kind:'count',date:K.today(),time:nowHM(),moment:h<12?'open':'close',counts:{},q:'',all:false};show()}
async function syncAcks(force){
  if(!force&&Date.now()-S.synced<20000)return;S.synced=Date.now();
  if(!K.list('cigDeliveries').some(d=>d.employeeId&&!d.signedAt))return;
  const map=await K.portal.items('uniform');if(!map)return;
  let changed=0;
  K.list('cigDeliveries').forEach(d=>{const a=map.get(String(d.id))?.acks?.[0];if(a&&!d.signedAt){d.signedAt=a.acked_at;d.signedVia='portal';changed++}});
  if(changed){K.save();render()}
}

K.view('cigarros',{
  render,
  open(){load();syncAcks()},
  click(t){
    if(t.hasAttribute('data-cg-new'))return openDelivery();
    if(t.hasAttribute('data-cg-refill'))return openDelivery(quiebre().rows.map(r=>r.code));
    if(t.hasAttribute('data-cg-count'))return openCount();
    if(t.hasAttribute('data-cg-reload'))return load(true);
    if(t.dataset.cgSel){S.sel=t.dataset.cgSel;return render()}
    if(t.dataset.cgDel){S.form={kind:'dview',id:t.dataset.cgDel};return show()}
    if(t.dataset.cgCnt){S.form={kind:'cview',id:t.dataset.cgCnt};return show()}
  },
  modalInput(t){
    const f=S.form;if(!f)return;
    if(t.dataset.f)f[t.dataset.f]=t.value;
    if(t.hasAttribute('data-cg-q')){f.q=t.value;const pos=t.selectionStart;show();const el=document.querySelector('.op-ov [data-cg-q]');if(el){el.focus();try{el.setSelectionRange(pos,pos)}catch(_e){}}return}
    if(t.dataset.cgC!==undefined||t.dataset.cgP!==undefined){
      const code=t.dataset.cgC??t.dataset.cgP,n=Math.max(0,Math.round(K.parseNum(t.value)||0));
      f.items[code]=f.items[code]||{cartons:0,packs:0};f.items[code][t.dataset.cgC!==undefined?'cartons':'packs']=n;
      const tt=deliveryTotals(),el=document.querySelector('.op-ov [data-cg-total]');
      if(el)el.textContent=totalText(tt);
      const line=t.closest('.cg-line'),v=f.items[code],on=(v.cartons||v.packs)>0;
      if(line){line.classList.toggle('on',on);const b=line.querySelector('.cg-chk');if(b){b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));b.innerHTML=on?K.svg(K.ICON.ok):''}}
    }
    if(t.dataset.cgN!==undefined){f.counts[t.dataset.cgN]=t.value;const el=document.querySelector('.op-ov [data-cg-ctotal]');if(el)el.textContent=countTotal()}
  },
  modalChange(t){if(t.dataset.f&&S.form)S.form[t.dataset.f]=t.value},
  modalClick(t){
    const f=S.form;
    if(t.dataset.cgStep){const v=f.items[t.dataset.cgStep]||{cartons:0,packs:0};v.cartons=Math.max(0,(Number(v.cartons)||0)+Number(t.dataset.d));f.items[t.dataset.cgStep]=v;show();document.querySelector(`.op-ov [data-cg-step="${CSS.escape(t.dataset.cgStep)}"][data-d="${t.dataset.d}"]`)?.focus();return}
    if(t.hasAttribute('data-cg-all')){f.all=true;return show()}
    if(t.dataset.cgTick){const c=t.dataset.cgTick,v=f.items[c]||{cartons:0,packs:0};f.items[c]=(v.cartons||v.packs)?{cartons:0,packs:0}:{cartons:1,packs:0};show();document.querySelector(`.op-ov [data-cg-tick="${CSS.escape(c)}"]`)?.focus();return}
    if(t.dataset.cgMark){
      const m=t.dataset.cgMark,q=quiebre().rows;
      if(m==='none')f.items={};
      else{const codes=m==='zero'?q.filter(r=>r.when==='zero').map(r=>r.code):m==='alert'?q.map(r=>r.code):sheetProducts(new Set(Object.keys(f.items))).list.filter(match).map(p=>p.code);
        codes.forEach(c=>{const v=f.items[c];if(!v||!(v.cartons||v.packs))f.items[c]={cartons:1,packs:0}})}
      return show();
    }
    if(t.hasAttribute('data-cg-order')){S.back=f;S.form={kind:'order',order:[...(K.appState()?.cigOrder||[])].map(String),q:''};return show()}
    if(t.dataset.cgAdd){f.order.push(t.dataset.cgAdd);show();document.querySelector('.op-ov [data-cg-add]')?.focus();return}
    if(t.dataset.cgRmo){f.order=f.order.filter(c=>c!==t.dataset.cgRmo);return show()}
    if(t.dataset.cgMv){const i=f.order.indexOf(t.dataset.cgMv),j=i+Number(t.dataset.d);if(i>=0&&j>=0&&j<f.order.length){[f.order[i],f.order[j]]=[f.order[j],f.order[i]]}show();document.querySelector(`.op-ov [data-cg-mv="${CSS.escape(t.dataset.cgMv)}"][data-d="${t.dataset.d}"]`)?.focus();return}
    if(t.hasAttribute('data-cg-clear')){f.order=[];return show()}
    if(t.hasAttribute('data-cg-save-order')||t.hasAttribute('data-cg-back')){
      if(t.hasAttribute('data-cg-save-order')){K.appState().cigOrder=f.order.slice();K.save();K.toast(f.order.length?'Orden de la planilla guardado':'Orden de la planilla borrado')}
      S.form=S.back||null;S.back=null;if(S.form){S.form.q='';return show()}return K.closeModal();
    }
    if(t.hasAttribute('data-cg-save'))return saveDelivery();
    if(t.hasAttribute('data-cg-save-count'))return saveCount();
    if(t.hasAttribute('data-cg-paper')){const d=K.list('cigDeliveries').find(x=>x.id===f.id);if(d){d.signedAt=new Date().toISOString();d.signedVia='papel';K.save()}K.closeModal();return render()}
    if(t.hasAttribute('data-cg-rm')){
      const d=K.list('cigDeliveries').find(x=>x.id===f.id);
      if(!window.confirm('¿Borrar esta entrega? El cuadre se vuelve a calcular sin ella.'))return;
      K.appState().cigDeliveries=K.list('cigDeliveries').filter(x=>x.id!==f.id);K.save();
      if(d?.employeeId)K.portal.save({kind:'uniform',ref:d.id,employee_id:String(d.employeeId),title:'Entrega anulada',active:false,ack_required:true});
      K.closeModal();return render();
    }
    if(t.hasAttribute('data-cg-rm-count')){
      if(!window.confirm('¿Borrar este conteo? Los dos cuadres que separaba quedan como uno solo.'))return;
      K.appState().cigCounts=K.list('cigCounts').filter(x=>x.id!==f.id);K.save();S.sel=null;K.closeModal();return render();
    }
  }
});
document.addEventListener('keydown',event=>{
  const t=event.target;
  if(event.key!=='Enter'||!t?.closest?.('.op-ov')||t.dataset?.cgN===undefined)return;
  event.preventDefault();
  const all=[...document.querySelectorAll('.op-ov [data-cg-n]')],next=all[all.indexOf(t)+1];
  if(next){next.focus();next.select?.()}else document.querySelector('.op-ov [data-cg-save-count]')?.focus();
});

/* Aviso en la Bandeja ADMIN: solo lo urgente (en 0, se acaba hoy o mañana). */
function renderInbox(){
  const box=K.$('cigInboxCard');if(!box)return;
  if(!K.isAdmin()||!C()||!K.$('admin-inbox')?.classList.contains('active')){if(!K.isAdmin())box.innerHTML='';return}
  if(S.status!=='ready'){if(S.status==='idle')load(false,600000);box.innerHTML='';return}
  const res=result();
  const rows=res.open?quiebre(res).rows.filter(r=>r.when!=='days'):[];
  if(!rows.length){box.innerHTML='';return}
  const z=rows.filter(r=>r.when==='zero').length,h=rows.filter(r=>r.when==='today').length,m=rows.length-z-h;
  const text=[z?`${K.plural(z,'marca','marcas')} en 0`:'',h?`${K.plural(h,'se acaba','se acaban')} hoy`:'',m?`${K.plural(m,'se acaba','se acaban')} mañana`:''].filter(Boolean).join(' · ');
  box.innerHTML=`<div class="sx"><div class="sx-card cg-inbox"><span class="cg-bang" aria-hidden="true">!</span><span class="cg-what"><b>Cigarros: ${text}</b><small>${K.esc(rows.slice(0,3).map(r=>shortName(r.name)).join(', '))}${rows.length>3?` y ${K.num(rows.length-3)} más`:''}</small></span><button type="button" class="btn" data-cg-go>Ver y reponer</button></div></div>`;
}
function initInbox(){
  const sec=K.$('admin-inbox'),box=K.$('cigInboxCard');if(!sec||!box)return;
  box.addEventListener('click',e=>{if(e.target.closest('[data-cg-go]'))window.showView?.('cigarros')});
  let was=false;
  new MutationObserver(()=>{const a=sec.classList.contains('active');if(a&&!was){if(S.status==='ready')load(false,600000);renderInbox()}was=a}).observe(sec,{attributes:true,attributeFilter:['class']});
  if(sec.classList.contains('active')){was=true;renderInbox()}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initInbox);else initInbox();
window.CigarettesUI={render,load,syncAcks,renderInbox,state:S};
})();
