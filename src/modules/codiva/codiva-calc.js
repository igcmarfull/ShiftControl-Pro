/* Codiva: numerales para pegar en la planilla Codiva (hoja NUMERALES). Cálculo puro, sin DOM.
   Pruebas: node src/modules/codiva/codiva-calc.test.js

   La planilla tiene una fila por manguera, desde la fila 13, ordenadas por surtidor y manguera, con un
   código surtidor + manguera (2 dígitos) + producto (2 dígitos): 30101 = surtidor 3, manguera 1, gasolina 93.
   Las columnas son los días: C = numerales de inicio de mes, D = día 1 … AH = día 31. Cada día lleva el
   numeral FINAL del informe del controlador que termina ese día, sin decimales (692.498,620 → 692498).
   El numeral inicial de un informe es el final del día anterior: si falta el informe de un día, su
   columna sale del inicial del informe siguiente. */
(function(root){
'use strict';

const PRODUCT={'93':['01','GAS93'],'95':['03','GAS95 BL'],'97':['04','GAS97'],DIESEL:['06','DIESEL'],KERO:['07','KEROSENE']};
const pad=n=>String(n).padStart(2,'0');
const FIRST_ROW=13;

// Clave corta del producto (la misma de fuel-report-calc) a partir del texto del controlador.
function productKey(name){
  const t=String(name||'').toUpperCase();
  if(/DIESEL|DI[EÉ]SEL/.test(t))return 'DIESEL';
  if(/KERO/.test(t))return 'KERO';
  const m=t.match(/9[3579]/);
  return m?m[0]:t.trim();
}
const expand=h=>Array.isArray(h)?{pump:h[0],hose:h[1],product:h[2],start:h[3],end:h[4],sold:h[5]}:h;
const codeOf=h=>`${h.pump}${pad(h.hose)}${(PRODUCT[productKey(h.product)]||['00'])[0]}`;
const labelOf=product=>(PRODUCT[productKey(product)]||[null,String(product||'')])[1];
// Sin decimales, como en la planilla. El redondeo a milésimas evita que 0,999999 baje un litro.
const trunc=v=>v===null||v===undefined||!Number.isFinite(Number(v))?null:Math.floor(Math.round(Number(v)*1000)/1000);

function addDays(date,n){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const daysIn=ym=>{const [y,m]=ym.split('-').map(Number);return new Date(Date.UTC(y,m,0)).getUTCDate()};
// Columna de Excel: día 1 = D … día 23 = Z, día 24 = AA … día 31 = AH; día 0 = C (inicio de mes).
function column(day){
  const n=3+day; // A=1, C=3
  return n<=26?String.fromCharCode(64+n):'A'+String.fromCharCode(64+n-26);
}

// Informes del controlador guardados en state.tankReadings, uno por jornada (el que termina más tarde).
function byDate(readings){
  const map=new Map();
  (readings||[]).filter(r=>r&&r.kind==='informe'&&r.to&&Array.isArray(r.hoses)&&r.hoses.length).forEach(r=>{
    const date=r.date||String(r.to).slice(0,10);
    const list=map.get(date)||[];list.push({...r,date,hoses:r.hoses.map(expand)});map.set(date,list);
  });
  const out=new Map();
  map.forEach((list,date)=>{
    list.sort((a,b)=>String(a.to).localeCompare(String(b.to)));
    out.set(date,{report:list[list.length-1],count:list.length});
  });
  return out;
}
const months=readings=>[...new Set([...byDate(readings).keys()].map(d=>d.slice(0,7)))].sort().reverse();

// Mangueras de la planilla: las de los informes del mes (y del día siguiente), ordenadas por surtidor y manguera.
function hosesOf(reports){
  const seen=new Map();
  reports.forEach(r=>r.hoses.forEach(h=>{const k=`${h.pump}|${h.hose}`;if(!seen.has(k))seen.set(k,{pump:h.pump,hose:h.hose,product:productKey(h.product)})}));
  return [...seen.values()].sort((a,b)=>a.pump-b.pump||a.hose-b.hose).map(h=>({...h,code:codeOf(h),label:labelOf(h.product)}));
}
const find=(report,h)=>report?report.hoses.find(x=>x.pump===h.pump&&x.hose===h.hose)||null:null;

// Un mes de la planilla: filas (mangueras) × días, con de dónde sale cada columna y si calza con el día anterior.
function month(readings,ym){
  const all=byDate(readings);
  const n=daysIn(ym);
  const dates=Array.from({length:n},(_,i)=>`${ym}-${pad(i+1)}`);
  const prevLast=addDays(`${ym}-01`,-1),nextFirst=addDays(dates[n-1],1);
  const used=[prevLast,...dates,nextFirst].map(d=>all.get(d)?.report).filter(Boolean);
  const hoses=hosesOf(used);
  // Columna de un día: el final de su informe; si no hay, el inicial del informe del día siguiente.
  const col=date=>{
    const own=all.get(date),next=all.get(addDays(date,1));
    if(own)return {source:'final',report:own.report,count:own.count,values:hoses.map(h=>trunc(find(own.report,h)?.end))};
    if(next)return {source:'inicial',report:next.report,count:0,values:hoses.map(h=>trunc(find(next.report,h)?.start))};
    return null;
  };
  const days=dates.map((date,i)=>{
    const c=col(date);
    const day={day:i+1,date,cell:`${column(i+1)}${FIRST_ROW}`,column:column(i+1),source:c?c.source:null,report:c?.report||null,count:c?.count||0,values:c?c.values:hoses.map(()=>null)};
    // Calce: el inicial del informe del día con el final del informe del día anterior (sin decimales).
    const prev=all.get(addDays(date,-1));
    if(c&&c.source==='final'&&prev){
      day.check=hoses.map(h=>{
        const a=trunc(find(prev.report,h)?.end),b=trunc(find(c.report,h)?.start);
        return a===null||b===null?null:b-a;
      });
      day.mismatch=hoses.map((h,k)=>({...h,diff:day.check[k]})).filter(x=>x.diff);
    }
    if(c&&c.source==='final')day.sold=hoses.map(h=>{const x=find(c.report,h);return x?Number(x.sold)||0:null});
    return day;
  });
  // Inicio de mes (columna C): el final del último día del mes anterior o, si no está, el inicial del día 1.
  const start=col(prevLast);
  const begin=start?{column:'C',cell:`C${FIRST_ROW}`,source:start.source==='final'?'final-anterior':'inicial',report:start.report,values:start.values}:null;
  return {ym,days,hoses,begin,count:days.filter(d=>d.source).length};
}

// Texto para pegar: una columna (un número por línea) o varias separadas por tabulación.
const columnText=values=>values.map(v=>v===null||v===undefined?'':String(v)).join('\r\n');
function gridText(days){
  const rows=days[0]?days[0].values.length:0;
  return Array.from({length:rows},(_,r)=>days.map(d=>{const v=d.values[r];return v===null||v===undefined?'':String(v)}).join('\t')).join('\r\n');
}
// Tramo de días seguidos con numerales que termina en el día elegido (para copiar varios días de una vez).
function runEnding(m,day){
  let from=day;
  while(from>1&&m.days[from-2].source)from--;
  return m.days[day-1].source?{from,to:day}:null;
}

const api={PRODUCT,FIRST_ROW,productKey,codeOf,labelOf,trunc,column,daysIn,addDays,byDate,months,month,columnText,gridText,runEnding};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.CodivaCalc=api;
})(typeof window!=='undefined'?window:globalThis);
