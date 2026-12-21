/* Vencimientos en góndola y mermas de tienda: cálculo puro (sin DOM). Lo usan shrink.js y las pruebas (shrink-calc.test.js).
   state.expiryItems = [{id, product, place, date (vence), qty, unitCost, action, status:'open'|'sold'|'thrown', source, by, createdAt}]
   state.shrinkLog   = [{id, date, product, qty, unitCost, amount, reason:'vencido'|'preparado'|'danado'|'consumo', source, ref}]
   Al vencer, si no se marcó vendido, la pantalla pregunta si se botó: eso queda como merma «vencido». */
(function(root){
'use strict';

const REASONS={vencido:'Vencido',preparado:'Preparado que sobró',danado:'Roto o dañado',consumo:'Consumo interno'};
const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const daysBetween=(a,b)=>Math.round((Date.parse(`${b}T12:00:00Z`)-Date.parse(`${a}T12:00:00Z`))/864e5);
function addDays(iso,k){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+k);return d.toISOString().slice(0,10)}
const weekOf=iso=>{const d=new Date(`${iso}T12:00:00Z`);const day=(d.getUTCDay()+6)%7;d.setUTCDate(d.getUTCDate()-day);return d.toISOString().slice(0,10)};

/* Qué hacer según los días que faltan (se puede cambiar a mano en cada producto). */
function suggest(days){
  if(days<0)return 'Retirar hoy';
  if(days===0)return 'Retirar hoy al cierre';
  if(days===1)return 'Retirar mañana a primera hora';
  if(days===2)return 'Ofrecer en combo';
  if(days===3)return 'Bajar 30 % desde hoy';
  if(days===4)return 'Ofrecer con el café';
  return 'Dejar adelante en la góndola';
}
/* Por vencer: abiertos que vencen en `horizon` días o menos, el más urgente primero. */
function upcoming(state,today,horizon=7){
  return (state?.expiryItems||[]).filter(i=>i&&i.status!=='sold'&&i.status!=='thrown'&&/^\d{4}-\d{2}-\d{2}$/.test(i.date||'')).map(i=>{
    const days=daysBetween(today,i.date);
    return {...i,days,todo:i.action||suggest(days),value:n(i.qty)*n(i.unitCost)};
  }).filter(i=>i.days<=horizon).sort((a,b)=>a.days-b.days||String(a.product).localeCompare(String(b.product),'es'));
}
/* Los que ya vencieron sin marcar: hay que preguntar si se vendieron o se botaron. */
const toAsk=(state,today)=>upcoming(state,today,0).filter(i=>i.days<=0&&i.date<=today);

function month(state,ym,storeSales=null){
  const log=(state?.shrinkLog||[]).filter(x=>x&&String(x.date).slice(0,7)===ym);
  const amountOf=x=>n(x.amount)||n(x.qty)*n(x.unitCost);
  const total=log.reduce((a,x)=>a+amountOf(x),0);
  const byReason=Object.keys(REASONS).map(k=>({key:k,label:REASONS[k],amount:log.filter(x=>x.reason===k).reduce((a,x)=>a+amountOf(x),0)}));
  const byProduct=new Map();
  log.forEach(x=>{const k=String(x.product||'').trim();if(!k)return;const p=byProduct.get(k)||{product:k,amount:0,qty:0};p.amount+=amountOf(x);p.qty+=n(x.qty);byProduct.set(k,p)});
  const top=[...byProduct.values()].sort((a,b)=>b.amount-a.amount)[0]||null;
  return {count:log.length,fromPortal:log.filter(x=>x.source==='portal'||x.source==='ronda').length,total,byReason,top,
    pct:storeSales&&storeSales>0?total/storeSales*100:null};
}
/* Para el próximo pedido: productos que se botaron en 3 o más de las últimas 5 semanas. */
function hints(state,today){
  const from=addDays(weekOf(today),-28);
  const weeks=new Map();
  (state?.shrinkLog||[]).filter(x=>x&&x.reason==='vencido'&&String(x.date)>=from).forEach(x=>{
    const k=String(x.product||'').trim();if(!k)return;
    const set=weeks.get(k)||new Set();set.add(weekOf(x.date));weeks.set(k,set);
  });
  return [...weeks.entries()].filter(([,s])=>s.size>=3).map(([product,s])=>({product,weeks:s.size,text:`Se botó ${s.size} de las últimas 5 semanas: conviene pedir menos.`}))
    .sort((a,b)=>b.weeks-a.weeks);
}
/* Pendientes automáticos: productos vencidos sin responder. */
function todoItems(state,today){
  const ask=toAsk(state,today);
  return ask.length?[{key:`shrink:${today}`,text:`Revisar ${ask.length} producto${ask.length===1?'':'s'} vencido${ask.length===1?'':'s'} en tienda`,detail:'desde Vencimientos y mermas · ¿se vendió o se botó?',date:today,view:'mermas',tag:'Tienda'}]:[];
}

const api={REASONS,suggest,upcoming,toAsk,month,hints,todoItems,weekOf,daysBetween};
if(typeof module==='object'&&module.exports)module.exports=api;
root.ShrinkCalc=api;
})(typeof window!=='undefined'?window:globalThis);
