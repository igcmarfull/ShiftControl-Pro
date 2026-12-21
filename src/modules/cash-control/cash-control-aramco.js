(function(){
'use strict';

/* Centro de Control de Efectivo · Aramco: resumen de estación, cruce con iTam por día, semana y mes, y explicación del Pago iTam.
   Sección de cash-control.js en su propio archivo (se carga antes que él): recibe en X las utilidades y el estado
   comunes, y devuelve sus funciones. */
(window.CashControlParts=window.CashControlParts||{}).aramco=function(X){
const {$,C,G,MONTHS,NOT_YET,S,narrowView,areaOf,bankSplit,calcInput,card,client,companyId,dmy,empOptions,envelopesInCustody,err,esc,foot,
  kpi,layer,load,money,monthRange,nameOf,num,openReason,pages,q,rpc,runBack,storedDay,toast,val,withArea}=X;

/* Aramco del mes: resumen de estación (la importación vigente más reciente de cada día) y lo certificado por Brink's
   por día calendario de inicio del depósito, que es como cuenta Aramco. Si el servidor todavía no tiene la tabla de
   Aramco, la pestaña lo dice y el resto del control de efectivo sigue funcionando. */
async function loadAramco(m){
  const db=client(),company=companyId();
  try{
    const imps=await q(db.from('cash_imports').select('id, created_at, file_name, created_by_name, period_from, period_to').eq('company_id',company).eq('kind','aramco')
      .is('voided_at',null).lte('period_from',m.to).gte('period_to',m.from).order('created_at',{ascending:false}).limit(100));
    const rank=Object.fromEntries(imps.map((i,k)=>[i.id,k]));
    let rows=[];
    if(imps.length)rows=await pages(o=>db.from('cash_aramco_days').select('*',o).eq('company_id',company).in('import_id',imps.map(i=>i.id)).gte('day',m.from).lte('day',m.to).order('id'));
    const byDay={};
    rows.forEach(r=>{const cur=byDay[r.day];if(!cur||rank[r.import_id]<rank[cur.import_id])byDay[r.day]=r});
    const brinks=await pages(o=>db.from('cash_brinks_tx').select('started_at, amount',o).eq('company_id',company).is('voided_at',null)
      .gte('started_at',`${m.from}T00:00:00`).lte('started_at',`${m.to}T23:59:59`).order('id'));
    const bk={};brinks.forEach(t=>{const d=String(t.started_at).slice(0,10);bk[d]=(bk[d]||0)+ +t.amount});
    return {ok:true,from:m.from,to:m.to,imps,days:Object.values(byDay).sort((a,b)=>a.day<b.day?-1:1),brinks:bk,
      firstBrinks:Object.keys(bk).sort()[0]||null,lastBrinks:Object.keys(bk).sort().pop()||null};
  }catch(e){return {ok:false,message:e.code==='unavailable'?'La conciliación con Aramco todavía no está habilitada en el servidor.':e.message}}
}

/* ------------------------------------------------------------------ Aramco */
/* Pestaña Aramco (isla): lo que dice el resumen de estación de Aramco del mes y si su «efectivo depositado» calza
   con lo que certificó Brink's en los archivos importados aquí. Aramco cuenta por día calendario, no por jornada;
   por eso no se mezcla con la conciliación por trabajadora. Un día sin venta consignada aún no está cerrado por
   Aramco y no se cuenta. */
function aramcoRows(A){
  // Día sin cerrar: si el archivo traía la venta en efectivo de la estación (resumen con detalle por medio de pago),
  // su deuda es preliminar; si no (resumen simple), no hay cómo calcularla.
  return A.days.map(r=>{const open=+r.venta_consignada===0,pre=open&&+r.venta_efectivo>0,dep=+r.efectivo_depositado,bk=A.brinks[r.day]||0;
    const check=!A.lastBrinks||r.day>A.lastBrinks||r.day<A.firstBrinks?'sin_brinks':bk===dep?'calza':'no_calza';
    return {day:r.day,open,pre,venta:pre||!open?+r.venta_efectivo:0,dep,pago:+r.pago_itam,manual:+r.ingresos_manuales,deuda:pre||!open?+r.deuda_efectivo:0,bk,check,local:r.local}});
}
function aramcoView(){
  const A=S.data.aramco,m=monthRange(),mes=`${MONTHS[+m.from.slice(5,7)-1]} ${m.from.slice(0,4)}`;
  const btn=(cls='')=>`<button class="cc-btn sm ${cls}" data-cc="import" data-kind="aramco">↥ Importar resumen de estación</button>`;
  if(!A||!A.ok)return card('Aramco',A?.message?`<span class="cc-err">${esc(A.message)}</span>`:'','');
  const rows=aramcoRows(A);
  if(!rows.length)return card(`Aramco · ${mes}`,'',`<div class="cc-empty">Sin resumen de estación de Aramco para ${mes}.<br>Descárgalo de iTam («Resumen de estación», .xlsx) e impórtalo: se compara con lo que certificó Brink's.</div>`,'',btn('pri'));
  const closed=rows.filter(r=>!r.open),open=rows.filter(r=>r.open);
  const owe=closed.filter(r=>r.deuda>0),fav=closed.filter(r=>r.deuda<0);
  const sum=(l,k)=>l.reduce((a,r)=>a+r[k],0);
  const oweT=sum(owe,'deuda'),favT=-sum(fav,'deuda'),net=oweT-favT,pago=sum(rows,'pago');
  const pre=rows.filter(r=>r.pre),preT=sum(pre,'deuda');
  const cmp=rows.filter(r=>r.check!=='sin_brinks'),bad=cmp.filter(r=>r.check==='no_calza');
  const dd=iso=>dmy(iso).slice(0,5);
  const kp=`<div class="cc-kp">
    ${kpi('Deuda con Aramco',money(oweT),`${owe.length?`<span class="cc-dl warn">▲ ${owe.length} día(s) sin cubrir: ${owe.slice(0,3).map(r=>dd(r.day)).join(', ')}${owe.length>3?'…':''}</span>`:'<span class="cc-dl up">✓ Ningún día cerrado con deuda</span>'}${pre.length?`<span class="cc-dl">◷ Preliminar ${preT>=0?'+':'−'}${money(Math.abs(preT))} en ${pre.length} día(s) sin cerrar</span>`:''}`,'',oweT?'crit':'')}
    ${kpi('Depositado de más',money(favT),`<span class="cc-dl">${fav.length} día(s) · neto con Aramco ${net>0?'debes':net<0?'a favor':''} ${money(Math.abs(net))}</span>`)}
    ${kpi('Pago iTam',money(pago),'<span class="cc-dl">Lo que pagaste para cubrir lo que faltó</span>')}
    ${kpi('Brink\'s vs Aramco',cmp.length?`${cmp.length-bad.length}/${cmp.length} días`:'—',!cmp.length?'<span class="cc-dl">Importa Brink\'s para comparar</span>':bad.length?`<span class="cc-dl warn">▲ ${bad.length} día(s) no calzan</span>`:'<span class="cc-dl up">✓ Lo depositado calza al peso</span>','',bad.length?'warn':'')}
  </div>`;
  const last=A.imps[0];
  const chart=card(`Lo que dice Aramco · ${mes}`,`Resumen de estación de iTam. Aramco cuenta por día calendario (00:00 a 23:59), no por jornada.${last?` Último archivo: ${esc(last.file_name)}, importado el ${new Date(last.created_at).toLocaleString('es-CL',{dateStyle:'short',timeStyle:'short'}).replace(/\.$/,'')}.`:''}`,
    narrowView()?G().aramco(rows):G().aramcoCols(rows),'',btn());
  const ck=rows.map(r=>{const d=r.bk-r.dep;
    const st=r.check==='calza'?'<span class="cc-st good">✓ Calza</span>':r.check==='no_calza'?`<span class="cc-st warn" data-tip="${d>0?'Brink\'s':'Aramco'} tiene ${money(Math.abs(d))} más">! ${d>0?'Brink\'s':'Aramco'} +${money(Math.abs(d))}</span>`:'<span class="cc-st none">Sin Brink\'s</span>';
    return `<tr><td>${dd(r.day)}</td><td class="n">${money(r.dep)}</td><td class="n">${r.check==='sin_brinks'?'—':money(r.bk)}</td><td>${st}</td></tr>`}).join('');
  const notes=[
    pre.length?`◷ ${pre.map(r=>dd(r.day)).join(', ')}: Aramco todavía no carga la venta consignada. La deuda de ${pre.length===1?'ese día':'esos días'} es preliminar (según la venta en efectivo de la estación) y no se suma hasta que cierre${pre.length===1?'':'n'}; importa el resumen del día siguiente para actualizarla.`:'',
    open.length>pre.length?`◷ ${open.filter(r=>!r.pre).map(r=>dd(r.day)).join(', ')}: Aramco todavía no carga la venta consignada y este resumen no trae la venta del día: no se cuenta en la deuda. El resumen con detalle por medio de pago sí la trae.`:'',
    bad.length?'! Un día que no calza puede ser un depósito que Brink\'s informó después, una transacción anulada aquí o un archivo de Brink\'s que falta. Revísalo en la pestaña Depósitos Brink\'s.':'',
    cmp.length<rows.length?'«Sin Brink\'s»: no hay depósitos Brink\'s importados de ese día. Importa el historial de Brink\'s que lo cubra para compararlo.':'',
    rows.some(r=>r.manual)?`Ingresos manuales en el mes: ${money(sum(rows,'manual'))}.`:''
  ].filter(Boolean);
  const check=card('¿Calza con Brink\'s?','«Efectivo depositado» de Aramco contra lo que certificó Brink\'s ese día calendario (archivos importados aquí).',
    `<div class="cc-tw"><table class="cc-t cc-ark"><thead><tr><th>Día</th><th class="n">Aramco</th><th class="n">Brink's</th><th></th></tr></thead><tbody>${ck}</tbody></table></div>${notes.length?`<div class="cc-note">${notes.join('<br>')}</div>`:''}`);
  return `${kp}${chart}${check}${crossCard(A)}${pagoCard(A)}`;
}

// Explicaciones del Pago iTam del mes.
async function loadPago(m){
  try{return {ok:true,items:await pages(o=>client().from('cash_pago_itam_items').select('*',o).eq('company_id',companyId()).gte('aramco_day',m.from).lte('aramco_day',m.to).order('created_at').order('id'))}}
  catch(e){return {ok:false,items:[],message:e.code==='unavailable'?NOT_YET:e.message}}
}
/* ------------------------------------------------------------------ medios de pago de iTam */
// iTam trae una línea por trabajadora y medio de pago. Tarjetas: todo lo que pasa por el POS de tarjetas (Klap).
const isCardMethod=m=>/klap|visa|maestro|master|electron|d[eé]bito|cr[eé]dito|redcompra|amex|american|diners|magna|prepago|tarjeta/i.test(String(m||''));
const isAppMethod=m=>/aramco\s*app|app\s*aramco/i.test(String(m||''));
// Autoservicio (pago en el surtidor, «PES»): no es una persona ni una tarjeta del POS.
const isSelfLine=l=>!!window.CashImport?.isSelfService?.(l.worker_name,l.method);
// Suma por jornada de un área: efectivo, tarjetas y APP Aramco. Sin persona identificada cuenta como isla.
function itamByDay(area){
  const out={},days=new Set(S.data.itamImps.map(i=>i.operational_date));
  S.data.lines.forEach(l=>{
    if(areaOf(l.employee_id)!==area)return;
    const o=out[l.operational_date]||(out[l.operational_date]={cash:0,card:0,app:0,pes:0});
    o.cash+=+l.cash||0;
    if(isSelfLine(l))o.pes+=+l.sales||0;
    else if(isCardMethod(l.method))o.card+=+l.sales||0;
    else if(isAppMethod(l.method))o.app+=+l.sales||0;
  });
  return {has:d=>days.has(d),get:d=>out[d]||{cash:0,card:0,app:0,pes:0}};
}
/* Filas por día con subtotal por semana (lunes a domingo) y total del mes. Solo suma los días que tienen los dos
   lados (a y b): un día sin uno de los dos no es diferencia. rows: [{day, a, b, ok}] */
function weekTable(rows,{aLabel,bLabel,empty}){
  if(!rows.length)return `<div class="cc-empty">${empty}</div>`;
  const dd=iso=>dmy(iso).slice(0,5),monday=iso=>{const n=C().dayNum(iso);return C().isoOf(n-(new Date(n*864e5).getUTCDay()+6)%7)};
  const chip=(a,b)=>{const d=b-a;return d===0?'<span class="cc-st good">✓ Igual</span>':`<span class="cc-st ${Math.abs(d)>Math.max(1000,Math.abs(a)*0.005)?'warn':'none'}">${d>0?'+':'−'}${money(Math.abs(d))}</span>`};
  const tot=l=>{const k=l.filter(r=>r.ok);return {n:k.length,a:k.reduce((s,r)=>s+r.a,0),b:k.reduce((s,r)=>s+r.b,0)}};
  let html='',week=null,acc=[];
  const flush=()=>{if(!acc.length)return;const t=tot(acc);
    html+=`<tr class="cc-wkr"><td>Semana ${dd(week)}${t.n<acc.length?`<small>${t.n} de ${acc.length} día(s) comparados</small>`:''}</td><td class="n">${t.n?money(t.a):'—'}</td><td class="n">${t.n?money(t.b):'—'}</td><td>${t.n?chip(t.a,t.b):''}</td></tr>`;acc=[]};
  rows.forEach(r=>{const w=monday(r.day);if(week&&w!==week)flush();week=w;acc.push(r);
    html+=`<tr><td>${dd(r.day)}</td><td class="n">${r.aMissing?'—':money(r.a)}</td><td class="n">${r.bMissing?'—':money(r.b)}</td><td>${r.ok?chip(r.a,r.b):`<span class="cc-st none">${esc(r.why)}</span>`}</td></tr>`});
  flush();
  const t=tot(rows);
  html+=`<tr class="cc-mtr"><td>Mes${t.n<rows.length?`<small>${t.n} de ${rows.length} día(s) comparados</small>`:''}</td><td class="n">${money(t.a)}</td><td class="n">${money(t.b)}</td><td>${t.n?chip(t.a,t.b):''}</td></tr>`;
  return `<div class="cc-tw"><table class="cc-t cc-ark cc-wt"><thead><tr><th>Día</th><th class="n">${aLabel}</th><th class="n">${bLabel}</th><th>Diferencia</th></tr></thead><tbody>${html}</tbody></table></div>`;
}

/* ------------------------------------------------------------------ cruce Aramco ↔ iTam (isla) */
const CROSS={efectivo:['Efectivo','venta en efectivo'],tarjetas:['Tarjetas (Klap)','venta con tarjeta (Klap)'],app:['APP Aramco','venta con APP Aramco'],pes:['Autoservicio PES','venta del autoservicio (PES)']};
// Medio del autoservicio en el resumen de Aramco: Bridge lo llama «PES» (conciliación, medios de pago).
const pesKey=md=>Object.keys(md||{}).find(k=>/(^|[^a-z])pes([^a-z]|$)|autoserv/i.test(k));
function crossCard(A){
  const det=A.days.filter(r=>r.venta_efectivo_pos!=null);
  // «Autoservicio PES» aparece cuando iTam o Aramco lo traen en el mes.
  const hasPes=(S.data.lines||[]).some(l=>isSelfLine(l)&&l.operational_date>=A.from&&l.operational_date<=A.to)||det.some(r=>pesKey(r.medios));
  if(S.cross==='pes'&&!hasPes)S.cross='efectivo';
  const body=()=>{
    if(!det.length)return '<div class="cc-empty">El cruce necesita el resumen de estación con detalle por medio de pago (el que se actualiza a diario). El resumen simple no trae la venta de la estación por medio de pago.</div>';
    const it=itamByDay('isla'),k=S.cross;
    // Mientras Aramco no traiga el autoservicio aparte, solo se muestra lo de iTam por día y el total del mes.
    if(k==='pes'&&!det.some(r=>pesKey(r.medios))){
      const days=[...new Set((S.data.lines||[]).filter(l=>isSelfLine(l)&&l.operational_date>=A.from&&l.operational_date<=A.to).map(l=>l.operational_date))].sort();
      const tot=days.reduce((s,d)=>s+it.get(d).pes,0);
      return `<div class="cc-note">Aramco todavía no trae el autoservicio aparte: se muestra solo lo que informa iTam.</div>
        <div class="cc-tw"><table class="cc-t cc-ark cc-wt"><thead><tr><th>Jornada</th><th class="n">Autoservicio PES (iTam)</th></tr></thead><tbody>
        ${days.map(d=>`<tr><td>${dmy(d).slice(0,5)}</td><td class="n">${money(it.get(d).pes)}</td></tr>`).join('')}
        <tr class="cc-mtr"><td>Mes<small>${days.length} jornada(s)</small></td><td class="n">${money(tot)}</td></tr></tbody></table></div>`;
    }
    const rows=det.map(r=>{
      const md=r.medios||{},pk=pesKey(md);
      const a=k==='efectivo'?+r.venta_efectivo_pos:k==='tarjetas'?+(md.klap?.venta||0):k==='pes'?+(pk?md[pk]?.venta||0:0):+(md['app-aramco']?.venta||0);
      const has=it.has(r.day),v=it.get(r.day),b=k==='efectivo'?v.cash:k==='tarjetas'?v.card:k==='pes'?v.pes:v.app;
      const noA=k==='pes'&&!pk;
      return {day:r.day,a,b,ok:has&&!noA,aMissing:noA,bMissing:!has,why:!has?'Falta iTam':'Aramco no lo trae aparte'}});
    return weekTable(rows,{aLabel:'Aramco',bLabel:'iTam isla',empty:''});
  };
  const seg=`<div class="cc-seg sm" role="group" aria-label="Medio de pago">${Object.entries(CROSS).filter(([k])=>k!=='pes'||hasPes).map(([k,[l]])=>`<button type="button" class="${S.cross===k?'on':''}" aria-pressed="${S.cross===k}" data-cc="cross" data-k="${k}">${l}</button>`).join('')}</div>`;
  return card('Aramco contra iTam (isla)',`Lo que Aramco registró como ${CROSS[S.cross][1]} contra lo que dice el reporte iTam de la isla, por día, con la suma de cada semana y del mes. Aramco cuenta por día calendario y la estación por jornada (el turno A se registra en la fecha en que termina): una diferencia que se compensa con el día vecino no es plata perdida; mira la suma de la semana.`,
    body()+`<p class="cc-mini">iTam isla: líneas de personas que no son de tienda (sin identificar cuenta como isla). «Falta iTam»: no hay reporte iTam importado de esa jornada.${hasPes?' Autoservicio PES: el pago en el surtidor, que iTam informa a nombre de «PES Autoservicio»; no es una tarjeta del POS ni una persona. Mientras Aramco no lo traiga aparte, se muestra solo lo de iTam.':''}</p>`,'',seg);
}

/* ------------------------------------------------------------------ Pago iTam: qué lo explica */
const PAGO_KIND={banco:'Depósito de isla en el banco',faltante:'Faltante de una trabajadora',custodia:'Sobre en custodia (aún sin depositar)',aramco:'Diferencia de Aramco',otro:'Otro'};
const depOf=id=>(S.data.bank?.deposits||[]).find(d=>d.id===id);
const depLabel=d=>d?`depósito del ${dmy(d.deposited_on)}${d.reference?` · ${d.reference}`:''}`:'depósito';
/* Depósitos que pueden respaldar el Pago iTam de un día: con sobres de isla (o sin sobres) y saldo sin usar. Primero los
   que llevan sobres de esa jornada (son la plata de ese día), después los más cercanos en fecha. */
function pagoDeposits(day){
  const envDay=new Map(S.data.envelopes.map(e=>[e.id,e.operational_date])),links=S.data.bank?.links||[];
  const dn=C().dayNum,near=d=>Math.abs(dn(d.deposited_on)-dn(day));
  return bankSplit().filter(x=>x.forPago>0&&(x.isla>0||x.noEnv)).map(x=>({...x,match:links.some(l=>l.deposit_id===x.d.id&&envDay.get(l.envelope_id)===day&&areaOf(S.data.envelopes.find(e=>e.id===l.envelope_id)?.employee_id)==='isla')}))
    .sort((a,b)=>(b.match-a.match)||(near(a.d)-near(b.d))||(a.d.deposited_on<b.d.deposited_on?-1:1)).slice(0,40);
}
const pagoItems=day=>(S.data.pago?.items||[]).filter(i=>i.aramco_day===day&&!i.voided_at);
function pagoCard(A){
  if(!S.data.pago?.ok)return card('¿Qué cubrió el Pago iTam?','',`<div class="cc-empty">${esc(S.data.pago?.message||NOT_YET)}</div>`);
  const rows=A.days.filter(r=>+r.pago_itam>0);
  if(!rows.length)return card('¿Qué cubrió el Pago iTam?','','<div class="cc-empty">Sin Pago iTam en el mes.</div>');
  const dd=iso=>dmy(iso).slice(0,5);
  let tp=0,te=0;
  const tr=rows.map(r=>{const p=+r.pago_itam,e=pagoItems(r.day).reduce((s,i)=>s+ +i.amount,0),left=p-e;tp+=p;te+=Math.min(e,p);
    return `<tr><td>${dd(r.day)}</td><td class="n">${money(p)}</td><td class="n">${e?money(e):'—'}</td><td>${left>0?`<span class="cc-st warn">Sin explicar ${money(left)}</span>`:left<0?`<span class="cc-st warn">Explicado de más ${money(-left)}</span>`:'<span class="cc-st good">✓ Explicado</span>'}</td>
      <td class="r"><button class="cc-lnk" data-cc="pago" data-day="${r.day}">${e?'Ver':'Explicar'}</button></td></tr>`}).join('');
  return card('¿Qué cubrió el Pago iTam?','Cada pago se explica con su respaldo: los depósitos de isla en el banco con que se pagó, el faltante de una trabajadora según la conciliación, un sobre que seguía en custodia, una diferencia de Aramco u otra causa escrita. Lo que no tiene respaldo queda «sin explicar»: no se le carga a nadie.',
    `<div class="cc-wk"><div><small>Pago iTam del mes</small><b>${money(tp)}</b></div><div><small>Explicado</small><b>${money(te)}</b></div><div><small>Sin explicar</small><b>${money(tp-te)}</b></div></div>
    <div class="cc-tw"><table class="cc-t cc-ark"><thead><tr><th>Día</th><th class="n">Pago iTam</th><th class="n">Explicado</th><th></th><th></th></tr></thead><tbody>${tr}</tbody></table></div>`);
}
function openPago(day){
  const A=S.data.aramco,r=A?.days?.find(x=>x.day===day);if(!r)return;
  const items=pagoItems(day),p=+r.pago_itam,e=items.reduce((s,i)=>s+ +i.amount,0),left=Math.max(0,p-e);
  // sugerencias: solo para elegir; cada una se confirma a mano
  const res=withArea('isla',()=>C().reconcile(calcInput({from:day,to:day})));
  const st=C().dayState(storedDay(day),res.status),final=st==='cerrada'||st==='cuadrada';
  const falt=res.rows.filter(x=>x.difference>0).sort((a,b)=>b.difference-a.difference);
  const hasItam=S.data.itamImps.some(i=>i.operational_date===day);
  const cust=envelopesInCustody('isla').filter(x=>(x.receivedDate||x.date)<=day),custT=cust.reduce((s,x)=>s+x.remaining,0);
  const dif=+(r.diferencia_consignada||0);
  const deps=S.data.bank?.pagoOk?pagoDeposits(day):[],depFree=deps.reduce((s,x)=>s+x.forPago,0);
  const use=(kind,amt,emp='',label)=>`<button class="cc-lnk" data-cc="pi-use" data-kind="${kind}" data-amt="${Math.min(amt,left||amt)}" data-emp="${esc(emp)}">${label||'Usar'}</button>`;
  const sug=[
    deps.length?`<div class="cc-li"><span>Depósitos de isla en el banco sin Pago iTam (${deps.length})${deps.some(x=>x.match)?` · ${deps.filter(x=>x.match).length} con sobres de la jornada ${dmy(day)}`:''}</span><b>${money(depFree)}</b>${use('banco',depFree,'','Elegir')}</div>`:'',
    !hasItam?`<div class="cc-li"><span>Faltantes de la jornada ${dmy(day)}</span><em>Sin reporte iTam de esa jornada: no hay conciliación para sugerir.</em></div>`
      :falt.length?falt.map(x=>`<div class="cc-li"><span>Faltante de ${esc(nameOf(x.employeeId))} · jornada ${dmy(day)}${final?'':' (preliminar: la jornada no está cerrada)'}</span><b>${money(x.difference)}</b>${x.employeeId?use('faltante',x.difference,x.employeeId):''}</div>`).join('')
      :`<div class="cc-li"><span>Faltantes de la jornada ${dmy(day)}</span><em>La conciliación no muestra faltantes${final?'':' (jornada sin cerrar)'}.</em></div>`,
    custT?`<div class="cc-li"><span>Sobres de isla en custodia recibidos hasta ese día (${cust.length})</span><b>${money(custT)}</b>${use('custodia',custT)}</div>`:'',
    dif>0?`<div class="cc-li"><span>Diferencia consignada de Aramco ese día</span><b>${money(dif)}</b>${use('aramco',dif)}</div>`:''
  ].filter(Boolean).join('');
  layer(`<h3>Pago iTam del ${dmy(day)} · ${money(p)}</h3>
    <p>Explicado ${money(e)}${p-e>0?` · <b>sin explicar ${money(p-e)}</b>`:''}. Registrar aquí no descuenta nada a nadie ni crea ajustes: solo documenta qué cubrió el pago.</p>
    ${items.length?`<h4>Registrado</h4>${items.map(i=>`<div class="cc-li"><span>${esc(PAGO_KIND[i.kind])}${i.bank_deposit_id?` · ${esc(depLabel(depOf(i.bank_deposit_id)))}`:''}${i.employee_id?` · ${esc(nameOf(i.employee_id))}`:''}${i.operational_date?` · jornada ${dmy(i.operational_date)}`:''}${i.note?` · ${esc(i.note)}`:''}</span><b>${money(i.amount)}</b><button class="cc-lnk dim" data-cc="pi-void" data-id="${i.id}">Anular</button></div>`).join('')}`:''}
    <h4>Posibles causas</h4>${sug||'<div class="cc-mini">No hay sugerencias para ese día.</div>'}
    <p class="cc-mini">Las sugerencias salen de la conciliación y de la custodia; revisa el respaldo antes de usarlas.</p>
    <h4>Registrar una explicación</h4>
    <div class="cc-fg"><label class="cc-f">Causa<select id="ccPiKind" class="cc-in">${Object.entries(PAGO_KIND).filter(([k])=>k!=='banco'||S.data.bank?.pagoOk).map(([k,l])=>`<option value="${k}" ${k===(deps.length?'banco':'faltante')?'selected':''}>${l}</option>`).join('')}</select></label>
      <label class="cc-f" id="ccPiEmpW">Trabajadora<select id="ccEmp" class="cc-in">${empOptions('')}</select></label>
      <label class="cc-f" id="ccPiDateW">Jornada<input id="ccDate" type="date" class="cc-in" value="${day}"></label>
      <label class="cc-f" id="ccPiAmtW">Monto<input id="ccAmt" class="cc-in" inputmode="numeric" value="${left||''}"></label></div>
    <div id="ccPiDepsW">${depPicker(deps,left,day)}</div>
    <label class="cc-f">Nota (obligatoria en «Otro»)<input id="ccNotes" class="cc-in" maxlength="500"></label>
    <input type="hidden" id="ccId" value="${day}">${foot('pi-ok','Registrar')}`,'wide');
  piToggle();
}
// Lista para marcar los depósitos con que se pagó; vienen marcados los que llevan sobres de la jornada, hasta cubrir lo
// que falta explicar. Si ninguno lleva sobres de la jornada, vienen marcados los más antiguos con saldo (primero los
// depositados hasta el día del pago), también hasta cubrir lo que falta.
function depPicker(deps,left,day){
  if(!deps.length)return '<div class="cc-mini">No hay depósitos de isla en el banco con saldo para respaldar un Pago iTam. Regístralos en la pestaña Banco marcando sus sobres de isla.</div>';
  const fifo=left>0&&!deps.some(x=>x.match);
  if(fifo){const k=x=>(x.d.deposited_on<=day?'0':'1')+x.d.deposited_on;deps=deps.slice().sort((a,b)=>k(a)<k(b)?-1:k(a)>k(b)?1:0)}
  let rest=left;
  const pre=new Map();deps.forEach(x=>{if((fifo||x.match)&&rest>0){const amt=Math.min(x.forPago,rest);pre.set(x.d.id,amt);rest-=amt}});
  const n=pre.size,cov=left-rest;
  const head=fifo&&n?`<div class="cc-note">Vienen marcados ${n===1?'el depósito más antiguo':`los ${n} depósitos más antiguos`} con saldo, hasta cubrir ${money(cov)}${rest>0?` (faltan ${money(rest)}: no hay más saldo en el banco)`:''}. Cambia los montos si pagaste con otros.</div>`:'';
  return `${head}<div class="cc-pks" id="ccPiDeps">${deps.map(x=>{const on=pre.has(x.d.id),amt=on?pre.get(x.d.id):x.forPago;
    return `<label class="cc-pk" data-id="${x.d.id}" data-left="${x.forPago}"><input type="checkbox" ${on?'checked':''}>
      <span><b>Depósito del ${dmy(x.d.deposited_on)}${x.d.reference?` · ${esc(x.d.reference)}`:''}</b><small>${x.noEnv?'sin sobres':`isla ${money(x.isla)}${x.match?' · sobres de esta jornada':''}`} · disponible ${money(x.forPago)}</small></span>
      <input class="cc-in sm" inputmode="numeric" value="${amt}" aria-label="Monto del depósito del ${dmy(x.d.deposited_on)}"></label>`}).join('')}</div>
    <div id="ccPiDepSum" class="cc-note" data-left="${left}"></div>`;
}
function piDepPicked(){
  return [...document.querySelectorAll('#ccPiDeps .cc-pk')].filter(r=>r.querySelector('input[type=checkbox]').checked)
    .map(r=>({bank_deposit_id:r.dataset.id,left:+r.dataset.left,amount:Number(String(r.querySelector('input[inputmode]').value).replace(/[.$\s]/g,''))}));
}
function piDepSum(){
  const box=$('ccPiDepSum');if(!box)return;
  const p=piDepPicked(),s=p.reduce((a,x)=>a+(x.amount||0),0),left=+box.dataset.left;
  err('');box.className=`cc-note ${p.length&&s===left?'good':p.length?'warn':''}`;
  box.textContent=!p.length?'Marca los depósitos con que se hizo el pago.':`${p.length} depósito(s) por ${money(s)}.${s===left?' ✓ Cubre lo que falta explicar.':s<left?` Faltan ${money(left-s)} por explicar.`:` Pasa en ${money(s-left)} lo que falta explicar.`}`;
}
function piToggle(){
  const k=val('ccPiKind'),show=(id,on)=>{const w=$(id);if(w)w.style.display=on?'':'none'};
  show('ccPiEmpW',k==='faltante');show('ccPiDepsW',k==='banco');show('ccPiAmtW',k!=='banco');show('ccPiDateW',k!=='banco');
  if(k==='banco')piDepSum();
}
function piUse(el){
  $('ccPiKind').value=el.dataset.kind;piToggle();
  if(el.dataset.kind==='banco'){$('ccPiDeps')?.scrollIntoView({block:'nearest'});return}
  if(el.dataset.emp)$('ccEmp').value=el.dataset.emp;
  $('ccAmt').value=el.dataset.amt;$('ccAmt').focus();
}
async function savePago(){
  const day=val('ccId'),kind=val('ccPiKind'),amt=num('ccAmt');
  if(kind==='banco')return savePagoBanco(day);
  if(!(amt>0))return err('El monto debe ser mayor que cero.');
  if(kind==='faltante'&&!val('ccEmp'))return err('Elige a la trabajadora del faltante.');
  if(kind==='otro'&&val('ccNotes').length<5)return err('Escribe qué explica este monto.');
  if(S.busy)return;S.busy=true;err('');
  try{await rpc('cash_pago_itam_explain',{p_company_id:companyId(),p_item:{aramco_day:day,kind,employee_id:kind==='faltante'?val('ccEmp'):null,operational_date:val('ccDate')||null,amount:amt,note:val('ccNotes')||null}});
    toast('Explicación registrada.');await load();openPago(day)}
  catch(e){err(e.message)}
  finally{S.busy=false}
}
async function savePagoBanco(day){
  const p=piDepPicked();
  if(!p.length)return err('Marca al menos un depósito.');
  if(p.some(x=>!(x.amount>0)))return err('Cada depósito marcado necesita un monto mayor que cero.');
  const over=p.find(x=>x.amount>x.left);
  if(over)return err(`Al ${depLabel(depOf(over.bank_deposit_id))} le quedan ${money(over.left)}.`);
  if(S.busy)return;S.busy=true;err('');
  try{const r=await rpc('cash_pago_itam_explain',{p_company_id:companyId(),p_item:{aramco_day:day,kind:'banco',note:val('ccNotes')||null,deposits:p.map(x=>({bank_deposit_id:x.bank_deposit_id,amount:x.amount}))}});
    toast(`Pago iTam respaldado con ${p.length} depósito(s) por ${money(r?.amount||0)}.`);await load();openPago(day)}
  catch(e){err(e.message)}
  finally{S.busy=false}
}
function voidPago(id){
  const it=(S.data.pago?.items||[]).find(i=>i.id===id);if(!it)return;
  openReason('Anular explicación del Pago iTam',`${esc(PAGO_KIND[it.kind]||it.kind)}${it.bank_deposit_id?` · ${esc(depLabel(depOf(it.bank_deposit_id)))}`:''} · ${money(it.amount)}. La explicación deja de contar y queda registrada con el motivo.`,'pi-void-ok',id,'Anular',()=>openPago(it.aramco_day));
}
function saveVoidPago(){
  if(val('ccNotes').length<5)return err('Escribe el motivo (al menos 5 letras).');
  runBack(()=>rpc('cash_pago_itam_explain_void',{p_company_id:companyId(),p_id:val('ccId'),p_reason:val('ccNotes')}),'Explicación anulada.');
}

return {loadAramco,aramcoRows,aramcoView,loadPago,isCardMethod,isAppMethod,itamByDay,weekTable,CROSS,pesKey,crossCard,
  PAGO_KIND,depOf,depLabel,pagoDeposits,pagoItems,pagoCard,openPago,depPicker,piDepPicked,piDepSum,piToggle,piUse,savePago,
  savePagoBanco,voidPago,saveVoidPago};
};
})();
