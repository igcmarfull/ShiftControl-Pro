/* Vencimientos: cálculo puro (sin DOM). Lo usan expiries.js y las pruebas
   (node src/modules/expiries/expiries-calc.test.js).
   Junta en una lista lo que vence: documentos de la ficha con fecha "Vence" (doc.expires),
   término de contrato del trabajador (employee.contractEnd) y licencias o vacaciones que terminan.
   Para contratos a plazo fijo agrega la regla del Código del Trabajo (art. 159 N°4). */
(function(root){
'use strict';

const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const daysBetween=(a,b)=>Math.round((Date.parse(`${b}T12:00:00Z`)-Date.parse(`${a}T12:00:00Z`))/864e5);
function addDays(iso,n){const d=new Date(`${iso}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const isContract=d=>/contrato/i.test(`${d?.type||''} ${d?.name||''}`);
const isFixedTerm=d=>isContract(d)&&/plazo\s*fijo|temporal|a plazo/i.test(`${d?.name||''} ${d?.note||''}`)||d?.fixedTerm===true;
const dmy=iso=>iso.split('-').reverse().join('-');
const absFrom=a=>a?.start||a?.from||'';
const absTo=a=>a?.end||a?.to||absFrom(a);
const ABS={L:'Licencia',V:'Vacaciones',P:'Permiso',Licencia:'Licencia',Vacaciones:'Vacaciones',Permiso:'Permiso'};

/* Estado según días que faltan: vencido (<0), hoy/semana (≤7), mes (≤30), luego (≤horizon). */
function bucket(days){return days<0?'vencido':days<=7?'semana':days<=30?'mes':'luego'}

/* Regla de plazo fijo: se puede renovar una vez; la segunda renovación, o seguir trabajando después
   del vencimiento, lo deja indefinido. Máximo un año (dos para profesionales o técnicos). */
function fixedTermAdvice(doc,days){
  const renewals=Number(doc?.renewals)||0;
  if(days<0)return 'Si sigue trabajando después del vencimiento, por ley el contrato ya es indefinido (art. 159 N°4).';
  if(renewals>=1)return 'Ya se renovó una vez: una segunda renovación lo deja indefinido por ley (art. 159 N°4). Decide si termina o pasa a indefinido.';
  return 'Se puede renovar una sola vez a plazo fijo (máximo un año en total; dos para profesionales o técnicos). Si no se avisa el término y sigue trabajando, queda indefinido.';
}

/* input = {state, today, horizon=90} → {items[], counts{vencido,semana,mes,luego,total}, missing:[{employeeId,name,doc}]} */
function collect(input){
  const st=input.state||{};
  const today=input.today;
  const horizon=Number(input.horizon)||90;
  const items=[];
  const missing=[];
  (st.employees||[]).filter(e=>e&&e.active!==false).forEach(e=>{
    (e.documents||[]).forEach((d,index)=>{
      if(!d||d.done)return;
      if(!isIso(d.expires)){
        if(isFixedTerm(d))missing.push({employeeId:e.id,name:e.name,doc:d.name||'Contrato'});
        return;
      }
      const days=daysBetween(today,d.expires);
      if(days>horizon)return;
      const contract=isContract(d),fixed=isFixedTerm(d);
      items.push({key:`doc:${e.id}:${index}`,kind:contract?'contrato':'documento',employeeId:e.id,name:e.name||'Trabajador',index,
        title:d.name||d.type||'Documento',type:d.type||'',date:d.expires,days,bucket:bucket(days),
        renewals:Number(d.renewals)||0,fixed,advice:fixed?fixedTermAdvice(d,days):'',
        actions:fixed?['renovar','indefinido','listo']:contract?['renovar','indefinido','listo']:['renovar','listo']});
    });
    if(isIso(e.contractEnd)&&!(e.documents||[]).some(d=>!d?.done&&isContract(d)&&d.expires===e.contractEnd)){
      const days=daysBetween(today,e.contractEnd);
      if(days<=horizon&&!e.contractEndDone)items.push({key:`end:${e.id}`,kind:'contrato',employeeId:e.id,name:e.name||'Trabajador',title:'Término de contrato',type:'Contrato',
        date:e.contractEnd,days,bucket:bucket(days),renewals:0,fixed:true,advice:fixedTermAdvice({},days),actions:['renovar','indefinido','listo']});
    }
  });
  const emps=new Map((st.employees||[]).map(e=>[String(e.id),e]));
  (st.absences||[]).forEach((a,i)=>{
    const end=absTo(a);
    if(!isIso(end)||absFrom(a)>today)return;
    const days=daysBetween(today,end);
    if(days<0||days>14)return;
    const e=emps.get(String(a.employeeId));
    if(!e||e.active===false)return;
    const type=ABS[a.type]||'Ausencia';
    items.push({key:`abs:${a.id||i}`,kind:'ausencia',employeeId:e.id,name:e.name||'Trabajador',title:`${type} termina`,type,date:end,days,bucket:bucket(days),
      advice:type==='Licencia'?`Vuelve el ${dmy(addDays(end,1))} si no presenta otra licencia. Revisa que esté en el rol.`:`Vuelve el ${dmy(addDays(end,1))}. Revisa que esté en el rol.`,
      actions:['rol']});
  });
  // Capacitaciones que vencen (Inducción y capacitaciones, training-calc.js), si el módulo está cargado.
  try{(root.TrainingCalc?.expiring?.(st,today,horizon)||[]).forEach(c=>items.push({key:c.key,kind:'capacitacion',employeeId:c.employeeId,name:c.name,title:c.title,type:'Capacitación',
    date:c.date,days:c.days,bucket:bucket(c.days),advice:c.days<0?'Ya venció: agenda la renovación.':'Agenda la renovación antes de que venza.',actions:['capacitacion']}))}catch(_e){}
  items.sort((a,b)=>a.days-b.days||String(a.name).localeCompare(String(b.name),'es'));
  const counts={vencido:0,semana:0,mes:0,luego:0,total:items.length};
  items.forEach(i=>{counts[i.bucket]++});
  return {items,counts,missing};
}

/* Renovar: nueva fecha; para plazo fijo cuenta renovaciones y avisa si la siguiente lo deja indefinido. */
function renewOutcome(item,newDate){
  if(!isIso(newDate))return {ok:false,error:'Fecha no válida'};
  if(newDate<=item.date)return {ok:false,error:'La nueva fecha debe ser posterior a la actual'};
  if(item.fixed&&item.renewals>=1)return {ok:true,becomesIndefinite:true};
  return {ok:true,becomesIndefinite:false};
}

const api={collect,bucket,fixedTermAdvice,renewOutcome,isFixedTerm,isContract,daysBetween,addDays};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.ExpiriesCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
