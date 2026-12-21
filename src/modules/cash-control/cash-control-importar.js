(function(){
'use strict';

/* Centro de Control de Efectivo · importación de archivos iTam, Brink's, Aramco y Klap.
   Sección de cash-control.js en su propio archivo (se carga antes que él): recibe en X las utilidades y el estado
   comunes, y devuelve sus funciones. */
(window.CashControlParts=window.CashControlParts||{}).importar=function(X){
const {$,C,I,MAX_BYTES,S,SHEETJS_URL,SHEETJS_SRI,activeEmployees,aliases,client,companyId,depositTimes,dmy,empOptions,err,esc,
  foot,head,layer,money,nameOf,pages,people,planned,q,rpc,run,suggestions,toast,todayOp,userName,val}=X;

/* ------------------------------------------------------------------ importación */
let libPromise=null;
function loadLib(){
  if(window.XLSX)return Promise.resolve(window.XLSX);
  if(!libPromise)libPromise=new Promise((res,rej)=>{const s=document.createElement('script');s.src=SHEETJS_URL;s.integrity=SHEETJS_SRI;s.crossOrigin='anonymous';s.onload=()=>res(window.XLSX);
    s.onerror=()=>{libPromise=null;rej(new Error('No se pudo cargar el lector de Excel. Revisa tu conexión.'))};document.head.appendChild(s)});
  return libPromise;
}
async function sha256(buf){const h=await crypto.subtle.digest('SHA-256',buf);return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('')}
async function rowsOf(buf){
  try{return await I().readXlsxRows(buf)}
  catch(_){const X=await loadLib();const wb=X.read(new Uint8Array(buf),{type:'array'});return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:null})}
}
const IMPORT_TEXT={
  itam:['reporte de conciliaciones iTam','El archivo .xls «Reporte de conciliaciones» del cierre. No trae fecha: confirma la jornada antes de importar.'],
  brinks:['historial de depósitos Brink\'s','El archivo .xlsx del historial de depósitos. Las transacciones que ya estén cargadas no se repiten.'],
  klap:['liquidación Klap de la tienda','El archivo .csv de liquidación de ventas que descargas del portal de Klap. Solo se guardan fechas, montos, comisión, marca y emisor de cada transacción: no se guardan RUT, titular, cuenta, correo, número de tarjeta ni código de autorización. Las transacciones que ya estén cargadas no se repiten.'],
  aramco:['resumen de estación de Aramco','El archivo .xlsx «Resumen de estación» que descargas de iTam (simple o con detalle por medio de pago, que se actualiza a diario). Puedes importarlo cada día: para cada día se usa el archivo más reciente.']};
function openImport(kind){
  layer(`<h3>Importar ${IMPORT_TEXT[kind][0]}</h3>
    <p>${IMPORT_TEXT[kind][1]}</p>
    <label class="cc-drop"><input type="file" id="ccFile" accept="${kind==='itam'?'.xls,.xlsx':kind==='klap'?'.csv,.txt,.xlsx':'.xlsx,.xls'}"><b>Elegir archivo</b><span>Se lee en este equipo; nada se guarda hasta confirmar.</span></label>
    <div id="ccImp"></div>${foot('import-ok','Importar')}`,'wide');
  S.imp={kind};$('ccOk').disabled=true;
}
async function readImport(file){
  const imp=S.imp;if(!imp)return;
  err('');$('ccOk').disabled=true;$('ccImp').innerHTML='<div class="cc-empty">Leyendo…</div>';
  try{
    if(file.size>MAX_BYTES)throw new Error('El archivo pesa más de 8 MB.');
    const buf=await file.arrayBuffer();
    imp.file=file.name;imp.hash=await sha256(buf);
    let rows;
    if(imp.kind==='itam'){const X=await loadLib();const wb=X.read(new Uint8Array(buf),{type:'array'});rows=X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:null})}
    else if(imp.kind==='klap'&&!/\.xlsx$/i.test(file.name)){let text=new TextDecoder('utf-8').decode(buf);if(text.includes('\uFFFD'))text=new TextDecoder('windows-1252').decode(buf);rows=I().parseCsv(text)}
    else rows=await rowsOf(buf);
    const parsed=imp.kind==='itam'?I().parseItam(rows):imp.kind==='aramco'?I().parseAramco(rows):imp.kind==='klap'?I().parseKlap(rows):I().parseBrinks(rows);
    if(!parsed.ok)throw new Error(parsed.error);
    imp.parsed=parsed;imp.choices={};
    const db=client(),company=companyId();
    const dupFile=await q(db.from('cash_imports').select('created_at').eq('company_id',company).eq('kind',imp.kind).eq('file_hash',imp.hash).is('voided_at',null));
    imp.dupFile=dupFile[0]||null;
    if(imp.kind==='aramco'){renderImport();return}
    if(imp.kind==='klap'){
      const live=new Set((await q(db.from('cash_imports').select('id').eq('company_id',company).eq('kind','klap').is('voided_at',null))).map(i=>i.id));
      const codes=parsed.txs.map(t=>t.code);let have=[];
      for(let i=0;i<codes.length&&live.size;i+=100){const part=codes.slice(i,i+100);have=have.concat(await pages(o=>db.from('cash_klap_tx').select('code, import_id',o).eq('company_id',company).in('code',part).order('id')))}
      imp.existing=new Set(have.filter(h=>live.has(h.import_id)).map(h=>h.code));
      renderImport();return;
    }
    if(imp.kind==='brinks'){
      const ids=parsed.txs.map(t=>t.txId);let have=[];
      for(let i=0;i<ids.length;i+=150)have=have.concat(await q(db.from('cash_brinks_tx').select('tx_id, voided_at').eq('company_id',company).in('tx_id',ids.slice(i,i+150))));
      imp.existing=new Set(have.filter(h=>!h.voided_at).map(h=>h.tx_id));
      imp.groups=groupsOf(parsed.txs.map(t=>({name:t.userName,rut:t.userId,amount:t.amount})),'brinks');
    }else{
      // El mismo cierre ya importado (p. ej. el reporte parcial del día): se puede reemplazar por este, que lo anula y
      // carga el nuevo en la misma jornada, conservando a quién se identificó en el anterior.
      const same=parsed.closure?await q(db.from('cash_imports').select('id, operational_date, file_name, created_at').eq('company_id',company).eq('kind','itam').eq('closure',parsed.closure).is('voided_at',null)):[];
      imp.closureExists=same.length>0;imp.replace=same;imp.prevEmp={};
      if(same.length){
        const old=await q(db.from('cash_itam_lines').select('worker_name, employee_id').in('import_id',same.map(s=>s.id)));
        old.forEach(l=>{if(l.employee_id)imp.prevEmp[l.worker_name]=l.employee_id});
      }
      // Jornada propuesta: el día siguiente al último reporte importado (p. ej. el sábado si el lunes se suben los del
      // fin de semana); sin reportes previos, ayer. Siempre se confirma a mano.
      const prevImps=await q(db.from('cash_imports').select('operational_date, closure').eq('company_id',company).eq('kind','itam').is('voided_at',null)
        .gte('operational_date',C().addDays(todayOp(),-60)).order('operational_date',{ascending:false}).limit(200));
      imp.itamDays={};prevImps.forEach(i=>{const d=i.operational_date;(imp.itamDays[d]=imp.itamDays[d]||[]).push(i.closure)});
      Object.values(imp.itamDays).forEach(l=>l.sort((a,b)=>String(a).localeCompare(String(b),'es',{numeric:true})));
      imp.lastDay=prevImps[0]?.operational_date||null;
      const next=imp.lastDay?C().addDays(imp.lastDay,1):C().addDays(todayOp(),-1);
      imp.date=next<=todayOp()?next:todayOp();
      // Un cierre adicional del mismo período de iTam (364-2 después de 364-1: cierres seguidos, p. ej. por pruebas en la
      // estación) es de la misma jornada que los otros cierres de ese período: se propone esa fecha y se suma a ella.
      const per=String(parsed.closure||'').match(/^(\d+)-\d+$/);
      const sib=per&&prevImps.find(i=>String(i.closure||'').startsWith(per[1]+'-'));
      imp.samePeriod=sib?{date:sib.operational_date,period:per[1]}:null;
      if(sib)imp.date=sib.operational_date;
      if(same.length)imp.date=same[0].operational_date;
      imp.groups=groupsOf(parsed.workers.map(w=>({name:w.worker,amount:w.cash})),'itam');
      imp.groups.forEach(g=>{if(!g.m.employeeId&&imp.prevEmp[g.name])g.m={...g.m,employeeId:imp.prevEmp[g.name],how:'anterior'}});
    }
    renderImport();
  }catch(e){$('ccImp').innerHTML='';err(e.message)}
}
function groupsOf(items,source){
  const map=new Map();
  items.forEach(it=>{
    const key=I().aliasKey(source,it.name,it.rut);
    if(!map.has(key)){const m=I().matchPerson({source,name:it.name,rut:it.rut},people(),aliases());map.set(key,{key,name:it.name,rut:it.rut,count:0,total:0,m})}
    const g=map.get(key);g.count++;g.total+=it.amount||0;
  });
  return [...map.values()].sort((a,b)=>(a.m.employeeId?1:0)-(b.m.employeeId?1:0)||b.total-a.total);
}
const HOW={alias:'equivalencia confirmada',rut:'RUT',nombre:'nombre exacto',anterior:'el reporte que se reemplaza'};
function renderAramcoImport(){
  const imp=S.imp,p=imp.parsed,t=p.totals;
  const warn=[...(imp.dupFile?[`Este archivo ya se importó el ${dmy(imp.dupFile.created_at)}. No se volverá a cargar.`]:[]),...p.warnings];
  $('ccImp').innerHTML=`<div class="cc-wk"><div><small>Formato</small><b>${p.format==='detalle'?'Con detalle por medio de pago':'Simple'}</b></div><div><small>Local</small><b>${esc(p.local||'—')}</b></div><div><small>Días</small><b>${dmy(p.from)} al ${dmy(p.to)}</b></div>
      <div><small>Cerrados por Aramco</small><b>${t.closed}${t.open?` <small>(${t.open} sin cerrar)</small>`:''}</b></div><div><small>Efectivo depositado</small><b>${money(t.depositado)}</b></div>
      <div><small>Pago iTam</small><b>${money(t.pago)}</b></div><div><small>Deuda neta (días cerrados)</small><b>${money(t.deuda)}</b></div>${t.preliminar?`<div><small>Preliminar (sin cerrar)</small><b>${money(t.preliminar)}</b></div>`:''}</div>
    ${warn.length?`<div class="cc-note warn">${warn.map(esc).join('<br>')}</div>`:''}
    <p class="cc-mini">Se guardan los días tal como vienen en el archivo. No cambia ninguna jornada ni la conciliación por trabajadora.</p>`;
  $('ccOk').disabled=!!imp.dupFile;
  $('ccOk').textContent=`Importar ${p.days.length} día(s)`;
}
function renderKlapImport(){
  const imp=S.imp,p=imp.parsed,t=p.totals,news=p.txs.length-imp.existing.size;
  const warn=[...(imp.dupFile?[`Este archivo ya se importó el ${dmy(imp.dupFile.created_at)}. No se volverá a cargar.`]:[]),...p.warnings,
    ...(!imp.dupFile&&!news?['Todas las transacciones de este archivo ya están cargadas.']:[])];
  $('ccImp').innerHTML=`<div class="cc-wk"><div><small>Transacciones</small><b>${t.n}</b></div><div><small>Ventas</small><b>${dmy(p.from)}${p.to!==p.from?' al '+dmy(p.to):''}</b></div>
      <div><small>Total</small><b>${money(t.total)}</b></div><div><small>Comisión</small><b>${money(t.commission)}</b></div><div><small>Abonado por Klap</small><b>${money(t.paid)}</b></div>
      <div><small>Ya cargadas</small><b>${imp.existing.size}</b></div><div><small>Nuevas</small><b>${news}</b></div>${p.terminals.length?`<div><small>Terminal</small><b>${esc(p.terminals.join(', '))}</b></div>`:''}</div>
    ${warn.length?`<div class="cc-note warn">${warn.map(esc).join('<br>')}</div>`:''}
    <p class="cc-mini">Se compara con las ventas con tarjeta del reporte iTam de la tienda. No cambia ninguna jornada ni la conciliación por trabajadora.</p>`;
  $('ccOk').disabled=!!imp.dupFile||!news;
  $('ccOk').textContent=`Importar ${news} transacción(es)`;
}
function renderImport(){
  const imp=S.imp,p=imp.parsed;
  if(imp.kind==='aramco')return renderAramcoImport();
  if(imp.kind==='klap')return renderKlapImport();
  const pend=imp.groups.filter(g=>!g.m.employeeId);
  const choice=g=>imp.choices[g.key]||{id:'',remember:true};
  const opts=g=>{const c=choice(g).id,sug=g.m.suggestions||[];
    return `<option value="">— ${imp.kind==='brinks'?'Sin atribuir':'Sin identificar'} —</option>${imp.kind==='brinks'?`<option value="@custodia" ${c==='@custodia'?'selected':''}>Administración: transferencia de custodia</option><option value="@otro" ${c==='@otro'?'selected':''}>No es venta de isla</option>`:''}
      ${sug.length?`<optgroup label="Sugerida (confirma solo si es la misma persona)">${sug.map(id=>`<option value="${esc(id)}" ${c===id?'selected':''}>${esc(nameOf(id))}</option>`).join('')}</optgroup>`:''}
      <optgroup label="Trabajadoras">${activeEmployees().filter(e=>!sug.includes(e.id)).map(e=>`<option value="${esc(e.id)}" ${c===e.id?'selected':''}>${esc(e.name)}</option>`).join('')}</optgroup>`};
  const head=imp.kind==='brinks'
    ?`<div class="cc-wk"><div><small>Transacciones</small><b>${p.txs.length}</b></div><div><small>Certificado</small><b>${money(p.total)}</b></div><div><small>Período</small><b>${dmy(p.from)}${p.to!==p.from?' al '+dmy(p.to):''}</b></div><div><small>Ya cargadas</small><b>${imp.existing.size}</b></div><div><small>Nuevas</small><b>${p.txs.length-imp.existing.size}</b></div></div>`
    :`<div class="cc-wk"><div><small>Cierre</small><b>${esc(p.closure||'—')}</b></div><div><small>Trabajadoras</small><b>${p.workers.length}</b></div><div><small>Efectivo esperado</small><b>${money(p.cashTotal)}</b></div><div><small>Ventas totales</small><b>${money(p.salesTotal)}</b></div>${p.selfTotal?`<div><small>Autoservicio PES</small><b>${money(p.selfTotal)}</b></div>`:''}</div>
      ${p.selfTotal?'<p class="cc-mini">«PES Autoservicio» es el pago en el surtidor: no es una persona, no se identifica y no lleva efectivo. Su venta se guarda y se muestra aparte.</p>':''}
      <label class="cc-f">Jornada operativa del reporte<input type="date" id="ccImpDate" class="cc-in" value="${imp.date}"><small>iTam no trae la fecha: confírmala.${imp.lastDay?` Último reporte importado: ${dmy(imp.lastDay)}.`:''} El turno A se registra en la fecha en que termina.</small></label>`;
  const warn=[...(p.warnings||[]),...(imp.dupFile?[`Este archivo ya se importó el ${dmy(imp.dupFile.created_at)}. No se volverá a cargar.`]:[]),
    ...(imp.closureExists&&!imp.dupFile?[`El cierre ${p.closure} ya está importado (${imp.replace.map(r=>`${r.file_name||'archivo'} del ${dmy(r.created_at)}`).join(', ')}), por ejemplo el reporte parcial del día. «Reemplazar» anula ese y carga este en la misma jornada; las personas que identificaste se mantienen.`]:[]),
    ...(imp.kind==='itam'&&!imp.dupFile&&!imp.closureExists&&imp.samePeriod&&imp.samePeriod.date===imp.date?[`Es otro cierre del período ${imp.samePeriod.period} de iTam: se propone la misma jornada que sus otros cierres.`]:[]),
    ...(imp.kind==='itam'&&!imp.dupFile&&!imp.closureExists&&imp.itamDays?.[imp.date]?[`La jornada del ${dmy(imp.date)} ya tiene ${imp.itamDays[imp.date].length>1?'los cierres':'el cierre'} ${imp.itamDays[imp.date].join(', ')}: este se suma a esa jornada (por ejemplo, cuando hubo cierres seguidos el mismo día). Si es de otro día, cambia la fecha.`]:[]),
    ...(imp.kind==='itam'&&imp.date>todayOp()?['La jornada no puede ser futura.']:[])];
  $('ccImp').innerHTML=`${head}${warn.length?`<div class="cc-note warn">${warn.map(esc).join('<br>')}</div>`:''}
    <h4>Identificación ${pend.length?`· ${pend.length} por resolver`:'· todas identificadas'}</h4>
    <p class="cc-mini">Se identifica por equivalencia confirmada, RUT o nombre exacto. Un nombre parecido nunca se une solo: elige a la persona y, si quieres, recuerda la equivalencia.</p>
    <div class="cc-ids">${imp.groups.map(g=>g.m.employeeId
      ?`<div class="cc-id ok"><span>${esc(g.name)}${g.rut&&imp.kind==='brinks'?` <small>ID ${esc(g.rut)}</small>`:''}</span><b>${money(g.total)}</b><em>→ ${esc(nameOf(g.m.employeeId))} · por ${HOW[g.m.how]}</em></div>`
      :`<div class="cc-id"><span>${esc(g.name)}${g.rut&&imp.kind==='brinks'?` <small>ID ${esc(g.rut)}</small>`:''}<small>${g.count} línea(s)</small></span><b>${money(g.total)}</b>
        <select class="cc-in sm" data-cc="imp-choice" data-key="${esc(g.key)}">${opts(g)}</select>
        <label class="cc-chk sm"><input type="checkbox" data-cc="imp-remember" data-key="${esc(g.key)}" ${choice(g).remember?'checked':''}> Recordar</label></div>`).join('')}</div>`;
  $('ccOk').disabled=!!imp.dupFile||(imp.kind==='brinks'&&imp.existing.size===p.txs.length);
  $('ccOk').textContent=imp.kind==='brinks'?`Importar ${p.txs.length-imp.existing.size} transacción(es)`:imp.closureExists?`Reemplazar cierre ${p.closure}`:'Importar reporte';
}
function resolved(g){const c=S.imp.choices[g.key];return g.m.employeeId||c?.id||''}
function saveImport(){
  const imp=S.imp,p=imp.parsed,company=companyId();
  if(!imp||!p)return;
  if(imp.kind==='aramco')return run(async()=>{
    const days=p.days.map(d=>({day:d.day,local:d.local,venta_consignada:d.venta_consignada,venta_electronica:d.venta_electronica,propina_vuelto:d.propina_vuelto,
      venta_efectivo:d.venta_efectivo,efectivo_depositado:d.efectivo_depositado,ingresos_manuales:d.ingresos_manuales,pago_itam:d.pago_itam,deuda_efectivo:d.deuda_efectivo,
      ...(d.medios?{venta_total:d.venta_total,venta_efectivo_pos:d.venta_efectivo_pos,diferencia_consignada:d.diferencia_consignada,medios:d.medios}:{})}));
    const r=await rpc('cash_import_aramco',{p_company_id:company,p_meta:{file_name:imp.file,file_hash:imp.hash},p_days:days});
    if(r.duplicate)throw new Error('Este archivo ya estaba importado.');
    S.tab='aramco';S.mode='month';S.date=r.to||S.date;
  },'Resumen de Aramco importado.');
  if(imp.kind==='klap')return run(async()=>{
    const r=await rpc('cash_import_klap',{p_company_id:company,p_meta:{file_name:imp.file,file_hash:imp.hash},p_txs:p.txs});
    if(r.duplicate)throw new Error('Este archivo ya estaba importado.');
    toast(`${r.inserted} transacción(es) nuevas, ${r.skipped} ya estaban.`);
    if(S.area==='isla'){S.area='tienda';try{localStorage.setItem('cc.area','tienda')}catch(e){}}
    S.tab='banco';S.date=r.to||S.date;
  });
  run(async()=>{
    for(const g of imp.groups){const c=imp.choices[g.key];if(!g.m.employeeId&&c?.id&&c.remember)
      await rpc('cash_alias_save',{p_company_id:company,p_source:imp.kind,p_key:g.key,p_employee_id:c.id,p_active:true})}
    const byKey=Object.fromEntries(imp.groups.map(g=>[g.key,resolved(g)]));
    if(imp.kind==='itam'){
      const date=val('ccImpDate');if(!date)throw new Error('Confirma la jornada del reporte.');
      if(date>todayOp())throw new Error('La jornada no puede ser futura.');
      const lines=p.lines.map(l=>({worker:l.worker,method:l.method,sales:l.sales,cash:l.cash,employee_id:l.self?null:byKey[I().aliasKey('itam',l.worker)]||null}));
      // Reemplazo: primero se anula el reporte anterior del mismo cierre (el servidor no admite dos vigentes).
      let replaced=false;
      if(imp.closureExists){
        for(const old of imp.replace)await rpc('cash_import_void',{p_company_id:company,p_import_id:old.id,p_reason:`Reemplazado por ${imp.file}`.slice(0,200)});
        replaced=true;
      }
      const r=await rpc('cash_import_itam',{p_company_id:company,p_meta:{file_name:imp.file,file_hash:imp.hash,closure:p.closure,operational_date:date},p_lines:lines})
        .catch(e=>{if(replaced)throw new Error(`Se anuló el reporte anterior del cierre ${p.closure}, pero este no se pudo importar: ${e.message} Vuelve a importar este archivo.`);throw e});
      if(r.duplicate)throw new Error('Este archivo ya estaba importado.');
      S.mode='day';S.date=date;
    }else{
      const whoOf=t=>byKey[I().aliasKey('brinks',t.userName,t.userId)]||'';
      const inFile={};p.txs.forEach(t=>{const w=whoOf(t);if(w&&w[0]!=='@')(inFile[w]=inFile[w]||[]).push(t)});
      const txs=p.txs.map(t=>{
        const who=whoOf(t);
        const kind=who==='@custodia'?'custodia':who==='@otro'?'otro':who?'trabajadora':'sin_atribuir';
        const emp=kind==='trabajadora'?who:null;
        const others=emp?[...inFile[emp].filter(o=>o!==t).map(o=>o.startedAt),...depositTimes(emp)]:[];
        const s=C().assignShift(t.startedAt.slice(0,19),emp?planned(emp):null,{others});
        return {tx_id:t.txId,machine:t.machine,point:t.point,service:t.service,user_ref:t.userId,user_name:t.userName,amount:t.amount,dc:t.dc||0,
          started_at:t.startedAt,ended_at:t.endedAt||null,brinks_at:t.brinksAt||null,deposit_date:t.depositDate||null,operational_date:s.date,shift:s.shift,kind,employee_id:emp};
      });
      const r=await rpc('cash_import_brinks',{p_company_id:company,p_meta:{file_name:imp.file,file_hash:imp.hash},p_txs:txs});
      if(r.duplicate)throw new Error('Este archivo ya estaba importado.');
      toast(`${r.inserted} transacción(es) nuevas, ${r.skipped} ya estaban.`);
      S.linksAfterImport=txs.some(t=>t.kind==='custodia');
      if(r.from){S.date=r.from;S.mode=r.from===r.to?'day':'week'}
    }
  },imp.kind==='itam'?'Reporte iTam importado.':null);
}
async function openIdentify(importId){
  const lines=S.data.lines.filter(l=>l.import_id===importId);
  let rows=lines;
  if(!rows.length)rows=await q(client().from('cash_itam_lines').select('*').eq('import_id',importId));
  // El autoservicio (PES) no es una persona: no se identifica.
  rows=rows.filter(l=>!I().isSelfService(l.worker_name,l.method));
  const workers=[...new Map(rows.map(l=>[l.worker_name,l])).values()].sort((a,b)=>(a.employee_id?1:0)-(b.employee_id?1:0));
  const cash=w=>rows.filter(l=>l.worker_name===w).reduce((s,l)=>s+ +l.cash,0);
  // sugerencia por equivalencia guardada o nombre parecido: se muestra aparte y nunca queda elegida sola
  const sugOf=l=>{if(l.employee_id)return [];const m=I().matchPerson({source:'itam',name:l.worker_name},people(),aliases());return m.employeeId?[m.employeeId]:m.suggestions||[]};
  const opts=l=>{const sug=sugOf(l),c=l.employee_id||'';
    return `<option value="">— Sin identificar —</option>${sug.length?`<optgroup label="Sugerida (confirma solo si es la misma persona)">${sug.map(id=>`<option value="${esc(id)}">${esc(nameOf(id))}</option>`).join('')}</optgroup>`:''}
      <optgroup label="Trabajadoras">${activeEmployees().filter(e=>!sug.includes(e.id)).map(e=>`<option value="${esc(e.id)}" ${c===e.id?'selected':''}>${esc(e.name)}</option>`).join('')}</optgroup>`};
  const pend=workers.filter(l=>!l.employee_id).length;
  layer(`<h3>Identificar trabajadoras del reporte</h3><p>Elige a la persona solo si es la misma. «Recordar» guarda la equivalencia para los próximos reportes. Lo que queda sin identificar se cuenta como isla.</p>
    ${pend?`<p class="cc-mini">${pend} sin identificar. Las sugeridas van arriba de cada lista; nada se elige solo.</p>`:''}
    <div class="cc-ids">${workers.map(l=>{const sug=sugOf(l);return `<div class="cc-id"><span>${esc(l.worker_name)}${!l.employee_id&&sug.length?`<small>¿Es ${esc(sug.map(nameOf).join(' o '))}?</small>`:''}</span><b>${money(cash(l.worker_name))}</b>
      <select class="cc-in sm" data-worker="${esc(l.worker_name)}">${opts(l)}</select>
      <label class="cc-chk sm"><input type="checkbox" data-rem="${esc(l.worker_name)}" checked> Recordar</label></div>`}).join('')}</div>
    <input type="hidden" id="ccId" value="${importId}">${foot('identify-ok')}`,'wide');
}
function saveIdentify(){
  const id=val('ccId'),company=companyId();
  const rows=[...document.querySelectorAll('#ccLayer select[data-worker]')].map(s=>({worker:s.dataset.worker,emp:s.value,rem:document.querySelector(`#ccLayer input[data-rem="${CSS.escape(s.dataset.worker)}"]`)?.checked}));
  const before=Object.fromEntries((S.data.lines.filter(l=>l.import_id===id)).map(l=>[l.worker_name,l.employee_id||'']));
  run(async()=>{for(const r of rows){
    if((before[r.worker]??'')!==r.emp)await rpc('cash_itam_identify',{p_company_id:company,p_import_id:id,p_worker:r.worker,p_employee_id:r.emp||null});
    if(r.emp&&r.rem)await rpc('cash_alias_save',{p_company_id:company,p_source:'itam',p_key:I().aliasKey('itam',r.worker),p_employee_id:r.emp,p_active:true});
  }},'Identificación guardada.');
}

return {libPromise,loadLib,sha256,rowsOf,IMPORT_TEXT,openImport,readImport,groupsOf,HOW,renderAramcoImport,
  renderKlapImport,renderImport,resolved,saveImport,openIdentify,saveIdentify};
};
})();
