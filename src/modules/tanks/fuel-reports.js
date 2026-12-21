(function(){
'use strict';

/* Estanques › informe diario del controlador y guías de despacho (administrador y jefa de isla).
   Se sube el PDF del controlador (reporte del período) o la guía del distribuidor; la app lee el texto
   con InvoicePdf.extractText y lo guarda en state.tankReadings como {kind:'informe'} o {kind:'guia'}
   (las jefas ya pueden guardar tankReadings: no necesita migración). Las otras pantallas que usan
   tankReadings miran solo 'varillaje' y 'recepcion', así que estos registros no las afectan.
   Cálculos en fuel-report-calc.js. Pestañas: Informe diario, Agua, Cuándo pedir, Surtidores,
   Descargas y guías (las dibuja tanks.js con FuelReportsUI.html). */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.FuelReportCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const role=()=>window.ShiftControlPermissions?.getRole?.()||null;
const isAdmin=()=>role()==='ADMIN';
const canRecord=()=>isAdmin()||window.ShiftControlPermissions?.canUseAction?.('tanks.record')===true;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const who=()=>(typeof window.authenticatedDisplayName==='function'&&window.authenticatedDisplayName())||(isAdmin()?'Administrador':'Jefa');
const num=(v,d=0)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('es-CL',{minimumFractionDigits:d,maximumFractionDigits:d});
const L=(v,d=0)=>v===null||v===undefined?'—':`${num(v,d)} L`;
const signed=(v,d=0)=>v===null||v===undefined?'—':`${v>0?'+':v<0?'−':''}${num(Math.abs(v),d)}`;
const pct=v=>v===null||v===undefined?'—':`${signed(v,2)} %`;
const dm=iso=>iso?`${String(iso).slice(8,10)}-${String(iso).slice(5,7)}`:'—';
const hm=stamp=>stamp?String(stamp).slice(11,16):'';
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  up:'<path d="M12 20V9M7 14l5-5 5 5"/><path d="M5 4h14"/>',
  doc:'<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M9.5 12h5M9.5 16h5"/>',
  drop:'<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  truck:'<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  pump:'<path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M4 21h12M8 8h4"/><path d="M15 9h2l2 2v6a1.5 1.5 0 0 1-3 0v-3h-1"/>',
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  copy:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  check:'<path d="m5 12 5 5 9-10"/>'
};
const VIEWS=[['informe','Informe diario'],['agua','Agua'],['pedir','Cuándo pedir'],['surtidores','Surtidores'],['descargas','Descargas y guías']];
const KEEP=400; // informes guardados (algo más de un año)

/* ------------------------------------------------------------ datos */
const all=()=>{const s=state();return Array.isArray(s?.tankReadings)?s.tankReadings:[]};
const reports=()=>Calc()?Calc().sortReports(all()):[];
const guides=()=>all().filter(r=>r&&r.kind==='guia');
const settings=()=>state()?.settings||{};
const tolerance=()=>window.TankModule?.tolerance?.()||0.5;
const waterLimit=()=>{const n=Number(settings().fuelWaterLimit);return n>0?n:40};
const orderDays=()=>{const n=Number(settings().fuelOrderDays);return n>0?n:2.5};
const has=()=>all().some(r=>r&&(r.kind==='informe'||r.kind==='guia'));

const S={report:null,tank:null,basis:3,layer:null,files:[],busy:false,error:'',claim:null,claimTo:null};

/* --------------------------------------------------------- piezas */
const kpi=(label,value,note,tone='')=>`<div class="sx-kpi ${tone}"><small>${esc(label)}</small><b>${value}</b><span>${note}</span></div>`;
const chip=(tone,text)=>`<span class="sx-chip ${tone}">${esc(text)}</span>`;
const card=(title,sub,body,extra='')=>`<div class="sx-card"${extra}><div class="sx-ph"><div><h3>${title}</h3>${sub?`<p class="sx-sub">${sub}</p>`:''}</div></div>${body}</div>`;
const note=text=>`<p class="fr-note">${text}</p>`;
const name=key=>Calc().productName(key);
const tankName=t=>`${t.n} · ${name(t.product)}`;
const TCOL={'93':'s1','97':'s2',DIESEL:'s3',KERO:'s4'};

function uploadButtons(){
  if(!canRecord())return '';
  return `<button type="button" class="btn" data-fr-upload="guia">${svg(ICON.doc)}Subir guía</button><button type="button" class="btn primary" data-fr-upload="informe">${svg(ICON.up)}Subir informe del día</button>`;
}
function emptyState(view){
  const guide=view==='descargas';
  return `<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(guide?ICON.doc:ICON.up)}</span><b>${guide?'Todavía no hay informes ni guías':'Todavía no hay informes del controlador'}</b>
    En el controlador de surtidores: Reportes › Período › «Versión para Imprimir» y guárdalo como PDF. Súbelo cada día${guide?' y, cuando llegue camión, sube también la guía de despacho':''}: la app lee los litros sola.
    ${canRecord()?`<button type="button" class="btn primary" data-fr-upload="${guide?'guia':'informe'}" style="margin-top:14px">${svg(ICON.up)}${guide?'Subir guía':'Subir informe del día'}</button>`:''}</div></div>`;
}

/* -------------------------------------------------- 1. Informe diario */
function reportView(list){
  const C=Calc(),tol=tolerance();
  const r=list.find(x=>x.id===S.report)||list[list.length-1];
  S.report=r.id;
  const rec=C.reconcile(r,tol);
  const okCount=rec.filter(t=>t.status==='ok').length,checked=rec.filter(t=>t.status!=='na').length;
  const outs=rec.filter(t=>t.status==='out'),disch=rec.filter(t=>t.status==='disch');
  const wet=rec.filter(t=>t.waterL>0).sort((a,b)=>b.waterL-a.waterL)[0];
  const tl=C.timeline(list);
  const missing=tl.filter(x=>x.type==='gap');
  const kpis=`<div class="sx-kpis">${kpi('Último informe',dm(r.date),`período ${esc(r.period)} · ${dm(r.from)} ${hm(r.from)} → ${hm(r.to)}`)}
    ${kpi('Vendido',L(r.total),`${r.pay?.length||0} formas de pago`)}
    ${kpi('Estanques',`${okCount} de ${checked}`,outs.length?`no cuadra: ${outs.map(t=>name(t.product)).join(', ')}`:disch.length?'día con descarga':'cuadran',outs.length?'bad':disch.length&&okCount<checked?'warn':'ok')}
    ${kpi('Agua',wet?L(wet.waterL,1):'Sin agua',wet?`${esc(name(wet.product))} · ${num(wet.waterMmEnd,1)} mm`:'en todos los estanques',wet&&wet.waterL>waterLimit()?'bad':wet?'warn':'ok')}</div>`;
  const strip=`<div class="fr-tanks">${r.tanks.map(t=>{const fill=t.capacity?Math.min(100,t.end/t.capacity*100):null;return `<div class="sx-card fr-tank"><div class="fr-lv"><i class="${TCOL[t.product]||'s1'}" style="height:${fill===null?0:fill.toFixed(0)}%"></i>${t.waterL>0?'<u></u>':''}</div><div><small>${esc(tankName(t))}</small><b>${L(t.end)}</b><span>${fill===null?'':`${num(fill)} % de ${L(t.capacity)}`}</span>${t.waterL>0?`<span class="fr-w">agua ${num(t.waterL,1)} L</span>`:''}</div></div>`}).join('')}</div>`;
  const seg=list.length>1?`<div class="sx-seg fr-days">${list.slice(-8).map(x=>`<button type="button" class="${x.id===r.id?'on':''}" data-fr-report="${esc(x.id)}">${dm(x.date)}</button>`).join('')}</div>`:'';
  const ST={ok:['ok','Cuadra'],out:['bad','No cuadra'],disch:['warn','Día con descarga'],na:['','Poco volumen']};
  const rows=rec.map(t=>{const [tone,label]=ST[t.status];return `<tr><td><b>${esc(tankName(t))}</b></td><td class="n sx-hide-m">${num(t.start)}</td><td class="n sx-hide-m">${t.disch?num(t.disch):'—'}</td><td class="n sx-hide-m">${num(t.end)}</td><td class="n">${num(t.byStock)}</td><td class="n">${num(t.byPump)}</td><td class="n ${t.status==='out'?'fr-bad':''}">${signed(t.diff,1)}</td><td class="n ${t.status==='out'?'fr-bad':''}">${t.status==='na'?'—':pct(t.pct)}</td><td>${chip(tone,label)}</td></tr>`}).join('');
  const table=`<div class="sx-tw"><table class="sx-table"><thead><tr><th>Estanque</th><th class="n sx-hide-m">Inicial</th><th class="n sx-hide-m">Descarga</th><th class="n sx-hide-m">Final</th><th class="n">Según stock</th><th class="n">Surtidores</th><th class="n">Dif.</th><th class="n">%</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  const alerts=[
    disch.length?`<div class="sx-alert warn fr-al"><span class="sx-ico warn">${svg(ICON.truck)}</span><div><b>${disch.map(t=>name(t.product)).join(' y ')}: llegó camión</b>La sonda mide la descarga mientras se sigue vendiendo y se queda corta. Lo que no cuadró (${disch.map(t=>L(Math.abs(t.diff))).join(' y ')}) se suma a la descarga en «Descargas y guías».</div></div>`:'',
    outs.length?`<div class="sx-alert fr-al"><span class="sx-ico bad">${svg(ICON.alert)}</span><div><b>${outs.map(t=>name(t.product)).join(' y ')}: fuera de ±${num(tol,1)} %</b>${outs.map(t=>`${name(t.product)}: los surtidores marcaron ${L(Math.abs(t.diff))} ${t.diff<0?'más':'menos'} de lo que bajó el estanque`).join(' · ')}. Si se repite varios días, conviene calibrar los surtidores o revisar la tabla de la sonda.</div></div>`:''
  ].join('');
  const recCard=`<div class="sx-card"><div class="sx-ph"><div><h3>Cuadratura del ${dm(r.date)}</h3><p class="sx-sub">Según stock = lo que bajó el estanque (con descargas) · en litros · la 95 sale mitad del 93 y mitad del 97</p></div>${seg}</div>${table}${alerts}</div>`;
  // Gráfico de diferencias por día del estanque elegido.
  const tanks=r.tanks.filter(t=>t.product!=='KERO');
  if(!tanks.some(t=>t.n===S.tank))S.tank=(outs[0]||tanks.find(t=>t.product==='DIESEL')||tanks[0])?.n;
  const sel=tanks.find(t=>t.n===S.tank);
  const series=list.slice(-14).map(x=>{const t=C.reconcile(x,tol).find(y=>y.n===S.tank);return t&&t.pct!==null?{date:x.date,diff:t.diff,pct:t.pct,status:t.status}:null}).filter(Boolean);
  const tseg=`<div class="sx-seg">${tanks.map(t=>`<button type="button" class="${t.n===S.tank?'on':''}" data-fr-tank="${t.n}">${esc(name(t.product))}</button>`).join('')}</div>`;
  const chart=sel?`<div class="sx-card"><div class="sx-ph"><div><h3>Diferencia de cada día · ${esc(name(sel.product))}</h3><p class="sx-sub">Según stock contra surtidores, en % · franja = tolerancia ±${num(tol,1)} %</p></div></div>${tseg}${diffChart(series,tol)}</div>`:'';
  const gapNote=missing.length?`<div class="sx-alert info"><span class="sx-ico info">${svg(ICON.doc)}</span><div><b>Falta${missing.length>1?'n':''} el informe del ${missing.map(g=>dm(g.date)).join(', ')}</b>Igual se reconstruye con los totalizadores (${missing.map(g=>`${L(g.total)} vendidos el ${dm(g.date)}`).join(' · ')}). Si lo tienes, súbelo y queda completo.</div></div>`:'';
  return `${kpis}${gapNote}${strip}${recCard}<div class="fr-g2">${chart}${listCard(list)}</div>`;
}
function diffChart(rows,tol){
  if(rows.length<1)return `<div class="sx-empty" style="padding:22px 10px">Sin días para comparar.</div>`;
  const top=Math.max(tol*2,...rows.map(r=>Math.abs(r.pct)))*1.15;
  const y=v=>50-v/top*50;
  const cols=rows.map(r=>{
    const h=Math.abs(r.pct)/top*50,pos=r.pct>=0?`bottom:50%;height:${h}%`:`top:50%;height:${h}%`;
    const cls=r.status==='out'?'out':r.status==='disch'?'dis':'';
    return `<div class="col" title="${dm(r.date)} · ${signed(r.diff,1)} L · ${pct(r.pct)}${r.status==='disch'?' · día con descarga':''}"><div class="b ${cls}" style="${pos}"></div><span class="lb">${dm(r.date)}</span></div>`;
  }).join('');
  return `<div class="tk-chart fr-chart"><div class="band" style="top:${y(tol)}%;bottom:${100-y(-tol)}%"></div><div class="zero"></div><div class="cols${rows.length>8?' dense':''}" style="grid-template-columns:repeat(${rows.length},1fr)">${cols}</div></div>
    <div class="tk-legend"><span><i style="background:var(--sx-info)"></i>Dentro de tolerancia</span><span><i style="background:var(--sx-bad)"></i>Fuera</span><span><i class="fr-dis"></i>Día con descarga</span></div>`;
}
function listCard(list){
  const rows=list.slice().reverse().slice(0,10).map(r=>`<tr><td><b>${dm(r.date)}</b><small>período ${esc(r.period)}</small></td><td class="sx-hide-m">${dm(r.from)} ${hm(r.from)} → ${dm(r.to)} ${hm(r.to)}</td><td class="n">${L(r.total)}</td><td class="sx-hide-m">${esc(r.createdBy||'—')}</td>${isAdmin()?`<td><button type="button" class="btn tk-del" data-fr-del="${esc(r.id)}" title="Eliminar informe" aria-label="Eliminar informe del ${dm(r.date)}">${svg(ICON.x)}</button></td>`:''}</tr>`).join('');
  return card('Informes cargados',`${list.length} en total · se puede subir uno atrasado cuando quieras`,`<div class="sx-tw"><table class="sx-table"><thead><tr><th>Día</th><th class="sx-hide-m">Período</th><th class="n">Vendido</th><th class="sx-hide-m">Subió</th>${isAdmin()?'<th></th>':''}</tr></thead><tbody>${rows}</tbody></table></div>`);
}

/* ------------------------------------------------------------ 2. Agua */
function waterView(list){
  const C=Calc(),limit=waterLimit();
  const w=C.water(list,{limit,jump:5});
  const top=w.tanks.slice().sort((a,b)=>(b.liters||0)-(a.liters||0))[0];
  const dry=w.tanks.filter(t=>!(t.liters>0));
  const kpis=`<div class="sx-kpis">${kpi(top&&top.liters>0?`Agua en ${name(top.product)}`:'Agua',top&&top.liters>0?L(top.liters,1):'Sin agua',top&&top.liters>0?`${num(top.mm,1)} mm · ${dm(w.date)}`:`al ${dm(w.date)}`,top&&top.liters>limit?'bad':top&&top.liters>0?'warn':'ok')}
    ${kpi('Contra el informe anterior',top&&top.delta!==null?`${signed(top.delta,1)} L`:'—',top&&top.delta!==null?'en el mismo estanque':'falta un informe anterior',top&&top.delta>=5?'warn':'')}
    ${kpi('Sin agua',dry.length?`${dry.length} de ${w.tanks.length}`:'Ninguno',dry.map(t=>name(t.product)).join(', ')||'todos tienen algo',dry.length===w.tanks.length?'ok':'')}
    ${kpi('Aviso al celular',`Sobre ${num(limit)} L`,'o si sube 5 L de un día a otro')}</div>`;
  const alerts=w.alerts.map(t=>`<div class="sx-alert${t.status==='bad'?'':' warn'}"><span class="sx-ico ${t.status==='bad'?'bad':'warn'}">${svg(ICON.drop)}</span><div><b>${esc(name(t.product))}: ${L(t.liters,1)} de agua</b>${t.status==='bad'?`Sobre el aviso de ${num(limit)} L.`:`Subió ${num(t.delta,1)} L desde el informe anterior.`} Revisar y drenar antes de la próxima descarga: el agua en el combustible daña los motores de los clientes.</div></div>`).join('');
  const wetTanks=Object.keys(w.series).filter(n=>w.series[n].some(p=>p.liters>0));
  const chart=wetTanks.length?waterChart(w,wetTanks,limit):`<div class="sx-empty" style="padding:26px 10px"><span class="sx-ico ok">${svg(ICON.drop)}</span><b>Ningún estanque tiene agua</b>en los informes cargados.</div>`;
  const ST={bad:['bad','Sobre el aviso'],warn:['warn','Subió de golpe'],some:['warn','Bajo el aviso'],ok:['ok','Sin agua'],na:['','Sin dato']};
  const table=`<div class="sx-tw"><table class="sx-table"><thead><tr><th>Estanque</th><th class="n">Altura</th><th class="n">Agua</th><th class="n">Cambio</th><th></th></tr></thead><tbody>${w.tanks.map(t=>{const [tone,label]=ST[t.status];return `<tr><td><b>${esc(t.label)}</b></td><td class="n">${num(t.mm,1)} mm</td><td class="n">${L(t.liters,1)}</td><td class="n">${t.delta===null?'—':`${signed(t.delta,1)} L`}</td><td>${chip(tone,label)}</td></tr>`}).join('')}</tbody></table></div>`;
  return `${kpis}${alerts}<div class="fr-g2">${card('Agua en los estanques','Litros al cierre de cada informe',chart)}${card(`Al ${dm(w.date)} por estanque`,'Del «Informe de stock por tanque» del controlador',table)}</div>${isAdmin()?settingsLink():''}`;
}
function waterChart(w,tanks,limit){
  const dates=[...new Set(tanks.flatMap(n=>w.series[n].map(p=>p.date)))].sort();
  const max=Math.max(limit*1.2,...tanks.flatMap(n=>w.series[n].map(p=>p.liters||0)))*1.08;
  const W=620,H=220,l=44,r=14,t=14,b=28,iw=W-l-r,ih=H-t-b;
  const x=i=>l+(dates.length===1?iw/2:i/(dates.length-1)*iw),y=v=>t+(1-v/max)*ih;
  const step=max>150?50:max>60?20:10;
  let grid='';for(let v=0;v<=max;v+=step)grid+=`<line x1="${l}" x2="${W-r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="g"/><text x="${l-6}" y="${(y(v)+4).toFixed(1)}" text-anchor="end">${v}</text>`;
  const thr=`<line x1="${l}" x2="${W-r}" y1="${y(limit).toFixed(1)}" y2="${y(limit).toFixed(1)}" class="thr"/><text x="${W-r}" y="${(y(limit)-6).toFixed(1)}" text-anchor="end" class="thr-t">Aviso ${num(limit)} L</text>`;
  const every=Math.ceil(dates.length/8);
  const xl=dates.map((d,i)=>i%every===0||i===dates.length-1?`<text x="${x(i).toFixed(1)}" y="${H-8}" text-anchor="middle">${dm(d)}</text>`:'').join('');
  const lines=tanks.map(n=>{
    const pts=w.series[n].filter(p=>p.liters!==null).map(p=>[x(dates.indexOf(p.date)),y(p.liters),p]);
    const t0=w.tanks.find(z=>String(z.n)===String(n));const col=TCOL[t0?.product]||'s1';
    return `<path d="${pts.map((p,i)=>`${i?'L':'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" class="ln ${col}"/>${pts.map(p=>`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="5" class="pt ${col}"><title>${esc(t0?.label||n)} · ${dm(p[2].date)} · ${num(p[2].liters,1)} L (${num(p[2].mm,1)} mm)</title></circle>`).join('')}`;
  }).join('');
  const legend=tanks.length>1?`<div class="tk-legend">${tanks.map(n=>{const t0=w.tanks.find(z=>String(z.n)===String(n));return `<span><i class="fr-sw ${TCOL[t0?.product]||'s1'}"></i>${esc(t0?.label||n)}</span>`}).join('')}</div>`:'';
  return `${legend}<svg class="fr-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Agua por estanque">${grid}${thr}${lines}${xl}</svg>`;
}

/* ------------------------------------------------------ 3. Cuándo pedir */
function orderView(list){
  const C=Calc(),od=orderDays();
  const a=C.autonomy(list,{days:S.basis,fill:95,orderDays:od});
  const rank=a.tanks.filter(t=>t.days!==null).sort((x,y)=>x.days-y.days);
  const first=rank[0];
  const today=a.tanks.filter(t=>t.status==='today'),soon=a.tanks.filter(t=>t.status==='soon');
  const room=[...today,...soon].reduce((s,t)=>s+(t.room||0),0);
  const lastTruck=C.discharges(list,guides()).list.slice(-1)[0];
  const basis=`<div class="sx-seg">${[3,7].map(d=>`<button type="button" class="${S.basis===d?'on':''}" data-fr-basis="${d}">Promedio ${d} días</button>`).join('')}</div>`;
  const kpis=`<div class="sx-kpis">${kpi('Se acaba primero',first?esc(name(first.product)):'—',first?`en ~${daysText(first.days)}`:'faltan informes',first&&first.status==='today'?'bad':first&&first.status==='soon'?'warn':'ok')}
    ${kpi('Para pedir hoy',today.length?`${today.length} ${today.length===1?'producto':'productos'}`:'Nada',today.length?today.map(t=>name(t.product)).join(' y '):soon.length?`mañana: ${soon.map(t=>name(t.product)).join(' y ')}`:'alcanza para varios días',today.length?'bad':soon.length?'warn':'ok')}
    ${kpi('Caben',room?L(room):'—',room?`${[...today,...soon].map(t=>name(t.product)).join(' + ')}, hasta el 95 %`:'nada urgente')}
    ${kpi('Último camión',lastTruck?dm(lastTruck.date):'—',lastTruck?`${esc(name(lastTruck.product))} · ${L(lastTruck.real)}`:'sin descargas en los informes')}</div>`;
  const ST={today:['bad','Pedir hoy'],soon:['warn','Pedir mañana'],ok:['ok','Alcanza'],na:['','Sin datos']};
  const rows=a.tanks.map(t=>{
    const [tone,label]=ST[t.status];
    const w=t.days===null?0:Math.min(t.days/14,1)*100;
    return `<div class="fr-au"><div><b>${esc(name(t.product))}</b><small>${t.perDay?`vende ~${L(t.perDay)} al día`:'sin ventas suficientes'}</small></div>
      <div><div class="fr-tr"><i class="${tone||'s1'}" style="width:${w.toFixed(0)}%"></i><s style="left:${(od/14*100).toFixed(1)}%" title="${num(od,1)} días"></s></div><small>${L(t.stock)} en el estanque${t.runsOut&&t.status!=='ok'?` · se acaba ~${dm(t.runsOut)} ${hm(t.runsOut)}`:''}</small></div>
      <div class="r"><b class="big">${daysText(t.days)}</b><small>alcanza</small></div>
      <div class="r"><b>${L(t.room)}</b><small>caben</small>${chip(tone,label)}</div></div>`;
  }).join('');
  return `<div class="fr-bar">${basis}</div>${kpis}${card('¿Para cuántos días alcanza?',`Barra = días de stock (hasta 14) · la raya marca ${num(od,1)} días · al ${dm(a.date)} ${hm(a.at)}`,`<div>${rows}</div>${note(`La 95 no tiene estanque propio: sale mitad del 93 y mitad del 97, y así se cuenta. «Caben» es hasta el 95 % de la capacidad. El promedio usa los últimos ${S.basis} días con informe (un día sin informe sale de los totalizadores). Te llega un aviso al celular cuando un combustible alcanza para menos de ${num(od,1)} días.`)}`)}${isAdmin()?settingsLink():''}`;
}
const daysText=d=>d===null||d===undefined?'—':d>365?'más de 1 año':d>=60?'más de 60 días':`${num(d,1)} días`;

/* ------------------------------------------------------- 4. Surtidores */
function pumpsView(list){
  const C=Calc();
  const recent=list.slice(-7);
  const p=C.pumps(recent);
  const products=['93','95','97','DIESEL'];
  const pumps=Object.keys(p.grid).map(Number).filter(n=>products.some(k=>k in p.grid[n])).sort((a,b)=>a-b);
  const kero=Object.keys(p.grid).map(Number).filter(n=>'KERO' in p.grid[n]);
  const max=Math.max(1,...pumps.flatMap(n=>products.map(k=>p.grid[n][k]||0)));
  const lvl=v=>v<=0?'zero':v<max*.25?'l1':v<max*.5?'l2':v<max*.75?'l3':'l4';
  const grid=`<div class="fr-pg" style="grid-template-columns:minmax(70px,auto) repeat(4,minmax(0,1fr))"><div></div>${products.map(k=>`<div class="h">${esc(k==='DIESEL'?'Diésel':k)}</div>`).join('')}${pumps.map(n=>`<div class="s" data-n="S${n}">Surtidor ${n}</div>${products.map(k=>{const v=p.grid[n][k];return v===undefined?'<div class="c na">—</div>':`<div class="c ${lvl(v)}" title="Surtidor ${n} · ${esc(name(k))} · ${num(v,1)} L">${v>0&&v<100?num(v,1):num(v)}</div>`}).join('')}`).join('')}</div>`;
  const gapL=p.gaps.reduce((s,g)=>s+g.total,0);
  const kpis=`<div class="sx-kpis">${kpi('Totalizadores',p.jumps.length?`${p.jumps.length} ${p.jumps.length===1?'salto':'saltos'}`:'Siguen',p.jumps.length?'venta fuera del sistema':`${p.hoses.length} mangueras sin saltos`,p.jumps.length?'bad':'ok')}
    ${kpi('Días sin informe',p.gaps.length?String(p.gaps.length):'Ninguno',p.gaps.length?`${L(gapL)} reconstruidos`:'todos los días con informe',p.gaps.length?'warn':'ok')}
    ${kpi('Sin uso',p.pumpsIdle.length?`Surtidor${p.pumpsIdle.length>1?'es':''} ${p.pumpsIdle.join(' y ')}`:'Ninguno',p.pumpsIdle.length?'menos de 100 L al día':'todos venden',p.pumpsIdle.length?'warn':'ok')}
    ${kpi('Sin control y pruebas',String(p.noControl.length+p.tests.length),p.noControl.length+p.tests.length?`${p.noControl.length} sin control · ${p.tests.length} pruebas`:'ningún registro',p.noControl.length?'bad':p.tests.length?'warn':'ok')}</div>`;
  const found=[];
  p.jumps.forEach(j=>found.push(['bad','Salto de totalizador',`Entre el informe del ${dm(j.from)} y el siguiente: ${j.hoses.map(h=>`surtidor ${h.pump} manguera ${h.hose} (${esc(name(h.product))}) ${signed(h.sold,1)} L`).join(' · ')}. Es venta que no pasó por el controlador.`,'Revisar']));
  p.gaps.forEach(g=>{
    const by={};g.hoses.forEach(h=>{by[h.product]=(by[h.product]||0)+Math.max(0,h.sold)});
    found.push(['info',`El ${dm(g.date)} se reconstruye sin informe`,`Restando el final del informe anterior al inicial del siguiente, manguera por manguera: ${Object.entries(by).map(([k,v])=>`${L(v)} de ${name(k)}`).join(', ')}.`,'Cuadra']);
    const rec=g.tanks.filter(t=>t.received>0);
    if(rec.length)found.push(['warn','Y ese día llegó camión',`Los surtidores vendieron más de lo que bajaron los estanques: ~${rec.map(t=>`${L(t.received)} de ${name(t.product)}`).join(', ')} tienen que haber entrado. Ver «Descargas y guías».`,'Ver guía']);
  });
  if(p.pumpsIdle.length)found.push(['warn',`Surtidor${p.pumpsIdle.length>1?'es':''} ${p.pumpsIdle.join(' y ')} casi sin uso`,`En ${num(p.days,0)} días: ${p.pumpsIdle.map(n=>`surtidor ${n} ${L(products.reduce((s,k)=>s+(p.grid[n]?.[k]||0),0),1)}`).join(', ')}. Si están cerrados a propósito, no es problema.`,'Revisar']);
  p.noControl.forEach(x=>found.push(['bad',`Venta sin control · ${dm(x.date)}`,`${esc(x.text)}`,'Revisar']));
  p.tests.forEach(x=>found.push(['warn',`Prueba de surtidor · ${dm(x.date)}`,`${esc(x.text)}`,'Ver']));
  if(!p.noControl.length&&!p.tests.length)found.push(['ok','Sin ventas sin control ni pruebas','Si aparece una en un informe, se muestra aquí con surtidor, manguera y litros.','OK']);
  const foundHtml=found.map(([tone,title,text,tag])=>`<div class="fr-f"><div><b>${title}</b><small>${text}</small></div>${chip(tone,tag)}</div>`).join('');
  const range=p.from===p.to?dm(p.to):`${dm(p.from)} al ${dm(p.to)}`;
  const keroNote=kero.length?note(`Kerosene: ${kero.map(n=>`surtidor ${n} ${L(p.grid[n].KERO,1)}`).join(' · ')}.`):'';
  return `${kpis}<div class="fr-g2">${card('Litros por surtidor y producto',`${range} · más oscuro = más litros · rojo = no vendió nada`,`${grid}<div class="tk-legend fr-heat-l"><span><i class="l1"></i>Poco</span><span><i class="l2"></i></span><span><i class="l3"></i></span><span><i class="l4"></i>Mucho</span><span><i class="zero"></i>0 L</span></div>${keroNote}`)}${card('Lo que encontró','Totalizadores, días sin informe y registros raros',foundHtml)}</div>`;
}

/* ----------------------------------------------------- 5. Descargas y guías */
function dischargeView(list){
  const C=Calc(),tol=tolerance();
  const g=guides();
  const res=C.discharges(list,g,{tolerance:tol});
  const lastG=res.guides.slice(-1)[0];
  const noGuide=res.list.filter(d=>d.status==='noguide');
  const month=(list[list.length-1]?.date||'').slice(0,7);
  const trucks=new Set(res.list.filter(d=>d.date.slice(0,7)===month).map(d=>d.date)).size;
  const kpis=`<div class="sx-kpis">${kpi(lastG?`Guía ${lastG.number}`:'Guías',lastG?(lastG.status==='ok'?'Cuadra':'Reclamar'):'—',lastG?`${signed(lastG.diff)} L en ${num(lastG.guide)} · ${pct(lastG.pct)}`:'todavía no hay guías juntadas',lastG?(lastG.status==='ok'?'ok':'bad'):'')}
    ${kpi('Descargas sin guía',String(noGuide.length),noGuide.length?noGuide.map(d=>`${name(d.product)} ${dm(d.date)}`).slice(0,3).join(', '):'todas tienen guía',noGuide.length?'warn':'ok')}
    ${kpi('Días con camión',String(trucks),month?`en ${monthName(month)}`:'')}
    ${kpi('Tolerancia',`${num(tol,1)} %`,`${L(5000*tol/100)} en 5.000`)}</div>`;
  const rows=res.list.slice().reverse().map(d=>{
    const st=d.status==='ok'?chip('ok','Cuadra'):d.status==='claim'?chip('bad','Reclamar'):chip('warn','Falta guía');
    return `<tr><td><b>${dm(d.date)}</b><small>${d.source==='gap'?'sin informe · totalizadores':`informe ${esc(d.period)} · sonda + cuadratura`}</small></td><td>${esc(name(d.product))}<small>estanque ${d.n}</small></td><td class="n"><b>${d.source==='gap'?'~':''}${num(d.real)}</b>${d.probe?`<small>sonda ${num(d.probe)}</small>`:''}</td><td class="n">${d.guide?`${num(d.guide.liters)}<small>N° ${esc(d.guide.number)}</small>`:'—'}</td><td class="n ${d.status==='claim'?'fr-bad':''}">${d.guide?signed(d.diff):''}</td><td class="n sx-hide-m ${d.status==='claim'?'fr-bad':''}">${d.guide?pct(d.pct):''}</td><td>${st}</td></tr>`;
  }).join('');
  const table=res.list.length?`<div class="sx-tw"><table class="sx-table"><thead><tr><th>Día</th><th>Producto</th><th class="n">Entró de verdad</th><th class="n">Guía</th><th class="n">Dif.</th><th class="n sx-hide-m">%</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="sx-empty" style="padding:22px 10px">Sin descargas en los informes cargados.</div>';
  const cmp=res.guides.slice(-3).reverse().map(x=>`<div class="fr-cmp"><div><small>Guía ${esc(x.number)}</small><b>${L(x.guide)}</b><span>${x.parts.map(p=>name(p.product)).join(' + ')}</span></div><div><small>Entró de verdad</small><b>${L(x.real)}</b><span>${[...new Set(x.parts.map(p=>dm(p.date)))].join(', ')}</span></div><div><small>Diferencia</small><b class="${x.status==='claim'?'fr-bad':''}">${signed(x.diff)} L</b><span>${x.parts.map(p=>`${signed(p.diff)} ${name(p.product)}`).join(' · ')}</span></div></div>`).join('');
  const lost=res.unmatched.map(u=>`<div class="fr-f"><div><b>Guía ${esc(u.guide.number)} · ${esc(name(u.line.product))} ${L(u.line.liters)}</b><small>Emitida el ${dm(u.guide.issued)}: no hay descarga de ese producto en los 4 días siguientes. Sube el informe del día en que llegó el camión.</small></div>${chip('warn','Sin descarga')}</div>`).join('');
  const glist=g.slice().sort((a,b)=>String(b.issued).localeCompare(String(a.issued))).slice(0,8).map(x=>`<tr><td><b>N° ${esc(x.number)}</b><small>${esc(x.supplier||'')}</small></td><td>${dm(x.issued)}</td><td class="sx-hide-m">${(x.lines||[]).map(l=>`${name(l.product)} ${num(l.liters)}`).join(' · ')}</td><td class="n">${L((x.lines||[]).reduce((s,l)=>s+l.liters,0))}</td>${isAdmin()?`<td><button type="button" class="btn tk-del" data-fr-del="${esc(x.id)}" title="Eliminar guía" aria-label="Eliminar guía ${esc(x.number)}">${svg(ICON.x)}</button></td>`:''}</tr>`).join('');
  const gcard=g.length?card('Guías cargadas',`${g.length} en total`,`<div class="sx-tw"><table class="sx-table"><thead><tr><th>Guía</th><th>Emitida</th><th class="sx-hide-m">Productos</th><th class="n">Litros</th>${isAdmin()?'<th></th>':''}</tr></thead><tbody>${glist}</tbody></table></div>`):'';
  const phone=canRecord()?`<div class="sx-card fr-up"><span class="sx-ico info">${svg(ICON.truck)}</span><div><b>¿Llegó camión?</b><small>Sube la guía de despacho en PDF: la app lee el número, la fecha y los litros, y la junta con la descarga.</small></div><button type="button" class="btn primary" data-fr-upload="guia">${svg(ICON.doc)}Subir guía</button></div>`:'';
  const claimCard=isAdmin()?claimsCard(res):'';
  return `${kpis}${phone}${claimCard}${card('Descargas',`«Entró de verdad» = lo que midió la sonda + lo que no cuadró ese día (o, sin informe, lo que vendieron los surtidores − lo que bajó el estanque) · sobre ${num(tol,1)} % se marca para reclamar`,`${table}${cmp}${lost}${note('La guía mide a 15 °C y el estanque a la temperatura del día, así que unos litros de diferencia son normales.')}`)}${gcard}`;
}
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const monthName=ym=>MONTHS[Number(ym.slice(5,7))-1]||ym;

function settingsLink(){return `<p class="fr-note" style="margin-top:0"><button type="button" class="sx-link" data-fr-settings>${svg(ICON.gear)}Cambiar cuándo avisa</button></p>`}

/* ------------------------------------------- 6. Comisiones (fuel.js) */
// Litros que cuentan para la comisión según el informe del controlador, contra lo cargado del POS.
// «Modo prueba»: solo compara; «Usar» abre el formulario de Comisiones ya lleno para revisarlo.
function commissionDay(date){
  return Calc().commissionDays(reports().filter(x=>x.date===date))[0]||null;
}
function commissionHtml(year,month,rows){
  if(!Calc())return '';
  const ym=`${year}-${String(month).padStart(2,'0')}`;
  const list=reports().filter(r=>String(r.date).slice(0,7)===ym);
  if(!list.length)return '';
  const C=Calc(),pos=new Map((rows||[]).map(r=>[r.sold_on,r]));
  // Una fila por jornada: los períodos del mismo día se suman (si no, el POS del día se compararía dos veces).
  const items=C.commissionDays(list).map(c=>{const p=pos.get(c.date);return {...c,pos:p?Number(p.retail_l)||0:null}});
  const both=items.filter(i=>i.pos!==null);
  const sumR=both.reduce((s,i)=>s+i.retail,0),sumP=both.reduce((s,i)=>s+i.pos,0);
  const diff=both.length?sumR-sumP:null,dp=both.length&&sumP?diff/sumP*100:null;
  const ok=dp!==null&&Math.abs(dp)<0.5;
  const tr=items.slice().reverse().map(i=>{
    const d=i.pos===null?null:i.retail-i.pos;const dpp=d!==null&&i.pos?d/i.pos*100:null;
    const posCell=i.pos===null?(isAdmin()?`<button type="button" class="fu-btn fr-use" data-fu="rep-load" data-date="${esc(i.date)}" title="Cargar estos litros en Comisiones">Usar</button>`:'—'):num(i.pos);
    return `<tr><td><b>${dm(i.date)}</b><small>${i.periods&&i.periods.length>1?'períodos':'período'} ${esc(i.period)}</small></td><td class="n">${num(i.total)}</td><td class="n">−${num(i.flota)}</td><td class="n">−${num(i.kerosene,1)}</td><td class="n"><b>${num(i.retail)}</b></td><td class="n">${posCell}</td><td class="n">${d===null?'':`${signed(d)}<small>${pct(dpp)}</small>`}</td></tr>`;
  }).join('');
  const last=list[list.length-1];
  const pays=(last.pay||[]).filter(p=>p.liters>0).sort((a,b)=>b.liters-a.liters);
  const top=Math.max(1,...pays.map(p=>p.liters));
  const bars=pays.map(p=>{const fleet=/^(flota|fleet)$/i.test(String(p.name).trim());return `<div class="fr-pay"><span>${esc(p.name)}<small>${L(p.liters)}</small></span><div class="fr-tr"><i class="${fleet?'s2':''}" style="width:${(p.liters/top*100).toFixed(0)}%"></i></div><b>$${num(p.amount)}</b></div>`}).join('');
  const verdict=both.length?`<div class="fu-${ok?'note':'warn'} fr-verdict"><b>${ok?'Cuadra':'No cuadra todavía'}:</b> en ${both.length} ${both.length===1?'día':'días'} con los dos datos, el informe da ${num(sumR)} L y el POS ${num(sumP)} L (${signed(diff)} L · ${pct(dp)}). ${ok?'Bajo 0,5 %: se podría usar solo el informe.':'Sobre 0,5 %: sigue usando el Excel del POS.'}</div>`:
    `<div class="fu-note fr-verdict">Para comparar, carga en Comisiones los mismos días desde el Excel del POS. Si la diferencia queda bajo 0,5 %, el informe del controlador basta para comisiones.</div>`;
  return `<div class="fu-card fr-cm"><div class="fr-cm-h"><div><h3>Informe del controlador vs. POS</h3><div class="fu-sub2">Litros que cuentan = total − flota − kerosene · ${list.length} ${list.length===1?'informe':'informes'} en el mes</div></div><span class="fr-test">Modo prueba</span></div>
    <div class="fr-cm-g"><div class="fr-tw"><table class="sx-table"><thead><tr><th>Día</th><th class="n">Total</th><th class="n">Flota</th><th class="n">Kero</th><th class="n">Cuenta</th><th class="n">POS</th><th class="n">Dif.</th></tr></thead><tbody>${tr}</tbody></table></div>
    <div><div class="fu-sub2" style="margin:0 0 6px">${dm(last.date)} por forma de pago · la flota (naranja) no cuenta</div>${bars}</div></div>
    ${verdict}<div class="fu-note">El controlador corta cerca de las 23:00 y el POS a medianoche: un día puede diferir en una hora de venta, pero el mes debería dar lo mismo.</div></div>`;
}

/* -------------------------------------------------------- pestañas */
function html(view){
  if(!Calc())return `<div class="sx-card"><div class="sx-empty">No se cargó el lector de informes.</div></div>`;
  const list=reports();
  const body=view==='descargas'&&!list.length&&!guides().length?emptyState(view):!list.length?emptyState(view):
    view==='agua'?waterView(list):view==='pedir'?orderView(list):view==='surtidores'?pumpsView(list):view==='descargas'?dischargeView(list):reportView(list);
  return `<div class="fr">${body}</div>`;
}

/* --------------------------------------------------------- reclamo */
/* Reclamo al distribuidor: cuando lo que entró al estanque no calza con la guía más allá de la tolerancia, se arma la
   carta con los datos del controlador. Se guarda en state.fuelClaims (solo administración) con su folio y si se envió. */
const claims=()=>{const s=state();return Array.isArray(s?.fuelClaims)?s.fuelClaims:[]};
const claimOf=number=>claims().find(c=>String(c.guide)===String(number))||null;
const dmyFull=iso=>iso?`${String(iso).slice(8,10)}-${String(iso).slice(5,7)}-${String(iso).slice(0,4)}`:'—';
const station=()=>window.AuthContext?.get?.()?.companyName||settings().stationName||'la estación';
function claimData(number){
  const C=Calc(),tol=tolerance();
  const res=C.discharges(reports(),guides(),{tolerance:tol});
  const g=res.guides.find(x=>String(x.number)===String(number));
  if(!g)return null;
  const guide=guides().find(x=>String(x.number)===String(number))||{};
  const reps=reports();
  const parts=g.parts.map(p=>{
    const rep=p.source==='report'?reps.find(r=>String(r.period)===String(p.period)):null;
    return {...p,tank:rep?(rep.tanks||[]).find(t=>t.n===p.n)||null:null};
  });
  return {number:String(g.number),guide:g.guide,real:g.real,diff:g.diff,pct:g.pct,status:g.status,issued:guide.issued||null,supplier:guide.supplier||'',parts,tolerance:tol};
}
function nextFolio(year){
  const used=claims().map(c=>String(c.folio||'')).filter(f=>f.startsWith(`REC-${year}-`)).map(f=>Number(f.slice(9))||0);
  return `REC-${year}-${String((used.length?Math.max(...used):0)+1).padStart(3,'0')}`;
}
function claimsCard(res){
  const list=res.guides.filter(g=>g.status==='claim'||claimOf(g.number)).slice().reverse();
  if(!list.length)return '';
  const rows=list.map(g=>{
    const c=claimOf(g.number);
    const st=c&&c.sentAt?chip('ok',`Enviado ${dm(c.sentAt.slice(0,10))}`):c?chip('warn',`${c.folio} · sin enviar`):chip('bad','Reclamar');
    return `<div class="fr-f"><div><b>Guía ${esc(g.number)} · ${signed(g.diff)} L (${pct(g.pct)})</b><small>${esc(g.parts.map(p=>`${name(p.product)} ${dm(p.date)}`).join(' · '))} · guía ${L(g.guide)}, entró ${L(g.real)}</small></div><div class="fr-cla">${st}<button type="button" class="btn" data-fr-claim="${esc(g.number)}">${svg(ICON.mail)}${c?'Ver reclamo':'Armar reclamo'}</button></div></div>`;
  }).join('');
  return card('Reclamos al distribuidor','La carta sale armada con los datos del controlador: la revisas, la descargas en PDF o copias el texto para el correo.',rows);
}
function claimLines(d){
  const by={};
  d.parts.forEach(p=>{const k=p.product;const x=by[k]=by[k]||{product:k,guide:0,real:0};x.guide+=p.guide.liters;x.real+=p.real});
  return Object.values(by).map(x=>({...x,diff:Math.round(x.real-x.guide),pct:(x.real-x.guide)/x.guide*100}));
}
function claimTexts(d,c,to){
  const lines=claimLines(d);
  const days=[...new Set(d.parts.map(p=>dmyFull(p.date)))].join(' y ');
  const tanks=[...new Set(d.parts.map(p=>`el estanque ${p.n} (${name(p.product).toLowerCase()})`))].join(' y ');
  const periods=[...new Set(d.parts.filter(p=>p.source==='report').map(p=>p.period))];
  const gap=d.parts.some(p=>p.source==='gap');
  const probe=d.parts.filter(p=>p.probe!==null&&p.probe!==undefined).reduce((s,p)=>s+p.probe,0);
  const adj=d.parts.filter(p=>p.source==='report').reduce((s,p)=>s+(p.real-p.probe),0);
  const short=d.diff<0;
  const how=[periods.length?`El volumen recibido sale del informe del controlador del período ${periods.join(', ')}: lo que midió la sonda en la descarga (${num(probe,1)} L) más lo que no cuadró ese día entre lo que bajó el estanque y lo que vendieron los surtidores (${signed(adj,1)} L).`:'',
    gap?'Para el día sin informe del controlador, el volumen recibido se calcula con los totalizadores de los surtidores y el stock de los estanques antes y después.':''].filter(Boolean).join(' ');
  const ask=short?`Solicitamos la nota de crédito por ${num(Math.abs(d.diff))} litros${lines.length>1?' en total':''} o la reposición del producto.`:'Lo informamos para su revisión.';
  const fecha=dmyFull(new Date().toISOString().slice(0,10));
  const intro=`Informamos una diferencia en la descarga de la guía de despacho electrónica N° ${d.number}${d.issued?`, emitida el ${dmyFull(d.issued)}`:''}, recibida el ${days} en ${tanks}.`;
  const total=`La diferencia total es de ${signed(d.diff)} L (${pct(d.pct)}), sobre la tolerancia de ${num(d.tolerance,1)} %.`;
  const text=[`Reclamo por diferencia en descarga${c?` · Folio ${c.folio}`:''}`,`${station()} · ${fecha}`,'',`Señores ${to||'distribuidor'}:`,'',intro,'',
    ...lines.map(l=>`${name(l.product)}: guía ${num(l.guide)} L, recibido ${num(l.real)} L, diferencia ${signed(l.diff)} L (${pct(l.pct)})`),'',how,total,'',ask,'','Atentamente,',`Administración ${station()}`].join('\n');
  const rows=lines.map(l=>`<tr><td>${esc(name(l.product))}</td><td class="n">${L(l.guide)}</td><td class="n">${L(l.real)}</td><td class="n"><b>${signed(l.diff)} L (${pct(l.pct)})</b></td></tr>`).join('');
  const html=`<div class="fr-letter"><div class="fr-lh"><div><h4>Reclamo por diferencia en descarga</h4><small>${esc(station())} · ${fecha}</small></div><small>${c?`Folio ${esc(c.folio)}`:'Folio al descargar o enviar'}</small></div>
    <p>Señores ${esc(to||'distribuidor')}:</p><p>${esc(intro)}</p>
    <table><thead><tr><th>Producto</th><th class="n">Guía</th><th class="n">Recibido</th><th class="n">Diferencia</th></tr></thead><tbody>${rows}</tbody></table>
    <p>${esc(how)}</p><p>${esc(total)}</p><p>${esc(ask)}</p><p>Atentamente,<br><b>Administración ${esc(station())}</b></p></div>`;
  return {text,html};
}
function claimLayer(){
  const d=claimData(S.claim);
  if(!d)return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Reclamo"><h3>Reclamo</h3><p>No encontré la guía ${esc(S.claim)}.</p><div class="sx-mod-acts"><button type="button" class="btn" data-fr-close>Cerrar</button></div></div>`;
  const c=claimOf(d.number);
  if(S.claimTo===null)S.claimTo=c?.to||d.supplier||'';
  const det=d.parts.map(p=>{
    const t=p.tank;
    const rows=[[`Guía · ${name(p.product)}`,L(p.guide.liters)],
      ...(t?[[`Stock al empezar el período ${p.period}`,L(t.start,1)],['Descarga medida por la sonda',L(t.disch,1)],[`Stock al terminar el período`,L(t.end,1)],['Vendido por los surtidores en el período',L(t.byPump,1)],
        ['Lo que no cuadró ese día (se suma a la descarga)',`${signed((t.byPump||0)-(t.byStock||0),1)} L`],['Agua al empezar / al terminar',`${num(t.waterMmStart,1)} mm / ${num(t.waterMmEnd,1)} mm`]]
        :[['Sin informe del día','reconstruido con los totalizadores']]),
      [`Entró de verdad al estanque ${p.n}`,`<b>${L(p.real)}</b>`],['Diferencia',`<b class="${p.status==='claim'?'fr-bad':''}">${signed(p.diff)} L (${pct(p.pct)})</b>`]];
    return `<div class="fr-cd"><small>${dm(p.date)} · estanque ${p.n} · ${esc(name(p.product))}${p.period?` · informe ${esc(p.period)}`:''}</small>${rows.map(([a,b])=>`<div><span>${esc(a)}</span><em>${b}</em></div>`).join('')}</div>`;
  }).join('');
  const short=d.diff<0;
  return `<div class="sx-mod wide fr-claim" role="dialog" aria-modal="true" aria-label="Reclamo al distribuidor"><h3>Reclamo · guía N° ${esc(d.number)}</h3>
    <p>${short?`Faltan ${num(Math.abs(d.diff))} L`:`Llegaron ${num(d.diff)} L de más`} (${pct(d.pct)}). La tolerancia es ${num(d.tolerance,1)} %.${c?` Folio ${esc(c.folio)}${c.sentAt?` · enviado el ${dm(c.sentAt.slice(0,10))}`:''}.`:''}</p>
    <label class="sx-f">Para (distribuidor)<input id="frClaimTo" maxlength="80" value="${esc(S.claimTo)}" placeholder="Nombre del distribuidor"></label>
    <div class="fr-claimg"><div class="fr-cds">${det}</div><div id="frClaimPrev">${claimTexts(d,c,S.claimTo).html}</div></div>
    <div class="sx-err" id="frErr">${esc(S.error)}</div>
    <div class="sx-mod-acts"><button type="button" class="btn" data-fr-close>Cerrar</button><button type="button" class="btn" data-fr-claim-copy>${svg(ICON.copy)}Copiar texto para el correo</button><button type="button" class="btn" data-fr-claim-pdf>${svg(ICON.doc)}Descargar PDF</button>${c&&c.sentAt?'':`<button type="button" class="btn primary" data-fr-claim-sent>${svg(ICON.check)}Marcar como enviado</button>`}</div></div>`;
}
function ensureClaim(d,{sent=false}={}){
  const s=state();if(!s||!isAdmin())return claimOf(d.number);
  let c=claimOf(d.number);
  if(c&&c.to===S.claimTo&&(!sent||c.sentAt))return c;
  window.snapshot?.();
  if(!Array.isArray(s.fuelClaims))s.fuelClaims=[];
  const now=new Date().toISOString();
  const fresh=!c;
  if(!c){c={id:`rec-${d.number}`,guide:d.number,folio:nextFolio(now.slice(0,4)),createdAt:now,createdBy:who(),diff:d.diff,pct:Math.round(d.pct*100)/100,products:claimLines(d).map(l=>l.product)};s.fuelClaims.push(c)}
  c.to=S.claimTo;
  const sending=sent&&!c.sentAt;
  if(sending){c.sentAt=now;c.sentBy=who()}
  if(fresh||sending)window.log?.(sending?`Reclamo ${c.folio} marcado como enviado (guía ${d.number})`:`Reclamo ${c.folio} armado (guía ${d.number})`);
  window.save?.();
  return c;
}
async function claimCopy(){
  const d=claimData(S.claim);if(!d)return;
  const c=ensureClaim(d);
  const {text}=claimTexts(d,c,S.claimTo);
  let ok=false;
  try{await navigator.clipboard.writeText(text);ok=true}catch(_e){
    const ta=document.createElement('textarea');ta.value=text;ta.style.cssText='position:fixed;opacity:0';document.body.appendChild(ta);ta.select();
    try{ok=document.execCommand('copy')}catch(_x){}ta.remove();
  }
  window.__FR_CLAIM_COPY=text;
  renderLayer();
  notify(ok?'Texto del reclamo copiado: pégalo en el correo':'No se pudo copiar el texto');
}
function claimPdf(){
  const d=claimData(S.claim);if(!d)return;
  const c=ensureClaim(d);
  const {html}=claimTexts(d,c,S.claimTo);
  const page=`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Reclamo ${esc(c?.folio||d.number)}</title><style>
    @page{size:letter;margin:22mm}body{font:12pt/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111}
    .fr-lh{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;margin-bottom:18px}.fr-lh h4{font-size:17pt;margin:0}.fr-lh small{color:#555}
    table{width:100%;border-collapse:collapse;margin:12px 0}th{font-size:9pt;text-transform:uppercase;letter-spacing:.06em;color:#555;text-align:left;border-bottom:1px solid #999;padding:6px 4px}
    td{border-bottom:1px solid #ddd;padding:7px 4px}.n{text-align:right}</style></head><body>${html}</body></html>`;
  const frame=document.createElement('iframe');
  frame.setAttribute('aria-hidden','true');
  frame.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0';
  document.body.appendChild(frame);
  const win=frame.contentWindow;
  win.document.open();win.document.write(page);win.document.close();
  window.__FR_CLAIM_PDF=page;
  setTimeout(()=>{try{win.focus();win.print()}finally{setTimeout(()=>frame.remove(),60000)}},60);
  renderLayer();
}
function claimSent(){
  const d=claimData(S.claim);if(!d)return;
  const c=ensureClaim(d,{sent:true});
  renderLayer();rerender();
  notify(`Reclamo ${c?.folio||''} marcado como enviado`);
}

/* ----------------------------------------------------------- subir */
let input=null;
function pick(kind){
  if(!canRecord())return;
  if(!window.InvoicePdf?.extractText){notify('El lector de PDF no está disponible.');return}
  if(!input){
    input=document.createElement('input');input.type='file';input.accept='application/pdf,.pdf';input.multiple=true;input.hidden=true;input.id='frFile';
    input.addEventListener('change',()=>{const files=[...input.files];input.value='';if(files.length)read(files)});
    document.body.appendChild(input);
  }
  input.dataset.kind=kind;
  input.click();
}
async function read(files){
  const C=Calc();
  S.layer='read';S.files=files.slice(0,31).map(f=>({name:f.name,status:'reading'}));S.error='';renderLayer();
  for(const [i,file] of files.slice(0,31).entries()){
    const item=S.files[i];
    try{
      if(file.size>15*1024*1024)throw new Error('El archivo pesa más de 15 MB.');
      const text=await window.InvoicePdf.extractText(file,12);
      const rep=C.parseReport(text);
      if(rep.ok){item.status='ok';item.kind='informe';item.data=rep}
      else{
        const g=C.parseGuide(text);
        if(g.ok){item.status='ok';item.kind='guia';item.data=g}
        else{item.status='error';item.error=/\S/.test(text)?'No es un informe del controlador ni una guía de despacho.':'El PDF no tiene texto (¿es una foto escaneada?). Descárgalo de nuevo como PDF.'}
      }
      if(item.status==='ok'){
        const id=item.kind==='informe'?`inf-${item.data.period}`:`guia-${item.data.number}`;
        item.id=id;item.dup=all().some(r=>r.id===id);
        if(item.kind==='informe'&&item.data.warnings.length)item.warn=item.data.warnings.join(' ');
      }
    }catch(error){item.status='error';item.error=error?.message||'No se pudo leer el PDF.'}
    renderLayer();
  }
}
function fileRow(f){
  if(f.status==='reading')return `<div class="fr-file"><span class="sx-ico">${svg(ICON.doc)}</span><div><b>${esc(f.name)}</b><small>Leyendo…</small></div></div>`;
  if(f.status==='error')return `<div class="fr-file"><span class="sx-ico bad">${svg(ICON.alert)}</span><div><b>${esc(f.name)}</b><small class="fr-bad">${esc(f.error)}</small></div></div>`;
  const d=f.data;
  if(f.kind==='informe'){
    const tanks=d.tanks.map(t=>`${name(t.product)} ${num(t.end)}`).join(' · ');
    return `<div class="fr-file"><span class="sx-ico ok">${svg(ICON.pump)}</span><div><b>Informe del ${dm(d.date)} <span class="sx-muted">· período ${esc(d.period)}</span></b><small>${dm(d.from)} ${hm(d.from)} → ${dm(d.to)} ${hm(d.to)} · ${L(d.total)} vendidos · ${d.tanks.length} estanques (${esc(tanks)})${f.dup?' · <b>ya estaba: se reemplaza</b>':''}</small>${f.warn?`<small class="fr-warn">${esc(f.warn)}</small>`:''}</div></div>`;
  }
  return `<div class="fr-file"><span class="sx-ico info">${svg(ICON.truck)}</span><div><b>Guía N° ${esc(d.number)} <span class="sx-muted">· emitida ${dm(d.issued)}</span></b><small>${esc(d.supplier||'')}</small>
    <div class="fr-gl">${d.lines.map(l=>`<div><span>${esc(name(l.product))}<small>${num(l.liters/1000,3)} m³</small></span><b>${L(l.liters)}</b></div>`).join('')}</div>${f.dup?'<small><b>Ya estaba: se reemplaza</b></small>':''}</div></div>`;
}
function layerHtml(){
  if(S.layer==='claim')return claimLayer();
  if(S.layer==='read'){
    const ok=S.files.filter(f=>f.status==='ok'),busy=S.files.some(f=>f.status==='reading');
    return `<div class="sx-mod wide" role="dialog" aria-modal="true" aria-label="Lo que leí"><h3>${busy?'Leyendo…':'Lo que leí'}</h3><p>Revisa que esté bien antes de guardar. Nada se guarda hasta que aprietes «Guardar».</p>
      <div class="fr-files">${S.files.map(fileRow).join('')}</div>
      <div class="sx-err" id="frErr">${esc(S.error)}</div>
      <div class="sx-mod-acts"><button type="button" class="btn" data-fr-close>Cancelar</button><button type="button" class="btn primary" data-fr-save ${busy||!ok.length||S.busy?'disabled':''}>${ok.length>1?`Guardar ${ok.length}`:'Guardar'}</button></div></div>`;
  }
  if(S.layer==='settings'){
    return `<div class="sx-mod" role="dialog" aria-modal="true" aria-label="Cuándo avisa"><h3>Cuándo avisa</h3><p>Los avisos llegan al celular de administración y de la jefa de isla cuando se sube un informe.</p>
      <div class="sx-grid2"><label class="sx-f">Agua: avisar sobre (litros)<input id="frWater" inputmode="decimal" value="${esc(num(waterLimit(),1).replace(/,0$/,''))}"></label><label class="sx-f">Pedir: cuando alcance para menos de (días)<input id="frDays" inputmode="decimal" value="${esc(num(orderDays(),1).replace(/,0$/,''))}"></label></div>
      <div class="sx-err" id="frErr">${esc(S.error)}</div>
      <div class="sx-mod-acts"><button type="button" class="btn" data-fr-close>Cancelar</button><button type="button" class="btn primary" data-fr-save-settings>Guardar</button></div></div>`;
  }
  return '';
}
function renderLayer(){
  let ov=document.querySelector('.fr-ov');
  if(!S.layer){ov?.remove();return}
  if(!ov){ov=document.createElement('div');ov.className='sx-ov fr-ov';document.body.appendChild(ov)}
  ov.innerHTML=layerHtml();
}
function closeLayer(){S.layer=null;S.files=[];S.error='';S.busy=false;S.claim=null;S.claimTo=null;renderLayer()}
const rerender=()=>window.TanksUI?.render?.();

/* Guarda informes y guías ya leídos ([{kind:'informe'|'guia', data}]): lo usa «Guardar» de aquí y «Subir lo del día». */
function store(ok){
  const C=Calc(),s=state();if(!s||!ok.length)return null;
  window.snapshot?.();
  if(!Array.isArray(s.tankReadings))s.tankReadings=[];
  const stamp=new Date().toISOString(),by=who();
  const items=ok.map(f=>f.kind==='informe'?C.compact(f.data,{createdBy:by,createdAt:stamp}):C.compactGuide(f.data,{createdBy:by,createdAt:stamp}));
  const ids=new Set(items.map(i=>i.id));
  s.tankReadings=s.tankReadings.filter(r=>!ids.has(r.id)).concat(items);
  // Solo los últimos KEEP informes (el estado lo carga todo el equipo).
  const inf=s.tankReadings.filter(r=>r.kind==='informe').sort((a,b)=>String(b.to).localeCompare(String(a.to)));
  if(inf.length>KEEP){const drop=new Set(inf.slice(KEEP).map(r=>r.id));s.tankReadings=s.tankReadings.filter(r=>!drop.has(r.id))}
  const reps=items.filter(i=>i.kind==='informe'),gs=items.filter(i=>i.kind==='guia');
  window.log?.([reps.length?`Informe${reps.length>1?'s':''} del controlador: ${reps.map(r=>dm(r.date)).join(', ')}`:'',gs.length?`Guía${gs.length>1?'s':''} ${gs.map(g=>g.number).join(', ')}`:''].filter(Boolean).join(' · '));
  window.save?.();
  return {items,reps,gs};
}
function afterStore(res){
  try{window.dispatchEvent(new CustomEvent('fuel-reports:saved'))}catch(_e){}
  // Aviso al celular (agua y cuándo pedir) solo por el informe más nuevo; si la función no está, no pasa nada.
  const newest=reports().slice(-1)[0];
  if(newest&&res.reps.some(r=>r.id===newest.id))Promise.resolve(window.ShiftControlPush?.sendAfterSave?.('fuel_report',{reportId:newest.id})).catch(()=>{});
  if(role()==='CHIEF'){const id=res.items[0].id;setTimeout(()=>{if(!all().some(r=>r.id===id)&&navigator.onLine!==false)alert('El informe no quedó guardado en el servidor. Avísale al administrador.')},9000)}
}
function storeParsed(list){
  if(!canRecord())return null;
  const res=store((list||[]).filter(f=>f&&(f.kind==='informe'||f.kind==='guia')&&f.data));
  if(!res)return null;
  S.report=null;rerender();afterStore(res);
  return {reports:res.reps.length,guides:res.gs.length};
}
function save(){
  if(!canRecord()||S.busy)return;
  const ok=S.files.filter(f=>f.status==='ok');
  if(!ok.length)return;
  S.busy=true;
  const res=store(ok);
  if(!res){S.busy=false;return}
  const {reps,gs}=res;
  closeLayer();
  if(reps.length&&window.TanksUI?.state)window.TanksUI.state.view=window.TanksUI.state.view==='varillaje'?'informe':window.TanksUI.state.view;
  if(gs.length&&!reps.length&&window.TanksUI?.state)window.TanksUI.state.view='descargas';
  S.report=null;
  rerender();
  notify([reps.length?`${reps.length===1?'Informe':`${reps.length} informes`} guardado${reps.length>1?'s':''}`:'',gs.length?`${gs.length===1?'guía':`${gs.length} guías`} guardada${gs.length>1?'s':''}`:''].filter(Boolean).join(' y ').replace(/^./,c=>c.toUpperCase()));
  afterStore(res);
}
function saveSettings(){
  if(!isAdmin())return;
  const n=v=>Number(String(v||'').replace(/\./g,'').replace(',','.'));
  const water=n($('frWater')?.value),days=n($('frDays')?.value);
  if(!(water>0&&water<=2000)){S.error='El agua debe estar entre 1 y 2.000 litros.';renderLayer();return}
  if(!(days>=0.5&&days<=30)){S.error='Los días deben estar entre 0,5 y 30.';renderLayer();return}
  const s=state();if(!s)return;
  window.snapshot?.();
  s.settings={...(s.settings||{}),fuelWaterLimit:water,fuelOrderDays:days};
  window.log?.(`Avisos de combustible: agua sobre ${water} L, pedir con menos de ${days} días`);
  window.save?.();
  closeLayer();rerender();notify('Avisos guardados');
}
function remove(id){
  if(!isAdmin())return;
  const s=state(),r=all().find(x=>x.id===id);if(!s||!r)return;
  if(!confirm(r.kind==='guia'?`¿Eliminar la guía N° ${r.number}?`:`¿Eliminar el informe del ${dm(r.date)} (período ${r.period})?`))return;
  window.snapshot?.();
  s.tankReadings=s.tankReadings.filter(x=>x.id!==id);
  window.log?.(r.kind==='guia'?`Guía eliminada: ${r.number}`:`Informe del controlador eliminado: ${dm(r.date)}`);
  window.save?.();
  S.report=null;rerender();notify(r.kind==='guia'?'Guía eliminada':'Informe eliminado');
}

/* ---------------------------------------------------------- eventos */
function onClick(event){
  const t=event.target.closest('button');
  if(!t){if(event.target.classList?.contains('fr-ov')&&!S.busy)closeLayer();return}
  if(t.dataset.frUpload)return pick(t.dataset.frUpload);
  if(t.dataset.frReport){S.report=t.dataset.frReport;return rerender()}
  if(t.dataset.frTank){S.tank=Number(t.dataset.frTank);return rerender()}
  if(t.dataset.frBasis){S.basis=Number(t.dataset.frBasis);return rerender()}
  if(t.dataset.frDel)return remove(t.dataset.frDel);
  if(t.hasAttribute('data-fr-settings')){S.layer='settings';S.error='';return renderLayer()}
  if(t.hasAttribute('data-fr-close'))return closeLayer();
  if(t.hasAttribute('data-fr-save'))return save();
  if(t.hasAttribute('data-fr-save-settings'))return saveSettings();
  if(t.dataset.frClaim&&isAdmin()){S.layer='claim';S.claim=t.dataset.frClaim;S.claimTo=null;S.error='';return renderLayer()}
  if(t.hasAttribute('data-fr-claim-copy'))return claimCopy();
  if(t.hasAttribute('data-fr-claim-pdf'))return claimPdf();
  if(t.hasAttribute('data-fr-claim-sent'))return claimSent();
}
document.addEventListener('click',event=>{if(event.target.closest('#tanks,.fr-ov'))onClick(event)});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.layer&&!S.busy)closeLayer()});
// El destinatario del reclamo se escribe y la carta se actualiza sin perder el foco.
document.addEventListener('input',event=>{
  if(event.target?.id!=='frClaimTo'||S.layer!=='claim')return;
  S.claimTo=event.target.value;
  const d=claimData(S.claim),box=$('frClaimPrev');
  if(d&&box)box.innerHTML=claimTexts(d,claimOf(d.number),S.claimTo).html;
});

window.FuelReportsUI={html,uploadButtons,views:VIEWS,has,state:S,pick,read,commissionHtml,commissionDay,storeParsed,canRecord};
})();
