(function(){
  'use strict';
  // Dock del celular: cuatro pantallas a un toque y, al medio, el botón del
  // Centro de acciones que ya existía (.mobile-nav-center). Las pestañas
  // dependen del rol y solo se muestran las que ese rol puede abrir. El
  // cambio de pantalla y la marca de la pestaña activa los hace el manejador
  // que ya existe para .mobile-nav-btn[data-mobile-view] en index.html.
  const ICONS={
    today:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    planning:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    employees:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
    finance:'<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    'operational-home':'<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    handoff:'<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
    checklists:'<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    incidents:'<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.01"/>'
  };
  const LABELS={today:'Hoy',planning:'Turnos',employees:'Personal',finance:'Dinero','operational-home':'Inicio',handoff:'Entrega',checklists:'Checklist',incidents:'Incidencias'};
  const PREFERENCE={
    admin:['today','planning','employees','finance','incidents'],
    chief:['operational-home','today','handoff','checklists','planning','incidents']
  };
  let lastKey='';

  function allowed(view){
    if(typeof window.roleCanOpenView!=='function')return false;
    return window.roleCanOpenView(null,view);
  }
  function tab(view){
    return `<button type="button" class="mobile-nav-btn dock-tab" data-mobile-view="${view}" aria-label="${LABELS[view]}" title="${LABELS[view]}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[view]}</svg><small>${LABELS[view]}</small></button>`;
  }
  function refresh(){
    const nav=document.querySelector('.v48-mobile-nav');
    const center=nav?.querySelector('.mobile-nav-center');
    if(!nav||!center)return;
    const role=typeof window.getAppRole==='function'?window.getAppRole():null;
    const views=(PREFERENCE[role]||[]).filter(allowed).slice(0,4);
    const key=views.join(',');
    if(key===lastKey&&nav.querySelector('.dock-tab')?.parentNode===nav)return;
    lastKey=key;
    nav.querySelectorAll('.dock-tab').forEach(button=>button.remove());
    const half=Math.ceil(views.length/2);
    center.insertAdjacentHTML('beforebegin',views.slice(0,half).map(tab).join(''));
    center.insertAdjacentHTML('afterend',views.slice(half).map(tab).join(''));
    nav.classList.toggle('has-dock',views.length>0);
    nav.setAttribute('aria-label','Navegación del celular');
    const current=document.querySelector('.view.active')?.id;
    nav.querySelectorAll('.dock-tab').forEach(button=>button.classList.toggle('active',button.dataset.mobileView===current));
  }
  window.refreshMobileDock=refresh;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh,{once:true});
  else refresh();
})();
