/* Anticipos y préstamos al personal: cálculo puro (sin DOM). Lo usan advances.js, el Excel del resumen para
   contabilidad y las pruebas (advances-calc.test.js).
   state.advances = [{id, employeeId, type:'anticipo'|'prestamo', amount, installments, startMonth:'YYYY-MM', date, note,
                      signedAt, signedVia:'portal'|'papel', postponed:{'YYYY-MM':'nota'}, cancelledAt}]
   Un anticipo se descuenta entero en su mes. Un préstamo se descuenta en cuotas iguales desde startMonth; un mes
   postergado no descuenta y la cuota pasa al mes siguiente. Un préstamo sin firmar no se descuenta. */
(function(root){
'use strict';

const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const pad=k=>String(k).padStart(2,'0');
function shift(ym,k){const [y,m]=ym.split('-').map(Number);const d=new Date(Date.UTC(y,m-1+k,1));return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}`}
const isYm=v=>/^\d{4}-\d{2}$/.test(String(v||''));

/* Cuotas: [{month, index (1..n), amount}] con los meses postergados saltados. La última cuota absorbe el redondeo. */
function schedule(a){
  if(!a||a.cancelledAt)return [];
  const total=Math.round(n(a.amount));
  const k=a.type==='prestamo'?Math.max(1,Math.round(n(a.installments))||1):1;
  const start=isYm(a.startMonth)?a.startMonth:String(a.date||'').slice(0,7);
  if(!isYm(start)||total<=0)return [];
  const base=Math.floor(total/k);
  const out=[];let month=start,guard=0;
  while(out.length<k&&guard<120){
    if(!(a.postponed&&a.postponed[month]))out.push({month,index:out.length+1,amount:out.length===k-1?total-base*(k-1):base});
    month=shift(month,1);guard++;
  }
  return out;
}
const deducts=a=>a&&!a.cancelledAt&&(a.type!=='prestamo'||Boolean(a.signedAt));
/* Cómo queda en un mes: lo que se descuenta, cuántas cuotas van y el saldo después del mes. */
function inMonth(a,ym){
  const sch=schedule(a),total=Math.round(n(a.amount));
  if(!deducts(a))return {deduct:0,paid:0,count:sch.length,balance:total,cuota:null,signed:false,postponed:Boolean(a?.postponed?.[ym])};
  const upTo=sch.filter(c=>c.month<=ym);
  const cur=sch.find(c=>c.month===ym)||null;
  const paid=upTo.reduce((s,c)=>s+c.amount,0);
  return {deduct:cur?cur.amount:0,paid:upTo.length,count:sch.length,balance:Math.max(0,total-paid),cuota:cur,signed:true,postponed:Boolean(a?.postponed?.[ym])};
}
/* Filas del mes: los que tocan el mes (anticipos del mes, préstamos con saldo o cuota, y los sin firmar). */
function monthRows(state,ym){
  const emps=new Map((state?.employees||[]).map(e=>[String(e.id),e]));
  return (state?.advances||[]).filter(a=>a&&!a.cancelledAt).map(a=>{
    const m=inMonth(a,ym),sch=schedule(a);
    const first=sch[0]?.month||'',last=sch[sch.length-1]?.month||'';
    const relevant=a.type==='anticipo'?first===ym:(!m.signed||(first<=ym&&(last>=ym||m.balance>0)))||m.postponed;
    return relevant?{adv:a,name:emps.get(String(a.employeeId))?.name||'Trabajador',...m}:null;
  }).filter(Boolean).sort((x,y)=>x.name.localeCompare(y.name,'es'));
}
/* Para contabilidad: por persona, anticipo + cuota de préstamo = total a descontar en el mes. */
function monthDeductions(state,ym){
  const by=new Map();
  monthRows(state,ym).forEach(r=>{
    if(!r.deduct)return;
    const k=String(r.adv.employeeId);
    const row=by.get(k)||{employeeId:k,name:r.name,anticipo:0,cuota:0,total:0};
    if(r.adv.type==='anticipo')row.anticipo+=r.deduct;else row.cuota+=r.deduct;
    row.total=row.anticipo+row.cuota;by.set(k,row);
  });
  return [...by.values()].sort((a,b)=>a.name.localeCompare(b.name,'es'));
}
function summary(state,ym){
  const rows=monthRows(state,ym);
  const ant=rows.filter(r=>r.adv.type==='anticipo');
  const loans=(state?.advances||[]).filter(a=>a&&!a.cancelledAt&&a.type==='prestamo');
  const live=loans.map(a=>({a,m:inMonth(a,shift(ym,-1))})).filter(x=>x.m.balance>0);
  const pending=loans.filter(a=>!a.signedAt);
  return {rows,anticipos:ant.reduce((s,r)=>s+n(r.adv.amount),0),anticipoPeople:new Set(ant.map(r=>String(r.adv.employeeId))).size,
    loans:live.length,owed:live.reduce((s,x)=>s+inMonth(x.a,ym).balance,0),   // igual a la columna «Saldo» (después del descuento del mes)
    deduct:rows.reduce((s,r)=>s+r.deduct,0),
    cuotas:rows.filter(r=>r.adv.type==='prestamo'&&r.deduct>0).length,pending};
}
/* Lo que ve la trabajadora en su portal (sin montos de otras personas). */
function portalData(a){
  return {type:a.type,amount:Math.round(n(a.amount)),installments:a.type==='prestamo'?Math.max(1,Math.round(n(a.installments))||1):1,
    schedule:schedule(a).map(c=>({month:c.month,index:c.index,amount:c.amount})),note:String(a.note||'').slice(0,200)};
}

const api={schedule,deducts,inMonth,monthRows,monthDeductions,summary,portalData,shift};
if(typeof module==='object'&&module.exports)module.exports=api;
root.AdvancesCalc=api;
})(typeof window!=='undefined'?window:globalThis);
