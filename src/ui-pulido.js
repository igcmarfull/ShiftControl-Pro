(function(){
  'use strict';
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
