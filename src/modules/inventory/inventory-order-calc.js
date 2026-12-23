/* Pedido sugerido de Inventarios: cuánto pedir de cada producto y a qué
   proveedor. Sin DOM ni red, para probarlo con node
   (inventory-order-calc.test.js).
   - Venta por día: unidades vendidas en los últimos 28 días (sales_history,
     lo que se importa desde el POS) divididas por los días que tienen ventas
     importadas, para que un día sin importar no baje el promedio.
   - Proveedor: el de la última recepción que trajo el producto.
   - Cada cuánto llega: lo que pasa, en la mediana, entre recepciones del
     proveedor (7 días si todavía no hay dos).
   - Pedir: lo que se vende hasta la entrega siguiente más el stock mínimo,
     menos lo que hay, redondeado hacia arriba a la caja o cartón con que se
     recibe (receive_unit y receive_factor). */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
function addDays(iso,n){const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+n);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const between=(a,b)=>Math.round((new Date(`${b}T12:00:00`)-new Date(`${a}T12:00:00`))/86400000);
const norm=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim();
const WINDOW=28,DEFAULT_CYCLE=7,SOON=3;

function median(list){
  if(!list.length)return null;
  const s=list.slice().sort((a,b)=>a-b),m=Math.floor(s.length/2);
  return s.length%2?s[m]:(s[m-1]+s[m])/2;
}

// rows: [{sold_on, pos_code, qty, amount}] de los últimos 28 días.
function salesStats(rows,today){
  const from=addDays(today,-WINDOW);
  const list=(rows||[]).filter(r=>r.sold_on>=from&&r.sold_on<today);
  const days=new Set(list.map(r=>r.sold_on));
  const byCode={},byDay={};
  list.forEach(r=>{const k=String(r.pos_code);const x=byCode[k]||(byCode[k]={qty:0,amount:0});x.qty+=num(r.qty);x.amount+=num(r.amount);
    const d=byDay[k]||(byDay[k]={});d[r.sold_on]=(d[r.sold_on]||0)+num(r.qty)});
  const last=list.map(r=>r.sold_on).sort().pop()||null;
  return {byCode,byDay,dates:[...days].sort(),days:days.size,last,from};
}

// receipts: [{supplier, received_on, status, lines:[{product_code}]}] de todos los inventarios.
function suppliers(receipts){
  const ok=(receipts||[]).filter(r=>r&&r.status!=='voided'&&r.supplier&&r.received_on).sort((a,b)=>String(b.received_on).localeCompare(String(a.received_on)));
  const byProduct={},dates={},names={};
  ok.forEach(r=>{
    const key=norm(r.supplier);
    names[key]=names[key]||String(r.supplier).trim();
    (dates[key]=dates[key]||new Set()).add(String(r.received_on).slice(0,10));
    (r.lines||[]).forEach(l=>{const code=String(l.product_code||'');if(code&&!byProduct[code])byProduct[code]=key});
  });
  const info={};
  Object.keys(names).forEach(key=>{
    const list=[...dates[key]].sort();
    const gaps=[];for(let i=1;i<list.length;i++)gaps.push(between(list[i-1],list[i]));
    const recent=gaps.slice(-6).filter(g=>g>0);
    const cycle=recent.length?Math.max(1,Math.round(median(recent))):null;
    info[key]={key,name:names[key],last:list[list.length-1]||null,cycle,receipts:list.length};
  });
  return {byProduct,info};
}

// Unidades a pedir y cómo se piden («4 paquetes de 12»).
function packOf(product,qty){
  const factor=Math.max(1,Math.round(num(product.receive_factor)||1));
  const unit=String(product.receive_unit||'').trim();
  if(factor<=1||!unit)return {qty:Math.ceil(qty),packs:null,factor:1,unit:'',base:product.control_unit||'unidad'};
  const packs=Math.ceil(qty/factor);
  return {qty:packs*factor,packs,factor,unit,base:product.control_unit||'unidad'};
}

/* Venta por día sin contar los días que el producto empezó en 0.
   end: {fecha: stock al cerrar ese día} (StoreInsightsCalc.stockTimeline). */
function rateWithStock(code,sales,end){
  const base=sales?.days?num(sales.byCode?.[code]?.qty)/sales.days:0;
  if(!end||!sales?.dates?.length)return {rate:base,base,outDays:0};
  const byDay=sales.byDay?.[code]||{};
  let stockDays=0,qty=0,out=0;
  sales.dates.forEach(d=>{
    const start=end[addDays(d,-1)];
    if(start===undefined||start>0||num(byDay[d])>0){stockDays++;qty+=num(byDay[d])}
    else out++;
  });
  if(!out||stockDays<5)return {rate:base,base,outDays:out};
  const r=qty/stockDays;
  return {rate:Math.max(base,r),base,outDays:out};
}
const costNum=text=>{const c=Number(String(text||'').split('|')[0]);return Number.isFinite(c)&&c>0?c:null};
const IVA=1.19;

/* products: [{id, code, name, stock, min_stock, receive_unit, receive_factor,
   control_unit, active, inventory_code, inventory_name}].
   sales: salesStats(...). sup: suppliers(...).
   Opcionales: stockEnd {productId: {fecha: stock}}, cover (días a cubrir;
   null = hasta la entrega siguiente), catalogs {clave: {name, ivaCost, items:
   [{ref, name, price, productId}]}}, costs (state.productCosts), caps
   {clave: tope en pesos}. */
function suggest({products,sales,sup,today,stockEnd,cover,catalogs,costs,caps}){
  const days=sales?.days||0;
  const items=[];
  // Producto → su línea en el catálogo de un proveedor.
  const refOf={};
  Object.entries(catalogs||{}).forEach(([key,cat])=>(cat?.items||[]).forEach((it,i)=>{if(it.productId&&!refOf[it.productId])refOf[it.productId]={key,ref:it.ref,name:it.name,price:num(it.price)||null,order:i,ivaCost:!!cat.ivaCost}}));
  (products||[]).filter(p=>p&&p.active!==false).forEach(p=>{
    const code=String(p.code);
    const s=sales?.byCode?.[code]||{qty:0,amount:0};
    const rr=rateWithStock(code,sales,stockEnd?.[p.id]);
    const rate=rr.rate;
    const stock=Math.max(0,num(p.stock)),min=Math.max(0,num(p.min_stock));
    const cat=refOf[p.id]||null;
    const key=sup?.byProduct?.[code]||cat?.key||null;
    const info=key?sup?.info?.[key]:null;
    const cycle=info?.cycle||DEFAULT_CYCLE;
    const coverDays=Number(cover)>0?Number(cover):cycle+1;
    const daysLeft=rate>0?stock/rate:null;
    // Hasta la entrega siguiente: un ciclo completo más lo que falta para que llegue este pedido (1 día).
    const target=Math.ceil(rate*coverDays)+min;
    const need=Math.max(0,target-stock);
    if(need<=0)return;
    if(rate<=0&&stock>=min)return;
    const pack=packOf(p,need);
    const price=s.qty>0?s.amount/s.qty:null;
    // Lo que se paga por unidad de control: el precio del catálogo (por caja) o el costo cargado + IVA.
    const cost=costNum(costs?.[p.id]);
    const payUnit=cat?.price?cat.price/(pack.factor||1):cost!==null?cost*IVA:null;
    const costUnit=cat?.price?(cat.ivaCost?payUnit:payUnit/IVA):cost;
    const status=stock<=0?'out':daysLeft!==null&&daysLeft<=SOON?'soon':stock<min?'low':'ok';
    items.push({id:p.id,code,name:p.name,inventory:p.inventory_code||'',inventoryName:p.inventory_name||'',
      stock,min,rate,rateBase:rr.base,outDays:rr.outDays,sold:s.qty,daysLeft,cycle,coverDays,target,need,...pack,
      price,payUnit,costUnit,ref:cat?.ref||'',refName:cat?.name||'',refOrder:cat?cat.order:null,
      status,supplier:key,...money({qty:pack.qty,price,payUnit,costUnit})});
  });
  const rank={out:0,soon:1,low:2,ok:3};
  items.sort((a,b)=>rank[a.status]-rank[b.status]||(a.daysLeft??1e9)-(b.daysLeft??1e9)||a.name.localeCompare(b.name));
  // Por proveedor; los sin proveedor al final.
  const groups=new Map();
  items.forEach(it=>{
    const key=it.supplier||'';
    if(!groups.has(key)){
      const info=key?sup?.info?.[key]:null;
      const cat=key?catalogs?.[key]:null;
      // Próxima entrega: la última más el ciclo, corrida hasta hoy o después.
      let next=info?.last?addDays(info.last,info.cycle||DEFAULT_CYCLE):null;
      for(let guard=0;next&&next<today&&guard<60;guard++)next=addDays(next,info.cycle||DEFAULT_CYCLE);
      groups.set(key,{key,name:info?.name||cat?.name||'Sin proveedor',known:Boolean(info||cat),cycle:info?.cycle||null,last:info?.last||null,
        next,items:[],catalog:cat?{count:(cat.items||[]).length,linked:(cat.items||[]).filter(i=>i.productId).length,ivaCost:!!cat.ivaCost}:null});
    }
    groups.get(key).items.push(it);
  });
  const list=[...groups.values()].map(g=>{
    const cap=num(caps?.[g.key]);
    const t=cap>0?trim(g.items,cap):null;
    const gi=t?t.items:g.items;
    return {...g,items:gi,trim:t?{cap,removed:t.removed,reached:t.reached,before:t.before}:null,...totals(gi),
      urgent:gi.filter(i=>i.status==='out'||i.status==='soon').length,worst:gi[0]?.status||'ok'};
  }).filter(g=>g.items.length);
  list.sort((a,b)=>(a.known?0:1)-(b.known?0:1)||rank[a.worst]-rank[b.worst]||b.items.length-a.items.length);
  const all=list.flatMap(g=>g.items);
  return {items:all,groups:list,
    out:all.filter(i=>i.status==='out').length,
    soon:all.filter(i=>i.status==='soon').length,
    low:all.filter(i=>i.status==='low').length,
    suppliers:list.filter(g=>g.known).length,
    ...totals(all),
    salesDays:days,lastSale:sales?.last||null,
    outFixed:all.filter(i=>i.rate>i.rateBase+1e-9).length};
}
// Montos de una línea: a precio de venta, lo que se paga y lo que deja.
function money({qty,price,payUnit,costUnit}){
  const value=price!==null&&price!==undefined?Math.round(price*qty):null;
  const pay=payUnit!==null&&payUnit!==undefined?Math.round(payUnit*qty):null;
  const cost=costUnit!==null&&costUnit!==undefined?costUnit*qty:null;
  return {value,pay,profit:value!==null&&cost!==null?Math.round(value-cost):null};
}
function totals(items){
  const sum=k=>items.reduce((t,i)=>t+num(i[k]),0);
  const some=k=>items.some(i=>i[k]!==null&&i[k]!==undefined);
  const withProfit=items.filter(i=>i.profit!==null);
  return {value:some('value')?sum('value'):null,pay:some('pay')?sum('pay'):null,payAll:items.length>0&&items.every(i=>i.pay!==null),
    profit:withProfit.length?sum('profit'):null,profitValue:withProfit.reduce((t,i)=>t+num(i.value),0),noCost:items.length-withProfit.length};
}
/* Tope de plata: mientras el pedido pase el tope, saca una caja del producto
   que más días alcanza con lo pedido. Lo agotado que se vende guarda al
   menos una caja. Cuenta lo que se paga; si no se sabe, el precio de venta. */
function trim(list,cap){
  const items=list.map(i=>({...i}));
  const amount=i=>i.pay!==null?i.pay:num(i.value);
  const total=()=>items.reduce((t,i)=>t+amount(i),0);
  const before=total();let removed=0;
  for(let guard=0;guard<5000&&total()>cap;guard++){
    let best=null,bestCover=-1;
    items.forEach(i=>{
      const step=i.factor||1;
      const keep=i.stock<=0&&i.rate>0?step:0;
      if(i.qty-step<keep)return;
      const c=i.rate>0?(i.stock+i.qty)/i.rate:1e9;
      if(c>bestCover){bestCover=c;best=i}
    });
    if(!best)break;
    const step=best.factor||1;
    best.qty-=step;if(best.packs)best.packs-=1;removed++;
    Object.assign(best,money(best));
  }
  return {items:items.filter(i=>i.qty>0),removed,reached:total()<=cap,before};
}
// Días a cubrir que conviene sugerir por la fecha.
function festive(today){
  const md=String(today||'').slice(5,10);
  if(md>='12-10'&&md<='12-31')return {name:'Navidad y Año Nuevo',days:14};
  if(md>='09-05'&&md<='09-17')return {name:'Fiestas Patrias',days:14};
  return null;
}

/* ------------------------------------------- catálogo del proveedor */
const NOISE=new Set(['favorite_border','favorite','remove_circle','add_circle','informa tu stock','cartones','cajetillas','-','todos productos','no disponible','precio unitario:']);
const CODE=/^[A-Z]{1,6}-?\d{4,}$/;
const pesos=t=>{const m=String(t).match(/\$\s*([\d.]+)/);return m?Number(m[1].replace(/\./g,'')):null};
/* Texto copiado del portal del proveedor (por ejemplo BAT): por cada producto,
   el nombre, una línea con el código (PM-00157391), «Precio unitario:» y el
   precio, la cantidad en el carro y la cantidad sugerida. */
function parseCatalog(text){
  const lines=String(text||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  const out=[];let cur=null,lastName='',off=false,afterPrice=false,afterRemove=false;
  lines.forEach(line=>{
    const low=line.toLowerCase();
    if(CODE.test(line)){
      cur={ref:line,name:lastName,price:null,qty:null,suggested:null,unavailable:off};
      out.push(cur);lastName='';off=false;afterPrice=false;afterRemove=false;return;
    }
    if(low==='no disponible'){off=true;return}
    if(low.startsWith('precio unitario')){afterPrice=true;const v=pesos(line);if(cur&&v!==null){cur.price=v;afterPrice=false}return}
    if(low==='remove_circle'){afterRemove=true;return}
    const sug=line.match(/^cantidad sugerida:\s*(\d+)/i);
    if(sug){if(cur)cur.suggested=Number(sug[1]);return}
    if(cur&&afterPrice&&line.startsWith('$')){cur.price=pesos(line);afterPrice=false;return}
    if(cur&&afterRemove&&/^\d+$/.test(line)){cur.qty=Number(line);afterRemove=false;return}
    afterRemove=false;
    if(line.startsWith('$')||NOISE.has(low)||/^\d+$/.test(line))return;
    lastName=line;
  });
  return out.filter(i=>i.name);
}
// Palabras que el proveedor y el POS escriben distinto (BAT: «Patterson» es «Sin aditivos»).
const SYN={blue:'azul',red:'rojo',sc:'blando',soft:'blando',grey:'gris',gray:'gris',ls:'lucky',menta:'mint',
  patterson:'aditivos',com:'compact',pods:'pod',x2:'2','20s':'20','10s':'10','18s':'18'};
const DROP=new Set(['strike','hl','de','y','x','con','la','el','ks83','up','neo','sin','recarga','b2k']);
// Si una de estas está en un nombre y no en el otro, no son el mismo producto.
const STRICT=['blando','2','10','18','20','kit','pod','go'];
function tokens(t){
  return norm(t).replace(/[()]/g,' ').split(/[^a-z0-9]+/).filter(Boolean).flatMap(w=>{
    if(SYN[w])return [SYN[w]];
    let m=w.match(/^(\d+)000$/);if(m)return [`${m[1]}k`];
    m=w.match(/^(\d+)kt$/);if(m)return [`${m[1]}k`,'go']; // Vuse «1KT» es el Go 1000
    return [w];
  }).filter(w=>!DROP.has(w));
}
const sizes=set=>[...set].filter(w=>/^\d+k$/.test(w)).sort().join(',');
/* Qué tanto se parece una línea del catálogo a un producto: palabras en
   común y, para desempatar, que el precio de compra quede bajo el de venta. */
function matchScore(entry,product,factor){
  const list=tokens(entry.name),a=new Set(list);
  if(!a.size)return 0;
  const brand=list[0];
  const b=new Set(tokens(product.name));
  let inter=0,own=0;a.forEach(w=>{if(!b.has(w))return;inter++;if(w!==brand&&!/^\d/.test(w)&&!STRICT.includes(w))own++});
  // Sin una palabra propia en común (más allá de la marca y el tamaño) no se empareja.
  if(!own)return 0;
  let score=inter/(a.size+b.size-inter||1);
  if(STRICT.some(w=>a.has(w)!==b.has(w))||!b.has(brand)||sizes(a)!==sizes(b))score-=0.5;
  const price=num(product.price);
  if(entry.price&&price>0){const r=entry.price/(factor||1)/price;if(r>=0.75&&r<=0.97)score+=0.1}
  return score;
}
/* Empareja todo el catálogo de una vez: cada producto queda con una sola
   línea, la que más se le parece. sure: el parecido es alto. */
function matchAll(entries,products,factorOf){
  const pairs=[];
  (entries||[]).forEach((e,i)=>(products||[]).forEach(p=>{const s=matchScore(e,p,factorOf?factorOf(p):1);if(s>=0.45)pairs.push({i,p,s})}));
  pairs.sort((x,y)=>y.s-x.s);
  const out=(entries||[]).map(()=>null),used=new Set();
  pairs.forEach(({i,p,s})=>{if(out[i]||used.has(p.id))return;out[i]={productId:p.id,score:s,sure:s>=0.8};used.add(p.id)});
  return out;
}
/* Carro pegado del portal contra lo sugerido (en cajas). */
function checkCart(entries,items,catalog){
  const byRef={};(items||[]).forEach(i=>{if(i.ref)byRef[i.ref]=i});
  const known=new Set((catalog?.items||[]).map(i=>i.ref));
  const rows=[];let total=0,count=0;
  (entries||[]).forEach(e=>{
    const put=num(e.qty);
    if(put>0){total+=put*num(e.price);count++}
    const it=byRef[e.ref];
    const sug=it?(it.packs??it.qty):0;
    if(put===sug)return;
    if(!it&&!known.has(e.ref)&&put===0)return;
    const kind=put>=sug*2+2||(sug>0&&put>=sug+5)?'big':put===0?'missing':sug===0?'extra':put>sug?'more':'less';
    rows.push({ref:e.ref,name:e.name,put,sug,price:num(e.price),diff:(put-sug)*num(e.price),kind,item:it||null});
  });
  const order={big:0,missing:1,extra:2,more:3,less:4};
  rows.sort((a,b)=>order[a.kind]-order[b.kind]||Math.abs(b.diff)-Math.abs(a.diff));
  return {rows,total,count,big:rows.filter(r=>r.kind==='big').length};
}
/* Lo que llegó contra el último pedido copiado a ese proveedor.
   order: {date, name, lines:{code:{name, qty}}}; receipts: las recepciones. */
function compareReceipt(order,receipts){
  if(!order?.date||!order.lines)return null;
  const key=norm(order.name);
  const same=s=>{const n=norm(s);return n&&key&&(n===key||n.startsWith(key)||key.startsWith(n))};
  const list=(receipts||[]).filter(r=>r&&r.status!=='voided'&&same(r.supplier)&&String(r.received_on).slice(0,10)>=order.date);
  if(!list.length)return {pending:true,order};
  const got={},names={};
  list.forEach(r=>(r.lines||[]).forEach(l=>{const c=String(l.product_code||'');got[c]=(got[c]||0)+num(l.qty_base);names[c]=names[c]||l.product_name}));
  const rows=[];
  Object.entries(order.lines).forEach(([code,l])=>{const r=got[code]||0;if(Math.abs(r-num(l.qty))>1e-9)rows.push({code,name:l.name,ordered:num(l.qty),received:r})});
  Object.keys(got).forEach(code=>{if(!order.lines[code])rows.push({code,name:names[code]||code,ordered:0,received:got[code]})});
  return {pending:false,order,dates:[...new Set(list.map(r=>String(r.received_on).slice(0,10)))].sort(),rows,
    asked:Object.keys(order.lines).length,okCount:Object.keys(order.lines).length-rows.filter(r=>r.ordered>0).length};
}
// Texto para llenar el portal de arriba hacia abajo, con los 0.
function portalText(group,catalog){
  const byRef={};group.items.forEach(i=>{if(i.ref)byRef[i.ref]=i});
  const lines=(catalog?.items||[]).map(c=>{const it=byRef[c.ref];const q=it?(it.packs??it.qty):0;return `${c.name} (${c.ref}): ${q}`});
  const extra=group.items.filter(i=>!i.ref).map(i=>`${i.name}: ${unitsText(i)} (no está en el catálogo)`);
  return [...lines,...extra].join('\n');
}

const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
function unitsText(it){
  if(it.packs)return `${plural(it.packs,it.unit,pluralWord(it.unit))} de ${it.factor}`;
  return plural(it.qty,it.base,pluralWord(it.base));
}
function pluralWord(w){
  const word=String(w||'unidad').trim();
  if(/[sx]$/i.test(word))return word;
  if(/[aeiou]$/i.test(word))return word+'s';
  return word.replace(/ó/g,'o').replace(/á/g,'a').replace(/é/g,'e').replace(/í/g,'i').replace(/ú/g,'u')+'es';
}
const DAYS=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
// Mensaje listo para mandar por WhatsApp.
function message(group,{company,today}={}){
  const lines=group.items.map(it=>`• ${it.refName||it.name}${it.ref?` (${it.ref})`:''}: ${unitsText(it)}`);
  const when=group.next&&group.next>=(today||'')?` ¿Lo pueden traer el ${DAYS[new Date(`${group.next}T12:00:00`).getDay()]} ${Number(group.next.slice(8))}?`:' ¿Cuándo lo pueden traer?';
  return `Hola, les dejo el pedido${company?` de ${company}`:''}:\n${lines.join('\n')}\n${when.trim()} Gracias.`;
}

const api={WINDOW,DEFAULT_CYCLE,SOON,IVA,addDays,median,norm,salesStats,suppliers,packOf,suggest,unitsText,pluralWord,message,
  rateWithStock,trim,totals,festive,parseCatalog,tokens,matchScore,matchAll,checkCart,compareReceipt,portalText};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.InventoryOrderCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
