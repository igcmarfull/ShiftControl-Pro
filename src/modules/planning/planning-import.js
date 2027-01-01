/* Planificación → Herramientas → «Importar rol desde Excel».
   Lee la malla con SheetJS (se carga solo al usarla), muestra a quién corresponde cada fila y, al confirmar,
   escribe los turnos del mes con PlanningModule.upsertMany (se puede deshacer con «Deshacer»). */
(function(){
'use strict';
const I=()=>window.PlanningImportCalc;
const SHEETJS_URL='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
const SHEETJS_SRI='sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw';
const MAX_BYTES=8*1024*1024;
const MESES=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
let libPromise=null;
const S={lectura:null,archivo:'',anio:0,mes:0,asig:[]};

function loadLib(){
  if(window.XLSX)return Promise.resolve(window.XLSX);
  if(!libPromise){
    libPromise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=SHEETJS_URL;script.integrity=SHEETJS_SRI;script.crossOrigin='anonymous';
      script.onload=()=>resolve(window.XLSX);
      script.onerror=()=>{libPromise=null;reject(new Error('No se pudo cargar el lector de Excel. Revisa tu conexión.'))};
      document.head.appendChild(script);
    });
  }
  return libPromise;
}

const empleados=()=>((window.ShiftControlState?.get?.()||{}).employees||[]).slice().sort((a,b)=>(a.active===false)-(b.active===false)||String(a.name).localeCompare(String(b.name),'es'));

function modal(){
  let m=document.getElementById('planImportModal');
  if(!m){
    m=document.createElement('div');
    m.className='modal';m.id='planImportModal';
    m.innerHTML='<div class="modal-card pimp-card"><div class="modal-head"><h3>Importar rol desde Excel</h3><button class="close" type="button" data-pimp="cerrar">×</button></div><div id="planImportBody"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click',onClick);
    m.addEventListener('change',onChange);
  }
  return m;
}

function open(){
  const input=document.createElement('input');
  input.type='file';input.accept='.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  input.addEventListener('change',()=>{if(input.files[0])leer(input.files[0])});
  input.click();
}

async function leer(file){
  if(file.size>MAX_BYTES)return alert('El archivo pesa más de 8 MB.');
  let XLSX;
  try{XLSX=await loadLib()}catch(e){return alert(e.message)}
  try{
    const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});
    const sheets=wb.SheetNames.map(n=>({nombre:n,rows:XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:false,defval:''})}));
    cargar(sheets,file.name);
  }catch(e){console.error(e);alert('No pude leer el Excel. ¿Es un archivo .xlsx?')}
}

// también lo usan las pruebas: sheets = [{nombre, rows}]
function cargar(sheets,nombreArchivo){
  const L=I().leerLibro(sheets,nombreArchivo);
  if(L.error)return alert(L.error);
  const planMes=document.getElementById('planMonth')?.value,planAnio=document.getElementById('planYear')?.value;
  S.lectura=L;S.archivo=nombreArchivo||'';
  S.anio=L.mes?.anio||Number(planAnio)||new Date().getFullYear();
  S.mes=L.mes?.mes||Number(planMes)||new Date().getMonth()+1;
  S.asig=I().emparejar(L.personas,empleados().filter(e=>e.active!==false).concat(empleados().filter(e=>e.active===false)));
  render();
  if(typeof openModal==='function')openModal('planImportModal');else modal().classList.add('open');
}

function planes(){return I().aPlanes(S.lectura,S.anio,S.mes,S.asig)}
const prefijo=()=>`${S.anio}-${String(S.mes).padStart(2,'0')}`;

function render(){
  modal();
  const L=S.lectura,emps=empleados();
  const lista=planes();
  const actuales=new Map(((window.ShiftControlState?.get?.()||{}).plans||[]).map(p=>[p.employeeId+'|'+p.date,p]));
  let nuevos=0,cambian=0;
  lista.forEach(p=>{const a=actuales.get(p.employeeId+'|'+p.date);if(!a)nuevos++;else if(a.code!==p.code||(a.horario||'')!==(p.horario||''))cambian++});
  const sinAsignar=S.asig.filter(x=>!x).length;
  const repetidas=S.asig.filter((x,i)=>x&&S.asig.indexOf(x)!==i).length;
  const cerrado=typeof isClosed==='function'&&isClosed(prefijo());
  const anios=[S.anio-1,S.anio,S.anio+1];
  const filas=L.personas.map((p,i)=>{
    const r=I().resumen(p);
    return `<tr><td><b>${esc(p.nombre)}</b><small>${r.M} M · ${r.T} T · ${r.N} N · ${r.libres} libres</small></td>
      <td><select class="select" data-pimp-fila="${i}"><option value="">— No importar —</option>${emps.map(e=>`<option value="${esc(e.id)}" ${S.asig[i]===e.id?'selected':''}>${esc(e.name)}${e.active===false?' (inactiva)':''}</option>`).join('')}</select></td></tr>`;
  }).join('');
  document.getElementById('planImportBody').innerHTML=`
    <p class="muted pimp-txt">Hoja «${esc(L.hoja)}»${S.archivo?` de ${esc(S.archivo)}`:''}: ${L.personas.length} personas. Revisa que cada fila del Excel quede con la trabajadora correcta.</p>
    <div class="pimp-mes"><label>Mes <select class="select" data-pimp="mes">${MESES.map((m,i)=>`<option value="${i+1}" ${S.mes===i+1?'selected':''}>${m}</option>`).join('')}</select></label>
      <label>Año <select class="select" data-pimp="anio">${anios.map(a=>`<option ${a===S.anio?'selected':''}>${a}</option>`).join('')}</select></label></div>
    <div class="pimp-tabla"><table><thead><tr><th>En el Excel</th><th>En la app</th></tr></thead><tbody>${filas}</tbody></table></div>
    <ul class="pimp-avisos">
      ${L.avisos.map(a=>`<li>${esc(a)}</li>`).join('')}
      ${sinAsignar?`<li>${sinAsignar} fila(s) no se importan (sin trabajadora elegida).</li>`:''}
      ${repetidas?'<li class="mal">Hay una trabajadora elegida en dos filas: corrígelo antes de importar.</li>':''}
      ${cerrado?`<li class="mal">${MESES[S.mes-1]} ${S.anio} está cerrado: ábrelo para importar.</li>`:''}
      <li>Se escriben ${lista.length.toLocaleString('es-CL')} días: ${nuevos.toLocaleString('es-CL')} nuevos y ${cambian.toLocaleString('es-CL')} que reemplazan lo que había. La noche se anota el día en que sale (A); la L del Excel queda como libre. Los turnos cortos quedan con su horario.</li>
    </ul>
    <div class="actions pimp-acc"><button type="button" class="btn" data-pimp="cerrar">Cancelar</button>
      <button type="button" class="btn primary" data-pimp="importar" ${repetidas||cerrado||!lista.length?'disabled':''}>Importar ${MESES[S.mes-1].toLowerCase()}</button></div>`;
}

function cerrar(){if(typeof closeModal==='function')closeModal('planImportModal');else modal().classList.remove('open')}

function importar(){
  const lista=planes();
  if(!lista.length)return;
  if(typeof isClosed==='function'&&isClosed(prefijo()))return alert('El mes está cerrado.');
  const n=S.asig.filter(Boolean).length;
  if(!confirm(`¿Importar el rol de ${MESES[S.mes-1].toLowerCase()} ${S.anio} para ${n} persona(s)? Lo que había esos días se reemplaza (se puede deshacer).`))return;
  if(typeof snapshot==='function')snapshot();
  const r=window.PlanningModule.upsertMany(lista);
  if(typeof log==='function')log(`Importó el rol de ${MESES[S.mes-1].toLowerCase()} ${S.anio} desde Excel (${n} personas)`);
  cerrar();
  const pm=document.getElementById('planMonth'),py=document.getElementById('planYear');
  if(pm)pm.value=String(S.mes).padStart(2,'0');
  if(py)py.value=String(S.anio);
  if(typeof window.renderPlanning==='function')window.renderPlanning();
  if(typeof toast==='function')toast(`Rol importado: ${r.created+r.updated} días`);
}

function onClick(e){
  const b=e.target.closest('[data-pimp]');
  if(e.target.id==='planImportModal')return cerrar();
  if(!b)return;
  if(b.dataset.pimp==='cerrar')cerrar();
  else if(b.dataset.pimp==='importar')importar();
}
function onChange(e){
  const t=e.target;
  if(t.dataset.pimpFila!=null){S.asig[Number(t.dataset.pimpFila)]=t.value||null;render()}
  else if(t.dataset.pimp==='mes'){S.mes=Number(t.value);render()}
  else if(t.dataset.pimp==='anio'){S.anio=Number(t.value);render()}
}

window.PlanningImport={open,cargar,state:S};
})();
