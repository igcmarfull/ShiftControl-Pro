(function(){
'use strict';

/* Vencimientos en góndola y mermas de tienda (solo administrador): lo que vence pronto con qué hacer (retirar, combo,
   bajar precio, ofrecer con el café, dejar adelante), lo que se bota en el mes por motivo y en plata, y qué conviene
   pedir menos. Lo que anota la jefa desde el portal (portal_reports «expiry», migración 20270102120000) llega aquí.
   Lo que sobró de «Producción del día» entra como merma «preparado que sobró».
   Guarda en state.expiryItems y state.shrinkLog. Cálculos en shrink-calc.js. */

const K=window.OpsKit;
const C=()=>window.ShrinkCalc;
const S={month:'',form:null,error:'',sales:{},salesBusy:''};
const ym=()=>S.month||K.today().slice(0,7);
const prevYm=m=>{const [y,mo]=m.split('-').map(Number);const d=new Date(y,mo-2,1);return `${d.getFullYear()}-${K.pad(d.getMonth()+1)}`};

/* Venta neta de la tienda en el mes (sales_history), para el % de merma. */
async function loadSales(m){
  if(S.sales[m]!==undefined||S.salesBusy===m)return;
  const db=K.client(),company=K.companyId();if(!db||!company){S.sales[m]=null;return}
  S.salesBusy=m;
  try{
    const [y,mo]=m.split('-').map(Number),to=new Date(y,mo,1);const end=`${to.getFullYear()}-${K.pad(to.getMonth()+1)}-01`;
    let total=0,start=0;
    for(;;){
      const {data,error}=await db.from('sales_history').select('amount').eq('company_id',company).gte('sold_on',`${m}-01`).lt('sold_on',end).range(start,start+999);
      if(error)throw error;
      (data||[]).forEach(r=>{total+=Number(r.amount)||0});
      if(!data||data.length<1000||start>40000)break;start+=1000;
    }
    S.sales[m]=total>0?total:null;
  }catch(_e){S.sales[m]=null}
  S.salesBusy='';
  if(K.$('mermas')?.classList.contains('active'))render();
}
function render(){
  const root=K.$('mermasRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const st=K.appState()||{},t=K.today(),m=ym();
  loadSales(m);loadSales(prevYm(m));
  const up=C().upcoming(st,t,7),ask=C().toAsk(st,t),mo=C().month(st,m,S.sales[m]),prev=C().month(st,prevYm(m),S.sales[prevYm(m)]);
  const upNext=up.filter(i=>i.days>=0);
  const months=[...new Set([t.slice(0,7),...(st.shrinkLog||[]).map(x=>String(x.date).slice(0,7))])].filter(Boolean).sort().reverse().slice(0,12);
  const kp=[
    K.kpi('Vence en 7 días',K.plural(upNext.length,'producto','productos'),upNext.some(i=>i.value)?`${K.money(upNext.reduce((a,i)=>a+i.value,0))} a precio de costo`:'anota cada producto con su fecha',upNext.length?'warn':''),
    K.kpi('Merma del mes',K.money(mo.total),mo.pct!==null?`${K.num(mo.pct,1)} % de la venta de tienda${prev.pct!==null?` · ${K.MONTHS[Number(prevYm(m).slice(5,7))-1].slice(0,3)} ${K.num(prev.pct,1)} %`:''}`:'sin ventas de tienda cargadas',mo.pct!==null&&prev.pct!==null?(mo.pct<=prev.pct?'ok':'bad'):''),
    K.kpi('Lo que más se bota',mo.top?K.esc(mo.top.product):'—',mo.top?`${K.money(mo.top.amount)} · ${K.num(mo.top.qty)} unidades`:'sin mermas este mes'),
    K.kpi('Registros del mes',String(mo.count),mo.fromPortal?`${mo.fromPortal} desde el portal`:'anotados aquí')
  ].join('');
  const askHtml=ask.length?`<div class="op-alert warn">${K.svg(K.ICON.alert)}<div><b>¿Se vendieron o se botaron?</b><small>Vencieron sin marcar: ${K.esc(ask.map(i=>`${i.product} (${K.num(i.qty)})`).join(', '))}.</small></div></div>`:'';
  const rows=up.map(i=>`<tr class="${i.days<0?'op-late':''}"><td><b>${K.esc(i.product)}</b>${i.source==='portal'?'<small>desde el portal</small>':''}</td><td>${K.esc(i.place||'—')}</td>
    <td>${i.days<0?K.chip(`venció ${K.dm(i.date)}`,'bad'):i.days===0?K.chip('hoy','bad'):i.days===1?K.chip('mañana','warn'):K.esc(K.wdm(i.date))}</td><td class="op-n">${K.num(i.qty)}</td>
    <td>${K.esc(i.todo)}</td><td class="op-r"><button type="button" class="op-tag" data-sh-sold="${K.esc(i.id)}">Vendido</button><button type="button" class="op-tag bad" data-sh-thrown="${K.esc(i.id)}">Se botó</button><button type="button" class="op-tag" data-sh-edit="${K.esc(i.id)}">Editar</button></td></tr>`).join('');
  const table=up.length?`<div class="op-tw"><table class="op-t"><thead><tr><th>Producto</th><th>Dónde</th><th>Vence</th><th>Unid.</th><th>Qué hacer</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
    :'<div class="sx-empty">Nada por vencer en los próximos 7 días.</div>';
  const max=Math.max(1,...mo.byReason.map(r=>r.amount));
  const reasons=mo.byReason.map(r=>`<div class="op-hb"><span>${K.esc(r.label)}</span><div><i style="width:${Math.round(r.amount/max*100)}%"></i></div><b>${K.money(r.amount)}</b></div>`).join('');
  const hints=C().hints(st,t);
  const prodNote=(()=>{try{const P=window.ProductionCalc,cfg=st.production;if(!P||!cfg)return '';const s=P.stats(cfg,t);return s.outs.length?`${s.outs.length} vez${s.outs.length===1?'':'es'} se agotó algo preparado esta semana`:''}catch(_e){return ''}})();
  const hintHtml=hints.length||prodNote?`${hints.map(h=>`<div class="op-hint"><b>${K.esc(h.product)}</b><small>${K.esc(h.text)}</small></div>`).join('')}${prodNote?`<div class="op-hint"><b>Preparados</b><small>${K.esc(prodNote)}. Lo ajusta «Producción del día».</small></div>`:''}`:'<p class="op-note">Cuando un producto se bote 3 semanas o más, aparece aquí para pedir menos.</p>';
  root.innerHTML=`<div class="sx op">
    <div class="sx-head"><div><h1>Vencimientos y mermas</h1><p>Lo que vence pronto y qué hacer con eso, y cuánto se pierde en plata y por qué. La tienda lo anota desde su portal o aquí.</p></div>
      <div class="sx-acts"><select class="op-sel" data-sh-month aria-label="Mes">${months.map(x=>`<option value="${x}"${x===m?' selected':''}>${K.esc(K.monthLabel(x).replace(/^./,c=>c.toUpperCase()))}</option>`).join('')}</select>
      <button type="button" class="btn primary" data-sh-new>${K.svg(K.ICON.plus)}Por vencer</button><button type="button" class="btn" data-sh-loss>Registrar merma</button></div></div>
    <div class="sx-kpis">${kp}</div>${askHtml}
    <div class="op-two"><div class="sx-card"><div class="sx-ph"><div><h3>Por vencer</h3><p class="sx-sub">Ordenado por fecha. El día que vence, si no se marcó vendido, pregunta si se botó: eso queda como merma.</p></div></div>${table}${K.portal.note()}</div>
    <div><div class="sx-card"><h3>Merma de ${K.esc(K.monthLabel(m).split(' ')[0])} por motivo</h3>${reasons}</div><div class="sx-card"><h3>Para el próximo pedido</h3>${hintHtml}</div></div></div></div>`;
}
/* ---------------------------------------------------------- formularios */
function form(){
  const f=S.form;
  if(f.kind==='loss')return `<h3>Registrar merma</h3><p>Lo que se botó, se rompió o se consumió.</p>
    <div class="sx-grid2"><label class="sx-f">Producto<input data-f="product" maxlength="80" value="${K.esc(f.product)}"></label><label class="sx-f">Motivo<select data-f="reason">${K.opt(Object.entries(C().REASONS),f.reason)}</select></label></div>
    <div class="sx-grid3"><label class="sx-f">Fecha<input type="date" data-f="date" value="${K.esc(f.date)}"></label><label class="sx-f">Unidades<input data-f="qty" inputmode="numeric" value="${K.esc(f.qty)}"></label><label class="sx-f">Costo unitario<input data-f="unitCost" inputmode="numeric" value="${K.esc(f.unitCost)}" placeholder="$"></label></div>
    <div class="sx-err">${K.esc(S.error)}</div><div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-sh-save-loss>Guardar</button></div>`;
  return `<h3>${f.id?'Editar producto':'Producto por vencer'}</h3><p>Se anota con su fecha y cantidad; la app sugiere qué hacer según los días que faltan.</p>
    <div class="sx-grid2"><label class="sx-f">Producto<input data-f="product" maxlength="80" value="${K.esc(f.product)}"></label><label class="sx-f">Dónde<input data-f="place" maxlength="60" value="${K.esc(f.place)}" placeholder="Ej.: Refrigerador 2"></label></div>
    <div class="sx-grid3"><label class="sx-f">Vence<input type="date" data-f="date" value="${K.esc(f.date)}"></label><label class="sx-f">Unidades<input data-f="qty" inputmode="numeric" value="${K.esc(f.qty)}"></label><label class="sx-f">Costo unitario<input data-f="unitCost" inputmode="numeric" value="${K.esc(f.unitCost)}" placeholder="$ (opcional)"></label></div>
    <label class="sx-f">Qué hacer (opcional)<input data-f="action" maxlength="80" value="${K.esc(f.action)}" placeholder="Si lo dejas vacío, lo sugiere la app"></label>
    <div class="sx-err">${K.esc(S.error)}</div><div class="sx-mod-acts">${f.id?'<button type="button" class="btn rq-no" data-sh-del style="margin-right:auto">Eliminar</button>':''}<button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-sh-save>Guardar</button></div>`;
}
const show=()=>K.modal(form(),{wide:true,label:'Mermas'});
function open(kind,id){
  S.error='';
  if(kind==='loss')S.form={kind,product:'',reason:'danado',date:K.today(),qty:'1',unitCost:''};
  else{const x=id?K.list('expiryItems').find(i=>i.id===id):null;S.form=x?{kind,...x,qty:String(x.qty??''),unitCost:String(x.unitCost??'')}:{kind,product:'',place:'',date:K.addDays(K.today(),3),qty:'',unitCost:'',action:''}}
  show();
}
const toNum=v=>{const n=K.parseNum(v);return Number.isFinite(n)?n:0};
function saveItem(){
  const f=S.form;
  if(!String(f.product).trim()||!/^\d{4}-\d{2}-\d{2}$/.test(f.date||'')){S.error='Indica el producto y la fecha de vencimiento.';return show()}
  const rec={id:f.id||K.newId('ex'),product:String(f.product).trim(),place:String(f.place||'').trim(),date:f.date,qty:toNum(f.qty),unitCost:toNum(f.unitCost),action:String(f.action||'').trim(),status:f.status||'open',source:f.source||'admin',by:f.by||K.who(),createdAt:f.createdAt||new Date().toISOString()};
  const arr=K.list('expiryItems'),i=arr.findIndex(x=>x.id===rec.id);if(i>=0)arr[i]=rec;else arr.push(rec);
  K.save();K.closeModal();render();
}
function saveLoss(){
  const f=S.form;
  if(!String(f.product).trim()||!toNum(f.qty)){S.error='Indica el producto y las unidades.';return show()}
  K.list('shrinkLog').push({id:K.newId('mr'),date:f.date,product:String(f.product).trim(),qty:toNum(f.qty),unitCost:toNum(f.unitCost),reason:f.reason,source:'admin'});
  K.save();K.closeModal();render();K.toast('Merma registrada');
}
function mark(id,status){
  const x=K.list('expiryItems').find(i=>i.id===id);if(!x)return;
  x.status=status;x.closedAt=new Date().toISOString();
  if(status==='thrown')K.list('shrinkLog').push({id:K.newId('mr'),date:K.today(),product:x.product,qty:Number(x.qty)||0,unitCost:Number(x.unitCost)||0,reason:'vencido',source:x.source==='portal'?'portal':'admin',ref:x.id});
  K.save();render();K.toast(status==='thrown'?'Quedó como merma':'Marcado vendido');
}
/* Productos por vencer anotados desde el portal → a la lista. */
async function importReports(){
  const reps=await K.portal.reports('expiry');
  if(!reps.length)return;
  const arr=K.list('expiryItems');let added=0;
  reps.forEach(r=>{
    if(arr.some(x=>x.reportId===r.id))return;
    const d=r.data||{};
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date||''))return;
    arr.push({id:K.newId('ex'),product:String(d.product||'').slice(0,80),place:String(d.place||'').slice(0,60),date:d.date,qty:Number(d.qty)||0,unitCost:0,action:'',status:'open',source:'portal',by:r.employee_name||'',reportId:r.id,createdAt:r.created_at});
    added++;
  });
  if(added){K.save();render();K.toast(`${added} producto${added===1?'':'s'} desde el portal`)}
  K.portal.handle(reps.map(r=>r.id));
}
K.view('mermas',{
  render,
  open(){importReports()},
  click(t){
    if(t.hasAttribute('data-sh-new'))return open('item');
    if(t.hasAttribute('data-sh-loss'))return open('loss');
    if(t.dataset.shEdit)return open('item',t.dataset.shEdit);
    if(t.dataset.shSold)return mark(t.dataset.shSold,'sold');
    if(t.dataset.shThrown)return mark(t.dataset.shThrown,'thrown');
  },
  change(t){if(t.matches('[data-sh-month]')){S.month=t.value;render()}},
  modalInput(t){if(t.dataset.f&&S.form)S.form[t.dataset.f]=t.value},
  modalChange(t){if(t.dataset.f&&S.form)S.form[t.dataset.f]=t.value},
  modalClick(t){
    if(t.hasAttribute('data-sh-save'))return saveItem();
    if(t.hasAttribute('data-sh-save-loss'))return saveLoss();
    if(t.hasAttribute('data-sh-del')){const st=K.appState();st.expiryItems=K.list('expiryItems').filter(x=>x.id!==S.form.id);K.save();K.closeModal();render()}
  }
});
window.ShrinkUI={render,importReports};
})();
