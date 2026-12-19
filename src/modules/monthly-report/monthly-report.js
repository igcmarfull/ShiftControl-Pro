(function(){
'use strict';

/* Informe mensual en PDF (solo administrador). Dos hojas A4 con lo más
   importante del mes: litros, comisión, ventas de tienda, faltantes,
   estanques, personal, caja, mantenciones y observaciones. Junta lo que ya
   está en la app; combustible y ventas se leen de Supabase (fuel_sales,
   fuel_contract y sales_history) y si algo no carga, esa parte sale vacía.
   Las observaciones quedan en settings.monthlyReportNotes[mes].
   Se imprime con #monthlyPrintSheet dentro de #printPortal y la clase
   body.print-monthly (ver v36-print-isolation-fix en index.html).
   Cálculos en monthly-report-calc.js. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const Calc=()=>window.MonthlyReportCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const pad=n=>String(n).padStart(2,'0');
function localToday(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:localToday();
const dmy=iso=>iso?String(iso).split('-').reverse().join('-'):'—';
const int=v=>Math.round(Number(v)||0).toLocaleString('es-CL');
const money=v=>(Number(v)<0?'−$':'$')+Math.round(Math.abs(Number(v)||0)).toLocaleString('es-CL');
const signed=(v,unit='')=>v===null||v===undefined?'—':`${v>0?'+':v<0?'−':''}${Math.round(Math.abs(v)).toLocaleString('es-CL')}${unit}`;
const pctTxt=(v,dec=1)=>v===null||v===undefined||!Number.isFinite(v)?'—':`${v>0?'+':v<0?'−':''}${Math.abs(v).toLocaleString('es-CL',{minimumFractionDigits:dec,maximumFractionDigits:dec})} %`;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const monthName=m=>{const [y,mm]=m.split('-').map(Number);return `${MONTHS[mm-1]} ${y}`};
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const SECTIONS=[['summary','Resumen y lo más importante'],['fuel','Combustible y estanques'],['people','Personal y vacaciones'],['cash','Caja y tienda'],['maintenance','Mantenciones'],['notes','Observaciones y firmas']];

const S={month:'',sections:Object.fromEntries(SECTIONS.map(([k])=>[k,true])),cache:{},loading:false,busy:false};

/* ---------------------------------------------------------------- datos */
async function fuelData(month){
  const db=client(),company=companyId(),C=Calc();
  if(!db||!company)return null;
  const prev=C.previousMonth(month);
  const from=C.monthBounds(prev).from,to=C.monthBounds(month).to;
  const [contract,rows]=await Promise.all([
    db.from('fuel_contract').select('*').eq('company_id',company).maybeSingle(),
    db.from('fuel_sales').select('sold_on, retail_l, flota_l, kerosene_l').eq('company_id',company).gte('sold_on',from).lte('sold_on',to).order('sold_on')
  ]);
  if(rows.error)throw rows.error;
  const all=rows.data||[];
  return {contract:contract.error?null:contract.data||null,rows:all.filter(r=>r.sold_on.slice(0,7)===month),prevRows:all.filter(r=>r.sold_on.slice(0,7)===prev)};
}
async function salesTotal(from,to){
  const db=client(),company=companyId();
  if(!db||!company)return null;
  const PAGE=1000;let total=0,start=0;
  for(let guard=0;guard<200;guard++){
    const res=await db.from('sales_history').select('amount').eq('company_id',company).gte('sold_on',from).lte('sold_on',to).order('sold_on').range(start,start+PAGE-1);
    if(res.error)throw res.error;
    const list=res.data||[];
    list.forEach(r=>{total+=Number(r.amount)||0});
    if(list.length<PAGE)break;
    start+=PAGE;
  }
  return total;
}
const safe=async promise=>{try{return await promise}catch(error){console.warn('[Informe mensual]',error?.message||error);return null}};
async function remote(month){
  if(S.cache[month])return S.cache[month];
  const C=Calc(),prev=C.previousMonth(month);
  const [fuel,sales,prevSales]=await Promise.all([
    safe(fuelData(month)),
    safe(salesTotal(C.monthBounds(month).from,C.monthBounds(month).to)),
    safe(salesTotal(C.monthBounds(prev).from,isCurrent(month)?`${prev}-${pad(Math.min(Number(today().slice(8)),C.monthBounds(prev).days))}`:C.monthBounds(prev).to))
  ]);
  return S.cache[month]={fuel,sales:sales||null,prevSales:prevSales||null};
}
function commissionOf(contract,rows,month){
  const F=window.FuelCalc;
  if(!F||!rows?.length)return null;
  const [year,m]=month.split('-').map(Number);
  const r=F.monthSummary(contract||{...F.DEFAULT_CONTRACT},rows,{year,month:m,today:today()});
  return r.now?r.now.net:null;
}
function model(){
  const st=state()||{},C=Calc(),data=S.cache[S.month]||{};
  const tankRows={};
  (st.settings?.fuelTanks||[]).forEach(t=>{try{tankRows[t.id]=window.TanksUI?.reconcileRows?.(t)||[]}catch(error){tankRows[t.id]=[]}});
  const f=data.fuel;
  const m=C.build({state:st,month:S.month,today:today(),
    fuelRows:f?.rows,prevFuelRows:f?.prevRows,
    commission:f?commissionOf(f.contract,f.rows,S.month):null,prevCommission:f?commissionOf(f.contract,samePeriod(f),C.previousMonth(S.month)):null,
    sales:data.sales,prevSales:data.prevSales,tankRows,tolerance:window.TanksUI?.tolerance?.()||0.5,
    maintenanceStatus:window.MaintenanceCalc?.status,vacations:safeVacations()});
  // La vista previa usa las observaciones que se están escribiendo.
  const draft=draftNotes();
  if(draft!==null)m.notes=draft;
  return m;
}
// Mes en curso: la comisión y las ventas se comparan con los mismos días del mes anterior.
function samePeriod(f){
  if(!isCurrent(S.month)||!f.rows.length)return f.prevRows;
  const last=Number(f.rows.map(r=>r.sold_on).sort().pop().slice(8));
  return f.prevRows.filter(r=>Number(r.sold_on.slice(8))<=last);
}
function isCurrent(month){const t=today();return t.slice(0,7)===month&&t<Calc().monthBounds(month).to}
function safeVacations(){try{return window.VacationsUI?.totals?.()||null}catch(error){return null}}

/* ------------------------------------------------------------- las hojas */
const changeTag=(v,label)=>v===null||v===undefined?`<span>${esc(label||'Sin mes anterior')}</span>`:`<span class="${v>=0?'up':'dn'}">${pctTxt(v*100)} vs ${esc(label)}</span>`;
function header(m){
  const company=m.company||'Estación de servicio';
  const partial=m.inProgress?`<em>Mes en curso · datos hasta el ${dmy(today()).slice(0,5)}</em>`:'';
  return `<div class="mr-ph"><img src="src/assets/prosercom-logo.png" alt=""><div><b>Informe mensual · ${esc(cap(monthName(m.month)))}</b><span>${esc(company)} · generado el ${dmy(today())}</span></div>${partial}</div>`;
}
function chart(f){
  if(!f)return '<div class="mr-empty">No hay litros cargados en Comisiones para este mes.</div>';
  const max=Math.max(...f.daily.map(d=>d.liters||0),1);
  const loaded=f.daily.filter(d=>d.liters!==null);
  const avg=loaded.length?f.total/loaded.length:0;
  const bars=f.daily.map((d,i)=>d.liters===null?`<i class="na" title="${dmy(d.date)}: sin datos"></i>`:`<i class="${f.best&&d.date===f.best.date?'best':''}" style="height:${Math.max(2,d.liters/max*100).toFixed(1)}%" title="${dmy(d.date)}: ${int(d.liters)} L"></i>`).join('');
  const marks=[1,8,15,22,f.daily.length].map(d=>`<span>${d}</span>`).join('');
  return `<div class="mr-pc" style="--avg:${(avg/max*100).toFixed(1)}%">${bars}<em></em></div><div class="mr-pcl">${marks}</div><p class="mr-note">Promedio ${int(avg)} L por día${f.loadedDays<f.daily.length?` · ${f.loadedDays} de ${f.daily.length} días cargados`:''}. En verde, el día de más litros.</p>`;
}
function fuelTableHtml(m){
  const t=m.fuelTable;
  if(!t.rows.some(r=>r.liters!==null||r.receptions||r.diff!==null))return '';
  const prevLabel=MONTHS[Number(Calc().previousMonth(m.month).slice(5))-1].slice(0,3)+'.';
  const hasTanks=t.rows.some(r=>r.receptions!==null);
  const row=r=>`<tr><td>${r.color?`<i style="background:${esc(r.color)}"></i>`:''}${esc(r.name)}</td><td>${r.liters===null?'—':int(r.liters)}</td><td class="${r.change>0?'up':r.change<0?'dn':''}">${r.change===null?'—':pctTxt(r.change*100)}</td>${hasTanks?`<td>${r.receptions?`${r.receptions} · ${int(r.received)} L`:'—'}</td><td class="${r.outDays?'dn':''}">${r.diff===null?'—':signed(r.diff,' L')}</td><td class="${r.outDays?'dn':''}">${r.pct===null||r.pct===undefined?'—':pctTxt(r.pct,2)}</td>`:''}</tr>`;
  const tot=t.total;
  return `<table class="mr-pt"><thead><tr><th>${hasTanks?'Estanque o producto':'Producto'}</th><th>Litros</th><th>vs ${esc(prevLabel)}</th>${hasTanks?'<th>Recepciones</th><th>Dif. varillaje</th><th>% vendido</th>':''}</tr></thead><tbody>${t.rows.map(row).join('')}</tbody>
  <tfoot><tr><td>Total</td><td>${int(tot.liters)}</td><td class="${tot.change>0?'up':tot.change<0?'dn':''}">${tot.change===null?'—':pctTxt(tot.change*100)}</td>${hasTanks?`<td>${tot.receptions?`${tot.receptions} · ${int(tot.received)} L`:'—'}</td><td>${tot.diff===null?'—':signed(tot.diff,' L')}</td><td>${tot.pct===null?'—':pctTxt(tot.pct,2)}</td>`:''}</tr></tfoot></table>`;
}
function page1(m){
  const sec=S.sections,prevName=MONTHS[Number(Calc().previousMonth(m.month).slice(5))-1];
  const prev=m.inProgress?`mismos días de ${prevName}`:prevName;
  if(!sec.summary&&!sec.fuel)return '';
  let body='';
  if(sec.summary){
    const f=m.fuel,c=m.cash;
    body+=`<div class="mr-hero">
      <div><small>Litros vendidos</small><b>${f?`${int(f.total)} L`:'—'}</b>${f?changeTag(f.change,prev):'<span>Sin datos de Comisiones</span>'}</div>
      <div><small>Comisión del mes (neta)</small><b>${m.commission?money(m.commission.amount):'—'}</b>${m.commission?changeTag(m.commission.prev?m.commission.change:null,prev):'<span>Sin contrato o sin litros</span>'}</div>
      <div><small>Ventas tienda</small><b>${m.sales?money(m.sales.amount):'—'}</b>${m.sales?changeTag(m.sales.prev?m.sales.change:null,prev):'<span>Sin ventas importadas</span>'}</div>
      <div><small>Faltantes de caja</small><b>${money(c.shortageAmount)}</b><span>${c.shortages?`${c.shortages} caso${c.shortages===1?'':'s'}${c.discounted?` · ${c.discounted} descontado${c.discounted===1?'':'s'}`:''}`:'Sin faltantes'}</span></div>
    </div>`;
    body+=`<h5>Lo más importante</h5>${m.highlights.length?`<ul class="mr-hl">${m.highlights.map(h=>`<li class="${h.tone}"><b>${esc(h.title)}</b> ${esc(h.text)}</li>`).join('')}</ul>`:'<div class="mr-empty">Sin novedades registradas en el mes.</div>'}`;
  }
  if(sec.fuel){
    body+=`<h5>Litros por día</h5>${chart(m.fuel)}`;
    const table=fuelTableHtml(m);
    if(table)body+=`<h5>Combustible</h5>${table}`;
  }
  return `<div class="mr-a4">${header(m)}${body}<div class="mr-pf">ShiftControl Pro · Informe mensual</div></div>`;
}
function kv(rows){return `<table class="mr-kv">${rows.map(([k,v])=>`<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join('')}</table>`}
function page2(m){
  const sec=S.sections;
  if(!sec.people&&!sec.cash&&!sec.maintenance&&!sec.notes)return '';
  const p=m.personnel,c=m.cash,v=m.vacations;
  let body='';
  const absTxt=p.absenceDays?`${p.absenceDays} día${p.absenceDays===1?'':'s'}: ${Object.entries(p.absences).map(([k,d])=>`${d} ${k.toLowerCase()}`).join(', ')}`:'Sin ausencias';
  const people=sec.people?`<div><h5>Personal</h5>${kv([
    ['Dotación',`${p.staff} (${p.isla} isla · ${p.tienda} tienda)`],
    ['Turnos planificados',int(p.planned)],
    ['Asistencia',p.attendance===null?'Sin registros':`${(p.attendance*100).toLocaleString('es-CL',{maximumFractionDigits:1})} %`],
    ['Atrasos',p.late?`${p.late} · ${p.latePeople} persona${p.latePeople===1?'':'s'}`:'Sin atrasos'],
    ['Faltas sin aviso',int(p.unjustified)],
    ['Ausencias',esc(absTxt)],
    ['Jornadas adicionales',p.additional?`${p.additional} · ${money(p.additionalAmount)}`:'Ninguna'],
    ['Solicitudes',p.approved||p.rejected?`${p.approved} aprobada${p.approved===1?'':'s'} · ${p.rejected} rechazada${p.rejected===1?'':'s'}`:'Ninguna'],
    ['Saldo de vacaciones (hoy)',v?`${int(v.total)} días${v.tope?` · ${v.tope} con 2 períodos`:''}`:'—']
  ])}</div>`:'';
  const cash=sec.cash?`<div><h5>Caja</h5>${kv([
    ['Faltantes',c.shortages?`${money(c.shortageAmount)} (${c.shortages})`:'Sin faltantes'],
    ['Mayor faltante',c.biggest?`${money(c.biggest.amount)} · ${dmy(c.biggest.date).slice(0,5)}${c.biggest.shift?` turno ${esc(c.biggest.shift)}`:''}`:'—'],
    ['Descontados',int(c.discounted)]
  ])}<h5>Tienda</h5>${kv([
    ['Ventas',m.sales?money(m.sales.amount):'Sin ventas importadas'],
    ['Facturas aprobadas del mes',c.invoices?`${c.invoices} · ${money(c.invoiceAmount)}`:'Ninguna'],
    ['Por pagar (todas)',c.unpaid?`${c.unpaid} · ${money(c.unpaidAmount)}${c.overdue?` · ${c.overdue} vencida${c.overdue===1?'':'s'}`:''}`:'Nada pendiente']
  ])}</div>`:'';
  if(people||cash)body+=`<div class="mr-two">${people}${cash}</div>`;
  if(sec.maintenance){
    const mt=m.maintenance;
    const rows=[...mt.done.map(x=>[x.name,'<span class="g">Hecha</span>',dmy(x.date),x.cost?money(x.cost):'—']),
      ...mt.overdue.map(x=>[x.name,'<span class="dn">Vencida</span>',dmy(x.due),'—']),
      ...mt.soon.map(x=>[x.name,'<span class="o">Vence pronto</span>',dmy(x.due),x.cost?`${money(x.cost)} aprox.`:'—'])].slice(0,9);
    body+=`<h5>Mantenciones</h5>${rows.length?`<table class="mr-pt"><thead><tr><th>Ítem</th><th>Estado</th><th>Fecha</th><th>Costo</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r[0])}</td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('')}</tbody></table>`:'<div class="mr-empty">Sin mantenciones hechas, vencidas ni por vencer.</div>'}`;
  }
  if(sec.notes){
    const notes=String(m.notes||'').trim();
    body+=`<h5>Observaciones</h5><div class="mr-obs">${notes?esc(notes).replace(/\n/g,'<br>'):'&nbsp;'}</div>
    <div class="mr-sign"><div><span></span>Administrador</div><div><span></span>Recibido</div></div>`;
  }
  return `<div class="mr-a4">${header(m)}${body}<div class="mr-pf">ShiftControl Pro · Informe mensual</div></div>`;
}
function pages(m){return [page1(m),page2(m)].filter(Boolean)}

/* --------------------------------------------------------------- ventana */
function monthOptions(){
  const t=today(),list=[];
  const [y,m]=t.split('-').map(Number);
  for(let i=0;i<13;i++){const d=new Date(y,m-1-i,1);list.push(`${d.getFullYear()}-${pad(d.getMonth()+1)}`)}
  return list;
}
function overlay(){
  let ov=document.querySelector('.mr-ov');
  if(!ov){ov=document.createElement('div');ov.className='sx-ov mr-ov';document.body.appendChild(ov)}
  return ov;
}
function close(){saveNotes();document.querySelector('.mr-ov')?.remove();document.removeEventListener('keydown',onKey)}
function onKey(e){if(e.key==='Escape')close()}
function renderPreview(){
  const box=$('mrPreview');
  if(!box)return;
  if(S.loading){box.innerHTML='<div class="mr-loading">Juntando los datos del mes…</div>';return}
  let list;
  try{list=pages(model())}catch(error){console.error('[Informe mensual]',error);box.innerHTML='<div class="mr-loading">No se pudo armar el informe. Revisa la consola.</div>';return}
  box.innerHTML=list.length?list.map(p=>`<div class="mr-sc">${p}</div>`).join(''):'<div class="mr-loading">Elige al menos una sección.</div>';
  const btn=$('mrPrint');if(btn)btn.disabled=!list.length;
}
function renderModal(){
  const ov=overlay();
  const notes=state()?.settings?.monthlyReportNotes?.[S.month]||'';
  ov.innerHTML=`<div class="sx-mod mr-mod" role="dialog" aria-modal="true" aria-labelledby="mrTitle">
    <div class="mr-head"><div><h3 id="mrTitle">Informe mensual</h3><p class="sx-sub">PDF de 2 páginas con lo más importante del mes, listo para mandar al dueño o a la empresa.</p></div>
      <div class="sx-mod-acts"><button class="btn" data-mr="close">Cerrar</button><button class="btn primary" id="mrPrint" data-mr="print"><span class="sx-hide-m">Imprimir o guardar PDF</span><span class="mr-m">Guardar PDF</span></button></div></div>
    <div class="mr-grid">
      <div class="mr-cfg">
        <label class="sx-f">Mes<select id="mrMonth">${monthOptions().map(m=>`<option value="${m}"${m===S.month?' selected':''}>${esc(cap(monthName(m)))}</option>`).join('')}</select></label>
        <div class="sx-f">Secciones<div class="mr-secs">${SECTIONS.map(([k,l])=>`<label class="mr-ck"><input type="checkbox" data-mr-sec="${k}"${S.sections[k]?' checked':''}>${esc(l)}</label>`).join('')}</div></div>
        <label class="sx-f">Observaciones (salen en la página 2)<textarea id="mrNotes" maxlength="1200" placeholder="Ej.: se cambió la manguera del surtidor 3 el 18-11.">${esc(notes)}</textarea></label>
        <p class="sx-sub mr-tip">Todo sale de lo que ya está en la app. Para guardarlo como PDF, elige «Guardar como PDF» en la ventana de impresión.</p>
      </div>
      <div class="mr-prev" id="mrPreview"></div>
    </div></div>`;
  ov.onclick=e=>{
    if(e.target===ov)return close();
    const act=e.target.closest('[data-mr]')?.dataset.mr;
    if(act==='close')close();
    if(act==='print')print();
  };
  ov.onchange=e=>{
    if(e.target.id==='mrMonth'){saveNotes();S.month=e.target.value;renderModal();load();return}
    const k=e.target.dataset.mrSec;
    if(k){S.sections[k]=e.target.checked;renderPreview()}
  };
  let timer=null;
  ov.oninput=e=>{if(e.target.id==='mrNotes'){clearTimeout(timer);timer=setTimeout(renderPreview,250)}};
  renderPreview();
}
// La vista previa usa el texto escrito aunque todavía no se guarde.
const draftNotes=()=>$('mrNotes')?String($('mrNotes').value).slice(0,1200):null;
function saveNotes(){
  const text=draftNotes();
  if(text===null||!S.month)return;
  const st=state();
  if(!st)return;
  const current=st.settings?.monthlyReportNotes||{};
  if((current[S.month]||'')===text.trim())return;
  const notes={...current};
  if(text.trim())notes[S.month]=text.trim();else delete notes[S.month];
  // Solo los últimos 24 meses.
  Object.keys(notes).sort().slice(0,-24).forEach(k=>delete notes[k]);
  const next={...(st.settings||{}),monthlyReportNotes:notes};
  try{
    if(window.SettingsModule?.replaceAll)window.SettingsModule.replaceAll(next);
    else{st.settings=next;window.ShiftControlState?.save?.()}
  }catch(error){console.warn('[Informe mensual] No se guardaron las observaciones.',error)}
}
async function load(){
  if(S.cache[S.month]){renderPreview();return}
  S.loading=true;renderPreview();
  const month=S.month;
  await remote(month);
  if(month!==S.month)return;
  S.loading=false;renderPreview();
}

/* -------------------------------------------------------------- imprimir */
function print(){
  if(S.loading)return;
  saveNotes();
  let list;
  try{list=pages(model())}catch(error){console.error('[Informe mensual]',error);notify('No se pudo armar el informe.');return}
  if(!list.length)return;
  let portal=$('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=$('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=list.join('');
  const title=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title=`Informe mensual · ${cap(monthName(S.month))}`;
  const done=()=>{document.body.classList.remove('print-monthly');document.title=title;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  // Espera el logo antes de abrir la ventana de impresión.
  const img=sheet.querySelector('img');
  const go=()=>window.print();
  if(img&&!img.complete){img.onload=img.onerror=()=>go()}else go();
}

function open(month){
  if(!isAdmin()){notify('Solo el administrador puede generar el informe mensual.');return}
  if(!Calc()){notify('No se pudo cargar el informe mensual. Recarga la página.');return}
  const t=today();
  S.month=month||Calc().previousMonth(t.slice(0,7));
  // Si el mes en curso ya va en los últimos días, se ofrece ese.
  if(!month&&Number(t.slice(8))>=28)S.month=t.slice(0,7);
  renderModal();
  document.addEventListener('keydown',onKey);
  load();
}

window.MonthlyReport={open,close,state:S};
})();
