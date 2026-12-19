/* Cierre de mes guiado: revisa si falta algo antes de cerrar un mes. Sin DOM
   ni red, para probarlo con node (month-close-calc.test.js).
   Cada revisión devuelve {key, tone, title, detail, action}. tone:
   'ok' (listo), 'bad' (bloquea el cierre) o 'warn' (aviso que no bloquea). */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const money=v=>'$'+Math.round(num(v)).toLocaleString('es-CL');
const dm=iso=>iso?`${iso.slice(8,10)}-${iso.slice(5,7)}`:'';
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
const WORK=['A','B','C'];
const DONE_STATUS=['Presente','Atrasado','Ausente','Licencia','Vacaciones','Permiso'];

function bounds(month){
  const [y,m]=month.split('-').map(Number);
  const days=new Date(y,m,0).getDate();
  return {from:`${month}-01`,to:`${month}-${pad(days)}`,days};
}
function daysOf(month,until){
  const {from,to}=bounds(month),end=until&&until<to?until:to,out=[];
  for(let d=new Date(`${from}T12:00:00`);;d.setDate(d.getDate()+1)){
    const iso=`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
    if(iso>end)break;
    out.push(iso);
  }
  return from<=end?out:[];
}
const activeEmployee=e=>e&&e.active!==false&&String(e.active)!=='false';
const inMonth=(d,month)=>isIso(d)&&d.slice(0,7)===month;

// Turnos de trabajo planificados (A, B o C) hasta ayer sin asistencia anotada.
function unregistered(state,month,today){
  const emps=new Map((state.employees||[]).filter(activeEmployee).map(e=>[e.id,e]));
  const done=new Set((state.executions||[]).filter(x=>DONE_STATUS.includes(x.status)).map(x=>`${x.employeeId}|${x.date}`));
  return (state.plans||[])
    .filter(p=>inMonth(p.date,month)&&p.date<today&&WORK.includes(String(p.code||'').toUpperCase())&&emps.has(p.employeeId)&&!done.has(`${p.employeeId}|${p.date}`))
    .map(p=>({employeeId:p.employeeId,name:emps.get(p.employeeId).name||'Trabajador',date:p.date,code:String(p.code).toUpperCase()}))
    .sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name));
}

function checks({state,month,today,fuelDays,closed}){
  const s=state||{},out=[];
  const {to}=bounds(month);
  const lastDay=today&&today<=to?null:to; // null: mes en curso
  const until=lastDay||today;

  // 1. Asistencia
  const miss=unregistered(s,month,today);
  out.push(miss.length?{key:'attendance',tone:'bad',title:`${plural(miss.length,'turno sin registrar','turnos sin registrar')}`,
    detail:miss.slice(0,2).map(x=>`${x.name} ${dm(x.date)} ${x.code}`).join(' · ')+(miss.length>2?` · y ${miss.length-2} más`:''),action:'attendance',items:miss}
    :{key:'attendance',tone:'ok',title:'Turnos registrados',detail:lastDay?'Todos los turnos del mes tienen asistencia anotada':'Los turnos hasta ayer tienen asistencia anotada'});

  // 2. Solicitudes pendientes que tocan el mes
  const reqs=(s.requests||[]).filter(r=>r.status==='pendiente'&&(r.from||'')<=to&&(r.to||r.from||'')>=`${month}-01`);
  if(reqs.length){
    const vac=reqs.filter(r=>r.type==='Vacaciones').length,swap=reqs.filter(r=>r.type==='Cambio de turno').length,perm=reqs.length-vac-swap;
    out.push({key:'requests',tone:'bad',title:plural(reqs.length,'solicitud pendiente','solicitudes pendientes'),detail:[vac&&plural(vac,'vacaciones','vacaciones'),perm&&plural(perm,'permiso','permisos'),swap&&plural(swap,'cambio de turno','cambios de turno')].filter(Boolean).join(' · '),action:'requests'});
  }else out.push({key:'requests',tone:'ok',title:'Solicitudes',detail:'Ninguna pendiente para este mes'});

  // 3. Litros en Comisiones (null: no se pudo consultar)
  if(fuelDays!==null&&fuelDays!==undefined){
    const loaded=new Set(fuelDays);
    const missing=daysOf(month,lastDay||prevDay(today)).filter(d=>!loaded.has(d));
    out.push(missing.length?{key:'fuel',tone:'warn',title:`Comisiones: ${plural(missing.length,'día sin litros','días sin litros')}`,detail:missing.length<=4?`Falta ${missing.map(dm).join(', ')}`:missing.length===daysOf(month).indexOf(missing[missing.length-1])-daysOf(month).indexOf(missing[0])+1?`Faltan todos los días del ${dm(missing[0])} al ${dm(missing[missing.length-1])}`:`Faltan ${missing.slice(0,3).map(dm).join(', ')} y ${missing.length-3} más`,action:'fuel'}
      :{key:'fuel',tone:'ok',title:'Litros en Comisiones',detail:'Todos los días tienen litros cargados'});
  }

  // 4. Varillajes (si hay estanques)
  const tanks=s.settings?.fuelTanks||[];
  if(tanks.length){
    const days=daysOf(month,until);
    const withReading=new Set((s.tankReadings||[]).filter(r=>r.kind==='varillaje'&&inMonth(r.date,month)).map(r=>`${r.tankId}|${r.date}`));
    const gaps=tanks.map(t=>({name:t.name,days:days.filter(d=>!withReading.has(`${t.id}|${d}`)).length})).filter(x=>x.days>0);
    out.push(gaps.length?{key:'tanks',tone:'warn',title:'Días sin varillaje',detail:gaps.map(x=>`${x.name}: ${x.days}`).join(' · '),action:'tanks'}
      :{key:'tanks',tone:'ok',title:'Varillajes',detail:`Todos los días tienen varillaje de ${plural(tanks.length,'estanque','los estanques')}`});
  }

  // 5. Faltantes sin resolver
  const open=(s.cashShortages||[]).filter(x=>inMonth(x.date,month)&&['Pendiente','En revisión'].includes(x.status));
  if(open.length){
    const names=[...new Set(open.map(x=>(s.employees||[]).find(e=>e.id===x.employeeId)?.name).filter(Boolean))];
    out.push({key:'shortages',tone:'warn',title:plural(open.length,'faltante de caja sin resolver','faltantes de caja sin resolver'),detail:`${money(open.reduce((t,x)=>t+num(x.amount),0))}${names.length?` · ${names.slice(0,2).join(' y ')}${names.length>2?' y otros':''}`:''}`,action:'shortages'});
  }else out.push({key:'shortages',tone:'ok',title:'Faltantes de caja',detail:'Ninguno pendiente de resolver'});

  // 6. Jornadas adicionales
  const add=(s.additional||[]).filter(x=>inMonth(x.date,month));
  out.push({key:'additional',tone:'ok',title:'Jornadas adicionales',detail:add.length?`${add.length} en el mes · ${money(add.reduce((t,x)=>t+num(x.amount),0))}${add.some(x=>x.paid!=='Pagado')?` · ${add.filter(x=>x.paid!=='Pagado').length} por pagar`:''}`:'Ninguna en el mes'});

  // 7. Facturas esperando aprobación
  const waiting=(s.invoices||[]).filter(i=>inMonth(i.fechaEmision,month)&&String(i.aprobacion||'aprobada')!=='aprobada'&&String(i.aprobacion)!=='rechazada');
  out.push(waiting.length?{key:'invoices',tone:'warn',title:plural(waiting.length,'factura esperando aprobación','facturas esperando aprobación'),detail:money(waiting.reduce((t,i)=>t+num(i.montoTotal),0)),action:'invoices'}
    :{key:'invoices',tone:'ok',title:'Facturas del mes',detail:'Ninguna esperando aprobación'});

  return {items:out,bad:out.filter(x=>x.tone==='bad').length,warn:out.filter(x=>x.tone==='warn').length,ok:out.filter(x=>x.tone==='ok').length,inProgress:!lastDay,closed:Boolean(closed)};
}
function prevDay(iso){const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()-1);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}

// Mes que conviene cerrar: hasta el día 10 el anterior, después el actual.
function suggestedMonth(today){
  const [y,m,d]=today.split('-').map(Number);
  if(d>10)return today.slice(0,7);
  const p=new Date(y,m-2,1);
  return `${p.getFullYear()}-${pad(p.getMonth()+1)}`;
}

const api={bounds,daysOf,unregistered,checks,suggestedMonth};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.MonthCloseCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
