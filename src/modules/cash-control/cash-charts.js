/* Gráficos del Centro de Control de Efectivo: SVG dibujado desde los datos (sin librerías).
   Cada marca lleva data-tip con su detalle; el tooltip lo maneja cash-control.js.
   Colores por rol (variables CSS de .cc-root): --cc-exp esperado/iTam (referencia), --cc-s2 Brink's, --cc-s3 sobres, --cc-s1 acento;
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
    {k:'Ajustes aprobados',v:t.adjustments,c:'var(--cc-exp)'},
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
  return `<div class="cc-leg"><span><i style="background:var(--cc-exp)"></i>Esperado iTam</span><span><i style="background:var(--cc-s2)"></i>Rendido (Brink's + sobres)</span></div>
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
function custody(series,{from,to,width=760,height=200}={}){
  const data=(series||[]).filter(p=>(!to||p.date<=to));
  if(!data.length)return empty('Sin movimientos de custodia. Registra el saldo inicial y los sobres recibidos.');
  const W=width,H=height,L=width<500?52:64,R=14,T=14,B=28,iw=W-L-R,ih=H-T-B;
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
  const neg=bot<0?`<rect x="${L}" y="${y(0)}" width="${iw}" height="${y(bot)-y(0)}" class="cc-negz"/><text x="${L+6}" y="${y(bot)-6}" class="cc-tick">Bajo $0</text>`:'';
  return `<svg viewBox="0 0 ${W} ${H}" class="cc-svg" role="img" aria-label="Saldo en custodia">${neg}${grid.join('')}
    <path d="${path}" class="cc-line"/>${dots}
    <text x="${L}" y="${H-8}" class="cc-tick">${start.split('-').reverse().slice(0,2).join('-')}</text>
    <text x="${W-R}" y="${H-8}" text-anchor="end" class="cc-tick">${end.split('-').reverse().slice(0,2).join('-')}</text>
    <text x="${Math.min(W-R-4,x(last.date)+8)}" y="${y(last.balance)-8}" text-anchor="${x(last.date)>W-140?'end':'start'}" class="cc-lab">${money(last.balance)}</text></svg>`;
}

/* Anillo de % conciliado. */
function ring(pct,label,{text=''}={}){
  const r=34,c=2*Math.PI*r,v=Math.min(100,Math.max(0,pct));
  return `<div class="cc-ring" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v}" aria-label="${esc(label)}">
    <svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="${r}" class="cc-ringbg"/>${v>0?`<circle cx="42" cy="42" r="${r}" class="cc-ringfg" stroke-dasharray="${c*v/100} ${c}" transform="rotate(-90 42 42)"/>`:''}</svg>
    <span><b>${text?esc(text):v.toLocaleString('es-CL',{maximumFractionDigits:1})+'%'}</b><small>${esc(label)}</small></span></div>`;
}

/* Bloque principal: esperado → rendido → por resolver, con la barra de destino del efectivo. */
function hero(t,{state='',stateChip='',note=''}={}){
  if(!t.expected&&!t.brinksTotal&&!t.envelopesVerified)return `<div class="cc-hero empty"><div><b>Sin información para el período</b><p>Importa el reporte iTam y el historial Brink's para empezar.</p></div>${stateChip}</div>`;
  const rendered=t.identified+t.envelopesVerified+t.adjustments,left=t.expected-rendered;
  const parts=[
    {k:'Brink\'s identificado',v:t.identified,c:'var(--cc-s2)'},
    {k:'Sobres verificados',v:t.envelopesVerified,c:'var(--cc-s3)'},
    {k:'Ajustes aprobados',v:t.adjustments,c:'var(--cc-exp)'},
    {k:'Por resolver',v:Math.max(0,left),c:'var(--cc-neutral)',hatch:true}
  ].filter(p=>p.v>0);
  const total=parts.reduce((a,p)=>a+p.v,0)||1;
  return `<div class="cc-hero">
    <div class="cc-hmain">
      <div class="cc-hn"><small>Efectivo esperado iTam</small><b>${money(t.expected)}</b></div>
      <span class="cc-har" aria-hidden="true">→</span>
      <div class="cc-hn"><small>Rendido</small><b>${money(rendered)}</b></div>
      <span class="cc-har" aria-hidden="true">=</span>
      <div class="cc-hn ${left>0?'pend':left<0?'over':'ok'}"><small>${left<0?'Rendido de más':state==='cuadrada'||state==='cerrada'?'Diferencia':'Por resolver'}</small><b>${money(Math.abs(left))}</b></div>
    </div>
    <div class="cc-hside">${!t.reconciledPct&&state!=='cuadrada'&&state!=='cerrada'?ring(0,'sin cerrar',{text:'—'}):ring(t.reconciledPct,'conciliado')}${stateChip}</div>
    <div class="cc-hbar" role="img" aria-label="Destino del efectivo esperado">${parts.map(p=>`<span class="cc-fseg${p.hatch?' hatch':''}" style="flex:${p.v/total};background:${p.c}" data-tip="${esc(p.k)}: ${money(p.v)} (${Math.round(p.v/total*100)} %)"></span>`).join('')}</div>
    <div class="cc-hleg">${parts.map(p=>`<span><i class="${p.hatch?'hatch':''}" style="background:${p.c}"></i>${esc(p.k)} <b>${money(p.v)}</b></span>`).join('')}</div>
    ${note?`<p class="cc-hnote">${note}</p>`:''}
  </div>`;
}

/* Por trabajadora: barra clara = esperado iTam, barra sólida = rendido, y la diferencia con su estado. */
/* Barras por trabajadora (Resumen): barra clara = esperado iTam; barras sólidas = Brink's y sobres. */
function workersBars(rows,nameOf,{limit=0}={}){
  const data=rows.filter(r=>r.expected||r.brinks||r.envelopes||r.difference).slice().sort((a,b)=>b.expected-a.expected);
  if(!data.length)return empty('Sin trabajadoras identificadas en el período.');
  const shown=limit?data.slice(0,limit):data;
  const max=Math.max(...data.map(r=>Math.max(r.expected,r.brinks+r.envelopes+r.adjustments)),1);
  return `<div class="cc-leg"><span><i class="trk"></i>Esperado iTam</span><span><i style="background:var(--cc-s2)"></i>Brink's</span><span><i style="background:var(--cc-s3)"></i>Sobres</span></div>
  <div class="cc-vks">${shown.map(r=>{const [cls,ic,lab]=STATUS[r.status]||STATUS.pendiente,n=nameOf(r.employeeId);
    return `<button type="button" class="cc-vr" data-cc="worker" data-id="${esc(r.employeeId)}" data-tip="${esc(n)} · esperado ${money(r.expected)} · Brink's ${money(r.brinks)} · sobres ${money(r.envelopes)}${r.adjustments?` · ajustes ${money(r.adjustments)}`:''}">
      <span class="cc-vn">${esc(n)}</span>
      <span class="cc-vb"><i class="trk" style="width:${r.expected/max*100}%"></i><i class="b" style="width:${r.brinks/max*100}%;background:var(--cc-s2)"></i><i class="b" style="left:${r.brinks/max*100}%;width:${r.envelopes/max*100}%;background:var(--cc-s3)"></i></span>
      <span class="cc-vd"><b>${r.difference?money(r.difference):'$0'}</b><span class="cc-st ${cls}">${ic} ${lab}</span></span></button>`}).join('')}</div>
  ${limit&&data.length>limit?`<button class="cc-more" data-cc="tab" data-tab="trabajadoras">Ver las ${data.length} trabajadoras</button>`:''}`;
}

/* Cuánto rindió cada una: Brink's + sobres como % de su efectivo esperado iTam, contra la raya del 100 %.
   La peor primero. Escala hasta 130 %: lo que pasa de ahí se recorta con «›». compact: sin columnas de esperado y rendido. */
function workers(rows,nameOf,{limit=0,compact=false}={}){
  const CAP=1.3,x=v=>Math.min(Math.max(v,0),CAP)/CAP*100;
  const data=rows.filter(r=>r.expected||r.brinks||r.envelopes||r.difference).map(r=>({...r,rendido:r.expected-r.difference,p:r.expected>0?(r.expected-r.difference)/r.expected:null}))
    .sort((a,b)=>(a.p??Infinity)-(b.p??Infinity)||b.difference-a.difference);
  if(!data.length)return empty('Sin trabajadoras identificadas en el período.');
  const shown=limit?data.slice(0,limit):data;
  const pc=v=>v==null?'—':`${Math.round(v*100)} %`;
  const head=`<div class="cc-leg"><span><i style="background:var(--cc-s2)"></i>Brink's</span><span><i style="background:var(--cc-s3)"></i>Sobres</span><span><i class="goal"></i>100 % del esperado iTam</span></div>
  <div class="cc-wh${compact?' compact':''}"><span>Trabajadora</span><span class="cc-wsc">${compact?`<span style="left:0">0 %</span><span class="mid" style="left:${x(1)}%">100 %</span>`:`<span style="left:0">0 %</span><span class="mid" style="left:${x(.5)}%">50 %</span><span class="mid" style="left:${x(1)}%">100 %</span><span style="left:100%">130 %+</span>`}</span><span class="r">Rindió</span>${compact?'':'<span class="r x">Esperado</span><span class="r x">Rendido</span>'}<span class="r">Diferencia</span></div>`;
  return `${head}<div class="cc-wks">${shown.map(r=>{const [,ic,lab]=STATUS[r.status]||STATUS.pendiente,n=nameOf(r.employeeId);
    const base=r.expected>0?r.expected:Math.max(r.brinks+r.envelopes,1),over=r.p==null||r.p>CAP,k=r.p!=null&&r.p>CAP?CAP/r.p:1;
    const b=r.brinks/base*k,e=r.envelopes/base*k,d=r.difference,final=r.status!=='pendiente';
    return `<button type="button" class="cc-wr${compact?' compact':''}" data-cc="worker" data-id="${esc(r.employeeId)}" data-tip="${esc(n)} · ${lab}&#10;Esperado iTam ${money(r.expected)}&#10;Brink's ${money(r.brinks)} · sobres ${money(r.envelopes)}${r.adjustments?` · ajustes ${money(r.adjustments)}`:''}&#10;${d>0?'Falta '+money(d):d<0?'Sobra '+money(-d):'Cuadra'}">
      <span class="cc-wn">${esc(n)}</span>
      <span class="cc-wb"><i class="trk"></i><i class="b" style="width:${x(b)}%;background:var(--cc-s2)"></i>${e?`<i class="b" style="left:calc(${x(b)}% + 2px);width:max(0px,calc(${x(b+e)-x(b)}% - 2px));background:var(--cc-s3)"></i>`:''}<i class="goal" style="left:${x(1)}%"></i>${over?'<i class="ov">›</i>':''}</span>
      <span class="r"><b>${pc(r.p)}</b></span>${compact?'':`<span class="r m x">${money(r.expected)}</span><span class="r m x">${money(r.rendido)}</span>`}
      <span class="r cc-wd"><span class="cc-wdv"><i class="${d>0?'pos':d<0?'neg':'z'}"></i><b>${d>0?'falta ':d<0?'sobra ':''}${money(Math.abs(d))}</b></span>${final?'':`<small>${ic} ${lab}</small>`}</span></button>`}).join('')}</div>
  ${limit&&data.length>limit?`<button class="cc-more" data-cc="tab" data-tab="trabajadoras">Ver las ${data.length} trabajadoras</button>`:''}`;
}

/* Mapa de calor trabajadora × jornada. Divergente: rojo = falta, azul = sobra, gris = cuadra; vacío = no trabajó.
   Las jornadas sin cerrar se ven atenuadas porque su diferencia es preliminar. */
function heatmap(days,nameOf){
  days=days.map(d=>d.noItam?{...d,res:{...d.res,rows:[]}}:d);   // sin reporte iTam la diferencia no se conoce
  const withInfo=days.filter(d=>d.state!=='sin_informacion'&&!d.noItam);
  if(withInfo.length<2)return empty('Hacen falta al menos 2 jornadas con información.');
  const ids=new Map();
  days.forEach(d=>d.res.rows.forEach(r=>{const o=ids.get(r.employeeId)||{abs:0,sum:0,n:0};o.abs+=Math.abs(r.difference);o.sum+=r.difference;o.n++;ids.set(r.employeeId,o)}));
  const order=[...ids.entries()].sort((a,b)=>b[1].abs-a[1].abs||a[0].localeCompare(b[0]));
  const amax=Math.max(1,...days.flatMap(d=>d.res.rows.map(r=>Math.abs(r.difference))));
  const lvl=v=>{const a=Math.abs(v)/amax;return a===0?0:a<.2?1:a<.5?2:3};
  const final=d=>d.state==='cerrada'||d.state==='cuadrada';
  const head=days.map((d,i)=>`<span class="cc-hmd">${i%3===0||i===days.length-1?+d.date.slice(8):''}</span>`).join('');
  const rows=order.map(([id,o])=>{
    const cells=days.map(d=>{const r=d.res.rows.find(x=>x.employeeId===id);
      if(!r)return `<span class="cc-hc off" aria-hidden="true"></span>`;
      const v=r.difference,cls=v===0?'z':(v>0?'p':'n')+lvl(v);
      return `<span class="cc-hc ${cls}${final(d)?'':' pre'}" data-cc="day" data-date="${d.date}" data-tip="${esc(nameOf(id))} · ${d.date.split('-').reverse().join('-')} · ${v===0?'cuadra':v>0?'falta '+money(v):'sobra '+money(-v)}${final(d)?'':' (preliminar)'}"></span>`}).join('');
    return `<div class="cc-hmr"><span class="cc-hmn">${esc(nameOf(id))}</span><div class="cc-hmc" style="grid-template-columns:repeat(${days.length},minmax(0,1fr))">${cells}</div><b class="${o.sum>0?'p':o.sum<0?'n':''}">${o.sum?money(o.sum):'$0'}</b></div>`}).join('');
  return `<div class="cc-leg"><span><i class="cc-hc n3"></i>Sobra</span><span><i class="cc-hc z"></i>Cuadra</span><span><i class="cc-hc p3"></i>Falta</span><span><i class="cc-hc p2 pre"></i>Preliminar (jornada sin cerrar)</span><span><i class="cc-hc off"></i>No trabajó</span></div>
  <div class="cc-hm"><div class="cc-hmr hd"><span></span><div class="cc-hmc" style="grid-template-columns:repeat(${days.length},minmax(0,1fr))">${head}</div><b>Acumulado</b></div>${rows}</div>`;
}

/* Barras horizontales simples con etiqueta, valor y nota; tone por fila opcional (estado con ícono). */
function bars(items,{note=''}={}){
  const max=Math.max(1,...items.map(i=>i.v));
  if(!items.some(i=>i.v))return empty('Sin datos en el período.');
  return `<div class="cc-mts wide">${items.map(i=>`<div class="cc-mt" data-tip="${esc(i.tip||i.k)}"><span>${esc(i.k)}</span><span class="cc-mtb"><i class="${i.tone||''}" style="width:${i.v/max*100}%"></i></span><b>${i.label??short(i.v)}</b><em>${i.sub||''}</em></div>`).join('')}</div>${note?`<div class="cc-mini">${note}</div>`:''}`;
}

/* Por turno: esperado vs rendido (barras agrupadas) y la diferencia. */
function shifts(list){
  if(!list.some(s=>s.expected||s.rendered))return empty('Sin datos por turno en el período.');
  const max=Math.max(1,...list.map(s=>Math.max(s.expected,s.rendered)));
  return `<div class="cc-leg"><span><i style="background:var(--cc-exp)"></i>Esperado iTam</span><span><i style="background:var(--cc-s2)"></i>Rendido</span></div>
  <div class="cc-shs">${list.map(s=>`<div class="cc-sh" data-tip="${esc(s.k)} · esperado ${money(s.expected)} · rendido ${money(s.rendered)} · diferencia ${money(s.expected-s.rendered)}">
    <span class="cc-shn">${esc(s.k)}<small>${esc(s.hours||'')}</small></span>
    <span class="cc-grb"><i class="b1" style="width:${s.expected/max*100}%"></i><i class="b2" style="width:${s.rendered/max*100}%"></i></span>
    <b>${money(s.expected-s.rendered)}</b></div>`).join('')}</div>`;
}

/* Gráfico de líneas estilo bolsa: una o más series en un solo eje, área bajo la primera, guía vertical al pasar.
   points: [{date, v:{clave:valor|null}, note}] · series: [{k, label, color, area}] */
let stockN=0;
function stock(points,series,{height=240,width=760,zero=true,fmt=short}={}){
  const vals=points.flatMap(p=>series.map(s=>p.v[s.k])).filter(v=>v!=null);
  if(points.length<2||!vals.length)return empty('Hacen falta al menos 2 jornadas con información.');
  const id='ccs'+(++stockN),W=width,H=height,L=58,R=86,T=14,B=26,iw=W-L-R,ih=H-T-B;
  let lo=Math.min(...vals,zero?0:Infinity),hi=Math.max(...vals,zero?0:-Infinity);
  if(lo===hi){hi+=1;lo-=zero&&lo<0?1:0}
  const step=niceStep(hi-lo),top=Math.ceil(hi/step)*step,bot=Math.floor(lo/step)*step;
  const n=points.length,x=i=>L+(n===1?iw/2:i/(n-1)*iw),y=v=>T+(top-v)/(top-bot||1)*ih,base=y(Math.max(bot,Math.min(0,top)));
  const grid=[];for(let v=bot;v<=top+1e-9;v+=step)grid.push(`<line x1="${L}" x2="${L+iw}" y1="${y(v)}" y2="${y(v)}" class="${v===0?'cc-axis':'cc-grid'}"/><text x="${L-8}" y="${y(v)+4}" text-anchor="end" class="cc-tick">${short(v)}</text>`);
  const every=Math.max(1,Math.ceil(n/Math.max(2,Math.min(7,Math.floor(iw/75)))));
  const xt=points.map((p,i)=>(i%every===0&&(n-1-i>=every*0.7||i===0))||i===n-1?`<text x="${x(i)}" y="${H-7}" text-anchor="${i===0?'start':i===n-1?'end':'middle'}" class="cc-tick">${p.date.slice(8)}-${p.date.slice(5,7)}</text>`:'').join('');
  const segs=k=>{const out=[];let cur=[];points.forEach((p,i)=>{const v=p.v[k];if(v==null){if(cur.length)out.push(cur);cur=[]}else cur.push([x(i),y(v)])});if(cur.length)out.push(cur);return out};
  const defs=series.filter(s=>s.area).map(s=>`<linearGradient id="${id}${s.k}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".28"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>`).join('');
  const areas=series.filter(s=>s.area).map(s=>segs(s.k).map(sg=>`<path d="M${sg[0][0]},${base}L${sg.map(q=>q.join(',')).join('L')}L${sg[sg.length-1][0]},${base}Z" fill="url(#${id}${s.k})"/>`).join('')).join('');
  const lines=series.map(s=>segs(s.k).map(sg=>sg.length===1?`<circle cx="${sg[0][0]}" cy="${sg[0][1]}" r="3" fill="${s.color}"/>`:`<path d="M${sg.map(q=>q.join(',')).join('L')}" class="cc-sl" stroke="${s.color}"/>`).join('')).join('');
  // etiqueta directa al final de cada línea (separadas para que no choquen)
  const ends=series.map(s=>{let i=n-1;while(i>=0&&points[i].v[s.k]==null)i--;return i<0?null:{s,i,yy:y(points[i].v[s.k]),v:points[i].v[s.k]}}).filter(Boolean).sort((a,b)=>a.yy-b.yy);
  for(let j=1;j<ends.length;j++)if(ends[j].yy-ends[j-1].yy<26)ends[j].yy=ends[j-1].yy+26;
  const endLab=ends.map(e=>`<circle cx="${x(e.i)}" cy="${y(e.v)}" r="4.5" fill="${e.s.color}" class="cc-sd"/><text x="${L+iw+8}" y="${e.yy-2}" class="cc-lab">${fmt(e.v)}</text><text x="${L+iw+8}" y="${e.yy+11}" class="cc-tick">${esc(e.s.label)}</text>`).join('');
  const colW=iw/Math.max(1,n-1);
  const hover=points.map((p,i)=>{
    const tip=[p.date.split('-').reverse().join('-')+(p.note?' · '+p.note:''),...series.map(s=>`${s.label}: ${p.v[s.k]==null?'sin dato':money(p.v[s.k])}`)].join('\n');
    return `<g class="cc-xg"><line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${T+ih}" class="cc-xl"/>${series.map(s=>p.v[s.k]==null?'':`<circle cx="${x(i)}" cy="${y(p.v[s.k])}" r="4.5" fill="${s.color}" class="cc-xd"/>`).join('')}
      <rect x="${x(i)-colW/2}" y="${T}" width="${colW}" height="${ih}" fill="transparent" data-tip="${esc(tip)}" data-cc="day" data-date="${p.date}"/></g>`}).join('');
  return `${series.length>1?`<div class="cc-leg">${series.map(s=>`<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('')}</div>`:''}
  <svg viewBox="0 0 ${W} ${H}" class="cc-svg cc-stock" role="img" aria-label="${esc(series.map(s=>s.label).join(' y '))} por jornada"><defs>${defs}</defs>${grid.join('')}${areas}${lines}${xt}${endLab}${hover}</svg>`;
}
/* Cabecera estilo bolsa: cifra grande, variación y selector de rango. */
function stockHead({label,value,change='',tone='',sub='',ranges=[],active}){
  return `<div class="cc-sk"><div><small>${esc(label)}</small><b>${value}</b>${change?`<span class="cc-skc ${tone}">${change}</span>`:''}${sub?`<em>${sub}</em>`:''}</div>
  ${ranges.length?`<div class="cc-seg sm" role="group" aria-label="Rango">${ranges.map(([d,l])=>`<button type="button" class="${d===active?'on':''}" aria-pressed="${d===active}" data-cc="trend" data-days="${d}">${l}</button>`).join('')}</div>`:''}</div>`;
}

const DAY_IC={sin_informacion:['none','·','Sin información'],pendiente:['pend','◷','Pendiente'],en_revision:['rev','↻','En revisión'],cuadrada:['good','✓','Cuadrada'],cerrada:['closed','■','Cerrada']};
/* Calendario mensual de cuadraturas. */
function calendar(year,month,days,selected){
  const first=new Date(Date.UTC(year,month-1,1)).getUTCDay(),offset=(first+6)%7;
  const cells=[];for(let i=0;i<offset;i++)cells.push('<span class="cc-cd off"></span>');
  days.forEach(d=>{const [cls,ic,lab]=DAY_IC[d.state]||DAY_IC.sin_informacion;
    cells.push(`<button type="button" class="cc-cd ${cls}${selected===d.date?' sel':''}" data-cc="day" data-date="${d.date}" data-tip="${d.date.split('-').reverse().join('-')} · ${lab}${d.noItam?' · falta importar el reporte iTam':d.state!=='sin_informacion'?` · diferencia ${money(d.difference)}`:''}" aria-label="${d.date} ${lab}">
      <b>${+d.date.slice(8)}</b>${d.state!=='sin_informacion'?`<em>${d.noItam?'sin iTam':d.difference?short(d.difference).replace('$',''):'0'}</em><span>${ic}</span>`:''}</button>`)});
  return `<div class="cc-cal"><div class="cc-cw">${['L','M','M','J','V','S','D'].map(d=>`<span>${d}</span>`).join('')}</div><div class="cc-cg">${cells.join('')}</div>
    <div class="cc-leg">${Object.values(DAY_IC).map(([cls,ic,lab])=>`<span><i class="cc-ci ${cls}">${ic}</i>${lab}</span>`).join('')}</div></div>`;
}

/* Aramco día a día (resumen de estación). Barra clara = venta en efectivo según Aramco; encima, lo que la cubre:
   depositado en Brink's, luego Pago iTam y, si falta, la deuda. Si se depositó de más, la barra de Brink's pasa la
   venta y se dice con texto. Un día que Aramco aún no cierra no trae venta: se muestra solo lo depositado.
   Un día sin cerrar con venta conocida (pre) se dibuja igual, atenuado, y su estado dice «preliminar».
   days: [{day, open, pre, venta, dep, pago, deuda}] (montos en pesos). */
function aramco(days){
  if(!days.length)return empty('Sin días de Aramco en el período.');
  const WD=['dom','lun','mar','mié','jue','vie','sáb'];
  const lab=iso=>`${WD[new Date(iso+'T12:00:00Z').getUTCDay()]} ${iso.slice(8,10)}-${iso.slice(5,7)}`;
  const max=Math.max(...days.map(d=>Math.max(d.open&&!d.pre?0:d.venta,d.dep+d.pago)),1),w=v=>Math.max(0,v)/max*100;
  return `<div class="cc-leg"><span><i class="trk"></i>Venta en efectivo (Aramco)</span><span><i style="background:var(--cc-s2)"></i>Depositado en Brink's</span><span><i style="background:var(--cc-s3)"></i>Pago iTam</span><span><i class="crit"></i>Deuda</span></div>
  <div class="cc-ars">${days.map(d=>{
    const st=d.pre?['none','◷',d.deuda>0?`Preliminar: faltan ${money(d.deuda)}`:d.deuda<0?`Preliminar: de más ${money(-d.deuda)}`:'Preliminar: cubierto']
      :d.open?['none','◷','Aramco aún no cierra']:d.deuda>0?['crit','▲',`Debes ${money(d.deuda)}`]:d.deuda<0?['rev','▼',`De más ${money(-d.deuda)}`]:['good','✓','Cubierto'];
    const tip=`${d.day.split('-').reverse().join('-')} · ${st[2]}&#10;Venta en efectivo ${d.open&&!d.pre?'— (sin cerrar)':money(d.venta)+(d.pre?' (preliminar)':'')}&#10;Depositado ${money(d.dep)}${d.pago?` · Pago iTam ${money(d.pago)}`:''}${(!d.open||d.pre)&&d.deuda?` · deuda ${money(d.deuda)}`:''}`;
    const owe=(!d.open||d.pre)&&d.deuda>0,bare=d.open&&!d.pre;
    return `<div class="cc-ar${d.open?' open':''}${d.pre?' pre':''}" tabindex="0" data-tip="${tip}">
      <span class="cc-vn">${lab(d.day)}</span>
      <span class="cc-vb">${bare?'':`<i class="trk" style="width:${w(d.venta)}%"></i>`}<i class="b" style="width:${w(d.dep)}%;background:var(--cc-s2)"></i>${d.pago?`<i class="b" style="left:calc(${w(d.dep)}% + 2px);width:max(0px,calc(${w(d.pago)}% - 2px));background:var(--cc-s3)"></i>`:''}${owe?`<i class="b" style="left:calc(${w(d.dep+d.pago)}% + 2px);width:max(0px,calc(${w(d.deuda)}% - 2px));background:var(--cc-crit)"></i>`:''}</span>
      <span class="cc-ard"><small>${bare?`Depositado ${short(d.dep)}`:`${short(d.venta)} · Brink's ${short(d.dep)}${d.pago?` · iTam ${short(d.pago)}`:''}`}</small><span class="cc-st ${st[0]}">${st[1]} ${st[2]}</span></span></div>`}).join('')}</div>`;
}

/* ---------------- Gráficos del rediseño (anillo, tendencia, mancuernas, mosaico, hora a hora, flujo, columnas). ---------------- */
let uid=0;
const hatchDef=id=>`<pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="cc-hatbg"/><rect width="2.4" height="6" class="cc-hatfg"/></pattern>`;
const pctTxt=v=>`${Math.round(v*100)} %`;

/* Anillo de composición: cuánto de lo esperado se rindió y con qué. parts: [{k,v,c,hatch}]. */
function donut(parts,{center='',sub=''}={}){
  const data=parts.filter(p=>p.v>0),tot=data.reduce((s,p)=>s+p.v,0);
  if(!tot)return empty('Sin información para el período.');
  const id='cch'+(++uid),R=60,r=42,cx=75,cy=75,gap=data.length>1?0.012:0;
  let a=-Math.PI/2;
  const arc=(a0,a1)=>{const big=a1-a0>Math.PI?1:0,p=(rr,t)=>`${(cx+rr*Math.cos(t)).toFixed(2)},${(cy+rr*Math.sin(t)).toFixed(2)}`;
    return `M${p(R,a0)}A${R},${R} 0 ${big} 1 ${p(R,a1)}L${p(r,a1)}A${r},${r} 0 ${big} 0 ${p(r,a0)}Z`};
  const segs=data.map(p=>{const da=p.v/tot*Math.PI*2,a0=a+gap,a1=a+da-gap;a+=da;
    const d=da>=Math.PI*2-1e-6?`M${cx},${cy-R}A${R},${R} 0 1 1 ${cx-0.01},${cy-R}L${cx-0.01},${cy-r}A${r},${r} 0 1 0 ${cx},${cy-r}Z`:arc(a0,Math.max(a0+0.001,a1));
    return `<path d="${d}" fill="${p.hatch?`url(#${id})`:p.c}" data-tip="${esc(p.k)}: ${money(p.v)} (${Math.round(p.v/tot*100)} %)"/>`}).join('');
  return `<div class="cc-dn"><svg viewBox="0 0 150 150" role="img" aria-label="${esc(data.map(p=>`${p.k} ${money(p.v)}`).join(', '))}"><defs>${hatchDef(id)}</defs>${segs}
    <text x="75" y="76" text-anchor="middle" class="cc-dnv">${esc(center)}</text><text x="75" y="94" text-anchor="middle" class="cc-tick">${esc(sub)}</text></svg>
    <div class="cc-leg">${data.map(p=>`<span><i class="${p.hatch?'hatch':''}" style="${p.hatch?'':`background:${p.c}`}"></i>${esc(p.k)}</span>`).join('')}</div></div>`;
}

/* % rendido por jornada contra la raya del 100 %. points: [{date, p (0..n) | null, note}]. */
function pctTrend(points,{width=520,height=190}={}){
  const vals=points.map(p=>p.p).filter(v=>v!=null);
  if(vals.length<2)return empty('Hacen falta al menos 2 jornadas con iTam para ver la tendencia.');
  const W=width,H=height,L=44,R=58,T=12,B=24,iw=W-L-R,ih=H-T-B;
  const lo=Math.min(.7,Math.floor(Math.min(...vals)*10)/10),hi=Math.max(1.1,Math.ceil(Math.max(...vals)*10)/10);
  const n=points.length,x=i=>L+i/(n-1)*iw,y=v=>T+(hi-v)/(hi-lo)*ih;
  const st=(hi-lo)>0.8?0.2:0.1,grid=[];
  for(let v=Math.ceil(lo/st)*st;v<=hi+1e-9;v+=st)grid.push(`<line x1="${L}" x2="${L+iw}" y1="${y(v)}" y2="${y(v)}" class="${Math.abs(v-1)<1e-9?'cc-axis':'cc-grid'}"/><text x="${L-6}" y="${y(v)+4}" text-anchor="end" class="cc-tick">${pctTxt(v)}</text>`);
  const segs=[];let cur=[];points.forEach((p,i)=>{if(p.p==null){if(cur.length)segs.push(cur);cur=[]}else cur.push([x(i),y(p.p)])});if(cur.length)segs.push(cur);
  const path=segs.map(s=>s.length===1?`<circle cx="${s[0][0]}" cy="${s[0][1]}" r="3" class="cc-dot"/>`:`<path d="M${s.map(q=>q.map(v=>v.toFixed(1)).join(',')).join('L')}" class="cc-line"/>`).join('');
  let li=n-1;while(li>=0&&points[li].p==null)li--;
  const lv=points[li].p,low=lv<0.995;
  const every=Math.max(1,Math.ceil(n/6));
  const xt=points.map((p,i)=>(i%every===0&&n-1-i>=every*0.7)||i===n-1?`<text x="${x(i)}" y="${H-6}" text-anchor="${i===0?'start':i===n-1?'end':'middle'}" class="cc-tick">${+p.date.slice(8)}-${p.date.slice(5,7)}</text>`:'').join('');
  const colW=iw/Math.max(1,n-1);
  const hov=points.map((p,i)=>`<rect x="${x(i)-colW/2}" y="${T}" width="${colW}" height="${ih}" fill="transparent" data-cc="day" data-date="${p.date}" data-tip="${p.date.split('-').reverse().join('-')} · ${p.p==null?esc(p.note||'sin información'):`rendido ${pctTxt(p.p)}${p.note?' · '+esc(p.note):''}`}"/>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="cc-svg" role="img" aria-label="Porcentaje rendido por jornada">${grid.join('')}${path}${xt}
    <circle cx="${x(li)}" cy="${y(lv)}" r="4.5" class="cc-sd ${low?'crit':''}"/><text x="${x(li)+8}" y="${y(lv)+4}" class="cc-lab ${low?'crit':''}">${pctTxt(lv)}</text>${hov}</svg>`;
}

/* Esperado contra rendido por persona: punto hueco = esperado iTam, punto lleno = rendido; la raya entre ambos es la
   diferencia (roja si falta, azul si sobra). Lleva el resultado escrito al lado. */
function dumbbell(rows,nameOf,{limit=0}={}){
  const data=rows.filter(r=>r.expected||r.brinks||r.envelopes).map(r=>({...r,rend:r.brinks+r.envelopes+r.adjustments})).sort((a,b)=>b.difference-a.difference);
  if(!data.length)return empty('Sin trabajadoras identificadas en el período.');
  const shown=limit?data.slice(0,limit):data;
  const max=Math.max(1,...data.map(r=>Math.max(r.expected,r.rend))),step=niceStep(max),top=Math.ceil(max/step)*step,x=v=>v/top*100;
  const ticks=[];for(let v=0;v<=top+1;v+=step)ticks.push(v);
  return `<div class="cc-leg"><span><i class="cc-db-e"></i>Esperado iTam</span><span><i style="background:var(--cc-s2);border-radius:50%"></i>Rendido (Brink's + sobres + ajustes)</span></div>
  <div class="cc-dbs">${shown.map(r=>{const n=nameOf(r.employeeId),d=r.difference,a=Math.min(r.expected,r.rend),b=Math.max(r.expected,r.rend);
    return `<button type="button" class="cc-db" data-cc="worker" data-id="${esc(r.employeeId)}" data-tip="${esc(n)}&#10;Esperado iTam ${money(r.expected)}&#10;Rendido ${money(r.rend)}&#10;${d>0?'Falta '+money(d):d<0?'Sobra '+money(-d):'Cuadra'}">
      <span class="cc-dbn">${esc(n)}</span>
      <span class="cc-dbt">${ticks.map(v=>`<i class="g" style="left:${x(v)}%"></i>`).join('')}<i class="bar ${d>0?'p':d<0?'n':''}" style="left:${x(a)}%;width:${x(b)-x(a)}%"></i><i class="e" style="left:${x(r.expected)}%"></i><i class="r" style="left:${x(r.rend)}%"></i></span>
      <span class="cc-dbv ${d>0?'p':d<0?'n':'z'}">${d>0?'Falta '+money(d):d<0?'Sobra '+money(-d):'✓ Cuadra'}</span></button>`}).join('')}
    <div class="cc-db ax"><span></span><span class="cc-dbt">${ticks.map(v=>`<em style="left:${x(v)}%">${short(v)}</em>`).join('')}</span><span></span></div></div>
  ${limit&&data.length>limit?`<button class="cc-more" data-cc="tab" data-tab="trabajadoras">Ver las ${data.length} trabajadoras</button>`:''}`;
}

/* Una línea chica por persona: su diferencia acumulada jornada a jornada. list: [{id,name,pts:[número|null],total}]. */
function sparkRows(list){
  if(!list.length)return empty('Sin diferencias por persona en el período.');
  const W=150,H=30;
  return `<div class="cc-sps">${list.map(o=>{const v=o.pts.map(p=>p??0),mn=Math.min(0,...v),mx=Math.max(0,...v),sp=mx-mn||1;
    const X=i=>2+i/Math.max(1,v.length-1)*(W-6),Y=q=>3+(mx-q)/sp*(H-6),cls=o.total>0?'p':o.total<0?'n':'z';
    return `<button type="button" class="cc-sp" data-cc="worker" data-id="${esc(o.id)}" data-tip="${esc(o.name)}: ${o.total>0?'falta '+money(o.total):o.total<0?'sobra '+money(-o.total):'cuadra'} acumulado">
      <span class="cc-spn">${esc(o.name)}</span><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" class="cc-grid" vector-effect="non-scaling-stroke"/><path vector-effect="non-scaling-stroke" d="M${v.map((q,i)=>`${X(i).toFixed(1)},${Y(q).toFixed(1)}`).join('L')}" class="${cls}"/></svg>
      <b class="${cls}">${o.total>0?'falta '+short(o.total):o.total<0?'sobra '+short(-o.total):'cuadra'}</b></button>`}).join('')}</div>`;
}

/* Turno contra turno: columnas de esperado y rendido, con la diferencia escrita arriba. */
function shiftCols(list){
  if(!list.some(s=>s.expected||s.rendered))return empty('Sin datos por turno en el período.');
  const W=520,H=230,L=56,R=10,T=26,B=36,iw=W-L-R,ih=H-T-B;
  const max=Math.max(1,...list.map(s=>Math.max(s.expected,s.rendered))),step=niceStep(max),top=Math.ceil(max/step)*step,y=v=>T+ih-v/top*ih;
  const grid=[];for(let v=0;v<=top+1;v+=step)grid.push(`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" class="${v===0?'cc-axis':'cc-grid'}"/><text x="${L-6}" y="${y(v)+4}" text-anchor="end" class="cc-tick">${short(v)}</text>`);
  const cw=iw/list.length,bw=Math.min(46,cw*0.3);
  const cols=list.map((s,i)=>{const cx=L+cw*i+cw/2,d=s.expected-s.rendered,tip=`${esc(s.k)} · esperado ${money(s.expected)} · rendido ${money(s.rendered)} · ${d>0?'falta '+money(d):d<0?'sobra '+money(-d):'cuadra'}`;
    const bar=(v,xx,cls)=>v>0?`<path d="M${xx},${y(0)}V${y(v)+4}q0,-4 4,-4h${bw-8}q4,0 4,4V${y(0)}Z" class="${cls}"/>`:'';
    return `<g data-tip="${tip}">${bar(s.expected,cx-bw-1,'cc-cx')}${bar(s.rendered,cx+1,'cc-cr')}
      <rect x="${cx-bw-4}" y="${T}" width="${bw*2+8}" height="${ih}" fill="transparent"/>
      <text x="${cx}" y="${y(Math.max(s.expected,s.rendered))-7}" text-anchor="middle" class="cc-lab ${d>0?'crit':d<0?'cool':''}">${d>0?'−'+short(d).replace('$',''):d<0?'+'+short(-d).replace('$',''):'✓'}</text>
      <text x="${cx}" y="${H-18}" text-anchor="middle" class="cc-lab">${esc(s.k)}</text><text x="${cx}" y="${H-5}" text-anchor="middle" class="cc-tick">${esc(s.hours||'')}</text></g>`}).join('');
  return `<div class="cc-leg"><span><i style="background:var(--cc-exp)"></i>Esperado iTam</span><span><i style="background:var(--cc-s2)"></i>Rendido</span><span>−falta · +sobra</span></div>
    <svg viewBox="0 0 ${W} ${H}" class="cc-svg" role="img" aria-label="Esperado contra rendido por turno">${grid.join('')}${cols}</svg>`;
}

/* Mosaico de la jornada: un bloque por persona, del ancho de su efectivo esperado; el color dice si faltó o sobró. */
function mosaic(rows,nameOf){
  const data=rows.filter(r=>r.expected>0).slice().sort((a,b)=>b.expected-a.expected);
  if(!data.length)return empty('Sin efectivo esperado en el período.');
  const amax=Math.max(1,...data.map(r=>Math.abs(r.difference)));
  const lvl=v=>{const a=Math.abs(v)/amax;return a<.2?1:a<.5?2:3};
  const per=data.length<=4?data.length:data.length<=10?Math.ceil(data.length/2):Math.ceil(data.length/3);
  const lines=[];for(let i=0;i<data.length;i+=per)lines.push(data.slice(i,i+per));
  return `<div class="cc-leg"><span><i class="cc-hc p3"></i>Falta</span><span><i class="cc-hc z"></i>Cuadra</span><span><i class="cc-hc n3"></i>Sobra</span><span>Ancho = efectivo esperado</span></div>
  <div class="cc-mos">${lines.map(l=>`<div class="cc-mol">${l.map(r=>{const d=r.difference,n=nameOf(r.employeeId),cls=d===0?'z':(d>0?'p':'n')+lvl(d);
    return `<button type="button" class="cc-mo ${cls}" style="flex:${r.expected} 1 0" data-cc="worker" data-id="${esc(r.employeeId)}" data-tip="${esc(n)}&#10;Esperado ${money(r.expected)}&#10;${d>0?'Falta '+money(d):d<0?'Sobra '+money(-d):'Cuadra'}">
      <b>${esc(n)}</b><small>${money(r.expected)}</small><em>${d>0?'Falta '+short(d):d<0?'Sobra '+short(-d):'✓ Cuadra'}</em></button>`}).join('')}</div>`).join('')}</div>`;
}

/* La jornada hora a hora: un círculo por depósito Brink's en su turno, del tamaño de su monto. La jornada va de las 23:00
   del día anterior a las 23:00 (el turno A se registra en la fecha en que termina). Sin atribuir: punteado. */
function timeline(date,txs){
  if(!txs.length)return empty('Sin depósitos Brink\'s en la jornada.');
  const W=720,H=196,L=70,R=14,T=8,lane=44,B=28,iw=W-L-R;
  const t0=Date.parse(date+'T00:00:00Z')-3600e3,X=ms=>L+Math.max(0,Math.min(1,(ms-t0)/864e5))*iw;
  const max=Math.max(1,...txs.map(t=>+t.amount)),rad=v=>4+Math.sqrt(v/max)*11;
  const lanes=['A','B','C'],ly=k=>T+lanes.indexOf(k)*(lane+8)+lane/2;
  const bg=lanes.map(k=>`<rect x="${L}" y="${ly(k)-lane/2}" width="${iw}" height="${lane}" rx="9" class="cc-tlb"/><text x="${L-10}" y="${ly(k)+4}" text-anchor="end" class="cc-lab">Turno ${k}</text>`).join('');
  const hrs=[23,3,7,11,15,19,23].map((h,i)=>{const xx=L+i*(iw/6);return `<line x1="${xx}" x2="${xx}" y1="${T}" y2="${H-B+4}" class="cc-grid"/><text x="${xx}" y="${H-8}" text-anchor="${i===0?'start':i===6?'end':'middle'}" class="cc-tick">${String(h).padStart(2,'0')}:00</text>`}).join('');
  const dots=txs.slice().sort((a,b)=>+b.amount-+a.amount).map(t=>{const ms=Date.parse(String(t.started_at).slice(0,19)+'Z'),k=lanes.includes(t.shift)?t.shift:(new Date(ms).getUTCHours()<7||new Date(ms).getUTCHours()>=23?'A':new Date(ms).getUTCHours()<15?'B':'C');
    const cls=t.kind==='sin_atribuir'?'un':t.kind==='custodia'?'cu':'w';
    return `<circle cx="${X(ms).toFixed(1)}" cy="${ly(k)}" r="${rad(+t.amount).toFixed(1)}" class="cc-tld ${cls}" data-cc="attrdot" data-id="${esc(t.id)}" data-tip="${esc(t.tip)}"/>`}).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="cc-svg" role="img" aria-label="Depósitos Brink's de la jornada por hora">${hrs}${bg}${dots}</svg>
    <div class="cc-leg"><span><i style="background:var(--cc-s2);border-radius:50%"></i>Depósito de una persona</span><span><i class="cc-tli un"></i>Sin atribuir</span><span><i class="cc-tli cu"></i>Transferencia de custodia</span><span>Tamaño = monto</span></div>`;
}

/* Dónde terminó la plata: flujo de lo esperado en iTam a Brink's, sobres, ajustes y lo que falta resolver; los sobres se
   abren en banco, Brink's (custodia) y lo que sigue en custodia. f: {expected, brinks, env, adj, envBank, envBrinks, envLeft}. */
function sankey(f){
  if(!f.expected&&!f.brinks&&!f.env)return empty('Sin información para el período.');
  const id='cch'+(++uid),W=640,H=280,T=10,B=10,ih=H-T-B,gap=18;
  const left=Math.max(0,f.expected-f.brinks-f.env-f.adj),over=Math.max(0,f.brinks+f.env+f.adj-f.expected);
  const mid=[{k:'Brink\'s',v:f.brinks,c:'var(--cc-s2)'},{k:'Sobres',v:f.env,c:'var(--cc-s3)'},{k:'Ajustes',v:f.adj,c:'var(--cc-exp)'},{k:'Por resolver',v:left,c:'var(--cc-neutral)',hatch:true}].filter(m=>m.v>0);
  const tot=Math.max(f.expected,f.brinks+f.env+f.adj),k=(ih-gap*(mid.length-1))/(tot||1);
  const x0=112,x1=322,x2=496,nw=10;
  let ym=T;mid.forEach(m=>{m.y=ym;m.h=Math.max(2,m.v*k);ym+=m.h+gap});
  const eh=Math.max(2,f.expected*k),ey=T+(ym-gap-T-eh)/2;
  const band=(xa,ya,ha,xb,yb,hb,fill,tip)=>{const c=(xa+xb)/2;return `<path d="M${xa},${ya}C${c},${ya} ${c},${yb} ${xb},${yb}L${xb},${yb+hb}C${c},${yb+hb} ${c},${ya+ha} ${xa},${ya+ha}Z" fill="${fill}" class="cc-skb" data-tip="${esc(tip)}"/>`};
  let off=ey;const bands=mid.map(m=>{const sh=m.v*eh/(tot||1),s=band(x0+nw,off,sh,x1,m.y,m.h,m.hatch?`url(#${id})`:m.c,`${m.k}: ${money(m.v)}`);off+=sh;return s}).join('');
  const env=mid.find(m=>m.k==='Sobres');
  const out=env?[{k:'Banco',v:f.envBank,c:'var(--cc-s2)'},{k:'Brink\'s (custodia)',v:f.envBrinks,c:'var(--cc-s1)'},{k:'En custodia',v:f.envLeft,c:'var(--cc-neutral)'}].filter(o=>o.v>0):[];
  let yo=env?env.y-((out.reduce((s,o)=>s+o.v*k,0)+gap*(out.length-1))-env.h)/2:0;yo=Math.max(T,Math.min(yo,H-B-(out.reduce((s,o)=>s+o.v*k,0)+gap*(out.length-1))));
  let eo=env?env.y:0;
  const outs=out.map(o=>{o.y=yo;o.h=Math.max(2,o.v*k);yo+=o.h+gap;const s=band(x1+nw,eo,o.v*k,x2,o.y,o.h,o.c,`Sobres → ${o.k}: ${money(o.v)}`);eo+=o.v*k;return s}).join('');
  const node=(xx,y,h,fill,tip)=>`<rect x="${xx}" y="${y}" width="${nw}" height="${h}" rx="2" fill="${fill}" data-tip="${esc(tip)}"/>`;
  const lab=(xx,y,name,v,anchor='start')=>`<text x="${xx}" y="${y-2}" text-anchor="${anchor}" class="cc-lab">${esc(name)}</text><text x="${xx}" y="${y+12}" text-anchor="${anchor}" class="cc-tick">${money(v)}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="cc-svg cc-sk2" role="img" aria-label="Destino del efectivo esperado"><defs>${hatchDef(id)}</defs>${bands}${outs}
    ${node(x0,ey,eh,'var(--cc-exp)','Esperado iTam: '+money(f.expected))}${lab(x0-8,ey+eh/2,'Esperado iTam',f.expected,'end')}
    ${mid.map(m=>node(x1,m.y,m.h,m.hatch?`url(#${id})`:m.c,`${m.k}: ${money(m.v)}`)+lab(x1+nw+6,m.y+Math.min(m.h/2,18)+4,m.k,m.v)).join('')}
    ${out.map(o=>node(x2,o.y,o.h,o.c,`${o.k}: ${money(o.v)}`)+lab(x2+nw+6,o.y+o.h/2+2,o.k,o.v)).join('')}
    ${over?`<text x="${x1}" y="${H-2}" class="cc-tick">Rendido de más: ${money(over)}</text>`:''}</svg>`;
}

/* Aramco en columnas por día: venta en efectivo (clara) contra lo depositado en Brink's, con el Pago iTam encima. */
function aramcoCols(days){
  if(!days.length)return empty('Sin días de Aramco en el período.');
  const n=days.length,W=Math.max(1040,n*36+70),H=250,L=58,R=12,T=34,B=28,iw=W-L-R,ih=H-T-B;
  const max=Math.max(1,...days.map(d=>Math.max(d.open&&!d.pre?0:d.venta,d.dep+d.pago))),step=niceStep(max),top=Math.ceil(max/step)*step,y=v=>T+ih-Math.max(0,v)/top*ih;
  const grid=[];for(let v=0;v<=top+1;v+=step)grid.push(`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" class="${v===0?'cc-axis':'cc-grid'}"/><text x="${L-6}" y="${y(v)+4}" text-anchor="end" class="cc-tick">${short(v)}</text>`);
  const cw=iw/n,bw=Math.max(5,Math.min(22,cw*0.36)),dense=cw<120;
  const bar=(x,v0,v1,cls,r=3)=>v1-v0>0?`<rect x="${x.toFixed(1)}" y="${y(v1).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1,y(v0)-y(v1)).toFixed(1)}" rx="${r}" class="${cls}"/>`:'';
  const cols=days.map((d,i)=>{const cx=L+cw*i+cw/2,bare=d.open&&!d.pre,st=bare?'':d.deuda>0?'crit':d.deuda<0?'cool':'good';
    const lab=bare?'':d.deuda>0?(dense?'−':'debes ')+short(d.deuda).replace('$',dense?'':'$'):d.deuda<0?(dense?'+':'de más ')+short(-d.deuda).replace('$',dense?'':'$'):'✓';
    const ly=y(Math.max(bare?0:d.venta,d.dep+d.pago))-7-(dense&&n>16&&i%2?12:0);
    const tip=`${d.day.split('-').reverse().join('-')}${d.pre?' (preliminar)':bare?' (Aramco aún no cierra)':''}&#10;Venta en efectivo ${bare?'—':money(d.venta)}&#10;Depositado ${money(d.dep)}${d.pago?` · Pago iTam ${money(d.pago)}`:''}${!bare&&d.deuda?`&#10;${d.deuda>0?'Debes '+money(d.deuda):'De más '+money(-d.deuda)}`:''}`;
    return `<g class="${d.pre||bare?'cc-pre':''}" data-tip="${tip}">${bare?'':bar(cx-bw-1,0,d.venta,'cc-cx')}${bar(cx+1,0,d.dep,'cc-cr')}${d.pago?bar(cx+1,d.dep,d.dep+d.pago,'cc-cp',2):''}
      <rect x="${cx-cw/2}" y="${T}" width="${cw}" height="${ih}" fill="transparent"/>
      ${lab?`<text x="${cx}" y="${ly}" text-anchor="middle" class="cc-lab ${st}">${lab}</text>`:''}
      <text x="${cx}" y="${H-8}" text-anchor="middle" class="cc-tick">${+d.day.slice(8)}${d.pre||bare?'◷':''}</text></g>`}).join('');
  return `<div class="cc-leg"><span><i style="background:var(--cc-exp)"></i>Venta en efectivo (Aramco)</span><span><i style="background:var(--cc-s2)"></i>Depositado en Brink's</span><span><i style="background:var(--cc-s3)"></i>Pago iTam</span>${dense?'<span>− debes · + depositado de más</span>':''}<span>◷ Aramco aún no cierra el día</span></div>
    <div class="cc-arw"><svg viewBox="0 0 ${W} ${H}" class="cc-svg" style="min-width:${Math.round(W*0.8)}px" role="img" aria-label="Venta en efectivo contra depositado, por día">${grid.join('')}${cols}</svg></div>`;
}

/* Medidor de % conciliado. */
const meter=pct=>`<div class="cc-meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${Math.min(100,Math.max(0,pct))}%"></i></div>`;

root.CashCharts=Object.freeze({donut,pctTrend,dumbbell,sparkRows,shiftCols,mosaic,timeline,sankey,aramcoCols,aramco,stock,stockHead,heatmap,bars,shifts,hero,ring,workers,workersBars,flow,grouped,history,methods,ranking,custody,calendar,meter,money,short,STATUS,DAY_IC});
})(typeof window!=='undefined'?window:globalThis);
