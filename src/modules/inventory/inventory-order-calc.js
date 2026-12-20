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
  const byCode={};
  list.forEach(r=>{const k=String(r.pos_code);const x=byCode[k]||(byCode[k]={qty:0,amount:0});x.qty+=num(r.qty);x.amount+=num(r.amount)});
  const last=list.map(r=>r.sold_on).sort().pop()||null;
  return {byCode,days:days.size,last,from};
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

/* products: [{id, code, name, stock, min_stock, receive_unit, receive_factor,
   control_unit, active, inventory_code, inventory_name}].
   sales: salesStats(...). sup: suppliers(...). */
function suggest({products,sales,sup,today}){
  const days=sales?.days||0;
  const items=[];
  (products||[]).filter(p=>p&&p.active!==false).forEach(p=>{
    const s=sales?.byCode?.[String(p.code)]||{qty:0,amount:0};
    const rate=days?s.qty/days:0;
    const stock=Math.max(0,num(p.stock)),min=Math.max(0,num(p.min_stock));
    const key=sup?.byProduct?.[String(p.code)]||null;
    const info=key?sup.info[key]:null;
    const cycle=info?.cycle||DEFAULT_CYCLE;
    const daysLeft=rate>0?stock/rate:null;
    // Hasta la entrega siguiente: un ciclo completo más lo que falta para que llegue este pedido (1 día).
    const target=Math.ceil(rate*(cycle+1))+min;
    const need=Math.max(0,target-stock);
    if(need<=0)return;
    if(rate<=0&&stock>=min)return;
    const pack=packOf(p,need);
    const price=s.qty>0?s.amount/s.qty:null;
    const status=stock<=0?'out':daysLeft!==null&&daysLeft<=SOON?'soon':stock<min?'low':'ok';
    items.push({id:p.id,code:String(p.code),name:p.name,inventory:p.inventory_code||'',inventoryName:p.inventory_name||'',
      stock,min,rate,sold:s.qty,daysLeft,cycle,target,need,...pack,
      value:price!==null?Math.round(price*pack.qty):null,price,status,supplier:key});
  });
  const rank={out:0,soon:1,low:2,ok:3};
  items.sort((a,b)=>rank[a.status]-rank[b.status]||(a.daysLeft??1e9)-(b.daysLeft??1e9)||a.name.localeCompare(b.name));
  // Por proveedor; los sin proveedor al final.
  const groups=new Map();
  items.forEach(it=>{
    const key=it.supplier||'';
    if(!groups.has(key)){
      const info=key?sup.info[key]:null;
      // Próxima entrega: la última más el ciclo, corrida hasta hoy o después.
      let next=info?.last?addDays(info.last,info.cycle||DEFAULT_CYCLE):null;
      for(let guard=0;next&&next<today&&guard<60;guard++)next=addDays(next,info.cycle||DEFAULT_CYCLE);
      groups.set(key,{key,name:info?.name||'Sin proveedor',known:Boolean(info),cycle:info?.cycle||null,last:info?.last||null,
        next,items:[]});
    }
    groups.get(key).items.push(it);
  });
  const list=[...groups.values()].map(g=>({...g,value:g.items.every(i=>i.value===null)?null:g.items.reduce((t,i)=>t+num(i.value),0),
    urgent:g.items.filter(i=>i.status==='out'||i.status==='soon').length,
    worst:g.items[0]?.status||'ok'}));
  list.sort((a,b)=>(a.known?0:1)-(b.known?0:1)||rank[a.worst]-rank[b.worst]||b.items.length-a.items.length);
  return {items,groups:list,
    out:items.filter(i=>i.status==='out').length,
    soon:items.filter(i=>i.status==='soon').length,
    low:items.filter(i=>i.status==='low').length,
    suppliers:list.filter(g=>g.known).length,
    value:items.some(i=>i.value!==null)?items.reduce((t,i)=>t+num(i.value),0):null,
    salesDays:days,lastSale:sales?.last||null};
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
  const lines=group.items.map(it=>`• ${it.name}: ${unitsText(it)}`);
  const when=group.next&&group.next>=(today||'')?` ¿Lo pueden traer el ${DAYS[new Date(`${group.next}T12:00:00`).getDay()]} ${Number(group.next.slice(8))}?`:' ¿Cuándo lo pueden traer?';
  return `Hola, les dejo el pedido${company?` de ${company}`:''}:\n${lines.join('\n')}\n${when.trim()} Gracias.`;
}

const api={WINDOW,DEFAULT_CYCLE,SOON,addDays,median,norm,salesStats,suppliers,packOf,suggest,unitsText,pluralWord,message};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.InventoryOrderCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
