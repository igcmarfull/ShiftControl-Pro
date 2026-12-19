/* Estanques de combustible: tabla de aforo, cuadratura del varillaje y
   autonomía. Sin DOM ni red, para probarlo con node (ver tanks-calc.test.js).
   Litros y centímetros son números; fechas ISO y horas HH:MM. */
(function(root){
'use strict';

const DEFAULT_TOLERANCE=0.5; // % de lo vendido entre dos varillajes
const num=value=>{
  if(typeof value==='number')return Number.isFinite(value)?value:null;
  const text=String(value??'').trim().replace(/\s/g,'');
  if(!text)return null;
  // 1.234,5 · 1234,5 · 8.000 (punto de miles) · 1234.5
  const normal=/,/.test(text)?text.replace(/\./g,'').replace(',','.')
    :/^-?\d{1,3}(\.\d{3})+$/.test(text)?text.replace(/\./g,''):text;
  const n=Number(normal);
  return Number.isFinite(n)?n:null;
};

// Tabla de aforo pegada como texto: una fila por línea, "cm litros"
// separados por punto y coma, tabulación o espacio.
function parseAforo(text){
  const rows=[];
  String(text||'').split(/\r?\n/).forEach(line=>{
    const parts=line.trim().split(/[;\t]+|\s{1,}/).filter(Boolean);
    if(parts.length<2)return;
    const cm=num(parts[0]),liters=num(parts[1]);
    if(cm===null||liters===null||cm<0||liters<0)return;
    rows.push([cm,liters]);
  });
  rows.sort((a,b)=>a[0]-b[0]);
  return rows.filter((row,i)=>i===0||row[0]!==rows[i-1][0]);
}

function aforoText(rows){
  return (rows||[]).map(([cm,l])=>`${String(cm).replace('.',',')};${String(l).replace('.',',')}`).join('\n');
}

// Litros para una altura, interpolando entre las filas de la tabla.
function litersFromCm(rows,cm){
  const value=num(cm);
  if(value===null||!Array.isArray(rows)||rows.length<2)return null;
  if(value<=rows[0][0])return rows[0][1];
  const last=rows[rows.length-1];
  if(value>=last[0])return last[1];
  for(let i=1;i<rows.length;i++){
    const [c1,l1]=rows[i];
    if(value<=c1){
      const [c0,l0]=rows[i-1];
      return l0+(l1-l0)*(value-c0)/(c1-c0);
    }
  }
  return last[1];
}

const stamp=r=>`${r?.date||''}T${r?.time||'00:00'}`;

// Cuadratura de cada varillaje contra el anterior del mismo estanque:
// teórico = litros anteriores + recepciones entre ambos − litros vendidos.
function reconcile(readings,tankId,tolerance=DEFAULT_TOLERANCE){
  const own=(readings||[]).filter(r=>r?.tankId===tankId).slice().sort((a,b)=>stamp(a).localeCompare(stamp(b)));
  const out=[];
  let previous=null,received=0;
  own.forEach(r=>{
    if(r.kind==='recepcion'){received+=num(r.liters)||0;return}
    if(r.kind!=='varillaje')return;
    const liters=num(r.liters);
    if(liters===null)return;
    const row={reading:r,date:r.date,liters,received,sold:num(r.soldLiters),previous:previous?previous.liters:null,theoretical:null,diff:null,pct:null,status:'first'};
    if(previous&&row.sold!==null){
      row.theoretical=previous.liters+received-row.sold;
      row.diff=liters-row.theoretical;
      row.pct=row.sold>0?row.diff/row.sold*100:null;
      row.status=row.pct===null?(Math.abs(row.diff)<1?'ok':'check'):(Math.abs(row.pct)<=tolerance?'ok':'out');
    }else if(previous){
      row.status='no_sales';
    }
    out.push(row);
    previous=row;received=0;
  });
  return out;
}

// Litros vendidos por día en promedio (últimos varillajes con venta).
function averageDailySales(rows,days=7){
  const withSales=(rows||[]).filter(r=>r.sold!==null&&r.previous!==null).slice(-days);
  if(!withSales.length)return null;
  const total=withSales.reduce((sum,r)=>sum+r.sold,0);
  return total/withSales.length;
}

function autonomyDays(liters,avgDaily,minLiters=0){
  if(!avgDaily||avgDaily<=0||liters===null)return null;
  return Math.max(0,(liters-minLiters)/avgDaily);
}

function fillPct(liters,capacity){
  if(!capacity||liters===null)return null;
  return Math.max(0,Math.min(100,liters/capacity*100));
}

const api={DEFAULT_TOLERANCE,num,parseAforo,aforoText,litersFromCm,reconcile,averageDailySales,autonomyDays,fillPct};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.TanksCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
