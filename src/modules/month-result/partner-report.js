(function(){
'use strict';

/* Informe para el banco o un socio (solo administrador). Dos hojas A4 que
   se abren desde Resultado del mes: lo más importante en frases, la
   tendencia de 12 meses (ingresos, resultado y litros) y un estado de
   resultados simple con el mes anterior y el promedio. Usa los mismos datos
   que Resultado del mes (MonthResultUI) y no lee nada nuevo de Supabase.
   Lo elegido (para quién, nombre, detalle) y el comentario de cada mes quedan
   en settings.partnerReport. Se imprime con #monthlyPrintSheet y
   body.print-monthly, igual que el informe mensual.
   Cálculos en partner-report-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const RC=()=>window.MonthResultCalc;
const PC=()=>window.PartnerReportCalc;
const UI=()=>window.MonthResultUI;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const money=v=>v===null||v===undefined?'—':(Number(v)<0?'−$':'$')+Math.round(Math.abs(Number(v)||0)).toLocaleString('es-CL');
const mill=v=>{const a=Math.abs(Number(v)||0),s=Number(v)<0?'−':'';return a>=1e6?`${s}$${(a/1e6).toLocaleString('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1})}M`:a>=1000?`${s}$${Math.round(a/1000).toLocaleString('es-CL')}k`:`${s}$${Math.round(a)}`};
const int=v=>Math.round(Number(v)||0).toLocaleString('es-CL');
const pct=v=>v===null||v===undefined||!Number.isFinite(v)?'—':`${(v*100).toLocaleString('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1})} %`;
const dmy=iso=>iso?String(iso).split('-').reverse().join('-'):'—';
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const MON=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const monthName=m=>MONTHS[Number(m.slice(5))-1];
const mon=m=>MON[Number(m.slice(5))-1];
const LABEL=Object.fromEntries((window.MonthResultCalc?.LINES||[]).map(([k,,l])=>[k,l]));

const S={month:'',open:false};
function prefs(){
  const p=state()?.settings?.partnerReport||{};
  return {recipient:p.recipient==='socio'?'socio':'banco',to:String(p.to||''),detail:p.detail!==false,comments:p.comments||{}};
}
function savePrefs(patch){
  const st=state();if(!st)return;
  const cur=st.settings?.partnerReport||{};
  const next={...(st.settings||{}),partnerReport:{...cur,...patch}};
  try{
    if(window.SettingsModule?.replaceAll)window.SettingsModule.replaceAll(next);
    else{st.settings=next;window.ShiftControlState?.save?.()}
  }catch(error){console.warn('[Informe para banco o socio] No se guardó.',error)}
}

/* ---------------------------------------------------------------- datos */
function model(){
  const ui=UI();if(!ui)return null;
  const r=ui.model();
  if(!r||!r.ready)return null;
  const st=state()||{},data=ui.state.data||{};
  const months=r.history.months.map(x=>({...x,liters:data[x.month]?.liters??null}));
  const lines={};
  months.forEach(x=>{if(x.hasData){const d=data[x.month]||{};lines[x.month]=RC().month(st,x.month,{sales:d.sales??null,fuel:d.fuel??null}).lines}});
  const p=prefs();
  const draft=$('prComment');
  const comment=draft?String(draft.value).slice(0,1200):String(p.comments[r.month]||'');
  return {r,p,comment,b:PC().build({now:r,months,lines,recipient:p.recipient})};
}

/* ------------------------------------------------------------- dibujos */
// Barras de 12 meses (hoja impresa: sin interacción). Un color por gráfico;
// el mes del informe va lleno y los demás más claros.
function bars(months,key,{color,neg='#c62f3b',fmt=mill,unit=''}={}){
  const W=694,H=150,top=18,bottom=22,ch=H-top-bottom;
  const vals=months.map(x=>x[key]===null||x[key]===undefined||(key!=='result'&&!(x[key]>0))?null:Number(x[key]));
  const nums=vals.filter(v=>v!==null);
  if(!nums.length)return '<div class="mr-empty">Sin datos para graficar.</div>';
  const max=Math.max(0,...nums),min=Math.min(0,...nums),span=max-min||1;
  const y0=top+max/span*ch;
  const slot=W/months.length,bw=Math.min(34,slot-10);
  const cur=months.length-1;
  let out=`<line x1="0" x2="${W}" y1="${y0.toFixed(1)}" y2="${y0.toFixed(1)}" stroke="#d0d5dd" stroke-width="1"/>`;
  months.forEach((x,i)=>{
    const v=vals[i],cx=slot*i+slot/2;
    out+=`<text x="${cx.toFixed(1)}" y="${H-6}" text-anchor="middle" font-size="9.5" fill="${i===cur?'#14213d':'#98a2b3'}" font-weight="${i===cur?700:500}">${cap(mon(x.month))}</text>`;
    if(v===null){out+=`<rect x="${(cx-bw/2).toFixed(1)}" y="${(y0-1.5).toFixed(1)}" width="${bw.toFixed(1)}" height="3" rx="1.5" fill="#eaecf0"/>`;return}
    const h=Math.max(2,Math.abs(v)/span*ch),y=v>=0?y0-h:y0;
    const fill=v<0?neg:color;
    out+=`<rect x="${(cx-bw/2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${fill}" opacity="${i===cur?1:.42}"/>`;
  });
  // Etiquetas solo del mes del informe y del más alto.
  const iMax=vals.indexOf(Math.max(...nums));
  [...new Set([iMax,cur])].forEach(i=>{
    const v=vals[i];if(v===null)return;
    const cx=slot*i+slot/2,h=Math.max(2,Math.abs(v)/span*ch),y=v>=0?y0-h-5:y0+h+11;
    out+=`<text x="${cx.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#14213d">${esc(fmt(v))}${unit}</text>`;
  });
  return `<svg class="pr-ch" viewBox="0 0 ${W} ${H}" width="100%" role="img">${out}</svg>`;
}

/* ---------------------------------------------------------------- hojas */
function header(m,sub){
  const company=state()?.settings?.company||'Estación de servicio';
  const to=m.p.to.trim();
  const who=m.p.recipient==='banco'?'Informe para el banco':'Informe para socios';
  return `<div class="mr-ph"><img src="src/assets/prosercom-logo.png" alt=""><div><b>${esc(who)} · ${esc(cap(monthName(m.r.month)))} ${m.r.month.slice(0,4)}</b><span>${esc(company)}${to?` · preparado para ${esc(to)}`:''} · ${esc(sub||`emitido el ${dmy(today())}`)}</span></div>${m.r.inProgress?'<em>Mes en curso</em>':''}</div>`;
}
function page1(m){
  const {r,b}=m,s=b.statement;
  const vsAvg=b.avgIncome?(r.income-b.avgIncome)/b.avgIncome:null;
  const tiles=[
    ['Ingresos del mes',money(r.income),vsAvg===null?'Tienda y comisión de combustible':`${vsAvg>=0?'+':'−'}${Math.abs(Math.round(vsAvg*100))} % vs el promedio`,''],
    [r.result>=0?'Resultado':'Pérdida',money(r.result),`${pct(r.pct)} de los ingresos`,r.result>=0?'up':'dn'],
    ['Margen bruto',pct(s.grossPct),`${mill(s.gross)} después de compras`,''],
    b.liters?['Litros vendidos',int(b.liters),b.avgLiters?`Promedio ${int(b.avgLiters)} L al mes`:'Combustible del mes','']:['Resultado promedio',money(b.avgResult),`${b.count} meses con datos`,b.avgResult>=0?'up':'dn']
  ];
  const hl=b.highlights.map(x=>`<li class="${x.tone}">${esc(x.text)}</li>`).join('');
  const hasLiters=b.months.some(x=>x.liters>0);
  return `<div class="mr-a4 pr-a4">${header(m)}
    <div class="mr-hero">${tiles.map(([a,v,c,k])=>`<div><small>${esc(a)}</small><b class="${k}">${v}</b><span>${esc(c)}</span></div>`).join('')}</div>
    <h5>Lo más importante</h5>${hl?`<ul class="mr-hl">${hl}</ul>`:'<div class="mr-empty">Todavía no hay datos suficientes.</div>'}
    <h5>Ingresos de los últimos 12 meses</h5>${bars(b.months,'income',{color:'#0f4c9c'})}
    <h5>Resultado de cada mes</h5>${bars(b.months,'result',{color:'#2f9e44'})}
    ${hasLiters?`<h5>Litros de combustible vendidos</h5>${bars(b.months,'liters',{color:'#1f6f8b',fmt:v=>`${Math.round(v/1000).toLocaleString('es-CL')} mil`,unit:' L'})}`:''}
    <div class="mr-pf">ShiftControl Pro · Página 1 de 2</div></div>`;
}
function page2(m){
  const {r,b,p}=m,s=b.statement,pv=b.prevStatement,av=b.avgGroups;
  const share=v=>s.income>0&&v!==null&&v!==undefined?pct(v/s.income):'—';
  const row=(label,key,{bold=false,neg=false,sub=false}={})=>{
    const val=s[key],sign=v=>v===null||v===undefined?'—':neg&&v?money(-v):money(v);
    return `<tr class="${bold?'pr-b':''}${sub?' pr-sub':''}"><td>${esc(label)}</td><td>${sign(val)}</td><td>${pv?sign(pv[key]):'—'}</td><td>${sign(av[key])}</td><td>${share(val)}</td></tr>`;
  };
  const detail=key=>p.detail?(s.detail[key]||[]).map(x=>`<tr class="pr-sub"><td>${esc(LABEL[x.key]||x.key)}</td><td>${money(-x.amount)}</td><td></td><td></td><td>${share(x.amount)}</td></tr>`).join(''):'';
  const statement=`<table class="mr-pt pr-st"><thead><tr><th>Concepto</th><th>${esc(cap(monthName(r.month)))}</th><th>${esc(cap(monthName(RC().shiftMonth(r.month,-1))))}</th><th>Promedio</th><th>% ingresos</th></tr></thead><tbody>
    ${row('Ventas de la tienda','sales')}${row('Comisión de combustible','fuel')}${row('Ingresos','income',{bold:true})}
    ${row('Compras de la tienda','purchases',{neg:true})}${row('Margen bruto','gross',{bold:true})}
    ${row('Personal','people',{neg:true})}${detail('people')}${row('Gastos de operación','operations',{neg:true})}${detail('operations')}${row('Impuestos','taxes',{neg:true})}
    </tbody><tfoot><tr><td>${s.result>=0?'Resultado':'Pérdida'}</td><td class="${s.result>=0?'':'dn'}">${money(s.result)}</td><td>${pv?money(pv.result):'—'}</td><td>${money(av.result)}</td><td>${share(s.result)}</td></tr></tfoot></table>`;
  const rows=b.months.slice().reverse().map(x=>`<tr${x.month===r.month?' class="pr-b"':''}><td>${esc(cap(mon(x.month)))} ${x.month.slice(0,4)}</td><td>${x.hasData?money(x.income):'—'}</td><td>${x.hasData?money(x.outcome):'—'}</td><td class="${x.result<0?'dn':''}">${x.hasData?money(x.result):'—'}</td><td>${x.hasData&&x.income>0?pct(x.result/x.income):'—'}</td><td>${x.liters>0?int(x.liters):'—'}</td></tr>`).join('');
  const table=`<table class="mr-pt pr-mm"><thead><tr><th>Mes</th><th>Ingresos</th><th>Gastos</th><th>Resultado</th><th>Margen</th><th>Litros</th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td>Total ${b.count} meses</td><td>${money(b.months.filter(x=>x.hasData).reduce((t,x)=>t+x.income,0))}</td><td>${money(b.months.filter(x=>x.hasData).reduce((t,x)=>t+x.outcome,0))}</td><td class="${b.total<0?'dn':''}">${money(b.total)}</td><td></td><td>${int(b.months.reduce((t,x)=>t+(x.liters>0?x.liters:0),0))}</td></tr></tfoot></table>`;
  const notes=[];
  if(r.inProgress)notes.push(`Mes en curso: datos hasta el ${dmy(r.until)}.`);
  const miss=UI()?.missingText||{};
  if(r.missing.length)notes.push(`Faltan datos: ${r.missing.map(k=>miss[k]||k).join(', ')}.`);
  notes.push('Montos con IVA, tal como se registran. El combustible entra como la comisión del contrato, no como venta. Promedio: meses con datos de los últimos 12.');
  const comment=m.comment.trim();
  return `<div class="mr-a4 pr-a4">${header(m,'estado de resultados')}
    <h5>Estado de resultados</h5>${statement}
    <h5>Mes a mes</h5>${table}
    <p class="mr-note">${esc(notes.join(' '))}</p>
    ${comment?`<h5>Comentario</h5><div class="mr-obs">${esc(comment).replace(/\n/g,'<br>')}</div>`:''}
    <div class="mr-sign"><div><span></span>Administrador</div><div><span></span>${p.recipient==='banco'?'Recibido por el banco':'Recibido por'}</div></div>
    <div class="mr-pf">ShiftControl Pro · Página 2 de 2 · Información de gestión, no reemplaza los estados financieros del contador.</div></div>`;
}
function pages(m){return [page1(m),page2(m)]}

/* --------------------------------------------------------------- ventana */
function overlay(){
  let ov=document.querySelector('.pr-ov');
  if(!ov){ov=document.createElement('div');ov.className='sx-ov mr-ov pr-ov';document.body.appendChild(ov)}
  return ov;
}
function saveComment(){
  const el=$('prComment');if(!el||!S.month)return;
  const text=String(el.value).slice(0,1200).trim(),p=prefs();
  if((p.comments[S.month]||'')===text)return;
  const comments={...p.comments};
  if(text)comments[S.month]=text;else delete comments[S.month];
  Object.keys(comments).sort().slice(0,-24).forEach(k=>delete comments[k]);
  savePrefs({comments});
}
function close(){saveComment();document.querySelector('.pr-ov')?.remove();document.removeEventListener('keydown',onKey);S.open=false}
function onKey(e){if(e.key==='Escape')close()}
function renderPreview(){
  const box=$('prPreview');if(!box)return;
  const m=model();
  if(!m){box.innerHTML='<div class="mr-loading">Juntando los datos de los últimos 12 meses…</div>';return}
  try{box.innerHTML=pages(m).map(x=>`<div class="mr-sc">${x}</div>`).join('')}
  catch(error){console.error('[Informe para banco o socio]',error);box.innerHTML='<div class="mr-loading">No se pudo armar el informe.</div>'}
}
function renderModal(){
  const ov=overlay(),p=prefs();
  ov.innerHTML=`<div class="sx-mod mr-mod pr-mod" role="dialog" aria-modal="true" aria-labelledby="prTitle">
    <div class="mr-head"><div><h3 id="prTitle">Informe para el banco o un socio</h3><p class="sx-sub">${esc(cap(monthName(S.month)))} ${S.month.slice(0,4)} en 2 páginas: lo más importante, 12 meses de tendencia y el estado de resultados.</p></div>
      <div class="sx-mod-acts"><button class="btn" data-pr="close">Cerrar</button><button class="btn primary" data-pr="print"><span class="sx-hide-m">Imprimir o guardar PDF</span><span class="mr-m">Guardar PDF</span></button></div></div>
    <div class="mr-grid">
      <div class="mr-cfg">
        <div class="sx-f">Para<div class="sx-seg pr-seg"><button type="button" data-pr-to="banco" class="${p.recipient==='banco'?'on':''}">Banco</button><button type="button" data-pr-to="socio" class="${p.recipient==='socio'?'on':''}">Socio</button></div></div>
        <label class="sx-f">Nombre (opcional)<input id="prTo" maxlength="80" value="${esc(p.to)}" placeholder="${p.recipient==='banco'?'Ej.: Banco Demo, ejecutiva Ana Pérez':'Ej.: Socio Demo'}"></label>
        <label class="mr-ck"><input type="checkbox" id="prDetail"${p.detail?' checked':''}>Detallar personal y gastos</label>
        <label class="sx-f">Comentario (sale en la página 2)<textarea id="prComment" maxlength="1200" placeholder="Ej.: en noviembre se cambiaron los surtidores; las ventas de la tienda vienen subiendo.">${esc(p.comments[S.month]||'')}</textarea></label>
        <p class="sx-sub mr-tip">Sale de lo mismo que el Resultado del mes. ${p.recipient==='banco'?'Para el banco se agrega la capacidad de pago estimada.':'Para un socio va sin la capacidad de pago.'} Para guardarlo como PDF, elige «Guardar como PDF» en la ventana de impresión.</p>
      </div>
      <div class="mr-prev" id="prPreview"></div>
    </div></div>`;
  ov.onclick=e=>{
    if(e.target===ov)return close();
    const to=e.target.closest('[data-pr-to]')?.dataset.prTo;
    if(to){saveComment();savePrefs({recipient:to});renderModal();return}
    const act=e.target.closest('[data-pr]')?.dataset.pr;
    if(act==='close')close();
    if(act==='print')print();
  };
  ov.onchange=e=>{
    if(e.target.id==='prDetail'){savePrefs({detail:e.target.checked});renderPreview()}
    if(e.target.id==='prTo'){savePrefs({to:String(e.target.value).trim().slice(0,80)});renderPreview()}
  };
  let timer=null;
  ov.oninput=e=>{if(e.target.id==='prComment'||e.target.id==='prTo'){clearTimeout(timer);timer=setTimeout(()=>{if(e.target.id==='prTo')savePrefs({to:String(e.target.value).trim().slice(0,80)});renderPreview()},250)}};
  renderPreview();
}
async function open(month){
  if(!UI()||!PC())return;
  S.month=month||UI().state.month||today().slice(0,7);
  S.open=true;
  renderModal();
  document.addEventListener('keydown',onKey);
  // Espera los 12 meses (los carga Resultado del mes) y vuelve a dibujar.
  try{await UI().load?.(S.month)}catch(_e){}
  if(S.open)renderPreview();
  const t0=Date.now();
  const tick=()=>{if(!S.open)return;const ui=UI();const first=RC().shiftMonth(S.month,-11);
    if(ui.state.data?.[first]?.ready||Date.now()-t0>15000){renderPreview();return}setTimeout(tick,400)};
  tick();
}

/* -------------------------------------------------------------- imprimir */
function print(){
  const m=model();if(!m)return;
  saveComment();
  let portal=$('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=$('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=pages(m).join('');
  const title=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title=`Informe ${m.p.recipient==='banco'?'banco':'socios'} · ${cap(monthName(m.r.month))} ${m.r.month.slice(0,4)}`;
  const done=()=>{document.body.classList.remove('print-monthly');document.title=title;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  const img=sheet.querySelector('img');
  let fired=false;
  const go=()=>{if(fired)return;fired=true;window.print()};
  if(img&&!img.complete){img.onload=img.onerror=go;setTimeout(go,1500)}else go();
}

window.PartnerReportUI={open,close,model,pages,print};
})();
