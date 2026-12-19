/* Calendario de pagos: qué hay que pagar cada día del mes. Sin DOM, para
   probarlo con node (payments-calc.test.js).
   Junta tres fuentes sin copiar nada:
   - facturas aprobadas (state.invoices) por fecha de vencimiento o emisión;
   - mantenciones (state.maintenance): el próximo vencimiento con su costo, y
     las hechas en el mes como pagadas;
   - pagos anotados a mano (state.payments, solo administrador):
     {id, date, type:'sueldos'|'imposiciones'|'impuestos'|'otro', name,
      amount, repeat:'mensual'|null, paidMonths:['YYYY-MM']}.
   Si en el mes no hay sueldos, imposiciones o impuestos anotados, sugiere su
   fecha habitual sin monto (último día hábil, Previred el 13, F29 el 20). */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
function addDays(iso,n){const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+n);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const lastDay=month=>{const [y,m]=month.split('-').map(Number);return new Date(y,m,0).getDate()};
const weekday=iso=>(new Date(`${iso}T12:00:00`).getDay()+6)%7; // lunes = 0
function shiftMonth(month,n){const [y,m]=month.split('-').map(Number);const d=new Date(y,m-1+n,1);return `${d.getFullYear()}-${pad(d.getMonth()+1)}`}
const holidaySet=list=>new Set((list||[]).map(h=>typeof h==='string'?h:h?.date).filter(Boolean));
const isBusiness=(iso,set)=>weekday(iso)<5&&!set.has(iso);

const KINDS={
  fac:{label:'Factura',color:'#5b8def'},
  sue:{label:'Sueldos',color:'#2fb872'},
  imp:{label:'Imposiciones',color:'#9b7bea'},
  tri:{label:'Impuestos',color:'#e8875a'},
  man:{label:'Mantención',color:'#f5b95a'},
  seg:{label:'Seguro',color:'#5ec5d6'},
  otr:{label:'Otro',color:'#8a94a6'}
};
const TYPE_KIND={sueldos:'sue',imposiciones:'imp',impuestos:'tri',otro:'otr'};
const TYPES=[['sueldos','Sueldos'],['imposiciones','Imposiciones (Previred)'],['impuestos','Impuestos (F29)'],['otro','Otro']];

function lastBusinessDay(month,set){
  let d=`${month}-${pad(lastDay(month))}`;
  while(!isBusiness(d,set))d=addDays(d,-1);
  return d;
}
function nextBusinessDay(iso,set){let d=iso;while(!isBusiness(d,set))d=addDays(d,1);return d}

// Fecha de un pago a mano dentro del mes (los mensuales repiten el día).
function occurrence(p,month){
  if(!isIso(p?.date))return '';
  if(p.repeat==='mensual'){
    if(month<p.date.slice(0,7))return '';
    if(p.until&&month>p.until)return '';
    return `${month}-${pad(Math.min(Number(p.date.slice(8)),lastDay(month)))}`;
  }
  return p.date.slice(0,7)===month?p.date:'';
}
const invoiceDate=inv=>isIso(inv?.fechaVencimiento)?inv.fechaVencimiento:isIso(inv?.fechaEmision)?inv.fechaEmision:'';
const invoiceApproved=inv=>(inv?.aprobacion||'aprobada')==='aprobada';
function maintenanceDue(item){
  if(isIso(item?.nextDue))return item.nextDue;
  if(isIso(item?.lastDone)&&num(item.frequencyMonths)>0){
    const [y,m,d]=item.lastDone.split('-').map(Number);const t=new Date(y,m-1+num(item.frequencyMonths),1);
    const ym=`${t.getFullYear()}-${pad(t.getMonth()+1)}`;
    return `${ym}-${pad(Math.min(d,lastDay(ym)))}`;
  }
  return '';
}
const maintenanceKind=item=>/segur/i.test(`${item?.name||''} ${item?.category||''}`)?'seg':'man';

function events(state,month,today){
  const out=[];
  const status=(date,paid)=>paid?'pagada':date<today?'vencida':'';
  (state?.invoices||[]).forEach(inv=>{
    const date=invoiceDate(inv);
    if(!date||date.slice(0,7)!==month||!invoiceApproved(inv))return;
    const paid=inv.estado==='pagada';
    out.push({id:`inv:${inv.id}`,ref:inv.id,source:'invoice',kind:'fac',date,name:inv.proveedor||'Factura',detail:inv.numeroFactura?`N° ${inv.numeroFactura}`:'',amount:num(inv.montoTotal),status:status(date,paid)});
  });
  (state?.maintenance||[]).forEach(item=>{
    const kind=maintenanceKind(item);
    (Array.isArray(item.history)?item.history:[]).forEach((h,i)=>{
      if(!isIso(h?.date)||h.date.slice(0,7)!==month)return;
      out.push({id:`mt:${item.id}:${i}`,ref:item.id,source:'maintenance',kind,date:h.date,name:item.name||'Mantención',detail:item.provider||KINDS[kind].label,amount:num(h.cost)||num(item.cost),status:'pagada'});
    });
    const due=maintenanceDue(item);
    if(!due||due.slice(0,7)!==month)return;
    out.push({id:`mt:${item.id}`,ref:item.id,source:'maintenance',kind,date:due,name:item.name||'Mantención',detail:item.provider||KINDS[kind].label,amount:num(item.cost)||null,status:status(due,false)});
  });
  const manualKinds=new Set();
  (state?.payments||[]).forEach(p=>{
    const date=occurrence(p,month);if(!date)return;
    const kind=TYPE_KIND[p.type]||'otr';manualKinds.add(kind);
    const paid=(p.paidMonths||[]).includes(month);
    out.push({id:`pay:${p.id}:${month}`,ref:p.id,source:'manual',kind,date,name:p.name||KINDS[kind].label,detail:p.repeat==='mensual'?'Todos los meses':KINDS[kind].label,amount:num(p.amount),status:status(date,paid),repeat:p.repeat||null});
  });
  const set=holidaySet(state?.holidays);
  const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  [['sue','sueldos',lastBusinessDay(month,set),`Sueldos ${MONTHS[Number(month.slice(5))-1]}`,'Último día hábil'],
   ['imp','imposiciones',nextBusinessDay(`${month}-13`,set),'Previred','Imposiciones del mes anterior · hasta el 13'],
   ['tri','impuestos',nextBusinessDay(`${month}-20`,set),'F29 IVA','Declaración mensual · hasta el 20']
  ].forEach(([kind,type,date,name,detail])=>{
    if(!manualKinds.has(kind))out.push({id:`sug:${kind}:${month}`,source:'suggest',kind,type,date,name,detail,amount:null,status:''});
  });
  return out.sort((a,b)=>a.date.localeCompare(b.date)||(a.source==='suggest')-(b.source==='suggest')||num(b.amount)-num(a.amount));
}

// Semanas de lunes a domingo que tocan el mes.
function weeks(month){
  const first=`${month}-01`,last=`${month}-${pad(lastDay(month))}`;
  const list=[];
  for(let start=addDays(first,-weekday(first));start<=last;start=addDays(start,7))list.push({from:start,to:addDays(start,6)});
  return list;
}

function summary(state,month,today){
  const list=events(state,month,today);
  const real=list.filter(x=>x.amount!==null);
  const sum=l=>l.reduce((t,x)=>t+num(x.amount),0);
  const unpaid=real.filter(x=>x.status!=='pagada');
  const overdue=real.filter(x=>x.status==='vencida');
  const ws=weeks(month).map(w=>{const inWeek=real.filter(x=>x.date>=w.from&&x.date<=w.to);return {...w,amount:sum(inWeek),open:sum(inWeek.filter(x=>x.status!=='pagada')),count:inWeek.length,now:today>=w.from&&today<=w.to}});
  const nowWeek=ws.find(w=>w.now);
  const thisWeek=nowWeek?unpaid.filter(x=>x.date>=today&&x.date<=nowWeek.to):[];
  const ahead=unpaid.filter(x=>x.status!=='vencida');
  return {month,today,events:list,
    total:sum(real),count:real.length,paidCount:real.filter(x=>x.status==='pagada').length,paid:sum(real.filter(x=>x.status==='pagada')),
    overdue:sum(overdue),overdueList:overdue,
    week:sum(thisWeek),weekList:thisWeek,
    remaining:sum(ahead),remainingCount:ahead.length,
    suggestions:list.filter(x=>x.source==='suggest'),
    weeks:ws,next:ahead.slice(0,6)};
}

const api={KINDS,TYPES,TYPE_KIND,addDays,lastDay,weekday,shiftMonth,lastBusinessDay,nextBusinessDay,occurrence,maintenanceDue,events,weeks,summary};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.PaymentsCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
