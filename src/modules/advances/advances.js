(function(){
'use strict';

/* Anticipos y préstamos al personal (solo administrador): cada anticipo o préstamo con su firma y el descuento de
   cada mes. Un préstamo sin firmar no se descuenta; una cuota se puede postergar un mes con una nota. Va al Excel del
   resumen para contabilidad (hoja «Anticipos y préstamos») y la trabajadora ve su saldo en «Mi mes» del portal, donde
   acepta el préstamo (portal_items «advance», migración 20270102120000). Sin la migración se marca «firmó en papel».
   Pedidos desde el portal (migración 20270108120000, tabla advance_requests): la trabajadora pide con el tope
   de state.advanceRules; aquí se aprueban (crea el anticipo) o se rechazan. Sin la migración, la tarjeta avisa.
   Guarda en state.advances. Cálculos en advances-calc.js. */

const K=window.OpsKit;
const C=()=>window.AdvancesCalc;
const S={month:'',form:null,error:'',synced:0,reqs:[],reqState:'',reqAt:0,approve:null,rulesOpen:false};
const ym=()=>S.month||K.today().slice(0,7);
const TYPE={anticipo:'Anticipo',prestamo:'Préstamo'};
const find=id=>K.list('advances').find(a=>a.id===id);

function render(){
  const root=K.$('anticiposRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const st=K.appState()||{},m=ym(),sm=C().summary(st,m),mon=K.monthLabel(m).split(' ')[0];
  const months=[...new Set([K.today().slice(0,7),C().shift(K.today().slice(0,7),1),...(st.advances||[]).flatMap(a=>C().schedule(a).map(c=>c.month))])].sort().reverse().slice(0,18);
  const kp=[
    K.kpi(`Anticipos de ${mon}`,K.money(sm.anticipos),`${K.plural(sm.anticipoPeople,'persona','personas')} · se descuentan este mes`),
    K.kpi('Préstamos vigentes',String(sm.loans),`${K.money(sm.owed)} de saldo después de ${mon}`),
    K.kpi(`Se descuenta en ${mon}`,K.money(sm.deduct),`anticipos + ${K.plural(sm.cuotas,'cuota','cuotas')}`),
    K.kpi('Firmas pendientes',String(sm.pending.length),sm.pending.length?K.esc(sm.pending.map(a=>K.nameOf(a.employeeId)).join(' · ')):'todo firmado',sm.pending.length?'warn':'ok')
  ].join('');
  const rows=sm.rows.map(r=>{
    const a=r.adv;
    const sign=a.signedAt?K.esc(K.wdm(String(a.signedAt).slice(0,10))):`${K.chip('sin firmar','warn')}<button type="button" class="op-link" data-ad-paper="${K.esc(a.id)}">firmó en papel</button>`;
    const cuotas=a.type==='prestamo'?`${r.paid} de ${r.count}`:'1 de 1';
    const ded=r.postponed?`${K.chip('postergada','')}<small>${K.esc(a.postponed[m]||'')}</small>`:r.deduct?K.money(r.deduct):'<span class="op-dim">—</span>';
    return `<tr><td><b>${K.esc(r.name)}</b>${a.note?`<small>${K.esc(a.note)}</small>`:''}</td><td>${K.esc(TYPE[a.type])}</td><td class="op-n">${K.money(a.amount)}</td><td>${cuotas}</td><td class="op-n">${ded}</td><td class="op-n">${K.money(r.balance)}</td><td>${sign}</td>
      <td class="op-r">${a.type==='prestamo'&&r.signed&&(r.deduct||r.postponed)?`<button type="button" class="op-tag" data-ad-post="${K.esc(a.id)}">${r.postponed?'Quitar postergación':'Postergar cuota'}</button>`:''}<button type="button" class="op-tag" data-ad-edit="${K.esc(a.id)}">Editar</button></td></tr>`;
  }).join('');
  const table=sm.rows.length?`<div class="op-tw"><table class="op-t"><thead><tr><th>Persona</th><th>Tipo</th><th>Monto</th><th>Cuotas</th><th>Descuento ${K.esc(mon.slice(0,3))}</th><th>Saldo</th><th>Firma</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
    :'<div class="sx-empty">Sin anticipos ni préstamos este mes.</div>';
  const ded=C().monthDeductions(st,m);
  const acc=ded.length?`<div class="op-tw"><table class="op-t op-mini"><thead><tr><th>Persona</th><th>Anticipo</th><th>Cuota de préstamo</th><th>Total a descontar</th></tr></thead><tbody>${ded.map(d=>`<tr><td>${K.esc(d.name)}</td><td class="op-n">${d.anticipo?K.money(d.anticipo):'—'}</td><td class="op-n">${d.cuota?K.money(d.cuota):'—'}</td><td class="op-n"><b>${K.money(d.total)}</b></td></tr>`).join('')}</tbody></table></div>`:'<p class="op-note">Nada que descontar este mes.</p>';
  root.innerHTML=`<div class="sx op">
    <div class="sx-head"><div><h1>Anticipos y préstamos</h1><p>Cada anticipo o préstamo con su firma en el portal y el descuento de cada mes. Va solo al resumen para contabilidad y la trabajadora ve su saldo en «Mi mes».</p></div>
      <div class="sx-acts"><select class="op-sel" data-ad-month aria-label="Mes">${months.map(x=>`<option value="${x}"${x===m?' selected':''}>${K.esc(K.monthLabel(x).replace(/^./,c=>c.toUpperCase()))}</option>`).join('')}</select><button type="button" class="btn primary" data-ad-new>${K.svg(K.ICON.plus)}Anticipo o préstamo</button></div></div>
    <div class="sx-kpis">${kp}</div>
    ${portalCard(st)}
    <div class="sx-card"><div class="sx-ph"><div><h3>${K.esc(K.monthLabel(m).replace(/^./,c=>c.toUpperCase()))}</h3></div></div>${table}
      <p class="op-note">Un préstamo sin firmar no se descuenta hasta que la trabajadora lo acepte en el portal (o marques que firmó en papel). Cada cuota se puede postergar un mes con una nota.</p>${K.portal.note()}</div>
    <div class="sx-card"><div class="sx-ph"><div><h3>En el resumen para contabilidad</h3><p class="sx-sub">Hoja «Anticipos y préstamos» en el Excel del mes (Finanzas › Resumen para contabilidad).</p></div></div>${acc}</div></div>`;
}

/* ---------------------------------------------------------- pedidos desde el portal */
const rqName=r=>K.empById(r.employee_id)?.name||r.employee_name||'Trabajadora';
const RQ={pendiente:['Pendiente','warn'],aprobado:['Aprobado','ok'],rechazado:['Rechazado','bad'],anulado:['Anulado por ella','']};
async function loadReqs(force){
  if(S.reqState==='loading'||(!force&&S.reqState==='missing'))return;
  if(!force&&Date.now()-S.reqAt<20000)return;
  const db=K.client(),company=K.companyId();if(!db||!company)return;
  S.reqState='loading';S.reqAt=Date.now();
  try{
    const since=new Date(Date.now()-60*864e5).toISOString();
    const {data,error}=await db.from('advance_requests').select('id, employee_id, employee_name, amount, note, month, status, created_at, decided_at, decided_by, decision_note, advance_id').eq('company_id',company).gte('created_at',since).order('created_at',{ascending:false}).range(0,199);
    if(error)throw error;
    S.reqs=data||[];S.reqState='ok';
  }catch(error){S.reqState=K.missing(error)?'missing':'error'}
  render();
}
function portalCard(st){
  const R=C().rules(st),today=K.today();
  const pend=S.reqs.filter(r=>r.status==='pendiente');
  const pendBy=id=>pend.filter(r=>String(r.employee_id)===String(id)).reduce((a,r)=>a+Number(r.amount||0),0);
  const status=S.reqState==='missing'?'<p class="op-note op-warn">Para que las trabajadoras pidan anticipos desde el portal falta aplicar en Supabase la migración 20270108120000_anticipos_portal.sql. Todo lo demás funciona igual.</p>'
    :S.reqState==='error'?'<p class="op-note op-warn">No se pudieron leer los pedidos del portal. Toca «Actualizar».</p>':'';
  const rows=pend.map(r=>{
    const lim=C().limitFor(st,r.employee_id,today,pendBy(r.employee_id)-Number(r.amount||0));
    return `<div class="ad-rq"><div><b>${K.esc(rqName(r))}</b><small>${K.esc(K.wdm(String(r.created_at).slice(0,10)))} ${K.esc(K.hm(r.created_at))}${r.note?` · «${K.esc(r.note)}»`:''}</small><small>Tope de hoy ${K.money(lim.cap)}${lim.used?` · ya recibió ${K.money(lim.used)} este mes`:''}</small></div>
      <strong>${K.money(r.amount)}</strong><div class="ad-rq-b"><button type="button" class="btn rq-no" data-ad-rq-no="${K.esc(r.id)}">Rechazar</button><button type="button" class="btn primary" data-ad-rq-ok="${K.esc(r.id)}">Aprobar</button></div></div>`;
  }).join('');
  const done=S.reqs.filter(r=>r.status!=='pendiente').slice(0,5).map(r=>{const [l,t]=RQ[r.status]||[r.status,''];return `<div class="ad-rq done"><div><b>${K.esc(rqName(r))}</b><small>${K.esc(K.wdm(String(r.created_at).slice(0,10)))}${r.decision_note?` · ${K.esc(r.decision_note)}`:''}</small></div><strong>${K.money(r.amount)}</strong>${K.chip(l,t)}</div>`}).join('');
  const head=`<div class="sx-ph"><div><h3>Pedidos desde el portal ${pend.length?K.chip(`${pend.length} por revisar`,'warn'):''}</h3><p class="sx-sub">${R.enabled?`Activado: hasta ${K.money(R.maxAmount)}${Object.keys(R.salaries).some(k=>Number(R.salaries[k])>0)?` o el ${R.pct} % de lo trabajado en el mes`:''}, del ${R.dayFrom} al ${R.dayTo} de cada mes, ${R.perMonth===1?'uno':R.perMonth} al mes.`:'Desactivado: las trabajadoras no ven «Pedir anticipo» en el portal.'}</p></div>
    <div class="sx-acts"><button type="button" class="btn" data-ad-rules>${K.svg(K.ICON.edit)}Reglas</button><button type="button" class="btn" data-ad-rq-reload>Actualizar</button></div></div>`;
  return `<div class="sx-card ad-portal">${head}${status}${rows||(S.reqState==='ok'?'<div class="sx-empty">Sin pedidos por revisar.</div>':'')}${done?`<details class="ad-rq-past"><summary>Últimos revisados</summary>${done}</details>`:''}</div>`;
}
function rulesForm(){
  const st=K.appState()||{},R=C().rules(st),today=K.today();
  const emps=(st.employees||[]).filter(e=>e&&e.active!==false).sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
  const rows=emps.map(e=>{const lim=C().limitFor({...st,advanceRules:{...R,enabled:true}},e.id,today);return `<tr><td>${K.esc(e.name)}</td><td><input class="ad-in" data-ad-sal="${K.esc(e.id)}" inputmode="numeric" value="${R.salaries[e.id]?K.esc(String(R.salaries[e.id])):''}" placeholder="Sin sueldo"></td><td class="op-n">${K.money(lim.available)}</td></tr>`}).join('');
  return `<h3>Reglas para pedir anticipos desde el portal</h3><p>El tope se revisa en el servidor cuando la trabajadora pide: no lo puede pasar desde el teléfono. Igual cada pedido te llega para aprobar.</p>
    <label class="op-chk"><input type="checkbox" data-ad-r="enabled"${R.enabled?' checked':''}> Activar «Pedir anticipo» en el portal</label>
    <div class="sx-grid3"><label class="sx-f">Monto máximo por mes<input data-ad-r="maxAmount" inputmode="numeric" value="${R.maxAmount}"></label>
      <label class="sx-f">% de lo trabajado<input data-ad-r="pct" inputmode="numeric" value="${R.pct}"></label>
      <label class="sx-f">Anticipos al mes<input data-ad-r="perMonth" inputmode="numeric" value="${R.perMonth}"></label></div>
    <div class="sx-grid2"><label class="sx-f">Se pueden pedir desde el día<input data-ad-r="dayFrom" inputmode="numeric" value="${R.dayFrom}"></label><label class="sx-f">hasta el día<input data-ad-r="dayTo" inputmode="numeric" value="${R.dayTo}"></label></div>
    <p class="op-note">Con el sueldo líquido de una persona, su tope es el ${R.pct} % de lo que lleva trabajado en el mes (sueldo × día de hoy ÷ días del mes), sin pasar el máximo. Sin sueldo, su tope es el máximo.</p>
    <div class="op-tw ad-sal"><table class="op-t op-mini"><thead><tr><th>Persona</th><th>Sueldo líquido aprox.</th><th>Podría pedir hoy</th></tr></thead><tbody>${rows||'<tr><td colspan="3">Sin personas activas.</td></tr>'}</tbody></table></div>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-ad-rules-save>Guardar reglas</button></div>`;
}
// Lo que está escrito en el formulario de reglas (sin guardar).
function readRules(ov){
  const val=k=>ov.querySelector(`[data-ad-r="${k}"]`);
  const numv=k=>K.parseNum(val(k)?.value);
  const salaries={};ov.querySelectorAll('[data-ad-sal]').forEach(i=>{const v=K.parseNum(i.value);if(Number.isFinite(v)&&v>0)salaries[i.dataset.adSal]=Math.round(v)});
  return C().rules({advanceRules:{enabled:Boolean(val('enabled')?.checked),maxAmount:numv('maxAmount'),pct:numv('pct'),perMonth:numv('perMonth'),dayFrom:numv('dayFrom'),dayTo:numv('dayTo'),salaries}});
}
// «Podría pedir hoy» cambia mientras se escribe.
function previewRules(){
  const ov=document.querySelector('.op-ov');const st=K.appState();if(!ov||!st)return;
  const R=readRules(ov),today=K.today();
  ov.querySelectorAll('[data-ad-sal]').forEach(i=>{const cell=i.closest('tr')?.querySelector('.op-n');if(cell)cell.textContent=K.money(C().limitFor({...st,advanceRules:{...R,enabled:true}},i.dataset.adSal,today).available)});
}
function saveRules(){
  const ov=document.querySelector('.op-ov');if(!ov)return;
  const st=K.appState();if(!st)return;
  st.advanceRules=readRules(ov);
  K.save();K.closeModal();render();K.toast(st.advanceRules.enabled?'Reglas guardadas: el portal ya muestra «Pedir anticipo»':'Reglas guardadas');
}
function approveForm(){
  const a=S.approve,r=a.req;
  return `<h3>Aprobar anticipo</h3><p>${K.esc(rqName(r))} pidió ${K.money(r.amount)}${r.note?` («${K.esc(r.note)}»)`:''}. Se descuenta entero en ${K.esc(K.monthLabel(r.month))}.</p>
    <div class="sx-grid2"><label class="sx-f">Monto que apruebas<input data-ad-ap="amount" inputmode="numeric" value="${K.esc(a.amount)}"></label><label class="sx-f">Nota para ella<input data-ad-ap="note" maxlength="160" value="${K.esc(a.note)}" placeholder="Ej.: se transfiere el viernes"></label></div>
    <div class="sx-err">${K.esc(S.error)}</div>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-ad-ap-save>Aprobar ${K.money(K.parseNum(a.amount)||0)}</button></div>`;
}
async function decide(req,status,{amount=null,note=''}={}){
  const db=K.client(),company=K.companyId();if(!db||!company)return false;
  const advId=status==='aprobado'?K.newId('ad'):null;
  const {error}=await db.rpc('advance_request_decide',{p_company_id:company,p_id:req.id,p_status:status,p_note:note||null,p_advance_id:advId,p_amount:amount,p_by:K.who()});
  if(error){S.error=error.message||'No se pudo guardar.';return false}
  if(status==='aprobado'){
    const a=C().fromRequest(req,{id:advId,amount,by:K.who(),today:K.today(),now:new Date().toISOString()});
    K.list('advances').push(a);K.save();publish(a);
  }
  return true;
}
/* ---------------------------------------------------------- formulario */
function form(){
  const f=S.form,sch=C().schedule({type:f.type,amount:K.parseNum(f.amount)||0,installments:K.parseNum(f.installments)||1,startMonth:f.startMonth});
  return `<h3>${f.id?'Editar':'Anticipo o préstamo'}</h3><p>${f.type==='prestamo'?'Se descuenta en cuotas desde el mes que elijas. Le llega al portal para aceptarlo.':'Se descuenta entero en el mes que elijas.'}</p>
    <div class="sx-grid2"><label class="sx-f">Persona<select data-f="employeeId">${K.empOptions(f.employeeId)}</select></label><label class="sx-f">Tipo<select data-f="type">${K.opt(Object.entries(TYPE),f.type)}</select></label></div>
    <div class="sx-grid3"><label class="sx-f">Monto<input data-f="amount" inputmode="numeric" value="${K.esc(f.amount)}" placeholder="$"></label>
      <label class="sx-f">Cuotas<input data-f="installments" inputmode="numeric" value="${K.esc(f.type==='prestamo'?f.installments:1)}"${f.type==='prestamo'?'':' disabled'}></label>
      <label class="sx-f">Se descuenta desde<input type="month" data-f="startMonth" value="${K.esc(f.startMonth)}"></label></div>
    <label class="sx-f">Nota<input data-f="note" maxlength="160" value="${K.esc(f.note)}" placeholder="Opcional"></label>
    ${sch.length?`<p class="op-note">${K.esc(sch.length===1?`Se descuenta ${K.money(sch[0].amount)} en ${K.monthLabel(sch[0].month)}.`:`${sch.length} cuotas de ${K.money(sch[0].amount)}, de ${K.monthLabel(sch[0].month)} a ${K.monthLabel(sch[sch.length-1].month)}.`)}</p>`:''}
    <div class="sx-err">${K.esc(S.error)}</div>
    <div class="sx-mod-acts">${f.id?'<button type="button" class="btn rq-no" data-ad-del style="margin-right:auto">Anular</button>':''}<button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-ad-save>Guardar</button></div>`;
}
const show=()=>K.modal(form(),{wide:true,label:'Anticipo o préstamo'});
function publish(a){
  const amount=K.money(a.amount);
  return K.portal.save({kind:'advance',ref:a.id,employee_id:String(a.employeeId),title:a.type==='prestamo'?`Préstamo por ${amount}`:`Anticipo de ${amount}`,
    body:a.note||'',data:C().portalData(a),ack_required:a.type==='prestamo',active:!a.cancelledAt});
}
async function save(){
  const f=S.form,amount=K.parseNum(f.amount);
  if(!f.employeeId){S.error='Elige a la persona.';return show()}
  if(!Number.isFinite(amount)||amount<=0){S.error='Indica el monto.';return show()}
  if(!/^\d{4}-\d{2}$/.test(f.startMonth||'')){S.error='Indica desde qué mes se descuenta.';return show()}
  let a=f.id?find(f.id):null;
  const base={employeeId:f.employeeId,type:f.type,amount:Math.round(amount),installments:f.type==='prestamo'?Math.max(1,Math.min(36,Math.round(K.parseNum(f.installments)||1))):1,startMonth:f.startMonth,note:String(f.note||'').trim()};
  if(a){
    const changedTerms=a.amount!==base.amount||a.installments!==base.installments||a.type!==base.type;
    Object.assign(a,base);
    if(changedTerms&&a.type==='prestamo'&&a.signedVia==='portal'){delete a.signedAt;delete a.signedVia;K.toast('Cambiaron las condiciones: tiene que volver a aceptarlo')}
  }else{
    a={id:K.newId('ad'),...base,date:K.today(),by:K.who(),createdAt:new Date().toISOString()};
    if(a.type==='anticipo'){a.signedAt=new Date().toISOString();a.signedVia='entrega'}
    K.list('advances').push(a);
  }
  K.save();K.closeModal();S.month=a.startMonth;render();
  const id=await publish(a);
  if(!f.id)K.toast(id&&a.type==='prestamo'?'Guardado: le llegó al portal para aceptarlo':'Guardado');
}
async function syncAcks(){
  if(Date.now()-S.synced<20000)return;S.synced=Date.now();
  const map=await K.portal.items('advance');if(!map){if(K.portal.status==='missing')render();return}
  let changed=0;
  K.list('advances').forEach(a=>{const ack=map.get(String(a.id))?.acks?.[0];if(ack&&!a.signedAt){a.signedAt=ack.acked_at;a.signedVia='portal';changed++}});
  if(changed){K.save();render()}
}
K.view('anticipos',{
  render,
  open(){syncAcks();loadReqs()},
  click(t){
    if(t.hasAttribute('data-ad-rq-reload')){loadReqs(true);return}
    if(t.hasAttribute('data-ad-rules')){S.error='';return K.modal(rulesForm(),{wide:true,label:'Reglas de anticipos'})}
    if(t.dataset.adRqOk){const r=S.reqs.find(x=>x.id===t.dataset.adRqOk);if(r){S.approve={req:r,amount:String(r.amount),note:''};S.error='';K.modal(approveForm(),{label:'Aprobar anticipo'})}return}
    if(t.dataset.adRqNo){
      const r=S.reqs.find(x=>x.id===t.dataset.adRqNo);if(!r)return;
      const note=prompt(`¿Por qué no se aprueba el anticipo de ${rqName(r)}? (le llega al portal)`,'');if(note===null)return;
      decide(r,'rechazado',{note:String(note).trim().slice(0,160)}).then(ok=>{K.toast(ok?'Rechazado: le llegó la respuesta al portal':S.error);loadReqs(true)});return;
    }
    if(t.hasAttribute('data-ad-new')){S.form={type:'anticipo',employeeId:'',amount:'',installments:'4',startMonth:ym(),note:''};S.error='';return show()}
    if(t.dataset.adEdit){const a=find(t.dataset.adEdit);if(a){S.form={id:a.id,type:a.type,employeeId:a.employeeId,amount:String(a.amount),installments:String(a.installments||1),startMonth:a.startMonth,note:a.note||''};S.error='';show()}return}
    if(t.dataset.adPaper){const a=find(t.dataset.adPaper);if(a&&confirm(`¿${K.nameOf(a.employeeId)} firmó el préstamo en papel?`)){a.signedAt=new Date().toISOString();a.signedVia='papel';K.save();render()}return}
    if(t.dataset.adPost){
      const a=find(t.dataset.adPost),m=ym();if(!a)return;
      a.postponed=a.postponed||{};
      if(a.postponed[m]){delete a.postponed[m];K.save();render();publish(a);return}
      const note=prompt('¿Por qué se posterga la cuota de este mes?','');if(note===null)return;
      a.postponed[m]=String(note).trim().slice(0,120)||'Postergada';K.save();render();publish(a);
    }
  },
  change(t){if(t.matches('[data-ad-month]')){S.month=t.value;render()}},
  modalInput(t){if(t.dataset.f&&S.form){S.form[t.dataset.f]=t.value}if(t.dataset.adR||t.dataset.adSal)previewRules();if(t.dataset.adAp&&S.approve){S.approve[t.dataset.adAp]=t.value;if(t.dataset.adAp==='amount'){const b=document.querySelector('.op-ov [data-ad-ap-save]');if(b)b.textContent=`Aprobar ${K.money(K.parseNum(t.value)||0)}`}}},
  modalChange(t){if(t.dataset.f&&S.form){S.form[t.dataset.f]=t.value;show()}},
  modalClick(t){
    if(t.hasAttribute('data-ad-rules-save'))return saveRules();
    if(t.hasAttribute('data-ad-ap-save')){
      const a=S.approve,amount=Math.round(K.parseNum(a?.amount));
      if(!a)return;
      if(!Number.isFinite(amount)||amount<1000){S.error='Indica el monto (mínimo $1.000).';return K.modal(approveForm(),{label:'Aprobar anticipo'})}
      decide(a.req,'aprobado',{amount,note:a.note.trim()}).then(ok=>{
        if(!ok)return K.modal(approveForm(),{label:'Aprobar anticipo'});
        S.approve=null;K.closeModal();S.month=a.req.month||S.month;K.toast(`Aprobado: ${K.money(amount)} se descuenta en ${K.monthLabel(a.req.month)}`);loadReqs(true);
      });
      return;
    }
    if(t.hasAttribute('data-ad-save'))return save();
    if(t.hasAttribute('data-ad-del')){const a=find(S.form.id);if(a&&confirm('¿Anular este anticipo o préstamo? Deja de descontarse.')){a.cancelledAt=new Date().toISOString();K.save();publish(a)}K.closeModal();render()}
  }
});
window.AdvancesUI={render,syncAcks,loadReqs};
})();
