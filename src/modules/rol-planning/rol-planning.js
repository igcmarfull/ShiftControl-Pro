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

const S={anio:hoy.getMonth()>=9?hoy.getFullYear()+1:hoy.getFullYear(),desdeMes:1,minimos:null,cantidad:null,puestos:null,horas:{},pacto:false,sinPacto:{},sabados:0,cortos:true,soloMes:false,unMes:false,
  busy:false,progreso:0,resultado:null,entrada:null,mes:1,error:'',guardado:null,rec:null,vista:'rol',sim:null};

function loadPrefs(){
  try{
    const p=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}');
    if(p.minimos&&p.minimos.habil&&p.minimos.festivo)S.minimos=p.minimos;
    if(Array.isArray(p.puestos))S.puestos=p.puestos.map(x=>typeof x==='string'?x:'');
    if(Number(p.cantidad)>=2)S.cantidad=Math.min(40,Math.round(Number(p.cantidad)));
    if(p.horas&&typeof p.horas==='object')S.horas=p.horas;
    S.pacto=p.pacto===true;
    if(p.sinPacto&&typeof p.sinPacto==='object')S.sinPacto=p.sinPacto;
    S.sabados=[1,2,3].includes(p.sabados)?p.sabados:0;
    S.cortos=p.cortos!==false;
    S.unMes=p.unMes===true;
  }catch(_){}
  if(!S.minimos)S.minimos=JSON.parse(JSON.stringify(Calc().DEFAULTS.minimos));
}
function savePrefs(){try{
  const prev=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}');
  localStorage.setItem(PREFS_KEY,JSON.stringify({minimos:S.minimos,cantidad:S.cantidad,puestos:S.puestos,horas:S.horas,pacto:S.pacto,sinPacto:S.sinPacto,sabados:S.sabados,cortos:S.cortos,unMes:S.unMes,...(prev.sim?{sim:prev.sim}:{})}));
}catch(_){}}

/* ------------------------------------------------------------ datos de la app */
const appState=()=>window.ShiftControlState?.get?.()||window.state||{};
function empleados(){
  const list=typeof window.EmployeeModule?.getAll==='function'?window.EmployeeModule.getAll():(appState().employees||[]);
  return list.filter(e=>e.active!==false).sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
}
const esIsla=e=>String(e.area||'').trim().toLowerCase()==='isla';
// Puestos del rol: la cantidad la elige el usuario; cada puesto lo ocupa un trabajador o queda «por contratar»
// (se planifica igual, para ver cómo quedaría, pero no se guarda).
function puestos(){
  const emps=empleados();
  const base=emps.filter(esIsla).length?emps.filter(esIsla):emps;
  if(!S.cantidad)S.cantidad=Math.max(2,base.length||12);
  if(!Array.isArray(S.puestos))S.puestos=[];
  S.puestos=S.puestos.map(id=>emps.some(e=>e.id===id)?id:'');
  while(S.puestos.length<S.cantidad){const libre=base.find(e=>!S.puestos.includes(e.id));S.puestos.push(libre?libre.id:'')}
  S.puestos.length=S.cantidad;
  return S.puestos.map((id,i)=>{
    const e=emps.find(x=>x.id===id);
    return e?{id:e.id,nombre:e.name,start:e.start,area:e.area,i}:{id:`__puesto${i+1}`,nombre:`Puesto ${i+1} (por contratar)`,vacante:true,i};
  });
}
const esVacante=id=>String(id).startsWith('__');
const horasDe=id=>Number(S.horas[id])||42;
const cerrado=prefijo=>typeof window.isClosed==='function'&&window.isClosed(prefijo);

// Arma la entrada del cálculo con lo que ya está en la aplicación: turnos anteriores (para empalmar), ausencias y feriados.
function armarEntrada(){
  const C=Calc(),st=appState();
  const ps=puestos();
  const desde=`${S.anio}-${pad(S.desdeMes)}-01`;
  const ids=new Set(ps.filter(p=>!p.vacante).map(p=>p.id));
  const planes=(typeof window.PlanningModule?.getAll==='function'?window.PlanningModule.getAll():(st.plans||[])).filter(p=>ids.has(p.employeeId));
  const {historia,conocidos,ausencias,cortos}=C.desdePlanes(planes);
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
  // puesto por contratar de hasta 20 h: part-time de sábado, domingo y festivos (art. 38 inc. 5)
  const fer={...C.feriadosLegales(S.anio),...C.feriadosLegales(S.anio+1),...feriadosExtra};
  ps.filter(p=>p.vacante&&horasDe(p.id)<=20).forEach(p=>{
    const dias=new Set();
    for(let d=new Date(Date.UTC(S.anio,0,1,12));d.toISOString().slice(0,10)<=`${S.anio+1}-01-01`;d.setUTCDate(d.getUTCDate()+1)){
      const iso=d.toISOString().slice(0,10);if(d.getUTCDay()>=1&&d.getUTCDay()<=5&&!fer[iso])dias.add(iso);
    }
    ausencias[p.id]=dias;
  });
  // «Armar solo un mes»: hasta el fin del mes de inicio y con los domingos al máximo que permite el mes
  const unMes=S.unMes?{hasta:`${S.anio}-${pad(S.desdeMes)}-${pad(diasMes(S.anio,S.desdeMes))}`,domingosAlMaximo:true}:{};
  return {anio:S.anio,desde,...unMes,minimos:S.minimos,pacto:S.pacto,sabados:S.sabados,turnosCortos:S.cortos,cortos,feriadosExtra,historia,conocidos,ausencias,previo,
    trabajadores:ps.map(p=>({id:p.id,nombre:p.nombre,inicio:/^\d{4}-\d{2}-\d{2}$/.test(p.start||'')?p.start:null,horas:horasDe(p.id),vacante:!!p.vacante,...(S.pacto&&S.sinPacto[p.id]?{pacto:false}:{})}))};
}

/* ------------------------------------------------------------ generar */
function generar(){
  if(S.busy)return;
  if(puestos().length<2){S.error='El rol necesita al menos dos personas.';render();return}
  S.error='';S.busy=true;S.progreso=0;S.resultado=null;S.guardado=null;S.rec=null;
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
    if(S.resultado.parcial&&!S.entrada.hasta)recomendar();
    render();
  };
  setTimeout(tick,30);
}
// No alcanza la gente: probar qué falta (más personas, part-time de fin de semana o menos dotación).
function recomendar(){
  const entrada=S.entrada;
  let rec;
  try{rec=Calc().crearRecomendador(entrada)}catch(e){S.rec={error:e.message||String(e)};return}
  S.rec={busy:true,avance:0,lista:null};
  const tick=()=>{
    if(S.entrada!==entrada)return;              // se volvió a generar: abandonar
    let p;
    try{p=rec.paso()}catch(e){S.rec={error:e.message||String(e)};render();return}
    S.rec.avance=p.avance;
    const bar=$('rolpRecBar');if(bar)bar.style.width=Math.round(p.avance*100)+'%';
    if(!p.listo){setTimeout(tick,0);return}
    S.rec={busy:false,lista:rec.resultado()};
    render();
  };
  setTimeout(tick,30);
}

/* ------------------------------------------------------------ guardar */
function planesAGuardar(){
  const r=S.resultado,e=S.entrada;
  const C=Calc();
  const mes=`${S.anio}-${pad(S.mes)}`;
  const lista=C.aPlanes(r.rol,e.trabajadores.filter(t=>!esVacante(t.id)),e.desde,e.hasta||`${S.anio}-12-31`,e.ausencias,r.cortos||{})
    .filter(p=>e.hasta||!S.soloMes||p.date.slice(0,7)===mes);
  const actuales=new Map((window.PlanningModule?.getAll?.()||[]).map(p=>[p.employeeId+'|'+p.date,p]));
  const out={escribir:[],cerrados:0,excepciones:0,iguales:0,cambian:0,nuevos:0};
  lista.forEach(p=>{
    if(cerrado(p.date.slice(0,7))){out.cerrados++;return}
    const a=actuales.get(p.employeeId+'|'+p.date);
    if(a&&EXCEPCIONES.includes(a.code)){out.excepciones++;return}
    if(a&&a.code===p.code&&(a.horario||'')===(p.horario||'')){out.iguales++;return}
    if(a)out.cambian++;else out.nuevos++;
    if(a&&a.horario&&!p.horario)p.horario=undefined;   // vuelve a ser turno normal: se borra el horario corto
    out.escribir.push(p);
  });
  return out;
}
function guardar(){
  const r=S.resultado;
  if(!r||!r.legal)return;
  if(typeof window.requireAppPermission==='function'&&!window.requireAppPermission('planning.manage'))return;
  if(!window.PlanningModule?.upsertMany){alert('El módulo de planificación no está disponible.');return}
  const g=planesAGuardar();
  if(!g.escribir.length){alert('La Planificación ya tiene exactamente este rol.');return}
  const partes=[`${g.nuevos.toLocaleString('es-CL')} días nuevos`,`${g.cambian.toLocaleString('es-CL')} cambian`];
  if(g.excepciones)partes.push(`${g.excepciones} con licencia/vacaciones/permiso se mantienen`);
  if(g.cerrados)partes.push(`${g.cerrados} en meses cerrados no se tocan`);
  if(r.parcial)partes.push(`OJO: quedan ${r.faltan} turnos sin cubrir (faltan personas)`);
  const vac=S.entrada.trabajadores.filter(t=>esVacante(t.id)).length;
  if(vac)partes.push(`${vac} puesto(s) por contratar no se guardan: sus turnos quedan sin persona`);
  if(!confirm(`¿Guardar el rol en la Planificación ${S.entrada.hasta?`de ${MESES[Number(S.entrada.hasta.slice(5,7))-1].toLowerCase()} ${S.anio}`:S.soloMes?`solo de ${MESES[S.mes-1].toLowerCase()} ${S.anio}`:`desde el ${dmy(S.entrada.desde)} hasta el 31-12-${S.anio}`}?\n\n${partes.join(' · ')}\n\nSe puede deshacer con «Deshacer».`))return;
  if(typeof window.snapshot==='function')window.snapshot();
  window.PlanningModule.upsertMany(g.escribir,{save:false});
  if(typeof window.log==='function')window.log(`Planificación rol: ${g.escribir.length} días guardados desde ${S.entrada.desde} (${S.entrada.trabajadores.length} trabajadores, 0 incumplimientos legales${r.parcial?`, ${r.faltan} turnos sin cubrir`:''})`);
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
  if(typeof window.renderPlanning==='function')window.renderPlanning();   // la grilla, en el mes elegido
}

/* ------------------------------------------------------------ vista */
function vistaConfig(){
  const emps=empleados(),ps=puestos();
  const anios=[hoy.getFullYear(),hoy.getFullYear()+1,hoy.getFullYear()+2];
  const num=(tipo,s)=>`<input type="number" min="0" max="6" step="1" value="${esc(S.minimos[tipo]?.[s]??'')}" ${tipo==='irrenunciable'?`placeholder="${esc(S.minimos.festivo[s])}"`:''} data-min="${tipo}.${s}" aria-label="Mínimo ${s} ${tipo}">`;
  const opciones=sel=>`<option value="">— Por contratar —</option>`+emps.map(e=>`<option value="${esc(e.id)}" ${e.id===sel?'selected':''}>${esc(e.name)}${e.area?' · '+esc(e.area):''}</option>`).join('');
  const vacantes=ps.filter(p=>p.vacante).length;
  const filas=ps.map(p=>`
    <div class="rolp-emp ${p.vacante?'vac':'on'}">
      <span class="rolp-av">${p.i+1}</span>
      <span class="rolp-en"><select data-puesto="${p.i}" aria-label="Puesto ${p.i+1}">${opciones(p.vacante?'':p.id)}</select>
        <small>${p.vacante?(horasDe(p.id)<=20?'Part-time de sábado, domingo y festivos · ':'')+'se planifica, no se guarda':p.start?'ingreso '+dmy(p.start):'<em>sin fecha de ingreso</em>'}</small>
        ${S.pacto&&horasDe(p.id)>20?`<label class="rolp-fp"><input type="checkbox" data-firmo="${esc(p.id)}" ${S.sinPacto[p.id]?'':'checked'}> ${p.vacante?'Firmará el pacto':'Firmó el pacto'}</label>`:''}</span>
      <span class="rolp-h"><input type="number" min="5" max="42" step="0.5" value="${esc(horasDe(p.id))}" data-horas="${esc(p.id)}" aria-label="Jornada del puesto ${p.i+1}"><small>h/sem</small></span>
    </div>`).join('');
  return `
  <div class="rolp-card rolp-cfg">
    <div class="rolp-row">
      <label class="rolp-f"><span>Año</span><select data-cfg="anio">${anios.map(y=>`<option ${y===S.anio?'selected':''}>${y}</option>`).join('')}</select></label>
      <label class="rolp-f"><span>Planificar desde</span><select data-cfg="desde">${MESES.map((m,i)=>`<option value="${i+1}" ${i+1===S.desdeMes?'selected':''}>${i===0?'Enero (año completo)':m}</option>`).join('')}</select>
        <small>${S.desdeMes>1?'Lo anterior se toma de la Planificación tal como está (lo ya ocurrido no cambia).':'Empalma con los turnos de diciembre que estén en la Planificación.'}</small></label>
      <div class="rolp-f rolp-min"><span>Dotación mínima por turno</span>
        <div class="rolp-mt"><i></i><b>M</b><b>T</b><b>N</b>
          <em>Lunes a sábado</em>${num('habil','M')}${num('habil','T')}${num('habil','N')}
          <em>Domingo y festivo</em>${num('festivo','M')}${num('festivo','T')}${num('festivo','N')}
          <em>Irrenunciable</em>${num('irrenunciable','M')}${num('irrenunciable','T')}${num('irrenunciable','N')}</div>
        <small>La noche cuenta como del día en que termina. Irrenunciables (1 ene, 1 may, 18 y 19 sep, 25 dic): en blanco = igual que domingo. Isla y tienda igual: quien trabajó un irrenunciable no lo trabaja el año siguiente. Ese día la tienda solo vende para consumir en el local (mesas o barra habilitadas), no como minimarket para llevar.</small></div>
    </div>
    <div class="rolp-sh"><h3>Personas en el rol${vacantes?` <em>${vacantes} por contratar</em>`:''}</h3>
      <div class="rolp-acts rolp-cant"><button class="rolp-btn sm" data-act="cant-" aria-label="Una persona menos">−</button>
        <input type="number" min="2" max="40" value="${S.cantidad}" data-cfg="cantidad" aria-label="Cantidad de personas">
        <button class="rolp-btn sm" data-act="cant+" aria-label="Una persona más">+</button></div></div>
    <p class="rolp-mini">Elige cuántas personas tiene el rol y quién ocupa cada puesto. La jornada viene en 42 h (el máximo legal). Con turnos de 8 h, que son 7,5 h efectivas por la colación, caben 5 turnos por semana (37,5 h): un sexto daría 45 h y pasa las 42${S.pacto?', salvo con el pacto de abajo':''}. Un puesto por contratar de 20 h o menos se planifica como part-time de sábado, domingo y festivos.</p>
    <label class="rolp-pacto"><input type="checkbox" data-cfg="pacto" ${S.pacto?'checked':''}>
      <span><b>Tenemos pacto de jornada promedio (art. 22 bis)</b>
      <small>Permite semanas de 6 turnos (45 h), nunca más de 2 seguidas, si en cada ciclo de 4 semanas el promedio no pasa de 42 h. Solo vale si está firmado por escrito con el calendario de turnos (con cada trabajador; si está sindicalizado, además con su sindicato). No cambia los domingos: cada persona de jornada completa sigue teniendo como máximo los domingos que permite la ley.${S.pacto?' Abajo desmarca a quien no lo firmó: esa persona sigue con 5 turnos por semana.':''}</small></span></label>
    ${S.pacto?'<div class="rolp-anexo"><button type="button" class="rolp-btn sm" data-act="anexo-pacto">Hacer el anexo del pacto</button><small>Abre el modelo en Documentos con el calendario de la Planificación de cada persona.</small></div>':''}
    <label class="rolp-pacto"><input type="checkbox" data-cfg="sabados" ${S.sabados?'checked':''}>
      <span><b>Tenemos acuerdo para dar 3 de los 7 domingos adicionales en sábado (art. 38 bis)</b>
      <small>Cada persona de jornada completa puede trabajar 3 domingos más al año (24 en vez de 21). A cambio, en cada año de contrato tiene al menos 3 fines de semana completos libres: el sábado se da junto a un domingo también libre. Solo vale con acuerdo escrito con los trabajadores o con el sindicato.</small></span></label>
    <label class="rolp-pacto"><input type="checkbox" data-cfg="cortos" ${S.cortos?'checked':''}>
      <span><b>Si falta gente, usar turnos cortos para un sexto turno</b>
      <small>Una persona puede hacer 6 turnos en la semana si 3 son de una hora menos: mañana de 07:00 a 14:00 o tarde de 16:00 a 23:00 (3 de 7,5 h + 3 de 6,5 h = 42 h). Solo donde hay otra persona en ese mismo turno y uno por turno al día. Quien firmó el pacto no los usa. No da más domingos.</small></span></label>
    <label class="rolp-pacto"><input type="checkbox" data-cfg="unmes" ${S.unMes?'checked':''}>
      <span><b>Armar solo el mes de ${MESES[S.desdeMes-1].toLowerCase()}, como un rol a mano</b>
      <small>Arma un mes a la vez y usa todos los domingos que permite el mes (2 libres por persona), en vez de repartirlos parejo en el año. El mes sale más completo, pero los domingos del año se gastan antes: te avisa en qué mes se acaban. Lo ya guardado de los meses anteriores se toma como historia.</small></span></label>
    <div class="rolp-emps">${filas}</div>
    ${(()=>{const c=MESES.map((m,i)=>i+1>=S.desdeMes&&cerrado(`${S.anio}-${pad(i+1)}`)?m:'').filter(Boolean);
      return c.length?`<p class="rolp-warn">${c.join(', ')} ${S.anio} ${c.length>1?'están cerrados':'está cerrado'}: no se guardará ahí. Conviene planificar desde el primer mes abierto para que el rol empalme con lo registrado.</p>`:''})()}
    ${S.error?`<p class="rolp-err">${esc(S.error)}</p>`:''}
    <div class="rolp-go">
      <button class="rolp-btn pri" data-act="generar" ${S.busy?'disabled':''}>${S.busy?'Generando…':S.resultado?'Volver a generar':'Generar rol'}</button>
      ${S.busy?`<div class="rolp-prog"><i id="rolpBar" style="width:${Math.round(S.progreso*100)}%"></i></div>`:'<small>Prueba varias combinaciones y se queda con la mejor que cumple todas las reglas. Tarda unos segundos.</small>'}
    </div>
  </div>`;
}

const NOMBRE_TURNO={M:'mañana',T:'tarde',N:'noche'};
const HORA_TURNO={M:'mañana 07–15',T:'tarde 15–23',N:'noche 23–07'};
// Qué turnos haría cada part-time: las combinaciones de sábado y domingo que más se repiten en el rol probado.
function vistaTurnosPT(o){
  if(!Array.isArray(o.turnos)||!o.turnos.length)return '';
  const combo=c=>c.sab&&c.dom?(c.sab===c.dom?`sáb y dom ${HORA_TURNO[c.sab]}`:`sáb ${HORA_TURNO[c.sab]} + dom ${HORA_TURNO[c.dom]}`):c.sab?`solo sáb ${HORA_TURNO[c.sab]}`:`solo dom ${HORA_TURNO[c.dom]}`;
  return `<table class="rolp-pt"><tr><th>Part-time</th><th>Turnos que haría (fines de semana del año)</th></tr>${o.turnos.map((t,i)=>`<tr><td>Part-time ${i+1}</td><td>${t.combos.map(c=>`${combo(c)} <em>${c.veces}</em>`).join(' · ')}${t.fines?` <small>de ${t.fines} fines de semana</small>`:''}</td></tr>`).join('')}</table>`;
}
// por qué cada persona tiene ese máximo de domingos trabajables
const libresTxt=c=>c.adicionales===0?'2 libres al mes; sin los 7 adicionales del art. 38 bis':c.sabados?`2 libres al mes + ${7-c.sabados} adicionales; los otros ${c.sabados} se dan en sábado`:'2 libres al mes + 7 adicionales';
function vistaFalta(r,e){
  const C=Calc(),c=r.cotas,n=e.trabajadores.length;
  const fer=C.feriadosLegales(S.anio);Object.assign(fer,e.feriadosExtra||{});
  const grupos={dom:0,fer:0,sem:0},porTurno={M:0,T:0,N:0};
  r.huecos.forEach(h=>{
    const wd=new Date(h.fecha+'T12:00:00Z').getUTCDay();
    grupos[wd===0?'dom':fer[h.fecha]?'fer':'sem']+=h.faltan;porTurno[h.turno]+=h.faltan;
  });
  const partes=[];
  if(grupos.dom)partes.push(`${grupos.dom} en domingos`);
  if(grupos.fer)partes.push(`${grupos.fer} en festivos`);
  if(grupos.sem)partes.push(`${grupos.sem} de lunes a sábado`);
  const peor=Object.entries(porTurno).sort((a,b)=>b[1]-a[1])[0];
  const fmtMin=m=>`M ${m.M} · T ${m.T} · N ${m.N}`;
  let opciones='';
  if(S.rec?.busy)opciones=`<div class="rolp-recp"><span>Probando qué te falta…</span><div class="rolp-prog"><i id="rolpRecBar" style="width:${Math.round((S.rec.avance||0)*100)}%"></i></div></div>`;
  else if(S.rec?.error)opciones=`<p class="rolp-err">${esc(S.rec.error)}</p>`;
  else if(S.rec?.lista){
    const L=S.rec.lista;
    opciones=L.length?`<ol class="rolp-recs">${L.map((o,i)=>{
      if(o.tipo==='jornada')return `<li><b>Contratar ${o.cantidad} ${o.cantidad===1?'persona':'personas'} más de ${String(o.horas).replace('.',',')} h semanales.</b><small>Probado: con ${n+o.cantidad} personas cabe un rol legal que cubre toda la dotación.${o.piso<o.cantidad?` Por cálculo el piso serían ${o.piso} más, pero con menos de ${o.cantidad} no logré armar un rol completo.`:''}</small><button class="rolp-btn sm" data-act="usar-gente" data-i="${i}">Ver el rol con ${n+o.cantidad} personas</button></li>`;
      if(o.tipo==='finde')return `<li><b>${i?'O ':''}contratar ${o.cantidad} ${o.cantidad===1?'persona':'personas'} part-time solo para sábado, domingo y festivos (hasta 20 h semanales).</b><small>A ellas la ley no les exige domingos libres (art. 38 inc. 5 del Código del Trabajo), por eso cubren los domingos que a los de jornada completa ya no les quedan. Probado con ${n} + ${o.cantidad}${o.minimos?.irrenunciable&&!e.minimos.irrenunciable?`, con ${fmtMin(o.minimos.irrenunciable)} en los feriados irrenunciables (cada año solo puede trabajarlos la mitad del personal)`:''}.${o.piso<o.cantidad?` (Por cálculo el piso serían ${o.piso}; con menos no logré armarlo.)`:''}</small>${vistaTurnosPT(o)}<button class="rolp-btn sm" data-act="usar-gente" data-i="${i}">Ver el rol con ${n} + ${o.cantidad} part-time</button></li>`;
      return `<li><b>${i?'O, ':''}con tus ${n} trabajadores actuales, bajar la dotación de domingo y festivo a ${fmtMin(o.minimos.festivo)}${JSON.stringify(o.minimos.habil)!==JSON.stringify(e.minimos.habil)?` y la de lunes a sábado a ${fmtMin(o.minimos.habil)}`:''}.</b><small>Probado: así cabe un rol legal completo.</small><button class="rolp-btn sm" data-act="usar-dot" data-i="${i}">Usar esta dotación y generar</button></li>`;
    }).join('')}</ol><p class="rolp-mini">Los puestos nuevos aparecen «por contratar»; cuando tengas a la persona, créala en Trabajadores y asígnala al puesto.</p>`
    :`<p class="rolp-warn">No encontré una opción probada. Revisa las ausencias o baja la dotación de lunes a sábado.</p>`;
  }
  const lista=r.huecos.slice(0,80).map(h=>`<tr><td>${dmy(h.fecha)}</td><td>${['Lu','Ma','Mi','Ju','Vi','Sá','Do'][(new Date(h.fecha+'T12:00:00Z').getUTCDay()+6)%7]}${fer[h.fecha]?' · festivo':''}</td><td>${NOMBRE_TURNO[h.turno]}</td><td class="n">falta${h.faltan>1?'n':''} ${h.faltan}</td></tr>`).join('');
  return `<div class="rolp-card rolp-falta">
    <h3>Qué te falta</h3>
    <p>Con ${n} trabajadores no alcanza para la dotación mínima: quedan <b>${r.faltan} turnos sin cubrir</b> en el año (${partes.join(', ')}). El turno más corto es la ${NOMBRE_TURNO[peor[0]]}.</p>
    ${r.reacomodo?`<p class="rolp-mini">Después de armar el rol se reacomodaron turnos para tapar huecos, siempre dentro de la ley: bajaron de ${r.reacomodo.antes} a ${r.reacomodo.despues}.</p>`:''}
    ${c.faltaDomingos>0?`<p class="rolp-mini">Por qué: cada domingo necesita ${c.toqueDomingo} personas distintas (mañana + tarde + noche) y, por ley, cada persona de jornada completa puede trabajar como máximo ${c.trabajables} domingos al año (${libresTxt(c)}). Eso da ${c.toqueTotal} domingos-persona necesarios y tus ${n} trabajadores alcanzan para ${c.capacidadDomingos}.</p>`:''}
    ${e.pacto&&c.faltaDomingos>0?`<p class="rolp-mini">El pacto de jornada promedio está considerado: permite semanas de 6 turnos, pero no da más domingos. Lo que falta son domingos, y eso solo se resuelve con más gente o con menos dotación el domingo.</p>`:''}
    ${!e.pacto&&c.faltaSemana>0?`<p class="rolp-mini">De lunes a domingo se piden ${c.turnosSemana} turnos por semana y tus ${n} trabajadores alcanzan para ${Math.floor(c.capacidadSemana)} sin pasar las 42 h. Un pacto de jornada promedio (art. 22 bis) permitiría semanas de 6 turnos; márcalo arriba solo si está firmado.</p>`:''}
    ${opciones}
    <details class="rolp-rev"><summary><b>Ver los turnos sin cubrir</b><small>En la grilla aparecen en rojo, con lo que falta.</small><em>${r.huecos.length}</em></summary><table>${lista}</table>${r.huecos.length>80?`<p class="rolp-more">y ${r.huecos.length-80} más</p>`:''}</details>
  </div>`;
}
// «Armar solo un mes»: si cada mes se trabajan todos los domingos que permite (2 libres al mes), ¿en qué mes
// llega cada persona de jornada completa a su máximo del año?
// máximo de domingos trabajados en el año (jornada completa): domingos del año − 2 libres por mes − adicionales
// (se calcula con el año entero aunque se haya armado un solo mes)
function topeDomingos(c){
  let doms=0;const porMes={};
  for(let d=new Date(Date.UTC(S.anio,0,1,12));d.getUTCFullYear()===S.anio;d.setUTCDate(d.getUTCDate()+1))if(d.getUTCDay()===0){doms++;porMes[d.getUTCMonth()]=(porMes[d.getUTCMonth()]||0)+1}
  return Math.max(0,doms-Object.values(porMes).reduce((a,v)=>a+Math.min(2,v),0)-(c.adicionales??7));
}
function domingosAnio(r,id,hastaIso){
  let n=0;
  for(let d=new Date(Date.UTC(S.anio,0,1,12));d.toISOString().slice(0,10)<=hastaIso;d.setUTCDate(d.getUTCDate()+1)){
    if(d.getUTCDay()!==0)continue;
    const iso=d.toISOString().slice(0,10),sab=new Date(d.getTime()-864e5).toISOString().slice(0,10);
    if(r.rol[`${id}|${iso}`]||r.rol[`${id}|${sab}`]==='N')n++;
  }
  return n;
}
function avisoDomingos(r,e){
  const tope=topeDomingos(r.cotas),mesFin=Number(e.hasta.slice(5,7));
  const domMes=m=>{let n=0;for(let d=1;d<=diasMes(S.anio,m);d++)if(new Date(Date.UTC(S.anio,m-1,d)).getUTCDay()===0)n++;return n};
  const porMes={};
  e.trabajadores.filter(t=>horasDe(t.id)>20).forEach(t=>{
    let n=domingosAnio(r,t.id,e.hasta),m=mesFin;
    while(n<tope&&m<12){m++;n+=domMes(m)-2}
    if(n>=tope)(porMes[m]=porMes[m]||[]).push(t.nombre);
  });
  const meses=Object.keys(porMes).map(Number).sort((a,b)=>a-b);
  const lista=meses.map(m=>`<li><b>${MESES[m-1]}</b>: ${porMes[m].length} ${porMes[m].length===1?'persona llega':'personas llegan'} a ${tope} domingos${m<12?`; desde ${MESES[m].toLowerCase()} no pueden trabajar domingo`:''}.</li>`).join('');
  return `<div class="rolp-card rolp-mid"><h3>Domingos: así se gastan con este ritmo</h3>
    <p class="rolp-mini">Este mes se armó como un rol a mano: cada persona trabaja todos los domingos que permite el mes (2 libres). Por ley cada persona de jornada completa puede trabajar como máximo ${tope} domingos al año (${libresTxt(r.cotas)}). Si sigues así todos los meses:</p>
    ${lista?`<ul class="rolp-mini">${lista}</ul>`:'<p class="rolp-mini">Nadie llega al máximo antes de fin de año.</p>'}
    <p class="rolp-mini">En los meses de 4 domingos cada persona trabaja como máximo 2: con poca gente esos meses quedan domingos sin cubrir aunque se arme a mano.</p></div>`;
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
      <p>Cada persona puede trabajar como máximo ${c.trabajables} domingos al año (${libresTxt(c)}). Con esta dotación mínima se necesitan al menos <b>${c.minimo}</b> trabajadores y hay ${e.trabajadores.length}${c.minimo<=e.trabajadores.length?' (alcanza en número, pero las ausencias, feriados o el empalme con lo anterior lo traban)':''}.</p>
      <p>Opciones: sumar trabajadores, bajar la dotación mínima o revisar ausencias.</p></div>`;
  }
  const inc=r.hallazgos.filter(h=>h.estado==='INCUMPLE'&&h.momento==='plan'&&h.regla!=='Dotación mínima por turno');
  const ocurridos=r.hallazgos.filter(h=>h.estado==='INCUMPLE'&&h.momento==='ocurrido');
  const alertas=r.hallazgos.filter(h=>h.estado==='ALERTA');
  const oks=r.hallazgos.filter(h=>h.estado==='OK');
  // KPIs
  const desde=e.desde,hasta=e.hasta||`${S.anio}-12-31`;
  let turnos=0;Object.entries(r.rol).forEach(([k])=>{const d=k.split('|')[1];if(d>=desde&&d<=hasta)turnos++});
  const semanas=(Date.parse(hasta)-Date.parse(desde))/864e5/7+1/7;
  const horasProm=(turnos*7.5-Object.keys(r.cortos||{}).filter(k=>{const d=k.split('|')[1];return d>=desde&&d<=hasta}).length)/e.trabajadores.length/semanas;
  const unaPersona=alertas.filter(h=>h.regla.startsWith('Colación')).length;
  const plan=C.aPlanes(r.rol,e.trabajadores,`${S.anio}-${pad(S.mes)}-01`,`${S.anio}-${pad(S.mes)}-${diasMes(S.anio,S.mes)}`,e.ausencias,r.cortos||{});
  const porClave=new Map(plan.map(p=>[p.employeeId+'|'+p.date,p.code]));
  const horario=new Map(plan.filter(p=>p.horario).map(p=>[p.employeeId+'|'+p.date,p.horario]));
  const enRango=k=>{const d=k.split('|')[1];return d>=desde&&d<=hasta};
  const nCortos=Object.keys(r.cortos||{}).filter(enRango).length;
  // domingos trabajados en el año hasta el fin del mes que se ve (la noche que sale o entra el domingo cuenta)
  const finMes=`${S.anio}-${pad(S.mes)}-${pad(diasMes(S.anio,S.mes))}`;
  const domAnio=id=>{let n=0;for(let d=new Date(Date.UTC(S.anio,0,1,12));d.toISOString().slice(0,10)<=finMes;d.setUTCDate(d.getUTCDate()+1)){
    if(d.getUTCDay()!==0)continue;const iso=d.toISOString().slice(0,10),sab=new Date(d.getTime()-864e5).toISOString().slice(0,10);
    if(r.rol[`${id}|${iso}`]||r.rol[`${id}|${sab}`]==='N')n++}return n};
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
      const aus=!esVacante(t.id)&&e.ausencias[t.id]?.has(iso);
      const hc=horario.get(t.id+'|'+iso);
      dias+=`<div class="rolp-c ${iso<desde?'pas':''}">${aus&&!code?'<span class="rolp-aus" title="Ausencia registrada">—</span>':code&&code!=='D'?`<span class="cal-dot plan-${code}${hc?' rolp-corto':''}" ${hc?`title="Turno corto ${hc}"`:''}>${code}</span>`:'<span class="rolp-d">·</span>'}</div>`;
    }
    const dm=domAnio(t.id),tope=horasDe(t.id)>20?topeDomingos(r.cotas):null;
    return `<div class="rolp-g-row"><div class="rolp-nm" title="${esc(t.nombre)} · ${dm} domingo(s) trabajado(s) en ${S.anio} hasta fin de ${MESES[S.mes-1].toLowerCase()}${tope?` (máximo ${tope} en el año)`:''}"><span>${esc(t.nombre)}</span><small class="rolp-dom ${tope&&dm>tope?'mal':''}">${dm}${tope?'/'+tope:''}</small></div>${dias}</div>`;
  }).join('');
  const cobertura=['B','C','A'].map(code=>{
    let celdas='';
    for(let i=1;i<=nd;i++){
      const iso=`${S.anio}-${pad(S.mes)}-${pad(i)}`;
      const n=e.trabajadores.filter(t=>porClave.get(t.id+'|'+iso)===code).length;
      const dn=Date.UTC(S.anio,S.mes-1,i)/864e5;
      const req=iso<desde?0:C.requerido(code==='A'?dn-1:dn,code==='B'?'M':code==='C'?'T':'N',e.minimos,fer);
      celdas+=n<req?`<div class="rolp-c rolp-cov falta" title="Faltan ${req-n} (mínimo ${req})">${n}<small>/${req}</small></div>`
        :`<div class="rolp-c rolp-cov ${n<=1?'uno':''}">${n}</div>`;
    }
    return `<div class="rolp-g-row cov"><div class="rolp-nm">${{B:'Mañana',C:'Tarde',A:'Noche (sale)'}[code]}</div>${celdas}</div>`;
  }).join('');
  // resumen por trabajador
  const resumen=e.trabajadores.map((t,i)=>{
    let n=0,m=0,tt=0;Object.entries(r.rol).forEach(([k,s])=>{const [id,d]=k.split('|');if(id!==t.id||d<desde||d>hasta)return;if(s==='N')n++;else if(s==='M')m++;else tt++});
    const b=oks.concat(r.hallazgos.filter(h=>h.regla.startsWith('7 domingos'))).find(h=>h.trabajador===t.id&&h.regla.startsWith('7 domingos'));
    const nc=Object.keys(r.cortos||{}).filter(k=>k.startsWith(t.id+'|')&&enRango(k)).length;
    return `<tr><td>${esc(t.nombre)}</td><td class="n">${m}</td><td class="n">${tt}</td><td class="n">${n}</td><td class="n">${nc||'—'}</td><td class="n">${r.cont.domingos[i]}</td><td class="n">${r.cont.festivos[i]}</td><td class="n">${fmt(((m+tt+n)*7.5-nc)/semanas)}</td><td>${b?esc(b.detalle):'—'}</td></tr>`;
  }).join('');
  // revisión legal agrupada
  const grupos={};
  alertas.forEach(h=>{(grupos[h.regla]=grupos[h.regla]||{norma:h.norma,items:[]}).items.push(h)});
  const nombre=id=>e.trabajadores.find(t=>t.id===id)?.nombre||id;
  const detalle=items=>`<table>${items.slice(0,40).map(h=>`<tr><td>${esc(h.trabajador==='-'?'':nombre(h.trabajador))}</td><td>${esc(/^\d{4}-\d{2}-\d{2}$/.test(h.fecha)?dmy(h.fecha):h.fecha)}</td><td>${esc(h.detalle)}</td></tr>`).join('')}</table>${items.length>40?`<p class="rolp-more">y ${items.length-40} más</p>`:''}`;
  const g=r.legal?planesAGuardar():null;
  return `
  ${e.hasta?avisoDomingos(r,e):''}
  ${r.parcial&&!e.hasta?vistaFalta(r,e):''}
  <div class="rolp-card ${r.ok?'rolp-ok':r.legal?'rolp-mid':'rolp-bad'}">
    <div class="rolp-verd"><i></i><div><b>${r.ok?'Cumple la ley: 0 incumplimientos':r.legal?`Cumple la ley, pero faltan personas: ${r.faltan} turnos sin cubrir`:`${inc.length} incumplimiento(s): este rol no se puede guardar`}</b>
    <small>Revisado por separado del generador: jornada semanal, 10 h diarias, descanso entre jornadas, 6 días seguidos, descanso semanal y compensatorios, 2 domingos al mes, 7 domingos adicionales al año, irrenunciables, ausencias y dotación.</small></div></div>
    ${ocurridos.length?`<p class="rolp-warn">${ocurridos.length} incumplimiento(s) en lo que ya está en la Planificación antes del ${dmy(desde)} (no se puede cambiar; se informa).</p>`:''}
    ${r.legal?`<div class="rolp-save">
      ${S.guardado?`<span class="rolp-saved">✓ ${S.guardado.n.toLocaleString('es-CL')} días guardados en Planificación</span><button class="rolp-btn" data-act="ir">Ver en Planificación</button>`
      :`<button class="rolp-btn ${r.parcial?'':'pri'}" data-act="guardar" ${g.escribir.length?'':'disabled'}>${r.parcial?'Guardar igual (con turnos sin cubrir)':'Guardar en Planificación'}</button>
       ${e.hasta?'':`<label class="rolp-solomes"><input type="checkbox" data-cfg="solomes" ${S.soloMes?'checked':''}> Guardar solo ${MESES[S.mes-1].toLowerCase()}</label>`}
       <small>${g.escribir.length?`${g.nuevos.toLocaleString('es-CL')} días nuevos y ${g.cambian.toLocaleString('es-CL')} que cambian, ${e.hasta?`del ${dmy(desde)} al ${dmy(hasta)}`:S.soloMes?`solo en ${MESES[S.mes-1].toLowerCase()} (el mes que estás viendo abajo)`:`del ${dmy(desde)} al 31-12-${S.anio}`}.`:S.soloMes?`La Planificación ya tiene ${MESES[S.mes-1].toLowerCase()} igual.`:'La Planificación ya tiene este rol.'}${g.excepciones?` Licencias, vacaciones y permisos ya cargados se mantienen (${g.excepciones}).`:''}${g.cerrados?` ${g.cerrados} días en meses cerrados no se tocan.`:''}</small>`}
    </div>`:''}
  </div>
  <div class="rolp-kpis">
    <div class="rolp-k"><span>Trabajadores</span><b>${e.trabajadores.length}</b><small>Mínimo con esta dotación: ${r.cotas.minimo}</small></div>
    <div class="rolp-k"><span>Turnos</span><b>${turnos.toLocaleString('es-CL')}</b><small>del ${dmy(desde)} al ${dmy(hasta)}</small></div>
    <div class="rolp-k"><span>Promedio semanal</span><b>${fmt(horasProm)} h</b><small>efectivas por persona (sin colación)</small></div>
    <div class="rolp-k"><span>Avisos</span><b>${alertas.length}</b><small>${unaPersona} turnos con una sola persona</small></div>
  </div>
  <div class="rolp-card">
    <div class="rolp-sh"><h3>${MESES[S.mes-1]} ${S.anio}</h3>
      <div class="rolp-acts"><button class="rolp-btn sm" data-act="mes-" ${S.mes<=1?'disabled':''} aria-label="Mes anterior">←</button>
      <select data-cfg="mes">${MESES.map((m,i)=>`<option value="${i+1}" ${i+1===S.mes?'selected':''}>${m}</option>`).join('')}</select>
      <button class="rolp-btn sm" data-act="mes+" ${S.mes>=12?'disabled':''} aria-label="Mes siguiente">→</button></div></div>
    <div class="rolp-leg"><span><span class="cal-dot plan-B">B</span>Mañana 07–15</span><span><span class="cal-dot plan-C">C</span>Tarde 15–23</span><span><span class="cal-dot plan-A">A</span>Noche 23–07 (se anota el día en que sale)</span><span><span class="rolp-d">·</span>Descanso</span><span><span class="rolp-aus">—</span>Ausencia</span>${nCortos?'<span><span class="cal-dot plan-B rolp-corto">B</span>Turno corto: mañana 07–14 o tarde 16–23</span>':''}<span><small class="rolp-dom">9/21</small>Domingos trabajados en el año hasta este mes / máximo</span></div>
    <div class="rolp-grid" style="--nd:${nd}"><div class="rolp-g-row head"><div class="rolp-nm"></div>${cab}</div>${filas}${cobertura}</div>
  </div>
  <div class="rolp-card">
    <div class="rolp-sh"><h3>Revisión legal</h3><small>${inc.length} incumplimientos · ${alertas.length} avisos · ${oks.length} verificaciones anuales OK</small></div>
    ${inc.length?`<div class="rolp-rev bad"><b>Incumplimientos</b>${detalle(inc)}</div>`:''}
    ${Object.entries(grupos).map(([regla,gr])=>`<details class="rolp-rev"><summary><b>${esc(regla)}</b><small>${esc(gr.norma)}</small><em>${gr.items.length}</em></summary>${detalle(gr.items)}</details>`).join('')||'<p class="rolp-empty">Sin avisos.</p>'}
    <p class="rolp-note">Los avisos no son incumplimientos. «Una sola persona» significa que durante su colación nadie atiende: con esta dotación los domingos no alcanza para dos por turno sin pasarse de los domingos permitidos. Para los feriados irrenunciables sin registro del año anterior, quien lo trabaje ahora debe tenerlo libre el próximo año.</p>
  </div>
  <div class="rolp-card">
    <div class="rolp-sh"><h3>Reparto por trabajador</h3><small>del ${dmy(desde)} al ${dmy(hasta)}</small></div>
    <div class="rolp-tw"><table class="rolp-t"><tr><th>Trabajador</th><th class="n">M</th><th class="n">T</th><th class="n">N</th><th class="n" title="Turnos cortos: mañana 07–14 o tarde 16–23">Cortos</th><th class="n">Domingos</th><th class="n">Festivos</th><th class="n">h/sem</th><th>Art. 38 bis</th></tr>${resumen}</table></div>
  </div>`;
}

/* ------------------------------------------------------------ simulador: ¿cuánta gente necesito? */
// Prueba combinaciones de personal con personas ficticias (no toca a nadie ni guarda turnos): el piso sale al tiro
// con las cotas; «Probar» arma el rol del año con el mismo generador, el reacomodo y la revisión legal.
const SIM_DEF={ft:12,pt:0,vacaciones:21,pacto:false,sabados:false,art2:false,sueldoJornada:0,sueldoFinde:0,minimos:null};
function sim(){
  if(!S.sim){
    S.sim={...SIM_DEF,minimos:JSON.parse(JSON.stringify(S.minimos)),pacto:S.pacto,sabados:!!S.sabados,filas:[],busy:false,avance:0};
    const ps=puestos();S.sim.ft=ps.filter(p=>horasDe(p.id)>20).length||12;S.sim.pt=ps.filter(p=>horasDe(p.id)<=20).length;
    try{const g=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}').sim;if(g){['sueldoJornada','sueldoFinde','vacaciones'].forEach(k=>{if(Number(g[k])>=0)S.sim[k]=Number(g[k])});
      // Alternativas ya probadas del mismo año (las usa también «Costo de turnos extra»).
      if(Array.isArray(g.filas))S.sim.filas=g.filas.filter(f=>f&&f.cfg&&f.cfg.minimos&&typeof f.clave==='string'&&f.anio===S.anio).slice(0,6)}}catch(_){}
  }
  return S.sim;
}
const simClave=c=>JSON.stringify([c.ft,c.pt,c.vacaciones,c.pacto,c.sabados,c.art2,c.minimos.habil,c.minimos.festivo,S.anio]);
const simCfg=()=>{const s=sim();return {ft:s.ft,pt:s.pt,vacaciones:s.vacaciones,pacto:s.pacto,sabados:s.sabados,art2:s.art2,minimos:JSON.parse(JSON.stringify(s.minimos))}};
const simEntrada=c=>Calc().armarSimulacion({anio:S.anio,ft:c.ft,pt:c.pt,vacaciones:c.vacaciones,minimos:c.minimos,pacto:c.pacto,sabados:c.sabados?3:0,articulo38:c.art2?'2':'7'});
const pesos=n=>'$ '+Math.round(Number(n)||0).toLocaleString('es-CL');
const simDesc=c=>`<b>${c.ft} jornada completa${c.pt?` + ${c.pt} part-time`:''}</b><small>${[c.pacto?'pacto':'',c.sabados?'3 sábados':'',c.art2?'N° 2':'',`L-S ${c.minimos.habil.M}-${c.minimos.habil.T}-${c.minimos.habil.N}`,`D ${c.minimos.festivo.M}-${c.minimos.festivo.T}-${c.minimos.festivo.N}`,c.vacaciones?`${c.vacaciones} días de vacaciones`:''].filter(Boolean).join(' · ')}</small>`;
function simGuardarPrefs(){
  try{const p=JSON.parse(localStorage.getItem(PREFS_KEY)||'{}');const s=sim();p.sim={sueldoJornada:s.sueldoJornada,sueldoFinde:s.sueldoFinde,vacaciones:s.vacaciones,filas:(s.filas||[]).map(f=>({clave:f.clave,cfg:f.cfg,faltan:f.faltan,domingos:f.domingos,legal:f.legal,anio:S.anio,motivo:f.motivo||''}))};localStorage.setItem(PREFS_KEY,JSON.stringify(p))}catch(_){}
}
function simProbar(){
  const s=sim();if(s.busy)return;
  const cfg=simCfg(),clave=simClave(cfg);
  if(cfg.ft+cfg.pt<2){s.error='Pon al menos dos personas.';render();return}
  s.error='';s.busy=true;s.avance=0;render();
  let g;
  try{g=Calc().crearGenerador(simEntrada(cfg),{intentos:6,msReacomodo:4000})}catch(e){s.busy=false;s.error=e.message||String(e);render();return}
  const tick=()=>{
    if(S.sim!==s)return;
    let p;
    try{p=g.paso(2)}catch(e){s.busy=false;s.error=e.message||String(e);render();return}
    s.avance=p.hechos/p.total;
    const bar=$('rolpSimBar');if(bar)bar.style.width=Math.round(s.avance*100)+'%';
    if(!p.listo){setTimeout(tick,0);return}
    const r=g.resultado();
    const dom=(r.huecos||[]).filter(h=>new Date(h.fecha+'T12:00:00Z').getUTCDay()===0).reduce((x,h)=>x+h.faltan,0);
    s.filas=s.filas.filter(f=>f.clave!==clave);
    s.filas.unshift({clave,cfg,faltan:r.rol?r.faltan:null,domingos:dom,legal:!!r.legal,cotas:r.cotas,motivo:r.rol?'':r.motivo});
    s.filas.length=Math.min(s.filas.length,6);
    s.busy=false;simGuardarPrefs();render();
  };
  setTimeout(tick,30);
}
function simUsar(i){
  const f=sim().filas[i];if(!f||f.cfg.art2)return;
  const c=f.cfg;
  S.minimos=JSON.parse(JSON.stringify(c.minimos));S.pacto=c.pacto;S.sabados=c.sabados?3:0;
  S.cantidad=Math.min(40,Math.max(2,c.ft+c.pt));puestos();
  for(let k=0;k<S.cantidad;k++){
    if(k>=c.ft){if(S.puestos[k])S.puestos[k]='';S.horas[`__puesto${k+1}`]=20}
    else if(!S.puestos[k])S.horas[`__puesto${k+1}`]=42;
  }
  S.vista='rol';S.resultado=null;savePrefs();generar();
}
function vistaSim(){
  const C=Calc(),s=sim(),cfg=simCfg(),clave=simClave(cfg);
  const cot=C.cotas(C.preparar(simEntrada(cfg)));
  const fila=s.filas.find(f=>f.clave===clave);
  const costo=f=>C.costoSimulacion({faltan:f.faltan||0,ft:f.cfg.ft,pt:f.cfg.pt,sueldoJornada:s.sueldoJornada,sueldoFinde:s.sueldoFinde});
  const hayS=s.sueldoJornada>0;
  const num=(k,min,max,paso=1)=>`<div class="rolp-simn"><button class="rolp-btn sm" data-act="sim-menos" data-k="${k}" aria-label="Menos">−</button><input type="number" min="${min}" max="${max}" step="${paso}" value="${esc(s[k])}" data-sim="${k}"><button class="rolp-btn sm" data-act="sim-mas" data-k="${k}" aria-label="Más">+</button></div>`;
  const mi=(t,x)=>`<input type="number" min="0" max="6" value="${esc(s.minimos[t][x])}" data-simmin="${t}.${x}" aria-label="Mínimo ${x} ${t}">`;
  const tg=(k,txt,sub)=>`<label class="rolp-pacto"><input type="checkbox" data-sim="${k}" ${s[k]?'checked':''}><span><b>${txt}</b>${sub?`<small>${sub}</small>`:''}</span></label>`;
  const c0=fila?costo(fila):null;
  const kpi=fila&&fila.faltan!==null?`
    <div class="rolp-kpi"><span>Turnos sin cubrir</span><b class="${fila.faltan?'o':'g'}">${fila.faltan?`~${fmt(fila.faltan/12)} al mes`:'0'}</b><small>${fila.faltan} al año${fila.faltan?` · ${fila.domingos} en domingo`:''}</small></div>
    <div class="rolp-kpi"><span>Si los pagas como turno extra</span><b>${hayS?pesos(c0.extra):'—'}</b><small>${hayS?`al mes · ${pesos(c0.turnoExtra)} cada turno, con 50 % de recargo`:'pon el sueldo para calcularlo'}</small></div>
    <div class="rolp-kpi"><span>Sueldos de la planta</span><b>${hayS?pesos(c0.planta):'—'}</b><small>${hayS?'brutos, al mes':'pon el sueldo para calcularlo'}</small></div>
    <div class="rolp-kpi"><span>Qué falta</span><b>${cot.faltaDomingos>0?'Domingos':cot.faltaSemana>0?'Horas':fila.faltan?'Ajuste fino':'Nada'}</b><small>${cot.faltaDomingos>0?`faltan ${cot.faltaDomingos} domingos-persona al año`:cot.faltaSemana>0?`faltan ${cot.faltaSemana} turnos por semana`:fila.faltan?'el rol no calza del todo':'cabe un rol legal completo'}</small></div>`
  :`<div class="rolp-kpi wide"><span>Piso, por cálculo</span><b>${cot.faltaDomingos>0||cot.faltaSemana>0?'No alcanza':'Puede alcanzar'}</b><small>Domingos: se necesitan ${cot.toqueTotal} domingos-persona al año y esta gente da ${cot.capacidadDomingos}. Semana: se piden ${cot.turnosSemana} turnos y caben ${fmt(cot.capacidadSemana)}. Aprieta «Probar» para armar el rol del año y saber cuántos turnos quedan sin cubrir.</small></div>`;
  const filas=s.filas.map((f,i)=>{
    const c=costo(f),sel=f.clave===clave;
    const est=f.faltan===null?`<span class="rolp-pill r">No cabe</span>`:!f.faltan?`<span class="rolp-pill g">Todo en regla</span>`:`<span class="rolp-pill o">${f.domingos} de ${f.faltan} en domingo</span>`;
    return `<tr class="${sel?'sel':''}"><td class="d">${simDesc(f.cfg)}<div class="rolp-simacc">${f.cfg.art2?'<small>N° 2: solo simulación</small>':`<button class="rolp-btn sm" data-act="sim-usar" data-i="${i}">Usar esta</button>`}<button class="rolp-btn sm" data-act="sim-quitar" data-i="${i}">Quitar</button></div></td>
      <td class="n"><b>${f.faltan===null?'—':fmt(f.faltan/12)}</b>${est}</td><td class="n">${hayS?`<b>${pesos(c.total)}</b><small class="rolp-simc">${pesos(c.planta)} sueldos<br>+ ${pesos(c.extra)} extra</small>`:'—'}</td></tr>`;
  }).join('');
  return `<div class="rolp-sim">
    <div class="rolp-card rolp-simcfg">
      <h3>Dotación mínima por turno</h3>
      <div class="rolp-mt rolp-min"><i></i><b>M</b><b>T</b><b>N</b><em>Lunes a sábado</em>${mi('habil','M')}${mi('habil','T')}${mi('habil','N')}<em>Domingo y festivo</em>${mi('festivo','M')}${mi('festivo','T')}${mi('festivo','N')}</div>
      <h3>Personal</h3>
      <div class="rolp-simr"><span>Jornada completa (42 h)</span>${num('ft',0,40)}</div>
      <div class="rolp-simr"><span>Part-time de fin de semana (20 h)</span>${num('pt',0,20)}</div>
      <div class="rolp-simr"><span>Vacaciones por persona (días corridos)</span>${num('vacaciones',0,60)}</div>
      <h3>Acuerdos</h3>
      ${tg('pacto','Pacto de jornada promedio (art. 22 bis)')}
      ${tg('sabados','3 de los 7 domingos adicionales en sábado (art. 38 bis)')}
      ${tg('art2','Art. 38 N° 2: sin los 7 domingos adicionales','Solo para comparar: aplica únicamente si el abogado confirma que el servicentro no es N° 7.')}
      <h3>Sueldos brutos al mes</h3>
      <div class="rolp-simr"><span>Jornada completa</span><input class="rolp-simp" type="number" min="0" step="1000" placeholder="Ej: 620000" value="${s.sueldoJornada||''}" data-sim="sueldoJornada"></div>
      <div class="rolp-simr"><span>Part-time 20 h</span><input class="rolp-simp" type="number" min="0" step="1000" placeholder="Ej: 300000" value="${s.sueldoFinde||''}" data-sim="sueldoFinde"></div>
      <div class="rolp-go"><button class="rolp-btn pri" data-act="sim-probar" ${s.busy?'disabled':''}>${s.busy?'Probando…':'Probar'}</button>
        ${s.busy?`<div class="rolp-prog"><i id="rolpSimBar" style="width:${Math.round(s.avance*100)}%"></i></div>`:'<small>Arma el rol del año con personas ficticias. Tarda unos segundos.</small>'}</div>
      ${s.error?`<p class="rolp-err">${esc(s.error)}</p>`:''}
    </div>
    <div class="rolp-simres">
      <div class="rolp-kpis">${kpi}</div>
      <div class="rolp-card">
        <div class="rolp-sh"><h3>Comparar alternativas</h3><small>Cada «Probar» agrega una fila (hasta 6).</small></div>
        ${filas?`<div class="rolp-simt"><table><tr><th>Alternativa</th><th class="n">Sin cubrir al mes</th><th class="n">Costo al mes</th></tr>${filas}</table></div>`
        :'<p class="rolp-empty">Todavía no pruebas ninguna combinación.</p>'}
        <p class="rolp-mini">Turno extra: 7,5 h con 50 % de recargo, valor hora = sueldo ÷ 30 × 28 ÷ (4 × 42) (fórmula de la DT). Es una estimación: no incluye cotizaciones del empleador, licencias ni recargo de domingo. Un turno sin cubrir que se paga como extra puede quedar fuera de la ley (domingo libre, más de 2 horas extra en el día): revísalo con el abogado. «Usar esta» pasa la combinación al planificador; los puestos nuevos quedan «por contratar».</p>
      </div>
    </div>
  </div>`;
}
function render(){
  const root=$('rolPlanningRoot');
  if(!root||!Calc())return;
  const sc=window.scrollY;
  root.innerHTML=`
  <div class="rolp-head"><h1>Planificación rol</h1>
    <p>Genera el rol anual de turnos rotativos (mañana, tarde y noche) que cumple la ley laboral y la dotación mínima. Es aparte de la Planificación mensual: nada cambia allí hasta que presiones «Guardar en Planificación».</p></div>
  <div class="rolp-tabs" role="tablist"><button role="tab" class="${S.vista==='sim'?'':'on'}" aria-selected="${S.vista!=='sim'}" data-act="vista" data-v="rol">Rol anual</button><button role="tab" class="${S.vista==='sim'?'on':''}" aria-selected="${S.vista==='sim'}" data-act="vista" data-v="sim">¿Cuánta gente necesito?</button></div>
  ${S.vista==='sim'?vistaSim():vistaConfig()+vistaResultado()}`;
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
  else if(a==='usar-dot'){const o=S.rec?.lista?.[Number(b.dataset.i)];if(o?.minimos){S.minimos=JSON.parse(JSON.stringify(o.minimos));savePrefs();generar()}}
  else if(a==='anexo-pacto'){if(typeof window.showView==='function')window.showView('documents');setTimeout(()=>{try{window.DocumentsUI?.openTemplate?.('pacto-22bis')}catch(e){console.error(e)}},60)}
  else if(a==='cant-'||a==='cant+'){S.cantidad=Math.min(40,Math.max(2,(S.cantidad||12)+(a==='cant+'?1:-1)));puestos();savePrefs();render()}
  else if(a==='usar-gente'){const o=S.rec?.lista?.[Number(b.dataset.i)];if(o){if(o.minimos)S.minimos=JSON.parse(JSON.stringify(o.minimos));S.cantidad=Math.min(40,puestos().length+o.cantidad);puestos();if(o.tipo==='finde')for(let i=S.cantidad-o.cantidad;i<S.cantidad;i++)S.horas[`__puesto${i+1}`]=20;savePrefs();generar()}}
  else if(a==='mes-'||a==='mes+'){S.mes=Math.min(12,Math.max(1,S.mes+(a==='mes+'?1:-1)));render()}
  else if(a==='vista'){S.vista=b.dataset.v==='sim'?'sim':'rol';render()}
  else if(a==='sim-probar')simProbar();
  else if(a==='sim-usar')simUsar(Number(b.dataset.i));
  else if(a==='sim-quitar'){sim().filas.splice(Number(b.dataset.i),1);simGuardarPrefs();render()}
  else if(a==='sim-menos'||a==='sim-mas'){const s=sim(),k=b.dataset.k,lim={ft:[0,40],pt:[0,20],vacaciones:[0,60]}[k];if(lim){s[k]=Math.min(lim[1],Math.max(lim[0],(Number(s[k])||0)+(a==='sim-mas'?1:-1)));if(k==='vacaciones')simGuardarPrefs();render()}}
}
function onChange(ev){
  const t=ev.target;
  if(t.dataset.puesto!==undefined){
    puestos();
    const i=Number(t.dataset.puesto),id=t.value,otro=S.puestos.indexOf(id);
    if(id&&otro>=0&&otro!==i)S.puestos[otro]=S.puestos[i];   // ya estaba en otro puesto: se intercambian
    S.puestos[i]=id;savePrefs();render();
  }else if(t.dataset.cfg==='cantidad'){
    S.cantidad=Math.min(40,Math.max(2,Math.round(Number(t.value)||12)));puestos();savePrefs();render();
  }else if(t.dataset.horas){
    const v=Math.min(42,Math.max(5,Number(t.value)||42));t.value=v;S.horas[t.dataset.horas]=v;savePrefs();
  }else if(t.dataset.min){
    const [tipo,s]=t.dataset.min.split('.');
    if(tipo==='irrenunciable'){
      // en blanco = igual que domingo y festivo; si quedan las tres en blanco la fila no se usa
      const fila={...(S.minimos.irrenunciable||{})};
      if(String(t.value).trim()==='')delete fila[s];else fila[s]=Math.min(6,Math.max(0,Math.round(Number(t.value)||0)));
      if(Object.keys(fila).length){['M','T','N'].forEach(x=>{if(fila[x]===undefined)fila[x]=S.minimos.festivo[x]});S.minimos.irrenunciable=fila}
      else delete S.minimos.irrenunciable;
      savePrefs();render();
    }else{S.minimos[tipo][s]=Math.min(6,Math.max(0,Math.round(Number(t.value)||0)));savePrefs();if(tipo==='festivo'&&!S.minimos.irrenunciable)render()}
  }else if(t.dataset.sim){
    const s=sim(),k=t.dataset.sim;
    if(t.type==='checkbox')s[k]=!!t.checked;
    else{const lim={ft:[0,40],pt:[0,20],vacaciones:[0,60],sueldoJornada:[0,1e8],sueldoFinde:[0,1e8]}[k];s[k]=Math.min(lim[1],Math.max(lim[0],Math.round(Number(t.value)||0)))}
    if(['sueldoJornada','sueldoFinde','vacaciones'].includes(k))simGuardarPrefs();
    render();
  }else if(t.dataset.simmin){
    const [tipo,x]=t.dataset.simmin.split('.');sim().minimos[tipo][x]=Math.min(6,Math.max(0,Math.round(Number(t.value)||0)));render();
  }else if(t.dataset.cfg==='pacto'){S.pacto=!!t.checked;S.resultado=null;savePrefs();render()}
  else if(t.dataset.firmo){if(t.checked)delete S.sinPacto[t.dataset.firmo];else S.sinPacto[t.dataset.firmo]=true;S.resultado=null;savePrefs();render()}
  else if(t.dataset.cfg==='unmes'){S.unMes=!!t.checked;S.resultado=null;savePrefs();render()}
  else if(t.dataset.cfg==='cortos'){S.cortos=!!t.checked;S.resultado=null;savePrefs();render()}
  else if(t.dataset.cfg==='solomes'){S.soloMes=!!t.checked;S.guardado=null;render()}
  else if(t.dataset.cfg==='sabados'){S.sabados=t.checked?3:0;S.resultado=null;savePrefs();render()}
  else if(t.dataset.cfg==='anio'){S.anio=Number(t.value);S.resultado=null;render()}
  else if(t.dataset.cfg==='desde'){S.desdeMes=Number(t.value);S.resultado=null;render()}
  else if(t.dataset.cfg==='mes'){S.mes=Number(t.value);render()}
}
function init(){
  const section=$('rolPlanning');
  if(!section||!Calc())return;
  loadPrefs();
  section.addEventListener('click',onClick);
  section.addEventListener('change',onChange);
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
