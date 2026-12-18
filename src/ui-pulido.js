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

  // Movimiento suave al entrar a una pantalla: los bloques aparecen con un
  // fundido (CSS .ui-enter, sección 15 de ui-pulido.css) y las cifras grandes
  // suben contando. La clase se quita a los 700 ms, así los redibujos
  // posteriores no se vuelven a animar. Con «reducir movimiento» no se anima.
  const reduceMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const NUMBER=/^(\$\s?)?\d{1,3}(\.\d{3})*$/;
  function countUp(view){
    if(reduceMotion?.matches)return;
    view.querySelectorAll('strong,b,big,span,div,h3,h4').forEach(el=>{
      if(el.children.length||!el.offsetParent)return;
      const text=el.textContent.trim();
      if(!NUMBER.test(text))return;
      if(parseFloat(getComputedStyle(el).fontSize)<22)return;
      const money=text.startsWith('$');
      const target=Number(text.replace(/[^\d]/g,''));
      if(!(target>=2))return;
      const format=n=>money?'$'+n.toLocaleString('es-CL'):text.includes('.')?n.toLocaleString('es-CL'):String(n);
      const start=performance.now(),duration=650;
      let shown=text;
      const step=now=>{
        // Si el módulo redibujó la cifra mientras tanto, no se toca más
        if(el.textContent!==shown)return;
        const t=Math.min(1,(now-start)/duration);
        shown=t>=1?text:format(Math.max(1,Math.round(target*(1-Math.pow(1-t,3)))));
        el.textContent=shown;
        if(t<1)requestAnimationFrame(step);
      };
      shown=format(1);el.textContent=shown;
      requestAnimationFrame(step);
    });
  }
  function watchViews(){
    document.querySelectorAll('.view').forEach(view=>{
      let wasActive=view.classList.contains('active');
      new MutationObserver(()=>{
        const active=view.classList.contains('active');
        if(active&&!wasActive){
          view.classList.add('ui-enter');
          clearTimeout(view._uiEnterTimer);
          view._uiEnterTimer=setTimeout(()=>view.classList.remove('ui-enter'),700);
          // Las pantallas se dibujan justo después de activarse: contar en el cuadro siguiente
          requestAnimationFrame(()=>requestAnimationFrame(()=>countUp(view)));
        }
        wasActive=active;
      }).observe(view,{attributes:true,attributeFilter:['class']});
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',watchViews);
  else watchViews();
})();
