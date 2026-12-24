(function(){
'use strict';

/* Anticipos y préstamos al personal (solo administrador): cada anticipo o préstamo con su firma y el descuento de
   cada mes. Un préstamo sin firmar no se descuenta; una cuota se puede postergar un mes con una nota. Va al Excel del
   resumen para contabilidad (hoja «Anticipos y préstamos») y la trabajadora ve su saldo en «Mi mes» del portal, donde
   acepta el préstamo (portal_items «advance», migración 20270102120000). Sin la migración se marca «firmó en papel».
   Pedidos desde el portal (migración 20270108120000, tabla advance_requests): la trabajadora pide con el tope
   de state.advanceRules; aquí se aprueban (crea el anticipo) o se rechazan. Sin la migración, la tarjeta avisa.
   «PDF del mes»: hojas A4 con el resumen, el descuento por persona, los préstamos con sus cuotas y, si se elige,
   un comprobante por persona para firmar.
   Guarda en state.advances. Cálculos en advances-calc.js. */

const K=window.OpsKit;
const C=()=>window.AdvancesCalc;
const S={month:'',form:null,error:'',synced:0,reqs:[],reqState:'',reqAt:0,approve:null,rulesOpen:false};
const ym=()=>S.month||K.today().slice(0,7);
const TYPE={anticipo:'Anticipo',prestamo:'Préstamo'};
const find=id=>K.list('advances').find(a=>a.id===id);

const MON=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const dmon=iso=>{const x=String(iso||'').slice(0,10);return x.length===10?`${Number(x.slice(8))} ${MON[Number(x.slice(5,7))-1]}`:''};
const ini=name=>String(name||'').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'·';
const cap=t=>String(t||'').replace(/^./,c=>c.toUpperCase());
const VIA={portal:'Firmado',papel:'En papel',entrega:'Entregado'};
function signCell(a){
  if(a.signedAt)return K.chip(`${VIA[a.signedVia]||'Firmado'} ${dmon(a.signedAt)}`,'ok');
  return `${K.chip('Sin firmar','warn')}<button type="button" class="op-link" data-ad-paper="${K.esc(a.id)}">firmó en papel</button>`;
}
function render(){
  const root=K.$('anticiposRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const st=K.appState()||{},m=ym(),rp=C().report(st,m),sm=C().summary(st,m),mon=K.monthLabel(m).split(' ')[0];
  const months=[...new Set([K.today().slice(0,7),C().shift(K.today().slice(0,7),1),...(st.advances||[]).flatMap(a=>C().schedule(a).map(c=>c.month))])].sort().reverse().slice(0,18);
  const T=rp.totals;
  const strip=[
    [`Anticipos de ${mon}`,K.money(T.anticipos),T.anticipos?`${K.plural(rp.rows.filter(r=>r.adv.type==='anticipo'&&r.deduct).length,'anticipo','anticipos')}${T.portal?` · ${T.portal} por el portal`:''}`:'ninguno todavía',''],
    [`Se descuenta en ${mon}`,K.money(T.total),`${K.plural(T.people,'persona','personas')} · anticipos + ${K.plural(sm.cuotas,'cuota','cuotas')}`,''],
    ['Préstamos vigentes',String(T.loans),T.loans?`${K.money(T.owed)} por cobrar después de ${mon}`:'ninguno',''],
    ['Firmas pendientes',String(rp.pending.length),rp.pending.length?K.esc(rp.pending.map(a=>K.nameOf(a.employeeId)).join(' · ')):'todo firmado',rp.pending.length?'warn':'ok']
  ].map(([l,v,n,t])=>`<div class="${t}"><small>${K.esc(l)}</small><b>${v}</b><span>${n}</span></div>`).join('');
  const loans=rp.rows.some(r=>r.adv.type==='prestamo');
  const share=rp.rows.some(r=>r.share!==null);
  const rows=rp.rows.map(r=>{
    const a=r.adv;
    const kind=a.type==='prestamo'?`Préstamo <small>${!r.signed?K.plural(r.count,'cuota','cuotas'):r.postponed?'cuota postergada':r.cuota?`cuota ${r.cuota.index} de ${r.count}`:`${r.paid} de ${r.count} pagadas`}</small>`:'Anticipo';
    const ded=r.postponed?`${K.chip('postergada','')}<small>${K.esc(a.postponed[m]||'')}</small>`:r.deduct?`<b>${K.money(r.deduct)}</b>`:'<span class="op-dim">—</span>';
    const bar=r.share===null?'<span class="op-dim">—</span>':`<span class="ad-bar"><i style="width:${Math.min(100,r.share)}%"></i></span><span class="ad-pc">${r.share} %</span>`;
    return `<tr><td><div class="ad-who"><span class="ad-av">${K.esc(ini(r.name))}</span><div><b>${K.esc(r.name)}</b>${a.note?`<small>${K.esc(a.note)}</small>`:''}</div></div></td>
      <td>${K.esc(dmon(a.date||a.createdAt)||'—')}</td><td>${K.chip(r.origin==='portal'?'Portal':'Admin','')}</td>${loans?`<td>${kind}</td>`:''}<td>${signCell(a)}</td>
      ${share?`<td><div class="ad-share">${bar}</div></td>`:''}${loans?`<td class="op-n">${a.type==='prestamo'?K.money(r.balance):'<span class="op-dim">—</span>'}</td>`:''}<td class="op-n">${ded}</td>
      <td class="op-r">${a.type==='prestamo'&&r.signed&&(r.deduct||r.postponed)?`<button type="button" class="op-tag" data-ad-post="${K.esc(a.id)}">${r.postponed?'Quitar postergación':'Postergar cuota'}</button>`:''}<button type="button" class="op-tag" data-ad-edit="${K.esc(a.id)}">Editar</button></td></tr>`;
  }).join('');
  const cols=6+(loans?2:0)+(share?1:0);
  const table=rp.rows.length?`<div class="op-tw"><table class="op-t ad-t"><thead><tr><th>Persona</th><th>Fecha</th><th>Pedido por</th>${loans?'<th>Tipo</th>':''}<th>Firma</th>${share?'<th>Del sueldo</th>':''}${loans?'<th class="op-n">Saldo</th>':''}<th class="op-n">Descuento ${K.esc(mon.slice(0,3))}</th><th></th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td colspan="${cols-2}">Total a descontar en la liquidación de ${K.esc(mon)}</td><td class="op-n">${K.money(T.total)}</td><td></td></tr></tfoot></table></div>`
    :'<div class="sx-empty">Sin anticipos ni préstamos este mes.</div>';
  root.innerHTML=`<div class="sx op">
    <div class="sx-head"><div><h1>Anticipos y préstamos</h1><p>Cada anticipo o préstamo con su firma en el portal y el descuento de cada mes. Va solo al resumen para contabilidad y la trabajadora ve su saldo en «Mi mes».</p></div>
      <div class="sx-acts"><select class="op-sel" data-ad-month aria-label="Mes">${months.map(x=>`<option value="${x}"${x===m?' selected':''}>${K.esc(cap(K.monthLabel(x)))}</option>`).join('')}</select><button type="button" class="btn" data-ad-pdf>${K.svg(K.ICON.doc)}PDF del mes</button><button type="button" class="btn primary" data-ad-new>${K.svg(K.ICON.plus)}Anticipo o préstamo</button></div></div>
    <div class="sx-card ad-strip">${strip}</div>
    ${portalCard(st)}
    <div class="sx-card"><div class="sx-ph"><div><h3>${K.esc(cap(K.monthLabel(m)))}</h3><p class="sx-sub">Una sola lista: de aquí sale la hoja «Anticipos y préstamos» del Excel para contabilidad (Finanzas › Resumen para contabilidad) y el PDF del mes.</p></div></div>${table}
      <p class="op-note">Un préstamo sin firmar no se descuenta hasta que la trabajadora lo acepte en el portal (o marques que firmó en papel). Cada cuota se puede postergar un mes con una nota.${share?' «Del sueldo» usa el sueldo líquido aproximado de las reglas del portal.':''}</p>${K.portal.note()}</div></div>`;
}

/* ---------------------------------------------------------- PDF del mes */
/* Hojas A4 con las clases .mr-a4 del informe mensual: resumen, descuento por persona, préstamos con sus cuotas y
   firmas; opcionalmente un comprobante por persona para firmar (dos por hoja). Se imprime con #monthlyPrintSheet
   y body.print-monthly, igual que la ficha del trabajador. */
const PDF={receipts:false};
const money=v=>K.money(v);
function pdfHeader(rp,sub){
  const company=K.appState()?.settings?.company||'Estación de servicio';
  return `<div class="mr-ph"><img class="ad-logo" src="src/assets/prosercom-logo.png" alt=""><div><b>Anticipos y préstamos · ${K.esc(cap(K.monthLabel(rp.month)))}</b><span>${K.esc(company)} · ${K.esc(sub||`emitido el ${K.dmy(K.today())}`)}</span></div>${rp.month===K.today().slice(0,7)?'<em>Mes en curso</em>':''}</div>`;
}
function loanBlock(l,month){
  const cells=l.timeline.map(c=>`<span class="ad-q ${c.status}" title="${K.esc(K.monthLabel(c.month))}">${c.status==='paid'?'✓':c.status==='post'?'→':c.index}<small>${MON[Number(c.month.slice(5))-1]}</small></span>`).join('');
  const note=l.postponed?String(l.adv.postponed?.[month]||''):'';
  const st=!l.signed?'sin firmar: no se descuenta':l.postponed?`cuota postergada este mes${note?` («${K.esc(note)}»)`:''}`:l.deduct?`este mes ${money(l.deduct)}`:'sin cuota este mes';
  return `<div class="ad-loan"><div><b>${K.esc(l.name)}</b><span>${money(l.adv.amount)} en ${K.plural(l.adv.installments||1,'cuota','cuotas')} · ${st}</span></div><div class="ad-qs">${cells}</div><div class="ad-sal"><small>Saldo</small><b>${money(l.balance)}</b></div></div>`;
}
function pdfPages(rp){
  const T=rp.totals,mon=K.monthLabel(rp.month);
  const hero=`<div class="mr-hero">${[['Anticipos',money(T.anticipos),`${K.plural(rp.rows.filter(r=>r.adv.type==='anticipo'&&r.deduct).length,'anticipo','anticipos')}`],['Cuotas de préstamo',money(T.cuotas),T.loans?`${K.plural(T.loans,'préstamo vigente','préstamos vigentes')}`:'sin préstamos'],['Total a descontar',money(T.total),`liquidación de ${mon.split(' ')[0]}`],['Personas',String(T.people),T.owed?`${money(T.owed)} por cobrar después`:'nada pendiente después']].map(([a,b,c])=>`<div><small>${K.esc(a)}</small><b>${b}</b><span>${K.esc(c)}</span></div>`).join('')}</div>`;
  const signOf=id=>{const rs=rp.rows.filter(r=>String(r.adv.employeeId)===String(id));const un=rs.filter(r=>!r.adv.signedAt);return un.length?'Sin firmar':rs.some(r=>r.adv.signedVia==='portal')?'Portal':rs.some(r=>r.adv.signedVia==='papel')?'Papel':'Entregado'};
  const share=rp.deductions.some(d=>d.share!==null);
  const tr=d=>`<tr><td><span class="ad-av">${K.esc(ini(d.name))}</span>${K.esc(d.name)}</td><td>${d.anticipo?money(d.anticipo):'—'}</td><td>${d.cuota?money(d.cuota):'—'}</td>${share?`<td>${d.share===null?'—':`${d.share} %`}</td>`:''}<td>${K.esc(signOf(d.employeeId))}</td><td><b>${money(d.total)}</b></td></tr>`;
  const thead=`<thead><tr><th>Persona</th><th>Anticipo</th><th>Cuota de préstamo</th>${share?'<th>Del sueldo</th>':''}<th>Firma</th><th>Total a descontar</th></tr></thead>`;
  const tfoot=`<tfoot><tr><td>Total · ${K.plural(T.people,'persona','personas')}</td><td>${money(T.anticipos)}</td><td>${money(T.cuotas)}</td>${share?'<td></td>':''}<td></td><td>${money(T.total)}</td></tr></tfoot>`;
  const loans=rp.loans.filter(l=>l.timeline.length);
  const pend=rp.pending.length?`<p class="mr-note">Sin firmar (no se descuentan hasta que firmen): ${K.esc(rp.pending.map(a=>K.nameOf(a.employeeId)).join(', '))}.</p>`:'';
  const tail=`${loans.length?`<h5>Préstamos vigentes</h5><div class="ad-loans">${loans.map(l=>loanBlock(l,rp.month)).join('')}</div><div class="ad-leg"><span><i class="ad-q paid"></i>Pagada</span><span><i class="ad-q now"></i>Este mes</span><span><i class="ad-q next"></i>Pendiente</span><span><i class="ad-q post"></i>Postergada</span></div>`:''}
    ${pend}<p class="mr-note">Un anticipo se descuenta entero en el mes; un préstamo, en cuotas iguales desde el mes elegido. Un mes postergado no descuenta y la cuota pasa al mes siguiente.${share?' «Del sueldo» usa el sueldo líquido aproximado anotado en las reglas.':''}</p>
    <div class="mr-sign"><div><span></span>Administrador</div><div><span></span>Recibido por contabilidad</div></div>`;
  // Paginación: la primera hoja lleva el resumen; la tabla sigue en las siguientes y el cierre va en la última.
  const rows=rp.deductions,first=18,next=32,chunks=[];
  chunks.push(rows.slice(0,first));for(let i=first;i<rows.length;i+=next)chunks.push(rows.slice(i,i+next));
  const lastCount=chunks[chunks.length-1].length,tailCost=(loans.length?2+loans.length*1.6:0)+6;
  const room=(chunks.length===1?first+6:next)-lastCount;
  const sepTail=rows.length&&tailCost>room;
  const pages=chunks.map((c,i)=>{
    const last=i===chunks.length-1;
    const table=rows.length?`<table class="mr-pt ad-pt">${thead}<tbody>${c.map(tr).join('')}</tbody>${last?tfoot:''}</table>`:'<div class="mr-empty">Sin descuentos este mes.</div>';
    return {html:`${i===0?hero+'<h5>Descuento por persona</h5>':'<h5>Descuento por persona (continuación)</h5>'}${table}${last&&!sepTail?tail:''}`};
  });
  if(sepTail)pages.push({html:tail});
  if(PDF.receipts)for(let i=0;i<rows.length;i+=2)pages.push({html:rows.slice(i,i+2).map(d=>receipt(rp,d)).join('<div class="ad-cut"></div>'),rc:true});
  const n=pages.length;
  return pages.map((pg,i)=>`<div class="mr-a4 ad-a4${pg.rc?' ad-rc-pg':''}">${pg.rc?'':pdfHeader(rp,i?`hoja ${i+1}`:'')}${pg.html}<div class="mr-pf">ShiftControl Pro · Página ${i+1} de ${n}${pg.rc?' · Comprobantes para firmar':' · Información de gestión para la liquidación de sueldos'}</div></div>`);
}
function receipt(rp,d){
  const company=K.appState()?.settings?.company||'la empresa',mon=K.monthLabel(rp.month);
  const items=rp.rows.filter(r=>String(r.adv.employeeId)===String(d.employeeId)&&r.deduct);
  const owed=items.filter(r=>r.adv.type==='prestamo').reduce((t,r)=>t+r.balance,0);
  const lines=items.map(r=>r.adv.type==='anticipo'?`<tr><td>Anticipo entregado el ${K.esc(K.dmy(r.adv.date||String(r.adv.createdAt||'').slice(0,10))||'—')}</td><td>${money(r.deduct)}</td></tr>`
    :`<tr><td>Cuota ${r.cuota?.index||r.paid} de ${r.count} del préstamo de ${money(r.adv.amount)}</td><td>${money(r.deduct)}</td></tr>`).join('');
  return `<div class="ad-rc"><div class="ad-rc-h"><img class="ad-logo" src="src/assets/prosercom-logo.png" alt=""><div><b>Comprobante de descuento</b><span>${K.esc(company)} · ${K.esc(cap(mon))}</span></div></div>
    <p>Yo, <b>${K.esc(d.name)}</b>, RUT ____________________, declaro haber recibido los montos que se detallan y autorizo que se descuenten de mi liquidación de sueldo de <b>${K.esc(mon)}</b>.</p>
    <div class="ad-rc-k"><div><small>Total a descontar</small><b>${money(d.total)}</b></div><div><small>Se descuenta en</small><b>Liquidación de ${K.esc(mon)}</b></div>${owed?`<div><small>Saldo del préstamo después</small><b>${money(owed)}</b></div>`:''}</div>
    <table class="mr-pt"><tbody>${lines}</tbody><tfoot><tr><td>Total a descontar</td><td>${money(d.total)}</td></tr></tfoot></table>
    <p class="ad-rc-f">Fecha: ______ de ____________________ de ________</p>
    <div class="mr-sign"><div><span></span>Firma de la trabajadora</div><div><span></span>Por ${K.esc(company)}</div></div></div>`;
}
function pdfModal(){
  const rp=C().report(K.appState()||{},ym());
  K.modal(`<div class="ad-pdf-h"><div><h3>PDF de ${K.esc(K.monthLabel(rp.month))}</h3><p>Resumen, descuento por persona, préstamos con sus cuotas y firmas. Para guardarlo, elige «Guardar como PDF» en la ventana de impresión.</p></div>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cerrar</button><button type="button" class="btn primary" data-ad-pdf-print>Imprimir o guardar PDF</button></div></div>
    <label class="op-chk"><input type="checkbox" data-ad-pdf-rc${PDF.receipts?' checked':''}> Agregar un comprobante por persona para que firme (dos por hoja)</label>
    <div class="ad-pdf-prev">${pdfPages(rp).map(x=>`<div class="mr-sc">${x}</div>`).join('')}</div>`,{wide:true,label:'PDF de anticipos'});
  document.querySelector('.op-mod')?.classList.add('ad-pdf-mod');
}
function printPdf(){
  const rp=C().report(K.appState()||{},ym());
  let portal=K.$('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=K.$('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=pdfPages(rp).join('');
  const title=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title=`Anticipos y préstamos · ${cap(K.monthLabel(rp.month))}`;
  const done=()=>{document.body.classList.remove('print-monthly');document.title=title;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  const img=sheet.querySelector('img');let fired=false;
  const go=()=>{if(fired)return;fired=true;window.print()};
  if(img&&!img.complete){img.onload=img.onerror=go;setTimeout(go,1500)}else go();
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
    if(t.hasAttribute('data-ad-pdf')){pdfModal();return}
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
  modalChange(t){if(t.dataset.f&&S.form){S.form[t.dataset.f]=t.value;show()}if(t.hasAttribute('data-ad-pdf-rc')){PDF.receipts=t.checked;pdfModal()}},
  modalClick(t){
    if(t.hasAttribute('data-ad-pdf-print'))return printPdf();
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
window.AdvancesUI={render,syncAcks,loadReqs,pdfPages,print:printPdf};
})();
