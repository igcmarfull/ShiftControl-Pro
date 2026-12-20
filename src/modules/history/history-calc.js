/* Historial y restaurar: cálculos sin DOM ni red (ver history-calc.test.js).
   Compara una copia guardada por Supabase (migración
   20261224120000_app_state_history.sql) con el estado actual y arma lo que
   hay que agregar para recuperar lo borrado sin tocar lo demás. */
(function(root){
'use strict';

const LABELS={
  employees:['Trabajadores','trabajador','trabajadores'],plans:['Turnos planificados','turno','turnos'],
  executions:['Asistencias','asistencia','asistencias'],additional:['Jornadas adicionales','jornada adicional','jornadas adicionales'],
  absences:['Ausencias','ausencia','ausencias'],holidays:['Feriados','feriado','feriados'],requests:['Solicitudes','solicitud','solicitudes'],
  invoices:['Facturas','factura','facturas'],cashShortages:['Faltantes de caja','faltante','faltantes'],evaluations:['Evaluaciones','evaluación','evaluaciones'],
  maintenance:['Mantenciones','mantención','mantenciones'],tankReadings:['Varillajes','varillaje','varillajes'],closedMonths:['Meses cerrados','mes cerrado','meses cerrados'],
  dailyClosures:['Cierres del día','cierre del día','cierres del día'],audit:['Historial de actividad','registro','registros'],deposits:['Depósitos','depósito','depósitos'],
  payments:['Pagos','pago','pagos'],expenses:['Gastos','gasto','gastos'],incidents:['Incidencias','incidencia','incidencias'],handoffs:['Entregas de turno','entrega','entregas']
};
// No se ofrecen para recuperar: el historial de actividad es solo registro.
const SKIP=new Set(['audit']);

const label=key=>(LABELS[key]||[key])[0];
function count(key,n){
  const l=LABELS[key];
  if(!l)return `${n} ${key}`;
  return `${n.toLocaleString('es-CL')} ${n===1?l[1]:l[2]}`;
}

// Igual que storage.js: turnos y asistencias son únicos por persona y fecha.
function identity(key,item){
  if(!item||typeof item!=='object')return JSON.stringify(item);
  if((key==='plans'||key==='executions')&&item.employeeId&&item.date)return `${item.employeeId}|${item.date}`;
  if(item.id!==undefined&&item.id!==null&&item.id!=='')return `id:${item.id}`;
  return JSON.stringify(item);
}

const lists=data=>Object.keys(data&&typeof data==='object'?data:{}).filter(k=>Array.isArray(data[k]));

// Diferencia de conteos entre dos copias (stats de la lista del historial).
function statsDelta(older,newer){
  const keys=new Set([...Object.keys(older||{}),...Object.keys(newer||{})]);
  return [...keys].map(key=>({key,label:label(key),delta:Number(newer?.[key]||0)-Number(older?.[key]||0)}))
    .filter(x=>x.delta&&!SKIP.has(x.key))
    .sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
}

/* Qué hay en la copia que ya no está hoy (borrado después) y cuánto se
   agregó después. Las personas borradas vienen aparte, con todo lo suyo. */
function compare(then,now){
  const keys=[...new Set([...lists(then),...lists(now)])];
  const out={collections:[],people:[]};
  const nowIndex={};
  keys.forEach(key=>{
    const before=Array.isArray(then?.[key])?then[key]:[];
    const after=Array.isArray(now?.[key])?now[key]:[];
    const nowIds=new Set(after.map(item=>identity(key,item)));
    const thenIds=new Set(before.map(item=>identity(key,item)));
    nowIndex[key]=nowIds;
    const missing=before.filter(item=>!nowIds.has(identity(key,item)));
    const added=after.filter(item=>!thenIds.has(identity(key,item))).length;
    out.collections.push({key,label:label(key),then:before.length,now:after.length,missing,added,skip:SKIP.has(key)});
  });
  const gone=(then?.employees||[]).filter(e=>e&&!nowIndex.employees?.has(identity('employees',e)));
  out.people=gone.map(employee=>{
    const related={};
    out.collections.forEach(c=>{
      if(c.key==='employees'||c.skip)return;
      const items=c.missing.filter(item=>item&&(item.employeeId===employee.id||item.replacementId===employee.id));
      if(items.length)related[c.key]=items;
    });
    const total=Object.values(related).reduce((s,l)=>s+l.length,0);
    return {employee,related,total};
  });
  out.collections.sort((a,b)=>b.missing.length-a.missing.length||a.label.localeCompare(b.label));
  out.changed=out.collections.filter(c=>c.missing.length||c.added||c.then!==c.now);
  return out;
}

/* Agrega a `current` (no lo modifica) los elementos de `items`
   ({lista: [elementos]}) que no estén; devuelve {state, added}. */
function restore(current,items){
  const next={...current};
  let added=0;
  Object.entries(items||{}).forEach(([key,list])=>{
    if(SKIP.has(key)||!Array.isArray(list)||!list.length)return;
    const base=Array.isArray(next[key])?next[key].slice():[];
    const ids=new Set(base.map(item=>identity(key,item)));
    list.forEach(item=>{
      const id=identity(key,item);
      if(ids.has(id))return;
      ids.add(id);base.push(JSON.parse(JSON.stringify(item)));added++;
    });
    next[key]=base;
  });
  return {state:next,added};
}

// Lo que hay que recuperar para una persona borrada (ella y lo suyo).
function personItems(person){
  return {employees:[person.employee],...person.related};
}

const api={LABELS,label,count,identity,statsDelta,compare,restore,personItems};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.HistoryCalc=api;
})(typeof window!=='undefined'?window:globalThis);
