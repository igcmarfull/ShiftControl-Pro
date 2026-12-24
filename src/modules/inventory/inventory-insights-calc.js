/* Números de tienda (Inventarios): margen, venta perdida, vencimientos que no
   alcanzan a venderse, plata parada, mermas en plata y conteo rápido por turno.
   Sin DOM ni red, para probarlo con node (inventory-insights-calc.test.js).

   Datos que recibe (los lee inventory-insights.js):
   - products: los de inv_list_products (stock, stock_detail con lotes y
     vencimientos, min_stock, category, created_at) con inventory y inventoryName.
   - rows: sales_history [{sold_on, pos_code, qty, amount}]; amount es neto.
   - moves: inv_movements sin las ventas [{product_id, kind, qty, reason,
     created_at, reverses_id, id}].
   - applied: inv_sales_lines [{product_id, sold_on, qty_applied}]: las ventas
     que ya descontaron stock, por día de venta.
   - costs: state.productCosts {productId: "costo|fecha|costo anterior|fecha anterior"},
     costo por unidad de control, sin IVA (con el impuesto adicional, que sí es costo).
   - counts: inv_quick_counts [{id, counted_at, slot, counted_by_name, lines:[{product_id, qty}]}].
   Fechas como 'YYYY-MM-DD' locales; created_at y counted_at como ISO. */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const sum=list=>list.reduce((t,x)=>t+num(x),0);
function addDays(iso,n){const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+n);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const between=(a,b)=>Math.round((new Date(`${b}T12:00:00`)-new Date(`${a}T12:00:00`))/86400000);
function localIso(value){const d=value instanceof Date?value:new Date(value);if(Number.isNaN(d.getTime()))return '';return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const monthOf=iso=>String(iso||'').slice(0,7);
function monthAdd(ym,n){const [y,m]=ym.split('-').map(Number);const d=new Date(y,m-1+n,1);return `${d.getFullYear()}-${pad(d.getMonth()+1)}`}
function monthEnd(ym){const [y,m]=ym.split('-').map(Number);return `${ym}-${pad(new Date(y,m,0).getDate())}`}

/* ------------------------------------------------------------ costos */
function decodeCost(text){
  if(!text||typeof text!=='string')return null;
  const [c,d,p,pd]=text.split('|');
  const cost=Number(c);
  if(!Number.isFinite(cost)||cost<0)return null;
  const prev=p===''||p===undefined?null:Number(p);
  return {cost,date:d||'',prev:Number.isFinite(prev)?prev:null,prevDate:pd||''};
}
function encodeCost(e){
  const r=x=>Math.round(num(x)*100)/100;
  return [r(e.cost),e.date||'',e.prev==null?'':r(e.prev),e.prevDate||''].join('|');
}
/* Nuevo costo con su fecha. Un costo más antiguo que el vigente no lo reemplaza. */
function setCost(text,cost,date){
  const old=decodeCost(text);
  const value=Math.round(num(cost)*100)/100;
  if(!(value>0))return text||'';
  if(!old)return encodeCost({cost:value,date});
  if(date&&old.date&&date<old.date)return text;
  if(Math.abs(old.cost-value)<0.005)return encodeCost({...old,date:date||old.date});
  return encodeCost({cost:value,date,prev:old.cost,prevDate:old.date});
}
const costEntry=(costs,id)=>decodeCost(costs?.[id]);
// El costo que regía ese día: antes del cambio, el anterior.
function costAt(entry,iso){
  if(!entry)return null;
  if(entry.prev!=null&&entry.prevDate!==undefined&&entry.date&&iso&&iso<entry.date)return entry.prev;
  return entry.cost;
}

/* ------------------------------------------------------------ ventas */
function salesIndex(rows){
  const byCode={},days=new Set();
  (rows||[]).forEach(r=>{
    if(!r||!r.sold_on)return;
    const code=String(r.pos_code||'');const d=String(r.sold_on).slice(0,10);
    days.add(d);
    const m=byCode[code]||(byCode[code]={});
    const x=m[d]||(m[d]={qty:0,amount:0});
    x.qty+=num(r.qty);x.amount+=num(r.amount);
  });
  return {byCode,days};
}
function totalIn(idx,code,from,to){
  const m=idx.byCode[String(code)]||{};let qty=0,amount=0;
  Object.keys(m).forEach(d=>{if(d>=from&&d<=to){qty+=m[d].qty;amount+=m[d].amount}});
  return {qty,amount};
}
const daysIn=(idx,from,to)=>[...idx.days].filter(d=>d>=from&&d<=to).length;

/* 1. ¿Qué me deja plata? ------------------------------------------------ */
function margin({products,rows,costs,today,days=60}){
  const idx=salesIndex(rows);
  const from=addDays(today,-days),to=addDays(today,-1);
  const items=[];
  (products||[]).forEach(p=>{
    const t=totalIn(idx,p.code,from,to);
    if(!(t.qty>0))return;
    const entry=costEntry(costs,p.id);
    const price=t.amount/t.qty;
    let costTotal=null;
    if(entry){
      costTotal=0;
      const m=idx.byCode[String(p.code)]||{};
      Object.keys(m).forEach(d=>{if(d>=from&&d<=to)costTotal+=m[d].qty*costAt(entry,d)});
    }
    const profit=costTotal==null?null:t.amount-costTotal;
    items.push({id:p.id,code:p.code,name:p.name,category:p.category||'',inventory:p.inventory,inventoryName:p.inventoryName,
      qty:t.qty,amount:t.amount,price,cost:entry?entry.cost:null,costTotal,profit,
      margin:profit==null||!t.amount?null:profit/t.amount});
  });
  const withCost=items.filter(i=>i.profit!=null);
  const sales=sum(withCost.map(i=>i.amount)),costSum=sum(withCost.map(i=>i.costTotal)),profit=sales-costSum;
  // Subió el costo y el precio no: compara el precio de antes y después del cambio.
  const alerts=[];
  (products||[]).forEach(p=>{
    const e=costEntry(costs,p.id);
    if(!e||e.prev==null||!e.date||!(e.cost>e.prev*1.02))return;
    if(between(e.date,today)>120)return;
    const before=totalIn(idx,p.code,addDays(e.date,-45),addDays(e.date,-1));
    const after=totalIn(idx,p.code,e.date,to);
    const pb=before.qty?before.amount/before.qty:null,pa=after.qty?after.amount/after.qty:pb;
    if(pb==null||pa==null)return;
    const costUp=e.cost/e.prev-1,priceUp=pa/pb-1;
    if(priceUp>=costUp-0.01)return;
    alerts.push({id:p.id,name:p.name,prev:e.prev,cost:e.cost,date:e.date,costUp,priceUp,priceBefore:pb,priceNow:pa,
      marginBefore:(pb-e.prev)/pb,marginNow:(pa-e.cost)/pa});
  });
  alerts.sort((a,b)=>(a.marginNow-a.marginBefore)-(b.marginNow-b.marginBefore));
  return {from,to,days,items,withCost:withCost.length,sold:items.length,sales,cost:costSum,profit,
    margin:sales?profit/sales:null,alerts,
    byProfit:withCost.slice().sort((a,b)=>b.profit-a.profit),
    byQty:items.slice().sort((a,b)=>b.qty-a.qty),
    worst:withCost.filter(i=>i.qty>=3).sort((a,b)=>a.margin-b.margin)};
}

/* 2. Lo que dejaste de vender --------------------------------------------
   Stock al cerrar el día D = stock de hoy − movimientos posteriores a D (sin
   ventas) + ventas descontadas con fecha posterior a D. Un día cuenta como
   agotado si empezó en 0 y ese día no se vendió nada. */
function stockTimeline({product,moves,applied,from,to}){
  const after={},sold={};
  (moves||[]).forEach(m=>{if(m.product_id!==product.id||m.kind==='sale')return;const d=localIso(m.created_at);after[d]=(after[d]||0)+num(m.qty)});
  (applied||[]).forEach(s=>{if(s.product_id!==product.id)return;const d=String(s.sold_on).slice(0,10);sold[d]=(sold[d]||0)+num(s.qty_applied)});
  // Recorre hacia atrás desde hoy.
  const end={};let stock=num(product.stock);
  const dates=[];for(let d=to;d>=addDays(from,-1);d=addDays(d,-1))dates.push(d);
  // Movimientos y ventas posteriores a «to».
  Object.keys(after).forEach(d=>{if(d>to)stock-=after[d]});
  Object.keys(sold).forEach(d=>{if(d>to)stock+=sold[d]});
  dates.forEach(d=>{end[d]=stock;stock-=after[d]||0;stock+=sold[d]||0});
  return end;
}
function lost({products,rows,moves,applied,today,month}){
  const idx=salesIndex(rows);
  const from=`${month}-01`;
  const to=monthEnd(month)<today?monthEnd(month):addDays(today,-1);
  const rateFrom=addDays(from,-28);
  const items=[];let unknown=0;
  if(to<from)return {from,to,items,total:0,outDays:0,products:0,unknown:0};
  (products||[]).forEach(p=>{
    const end=stockTimeline({product:p,moves,applied,from:rateFrom,to});
    // Antes del saldo inicial el producto no se controlaba: esos días no cuentan.
    const opened=(moves||[]).filter(m=>m.product_id===p.id&&m.kind==='opening').map(m=>localIso(m.created_at)).sort()[0]||'';
    const daySales=d=>(idx.byCode[String(p.code)]||{})[d]?.qty||0;
    const dayAmt=d=>(idx.byCode[String(p.code)]||{})[d]?.amount||0;
    let stockDays=0,qty=0,amount=0;
    for(let d=rateFrom;d<=to;d=addDays(d,1)){
      if(!idx.days.has(d)||(opened&&d<=opened))continue;
      if((end[addDays(d,-1)]??0)>0){stockDays++;qty+=daySales(d);amount+=dayAmt(d)}
    }
    if(stockDays<5||!(qty>0))return;
    const rate=qty/stockDays,price=amount/qty;
    const strip=[];let out=0;
    for(let d=from;d<=monthEnd(month);d=addDays(d,1)){
      if(d>to){strip.push('');continue}
      if(!idx.days.has(d)||(opened&&d<=opened)){strip.push('u');unknown++;continue}
      const isOut=(end[addDays(d,-1)]??0)<=0&&daySales(d)===0;
      if(isOut)out++;
      strip.push(isOut?'z':'s');
    }
    if(!out)return;
    const minLow=num(p.min_stock)<rate*3;
    items.push({id:p.id,name:p.name,code:p.code,inventoryName:p.inventoryName,outDays:out,rate,price,lostQty:out*rate,lost:out*rate*price,strip,
      min:num(p.min_stock),stock:num(p.stock),suggestMin:minLow?Math.ceil(rate*5):null});
  });
  items.sort((a,b)=>b.lost-a.lost);
  return {from,to,items,total:sum(items.map(i=>i.lost)),outDays:sum(items.map(i=>i.outDays)),products:items.length,unknown};
}

/* 3. Vencimientos que no alcanzas a vender --------------------------------
   Se vende primero lo que vence primero. Venta por día: últimos 28 días con
   ventas importadas. */
function expiry({products,rows,costs,today,horizon=45}){
  const idx=salesIndex(rows);
  const from=addDays(today,-28),to=addDays(today,-1);
  const salesDays=daysIn(idx,from,to);
  const lots=[];
  (products||[]).forEach(p=>{
    const byLot={};
    (p.stock_detail||[]).forEach(s=>{
      if(!s||!s.expires_on||!(num(s.qty)>0))return;
      const key=`${s.lot_code||''}|${String(s.expires_on).slice(0,10)}`;
      const x=byLot[key]||(byLot[key]={lot:s.lot_code||'',expires:String(s.expires_on).slice(0,10),qty:0});
      x.qty+=num(s.qty);
    });
    const list=Object.values(byLot).sort((a,b)=>a.expires.localeCompare(b.expires));
    if(!list.length)return;
    const t=totalIn(idx,p.code,from,to);
    const rate=salesDays?t.qty/salesDays:0;
    const price=t.qty?t.amount/t.qty:null;
    const entry=costEntry(costs,p.id);
    let earlier=0;
    list.forEach(l=>{
      const daysLeft=between(today,l.expires);
      const capacity=daysLeft<=0?0:rate*daysLeft;
      const sellable=Math.max(0,Math.min(l.qty,Math.floor(capacity-earlier+1e-9)));
      earlier+=l.qty;
      if(daysLeft>horizon)return;
      const left=l.qty-sellable;
      const unit=entry?entry.cost:null;
      let action='ok';
      if(left>0)action=daysLeft<=0?'expired':daysLeft>=10?'offer':daysLeft>=3?'price':'pull';
      lots.push({id:p.id,name:p.name,code:p.code,inventoryName:p.inventoryName,lot:l.lot,expires:l.expires,daysLeft,qty:l.qty,
        rate,sellable,left,unitCost:unit,price,value:unit==null?null:left*unit,valuePrice:price==null?null:left*price,action});
    });
  });
  lots.sort((a,b)=>(b.left>0)-(a.left>0)||a.expires.localeCompare(b.expires));
  const risk=lots.filter(l=>l.left>0);
  return {lots,risk:risk.length,units:sum(risk.map(l=>l.left)),value:sum(risk.map(l=>l.value)),
    noCost:risk.filter(l=>l.value==null).length,salesDays,horizon};
}

/* 4. Plata parada en bodega ------------------------------------------------ */
function idle({products,rows,costs,today,window=180}){
  const idx=salesIndex(rows);
  const from=addDays(today,-window);
  const items=[];
  let total=0,valued=0;
  const buckets={ok:0,mid:0,old:0};
  (products||[]).forEach(p=>{
    const stock=num(p.stock);if(!(stock>0))return;
    const entry=costEntry(costs,p.id);
    const value=entry?stock*entry.cost:null;
    if(value!=null){total+=value;valued++}
    const m=idx.byCode[String(p.code)]||{};
    const dates=Object.keys(m).filter(d=>d>=from&&d<today&&m[d].qty>0).sort();
    const last=dates.length?dates[dates.length-1]:null;
    const since=last?between(last,today):null;
    const created=p.created_at?localIso(p.created_at):'';
    if(!last&&created&&between(created,today)<30)return; // producto nuevo
    const bucket=since===null||since>90?'old':since>=30?'mid':'ok';
    if(value!=null)buckets[bucket]+=value;
    if(bucket==='ok')return;
    const sold=sum(dates.map(d=>m[d].qty));
    items.push({id:p.id,name:p.name,code:p.code,category:p.category||'Sin categoría',inventoryName:p.inventoryName,stock,
      unitCost:entry?entry.cost:null,value,last,since,bucket,sold,
      cover:sold>0?Math.round(stock/(sold/window)):null});
  });
  items.sort((a,b)=>(b.value??-1)-(a.value??-1)||(b.since??9999)-(a.since??9999));
  const byCat={};
  items.forEach(i=>{if(i.value!=null)byCat[i.category]=(byCat[i.category]||0)+i.value});
  const idleValue=buckets.mid+buckets.old;
  return {items,total,valued,buckets,idleValue,share:total?idleValue/total:null,
    old:items.filter(i=>i.bucket==='old'),byCategory:Object.entries(byCat).map(([name,value])=>({name,value})).sort((a,b)=>b.value-a.value),
    noCost:items.filter(i=>i.value==null).length,window};
}

/* 5. Mermas en plata ----------------------------------------------------- */
const WASTE=[['Vencimiento','Vencido'],['Daño','Roto o dañado'],['Manipulación','Manipulación'],['Otra causa justificada','Otra causa']];
function waste({moves,products,costs,rows,today,months=6}){
  const reversed=new Set((moves||[]).filter(m=>m.reverses_id).map(m=>m.reverses_id));
  const byId=new Map((products||[]).map(p=>[p.id,p]));
  const thisMonth=monthOf(today);
  const list=[];for(let i=months-1;i>=0;i--)list.push(monthAdd(thisMonth,-i));
  const grid={};list.forEach(m=>{grid[m]=WASTE.map(()=>0)});
  const top={};let noCost=0,units=0;
  (moves||[]).forEach(m=>{
    if(m.kind!=='waste'||reversed.has(m.id))return;
    const d=localIso(m.created_at),ym=monthOf(d);
    if(!grid[ym])return;
    const qty=-num(m.qty);if(!(qty>0))return;
    let reason=WASTE.findIndex(w=>w[0]===m.reason);
    if(reason<0)reason=3;
    const unit=costAt(costEntry(costs,m.product_id),d);
    if(unit==null){if(ym===thisMonth)noCost++;return}
    grid[ym][reason]+=qty*unit;
    if(ym===thisMonth){
      units+=qty;
      const p=byId.get(m.product_id);
      const t=top[m.product_id]||(top[m.product_id]={id:m.product_id,name:p?.name||'Producto',value:0,qty:0,reasons:WASTE.map(()=>0)});
      t.value+=qty*unit;t.qty+=qty;t.reasons[reason]+=qty*unit;
    }
  });
  const totals=list.map(m=>sum(grid[m]));
  const cur=totals[totals.length-1],prev=totals.length>1?totals[totals.length-2]:0;
  const curReasons=grid[thisMonth]||WASTE.map(()=>0);
  const mainIdx=curReasons.indexOf(Math.max(...curReasons));
  const idx=salesIndex(rows);
  let monthSales=0;Object.values(idx.byCode).forEach(m=>Object.keys(m).forEach(d=>{if(monthOf(d)===thisMonth)monthSales+=m[d].amount}));
  const tops=Object.values(top).sort((a,b)=>b.value-a.value).map(t=>({...t,reason:WASTE[t.reasons.indexOf(Math.max(...t.reasons))][1]}));
  return {months:list,reasons:WASTE.map(w=>w[1]),grid:list.map(m=>grid[m]),totals,current:cur,previous:prev,
    delta:cur-prev,deltaPct:prev?cur/prev-1:null,main:cur?{name:WASTE[mainIdx][1],value:curReasons[mainIdx],share:curReasons[mainIdx]/cur}:null,
    top:tops,units,noCost,monthSales,shareOfSales:monthSales?cur/monthSales:null};
}

/* 6. Conteo rápido por turno -----------------------------------------------
   Entre dos conteos del mismo producto: lo esperado = primer conteo + lo que
   entró o salió (sin ventas) − lo vendido en ese rato. Las ventas del POS vienen
   por día: se reparten por hora según el mapa de ventas por hora
   (state.salesHourly) o, si no hay, de 7 a 23. */
const SHIFT_NAME={M:'Mañana',T:'Tarde',N:'Noche'};
function slotOf(date){
  const d=date instanceof Date?date:new Date(date);
  const h=d.getHours(),iso=localIso(d);
  if(h>=23)return {date:addDays(iso,1),shift:'N'};
  if(h<7)return {date:iso,shift:'N'};
  return {date:iso,shift:h<15?'M':'T'};
}
function decodeHours(text){
  const list=String(text||'').split(',').map(Number);
  return list.length===24&&list.every(Number.isFinite)?list:null;
}
function profiles(hourly){
  const byDate={};let avg=Array(24).fill(0),n=0;
  Object.keys(hourly||{}).forEach(d=>{const h=decodeHours(hourly[d]);if(h&&sum(h)>0){byDate[d]=h;h.forEach((v,i)=>{avg[i]+=v});n++}});
  if(!n)avg=Array.from({length:24},(_,h)=>h>=7&&h<23?1:0.15);
  return {byDate,avg};
}
// Parte de las ventas del día `d` que cae entre a y b (Date).
function dayShare(d,a,b,prof){
  const w=prof.byDate[d]||prof.avg;const total=sum(w);if(!total)return 0;
  const start=new Date(`${d}T00:00:00`).getTime();
  let part=0;
  for(let h=0;h<24;h++){
    const hs=start+h*3600000,he=hs+3600000;
    const lo=Math.max(hs,a.getTime()),hi=Math.min(he,b.getTime());
    if(hi>lo)part+=w[h]*(hi-lo)/3600000;
  }
  return part/total;
}
function quickDiffs({counts,moves,rows,products,costs,hourly,today,maxGapHours=36}){
  const idx=salesIndex(rows);
  const prof=profiles(hourly);
  const byId=new Map((products||[]).map(p=>[p.id,p]));
  const per={};
  (counts||[]).slice().sort((a,b)=>String(a.counted_at).localeCompare(String(b.counted_at))).forEach(c=>{
    (c.lines||[]).forEach(l=>{(per[l.product_id]=per[l.product_id]||[]).push({at:new Date(c.counted_at),qty:num(l.qty),by:c.counted_by_name||'',count:c.id})});
  });
  const pairs=[];
  Object.keys(per).forEach(pid=>{
    const p=byId.get(pid);if(!p)return;
    const list=per[pid];
    for(let i=1;i<list.length;i++){
      const a=list[i-1],b=list[i];
      const hours=(b.at-a.at)/3600000;
      if(hours<=0.05||hours>maxGapHours)continue;
      let moved=0;
      (moves||[]).forEach(m=>{if(m.product_id!==pid||m.kind==='sale')return;const t=new Date(m.created_at);if(t>a.at&&t<=b.at)moved+=num(m.qty)});
      let sold=0,pending=false;
      for(let d=localIso(a.at);d<=localIso(b.at);d=addDays(d,1)){
        const share=dayShare(d,a.at,b.at,prof);if(!share)continue;
        if(!idx.days.has(d)){pending=true;continue}
        sold+=((idx.byCode[String(p.code)]||{})[d]?.qty||0)*share;
      }
      const expected=a.qty+moved-sold;
      const diff=b.qty-expected;
      const r=Math.round(diff);
      const mid=new Date((a.at.getTime()+b.at.getTime())/2);
      const slot=slotOf(mid);
      const entry=costEntry(costs,pid);
      pairs.push({id:pid,name:p.name,from:a.at.toISOString(),to:b.at.toISOString(),start:a.qty,end:b.qty,moved,sold,expected,diff,round:r,
        date:slot.date,shift:slot.shift,by:b.by,openedBy:a.by,pending,
        status:pending?'pending':r<0?'short':r>0?'over':'ok',value:pending||entry==null?null:r*costAt(entry,localIso(b.at))});
    }
  });
  pairs.sort((a,b)=>b.to.localeCompare(a.to));
  // Grilla: últimos 14 días × M, T, N.
  const days=[];for(let i=13;i>=0;i--)days.push(addDays(today,-i));
  const rank={short:4,over:3,ok:2,pending:1};
  const grid={};
  pairs.forEach(x=>{
    const k=`${x.date}|${x.shift}`;const g=grid[k]||(grid[k]={status:'',value:0,n:0});
    if((rank[x.status]||0)>(rank[g.status]||0))g.status=x.status;
    g.value+=x.value||0;g.n++;
  });
  const month=monthOf(today);
  const mine=pairs.filter(x=>monthOf(x.date)===month&&x.status!=='pending');
  const byShift={M:0,T:0,N:0};
  mine.filter(x=>x.status==='short').forEach(x=>{byShift[x.shift]++});
  const worst=Object.entries(byShift).sort((a,b)=>b[1]-a[1])[0];
  const monthCounts=new Set((counts||[]).filter(c=>monthOf(localIso(c.counted_at))===month).map(c=>c.id)).size;
  return {pairs,days,grid,month,monthValue:sum(mine.map(x=>x.value||0)),withDiff:mine.filter(x=>x.status==='short'||x.status==='over').length,
    shorts:mine.filter(x=>x.status==='short').length,worstShift:worst&&worst[1]?{shift:worst[0],name:SHIFT_NAME[worst[0]],n:worst[1]}:null,
    monthCounts,pending:pairs.filter(x=>x.status==='pending').length};
}
// Personas de la tienda planificadas en ese turno (A noche, B mañana, C tarde).
function shiftPeople(state,date,shift){
  const code={N:'A',M:'B',T:'C'}[shift];
  const emp=new Map((state?.employees||[]).map(e=>[e.id,e]));
  return (state?.plans||[]).filter(p=>p&&p.date===date&&String(p.code||'').toUpperCase().startsWith(code))
    .map(p=>emp.get(p.employeeId)).filter(e=>e&&/tienda/i.test(String(e.area||'')))
    .map(e=>String(e.name||'').trim().split(/\s+/)[0]).filter(Boolean);
}

/* Emparejar las líneas de una factura con los productos de Inventarios:
   por código de barras o código, si no por las palabras del nombre. */
const norm=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();
const STOP=new Set(['de','la','el','x','un','und','unid','cc','ml','gr','g','kg','lt','l','con','sin','y','pack','pf','pc']);
function words(t){return norm(t).split(' ').filter(w=>w.length>1&&!STOP.has(w))}
function matchLine(line,products,links){
  const code=String(line.code||'').trim();
  if(code&&links&&links[code]&&products.some(p=>p.id===links[code]))return {id:links[code],how:'link'};
  if(code){
    const hit=products.find(p=>String(p.barcode||'')===code||String(p.code||'')===code);
    if(hit)return {id:hit.id,how:'code'};
  }
  const lw=new Set(words(line.name));if(!lw.size)return null;
  let best=null,score=0;
  products.forEach(p=>{
    const pw=words(`${p.brand||''} ${p.name}`);if(!pw.length)return;
    const common=pw.filter(w=>lw.has(w)).length;
    const s=common/Math.max(pw.length,Math.min(lw.size,pw.length+2));
    if(s>score){score=s;best=p}
  });
  return best&&score>=0.5?{id:best.id,how:'name',score}:null;
}

/* Precio sugerido ---------------------------------------------------------
   Cuando subió el costo (factura en productCosts o precio nuevo en el catálogo
   del proveedor) y el precio de venta no lo acompañó, sugiere el precio que
   mantiene el margen que tenía antes del alza (o el margen fijo que se elija).
   - catalogs: state.supplierCatalogs; cada línea puede traer prev y since
     (precio anterior y desde cuándo rige el nuevo). Precio por caja: se divide
     por receive_factor. Si el catálogo tiene ivaCost (cigarros), el costo es el
     precio con IVA y la venta del POS ya viene con todo; si no, se saca el IVA.
   - done: state.priceDone {productId: 'firma'}: «ya lo cambié» para esa alza.
   El precio se muestra con IVA (×1,19) salvo los de catálogo con ivaCost, y se
   redondea hacia arriba: a $10 bajo $1.000 y terminado en 90 desde $1.000. */
function roundPrice(p){
  const v=Math.max(0,num(p));
  if(v<1000)return Math.ceil(v/10-1e-9)*10;
  return Math.ceil((v-90)/100-1e-9)*100+90;
}
function costRises({products,costs,catalogs,today,maxAge=120}){
  const out={};
  const add=(id,ev)=>{if(!ev.date||between(ev.date,today)>maxAge||between(ev.date,today)<0)return;if(!out[id]||ev.date>out[id].date)out[id]=ev};
  const byId=new Map((products||[]).map(p=>[String(p.id),p]));
  (products||[]).forEach(p=>{
    const e=costEntry(costs,p.id);
    if(e&&e.prev!=null&&e.prev>0&&e.cost>e.prev*1.02)add(p.id,{source:'factura',prev:e.prev,cost:e.cost,date:e.date,taxIn:false});
  });
  Object.values(catalogs||{}).forEach(cat=>{
    (cat?.items||[]).forEach(it=>{
      const p=it.productId&&byId.get(String(it.productId));
      if(!p||!(num(it.prev)>0)||!(num(it.price)>num(it.prev)*1.02))return;
      const f=Math.max(1,num(p.receive_factor)||1),tax=cat.ivaCost?1:1.19;
      add(p.id,{source:'catálogo',supplier:cat.name||'',prev:num(it.prev)/f/tax,cost:num(it.price)/f/tax,date:it.since||cat.updated||'',taxIn:!!cat.ivaCost});
    });
  });
  return out;
}
const riseSign=ev=>`${ev.source}|${Math.round(ev.cost*100)}|${ev.date}`;
function priceSuggestions({products,rows,costs,catalogs,done,today,target=null}){
  const idx=salesIndex(rows),to=addDays(today,-1);
  const rises=costRises({products,costs,catalogs,today});
  const items=[];
  (products||[]).forEach(p=>{
    const ev=rises[p.id];if(!ev)return;
    if(done&&done[p.id]===riseSign(ev))return;
    const taxIn=ev.taxIn||Object.values(catalogs||{}).some(c=>c?.ivaCost&&(c.items||[]).some(i=>String(i.productId)===String(p.id)));
    const before=totalIn(idx,p.code,addDays(ev.date,-45),addDays(ev.date,-1));
    const recentFrom=addDays(to,-6)>ev.date?addDays(to,-6):ev.date;
    let now=totalIn(idx,p.code,recentFrom,to);
    if(!now.qty)now=totalIn(idx,p.code,ev.date,to);
    const pb=before.qty?before.amount/before.qty:null;
    const pn=now.qty?now.amount/now.qty:pb;
    if(pn==null||!(pn>0))return;
    const marginBefore=pb?(pb-ev.prev)/pb:(pn-ev.prev)/pn;
    const goal=target!=null?target:marginBefore;
    if(!(goal>0&&goal<0.9))return;
    const g=taxIn?1:1.19;
    const suggested=roundPrice(ev.cost/(1-goal)*g);
    const priceNow=pn*g;
    if(priceNow>=suggested*0.99)return;
    const month=totalIn(idx,p.code,addDays(today,-30),to).qty;
    const net=suggested/g;
    items.push({id:p.id,code:p.code,name:p.name,category:p.category||'',source:ev.source,supplier:ev.supplier||'',date:ev.date,
      prev:ev.prev,cost:ev.cost,costUp:ev.cost/ev.prev-1,taxIn,priceBefore:pb==null?null:pb*g,priceNow,suggested,
      marginBefore,marginNow:(pn-ev.cost)/pn,marginNew:(net-ev.cost)/net,goal,monthQty:month,
      extra:Math.max(0,(net-pn)*month),sign:riseSign(ev)});
  });
  items.sort((a,b)=>b.extra-a.extra||a.marginNow-b.marginNow);
  return {items,extra:sum(items.map(i=>i.extra)),avgUp:items.length?sum(items.map(i=>i.costUp))/items.length:null};
}
// Lista para pasar al POS: «Nombre (código): $precio».
const priceListText=items=>items.map(i=>`${i.name}${i.code?` (${i.code})`:''}: $${Math.round(i.suggested).toLocaleString('es-CL')}`).join('\n');

const api={addDays,between,localIso,monthOf,monthAdd,decodeCost,encodeCost,setCost,costAt,salesIndex,
  margin,stockTimeline,lost,expiry,idle,waste,WASTE,slotOf,dayShare,profiles,quickDiffs,shiftPeople,SHIFT_NAME,matchLine,norm,roundPrice,costRises,priceSuggestions,priceListText,riseSign};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.StoreInsightsCalc=api;
})(typeof window!=='undefined'?window:globalThis);
