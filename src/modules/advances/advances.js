(function(){
'use strict';

/* Anticipos y préstamos al personal (solo administrador): cada anticipo o préstamo con su firma y el descuento de
   cada mes. Un préstamo sin firmar no se descuenta; una cuota se puede postergar un mes con una nota. Va al Excel del
   resumen para contabilidad (hoja «Anticipos y préstamos») y la trabajadora ve su saldo en «Mi mes» del portal, donde
   acepta el préstamo (portal_items «advance», migración 20270102120000). Sin la migración se marca «firmó en papel».
   Guarda en state.advances. Cálculos en advances-calc.js. */

const K=window.OpsKit;
const C=()=>window.AdvancesCalc;
const S={month:'',form:null,error:'',synced:0};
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
    <div class="sx-card"><div class="sx-ph"><div><h3>${K.esc(K.monthLabel(m).replace(/^./,c=>c.toUpperCase()))}</h3></div></div>${table}
      <p class="op-note">Un préstamo sin firmar no se descuenta hasta que la trabajadora lo acepte en el portal (o marques que firmó en papel). Cada cuota se puede postergar un mes con una nota.</p>${K.portal.note()}</div>
    <div class="sx-card"><div class="sx-ph"><div><h3>En el resumen para contabilidad</h3><p class="sx-sub">Hoja «Anticipos y préstamos» en el Excel del mes (Finanzas › Resumen para contabilidad).</p></div></div>${acc}</div></div>`;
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
  open(){syncAcks()},
  click(t){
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
  modalInput(t){if(t.dataset.f&&S.form){S.form[t.dataset.f]=t.value}},
  modalChange(t){if(t.dataset.f&&S.form){S.form[t.dataset.f]=t.value;show()}},
  modalClick(t){
    if(t.hasAttribute('data-ad-save'))return save();
    if(t.hasAttribute('data-ad-del')){const a=find(S.form.id);if(a&&confirm('¿Anular este anticipo o préstamo? Deja de descontarse.')){a.cancelledAt=new Date().toISOString();K.save();publish(a)}K.closeModal();render()}
  }
});
window.AdvancesUI={render,syncAcks};
})();
