/* Inventarios · Pedido sugerido: arma el pedido a cada proveedor con lo que
   se vendió en la caja los últimos 28 días (sales_history), el stock y el
   mínimo de cada producto, y las recepciones (proveedor y cada cuánto
   llega). No guarda nada ni toca el stock: el pedido se copia o se manda
   por WhatsApp. Es una pestaña de Inventarios (inventory.js la muestra con
   la vista 'ped'); usa las piezas que publica InventoryUI.parts.
   Cálculo en inventory-order-calc.js. */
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
  truck:'<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="7" cy="17.5" r="1.7"/><circle cx="17" cy="17.5" r="1.7"/>'
};

const P={status:'idle',error:'',sales:null,sup:null,result:null,filter:'all',loadedAt:0,companyId:null};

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
  const invs=(S.overview?.inventories||[]).filter(i=>i.active);
  const products=invs.flatMap(i=>(S.products[i.id]||[]).map(p=>({...p,inventory_code:i.code,inventory_name:i.name})));
  P.result=Calc().suggest({products,sales:P.sales,sup:P.sup,today:todayIso()});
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
const STATUS={out:['bad','Agotado'],soon:['warn','Se acaba'],low:['info','Bajo el mínimo'],ok:['','Para la semana']};
function bar(it){
  if(it.status==='out')return `<div class="po-left"><i class="bad" style="width:3%"></i><span class="bad">Agotado</span></div>`;
  if(it.daysLeft===null)return `<div class="po-left"><i class="info" style="width:20%"></i><span>Sin ventas · bajo el mínimo</span></div>`;
  const w=Math.max(4,Math.min(100,it.daysLeft/Math.max(it.cycle+1,1)*100));
  const tone=it.status==='soon'?'warn':'ok';
  return `<div class="po-left"><i class="${tone}" style="width:${w.toFixed(0)}%"></i><span class="${it.status==='soon'?'warn':''}">${it.daysLeft<1?'Menos de 1 día':`${dec(it.daysLeft)} día${Math.round(it.daysLeft*10)===10?'':'s'}`}</span></div>`;
}
function order(it){
  const C=Calc();
  return `<b>${esc(it.packs?`${it.packs} ${it.packs===1?it.unit:C.pluralWord(it.unit)} de ${it.factor}`:`${fmt(it.qty)} ${it.qty===1?it.base:C.pluralWord(it.base)}`)}</b>${it.packs?`<small>${fmt(it.qty)} ${C.pluralWord(it.base)}</small>`:''}`;
}
function groupCard(g){
  const meta=g.known?[g.cycle?`Llega cada ${g.cycle} día${g.cycle===1?'':'s'}`:'Una sola recepción registrada',g.last?`última ${dm(g.last)}`:'',g.next?`próxima ~${dayName(g.next)}`:''].filter(Boolean).join(' · '):'Estos productos todavía no tienen una recepción con proveedor';
  const rows=g.items.map(it=>`<tr><td><b>${esc(it.name)}</b><small>${esc([it.code,it.inventoryName].filter(Boolean).join(' · '))}</small></td>
    <td class="n">${fmt(it.stock)}<small>mín. ${fmt(it.min)}</small></td><td class="n">${it.rate?dec(it.rate):'—'}</td><td>${bar(it)}</td><td class="po-q">${order(it)}</td><td class="n">${it.value===null?'—':money(it.value)}</td></tr>`).join('');
  const cards=g.items.map(it=>`<div class="po-it ${it.status}"><div class="po-ih"><b>${esc(it.name)}</b><em>${it.value===null?'':money(it.value)}</em></div>
    <small>Quedan ${fmt(it.stock)} · mínimo ${fmt(it.min)}${it.rate?` · vende ${dec(it.rate)}/día`:''}</small>${bar(it)}<div class="po-ip">Pedir: ${order(it)}</div></div>`).join('');
  const urgent=g.urgent?`<span class="sx-chip ${g.worst==='out'?'bad':'warn'}">${g.urgent} urgente${g.urgent===1?'':'s'}</span>`:`<span class="sx-chip">${g.items.length} producto${g.items.length===1?'':'s'}</span>`;
  const actions=g.known?`<button type="button" class="btn" data-po-copy="${esc(g.key)}">${svg(ICON.copy)}Copiar pedido</button><a class="btn po-wa" href="${esc(waLink(g))}" target="_blank" rel="noopener">${svg(ICON.wa)}<span class="po-wl">Enviar por&nbsp;</span>WhatsApp</a>`:`<button type="button" class="btn" data-po-copy="${esc(g.key)}">${svg(ICON.copy)}Copiar lista</button>`;
  return `<div class="sx-card po-g"><div class="sx-ph"><div class="po-gh"><span class="sx-ico ${g.known?'info':''}">${svg(ICON.truck)}</span><div><h3>${esc(g.name)}</h3><p class="sx-sub">${esc(meta)}</p></div></div>${urgent}</div>
    <div class="po-dk sx-tw"><table class="sx-table"><thead><tr><th>Producto</th><th class="n">Stock</th><th class="n">Venta/día</th><th>Alcanza para</th><th>Pedir</th><th class="n">A precio venta</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="po-mb">${cards}</div>
    <div class="po-ft"><span>${g.value!==null?`Total aprox. <b>${money(g.value)}</b>`:''}</span><div>${actions}</div></div></div>`;
}

function view(){
  const X=parts(),S=invState();
  if(!X||!S||!Calc())return '';
  const head=X.head('Pedido sugerido','Lo que hay que pedir a cada proveedor según lo que se vende en la caja, el stock y el mínimo de cada producto.','');
  if(P.status!=='ready'||!P.result){
    if(P.status==='error')return `${head}${X.nav()}<div class="sx po"><div class="sx-alert"><span class="sx-ico bad">${svg(ICON.warn)}</span><div><b>No se pudo armar el pedido</b>${esc(P.error)}</div><button type="button" class="btn" data-po-retry>Reintentar</button></div></div>`;
    return `${head}${X.nav()}<div class="inv-skel" aria-busy="true"><div class="inv-stats"><i></i><i></i><i></i><i></i></div><div class="inv-cards"><i class="c"></i><i class="c"></i></div></div>`;
  }
  const r=P.result;
  const invs=(S.overview?.inventories||[]).filter(i=>i.active);
  const filter=invs.some(i=>i.code===P.filter)?P.filter:'all';
  const seg=invs.length>1?`<div class="sx-seg">${[['all','Todo'],...invs.map(i=>[i.code,i.name])].map(([k,l])=>`<button type="button" data-po-filter="${esc(k)}" class="${filter===k?'on':''}">${esc(l)}</button>`).join('')}</div>`:'';
  const groups=r.groups.map(g=>({...g,items:filter==='all'?g.items:g.items.filter(i=>i.inventory===filter)})).filter(g=>g.items.length)
    .map(g=>({...g,value:g.items.every(i=>i.value===null)?null:g.items.reduce((t,i)=>t+(i.value||0),0),urgent:g.items.filter(i=>i.status==='out'||i.status==='soon').length,worst:g.items[0].status}));
  const kpis=`<div class="sx-kpis">
    <div class="sx-kpi ${r.out?'bad':'ok'}"><small>Agotados</small><b>${r.out}</b><span>${r.out?esc(r.items.filter(i=>i.status==='out').slice(0,2).map(i=>i.name).join(' y '))+(r.out>2?' y más':''):'Ninguno sin stock'}</span></div>
    <div class="sx-kpi ${r.soon?'warn':''}"><small>Se acaban en ${Calc().SOON} días</small><b>${r.soon}</b><span>Según lo que se vende al día</span></div>
    <div class="sx-kpi"><small>Proveedores a llamar</small><b>${r.suppliers}</b><span>${groups.find(g=>g.known&&g.next)?`El próximo pasa ~${dayName(groups.find(g=>g.known&&g.next).next)}`:'Con recepciones registradas'}</span></div>
    <div class="sx-kpi"><small>Pedido a precio de venta</small><b>${r.value===null?'—':money(r.value)}</b><span>${fmt(r.items.length)} producto${r.items.length===1?'':'s'} por pedir</span></div></div>`;
  const notes=[];
  if(!r.salesDays)notes.push(`<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.warn)}</span><div><b>No hay ventas importadas de los últimos 28 días</b>El pedido solo cubre los productos bajo el mínimo. Importa el «Informe de Ventas por Artículos» del POS en cada inventario para que calcule cuánto se vende.</div></div>`);
  else if(r.lastSale&&Calc().addDays(r.lastSale,3)<todayIso())notes.push(`<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.warn)}</span><div><b>Las ventas están importadas hasta el ${dm(r.lastSale)}</b>Si no se importan, el stock no baja y el pedido sale más chico de lo que es.</div></div>`);
  const how=`<div class="sx-card po-how"><h3>Cómo se calcula</h3><ul>
    <li>Venta por día: lo vendido en la caja los últimos 28 días${r.salesDays?` (${r.salesDays} día${r.salesDays===1?'':'s'} con ventas importadas)`:''}.</li>
    <li>Se pide lo que se vende hasta la entrega siguiente, más el stock mínimo, menos lo que hay.</li>
    <li>Se redondea a la caja o cartón con que llega el producto.</li>
    <li>El proveedor y cada cuánto llega salen de las recepciones. El monto es a precio de venta; los costos de cada producto están en Números de tienda › Costos.</li></ul></div>`;
  const body=groups.length?groups.map(groupCard).join(''):`<div class="sx-card"><div class="sx-empty"><span class="sx-ico ok">${svg('<path d="m5 12 5 5 9-10"/>')}</span><b>No hay nada que pedir</b>Todo tiene stock para más de una entrega.</div></div>`;
  return `${head}${X.nav()}<div class="sx po"><div class="po-bar">${seg}<button type="button" class="btn" data-po-retry>Actualizar</button></div>${kpis}${notes.join('')}<div class="po-grid"><div class="po-main">${body}</div>${how}</div></div>`;
}

/* ------------------------------------------------------------- acciones */
async function copy(key){
  const g=P.result?.groups.find(x=>x.key===key);if(!g)return;
  const filter=P.filter;
  const group=filter==='all'?g:{...g,items:g.items.filter(i=>i.inventory===filter)};
  const company=window.ShiftControlState?.get?.()?.settings?.company||'';
  const text=Calc().message(group,{company,today:todayIso()});
  try{await navigator.clipboard.writeText(text);notify('Pedido copiado')}
  catch(_e){window.prompt('Copia el pedido:',text)}
}
document.addEventListener('click',event=>{
  const t=event.target.closest('#inventoryRoot [data-po-filter],#inventoryRoot [data-po-copy],#inventoryRoot [data-po-retry]');if(!t)return;
  if(t.dataset.poFilter){P.filter=t.dataset.poFilter;parts()?.render();return}
  if(t.dataset.poCopy!==undefined){copy(t.dataset.poCopy);return}
  if(t.hasAttribute('data-po-retry')){
    P.status='loading';parts()?.render();
    const S=invState();
    Promise.all((S?.overview?.inventories||[]).filter(i=>i.active).map(i=>A().products(i.id).then(list=>{S.products[i.id]=list}).catch(()=>{})))
      .then(()=>load({force:true})).then(()=>parts()?.render());
  }
});

window.InventoryOrder={load,view,badge,compute,state:P};
})();
