/* Recepción del camión con sellos: cálculo puro (sin DOM). Lo usan reception.js y las pruebas (reception-calc.test.js).
   state.truckReceptions = [{id, date, arrival:'07:42', departure:'08:31', plate, guide, driver, receivedBy (id), note,
     seals:[{n, product, guide, truck}], dips:[{tankId, product, before, after, guide}], photos:[{path,name}], claimId}]
   La diferencia de cada estanque es (después − antes) − lo que dice la guía. Pasa de la tolerancia (en %) → reclamar. */
(function(root){
'use strict';

const num=v=>{if(typeof v==='number')return Number.isFinite(v)?v:NaN;if(String(v??'').trim()==='')return NaN;const n=Number(String(v??'').replace(/\./g,'').replace(',','.'));return Number.isFinite(n)?n:NaN};
const has=v=>String(v??'').trim()!=='';
const toMin=t=>{const m=/^(\d{1,2}):(\d{2})$/.exec(String(t||''));return m?Number(m[1])*60+Number(m[2]):null};
const cleanSeal=v=>String(v??'').replace(/\s+/g,'').toUpperCase();

function seals(list){
  return (list||[]).map(s=>{
    const g=cleanSeal(s.guide),t=cleanSeal(s.truck);
    const status=!g||!t?'pending':g===t?'ok':'bad';
    return {...s,status};
  });
}
function dips(list,tolerance=0.5){
  return (list||[]).map(d=>{
    const before=num(d.before),after=num(d.after),guide=num(d.guide);
    if(!Number.isFinite(before)||!Number.isFinite(after)||!Number.isFinite(guide)||guide<=0)return {...d,received:null,diff:null,pct:null,status:'pending'};
    const received=after-before,diff=received-guide,pct=diff/guide*100;
    return {...d,received,diff,pct,status:Math.abs(pct)>tolerance&&diff<0?'bad':Math.abs(pct)>tolerance?'warn':'ok'};
  });
}
/* Paso a paso: llegada, guía, sellos, varilla, salida. */
function steps(r){
  const s=seals(r.seals),d=dips(r.dips);
  return [
    {key:'arrival',label:'Llegada',done:has(r.arrival)&&has(r.plate),text:[r.arrival,r.plate].filter(has).join(' · ')},
    {key:'guide',label:'Guía',done:has(r.guide),text:has(r.guide)?`N° ${r.guide}`:''},
    {key:'seals',label:'Sellos',done:s.length>0&&s.every(x=>x.status!=='pending'),bad:s.some(x=>x.status==='bad'),
      text:s.some(x=>x.status==='bad')?`${s.filter(x=>x.status==='bad').length} no coincide${s.filter(x=>x.status==='bad').length===1?'':'n'}`:s.length&&s.every(x=>x.status==='ok')?'Coinciden':''},
    {key:'dips',label:'Varilla',done:d.length>0&&d.every(x=>x.status!=='pending'),bad:d.some(x=>x.status==='bad'),text:d.length?'Antes y después':''},
    {key:'departure',label:'Salida',done:has(r.departure),text:has(r.departure)?`${r.departure}${duration(r)!==null?` · ${duration(r)} min`:''}`:''}
  ];
}
function duration(r){const a=toMin(r.arrival),b=toMin(r.departure);if(a===null||b===null)return null;return b>=a?b-a:b+1440-a}
/* Resumen: sellos distintos, estanques que faltan, el problema principal y si conviene reclamar. */
function summary(r,tolerance=0.5){
  const s=seals(r.seals),d=dips(r.dips,tolerance);
  const badSeals=s.filter(x=>x.status==='bad'),badDips=d.filter(x=>x.status==='bad');
  const total=d.filter(x=>x.diff!==null);
  const guideL=total.reduce((a,x)=>a+num(x.guide),0),diffL=total.reduce((a,x)=>a+x.diff,0);
  const alerts=[];
  const products=new Set([...badSeals.map(x=>x.product),...badDips.map(x=>x.product)].filter(Boolean));
  products.forEach(p=>{
    const sb=badSeals.find(x=>x.product===p),db=badDips.find(x=>x.product===p);
    const parts=[sb?'sello distinto':'',db?`faltan ${Math.round(-db.diff).toLocaleString('es-CL')} L`:''].filter(Boolean);
    alerts.push({product:p,text:`${p}: ${parts.join(' y ')}`,both:Boolean(sb&&db)});
  });
  return {seals:s,dips:d,badSeals:badSeals.length,badDips:badDips.length,guideL,diffL,pct:guideL?diffL/guideL*100:null,
    alerts,claim:badDips.length>0||badSeals.length>0,duration:duration(r),steps:steps(r)};
}
/* Una línea para el historial. */
function line(r,tolerance=0.5){
  const sm=summary(r,tolerance);
  const seal=sm.seals.length?(sm.badSeals?`${sm.badSeals} sello${sm.badSeals===1?'':'s'} distinto${sm.badSeals===1?'':'s'}`:'sellos OK'):'sin sellos';
  const pct=sm.pct===null?'':` · ${sm.pct>0?'+':sm.pct<0?'−':''}${Math.abs(sm.pct).toLocaleString('es-CL',{maximumFractionDigits:1})} %`;
  return `guía ${r.guide||'—'} · ${seal}${pct}${r.claimId?' (reclamado)':''}`;
}
/* Pendientes automáticos: recepciones de los últimos 7 días con algo raro y sin reclamo. */
function todoItems(state,today,tolerance=0.5){
  const from=new Date(`${today}T12:00:00Z`);from.setUTCDate(from.getUTCDate()-7);const f=from.toISOString().slice(0,10);
  return (state?.truckReceptions||[]).filter(r=>r&&r.date>=f&&!r.claimId).flatMap(r=>{
    const sm=summary(r,tolerance);
    if(!sm.claim)return [];
    return [{key:`rec:${r.id}`,text:`Revisar la diferencia del camión${sm.alerts[0]?` (${sm.alerts[0].product})`:''}`,detail:`desde Recepción del camión · guía ${r.guide||'—'}`,date:r.date,view:'recepcion',tag:'Estanques'}];
  });
}
function nextFolio(claims,year){
  const used=(claims||[]).map(c=>String(c?.folio||'')).filter(f=>f.startsWith(`REC-${year}-`)).map(f=>Number(f.slice(9))||0);
  return `REC-${year}-${String((used.length?Math.max(...used):0)+1).padStart(3,'0')}`;
}
/* Texto del reclamo (para copiar en el correo). */
function claimText(r,sm,station){
  const L=v=>`${Math.round(v).toLocaleString('es-CL')} L`;
  const lines=[`Junto con saludar, informamos diferencias en la descarga del ${String(r.date).split('-').reverse().join('-')} en ${station||'la estación'}.`,
    `Guía N° ${r.guide||'—'} · camión ${r.plate||'—'}${r.driver?` · chofer ${r.driver}`:''} · llegada ${r.arrival||'—'}.`,''];
  sm.seals.filter(s=>s.status==='bad').forEach(s=>lines.push(`- Compartimento ${s.n} (${s.product}): sello en la guía ${s.guide}, en el camión ${s.truck}.`));
  sm.dips.filter(d=>d.diff!==null&&d.status!=='ok').forEach(d=>lines.push(`- ${d.product}: varilla antes ${L(num(d.before))}, después ${L(num(d.after))}; recibido ${L(d.received)} contra ${L(num(d.guide))} de la guía (${d.diff>0?'+':''}${L(d.diff)}).`));
  lines.push('','Adjuntamos fotos de los sellos y de la guía firmada. Solicitamos revisar y emitir la nota de crédito que corresponda.');
  return lines.join('\n');
}

const api={seals,dips,steps,duration,summary,line,todoItems,nextFolio,claimText,num};
if(typeof module==='object'&&module.exports)module.exports=api;
root.ReceptionCalc=api;
})(typeof window!=='undefined'?window:globalThis);
