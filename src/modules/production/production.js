(function(){
'use strict';

/* Producción del día en tienda (solo administrador): cuánto preparar en cada tramo según lo que se vende ese día de
   la semana (ventas del POS por producto en sales_history y ventas por hora en state.salesHourly). Se anota lo que
   se preparó y lo que sobró; lo que sobró pasa a Mermas como «preparado que sobró».
   La tienda ve el plan en su portal (portal_items «production», migración 20270102120000) y marca «Listo, preparado»
   (portal_reports «production»), que llega aquí al abrir la pantalla.
   Guarda en state.production. Cálculos en production-calc.js. */

const K=window.OpsKit;
const C=()=>window.ProductionCalc;
const S={date:'',rows:null,rowsKey:'',busy:false,form:null,error:'',published:''};
const WDL=['domingos','lunes','martes','miércoles','jueves','viernes','sábados'];
const cfg=()=>{const st=K.appState();if(!st)return {products:[],logs:{}};if(!st.production||typeof st.production!=='object')st.production={products:[],factor:0.9,logs:{}};if(!st.production.logs)st.production.logs={};if(!Array.isArray(st.production.products))st.production.products=[];return st.production};
const day=()=>S.date||K.today();

async function loadRows(){
  const codes=cfg().products.map(p=>String(p.code||'').trim()).filter(Boolean);
  const key=`${K.today()}|${codes.join(',')}`;
  if(S.rowsKey===key||S.busy)return;
  S.rowsKey=key;
  if(!codes.length){S.rows=[];return}
  const db=K.client(),company=K.companyId();if(!db||!company){S.rows=[];return}
  S.busy=true;
  try{
    const out=[];let start=0;
    for(;;){
      const {data,error}=await db.from('sales_history').select('sold_on, pos_code, qty').eq('company_id',company).in('pos_code',codes).gte('sold_on',C().addDays(K.today(),-63)).range(start,start+999);
      if(error)throw error;out.push(...(data||[]));
      if(!data||data.length<1000||start>20000)break;start+=1000;
    }
    S.rows=out;
  }catch(_e){S.rows=[]}
  S.busy=false;
  if(K.$('produccion')?.classList.contains('active'))render();
  publish();
}
/* Publica el plan de la semana para el portal de la tienda (si cambió). */
async function publish(){
  const c=cfg();if(!c.products.length||S.rows===null)return;
  const byDow=C().weekPlan(c,S.rows,K.appState()?.salesHourly,K.today());
  const data={byDow,tramos:C().TRAMOS.map(t=>({key:t.key,label:t.label,start:t.start,end:t.end}))};
  const sig=JSON.stringify(data);if(S.published===sig)return;
  const id=await K.portal.save({kind:'production',ref:'plan',area:'TIENDA',title:'Producción del día',data,ack_required:false,active:true});
  if(id)S.published=sig;
}
function render(){
  const root=K.$('produccionRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  loadRows();
  const c=cfg(),t=K.today(),d=day(),st=K.appState()||{};
  const head=`<div class="sx-head"><div><h1>Producción del día</h1><p>Cuánto preparar en cada tramo del día, según lo que se vende ese día de la semana. Se marca lo que se preparó y lo que sobró: así se bota menos y no falta en el peak.</p></div>
    <div class="sx-acts"><select class="op-sel" data-pr-date aria-label="Día">${[-3,-2,-1,0,1,2,3].map(i=>{const x=C().addDays(t,i);return `<option value="${x}"${x===d?' selected':''}>${K.esc(i===0?`Hoy · ${K.wdm(x)}`:i===-1?`Ayer · ${K.wdm(x)}`:K.wdm(x))}</option>`}).join('')}</select>
    <button type="button" class="btn" data-pr-config>${K.svg(K.ICON.edit)}Productos</button></div></div>`;
  if(!c.products.length){root.innerHTML=`<div class="sx op">${head}<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${K.svg(K.ICON.box)}</span><b>Agrega lo que se prepara</b>Hot dog, sándwich, croissant, empanadas… con su código del POS para calcular cuánto se vende cada día y a cada hora.<br><button type="button" class="btn primary" data-pr-config style="margin-top:10px">Agregar productos</button></div></div></div>`;return}
  const p=C().plan(c,S.rows||[],st.salesHourly,d),s=C().stats(c,t);
  const log=c.logs[d]||{};
  const hour=d===t?new Date().getHours():d<t?24:0;
  const cur=d===t?C().currentTramo(hour):null;
  const kp=[
    K.kpi('Sobró la semana pasada',s.week===null?'—':`${K.num(s.week)} %`,s.prev===null?'de lo preparado':`hace un mes ${K.num(s.prev)} %`,s.week!==null&&s.prev!==null?(s.week<=s.prev?'ok':'warn'):''),
    K.kpi('Se agotó antes de tiempo',s.outs.length?`${s.outs.length} ${s.outs.length===1?'vez':'veces'}`:'0',s.outs.length?K.esc(s.outs.slice(0,2).map(o=>`${o.name.toLowerCase()} ${K.wdm(o.date)}`).join(' y ')):'los últimos 7 días',s.outs.length?'warn':''),
    K.kpi('Merma por preparado',K.money(s.merma),`${K.esc(K.monthLabel(t).split(' ')[0])} · va a Mermas`),
    K.kpi(`Basado en ${p.basedOn||0} ${WDL[p.weekday]}`,p.basedOn?String(p.basedOn):'—',S.rows===null?'cargando ventas…':p.hourlyDays?'ventas del POS por hora':'sin ventas por hora: partes iguales')
  ].join('');
  const th=C().TRAMOS.map(x=>`<th class="${cur?.key===x.key?'op-now':''}">${K.esc(x.label)}</th>`).join('');
  const rows=p.products.map(x=>{
    const l=log[x.id]||{},made=l.made||{};
    const cells=C().TRAMOS.map((tr,i)=>{
      const m=made[tr.key];
      return `<td class="${cur?.key===tr.key?'op-now':''}"><small>sug. ${x.tramos[i]}</small><input data-k="made.${x.id}.${tr.key}" value="${m??''}" inputmode="numeric" aria-label="${K.esc(`${x.name} ${tr.label} preparado`)}" placeholder="—"></td>`;
    }).join('');
    const total=Object.values(made).reduce((a,b)=>a+(Number(b)||0),0);
    return `<tr><td><b>${K.esc(x.name)}</b><small>${x.fromSales?`se venden ~${x.perDay} los ${WDL[p.weekday]}`:x.perDay?`estimado ${x.perDay} al día`:'sin ventas: pon un estimado'}</small></td>${cells}
      <td class="op-n"><b>${total||'—'}</b></td><td><input data-k="left.${x.id}" value="${l.left??''}" inputmode="numeric" aria-label="${K.esc(`${x.name} sobró`)}" placeholder="—"></td>
      <td><input type="time" data-k="out.${x.id}" value="${K.esc(l.outAt||'')}" aria-label="${K.esc(`${x.name} se agotó a las`)}"></td></tr>`;
  }).join('');
  const yest=C().dayNote(c,C().addDays(d,-1));
  root.innerHTML=`<div class="sx op">${head}<div class="sx-kpis">${kp}</div>
    <div class="sx-card"><div class="sx-ph"><div><h3>${d===t?'Hoy':K.esc(K.wdm(d))}, por tramo</h3><p class="sx-sub">Arriba lo sugerido; abajo lo que se preparó. Al cierre se anota lo que sobró (pasa a Mermas) y la hora si se agotó.</p></div></div>
    <div class="op-tw"><table class="op-t op-prod"><thead><tr><th>Producto</th>${th}<th>Preparado</th><th>Sobró</th><th>Se agotó</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${yest?`<p class="op-note"><b>${K.esc(K.wdm(C().addDays(d,-1)))}:</b> ${K.esc(yest)}.</p>`:''}
    <p class="op-note">Lo sugerido es lo que se vende normalmente en ese tramo, un poco menos (×${K.num(c.factor||0.9,2)}) para no sobrar. La tienda lo ve en su portal y marca lo preparado.</p>${K.portal.note()}</div></div>`;
}
function setVal(k,v){
  const c=cfg(),d=day(),m=/^(made|left|out)\.([^.]+)(?:\.(\d+))?$/.exec(k);if(!m)return;
  const log=c.logs[d]=c.logs[d]||{},x=log[m[2]]=log[m[2]]||{};
  const n=K.parseNum(v);
  if(m[1]==='made'){x.made=x.made||{};if(Number.isFinite(n))x.made[m[3]]=n;else delete x.made[m[3]]}
  if(m[1]==='left'){if(Number.isFinite(n))x.left=n;else delete x.left;syncShrink(d,m[2],x)}
  if(m[1]==='out'){if(v)x.outAt=v;else delete x.outAt}
  K.save();K.keep(render);
}
/* Lo que sobró → merma «preparado» (una por producto y día, se actualiza). */
function syncShrink(d,pid,x){
  const prod=cfg().products.find(p=>p.id===pid);if(!prod)return;
  const log=K.list('shrinkLog'),ref=`prod:${d}:${pid}`,i=log.findIndex(e=>e.ref===ref);
  if(!Number(x.left)){if(i>=0)log.splice(i,1);return}
  const e={id:i>=0?log[i].id:K.newId('mr'),date:d,product:prod.name,qty:Number(x.left),unitCost:Number(prod.unitCost)||0,reason:'preparado',source:'produccion',ref};
  if(i>=0)log[i]=e;else log.push(e);
}
function configForm(){
  const rows=S.form.products.map((p,i)=>`<div class="op-row5"><input data-pr-p="name" data-i="${i}" value="${K.esc(p.name)}" maxlength="60" placeholder="Producto" aria-label="Producto"><input data-pr-p="code" data-i="${i}" value="${K.esc(p.code||'')}" maxlength="30" placeholder="Código POS" aria-label="Código del POS">
    <input data-pr-p="perDay" data-i="${i}" value="${K.esc(p.perDay??'')}" inputmode="numeric" placeholder="Al día" aria-label="Estimado al día"><input data-pr-p="unitCost" data-i="${i}" value="${K.esc(p.unitCost??'')}" inputmode="numeric" placeholder="Costo $" aria-label="Costo unitario">
    <button type="button" class="btn" data-pr-rm="${i}" aria-label="Quitar">${K.svg(K.ICON.x)}</button></div>`).join('');
  return `<h3>Productos que se preparan</h3><p>Con el código del POS se calcula cuánto se vende cada día. «Al día» es un estimado para los que no tienen código. El costo sirve para la merma en plata.</p>
    ${rows}<button type="button" class="btn" data-pr-add>${K.svg(K.ICON.plus)}Agregar producto</button>
    <label class="sx-f" style="margin-top:12px">Preparar respecto de lo que se vende<select data-pr-factor>${K.opt([[1,'Lo mismo'],[0.9,'Un poco menos (90 %)'],[0.8,'Menos (80 %)']],S.form.factor)}</select></label>
    <div class="sx-err">${K.esc(S.error)}</div><div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-pr-save>Guardar</button></div>`;
}
const showConfig=()=>K.modal(configForm(),{wide:true,label:'Productos'});
/* «Listo, preparado» desde el portal → cantidades del tramo. */
async function importReports(){
  const reps=await K.portal.reports('production');
  if(!reps.length)return;
  const c=cfg();
  reps.forEach(r=>{
    const d=r.data||{},at=new Date(r.created_at);
    const date=/^\d{4}-\d{2}-\d{2}$/.test(d.date||'')?d.date:`${at.getFullYear()}-${K.pad(at.getMonth()+1)}-${K.pad(at.getDate())}`;
    const log=c.logs[date]=c.logs[date]||{};
    (Array.isArray(d.items)?d.items:[]).forEach(it=>{
      if(!c.products.some(p=>p.id===it.id))return;
      const x=log[it.id]=log[it.id]||{};x.made=x.made||{};
      const q=Number(it.qty);if(Number.isFinite(q)&&q>=0)x.made[String(d.tramo)]=q;
    });
  });
  K.save();render();
  K.portal.handle(reps.map(r=>r.id));
}
K.view('produccion',{
  render,
  open(){importReports();publish()},
  click(t){if(t.hasAttribute('data-pr-config')){const c=cfg();S.form={products:JSON.parse(JSON.stringify(c.products)),factor:c.factor||0.9};S.error='';showConfig()}},
  change(t){
    if(t.matches('[data-pr-date]')){S.date=t.value;render();return}
    if(t.dataset.k)setVal(t.dataset.k,t.value);
  },
  modalInput(t){if(t.dataset.prP&&S.form)S.form.products[Number(t.dataset.i)][t.dataset.prP]=t.value},
  modalChange(t){if(t.matches('[data-pr-factor]')&&S.form)S.form.factor=Number(t.value)},
  modalClick(t){
    if(t.hasAttribute('data-pr-add')){S.form.products.push({id:K.newId('pp'),name:'',code:'',perDay:'',unitCost:''});showConfig();setTimeout(()=>{const l=document.querySelectorAll('[data-pr-p="name"]');l[l.length-1]?.focus()},0);return}
    if(t.dataset.prRm!==undefined){S.form.products.splice(Number(t.dataset.prRm),1);showConfig();return}
    if(t.hasAttribute('data-pr-save')){
      const c=cfg();
      c.products=S.form.products.filter(p=>String(p.name).trim()).map(p=>({id:p.id||K.newId('pp'),name:String(p.name).trim(),code:String(p.code||'').trim(),
        perDay:Number.isFinite(K.parseNum(p.perDay))?K.parseNum(p.perDay):'',unitCost:Number.isFinite(K.parseNum(p.unitCost))?K.parseNum(p.unitCost):0}));
      c.factor=Number(S.form.factor)||0.9;
      S.rowsKey='';K.save();K.closeModal();render();
    }
  }
});
window.ProductionUI={render,importReports,publish};
})();
