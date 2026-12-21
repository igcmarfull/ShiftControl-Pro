(function(){
'use strict';

/* Centro de Control de Efectivo · pestaña «Controlador»: el efectivo que registra el controlador de surtidores
   (informes diarios subidos en Estanques) contra el efectivo esperado de iTam de la isla, día por día del mes.
   Sección de cash-control.js en su propio archivo (se carga antes que él). Es opcional: si este archivo no carga,
   la pestaña no aparece y el resto sigue igual. El cálculo está en cash-controller-calc.js. */
(window.CashControlParts=window.CashControlParts||{}).controlador=function(X){
const {S,esc,money,dmy,card,kpi,monthRange,withArea,dayRows,inArea,MONTHS}=X;
const K=()=>window.CashControllerCalc;
const WD=['dom','lun','mar','mié','jue','vie','sáb'];
const wd=iso=>WD[new Date(`${iso}T12:00:00Z`).getUTCDay()];
const readings=()=>{const s=window.ShiftControlState?.get?.()||window.state||{};return Array.isArray(s.tankReadings)?s.tankReadings:[]};
const signed=n=>n>0?`+${money(n)}`:n<0?`−${money(-n)}`:money(0);

function data(){
  const m=monthRange();
  // Solo la isla: lo sin identificar cuenta como isla (como en el resto del Control de efectivo).
  const lines=S.data.lines.filter(l=>l.operational_date>=m.from&&l.operational_date<=m.to&&inArea(l.employee_id,'isla'));
  const days=S.data.itamImps.map(i=>i.operational_date).filter(d=>d>=m.from&&d<=m.to);
  // Rendido de cada jornada de la isla: Brink's identificado + sobres contados.
  const rendered={};
  try{withArea('isla',()=>dayRows(m)).forEach(d=>{const t=d.res.totals;if(t.expected||t.identified||t.envelopesVerified)rendered[d.date]=(t.identified||0)+(t.envelopesVerified||0)})}catch(_e){}
  const tol=Number((window.ShiftControlState?.get?.()||window.state||{}).settings?.cashControllerTolerance);
  return {m,res:K().compare({reports:readings(),itam:lines.map(l=>({date:l.operational_date,cash:+l.cash})),itamDays:days,rendered,from:m.from,to:m.to,tolerance:tol>=0&&tol<=100000?tol:1000})};
}

const STATUS={ok:['good','Cuadra'],more:['warn','Revisar'],less:['rev','Revisar'],noitam:['none','Falta iTam'],noreport:['none','Falta informe']};
function pumpBars(row){
  if(!row||!row.pumps.length)return '<div class="cc-empty">El informe de ese día no trae el efectivo por surtidor (los informes subidos antes de esta versión no lo guardaban: vuelve a subirlo si lo necesitas).</div>';
  // Si el detalle por surtidor no suma el total del informe (página cortada, por ejemplo), lo que falta va aparte.
  const rest=Math.round((row.controller||0)-row.pumps.reduce((s,p)=>s+p.amount,0));
  const bars=rest>1000?[...row.pumps,{pump:null,amount:rest}]:row.pumps;
  const max=Math.max(...bars.map(p=>p.amount),1);
  return `<div class="cc-cpb">${bars.map(p=>p.pump===null?`<div class="cc-cpr"><span>Sin detalle</span><i><b style="width:${Math.max(2,Math.round(p.amount/max*100))}%;opacity:.35"></b></i><em>${money(p.amount)}</em></div>`:`<div class="cc-cpr"><span>Surtidor ${esc(p.pump)}</span><i><b style="width:${Math.max(2,Math.round(p.amount/max*100))}%"></b></i><em>${money(p.amount)}</em></div>`).join('')}</div>`;
}

function controladorView(){
  if(!K())return card('Controlador','', '<div class="cc-empty">No se cargó la comparación. Recarga la página.</div>');
  const {m,res}=data(),t=res.totals,monthName=MONTHS[+m.from.slice(5,7)-1];
  if(!res.rows.length)return card('Efectivo: controlador contra iTam','',`<div class="cc-empty">Sin informes del controlador ni reportes iTam en ${esc(monthName)}. Sube el informe diario en Estanques (o en «Subir lo del día») e importa el reporte iTam.</div>`);
  const kp=`<div class="cc-kp">
    ${kpi(`Efectivo según el controlador · ${esc(monthName)}`,money(t.controller),`<span class="cc-dl">${t.days} día(s) con los dos</span>`)}
    ${kpi(`Efectivo según iTam · ${esc(monthName)}`,money(t.itam),`<span class="cc-dl">isla, mismos días</span>`)}
    ${kpi('Diferencia',signed(t.diff),`<span class="cc-dl ${t.more+t.less?'warn':'up'}">${t.more+t.less?`${t.more+t.less} día(s) con diferencia`:'✓ Todos los días cuadran'}</span>`,'',t.more+t.less?'warn':'')}</div>`;
  const w=res.worst;
  const alert=w?`<div class="cc-note warn"><b>${dmy(w.date)}: ${w.diff>0?`el controlador marca ${money(w.diff)} más en efectivo que iTam`:`iTam marca ${money(-w.diff)} más en efectivo que el controlador`}.</b>
    ${w.diff>0?' Se vendió combustible en efectivo que no aparece en iTam: ¿una venta sin registrar o un ticket anulado?':' Suele ser otra venta en efectivo de la isla (lubricantes, por ejemplo) o un ticket de otro día.'}
    <button class="cc-lnk" data-cc="ctl-day" data-date="${esc(w.date)}">Ver la jornada</button></div>`:'';
  const pick=S.ctlDay&&res.rows.find(r=>r.date===S.ctlDay)||res.rows.filter(r=>r.controller!==null).slice(-1)[0];
  const body=res.rows.slice().reverse().map(r=>{
    const [tone,label]=STATUS[r.status];
    const dash=v=>v===null?'<span class="cc-faint">—</span>':money(v);
    const diff=r.diff===null?'<span class="cc-faint">—</span>':r.status==='ok'?money(0):`<b class="cc-ctl-${r.diff>0?'up':'down'}">${signed(r.diff)}</b>`;
    return `<tr class="cc-wrow${pick&&pick.date===r.date?' on':''}${r.status==='more'||r.status==='less'?' cc-ctl-bad':''}" data-cc="ctl-pick" data-date="${esc(r.date)}" tabindex="0"><td><b>${dmy(r.date).slice(0,5)}</b> ${wd(r.date)}${r.reports>1?`<small>${r.reports} períodos</small>`:''}</td>
      <td class="n">${dash(r.controller)}</td><td class="n">${dash(r.itam)}</td><td class="n">${diff}</td><td class="n cc-hide-m">${dash(r.rendered)}</td><td><span class="cc-st ${tone}">${label}</span></td></tr>`;
  }).join('');
  const table=`<div class="cc-tw"><table class="cc-t"><thead><tr><th>Día</th><th class="n">Controlador</th><th class="n">iTam</th><th class="n">Diferencia</th><th class="n cc-hide-m">Rendido (Brink's y sobres)</th><th>Estado</th></tr></thead><tbody>${body}</tbody></table></div>
    <p class="cc-mini">El controlador da el efectivo de cada surtidor por período (no la hora de cada venta) e iTam, el de cada persona: la diferencia es del día, no de un turno. Nunca se marca como falta de nadie: es un aviso para revisar. Toca un día para ver su efectivo por surtidor.</p>`;
  return `${kp}${alert}${card('Efectivo: controlador contra iTam','Efectivo de los informes del controlador (Estanques) contra el efectivo esperado de iTam de la isla, por jornada.',table)}
    ${pick?card(`Efectivo por surtidor · ${dmy(pick.date)}`,pick.controller!==null?`Total del controlador: ${money(pick.controller)}${pick.itam!==null?` · iTam: ${money(pick.itam)}`:''}`:'',pumpBars(pick)):''}`;
}
function ctlClick(el){
  const a=el.dataset.cc;
  if(a==='ctl-pick'){S.ctlDay=el.dataset.date;X.render();return true}
  if(a==='ctl-day'){S.mode='day';S.date=el.dataset.date;S.tab='trabajadoras';X.load();return true}
  return false;
}
return {controladorView,ctlClick};
};
})();
