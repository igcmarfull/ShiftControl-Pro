/* Rondas con QR: qué ronda tocaba a qué hora y si se hizo.
   Cada punto se revisa cada «every» minutos entre start y end (si end es menor o igual que start, cruza
   la medianoche). Cada ronda tiene su ventana: desde 15 minutos antes de su hora hasta 15 minutos antes de
   la siguiente. El primer escaneo dentro de la ventana la cumple: a tiempo si fue hasta 20 minutos después
   de la hora, atrasada si fue más tarde. Sin escaneo, cuando la ventana ya cerró, «no hecha».
   Funciones puras (se prueban con node: rounds-calc.test.js). */
(function(root){
'use strict';

const EARLY=15,GRACE=20;
const STATUS={ok:'Todo bien',papel:'Falta papel',jabon:'Falta jabón',sucio:'Sucio',roto:'Algo roto',otro:'Otro'};
const pad=n=>String(n).padStart(2,'0');
const toMin=hm=>{const m=/^(\d{1,2}):(\d{2})/.exec(String(hm||''));return m?Number(m[1])*60+Number(m[2]):null};
const hhmm=min=>`${pad(Math.floor((((min%1440)+1440)%1440)/60))}:${pad(((min%60)+60)%60)}`;
function addDays(iso,n){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
// Minutos de un escaneo contados desde la medianoche de date (hora local del equipo, que es la de la estación).
function minutesFrom(date,stamp){
  const d=new Date(stamp);
  if(Number.isNaN(d.getTime()))return null;
  const local=`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const base=d.getHours()*60+d.getMinutes();
  if(local===date)return base;
  if(local===addDays(date,1))return base+1440;
  if(local===addDays(date,-1))return base-1440;
  return null;
}

/* Horas de ronda de un punto en un día: [{min, label}]. */
function slots(point){
  const start=toMin(point?.start_time),every=Number(point?.every_minutes)||0;
  let end=toMin(point?.end_time);
  if(start===null||end===null||every<15)return [];
  if(end<=start)end+=1440;
  const out=[];
  for(let m=start;m<end&&out.length<200;m+=every)out.push({min:m,label:hhmm(m)});
  return out;
}

/* Estado de cada ronda de un punto en el día date. scans: [{point_id, scanned_at, status, name, note}].
   now: minutos desde la medianoche de date (puede pasar de 1440), o null si el día ya terminó del todo. */
function grade(point,date,scans,now){
  const every=Number(point?.every_minutes)||60;
  const own=(scans||[]).filter(s=>s&&s.point_id===point.id).map(s=>({...s,min:minutesFrom(date,s.scanned_at)})).filter(s=>s.min!==null).sort((a,b)=>a.min-b.min);
  return slots(point).map(slot=>{
    const from=slot.min-EARLY,to=slot.min+every-EARLY;
    const scan=own.find(s=>s.min>=from&&s.min<to)||null;
    let status;
    if(scan)status=scan.min<=slot.min+GRACE?'ok':'late';
    else if(now===null||now>=to)status='miss';
    else if(now>=from)status='now';
    else status='next';
    return {...slot,status,scan,late:scan?Math.max(0,scan.min-slot.min):null};
  });
}

/* Resumen del día: puntos con sus rondas, totales y lo reportado (escaneos con algo distinto de «Todo bien»). */
function day(points,date,scans,now){
  const list=(points||[]).filter(p=>p&&p.active!==false).map(p=>({point:p,rounds:grade(p,date,scans,now)}));
  const all=list.flatMap(x=>x.rounds);
  const ok=all.filter(r=>r.status==='ok').length,late=all.filter(r=>r.status==='late').length,miss=all.filter(r=>r.status==='miss').length;
  const done=ok+late;
  const ids=new Set(list.map(x=>x.point.id));
  const reports=(scans||[]).filter(s=>s&&ids.has(s.point_id)&&s.status&&s.status!=='ok').map(s=>({...s,point:list.find(x=>x.point.id===s.point_id)?.point||null}))
    .sort((a,b)=>String(b.scanned_at).localeCompare(String(a.scanned_at)));
  return {points:list,total:all.length,due:done+miss,done,ok,late,miss,
    onTime:done?ok/done:null,reports,hours:hoursOf(list)};
}

// Columnas de la grilla: las horas en que hay alguna ronda.
function hoursOf(list){
  const set=new Set();
  list.forEach(x=>x.rounds.forEach(r=>set.add(Math.floor(r.min/60))));
  return [...set].sort((a,b)=>a-b);
}

/* Próxima ronda de un punto después de un escaneo (para «Próxima ronda: 19:00»). */
function nextAfter(point,min){
  const s=slots(point).find(x=>x.min-EARLY>min);
  return s?s.label:null;
}

/* Dirección del código QR de un punto. base: la dirección de la app (con la barra final). */
const codeUrl=(base,token)=>`${String(base||'').replace(/\?.*$/,'')}?ronda=${encodeURIComponent(token||'')}`;
// Saca el código de un texto (la dirección completa o solo el código).
function tokenFrom(text){
  const raw=String(text||'').trim();
  const m=/[?&]ronda=([0-9a-fA-F]{32})\b/.exec(raw)||/^([0-9a-fA-F]{32})$/.exec(raw);
  return m?m[1].toLowerCase():'';
}

const api={EARLY,GRACE,STATUS,toMin,hhmm,addDays,minutesFrom,slots,grade,day,hoursOf,nextAfter,codeUrl,tokenFrom};
if(typeof module==='object'&&module.exports)module.exports=api;
root.RoundsCalc=api;
})(typeof window!=='undefined'?window:globalThis);
