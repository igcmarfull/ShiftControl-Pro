(function(){
'use strict';

/* Control de efectivo → ficha de la trabajadora. Lee el mes completo (isla y tienda) y concilia jornada por jornada con
   cash-calc.js, igual que la pestaña. Solo administrador (las tablas cash_* son de administración). Sin escrituras. */
window.CashControlParts=window.CashControlParts||{};
window.CashControlParts.ficha=function(X){
  const {C,companyId,client,pages,todayOp,isAdmin}=X;
  const cache=new Map();
  const clearWorkerCache=()=>cache.clear();

  function monthBounds(month){
    const [y,m]=month.split('-').map(Number),last=new Date(y,m,0).getDate();
    return {from:`${month}-01`,to:`${month}-${String(last).padStart(2,'0')}`};
  }
  async function fetchMonth(month){
    const company=companyId(),db=client();
    if(!company||!db||!C())return null;
    const {from,to}=monthBounds(month);
    const eq=(t,o,cols='*')=>db.from(t).select(cols,o).eq('company_id',company);
    const [imps,txs,envelopes,adjustments,days]=await Promise.all([
      pages(o=>eq('cash_imports',o,'id, operational_date').eq('kind','itam').is('voided_at',null).gte('operational_date',from).lte('operational_date',to).order('id')),
      pages(o=>eq('cash_brinks_tx',o,'id, amount, operational_date, shift, employee_id, kind').is('voided_at',null).gte('operational_date',from).lte('operational_date',to).order('id')),
      pages(o=>eq('cash_envelopes',o,'id, employee_id, operational_date, shift, declared, counted, status').gte('operational_date',from).lte('operational_date',to).order('id')),
      pages(o=>eq('cash_adjustments',o,'id, employee_id, operational_date, amount, status').gte('operational_date',from).lte('operational_date',to).order('id')),
      pages(o=>eq('cash_days',o,'operational_date, status').gte('operational_date',from).lte('operational_date',to).order('id'))
    ]);
    const ids=imps.map(i=>i.id),parts=[];
    for(let i=0;i<ids.length;i+=100)parts.push(ids.slice(i,i+100));
    const lines=(await Promise.all(parts.map(part=>pages(o=>eq('cash_itam_lines',o,'id, operational_date, employee_id, worker_name, method, sales, cash').in('import_id',part).order('id'))))).flat();
    return computeMonth({imps,lines,txs,envelopes,adjustments,days},from,to);
  }
  /* Una entrada por jornada hasta hoy: estado de la jornada y las filas de cada persona (como en la pestaña, con todo). */
  function computeMonth(d,from,to){
    const today=todayOp(),last=to<today?to:today,out=[];
    const stored=new Map(d.days.map(x=>[x.operational_date,x.status]));
    for(let n=C().dayNum(from);n<=C().dayNum(last);n++){
      const date=C().isoOf(n),on=x=>x===date;
      const res=C().reconcile({
        itam:d.lines.filter(l=>on(l.operational_date)).map(l=>({date:l.operational_date,employeeId:l.employee_id,worker:l.worker_name,method:l.method,sales:+l.sales,cash:+l.cash})),
        itamDays:d.imps.map(i=>i.operational_date).filter(on),
        brinks:d.txs.filter(t=>on(t.operational_date)).map(t=>({txId:t.id,amount:+t.amount,date:t.operational_date,shift:t.shift,employeeId:t.employee_id,kind:t.kind})),
        envelopes:d.envelopes.filter(e=>on(e.operational_date)).map(e=>({id:e.id,employeeId:e.employee_id,date:e.operational_date,shift:e.shift,declared:+e.declared,
          counted:e.counted==null?null:+e.counted,status:e.status==='observado'?'verificado':e.status})),
        adjustments:d.adjustments.filter(a=>on(a.operational_date)).map(a=>({id:a.id,employeeId:a.employee_id,date:a.operational_date,amount:+a.amount,status:a.status})),
        period:{from:date,to:date,closed:date<today}
      });
      out.push({date,state:C().dayState(stored.get(date)||null,res.status),rows:res.rows});
    }
    return {from,to,days:out};
  }
  /* Promesa con {from,to,days:[{date,state,rows}]}; null si no corresponde (sin sesión o sin permiso). */
  function workerMonth(month){
    if(!isAdmin()||!/^\d{4}-\d{2}$/.test(month||''))return Promise.resolve(null);
    if(!cache.has(month))cache.set(month,fetchMonth(month).catch(e=>{cache.delete(month);throw e}));
    return cache.get(month);
  }
  return {workerMonth,clearWorkerCache,computeMonth};
};
})();
