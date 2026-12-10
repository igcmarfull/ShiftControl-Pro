/* Planificación → «Importar rol».
   Carga en la Planificación mensual el rol que genera el planificador de turnos
   (herramientas/prosercom-turnos, archivo shiftcontrol_plans.json): turnos A/B/C y descansos D.
   - Cada trabajador del rol (T01, T02…) se asigna a un trabajador activo de la aplicación;
     la asignación se recuerda en este navegador.
   - No pisa licencias, vacaciones, permisos ni ausencias ya registradas (códigos L, V, P, X).
   - No escribe en meses cerrados.
   - Escribe con PlanningModule.upsertMany (un solo guardado) y se puede deshacer.
   No cambia reglas de negocio ni otras colecciones. */
(function(){
  'use strict';

  const FORMATO='prosercom-rol/1';
  const CLAVE_MAPEO='shiftcontrol.rolImport.mapping';
  const CODIGOS=['A','B','C','D'];
  const EXCEPCIONES=['L','V','P','X','Licencia','Vacaciones','Permiso','Ausente','Ausencia'];
  const MESES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  let paquete=null;

  const $=id=>document.getElementById(id);
  const esc=value=>(typeof escapeHtml==='function'
    ?escapeHtml(value)
    :String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c])));
  const norm=value=>String(value||'').normalize('NFD').replace(/[̀-ͯ]/g,'').trim().toLowerCase();
  const fechaCorta=iso=>{const [y,m,d]=String(iso).split('-').map(Number);return d&&m?`${d} ${MESES[m-1]} ${y}`:iso};

  function leerMapeo(){
    try{return JSON.parse(localStorage.getItem(CLAVE_MAPEO)||'{}')||{}}catch(_e){return {}}
  }
  function guardarMapeo(mapeo){
    try{localStorage.setItem(CLAVE_MAPEO,JSON.stringify(mapeo))}catch(_e){}
  }

  function empleadosDisponibles(){
    const activos=(window.EmployeeModule?.getAll?.()||[]).filter(e=>e.active);
    const esJefa=typeof getAppRole==='function'&&getAppRole()==='chief';
    const lista=esJefa&&typeof chiefAreaEmployees==='function'?chiefAreaEmployees(activos):activos;
    return [...lista].sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
  }

  // ------------------------------------------------------------------ lectura del archivo
  function interpretar(texto){
    let datos;
    try{datos=JSON.parse(texto)}catch(_e){throw new Error('El archivo no es un JSON válido.')}
    let plans,meta;
    if(Array.isArray(datos)){
      plans=datos;
      meta={origen:'Archivo de turnos',trabajadores:null,auditoria:null};
    }else if(datos&&datos.formato===FORMATO&&Array.isArray(datos.plans)){
      plans=datos.plans;
      meta=datos;
    }else{
      throw new Error('No es un archivo del planificador de turnos (se espera shiftcontrol_plans.json).');
    }
    const limpios=[];
    plans.forEach((p,k)=>{
      const code=String(p.code||'').trim().toUpperCase();
      if(!p.employeeId||!/^\d{4}-\d{2}-\d{2}$/.test(String(p.date||''))||!CODIGOS.includes(code)){
        throw new Error(`Registro ${k+1} inválido: se espera employeeId, date (AAAA-MM-DD) y code A, B, C o D.`);
      }
      limpios.push({employeeId:String(p.employeeId),date:p.date,code});
    });
    if(!limpios.length)throw new Error('El archivo no trae turnos.');
    const fechas=limpios.map(p=>p.date).sort();
    const ids=[...new Set(limpios.map(p=>p.employeeId))];
    const nombres={};
    (meta.trabajadores||[]).forEach(t=>{nombres[t.id]=t.nombre});
    return {
      meta,
      plans:limpios,
      desde:meta.desde||fechas[0],
      hasta:meta.hasta||fechas[fechas.length-1],
      trabajadores:ids.sort().map(id=>({id,nombre:nombres[id]||id}))
    };
  }

  // ------------------------------------------------------------------ cálculo de la importación
  function mapeoActual(){
    const mapeo={};
    document.querySelectorAll('#rolImportMap select[data-rol]').forEach(sel=>{mapeo[sel.dataset.rol]=sel.value});
    return mapeo;
  }

  function calcular(){
    const mapeo=mapeoActual();
    const desde=$('rolImportFrom').value,hasta=$('rolImportTo').value;
    const reemplazar=$('rolImportReplace').checked;
    const resumen={escribir:[],nuevos:0,cambian:0,iguales:0,excepciones:0,cerrados:0,ocupados:0,conflictos:[],error:''};
    const usados=Object.values(mapeo).filter(Boolean);
    const repetido=usados.find((id,k)=>usados.indexOf(id)!==k);
    if(repetido){
      resumen.error=`${window.EmployeeModule?.find?.(repetido)?.name||'Un trabajador'} está asignado a dos filas del rol.`;
      return resumen;
    }
    if(!usados.length){resumen.error='Asigna al menos un trabajador del rol.';return resumen}
    if(!desde||!hasta||desde>hasta){resumen.error='Rango de fechas inválido.';return resumen}
    const planes=new Map((window.PlanningModule?.getAll?.()||[]).map(p=>[p.employeeId+'|'+p.date,p]));
    const ausencias=(window.state?.absences)||[];
    const mesCerrado={};
    const cerrado=prefijo=>{
      if(!(prefijo in mesCerrado))mesCerrado[prefijo]=typeof isClosed==='function'&&isClosed(prefijo);
      return mesCerrado[prefijo];
    };
    paquete.plans.forEach(p=>{
      const empleado=mapeo[p.employeeId];
      if(!empleado||p.date<desde||p.date>hasta)return;
      if(cerrado(p.date.slice(0,7))){resumen.cerrados++;return}
      const actual=planes.get(empleado+'|'+p.date);
      const ausente=ausencias.find(a=>a.employeeId===empleado&&p.date>=a.from&&p.date<=a.to);
      if(actual&&EXCEPCIONES.includes(actual.code)){
        resumen.excepciones++;
        if(p.code!=='D'&&resumen.conflictos.length<6)resumen.conflictos.push({empleado,fecha:p.date,code:p.code,motivo:actual.code});
        return;
      }
      if(ausente&&p.code!=='D'&&resumen.conflictos.length<6){
        resumen.conflictos.push({empleado,fecha:p.date,code:p.code,motivo:ausente.type||'Ausencia'});
      }
      if(actual&&!reemplazar){resumen.ocupados++;return}
      if(actual&&actual.code===p.code){resumen.iguales++;return}
      if(actual)resumen.cambian++;else resumen.nuevos++;
      resumen.escribir.push({employeeId:empleado,date:p.date,code:p.code});
    });
    return resumen;
  }

  // ------------------------------------------------------------------ interfaz
  function asegurarModal(){
    if($('rolImportModal'))return;
    const modal=document.createElement('div');
    modal.className='modal';
    modal.id='rolImportModal';
    modal.innerHTML=`
      <div class="modal-card rol-import-card">
        <div class="modal-head"><h3>Importar rol de turnos</h3><button class="close" type="button" data-rol-close>×</button></div>
        <p class="rol-import-intro">Carga el archivo <b>shiftcontrol_plans.json</b> que genera el planificador de turnos. Los turnos quedan en esta planificación como A, B, C y Descanso, y se pueden editar como cualquier otro.</p>
        <label class="rol-import-drop" for="rolImportFile">
          <input type="file" id="rolImportFile" accept=".json,application/json">
          <span class="rol-import-drop-icon">⇪</span>
          <span><strong id="rolImportFileName">Elegir archivo del planificador</strong><small>shiftcontrol_plans.json · plan anual o replanificación</small></span>
        </label>
        <div id="rolImportError" class="rol-import-error" hidden></div>
        <div id="rolImportBody" hidden>
          <div id="rolImportInfo" class="rol-import-info"></div>
          <div class="rol-import-section">
            <div class="rol-import-section-head"><h4>1. Trabajadores</h4><span>A quién corresponde cada fila del rol</span></div>
            <div id="rolImportMap" class="rol-import-map"></div>
          </div>
          <div class="rol-import-section">
            <div class="rol-import-section-head"><h4>2. Período</h4><span>Solo se escribe dentro de este rango</span></div>
            <div class="form-grid">
              <div class="form-group"><label for="rolImportFrom">Desde</label><input class="field" type="date" id="rolImportFrom"></div>
              <div class="form-group"><label for="rolImportTo">Hasta</label><input class="field" type="date" id="rolImportTo"></div>
              <div class="form-group full"><label class="rol-import-check"><input type="checkbox" id="rolImportReplace" checked> Reemplazar turnos ya planificados en esos días</label></div>
              <div class="form-group full"><label class="rol-import-check"><input type="checkbox" checked disabled> Se mantienen siempre las licencias, vacaciones, permisos y ausencias ya registradas, y los meses cerrados</label></div>
            </div>
          </div>
          <div class="rol-import-section">
            <div class="rol-import-section-head"><h4>3. Vista previa</h4><span id="rolImportPreviewLabel"></span></div>
            <div id="rolImportSummary" class="rol-import-summary"></div>
            <div class="rol-import-preview-shell"><div id="rolImportPreview" class="rol-import-preview"></div></div>
            <div id="rolImportConflicts"></div>
          </div>
        </div>
        <div class="actions rol-import-actions">
          <button class="btn" type="button" data-rol-close>Cancelar</button>
          <button class="btn primary" type="button" id="rolImportApply" disabled>Importar rol</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelectorAll('[data-rol-close]').forEach(b=>b.addEventListener('click',cerrar));
    $('rolImportFile').addEventListener('change',leerArchivo);
    ['rolImportFrom','rolImportTo','rolImportReplace'].forEach(id=>$(id).addEventListener('change',refrescar));
    $('rolImportApply').addEventListener('click',importar);
  }

  function cerrar(){
    if(typeof closeModal==='function')closeModal('rolImportModal');
    else $('rolImportModal')?.classList.remove('open');
  }

  function mostrarError(texto){
    const box=$('rolImportError');
    box.textContent=texto||'';
    box.hidden=!texto;
  }

  function leerArchivo(event){
    const archivo=event.target.files&&event.target.files[0];
    if(!archivo)return;
    $('rolImportFileName').textContent=archivo.name;
    const lector=new FileReader();
    lector.onload=()=>{
      try{
        paquete=interpretar(String(lector.result||''));
        mostrarError('');
        pintarPaquete();
      }catch(error){
        paquete=null;
        $('rolImportBody').hidden=true;
        $('rolImportApply').disabled=true;
        mostrarError(error.message);
      }
    };
    lector.onerror=()=>mostrarError('No se pudo leer el archivo.');
    lector.readAsText(archivo);
  }

  function pintarPaquete(){
    const m=paquete.meta,a=m.auditoria;
    const chipLegal=a
      ?(a.incumplimientos===0
        ?`<span class="rol-chip ok">✓ 0 incumplimientos legales</span>`
        :`<span class="rol-chip bad">${a.incumplimientos} incumplimiento(s) legal(es)</span>`)
      :`<span class="rol-chip warn">Sin revisión legal adjunta</span>`;
    $('rolImportInfo').innerHTML=`
      <div><span class="rol-import-kicker">${esc(m.origen||'Rol de turnos')}</span>
      <strong>${fechaCorta(paquete.desde)} – ${fechaCorta(paquete.hasta)}</strong>
      <small>${paquete.trabajadores.length} trabajadores · ${paquete.plans.length.toLocaleString('es-CL')} días${m.generado?` · generado ${esc(String(m.generado).replace('T',' ').slice(0,16))}`:''}</small></div>
      <div class="rol-import-chips">${chipLegal}${a&&a.alertas?`<span class="rol-chip warn">${a.alertas} alertas</span>`:''}${a&&a.incumplimientos_ocurridos?`<span class="rol-chip warn">${a.incumplimientos_ocurridos} ya ocurridos antes del corte</span>`:''}</div>`;

    const empleados=empleadosDisponibles();
    const guardado=leerMapeo();
    const tomados=new Set();
    const sugerir=t=>{
      const candidatos=[guardado[t.id],t.id].filter(Boolean);
      let hit=candidatos.map(id=>empleados.find(e=>e.id===id)).find(Boolean);
      if(!hit&&t.nombre)hit=empleados.find(e=>norm(e.name)===norm(t.nombre));
      return hit&&!tomados.has(hit.id)?hit.id:'';
    };
    $('rolImportMap').innerHTML=paquete.trabajadores.map(t=>{
      const elegido=sugerir(t);
      if(elegido)tomados.add(elegido);
      const opciones=`<option value="">— No importar —</option>`+empleados.map(e=>
        `<option value="${esc(e.id)}"${e.id===elegido?' selected':''}>${esc(e.name)}${e.area?` · ${esc(e.area)}`:''}</option>`).join('');
      return `<div class="rol-import-map-row"><span class="rol-import-id">${esc(t.id)}</span>
        <span class="rol-import-name">${esc(t.nombre)}</span>
        <select class="select" data-rol="${esc(t.id)}" aria-label="Trabajador para ${esc(t.id)}">${opciones}</select></div>`;
    }).join('')+(empleados.length?'':`<div class="notice">No hay trabajadores activos. Agrégalos en el módulo Trabajadores.</div>`);
    $('rolImportMap').querySelectorAll('select').forEach(sel=>sel.addEventListener('change',refrescar));

    $('rolImportFrom').value=paquete.desde;
    $('rolImportTo').value=paquete.hasta;
    $('rolImportFrom').min=$('rolImportTo').min=paquete.desde;
    $('rolImportFrom').max=$('rolImportTo').max=paquete.hasta;
    $('rolImportBody').hidden=false;
    refrescar();
  }

  function refrescar(){
    if(!paquete)return;
    const r=calcular();
    const total=r.escribir.length;
    $('rolImportApply').disabled=!!r.error||!total;
    $('rolImportApply').textContent=total?`Importar ${total.toLocaleString('es-CL')} días`:'Importar rol';
    if(r.error){
      $('rolImportSummary').innerHTML=`<div class="rol-import-error">${esc(r.error)}</div>`;
      $('rolImportPreview').innerHTML='';
      $('rolImportConflicts').innerHTML='';
      $('rolImportPreviewLabel').textContent='';
      return;
    }
    const caja=(n,t,cls='')=>`<div class="rol-import-stat ${cls}"><strong>${n.toLocaleString('es-CL')}</strong><span>${t}</span></div>`;
    $('rolImportSummary').innerHTML=
      caja(r.nuevos,'días nuevos')+caja(r.cambian,'turnos que cambian',r.cambian?'warn':'')+caja(r.iguales,'ya estaban iguales')
      +caja(r.excepciones,'licencias y permisos que se mantienen')
      +(r.ocupados?caja(r.ocupados,'días ya planificados que no se tocan'):'')
      +(r.cerrados?caja(r.cerrados,'días en meses cerrados (se omiten)','warn'):'');
    pintarVistaPrevia();
    $('rolImportConflicts').innerHTML=r.conflictos.length
      ?`<div class="rol-import-warning"><strong>Revisa estos días:</strong> el rol asigna turno a alguien que tiene una licencia, permiso o ausencia registrada. Conviene replanificar con esas ausencias.<ul>${
        r.conflictos.map(c=>`<li>${esc(window.EmployeeModule?.find?.(c.empleado)?.name||c.empleado)} · ${fechaCorta(c.fecha)} · turno ${esc(c.code)} · ${esc(c.motivo)}</li>`).join('')}</ul></div>`
      :'';
  }

  function pintarVistaPrevia(){
    const mapeo=mapeoActual();
    const desde=$('rolImportFrom').value;
    const dias=[];
    const inicio=new Date(desde+'T12:00:00');
    for(let k=0;k<14;k++){const f=new Date(inicio);f.setDate(inicio.getDate()+k);dias.push(f)}
    const iso=f=>`${f.getFullYear()}-${String(f.getMonth()+1).padStart(2,'0')}-${String(f.getDate()).padStart(2,'0')}`;
    const porClave=new Map(paquete.plans.map(p=>[p.employeeId+'|'+p.date,p.code]));
    $('rolImportPreviewLabel').textContent=`Primeros 14 días desde el ${fechaCorta(desde)}`;
    let html=`<div class="rol-pv-row rol-pv-head"><div class="rol-pv-name">Trabajador</div>${dias.map(f=>
      `<div class="${f.getDay()===0?'rol-pv-sun':''}">${f.getDate()}<small>${['D','L','M','X','J','V','S'][f.getDay()]}</small></div>`).join('')}</div>`;
    paquete.trabajadores.forEach(t=>{
      const emp=mapeo[t.id]&&window.EmployeeModule?.find?.(mapeo[t.id]);
      if(!emp)return;
      html+=`<div class="rol-pv-row"><div class="rol-pv-name"><span class="avatar">${esc(typeof initials==='function'?initials(emp.name):emp.name.slice(0,2))}</span><span>${esc(emp.name)}</span></div>${dias.map(f=>{
        const code=porClave.get(t.id+'|'+iso(f));
        return `<div>${code&&code!=='D'?`<span class="cal-dot plan-${code}">${code}</span>`:code==='D'?'<span class="rol-pv-rest">·</span>':''}</div>`;
      }).join('')}</div>`;
    });
    $('rolImportPreview').innerHTML=html;
  }

  function importar(){
    if(!paquete)return;
    if(typeof requireAppPermission==='function'&&!requireAppPermission('planning.manage'))return;
    const r=calcular();
    if(r.error||!r.escribir.length)return;
    const mapeo=mapeoActual();
    const n=r.escribir.length;
    if(!confirm(`¿Importar ${n.toLocaleString('es-CL')} días del rol (${fechaCorta($('rolImportFrom').value)} – ${fechaCorta($('rolImportTo').value)})? Se puede deshacer con «Deshacer».`))return;
    if(typeof snapshot==='function')snapshot();
    window.PlanningModule.upsertMany(r.escribir,{save:false});
    guardarMapeo({...leerMapeo(),...mapeo});
    if(typeof log==='function'){
      log(`Rol importado (${paquete.meta.origen||'planificador'}): ${n} días entre ${$('rolImportFrom').value} y ${$('rolImportTo').value}`);
    }
    if(typeof save==='function')save();
    const primero=r.escribir.map(p=>p.date).sort()[0];
    const mes=$('planMonth'),anio=$('planYear');
    if(primero&&mes&&anio){
      const [y,m]=primero.split('-');
      if(![...anio.options].some(o=>o.value===y))anio.insertAdjacentHTML('beforeend',`<option value="${y}">${y}</option>`);
      anio.value=y;mes.value=m;
    }
    cerrar();
    if(typeof renderAll==='function')renderAll();
    if(typeof toast==='function')toast(`${n.toLocaleString('es-CL')} días importados`);
  }

  function open(){
    if(typeof requireAppPermission==='function'&&!requireAppPermission('planning.manage'))return;
    if(!window.PlanningModule?.upsertMany){alert('El módulo de planificación no está disponible.');return}
    asegurarModal();
    paquete=null;
    $('rolImportFile').value='';
    $('rolImportFileName').textContent='Elegir archivo del planificador';
    $('rolImportBody').hidden=true;
    $('rolImportApply').disabled=true;
    $('rolImportApply').textContent='Importar rol';
    mostrarError('');
    if(typeof openModal==='function')openModal('rolImportModal');
    else $('rolImportModal').classList.add('open');
  }

  window.RolImport={open,_interpretar:interpretar};
})();
