(function(){
  'use strict';
  const ICONS={
    home:'<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    inbox:'<path d="M3 13l3-8h12l3 8"/><path d="M3 13v6h18v-6h-5l-1 3H9l-1-3z"/>',
    moon:'<path d="M20 14a8 8 0 1 1-9-11 6.5 6.5 0 0 0 9 11z"/>',
    sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    layout:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
    work:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    check:'<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    alert:'<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
    list:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    swap:'<path d="M7 4L3 8l4 4"/><path d="M3 8h14"/><path d="M17 20l4-4-4-4"/><path d="M21 16H7"/>',
    cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    week:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 10v11M13 10v11"/>',
    cup:'<path d="M5 8h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z"/><path d="M17 10h2a2 2 0 0 1 0 4h-2"/><path d="M9 3v2M13 3v2"/>',
    truck:'<path d="M10 17h4V5H2v12h3"/><path d="M14 8h4l4 4v5h-3"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
    star:'<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    dollar:'<path d="M12 2v20"/><path d="M17 6.5C16 5 14.3 4.5 12 4.5c-2.8 0-4.5 1.2-4.5 3.2 0 4.8 9.5 2.3 9.5 7.1 0 2-1.8 3.4-5 3.4-2.4 0-4.2-.7-5.3-2.3"/>',
    team:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    chart:'<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
    doc:'<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    gear:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    partner:'<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 11a3 3 0 1 0 0-6"/><path d="M18 20a6 6 0 0 0-3-5.2"/>',
    receipt:'<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    box:'<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8M12 13v8"/>',
    drop:'<path d="M12 3s6 6.2 6 10.5A6 6 0 0 1 6 13.5C6 9.2 12 3 12 3z"/><path d="M9.5 14a2.5 2.5 0 0 0 2.5 2.5"/>',
    repeat:'<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    userx:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="m17 8 4 4M21 8l-4 4"/>',
    clockplus:'<path d="M20.5 13A8.5 8.5 0 1 1 11 3.5"/><path d="M11 7v5l3 2"/><path d="M19 2v6M16 5h6"/>',
    bag:'<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    trend:'<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    report:'<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 17v-3M12 17v-6M15 17v-4"/>',
    calc:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15v3"/>',
    restore:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    bell:'<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    shield:'<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    history:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    tank:'<rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M6 13h12"/><path d="M10 8h4"/>',
    wrench:'<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
    request:'<path d="M4 4h16v12H8l-4 4z"/><path d="m9 10 2 2 4-4"/>',
    lock:'<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.5v2"/>',
    sheet:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 4v16M15 4v16"/>',
    clip:'<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 4.5V3.5h6v1M8.5 10h7M8.5 13.5h7M8.5 17h4"/>',
    upday:'<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
    agenda:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M7 13.5h2M11 13.5h2M15 13.5h2M7 16.5h2M11 16.5h2"/>',
    cases:'<circle cx="10.5" cy="10.5" r="6"/><path d="m20 20-5-5M10.5 7.5v3.5M10.5 13.5h.01"/>',
    inspect:'<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    qr:'<rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1"/><path d="M14 14h3v3h-3zM20.5 14v.01M14 20.5h.01M17 20.5h3.5V17"/>',
    restock:'<path d="M3 7.5 12 3l9 4.5-9 4.5z"/><path d="M3 7.5V17l9 4.5 9-4.5V7.5M12 12v9.5"/>',
    todo:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
    truckseal:'<path d="M2.5 6.5h11v9h-11zM13.5 10h4l3 3v2.5h-7"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/><path d="m6 11 1.5 1.5L10.5 9"/>',
    waste:'<path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13"/><path d="M12 11s-2.2 2.5-2.2 4a2.2 2.2 0 0 0 4.4 0c0-1.5-2.2-4-2.2-4z"/>',
    shrink:'<path d="M7 3h10v4a5 5 0 0 1-10 0z"/><path d="M12 12v4M8 21h8M10 16h4l1 5H9z"/>',
    oven:'<rect x="3" y="5" width="18" height="15" rx="2.5"/><path d="M3 9h18M7 7h.01M10 7h.01"/><rect x="7" y="12" width="10" height="5" rx="1"/>',
    vest:'<path d="M8 3 4 6v14h6v-6h4v6h6V6l-4-3-2 3h-4z"/><path d="M4 12h6M14 12h6"/>',
    megaphone:'<path d="M4 10v4h3l7 4V6L7 10z"/><path d="M17 9a3.5 3.5 0 0 1 0 6M7 14l1 5h2.5l-1-5"/>',
    idcard:'<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16a3.4 3.4 0 0 1 6.4 0M14.5 10h3.5M14.5 13.5h3.5"/>',
    ledger:'<path d="M6 3h11a2 2 0 0 1 2 2v16H7a2 2 0 0 1-2-2V4a1 1 0 0 1 1-1z"/><path d="M5 18a2 2 0 0 1 2-2h12M9 7h6M9 10.5h6"/>',
    thermo:'<path d="M10 4a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 9v6"/>',
    supply:'<path d="M6 8h12l-1.4 12H7.4z"/><path d="M5 5h14v3H5z"/><path d="M10 12h4"/>',
    eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    meeting:'<circle cx="8" cy="8" r="2.5"/><circle cx="16" cy="8" r="2.5"/><path d="M3.5 16a4.5 4.5 0 0 1 9 0M11.5 16a4.5 4.5 0 0 1 9 0M4 20h16"/>',
    grad:'<path d="m2.5 9 9.5-4.5L21.5 9 12 13.5z"/><path d="M6.5 11v4.5c1.5 1.5 3.5 2 5.5 2s4-.5 5.5-2V11M21.5 9v5"/>',
    cash:'<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>',
    cig:'<rect x="2.5" y="13" width="15" height="4.5" rx="1"/><path d="M14 13v4.5M20 13v4.5M17 9.5c0-1.8 2-1.8 2-3.6S17 4 17 2.5"/>',
    advance:'<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5h.01M17.5 14.5h.01"/>',
    hourglass:'<path d="M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9"/>',
    weeksum:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 9h16M8 3v4M16 3v4M8 17v-3M12 17v-5M16 17v-2"/>',
    sign:'<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/><path d="M13 20h7"/>',
    result:'<path d="M4 20h16"/><path d="M6 16V9M10 16V5M14 16v-4M18 16V7"/>',
    portal:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/><circle cx="12" cy="9" r="2"/><path d="M9.5 14a2.5 2.5 0 0 1 5 0"/>',
    paycal:'<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M12 12.5v5M13.6 13.4h-2.3a1 1 0 0 0 0 2h1.4a1 1 0 0 1 0 2h-2.3"/>'
  };
  const MAP={'operational-home':'home','admin-inbox':'inbox','daily-summary':'moon','today':'sun','dashboard':'layout','workcenter':'work','actual':'clock','execution':'check','absences':'userx','incidents':'alert','checklists':'list','handoff':'swap','planning':'cal','weekly':'week','employees':'users','evaluations':'star','additional':'clockplus','finance':'dollar','team':'team','reports':'report','audit':'history','settings':'gear','invoices':'receipt','invcost':'calc','documents':'doc','salesAnalysis':'trend','rolPlanning':'repeat','suppliers':'truck','coffee':'cup','sales':'bag','inventory':'box','fuel':'drop','tanks':'tank','maintenance':'wrench','requests':'request','monthClose':'lock','payments':'paycal','monthResult':'result','signDocs':'sign','extraCost':'chart','workerAccess':'portal','history':'restore','legal':'shield','pushAlerts':'bell','weekSummary':'weeksum','expiries':'hourglass','codiva':'sheet','dia':'upday','semana':'agenda','casos':'cases','inspections':'inspect','rondas':'qr','reposicion':'restock','pendientes':'todo','recepcion':'truckseal','residuos':'waste','mermas':'shrink','produccion':'oven','uniformes':'vest','comunicados':'megaphone','capacitaciones':'grad','anticipos':'advance','cigarros':'cig','rendicionesIsla':'cash','planillasTienda':'clip','personas':'idcard','liquidaciones':'receipt','socio':'partner','contador':'ledger','reuniones':'meeting','temperaturas':'thermo','insumos':'supply','incognito':'eye'};
  const SVG_ATTR='viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const FAV_KEY='shiftcontrol.nav.favorites';
  const STAR='<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>';
  const root=()=>document.querySelector('.sidebar .nav');

  // Pantallas fijadas por la persona en este navegador (lista de data-view).
  function readFavs(){
    try{const raw=localStorage.getItem(FAV_KEY);const v=raw?JSON.parse(raw):null;return Array.isArray(v)?v.filter(x=>typeof x==='string'):[]}catch(_){return []}
  }
  function writeFavs(list){try{localStorage.setItem(FAV_KEY,JSON.stringify(list))}catch(_){}}

  function icons(nav){
    nav.querySelectorAll('.nav-btn[data-view]').forEach(b=>{
      const s=b.querySelector(':scope > span');
      if(!s||s.classList.contains('mk-ico'))return;
      const name=MAP[b.dataset.view]||'doc';
      s.className='mk-ico';
      s.innerHTML=`<svg ${SVG_ATTR}>${ICONS[name]}</svg>`;
    });
  }

  function visibleCount(group){
    const was=group.classList.contains('mk-collapsed');
    if(was)group.classList.remove('mk-collapsed');
    const n=[...group.querySelectorAll('.nav-btn')].filter(b=>getComputedStyle(b).display!=='none').length;
    if(was)group.classList.add('mk-collapsed');
    return n;
  }

  function setCollapsed(group,collapsed){
    group.classList.toggle('mk-collapsed',collapsed);
    group.querySelector('.nav-group-title')?.setAttribute('aria-expanded',collapsed?'false':'true');
  }
  function collapseOthers(nav,keep){
    nav.querySelectorAll('.nav-group:not(.mk-fav)').forEach(o=>{if(o!==keep&&!o.classList.contains('mk-collapsed'))setCollapsed(o,true)});
  }

  function groups(nav){
    nav.querySelectorAll('.nav-group').forEach(g=>{
      const t=g.querySelector('.nav-group-title');
      if(!t||t.dataset.mkReady)return;
      const label=t.textContent.trim();
      t.dataset.mkReady='1';
      t.dataset.label=label;
      t.setAttribute('role','button');
      t.setAttribute('tabindex','0');
      t.innerHTML=`<span>${label}</span><span class="mk-n"></span><svg class="mk-chev" ${SVG_ATTR}><path d="M6 9l6 6 6-6"/></svg>`;
      // Un solo grupo abierto a la vez: al cargar, el de la pantalla activa.
      g.classList.toggle('mk-collapsed',!g.querySelector('.nav-btn.active'));
      t.setAttribute('aria-expanded',g.classList.contains('mk-collapsed')?'false':'true');
      const toggle=()=>{
        const opening=g.classList.contains('mk-collapsed');
        if(opening)collapseOthers(nav,g);
        setCollapsed(g,!opening);
      };
      t.addEventListener('click',toggle);
      t.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle()}});
    });
    counts(nav);
  }

  function counts(nav){
    nav.querySelectorAll('.nav-group').forEach(g=>{
      const n=g.querySelector('.mk-n');
      if(n)n.textContent=String(visibleCount(g));
    });
  }

  // Estrella en cada pantalla para fijarla arriba, en «Fijados». Las copias
  // fijadas abren la pantalla con un clic en el botón original del menú.
  function pins(nav){
    nav.querySelectorAll('.nav-group .nav-btn[data-view]').forEach(b=>{
      if(b.querySelector('.mk-pin'))return;
      const pin=document.createElement('span');
      pin.className='mk-pin';
      pin.setAttribute('role','button');
      pin.setAttribute('tabindex','0');
      pin.innerHTML=`<svg ${SVG_ATTR}>${STAR}</svg>`;
      b.appendChild(pin);
    });
    const onPin=e=>{
      const pin=e.target.closest('.mk-pin');
      if(!pin)return;
      if(e.type==='keydown'&&e.key!=='Enter'&&e.key!==' ')return;
      e.preventDefault();
      e.stopPropagation();
      const view=pin.closest('.nav-btn')?.dataset.view;
      if(!view)return;
      const favs=readFavs();
      writeFavs(favs.includes(view)?favs.filter(v=>v!==view):[...favs,view]);
      renderFavs(nav);
    };
    nav.addEventListener('click',onPin,true);
    nav.addEventListener('keydown',onPin,true);
  }

  function renderFavs(nav){
    let g=nav.querySelector('.nav-group.mk-fav');
    if(!g){
      g=document.createElement('div');
      g.className='nav-group mk-fav';
      g.innerHTML='<div class="nav-group-title">Fijados</div>';
      nav.prepend(g);
    }
    g.querySelectorAll('.nav-btn').forEach(b=>b.remove());
    const favs=readFavs();
    favs.forEach(view=>{
      const original=nav.querySelector(`.nav-group:not(.mk-fav) .nav-btn[data-view="${view}"]`);
      if(!original)return;
      const copy=original.cloneNode(true);
      copy.removeAttribute('id');
      copy.querySelectorAll('[id]').forEach(x=>x.removeAttribute('id'));
      copy.querySelectorAll('.v52-nav-badge').forEach(x=>x.remove());
      copy.classList.remove('active');
      copy.classList.add('mk-fav-btn');
      copy.addEventListener('click',()=>{
        original.click();
        nav.querySelectorAll('.nav-btn.active').forEach(x=>x.classList.remove('active'));
        copy.classList.add('active');
      });
      g.appendChild(copy);
    });
    g.style.display=g.querySelector('.nav-btn')?'':'none';
    nav.querySelectorAll('.mk-pin').forEach(pin=>{
      const on=favs.includes(pin.closest('.nav-btn')?.dataset.view);
      pin.classList.toggle('on',on);
      pin.setAttribute('aria-pressed',on?'true':'false');
      pin.setAttribute('aria-label',on?'Quitar de Fijados':'Fijar arriba');
      pin.title=on?'Quitar de Fijados':'Fijar arriba';
    });
  }

  let lastActive=null;
  function expandActive(nav){
    // Solo al cambiar de pantalla: abre su grupo y cierra los demás. Si la
    // pantalla está entre las fijadas, el resto del menú no cambia.
    const a=nav.querySelector('.mk-fav .nav-btn.active')||nav.querySelector('.nav-group:not(.mk-fav) .nav-btn.active');
    if(!a||a===lastActive)return;
    lastActive=a;
    const g=a.closest('.nav-group');
    if(g&&!g.classList.contains('mk-fav')&&g.classList.contains('mk-collapsed')){
      collapseOthers(nav,g);
      setCollapsed(g,false);
    }
    if(typeof a.scrollIntoView==='function')a.scrollIntoView({block:'nearest'});
  }

  function init(){
    const nav=root();
    if(!nav||nav.dataset.mkPapel)return;
    nav.dataset.mkPapel='1';
    icons(nav);
    groups(nav);
    pins(nav);
    renderFavs(nav);
    // counts() y expandActive() alteran clases del propio menú: se vacía la cola de cada observador
    // después de actuar para que esos cambios no vuelvan a dispararlo.
    const navObs=new MutationObserver(()=>{expandActive(nav);counts(nav);navObs.takeRecords()});
    navObs.observe(nav,{subtree:true,attributes:true,attributeFilter:['class','style','hidden']});
    const bodyObs=new MutationObserver(()=>{counts(nav);navObs.takeRecords()});
    bodyObs.observe(document.body,{attributes:true,attributeFilter:['data-role','class']});
    // Los permisos por rol ocultan botones después de la carga: recalcular los contadores
    setTimeout(()=>counts(nav),1500);
  }

  // Nombre del grupo del menú sobre el título de cada pantalla y cifras en
  // cero atenuadas. Las pantallas se vuelven a dibujar seguido: se revisa
  // tras cada cambio del DOM, una vez por cuadro, y solo se toca lo que falta.
  const ZERO=/^(\$\s?0|0|—|0\s?L|0\s?%|—\s?L)$/;
  function eyebrows(nav){
    nav.querySelectorAll('.nav-group:not(.mk-fav)').forEach(g=>{
      const t=g.querySelector('.nav-group-title');
      const label=(t?.dataset.label||t?.textContent||'').trim();
      if(!label)return;
      g.querySelectorAll('.nav-btn[data-view]').forEach(b=>{
        // Inicio operativo tiene su propia portada; la Bandeja dibuja su título en .abx-head
        if(b.dataset.view==='operational-home')return;
        const view=document.getElementById(b.dataset.view);
        const h=view?.querySelector('.abx-head h3')||view?.querySelector('h1,h2');
        if(!h)return;
        const prev=h.previousElementSibling;
        if(prev?.classList.contains('mk-eyebrow')){if(prev.textContent!==label)prev.textContent=label;return}
        if(prev?.classList.contains('eyebrow'))prev.classList.add('mk-replaced');
        const e=document.createElement('span');
        e.className='mk-eyebrow';
        e.textContent=label;
        h.before(e);
      });
    });
  }
  function zeros(){
    document.querySelectorAll('.view.active .metric-value,.view.active .invoices-kpi-value,.view.active .card>strong,.view.active [class*=kpi] big,.view.active [class*=kpi] strong').forEach(el=>{
      if(el.children.length>1)return;
      const z=ZERO.test(el.textContent.trim());
      if(el.classList.contains('mk-zero')!==z)el.classList.toggle('mk-zero',z);
    });
  }
  function initPage(){
    const nav=root();
    if(!nav||document.body.dataset.mkPage)return;
    document.body.dataset.mkPage='1';
    let frame=0;
    const run=()=>{frame=0;eyebrows(nav);zeros()};
    new MutationObserver(()=>{if(!frame)frame=requestAnimationFrame(run)})
      .observe(document.body,{childList:true,subtree:true,characterData:true});
    run();
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initPage);else initPage();
  function icon(view){
    const name=MAP[view]||'doc';
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  }
  window.ShiftControlPapel={init,icon};
})();
