(function(){
'use strict';

/* Centro de Control de Efectivo · «Para hoy»: lo que conviene mirar al empezar el día.
   Sección de cash-control.js en su propio archivo (se carga antes que él): recibe en X las utilidades y el estado
   comunes, y devuelve sus funciones. */
(window.CashControlParts=window.CashControlParts||{}).hoy=function(X){
const {C,S,client,companyId,dmy,envelopesInCustody,esc,islaUnpaid,money,nowLocal,pages,pendingTransfers,q,render,rpc,todayOp}=X;

/* ------------------------------------------------------------------ resumen de la mañana */
/* «Para hoy»: lo que conviene mirar al empezar el día, para toda la estación. Se arma al abrir el Control de efectivo
   (no se envía por correo). «Listo por hoy» lo oculta hasta mañana en todos los equipos de la persona (se guarda en
   su cuenta; si no se puede, al menos en este equipo). Si algo no se pudo leer, lo dice en vez de callarlo. */
const MORNING_KEY='cc_morning_done';
async function loadMorningSafe(){try{return await loadMorning()}catch(e){return {error:e.message||'No se pudo cargar el resumen.'}}}
async function loadMorning(){
  const db=client(),company=companyId(),today=nowLocal().slice(0,10),ago=n=>C().addDays(today,-n);
  let failed=0;const safe=p=>p.then(v=>v,()=>{failed++;return null});
  const [itam,brinks,unattr,aramcoImps,klapImps,days,pago]=await Promise.all([
    safe(q(db.from('cash_imports').select('operational_date').eq('company_id',company).eq('kind','itam').is('voided_at',null).gte('operational_date',ago(10)).order('operational_date',{ascending:false}).limit(30))),
    safe(q(db.from('cash_brinks_tx').select('started_at').eq('company_id',company).is('voided_at',null).order('started_at',{ascending:false}).limit(1))),
    safe(pages(o=>db.from('cash_brinks_tx').select('amount',o).eq('company_id',company).eq('kind','sin_atribuir').is('voided_at',null).order('id'))),
    safe(q(db.from('cash_imports').select('id, created_at').eq('company_id',company).eq('kind','aramco').is('voided_at',null).order('created_at',{ascending:false}).limit(40))),
    safe(q(db.from('cash_imports').select('id, period_to').eq('company_id',company).eq('kind','klap').is('voided_at',null).order('created_at',{ascending:false}).limit(40))),
    safe(q(db.from('cash_days').select('operational_date, status').eq('company_id',company).gte('operational_date',ago(10)))),
    safe(pages(o=>db.from('cash_pago_itam_items').select('aramco_day, amount',o).eq('company_id',company).is('voided_at',null).gte('aramco_day',ago(31)).order('id')))]);
  let ar=null,kl=null;
  if(aramcoImps?.length){
    const rank=Object.fromEntries(aramcoImps.map((i,k)=>[i.id,k]));
    const rows=await safe(pages(o=>db.from('cash_aramco_days').select('import_id, day, venta_consignada, venta_efectivo, deuda_efectivo, pago_itam',o).eq('company_id',company)
      .in('import_id',aramcoImps.map(i=>i.id)).gte('day',ago(31)).order('id')))||[];
    const by={};rows.forEach(r=>{const c=by[r.day];if(!c||rank[r.import_id]<rank[c.import_id])by[r.day]=r});
    ar={last:aramcoImps[0].created_at,days:by};
  }
  if(klapImps?.length){
    // por abonar: ventas de los últimos 60 días sin fecha de pago o con pago después de hoy (como la tarjeta de Klap)
    const kd=(await safe(rpc('cash_klap_days',{p_company_id:company,p_from:ago(60),p_to:today}))||[]).filter(t=>!t.payment_date||t.payment_date>today);
    kl={last:klapImps.map(i=>i.period_to).filter(Boolean).sort().pop()||null,pend:kd.reduce((s,t)=>s+ +t.paid,0),n:kd.reduce((s,t)=>s+ +t.n,0)};
  }
  const user=await client().auth.getUser().then(r=>r?.data?.user,()=>null);
  return {today,itam,brinks,unattr,ar,kl,days,pago,failed,done:user?.user_metadata?.[MORNING_KEY]===today};
}
async function morningRetry(){
  const sec=document.querySelector('.cc-morn');if(sec)sec.setAttribute('aria-busy','true');
  S.morning=await loadMorningSafe();render();
}
function morningDone(){
  const today=S.morning?.today||'';
  try{localStorage.setItem('cc.morning',today)}catch(e){}
  if(S.morning)S.morning.done=true;
  render();
  client()?.auth?.updateUser?.({data:{[MORNING_KEY]:today}})?.catch?.(()=>{});
}
function morning(){
  const M=S.morning;if(!M)return '';
  const retry='<button class="cc-lnk" data-cc="morning-retry">Reintentar</button>';
  if(M.error)return `<section class="cc-morn" aria-label="Para hoy"><div class="cc-mh"><b>Para hoy</b><span>toda la estación</span></div>
    <div class="cc-al warn"><span>!</span><p>No se pudo cargar el resumen de hoy: ${esc(M.error)} ${retry}</p></div></section>`;
  let hidden=!!M.done;try{hidden=hidden||localStorage.getItem('cc.morning')===M.today}catch(_){}
  if(hidden)return '';
  const today=M.today,yest=C().addDays(today,-1),dd=iso=>dmy(iso).slice(0,5),list=[];
  const go=(label,attrs)=>` <button class="cc-lnk" ${attrs}>${label}</button>`;
  // Aramco de ayer (día calendario)
  if(M.ar){
    const y=M.ar.days[yest];
    if(y&&+y.venta_consignada===0&&+y.venta_efectivo>0){const d=+y.deuda_efectivo;
      list.push([d>0?'warn':'info',`Aramco ${dd(yest)}: deuda preliminar ${d>0?`de ${money(d)}`:d<0?`a favor ${money(-d)}`:'en cero'} (el día aún no cierra en Aramco).${go('Ver Aramco','data-cc="tab" data-tab="aramco"')}`])}
    else if(y&&+y.venta_consignada>0&&+y.deuda_efectivo>0)list.push(['warn',`Aramco ${dd(yest)}: quedó con deuda de ${money(+y.deuda_efectivo)}.${go('Ver Aramco','data-cc="tab" data-tab="aramco"')}`]);
    if(String(M.ar.last).slice(0,10)<today)list.push(['info',`El último resumen de Aramco se importó el ${dd(String(M.ar.last).slice(0,10))}.${go('Importar el de hoy','data-cc="import" data-kind="aramco"')}`]);
    const owed=Object.values(M.ar.days).filter(r=>+r.pago_itam>0).map(r=>{const e=(M.pago||[]).filter(i=>i.aramco_day===r.day).reduce((s,i)=>s+ +i.amount,0);return Math.max(0,+r.pago_itam-e)}).reduce((s,v)=>s+v,0);
    if(owed&&M.pago)list.push(['info',`Pago iTam sin explicar en los últimos 30 días: ${money(owed)}.${go('Explicar','data-cc="tab" data-tab="aramco"')}`]);
  }else list.push(['info',`Aún no hay resumen de Aramco importado.${go('Importar','data-cc="import" data-kind="aramco"')}`]);
  // archivos que faltan
  const lastItam=M.itam?.[0]?.operational_date||null,opY=C().addDays(todayOp(),-1);
  if(M.itam&&(!lastItam||lastItam<opY))list.push(['warn',`Falta el reporte iTam de la jornada ${dd(opY)}${lastItam?` (el último es del ${dd(lastItam)})`:''}.${go('Importar iTam','data-cc="import" data-kind="itam"')}`]);
  const lastBk=M.brinks?.[0]?String(M.brinks[0].started_at).slice(0,10):null;
  if(M.brinks&&(!lastBk||lastBk<yest))list.push(['info',`Brink's está importado hasta el ${lastBk?dd(lastBk):'—'}.${go('Importar Brink\'s','data-cc="import" data-kind="brinks"')}`]);
  if(M.kl&&M.kl.last&&M.kl.last<C().addDays(today,-2))list.push(['info',`La liquidación Klap de la tienda llega hasta el ${dd(M.kl.last)}.${go('Importar Klap','data-cc="import" data-kind="klap"')}`]);
  if(M.kl?.pend)list.push(['info',`Klap tiene ${money(M.kl.pend)} por abonar a la cuenta (${M.kl.n} transacción(es)).`]);
  // plata de isla que ya está en el banco y todavía no respalda un Pago iTam
  if(S.data?.bank?.pagoOk){const u=islaUnpaid();
    if(u.total){const age=C().dayNum(today)-C().dayNum(u.oldest);
      list.push([age>3?'warn':'info',`Isla tiene ${money(u.total)} en el banco sin Pago iTam (${u.list.length} depósito(s), el más antiguo del ${dd(u.oldest)}).${go('Ver Aramco','data-cc="tab" data-tab="aramco"')}`])}}
  // pendientes de toda la estación
  const ua=M.unattr||[];if(ua.length)list.push(['warn',`${ua.length} depósito(s) Brink's sin atribuir por ${money(ua.reduce((s,t)=>s+ +t.amount,0))}.${go('Revisar','data-cc="tab" data-tab="depositos"')}`]);
  const unc=S.data.envelopes.filter(e=>e.status==='recibido');
  if(unc.length)list.push(['warn',`${unc.length} sobre(s) sin contar por ${money(unc.reduce((s,e)=>s+ +e.declared,0))}.${go('Ver sobres','data-cc="tab" data-tab="sobres"')}`]);
  ['isla','tienda'].forEach(a=>{const old=envelopesInCustody(a).filter(e=>C().dayNum(todayOp())-C().dayNum(e.receivedDate||e.date)>3);
    if(old.length)list.push(['warn',`${old.length} sobre(s) de ${a} con más de 3 días sin depositar por ${money(old.reduce((s,e)=>s+e.remaining,0))}.`])});
  const pt=pendingTransfers();if(pt.length)list.push(['warn',`${pt.length} depósito(s) de custodia sin sobres enlazados.${go('Enlazar','data-cc="links"')}`]);
  if(M.itam&&M.days){const closed=new Set(M.days.filter(d=>d.status==='cerrada').map(d=>d.operational_date));
    const open=[...new Set(M.itam.map(i=>i.operational_date))].filter(d=>d<todayOp()&&d>=C().addDays(todayOp(),-7)&&!closed.has(d)).sort();
    if(open.length)list.push(['info',`Jornadas con iTam sin cerrar: ${open.map(dd).join(', ')}.`])}
  if(M.failed)list.unshift(['warn',`No se pudo revisar todo: ${M.failed} consulta(s) fallaron, así que puede faltar algún aviso. ${retry}`]);
  const icon={warn:'!',crit:'▲',info:'i'};
  list.sort((a,b)=>(a[0]==='warn'?0:1)-(b[0]==='warn'?0:1));
  const date=new Date(today+'T12:00:00Z').toLocaleDateString('es-CL',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
  return `<section class="cc-morn" aria-label="Para hoy"><div class="cc-mh"><b>Para hoy</b><span>${esc(date)} · toda la estación</span><button class="cc-lnk" data-cc="morning-done">Listo por hoy</button></div>
    ${list.length?list.map(([t,m])=>`<div class="cc-al ${t}"><span>${icon[t]}</span><p>${m}</p></div>`).join(''):'<div class="cc-al info"><span>✓</span><p>Nada pendiente: archivos al día y sin depósitos ni sobres por revisar.</p></div>'}</section>`;
}

return {MORNING_KEY,loadMorningSafe,loadMorning,morningRetry,morningDone,morning};
};
})();
