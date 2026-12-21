/* Resumen del día: qué falta subir de la jornada («¿Qué me falta hoy?») y el resumen de lo importante del día.
   La jornada es la del controlador: el informe cierra cerca de las 23:00 y se sube a la mañana siguiente, así que
   hasta las 23:00 se mira la jornada de ayer y desde las 23:00, la de hoy.
   Funciones puras, sin DOM ni red (se prueban con node: daily-calc.test.js). La Edge Function notify arma el mismo
   aviso con su propia copia de estas reglas (supabase/functions/notify/index.ts, evento «day»). */
(function(root){
'use strict';

function addDays(iso,n){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const dm=iso=>iso?`${String(iso).slice(8,10)}-${String(iso).slice(5,7)}`:'—';
const hm=iso=>iso?String(iso).slice(11,16):'';
const WEEKDAY=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const weekday=iso=>WEEKDAY[new Date(`${iso}T12:00:00Z`).getUTCDay()];

// Fecha y hora local ('YYYY-MM-DDTHH:MM') → jornada que hay que completar.
function jornadaOf(localIso){
  const date=String(localIso).slice(0,10),hour=Number(String(localIso).slice(11,13))||0;
  return hour>=23?date:addDays(date,-1);
}

const ITEMS={
  informe:{label:'Informe del controlador',view:'tanks'},
  pos:{label:'Ventas del POS (artículos)',view:'inventory'},
  itam:{label:'Conciliaciones iTam',view:'cash-control'},
  brinks:{label:'Historial de Brink\'s',view:'cash-control'},
  codiva:{label:'Codiva',view:'codiva'},
  varillaje:{label:'Varillaje',view:'tanks'}
};
const DEFAULT_ITEMS=['informe','pos','itam','brinks','codiva'];
const enabledItems=settings=>{
  const list=Array.isArray(settings&&settings.dayChecklist)?settings.dayChecklist.filter(k=>ITEMS[k]):null;
  return list&&list.length?list:DEFAULT_ITEMS;
};

const reportsOn=(readings,date)=>(readings||[]).filter(r=>r&&r.kind==='informe'&&r.date===date).sort((a,b)=>String(a.to).localeCompare(String(b.to)));

/* Lo que falta de la jornada. Lo que no se pudo revisar (null) queda «sin revisar», no como hecho ni como falta.
   posDays {fecha: líneas}, itamDays {fecha: [cierres]}, brinksLast: última jornada con depósitos Brink's cargados,
   codivaUntil: último día copiado a la planilla Codiva. */
function checklist({date,enabled=DEFAULT_ITEMS,readings=[],posDays=null,itamDays=null,brinksLast,codivaUntil=null}={}){
  const reps=reportsOn(readings,date);
  const item=(key,status,detail)=>({key,label:ITEMS[key].label,view:ITEMS[key].view,status,detail});
  const out=enabled.filter(k=>ITEMS[k]).map(key=>{
    if(key==='informe'){
      if(!reps.length)return item(key,'todo',`Sube el PDF del controlador del ${dm(date)} (Estanques).`);
      const last=reps[reps.length-1];
      return item(key,'ok',`${reps.length>1?'Períodos':'Período'} ${reps.map(r=>r.period).join(', ')}${last.createdAt?` · subido ${dm(last.createdAt.slice(0,10))} ${hm(last.createdAt)}`:''}${last.createdBy?` por ${last.createdBy}`:''}`);
    }
    if(key==='pos'){
      if(posDays===null)return item(key,'na','No se pudo revisar (sin conexión o sin acceso a Inventarios).');
      const n=posDays[date]||0;
      return n?item(key,'ok',`${n} ${n===1?'producto':'productos'} con venta ese día`):item(key,'todo',`Sube el «Informe de Ventas por Artículos» del ${dm(date)}.`);
    }
    if(key==='itam'){
      if(itamDays===null)return item(key,'na','No se pudo revisar el Control de efectivo.');
      const c=itamDays[date];
      return c&&c.length?item(key,'ok',`${c.length>1?'Cierres':'Cierre'} ${c.filter(Boolean).join(', ')||'importado'}`):item(key,'todo','Importa el reporte de conciliaciones del cierre.');
    }
    if(key==='brinks'){
      if(brinksLast===undefined)return item(key,'na','No se pudo revisar el Control de efectivo.');
      if(brinksLast&&brinksLast>=date)return item(key,'ok',`Depósitos cargados hasta el ${dm(brinksLast)}`);
      return item(key,'todo',`Sin él no se puede cerrar la jornada en Control de efectivo.${brinksLast?` Último cargado: ${dm(brinksLast)}.`:''}`);
    }
    if(key==='codiva'){
      if(codivaUntil&&codivaUntil>=date)return item(key,'ok',`Copiado hasta el ${dm(codivaUntil)}`);
      if(!reps.length)return item(key,'todo','Primero sube el informe del controlador.');
      return item(key,'todo',codivaUntil&&codivaUntil.slice(0,7)===date.slice(0,7)?`Copiado hasta el ${dm(codivaUntil)}: falta${addDays(codivaUntil,1)<date?`n del ${dm(addDays(codivaUntil,1))} al ${dm(date)}`:` el ${dm(date)}`}.`:'Numerales y TK listos para copiar en la planilla.');
    }
    const v=(readings||[]).filter(r=>r&&r.kind==='varillaje'&&r.date===date);
    return v.length?item(key,'ok',`${v.length} ${v.length===1?'medición':'mediciones'}`):item(key,'todo','Registra el varillaje de los estanques.');
  });
  return {date,items:out,done:out.filter(i=>i.status==='ok').length,total:out.length,missing:out.filter(i=>i.status==='todo')};
}

// Variación porcentual (null si no hay con qué comparar).
const change=(now,before)=>now===null||now===undefined||!before?null:(now-before)/before*100;

// Combustible del día: litros, efectivo y períodos de los informes que terminan ese día.
function fuelDay(readings,date){
  const reps=reportsOn(readings,date);
  if(!reps.length)return null;
  const cash=reps.map(r=>(r.pay||[]).filter(p=>/^efectivo$/i.test(String(p.name||'').trim())).reduce((s,p)=>s+(Number(p.amount)||0),0));
  return {liters:reps.reduce((s,r)=>s+(Number(r.total)||0),0),amount:reps.reduce((s,r)=>s+(Number(r.amount)||0),0),cash:cash.reduce((s,v)=>s+v,0),periods:reps.map(r=>r.period)};
}

const money=n=>`$${Math.round(Number(n)||0).toLocaleString('es-CL')}`;
const liters=n=>`${Math.round(Number(n)||0).toLocaleString('es-CL')} L`;
const pctText=v=>v===null||v===undefined?'':`${v>0?'+':v<0?'−':''}${Math.abs(v).toLocaleString('es-CL',{maximumFractionDigits:0})} %`;

/* Texto corto del aviso al celular. s: {date, fuel:{liters,prev}, pos:{amount,prev}, coffee:{qty,prev},
   cash:{controller,itam}, low:{label,days}, water:[texto], missing:[etiqueta]} (lo que falte, se omite). */
function pushText(s){
  const parts=[];
  if(s.fuel&&s.fuel.liters!==null&&s.fuel.liters!==undefined){const c=change(s.fuel.liters,s.fuel.prev);parts.push(`Combustible ${liters(s.fuel.liters)}${c===null?'':` (${pctText(c)} vs ${weekday(s.date).slice(0,3)}. pasado)`}`)}
  if(s.pos&&s.pos.amount)parts.push(`POS ${money(s.pos.amount)}`);
  if(s.coffee&&s.coffee.qty)parts.push(`café ${s.coffee.qty} vasos`);
  if(s.cash&&s.cash.controller!==null&&s.cash.controller!==undefined&&s.cash.itam!==null&&s.cash.itam!==undefined){
    const d=Math.round(s.cash.controller-s.cash.itam);
    parts.push(Math.abs(d)<=1000?'efectivo cuadra con iTam':`efectivo ${d>0?'+':'−'}${money(Math.abs(d))} vs iTam`);
  }
  if(s.low&&s.low.days!==null&&s.low.days!==undefined&&s.low.days<3)parts.push(`${s.low.label} alcanza para ${s.low.days.toLocaleString('es-CL',{maximumFractionDigits:1})} días`);
  (s.water||[]).slice(0,1).forEach(t=>parts.push(t));
  if(s.missing&&s.missing.length)parts.push(`falta: ${s.missing.join(', ').toLowerCase()}`);
  return {title:`Resumen del ${weekday(s.date)} ${dm(s.date)}`,body:parts.length?`${parts.join(' · ')}.`:'Todavía no se ha subido nada de esta jornada.'};
}

const api={addDays,dm,weekday,jornadaOf,ITEMS,DEFAULT_ITEMS,enabledItems,checklist,change,fuelDay,pushText,reportsOn};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.DailyCalc=api;
})(typeof window!=='undefined'?window:globalThis);
