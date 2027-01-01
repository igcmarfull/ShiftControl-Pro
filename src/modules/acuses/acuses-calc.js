/* Acuses de recibo en el portal, sin tablas nuevas: van como avisos del portal (portal_items «notice», dirigidos a
   una sola persona) y la confirmación vuelve en portal_acks (hora del servidor).
   - Rol del mes: ref «rol:AAAA-MM:<trabajadora>:<huella>». La huella cambia si cambian sus turnos: así se sabe si lo
     que confirmó sigue siendo su rol vigente.
   - Liquidación: ref «liq:AAAA-MM:<trabajadora>». «Recibí mi liquidación».
   Registro propio de liquidaciones (entrega y firma en papel) en state.payslips[AAAA-MM][trabajadora]. */
(function(root){
'use strict';

const MESES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const DIAS=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
const pad=n=>String(n).padStart(2,'0');
const diasMes=ym=>new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7)),0)).getUTCDate();
const mesTexto=ym=>`${MESES[Number(ym.slice(5,7))-1]} ${ym.slice(0,4)}`;
const NOMBRE={A:'Noche',B:'Mañana',C:'Tarde',D:'Libre',V:'Vacaciones',L:'Licencia',P:'Permiso',X:'Ausencia'};
const CODIGO={Licencia:'L',Vacaciones:'V',Permiso:'P',Ausente:'X',Ausencia:'X'};

// Turnos de una persona en el mes: [{d:'AAAA-MM-DD', c:'B', h:'07:00–15:00'}] (solo los días que tienen algo)
function turnosMes(plans,employeeId,ym){
  const out=[];
  (plans||[]).forEach(p=>{
    if(!p||p.employeeId!==employeeId||String(p.date||'').slice(0,7)!==ym)return;
    const c=CODIGO[p.code]||p.code;if(!c)return;
    out.push({d:p.date,c,h:p.horario||''});
  });
  return out.sort((a,b)=>a.d<b.d?-1:1);
}
// Huella corta de los turnos (cambia si cambia cualquier día o horario)
function huella(turnos){
  let h=5381;const s=turnos.map(t=>`${t.d}${t.c}${t.h}`).join('|');
  for(let i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))>>>0;
  return h.toString(36);
}
const rolRef=(ym,employeeId,h)=>`rol:${ym}:${employeeId}:${h}`;
const liqRef=(ym,employeeId)=>`liq:${ym}:${employeeId}`;

// Texto que ve la trabajadora: un día por línea. horas = {A,B,C} de la configuración.
function rolTexto(turnos,ym,horas={}){
  const por=new Map(turnos.map(t=>[t.d,t]));
  const lineas=[];
  for(let d=1;d<=diasMes(ym);d++){
    const iso=`${ym}-${pad(d)}`,t=por.get(iso);if(!t)continue;
    const wd=DIAS[new Date(`${iso}T12:00:00Z`).getUTCDay()];
    const h=t.h||(['A','B','C'].includes(t.c)?horas[t.c]||'':'');
    lineas.push(`${wd} ${pad(d)}: ${NOMBRE[t.c]||t.c}${h?` ${h}`:''}${t.h?' (turno corto)':''}`);
  }
  const trab=turnos.filter(t=>['A','B','C'].includes(t.c)).length;
  return `Estos son tus turnos de ${mesTexto(ym)} (${trab} ${trab===1?'turno':'turnos'}). La noche se anota el día en que sales.\n\n${lineas.join('\n')}\n\nSi ves algún error, avísale a tu jefatura antes de confirmar.`;
}
function avisoRol(employee,plans,ym,horas){
  const turnos=turnosMes(plans,employee.id,ym);
  const h=huella(turnos);
  return {kind:'notice',ref:rolRef(ym,employee.id,h),employee_id:String(employee.id),title:`Tu rol de ${mesTexto(ym)}`,
    body:rolTexto(turnos,ym,horas).slice(0,2000),data:{tipo:'rol',mes:ym,huella:h},ack_required:true,active:true};
}

/* Estado del rol por persona. items: Map ref → {id, active, acks:[{employee_id, acked_at}]} (portal.items('notice')).
   estado: 'confirmado' (vio su rol vigente) · 'pendiente' (enviado, sin confirmar) · 'cambio' (se le envió, pero su rol
   cambió después) · 'sin-enviar' · 'sin-turnos' */
function estadoRol(employees,plans,ym,items){
  return (employees||[]).map(e=>{
    const turnos=turnosMes(plans,e.id,ym);
    if(!turnos.length)return {employee:e,estado:'sin-turnos'};
    const h=huella(turnos),pref=`rol:${ym}:${e.id}:`;
    let vigente=null,viejo=null,viejoAck=null;
    (items?[...items.entries()]:[]).forEach(([ref,it])=>{
      if(!ref.startsWith(pref))return;
      if(ref===pref+h)vigente=it;else{viejo=it;const a=(it.acks||[]).find(x=>String(x.employee_id)===String(e.id));if(a)viejoAck=a.acked_at}
    });
    if(vigente){const a=(vigente.acks||[]).find(x=>String(x.employee_id)===String(e.id));return a?{employee:e,estado:'confirmado',at:a.acked_at,huella:h}:{employee:e,estado:'pendiente',huella:h}}
    if(viejo)return {employee:e,estado:'cambio',at:viejoAck,huella:h};
    return {employee:e,estado:'sin-enviar',huella:h};
  });
}
// Avisos viejos de la persona en ese mes (para archivarlos al enviar el rol nuevo)
function refsViejas(items,ym,employeeId,h){
  const pref=`rol:${ym}:${employeeId}:`;
  return (items?[...items.keys()]:[]).filter(r=>r.startsWith(pref)&&r!==pref+h&&items.get(r).active!==false);
}

/* ---------------------------------------------------------------- liquidaciones */
const money=n=>'$'+Math.round(Number(n)||0).toLocaleString('es-CL');
function avisoLiquidacion(employee,ym,liquido){
  const monto=Number(liquido)>0?` Líquido a pagar: ${money(liquido)}.`:'';
  return {kind:'notice',ref:liqRef(ym,employee.id),employee_id:String(employee.id),title:`Tu liquidación de ${mesTexto(ym)}`,
    body:`Tu liquidación de sueldo de ${mesTexto(ym)} está lista.${monto} Confirma cuando la tengas en tus manos (en papel o por correo). Si algo no te cuadra, avísale a administración.`,
    data:{tipo:'liquidacion',mes:ym},ack_required:true,active:true};
}
/* Fila por persona: reg = state.payslips[ym][id] = {entregada:'AAAA-MM-DD', firmaPapel:true, liquido:n, enviada:'ISO'};
   ack = fecha de «Recibí mi liquidación» en el portal. */
function filaLiquidacion(employee,reg,ack){
  reg=reg||{};
  const firmada=Boolean(reg.firmaPapel||ack);
  const estado=firmada?'firmada':reg.entregada?'entregada':reg.enviada?'enviada':'pendiente';
  return {employee,entregada:reg.entregada||'',firmaPapel:Boolean(reg.firmaPapel),portal:ack||'',enviada:reg.enviada||'',liquido:reg.liquido??'',firmada,estado};
}
function resumenLiquidaciones(filas){
  const n=filas.length;
  return {total:n,entregadas:filas.filter(f=>f.entregada||f.firmada).length,firmadas:filas.filter(f=>f.firmada).length,
    pendientes:filas.filter(f=>!f.firmada).map(f=>f.employee.name)};
}
// Mes de la liquidación que toca entregar: la del mes anterior
function mesAnterior(isoHoy){const y=Number(isoHoy.slice(0,4)),m=Number(isoHoy.slice(5,7));return m===1?`${y-1}-12`:`${y}-${pad(m-1)}`}

const api={turnosMes,huella,rolRef,liqRef,rolTexto,avisoRol,estadoRol,refsViejas,avisoLiquidacion,filaLiquidacion,resumenLiquidaciones,mesAnterior,mesTexto};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.AcusesCalc=api;
})(typeof window!=='undefined'?window:globalThis);
