/* Inventarios · Números de tienda: seis miradas a la tienda con los datos que
   ya están en la app.
   - ¿Qué me deja plata?: margen por producto (costo cargado vs. precio del POS).
   - Lo que dejaste de vender: días en 0 × lo que se vende en un día con stock.
   - Vencimientos que no alcanzas a vender: lote por lote.
   - Plata parada en bodega: stock sin venta hace 30, 90 o más días, a costo.
   - Mermas en plata: las mermas registradas, pasadas a pesos.
   - Conteo rápido por turno: lo cuentan en la entrega de turno (portal o app).
   Los costos se guardan en state.productCosts (solo el administrador); se cargan
   a mano o desde Costo de facturas. El conteo rápido usa la migración
   20261231120000_conteo_rapido.sql: sin ella esa parte avisa y el resto sigue.
   Es una pestaña de Inventarios (inventory.js la muestra con la vista 'num').
   Cálculo en inventory-insights-calc.js. */
(function(){
'use strict';

const C=()=>window.StoreInsightsCalc;
const A=()=>window.InventoryApi;
const client=()=>window.ShiftControlAuth?.getClient?.();
const appState=()=>window.ShiftControlState?.get?.()||null;
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fmt=n=>Math.round(Number(n)||0).toLocaleString('es-CL');
const dec=n=>Number(n||0).toLocaleString('es-CL',{maximumFractionDigits:1});
const money=n=>(Number(n)<0?'−':'')+'$'+Math.abs(Math.round(Number(n)||0)).toLocaleString('es-CL');
const big=n=>{const v=Math.abs(Number(n)||0),s=Number(n)<0?'−':'';if(v>=1e6)return `${s}$${(v/1e6).toLocaleString('es-CL',{maximumFractionDigits:2})} M`;return money(n)};
const pct=(x,d=0)=>x==null?'—':`${(x*100).toLocaleString('es-CL',{maximumFractionDigits:d,minimumFractionDigits:d})} %`;
const pad=n=>String(n).padStart(2,'0');
const todayIso=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
const dm=iso=>iso?`${String(iso).slice(8,10)}-${String(iso).slice(5,7)}`:'—';
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const monthName=ym=>MONTHS[Number(ym.slice(5,7))-1];
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  warn:'<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  ok:'<path d="m5 12 5 5 9-10"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  cart:'<path d="M3 4h2l2 11h11l2-8H7"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>',
  count:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>'
};
const missing=error=>['PGRST202','PGRST205','42P01','42883'].includes(error?.code)||/could not find|does not exist/i.test(String(error?.message||''));

const SECTIONS=[
  ['margin','¿Qué me deja plata?',true],['prices','Precio sugerido',true],['lost','Lo que dejaste de vender',true],['expiry','Vencimientos',false],
  ['idle','Plata parada',true],['waste','Mermas en plata',true],['count','Conteo rápido',false],['costs','Costos',true]
];
const P={status:'idle',error:'',companyId:null,loadedAt:0,sec:'margin',sort:'profit',target:'keep',monthBack:0,horizon:45,costQ:'',
  rows:[],moves:[],applied:[],counts:[],qc:null,qcState:'',qcBusy:false,qcForm:{},cfgOpen:false,warn:[]};

function parts(){return window.InventoryUI?.parts||null}
function invState(){return window.InventoryUI?.state||null}
const isAdmin=()=>invState()?.role==='ADMIN';
const visible=()=>SECTIONS.filter(([,,admin])=>isAdmin()||!admin);
const canSee=()=>isAdmin()||invState()?.area==='TIENDA';

function products(){
  const S=invState();if(!S)return [];
  return (S.overview?.inventories||[]).filter(i=>i.active).flatMap(i=>(S.products[i.id]||[]).map(p=>({...p,inventory:i.code,inventoryName:i.name})));
}
const costs=()=>appState()?.productCosts||{};

/* ------------------------------------------------------------- lectura */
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
async function load({force}={}){
  const S=invState();if(!S||!C()||!canSee())return;
  if(S.companyId!==P.companyId)Object.assign(P,{status:'idle',companyId:S.companyId,loadedAt:0,qc:null,qcState:''});
  if(!visible().some(([k])=>k===P.sec))P.sec=visible()[0][0];
  if(!force&&P.status==='ready'&&Date.now()-P.loadedAt<60000)return;
  P.status='loading';P.error='';P.warn=[];
  const db=client(),company=S.companyId,today=todayIso(),Cc=C();
  if(!db){P.status='error';P.error='No hay sesión activa.';return}
  const since6=`${Cc.monthAdd(Cc.monthOf(today),-6)}-01`;
  const tasks={
    rows:()=>paged(()=>db.from('sales_history').select('sold_on, pos_code, qty, amount').eq('company_id',company).gte('sold_on',Cc.addDays(today,-185)).order('sold_on')),
    moves:()=>paged(()=>db.from('inv_movements').select('id, product_id, kind, qty, reason, created_at, reverses_id').eq('company_id',company).neq('kind','sale').gte('created_at',new Date(`${since6}T00:00:00`).toISOString()).order('created_at')),
    applied:()=>paged(()=>db.from('inv_sales_lines').select('product_id, sold_on, qty_applied').eq('company_id',company).gte('sold_on',`${Cc.monthAdd(Cc.monthOf(today),-2)}-01`).order('sold_on')),
    counts:()=>paged(()=>db.from('inv_quick_counts').select('id, counted_at, slot, counted_by_name, lines').eq('company_id',company).gte('counted_at',new Date(`${Cc.addDays(today,-45)}T00:00:00`).toISOString()).order('counted_at')),
    qc:async()=>{const r=await db.rpc('inv_quick_count_today',{p_company_id:company});if(r.error)throw r.error;return r.data}
  };
  const keys=Object.keys(tasks);
  const results=await Promise.allSettled(keys.map(k=>tasks[k]()));
  results.forEach((r,i)=>{
    const k=keys[i];
    if(r.status==='fulfilled'){P[k]=r.value||(k==='qc'?null:[]);if(k==='qc')P.qcState='ok';return}
    if(k==='counts'||k==='qc'){if(missing(r.reason))P.qcState='missing';else{P.qcState='error';P.warn.push('No se pudo leer el conteo rápido.')}P[k]=k==='qc'?null:[];return}
    P[k]=[];
    P.warn.push({rows:'No se pudieron leer las ventas del POS.',moves:'No se pudieron leer los movimientos.',applied:'No se pudieron leer las ventas descontadas.'}[k]);
  });
  if(results.slice(0,2).every(r=>r.status==='rejected')){
    P.status='error';P.error=A()?.classify?.(results[0].reason)?.message||'No se pudieron leer los datos.';return;
  }
  P.status='ready';P.loadedAt=Date.now();
}

/* ------------------------------------------------------------ vistas */
const kpi=(label,value,note,tone='')=>`<div class="sx-kpi ${tone}"><small>${esc(label)}</small><b>${value}</b><span>${note}</span></div>`;
const alertBox=(tone,title,text,action='')=>`<div class="sx-alert ${tone}"><span class="sx-ico ${tone==='info'?'info':tone||'bad'}">${svg(tone==='info'?ICON.info:ICON.warn)}</span><div><b>${esc(title)}</b>${text}</div>${action}</div>`;
const empty=(title,text,icon=ICON.ok,tone='ok')=>`<div class="sx-empty"><span class="sx-ico ${tone}">${svg(icon)}</span><b>${esc(title)}</b>${text}</div>`;
const seg=(attr,list,cur)=>`<div class="sx-seg">${list.map(([k,l])=>`<button type="button" data-${attr}="${esc(k)}" class="${String(cur)===String(k)?'on':''}">${esc(l)}</button>`).join('')}</div>`;
function noCostNote(n,one,many){
  if(!n)return '';
  return `<p class="si-note">${n===1?`1 producto ${one} está`:`${fmt(n)} productos ${many} están`} sin costo cargado. <button type="button" class="sx-link" data-si-sec="costs">Cargar costos</button></p>`;
}
function hbar(label,sub,value,max,amount,tone=''){
  const w=max>0?Math.max(2,Math.min(100,Math.abs(value)/max*100)):0;
  return `<div class="si-hb" title="${esc(`${label}: ${amount}`)}"><div class="si-hl"><b>${esc(label)}</b><small>${sub}</small></div><div class="si-tr"><i class="${tone}" style="width:${w.toFixed(1)}%"></i></div><em>${amount}</em></div>`;
}

function viewMargin(){
  const r=C().margin({products:products(),rows:P.rows,costs:costs(),today:todayIso(),days:60});
  const pending=r.sold-r.withCost;
  const kpis=`<div class="sx-kpis">${kpi('Margen de la tienda',pct(r.margin),r.withCost?`ventas ${big(r.sales)} − costo ${big(r.cost)}`:'sin costos cargados',r.margin!=null&&r.margin<0.2?'warn':r.margin!=null?'ok':'')}
    ${kpi('Plata que dejó',r.withCost?big(r.profit):'—','últimos 60 días, sin IVA')}
    ${kpi('Con costo cargado',`${fmt(r.withCost)} de ${fmt(r.sold)}`,pending?`<button type="button" class="sx-link" data-si-sec="costs">${fmt(pending)} sin costo</button>`:'todos los que se vendieron')}
    ${kpi('Subió el costo',r.alerts.length?`${r.alerts.length} producto${r.alerts.length===1?'':'s'}`:'Ninguno',r.alerts.length?'y el precio sigue igual':'el precio acompañó al costo',r.alerts.length?'warn':'')}</div>`;
  if(!r.sold)return `${kpis}<div class="sx-card">${empty('No hay ventas importadas de los últimos 60 días','Importa el «Informe de Ventas por Artículos» del POS en cada inventario.',ICON.info,'info')}</div>`;
  if(!r.withCost)return `${kpis}${alertBox('info','Falta cargar lo que te cuesta cada producto',' Sube las facturas en Costo de facturas y toca «Guardar costos en Inventarios», o escríbelos en Costos.',`<button type="button" class="btn" data-si-sec="costs">Cargar costos</button>`)}`;
  const list=P.sort==='qty'?r.byQty:P.sort==='worst'?r.worst:r.byProfit;
  const top=list.slice(0,10);
  const max=P.sort==='qty'?Math.max(...top.map(i=>i.qty),1):P.sort==='worst'?1:Math.max(...top.map(i=>Math.abs(i.profit||0)),1);
  const rows=top.map(i=>{
    const sub=`${fmt(i.qty)} vendidos · ${i.margin==null?'sin costo':`margen ${pct(i.margin)}`}`;
    if(P.sort==='qty')return hbar(i.name,sub,i.qty,max,`${fmt(i.qty)} un.`);
    if(P.sort==='worst')return hbar(i.name,`${fmt(i.qty)} vendidos · precio ${money(i.price)} · costo ${money(i.cost)}`,Math.max(0,i.margin),max,pct(i.margin),i.margin<0.1?'bad':'');
    return hbar(i.name,sub,i.profit||0,max,money(i.profit),i.profit<0?'bad':'');
  }).join('');
  const alerts=r.alerts.slice(0,6).map(a=>`<div class="si-al"><div><b>${esc(a.name)}</b><small>Costo ${money(a.prev)} → ${money(a.cost)} (+${pct(a.cost/a.prev-1)}) desde el ${dm(a.date)} · <span class="si-down">margen ${pct(a.marginBefore)} → ${pct(a.marginNow)}</span> · precio ${a.priceUp>0.005?`subió ${pct(a.priceUp)}`:'igual'}</small></div><button type="button" class="sx-chip warn si-chipbtn" data-si-sec="prices">Ver precio sugerido</button></div>`).join('');
  return `${kpis}<div class="si-g2"><div class="sx-card"><div class="sx-ph"><div><h3>${P.sort==='qty'?'Los que más se venden':P.sort==='worst'?'Los de peor margen':'Los que más plata dejan'}</h3><p class="sx-sub">Plata = (precio − costo) × unidades. Últimos 60 días, sin IVA.</p></div>${seg('si-sort',[['profit','Más plata'],['qty','Venden harto'],['worst','Peor margen']],P.sort)}</div>${rows}</div>
    <div class="sx-card"><h3>Subió el costo y no el precio</h3><p class="sx-sub">La última factura vino más cara y el POS cobra casi lo mismo.</p>${alerts||empty('Nada que revisar','Ningún costo subió más que el precio.')}
    <p class="si-note">Un producto que deja poco por unidad puede dejar mucha plata en total si se vende harto: conviene mirar las dos cosas.</p></div></div>`;
}

function viewLost(){
  const Cc=C(),today=todayIso();
  const month=Cc.monthAdd(Cc.monthOf(today),-P.monthBack);
  const r=Cc.lost({products:products(),rows:P.rows,moves:P.moves,applied:P.applied,today,month});
  const top=r.items[0];
  const head=`<div class="po-bar">${seg('si-month',[[0,`${monthName(Cc.monthOf(today))[0].toUpperCase()}${monthName(Cc.monthOf(today)).slice(1)}`],[1,`${monthName(Cc.monthAdd(Cc.monthOf(today),-1))[0].toUpperCase()}${monthName(Cc.monthAdd(Cc.monthOf(today),-1)).slice(1)}`]],P.monthBack)}<button type="button" class="btn" data-go="ped">${svg(ICON.cart)}Ver pedido sugerido</button></div>`;
  const kpis=`<div class="sx-kpis">${kpi('Venta perdida',r.items.length?`~${big(r.total)}`:'$0',`estimado de ${monthName(month)}`,r.total?'warn':'ok')}
    ${kpi('Productos agotados',fmt(r.products),'al menos un día en 0')}
    ${kpi('Días sin stock',fmt(r.outDays),'sumando todos los productos')}
    ${kpi('El que más costó',top?`<span class="si-kname" title="${esc(top.name)}">${esc(top.name)}</span>`:'—',top?`${top.outDays} día${top.outDays===1?'':'s'} en 0 · ~${money(top.lost)}`:'ningún quiebre')}</div>`;
  if(!r.items.length)return `${head}${kpis}<div class="sx-card">${empty('No hubo quiebres que costaran ventas',`Ningún producto que se vende seguido estuvo en 0 en ${monthName(month)}${P.rows.length?'':' (o faltan ventas importadas)'}.`)}</div>`;
  const max=Math.max(...r.items.map(i=>i.lost),1);
  const rows=r.items.slice(0,12).map(i=>`<div class="si-hb si-lost"><div class="si-hl"><b>${esc(i.name)}</b><small>${i.outDays} día${i.outDays===1?'':'s'} agotado · vende ${dec(i.rate)} al día</small>
      <div class="si-days" aria-label="Días del mes">${i.strip.map((x,n)=>`<i class="${x}" title="${n+1}: ${x==='z'?'en 0':x==='s'?'con stock':x==='u'?'sin datos':''}"></i>`).join('')}</div></div>
      <div class="si-tr"><i class="bad" style="width:${Math.max(2,i.lost/max*100).toFixed(1)}%"></i></div><em>${money(i.lost)}</em></div>`).join('');
  const why=r.items.slice(0,4).map(i=>i.suggestMin?`<div class="si-al"><div><b>${esc(i.name)}</b><small>El mínimo está en ${fmt(i.min)} y vende ${dec(i.rate)} al día: se acaba antes de que llegue el pedido. Sugerido: mínimo ${fmt(i.suggestMin)}.</small></div><span class="sx-chip warn">Subir mínimo</span></div>`
    :`<div class="si-al"><div><b>${esc(i.name)}</b><small>El mínimo (${fmt(i.min)}) alcanza para unos días. Revisa si el pedido llegó completo o si conviene pedir antes.</small></div><span class="sx-chip info">Pedir antes</span></div>`).join('');
  return `${head}${kpis}<div class="si-g2"><div class="sx-card"><div class="sx-ph"><div><h3>Los quiebres que más costaron</h3><p class="sx-sub">Cada cuadrito es un día del mes; en rojo, los que empezó en 0 y no vendió nada.</p></div></div>${rows}</div>
    <div class="sx-card"><h3>¿Por qué se agotó?</h3><p class="sx-sub">Para los que más costaron</p>${why}
    <p class="si-note">Es un estimado: días en 0 × lo que vende en un día con stock (últimos 28 días antes del mes y el mes), al precio promedio. Los días sin ventas importadas no cuentan.</p></div></div>`;
}

const ACTION={offer:['warn','Oferta'],price:['warn','Bajar precio'],pull:['bad','Retirar a tiempo'],expired:['bad','Ya venció'],ok:['ok','Alcanza']};
function viewExpiry(){
  const r=C().expiry({products:products(),rows:P.rows,costs:costs(),today:todayIso(),horizon:P.horizon});
  const admin=isAdmin();
  const head=`<div class="po-bar">${seg('si-horizon',[[15,'15 días'],[30,'30 días'],[45,'45 días']],P.horizon)}<button type="button" class="btn" data-si-copy>${svg(ICON.copy)}Copiar lista para la jefa de tienda</button></div>`;
  const expired=r.lots.filter(l=>l.daysLeft<=0).length;
  const kpis=`<div class="sx-kpis">${kpi('Lotes en riesgo',fmt(r.risk),'van a sobrar unidades',r.risk?'warn':'ok')}
    ${kpi('Unidades que sobrarían',fmt(r.units),'si se sigue vendiendo igual')}
    ${admin?kpi('Plata en riesgo',r.value?big(r.value):'$0',r.noCost?`a costo · ${r.noCost} sin costo`:'a costo'):kpi('Lotes por vencer',fmt(r.lots.length),`en ${P.horizon} días`)}
    ${kpi('Vencidos en bodega',fmt(expired),expired?'retirar y registrar la merma':'ninguno',expired?'bad':'')}</div>`;
  if(!r.lots.length)return `${head}${kpis}<div class="sx-card">${empty('Nada por vencer',`Ningún lote vence en los próximos ${P.horizon} días.`)}</div>`;
  const rows=r.lots.map(l=>{
    const [tone,label]=ACTION[l.action];
    const sell=l.qty?l.sellable/l.qty*100:0;
    return `<div class="si-lot"><div><b>${esc(l.name)}</b><small>${l.lot?`lote ${esc(l.lot)} · `:''}vence ${dm(l.expires)} · ${l.daysLeft<=0?'vencido':`en ${l.daysLeft} día${l.daysLeft===1?'':'s'}`}</small></div>
      <div class="n"><b>${fmt(l.qty)}</b><small>en stock</small></div>
      <div><div class="si-lb" title="${esc(`Alcanza a vender ${fmt(l.sellable)}; sobran ${fmt(l.left)}`)}">${l.sellable?`<i class="sell" style="width:${sell.toFixed(1)}%"></i>`:''}${l.left?`<i class="left" style="width:${(100-sell).toFixed(1)}%"></i>`:''}</div><small>vende ${dec(l.rate)} al día → alcanza a vender ${fmt(l.sellable)}</small></div>
      <div class="n"><b class="${l.left?'si-bad':'si-ok'}">${l.left?`sobran ${fmt(l.left)}`:'sin sobrante'}</b><small>${admin&&l.left&&l.value!=null?money(l.value):''}</small></div>
      <div class="n"><span class="sx-chip ${tone}">${label}</span></div></div>`;
  }).join('');
  return `${head}${kpis}<div class="sx-card"><div class="sx-ph"><div><h3>Lotes con vencimiento</h3><p class="sx-sub">Verde: lo que alcanza a venderse · rojo: lo que sobraría el día que vence. Se vende primero lo que vence primero.</p></div>
    <div class="si-legend"><span><i class="sell"></i>Se vende</span><span><i class="left"></i>Sobraría</span></div></div>${rows}
    <p class="si-note">La acción es una sugerencia: con tiempo, oferta; con poco, bajar precio; si ya no alcanza, retirar a tiempo y registrar la merma. Venta por día: últimos 28 días con ventas importadas.</p></div>`;
}
function expiryText(){
  const r=C().expiry({products:products(),rows:P.rows,costs:costs(),today:todayIso(),horizon:P.horizon});
  const company=appState()?.settings?.company||'';
  const lines=r.lots.filter(l=>l.left>0).map(l=>`• ${l.name}${l.lot?` (lote ${l.lot})`:''}: vence ${dm(l.expires)}, hay ${fmt(l.qty)}, sobrarían ${fmt(l.left)} → ${ACTION[l.action][1]}`);
  return [`Vencimientos que no alcanzan a venderse${company?` · ${company}`:''} (${dm(todayIso())})`,'',...(lines.length?lines:['Todo alcanza a venderse antes de vencer.'])].join('\n');
}

function viewIdle(){
  const r=C().idle({products:products(),rows:P.rows,costs:costs(),today:todayIso()});
  const kpis=`<div class="sx-kpis">${kpi('Plata parada',!r.idleValue&&r.noCost?'—':big(r.idleValue),!r.idleValue&&r.noCost?`${fmt(r.noCost)} sin costo cargado`:'sin venta en 30 días o más',r.idleValue?'warn':r.noCost?'':'ok')}
    ${kpi('Productos',fmt(r.items.length),'con stock y sin venta')}
    ${kpi('Del inventario',pct(r.share),`de ${big(r.total)} a costo`)}
    ${kpi('Más de 90 días',!r.buckets.old&&r.old.length?'—':big(r.buckets.old),`${fmt(r.old.length)} producto${r.old.length===1?'':'s'}`)}</div>`;
  if(!r.valued&&!r.items.length)return `${kpis}<div class="sx-card">${empty('Nada parado','Todo lo que tiene stock se vendió en los últimos 30 días.')}</div>`;
  const total=r.total||1;
  const segs=[['ok','Se vende',r.buckets.ok],['mid','30 a 90 días sin venta',r.buckets.mid],['old','Más de 90 días',r.buckets.old]];
  const stack=`<div class="si-stack">${segs.filter(s=>s[2]>0).map(([k,l,v])=>`<i class="${k}" style="width:${(v/total*100).toFixed(2)}%" title="${esc(`${l}: ${money(v)}`)}"></i>`).join('')}</div>
    <div class="si-legend">${segs.map(([k,l,v])=>`<span><i class="${k}"></i>${esc(l)} · ${big(v)} (${pct(v/total)})</span>`).join('')}</div>`;
  const rows=r.items.slice(0,25).map(i=>`<tr><td><b>${esc(i.name)}</b><small>${esc([i.category,i.inventoryName].filter(Boolean).join(' · '))}</small></td><td class="n">${fmt(i.stock)}</td><td class="n">${i.unitCost==null?'—':money(i.unitCost)}</td><td class="n"><b>${i.value==null?'—':money(i.value)}</b></td><td><span class="sx-chip ${i.bucket==='old'?'bad':'warn'}">${i.last?`hace ${i.since} días`:'más de 180 días'}</span>${i.cover?`<small>alcanza ~${i.cover>365?'más de 1 año':`${fmt(i.cover)} días`}</small>`:''}</td></tr>`).join('');
  const maxCat=Math.max(...r.byCategory.map(c=>c.value),1);
  const cats=r.byCategory.slice(0,6).map(c=>hbar(c.name,'',c.value,maxCat,money(c.value),'or')).join('');
  return `${kpis}<div class="si-g2"><div class="sx-card"><h3>¿Dónde está la plata del inventario?</h3><p class="sx-sub">Valor a costo de lo que tiene costo cargado: ${big(r.total)}</p>${stack}
    <div class="sx-tw si-t"><table class="sx-table"><thead><tr><th>Producto</th><th class="n">Stock</th><th class="n">Costo</th><th class="n">Plata parada</th><th>Última venta</th></tr></thead><tbody>${rows}</tbody></table></div>${noCostNote(r.noCost,'parado','parados')}</div>
    <div class="sx-card"><h3>Por categoría</h3><p class="sx-sub">Plata parada a costo</p>${cats||empty('Sin costos','Carga costos para verlo en plata.',ICON.info,'info')}
    <p class="si-note">Sirve para liquidar lo que no rota o dejar de pedirlo. Antes de pedir a un proveedor, revisa si alguno de sus productos está en esta lista.</p></div></div>`;
}

const WASTE_TONES=['s1','s2','s3','s4'];
function viewWaste(){
  const r=C().waste({moves:P.moves,products:products(),costs:costs(),rows:P.rows,today:todayIso(),months:6});
  const top=r.top[0];
  const kpis=`<div class="sx-kpis">${kpi(`Mermas de ${monthName(r.months[5])}`,money(r.current),r.shareOfSales!=null?`${pct(r.shareOfSales,1)} de la venta de tienda`:'a costo, sin IVA',r.current?'warn':'ok')}
    ${kpi('Contra el mes anterior',`${r.delta>0?'+':''}${money(r.delta)}`,r.deltaPct==null?'sin mermas el mes pasado':`${r.deltaPct>0?'+':''}${pct(r.deltaPct)}`)}
    ${kpi('Motivo que más pesa',r.main?esc(r.main.name):'—',r.main?`${money(r.main.value)} · ${pct(r.main.share)}`:'sin mermas')}
    ${kpi('Producto que más pierde',top?`<span class="si-kname" title="${esc(top.name)}">${esc(top.name)}</span>`:'—',top?`${money(top.value)} · ${esc(top.reason.toLowerCase())}`:'')}</div>`;
  const max=Math.max(...r.totals,1);
  const bars=r.months.map((m,i)=>{
    const g=r.grid[i];
    const segs=g.map((v,k)=>v>0?`<span class="${WASTE_TONES[k]}" style="height:${(v/max*160).toFixed(1)}px" title="${esc(`${r.reasons[k]} · ${monthName(m)}: ${money(v)}`)}"></span>`:'').reverse().join('');
    return `<div class="si-col"><em>${r.totals[i]?big(r.totals[i]):''}</em>${segs}</div>`;
  }).join('');
  const chart=`<div class="si-legend">${r.reasons.map((x,k)=>`<span><i class="${WASTE_TONES[k]}"></i>${esc(x)}</span>`).join('')}</div>
    <div class="si-vb">${bars}</div><div class="si-vbx">${r.months.map(m=>`<span>${monthName(m).slice(0,3)}</span>`).join('')}</div>`;
  const maxTop=Math.max(...r.top.map(t=>t.value),1);
  const tops=r.top.slice(0,6).map(t=>hbar(t.name,`${esc(t.reason.toLowerCase())} · ${fmt(t.qty)} un.`,t.value,maxTop,money(t.value),WASTE_TONES[r.reasons.indexOf(t.reason)])).join('');
  const table=`<details class="si-det"><summary>Ver en tabla</summary><div class="sx-tw"><table class="sx-table"><thead><tr><th>Mes</th>${r.reasons.map(x=>`<th class="n">${esc(x)}</th>`).join('')}<th class="n">Total</th></tr></thead><tbody>${r.months.map((m,i)=>`<tr><td>${monthName(m)}</td>${r.grid[i].map(v=>`<td class="n">${money(v)}</td>`).join('')}<td class="n"><b>${money(r.totals[i])}</b></td></tr>`).join('')}</tbody></table></div></details>`;
  return `${kpis}<div class="si-g2"><div class="sx-card"><h3>Mermas por mes y motivo</h3><p class="sx-sub">A costo, sin IVA. Sale de las mermas registradas en Inventarios.</p>${chart}${table}${noCostNote(r.noCost,'con merma este mes','con merma este mes')}</div>
    <div class="sx-card"><h3>Los que más se pierden</h3><p class="sx-sub">${monthName(r.months[5])[0].toUpperCase()+monthName(r.months[5]).slice(1)}, a costo</p>${tops||empty('Sin mermas este mes','No hay mermas registradas con costo.')}</div></div>`;
}

/* --------------------------------------------------------- conteo rápido */
const SHIFT={M:'Mañana',T:'Tarde',N:'Noche'};
function viewCount(){
  if(P.qcState==='missing')return alertBox('warn','Falta activarlo en Supabase',' El conteo rápido necesita la migración 20261231120000_conteo_rapido.sql. Lo demás de Números de tienda funciona igual.');
  if(P.qcState==='error'||!P.qc)return alertBox('','No se pudo leer el conteo rápido',' Revisa la conexión y toca Actualizar.',`<button type="button" class="btn" data-si-reload>Actualizar</button>`);
  const qc=P.qc,admin=isAdmin(),Cc=C();
  const r=Cc.quickDiffs({counts:P.counts,moves:P.moves,rows:P.rows,products:products(),costs:costs(),hourly:appState()?.salesHourly||{},today:todayIso()});
  const kpis=`<div class="sx-kpis">${kpi('Diferencia del mes',admin?money(r.monthValue):`${fmt(r.shorts)} faltas`,admin?`a costo · ${fmt(r.withDiff)} con diferencia`:'productos con faltante',r.monthValue<0||r.shorts?'warn':'ok')}
    ${kpi('Conteos del mes',fmt(r.monthCounts),'en la entrega de turno')}
    ${kpi('Turno con más faltas',r.worstShift?r.worstShift.name:'—',r.worstShift?`${r.worstShift.n} falta${r.worstShift.n===1?'':'s'} este mes`:'ninguna falta')}
    ${kpi('Esperando ventas',fmt(r.pending),'se calcula al importar las ventas del día')}</div>`;
  const form=qc.active&&qc.products?.length?`<div class="sx-card si-qc"><div class="sx-ph"><div><h3>Contar ahora · ${SHIFT[qc.slot?.slice(-1)]||''}</h3><p class="sx-sub">${qc.products.length} productos. Cuenta lo que hay, sin mirar el sistema.</p></div></div>
      ${qc.products.map(p=>`<label class="si-cnt"><span><b>${esc(p.name)}</b><small>${esc([p.inventory,p.unit].filter(Boolean).join(' · '))}${p.fixed?'':' · rota'}</small></span><input type="number" min="0" step="1" inputmode="numeric" data-si-qc="${esc(p.id)}" value="${esc(P.qcForm[p.id]??'')}" aria-label="Cantidad de ${esc(p.name)}"></label>`).join('')}
      <button type="button" class="btn primary si-send" data-si-qc-send${P.qcBusy?' disabled':''}>${P.qcBusy?'Guardando…':'Enviar conteo'}</button></div>`
    :`<div class="sx-card">${empty(qc.active?'No hay productos para contar':'El conteo rápido está apagado',admin?'Elige qué contar y actívalo abajo.':'El administrador lo activa en esta misma pantalla.',ICON.count,'info')}</div>`;
  const days=r.days;
  const grid=`<div class="si-grid" style="grid-template-columns:52px repeat(${days.length},minmax(0,1fr))"><div></div>${days.map(d=>`<div class="h">${Number(d.slice(8))}</div>`).join('')}
    ${['M','T','N'].map(s=>`<div class="l">${SHIFT[s]}</div>${days.map(d=>{const g=r.grid[`${d}|${s}`];const st=g?.status||'';return `<div class="c ${st}" title="${esc(`${dm(d)} ${SHIFT[s]}: ${!g?'sin conteo':st==='short'?'faltó':st==='over'?'sobró':st==='pending'?'esperando ventas':'cuadra'}${g&&admin&&g.value?` · ${money(g.value)}`:''}`)}"></div>`}).join('')}`).join('')}</div>
    <div class="si-legend"><span><i class="short"></i>Faltó</span><span><i class="over"></i>Sobró</span><span><i class="okc"></i>Cuadra</span><span><i class="pending"></i>Esperando ventas</span></div>`;
  const st=appState();
  const rows=r.pairs.filter(x=>x.status!=='ok').slice(0,20).map(x=>{
    const people=Cc.shiftPeople(st,x.date,x.shift);
    return `<tr><td>${dm(x.date)}</td><td>${SHIFT[x.shift]}${people.length?`<small>${esc(people.join(', '))}</small>`:''}</td><td>${esc(x.name)}<small>contó ${esc(x.by||'—')}</small></td><td class="n">${x.status==='pending'?'—':dec(x.expected)}</td><td class="n">${fmt(x.end)}</td>
      <td class="n"><b class="${x.status==='short'?'si-bad':x.status==='over'?'si-warn':''}">${x.status==='pending'?'…':`${x.round>0?'+':''}${x.round}`}</b></td>${admin?`<td class="n">${x.value==null?'—':money(x.value)}</td>`:''}</tr>`;
  }).join('');
  const table=rows?`<div class="sx-tw si-t"><table class="sx-table"><thead><tr><th>Día</th><th>Turno</th><th>Producto</th><th class="n">Esperado</th><th class="n">Contado</th><th class="n">Dif.</th>${admin?'<th class="n">A costo</th>':''}</tr></thead><tbody>${rows}</tbody></table></div>`
    :`<p class="si-note">${r.pairs.length?'Todos los conteos cuadran.':'Las diferencias aparecen desde el segundo conteo de cada producto.'}</p>`;
  return `${kpis}<div class="si-g2 si-g2b">${form}<div class="sx-card"><h3>Diferencias por turno</h3><p class="sx-sub">Últimos 14 días. Se compara con el conteo anterior más lo que entró y lo que se vendió entremedio.</p>${grid}${table}
    <p class="si-note">Las ventas del POS vienen por día: se reparten por hora con el mapa de ventas por hora (Análisis de ventas). Diferencias de 1 pueden ser ruido; varias seguidas en el mismo turno, no.</p></div></div>${admin?configHtml(qc):''}`;
}
function configHtml(qc){
  const cfg=qc.config||{};
  const all=products();
  const invs=(invState()?.overview?.inventories||[]).filter(i=>i.active);
  const fixed=new Set(cfg.fixed_products||[]);
  const rot=new Set(cfg.rotate_inventories||[]);
  const options=all.filter(p=>!fixed.has(p.id)).sort((a,b)=>a.inventoryName.localeCompare(b.inventoryName)||a.name.localeCompare(b.name));
  return `<details class="sx-card si-cfg"${P.cfgOpen||!cfg.active?' open':''}><summary><h3>Qué se cuenta</h3><span class="sx-chip ${cfg.active?'ok':''}">${cfg.active?'Activo':'Apagado'}</span></summary>
    <label class="si-sw"><input type="checkbox" data-si-cfg="active"${cfg.active?' checked':''}> Activar el conteo rápido en el portal de las trabajadoras y en esta pantalla</label>
    <div class="si-cfgr"><b>Siempre (por ejemplo, los cigarrillos)</b><div class="si-chips">${[...fixed].map(id=>{const p=all.find(x=>x.id===id);return `<span class="si-chip">${esc(p?p.name:'Producto')}<button type="button" data-si-unfix="${esc(id)}" aria-label="Quitar">×</button></span>`}).join('')||'<span class="sx-muted">Ninguno</span>'}</div>
      <select data-si-fix><option value="">Agregar producto…</option>${options.map(p=>`<option value="${esc(p.id)}">${esc(`${p.inventoryName} · ${p.name}`)}</option>`).join('')}</select></div>
    <div class="si-cfgr"><b>Además, rotan</b><div class="si-row"><input type="number" min="0" max="15" step="1" data-si-cfg="rotate_count" value="${esc(cfg.rotate_count??4)}" aria-label="Productos que rotan"> productos de ${invs.map(i=>`<label class="si-ck"><input type="checkbox" data-si-rot="${esc(i.id)}"${rot.has(i.id)?' checked':''}> ${esc(i.name)}</label>`).join('')}</div>
      <small class="sx-muted">Cambian en cada turno, así con los días se revisa todo.</small></div>
    <p class="si-note">La trabajadora del turno que entra ve en su portal la tarjeta «Conteo rápido» con estos productos. Solo cuenta: no cambia el stock.</p></details>`;
}
async function saveConfig(patch){
  const cfg={...(P.qc?.config||{}),...patch};
  const db=client();if(!db)return;
  try{
    const res=await db.rpc('inv_quick_count_config_save',{p_company_id:invState().companyId,p_config:{active:Boolean(cfg.active),fixed_products:cfg.fixed_products||[],rotate_inventories:cfg.rotate_inventories||[],rotate_count:Math.max(0,Math.min(15,Number(cfg.rotate_count)||0))}});
    if(res.error)throw res.error;
    P.qc=res.data;P.cfgOpen=true;notify('Conteo rápido guardado');
  }catch(error){notify(error?.message||'No se pudo guardar.')}
  parts()?.render();
}
async function sendCount(){
  const list=(P.qc?.products||[]).map(p=>({product_id:p.id,qty:P.qcForm[p.id]}));
  if(list.some(l=>l.qty===''||l.qty==null||!/^\d{1,6}$/.test(String(l.qty)))){notify('Falta contar algún producto.');return}
  P.qcBusy=true;parts()?.render();
  try{
    const res=await client().rpc('inv_quick_count_submit',{p_request_id:A().uuid(),p_company_id:invState().companyId,p_lines:list.map(l=>({product_id:l.product_id,qty:Number(l.qty)}))});
    if(res.error)throw res.error;
    P.qcForm={};notify('Conteo enviado');
    await load({force:true});
  }catch(error){notify(error?.message||'No se pudo enviar el conteo.')}
  P.qcBusy=false;parts()?.render();
}

/* ------------------------------------------------------------ costos */
function viewCosts(){
  const Cc=C(),today=todayIso();
  const idx=Cc.salesIndex(P.rows);
  const q=Cc.norm(P.costQ);
  const all=products().filter(p=>!q||Cc.norm(`${p.name} ${p.code} ${p.brand||''} ${p.category||''}`).includes(q));
  const cs=costs();
  const withCost=products().filter(p=>Cc.decodeCost(cs[p.id])).length;
  const from=Cc.addDays(today,-60);
  const rows=all.slice(0,200).map(p=>{
    const e=Cc.decodeCost(cs[p.id]);
    const m=idx.byCode[String(p.code)]||{};let qty=0,amount=0;Object.keys(m).forEach(d=>{if(d>=from){qty+=m[d].qty;amount+=m[d].amount}});
    const price=qty?amount/qty:null;
    const mg=price&&e?(price-e.cost)/price:null;
    return `<tr><td><b>${esc(p.name)}</b><small>${esc([p.code,p.inventoryName,p.control_unit].filter(Boolean).join(' · '))}</small></td><td class="n">${price==null?'—':money(price)}<small>neto, 60 días</small></td>
      <td class="n"><input class="si-cost" type="number" min="0" step="1" inputmode="decimal" value="${e?esc(Math.round(e.cost*100)/100):''}" data-si-cost="${esc(p.id)}" aria-label="Costo de ${esc(p.name)}" placeholder="—"><small>${e?.date?`desde ${dm(e.date)}`:''}</small></td>
      <td class="n">${e?.prev!=null?`${money(e.prev)}<small>hasta ${dm(e.date)}</small>`:'—'}</td><td class="n">${mg==null?'—':`<span class="${mg<0.1?'si-bad':''}">${pct(mg)}</span>`}</td></tr>`;
  }).join('');
  return `<div class="sx-kpis">${kpi('Con costo',`${fmt(withCost)} de ${fmt(products().length)}`,'productos de Inventarios',withCost?'':'warn')}
      ${kpi('Cómo se carga','Facturas','Costo de facturas → Guardar costos')}${kpi('O a mano','Aquí','por unidad de control, sin IVA')}${kpi('Se guarda','El anterior','para ver si subió y desde cuándo')}</div>
    <div class="sx-card"><div class="sx-ph"><div><h3>Costo por producto</h3><p class="sx-sub">Por unidad de control (cajetilla, unidad, envase), neto sin IVA. Si el producto paga impuesto adicional (ILA, tabaco), inclúyelo: es costo.</p></div>
      <input class="si-q" type="search" placeholder="Buscar producto" value="${esc(P.costQ)}" data-si-q aria-label="Buscar producto"></div>
      <div class="sx-tw si-t"><table class="sx-table"><thead><tr><th>Producto</th><th class="n">Precio venta</th><th class="n">Costo</th><th class="n">Anterior</th><th class="n">Margen</th></tr></thead><tbody>${rows||`<tr><td colspan="5" class="sx-muted">Sin productos.</td></tr>`}</tbody></table></div>
      ${all.length>200?`<p class="si-note">Se muestran 200 de ${fmt(all.length)}: usa el buscador.</p>`:''}</div>`;
}
function saveCost(id,value){
  const st=appState();if(!st||!isAdmin())return;
  const v=Number(String(value).replace(',','.'));
  st.productCosts=st.productCosts&&typeof st.productCosts==='object'?st.productCosts:{};
  if(!String(value).trim()){delete st.productCosts[id]}
  else{if(!(v>0))return;st.productCosts[id]=C().setCost(st.productCosts[id],v,todayIso())}
  window.ShiftControlState?.save?.();
}

/* Precio sugerido: subió el costo (factura o catálogo) y el precio no. */
const targetOf=()=>P.target==='keep'?null:Number(P.target);
function suggestions(){
  const st=appState()||{};
  return C().priceSuggestions({products:products(),rows:P.rows,costs:costs(),catalogs:st.supplierCatalogs||{},done:st.priceDone||{},today:todayIso(),target:targetOf()});
}
function viewPrices(){
  const r=suggestions(),keep=P.target==='keep';
  const kpis=`<div class="sx-kpis">${kpi('Para revisar',r.items.length?`${r.items.length} producto${r.items.length===1?'':'s'}`:'Ninguno',r.items.length?'subió el costo y el precio no':'los precios acompañan al costo',r.items.length?'warn':'ok')}
    ${kpi('Dejas de ganar',r.items.length?`~${big(r.extra)}`:'$0','al mes, con lo que se vende hoy, sin IVA',r.extra?'warn':'')}
    ${kpi('Alza del costo',r.avgUp==null?'—':`+${pct(r.avgUp,1)}`,'promedio de los que subieron')}
    ${kpi('Margen buscado',keep?'El de antes':pct(targetOf()),keep?'el que tenía cada producto antes del alza':'el mismo para todos')}</div>`;
  const bar=`<div class="po-bar"><div class="po-cov"><small>Margen</small>${seg('si-target',[['keep','Mantener el de antes'],['0.25','25 %'],['0.3','30 %'],['0.35','35 %']],P.target)}</div>${r.items.length?`<button type="button" class="btn pri si-copyp" data-si-copyp>${svg(ICON.copy)}Copiar precios nuevos para el POS</button>`:''}</div>`;
  if(!r.items.length)return `${kpis}${bar}<div class="sx-card">${empty('No hay precios que subir','Cuando una factura o el catálogo del proveedor traigan un costo más alto y el POS siga cobrando lo mismo, aparece aquí con el precio sugerido.')}</div>`;
  const rows=r.items.map(i=>{
    const src=i.source==='catálogo'?`catálogo${i.supplier?` · ${esc(i.supplier)}`:''}`:'factura';
    return `<tr><td><b>${esc(i.name)}</b><small><span class="sx-chip ${i.source==='catálogo'?'info':''}">${src}</span> desde el ${dm(i.date)}${i.taxIn?' · precio del fabricante: revisa su lista':''}</small></td>
      <td class="n">${money(i.prev)} → <b>${money(i.cost)}</b><small class="si-down">+${pct(i.costUp,1)}</small></td>
      <td class="n">${money(i.priceNow)}<small>margen ${pct(i.marginNow)}</small></td>
      <td class="n si-sug"><b>${money(i.suggested)}</b><small>margen ${pct(i.marginNew)}${keep?` (antes ${pct(i.marginBefore)})`:''}</small></td>
      <td class="n">${i.extra?`<b class="si-up">+${money(i.extra)}</b><small>${fmt(i.monthQty)} al mes</small>`:'<span class="sx-muted">—</span>'}</td>
      <td class="n"><button type="button" class="btn sm" data-si-done="${esc(i.id)}" data-sign="${esc(i.sign)}">Ya lo cambié</button></td></tr>`;
  }).join('');
  return `${kpis}${bar}<div class="sx-card"><div class="sx-ph"><div><h3>Precios para subir</h3><p class="sx-sub">Precio con IVA, redondeado hacia arriba (a $10, o terminado en 90 desde $1.000). «Ganas más» = (precio sugerido − precio de hoy) × lo vendido en 30 días, sin IVA.</p></div></div>
    <div class="sx-tw si-t si-pt"><table class="sx-table"><thead><tr><th>Producto</th><th class="n">Costo por unidad</th><th class="n">Precio hoy</th><th class="n">Sugerido</th><th class="n">Ganas más</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="si-note">El precio de hoy sale de lo que cobró el POS en los últimos 7 días. Cuando lo cambies en el POS y se importen las ventas, el producto sale solo de la lista; «Ya lo cambié» lo saca altiro hasta la próxima alza.</p></div>`;
}
function markDone(id,sign){
  const st=appState();if(!st||!isAdmin())return;
  st.priceDone=st.priceDone&&typeof st.priceDone==='object'?st.priceDone:{};
  st.priceDone[id]=sign;window.ShiftControlState?.save?.();
}

/* -------------------------------------------------------------- vista */
function view(){
  const X=parts(),S=invState();
  if(!X||!S||!C())return '';
  const head=X.head('Números de tienda','Margen, precio sugerido, venta perdida, vencimientos, plata parada, mermas y conteo rápido, con los datos que ya están en Inventarios y en las ventas del POS.','');
  if(!canSee())return `${head}${X.nav()}<div class="sx"><div class="sx-card">${empty('Solo para administración y jefa de tienda','',ICON.info,'info')}</div></div>`;
  if(P.status!=='ready'){
    if(P.status==='error')return `${head}${X.nav()}<div class="sx">${alertBox('','No se pudieron leer los datos',esc(P.error),`<button type="button" class="btn" data-si-reload>Reintentar</button>`)}</div>`;
    return `${head}${X.nav()}<div class="inv-skel" aria-busy="true"><div class="inv-stats"><i></i><i></i><i></i><i></i></div><div class="inv-cards"><i class="c"></i><i class="c"></i></div></div>`;
  }
  const tabs=`<div class="po-bar si-bar">${seg('si-sec',visible().map(([k,l])=>[k,l]),P.sec)}<button type="button" class="btn" data-si-reload>Actualizar</button></div>`;
  const warn=P.warn.filter(Boolean).map(w=>alertBox('warn',w,' Lo demás se muestra con lo que sí se pudo leer.')).join('');
  const body={margin:viewMargin,prices:viewPrices,lost:viewLost,expiry:viewExpiry,idle:viewIdle,waste:viewWaste,count:viewCount,costs:viewCosts}[P.sec]||viewMargin;
  let html='';
  try{html=body()}catch(error){html=alertBox('','No se pudo armar esta parte',esc(error?.message||''))}
  return `${head}${X.nav()}<div class="sx si" data-si-sec-now="${esc(P.sec)}">${tabs}${warn}${html}</div>`;
}

/* ------------------------------------------------------------ eventos */
document.addEventListener('click',event=>{
  const t=event.target.closest('#inventoryRoot [data-si-sec],#inventoryRoot [data-si-sort],#inventoryRoot [data-si-month],#inventoryRoot [data-si-horizon],#inventoryRoot [data-si-reload],#inventoryRoot [data-si-copy],#inventoryRoot [data-si-qc-send],#inventoryRoot [data-si-unfix],#inventoryRoot [data-si-target],#inventoryRoot [data-si-copyp],#inventoryRoot [data-si-done]');
  if(!t)return;
  const d=t.dataset;
  if(d.siSec){P.sec=d.siSec;parts()?.render();window.scrollTo({top:0});return}
  if(d.siSort){P.sort=d.siSort;parts()?.render();return}
  if(d.siMonth!==undefined){P.monthBack=Number(d.siMonth)||0;parts()?.render();return}
  if(d.siHorizon){P.horizon=Number(d.siHorizon)||45;parts()?.render();return}
  if(d.siReload!==undefined){P.status='loading';parts()?.render();load({force:true}).then(()=>parts()?.render());return}
  if(d.siCopy!==undefined){const text=expiryText();navigator.clipboard?.writeText(text).then(()=>notify('Lista copiada'),()=>window.prompt('Copia la lista:',text));return}
  if(d.siQcSend!==undefined){sendCount();return}
  if(d.siTarget){P.target=d.siTarget;parts()?.render();return}
  if(d.siCopyp!==undefined){const text=C().priceListText(suggestions().items);navigator.clipboard?.writeText(text).then(()=>notify('Precios copiados'),()=>window.prompt('Copia los precios:',text));return}
  if(d.siDone){markDone(d.siDone,d.sign);parts()?.render();notify('Listo: sale de la lista hasta la próxima alza');return}
  if(d.siUnfix){const c=P.qc?.config||{};saveConfig({fixed_products:(c.fixed_products||[]).filter(x=>x!==d.siUnfix)});return}
});
document.addEventListener('change',event=>{
  const t=event.target;if(!t.closest||!t.closest('#inventoryRoot'))return;
  const d=t.dataset;
  if(d.siCost){saveCost(d.siCost,t.value);parts()?.render();return}
  if(d.siFix!==undefined&&t.value){const c=P.qc?.config||{};saveConfig({fixed_products:[...(c.fixed_products||[]),t.value]});return}
  if(d.siRot){const c=P.qc?.config||{};const set=new Set(c.rotate_inventories||[]);t.checked?set.add(d.siRot):set.delete(d.siRot);saveConfig({rotate_inventories:[...set]});return}
  if(d.siCfg==='active'){saveConfig({active:t.checked});return}
  if(d.siCfg==='rotate_count'){saveConfig({rotate_count:Number(t.value)||0});return}
});
document.addEventListener('input',event=>{
  const t=event.target;if(!t.closest||!t.closest('#inventoryRoot'))return;
  if(t.dataset.siQc){P.qcForm[t.dataset.siQc]=t.value.trim();return}
  if(t.dataset.siQ!==undefined){
    P.costQ=t.value;
    const pos=t.selectionStart;parts()?.render();
    const again=document.querySelector('#inventoryRoot [data-si-q]');if(again){again.focus();try{again.setSelectionRange(pos,pos)}catch(_e){}}
  }
});

window.StoreInsights={load,view,canSee,state:P,suggestions};
})();
