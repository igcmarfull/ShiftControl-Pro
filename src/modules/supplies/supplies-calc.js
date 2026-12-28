/* Insumos de la tienda (vasos, tapas, café en grano, azúcar, servilletas, bolsas…): lo que queda, el mínimo y la
   lista de compras. Funciones puras, sin DOM ni red (se prueban con node: supplies-calc.test.js).
   Guarda en state.supplies: {items:[{id,name,unit,stock,min,buy,cost,supplier}],
   alerts:[{id,itemId,name,level:'poco'|'agotado',by,at,doneAt}]}. */
(function(root){
'use strict';

const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0};
const has=v=>v!==''&&v!==null&&v!==undefined&&Number.isFinite(Number(v));

const DEFAULTS=[
  ['Vasos de café 8 oz','paquetes'],['Vasos de café 12 oz','paquetes'],['Tapas para vasos','paquetes'],['Café en grano','kilos'],
  ['Leche','litros'],['Azúcar en sobres','cajas'],['Endulzante en sobres','cajas'],['Revolvedores','paquetes'],
  ['Servilletas','paquetes'],['Bolsas','paquetes'],['Papel para boletas','rollos'],['Papel higiénico del baño','rollos'],['Jabón del baño','unidades']
];

/* Estado de cada insumo: 'agotado' (0), 'comprar' (en o bajo el mínimo, o la tienda avisó), 'ok', 'sin dato'. */
function statusOf(item,alerts=[]){
  const open=alerts.filter(a=>a&&!a.doneAt&&a.itemId===item.id);
  const alert=open.length?open.reduce((a,b)=>(b.level==='agotado'||String(b.at)>String(a.at)?b:a)):null;
  if(has(item.stock)&&num(item.stock)<=0)return {status:'agotado',alert};
  if(alert&&alert.level==='agotado')return {status:'agotado',alert};
  if(alert)return {status:'comprar',alert};
  if(!has(item.stock))return {status:'sin dato',alert:null};
  if(has(item.min)&&num(item.stock)<=num(item.min))return {status:'comprar',alert:null};
  return {status:'ok',alert:null};
}
/* Lo que queda de verdad: si la tienda avisó que se acabó, 0; si avisó que queda poco, como mucho el mínimo. */
function effectiveStock(item,alert){
  const st=Math.max(0,num(item.stock));
  if(alert&&alert.level==='agotado')return 0;
  if(alert&&has(item.min))return Math.min(st,num(item.min));
  return st;
}
/* Cuánto comprar: lo indicado en «compra habitual»; si no, lo que falta para el doble del mínimo; mínimo 1. */
function qtyToBuy(item,alert=null){
  if(has(item.buy)&&num(item.buy)>0)return num(item.buy);
  if(has(item.min)&&num(item.min)>0)return Math.max(1,Math.ceil(num(item.min)*2-effectiveStock(item,alert)));
  return 1;
}
function shoppingList(items,alerts=[]){
  return (items||[]).map(it=>({item:it,...statusOf(it,alerts)})).filter(x=>x.status==='agotado'||x.status==='comprar')
    .map(x=>({id:x.item.id,name:x.item.name,unit:x.item.unit||'',qty:qtyToBuy(x.item,x.alert),status:x.status,supplier:String(x.item.supplier||'').trim(),
      cost:has(x.item.cost)?num(x.item.cost)*qtyToBuy(x.item,x.alert):null,alert:x.alert}))
    .sort((a,b)=>(a.status==='agotado'?0:1)-(b.status==='agotado'?0:1)||a.name.localeCompare(b.name,'es'));
}
// «1 paquete», «3 paquetes», «1 unidad».
const singular=u=>/[dlrn]es$/.test(u)?u.slice(0,-2):/s$/.test(u)?u.slice(0,-1):u;
const plural=(n,unit)=>{const u=String(unit||'').trim();return u?`${String(n).replace('.',',')} ${n===1?singular(u):u}`:String(n).replace('.',',')};
/* Texto para mandar por WhatsApp, agrupado por proveedor. dateLabel: «lun 28-12». */
function whatsappText(list,dateLabel){
  if(!list.length)return '';
  const groups=new Map();
  list.forEach(x=>{const k=x.supplier||'';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x)});
  const lines=[`Lista de compras de la tienda${dateLabel?` (${dateLabel})`:''}:`];
  [...groups.entries()].sort((a,b)=>(a[0]?0:1)-(b[0]?0:1)||a[0].localeCompare(b[0],'es')).forEach(([sup,arr])=>{
    if(groups.size>1||sup)lines.push('',sup?`${sup}:`:'Otros:');
    arr.forEach(x=>lines.push(`• ${x.name}: ${plural(x.qty,x.unit)}${x.status==='agotado'?' (se acabó)':''}`));
  });
  return lines.join('\n');
}
/* «Ya lo compré»: suma lo comprado al stock y cierra los avisos de ese insumo. */
function bought(state,itemId,qty,at){
  const it=(state.items||[]).find(i=>i.id===itemId);if(!it)return false;
  it.stock=effectiveStock(it,statusOf(it,state.alerts||[]).alert)+Math.max(0,num(qty));
  it.boughtAt=at;
  (state.alerts||[]).forEach(a=>{if(a.itemId===itemId&&!a.doneAt)a.doneAt=at});
  return true;
}
/* Aviso de la tienda («se está acabando» / «se acabó»). Si ya hay uno abierto del mismo insumo, lo actualiza. */
function addAlert(state,{id,itemId,name,level,by,at}){
  state.alerts=state.alerts||[];
  const it=(state.items||[]).find(i=>i.id===itemId)||(state.items||[]).find(i=>String(i.name).toLowerCase()===String(name||'').toLowerCase());
  const key=it?it.id:itemId;
  const open=state.alerts.find(a=>a.itemId===key&&!a.doneAt);
  if(open){if(level==='agotado')open.level='agotado';open.by=by||open.by;open.at=at||open.at;return open}
  const a={id,itemId:key,name:it?it.name:name,level:level==='agotado'?'agotado':'poco',by:by||'',at:at||'',doneAt:''};
  state.alerts.push(a);
  if(state.alerts.length>300)state.alerts.splice(0,state.alerts.length-300);
  return a;
}

const api={DEFAULTS,statusOf,effectiveStock,qtyToBuy,shoppingList,whatsappText,bought,addAlert,plural};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.SuppliesCalc=api;
})(typeof window!=='undefined'?window:globalThis);
