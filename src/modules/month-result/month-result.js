(function(){
'use strict';

/* Resultado del mes (solo administrador): lo que entró, lo que salió y
   cuánto quedó, con la cascada de lo que entra a lo que queda, los últimos
   12 meses y el detalle de en qué se fue la plata. No guarda nada: junta lo
   que ya está en la app (facturas, Calendario de pagos, Finanzas,
   mantenciones, faltantes, adicionales) y lee de Supabase las ventas de la
   tienda (sales_history) y los litros para la comisión (fuel_sales y
   fuel_contract). Si algo no carga, esa línea sale como «falta».
   PDF de una hoja con #monthlyPrintSheet y body.print-monthly.
   Cálculos en month-result-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.MonthResultCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const money=v=>(Number(v)<0?'−$':'$')+Math.round(Math.abs(Number(v)||0)).toLocaleString('es-CL');
const mill=v=>{const a=Math.abs(Number(v)||0),s=Number(v)<0?'−':'';return a>=1e6?`${s}$${(a/1e6).toLocaleString('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1})}M`:a>=1000?`${s}$${Math.round(a/1000).toLocaleString('es-CL')}k`:`${s}$${Math.round(a)}`};
const per=v=>v>0&&v<0.5?'menos de $1':`$${Math.round(v)}`;
const signedMoney=v=>v===null||v===undefined?'—':v===0?'=':`${v>0?'+':'−'}$${Math.round(Math.abs(v)).toLocaleString('es-CL')}`;
const pct=(v,dec=1)=>v===null||v===undefined||!Number.isFinite(v)?'—':`${(v*100).toLocaleString('es-CL',{minimumFractionDigits:dec,maximumFractionDigits:dec})} %`;
const dmy=iso=>iso?String(iso).split('-').reverse().join('-'):'—';
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const MON=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const monthName=m=>MONTHS[Number(m.slice(5))-1];
const monthLabel=m=>`${cap(monthName(m))} ${m.slice(0,4)}`;
const mon=m=>MON[Number(m.slice(5))-1];
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  left:'<path d="M15 5l-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',
  down:'<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  warn:'<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  chev:'<path d="m9 6 6 6-6 6"/>',
  bank:'<path d="M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>'
};
// A dónde lleva cada línea para ver de dónde sale el número.
const SOURCE={sales:['sales','Ventas'],fuel:['fuel','Comisiones'],fuelContract:['fuel','Comisiones'],purchases:['invoices','Facturas'],services:['invoices','Facturas'],salaries:['payments','Calendario de pagos'],
  additional:['additional','Adicionales'],contributions:['payments','Calendario de pagos'],taxes:['payments','Calendario de pagos'],
  expenses:['finance','Finanzas'],maintenance:['maintenance','Mantenciones'],shortages:['finance','Finanzas']};
const MISSING={sales:'ventas de la tienda sin cargar',fuel:'litros sin cargar en Comisiones',fuelContract:'sin contrato de combustible para calcular la comisión',salaries:'sueldos sin anotar en Calendario de pagos',contributions:'imposiciones sin anotar en Calendario de pagos'};

/* ---------------------------------------------------------------- datos */
const S={month:null,data:{},loading:{},error:'',company:null};
const safe=async(promise,label)=>{try{return await promise}catch(error){console.warn('[Resultado del mes]',label,error?.message||error);return undefined}};
const bounds=m=>{const [y,mm]=m.split('-').map(Number);return {from:`${m}-01`,to:`${m}-${pad(new Date(y,mm,0).getDate())}`}};

// Ventas de la tienda sumadas por mes entre dos meses (null si no hay filas).
async function salesByMonth(fromMonth,toMonth){
  const db=client(),company=companyId();
  if(!db||!company)return null;
  const PAGE=1000,out={};let start=0;
  for(let guard=0;guard<400;guard++){
    const res=await db.from('sales_history').select('sold_on, amount').eq('company_id',company).gte('sold_on',bounds(fromMonth).from).lte('sold_on',bounds(toMonth).to).order('sold_on').range(start,start+PAGE-1);
    if(res.error)throw res.error;
    const list=res.data||[];
    list.forEach(r=>{const k=String(r.sold_on).slice(0,7);out[k]=(out[k]||0)+(Number(r.amount)||0)});
    if(list.length<PAGE)break;
    start+=PAGE;
  }
  return out;
}
// Comisión de combustible por mes con el contrato vigente (null si no hay litros).
async function fuelByMonth(fromMonth,toMonth){
  const db=client(),company=companyId(),F=window.FuelCalc;
  if(!db||!company||!F)return null;
  const [contract,rows]=await Promise.all([
    db.from('fuel_contract').select('*').eq('company_id',company).maybeSingle(),
    db.from('fuel_sales').select('sold_on, retail_l, flota_l, kerosene_l').eq('company_id',company).gte('sold_on',bounds(fromMonth).from).lte('sold_on',bounds(toMonth).to).order('sold_on')
  ]);
  if(rows.error)throw rows.error;
  const list=rows.data||[],c=contract.error?null:contract.data||{...F.DEFAULT_CONTRACT},out={},liters={};
  const months=[...new Set(list.map(r=>String(r.sold_on).slice(0,7)))];
  months.forEach(m=>{
    const [y,mm]=m.split('-').map(Number);
    const r=F.monthSummary(c,list,{year:y,month:mm,today:today()});
    liters[m]=r.totals.retail+r.totals.flota+r.totals.kerosene;
    // Con IVA, igual que las ventas y las facturas. Sin contrato para ese mes no se puede calcular.
    out[m]=r.now?r.now.gross:{noContract:true};
  });
  // Los litros van aparte (los usa el informe para el banco o un socio).
  Object.defineProperty(out,'__liters',{value:liters});
  return out;
}
function merge(fromMonth,toMonth,sales,fuel){
  const C=Calc();
  for(let m=fromMonth;m<=toMonth;m=C.shiftMonth(m,1)){
    const d=S.data[m]||(S.data[m]={});
    if(sales!==undefined)d.sales=sales===null?null:(sales[m]??null);
    if(fuel!==undefined){const v=fuel===null?null:(fuel[m]??null);d.fuel=typeof v==='number'?v:null;d.noContract=Boolean(v&&v.noContract);d.liters=fuel===null?null:(fuel.__liters?.[m]||null)}
    d.ready=true;
  }
}
async function load(month){
  const C=Calc(),company=companyId();
  if(company!==S.company){S.company=company;S.data={};S.loading={}}
  const prev=C.shiftMonth(month,-1),first=C.shiftMonth(month,-11);
  const need=(from,to)=>{for(let m=from;m<=to;m=C.shiftMonth(m,1))if(!S.data[m]?.ready)return true;return false};
  // 1) El mes y el anterior, para mostrar algo rápido.
  if(need(prev,month)&&!S.loading[`${prev}|${month}`]){
    S.loading[`${prev}|${month}`]=true;
    const [sales,fuel]=await Promise.all([safe(salesByMonth(prev,month),'ventas'),safe(fuelByMonth(prev,month),'combustible')]);
    merge(prev,month,sales===undefined?null:sales,fuel===undefined?null:fuel);
    delete S.loading[`${prev}|${month}`];
    if(S.month===month)render();
  }
  // 2) El resto de los 12 meses para el gráfico.
  const before=C.shiftMonth(prev,-1);
  if(need(first,before)&&!S.loading[`${first}|${before}`]){
    S.loading[`${first}|${before}`]=true;
    const [sales,fuel]=await Promise.all([safe(salesByMonth(first,before),'ventas'),safe(fuelByMonth(first,before),'combustible')]);
    merge(first,before,sales===undefined?null:sales,fuel===undefined?null:fuel);
    delete S.loading[`${first}|${before}`];
    if(S.month===month)render();
  }
}
function dataOf(m){const d=S.data[m]||{};return {sales:d.sales??null,fuel:d.fuel??null}}
function model(){
  const C=Calc(),st=state()||{},m=S.month,prev=C.shiftMonth(m,-1);
  const now=C.month(st,m,{...dataOf(m),today:today()});
  const before=C.month(st,prev,dataOf(prev));
  const r=C.compare(now,before);
  r.waterfall=C.waterfall(r);
  r.history=C.history(st,m,Object.fromEntries(Object.entries(S.data).map(([k,v])=>[k,{sales:v.sales??null,fuel:v.fuel??null}])),12);
  r.historyReady=Boolean(S.data[C.shiftMonth(m,-11)]?.ready);
  r.ready=Boolean(S.data[m]?.ready);
  r.spending=C.spending(r);
  if(S.data[m]?.noContract)r.missing=r.missing.map(k=>k==='fuel'?'fuelContract':k);
  return r;
}

/* ------------------------------------------------------------ dibujos */
const LB={sales:['Ventas','tienda'],fuel:['Comisión','combustible'],purchases:['Compras','tienda'],services:['Servicios',''],salaries:['Sueldos',''],additional:['Jornadas','adicionales'],
  contributions:['Imposiciones',''],taxes:['Impuestos',''],expenses:['Gastos y','otros pagos'],maintenance:['Mantenciones',''],shortages:['Faltantes','']};
function cascade(w){
  if(!w.steps.length)return '<div class="sx-empty">Todavía no hay montos en este mes.</div>';
  const W=780,H=300,pl=6,pb=52,top=18,n=w.steps.length+1,bw=(W-pl*2)/n;
  const span=Math.max(1,w.top-w.bottom),sc=v=>(H-pb-top)*v/span,y=v=>H-pb-sc(v-w.bottom);
  let out='';
  w.steps.forEach((s,i)=>{
    const a=Math.max(s.from,s.to),b=Math.min(s.from,s.to),x=pl+i*bw+bw*.16,bwid=bw*.68;
    out+=`<rect x="${x.toFixed(1)}" y="${y(a).toFixed(1)}" width="${bwid.toFixed(1)}" height="${Math.max(2,sc(a-b)).toFixed(1)}" rx="4" class="${s.dir}"><title>${esc(s.label)}: ${money(s.amount)}</title></rect>`;
    out+=`<text x="${(x+bwid/2).toFixed(1)}" y="${(y(a)-6).toFixed(1)}" class="v">${mill(s.amount)}</text>`;
    const [l1,l2]=LB[s.key]||[s.label,''];
    out+=`<text x="${(x+bwid/2).toFixed(1)}" y="${H-pb+16}" class="l">${esc(l1)}</text>${l2?`<text x="${(x+bwid/2).toFixed(1)}" y="${H-pb+29}" class="l">${esc(l2)}</text>`:''}`;
    out+=`<line x1="${(x+bwid).toFixed(1)}" x2="${(x+bw).toFixed(1)}" y1="${y(s.to).toFixed(1)}" y2="${y(s.to).toFixed(1)}" class="cn"/>`;
  });
  const x=pl+w.steps.length*bw+bw*.16,bwid=bw*.68,r=w.result;
  out+=`<rect x="${x.toFixed(1)}" y="${y(Math.max(0,r)).toFixed(1)}" width="${bwid.toFixed(1)}" height="${Math.max(2,sc(Math.abs(r))).toFixed(1)}" rx="4" class="${r>=0?'res':'out'}"><title>Resultado: ${money(r)}</title></rect>`;
  out+=`<text x="${(x+bwid/2).toFixed(1)}" y="${(y(Math.max(0,r))-6).toFixed(1)}" class="v b${r<0?' neg':''}">${mill(r)}</text><text x="${(x+bwid/2).toFixed(1)}" y="${H-pb+16}" class="l b">Resultado</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="rs-casc" role="img" aria-label="De lo que entra a lo que queda">${out}<line x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="ax"/></svg>`;
}
// Cascada horizontal para el celular.
function hcascade(w){
  if(!w.steps.length)return '<div class="sx-empty">Todavía no hay montos en este mes.</div>';
  const span=Math.max(1,w.top-w.bottom),p=v=>(v-w.bottom)/span*100;
  const rows=w.steps.map(s=>{const lo=p(Math.min(s.from,s.to)),wd=Math.abs(s.to-s.from)/span*100;
    return `<div class="r"><span>${esc(s.label)}</span><div class="t"><i class="${s.dir}" style="left:${lo.toFixed(2)}%;width:${Math.max(.8,wd).toFixed(2)}%"></i></div><b class="${s.dir}">${s.dir==='in'?'+':'−'}${mill(s.amount).replace('$','$')}</b></div>`}).join('');
  const r=w.result;
  return `<div class="rs-hw">${rows}<div class="r tot"><span>Queda</span><div class="t"><i class="${r>=0?'res':'out'}" style="left:${p(Math.min(0,r)).toFixed(2)}%;width:${Math.max(.8,Math.abs(r)/span*100).toFixed(2)}%"></i></div><b class="${r<0?'out':''}">${mill(r)}</b></div></div>`;
}
function yearChart(h,current,ready){
  const list=h.months;
  const vals=list.map(x=>x.hasData?x.result:0);
  const max=Math.max(1,...vals.map(v=>Math.abs(v)));
  const W=520,H=210,bw=(W-20)/list.length;
  const hasNeg=vals.some(v=>v<0);
  const zero=hasNeg?118:160,up=zero-26,down=hasNeg?H-34-zero:0;
  const s=v=>v>=0?up*v/max:down*Math.abs(v)/max;
  let out=`<line x1="0" x2="${W}" y1="${zero}" y2="${zero}" class="ax"/>`;
  list.forEach((x,i)=>{
    const cx=10+i*bw+bw/2,bx=10+i*bw+bw*.2,ww=bw*.6,now=x.month===current;
    if(!x.hasData){out+=`<rect x="${bx.toFixed(1)}" y="${zero-2}" width="${ww.toFixed(1)}" height="2" rx="1" class="na"><title>${monthLabel(x.month)}: sin datos</title></rect>`}
    else{const hgt=Math.max(2,s(x.result));out+=`<rect x="${bx.toFixed(1)}" y="${(x.result>=0?zero-hgt:zero).toFixed(1)}" width="${ww.toFixed(1)}" height="${hgt.toFixed(1)}" rx="3" class="${x.result<0?'neg':now?'now':'pos'}"><title>${monthLabel(x.month)}: ${money(x.result)}</title></rect>`}
    out+=`<text x="${cx.toFixed(1)}" y="${H-8}" class="l${now?' b':''}">${mon(x.month)}</text>`;
    if(x.hasData&&(now||x.result<0))out+=`<text x="${cx.toFixed(1)}" y="${(x.result>=0?zero-s(x.result)-6:zero+s(x.result)+13).toFixed(1)}" class="v${now?' b':''}${x.result<0?' neg':''}">${mill(x.result)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" class="rs-yr${ready?'':' loading'}" role="img" aria-label="Resultado de los últimos 12 meses">${out}</svg>`;
}

/* --------------------------------------------------------------- vista */
function root(){
  const section=$('monthResult');if(!section)return null;
  let el=$('monthResultRoot');
  if(!el){el=document.createElement('div');el.id='monthResultRoot';section.appendChild(el)}
  return el;
}
function render(){
  const el=root();if(!el||!Calc())return;
  el.className='sx rs';
  if(!isAdmin()){el.innerHTML='<div class="sx-card"><div class="sx-empty">Solo el administrador ve el resultado del mes.</div></div>';return}
  const t=today();
  if(!S.month)S.month=t.slice(0,7);
  const m=S.month,C=Calc();
  load(m);
  const r=model();
  const prevName=monthName(C.shiftMonth(m,-1));
  const isCurrent=m===t.slice(0,7);
  const nav=`<div class="cp-nav"><button type="button" class="btn" data-rs-move="-1" aria-label="Mes anterior">${svg(ICON.left)}</button><b>${monthLabel(m)}</b><button type="button" class="btn" data-rs-move="1" aria-label="Mes siguiente"${isCurrent?' disabled':''}>${svg(ICON.right)}</button></div>`;
  const head=`<div class="sx-head"><div><h1>Resultado de ${monthName(m)}<span class="rs-y"> ${m.slice(0,4)}</span></h1><p>Lo que entró, lo que salió y cuánto quedó. Se arma solo con Ventas, Comisiones, Facturas, Calendario de pagos, Finanzas y Mantenciones.</p></div>
    <div class="sx-acts">${nav}<button type="button" class="btn" data-rs-pdf${r.ready?'':' disabled'}>${svg(ICON.down)}PDF</button>${window.PartnerReportUI?`<button type="button" class="btn" data-rs-partner${r.ready?'':' disabled'}>${svg(ICON.bank)}<span class="sx-hide-m">Para banco o socio</span><span class="rs-m">Banco o socio</span></button>`:''}</div></div>`;
  const msel=`<div class="sx-seg rs-ms"><button type="button" data-rs-move="-1">${cap(mon(C.shiftMonth(m,-1)))}</button><button type="button" class="on">${cap(mon(m))} ${m.slice(0,4)}</button><button type="button" data-rs-move="1"${isCurrent?' disabled':''}>${cap(mon(C.shiftMonth(m,1)))}</button></div>`;
  if(!r.ready){
    el.innerHTML=`${head}${msel}<div class="sx-kpis">${'<div class="sx-kpi rs-sk"><small>&nbsp;</small><b>&nbsp;</b><span>&nbsp;</span></div>'.repeat(4)}</div><div class="sx-card"><div class="sx-empty">Cargando ventas y comisiones…</div></div>`;
    return;
  }
  const line=k=>r.lines.find(l=>l.key===k);
  const sales=line('sales').amount,fuel=line('fuel').amount;
  const top2=r.spending.slice(0,2);
  const top2share=r.outcome>0?top2.reduce((s,l)=>s+l.amount,0)/r.outcome:null;
  const diff=r.resultDiff;
  const kpis=`<div class="sx-kpis">
    <div class="sx-kpi"><small>Entró</small><b>${money(r.income)}</b><span>Tienda ${sales===null?'sin datos':mill(sales)} · combustible ${fuel===null?'sin datos':mill(fuel)}</span></div>
    <div class="sx-kpi"><small>Salió</small><b>${money(r.outcome)}</b><span>${top2.length?`${top2.map((l,i)=>{const w=l.label.split(' ')[0];return i?w.toLowerCase():w}).join(' y ')} ${top2.length>1?'son':'es'} el ${Math.round(top2share*100)} %`:'Nada anotado todavía'}</span></div>
    <div class="sx-kpi ${r.result>=0?'ok':'bad'}"><small>${r.result>=0?'Quedó':'Pérdida'}</small><b>${money(r.result)}</b><span>${r.pct!==null?`${pct(r.pct)} de lo que entró`:'Sin ingresos'}${diff!==null?` · <em class="${diff>=0?'up':'dn'}">${signedMoney(diff)} vs ${prevName}</em>`:''}</span></div>
    <div class="sx-kpi"><small>Margen de la tienda</small><b>${pct(r.storeMargin)}</b><span>${sales?`Ventas ${mill(sales)} − compras ${mill(line('purchases').amount)}`:'Sin ventas cargadas'}</span></div></div>`;
  // Avisos: datos que faltan y meses con pérdida.
  const alerts=[];
  if(r.inProgress)alerts.push(`<div class="sx-alert info"><span class="sx-ico info">${svg(ICON.info)}</span><div><b>Mes en curso</b>Datos hasta el ${dmy(r.until).slice(0,5)}. Los pagos del Calendario cuentan completos aunque todavía no llegue su fecha.</div></div>`);
  if(r.missing.length){
    const go=[...new Set(r.missing.map(k=>SOURCE[k][0]))].map(v=>{const label=Object.values(SOURCE).find(x=>x[0]===v)[1];return `<button type="button" class="btn" data-rs-go="${v}">${esc(label)}</button>`}).join('');
    alerts.push(`<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.warn)}</span><div><b>Faltan datos: el resultado puede ser distinto</b>${esc(cap(r.missing.map(k=>MISSING[k]).join(' · ')))}.<div class="rs-go">${go}</div></div></div>`);
  }
  const losses=r.history.losses.filter(x=>x.month!==m);
  if(r.result<0&&r.hasData)alerts.push(`<div class="sx-alert bad"><span class="sx-ico bad">${svg(ICON.warn)}</span><div><b>${cap(monthName(m))} ${r.inProgress?'va':'dio'} con pérdida (${money(r.result)})</b>Salió más de lo que entró. Revisa abajo en qué se fue la plata.</div></div>`);
  else if(losses.length&&r.historyReady)alerts.push(`<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.warn)}</span><div><b>${losses.length===1?`${cap(monthName(losses[0].month))} dio pérdida (${money(losses[0].result)})`:`${losses.length} meses con pérdida en el último año`}</b>${losses.length>1?esc(losses.map(x=>`${monthName(x.month)} ${money(x.result)}`).join(' · ')):'Es el único mes en rojo de los últimos 12.'}</div></div>`);

  const c1=`<div class="sx-card rs-c1"><div class="sx-ph"><div><h3>De lo que entra a lo que queda</h3><p class="sx-sub">Verde entra · rojo sale · azul es lo que queda</p></div></div><div class="rs-dk">${cascade(r.waterfall)}</div><div class="rs-mb">${hcascade(r.waterfall)}</div></div>`;
  const total=r.history.total;
  const c2=`<div class="sx-card"><div class="sx-ph"><div><h3>Últimos 12 meses</h3><p class="sx-sub">Lo que quedó cada mes</p></div>${r.historyReady?`<span class="sx-chip ${total>=0?'ok':'bad'}">Acumulado ${mill(total)}</span>`:'<span class="sx-chip">Cargando…</span>'}</div>${yearChart(r.history,m,r.historyReady)}</div>`;

  const detail=r.lines.filter(l=>l.dir==='out'&&(l.amount||l.prev));
  const sorted=detail.slice().sort((a,b)=>(b.amount||0)-(a.amount||0));
  const maxPer=Math.max(1,...sorted.map(l=>l.per100||0),r.pct>0?r.pct*100:0);
  const bar=(v,ok)=>v===null||v<=0?'—':`<div class="rs-pb${ok?' ok':''}"><i style="width:${Math.max(1,v/maxPer*70).toFixed(1)}%"></i><span>${per(v)}</span></div>`;
  const vs=l=>l.diff===null?'—':l.diff===0?'=':l.change!==null&&Math.abs(l.change)<10?`<span class="${l.diff>0?'dn':'up'}">${l.diff>0?'+':'−'}${Math.abs(Math.round(l.change*100))} %</span>`:`<span class="${l.diff>0?'dn':'up'}">${l.diff>0?'+':'−'}${mill(Math.abs(l.diff))}</span>`;
  const table=`<div class="sx-tw"><table class="sx-table rs-t"><thead><tr><th>En qué se fue la plata</th><th class="n">Monto</th><th>De cada $100 que entran</th><th class="n">vs ${prevName}</th><th></th></tr></thead><tbody>
    ${sorted.map(l=>`<tr data-rs-go="${SOURCE[l.key][0]}" title="Ver en ${esc(SOURCE[l.key][1])}"><td><b>${esc(l.label)}</b><small>${esc(SOURCE[l.key][1])}${l.count?` · ${l.count} registro${l.count===1?'':'s'}`:''}</small></td><td class="n">${money(l.amount)}</td><td>${bar(l.per100,false)}</td><td class="n">${vs(l)}</td><td class="rs-ch">${svg(ICON.chev)}</td></tr>`).join('')}
    <tr class="tot"><td><b>${r.result>=0?'Queda':'Pérdida'}</b></td><td class="n"><b>${money(r.result)}</b></td><td>${r.pct!==null&&r.result>0?bar(r.pct*100,true):'—'}</td><td class="n">${diff===null?'—':`<span class="${diff>=0?'up':'dn'}">${diff>=0?'+':'−'}${mill(Math.abs(diff))}</span>`}</td><td></td></tr></tbody></table></div>`;
  const list=`<div class="rs-list">${sorted.map(l=>`<button type="button" data-rs-go="${SOURCE[l.key][0]}"><span>${esc(l.label)}</span><b>${money(l.amount)}</b>${l.per100!==null?`<div class="rs-pb"><i style="width:${Math.max(1,l.per100/maxPer*70).toFixed(1)}%"></i><span>${per(l.per100)} de cada $100</span></div>`:''}</button>`).join('')}</div>`;
  const income=r.lines.filter(l=>l.dir==='in').map(l=>`<button type="button" class="rs-in" data-rs-go="${SOURCE[l.key][0]}"><span>${esc(l.label)}</span><b>${l.amount===null?'<em>Sin datos</em>':money(l.amount)}</b></button>`).join('');
  const fi=r.fuelInvoices;
  const fuelNote=fi&&fi.count?`<p class="rs-note">${svg(ICON.info)}No se cuentan ${fi.count===1?'1 factura':`${fi.count} facturas`} de combustible (${money(fi.amount)}): el combustible ya entra como comisión.</p>`:'';
  const c3=`<div class="sx-card"><div class="sx-ph"><div><h3>Detalle</h3><p class="sx-sub">Toca una fila para ver de dónde sale cada número</p></div></div><div class="rs-ins">${income}</div>${sorted.length?`<div class="rs-dk">${table}</div><div class="rs-mb">${list}</div>`:'<div class="sx-empty">No hay gastos anotados en el mes.</div>'}${fuelNote}</div>`;

  el.innerHTML=`${head}${msel}${kpis}${alerts.join('')}<div class="rs-grid">${c1}${c2}</div>${c3}`;
}

/* ---------------------------------------------------------------- PDF */
function pdfPage(r){
  const company=state()?.settings?.company||'Estación de servicio';
  const C=Calc(),prevName=monthName(C.shiftMonth(r.month,-1));
  const line=k=>r.lines.find(l=>l.key===k);
  const hero=[['Entró',money(r.income),`Tienda ${line('sales').amount===null?'sin datos':mill(line('sales').amount)} · combustible ${line('fuel').amount===null?'sin datos':mill(line('fuel').amount)}`,''],
    ['Salió',money(r.outcome),`${r.spending.length} tipos de gasto`,''],
    [r.result>=0?'Quedó':'Pérdida',money(r.result),`${pct(r.pct)} de lo que entró${r.resultDiff!==null?` · ${signedMoney(r.resultDiff)} vs ${prevName}`:''}`,r.result>=0?'up':'dn'],
    ['Margen de la tienda',pct(r.storeMargin),'Ventas menos compras','']];
  const rows=r.lines.filter(l=>l.amount||l.prev).map(l=>`<tr><td>${l.dir==='in'?'<i style="background:#2f9e44"></i>':'<i style="background:#c62f3b"></i>'}${esc(l.label)}</td><td>${l.amount===null?'Sin datos':money(l.amount)}</td><td>${l.per100===null?'—':per(l.per100)}</td><td>${l.prev===null?'—':money(l.prev)}</td></tr>`).join('');
  const span=Math.max(1,r.waterfall.top-r.waterfall.bottom),p=v=>(v-r.waterfall.bottom)/span*100;
  const wf=r.waterfall.steps.map(s=>`<div class="rs-pr"><span>${esc(s.label)}</span><div><i class="${s.dir}" style="left:${p(Math.min(s.from,s.to)).toFixed(2)}%;width:${Math.max(.6,Math.abs(s.to-s.from)/span*100).toFixed(2)}%"></i></div><b>${s.dir==='in'?'+':'−'}${mill(s.amount)}</b></div>`).join('')
    +`<div class="rs-pr tot"><span>Resultado</span><div><i class="${r.result>=0?'res':'out'}" style="left:${p(Math.min(0,r.result)).toFixed(2)}%;width:${Math.max(.6,Math.abs(r.result)/span*100).toFixed(2)}%"></i></div><b>${mill(r.result)}</b></div>`;
  const hist=r.history.months.map(x=>`<tr><td>${cap(mon(x.month))} ${x.month.slice(0,4)}</td><td>${x.hasData?money(x.income):'—'}</td><td>${x.hasData?money(x.outcome):'—'}</td><td class="${x.result<0?'dn':''}">${x.hasData?money(x.result):'—'}</td></tr>`).join('');
  const notes=[];
  if(r.inProgress)notes.push(`Mes en curso: datos hasta el ${dmy(r.until)}.`);
  if(r.missing.length)notes.push(`Faltan datos: ${r.missing.map(k=>MISSING[k]).join(', ')}.`);
  if(r.fuelInvoices?.count)notes.push(`No se cuentan ${r.fuelInvoices.count} factura(s) de combustible (${money(r.fuelInvoices.amount)}): el combustible entra como comisión.`);
  notes.push('Montos con IVA, tal como se registran en la app. Sueldos, imposiciones e impuestos salen del Calendario de pagos.');
  return `<div class="mr-a4 rs-a4"><div class="mr-ph"><img src="src/assets/prosercom-logo.png" alt=""><div><b>Resultado de ${esc(monthName(r.month))} ${r.month.slice(0,4)}</b><span>${esc(company)} · generado el ${dmy(today())}</span></div>${r.inProgress?'<em>Mes en curso</em>':''}</div>
    <div class="mr-hero">${hero.map(([a,b,c,k])=>`<div><small>${a}</small><b class="${k}">${b}</b><span>${esc(c)}</span></div>`).join('')}</div>
    <h5>De lo que entra a lo que queda</h5><div class="rs-pw">${wf}</div>
    <div class="mr-two"><div><h5>Detalle</h5><table class="mr-pt"><thead><tr><th>Línea</th><th>Monto</th><th>De $100</th><th>${esc(cap(prevName))}</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td>${r.result>=0?'Queda':'Pérdida'}</td><td>${money(r.result)}</td><td>${r.pct!==null?`$${Math.round(r.pct*100)}`:'—'}</td><td>${r.prev?.hasData?money(r.prev.result):'—'}</td></tr></tfoot></table></div>
    <div><h5>Últimos 12 meses</h5><table class="mr-pt"><thead><tr><th>Mes</th><th>Entró</th><th>Salió</th><th>Quedó</th></tr></thead><tbody>${hist}</tbody><tfoot><tr><td>Acumulado</td><td></td><td></td><td>${money(r.history.total)}</td></tr></tfoot></table></div></div>
    <p class="mr-note">${esc(notes.join(' '))}</p>
    <div class="mr-pf">ShiftControl Pro · Resultado del mes · ${esc(company)}</div></div>`;
}
function printPdf(){
  const r=model();if(!r.ready)return;
  let portal=$('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=$('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=pdfPage(r);
  const title=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title=`Resultado ${monthLabel(r.month)}`;
  const done=()=>{document.body.classList.remove('print-monthly');document.title=title;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  window.print();
}

/* ------------------------------------------------------------- acciones */
function onClick(event){
  const t=event.target.closest('[data-rs-move],[data-rs-pdf],[data-rs-partner],[data-rs-go]');if(!t||t.disabled)return;
  if(t.dataset.rsMove){
    const next=Calc().shiftMonth(S.month,Number(t.dataset.rsMove));
    if(next>today().slice(0,7))return;
    S.month=next;render();return;
  }
  if(t.hasAttribute('data-rs-pdf')){printPdf();return}
  if(t.hasAttribute('data-rs-partner')){window.PartnerReportUI?.open(S.month);return}
  if(t.dataset.rsGo){
    const view=t.dataset.rsGo;
    if(view==='payments'&&window.PaymentsUI?.open){window.PaymentsUI.open(S.month);return}
    if(view==='finance'){const input=$('financeMonth');if(input)input.value=S.month}
    window.showView?.(view);
  }
}
function open(month){
  if(month&&/^\d{4}-\d{2}$/.test(month))S.month=month;
  if(typeof window.showView==='function')window.showView('monthResult');
  render();
}
function init(){
  const section=$('monthResult');
  if(!section||section.dataset.rsReady)return;
  section.dataset.rsReady='1';
  root();
  section.addEventListener('click',onClick);
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was)render();was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__rs){
    const wrapped=function(){
      const result=previous.apply(this,arguments);
      try{if(section.classList.contains('active'))render()}catch(error){console.warn('[Resultado del mes]',error)}
      return result;
    };
    wrapped.__rs=true;
    window.renderAll=wrapped;
  }
}

window.MonthResultUI={init,render,open,print:printPdf,state:S,model,missingText:MISSING,load};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
