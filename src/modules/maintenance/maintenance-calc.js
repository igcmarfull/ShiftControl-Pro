/* Mantenciones y vencimientos de la estación: cálculos sin DOM ni red, para
   probarlos con node (ver maintenance-calc.test.js). Fechas ISO AAAA-MM-DD;
   la frecuencia se guarda en meses (0 = una sola vez). */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const isIso=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));
const SOON_DAYS=30;

// Lista sugerida para partir: el administrador ajusta frecuencias y fechas.
const SUGGESTED=Object.freeze([
  {name:'Extintores',category:'Seguridad',frequencyMonths:12},
  {name:'Calibración de surtidores',category:'Combustible',frequencyMonths:12},
  {name:'Prueba de hermeticidad de estanques',category:'Combustible',frequencyMonths:60},
  {name:'Limpieza de estanques',category:'Combustible',frequencyMonths:12},
  {name:'Inspección SEC',category:'Combustible',frequencyMonths:12},
  {name:'Fumigación y control de plagas',category:'Sanitario',frequencyMonths:3},
  {name:'Mantención generador',category:'Eléctrico',frequencyMonths:6},
  {name:'Revisión instalación eléctrica',category:'Eléctrico',frequencyMonths:12},
  {name:'Seguro de incendio y responsabilidad civil',category:'Administrativo',frequencyMonths:12}
]);
const CATEGORIES=Object.freeze(['Combustible','Seguridad','Eléctrico','Sanitario','Administrativo','Otro']);
const FREQUENCIES=Object.freeze([[1,'Mensual'],[3,'Trimestral'],[6,'Semestral'],[12,'Anual'],[24,'Cada 2 años'],[36,'Cada 3 años'],[60,'Cada 5 años'],[0,'Una vez']]);

function frequencyLabel(months){
  const found=FREQUENCIES.find(([m])=>m===Number(months));
  return found?found[1]:`Cada ${Number(months)||0} meses`;
}

// Suma meses respetando fin de mes (31-01 + 1 mes = 28/29-02).
function addMonths(iso,months){
  if(!isIso(iso))return '';
  const [y,m,d]=iso.split('-').map(Number);
  const total=(m-1)+Number(months||0);
  const year=y+Math.floor(total/12),month=((total%12)+12)%12;
  const last=new Date(year,month+1,0).getDate();
  return `${year}-${pad(month+1)}-${pad(Math.min(d,last))}`;
}

function daysBetween(fromIso,toIso){
  return Math.round((new Date(`${toIso}T12:00:00`)-new Date(`${fromIso}T12:00:00`))/86400000);
}

// Próximo vencimiento: el indicado a mano o el último + la frecuencia.
function nextDue(item){
  if(isIso(item?.nextDue))return item.nextDue;
  if(isIso(item?.lastDone)&&Number(item?.frequencyMonths)>0)return addMonths(item.lastDone,item.frequencyMonths);
  return '';
}

function status(item,today){
  const due=nextDue(item);
  if(!due)return {key:'sin_fecha',label:'Sin fecha',days:null,due:''};
  const days=daysBetween(today,due);
  if(days<0)return {key:'vencido',label:'Vencido',days,due};
  if(days<=SOON_DAYS)return {key:'por_vencer',label:'Por vencer',days,due};
  return {key:'al_dia',label:'Al día',days,due};
}

function dueText(st){
  if(st.days===null)return 'Falta indicar la fecha';
  if(st.days<0)return st.days===-1?'Venció ayer':`Venció hace ${-st.days} días`;
  if(st.days===0)return 'Vence hoy';
  if(st.days===1)return 'Vence mañana';
  return `En ${st.days} días`;
}

// Al marcarla hecha: queda la fecha y se calcula el próximo vencimiento.
function markDone(item,doneIso){
  const freq=Number(item?.frequencyMonths)||0;
  return {lastDone:doneIso,nextDue:freq>0?addMonths(doneIso,freq):''};
}

// Orden: vencidos, por vencer, sin fecha, al día; dentro, por fecha.
function sorted(items,today){
  const rank={vencido:0,por_vencer:1,sin_fecha:2,al_dia:3};
  return (items||[]).slice().sort((a,b)=>{
    const sa=status(a,today),sb=status(b,today);
    return rank[sa.key]-rank[sb.key]||String(sa.due||'9').localeCompare(String(sb.due||'9'))||String(a.name).localeCompare(String(b.name));
  });
}

// Vencimientos de los próximos n meses (incluye el mes de hoy y lo vencido
// queda en el primer mes). Repite los ítems periódicos dentro del rango.
function timeline(items,today,months=12){
  const start=today.slice(0,7);
  const keys=Array.from({length:months},(_,i)=>addMonths(`${start}-01`,i).slice(0,7));
  const buckets=keys.map(key=>({month:key,items:[]}));
  (items||[]).forEach(item=>{
    let due=nextDue(item);
    const freq=Number(item.frequencyMonths)||0;
    let guard=0;
    while(due&&guard++<60){
      const key=due.slice(0,7)<start?start:due.slice(0,7);
      const index=keys.indexOf(key);
      if(index<0)break;
      buckets[index].items.push({item,due,overdue:due<today});
      if(!freq)break;
      due=addMonths(due,freq);
    }
  });
  return buckets;
}

function summary(items,today){
  const out={vencido:0,por_vencer:0,al_dia:0,sin_fecha:0,total:(items||[]).length};
  (items||[]).forEach(item=>{out[status(item,today).key]++});
  return out;
}

const api={SUGGESTED,CATEGORIES,FREQUENCIES,SOON_DAYS,frequencyLabel,addMonths,daysBetween,nextDue,status,dueText,markDone,sorted,timeline,summary};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.MaintenanceCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
