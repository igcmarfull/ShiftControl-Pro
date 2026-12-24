(function(root){
'use strict';

/* Cuadre de cigarros: lo que se entrega a la vitrina (cartones) contra lo que vende el POS.
   Entre dos conteos de la vitrina: había (primer conteo) + entregado − vendido por el POS = debería haber,
   y se compara con lo contado en el segundo. Sin migración: entregas y conteos viven en el estado
   (state.cigDeliveries, state.cigCounts); las ventas son las filas de sales_history del inventario Cigarrillos.
   El POS entrega ventas por día: cada conteo dice hasta qué día de ventas ya están descontadas en lo contado
   (salesThrough): al cierre, ese mismo día; antes de abrir, el día anterior. */

const pad=n=>String(n).padStart(2,'0');
const isoOf=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const addDays=(iso,n)=>{const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+n);return isoOf(d)};
const num=v=>Number(v)||0;
const stampOf=r=>`${r.date}T${r.time||'00:00'}`;
// Hasta qué día de ventas del POS ya está reflejado en lo contado.
const salesThrough=c=>c.salesThrough||(c.moment==='open'?addDays(c.date,-1):c.date);
const factorOf=p=>{const f=Math.round(num(p?.factor));return f>1?f:10};

function sortedCounts(st){return (Array.isArray(st?.cigCounts)?st.cigCounts:[]).filter(c=>c&&c.date).slice().sort((a,b)=>stampOf(a).localeCompare(stampOf(b)))}
function deliveries(st){return (Array.isArray(st?.cigDeliveries)?st.cigDeliveries:[]).filter(d=>d&&d.date)}
const delQty=it=>Math.max(0,Math.round(num(it.qty)||(num(it.cartons)*num(it.factor||10)+num(it.packs))));

// Precio de venta por cajetilla según lo que cobró el POS (monto / unidades).
function prices(sales){
  const acc=new Map();
  (sales||[]).forEach(r=>{const q=num(r.qty),a=num(r.amount);if(q>0&&a>0){const e=acc.get(String(r.pos_code))||{q:0,a:0};e.q+=q;e.a+=a;acc.set(String(r.pos_code),e)}});
  return new Map([...acc].map(([k,e])=>[k,Math.round(e.a/e.q)]));
}

/* Un cuadre entre el conteo start y el conteo end (o abierto, si end es null). */
function windowOf(st,start,end,{products=[],sales=[],price=prices(sales)}={}){
  const from=stampOf(start),to=end?stampOf(end):null;
  const sFrom=salesThrough(start),sTo=end?salesThrough(end):null;
  const dels=deliveries(st).filter(d=>stampOf(d)>from&&(!to||stampOf(d)<=to)).sort((a,b)=>stampOf(a).localeCompare(stampOf(b)));
  const rowsSales=(sales||[]).filter(r=>r.sold_on>sFrom&&(!sTo||r.sold_on<=sTo));
  const lastSale=rowsSales.reduce((m,r)=>r.sold_on>m?r.sold_on:m,'');
  const byCode=new Map(products.map(p=>[String(p.code),p]));
  const codes=new Set([...Object.keys(start.counts||{}),...(end?Object.keys(end.counts||{}):[])]);
  dels.forEach(d=>(d.items||[]).forEach(it=>codes.add(String(it.code))));
  rowsSales.forEach(r=>{if(byCode.has(String(r.pos_code)))codes.add(String(r.pos_code))});
  const sold=new Map();rowsSales.forEach(r=>sold.set(String(r.pos_code),(sold.get(String(r.pos_code))||0)+num(r.qty)));
  const given=new Map(),cartons=new Map();
  dels.forEach(d=>(d.items||[]).forEach(it=>{const k=String(it.code);given.set(k,(given.get(k)||0)+delQty(it));cartons.set(k,(cartons.get(k)||0)+num(it.cartons))}));
  const rows=[...codes].map(code=>{
    const p=byCode.get(code);
    const had=num(start.counts?.[code]),delivered=given.get(code)||0,s=sold.get(code)||0;
    const expected=had+delivered-s;
    const counted=end?num(end.counts?.[code]):null;
    const diff=end?counted-expected:null;
    const pr=price.get(code)||0;
    return {code,name:p?.name||`Código ${code}`,factor:factorOf(p),price:pr,had,delivered,cartons:cartons.get(code)||0,sold:s,expected,counted,diff,money:end?diff*pr:null};
  }).filter(r=>r.had||r.delivered||r.sold||r.counted).sort((a,b)=>(end?Math.abs(b.money)-Math.abs(a.money):0)||b.sold-a.sold||a.name.localeCompare(b.name,'es'));
  const sum=k=>rows.reduce((s,r)=>s+num(r[k]),0);
  // Días sin ventas de cigarros guardadas: falta subir el informe del POS.
  const missing=[];
  const last=end?sTo:null;
  if(last){const anyDay=new Set((sales||[]).map(r=>r.sold_on));for(let d=addDays(sFrom,1);d<=last;d=addDays(d,1))if(!anyDay.has(d))missing.push(d)}
  const short=rows.filter(r=>end&&r.diff<0),over=rows.filter(r=>end&&r.diff>0);
  return {start,end,from,to,salesFrom:addDays(sFrom,1),salesTo:sTo||lastSale||null,lastSale,deliveries:dels,rows,missing,
    totals:{had:sum('had'),delivered:sum('delivered'),cartons:sum('cartons'),sold:sum('sold'),expected:sum('expected'),counted:end?sum('counted'):null,
      diff:end?sum('diff'):null,money:end?sum('money'):null,short:short.reduce((s,r)=>s-r.diff,0),shortMoney:short.reduce((s,r)=>s-r.money,0),over:over.reduce((s,r)=>s+r.diff,0),overMoney:over.reduce((s,r)=>s+r.money,0)}};
}

/* Todos los cuadres: los cerrados (entre conteos seguidos) y el abierto (desde el último conteo). */
function compute(st,{products=[],sales=[]}={}){
  const counts=sortedCounts(st);
  const price=prices(sales);
  const closed=[];
  for(let i=1;i<counts.length;i++)closed.push(windowOf(st,counts[i-1],counts[i],{products,sales,price}));
  const open=counts.length?windowOf(st,counts[counts.length-1],null,{products,sales,price}):null;
  const pending=counts.length?[]:deliveries(st);
  return {counts,closed:closed.reverse(),open,pending,price};
}
// Debería haber ahora en la vitrina, por código (para mostrar al entregar).
function expectedNow(result){
  const m=new Map();
  (result?.open?.rows||[]).forEach(r=>m.set(r.code,r.expected));
  return m;
}

const api={addDays,stampOf,salesThrough,factorOf,delQty,prices,windowOf,compute,expectedNow};
root.CigarCalc=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
