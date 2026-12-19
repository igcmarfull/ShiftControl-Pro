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

  // Íconos de línea (mismo trazo que el resto de la app) para reemplazar los
  // símbolos de texto (§ ✉ ▭ ⌕ ⚙ ◷ ⇄ ⚡…), que cambian de forma según el
  // teléfono. uiIcon('mail') devuelve el <svg>; uiGlyph('◷') traduce un
  // símbolo antiguo y, si no lo conoce, lo devuelve tal cual.
  const ICON_PATHS={
    doc:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    docPlus:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',
    checkCircle:'<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16 9.8"/>',
    check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    mail:'<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
    alert:'<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.01"/>',
    car:'<path d="M5 17h14M6 17v2M18 17v2M4 13l2-6h12l2 6v4H4z"/><path d="M8 14h.01M16 14h.01"/>',
    shirt:'<path d="M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3a4 4 0 0 1-8 0"/>',
    award:'<circle cx="12" cy="9" r="6"/><path d="m8.5 14-1.5 7 5-3 5 3-1.5-7"/>',
    sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"/><circle cx="12" cy="12" r="6.5"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    download:'<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>',
    upload:'<path d="M12 20V8M7 13l5-5 5 5M5 4h14"/>',
    target:'<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>',
    swap:'<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
    circle:'<circle cx="12" cy="12" r="7"/>',
    external:'<path d="M7 17 17 7M9 7h8v8"/>',
    refresh:'<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
    bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    close:'<path d="M6 6l12 12M18 6 6 18"/>',
    bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0"/>',
    plus:'<path d="M12 5v14M5 12h14"/>'
  };
  const GLYPHS={'§':'doc','✓':'check','✉':'mail','!':'alert','▭':'car','▣':'calendar','★':'award','☀':'sun','⌕':'search','⚙':'gear','◷':'clock','↓':'download','↑':'upload','⊖':'target','⇄':'swap','↔':'swap','○':'clock','↗':'external','↻':'refresh','⚡':'bolt','✕':'close'};
  window.uiIcon=function(name,extraClass){
    const paths=ICON_PATHS[name];
    if(!paths)return '';
    return `<svg class="ui-ico${extraClass?' '+extraClass:''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;
  };
  window.uiGlyph=function(ch,extraClass){
    return GLYPHS[ch]?window.uiIcon(GLYPHS[ch],extraClass):String(ch??'');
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
