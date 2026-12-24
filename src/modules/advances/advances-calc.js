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

/* Reglas para pedir anticipos desde el portal (state.advanceRules). El servidor hace el mismo cálculo al pedir
   (sc_advance_limit, migración 20270108120000); aquí es para mostrarle a la administración cuánto podría pedir
   cada persona hoy. */
const RULES={enabled:false,maxAmount:100000,pct:50,dayFrom:10,dayTo:20,perMonth:1,salaries:{}};
function rules(state){
  const r=state?.advanceRules&&typeof state.advanceRules==='object'?state.advanceRules:{};
  const clamp=(v,a,b,d)=>{const x=Number(v);return Number.isFinite(x)?Math.min(b,Math.max(a,Math.round(x))):d};
  const dayFrom=clamp(r.dayFrom,1,31,RULES.dayFrom);
  return {enabled:r.enabled===true,maxAmount:clamp(r.maxAmount,0,2000000,RULES.maxAmount),pct:clamp(r.pct,1,100,RULES.pct),
    dayFrom,dayTo:Math.max(dayFrom,clamp(r.dayTo,1,31,RULES.dayTo)),perMonth:clamp(r.perMonth,1,4,RULES.perMonth),
    salaries:r.salaries&&typeof r.salaries==='object'?r.salaries:{}};
}
function limitFor(state,employeeId,todayIso,pending=0){
  const r=rules(state),ym=String(todayIso).slice(0,7),day=Number(String(todayIso).slice(8,10));
  const [y,m]=ym.split('-').map(Number),days=new Date(Date.UTC(y,m,0)).getUTCDate();
  const salary=n(r.salaries[String(employeeId)]);
  const cap=salary>0?Math.min(r.maxAmount,Math.floor(salary*r.pct/100*day/days)):r.maxAmount;
  const given=(state?.advances||[]).filter(a=>a&&!a.cancelledAt&&a.type==='anticipo'&&String(a.employeeId)===String(employeeId)&&(isYm(a.startMonth)?a.startMonth:String(a.date||'').slice(0,7))===ym);
  const used=given.reduce((s,a)=>s+n(a.amount),0);
  return {cap,used,count:given.length,bySalary:salary>0,open:day>=r.dayFrom&&day<=r.dayTo,
    available:Math.max(0,Math.floor((cap-used-n(pending))/1000)*1000)};
}
// Anticipo que se crea al aprobar un pedido del portal.
function fromRequest(req,{id,amount,by,today,now}){
  return {id,employeeId:String(req.employee_id),type:'anticipo',amount:Math.round(n(amount??req.amount)),installments:1,
    startMonth:isYm(req.month)?req.month:String(today).slice(0,7),note:['Pedido desde el portal',req.note].filter(Boolean).join(': ').slice(0,160),
    date:today,by,createdAt:now,signedAt:req.created_at||now,signedVia:'portal',portalRequestId:String(req.id)};
}

/* Quién lo pidió: por el portal (pedido aprobado) o lo anotó la administración. */
const origin=a=>a&&a.portalRequestId?'portal':'admin';
/* Parte del sueldo líquido (de las reglas del portal) que se lleva el descuento del mes; null sin sueldo. */
function salaryShare(state,employeeId,amount){
  const sal=n(rules(state).salaries[String(employeeId)]);
  return sal>0?Math.round(n(amount)/sal*100):null;
}
/* Cuotas de un préstamo vistas desde un mes: pagada, la de este mes, pendiente; y los meses postergados. */
function loanTimeline(a,ym){
  const sch=schedule(a),out=[];
  if(!sch.length)return out;
  const last=sch[sch.length-1].month;
  let month=sch[0].month,guard=0;
  while(month<=last&&guard<120){
    const c=sch.find(x=>x.month===month);
    if(c)out.push({month,index:c.index,amount:c.amount,status:month<ym?'paid':month===ym?'now':'next'});
    else if(a.postponed&&a.postponed[month])out.push({month,index:null,amount:0,status:'post',note:a.postponed[month]});
    month=shift(month,1);guard++;
  }
  return out;
}
/* Todo lo del mes para la pantalla y el PDF: filas, descuento por persona, totales y préstamos con sus cuotas. */
function report(state,ym){
  const sm=summary(state,ym),ded=monthDeductions(state,ym);
  const rows=sm.rows.map(r=>({...r,origin:origin(r.adv),share:r.deduct?salaryShare(state,r.adv.employeeId,r.deduct):null}));
  const loans=rows.filter(r=>r.adv.type==='prestamo').map(r=>({name:r.name,adv:r.adv,signed:r.signed,balance:r.balance,deduct:r.deduct,postponed:r.postponed,timeline:loanTimeline(r.adv,ym)}));
  const anticipos=ded.reduce((t,d)=>t+d.anticipo,0),cuotas=ded.reduce((t,d)=>t+d.cuota,0);
  return {month:ym,rows,deductions:ded.map(d=>({...d,share:salaryShare(state,d.employeeId,d.total)})),loans,pending:sm.pending,
    totals:{anticipos,cuotas,total:anticipos+cuotas,people:ded.length,owed:sm.owed,loans:sm.loans,portal:rows.filter(r=>r.origin==='portal'&&r.adv.type==='anticipo').length}};
}

const api={schedule,deducts,inMonth,monthRows,monthDeductions,summary,portalData,shift,RULES,rules,limitFor,fromRequest,origin,salaryShare,loanTimeline,report};
if(typeof module==='object'&&module.exports)module.exports=api;
root.AdvancesCalc=api;
})(typeof window!=='undefined'?window:globalThis);
