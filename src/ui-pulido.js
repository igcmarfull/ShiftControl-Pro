(function(){
  'use strict';
  // Esqueleto de carga: la forma de la página con un brillo suave mientras
  // llegan los datos del servidor (en vez de «Cargando…»). Lo usan Ventas,
  // Máquinas de café, Comisiones, Control de efectivo y Proveedores.
  window.uiSkeleton=function(label,options){
    const opts=options||{};
    const esc=value=>String(value||'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const kpi='<div class="sk-card"><div class="sk sk-l"></div><div class="sk sk-n"></div><div class="sk sk-s"></div></div>';
    const bars=[60,82,45,90,70,55,96,64,40,78,88,52].map(h=>`<div class="sk" style="height:${h}%"></div>`).join('');
    const row='<div class="sk-row"><div class="sk sk-av"></div><div class="sk sk-w70"></div><div class="sk"></div><div class="sk sk-w60"></div><div class="sk sk-w50"></div></div>';
    return `<div class="sk-wrap" aria-busy="true" role="status"><div class="sk-hint"><i></i>${esc(label||'Cargando…')}</div>`+
      (opts.tabs===false?'':'<div class="sk-tabs">'+'<div class="sk"></div>'.repeat(5)+'</div>')+
      `<div class="sk-kpis">${kpi.repeat(4)}</div>`+
      (opts.chart===false?'':`<div class="sk-card sk-chart">${bars}</div>`)+
      `<div class="sk-card sk-rows">${row.repeat(opts.rows||5)}</div></div>`;
  };

  // Menús desplegables hechos con <details class="ui-menu"> (Planificación →
  // «Herramientas»): se cierran al hacer clic fuera o con Escape.
  function closeAll(except){
    document.querySelectorAll('details.ui-menu[open]').forEach(menu=>{if(menu!==except)menu.open=false});
  }
  document.addEventListener('click',event=>{closeAll(event.target.closest('details.ui-menu'))});
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    const open=document.querySelector('details.ui-menu[open]');
    if(!open)return;
    open.open=false;
    open.querySelector('summary')?.focus();
  });
})();
