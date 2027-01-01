(function(){
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  function go(view){window.v19CloseCommandCenter();if(typeof window.showView==='function')window.showView(view)}
  function clickExisting(selector,fallbackView){window.v19CloseCommandCenter();const el=document.querySelector(selector);if(el){el.click();return}if(fallbackView)go(fallbackView)}
  function syncMobileLauncher(open){
    document.body.classList.toggle('v51-center-open',open);
    const launcher=document.querySelector('.v48-mobile-nav .mobile-nav-center');
    if(launcher){launcher.classList.toggle('active',open);launcher.setAttribute('aria-label',open?'Cerrar Centro de acciones':'Abrir Centro de acciones');launcher.setAttribute('aria-expanded',open?'true':'false')}
  }
  window.v19OpenCommandCenter=function(){render();$('v19CommandCenter')?.classList.add('open');$('v19CommandBackdrop')?.classList.add('open');document.body.style.overflow='hidden';syncMobileLauncher(true)};
  window.v19CloseCommandCenter=function(){$('v19CommandCenter')?.classList.remove('open');$('v19CommandBackdrop')?.classList.remove('open');document.body.style.overflow='';syncMobileLauncher(false)};
  window.v19SetCommandTab=function(name){document.querySelectorAll('[data-v19-tab]').forEach(x=>x.classList.toggle('active',x.dataset.v19Tab===name));document.querySelectorAll('.v19-pane').forEach(x=>x.classList.remove('active'));$('v19Pane'+name[0].toUpperCase()+name.slice(1))?.classList.add('active');render()};
  window.v19Action=function(action){
    const map={attendance:()=>go('today'),replacement:()=>go('absences'),incident:()=>go('incidents'),employee:()=>clickExisting('#employees .topbar .btn.primary','employees'),evaluation:()=>go('evaluations'),finance:()=>go('finance'),task:()=>{window.v19CloseCommandCenter();if(typeof window.v17AddTask==='function')window.v17AddTask();else go('dashboard')},notifications:()=>{window.v19CloseCommandCenter();if(typeof window.v16OpenNotifications==='function')window.v16OpenNotifications()}};
    (map[action]||(()=>{}))();
  };
  function noticeCount(){const old=$('v16NotificationCount');const n=parseInt(old?.textContent||'0',10);return Number.isFinite(n)?n:0}
  function taskCount(){const txt=$('v17TaskCount')?.textContent||'';const n=parseInt(txt,10);return Number.isFinite(n)?n:0}
  // Menú del Centro (celular): mismos grupos que la barra lateral. El estado de los grupos y de la búsqueda
  // se guarda aquí porque render() se ejecuta cada 1,5 s y no debe perderlo.
  const MENU_GROUPS=[
    ['Hoy',[['dia','Mi día'],['semana','La semana'],['casos','Casos para revisar'],['pendientes','Mis pendientes'],['reuniones','Reuniones'],['today','Operación del día'],['dashboard','Centro ejecutivo'],['workcenter','Centro de trabajo'],['handoff','Entrega de turno'],['incidents','Incidencias'],['checklists','Checklist operativo'],['maintenance','Mantenciones'],['inspections','Fiscalizaciones'],['incognito','Cliente incógnito'],['rondas','Rondas'],['daily-summary','Cierre del día']]],
    ['Turnos y asistencia',[['planning','Planificación'],['weekly','Vista semanal'],['rolPlanning','Planificación rol'],['legal','Control legal'],['absences','Ausencias y cobertura'],['requests','Solicitudes'],['actual','Registro real'],['execution','Ejecución diaria'],['additional','Jornadas adicionales']]],
    ['Personas',[['employees','Trabajadores'],['team','Equipo de estación'],['workerAccess','Portal de trabajadoras'],['evaluations','Evaluaciones'],['documents','Documentos'],['signDocs','Para leer y firmar'],['comunicados','Comunicados'],['capacitaciones','Inducción y capacitaciones'],['personas','Gestión de personas'],['liquidaciones','Liquidaciones'],['uniformes','Uniformes y EPP'],['expiries','Vencimientos']]],
    ['Dinero y reportes',[['finance','Finanzas'],['monthResult','Resultado del mes'],['socio','Vista del socio'],['contador','Para el contador'],['extraCost','Costo de turnos extra'],['weekSummary','Resumen de la semana'],['payments','Calendario de pagos'],['anticipos','Anticipos y préstamos'],['sales','Ventas'],['cigarros','Cuadre de cigarros'],['rendicionesIsla','Rendiciones de isla'],['planillasTienda','Planillas de tienda'],['salesAnalysis','Análisis de ventas'],['fuel','Comisiones'],['tanks','Estanques'],['recepcion','Recepción del camión'],['residuos','Residuos y derrames'],['codiva','Codiva'],['reports','Reportes'],['monthClose','Cierre de mes']]],
    ['Tienda y compras',[['inventory','Inventarios'],['reposicion','Reposición'],['coffee','Máquinas de café'],['mermas','Vencimientos y mermas'],['produccion','Producción del día'],['temperaturas','Temperaturas'],['insumos','Insumos de la tienda'],['invoices','Facturas y compras'],['invcost','Costo de facturas'],['suppliers','Proveedores']]],
    ['Sistema',[['audit','Historial'],['history','Historial y restaurar'],['pushAlerts','Avisos al celular'],['settings','Configuración']]]
  ];
  const menuState={open:new Set(['Hoy']),query:''};
  let menuArgs=null;
  function syncMenuSig(){const root=$('v19PaneActions');if(root&&menuArgs)root.dataset.menuSig=buildMenu(...menuArgs)}
  const norm=text=>String(text||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
  function menuIcon(view){
    const svg=window.ShiftControlPapel?.icon?.(view);
    return svg||'<span aria-hidden="true">•</span>';
  }
  function buildMenu(home,showOperationalHome,canOpen){
    const activeView=document.querySelector('.view.active')?.id||'';
    const workBadge=parseInt($('workcenterNavBadge')?.textContent||'0',10)||0;
    const tile=(view,label)=>`<button type="button" class="mm-tile ${view===activeView?'on':''}" data-menu-text="${esc(norm(label))}" onclick="v19Go('${view}')"><span class="mm-ic">${menuIcon(view)}</span><b>${esc(label)}</b>${view==='workcenter'&&workBadge?`<span class="bd">${workBadge}</span>`:''}</button>`;
    const homeTile=(view,label,note,primary)=>`<button type="button" class="mm-big ${primary?'pri':''}" data-menu-text="${esc(norm(label))}" onclick="v19Go('${view}')"><span class="mm-ic">${menuIcon(view)}</span><div><b>${esc(label)}</b><small>${esc(note)}</small></div></button>`;
    const groups=MENU_GROUPS.map(([title,items])=>{
      const visible=items.filter(([view])=>canOpen(view));
      if(!visible.length)return '';
      const open=menuState.open.has(title)||!!menuState.query;
      return `<div class="mm-grp ${open?'open':''}" data-group="${esc(title)}"><button type="button" class="mm-gh" aria-expanded="${open}" onclick="v19MenuToggle('${esc(title)}')"><span>${esc(title)}<em>${visible.length}</em></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button><div class="mm-grid">${visible.map(([view,label])=>tile(view,label)).join('')}</div></div>`;
    }).join('');
    return `
      <label class="mm-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" id="v19MenuSearch" placeholder="Buscar módulo…" autocomplete="off" value="${esc(menuState.query)}" oninput="v19MenuSearch(this.value)"></label>
      <div class="mm-home">${homeTile(home.view,home.label,home.view==='admin-inbox'?'Pendientes y decisiones':'Estado del turno',true)}${showOperationalHome?homeTile('operational-home','Inicio operativo','Estado del turno',false):''}${canOpen('dia')&&home.view==='admin-inbox'?homeTile('dia','Mi día','Subir lo del día y qué falta',false):''}</div>
      ${groups}
      <div class="mm-empty" id="v19MenuEmpty" hidden>No hay módulos que coincidan.</div>`;
  }
  function applyMenuFilter(){
    const root=$('v19PaneActions');
    if(!root)return;
    const q=norm(menuState.query).trim();
    let shown=0;
    root.querySelectorAll('[data-menu-text]').forEach(el=>{
      const match=!q||el.dataset.menuText.includes(q);
      el.hidden=!match;
      if(match)shown++;
    });
    root.querySelectorAll('.mm-grp').forEach(group=>{
      const any=[...group.querySelectorAll('[data-menu-text]')].some(el=>!el.hidden);
      group.hidden=!any;
      const open=menuState.open.has(group.dataset.group)||!!q;
      group.classList.toggle('open',open);
      group.querySelector('.mm-gh')?.setAttribute('aria-expanded',String(open));
    });
    const empty=$('v19MenuEmpty');
    if(empty)empty.hidden=!q||shown>0;
  }
  // Un solo grupo abierto a la vez, igual que en la barra lateral.
  window.v19MenuToggle=function(title){
    const wasOpen=menuState.open.has(title);
    menuState.open.clear();
    if(!wasOpen)menuState.open.add(title);
    applyMenuFilter();
    syncMenuSig();
  };
  window.v19MenuSearch=function(value){
    menuState.query=String(value||'');
    applyMenuFilter();
    syncMenuSig();
  };
  // render() corre cada 1,5 s: solo se toca el DOM si algo cambió, para no
  // despertar a los observadores de la página ni gastar batería.
  const setText=(el,text)=>{if(el.textContent!==text)el.textContent=text};
  const setHtml=(el,html)=>{if(el.dataset.renderSig!==html){el.innerHTML=html;el.dataset.renderSig=html}};
  function render(){
    const n=noticeCount(),t=taskCount(),total=n+t,badge=$('v19CommandBadge');if(badge){setText(badge,String(total));badge.style.display=total?'grid':'none'}
    const title=$('v50CenterTitle');if(title){const h=new Date().getHours();const greeting=h<12?'Buenos días':h<19?'Buenas tardes':'Buenas noches';const name=($('roleName')?.textContent||'').trim().split(' ')[0];setText(title,name?`${greeting}, ${name}`:greeting)}
    const role=window.ShiftControlPermissions?.getRole?.();
    const home=role==='ADMIN'
      ?{view:'admin-inbox',label:'Bandeja ADMIN',description:'Pendientes críticos y revisión operacional'}
      :{view:'operational-home',label:'Inicio operativo',description:'Estado del turno y alertas clave'};
    const canOpen=view=>window.ShiftControlPermissions?.canOpenView?.(view)===true;
    const showOperationalHome=home.view!=='operational-home'&&canOpen('operational-home');
    const group=(title,items)=>{
      const buttons=items.filter(item=>canOpen(item.view)).map(item=>`<button class="v50-center-item" onclick="v19Go('${item.view}')"><span>${item.icon}</span><strong>${esc(item.label)}</strong><small>${esc(item.description)}</small></button>`).join('');
      return buttons?`<div class="v50-center-group"><div class="v50-center-group-title">${esc(title)}</div><div class="v50-center-list">${buttons}</div></div>`:'';
    };
    const actions=$('v19PaneActions');
    if(actions){
      menuArgs=[home,showOperationalHome,canOpen];
      const html=buildMenu(...menuArgs);
      if(actions.dataset.menuSig!==html){actions.innerHTML=html;actions.dataset.menuSig=html;applyMenuFilter()}
    }
    const notices=$('v19PaneNotices');if(notices)setHtml(notices,`<div class="v19-section-title">Resumen</div><div class="v19-summary-list"><div class="v19-summary-item" onclick="v19Action('notifications')"><span class="v19-summary-icon">🔔</span><div><strong>${n?n+' asunto(s) por revisar':'Todo al día'}</strong><small>${n?'Abrir el centro completo de notificaciones':'No hay alertas relevantes'}</small></div><span>↗</span></div><div class="v19-summary-item" onclick="v19Action('task')"><span class="v19-summary-icon">☑</span><div><strong>${t?t+' pendiente(s)':'Sin pendientes manuales'}</strong><small>Crear o revisar tareas operativas</small></div><span>↗</span></div></div>`);
    const nav=$('v19PaneNavigate');if(nav){const links=[[role==='ADMIN'?'▧':'◆',home.label,home.view],...(showOperationalHome?[['◆','Inicio operativo','operational-home']]:[]),['◉','Operación del día','today'],['◫','Centro ejecutivo','dashboard'],['▣','Centro de trabajo','workcenter'],['◷','Registro real','actual'],['▦','Planificación','planning'],['◉','Trabajadores','employees'],['$','Finanzas','finance'],['↗','Reportes','reports'],['≡','Historial de actividad','audit'],['⚙','Configuración','settings'],['🧾','Facturas y compras','invoices'],['▦','Inventarios','inventory']].filter(x=>canOpen(x[2]));setHtml(nav,`<div class="v19-section-title">Accesos rápidos</div><div class="v19-nav-list">${links.map(x=>`<div class="v19-nav-item" onclick="v19Go('${x[2]}')"><span class="v19-summary-icon">${x[0]}</span><div><strong>${esc(x[1])}</strong><small>Abrir módulo</small></div><span>↗</span></div>`).join('')}</div>`)}
  }
  window.v19Go=go;
  function installWorkerSearch(){const sec=$('employees');if(!sec||sec.querySelector('.v19-worker-toolbar'))return;const input=$('employeeSearch');if(!input)return;const wrap=document.createElement('div');wrap.className='v19-worker-toolbar';const toggle=document.createElement('button');toggle.className='v19-search-toggle';toggle.type='button';toggle.title='Buscar trabajador';toggle.setAttribute('aria-label','Buscar trabajador');toggle.textContent='⌕';toggle.onclick=()=>{wrap.classList.toggle('search-open');if(wrap.classList.contains('search-open'))setTimeout(()=>input.focus(),20);else{input.value='';if(typeof window.renderEmployees==='function')window.renderEmployees()}};input.parentNode.insertBefore(wrap,input);wrap.appendChild(input);wrap.appendChild(toggle)}
  document.addEventListener('keydown',e=>{if(e.key==='Escape')window.v19CloseCommandCenter();if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();window.v19OpenCommandCenter()}});
  let renderTimer=null;
  function init(){document.querySelector('.v18-station-context')?.remove();document.querySelector('.v18-notification-fab')?.remove();installWorkerSearch();render();if(!renderTimer)renderTimer=setInterval(render,1500)}
  document.addEventListener('DOMContentLoaded',()=>setTimeout(init,120));setTimeout(init,700);
})();

/* V31 · Registro real móvil compacto */
(function(){
  const monthNames=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const mobile=()=>window.matchMedia('(max-width: 767px)').matches;
  function syncPeriodSelect(){
    const select=document.getElementById('v31ActualPeriod');
    const month=document.getElementById('actualMonth');
    const year=document.getElementById('actualYear');
    if(select&&month&&year) select.value=year.value+'-'+month.value;
  }
  function buildPeriodOptions(select){
    if(select.options.length)return;
    const year=document.getElementById('actualYear');
    const years=year?[...year.options].map(o=>o.value):[];
    years.forEach(y=>monthNames.forEach((name,index)=>{
      const option=document.createElement('option');
      option.value=y+'-'+String(index+1).padStart(2,'0');
      option.textContent=name+' '+y;
      select.appendChild(option);
    }));
  }
  function changePeriod(value){
    const [year,month]=String(value).split('-');
    const monthSelect=document.getElementById('actualMonth');
    const yearSelect=document.getElementById('actualYear');
    if(!monthSelect||!yearSelect)return;
    monthSelect.value=month;
    yearSelect.value=year;
    if(typeof window.renderActualCalendar==='function')window.renderActualCalendar();
  }
  function moveNotice(){
    const section=document.getElementById('actual');
    const notice=section?.querySelector(':scope > .notice');
    const shell=section?.querySelector('.calendar-shell');
    const toolbar=section?.querySelector('.toolbar');
    if(!notice||!shell||!toolbar)return;
    if(mobile()){
      if(shell.nextElementSibling!==notice)shell.insertAdjacentElement('afterend',notice);
    }else if(toolbar.nextElementSibling!==notice){
      toolbar.insertAdjacentElement('afterend',notice);
    }
  }
  function install(){
    const section=document.getElementById('actual');
    if(!section)return;
    const heading=section.querySelector('.topbar > div:first-child');
    if(heading&&!heading.querySelector('.v31-actual-today')){
      const today=document.createElement('button');
      today.type='button';
      today.className='v31-actual-today';
      today.textContent='Hoy';
      today.onclick=()=>{if(typeof window.goActualCurrentMonth==='function')window.goActualCurrentMonth()};
      heading.appendChild(today);
    }
    if(!section.querySelector('.v31-actual-mobile-nav')){
      const nav=document.createElement('div');
      nav.className='v31-actual-mobile-nav';
      nav.innerHTML='<button type="button" aria-label="Mes anterior">‹</button><select id="v31ActualPeriod" class="v31-actual-period" aria-label="Mes y año"></select><button type="button" aria-label="Mes siguiente">›</button>';
      const toolbar=section.querySelector('.toolbar');
      toolbar?.insertAdjacentElement('beforebegin',nav);
      const buttons=nav.querySelectorAll('button');
      buttons[0].onclick=()=>{if(typeof window.moveActualMonth==='function')window.moveActualMonth(-1)};
      buttons[1].onclick=()=>{if(typeof window.moveActualMonth==='function')window.moveActualMonth(1)};
      const select=nav.querySelector('select');
      buildPeriodOptions(select);
      select.onchange=e=>changePeriod(e.target.value);
    }
    syncPeriodSelect();
    moveNotice();
  }
  const oldRender=window.renderActualCalendar;
  if(typeof oldRender==='function'){
    window.renderActualCalendar=function(){
      const result=oldRender.apply(this,arguments);
      setTimeout(()=>{install();syncPeriodSelect();moveNotice()},0);
      return result;
    };
  }
  window.addEventListener('resize',()=>setTimeout(moveNotice,40));
  document.addEventListener('DOMContentLoaded',()=>setTimeout(install,220));
  setTimeout(install,850);
})();
