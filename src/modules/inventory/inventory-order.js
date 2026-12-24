/* Inventarios · Pedido sugerido: arma el pedido a cada proveedor con lo que
   se vendió en la caja los últimos 28 días (sales_history), el stock y el
   mínimo de cada producto, y las recepciones (proveedor y cada cuánto
   llega). No guarda nada ni toca el stock: el pedido se copia o se manda
   por WhatsApp. Es una pestaña de Inventarios (inventory.js la muestra con
   la vista 'ped'); usa las piezas que publica InventoryUI.parts.
   Cálculo en inventory-order-calc.js.
   Además: venta sin quiebres (con los movimientos), días a cubrir (fiestas),
   tope de plata por proveedor, catálogo del proveedor pegado desde su portal
   (state.supplierCatalogs), revisar el carro del portal y comparar lo que
   llegó con el último pedido copiado (state.supplierOrders). Lo que se paga y
   la ganancia los ve solo el administrador. Si algo de esto no se puede leer,
   el pedido se arma como antes. */
(function(){
'use strict';

const Calc=()=>window.InventoryOrderCalc;
const A=()=>window.InventoryApi;
const client=()=>window.ShiftControlAuth?.getClient?.();
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fmt=n=>Number(n||0).toLocaleString('es-CL');
const money=n=>'$'+Math.round(Number(n)||0).toLocaleString('es-CL');
const dec=n=>Number(n||0).toLocaleString('es-CL',{maximumFractionDigits:1});
const pad=n=>String(n).padStart(2,'0');
const todayIso=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
const dm=iso=>iso?`${iso.slice(8,10)}-${iso.slice(5,7)}`:'—';
const DAYS=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const dayName=iso=>`${DAYS[new Date(`${iso}T12:00:00`).getDay()]} ${Number(iso.slice(8))}`;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  wa:'<path d="M4 20l1.3-3.9A8 8 0 1 1 8 18.8z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  warn:'<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  truck:'<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="7" cy="17.5" r="1.7"/><circle cx="17" cy="17.5" r="1.7"/>',
  list:'<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
  cart:'<path d="M3 4h2l2 11h11l2-8H7"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>',
  gift:'<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8c-2-4-6-4-6-1s6 1 6 1 6 2 6-1-4-3-6 1"/>',
  box:'<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>'
};
const COVER_KEY='sc.pedido.cobertura';
const readCover=()=>{try{const v=Number(localStorage.getItem(COVER_KEY));return [7,10,14].includes(v)?v:null}catch(_e){return null}};

const P={status:'idle',error:'',sales:null,sup:null,result:null,filter:'all',loadedAt:0,companyId:null,
  receipts:[],stockEnd:null,cover:readCover(),caps:{},cat:null,cart:null,sel:null};
const appState=()=>window.ShiftControlState?.get?.()||null;
const isAdmin=()=>invState()?.role==='ADMIN';
const catalogs=()=>{const c=appState()?.supplierCatalogs;return c&&typeof c==='object'?c:{}};
const orders=()=>{const c=appState()?.supplierOrders;return c&&typeof c==='object'?c:{}};
function saveState(mut){
  const st=appState();if(!st)return false;
  try{mut(st);window.ShiftControlState?.save?.();return true}catch(_e){return false}
}

function parts(){return window.InventoryUI?.parts||null}
function invState(){return window.InventoryUI?.state||null}

async function salesRows(companyId,from,to){
  const db=client();if(!db)return [];
  const PAGE=1000,out=[];let start=0;
  for(let guard=0;guard<100;guard++){
    const res=await db.from('sales_history').select('sold_on, pos_code, qty, amount').eq('company_id',companyId).gte('sold_on',from).lt('sold_on',to).order('sold_on').range(start,start+PAGE-1);
    if(res.error)throw res.error;
    const list=res.data||[];
    out.push(...list);
    if(list.length<PAGE)break;
    start+=PAGE;
  }
  return out;
}

async function paged(build){
  const PAGE=1000,out=[];let start=0;
  for(let guard=0;guard<60;guard++){
    const res=await build().range(start,start+PAGE-1);
    if(res.error)throw res.error;
    const list=res.data||[];out.push(...list);
    if(list.length<PAGE)break;start+=PAGE;
  }
  return out;
}
/* Stock al cerrar cada día de los últimos 28, por producto, para no contar
   los días agotados. Si no se pueden leer los movimientos, null (el pedido
   usa el promedio de siempre). */
async function stockEnds(companyId,from,today,products){
  const db=client(),T=window.StoreInsightsCalc;
  if(!db||!T?.stockTimeline||!products.length)return null;
  try{
    const since=new Date(`${from}T00:00:00`).toISOString();
    const [moves,applied]=await Promise.all([
      paged(()=>db.from('inv_movements').select('product_id, kind, qty, created_at').eq('company_id',companyId).neq('kind','sale').gte('created_at',since).order('created_at')),
      paged(()=>db.from('inv_sales_lines').select('product_id, sold_on, qty_applied').eq('company_id',companyId).gte('sold_on',from).order('sold_on'))
    ]);
    const to=Calc().addDays(today,-1),out={};
    products.forEach(p=>{out[p.id]=T.stockTimeline({product:p,moves,applied,from,to})});
    return out;
  }catch(_e){return null}
}
const allProducts=()=>{const S=invState();return (S?.overview?.inventories||[]).filter(i=>i.active).flatMap(i=>(S.products[i.id]||[]).map(p=>({...p,inventory_code:i.code,inventory_name:i.name})))};

// La llama inventory.js al abrir la pestaña (después de cargar los productos).
async function load({force}={}){
  const S=invState();if(!S||!Calc())return;
  if(S.companyId!==P.companyId){Object.assign(P,{status:'idle',sales:null,sup:null,result:null,loadedAt:0,companyId:S.companyId})}
  if(!force&&P.status==='ready'&&Date.now()-P.loadedAt<60000){compute();return}
  P.status='loading';P.error='';
  try{
    const today=todayIso();
    const invs=(S.overview?.inventories||[]).filter(i=>i.active);
    const [rows,receipts]=await Promise.all([
      salesRows(S.companyId,Calc().addDays(today,-Calc().WINDOW),today),
      Promise.all(invs.map(i=>A().receipts(i.id,200).catch(()=>[]))).then(list=>list.flat())
    ]);
    P.sales=Calc().salesStats(rows,today);
    P.sup=Calc().suppliers(receipts);
    P.receipts=receipts;
    P.stockEnd=await stockEnds(S.companyId,P.sales.from,today,allProducts());
    const M=window.SupplierModule;
    if(M&&!M.isReady?.()&&typeof M.load==='function'){try{await M.load()}catch(_e){}}
    P.status='ready';P.loadedAt=Date.now();
    compute();
  }catch(error){
    P.status='error';
    P.error=A()?.classify?.(error)?.message||error?.message||'No se pudo armar el pedido.';
  }
}
function compute(){
  const S=invState();if(!S||!P.sales)return;
  P.result=Calc().suggest({products:allProducts(),sales:P.sales,sup:P.sup,today:todayIso(),stockEnd:P.stockEnd,cover:P.cover,
    catalogs:catalogs(),costs:isAdmin()?appState()?.productCosts||{}:{},caps:P.caps});
}
const badge=()=>P.result?P.result.out+P.result.soon:0;

/* --------------------------------------------------------------- vista */
function supplierOf(group){
  const M=window.SupplierModule;
  if(!group.known||!M?.active)return null;
  const key=Calc().norm(group.name);
  return M.active().find(s=>Calc().norm(s.name)===key)||M.active().find(s=>{const n=Calc().norm(s.name);return n&&(key.startsWith(n)||n.startsWith(key))})||null;
}
function waLink(group){
  const s=supplierOf(group);
  const digits=String(s?.phone||'').replace(/\D/g,'');
  const number=digits.length===9?`56${digits}`:digits;
  const company=window.ShiftControlState?.get?.()?.settings?.company||'';
  return `https://wa.me/${number}?text=${encodeURIComponent(Calc().message(group,{company,today:todayIso()}))}`;
}
const STATUS={out:['bad','Agotado'],soon:['warn','Se acaba'],low:['info','Bajo el mínimo'],ok:['','Para cubrir']};
const pct=x=>`${(x*100).toLocaleString('es-CL',{maximumFractionDigits:1})} %`;
function bar(it){
  if(it.status==='out')return `<div class="po-left"><i class="bad" style="width:3%"></i><span class="bad">Agotado</span></div>`;
  if(it.daysLeft===null)return `<div class="po-left"><i class="info" style="width:20%"></i><span>Sin ventas · bajo el mínimo</span></div>`;
  const w=Math.max(4,Math.min(100,it.daysLeft/Math.max(it.coverDays,1)*100));
  const tone=it.status==='soon'?'warn':'ok';
  return `<div class="po-left"><i class="${tone}" style="width:${w.toFixed(0)}%"></i><span class="${it.status==='soon'?'warn':''}">${it.daysLeft<1?'Menos de 1 día':`${dec(it.daysLeft)} día${Math.round(it.daysLeft*10)===10?'':'s'}`}</span></div>`;
}
function order(it){
  const C=Calc();
  return `<b>${esc(it.packs?`${it.packs} ${it.packs===1?it.unit:C.pluralWord(it.unit)} de ${it.factor}`:`${fmt(it.qty)} ${it.qty===1?it.base:C.pluralWord(it.base)}`)}</b>${it.packs?`<small>${fmt(it.qty)} ${C.pluralWord(it.base)}</small>`:''}`;
}
// Venta por día; si hubo quiebres, también la que se ve con ellos.
function rateCell(it){
  if(!it.rate)return '—';
  const fixed=it.rate>it.rateBase+1e-9;
  return `${dec(it.rate)}${fixed?`<small class="po-fix" title="Sin contar ${it.outDays} día${it.outDays===1?'':'s'} que empezó en 0">con quiebres ${dec(it.rateBase)}</small>`:''}`;
}
const refLine=it=>it.ref?`<small class="po-ref">${svg(ICON.list)}${esc(it.refName)} · ${esc(it.ref)}</small>`:'';
function moneyLine(g){
  const admin=isAdmin(),bits=[];
  if(g.value!==null)bits.push(`A precio venta <b>${money(g.value)}</b>`);
  if(admin&&g.pay!==null)bits.push(`Pagas ${g.payAll?'':'~'}<b>${money(g.pay)}</b>`);
  if(admin&&g.profit!==null)bits.push(`Ganas ~<b>${money(g.profit)}</b>${g.profitValue?` (${pct(g.profit/g.profitValue)})`:''}`);
  return bits.join(' · ');
}
function trimNote(g){
  if(!g.trim)return '';
  const t=g.trim;
  if(!t.removed)return `<p class="po-trim ok">El pedido ya está bajo el tope de ${money(t.cap)}.</p>`;
  return `<p class="po-trim ${t.reached?'ok':'warn'}">${t.reached?`Recortado de ${money(t.before)} a ${money(g.pay??g.value)}`:`No alcanza a bajar de ${money(t.cap)}: los agotados guardan una caja`}: se sacaron ${t.removed} caja${t.removed===1?'':'s'} de los que más días alcanzan.</p>`;
}
function receiptBox(g){
  const o=orders()[g.key];if(!o)return '';
  const r=Calc().compareReceipt(o,P.receipts);if(!r)return '';
  const n=Object.keys(o.lines||{}).length;
  if(r.pending)return `<div class="po-rc"><span class="sx-ico">${svg(ICON.box)}</span><div><b>Pedido copiado el ${dm(o.date)}: ${n} producto${n===1?'':'s'}</b><small>Cuando llegue, regístralo en Recepción y aquí se compara con lo pedido.</small></div></div>`;
  const bad=r.rows.length;
  const rows=r.rows.slice(0,8).map(x=>`<li><b>${esc(x.name)}</b> pedido ${fmt(x.ordered)} · llegó ${fmt(x.received)}</li>`).join('');
  return `<div class="po-rc ${bad?'warn':'ok'}"><span class="sx-ico ${bad?'warn':'ok'}">${svg(bad?ICON.warn:'<path d="m5 12 5 5 9-10"/>')}</span><div><b>Llegó el ${r.dates.map(dm).join(' y ')}: ${r.okCount} de ${r.asked} como se pidió</b>${bad?`<ul>${rows}</ul>${r.rows.length>8?`<small>y ${r.rows.length-8} más</small>`:''}`:'<small>Todo llegó como se pidió.</small>'}</div></div>`;
}
// Tablero de proveedores: una tarjeta por proveedor; la elegida abre su pedido abajo.
const initials=name=>String(name||'?').replace(/[^\p{L}\p{N} ]/gu,' ').trim().split(/\s+/).filter(w=>w.length>1||/\d/.test(w)).slice(0,2).map(w=>w[0].toUpperCase()).join('')||'?';
const TONE={out:'bad',soon:'warn',low:'info',ok:'ok'};
function tile(g,i,sel){
  const admin=isAdmin();
  const amount=admin&&g.pay!==null?['Pagas',money(g.pay)]:['A precio venta',g.value===null?'—':money(g.value)];
  const max=Math.max(1,...g.items.map(it=>it.coverDays||1));
  const bars=g.items.slice(0,14).map(it=>{const h=it.daysLeft===null?.3:.25+.75*Math.min(1,it.daysLeft/max);return `<i class="${TONE[it.status]}" style="height:${Math.round(h*100)}%" title="${esc(it.name)}"></i>`}).join('');
  const when=g.next?`próxima ~${dayName(g.next)}`:g.known?'sin fecha de entrega':'sin recepciones';
  const foot=[`${g.items.length} producto${g.items.length===1?'':'s'}`,admin&&g.profit!==null?`gana ${money(g.profit)}`:''].filter(Boolean).join(' · ');
  return `<button type="button" class="po-tile ${sel?'on':''}" data-po-sel="${esc(g.key)}" aria-pressed="${sel}">
    <span class="po-th"><span class="po-av c${i%4+1}">${esc(initials(g.name))}</span><span><b>${esc(g.name)}</b><small>${esc(when)}</small></span></span>
    <span class="po-tm"><span><small>${amount[0]}</small><strong>${amount[1]}</strong></span>${g.urgent?`<span class="sx-chip ${g.worst==='out'?'bad':'warn'}">${g.urgent} urgente${g.urgent===1?'':'s'}</span>`:'<span class="sx-chip ok">al día</span>'}</span>
    <span class="po-mini" aria-hidden="true">${bars}</span>
    <span class="po-tf"><small>${esc(foot)}</small>${g.catalog?`<small class="po-tc">${svg(ICON.list)}catálogo</small>`:admin&&g.known?'<small class="po-tc">+ catálogo</small>':''}</span></button>`;
}
function itemRow(it){
  const admin=isAdmin();
  const amt=admin&&it.pay!==null?`<b>${money(it.pay)}</b>${it.value!==null?`<small>venta ${money(it.value)}</small>`:''}${it.profit!==null?`<small class="ok">gana ${money(it.profit)}</small>`:''}`:`<b>${it.value===null?'—':money(it.value)}</b><small>a precio venta</small>`;
  const fix=it.rate>it.rateBase+1e-9?` · <span class="po-fix" title="Sin contar ${it.outDays} día${it.outDays===1?'':'s'} que empezó en 0">con quiebres ${dec(it.rateBase)}</span>`:'';
  return `<div class="po-li ${it.status}"><div class="po-ln"><b>${esc(it.name)}</b>${it.ref?refLine(it):`<small>${esc([it.code,it.inventoryName].filter(Boolean).join(' · '))}</small>`}</div>
    <div class="po-lb">${bar(it)}<small>quedan ${fmt(it.stock)}${it.rate?` · vende ${dec(it.rate)}/día`:''}${fix}</small></div>
    <div class="po-q">${order(it)}</div><div class="po-la">${amt}</div></div>`;
}
function groupCard(g,i){
  const admin=isAdmin(),key=esc(g.key);
  const rises=admin&&g.catalog?new Set((catalogs()[g.key]?.items||[]).filter(x=>x.prev&&x.price>x.prev*1.02&&x.productId).map(x=>String(x.productId))).size:0;
  const meta=g.known?[g.cycle?`Llega cada ${g.cycle} día${g.cycle===1?'':'s'}`:g.last?'Una sola recepción registrada':'Sin recepciones registradas',g.last?`última ${dm(g.last)}`:'',g.next?`próxima ~${dayName(g.next)}`:''].filter(Boolean).join(' · '):'Estos productos todavía no tienen una recepción con proveedor';
  const chips=g.catalog?`<span class="sx-chip info" title="Catálogo del proveedor">${svg(ICON.list)}${g.catalog.linked} de ${g.catalog.count} en catálogo</span>`:'';
  const list=`<div class="sx-card po-g"><div class="sx-ph"><div class="po-gh"><span class="po-av c${i%4+1}">${esc(initials(g.name))}</span><div><h3>${esc(g.name)}</h3><p class="sx-sub">${esc(meta)}</p></div></div><div class="po-chips">${chips}</div></div>
    ${receiptBox(g)}<div class="po-list">${g.items.map(itemRow).join('')}</div></div>`;
  const rows=[];
  if(g.value!==null)rows.push(['Vendes',money(g.value),'']);
  if(admin&&g.pay!==null)rows.unshift(['Pagas',`${g.payAll?'':'~'}${money(g.pay)}`,'']);
  if(admin&&g.profit!==null)rows.push(['Ganas',`${money(g.profit)}${g.profitValue?` · ${pct(g.profit/g.profitValue)}`:''}`,'ok']);
  const btns=[];
  if(g.catalog)btns.push(`<button type="button" class="btn pri" data-po-portal="${key}">${svg(ICON.list)}Copiar para el portal</button>`,`<button type="button" class="btn" data-po-cart="${key}">${svg(ICON.cart)}Revisar carro antes de confirmar</button>`);
  btns.push(`<button type="button" class="btn ${g.catalog?'':'pri'}" data-po-copy="${key}">${svg(ICON.copy)}${g.known?'Copiar pedido':'Copiar lista'}</button>`);
  if(g.known)btns.push(`<a class="btn po-wa" href="${esc(waLink(g))}" target="_blank" rel="noopener">${svg(ICON.wa)}Enviar por WhatsApp</a>`);
  if(admin)btns.push(`<button type="button" class="btn ghost" data-po-cat="${key}">${svg(ICON.list)}${g.catalog?'Ver catálogo del proveedor':'Pegar catálogo del proveedor'}</button>`);
  const side=`<div class="sx-card po-side"><h3>Enviar a ${esc(g.name)}</h3>
    ${admin?`<label class="po-cap"><small>Tope de plata</small><input type="text" inputmode="numeric" data-po-cap="${key}" value="${P.caps[g.key]?fmt(P.caps[g.key]):''}" placeholder="Sin tope" aria-label="Tope de plata para ${esc(g.name)}"></label>${trimNote(g)}`:''}
    <div class="po-sum">${rows.map(([l,v,t])=>`<div><small>${l}</small><b class="${t}">${v}</b></div>`).join('')}</div>
    ${rises?`<button type="button" class="po-rise" data-go="num" data-po-prices>${svg(ICON.warn)}<span><b>Subieron ${rises} precio${rises===1?'':'s'} en el catálogo</b><small>Ver el precio de venta sugerido</small></span></button>`:''}
    <div class="po-acts">${btns.join('')}</div></div>`;
  return `<div class="po-det">${list}${side}</div>`;
}

function coverSeg(){
  const opts=[[null,'Hasta la entrega'],[7,'7 días'],[10,'10 días'],[14,'14 días']];
  return `<div class="po-cov"><small>Pedir para</small><div class="sx-seg">${opts.map(([v,l])=>`<button type="button" data-po-cover="${v??''}" class="${P.cover===v?'on':''}">${l}</button>`).join('')}</div></div>`;
}
function view(){
  const X=parts(),S=invState();
  if(!X||!S||!Calc())return '';
  const head=X.head('Pedido sugerido','Lo que hay que pedir a cada proveedor según lo que se vende en la caja, el stock y el mínimo de cada producto.','');
  if(P.status!=='ready'||!P.result){
    if(P.status==='error')return `${head}${X.nav()}<div class="sx po"><div class="sx-alert"><span class="sx-ico bad">${svg(ICON.warn)}</span><div><b>No se pudo armar el pedido</b>${esc(P.error)}</div><button type="button" class="btn" data-po-retry>Reintentar</button></div></div>`;
    return `${head}${X.nav()}<div class="inv-skel" aria-busy="true"><div class="inv-stats"><i></i><i></i><i></i><i></i></div><div class="inv-cards"><i class="c"></i><i class="c"></i></div></div>`;
  }
  const r=P.result,admin=isAdmin(),C=Calc();
  const invs=(S.overview?.inventories||[]).filter(i=>i.active);
  const filter=invs.some(i=>i.code===P.filter)?P.filter:'all';
  const seg=invs.length>1?`<div class="sx-seg">${[['all','Todo'],...invs.map(i=>[i.code,i.name])].map(([k,l])=>`<button type="button" data-po-filter="${esc(k)}" class="${filter===k?'on':''}">${esc(l)}</button>`).join('')}</div>`:'';
  const groups=r.groups.map(g=>{const items=filter==='all'?g.items:g.items.filter(i=>i.inventory===filter);return {...g,items,...C.totals(items)}}).filter(g=>g.items.length)
    .map(g=>({...g,urgent:g.items.filter(i=>i.status==='out'||i.status==='soon').length,worst:g.items[0].status}));
  const showPay=admin&&r.pay!==null;
  const total=groups.length?`<div class="po-tot">${showPay?`<small>Total</small><b>${money(r.pay)}</b>${r.profit!==null?`<small>· ganas</small><b class="ok">${money(r.profit)}</b>`:''}`:`<small>A precio venta</small><b>${r.value===null?'—':money(r.value)}</b>`}</div>`:'';
  const notes=[];
  const fest=C.festive(todayIso());
  if(fest&&P.cover!==fest.days)notes.push(`<div class="sx-alert info po-fest"><span class="sx-ico info">${svg(ICON.gift)}</span><div><b>Se vienen ${esc(fest.name)}</b>Se vende más y los proveedores cierran: conviene pedir para ${fest.days} días.</div><button type="button" class="btn" data-po-cover="${fest.days}">Pedir para ${fest.days} días</button></div>`);
  if(!r.salesDays)notes.push(`<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.warn)}</span><div><b>No hay ventas importadas de los últimos 28 días</b>El pedido solo cubre los productos bajo el mínimo. Importa el «Informe de Ventas por Artículos» del POS en cada inventario para que calcule cuánto se vende.</div></div>`);
  else if(r.lastSale&&C.addDays(r.lastSale,3)<todayIso())notes.push(`<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.warn)}</span><div><b>Las ventas están importadas hasta el ${dm(r.lastSale)}</b>Si no se importan, el stock no baja y el pedido sale más chico de lo que es.</div></div>`);
  if(r.outFixed)notes.push(`<div class="sx-alert info"><span class="sx-ico info">${svg(ICON.info)}</span><div><b>${r.outFixed} producto${r.outFixed===1?' estuvo agotado':'s estuvieron agotados'} algunos días</b>Su venta por día se calculó solo con los días que tenían stock: si no, el quiebre baja el promedio y el pedido sale chico.</div></div>`);
  const how=`<ul>
    <li>Venta por día: lo vendido en la caja los últimos 28 días${r.salesDays?` (${r.salesDays} día${r.salesDays===1?'':'s'} con ventas importadas)`:''}${P.stockEnd?', sin contar los días que el producto empezó en 0':''}.</li>
    <li>Se pide lo que se vende ${P.cover?`en ${P.cover} días`:'hasta la entrega siguiente'}, más el stock mínimo, menos lo que hay.</li>
    <li>Se redondea a la caja o cartón con que llega el producto.</li>
    <li>El proveedor y cada cuánto llega salen de las recepciones.</li>
    ${admin?`<li>Con un tope de plata se sacan cajas de los productos que más días alcanzan hasta quedar bajo el tope.</li>
    <li>Lo que pagas sale del catálogo del proveedor (precio con impuestos) o del costo cargado en Números de tienda › Costos, más IVA. La ganancia es el precio de venta menos el costo.</li>`:''}
    <li>Con el catálogo pegado desde el portal del proveedor, el pedido sale con sus nombres y códigos, en el orden del portal.</li></ul>`;
  const si=Math.max(0,groups.findIndex(g=>g.key===P.sel));
  const tiles=groups.length?`<div class="po-tiles">${groups.map((g,i)=>tile(g,i,i===si)).join('')}</div>`:'';
  const body=groups.length?groupCard(groups[si],si):`<div class="sx-card"><div class="sx-empty"><span class="sx-ico ok">${svg('<path d="m5 12 5 5 9-10"/>')}</span><b>No hay nada que pedir</b>Todo tiene stock para ${P.cover?`${P.cover} días`:'más de una entrega'}.</div></div>`;
  return `${head}${X.nav()}<div class="sx po"><div class="po-bar">${seg}${coverSeg()}${total}<button type="button" class="btn" data-po-retry>Actualizar</button></div>${notes.join('')}${tiles}${body}<details class="sx-card po-how"><summary>Cómo se calcula</summary>${how}</details></div>`;
}

/* -------------------------------------------- catálogo del proveedor */
const factorOf=p=>Math.max(1,Math.round(Number(p.receive_factor)||1));
function salePrice(p){const s=P.sales?.byCode?.[String(p.code)];return s&&s.qty>0?s.amount/s.qty:null}
function groupByKey(key){return P.result?.groups.find(g=>g.key===key)||null}
function openCatalog(key){
  const X=parts();if(!X?.openModal||!isAdmin())return;
  const g=groupByKey(key);
  const cat=catalogs()[key]||null;
  P.cat={key,name:cat?.name||(g?.known?g.name:''),ivaCost:cat?!!cat.ivaCost:true,entries:cat?(cat.items||[]).map(i=>({...i})):null,auto:{}};
  renderCatalog();
}
function productOptions(selected){
  const list=allProducts().slice().sort((a,b)=>a.name.localeCompare(b.name));
  return `<option value="">— No lo vendo —</option>${list.map(p=>`<option value="${esc(p.id)}"${p.id===selected?' selected':''}>${esc(p.name)}</option>`).join('')}`;
}
function renderCatalog(){
  const X=parts(),c=P.cat;if(!c)return;
  const needName=!c.key||!groupByKey(c.key)?.known;
  const head=`<div class="po-cf">${needName||!c.key?`<label class="inv-fld"><span>Proveedor</span><input id="poCatName" value="${esc(c.name)}" placeholder="Ej.: Tabacalera Demo"></label>`:`<p class="po-cn">Proveedor: <b>${esc(c.name)}</b></p>`}
    <label class="po-chk"><input type="checkbox" id="poCatIva"${c.ivaCost?' checked':''}> El IVA es costo (compra sin derecho a crédito, como los cigarros)</label></div>`;
  if(!c.entries){
    X.openModal('Catálogo del proveedor',`${head}<p class="po-help">Entra al portal del proveedor, abre la lista de todos los productos, selecciona todo (Ctrl+A), cópialo y pégalo aquí. Se lee el nombre, el código y el precio de cada producto.</p>
      <textarea id="poCatText" class="po-paste" rows="10" placeholder="Pega aquí la lista del portal"></textarea><div class="inv-err" id="poCatErr"></div>`,
      `<button class="inv-btn" data-act="close">Cancelar</button><button class="inv-btn pri" data-po-catread>Leer lista</button>`,{wide:true});
    return;
  }
  const linked=c.entries.filter(e=>e.productId).length;
  const rows=c.entries.map((e,i)=>`<tr class="${e.productId?'':'po-un'}"><td><b>${esc(e.name)}</b><small>${esc(e.ref)}${e.unavailable?' · no disponible':''}</small></td><td class="n">${e.price?money(e.price):'—'}</td>
    <td><select data-po-link="${i}" aria-label="Producto para ${esc(e.name)}">${productOptions(e.productId)}</select>${c.auto[i]===false?'<span class="sx-chip warn po-rev">Revisar</span>':''}</td></tr>`).join('');
  X.openModal('Catálogo del proveedor',`${head}<p class="po-help"><b>${linked} de ${c.entries.length}</b> emparejados con tus productos. Revisa los marcados «Revisar» y elige el producto de los que quedaron sin emparejar.</p>
    <div class="sx-tw po-ct"><table class="sx-table"><thead><tr><th>En el portal</th><th class="n">Precio</th><th>Tu producto</th></tr></thead><tbody>${rows}</tbody></table></div><div class="inv-err" id="poCatErr"></div>`,
    `<button class="inv-btn" data-po-catnew>Pegar lista nueva</button>${catalogs()[c.key]?'<button class="inv-btn bad" data-po-catdel>Borrar catálogo</button>':''}<button class="inv-btn" data-act="close">Cancelar</button><button class="inv-btn pri" data-po-catsave>Guardar catálogo</button>`,{wide:true});
}
function readCatalog(){
  const c=P.cat;if(!c)return;
  const text=document.getElementById('poCatText')?.value||'';
  c.name=document.getElementById('poCatName')?.value.trim()??c.name;
  c.ivaCost=!!document.getElementById('poCatIva')?.checked;
  const entries=Calc().parseCatalog(text);
  if(!entries.length){const e=document.getElementById('poCatErr');if(e)e.textContent='No se encontraron productos con código (por ejemplo PM-00012345). Copia la página completa del portal.';return}
  // Lo que ya estaba emparejado se mantiene; lo nuevo se empareja solo.
  const prev={};(catalogs()[c.key]?.items||[]).forEach(i=>{if(i.productId)prev[i.ref]=i.productId});
  const prods=allProducts().map(p=>({id:p.id,name:p.name,price:salePrice(p),receive_factor:p.receive_factor}));
  const taken=new Set(Object.values(prev));
  const m=Calc().matchAll(entries.map(e=>prev[e.ref]?{name:''}:e),prods.filter(p=>!taken.has(p.id)),factorOf);
  c.auto={};
  c.entries=entries.map((e,i)=>{
    if(prev[e.ref])return {ref:e.ref,name:e.name,price:e.price,unavailable:e.unavailable,productId:prev[e.ref]};
    if(m[i]){c.auto[i]=m[i].sure;return {ref:e.ref,name:e.name,price:e.price,unavailable:e.unavailable,productId:m[i].productId}}
    return {ref:e.ref,name:e.name,price:e.price,unavailable:e.unavailable,productId:null};
  });
  renderCatalog();
}
function saveCatalog(){
  const c=P.cat;if(!c?.entries)return;
  const name=(document.getElementById('poCatName')?.value??c.name).trim();
  const err=t=>{const e=document.getElementById('poCatErr');if(e)e.textContent=t};
  if(!name)return err('Escribe el nombre del proveedor.');
  c.ivaCost=!!document.getElementById('poCatIva')?.checked;
  const key=c.key||Calc().norm(name);
  const ids=c.entries.map(e=>e.productId).filter(Boolean);
  if(new Set(ids).size!==ids.length)return err('Hay un producto elegido en dos líneas del catálogo.');
  let rises=0;
  const ok=saveState(st=>{
    st.supplierCatalogs=st.supplierCatalogs&&typeof st.supplierCatalogs==='object'?st.supplierCatalogs:{};
    // Guarda el precio anterior de cada código para avisar cuando sube (precio sugerido en Números de tienda).
    const before=new Map((st.supplierCatalogs[key]?.items||[]).map(i=>[i.ref,i]));
    const items=c.entries.map(e=>{
      const it={ref:e.ref,name:e.name,price:e.price||null,productId:e.productId||null};
      const o=before.get(e.ref);
      if(o&&o.price&&it.price&&Math.abs(o.price-it.price)>0.5){it.prev=o.price;it.since=todayIso();if(it.price>o.price*1.02&&it.productId)rises++}
      else if(o&&o.prev&&it.price===o.price){it.prev=o.prev;it.since=o.since}
      return it;
    });
    st.supplierCatalogs[key]={name,ivaCost:c.ivaCost,updated:todayIso(),items};
  });
  if(!ok)return err('No se pudo guardar.');
  P.cat=null;P.sel=key;parts()?.closeLayers?.();compute();parts()?.render();notify(rises?`Catálogo guardado · subieron ${rises} precio${rises===1?'':'s'}: revisa el precio sugerido`:'Catálogo guardado');
}
function deleteCatalog(){
  const c=P.cat;if(!c?.key)return;
  saveState(st=>{if(st.supplierCatalogs)delete st.supplierCatalogs[c.key]});
  P.cat=null;parts()?.closeLayers?.();compute();parts()?.render();notify('Catálogo borrado');
}

/* ------------------------------------------------- revisar el carro */
function openCart(key){
  const X=parts();if(!X?.openModal)return;
  P.cart={key,result:null};
  X.openModal('Revisar el carro del portal',`<p class="po-help">Antes de confirmar en el portal, selecciona toda la página del carro (Ctrl+A), cópiala y pégala aquí. Se compara con lo sugerido, producto por producto.</p>
    <textarea id="poCartText" class="po-paste" rows="9" placeholder="Pega aquí el carro del portal"></textarea><div class="inv-err" id="poCartErr"></div><div id="poCartOut"></div>`,
    `<button class="inv-btn" data-act="close">Cerrar</button><button class="inv-btn pri" data-po-cartread>Revisar</button>`,{wide:true});
}
function readCart(){
  const c=P.cart;if(!c)return;
  const g=groupByKey(c.key);const cat=catalogs()[c.key];
  const entries=Calc().parseCatalog(document.getElementById('poCartText')?.value||'');
  const err=document.getElementById('poCartErr'),out=document.getElementById('poCartOut');
  if(!entries.length){if(err)err.textContent='No se encontraron productos con código. Copia la página completa del carro.';return}
  if(err)err.textContent='';
  const r=Calc().checkCart(entries,g?.items||[],cat);
  const label={big:['bad','Mucho más de lo sugerido'],missing:['warn','No lo pusiste'],extra:['info','No estaba sugerido'],more:['','Más que lo sugerido'],less:['','Menos que lo sugerido']};
  const rows=r.rows.map(x=>`<li class="po-cr ${label[x.kind][0]}"><span class="sx-chip ${label[x.kind][0]}">${label[x.kind][1]}</span><div><b>${esc(x.name)}</b><small>Pusiste ${fmt(x.put)} · sugerido ${fmt(x.sug)}${x.price&&isAdmin()?` · ${x.diff>0?`${money(x.diff)} de más`:`${money(-x.diff)} de menos`}`:''}</small></div></li>`).join('');
  if(out)out.innerHTML=`<div class="po-cs"><div><small>En el carro</small><b>${fmt(r.count)} producto${r.count===1?'':'s'}</b></div>${isAdmin()?`<div><small>Total del carro</small><b>${money(r.total)}</b></div>`:''}<div><small>Distinto a lo sugerido</small><b class="${r.big?'bad':''}">${fmt(r.rows.length)}</b></div></div>
    ${r.rows.length?`<ul class="po-crl">${rows}</ul>`:'<p class="po-ok">Todo calza con lo sugerido.</p>'}`;
}

/* ------------------------------------------------------------- acciones */
// Guarda lo pedido para compararlo con la recepción cuando llegue.
function rememberOrder(group){
  const lines={};group.items.forEach(i=>{lines[i.code]={name:i.name,qty:i.qty}});
  saveState(st=>{
    st.supplierOrders=st.supplierOrders&&typeof st.supplierOrders==='object'?st.supplierOrders:{};
    st.supplierOrders[group.key]={date:todayIso(),name:group.name,lines};
  });
}
function filtered(key){
  const g=P.result?.groups.find(x=>x.key===key);if(!g)return null;
  return P.filter==='all'?g:{...g,items:g.items.filter(i=>i.inventory===P.filter)};
}
async function copyText(text,label){
  try{await navigator.clipboard.writeText(text);notify(label)}
  catch(_e){window.prompt('Copia el pedido:',text)}
}
async function copy(key){
  const group=filtered(key);if(!group)return;
  const company=window.ShiftControlState?.get?.()?.settings?.company||'';
  await copyText(Calc().message(group,{company,today:todayIso()}),'Pedido copiado');
  if(group.known&&group.key)rememberOrder(group);
}
async function copyPortal(key){
  const group=filtered(key);const cat=catalogs()[key];if(!group||!cat)return;
  await copyText(Calc().portalText(group,cat),'Pedido copiado en el orden del portal');
  rememberOrder(group);parts()?.render();
}
function setCap(key,raw){
  const v=Number(String(raw||'').replace(/[^\d]/g,''));
  if(v>0)P.caps[key]=v;else delete P.caps[key];
  compute();parts()?.render();
  const el=document.querySelector(`#inventoryRoot [data-po-cap="${CSS.escape(key)}"]`);if(el)el.focus();
}
// Antes que la navegación de Inventarios: abrir Números de tienda directo en «Precio sugerido».
document.addEventListener('click',event=>{if(event.target.closest?.('#inventoryRoot [data-po-prices]')&&window.StoreInsights?.state)window.StoreInsights.state.sec='prices'},true);
document.addEventListener('click',event=>{
  const m=event.target.closest('#invMdl [data-po-catread],#invMdl [data-po-catsave],#invMdl [data-po-catnew],#invMdl [data-po-catdel],#invMdl [data-po-cartread]');
  if(m){
    if(m.hasAttribute('data-po-catread'))readCatalog();
    else if(m.hasAttribute('data-po-catsave'))saveCatalog();
    else if(m.hasAttribute('data-po-catnew')){if(P.cat){P.cat.name=document.getElementById('poCatName')?.value.trim()??P.cat.name;P.cat.ivaCost=!!document.getElementById('poCatIva')?.checked;P.cat.entries=null;renderCatalog()}}
    else if(m.hasAttribute('data-po-catdel'))deleteCatalog();
    else if(m.hasAttribute('data-po-cartread'))readCart();
    return;
  }
  const sel=event.target.closest('#inventoryRoot [data-po-sel]');
  if(sel){P.sel=sel.dataset.poSel;parts()?.render();document.querySelector('#inventoryRoot .po-det')?.scrollIntoView?.({block:'nearest',behavior:'smooth'});return}
  const t=event.target.closest('#inventoryRoot [data-po-filter],#inventoryRoot [data-po-copy],#inventoryRoot [data-po-retry],#inventoryRoot [data-po-cover],#inventoryRoot [data-po-portal],#inventoryRoot [data-po-cart],#inventoryRoot [data-po-cat]');if(!t)return;
  if(t.dataset.poFilter){P.filter=t.dataset.poFilter;parts()?.render();return}
  if(t.dataset.poCopy!==undefined){copy(t.dataset.poCopy);return}
  if(t.dataset.poPortal!==undefined){copyPortal(t.dataset.poPortal);return}
  if(t.dataset.poCart!==undefined){openCart(t.dataset.poCart);return}
  if(t.dataset.poCat!==undefined){openCatalog(t.dataset.poCat);return}
  if(t.dataset.poCover!==undefined){
    const v=Number(t.dataset.poCover)||null;P.cover=v;
    try{if(v)localStorage.setItem(COVER_KEY,String(v));else localStorage.removeItem(COVER_KEY)}catch(_e){}
    compute();parts()?.render();return;
  }
  if(t.hasAttribute('data-po-retry')){
    P.status='loading';parts()?.render();
    const S=invState();
    Promise.all((S?.overview?.inventories||[]).filter(i=>i.active).map(i=>A().products(i.id).then(list=>{S.products[i.id]=list}).catch(()=>{})))
      .then(()=>load({force:true})).then(()=>parts()?.render());
  }
});
document.addEventListener('change',event=>{
  const sel=event.target.closest('#invMdl [data-po-link]');
  if(sel&&P.cat?.entries){const i=Number(sel.dataset.poLink);P.cat.entries[i].productId=sel.value||null;delete P.cat.auto[i];sel.closest('tr')?.classList.toggle('po-un',!sel.value);sel.parentElement.querySelector('.po-rev')?.remove();return}
  const cap=event.target.closest('#inventoryRoot [data-po-cap]');
  if(cap)setCap(cap.dataset.poCap,cap.value);
});
document.addEventListener('keydown',event=>{
  const cap=event.target.closest?.('#inventoryRoot [data-po-cap]');
  if(cap&&event.key==='Enter'){event.preventDefault();setCap(cap.dataset.poCap,cap.value)}
});

window.InventoryOrder={load,view,badge,compute,state:P};
})();
