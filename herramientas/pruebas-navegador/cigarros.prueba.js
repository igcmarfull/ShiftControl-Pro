// Cuadre de cigarros: entregas de cartones a la vitrina contra las ventas del POS, conteo que cierra el cuadre
// y la tarjeta «Recibí conforme» en el portal. Reloj: domingo 2026-12-20 10:00. Productos y personas demo.
// Con CAPTURAS=<carpeta> guarda capturas.
'use strict';
const assert=require('assert');
const path=require('path');

const ir=(p,v)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(700));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:path.join(process.env.CAPTURAS,nombre)};
  if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot({...o,fullPage:true})};

const prod=(code,name)=>({id:'c'+code,code,barcode:null,name,category:'Cigarrillos',brand:null,control_unit:'cajetilla',presentation:'',min_stock:0,tracks_expiry:false,
  receive_unit:'cartón',receive_factor:10,attrs:{},active:true,version:1,created_at:'2026-09-01T12:00:00Z',stock:10,stock_detail:[],next_expiry:null,status:'ok',expiry:null,inventory_id:'cig-1'});
const PRODS=[prod('ROJO','Cigarrillo Demo Rojo 20'),prod('AZUL','Cigarrillo Demo Azul 20'),prod('WILD','Cigarrillo Demo Wild 20')];
const v=(d,code,qty,precio)=>({sold_on:d,pos_code:code,qty,amount:qty*precio});
const VENTAS=[v('2026-12-16','ROJO',6,4400),v('2026-12-17','ROJO',12,4400),v('2026-12-18','ROJO',15,4400),v('2026-12-19','ROJO',11,4400),
  v('2026-12-17','AZUL',5,5700),v('2026-12-18','AZUL',6,5700),v('2026-12-19','AZUL',4,5700),v('2026-12-18','WILD',2,6400)];

function stub(sinPortal){
  return `window.__ROLE='ADMIN';window.__SAVED=[];
    window.__TABLES={sales_history:${JSON.stringify(VENTAS)},portal_items:[]};
    const base={control_unit:'cajetilla',active:true,refs:3,stock_total:30,low:0,out:0,expiring:0,expired:0,pending_adjustments:0,waste_month:0,open_count:false,locations:[]};
    window.__RPC={
      inv_my_role:()=>({role:'ADMIN',area:null}),
      inv_overview:()=>({inventories:[{...base,id:'tienda-1',code:'tienda',name:'Tienda',area:'TIENDA',control_unit:'unidad'},{...base,id:'cig-1',code:'cigarrillos',name:'Cigarrillos',area:'TIENDA'}],pending_total:0,server_time:new Date().toISOString()}),
      inv_list_products:a=>a.p_inventory_id==='cig-1'?${JSON.stringify(PRODS)}:[],
      portal_item_save:a=>{${sinPortal?"const e=new Error('Could not find the function public.portal_item_save');e.code='PGRST202';throw e;":"window.__SAVED.push(a.p_item);return 'pi-'+window.__SAVED.length;"}}
    };`;
}
const semilla=()=>{const s=require('./semilla.js')();s.cigCounts=[{id:'c1',date:'2026-12-16',time:'22:00',moment:'close',counts:{ROJO:14,AZUL:9,WILD:4},by:'Admin Demo'}];return s};

module.exports=async function({abrir,prueba}){
  await prueba('cigarros: entrega de cartones, conteo que cierra el cuadre y firma del portal',async()=>{
    const p=await abrir({estado:semilla(),antes:stub(false)});
    await ir(p,'cigarros');
    await p.waitForSelector('#cigarrosRoot .cg-flow',{timeout:8000});
    assert.ok(await p.locator('.nav-btn[data-view="cigarros"]').count()>0,'falta en el menú');
    let txt=await p.locator('#cigarrosRoot').innerText();
    // Había 27; el POS vendió 55 del 17 al 19 (la venta del 16 ya estaba en el conteo de cierre).
    assert.match(txt,/Había en la vitrina\s*27/i,txt.slice(0,800));
    assert.match(txt,/Vendió el POS\s*55/i,txt.slice(0,800));
    assert.match(txt,/Debería haber ahora\s*−28/i,txt.slice(0,800));
    assert.match(txt,/falta anotar una entrega/,'avisa el negativo');
    // Entrega: 4 cartones de Rojo (con +) y 2 de Azul + 3 sueltas, a la trabajadora e0.
    await p.click('[data-cg-new]');
    await p.waitForSelector('.op-mod [data-cg-c="ROJO"]');
    // Rojo y Azul están en 0 según el cuadre: parten marcados con 1 cartón.
    assert.strictEqual(await p.inputValue('.op-mod [data-cg-c="ROJO"]'),'1');
    assert.strictEqual(await p.inputValue('.op-mod [data-cg-c="AZUL"]'),'1');
    assert.strictEqual(await p.inputValue('.op-mod [data-cg-c="WILD"]'),'');
    await p.click('.op-mod [data-cg-mark="none"]');
    await p.selectOption('.op-mod [data-f="employeeId"]','e0');
    await p.fill('.op-mod [data-f="date"]','2026-12-17');
    await p.fill('.op-mod [data-f="time"]','08:10');
    for(let i=0;i<4;i++)await p.click('.op-mod [data-cg-step="ROJO"][data-d="1"]');
    await p.fill('.op-mod [data-cg-c="AZUL"]','2');
    await p.fill('.op-mod [data-cg-p="AZUL"]','3');
    assert.match(await p.locator('.op-mod [data-cg-total]').innerText(),/2 marcados · 6 cartones · 63 cajetillas/);
    await foto(p,'cigarros-entrega.png','.op-mod');
    await p.click('.op-mod [data-cg-save]');
    await p.waitForTimeout(600);
    let s=await estado(p);
    assert.strictEqual(s.cigDeliveries.length,1);
    assert.deepStrictEqual(s.cigDeliveries[0].items.map(i=>[i.code,i.cartons,i.packs,i.qty]),[['ROJO',4,0,40],['AZUL',2,3,23]]);
    const saved=await p.evaluate(()=>window.__SAVED);
    assert.ok(saved[0].kind==='uniform'&&saved[0].data.type==='cigarros'&&saved[0].employee_id==='e0'&&/6 cartones/.test(saved[0].title),JSON.stringify(saved));
    txt=await p.locator('#cigarrosRoot').innerText();
    assert.match(txt,/Debería haber ahora\s*35/i,txt.slice(0,900));
    assert.match(txt,/sin firmar/i);
    // Firmó en el portal.
    await p.evaluate(ref=>{window.__TABLES.portal_items=[{id:'pi-1',ref,active:true,created_at:new Date().toISOString(),portal_acks:[{employee_id:'e0',employee_name:'Demo',acked_at:'2026-12-17T11:20:00Z'}]}]},s.cigDeliveries[0].id);
    await p.evaluate(()=>window.CigarettesUI.syncAcks(true));
    await p.waitForTimeout(300);
    s=await estado(p);
    assert.strictEqual(s.cigDeliveries[0].signedVia,'portal');
    // Conteo al cierre del 19: Rojo 14 (debería 16), Azul 18 (debería 17), Wild 2 (debería 2).
    await p.click('#cigarrosRoot .sx-acts [data-cg-count]');
    await p.waitForSelector('.op-mod [data-cg-n="ROJO"]');
    assert.doesNotMatch(await p.locator('.op-mod').innerText(),/debería haber/i,'el conteo es ciego');
    await p.fill('.op-mod [data-f="date"]','2026-12-19');
    await p.fill('.op-mod [data-f="time"]','22:30');
    await p.selectOption('.op-mod [data-f="moment"]','close');
    await p.fill('.op-mod [data-cg-n="ROJO"]','14');
    await p.fill('.op-mod [data-cg-n="AZUL"]','18');
    await p.fill('.op-mod [data-cg-n="WILD"]','2');
    await p.click('.op-mod [data-cg-save-count]');
    await p.waitForTimeout(600);
    txt=await p.locator('#cigarrosRoot').innerText();
    assert.match(txt,/Contaste\s*34/i,txt.slice(0,1200));
    assert.match(txt,/faltan 1 · −\$3\.100|faltan 1 · -\$3\.100/,txt.slice(0,1200));
    const fila=code=>p.evaluate(n=>[...document.querySelectorAll('#cigarrosRoot .cg-t tbody tr')].find(r=>r.innerText.includes(n))?.innerText.replace(/\s+/g,' '),code);
    const rojo=await fila('Rojo');
    assert.ok(/14 \+40 \(4 cart\.\) −38 16 14 faltan 2 −\$8\.800/.test(rojo),rojo);
    assert.ok(/sobran 1 \+\$5\.700/.test(await fila('Azul')));
    assert.match(txt,/Faltan 2 cajetillas \(\$8\.800\) y sobran 1 cajetilla \(\$5\.700\)/);
    assert.match(await p.locator('#cigarrosRoot .cg-tabs').innerText(),/16-12 → 19-12/);
    await foto(p,'cigarros-cuadre.png','#cigarrosRoot');
    // «En curso» empieza desde el nuevo conteo.
    await p.click('#cigarrosRoot [data-cg-sel="open"]');
    assert.match(await p.locator('#cigarrosRoot').innerText(),/Había en la vitrina\s*34/i);
    // Borrar la entrega recalcula.
    await p.click('#cigarrosRoot .cg-tabs .cg-tab:nth-child(2)');
    p.respuesta='';
    await p.click('#cigarrosRoot [data-cg-del]');
    await p.click('.op-mod [data-cg-rm]');
    await p.waitForTimeout(400);
    s=await estado(p);
    assert.strictEqual(s.cigDeliveries.length,0);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('cigarros: sin conteo pide empezar contando; sin portal se firma en papel; celular sin desbordar',async()=>{
    const s0=require('./semilla.js')();
    const p=await abrir({estado:s0,antes:stub(true),movil:true});
    await ir(p,'cigarros');
    await p.waitForSelector('#cigarrosRoot .cg-start',{timeout:8000});
    await p.click('#cigarrosRoot .cg-start [data-cg-count]');
    await p.waitForSelector('.op-mod [data-cg-n="ROJO"]');
    await p.fill('.op-mod [data-f="date"]','2026-12-17');
    await p.fill('.op-mod [data-f="time"]','22:00');
    await p.selectOption('.op-mod [data-f="moment"]','close');
    await p.fill('.op-mod [data-cg-n="ROJO"]','30');
    await p.click('.op-mod [data-cg-save-count]');
    await p.waitForTimeout(500);
    await p.click('#cigarrosRoot .sx-acts [data-cg-new]');
    await p.waitForSelector('.op-mod [data-cg-c="ROJO"]');
    await p.selectOption('.op-mod [data-f="employeeId"]','e1');
    await p.fill('.op-mod [data-f="date"]','2026-12-18');
    await p.click('.op-mod [data-cg-step="ROJO"][data-d="1"]');
    await p.click('.op-mod [data-cg-save]');
    await p.waitForTimeout(500);
    const txt=await p.locator('#cigarrosRoot').innerText();
    assert.match(txt,/falta la migración 20270102120000/,txt.slice(-1500));
    assert.match(await p.evaluate(()=>[...document.querySelectorAll('#cigarrosRoot .cg-t tbody tr')].find(r=>r.innerText.includes('Rojo')).innerText.replace(/\s+/g,' ')),/30 \+10 \(1 cart\.\) −26 14/);
    await p.click('#cigarrosRoot [data-cg-del]');
    await p.click('.op-mod [data-cg-paper]');
    await p.waitForTimeout(300);
    const s=await estado(p);
    assert.strictEqual(s.cigDeliveries[0].signedVia,'papel');
    const w=await p.evaluate(()=>({doc:document.documentElement.scrollWidth,win:window.innerWidth}));
    assert.ok(w.doc<=w.win,JSON.stringify(w));
    await foto(p,'cigarros-movil.png','#cigarrosRoot');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('cigarros: aviso de quiebre, entrega con ticket, orden de la planilla y aviso en la Bandeja',async()=>{
    const s0=require('./semilla.js')();
    // Conteo del 18 al cierre: Rojo 30, Azul 4, Wild 0 (en 0). Ventas del 19: Rojo 11, Azul 4 → Azul queda en 0, Rojo 19.
    s0.cigCounts=[{id:'c1',date:'2026-12-18',time:'22:00',moment:'close',counts:{ROJO:30,AZUL:4},by:'Admin Demo'}];
    const p=await abrir({estado:s0,antes:stub(false)});
    await ir(p,'cigarros');
    await p.waitForSelector('#cigarrosRoot .cg-alert',{timeout:8000});
    let txt=await p.locator('#cigarrosRoot .cg-alert').innerText();
    assert.match(txt,/Se están quedando sin stock/);
    assert.match(txt,/2 productos en 0 · 1 se acaba en 3 días o menos/,txt);
    assert.match(txt,/Cigarrillo Demo Azul 20[\s\S]*en 0/,txt);
    assert.match(txt,/Cigarrillo Demo Wild 20/,txt);
    assert.match(txt,/Demo Rojo 20[\s\S]*quedan ~19 · vende 11 al día[\s\S]*se acaba mañana/,txt);
    assert.match(txt,/se dejan de vender ≈ \$/,txt);
    await foto(p,'cigarros-quiebre.png','#cigarrosRoot .cg-alert');
    // «Entregar estos 3» abre la entrega con los tres marcados.
    await p.click('#cigarrosRoot [data-cg-refill]');
    await p.waitForSelector('.op-mod [data-cg-tick="AZUL"]');
    assert.match(await p.locator('.op-mod [data-cg-total]').innerText(),/3 marcados · 3 cartones · 30 cajetillas/);
    // Fuera Wild (se saca con el ticket).
    await p.click('.op-mod [data-cg-tick="WILD"]');
    assert.strictEqual(await p.getAttribute('.op-mod [data-cg-tick="ROJO"]','aria-pressed'),'true');
    assert.strictEqual(await p.getAttribute('.op-mod [data-cg-tick="WILD"]','aria-pressed'),'false');
    await foto(p,'cigarros-entrega-rapida.png','.op-mod');
    await p.click('.op-mod [data-cg-save]');
    await p.waitForTimeout(500);
    let s=await estado(p);
    assert.deepStrictEqual(s.cigDeliveries[0].items.map(i=>[i.code,i.cartons]).sort(),[['AZUL',1],['ROJO',1]]);
    // Orden de la planilla: Wild, Azul, Rojo.
    await p.click('#cigarrosRoot .sx-acts [data-cg-count]');
    await p.waitForSelector('.op-mod [data-cg-order]');
    await p.click('.op-mod [data-cg-order]');
    await p.waitForSelector('.op-mod [data-cg-add="WILD"]');
    for(const c of ['WILD','AZUL','ROJO'])await p.click(`.op-mod [data-cg-add="${c}"]`);
    await p.click('.op-mod [data-cg-save-order]');
    await p.waitForSelector('.op-mod [data-cg-n]');
    assert.deepStrictEqual(await p.evaluate(()=>[...document.querySelectorAll('.op-mod [data-cg-n]')].map(i=>i.dataset.cgN)),['WILD','AZUL','ROJO']);
    s=await estado(p);
    assert.deepStrictEqual(s.cigOrder,['WILD','AZUL','ROJO']);
    // Con Enter pasa al siguiente.
    await p.fill('.op-mod [data-cg-n="WILD"]','0');
    await p.press('.op-mod [data-cg-n="WILD"]','Enter');
    assert.strictEqual(await p.evaluate(()=>document.activeElement.dataset.cgN),'AZUL');
    await p.keyboard.type('9');
    await p.keyboard.press('Enter');
    await p.keyboard.type('15');
    assert.match(await p.locator('.op-mod [data-cg-ctotal]').innerText(),/24 cajetillas contadas/);
    await foto(p,'cigarros-conteo.png','.op-mod');
    await p.click('.op-mod [data-op-close]');
    // Aviso en la Bandeja ADMIN.
    await ir(p,'admin-inbox');
    await p.waitForSelector('#cigInboxCard .cg-inbox',{timeout:6000});
    txt=await p.locator('#cigInboxCard').innerText();
    assert.match(txt,/Cigarros: 1 marca en 0/,txt);
    assert.match(txt,/Demo Wild 20/,txt);
    await foto(p,'cigarros-bandeja.png','#cigInboxCard');
    await p.click('#cigInboxCard [data-cg-go]');
    await p.waitForTimeout(500);
    assert.ok(await p.locator('#cigarros.active').count(),'no abrió el cuadre');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal: la entrega de cigarros se confirma con «Recibí conforme»',async()=>{
    const p=await abrir({stub:'portal',movil:true,esquema:'light',antes:`window.__ACKS=[];window.__WP_RPC={
      worker_portal_items:()=>({area:'TIENDA',production_today:[],items:[{id:'g1',kind:'uniform',title:'Te entregaron cigarros: 6 cartones',body:'4 cart. Demo Rojo 20 · 2 cart. + 3 suelt. Demo Azul 20. Entregados por Admin Demo el jue 17-12 a las 08:10.',ack_required:true,active:true,created_at:'2026-12-17T11:10:00Z',acked_at:null,data:{type:'cigarros'}}]}),
      worker_portal_ack:a=>{window.__ACKS.push(a.p_item_id);return {item_id:a.p_item_id,acked_at:new Date().toISOString()}}};`});
    await p.waitForSelector('[data-wp-op-ack="g1"]',{timeout:6000});
    const card=await p.locator('[data-wp-op-ack="g1"]').innerText();
    assert.match(card,/Recibí conforme/);
    await foto(p,'cigarros-portal.png','.wp-xo');
    await p.click('[data-wp-op-ack="g1"]');
    await p.waitForTimeout(400);
    assert.deepStrictEqual(await p.evaluate(()=>window.__ACKS),['g1']);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
