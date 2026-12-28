(function(){
'use strict';

/* Insumos de la tienda (solo administrador): vasos, tapas, café, azúcar, servilletas, bolsas… con lo que queda, el
   mínimo y la lista de compras para mandar por WhatsApp. La tienda avisa desde su portal «se está acabando» o «se
   acabó» (portal_items «supplies» y portal_reports «supply», migración 20270131120000_tienda_incognito.sql); el
   aviso llega aquí y a la Bandeja. Sin la migración, la lista funciona igual con lo que se anota a mano.
   Guarda en state.supplies. Cálculos en supplies-calc.js. */

const K=window.OpsKit;
const C=()=>window.SuppliesCalc;
const SEEN=new Set();
const S={form:null,error:'',published:'',importing:false};
const cfg=()=>{const st=K.appState();if(!st)return {items:[],alerts:[]};
  if(!st.supplies||typeof st.supplies!=='object'||Array.isArray(st.supplies))st.supplies={items:[],alerts:[]};
  const x=st.supplies;if(!Array.isArray(x.items))x.items=[];if(!Array.isArray(x.alerts))x.alerts=[];return x};
const qtyText=(n,unit)=>C().plural(n,unit);
const ago=iso=>{const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';const m=Math.round((Date.now()-d.getTime())/60000);
  return m<1?'recién':m<60?`hace ${m} min`:m<24*60?`hace ${Math.round(m/60)} h`:K.wdm(iso.slice(0,10))};
const ICON_CUP='<path d="M5 8h12l-1.5 12h-9z"/><path d="M4 5h14v3H4z"/><path d="M17 11h1.5a2 2 0 0 1 0 4H16.6"/>';

async function publish(){
  const c=cfg();
  const data={items:c.items.map(i=>({id:i.id,name:i.name,unit:i.unit||''}))};
  const sig=JSON.stringify(data);if(S.published===sig)return;
  const id=await K.portal.save({kind:'supplies',ref:'list',area:'TIENDA',title:'Insumos de la tienda',data,ack_required:false,active:c.items.length>0});
  if(id)S.published=sig;
}
async function importReports(){
  if(S.importing||!K.isAdmin())return 0;
  S.importing=true;
  let reps=[];
  try{reps=await K.portal.reports('supply')}finally{S.importing=false}
  // Cada registro una sola vez por sesión (por si se lee de nuevo antes de quedar marcado como recibido).
  reps=reps.filter(r=>r&&r.id&&!SEEN.has(r.id));reps.forEach(r=>SEEN.add(r.id));
  if(!reps.length)return 0;
  const c=cfg();
  reps.forEach(r=>{const d=r.data||{};C().addAlert(c,{id:r.id,itemId:String(d.id||''),name:String(d.name||'').slice(0,80),level:d.level,by:r.employee_name||'La tienda',at:r.created_at})});
  K.save();
  if(K.$('insumos')?.classList.contains('active'))render();
  K.portal.handle(reps.map(r=>r.id));
  return reps.length;
}

const chipOf=st=>st==='agotado'?K.chip('Se acabó','bad'):st==='comprar'?K.chip('Comprar','warn'):st==='ok'?K.chip('Bien','ok'):K.chip('Sin anotar');
function render(){
  const root=K.$('insumosRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const c=cfg();
  const head=`<div class="sx-head"><div><h1>Insumos de la tienda</h1><p>Vasos, café, servilletas y todo lo que se gasta. Anota cuánto queda; lo que llega al mínimo pasa a la lista de compras. La tienda avisa desde su portal cuando algo se está acabando.</p></div>
    <div class="sx-acts"><button type="button" class="btn" data-sp-config>${K.svg(K.ICON.edit)}Insumos</button></div></div>`;
  if(!c.items.length){
    root.innerHTML=`<div class="sx op">${head}<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${K.svg(ICON_CUP)}</span><b>Agrega los insumos</b>Puedes partir con una lista de lo típico de una tienda y después ajustarla.<div style="margin-top:12px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button type="button" class="btn primary" data-sp-defaults>${K.svg(K.ICON.plus)}Usar la lista típica</button><button type="button" class="btn" data-sp-config>Armarla desde cero</button></div></div></div>${K.portal.note()}</div>`;
    return;
  }
  const list=C().shoppingList(c.items,c.alerts);
  const open=c.alerts.filter(a=>!a.doneAt).sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  const cost=list.reduce((s,x)=>s+(x.cost||0),0),noCost=list.filter(x=>x.cost===null).length;
  const okN=c.items.filter(i=>C().statusOf(i,c.alerts).status==='ok').length;
  const kp=[
    K.kpi('Por comprar',String(list.length),list.length?K.esc(list.slice(0,2).map(x=>x.name.toLowerCase()).join(', ')+(list.length>2?'…':'')):'nada por ahora',list.some(x=>x.status==='agotado')?'bad':list.length?'warn':'ok'),
    K.kpi('Avisos de la tienda',String(open.length),open.length?K.esc(`${open[0].by||'La tienda'} · ${ago(open[0].at)}`):'sin avisos abiertos',open.length?'warn':''),
    K.kpi('Costo estimado',cost?K.money(cost):'—',noCost?`${noCost} sin precio`:'de la lista de compras'),
    K.kpi('Al día',`${okN} de ${c.items.length}`,'sobre el mínimo')
  ].join('');
  const rows=c.items.map(i=>{
    const st=C().statusOf(i,c.alerts);
    return `<tr><td><b>${K.esc(i.name)}</b>${i.supplier?`<small>${K.esc(i.supplier)}</small>`:''}</td>
      <td><div class="sp-step"><button type="button" class="btn" data-sp-step="${K.esc(i.id)}|-1" aria-label="${K.esc(`Uno menos de ${i.name}`)}">−</button><input data-k="stock.${K.esc(i.id)}" value="${K.esc(i.stock??'')}" inputmode="decimal" aria-label="${K.esc(`Queda de ${i.name}`)}" placeholder="—"><button type="button" class="btn" data-sp-step="${K.esc(i.id)}|1" aria-label="${K.esc(`Uno más de ${i.name}`)}">+</button></div><small>${K.esc(i.unit||'')}</small></td>
      <td class="op-n">${i.min===''||i.min===undefined||i.min===null?'—':K.esc(qtyText(Number(i.min),i.unit))}</td>
      <td>${chipOf(st.status)}${st.alert?`<small>${K.esc(`${st.alert.by||'La tienda'}: ${st.alert.level==='agotado'?'se acabó':'queda poco'} · ${ago(st.alert.at)}`)}</small>`:''}</td></tr>`;
  }).join('');
  const shop=list.length?`<div class="sp-list">${list.map(x=>`<div class="sp-li ${x.status==='agotado'?'bad':''}"><div><b>${K.esc(x.name)}</b><small>${K.esc(qtyText(x.qty,x.unit))}${x.supplier?` · ${K.esc(x.supplier)}`:''}${x.cost?` · ${K.money(x.cost)}`:''}${x.status==='agotado'?' · se acabó':''}</small></div>
      <button type="button" class="btn" data-sp-bought="${K.esc(x.id)}">${K.svg(K.ICON.ok)}Ya lo compré</button></div>`).join('')}</div>
    <div class="op-acts" style="margin-top:12px"><button type="button" class="btn primary" data-sp-wa>${K.svg(K.ICON.send)}Enviar por WhatsApp</button><button type="button" class="btn" data-sp-copy>${K.svg(K.ICON.copy)}Copiar lista</button></div>`
    :`<div class="sx-empty" style="padding:18px 8px">No hay nada por comprar.</div>`;
  const alerts=open.length?`<div class="sx-card"><div class="sx-ph"><div><h3>Avisos de la tienda</h3><p class="sx-sub">Llegan desde el portal. Se cierran solos al marcar «Ya lo compré».</p></div></div><div class="op-hists">${open.slice(0,8).map(a=>`<div class="op-hist"><b>${K.esc(a.name)}: ${a.level==='agotado'?'se acabó':'queda poco'}</b><small>${K.esc(a.by||'La tienda')} · ${K.esc(ago(a.at))}</small></div>`).join('')}</div></div>`:'';
  root.innerHTML=`<div class="sx op sp">${head}<div class="sx-kpis">${kp}</div>
    <div class="op-two"><div><div class="sx-card"><div class="sx-ph"><div><h3>Lo que queda</h3><p class="sx-sub">Usa − y + o escribe la cantidad. Al llegar al mínimo pasa a la lista de compras.</p></div></div>
      <div class="op-tw"><table class="op-t sp-t"><thead><tr><th>Insumo</th><th>Queda</th><th class="op-n">Mínimo</th><th>Estado</th></tr></thead><tbody>${rows}</tbody></table></div>${K.portal.note()}</div></div>
    <div><div class="sx-card"><div class="sx-ph"><div><h3>Lista de compras</h3><p class="sx-sub">Lo agotado primero. La cantidad es la compra habitual o lo que falta para el doble del mínimo.</p></div></div>${shop}</div>${alerts}</div></div></div>`;
}
function setStock(id,v){
  const it=cfg().items.find(i=>i.id===id);if(!it)return;
  const n=K.parseNum(v);
  if(String(v).trim()==='')it.stock='';else if(Number.isFinite(n)&&n>=0)it.stock=n;else{K.toast('Escribe la cantidad con números.');return render()}
  it.countedAt=new Date().toISOString();
  K.save();K.keep(render);
}
async function share(mode){
  const c=cfg(),list=C().shoppingList(c.items,c.alerts);
  const text=C().whatsappText(list,K.wdm(K.today()));if(!text)return;
  if(mode==='wa'){window.open(`https://wa.me/?text=${encodeURIComponent(text)}`,'_blank','noopener');return}
  try{await navigator.clipboard.writeText(text);K.toast('Lista copiada')}catch(_e){K.modal(`<h3>Lista de compras</h3><p>Cópiala desde aquí:</p><textarea class="sp-copy" readonly rows="10">${K.esc(text)}</textarea><div class="sx-mod-acts"><button type="button" class="btn primary" data-op-close>Listo</button></div>`,{label:'Lista de compras'})}
}

/* ------------------------------------------------------------ editar la lista */
function configForm(){
  const rows=S.form.map((x,i)=>`<div class="sp-row"><input data-sp-p="name" data-i="${i}" value="${K.esc(x.name)}" maxlength="60" placeholder="Insumo" aria-label="Insumo">
    <input data-sp-p="unit" data-i="${i}" value="${K.esc(x.unit||'')}" maxlength="20" placeholder="Unidad (paquetes)" aria-label="Unidad">
    <input data-sp-p="min" data-i="${i}" value="${K.esc(x.min??'')}" inputmode="decimal" placeholder="Mínimo" aria-label="Mínimo">
    <input data-sp-p="buy" data-i="${i}" value="${K.esc(x.buy??'')}" inputmode="decimal" placeholder="Se compran" aria-label="Compra habitual">
    <input data-sp-p="cost" data-i="${i}" value="${K.esc(x.cost??'')}" inputmode="numeric" placeholder="Precio c/u" aria-label="Precio por unidad">
    <input data-sp-p="supplier" data-i="${i}" value="${K.esc(x.supplier||'')}" maxlength="50" placeholder="Dónde se compra" aria-label="Proveedor">
    <button type="button" class="btn" data-sp-rm="${i}" aria-label="Quitar">${K.svg(K.ICON.x)}</button></div>`).join('');
  return `<h3>Insumos</h3><p>«Mínimo»: cuando quede eso o menos, pasa a la lista. «Se compran»: cuánto se compra de una vez. El precio y dónde se compra son opcionales.</p>
    <div class="sp-rows">${rows||'<p class="op-dim">Todavía no hay insumos.</p>'}</div><button type="button" class="btn" data-sp-add>${K.svg(K.ICON.plus)}Agregar insumo</button>
    <div class="sx-err">${K.esc(S.error)}</div><div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-sp-save>Guardar</button></div>`;
}
const showConfig=()=>K.modal(configForm(),{wide:true,label:'Insumos'});
const numOr=v=>{const n=K.parseNum(v);return String(v??'').trim()===''||!Number.isFinite(n)||n<0?'':n};
function saveConfig(){
  const c=cfg();
  const old=new Map(c.items.map(i=>[i.id,i]));
  c.items=S.form.filter(x=>String(x.name).trim()).map(x=>({...(old.get(x.id)||{}),id:x.id||K.newId('su'),name:String(x.name).trim().slice(0,60),unit:String(x.unit||'').trim().slice(0,20),
    min:numOr(x.min),buy:numOr(x.buy),cost:numOr(x.cost),supplier:String(x.supplier||'').trim().slice(0,50),stock:old.get(x.id)?.stock??''}));
  K.save();K.closeModal();render();publish();
  window.log?.(`Insumos: ${c.items.length} en la lista`);
}

K.view('insumos',{
  render,
  open(){importReports();publish()},
  click(t){
    if(t.hasAttribute('data-sp-config')){S.form=JSON.parse(JSON.stringify(cfg().items));if(!S.form.length)S.form.push({id:K.newId('su'),name:'',unit:'paquetes'});S.error='';showConfig();return}
    if(t.hasAttribute('data-sp-defaults')){const c=cfg();c.items=C().DEFAULTS.map(([name,unit])=>({id:K.newId('su'),name,unit,min:'',buy:'',cost:'',supplier:'',stock:''}));K.save();render();publish();K.toast('Lista típica agregada. Ajusta los mínimos en «Insumos».');return}
    if(t.dataset.spStep){const [id,d]=t.dataset.spStep.split('|');const it=cfg().items.find(i=>i.id===id);if(!it)return;setStock(id,String(Math.max(0,(Number(it.stock)||0)+Number(d))));return}
    if(t.dataset.spBought){const c=cfg(),it=c.items.find(i=>i.id===t.dataset.spBought);if(!it)return;const q=C().qtyToBuy(it,C().statusOf(it,c.alerts||[]).alert);C().bought(c,it.id,q,new Date().toISOString());K.save();render();K.toast(`${it.name}: +${qtyText(q,it.unit)}`);return}
    if(t.hasAttribute('data-sp-wa'))return share('wa');
    if(t.hasAttribute('data-sp-copy'))return share('copy');
  },
  change(t){const m=/^stock\.(.+)$/.exec(t.dataset.k||'');if(m)setStock(m[1],t.value)},
  modalInput(t){if(t.dataset.spP&&S.form)S.form[Number(t.dataset.i)][t.dataset.spP]=t.value},
  modalClick(t){
    if(t.hasAttribute('data-sp-add')){S.form.push({id:K.newId('su'),name:'',unit:'paquetes'});showConfig();setTimeout(()=>{const l=document.querySelectorAll('[data-sp-p="name"]');l[l.length-1]?.focus()},0);return}
    if(t.dataset.spRm!==undefined){S.form.splice(Number(t.dataset.spRm),1);showConfig();return}
    if(t.hasAttribute('data-sp-save'))saveConfig();
  }
});

function watchInbox(){
  const box=K.$('admin-inbox');if(!box)return;
  let was=false;
  new MutationObserver(()=>{const on=box.classList.contains('active');if(on&&!was&&K.isAdmin()&&cfg().items.length)importReports().then(n=>{if(n)window.renderAll?.()});was=on}).observe(box,{attributes:true,attributeFilter:['class']});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',watchInbox);else watchInbox();
// Avisos de la tienda e insumos agotados, en la Bandeja.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({jsArg})=>{
  if(!K.isAdmin()||!C())return [];
  const c=cfg();if(!c.items.length)return [];
  const list=C().shoppingList(c.items,c.alerts);if(!list.length)return [];
  const out=list.filter(x=>x.status==='agotado');
  return [{cat:'ops',rank:out.length?2:4,tone:out.length?'red':'yellow',icon:'box',title:out.length?(out.length===1?`Se acabó: ${out[0].name.toLowerCase()}`:`Se acabaron ${out.length} insumos`):(list.length===1?`Comprar: ${list[0].name.toLowerCase()}`:`${list.length} insumos por comprar`),
    detail:list.slice(0,4).map(x=>`${x.name} (${qtyText(x.qty,x.unit)})`).join(' · '),tag:'Insumos',actions:[{label:'Ver lista',js:`showView(${jsArg('insumos')})`,primary:true}]}];
});
window.SuppliesUI={render,importReports,publish};
})();
