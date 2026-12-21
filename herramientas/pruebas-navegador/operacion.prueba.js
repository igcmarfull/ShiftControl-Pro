// Operación: La semana, Casos para revisar, Fiscalizaciones, Rondas con QR y Reposición antes del peak
// (administración, jefas y portal). El reloj está en domingo 2026-12-20 10:00.
'use strict';
const assert=require('assert');

const ir=(p,v)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(600));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const TOKEN='0123456789abcdef0123456789abcdef';

// Rondas: un punto cada 1 hora desde las 07:00; la de 07:00 a tiempo, la de 08:00 atrasada, la de 09:00 sin hacer.
const RONDAS={
  round_points:[{id:'rp1',name:'Baño de clientes',area:'TIENDA',every_minutes:60,start_time:'07:00:00',end_time:'23:00:00',token:TOKEN,active:true,sort:0}],
  round_scans:[
    {id:'s1',point_id:'rp1',scanned_at:'2026-12-20T10:05:00Z',name:'Paula Contreras',status:'ok',source:'portal'},
    {id:'s2',point_id:'rp1',scanned_at:'2026-12-20T11:25:00Z',name:'Andrea Morales',status:'papel',note:'Sin papel en el baño 2',source:'portal'}
  ]
};
const REPO={active:true,day:'2026-12-20',dow:0,ready_by:17,weeks:6,days_with_sales:6,configured:3,
  items:[
    {product_id:'pp1',name:'Bebida cola 1,5 L',code:'COCA',unit:'unidad',place:'Bebidas',capacity:24,avg:14,done_at:null,done_by:null},
    {product_id:'pp2',name:'Agua mineral 500 ml',code:'AGUA',unit:'unidad',place:'Bebidas',capacity:30,avg:12,done_at:'2026-12-20T12:40:00Z',done_by:'Paula Contreras'},
    {product_id:'pp3',name:'Galletas de vino',code:'GAL',unit:'unidad',place:'Snacks',capacity:20,avg:8,done_at:null,done_by:null}
  ],
  config_items:[{product_id:'pp1',capacity:24,place:'Bebidas'},{product_id:'pp2',capacity:30,place:'Bebidas'},{product_id:'pp3',capacity:20,place:'Snacks'}]
};
const repoStub=`window.__REPO=${JSON.stringify(REPO)};window.__RPC={
  inv_restock_today:()=>window.__REPO,
  inv_restock_mark:a=>{const i=window.__REPO.items.find(x=>x.product_id===a.p_product_id);i.done_at=a.p_done?new Date().toISOString():null;i.done_by=a.p_done?'Admin Demo':null;return window.__REPO},
  inv_restock_config_save:a=>{window.__REPO_CFG=a.p_config;return window.__REPO}
};`;

module.exports=async function({abrir,prueba}){
  await prueba('la semana: 7 días con combustible, pagos, vencimientos y dotación',async()=>{
    const p=await abrir();
    await ir(p,'semana');
    await p.waitForSelector('#semanaRoot .wk-day',{timeout:5000});
    assert.strictEqual(await p.locator('#semanaRoot .wk-day').count(),7);
    const txt=await p.locator('#semanaRoot').innerText();
    assert.ok(/La semana/.test(txt),txt.slice(0,300));
    assert.ok(/Lo más urgente/.test(txt)&&/Dinero que sale/.test(txt)&&/Dotación/.test(txt),txt.slice(0,1500));
    assert.ok(await p.locator('.nav-btn[data-view="semana"]').count()>0,'falta en el menú');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('casos: agrupa señales del día y se marca revisado',async()=>{
    const p=await abrir();
    p.respuesta='Conversado con la jefa de isla';
    await ir(p,'casos');
    await p.waitForSelector('#casosRoot .sx-kpis',{timeout:5000});
    const txt=await p.locator('#casosRoot').innerText();
    assert.ok(/Casos para revisar/.test(txt),txt.slice(0,300));
    const n=await p.locator('#casosRoot [data-cs-done]').count();
    if(n){
      await p.locator('#casosRoot [data-cs-done]').first().click();
      await p.waitForTimeout(300);
      const s=await estado(p);
      const r=Object.values(s.caseReviews||{});
      assert.ok(r.length===1&&r[0].note==='Conversado con la jefa de isla',JSON.stringify(s.caseReviews));
      assert.strictEqual(await p.locator('#casosRoot [data-cs-done]').count(),n-1);
    }
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('fiscalizaciones: registrar visita con observación y marcarla corregida',async()=>{
    const p=await abrir();
    await ir(p,'inspections');
    await p.waitForSelector('#inspectionsRoot [data-in-new]',{timeout:5000});
    assert.ok(/Todavía no hay visitas/.test(await p.locator('#inspectionsRoot').innerText()));
    await p.click('#inspectionsRoot [data-in-new]');
    await p.waitForSelector('.in-ov .sx-mod');
    await p.selectOption('.in-ov [data-in-f="entity"]','SEC');
    await p.fill('.in-ov [data-in-f="summary"]','Revisión de extintores y señalética');
    await p.fill('.in-ov [data-in-o="text"][data-i="0"]','Cambiar extintor vencido de la tienda');
    await p.fill('.in-ov [data-in-o="owner"][data-i="0"]','Jefa de tienda');
    await p.fill('.in-ov [data-in-o="due"][data-i="0"]','2026-12-18');
    await p.click('.in-ov [data-in-save]');
    await p.waitForTimeout(500);
    assert.strictEqual(await p.locator('.in-ov').count(),0,await p.locator('.in-ov').innerText().catch(()=>''));
    let s=await estado(p);
    assert.strictEqual((s.inspections||[]).length,1);
    assert.strictEqual(s.inspections[0].observations[0].text,'Cambiar extintor vencido de la tienda');
    const txt=await p.locator('#inspectionsRoot').innerText();
    assert.ok(/1 vencida/.test(txt),txt.slice(0,800));
    // En la Bandeja ADMIN aparece la observación vencida.
    await ir(p,'admin-inbox');
    assert.ok(/Cambiar extintor vencido/.test(await p.locator('#admin-inbox').first().innerText()),'no está en la bandeja');
    await ir(p,'inspections');
    await p.locator('#inspectionsRoot [data-in-fix]').first().click();
    await p.waitForSelector('.in-ov [data-in-fix-ok]');
    await p.fill('.in-ov #inFixNote','Se cambió el 19-12');
    await p.click('.in-ov [data-in-fix-ok]');
    await p.waitForTimeout(500);
    s=await estado(p);
    const o=s.inspections[0].observations[0];
    assert.ok(o.done&&o.note==='Se cambió el 19-12',JSON.stringify(o));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('rondas: hora por hora, reportes y carteles',async()=>{
    const p=await abrir({antes:`window.__TABLES=${JSON.stringify(RONDAS)};`});
    await ir(p,'rondas');
    await p.waitForSelector('#rondasRoot .rd-grid',{timeout:5000});
    const txt=await p.locator('#rondasRoot').innerText();
    assert.ok(/Baño de clientes/.test(txt),txt.slice(0,800));
    assert.ok(/Sin papel en el baño 2/.test(txt),'falta el reporte');
    assert.strictEqual(await p.locator('#rondasRoot .rd-grid .rd-d.ok').count(),1);
    assert.strictEqual(await p.locator('#rondasRoot .rd-grid .rd-d.late').count(),1);
    assert.strictEqual(await p.locator('#rondasRoot .rd-grid .rd-d.miss').count(),1);
    assert.ok(await p.locator('#rondasRoot [data-rd-poster]').count()>0,'faltan los carteles');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('rondas: sin la migración lo dice y no se cae',async()=>{
    const p=await abrir({antes:`window.__MISSING_TABLES=['round_points','round_scans'];`});
    await ir(p,'rondas');
    await p.waitForTimeout(400);
    assert.ok(/todavía no están activadas/i.test(await p.locator('#rondasRoot').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('rondas: el administrador escanea un cartel y marca la ronda',async()=>{
    const antes=`sessionStorage.setItem('shiftcontrol.ronda','${TOKEN}');window.__TABLES=${JSON.stringify(RONDAS)};window.__RPC={
      round_point_by_code:()=>({id:'rp1',name:'Baño de clientes',every_minutes:60,start_time:'07:00',end_time:'23:00',last:{at:'2026-12-20T11:25:00Z',name:'Andrea Morales'}}),
      round_scan_submit:a=>({scanned_at:new Date().toISOString(),already:false})};`;
    const p=await abrir({antes});
    await p.waitForSelector('[data-rd-scan-ok]',{timeout:5000});
    await p.click('[data-rd-st="sucio"]');
    await p.click('[data-rd-scan-ok]');
    await p.waitForTimeout(400);
    const c=await p.evaluate(()=>window.__CALLS.filter(x=>x.rpc==='round_scan_submit'));
    assert.strictEqual(c.length,1);
    assert.strictEqual(c[0].args.p_token,'0123456789abcdef0123456789abcdef');
    assert.strictEqual(c[0].args.p_status,'sucio');
    assert.strictEqual(await p.evaluate(()=>sessionStorage.getItem('shiftcontrol.ronda')),null);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('reposición: lista por lugar, marcar y configurar',async()=>{
    const p=await abrir({antes:repoStub});
    await ir(p,'reposicion');
    await p.waitForSelector('#reposicionRoot [data-rs-mark]',{timeout:5000});
    const txt=await p.locator('#reposicionRoot').innerText();
    assert.ok(/Bebidas/i.test(txt)&&/Snacks/i.test(txt),txt.slice(0,800));
    assert.ok(/Por qué estos productos/.test(txt));
    await p.click('#reposicionRoot [data-rs-mark="pp1"]');
    await p.waitForTimeout(400);
    const c=await p.evaluate(()=>window.__CALLS.filter(x=>x.rpc==='inv_restock_mark'));
    assert.ok(c.length===1&&c[0].args.p_product_id==='pp1'&&c[0].args.p_done===true,JSON.stringify(c));
    assert.ok(/Desmarcar/.test(await p.locator('#reposicionRoot tr:has-text("Bebida cola")').innerText()));
    // Configuración (solo administración): cambiar las semanas y guardar manda los 3 productos.
    await p.click('#reposicionRoot .rs-cfg summary');
    await p.selectOption('#reposicionRoot [data-rs-cfg="weeks"]','8');
    await p.click('#reposicionRoot [data-rs-save]');
    await p.waitForTimeout(400);
    const cfg=await p.evaluate(()=>window.__REPO_CFG);
    assert.ok(cfg&&cfg.weeks===8&&cfg.active===true&&cfg.items.length===3&&cfg.items[0].capacity===24,JSON.stringify(cfg));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('jefa de tienda: ve Rondas y Reposición, no La semana',async()=>{
    const p=await abrir({antes:`window.__ROLE='CHIEF';window.__AREA='TIENDA';${repoStub}`});
    const vis=v=>p.locator(`.nav-btn[data-view="${v}"]`).first().isVisible().catch(()=>false);
    assert.ok(await vis('rondas'),'no ve Rondas');
    assert.ok(await vis('reposicion'),'no ve Reposición');
    assert.ok(!(await vis('semana')),'ve La semana');
    assert.ok(!(await vis('casos')),'ve Casos');
    await ir(p,'reposicion');
    await p.waitForSelector('#reposicionRoot [data-rs-mark]',{timeout:5000});
    assert.strictEqual(await p.locator('#reposicionRoot [data-rs-save]').count(),0,'la jefa ve la configuración');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  const portal=opts=>abrir({stub:'portal',movil:true,esquema:'light',...opts});
  const wpStub=`window.__REPO=${JSON.stringify(REPO)};window.__WP_RPC={
    worker_portal_restock:()=>window.__REPO,
    worker_portal_restock_mark:a=>{const i=window.__REPO.items.find(x=>x.product_id===a.p_product_id);i.done_at=a.p_done?new Date().toISOString():null;return window.__REPO},
    worker_portal_round_point:a=>a.p_token==='${TOKEN}'?{id:'rp1',name:'Baño de clientes',every_minutes:60,start_time:'07:00',end_time:'23:00',last:null}:null,
    worker_portal_round_scan:a=>{(window.__scans=window.__scans||[]).push(a);return {scanned_at:new Date().toISOString(),already:false}}
  };`;

  await prueba('portal: reposición para tienda (marcar en la lista)',async()=>{
    const q=await portal({antes:`${wpStub};window.__WORKER_EMP="e8"`});
    await q.waitForSelector('.wp-xp',{timeout:5000});
    assert.ok(/1 de 3 listos/.test(await q.locator('.wp-xp').innerText()));
    await q.click('[data-wp-open=restock]');
    await q.waitForSelector('[data-wp-xp="pp1"]');
    await q.click('[data-wp-xp="pp1"]');await q.waitForTimeout(300);
    assert.ok(await q.evaluate(()=>window.__calls.includes('rpc:worker_portal_restock_mark')));
    assert.ok(/Hecho/.test(await q.locator('[data-wp-xp="pp1"]').innerText()));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('portal: reposición no aparece en isla',async()=>{
    const q=await portal({antes:wpStub});
    await q.waitForTimeout(500);
    assert.strictEqual(await q.locator('.wp-xp').count(),0);
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('portal: ronda escaneada (cómo está, nota y listo)',async()=>{
    const q=await portal({antes:`${wpStub};sessionStorage.setItem('shiftcontrol.ronda','${TOKEN}')`});
    await q.waitForSelector('[data-wp-xr-send]',{timeout:5000});
    assert.ok(/Baño de clientes/.test(await q.locator('.wp-xr-pt').innerText()));
    await q.click('[data-wp-xr-st="papel"]');
    await q.fill('[data-wp-xr-note]','Baño 2');
    await q.click('[data-wp-xr-send]');
    await q.waitForSelector('.wp-xr-ok',{timeout:3000});
    const s=await q.evaluate(()=>window.__scans);
    assert.ok(s.length===1&&s[0].p_status==='papel'&&s[0].p_note==='Baño 2'&&s[0].p_token==='0123456789abcdef0123456789abcdef',JSON.stringify(s));
    assert.ok(/Ronda marcada/.test(await q.locator('.wp-xr-ok').innerText()));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('portal: código de ronda que no es de la estación',async()=>{
    const q=await portal({antes:`${wpStub};sessionStorage.setItem('shiftcontrol.ronda','ffffffffffffffffffffffffffffffff')`});
    await q.waitForSelector('.wp-xr-err',{timeout:5000});
    assert.ok(/no es de tu estación/.test(await q.locator('.wp-xr-err').innerText()));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });
};
