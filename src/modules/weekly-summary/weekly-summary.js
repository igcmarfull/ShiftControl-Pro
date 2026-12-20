(function(){
'use strict';

/* Resumen de la semana (solo administrador): ventas de la tienda y litros por día contra la semana
   anterior, horas extra, faltantes y asistencia; lo que pasó y lo que viene la próxima semana.
   No guarda nada. Lee de Supabase las ventas (sales_history) y los litros (fuel_sales); lo demás sale
   del estado. PDF de una hoja con #monthlyPrintSheet (mismo método que Resultado del mes).
   Cálculos en weekly-summary-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const W=()=>window.WeeklySummaryCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||{};
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const pad=n=>String(n).padStart(2,'0');
const localToday=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const mill=v=>{const a=Math.abs(Number(v)||0);return a>=1e6?`$${(a/1e6).toLocaleString('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1})} M`:a>=1000?`$${Math.round(a/1000).toLocaleString('es-CL')} mil`:money(a)};
const num=v=>Math.round(Number(v)||0).toLocaleString('es-CL');
const pctTxt=v=>`${(v*100).toLocaleString('es-CL',{maximumFractionDigits:1})} %`;
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',down:'<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',chev:'<path d="m9 6 6 6-6 6"/>'};

const S={from:null,data:{},loading:{},error:''};
const span=s=>{const d0=new Date(`${s.from}T12:00:00`),d1=new Date(`${s.to}T12:00:00`);
  return d0.getMonth()===d1.getMonth()?`${d0.getDate()} al ${d1.getDate()} de ${MONTHS[d1.getMonth()]}`:`${d0.getDate()} de ${MONTHS[d0.getMonth()]} al ${d1.getDate()} de ${MONTHS[d1.getMonth()]}`};

/* --------------------------------------------------------------- datos de Supabase */
async function fetchDays(from,to){
  const db=client(),company=companyId();
  if(!db||!company)return {sales:null,liters:null};
  const sales={},liters={};
  let salesOk=false,litersOk=false;
  try{
    const res=await db.from('sales_history').select('sold_on, amount').eq('company_id',company).gte('sold_on',from).lte('sold_on',to).order('sold_on').range(0,4999);
    if(!res.error){salesOk=true;(res.data||[]).forEach(r=>{const k=String(r.sold_on).slice(0,10);sales[k]=(sales[k]||0)+(Number(r.amount)||0)})}
  }catch(_e){}
  try{
    const res=await db.from('fuel_sales').select('sold_on, retail_l, flota_l, kerosene_l').eq('company_id',company).gte('sold_on',from).lte('sold_on',to).order('sold_on');
    if(!res.error){litersOk=true;(res.data||[]).forEach(r=>{const k=String(r.sold_on).slice(0,10);liters[k]=(liters[k]||0)+(Number(r.retail_l)||0)+(Number(r.flota_l)||0)+(Number(r.kerosene_l)||0)})}
  }catch(_e){}
  return {sales:salesOk?sales:null,liters:litersOk?liters:null};
}
async function ensure(from){
  if(S.data[from]||S.loading[from])return;
  S.loading[from]=true;
  const C=W();
  S.data[from]=await fetchDays(C.addDays(from,-7),C.addDays(from,6));
  delete S.loading[from];
  if(S.from===from)render();
}
function holidaysFor(from){
  const out={};
  const R=window.RolPlanningCalc;
  const years=new Set([from.slice(0,4),W().addDays(from,20).slice(0,4)]);
  if(R?.feriadosLegales)years.forEach(y=>Object.assign(out,R.feriadosLegales(Number(y))));
  (state().holidays||[]).forEach(h=>{if(h?.date)out[h.date]=h.name||out[h.date]||'Feriado'});
  return out;
}
function legalNext(next){
  const L=window.LegalCalc,st=state();
  if(!L)return null;
  try{
    const emps=(st.employees||[]).filter(e=>e&&e.active!==false).map(e=>({id:e.id,name:e.name}));
    return L.review({employees:emps,plans:st.plans||[],absences:st.absences||[],shifts:st.settings||{},from:next.from,to:next.to}).counts.bad;
  }catch(_e){return null}
}
function model(){
  const C=W();
  const data=S.data[S.from]||{sales:null,liters:null};
  const next={from:C.addDays(S.from,7),to:C.addDays(S.from,13)};
  return C.summarize({state:state(),from:S.from,sales:data.sales,liters:data.liters,today:localToday(),holidays:holidaysFor(S.from),legalNext:legalNext(next)});
}

/* --------------------------------------------------------------- vista */
function root(){
  const section=$('weekSummary');if(!section)return null;
  let el=$('weekSummaryRoot');
  if(!el){el=document.createElement('div');el.id='weekSummaryRoot';section.appendChild(el)}
  return el;
}
function delta(now,prev,{good='up',fmt=money,unit=''}={}){
  if(now===null||prev===null||prev===undefined)return '';
  const d=now-prev;
  if(Math.abs(d)<1e-9)return '<span class="ws-d">= igual</span>';
  const up=d>0,cls=(up&&good==='up')||(!up&&good==='down')?'up':'dn';
  return `<span class="ws-d ${cls}">${up?'▲':'▼'} ${fmt(Math.abs(d))}${unit}</span>`;
}
function chart(r){
  const vals=r.days.map(d=>[d.prevSales||0,d.sales||0]);
  const max=Math.max(1,...vals.flat());
  const H=170,Wd=560,gap=Wd/7,bw=24;
  const bars=r.days.map((d,i)=>{
    const x=i*gap+gap/2,h1=(d.prevSales||0)/max*H,h2=(d.sales||0)/max*H;
    return `<rect x="${x-bw-2}" y="${H-h1}" width="${bw}" height="${Math.max(0,h1)}" rx="5" class="p"/><rect x="${x+2}" y="${H-h2}" width="${bw}" height="${Math.max(0,h2)}" rx="5" class="n"/>
      <text x="${x}" y="${H+18}" text-anchor="middle">${esc(d.label.charAt(0).toUpperCase()+d.label.slice(1))} ${Number(d.date.slice(8,10))}</text>${d.sales?`<text x="${x+2+bw/2}" y="${H-h2-6}" text-anchor="middle" class="v">${Math.round(d.sales/1000).toLocaleString('es-CL')}</text>`:''}`;
  }).join('');
  return `<svg viewBox="-10 -18 ${Wd+20} ${H+42}" class="ws-ch" role="img" aria-label="Ventas por día">${[.25,.5,.75].map(f=>`<line x1="0" x2="${Wd}" y1="${H-f*H}" y2="${H-f*H}"/>`).join('')}${bars}</svg>`;
}
const li=it=>`<${it.view?`button type="button" data-ws-go="${esc(it.view)}"`:'div'} class="ws-li"><span class="ws-dot ${esc(it.tone||'')}"></span><div><b>${esc(it.title)}</b><small>${esc(it.detail||'')}</small></div>${it.view?svg(ICON.chev):''}</${it.view?'button':'div'}>`;
function render(){
  const el=root();if(!el)return;
  if(!W()){el.innerHTML='<div class="sx ws"><div class="sx-empty">No se pudo cargar el resumen.</div></div>';return}
  const C=W();
  if(!S.from){const mon=C.mondayOf(localToday()),wd=new Date().getDay();S.from=wd===1||wd===2?C.addDays(mon,-7):mon}   // lunes y martes: la semana recién terminada
  ensure(S.from);
  const r=model(),k=r.kpis;
  const loading=!!S.loading[S.from];
  const thisWeek=C.mondayOf(localToday());
  const company=state().settings?.company||'';
  const head=`<div class="sx-head"><div><h1>Resumen de la semana</h1><p>Lunes ${esc(span(r.week))}${company?` · ${esc(company)}`:''}${r.done?'':' · semana en curso'}. Ventas, litros, horas extra, faltantes y asistencia comparados con la semana anterior, y lo que viene.</p></div>
    <div class="sx-acts"><div class="sx-seg ws-nav"><button type="button" data-ws-move="-7" aria-label="Semana anterior">${svg(ICON.left)}</button><button type="button" class="on" data-ws-move="0">${esc(span(r.week).replace(/ de [a-z]+$/,''))}</button><button type="button" data-ws-move="7" ${S.from>=thisWeek?'disabled':''} aria-label="Semana siguiente">${svg(ICON.right)}</button></div>
    <button type="button" class="btn" data-ws-pdf>${svg(ICON.down)}PDF</button></div></div>`;
  const kpi=(title,value,d,sub,cls='')=>`<div class="sx-kpi ${cls}"><small>${title}</small><b>${value}</b>${d}<span>${sub}</span></div>`;
  const pctChange=c=>c===null||c===undefined?'':`<span class="ws-d ${c>=0?'up':'dn'}">${c>=0?'▲':'▼'} ${pctTxt(Math.abs(c))}</span>`;
  const kpis=`<div class="sx-kpis ws-k">
    ${kpi('Ventas de la tienda',k.sales.now===null?(loading?'…':'—'):mill(k.sales.now),pctChange(k.sales.change),k.sales.now===null?(loading?'Cargando…':'Sin ventas cargadas esta semana'):k.sales.prev?`vs ${mill(k.sales.prev)} ${k.sales.days?`los mismos ${k.sales.days} días`:'la anterior'}`:'Sin datos de la semana anterior')}
    ${kpi('Litros',k.liters.now===null?(loading?'…':'—'):num(k.liters.now),pctChange(k.liters.change),k.liters.now===null?(loading?'Cargando…':'Sin litros cargados en Comisiones'):k.liters.prev?`vs ${num(k.liters.prev)} ${k.liters.days?`los mismos ${k.liters.days} días`:'la anterior'}`:'')}
    ${kpi('Horas extra',`${k.additional.count} jornada${k.additional.count===1?'':'s'}`,delta(k.additional.amount,k.additional.prevAmount,{good:'down'}),`${money(k.additional.amount)}${k.additional.pending?` · ${k.additional.pending} por pagar`:''}`,k.additional.count?'warn':'')}
    ${kpi('Faltantes de caja',money(k.shortages.amount),delta(k.shortages.amount,k.shortages.prevAmount,{good:'down'}),`${k.shortages.count} faltante${k.shortages.count===1?'':'s'}`,k.shortages.count?'bad':'ok')}
    ${kpi('Asistencia',k.attendance.pct===null?'—':pctTxt(k.attendance.pct),k.attendance.pct!==null&&k.attendance.prevPct!==null?delta(k.attendance.pct*100,k.attendance.prevPct*100,{fmt:v=>v.toLocaleString('es-CL',{maximumFractionDigits:1}),unit:' pts'}):'',k.attendance.count?`${k.attendance.absent} ausencia${k.attendance.absent===1?'':'s'}, ${k.attendance.late} atraso${k.attendance.late===1?'':'s'}`:'Sin registro real esta semana',k.attendance.pct===null?'':k.attendance.pct>=.95?'ok':k.attendance.pct>=.85?'warn':'bad')}
  </div>`;
  const ch=`<div class="sx-card"><div class="sx-ph"><div><h3>Ventas de la tienda por día</h3><p class="sx-sub">Miles de pesos · <span class="ws-lg n"></span>esta semana <span class="ws-lg p"></span>semana anterior</p></div></div>
    ${r.days.some(d=>d.sales||d.prevSales)?chart(r):`<div class="sx-empty">${loading?'Cargando ventas…':'No hay ventas de la tienda cargadas para estas semanas (se cargan en Ventas).'}</div>`}</div>`;
  const happened=`<div class="sx-card"><div class="sx-ph"><div><h3>Lo que pasó</h3><p class="sx-sub">${esc(span(r.week))}</p></div></div>${r.happened.length?r.happened.map(li).join(''):'<div class="sx-empty">Semana tranquila: sin faltantes, horas extra ni ausencias registradas.</div>'}</div>`;
  const upcoming=`<div class="sx-card"><div class="sx-ph"><div><h3>Lo que viene</h3><p class="sx-sub">Semana del ${esc(span(r.next))}</p></div></div>${r.upcoming.length?r.upcoming.map(li).join(''):'<div class="sx-empty">Nada especial agendado.</div>'}</div>`;
  const note=`<div class="sx-card ws-note"><div class="sx-alert info"><span class="sx-ico info">${svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>')}</span><div><b>Para mandarlo</b>Descarga el PDF y envíalo por correo o WhatsApp. La app todavía no manda correos sola: para eso hace falta contratar un servicio de envío de correos.</div></div></div>`;
  el.innerHTML=`<div class="sx ws">${head}${kpis}<div class="ws-g">${ch}${happened}</div><div class="ws-g">${upcoming}${note}</div></div>`;
}

/* --------------------------------------------------------------- PDF */
function pdfPage(r){
  const company=state().settings?.company||'Estación de servicio';
  const k=r.kpis;
  const hero=[['Ventas de la tienda',k.sales.now===null?'Sin datos':mill(k.sales.now),k.sales.change!==null&&k.sales.change!==undefined?`${k.sales.change>=0?'+':'−'}${pctTxt(Math.abs(k.sales.change))} vs ${k.sales.days?`los mismos ${k.sales.days} días de la semana anterior`:'semana anterior'}`:''],
    ['Litros',k.liters.now===null?'Sin datos':num(k.liters.now),k.liters.change!==null&&k.liters.change!==undefined?`${k.liters.change>=0?'+':'−'}${pctTxt(Math.abs(k.liters.change))} vs ${k.liters.days?`los mismos ${k.liters.days} días de la semana anterior`:'semana anterior'}`:''],
    ['Horas extra',money(k.additional.amount),`${k.additional.count} jornada(s) adicional(es)${k.additional.pending?` · ${k.additional.pending} por pagar`:''}`],
    ['Faltantes de caja',money(k.shortages.amount),`${k.shortages.count} faltante(s)`],
    ['Asistencia',k.attendance.pct===null?'—':pctTxt(k.attendance.pct),`${k.attendance.absent} ausencia(s), ${k.attendance.late} atraso(s)`]];
  const rows=r.days.map(d=>`<tr><td>${esc(W().dayText(d.date))}</td><td>${d.sales?money(d.sales):'—'}</td><td>${d.prevSales?money(d.prevSales):'—'}</td><td>${d.liters?num(d.liters):'—'}</td></tr>`).join('');
  const list=items=>items.length?`<ul class="ws-pl">${items.map(i=>`<li><b>${esc(i.title)}</b>${i.detail?` — ${esc(i.detail)}`:''}</li>`).join('')}</ul>`:'<p class="mr-note">Sin novedades.</p>';
  return `<div class="mr-a4 ws-a4"><div class="mr-ph"><img src="src/assets/prosercom-logo.png" alt=""><div><b>Resumen de la semana · ${esc(span(r.week))}</b><span>${esc(company)} · generado el ${esc(localToday().split('-').reverse().join('-'))}</span></div>${r.done?'':'<em>Semana en curso</em>'}</div>
    <div class="mr-hero">${hero.map(([a,b,c])=>`<div><small>${esc(a)}</small><b>${esc(b)}</b><span>${esc(c)}</span></div>`).join('')}</div>
    <div class="mr-two"><div><h5>Por día</h5><table class="mr-pt"><thead><tr><th>Día</th><th>Ventas</th><th>Semana ant.</th><th>Litros</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div><h5>Lo que pasó</h5>${list(r.happened)}<h5>Lo que viene (${esc(span(r.next))})</h5>${list(r.upcoming)}</div></div>
    <p class="mr-note">Ventas de la tienda con IVA, tal como se cargan en Ventas. Litros de Comisiones (público, flota y kerosene). Horas extra = jornadas adicionales registradas.</p>
    <div class="mr-pf">ShiftControl Pro · Resumen de la semana · ${esc(company)}</div></div>`;
}
function printPdf(){
  const r=model();
  let portal=$('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=$('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=pdfPage(r);
  const title=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title=`Resumen semana ${r.week.from}`;
  const done=()=>{document.body.classList.remove('print-monthly');document.title=title;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  window.print();
}

function onClick(event){
  const t=event.target.closest('button');if(!t||t.disabled)return;
  if(t.dataset.wsMove!==undefined){
    const n=Number(t.dataset.wsMove);
    if(n)S.from=W().addDays(S.from,n);
    render();return;
  }
  if(t.hasAttribute('data-ws-pdf')){printPdf();return}
  if(t.dataset.wsGo)window.showView?.(t.dataset.wsGo);
}
function open(){const btn=document.querySelector('.nav-btn[data-view="weekSummary"]');if(btn)btn.click();else window.showView?.('weekSummary')}
function init(){
  const section=$('weekSummary');
  if(!section||section.dataset.wsReady)return;
  section.dataset.wsReady='1';
  root();
  section.addEventListener('click',onClick);
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was)render();was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
}

window.WeeklySummaryUI={init,render,open,print:printPdf,state:S,model};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
