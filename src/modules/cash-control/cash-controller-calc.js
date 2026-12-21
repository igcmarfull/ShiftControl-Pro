/* Control de efectivo › Controlador: el efectivo que registra el controlador de surtidores (informe diario de
   Estanques, línea «Efectivo» de las ventas por pago) contra el efectivo esperado de iTam de la isla, día por día.
   Si el controlador marca más, se vendió combustible en efectivo que no pasó por iTam (o se anuló un ticket);
   si iTam marca más, suele ser otra venta en efectivo de la isla (lubricantes, por ejemplo).
   La jornada del controlador es el día en que termina el período (cierra cerca de las 23:00) y la de iTam registra el
   turno A en la fecha en que termina, así que las dos cubren casi las mismas 24 horas.
   Funciones puras (se prueban con node: cash-controller-calc.test.js). */
(function(root){
'use strict';

const r0=n=>Math.round(Number(n)||0);
const cashOf=report=>{
  const p=(report&&report.pay||[]).filter(x=>/^efectivo$/i.test(String(x.name||'').trim()));
  return p.length?p.reduce((s,x)=>s+(Number(x.amount)||0),0):null;
};
const pumpsOf=report=>(report&&report.cash||[]).map(c=>Array.isArray(c)?{pump:Number(c[0]),amount:Number(c[1])||0}:{pump:Number(c.pump),amount:Number(c.amount)||0});

/* reports: state.tankReadings (se usan los {kind:'informe'}); itam: [{date, cash}] (líneas de iTam de la isla);
   itamDays: fechas con reporte iTam importado (aunque sus líneas sumen 0); rendered: {fecha: monto rendido}.
   Devuelve una fila por día del tramo con algo de información, de la más antigua a la más nueva. */
function compare({reports=[],itam=[],itamDays=[],rendered={},from,to,tolerance=1000}={}){
  const byDay=new Map();
  const row=date=>{if(!byDay.has(date))byDay.set(date,{date,controller:null,reports:0,periods:[],pumps:new Map(),itam:null,hasItam:false});return byDay.get(date)};
  (reports||[]).filter(r=>r&&r.kind==='informe'&&r.date&&r.date>=from&&r.date<=to).forEach(r=>{
    const cash=cashOf(r);
    if(cash===null)return;
    const x=row(r.date);
    x.controller=(x.controller||0)+cash;x.reports++;x.periods.push(String(r.period||''));
    pumpsOf(r).forEach(p=>x.pumps.set(p.pump,(x.pumps.get(p.pump)||0)+p.amount));
  });
  (itamDays||[]).filter(d=>d>=from&&d<=to).forEach(d=>{const x=row(d);x.hasItam=true;if(x.itam===null)x.itam=0});
  (itam||[]).filter(l=>l&&l.date>=from&&l.date<=to).forEach(l=>{const x=row(l.date);x.hasItam=true;x.itam=(x.itam||0)+r0(l.cash)});
  const rows=[...byDay.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(x=>{
    const diff=x.controller!==null&&x.hasItam?r0(x.controller-x.itam):null;
    const status=x.controller===null?'noreport':!x.hasItam?'noitam':Math.abs(diff)<=tolerance?'ok':diff>0?'more':'less';
    const rend=rendered[x.date];
    return {date:x.date,controller:x.controller,itam:x.hasItam?x.itam:null,diff,status,reports:x.reports,periods:x.periods,
      pumps:[...x.pumps.entries()].map(([pump,amount])=>({pump,amount})).sort((a,b)=>a.pump-b.pump),
      rendered:rend===undefined||rend===null?null:r0(rend)};
  });
  const both=rows.filter(x=>x.diff!==null);
  const totals={controller:both.reduce((s,x)=>s+x.controller,0),itam:both.reduce((s,x)=>s+x.itam,0),days:both.length,
    more:rows.filter(x=>x.status==='more').length,less:rows.filter(x=>x.status==='less').length,
    noItam:rows.filter(x=>x.status==='noitam').length,noReport:rows.filter(x=>x.status==='noreport').length};
  totals.diff=totals.controller-totals.itam;
  const worst=rows.filter(x=>x.status==='more'||x.status==='less').sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff))[0]||null;
  return {rows,totals,worst,tolerance};
}

const api={compare,cashOf,pumpsOf};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.CashControllerCalc=api;
})(typeof window!=='undefined'?window:globalThis);
