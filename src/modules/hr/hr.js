/* Gestión de personas (solo administración), vista «personas». Ocho pestañas:
   1. Documentos: contratos, anexos y amonestaciones guardados por persona (state.hrDocs). Se hacen con los modelos de
      Documentos («Guardar y enviar a firmar») y llegan al portal de esa persona (portal_items contract / annex /
      warning, migración 20270130120000). La firma vuelve desde portal_acks.
   2. Finiquito estimado (HRCalc.severance), con el sueldo de la ficha (employee.baseSalary) y el valor UF
      (settings.ufValue).
   3. Licencias médicas por persona y año.          4. Rotación: ingresos, salidas y motivos (employee.endDate,
   5. Costo de cada ausencia (jornadas adicionales).    exitReason, exitNote, rehire).
   6. Postulantes y referidas (state.hrApplicants; employee.referredBy). Sin bono por referir.
   7. Evaluación de 6 meses con metas (state.hrReviews), a partir de las evaluaciones mensuales aprobadas.
   8. Capacitación: nuevas sin inducción (abre la inducción de Capacitaciones) y capacitación grupal con lista de
      asistencia y certificados (state.trainingSessions; suma un registro por persona en state.trainingRecords).
   Cálculos en hr-calc.js; hojas para imprimir con ops-print.js. */
(function(){
'use strict';

const K=window.OpsKit;
const C=()=>window.HRCalc;
const P=()=>window.OpsPrint;
const TABS=[['docs','Documentos'],['finiquito','Finiquito'],['licencias','Licencias'],['rotacion','Rotación'],['ausencias','Costo de ausencias'],['postulantes','Postulantes'],['evaluacion','Evaluación 6 meses'],['capacitacion','Capacitación']];
const KIND={contract:'Contrato',annex:'Anexo',warning:'Amonestación'};
const TPL_KIND={contrato:'contract',anexo:'annex','pacto-22bis':'annex',amonestacion:'warning'};
const S={tab:'docs',year:null,period:null,semester:null,fin:null,form:null,error:'',busy:false,synced:0,portal:'unknown',showArchived:false};
const st=()=>K.appState()||{};
const esc=v=>K.esc(v);
const yearNow=()=>Number(K.today().slice(0,4));
const emps=()=>(st().employees||[]).filter(Boolean);
const empName=id=>K.empById(id)?.name||'—';
const money=v=>K.money(v);
const pct=v=>`${Math.round((Number(v)||0)*100)} %`;
const tabs=()=>`<div class="sx-seg hr-tabs" role="tablist">${TABS.map(([k,l])=>`<button type="button" role="tab" class="${S.tab===k?'on':''}" data-hr-tab="${k}">${esc(l)}</button>`).join('')}</div>`;
const yearSel=key=>`<label class="sx-f hr-mini">Año<select data-hr-year="${key}">${K.opt([0,1,2,3].map(i=>[yearNow()-i,String(yearNow()-i)]),S.year||yearNow())}</select></label>`;
async function sha256(text){
  try{const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('')}catch(_e){return ''}
}

/* ============================================================ 1. documentos */
async function sendDoc(d){
  const db=K.client(),company=K.companyId();
  if(!db||!company){K.toast('Guardado en la ficha. Sin conexión con el portal.');return false}
  const {data,error}=await db.rpc('portal_item_save',{p_company_id:company,p_item:{kind:d.kind,ref:d.id,employee_id:String(d.employeeId),title:d.title,
    body:d.summary||null,data:{text:d.text,sha256:d.sha256,doc:d.tplId||'',date:d.date},ack_required:true,active:!d.archived,author:K.who()}});
  if(error){
    const m=`${error.code||''} ${error.message||''}`;
    S.portal=/Tipo de aviso no válido/.test(m)?'old':K.missing(error)?'missing':'error';
    K.toast(S.portal==='old'?'Guardado en la ficha. Para firmar en el portal falta aplicar la migración 20270130120000.':S.portal==='missing'?'Guardado en la ficha. El portal todavía no tiene activos los avisos (migración 20270102120000).':(error.message||'No se pudo enviar al portal.'));
    return false;
  }
  S.portal='ok';d.sentAt=d.sentAt||new Date().toISOString();d.portalId=data||d.portalId;
  return true;
}
// Lo llama Documentos con «Guardar y enviar a firmar».
async function saveFromDocuments({tplId,employeeId,values,doc,send=true}){
  const kind=TPL_KIND[tplId];if(!kind||!employeeId)return null;
  const text=C().docText(doc);
  const title=kind==='annex'?`Anexo de contrato${values?.kind?` · ${values.kind}`:''}`:kind==='warning'?'Amonestación escrita':'Contrato de trabajo';
  const summary=kind==='warning'?String(values?.facts||'').slice(0,600):kind==='annex'?String(values?.detail||values?.kind||'').slice(0,600):'';
  const d={id:K.newId('hd'),kind,tplId,employeeId:String(employeeId),title,date:/^\d{4}-\d{2}-\d{2}$/.test(values?.date||'')?values.date:K.today(),
    text,sha256:await sha256(text),summary,values:{...values},createdAt:new Date().toISOString(),by:K.who()};
  K.list('hrDocs').push(d);
  if(kind==='contract'||kind==='annex')applyToEmployee(d);
  K.save();
  let sent=false;
  if(send){sent=await sendDoc(d);K.save()}
  if(sent){
    K.toast(`Guardado y enviado al portal de ${empName(employeeId)} para ${kind==='warning'?'que acuse recibo':'que lo firme'}`);
  }else if(!send)K.toast('Guardado en la ficha');
  return d;
}
// Del contrato o anexo pasa a la ficha lo que sirve después (plazo y sueldo).
function applyToEmployee(d){
  const e=K.empById(d.employeeId),v=d.values||{};if(!e)return;
  if(d.kind==='contract'){
    if(v.term)e.contractType=v.term==='Indefinido'?'Indefinido':'Plazo fijo';
    if(v.term==='Plazo fijo'&&/^\d{4}-\d{2}-\d{2}$/.test(v.endDate||''))e.contractEnd=v.endDate;
    if(v.term==='Indefinido')delete e.contractEnd;
  }
  if(d.kind==='annex'&&/Renovación/.test(v.kind||'')&&/^\d{4}-\d{2}-\d{2}$/.test(v.endDate||''))e.contractEnd=v.endDate;
}
async function syncSignatures(force){
  if(!force&&Date.now()-S.synced<20000)return;S.synced=Date.now();
  let changed=0;
  for(const kind of Object.keys(KIND)){
    const map=await K.portal.items(kind);if(!map)continue;
    K.list('hrDocs').filter(d=>d.kind===kind).forEach(d=>{const it=map.get(String(d.id));if(!it)return;
      if(!d.sentAt){d.sentAt=new Date().toISOString();changed++}
      const a=(it.acks||[]).find(x=>String(x.employee_id)===String(d.employeeId));if(a&&!d.signedAt){d.signedAt=a.acked_at;changed++}});
  }
  if(changed)K.save();
  if(S.tab==='docs')render();
}
function docStatus(d){
  if(d.signedAt)return K.chip(`${d.kind==='warning'?'Recibió':'Firmó'} ${K.dmy(d.signedAt)} ${K.hm(d.signedAt)}`,'ok');
  if(d.sentAt)return K.chip('En su portal, sin firmar','warn');
  return K.chip('Solo en la ficha','');
}
function docsHtml(){
  const all=K.list('hrDocs').slice().sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
  const list=all.filter(d=>S.showArchived||!d.archived);
  const pending=all.filter(d=>d.sentAt&&!d.signedAt&&!d.archived);
  const since=K.addDays(K.today(),-365);
  const warnBy={};all.filter(d=>d.kind==='warning'&&d.date>=since&&!d.archived).forEach(d=>{warnBy[d.employeeId]=(warnBy[d.employeeId]||0)+1});
  const repeat=Object.entries(warnBy).filter(([,n])=>n>=2);
  const rows=list.map(d=>`<tr${d.archived?' class="hr-arch"':''}><td>${K.chip(KIND[d.kind],d.kind==='warning'?'bad':'info')}</td><td><b>${esc(empName(d.employeeId))}</b><small>${esc(d.title)}</small></td><td>${esc(K.dmy(d.date))}</td><td>${docStatus(d)}</td>
    <td class="hr-acts"><button type="button" class="btn small" data-hr-doc-view="${esc(d.id)}">Ver</button>${!d.signedAt&&!d.archived?`<button type="button" class="btn small" data-hr-doc-send="${esc(d.id)}">${d.sentAt?'Reenviar':'Enviar al portal'}</button>`:''}<button type="button" class="op-link" data-hr-doc-arch="${esc(d.id)}">${d.archived?'Mostrar':'Archivar'}</button></td></tr>`).join('');
  return `<div class="hr-kpis">${K.kpi('Documentos',K.num(all.filter(d=>!d.archived).length),'contratos, anexos y amonestaciones')}${K.kpi('Sin firmar',K.num(pending.length),'están en su portal',pending.length?'warn':'')}${K.kpi('Amonestaciones',K.num(all.filter(d=>d.kind==='warning'&&d.date>=since&&!d.archived).length),'últimos 12 meses')}</div>
    <div class="sx-card"><div class="sx-ph"><div><h3>Nuevo documento</h3><p class="sx-sub">Se completa con los datos de la ficha. Al final tocas «Guardar y enviar a firmar» y le llega a su portal.</p></div></div>
      <div class="hr-new"><button type="button" class="btn primary" data-hr-tpl="contrato">${K.svg(K.ICON.doc)}Contrato</button><button type="button" class="btn" data-hr-tpl="anexo">${K.svg(K.ICON.plus)}Anexo de contrato</button><button type="button" class="btn" data-hr-tpl="pacto-22bis">${K.svg(K.ICON.clock)}Pacto de jornada</button><button type="button" class="btn" data-hr-tpl="amonestacion">${K.svg(K.ICON.alert)}Amonestación</button></div>
      <p class="op-note">La firma en el portal queda con su nombre, la hora del servidor y la huella del texto. Si ya está firmado, el texto no se puede cambiar: se hace un anexo. La amonestación tiene que estar prevista en el Reglamento Interno; firmar es acusar recibo, no aceptar los hechos.</p>
      ${S.portal==='old'?'<p class="op-note op-warn">Para que lleguen al portal falta aplicar la migración 20270130120000_rrhh_firma.sql. Mientras tanto quedan guardados en la ficha.</p>':''}</div>
    ${repeat.length?`<div class="sx-card hr-alert"><b>Con 2 o más amonestaciones en 12 meses:</b> ${repeat.map(([id,n])=>`${esc(empName(id))} (${n})`).join(', ')}</div>`:''}
    <div class="sx-card"><div class="sx-ph"><div><h3>Guardados</h3></div>${all.some(d=>d.archived)?`<button type="button" class="op-link" data-hr-arch-all>${S.showArchived?'Ocultar archivados':'Ver archivados'}</button>`:''}</div>
      ${rows?`<div class="sx-tw"><table class="sx-table hr-table"><thead><tr><th>Tipo</th><th>Persona</th><th>Fecha</th><th>Estado</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="sx-empty">Todavía no hay documentos guardados.</div>'}</div>`;
}
function openTemplate(id){
  K.go('documents');
  setTimeout(()=>{try{window.DocumentsUI?.openTemplate?.(id)}catch(e){console.error(e)}},60);
}
function viewDoc(id){
  const d=K.list('hrDocs').find(x=>x.id===id);if(!d)return;
  K.modal(`<h3>${esc(d.title)}</h3>
    <p class="sx-sub">${esc(empName(d.employeeId))} · ${esc(K.dmy(d.date))} · ${d.signedAt?`${d.kind==='warning'?'recibió':'firmó'} el ${esc(K.dmy(d.signedAt))} a las ${esc(K.hm(d.signedAt))}`:'sin firmar'}</p>
    <pre class="hr-text">${esc(d.text)}</pre>${d.sha256?`<p class="op-note">Huella del texto (SHA-256): <code>${esc(d.sha256.slice(0,16))}…</code></p>`:''}
    <div class="sx-mod-acts"><button type="button" class="btn" data-hr-doc-print="${esc(d.id)}">Imprimir</button><button type="button" class="btn primary" data-op-close>Cerrar</button></div>`,{label:d.title,wide:true});
}
function printDoc(id){
  const d=K.list('hrDocs').find(x=>x.id===id);if(!d)return;
  P().pages(`${d.title} · ${empName(d.employeeId)}`,[`${P().head(d.title,`${empName(d.employeeId)} · ${K.dmy(d.date)}`)}<div class="opp-pre">${esc(d.text)}</div>
    ${d.signedAt?`<p class="opp-note">${d.kind==='warning'?'Acusó recibo':'Firmado'} en el portal de la trabajadora el ${esc(K.dmy(d.signedAt))} a las ${esc(K.hm(d.signedAt))}. Huella SHA-256: ${esc(d.sha256||'')}</p>`:''}`]);
}

/* ============================================================ 2. finiquito */
function salaryOf(e){return Number(e?.baseSalary)||Number(st().advanceRules?.salaries?.[e?.id])||0}
function variableAvg(empId,end){
  const m=String(end).slice(0,7),months=[C().monthAdd(m,-1),C().monthAdd(m,-2),C().monthAdd(m,-3)];
  const total=(st().additional||[]).filter(a=>String(a.employeeId)===String(empId)&&months.includes(String(a.date||'').slice(0,7))).reduce((t,a)=>t+(Number(a.amount)||0),0);
  return Math.round(total/3);
}
function vacationDays(e,end){
  const V=window.VacationsCalc;if(!V||!e)return 0;
  const r=V.summary(e,{absences:st().absences||[],holidays:st().holidays||[],today:end});
  return r.balance==null?0:Math.max(0,r.balance);
}
function finInit(empId){
  const e=K.empById(empId),end=K.today();
  S.fin={employeeId:empId||'',end,cause:'161',notice:false,salary:e?String(salaryOf(e)||''):'',variable:e?String(variableAvg(empId,end)):'',vac:e?String(Math.round(vacationDays(e,end)*100)/100).replace('.',','):'',uf:String(st().settings?.ufValue||'')};
}
function finModel(){
  const f=S.fin,e=K.empById(f.employeeId);if(!e)return null;
  return C().severance({start:e.start,end:f.end,cause:f.cause,salary:K.parseNum(f.salary)||0,variableAvg:K.parseNum(f.variable)||0,noticeGiven:f.notice,
    vacationBusinessDays:K.parseNum(f.vac)||0,holidays:st().holidays||[],uf:K.parseNum(f.uf)||0});
}
function finHtml(){
  if(!S.fin)finInit('');
  const f=S.fin,e=K.empById(f.employeeId),r=e?finModel():null;
  const inp=(k,l,extra='')=>`<label class="sx-f">${l}<input data-hr-fin="${k}" value="${esc(f[k])}" ${extra}></label>`;
  return `<div class="hr-two"><div class="sx-card"><h3>Datos</h3>
      <label class="sx-f">Trabajador(a)<select data-hr-fin="employeeId">${K.empOptions(f.employeeId)}</select></label>
      <div class="hr-row">${inp('end','Fecha de término','type="date"')}<label class="sx-f">Causal<select data-hr-fin="cause">${K.opt(C().CAUSES,f.cause)}</select></label></div>
      <div class="hr-row">${inp('salary','Remuneración mensual fija ($)','inputmode="numeric" placeholder="Sueldo base + fijos imponibles"')}${inp('variable','Promedio variable 3 meses ($)','inputmode="numeric"')}</div>
      <div class="hr-row">${inp('vac','Feriado pendiente (días hábiles)','inputmode="decimal"')}${inp('uf','Valor UF ($)','inputmode="numeric" placeholder="Ej.: 39.500"')}</div>
      ${f.cause==='161'?`<label class="op-chk"><input type="checkbox" data-hr-fin="notice"${f.notice?' checked':''}>Se le avisó con 30 días de anticipación</label>`:''}
      <p class="op-note">${e?`Ingresó el ${esc(K.dmy(e.start)||'—')}. `:''}El variable sale de sus jornadas adicionales de los 3 meses anteriores. El feriado, del saldo de Vacaciones al día de término (pendiente y proporcional). Puedes cambiar cualquier número.</p></div>
    <div class="sx-card hr-fin"><div class="sx-ph"><div><h3>Finiquito estimado</h3>${r?`<p class="sx-sub">${esc(empName(f.employeeId))} · ${r.service.years} año${r.service.years===1?'':'s'} y ${r.service.months} mes${r.service.months===1?'':'es'} de servicio</p>`:''}</div>${r?`<button type="button" class="btn" data-hr-fin-print>Imprimir</button>`:''}</div>
      ${r?`<table class="sx-table"><tbody>${r.lines.map(l=>`<tr><td>${esc(l.label)}</td><td class="n">${money(l.amount)}</td></tr>`).join('')}<tr class="tot"><td>Total estimado</td><td class="n">${money(r.total)}</td></tr></tbody></table>
        ${r.warnings.map(w=>`<p class="op-note op-warn">${esc(w)}</p>`).join('')}
        <p class="op-note">Es una estimación para decidir. No incluye descuentos legales ni préstamos pendientes; el monto final lo confirma tu contador. Para el documento: <button type="button" class="op-link" data-hr-tpl="finiquito">abrir el modelo de finiquito</button>.</p>`
      :'<div class="sx-empty">Elige a la persona.</div>'}</div></div>`;
}
function printFin(){
  const r=finModel(),f=S.fin;if(!r)return;
  const cause=C().CAUSES.find(c=>c[0]===f.cause)?.[1]||'';
  P().pages(`Finiquito estimado · ${empName(f.employeeId)}`,[`${P().head('Finiquito estimado',`${empName(f.employeeId)} · término ${K.dmy(f.end)} · ${cause}`)}
    <table><tbody>${r.lines.map(l=>`<tr><td>${esc(l.label)}</td><td class="n">${money(l.amount)}</td></tr>`).join('')}<tr class="tot"><td>Total estimado</td><td class="n">${money(r.total)}</td></tr></tbody></table>
    ${r.warnings.map(w=>`<p class="opp-note">${esc(w)}</p>`).join('')}<p class="opp-note">Estimación con remuneración mensual de ${money(r.monthly)}${r.capped?` (tope 90 UF: ${money(r.base)})`:''}. No incluye descuentos legales. Lo confirma el contador.</p>`]);
}

/* ============================================================ 3. licencias */
function licHtml(){
  const y=S.year||yearNow(),r=C().licenses(st(),y);
  const rows=r.rows.map(x=>`<tr><td><b>${esc(empName(x.employeeId))}</b>${x.repeated?`<small class="hr-flag">${x.short} licencias de 3 días o menos</small>`:''}</td><td class="n">${x.count}</td><td class="n">${x.days}</td><td class="n">${x.longest}</td>
    <td><small>${x.list.map(l=>`${K.dmy(l.from)}${l.days>1?` → ${K.dmy(l.to)}`:''} (${l.days})`).join(' · ')}</small></td></tr>`).join('');
  return `<div class="hr-bar">${yearSel('lic')}</div>
    <div class="hr-kpis">${K.kpi('Días de licencia',K.num(r.days),`en ${y}`)}${K.kpi('Licencias',K.num(r.count),`${r.rows.length} persona${r.rows.length===1?'':'s'}`)}${K.kpi('Licencias cortas repetidas',K.num(r.rows.filter(x=>x.repeated).length),'3 o más de hasta 3 días',r.rows.some(x=>x.repeated)?'warn':'')}</div>
    <div class="sx-card">${rows?`<div class="sx-tw"><table class="sx-table"><thead><tr><th>Persona</th><th class="n">Licencias</th><th class="n">Días en ${y}</th><th class="n">Más larga</th><th>Fechas</th></tr></thead><tbody>${rows}</tbody></table></div>`:`<div class="sx-empty">No hay licencias registradas en ${y}.</div>`}
      <p class="op-note">Sale de Ausencias (tipo Licencia). Los días cuentan corridos, solo los que caen en el año.</p></div>`;
}

/* ============================================================ 4. rotación */
const reasonLabel=k=>C().EXIT_REASONS.find(r=>r[0]===k)?.[1]||'Otra';
function rotHtml(){
  const y=S.year||yearNow(),r=C().turnover(st(),y);
  const list=(l,date)=>l.length?l.map(e=>`<li><b>${esc(e.name)}</b> <small>${esc(K.dmy(date(e)))}${e.exitReason?` · ${esc(reasonLabel(e.exitReason))}`:''}${e.exitNote?` · ${esc(e.exitNote)}`:''}${e.rehire==='no'?' · no recontratar':''}</small></li>`).join(''):'<li class="sx-empty">Nadie.</li>';
  const reasons=Object.entries(r.reasons).sort((a,b)=>b[1]-a[1]).map(([k,n])=>`<li>${esc(reasonLabel(k))} <b>${n}</b></li>`).join('');
  return `<div class="hr-bar">${yearSel('rot')}<button type="button" class="btn" data-hr-exit>${K.svg(K.ICON.user)}Registrar una salida</button></div>
    <div class="hr-kpis">${K.kpi('Dotación',`${r.start} → ${r.end}`,`1 de enero → 31 de diciembre`)}${K.kpi('Ingresos',K.num(r.hires.length),`en ${y}`)}${K.kpi('Salidas',K.num(r.exits.length),r.avgTenureMonths!=null?`duraron ${K.num(r.avgTenureMonths,1)} meses en promedio`:'—',r.exits.length?'warn':'')}${K.kpi('Rotación',pct(r.rate),'salidas ÷ dotación promedio')}</div>
    ${r.early.length?`<div class="sx-card hr-alert"><b>Se fueron antes de 3 meses:</b> ${r.early.map(e=>esc(e.name)).join(', ')}. Revisa la inducción y la selección.</div>`:''}
    <div class="hr-two"><div class="sx-card"><h3>Ingresos</h3><ul class="hr-list">${list(r.hires,e=>e.start)}</ul></div>
      <div class="sx-card"><h3>Salidas</h3><ul class="hr-list">${list(r.exits,e=>e.endDate)}</ul>${reasons?`<h4 class="hr-h4">Motivos</h4><ul class="hr-reasons">${reasons}</ul>`:''}</div></div>
    ${r.noDate.length?`<div class="sx-card"><h3>Inactivas sin fecha de salida</h3><p class="sx-sub">Completa la fecha y el motivo para que cuenten en la rotación.</p><ul class="hr-list">${r.noDate.map(e=>`<li><b>${esc(e.name)}</b> <button type="button" class="op-link" data-hr-exit="${esc(e.id)}">Completar salida</button></li>`).join('')}</ul></div>`:''}`;
}
function exitModal(empId){
  const e=empId?K.empById(empId):null;
  S.form={kind:'exit',employeeId:empId||'',date:e?.endDate||K.today(),reason:e?.exitReason||'renuncia',note:e?.exitNote||'',rehire:e?.rehire||'si'};S.error='';showForm();
}
function exitFormHtml(){
  const f=S.form;
  const all=emps().slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
  return `<h3>Registrar salida</h3>
    <label class="sx-f">Persona<select data-hf="employeeId"><option value="">Elige…</option>${all.map(e=>`<option value="${esc(e.id)}"${String(e.id)===String(f.employeeId)?' selected':''}>${esc(e.name)}${e.active===false?' (inactiva)':''}</option>`).join('')}</select></label>
    <div class="hr-row"><label class="sx-f">Último día<input type="date" data-hf="date" value="${esc(f.date)}"></label><label class="sx-f">Motivo<select data-hf="reason">${K.opt(C().EXIT_REASONS,f.reason)}</select></label></div>
    <label class="sx-f">Nota (opcional)<input data-hf="note" maxlength="200" value="${esc(f.note)}" placeholder="Ej.: se cambió de ciudad"></label>
    <label class="sx-f">¿La volverías a contratar?<select data-hf="rehire">${K.opt([['si','Sí'],['no','No']],f.rehire)}</select></label>
    <p class="op-note">Queda inactiva desde ese día: sale de la planificación nueva y del portal. Sus registros quedan.</p>
    ${S.error?`<p class="op-note op-warn">${esc(S.error)}</p>`:''}
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-hr-save-exit>Guardar salida</button></div>`;
}
function saveExit(){
  const f=S.form,e=K.empById(f.employeeId);
  if(!e||!/^\d{4}-\d{2}-\d{2}$/.test(f.date)){S.error='Elige a la persona y la fecha.';return showForm()}
  Object.assign(e,{active:false,endDate:f.date,exitReason:f.reason,exitNote:String(f.note||'').trim(),rehire:f.rehire});
  window.log?.(`Salida registrada: ${e.name} (${reasonLabel(f.reason)}, ${f.date})`);
  K.save();K.closeModal();window.renderAll?.();render();K.toast(`Salida de ${e.name} registrada`);
}

/* ============================================================ 5. costo de ausencias */
function ausHtml(){
  const y=S.year||yearNow(),r=C().absenceCosts(st(),`${y}-01-01`,`${y}-12-31`);
  const rows=r.rows.slice(0,60).map(x=>`<tr><td><b>${esc(empName(x.employeeId))}</b><small>${esc(x.type)}</small></td><td>${esc(K.dmy(x.from))}${x.days>1?` → ${esc(K.dmy(x.to))}`:''}</td><td class="n">${x.days}</td><td class="n">${x.shifts}</td><td class="n">${x.covered}${x.uncovered?` <small class="hr-flag">${x.uncovered} sin cubrir</small>`:''}</td><td class="n">${money(x.cost)}</td></tr>`).join('');
  return `<div class="hr-bar">${yearSel('aus')}</div>
    <div class="hr-kpis">${K.kpi('Costo de cubrir ausencias',money(r.total),`en ${y}`)}${r.byType.slice(0,3).map(t=>K.kpi(t.type,money(t.cost),`${t.count} · ${t.days} días`)).join('')}${K.kpi('Turnos sin cubrir',K.num(r.uncovered),'nadie hizo el reemplazo',r.uncovered?'warn':'')}</div>
    <div class="sx-card">${rows?`<div class="sx-tw"><table class="sx-table"><thead><tr><th>Persona</th><th>Fechas</th><th class="n">Días</th><th class="n">Turnos</th><th class="n">Cubiertos</th><th class="n">Costo</th></tr></thead><tbody>${rows}</tbody></table></div>`:`<div class="sx-empty">No hay ausencias en ${y}.</div>`}
      <p class="op-note">Costo = jornadas adicionales pagadas por reemplazar esos turnos (Reemplazos y Turnos disponibles). No incluye el subsidio de la licencia, que paga la isapre o Fonasa.</p></div>`;
}

/* ============================================================ 6. postulantes y referidas */
const stageLabel=k=>C().STAGES.find(s=>s[0]===k)?.[1]||'Nueva';
function postHtml(){
  const list=K.list('hrApplicants').filter(a=>!a.archived);
  const p=C().pipeline(list);
  const col=k=>`<div class="hr-col"><h4>${esc(stageLabel(k))} <span>${p[k].length}</span></h4>${p[k].map(a=>`<div class="hr-app">
      <b>${esc(a.name)}</b><small>${esc([a.area==='TIENDA'?'Tienda':'Isla',a.role,a.source==='referida'&&a.referredBy?`referida por ${empName(a.referredBy)}`:C().SOURCES.find(s=>s[0]===a.source)?.[1]].filter(Boolean).join(' · '))}</small>
      ${a.interview?`<small>Entrevista: ${esc(K.wdm(a.interview))}</small>`:''}${a.note?`<small class="hr-note">${esc(a.note)}</small>`:''}
      <div class="hr-app-a"><button type="button" class="btn small" data-hr-app="${esc(a.id)}">Abrir</button>${a.cv?`<button type="button" class="btn small" data-hr-cv="${esc(a.id)}">CV</button>`:''}${k!=='contratada'&&k!=='descartada'?`<button type="button" class="btn small primary" data-hr-hire="${esc(a.id)}">Contratar</button>`:''}</div></div>`).join('')||'<p class="hr-empty">—</p>'}</div>`;
  const refs=C().referrals(st(),K.today());
  return `<div class="hr-bar"><button type="button" class="btn primary" data-hr-app-new>${K.svg(K.ICON.plus)}Nueva postulante</button></div>
    <div class="hr-board">${C().STAGES.map(([k])=>col(k)).join('')}</div>
    <div class="sx-card"><h3>Referidas</h3><p class="sx-sub">Quién recomendó a quién. Sin bono: es para saber de dónde llega la gente que se queda.</p>
      ${refs.length?`<ul class="hr-list">${refs.map(r=>r.employee?`<li><b>${esc(r.employee.name)}</b> <small>recomendada por ${esc(r.byName||'—')} · ${r.left?'ya no está':r.passed?`lleva ${r.months} meses`:`lleva ${r.months??0} mes${r.months===1?'':'es'}`}</small> ${r.passed&&!r.left?K.chip('Pasó los 3 meses','ok'):''}</li>`:`<li><b>${esc(r.applicant.name)}</b> <small>recomendada por ${esc(r.byName||'—')} · postulante (${esc(stageLabel(r.stage))})</small></li>`).join('')}</ul>`:'<div class="sx-empty">Todavía no hay referidas.</div>'}</div>`;
}
function appModal(id){
  const a=id?K.list('hrApplicants').find(x=>x.id===id):null;
  S.form={kind:'app',id:a?.id||'',name:a?.name||'',phone:a?.phone||'',email:a?.email||'',area:a?.area||'ISLA',role:a?.role||'',source:a?.source||'aviso',referredBy:a?.referredBy||'',stage:a?.stage||'nueva',interview:a?.interview||'',note:a?.note||'',cv:a?.cv||null,file:null};
  S.error='';showForm();
}
function appFormHtml(){
  const f=S.form;
  return `<h3>${f.id?'Postulante':'Nueva postulante'}</h3>
    <label class="sx-f">Nombre<input data-hf="name" maxlength="120" value="${esc(f.name)}"></label>
    <div class="hr-row"><label class="sx-f">Teléfono<input data-hf="phone" maxlength="40" value="${esc(f.phone)}" inputmode="tel"></label><label class="sx-f">Correo<input data-hf="email" maxlength="120" value="${esc(f.email)}" inputmode="email"></label></div>
    <div class="hr-row"><label class="sx-f">Área<select data-hf="area">${K.opt([['ISLA','Isla'],['TIENDA','Tienda']],f.area)}</select></label><label class="sx-f">Cargo<input data-hf="role" maxlength="80" value="${esc(f.role)}" placeholder="Ej.: Atendedora"></label></div>
    <div class="hr-row"><label class="sx-f">¿Cómo llegó?<select data-hf="source">${K.opt(C().SOURCES,f.source)}</select></label>${f.source==='referida'?`<label class="sx-f">Recomendada por<select data-hf="referredBy">${K.empOptions(f.referredBy)}</select></label>`:'<span></span>'}</div>
    <div class="hr-row"><label class="sx-f">Etapa<select data-hf="stage">${K.opt(C().STAGES,f.stage)}</select></label><label class="sx-f">Entrevista<input type="date" data-hf="interview" value="${esc(f.interview)}"></label></div>
    <label class="sx-f">Notas<textarea data-hf="note" rows="2" maxlength="600">${esc(f.note)}</textarea></label>
    <label class="sx-f">CV (PDF o foto)<input type="file" data-hf-file accept=".pdf,image/*"></label>${f.cv?`<p class="op-note">CV guardado: ${esc(f.cv.name||'archivo')}</p>`:''}
    <p class="op-note">Guarda solo lo necesario para decidir. Si la descartas, puedes archivarla.</p>
    ${S.error?`<p class="op-note op-warn">${esc(S.error)}</p>`:''}
    <div class="sx-mod-acts">${f.id?'<button type="button" class="op-link" data-hr-app-arch>Archivar</button>':''}<button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-hr-save-app${S.busy?' disabled':''}>${S.busy?'Guardando…':'Guardar'}</button></div>`;
}
async function saveApp(){
  const f=S.form;
  if(!String(f.name).trim()){S.error='Falta el nombre.';return showForm()}
  S.busy=true;showForm();
  try{
    let cv=f.cv;
    if(f.file)cv=await K.upload(f.file,'POSTULANTES');
    const list=K.list('hrApplicants');
    let a=f.id?list.find(x=>x.id===f.id):null;
    const data={name:String(f.name).trim(),phone:String(f.phone).trim(),email:String(f.email).trim(),area:f.area,role:String(f.role).trim(),source:f.source,
      referredBy:f.source==='referida'?f.referredBy:'',stage:f.stage,interview:f.interview,note:String(f.note).trim(),cv:cv||null};
    if(a)Object.assign(a,data,{updatedAt:new Date().toISOString()});
    else{a={id:K.newId('pa'),...data,createdAt:new Date().toISOString(),by:K.who()};list.push(a)}
    K.save();S.busy=false;K.closeModal();render();K.toast('Postulante guardada');
  }catch(error){S.busy=false;S.error=error.message||'No se pudo guardar.';showForm()}
}
function hire(id){
  const a=K.list('hrApplicants').find(x=>x.id===id);if(!a)return;
  if(!confirm(`¿Contratar a ${a.name}? Se crea su ficha en Trabajadores con ingreso hoy.`))return;
  const e={id:K.newId('e'),name:a.name,phone:a.phone||'',email:a.email||'',area:a.area==='TIENDA'?'Tienda':'Isla',role:a.role||'',start:K.today(),active:true,shift:'B'};
  if(a.source==='referida'&&a.referredBy)e.referredBy=a.referredBy;
  (st().employees=st().employees||[]).push(e);
  Object.assign(a,{stage:'contratada',employeeId:e.id,hiredAt:K.today()});
  window.log?.(`Postulante contratada: ${a.name}`);
  K.save();window.renderAll?.();render();
  K.toast(`${a.name} ya está en Trabajadores. Completa su RUT y datos en la ficha.`);
  if(confirm('¿Empezar su inducción ahora?'))window.TrainingUI?.newInduction?.(e.id);
}

/* ============================================================ 7. evaluación de 6 meses */
function semesters(){const t=K.today(),cur=C().semesterOf(t);const [y,s]=cur.split('-S').map(Number);const out=[cur];let yy=y,ss=s;for(let i=0;i<3;i++){if(ss===1){yy--;ss=2}else ss=1;out.push(`${yy}-S${ss}`)}return out}
const semLabel=s=>{const [y,n]=s.split('-S');return `${n==='1'?'Enero a junio':'Julio a diciembre'} ${y}`};
const reviewOf=(empId,sem)=>K.list('hrReviews').find(r=>String(r.employeeId)===String(empId)&&r.semester===sem);
function bars(win){return `<div class="hr-bars" role="img" aria-label="Verdes por mes">${win.months.map(m=>`<span class="${m.has?'':'none'}" title="${esc(K.monthLabel(m.period))}${m.has?`: ${pct(m.pct)} en verde`:': sin evaluación'}"><i style="height:${m.has?Math.max(6,Math.round(m.pct*100)):4}%"></i><small>${esc(K.MONTHS[Number(m.period.slice(5))-1].slice(0,3))}</small></span>`).join('')}</div>`}
function evalHtml(){
  const sem=S.semester||semesters()[0];
  const rows=K.employees().slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es')).map(e=>{
    const w=C().reviewWindow(st(),e.id,sem),rv=reviewOf(e.id,sem);
    return `<div class="hr-ev"><div><b>${esc(e.name)}</b><small>${w.count} de 6 meses evaluados${w.avg!=null?` · ${pct(w.avg)} en verde`:''}${w.trend!=null?` · ${w.trend>0.05?'mejorando':w.trend<-0.05?'bajando':'parejo'}`:''}</small></div>${bars(w)}
      <div class="hr-ev-a">${rv?K.chip(`Hecha ${K.dmy(rv.date)}`,'ok'):''}<button type="button" class="btn small${rv?'':' primary'}" data-hr-rev="${esc(e.id)}">${rv?'Ver':'Evaluar'}</button></div></div>`;
  }).join('');
  return `<div class="hr-bar"><label class="sx-f hr-mini">Semestre<select data-hr-sem>${K.opt(semesters().map(s=>[s,semLabel(s)]),sem)}</select></label></div>
    <div class="sx-card"><p class="sx-sub">Junta las evaluaciones mensuales aprobadas del semestre. En la evaluación revisas las metas (logrado, en parte o no) y dejas las del próximo semestre.</p>${rows||'<div class="sx-empty">No hay personas activas.</div>'}</div>`;
}
function revModal(empId){
  const sem=S.semester||semesters()[0],w=C().reviewWindow(st(),empId,sem),rv=reviewOf(empId,sem);
  const goals=rv?.goals||[...new Set(w.goals)].map(text=>({text,result:'',note:''}));
  S.form={kind:'rev',employeeId:empId,semester:sem,id:rv?.id||'',goals:goals.length?goals.map(g=>({...g})):[{text:'',result:'',note:''}],summary:rv?.summary||'',next:rv?.next||'',win:w};
  S.error='';showForm();
}
function revFormHtml(){
  const f=S.form,w=f.win;
  return `<h3>Evaluación de 6 meses · ${esc(empName(f.employeeId))}</h3>
    <p class="sx-sub">${esc(semLabel(f.semester))} · ${w.count} de 6 meses evaluados${w.avg!=null?` · ${pct(w.avg)} en verde`:''}</p>${bars(w)}
    <h4 class="hr-h4">Metas del semestre</h4>
    ${f.goals.map((g,i)=>`<div class="hr-goal"><input data-hr-g="text" data-i="${i}" value="${esc(g.text)}" placeholder="Meta" maxlength="200"><select data-hr-g="result" data-i="${i}"><option value="">¿Cómo le fue?</option>${K.opt(C().GOAL_RESULTS,g.result)}</select><button type="button" class="hr-x" data-hr-g-del="${i}" aria-label="Quitar meta">×</button></div>`).join('')}
    <button type="button" class="op-link" data-hr-g-add>+ Agregar meta</button>
    <label class="sx-f">Comentario general<textarea data-hf="summary" rows="2" maxlength="800">${esc(f.summary)}</textarea></label>
    <label class="sx-f">Metas para el próximo semestre (una por línea)<textarea data-hf="next" rows="3" maxlength="800">${esc(f.next)}</textarea></label>
    ${S.error?`<p class="op-note op-warn">${esc(S.error)}</p>`:''}
    <div class="sx-mod-acts">${f.id?'<button type="button" class="btn" data-hr-rev-print>Imprimir</button>':''}<button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-hr-save-rev>Guardar</button></div>`;
}
function saveRev(){
  const f=S.form;
  const goals=f.goals.filter(g=>String(g.text).trim()).map(g=>({text:String(g.text).trim(),result:g.result||'',note:g.note||''}));
  const list=K.list('hrReviews');let r=f.id?list.find(x=>x.id===f.id):null;
  const data={employeeId:f.employeeId,semester:f.semester,goals,summary:String(f.summary).trim(),next:String(f.next).trim(),date:K.today(),by:K.who(),avg:f.win.avg,months:f.win.count};
  if(r)Object.assign(r,data);else{r={id:K.newId('rv'),...data};list.push(r)}
  K.save();K.closeModal();render();K.toast('Evaluación guardada');
}
function printRev(){
  const f=S.form,rv=K.list('hrReviews').find(x=>x.id===f.id);if(!rv)return;
  const res=k=>C().GOAL_RESULTS.find(g=>g[0]===k)?.[1]||'—';
  P().pages(`Evaluación ${semLabel(rv.semester)} · ${empName(rv.employeeId)}`,[`${P().head('Evaluación de 6 meses',`${empName(rv.employeeId)} · ${semLabel(rv.semester)}`)}
    <p>${f.win.count} de 6 meses evaluados${f.win.avg!=null?` · ${pct(f.win.avg)} de los criterios en verde`:''}.</p>
    <h2>Metas del semestre</h2><table><thead><tr><th>Meta</th><th>Resultado</th></tr></thead><tbody>${rv.goals.map(g=>`<tr><td>${esc(g.text)}</td><td>${esc(res(g.result))}</td></tr>`).join('')||'<tr><td colspan="2">Sin metas.</td></tr>'}</tbody></table>
    ${rv.summary?`<h2>Comentario</h2><p>${esc(rv.summary)}</p>`:''}${rv.next?`<h2>Metas para el próximo semestre</h2><ul>${rv.next.split('\n').filter(Boolean).map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`:''}
    <div class="opp-sign"><div>${esc(empName(rv.employeeId))}</div><div>Jefatura</div></div>`]);
}

/* ============================================================ 8. capacitación */
function capHtml(){
  const fresh=C().newHires(st(),K.today());
  const T=window.TrainingCalc,courses=T?T.courses(st()):[];
  const sessions=K.list('trainingSessions').slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  return `<div class="hr-two"><div class="sx-card"><h3>Nuevas sin inducción</h3><p class="sx-sub">Entraron en los últimos 90 días y todavía no tienen su inducción.</p>
      ${fresh.length?`<ul class="hr-list">${fresh.map(e=>`<li><b>${esc(e.name)}</b> <small>entró el ${esc(K.dmy(e.start))} · ${esc(K.areaOf(e))}</small> <button type="button" class="btn small primary" data-hr-ind="${esc(e.id)}">Empezar inducción</button></li>`).join('')}</ul>`:'<div class="sx-empty">Todas las nuevas tienen su inducción.</div>'}</div>
    <div class="sx-card"><div class="sx-ph"><div><h3>Capacitación grupal</h3><p class="sx-sub">Una fecha, varias personas: queda en la matriz de Capacitaciones de cada una, con lista de asistencia y certificado.</p></div><button type="button" class="btn primary" data-hr-ses-new${courses.length?'':' disabled'}>${K.svg(K.ICON.plus)}Nueva</button></div>
      ${sessions.length?sessions.slice(0,12).map(s=>`<div class="hr-ses"><div><b>${esc(courses.find(c=>c.id===s.courseId)?.name||s.courseName||'Curso')}</b><small>${esc(K.dmy(s.date))} · ${s.attendees.length} persona${s.attendees.length===1?'':'s'}${s.by?` · ${esc(s.by)}`:''}${s.hours?` · ${esc(String(s.hours))} h`:''}</small></div>
        <div class="hr-acts"><button type="button" class="btn small" data-hr-ses-list="${esc(s.id)}">Lista de asistencia</button><button type="button" class="btn small" data-hr-ses-cert="${esc(s.id)}">Certificados</button></div></div>`).join(''):'<div class="sx-empty">Todavía no hay capacitaciones grupales.</div>'}</div></div>`;
}
function sesModal(){
  const T=window.TrainingCalc,courses=T?T.courses(st()):[];
  S.form={kind:'ses',courseId:courses[0]?.id||'',date:K.today(),by:'',place:'',hours:'',attendees:[]};S.error='';showForm();
}
function sesFormHtml(){
  const f=S.form,T=window.TrainingCalc,courses=T?T.courses(st()):[];
  const people=K.employees().slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
  return `<h3>Capacitación grupal</h3>
    <div class="hr-row"><label class="sx-f">Curso<select data-hf="courseId">${K.opt(courses.map(c=>[c.id,c.name]),f.courseId)}</select></label><label class="sx-f">Fecha<input type="date" data-hf="date" value="${esc(f.date)}"></label></div>
    <div class="hr-row"><label class="sx-f">Relator(a)<input data-hf="by" maxlength="120" value="${esc(f.by)}" placeholder="Ej.: Mutual o la jefa de turno"></label><label class="sx-f">Horas<input data-hf="hours" inputmode="decimal" value="${esc(f.hours)}"></label></div>
    <label class="sx-f">Lugar<input data-hf="place" maxlength="120" value="${esc(f.place)}" placeholder="Ej.: Oficina de la estación"></label>
    <h4 class="hr-h4">Asistieron <button type="button" class="op-link" data-hr-ses-all>marcar todas</button></h4>
    <div class="hr-checks">${people.map(e=>`<label class="op-chk"><input type="checkbox" data-hr-att="${esc(e.id)}"${f.attendees.includes(String(e.id))?' checked':''}>${esc(e.name)}</label>`).join('')}</div>
    ${S.error?`<p class="op-note op-warn">${esc(S.error)}</p>`:''}
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-hr-save-ses>Guardar</button></div>`;
}
function saveSes(){
  const f=S.form,T=window.TrainingCalc,course=T?.courses(st()).find(c=>c.id===f.courseId);
  if(!course||!/^\d{4}-\d{2}-\d{2}$/.test(f.date)||!f.attendees.length){S.error='Elige el curso, la fecha y quiénes asistieron.';return showForm()}
  const s={id:K.newId('ts'),courseId:course.id,courseName:course.name,date:f.date,by:String(f.by).trim(),place:String(f.place).trim(),hours:K.parseNum(f.hours)||null,attendees:[...f.attendees],createdAt:new Date().toISOString()};
  K.list('trainingSessions').push(s);
  const recs=K.list('trainingRecords');
  s.attendees.forEach(id=>recs.push({id:K.newId('tr'),employeeId:id,courseId:course.id,date:s.date,by:s.by,file:null,sessionId:s.id,createdAt:s.createdAt}));
  K.save();K.closeModal();window.renderAll?.();render();K.toast(`Capacitación registrada para ${s.attendees.length} persona${s.attendees.length===1?'':'s'}`);
}
function printSession(id,certs){
  const s=K.list('trainingSessions').find(x=>x.id===id);if(!s)return;
  const co=st().settings?.company||'La empresa';
  if(!certs){
    P().pages(`Asistencia · ${s.courseName} · ${K.dmy(s.date)}`,[`${P().head('Lista de asistencia',`${s.courseName} · ${K.dmy(s.date)}${s.place?` · ${s.place}`:''}${s.by?` · Relator(a): ${s.by}`:''}`)}
      <table><thead><tr><th>#</th><th>Nombre</th><th>RUT</th><th style="width:40%">Firma</th></tr></thead><tbody>${s.attendees.map((id,i)=>{const e=K.empById(id);return `<tr><td>${i+1}</td><td>${esc(e?.name||'')}</td><td>${esc(e?.rut||'')}</td><td style="height:30px"></td></tr>`}).join('')}</tbody></table>
      <div class="opp-sign"><div>Relator(a)</div><div>Administración</div></div>`]);
    return;
  }
  P().pages(`Certificados · ${s.courseName} · ${K.dmy(s.date)}`,s.attendees.map(id=>{const e=K.empById(id);return `<div class="opp-cert"><small>${esc(co)}</small><h1>Certificado</h1><p>Se certifica que</p><b class="big">${esc(e?.name||'')}</b>${e?.rut?`<p>RUT ${esc(e.rut)}</p>`:''}
    <p>participó en la capacitación <b>${esc(s.courseName)}</b></p><p>el ${esc(K.dmy(s.date))}${s.hours?`, con una duración de ${esc(String(s.hours).replace('.',','))} horas`:''}${s.place?`, en ${esc(s.place)}`:''}.</p>
    <div class="opp-sign"><div>${esc(s.by||'Relator(a)')}</div><div>Administración</div></div></div>`}));
}

/* ============================================================ pantalla */
function showForm(){
  const k=S.form?.kind;
  const html=k==='exit'?exitFormHtml():k==='app'?appFormHtml():k==='rev'?revFormHtml():k==='ses'?sesFormHtml():'';
  K.modal(html,{label:'Gestión de personas',wide:k==='rev'||k==='ses'});
}
function body(){
  switch(S.tab){
    case 'finiquito':return finHtml();
    case 'licencias':return licHtml();
    case 'rotacion':return rotHtml();
    case 'ausencias':return ausHtml();
    case 'postulantes':return postHtml();
    case 'evaluacion':return evalHtml();
    case 'capacitacion':return capHtml();
    default:return docsHtml();
  }
}
function render(){
  const root=K.$('personasRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  root.innerHTML=`<div class="sx op hr">
    <div class="sx-head"><div><h1>Gestión de personas</h1><p>Contratos y anexos que firman en su portal, amonestaciones, finiquito estimado, licencias, rotación, costo de las ausencias, postulantes, evaluación de 6 meses y capacitaciones.</p></div></div>
    ${tabs()}<div class="hr-body">${body()}</div></div>`;
}
K.view('personas',{
  render,
  open(){syncSignatures()},
  click(t){
    const d=t.dataset;
    if(d.hrTab){S.tab=d.hrTab;S.year=null;render();if(S.tab==='docs')syncSignatures();return}
    if(d.hrTpl)return openTemplate(d.hrTpl);
    if(d.hrDocView)return viewDoc(d.hrDocView);
    if(d.hrDocSend){const x=K.list('hrDocs').find(z=>z.id===d.hrDocSend);if(x){sendDoc(x).then(ok=>{K.save();render();if(ok)K.toast('Enviado a su portal')})}return}
    if(d.hrDocArch){const x=K.list('hrDocs').find(z=>z.id===d.hrDocArch);if(x){x.archived=!x.archived;K.save();if(x.sentAt)sendDoc(x);render()}return}
    if(t.hasAttribute('data-hr-arch-all')){S.showArchived=!S.showArchived;render();return}
    if(t.hasAttribute('data-hr-fin-print'))return printFin();
    if(t.hasAttribute('data-hr-exit'))return exitModal(d.hrExit||'');
    if(t.hasAttribute('data-hr-app-new'))return appModal('');
    if(d.hrApp)return appModal(d.hrApp);
    if(d.hrCv){const a=K.list('hrApplicants').find(x=>x.id===d.hrCv);if(a?.cv)K.openFile(a.cv.path);return}
    if(d.hrHire)return hire(d.hrHire);
    if(d.hrRev)return revModal(d.hrRev);
    if(d.hrInd){window.TrainingUI?.newInduction?.(d.hrInd);return}
    if(t.hasAttribute('data-hr-ses-new'))return sesModal();
    if(d.hrSesList)return printSession(d.hrSesList,false);
    if(d.hrSesCert)return printSession(d.hrSesCert,true);
  },
  change(t){
    const d=t.dataset;
    if(d.hrYear){S.year=Number(t.value);render();return}
    if(t.hasAttribute('data-hr-sem')){S.semester=t.value;render();return}
    if(d.hrFin){
      const k=d.hrFin;
      if(k==='employeeId'){finInit(t.value);render();return}
      S.fin[k]=t.type==='checkbox'?t.checked:t.value;
      if(k==='end'){const e=K.empById(S.fin.employeeId);if(e){S.fin.variable=String(variableAvg(e.id,t.value));S.fin.vac=String(Math.round(vacationDays(e,t.value)*100)/100).replace('.',',')}}
      if(k==='salary'){const e=K.empById(S.fin.employeeId),v=K.parseNum(t.value);if(e&&v>0){e.baseSalary=Math.round(v);K.save()}}
      if(k==='uf'){const v=K.parseNum(t.value);if(v>0){K.obj('settings').ufValue=Math.round(v);K.save()}}
      render();
    }
  },
  modalInput(t){
    if(!S.form)return;
    if(t.dataset.hf!==undefined&&t.type!=='file'){S.form[t.dataset.hf]=t.value;return}
    if(t.dataset.hrG){S.form.goals[Number(t.dataset.i)][t.dataset.hrG]=t.value}
  },
  modalChange(t){
    if(!S.form)return;
    if(t.hasAttribute('data-hf-file')){S.form.file=t.files?.[0]||null;return}
    if(t.dataset.hf!==undefined){S.form[t.dataset.hf]=t.value;if(t.dataset.hf==='source')showForm();return}
    if(t.dataset.hrG){S.form.goals[Number(t.dataset.i)][t.dataset.hrG]=t.value;return}
    if(t.dataset.hrAtt){const id=t.dataset.hrAtt,a=S.form.attendees;if(t.checked){if(!a.includes(id))a.push(id)}else S.form.attendees=a.filter(x=>x!==id)}
  },
  modalClick(t){
    const d=t.dataset;
    if(t.hasAttribute('data-hr-save-exit'))return saveExit();
    if(t.hasAttribute('data-hr-save-app'))return saveApp();
    if(t.hasAttribute('data-hr-app-arch')){const a=K.list('hrApplicants').find(x=>x.id===S.form.id);if(a){a.archived=true;K.save()}K.closeModal();render();return}
    if(t.hasAttribute('data-hr-save-rev'))return saveRev();
    if(t.hasAttribute('data-hr-rev-print'))return printRev();
    if(t.hasAttribute('data-hr-g-add')){S.form.goals.push({text:'',result:'',note:''});showForm();return}
    if(d.hrGDel!==undefined){S.form.goals.splice(Number(d.hrGDel),1);showForm();return}
    if(t.hasAttribute('data-hr-save-ses'))return saveSes();
    if(t.hasAttribute('data-hr-ses-all')){S.form.attendees=K.employees().map(e=>String(e.id));showForm();return}
    if(d.hrDocPrint)return printDoc(d.hrDocPrint);
  }
});
window.HRUI={render,saveFromDocuments,syncSignatures,state:S,kindOfTemplate:id=>TPL_KIND[id]||null};
})();
