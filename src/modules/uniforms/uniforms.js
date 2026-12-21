(function(){
'use strict';

/* Uniformes y elementos de seguridad (solo administrador): qué se le entregó a cada una, con talla, fecha y firma,
   cuándo toca reponer y cuánto queda en bodega por talla. Al registrar una entrega se descuenta del stock y, con la
   migración 20270102120000, a la trabajadora le llega a su portal «Recibiste: … · Confirmo que la recibí»
   (portal_items «uniform»). Sin la migración, la firma se marca a mano («firmó en papel»).
   Guarda en state.uniformItems, uniformSizes, uniformDeliveries y uniformStock. Cálculos en uniforms-calc.js. */

const K=window.OpsKit;
const C=()=>window.UniformsCalc;
const S={form:null,error:'',busy:false,synced:0};
const mmYY=iso=>iso?`${String(iso).slice(5,7)}-${String(iso).slice(0,4)}`:'';

function cellHtml(r,c){
  const label=c.status==='na'?'<span class="op-dim">no aplica</span>':c.status==='none'?'<span class="op-dim">—</span>'
    :c.status==='due'?K.chip('reponer','bad'):c.status==='unsigned'?K.chip('sin firmar','warn'):K.esc(mmYY(c.date));
  return c.status==='na'?`<td>${label}</td>`:`<td><button type="button" class="op-cell" data-un-cell="${K.esc(`${r.emp.id}|${c.item.id}`)}" title="${K.esc(c.date?`Entregada ${K.dmy(c.date)}${c.until?` · reponer ${K.dmy(c.until)}`:''}`:'Registrar entrega')}">${label}</button></td>`;
}
function render(){
  const root=K.$('uniformesRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const st=K.appState()||{},t=K.today(),sm=C().summary(st,t),g=C().grid(st,t),stock=sm.stock;
  const low=stock.low;
  const kp=[
    K.kpi('Entregas este año',String(sm.deliveries),K.plural(sm.people,'persona','personas')),
    K.kpi('Por reponer',String(sm.due),'pasaron su tiempo de uso',sm.due?'warn':''),
    K.kpi('Sin firmar',String(sm.unsigned),K.portal.status==='missing'?'marca la firma a mano':'esperando en el portal',sm.unsigned?'warn':''),
    K.kpi('Stock bajo',low.length?K.esc(low.slice(0,2).map(l=>`${l.item.name.split(' ')[0]} ${l.size}`).join(' · ')):'—',low.length?`quedan ${low.slice(0,2).map(l=>l.qty).join(' y ')}`:'hay para lo que toca entregar',low.length?'bad':'')
  ].join('');
  const rows=g.rows.map(r=>`<tr><td><button type="button" class="op-who" data-un-sizes="${K.esc(r.emp.id)}"><b>${K.esc(r.emp.name)}</b><small>${K.esc([r.area==='tienda'?'Tienda':'Isla',r.sizes.top,r.sizes.shoe].filter(Boolean).join(' · '))}${r.sizes.top||r.sizes.shoe?'':' · agregar tallas'}</small></button></td>${r.cells.map(c=>cellHtml(r,c)).join('')}</tr>`).join('');
  const table=`<div class="op-tw"><table class="op-t op-grid"><thead><tr><th>Persona</th>${g.items.map(i=>`<th>${K.esc(i.name)}<small>${i.months} meses</small></th>`).join('')}</tr></thead><tbody>${rows||`<tr><td colspan="${g.items.length+1}">Sin personas activas.</td></tr>`}</tbody></table></div>`;
  const stockHtml=stock.tables.filter(x=>x.item.sizes!=='unica'||x.cells[0]).map(x=>`<div class="op-stock"><b>${K.esc(x.item.name)}</b><div>${x.cells.map(c=>`<label class="${c.needed>c.qty?'bad':c.qty===0?'warn':''}"><small>${K.esc(c.size)}</small><input data-k="stock.${x.item.id}.${c.size}" value="${c.qty||''}" inputmode="numeric" placeholder="0" aria-label="${K.esc(`${x.item.name} talla ${c.size}`)}"></label>`).join('')}</div></div>`).join('');
  const need=low.length?`<p class="op-note op-warn">${K.esc(low.map(l=>`${l.item.name} ${l.size}`).join(', '))}: hay que comprar.${stock.needs.length?` ${K.esc(stock.needs.filter(x=>low.some(l=>l.item.id===x.item.id&&l.size===x.size)).slice(0,3).map(n=>`${n.emp.name} necesita ${n.item.name.toLowerCase()}${n.size?` ${n.size}`:''}`).join('; '))}.`:''}</p>`:'';
  root.innerHTML=`<div class="sx op">
    <div class="sx-head"><div><h1>Uniformes y elementos de seguridad</h1><p>Qué se le entregó a cada una, con talla, fecha y firma en el portal. Avisa cuando toca reponer y cuánto queda en bodega por talla.</p></div>
      <div class="sx-acts"><button type="button" class="btn" data-un-items>${K.svg(K.ICON.edit)}Prendas</button><button type="button" class="btn primary" data-un-new>${K.svg(K.ICON.plus)}Registrar entrega</button></div></div>
    <div class="sx-kpis">${kp}</div>
    <div class="sx-card"><div class="sx-ph"><div><h3>Por persona</h3><p class="sx-sub">Toca una celda para registrar o ver la entrega. Cada prenda tiene su tiempo de uso y si aplica a isla, tienda o ambas.</p></div></div>${table}${K.portal.note()}</div>
    <div class="sx-card"><div class="sx-ph"><div><h3>Stock en bodega</h3><p class="sx-sub">Escribe cuánto hay de cada talla; al registrar una entrega se descuenta solo.</p></div></div><div class="op-stocks">${stockHtml}</div>${need}</div></div>`;
}
/* ---------------------------------------------------------- entrega */
function deliveryForm(){
  const f=S.form,st=K.appState(),its=C().items(st),item=its.find(i=>i.id===f.itemId)||its[0];
  const sizes=C().SIZES[item?.sizes]||C().SIZES.unica;
  const qty=Number(st.uniformStock?.[item?.id]?.[f.size])||0;
  const prev=f.id?null:(st.uniformDeliveries||[]).filter(d=>String(d.employeeId)===String(f.employeeId)&&d.itemId===f.itemId).sort((a,b)=>String(b.date).localeCompare(String(a.date)))[0];
  return `<h3>${f.id?'Entrega':'Registrar entrega'}</h3><p>${f.id?'':'Se descuenta del stock y le llega al portal para que confirme que la recibió.'}</p>
    <div class="sx-grid2"><label class="sx-f">Persona<select data-f="employeeId"${f.id?' disabled':''}>${K.empOptions(f.employeeId)}</select></label>
      <label class="sx-f">Prenda<select data-f="itemId"${f.id?' disabled':''}>${K.opt(its.map(i=>[i.id,i.name]),f.itemId)}</select></label></div>
    <div class="sx-grid3"><label class="sx-f">Talla<select data-f="size">${K.opt(sizes.map(s=>[s,s]),f.size)}</select></label><label class="sx-f">Cantidad<input data-f="qty" inputmode="numeric" value="${K.esc(f.qty)}"></label>
      <label class="sx-f">Fecha<input type="date" data-f="date" value="${K.esc(f.date)}"></label></div>
    ${f.id?`<p class="op-note">${f.signedAt?`Firmada ${f.signedVia==='papel'?'en papel':'en el portal'} el ${K.esc(K.dmy(String(f.signedAt).slice(0,10)))}.`:'Todavía sin firmar.'}</p>`:`<p class="op-note">${qty?`Quedan ${qty} en bodega de esta talla.`:'No hay stock registrado de esta talla (igual se puede registrar).'}${prev?` Última entrega: ${K.esc(K.dmy(prev.date))}.`:''}</p>`}
    <div class="sx-err">${K.esc(S.error)}</div>
    <div class="sx-mod-acts">${f.id?`<button type="button" class="btn rq-no" data-un-del style="margin-right:auto">Eliminar</button>${f.signedAt?'':'<button type="button" class="btn" data-un-paper>Firmó en papel</button>'}`:''}<button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-un-save${S.busy?' disabled':''}>${S.busy?'Guardando…':'Guardar'}</button></div>`;
}
function sizesForm(){
  const e=K.empById(S.form.employeeId),s=S.form;
  return `<h3>Tallas de ${K.esc(e?.name||'')}</h3><div class="sx-grid2"><label class="sx-f">Ropa<select data-f="top">${K.opt([['','—'],...C().SIZES.ropa.map(x=>[x,x])],s.top)}</select></label>
    <label class="sx-f">Zapatos<select data-f="shoe">${K.opt([['','—'],...C().SIZES.zapatos.map(x=>[x,x])],s.shoe)}</select></label></div>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-un-save-sizes>Guardar</button></div>`;
}
function itemsForm(){
  const rows=S.form.items.map((x,i)=>`<div class="op-row5"><input data-un-i="name" data-i="${i}" value="${K.esc(x.name)}" maxlength="60" aria-label="Prenda"><input data-un-i="months" data-i="${i}" value="${K.esc(x.months)}" inputmode="numeric" aria-label="Meses de uso">
    <select data-un-i="area" data-i="${i}" aria-label="Aplica a">${K.opt([['ambas','Isla y tienda'],['isla','Solo isla'],['tienda','Solo tienda']],x.area)}</select><select data-un-i="sizes" data-i="${i}" aria-label="Tallas">${K.opt([['ropa','S a XXL'],['zapatos','Número'],['unica','Única']],x.sizes)}</select>
    <button type="button" class="btn" data-un-irm="${i}" aria-label="Quitar">${K.svg(K.ICON.x)}</button></div>`).join('');
  return `<h3>Prendas</h3><p>Nombre, meses de uso antes de reponer, a quién aplica y cómo se mide la talla.</p>${rows}<button type="button" class="btn" data-un-iadd>${K.svg(K.ICON.plus)}Agregar prenda</button>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-un-save-items>Guardar</button></div>`;
}
const show=()=>K.modal(S.form.kind==='sizes'?sizesForm():S.form.kind==='items'?itemsForm():deliveryForm(),{wide:S.form.kind!=='sizes',label:'Uniformes'});
function defaultSize(empId,itemId){
  const st=K.appState(),item=C().items(st).find(i=>i.id===itemId),e=K.empById(empId);
  if(!item)return '';
  const s=e?C().sizeOf(st,e,item):'';
  return s||(C().SIZES[item.sizes]||C().SIZES.unica)[item.sizes==='zapatos'?3:1]||'Única';
}
function openDelivery(empId,itemId){
  const st=K.appState(),its=C().items(st);
  S.error='';S.busy=false;
  const e=empId?K.empById(empId):null;
  const cell=e&&itemId?C().cell(st,e,its.find(i=>i.id===itemId),K.today()):null;
  if(cell?.delivery&&(cell.status==='unsigned'||cell.status==='ok')){S.form={kind:'delivery',...cell.delivery,qty:String(cell.delivery.qty||1)};return show()}
  const item=itemId||its[0]?.id;
  S.form={kind:'delivery',employeeId:empId||'',itemId:item,size:empId?defaultSize(empId,item):'',qty:'1',date:K.today()};
  if(!S.form.size)S.form.size=(C().SIZES[its.find(i=>i.id===item)?.sizes]||['Única'])[1]||'Única';
  show();
}
async function saveDelivery(){
  const f=S.form,st=K.appState();
  if(f.id){const d=K.list('uniformDeliveries').find(x=>x.id===f.id);if(d){d.date=f.date;d.size=f.size;d.qty=Number(f.qty)||1}K.save();K.closeModal();render();return}
  if(!f.employeeId){S.error='Elige a la persona.';return show()}
  const item=C().items(st).find(i=>i.id===f.itemId);
  const qty=Math.max(1,Math.round(K.parseNum(f.qty)||1));
  const d={id:K.newId('ud'),employeeId:f.employeeId,itemId:f.itemId,size:f.size,qty,date:f.date||K.today(),by:K.who(),createdAt:new Date().toISOString()};
  K.list('uniformDeliveries').push(d);
  const stock=K.obj('uniformStock');stock[f.itemId]=stock[f.itemId]||{};
  if(Number(stock[f.itemId][f.size])>0)stock[f.itemId][f.size]=Math.max(0,Number(stock[f.itemId][f.size])-qty);
  K.save();S.busy=true;show();
  const id=await K.portal.save({kind:'uniform',ref:d.id,employee_id:String(f.employeeId),title:`Recibiste: ${String(item?.name||'prenda').toLowerCase()}${f.size&&f.size!=='Única'?` (${f.size})`:''}`,
    body:`Entregada por ${K.who()} el ${K.wdm(d.date)}.`,data:{itemId:f.itemId,size:f.size,qty,date:d.date},ack_required:true});
  K.closeModal();render();
  K.toast(id?'Entrega registrada: le llegó al portal para firmar':'Entrega registrada');
}
/* Firmas del portal → entregas. */
async function syncAcks(force){
  if(!force&&Date.now()-S.synced<20000)return;S.synced=Date.now();
  const map=await K.portal.items('uniform');if(!map)return;
  let changed=0;
  K.list('uniformDeliveries').forEach(d=>{const it=map.get(String(d.id));const a=it?.acks?.[0];if(a&&!d.signedAt){d.signedAt=a.acked_at;d.signedVia='portal';changed++}});
  if(changed){K.save();render()}
  else if(K.portal.status==='missing')render();
}
K.view('uniformes',{
  render,
  open(){syncAcks()},
  click(t){
    if(t.hasAttribute('data-un-new'))return openDelivery('','');
    if(t.dataset.unCell){const [e,i]=t.dataset.unCell.split('|');return openDelivery(e,i)}
    if(t.dataset.unSizes){const s=K.appState().uniformSizes?.[t.dataset.unSizes]||{};S.form={kind:'sizes',employeeId:t.dataset.unSizes,top:s.top||'',shoe:s.shoe||''};return show()}
    if(t.hasAttribute('data-un-items')){S.form={kind:'items',items:JSON.parse(JSON.stringify(C().items(K.appState())))};return show()}
  },
  change(t){
    const m=/^stock\.([^.]+)\.(.+)$/.exec(t.dataset.k||'');
    if(m){const s=K.obj('uniformStock');s[m[1]]=s[m[1]]||{};const n=K.parseNum(t.value);s[m[1]][m[2]]=Number.isFinite(n)?Math.max(0,Math.round(n)):0;K.save();K.keep(render)}
  },
  modalInput(t){if(t.dataset.f&&S.form)S.form[t.dataset.f]=t.value;if(t.dataset.unI&&S.form)S.form.items[Number(t.dataset.i)][t.dataset.unI]=t.value},
  modalChange(t){
    if(t.dataset.unI&&S.form){S.form.items[Number(t.dataset.i)][t.dataset.unI]=t.value;return}
    if(!t.dataset.f||!S.form)return;
    S.form[t.dataset.f]=t.value;
    if(S.form.kind==='delivery'&&(t.dataset.f==='itemId'||t.dataset.f==='employeeId')){S.form.size=defaultSize(S.form.employeeId,S.form.itemId);show()}
    else if(S.form.kind==='delivery'&&t.dataset.f==='size')show();
  },
  modalClick(t){
    if(t.hasAttribute('data-un-save'))return saveDelivery();
    if(t.hasAttribute('data-un-paper')){const d=K.list('uniformDeliveries').find(x=>x.id===S.form.id);if(d){d.signedAt=new Date().toISOString();d.signedVia='papel';K.save()}K.closeModal();render();return}
    if(t.hasAttribute('data-un-del')){const st=K.appState();st.uniformDeliveries=K.list('uniformDeliveries').filter(x=>x.id!==S.form.id);K.save();K.portal.save({kind:'uniform',ref:S.form.id,employee_id:String(S.form.employeeId),title:'Entrega anulada',active:false,ack_required:true});K.closeModal();render();return}
    if(t.hasAttribute('data-un-save-sizes')){const s=K.obj('uniformSizes');s[S.form.employeeId]={top:S.form.top,shoe:S.form.shoe};K.save();K.closeModal();render();return}
    if(t.hasAttribute('data-un-iadd')){S.form.items.push({id:K.newId('ui'),name:'',months:12,area:'ambas',sizes:'ropa'});show();return}
    if(t.dataset.unIrm!==undefined){S.form.items.splice(Number(t.dataset.unIrm),1);show();return}
    if(t.hasAttribute('data-un-save-items')){K.appState().uniformItems=S.form.items.filter(x=>String(x.name).trim()).map(x=>({id:x.id||K.newId('ui'),name:String(x.name).trim(),months:Math.max(1,Math.round(K.parseNum(x.months)||12)),area:x.area||'ambas',sizes:x.sizes||'ropa'}));K.save();K.closeModal();render();return}
  }
});
window.UniformsUI={render,syncAcks};
})();
