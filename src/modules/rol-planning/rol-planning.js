(function(){
'use strict';

// Pantalla «Planificación rol»: genera el rol anual de turnos rotativos 24/7 (M 07-15, T 15-23, N 23-07) y lo revisa
// contra la ley laboral chilena. Es una herramienta aparte de la Planificación mensual: no toca los turnos hasta que se
// presiona «Guardar en Planificación», y entonces escribe con PlanningModule (un solo guardado, se puede deshacer).
// Todo corre en el navegador; el cálculo y la revisión legal están en rol-planning-calc.js.

const PREFS_KEY='shiftcontrol.rolPlanning.prefs';
const MESES=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const DIAS=['L','M','M','J','V','S','D'];
const EXCEPCIONES=['L','V','P','X'];
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>(Math.round((Number(n)||0)*10)/10).toLocaleString('es-CL');
const dmy=iso=>String(iso||'').split('-').reverse().join('-');
const Calc=()=>window.RolPlanningCalc;
const pad=n=>String(n).padStart(2,'0');
const diasMes=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
const hoy=new Date();

const S={anio:hoy.getMonth()>=9?hoy.getFullYear()+1:hoy.getFullYear(),desdeMes:1,minimos:null,sel:null,horas:{},
  busy:false,progreso:0,resultado:null,entrada:null,mes:1,error:'',filtro:'',guardado:null};

function loadPrefs(){
  try{
    const p=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}');
    if(p.minimos&&p.minimos.habil&&p.minimos.festivo)S.minimos=p.minimos;
    if(Array.isArray(p.sel))S.sel=p.sel;
    if(p.horas&&typeof p.horas==='object')S.horas=p.horas;
  }catch(_){}
  if(!S.minimos)S.minimos=JSON.parse(JSON.stringify(Calc().DEFAULTS.minimos));
}
function savePrefs(){try{localStorage.setItem(PREFS_KEY,JSON.stringify({minimos:S.minimos,sel:S.sel,horas:S.horas}))}catch(_){}}

/* ------------------------------------------------------------ datos de la app */
const appState=()=>window.ShiftControlState?.get?.()||window.state||{};
function empleados(){
  const list=typeof window.EmployeeModule?.getAll==='function'?window.EmployeeModule.getAll():(appState().employees||[]);
  return list.filter(e=>e.active!==false).sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
}
function seleccion(){
  const emps=empleados();
  if(!S.sel){
    const isla=emps.filter(e=>String(e.area||'').toLowerCase()==='isla');
    S.sel=(isla.length?isla:emps).map(e=>e.id);
  }
  return emps.filter(e=>S.sel.includes(e.id));
}
const horasDe=id=>Number(S.horas[id])||37.5;
const cerrado=prefijo=>typeof window.isClosed==='function'&&window.isClosed(prefijo);

// Arma la entrada del cálculo con lo que ya está en la aplicación: turnos anteriores (para empalmar), ausencias y feriados.
function armarEntrada(){
  const C=Calc(),st=appState();
  const emps=seleccion();
  const desde=`${S.anio}-${pad(S.desdeMes)}-01`;
  const ids=new Set(emps.map(e=>e.id));
  const planes=(typeof window.PlanningModule?.getAll==='function'?window.PlanningModule.getAll():(st.plans||[])).filter(p=>ids.has(p.employeeId));
  const {historia,conocidos,ausencias}=C.desdePlanes(planes);
  const previo={};                              // lo que ya está planificado desde `desde`: se cambia lo menos posible
  Object.entries(historia).forEach(([id,h])=>Object.keys(h).forEach(iso=>{if(iso>=desde){(previo[id]=previo[id]||{})[iso]=h[iso];delete h[iso]}}));
  (st.absences||[]).forEach(a=>{
    if(!ids.has(a.employeeId)||!a.from)return;
    const fin=a.to||a.from;
    for(let d=new Date(a.from+'T12:00:00Z');d.toISOString().slice(0,10)<=fin;d.setUTCDate(d.getUTCDate()+1)){
      (ausencias[a.employeeId]=ausencias[a.employeeId]||new Set()).add(d.toISOString().slice(0,10));
    }
  });
  const feriadosExtra={};
  (st.holidays||[]).forEach(h=>{if(h&&/^\d{4}-\d{2}-\d{2}$/.test(h.date||''))feriadosExtra[h.date]=h.name||'Feriado registrado'});
  return {anio:S.anio,desde,minimos:S.minimos,feriadosExtra,historia,conocidos,ausencias,previo,
    trabajadores:emps.map(e=>({id:e.id,nombre:e.name,inicio:/^\d{4}-\d{2}-\d{2}$/.test(e.start||'')?e.start:null,horas:horasDe(e.id)}))};
}

/* ------------------------------------------------------------ generar */
function generar(){
  if(S.busy)return;
  const emps=seleccion();
  if(emps.length<2){S.error='Elige al menos dos trabajadores.';render();return}
  S.error='';S.busy=true;S.progreso=0;S.resultado=null;S.guardado=null;
  render();
  let g;
  try{S.entrada=armarEntrada();g=Calc().crearGenerador(S.entrada,{intentos:40})}
  catch(e){S.busy=false;S.error=e.message||String(e);render();return}
  const tick=()=>{
    let p;
    try{p=g.paso(2)}catch(e){S.busy=false;S.error=e.message||String(e);render();return}
    S.progreso=p.hechos/p.total;
    const bar=$('rolpBar');if(bar)bar.style.width=Math.round(S.progreso*100)+'%';
    if(!p.listo){setTimeout(tick,0);return}
    S.resultado=g.resultado();S.busy=false;S.mes=S.desdeMes;
    render();
  };
  setTimeout(tick,30);
}

/* ------------------------------------------------------------ guardar */
function planesAGuardar(){
  const r=S.resultado,e=S.entrada;
  const C=Calc();
  const lista=C.aPlanes(r.rol,e.trabajadores,e.desde,`${S.anio}-12-31`,e.ausencias);
  const actuales=new Map((window.PlanningModule?.getAll?.()||[]).map(p=>[p.employeeId+'|'+p.date,p]));
  const out={escribir:[],cerrados:0,excepciones:0,iguales:0,cambian:0,nuevos:0};
  lista.forEach(p=>{
    if(cerrado(p.date.slice(0,7))){out.cerrados++;return}
    const a=actuales.get(p.employeeId+'|'+p.date);
    if(a&&EXCEPCIONES.includes(a.code)){out.excepciones++;return}
    if(a&&a.code===p.code){out.iguales++;return}
    if(a)out.cambian++;else out.nuevos++;
    out.escribir.push(p);
  });
  return out;
}
function guardar(){
  const r=S.resultado;
  if(!r||!r.ok)return;
  if(typeof window.requireAppPermission==='function'&&!window.requireAppPermission('planning.manage'))return;
  if(!window.PlanningModule?.upsertMany){alert('El módulo de planificación no está disponible.');return}
  const g=planesAGuardar();
  if(!g.escribir.length){alert('La Planificación ya tiene exactamente este rol.');return}
  const partes=[`${g.nuevos.toLocaleString('es-CL')} días nuevos`,`${g.cambian.toLocaleString('es-CL')} cambian`];
  if(g.excepciones)partes.push(`${g.excepciones} con licencia/vacaciones/permiso se mantienen`);
  if(g.cerrados)partes.push(`${g.cerrados} en meses cerrados no se tocan`);
  if(!confirm(`¿Guardar el rol en la Planificación desde el ${dmy(S.entrada.desde)} hasta el 31-12-${S.anio}?\n\n${partes.join(' · ')}\n\nSe puede deshacer con «Deshacer».`))return;
  if(typeof window.snapshot==='function')window.snapshot();
  window.PlanningModule.upsertMany(g.escribir,{save:false});
  if(typeof window.log==='function')window.log(`Planificación rol: ${g.escribir.length} días guardados desde ${S.entrada.desde} (${S.entrada.trabajadores.length} trabajadores, 0 incumplimientos legales)`);
  if(typeof window.save==='function')window.save();
  S.guardado={n:g.escribir.length,cuando:new Date()};
  if(typeof window.renderAll==='function')window.renderAll();
  if(typeof window.toast==='function')window.toast(`${g.escribir.length.toLocaleString('es-CL')} días guardados en Planificación`);
  render();
}
function irAPlanificacion(){
  const mes=$('planMonth'),anio=$('planYear');
  if(mes&&anio){
    const y=String(S.anio);
    if(![...anio.options].some(o=>o.value===y))anio.insertAdjacentHTML('beforeend',`<option value="${y}">${y}</option>`);
    anio.value=y;mes.value=pad(S.mes);
  }
  if(typeof window.showView==='function')window.showView('planning');
}

/* ------------------------------------------------------------ vista */
function vistaConfig(){
  const emps=empleados(),sel=new Set(seleccion().map(e=>e.id));
  const anios=[hoy.getFullYear(),hoy.getFullYear()+1,hoy.getFullYear()+2];
  const num=(tipo,s)=>`<input type="number" min="0" max="6" step="1" value="${esc(S.minimos[tipo][s])}" data-min="${tipo}.${s}" aria-label="Mínimo ${s} ${tipo}">`;
  const filtro=S.filtro.toLowerCase();
  const filas=emps.filter(e=>!filtro||String(e.name).toLowerCase().includes(filtro)||String(e.area||'').toLowerCase().includes(filtro)).map(e=>`
    <label class="rolp-emp ${sel.has(e.id)?'on':''}">
      <input type="checkbox" data-emp="${esc(e.id)}" ${sel.has(e.id)?'checked':''}>
      <span class="rolp-av">${esc(String(e.name||'?').split(/\s+/).map(x=>x[0]).slice(0,2).join('').toUpperCase())}</span>
      <span class="rolp-en"><b>${esc(e.name)}</b><small>${esc(e.area||'Sin área')} · ${e.start?'ingreso '+dmy(e.start):'<em>sin fecha de ingreso</em>'}</small></span>
      <span class="rolp-h"><input type="number" min="5" max="45" step="0.5" value="${esc(horasDe(e.id))}" data-horas="${esc(e.id)}" aria-label="Horas pactadas de ${esc(e.name)}"><small>h/sem</small></span>
    </label>`).join('');
  return `
  <div class="rolp-card rolp-cfg">
    <div class="rolp-row">
      <label class="rolp-f"><span>Año</span><select data-cfg="anio">${anios.map(y=>`<option ${y===S.anio?'selected':''}>${y}</option>`).join('')}</select></label>
      <label class="rolp-f"><span>Planificar desde</span><select data-cfg="desde">${MESES.map((m,i)=>`<option value="${i+1}" ${i+1===S.desdeMes?'selected':''}>${i===0?'Enero (año completo)':m}</option>`).join('')}</select>
        <small>${S.desdeMes>1?'Lo anterior se toma de la Planificación tal como está (lo ya ocurrido no cambia).':'Empalma con los turnos de diciembre que estén en la Planificación.'}</small></label>
      <div class="rolp-f rolp-min"><span>Dotación mínima por turno</span>
        <div class="rolp-mt"><i></i><b>M</b><b>T</b><b>N</b>
          <em>Lunes a sábado</em>${num('habil','M')}${num('habil','T')}${num('habil','N')}
          <em>Domingo y festivo</em>${num('festivo','M')}${num('festivo','T')}${num('festivo','N')}</div>
        <small>La noche cuenta como del día en que termina.</small></div>
    </div>
    <div class="rolp-sh"><h3>Trabajadores del rol <em>${sel.size} de ${emps.length}</em></h3>
      <div class="rolp-acts"><input type="search" class="rolp-search" placeholder="Buscar" value="${esc(S.filtro)}" data-cfg="filtro">
        <button class="rolp-btn sm" data-act="todos">Todos</button><button class="rolp-btn sm" data-act="ninguno">Ninguno</button></div></div>
    <div class="rolp-emps">${filas||'<div class="rolp-empty">No hay trabajadores activos.</div>'}</div>
    ${(()=>{const c=MESES.map((m,i)=>i+1>=S.desdeMes&&cerrado(`${S.anio}-${pad(i+1)}`)?m:'').filter(Boolean);
      return c.length?`<p class="rolp-warn">${c.join(', ')} ${S.anio} ${c.length>1?'están cerrados':'está cerrado'}: no se guardará ahí. Conviene planificar desde el primer mes abierto para que el rol empalme con lo registrado.</p>`:''})()}
    ${S.error?`<p class="rolp-err">${esc(S.error)}</p>`:''}
    <div class="rolp-go">
      <button class="rolp-btn pri" data-act="generar" ${S.busy?'disabled':''}>${S.busy?'Generando…':S.resultado?'Volver a generar':'Generar rol'}</button>
      ${S.busy?`<div class="rolp-prog"><i id="rolpBar" style="width:${Math.round(S.progreso*100)}%"></i></div>`:'<small>Prueba varias combinaciones y se queda con la mejor que cumple todas las reglas. Tarda unos segundos.</small>'}
    </div>
  </div>`;
}

function vistaResultado(){
  const r=S.resultado;
  if(!r)return '';
  const e=S.entrada,C=Calc();
  if(!r.rol){
    const c=r.cotas;
    return `<div class="rolp-card rolp-bad"><h3>No cabe un rol legal con estos datos</h3>
      <p>${esc(r.motivo)}. No se entrega un rol que incumpla la ley.</p>
      ${r.bloqueos?.length?`<p>Lo que más lo impide: <b>${r.bloqueos.map(esc).join(', ')}</b>.</p>`:''}
      <p>Cada persona puede trabajar como máximo ${c.trabajables} domingos al año (2 libres al mes + 7 adicionales). Con esta dotación mínima se necesitan al menos <b>${c.minimo}</b> trabajadores y hay ${e.trabajadores.length}${c.minimo<=e.trabajadores.length?' (alcanza en número, pero las ausencias, feriados o el empalme con lo anterior lo traban)':''}.</p>
      <p>Opciones: sumar trabajadores, bajar la dotación mínima o revisar ausencias.</p></div>`;
  }
  const inc=r.hallazgos.filter(h=>h.estado==='INCUMPLE'&&h.momento==='plan');
  const ocurridos=r.hallazgos.filter(h=>h.estado==='INCUMPLE'&&h.momento==='ocurrido');
  const alertas=r.hallazgos.filter(h=>h.estado==='ALERTA');
  const oks=r.hallazgos.filter(h=>h.estado==='OK');
  // KPIs
  const desde=e.desde,hasta=`${S.anio}-12-31`;
  let turnos=0;Object.entries(r.rol).forEach(([k])=>{const d=k.split('|')[1];if(d>=desde&&d<=hasta)turnos++});
  const semanas=(Date.parse(hasta)-Date.parse(desde))/864e5/7+1/7;
  const horasProm=turnos*7.5/e.trabajadores.length/semanas;
  const unaPersona=alertas.filter(h=>h.regla.startsWith('Colación')).length;
  const plan=C.aPlanes(r.rol,e.trabajadores,`${S.anio}-${pad(S.mes)}-01`,`${S.anio}-${pad(S.mes)}-${diasMes(S.anio,S.mes)}`,e.ausencias);
  const porClave=new Map(plan.map(p=>[p.employeeId+'|'+p.date,p.code]));
  const nd=diasMes(S.anio,S.mes);
  const fer=C.feriadosLegales(S.anio);Object.assign(fer,e.feriadosExtra||{});
  const cab=[...Array(nd)].map((_,i)=>{
    const iso=`${S.anio}-${pad(S.mes)}-${pad(i+1)}`,wd=(new Date(iso+'T12:00:00Z').getUTCDay()+6)%7;
    return `<div class="rolp-dh ${wd===6?'dom':''} ${fer[iso]?'fer':''} ${iso<desde?'pas':''}" title="${esc(fer[iso]||'')}"><small>${DIAS[wd]}</small>${i+1}</div>`;
  }).join('');
  const filas=e.trabajadores.map(t=>{
    let dias='';
    for(let i=1;i<=nd;i++){
      const iso=`${S.anio}-${pad(S.mes)}-${pad(i)}`,code=porClave.get(t.id+'|'+iso);
      const aus=e.ausencias[t.id]?.has(iso);
      dias+=`<div class="rolp-c ${iso<desde?'pas':''}">${aus&&!code?'<span class="rolp-aus" title="Ausencia registrada">—</span>':code&&code!=='D'?`<span class="cal-dot plan-${code}">${code}</span>`:'<span class="rolp-d">·</span>'}</div>`;
    }
    return `<div class="rolp-g-row"><div class="rolp-nm" title="${esc(t.nombre)}">${esc(t.nombre)}</div>${dias}</div>`;
  }).join('');
  const cobertura=['B','C','A'].map(code=>{
    let celdas='';
    for(let i=1;i<=nd;i++){
      const iso=`${S.anio}-${pad(S.mes)}-${pad(i)}`;
      const n=e.trabajadores.filter(t=>porClave.get(t.id+'|'+iso)===code).length;
      celdas+=`<div class="rolp-c rolp-cov ${n<=1?'uno':''}">${n}</div>`;
    }
    return `<div class="rolp-g-row cov"><div class="rolp-nm">${{B:'Mañana',C:'Tarde',A:'Noche (sale)'}[code]}</div>${celdas}</div>`;
  }).join('');
  // resumen por trabajador
  const resumen=e.trabajadores.map((t,i)=>{
    let n=0,m=0,tt=0;Object.entries(r.rol).forEach(([k,s])=>{const [id,d]=k.split('|');if(id!==t.id||d<desde||d>hasta)return;if(s==='N')n++;else if(s==='M')m++;else tt++});
    const b=oks.concat(r.hallazgos.filter(h=>h.regla.startsWith('7 domingos'))).find(h=>h.trabajador===t.id&&h.regla.startsWith('7 domingos'));
    return `<tr><td>${esc(t.nombre)}</td><td class="n">${m}</td><td class="n">${tt}</td><td class="n">${n}</td><td class="n">${r.cont.domingos[i]}</td><td class="n">${r.cont.festivos[i]}</td><td class="n">${fmt((m+tt+n)*7.5/semanas)}</td><td>${b?esc(b.detalle):'—'}</td></tr>`;
  }).join('');
  // revisión legal agrupada
  const grupos={};
  alertas.forEach(h=>{(grupos[h.regla]=grupos[h.regla]||{norma:h.norma,items:[]}).items.push(h)});
  const nombre=id=>e.trabajadores.find(t=>t.id===id)?.nombre||id;
  const detalle=items=>`<table>${items.slice(0,40).map(h=>`<tr><td>${esc(h.trabajador==='-'?'':nombre(h.trabajador))}</td><td>${esc(/^\d{4}-\d{2}-\d{2}$/.test(h.fecha)?dmy(h.fecha):h.fecha)}</td><td>${esc(h.detalle)}</td></tr>`).join('')}</table>${items.length>40?`<p class="rolp-more">y ${items.length-40} más</p>`:''}`;
  const g=r.ok?planesAGuardar():null;
  return `
  <div class="rolp-card ${r.ok?'rolp-ok':'rolp-bad'}">
    <div class="rolp-verd"><i></i><div><b>${r.ok?'Cumple la ley: 0 incumplimientos':`${inc.length} incumplimiento(s): este rol no se puede guardar`}</b>
    <small>Revisado por separado del generador: jornada semanal, 10 h diarias, descanso entre jornadas, 6 días seguidos, descanso semanal y compensatorios, 2 domingos al mes, 7 domingos adicionales al año, irrenunciables, ausencias y dotación.</small></div></div>
    ${ocurridos.length?`<p class="rolp-warn">${ocurridos.length} incumplimiento(s) en lo que ya está en la Planificación antes del ${dmy(desde)} (no se puede cambiar; se informa).</p>`:''}
    ${r.ok?`<div class="rolp-save">
      ${S.guardado?`<span class="rolp-saved">✓ ${S.guardado.n.toLocaleString('es-CL')} días guardados en Planificación</span><button class="rolp-btn" data-act="ir">Ver en Planificación</button>`
      :`<button class="rolp-btn pri" data-act="guardar" ${g.escribir.length?'':'disabled'}>Guardar en Planificación</button>
       <small>${g.escribir.length?`${g.nuevos.toLocaleString('es-CL')} días nuevos y ${g.cambian.toLocaleString('es-CL')} que cambian, del ${dmy(desde)} al 31-12-${S.anio}.`:'La Planificación ya tiene este rol.'}${g.excepciones?` Licencias, vacaciones y permisos ya cargados se mantienen (${g.excepciones}).`:''}${g.cerrados?` ${g.cerrados} días en meses cerrados no se tocan.`:''}</small>`}
    </div>`:''}
  </div>
  <div class="rolp-kpis">
    <div class="rolp-k"><span>Trabajadores</span><b>${e.trabajadores.length}</b><small>Mínimo con esta dotación: ${r.cotas.minimo}</small></div>
    <div class="rolp-k"><span>Turnos</span><b>${turnos.toLocaleString('es-CL')}</b><small>del ${dmy(desde)} al 31-12-${S.anio}</small></div>
    <div class="rolp-k"><span>Promedio semanal</span><b>${fmt(horasProm)} h</b><small>efectivas por persona (sin colación)</small></div>
    <div class="rolp-k"><span>Avisos</span><b>${alertas.length}</b><small>${unaPersona} turnos con una sola persona</small></div>
  </div>
  <div class="rolp-card">
    <div class="rolp-sh"><h3>${MESES[S.mes-1]} ${S.anio}</h3>
      <div class="rolp-acts"><button class="rolp-btn sm" data-act="mes-" ${S.mes<=1?'disabled':''} aria-label="Mes anterior">←</button>
      <select data-cfg="mes">${MESES.map((m,i)=>`<option value="${i+1}" ${i+1===S.mes?'selected':''}>${m}</option>`).join('')}</select>
      <button class="rolp-btn sm" data-act="mes+" ${S.mes>=12?'disabled':''} aria-label="Mes siguiente">→</button></div></div>
    <div class="rolp-leg"><span><span class="cal-dot plan-B">B</span>Mañana 07–15</span><span><span class="cal-dot plan-C">C</span>Tarde 15–23</span><span><span class="cal-dot plan-A">A</span>Noche 23–07 (se anota el día en que sale)</span><span><span class="rolp-d">·</span>Descanso</span><span><span class="rolp-aus">—</span>Ausencia</span></div>
    <div class="rolp-grid" style="--nd:${nd}"><div class="rolp-g-row head"><div class="rolp-nm"></div>${cab}</div>${filas}${cobertura}</div>
  </div>
  <div class="rolp-card">
    <div class="rolp-sh"><h3>Revisión legal</h3><small>${inc.length} incumplimientos · ${alertas.length} avisos · ${oks.length} verificaciones anuales OK</small></div>
    ${inc.length?`<div class="rolp-rev bad"><b>Incumplimientos</b>${detalle(inc)}</div>`:''}
    ${Object.entries(grupos).map(([regla,gr])=>`<details class="rolp-rev"><summary><b>${esc(regla)}</b><small>${esc(gr.norma)}</small><em>${gr.items.length}</em></summary>${detalle(gr.items)}</details>`).join('')||'<p class="rolp-empty">Sin avisos.</p>'}
    <p class="rolp-note">Los avisos no son incumplimientos. «Una sola persona» significa que durante su colación nadie atiende: con esta dotación los domingos no alcanza para dos por turno sin pasarse de los domingos permitidos. Para los feriados irrenunciables sin registro del año anterior, quien lo trabaje ahora debe tenerlo libre el próximo año.</p>
  </div>
  <div class="rolp-card">
    <div class="rolp-sh"><h3>Reparto por trabajador</h3><small>del ${dmy(desde)} al 31-12-${S.anio}</small></div>
    <div class="rolp-tw"><table class="rolp-t"><tr><th>Trabajador</th><th class="n">M</th><th class="n">T</th><th class="n">N</th><th class="n">Domingos</th><th class="n">Festivos</th><th class="n">h/sem</th><th>Art. 38 bis</th></tr>${resumen}</table></div>
  </div>`;
}

function render(){
  const root=$('rolPlanningRoot');
  if(!root||!Calc())return;
  const sc=window.scrollY;
  root.innerHTML=`
  <div class="rolp-head"><h1>Planificación rol</h1>
    <p>Genera el rol anual de turnos rotativos (mañana, tarde y noche) que cumple la ley laboral y la dotación mínima. Es aparte de la Planificación mensual: nada cambia allí hasta que presiones «Guardar en Planificación».</p></div>
  ${vistaConfig()}
  ${vistaResultado()}`;
  window.scrollTo(0,sc);
}

/* ------------------------------------------------------------ eventos */
function onClick(ev){
  const b=ev.target.closest('[data-act]');
  if(!b)return;
  const a=b.dataset.act;
  if(a==='generar')generar();
  else if(a==='guardar')guardar();
  else if(a==='ir')irAPlanificacion();
  else if(a==='todos'){S.sel=empleados().map(e=>e.id);savePrefs();render()}
  else if(a==='ninguno'){S.sel=[];savePrefs();render()}
  else if(a==='mes-'||a==='mes+'){S.mes=Math.min(12,Math.max(1,S.mes+(a==='mes+'?1:-1)));render()}
}
function onChange(ev){
  const t=ev.target;
  if(t.dataset.emp){
    const id=t.dataset.emp,set=new Set(seleccion().map(e=>e.id));
    if(t.checked)set.add(id);else set.delete(id);
    S.sel=[...set];savePrefs();render();
  }else if(t.dataset.horas){
    const v=Math.min(45,Math.max(5,Number(t.value)||37.5));S.horas[t.dataset.horas]=v;savePrefs();
  }else if(t.dataset.min){
    const [tipo,s]=t.dataset.min.split('.');S.minimos[tipo][s]=Math.min(6,Math.max(0,Math.round(Number(t.value)||0)));savePrefs();
  }else if(t.dataset.cfg==='anio'){S.anio=Number(t.value);S.resultado=null;render()}
  else if(t.dataset.cfg==='desde'){S.desdeMes=Number(t.value);S.resultado=null;render()}
  else if(t.dataset.cfg==='mes'){S.mes=Number(t.value);render()}
}
function onInput(ev){
  if(ev.target.dataset.cfg!=='filtro')return;
  S.filtro=ev.target.value;
  const pos=ev.target.selectionStart;
  render();
  const f=document.querySelector('#rolPlanningRoot .rolp-search');
  if(f){f.focus();try{f.setSelectionRange(pos,pos)}catch(_){}}
}

function init(){
  const section=$('rolPlanning');
  if(!section||!Calc())return;
  loadPrefs();
  section.addEventListener('click',onClick);
  section.addEventListener('change',onChange);
  section.addEventListener('input',onInput);
  let was=false;
  const sync=()=>{
    const active=section.classList.contains('active');
    if(active&&!was)render();
    was=active;
  };
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
  sync();
}
window.RolPlanningUI={init,render,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();
