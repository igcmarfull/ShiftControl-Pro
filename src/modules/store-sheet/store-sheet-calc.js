/* Planilla de tienda: cálculos sin DOM ni red, para probarlos con node (store-sheet-calc.test.js).
   Los usan el portal (worker-portal-tienda.js) y la vista de administración (store-sheet.js).
   Cigarros y vapers: había (saldo de la planilla anterior o del último conteo) + repuso (entregas a la vitrina
   desde entonces) − saldo que anota la cajera = vendió.
   Caja como en isla: rendible del papel contra depósitos Brinks + sobre + compras pagadas con plata de la caja.
   Diferencia = Brinks + sobre + compras − rendible (negativa = faltante). El consumo interno solo se anota.
   El servidor vuelve a calcular los totales al guardar. */
(function(root){
'use strict';

const I=typeof module!=='undefined'&&module.exports?require('../island-cash/island-cash-calc.js'):root.IslandCashCalc;
const {DENOMS,digits,addDays,envelopeTotal,diffText,tone,pickShift}=I;
const num=v=>Number(v)||0;
const pad=n=>String(n).padStart(2,'0');
const stampOfDate=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const stampOf=x=>`${x.date}T${x.time||'00:00'}`;

// Cajetillas de una línea de entrega (como en el cuadre de cigarros).
const delQty=it=>Math.max(0,Math.round(num(it?.qty)||(num(it?.cartons)*num(it?.factor||10)+num(it?.packs))));
function delivered(deliveries){
  const out={};
  (deliveries||[]).forEach(d=>(d?.items||[]).forEach(it=>{const k=String(it.code);out[k]=(out[k]||0)+delQty(it)}));
  return out;
}

/* Productos de la planilla con lo que había y lo repuesto.
   info: {products:[{code,name,vaper,order}], prev:{counts}, deliveries:[...]}; counts: lo que anota la cajera.
   Van los del orden de la planilla de papel, los vapers y los que tenían saldo o se repusieron; si no hay orden, todos. */
function lines(info,counts){
  const had=info?.prev?.counts||{},added=delivered(info?.deliveries);
  const prods=info?.products||[];
  const hasOrder=prods.some(p=>p.order!=null);
  return prods.filter(p=>!hasOrder||p.order!=null||p.vaper||num(had[p.code])>0||num(added[p.code])>0).map(p=>{
    const code=String(p.code),h=num(had[code]),a=num(added[code]);
    const raw=counts?.[code];
    const saldo=raw===''||raw==null?null:digits(raw);
    return {code,name:p.name,vaper:!!p.vaper,had:h,added:a,saldo,sold:saldo==null?null:h+a-saldo};
  });
}
// Resumen de la vitrina: cuántas faltan por anotar y cuántas vendió.
function shelf(ls){
  const cig=ls.filter(l=>!l.vaper),vap=ls.filter(l=>l.vaper);
  const sum=(xs,k)=>xs.reduce((t,l)=>t+num(l[k]),0);
  return {cig:cig.length,vap:vap.length,done:ls.filter(l=>l.saldo!=null).length,total:ls.length,
    cigSold:sum(cig.filter(l=>l.saldo!=null),'sold'),vapSold:sum(vap.filter(l=>l.saldo!=null),'sold'),
    added:sum(cig,'added'),odd:ls.filter(l=>l.sold!=null&&l.sold<0)};
}

function totals(d){
  const rendible=digits(d?.rendible);
  const brinks=(d?.brinks||[]).reduce((t,b)=>t+digits(b?.amount),0);
  const envelope=envelopeTotal(d?.env||d?.envelope);
  const purchases=(d?.compras||[]).reduce((t,c)=>t+digits(c?.amount),0);
  const consumption=(d?.consumos||[]).reduce((t,c)=>t+digits(c?.amount),0);
  const rendered=brinks+envelope+purchases;
  return {rendible,brinks,envelope,purchases,consumption,rendered,diff:rendered-rendible};
}

/* Administración. rows: filas de tienda_planillas; deliveries: state.cigDeliveries.
   Cigarros vendidos de cada planilla según la anterior (de la empresa) y lo repuesto entre medio.
   La primera planilla cargada no tiene con qué compararse (sold: null). */
function withSales(rows,deliveries){
  const sorted=(rows||[]).slice().sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)));
  const dels=(deliveries||[]).filter(d=>d&&d.date&&Array.isArray(d.items));
  const out=new Map();
  sorted.forEach((r,i)=>{
    const prev=sorted[i-1];
    if(!prev){out.set(r.id,{sold:null,added:null,prev:null,lines:[]});return}
    const from=stampOfDate(new Date(prev.created_at)),to=stampOfDate(new Date(r.created_at));
    const add=delivered(dels.filter(d=>stampOf(d)>from&&stampOf(d)<=to));
    const codes=new Set([...Object.keys(prev.counts||{}),...Object.keys(r.counts||{}),...Object.keys(add)]);
    const ls=[...codes].map(code=>{const h=num(prev.counts?.[code]),a=num(add[code]),s=r.counts&&code in r.counts?num(r.counts[code]):null;return {code,had:h,added:a,saldo:s,sold:s==null?null:h+a-s}});
    out.set(r.id,{sold:ls.reduce((t,l)=>t+(l.sold||0),0),added:ls.reduce((t,l)=>t+l.added,0),prev,lines:ls});
  });
  return out;
}

// Planillas de un día y quién falta. planned: [{employeeId, code}] de tienda con turno ese día.
function day(rows,planned,date){
  const list=(rows||[]).filter(r=>String(r.shift_date).slice(0,10)===date)
    .sort((a,b)=>String(a.shift_code).localeCompare(String(b.shift_code))||String(a.created_at).localeCompare(String(b.created_at)));
  const sent=new Set(list.map(r=>`${r.employee_id}|${String(r.shift_code).toUpperCase()}`));
  const missing=(planned||[]).filter(p=>!sent.has(`${p.employeeId}|${String(p.code).toUpperCase()}`));
  const sum=k=>list.reduce((t,r)=>t+num(r[k]),0);
  const purchases=[];list.forEach(r=>(r.data?.compras||[]).forEach((c,i)=>purchases.push({...c,index:i,row:r})));
  return {list,missing,expected:list.length+missing.length,diff:sum('difference'),brinks:sum('brinks_total'),
    purchasesTotal:sum('purchases_total'),consumption:sum('consumption_total'),purchases};
}
// Consumo interno del mes (YYYY-MM) por trabajadora, para descontarlo en la liquidación.
function consumption(rows,month){
  const map=new Map();
  (rows||[]).filter(r=>String(r.shift_date).slice(0,7)===month).forEach(r=>(r.data?.consumos||[]).forEach(c=>{
    const k=String(c.employee_id);const p=map.get(k)||{employeeId:k,name:c.name||'',amount:0,count:0};
    p.amount+=num(c.amount);p.count++;map.set(k,p);
  }));
  return [...map.values()].sort((a,b)=>b.amount-a.amount||a.name.localeCompare(b.name,'es'));
}
// Conteo para el cuadre de cigarros (state.cigCounts) con el saldo de la planilla: al cierre de su turno.
function toCount(row,id){
  const d=new Date(row.created_at);
  const counts={};Object.entries(row.counts||{}).forEach(([k,v])=>{if(num(v)>0)counts[k]=Math.round(num(v))});
  return {id,date:stampOfDate(d).slice(0,10),time:stampOfDate(d).slice(11),moment:'close',counts,source:'planilla-tienda',sourceKey:`tienda:${row.id}`};
}

const api={DENOMS,digits,addDays,envelopeTotal,diffText,tone,pickShift,delQty,delivered,lines,shelf,totals,withSales,day,consumption,toCount,stampOfDate};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.StoreSheetCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
