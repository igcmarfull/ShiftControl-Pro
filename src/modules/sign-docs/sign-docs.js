(function(){
'use strict';

/* Documentos para leer y firmar (vista signDocs, solo administrador).
   Se sube un PDF (reglamento interno, protocolo de la Ley Karin u otro
   procedimiento) al bucket privado sign-documents y se crea la fila en
   public.sign_documents. Cada trabajadora lo abre en su portal y toca
   «Leí y acepto» (worker_portal_sign_doc): la firma queda en
   public.sign_records con la hora del servidor y la huella SHA-256 del PDF.
   Aquí se ve quién aceptó y quién falta, se manda un recordatorio al
   celular (notify: sign_doc_reminder), se descarga el registro en Excel y
   se imprime una hoja para que firmen en papel quienes no usan el portal.
   Migración 20261230120000_documentos_firma.sql: sin ella la pantalla lo dice. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const state=()=>window.ShiftControlState?.get?.()||window.state||{};
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const pad=n=>String(n).padStart(2,'0');
const BUCKET='sign-documents',MAX=10*1024*1024;
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={doc:'<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',up:'<path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/>',bell:'<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  xls:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="m9 9 6 6M15 9l-6 6"/>',print:'<path d="M7 9V3h10v6"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  box:'<path d="M4 7h16v3H4zM6 10v10h12V10"/><path d="M10 14h4"/>',check:'<path d="m5 12 5 5 9-10"/>',warn:'<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17.5v.01"/>',
  pen:'<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'};
const when=iso=>{if(!iso)return '';const d=new Date(iso);return `${pad(d.getDate())}-${pad(d.getMonth()+1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`};
const dmy=iso=>{if(!iso)return '';const d=new Date(iso);return `${pad(d.getDate())}-${pad(d.getMonth()+1)}-${d.getFullYear()}`};

const S={loaded:false,loading:false,missing:false,error:'',docs:[],records:[],accounts:new Map(),form:null,busy:false,showArchived:false};
const root=()=>{const section=$('signDocs');if(!section)return null;let el=$('signDocsRoot');if(!el){el=document.createElement('div');el.id='signDocsRoot';section.appendChild(el)}return el};
const missingTable=e=>e&&(e.code==='42P01'||e.code==='PGRST205'||/sign_documents|sign_records/.test(e.message||'')&&/not find|does not exist/i.test(e.message||''));

async function load(){
  const db=client(),company=companyId();
  if(!db||!company||S.loading)return;
  S.loading=true;
  try{
    const [d,r,w]=await Promise.all([
      db.from('sign_documents').select('id, title, description, file_path, file_name, file_sha256, file_size, active, created_at, archived_at').eq('company_id',company).order('created_at',{ascending:false}),
      db.from('sign_records').select('document_id, employee_id, employee_name, signed_at, file_sha256').eq('company_id',company),
      db.from('worker_accounts').select('employee_id, active').eq('company_id',company)
    ]);
    if(missingTable(d.error)||missingTable(r.error)){S.missing=true;S.docs=[];S.records=[]}
    else if(d.error||r.error)throw d.error||r.error;
    else{S.missing=false;S.docs=d.data||[];S.records=r.data||[]}
    S.accounts=new Map((w.data||[]).map(a=>[a.employee_id,a.active!==false]));
    S.error='';
  }catch(error){S.error=error?.message||'No se pudieron cargar los documentos.'}
  S.loading=false;S.loaded=true;
  render();
}

// Personas que deben leerlo: las activas de la ficha, más quien ya firmó aunque hoy esté inactiva.
function people(doc){
  const emps=(state().employees||[]);
  const recs=S.records.filter(r=>r.document_id===doc.id);
  const byId=new Map(recs.map(r=>[r.employee_id,r]));
  const active=emps.filter(e=>e&&e.active!==false&&String(e.active)!=='false');
  const signed=recs.map(r=>({id:r.employee_id,name:emps.find(e=>e.id===r.employee_id)?.name||r.employee_name||'Trabajadora',rut:emps.find(e=>e.id===r.employee_id)?.rut||'',area:emps.find(e=>e.id===r.employee_id)?.area||'',at:r.signed_at,hash:r.file_sha256||''}))
    .sort((a,b)=>String(a.at).localeCompare(String(b.at)));
  const pending=active.filter(e=>!byId.has(e.id)).map(e=>({id:e.id,name:e.name||'Trabajadora',rut:e.rut||'',area:e.area||'',portal:S.accounts.get(e.id)===true}))
    .sort((a,b)=>a.name.localeCompare(b.name,'es'));
  const total=active.length+signed.filter(s=>!active.some(e=>e.id===s.id)).length;
  return {signed,pending,total};
}

function docCard(doc){
  const p=people(doc),pct=p.total?Math.round(p.signed.length/p.total*100):0;
  const noPortal=p.pending.filter(x=>!x.portal).length;
  const signedList=p.signed.length?p.signed.map(s=>`<li><span class="sd-av ok">${svg(ICON.check)}</span><b>${esc(s.name)}</b><small>${esc(when(s.at))}</small></li>`).join(''):'<li class="sd-none">Nadie todavía.</li>';
  const pendingList=p.pending.length?p.pending.map(s=>`<li><span class="sd-av"></span><b>${esc(s.name)}</b>${s.portal?'':'<em class="sx-chip">sin portal</em>'}</li>`).join(''):'<li class="sd-none">Todas lo aceptaron.</li>';
  const acts=doc.active?`<button class="btn" data-sd-pdf="${esc(doc.id)}">${svg(ICON.doc)}Ver PDF</button>
      <button class="btn" data-sd-remind="${esc(doc.id)}"${p.pending.length?'':' disabled'}>${svg(ICON.bell)}Recordar</button>
      <button class="btn" data-sd-print="${esc(doc.id)}">${svg(ICON.print)}Imprimir</button>
      <button class="btn" data-sd-xls="${esc(doc.id)}">${svg(ICON.xls)}Registro (Excel)</button>
      <button class="btn sd-arch" data-sd-archive="${esc(doc.id)}">${svg(ICON.box)}Archivar</button>`
    :`<button class="btn" data-sd-xls="${esc(doc.id)}">${svg(ICON.xls)}Registro (Excel)</button><button class="btn" data-sd-print="${esc(doc.id)}">${svg(ICON.print)}Imprimir</button><button class="btn" data-sd-restore="${esc(doc.id)}">Volver a publicar</button>`;
  return `<article class="sx-card sd-doc${doc.active?'':' arch'}">
    <div class="sd-top"><span class="sx-ico ${doc.active?(p.pending.length?'warn':'ok'):''}">${svg(ICON.pen)}</span>
      <div class="sd-tt"><h3>${esc(doc.title)}</h3><p class="sx-sub">${esc(doc.file_name||'documento.pdf')} · subido el ${esc(dmy(doc.created_at))}${doc.archived_at?` · archivado el ${esc(dmy(doc.archived_at))}`:''}</p>${doc.description?`<p class="sd-desc">${esc(doc.description)}</p>`:''}</div>
      <div class="sd-pct"><b>${p.signed.length} de ${p.total}</b><span>${pct} % aceptó</span></div></div>
    <div class="sd-bar" role="img" aria-label="${p.signed.length} de ${p.total} aceptaron"><i style="width:${pct}%"></i></div>
    <div class="sd-cols"><div><h4>Aceptaron · ${p.signed.length}</h4><ul class="sd-list">${signedList}</ul></div>
      <div><h4>Faltan · ${p.pending.length}${noPortal?` <small>(${noPortal} sin portal: imprime la hoja para que firmen en papel)</small>`:''}</h4><ul class="sd-list">${pendingList}</ul></div></div>
    <div class="sd-acts">${acts}</div></article>`;
}

function formHtml(){
  const f=S.form;
  return `<div class="sx-ov" data-sd-close><div class="sx-mod wide" role="dialog" aria-modal="true" aria-label="Subir documento" data-sd-mod>
    <h3>Subir documento para firmar</h3><p>Lo verán todas las trabajadoras activas en su portal, con el botón «Leí y acepto».</p>
    <label class="sx-f">Título<input id="sdTitle" maxlength="160" placeholder="Ej: Protocolo de prevención del acoso (Ley Karin)" value="${esc(f.title)}"></label>
    <label class="sx-f">Qué deben saber (opcional)<textarea id="sdDesc" maxlength="2000" placeholder="Ej: Cómo denunciar, a quién acudir y en qué plazos.">${esc(f.description)}</textarea></label>
    <label class="sx-f">Archivo PDF (hasta 10 MB)<input id="sdFile" type="file" accept="application/pdf,.pdf"></label>
    <label class="sd-chk"><input id="sdPush" type="checkbox"${f.push?' checked':''}> Avisar al celular a quienes tienen los avisos activos</label>
    <div class="sx-err" id="sdErr">${esc(f.error||'')}</div>
    <div class="sx-mod-acts"><button class="btn" data-sd-cancel>Cancelar</button><button class="btn primary" data-sd-save${S.busy?' disabled':''}>${svg(ICON.up)}${S.busy?'Subiendo…':'Subir y publicar'}</button></div></div></div>`;
}

function render(){
  const el=root();if(!el)return;
  el.className='sx sd';
  if(!isAdmin()){el.innerHTML='<div class="sx-card"><div class="sx-empty"><b>Solo el administrador maneja los documentos para firmar.</b></div></div>';return}
  if(!S.loaded&&!S.loading){load()}
  const head=`<div class="sx-head"><div><h1>Documentos para leer y firmar</h1><p>Sube el reglamento interno, el protocolo de la Ley Karin u otros procedimientos. Cada trabajadora lo abre en su portal y toca «Leí y acepto»: queda registrado quién lo aceptó y cuándo.</p></div>
    <div class="sx-acts"><button class="btn primary" data-sd-new${S.missing?' disabled':''}>${svg(ICON.up)}Subir documento</button></div></div>`;
  let body;
  if(!S.loaded)body='<div class="sx-card"><div class="sx-empty">Cargando…</div></div>';
  else if(S.missing)body=`<div class="sx-alert warn"><span class="sx-ico warn">${svg(ICON.warn)}</span><div><b>Falta activarlo en Supabase</b>Hay que correr la migración de «Documentos para firmar» (20261230120000_documentos_firma.sql) en el SQL Editor. Mientras tanto, nada más cambia.</div></div>`;
  else if(S.error)body=`<div class="sx-alert"><span class="sx-ico bad">${svg(ICON.warn)}</span><div><b>No se pudieron cargar</b>${esc(S.error)}</div><button class="btn" data-sd-reload>Reintentar</button></div>`;
  else{
    const act=S.docs.filter(d=>d.active),arch=S.docs.filter(d=>!d.active);
    body=act.length?act.map(docCard).join(''):`<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${svg(ICON.pen)}</span><b>Todavía no hay documentos para firmar</b>Sube el reglamento interno o el protocolo de la Ley Karin: la ley exige informarlo a todo el personal y así te queda la prueba.</div></div>`;
    if(arch.length)body+=`<button class="sx-link sd-more" data-sd-toggle>${S.showArchived?'Ocultar':'Ver'} archivados (${arch.length})</button>${S.showArchived?arch.map(docCard).join(''):''}`;
    body+=`<p class="sd-foot">La firma queda con la hora del servidor y la huella digital (SHA-256) del PDF que la persona aceptó. Un documento firmado no se puede borrar ni cambiar: si hay una versión nueva, súbela como documento nuevo y archiva la anterior.</p>`;
  }
  el.innerHTML=head+body+(S.form?formHtml():'');
}

async function sha256(buffer){
  const hash=await crypto.subtle.digest('SHA-256',buffer);
  return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function save(){
  const f=S.form,db=client(),company=companyId();
  f.title=($('sdTitle')?.value||'').trim();f.description=($('sdDesc')?.value||'').trim();f.push=Boolean($('sdPush')?.checked);
  const file=$('sdFile')?.files?.[0];
  const fail=text=>{f.error=text;S.busy=false;render()};
  if(!f.title)return fail('Ponle un título.');
  if(!file)return fail('Elige el archivo PDF.');
  if(file.size>MAX)return fail('El PDF pasa de 10 MB. Comprímelo o divídelo.');
  if(!db||!company)return fail('No hay conexión con el servidor.');
  S.busy=true;f.error='';render();
  try{
    const buffer=await file.arrayBuffer();
    if(new TextDecoder().decode(new Uint8Array(buffer.slice(0,5)))!=='%PDF-')return fail('El archivo no es un PDF.');
    const id=crypto.randomUUID(),path=`${company}/${id}.pdf`;
    const up=await db.storage.from(BUCKET).upload(path,new Blob([buffer],{type:'application/pdf'}),{contentType:'application/pdf',upsert:false});
    if(up.error)throw up.error;
    const row={id,company_id:company,title:f.title.slice(0,160),description:f.description?f.description.slice(0,2000):null,file_path:path,
      file_name:String(file.name||'documento.pdf').slice(0,200),file_sha256:await sha256(buffer),file_size:file.size,
      created_by:window.AuthContext?.get?.()?.userId||null};
    const ins=await db.from('sign_documents').insert(row);
    if(ins.error)throw ins.error;
    const push=f.push;
    S.form=null;S.busy=false;S.docs=[{...row,active:true,created_at:new Date().toISOString(),archived_at:null},...S.docs];
    if(typeof window.log==='function')window.log(`Documento para firmar publicado: ${row.title}`);
    render();
    notify('Documento publicado en el portal.');
    if(push)window.ShiftControlPush?.send?.('sign_doc_reminder',{documentId:id});
    load();
  }catch(error){
    fail(missingTable(error)?'Falta activar «Documentos para firmar» en Supabase.':/bucket|not found/i.test(error?.message||'')?'Falta el espacio de archivos sign-documents en Supabase (corre la migración).':(error?.message||'No se pudo subir.'));
  }
}
async function openPdf(doc){
  const db=client();if(!db)return;
  const win=window.open('','_blank');
  const {data,error}=await db.storage.from(BUCKET).createSignedUrl(doc.file_path,600);
  if(error||!data?.signedUrl){if(win)win.close();notify('No se pudo abrir el PDF.');return}
  if(win)win.location.href=data.signedUrl;else window.location.href=data.signedUrl;
}
async function remind(doc){
  const P=window.ShiftControlPush;
  if(!P?.send){notify('Los avisos al celular no están disponibles.');return}
  const r=await P.send('sign_doc_reminder',{documentId:doc.id});
  if(!r)notify('Activa los avisos al celular para poder recordar.');
  else if(!r.ok)notify(r.error||'No se pudo mandar el recordatorio.');
  else if(r.skipped)notify(r.skipped==='apagado'?'Los recordatorios están apagados en Avisos al celular.':'No hay nadie a quien recordar.');
  else notify(r.sent?`Recordatorio enviado a ${r.sent} equipo${r.sent===1?'':'s'}.`:'Nadie de las que faltan tiene los avisos activos. Avísales por WhatsApp.');
}
async function setActive(doc,active){
  if(!active&&!confirm(`¿Archivar «${doc.title}»? Ya no aparecerá en el portal. Las firmas quedan guardadas.`))return;
  const {error}=await client().from('sign_documents').update({active}).eq('id',doc.id);
  if(error){notify(error.message||'No se pudo cambiar.');return}
  doc.active=active;doc.archived_at=active?null:new Date().toISOString();
  if(typeof window.log==='function')window.log(`Documento para firmar ${active?'publicado de nuevo':'archivado'}: ${doc.title}`);
  render();load();
}

// Registro en Excel (formato de los reportes).
async function excel(doc){
  const k=window.ReportExcel?.kit,rut=v=>window.ReportExcel?.formatRut?.(v)||String(v||'');
  if(!k){notify('El generador de Excel no está disponible.');return}
  notify('Generando Excel…');
  let ExcelJS;try{ExcelJS=await k.loadLib()}catch(error){notify(error.message);return}
  try{
    const p=people(doc),wb=new ExcelJS.Workbook();
    wb.creator='Prosercom · Operaciones';wb.created=new Date();
    const logo=await k.loadLogo(wb);
    const columns=[{header:'Trabajador',width:28,align:'left'},{header:'RUT',width:14},{header:'Área',width:10},{header:'Estado',width:14},
      {header:'Fecha',width:12},{header:'Hora',width:8},{header:'Huella del PDF aceptado (SHA-256)',width:70,align:'left'}];
    const ws=wb.addWorksheet('Registro');
    k.setupSheet(ws,{title:`Registro de lectura · ${doc.title}`.slice(0,90),subtitle:`Archivo ${doc.file_name||''} · subido el ${dmy(doc.created_at)} · ${p.signed.length} de ${p.total} aceptaron · generado el ${when(new Date().toISOString())}`,columns,logoId:logo});
    const rows=[...p.signed.map(s=>{const w=when(s.at).split(' ');return [s.name,rut(s.rut),s.area,'Leyó y aceptó',w[0],w[1],s.hash]}),
      ...p.pending.map(s=>[s.name,rut(s.rut),s.area,s.portal?'Pendiente':'Pendiente (sin portal)','','',''])];
    const {totalRow}=k.fillTable(ws,columns,rows);
    k.note(ws,totalRow+2,`Huella del documento publicado: ${doc.file_sha256||'—'}. Si coincide con la de cada fila, la persona aceptó exactamente ese PDF.`);
    k.note(ws,totalRow+3,'La fecha y hora las pone el servidor (Supabase) al tocar «Leí y acepto» en el portal de la trabajadora.');
    const buffer=await wb.xlsx.writeBuffer();
    const blob=new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=`registro_${doc.title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'_').slice(0,40)}.xlsx`;a.style.display='none';
    document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(url);a.remove()},500);
    notify('Registro descargado.');
  }catch(error){console.warn('[Documentos para firmar]',error);notify('No se pudo generar el Excel.')}
}

// Hoja A4: registro del portal y firma en papel para quienes faltan.
function printSheet(doc){
  const p=people(doc),company=state().settings?.company||'Estación de servicio';
  const rut=v=>window.ReportExcel?.formatRut?.(v)||String(v||'');
  const rows=[...p.signed.map(s=>`<tr><td>${esc(s.name)}</td><td>${esc(rut(s.rut))}</td><td>Aceptó en el portal<br><small>${esc(when(s.at))}</small></td><td></td></tr>`),
    ...p.pending.map(s=>`<tr><td>${esc(s.name)}</td><td>${esc(rut(s.rut))}</td><td>Fecha: ____ / ____ / ________</td><td class="sd-sign"></td></tr>`)].join('');
  const html=`<div class="mr-a4 sd-a4"><div class="mr-ph"><img src="src/assets/prosercom-logo.png" alt=""><div><b>Registro de toma de conocimiento</b><span>${esc(company)} · ${esc(doc.title)}</span></div></div>
    <p class="sd-a4-p">Declaro haber recibido, leído y comprendido el documento <b>«${esc(doc.title)}»</b> (archivo ${esc(doc.file_name||'')}, publicado el ${esc(dmy(doc.created_at))}).${doc.description?` ${esc(doc.description)}`:''}</p>
    <table class="mr-pt sd-a4-t"><thead><tr><th>Nombre</th><th>RUT</th><th>Fecha</th><th>Firma</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="mr-note">Quienes aceptaron en el portal quedaron registradas con la fecha y hora del servidor y la huella del archivo (SHA-256 ${esc((doc.file_sha256||'').slice(0,16))}…). Las demás firman en esta hoja.</p>
    <div class="mr-pf">ShiftControl Pro · Documentos para firmar · ${esc(company)} · impreso el ${esc(dmy(new Date().toISOString()))}</div></div>`;
  let portal=$('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=$('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=html;
  const title=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title=`Registro ${doc.title}`;
  const done=()=>{document.body.classList.remove('print-monthly');document.title=title;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  window.print();
}

function onClick(event){
  if(event.target.matches?.('[data-sd-close]')&&!S.busy){S.form=null;render();return}
  const t=event.target.closest('button');if(!t||t.disabled)return;
  const ds=t.dataset,doc=id=>S.docs.find(d=>d.id===id);
  if(ds.sdNew!==undefined){S.form={title:'',description:'',push:true,error:''};render();$('sdTitle')?.focus();return}
  if(ds.sdCancel!==undefined){if(!S.busy){S.form=null;render()}return}
  if(ds.sdSave!==undefined){save();return}
  if(ds.sdReload!==undefined){load();return}
  if(ds.sdToggle!==undefined){S.showArchived=!S.showArchived;render();return}
  if(ds.sdPdf&&doc(ds.sdPdf)){openPdf(doc(ds.sdPdf));return}
  if(ds.sdRemind&&doc(ds.sdRemind)){remind(doc(ds.sdRemind));return}
  if(ds.sdXls&&doc(ds.sdXls)){excel(doc(ds.sdXls));return}
  if(ds.sdPrint&&doc(ds.sdPrint)){printSheet(doc(ds.sdPrint));return}
  if(ds.sdArchive&&doc(ds.sdArchive)){setActive(doc(ds.sdArchive),false);return}
  if(ds.sdRestore&&doc(ds.sdRestore)){setActive(doc(ds.sdRestore),true);return}
}
function open(){window.showView?.('signDocs');render()}
function init(){
  const section=$('signDocs');
  if(!section||section.dataset.sdReady)return;
  section.dataset.sdReady='1';
  root();
  section.addEventListener('click',onClick);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&S.form&&!S.busy&&section.classList.contains('active')){S.form=null;render()}});
  let was=false;
  const sync=()=>{const active=section.classList.contains('active');if(active&&!was){S.loaded=false;render()}was=active};
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
}

window.SignDocsUI={init,render,open,load,state:S,people};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
