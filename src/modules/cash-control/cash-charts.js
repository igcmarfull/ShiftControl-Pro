/* Gráficos del Centro de Control de Efectivo: SVG dibujado desde los datos (sin librerías).
   Cada marca lleva data-tip con su detalle; el tooltip lo maneja cash-control.js.
   Colores por rol (variables CSS de .cc-root): --cc-s1 esperado/iTam, --cc-s2 Brink's, --cc-s3 sobres;
   estados reservados --cc-good, --cc-warn, --cc-crit y --cc-neutral, siempre con texto o ícono al lado. */
(function(root){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>(n<0?'-$':'$')+Math.abs(Math.round(Number(n)||0)).toLocaleString('es-CL');
const short=n=>{const a=Math.abs(n),s=n<0?'-':'';if(a>=1e6)return `${s}$${(a/1e6).toLocaleString('es-CL',{maximumFractionDigits:1})} M`;if(a>=1e3)return `${s}$${Math.round(a/1e3)} mil`;return money(n)};
const steps=[1e4,2e4,5e4,1e5,2e5,5e5,1e6,2e6,5e6,1e7,2e7,5e7,1e8];
const niceStep=max=>steps.find(s=>max/s<=4)||1e8;
const empty=text=>`<div class="cc-empty">${esc(text)}</div>`;

/* Flujo del efectivo esperado: a dónde fue lo que iTam dice que entró en efectivo. Una barra segmentada. */
function flow(t){
  if(!t.expected&&!t.brinksTotal)return empty('Sin información para el período. Importa el reporte iTam y el historial Brink\'s.');
  const pend=Math.max(0,t.expected-t.identified-t.envelopesVerified-t.adjustments);
  const parts=[
    {k:'Brink\'s directo identificado',v:t.identified,c:'var(--cc-s2)'},
    {k:'Sobres del buzón verificados',v:t.envelopesVerified,c:'var(--cc-s3)'},
    {k:'Ajustes aprobados',v:t.adjustments,c:'var(--cc-s1)'},
    {k:'Sin rendición asociada',v:pend,c:'var(--cc-neutral)',hatch:true}
  ].filter(p=>p.v>0);
  const over=Math.max(0,t.identified+t.envelopesVerified+t.adjustments-t.expected);
  const total=parts.reduce((s,p)=>s+p.v,0)||1;
  const bar=parts.map(p=>`<span class="cc-fseg${p.hatch?' hatch':''}" style="flex:${p.v/total};background:${p.c}" data-tip="${esc(p.k)}: ${money(p.v)} (${Math.round(p.v/total*100)} %)"></span>`).join('');
  const leg=parts.map(p=>`<div class="cc-fleg"><i style="background:${p.c}" class="${p.hatch?'hatch':''}"></i><span>${esc(p.k)}</span><b>${money(p.v)}</b></div>`).join('');
  return `<div class="cc-flow">
    <div class="cc-fhead"><div><small>Efectivo esperado iTam</small><b>${money(t.expected)}</b></div><span class="cc-farrow" aria-hidden="true">→</span>
      <div><small>Rendido (Brink's + sobres)</small><b>${money(t.identified+t.envelopesVerified)}</b></div></div>
    <div class="cc-fbar" role="img" aria-label="Destino del efectivo esperado">${bar}</div>
    <div class="cc-flegs">${leg}</div>
    <div class="cc-fside">
      <span>Brink's sin atribuir <b>${money(t.unattributed)}</b></span>
      <span>Transferencias de custodia <b>${money(t.custodyTransfers)}</b> <em>(no suman como rendición)</em></span>
      ${t.envelopesPending?`<span>Sobres sin verificar <b>${money(t.envelopesPending)}</b></span>`:''}
      ${over?`<span>Rendido sobre lo esperado <b>${money(over)}</b></span>`:''}
    </div></div>`;
}

/* Barras agrupadas horizontales: esperado vs rendido por trabajadora. */
function grouped(rows,nameOf,{limit=14}={}){
  const data=rows.filter(r=>r.expected||r.brinks||r.envelopes).slice().sort((a,b)=>b.expected-a.expected).slice(0,limit);
  if(!data.length)return empty('Sin trabajadoras identificadas en el período.');
  const max=Math.max(...data.map(r=>Math.max(r.expected,r.brinks+r.envelopes)),1);
  const rowsHtml=data.map(r=>{
    const rend=r.brinks+r.envelopes,w=v=>Math.max(v>0?0.6:0,v/max*100);
    return `<button type="button" class="cc-gr" data-cc="worker" data-id="${esc(r.employeeId)}">
      <span class="cc-grn">${esc(nameOf(r.employeeId))}</span>
      <span class="cc-grb">
        <i class="b1" style="width:${w(r.expected)}%" data-tip="${esc(nameOf(r.employeeId))} · Esperado iTam: ${money(r.expected)}"></i>
        <i class="b2" style="width:${w(rend)}%" data-tip="${esc(nameOf(r.employeeId))} · Rendido: ${money(rend)} (Brink's ${money(r.brinks)} + sobres ${money(r.envelopes)})"></i>
      </span>
      <span class="cc-grv">${short(r.expected)}<em>${short(rend)}</em></span></button>`;
  }).join('');
  return `<div class="cc-leg"><span><i style="background:var(--cc-s1)"></i>Esperado iTam</span><span><i style="background:var(--cc-s2)"></i>Rendido (Brink's + sobres)</span></div>
    <div class="cc-grs">${rowsHtml}</div>${rows.length>limit?`<div class="cc-mini">Se muestran las ${limit} con más efectivo esperado. La tabla de abajo tiene todas.</div>`:''}`;
}

/* Historial de diferencias por jornada: barras sobre/bajo cero. Las jornadas pendientes no muestran faltante. */
function history(days){
  const data=days.filter(d=>d.state!=='sin_informacion');
  if(!data.length)return empty('Aún no hay jornadas con información en el mes.');
  const W=760,H=230,L=64,R=10,T=12,B=28,iw=W-L-R,ih=H-T-B;
  const vals=days.map(d=>d.state==='sin_informacion'?0:d.difference);
  const amax=Math.max(1,...vals.map(Math.abs)),step=niceStep(amax),top=Math.ceil(amax/step)*step;
  const y=v=>T+ih/2-v/top*(ih/2),bw=Math.max(4,iw/days.length-4);
  const grid=[-top,-top/2,0,top/2,top].map(v=>`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" class="${v===0?'cc-axis':'cc-grid'}"/><text x="${L-8}" y="${y(v)+4}" text-anchor="end" class="cc-tick">${short(v)}</text>`).join('');
  const bars=days.map((d,i)=>{
    const x=L+i*(iw/days.length)+2,label=d.date.slice(8);
    const tick=(i%(days.length>16?3:1)===0)?`<text x="${x+bw/2}" y="${H-8}" text-anchor="middle" class="cc-tick">${label}</text>`:'';
    if(d.state==='sin_informacion')return tick;
    const v=d.difference,h=Math.max(v?2:0,Math.abs(y(v)-y(0)));
    const cls=d.state==='cerrada'||d.state==='cuadrada'?(v===0?'good':v>0?'crit':'warn'):'pend';
    const yy=v>=0?y(0)-h:y(0);
    const tip=`${d.date.split('-').reverse().join('-')} · ${d.label} · Diferencia ${money(v)}${cls==='pend'?' (preliminar)':''}`;
    return `${tick}<rect x="${x}" y="${yy}" width="${bw}" height="${h||2}" rx="2" class="cc-hb ${cls}" data-tip="${esc(tip)}" data-cc="day" data-date="${d.date}"/>
      <rect x="${x-2}" y="${T}" width="${bw+4}" height="${ih}" fill="transparent" data-tip="${esc(tip)}" data-cc="day" data-date="${d.date}"/>`;
  }).join('');
  return `<div class="cc-leg"><span><i class="pend"></i>Preliminar (pendiente)</span><span><i class="crit"></i>Faltante confirmado</span><span><i class="warn"></i>Sobrante confirmado</span></div>
    <svg viewBox="0 0 ${W} ${H}" class="cc-svg" role="img" aria-label="Diferencia de efectivo por jornada">${grid}${bars}</svg>`;
}

/* Ventas por medio de pago: barras horizontales de un solo tono, ordenadas. */
function methods(byMethod){
  const data=Object.entries(byMethod||{}).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);
  if(!data.length)return empty('Sin ventas importadas en el período.');
  const total=data.reduce((s,[,v])=>s+v,0),max=data[0][1];
  return `<div class="cc-mts">${data.map(([k,v])=>`<div class="cc-mt" data-tip="${esc(k)}: ${money(v)} (${(v/total*100).toLocaleString('es-CL',{maximumFractionDigits:1})} %)">
    <span>${esc(k)}</span><span class="cc-mtb"><i style="width:${v/max*100}%"></i></span><b>${short(v)}</b><em>${Math.round(v/total*100)} %</em></div>`).join('')}</div>
    <div class="cc-mini">Total ventas ${money(total)}. El efectivo es el único medio que se rinde en Brink's o en el buzón.</div>`;
}

const STATUS={pendiente:['pend','◷','Pendiente'],faltante:['crit','▲','Faltante'],sobrante:['warn','▼','Sobrante'],cuadrada:['good','✓','Cuadrada']};
/* Ranking de diferencias: magnitud por trabajadora, con su estado escrito al lado. */
function ranking(rows,nameOf,{limit=10}={}){
  const data=rows.filter(r=>r.difference!==0).slice(0,limit);
  if(!data.length)return empty(rows.length?'Ninguna trabajadora tiene diferencia en el período.':'Sin trabajadoras identificadas en el período.');
  const max=Math.max(...data.map(r=>Math.abs(r.difference)),1);
  return `<div class="cc-rks">${data.map(r=>{const [cls,ic,lab]=STATUS[r.status]||STATUS.pendiente;
    return `<button type="button" class="cc-rk" data-cc="worker" data-id="${esc(r.employeeId)}" data-tip="${esc(nameOf(r.employeeId))}: ${money(r.difference)} · ${lab}${r.reasons.length?' · '+esc(r.reasons[0]):''}">
      <span class="cc-rkn">${esc(nameOf(r.employeeId))}</span><span class="cc-rkb"><i class="${cls}" style="width:${Math.abs(r.difference)/max*100}%"></i></span>
      <b>${money(r.difference)}</b><span class="cc-st ${cls}">${ic} ${lab}</span></button>`}).join('')}</div>`;
}

/* Saldo en custodia en el tiempo: línea escalonada. */
function custody(series,{from,to}={}){
  const data=(series||[]).filter(p=>(!to||p.date<=to));
  if(!data.length)return empty('Sin movimientos de custodia. Registra el saldo inicial y los sobres recibidos.');
  const W=760,H=200,L=64,R=14,T=14,B=28,iw=W-L-R,ih=H-T-B;
  const start=from&&data[0].date<from?from:data[0].date,end=to||data[data.length-1].date;
  const dn=s=>Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10))/864e5;
  const span=Math.max(1,dn(end)-dn(start));
  const before=data.filter(p=>p.date<start).pop();
  const pts=[...(before?[{date:start,balance:before.balance}]:[]),...data.filter(p=>p.date>=start)];
  const max=Math.max(1,...pts.map(p=>p.balance)),min=Math.min(0,...pts.map(p=>p.balance));
  const step=niceStep(max-min),top=Math.ceil(max/step)*step,bot=Math.floor(min/step)*step;
  const x=d=>L+(dn(d)-dn(start))/span*iw,y=v=>T+(top-v)/(top-bot||1)*ih;
  let path='';pts.forEach((p,i)=>{path+=i?`H${x(p.date)}V${y(p.balance)}`:`M${x(p.date)},${y(p.balance)}`});
  path+=`H${x(end)}`;
  const grid=[];for(let v=bot;v<=top;v+=step)grid.push(`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" class="${v===0?'cc-axis':'cc-grid'}"/><text x="${L-8}" y="${y(v)+4}" text-anchor="end" class="cc-tick">${short(v)}</text>`);
  const dots=pts.map(p=>`<circle cx="${x(p.date)}" cy="${y(p.balance)}" r="4" class="cc-dot"/><circle cx="${x(p.date)}" cy="${y(p.balance)}" r="12" fill="transparent" data-tip="${p.date.split('-').reverse().join('-')} · saldo ${money(p.balance)}"/>`).join('');
  const last=pts[pts.length-1];
  return `<svg viewBox="0 0 ${W} ${H}" class="cc-svg" role="img" aria-label="Saldo en custodia">${grid.join('')}
    <path d="${path}" class="cc-line"/>${dots}
    <text x="${L}" y="${H-8}" class="cc-tick">${start.split('-').reverse().slice(0,2).join('-')}</text>
    <text x="${W-R}" y="${H-8}" text-anchor="end" class="cc-tick">${end.split('-').reverse().slice(0,2).join('-')}</text>
    <text x="${Math.min(W-R-4,x(last.date)+8)}" y="${y(last.balance)-8}" text-anchor="${x(last.date)>W-140?'end':'start'}" class="cc-lab">${money(last.balance)}</text></svg>`;
}

const DAY_IC={sin_informacion:['none','·','Sin información'],pendiente:['pend','◷','Pendiente'],en_revision:['rev','↻','En revisión'],cuadrada:['good','✓','Cuadrada'],cerrada:['closed','■','Cerrada']};
/* Calendario mensual de cuadraturas. */
function calendar(year,month,days,selected){
  const first=new Date(Date.UTC(year,month-1,1)).getUTCDay(),offset=(first+6)%7;
  const cells=[];for(let i=0;i<offset;i++)cells.push('<span class="cc-cd off"></span>');
  days.forEach(d=>{const [cls,ic,lab]=DAY_IC[d.state]||DAY_IC.sin_informacion;
    cells.push(`<button type="button" class="cc-cd ${cls}${selected===d.date?' sel':''}" data-cc="day" data-date="${d.date}" data-tip="${d.date.split('-').reverse().join('-')} · ${lab}${d.state!=='sin_informacion'?` · diferencia ${money(d.difference)}`:''}" aria-label="${d.date} ${lab}">
      <b>${+d.date.slice(8)}</b><span>${ic}</span></button>`)});
  return `<div class="cc-cal"><div class="cc-cw">${['L','M','M','J','V','S','D'].map(d=>`<span>${d}</span>`).join('')}</div><div class="cc-cg">${cells.join('')}</div>
    <div class="cc-leg">${Object.values(DAY_IC).map(([cls,ic,lab])=>`<span><i class="cc-ci ${cls}">${ic}</i>${lab}</span>`).join('')}</div></div>`;
}

/* Medidor de % conciliado. */
const meter=pct=>`<div class="cc-meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${Math.min(100,Math.max(0,pct))}%"></i></div>`;

root.CashCharts=Object.freeze({flow,grouped,history,methods,ranking,custody,calendar,meter,money,short,STATUS,DAY_IC});
})(typeof window!=='undefined'?window:globalThis);
