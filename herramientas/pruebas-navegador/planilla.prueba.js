// Planilla de tienda: la cajera la llena desde el portal y la administración la revisa.
// Reloj del navegador: 2026-12-20 10:00 (e0 está en el turno B). Datos de demostración.
'use strict';
const assert=require('assert');
const path=require('path');

const ir=(p,v)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(700));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const marca=p=>p.evaluate(()=>{const h=document.querySelector('.brand h1');if(h)h.textContent='Estación Demo';document.querySelectorAll('.brand img,#workerPortal img').forEach(i=>i.style.visibility='hidden')});
const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:path.join(process.env.CAPTURAS,nombre)};
  if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot(o)};
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const archivo=n=>({name:n,mimeType:'image/png',buffer:PNG});

const INFO={area:'TIENDA',prefix:'c1/u-w0',
  products:[{code:'AZUL',name:'Cigarrillo Demo Azul 20',vaper:false,order:1},{code:'ROJO',name:'Cigarrillo Demo Rojo 20',vaper:false,order:2},
    {code:'BLANCO',name:'Cigarrillo Demo Blanco 20',vaper:false,order:3},{code:'GO1',name:'GO 1000 Demo Menta',vaper:true,order:null},
    {code:'OTRO',name:'Cigarrillo Demo Sin Movimiento',vaper:false,order:null}],
  prev:{counts:{AZUL:8,ROJO:10,BLANCO:0,GO1:1},at:'2026-12-20T07:04',source:'planilla',by:'Cajera Demo B · turno A'},
  deliveries:[{date:'2026-12-20',time:'08:30',items:[{code:'BLANCO',cartons:1,factor:10,qty:10}]}],
  people:[{id:'e8',name:'Cajera Demo A'},{id:'e9',name:'Cajera Demo B'}],recent:[]};
const PORTAL=info=>`window.__TIENDA=[];window.__WP_RPC={
  worker_island_info:()=>({area:'TIENDA',prefix:'c1/u-w0',recent:[]}),
  worker_tienda_info:()=>(${JSON.stringify(info)}),
  worker_tienda_submit:a=>{window.__TIENDA.push(a);return {id:'tp1',difference:-15300,created_at:new Date().toISOString(),already:false}}
};`;

const portalTests=async function({abrir,prueba}){
  const portal=opts=>abrir({stub:'portal',movil:true,esquema:'light',...opts});

  await prueba('portal: planilla de tienda con cigarros, vapers, consumo, compras y caja',async()=>{
    const p=await portal({antes:PORTAL(INFO)});
    await p.waitForSelector('.wp-ts-card',{timeout:6000});
    let txt=await p.locator('.wp-ts-card').innerText();
    assert.ok(/Planilla de tienda/.test(txt)&&/Turno B · hoy/.test(txt)&&/Llenar planilla/.test(txt),txt);
    assert.strictEqual(await p.locator('.wp-is-card').count(),0,'la rendición de isla no aparece en tienda');
    await marca(p);await foto(p,'tienda-portal-tarjeta.png','.wp-ts-card');
    await p.click('[data-wp-ts-open]');
    await p.waitForSelector('[data-wp-sheet="tienda"]');
    // Cigarros: los del orden de la planilla (el sin movimiento no aparece), con lo que había y lo repuesto.
    txt=await p.locator('[data-wp-sheet="tienda"]').innerText();
    assert.ok(/Turno B · hoy/.test(txt)&&/0 de 3/.test(txt)&&/había 0 · \+10 repuso/.test(txt)&&/lo que dejó Cajera Demo B · turno A/.test(txt),txt);
    assert.ok(!/Sin Movimiento/.test(txt));
    await p.fill('[data-wp-ts-c="AZUL"]','7');
    await p.fill('[data-wp-ts-c="ROJO"]','6');
    await p.fill('[data-wp-ts-c="BLANCO"]','9');
    assert.strictEqual(await p.locator('[data-wp-ts-sold="ROJO"]').innerText(),'−4');
    assert.ok(/3 de 3/.test(await p.locator('[data-wp-ts-prog]').innerText()));
    assert.ok(/6 vendidos/.test(await p.locator('[data-wp-ts-step="1"].wp-is-next').innerText()));
    await foto(p,'tienda-portal-cigarros.png','[data-wp-sheet="tienda"]');
    // Vapers, consumo interno y una compra con foto.
    await p.click('[data-wp-ts-step="1"].wp-is-next');
    await p.fill('[data-wp-ts-c="GO1"]','1');
    await p.click('[data-wp-ts-addc]');
    await p.selectOption('[data-wp-ts-cf="employee_id"]','e9');
    await p.fill('[data-wp-ts-cf="amount"]','2690');
    await p.fill('[data-wp-ts-cf="detail"]','bebida');
    await p.click('[data-wp-ts-addp]');
    await p.fill('[data-wp-ts-pf="supplier"]','Proveedor Demo');
    await p.fill('[data-wp-ts-pf="invoice"]','235150');
    await p.fill('[data-wp-ts-pf="amount"]','141700');
    assert.strictEqual(await p.inputValue('[data-wp-ts-pf="amount"]'),'141.700');
    const buyCam=await p.locator('.wp-ts-buy [data-wp-ts-photo]').first().getAttribute('data-wp-ts-photo');
    await p.setInputFiles(`[data-wp-ts-photo="${buyCam}"]`,archivo('factura.png'));
    await p.waitForSelector('.wp-ts-buy .wp-is-cam.ok',{timeout:4000});
    assert.strictEqual(await p.locator('[data-wp-ts-t="consumption"]').innerText(),'$2.690');
    await marca(p);await foto(p,'tienda-portal-mas.png','[data-wp-sheet="tienda"]');
    // Caja: 300.000 de rendible; Brinks 100.000 + sobre 43.000 + compras 141.700 = 284.700 → faltan 15.300.
    await p.click('[data-wp-ts-step="2"].wp-is-next');
    await p.fill('[data-wp-ts-f="rendible"]','300000');
    await p.setInputFiles('[data-wp-ts-photo="rendible"]',archivo('papel.png'));
    await p.waitForSelector('.wp-is-rend .wp-is-cam.ok',{timeout:4000});
    await p.click('[data-wp-ts-addb]');
    await p.locator('[data-wp-ts-bf="voucher"]').fill('884120');
    await p.locator('[data-wp-ts-bf="amount"]').fill('100000');
    await p.fill('[data-wp-ts-f="envNumber"]','0512');
    await p.fill('[data-wp-ts-env="20000"]','2');await p.fill('[data-wp-ts-env="1000"]','3');
    assert.strictEqual(await p.locator('[data-wp-ts-t="rendered"]').innerText(),'$284.700');
    assert.strictEqual(await p.locator('[data-wp-ts-t="diff"]').innerText(),'Faltan $15.300');
    assert.ok(/bad/.test(await p.getAttribute('[data-wp-ts-bar]','class')));
    await p.fill('[data-wp-ts-f="note"]','Queda poco sencillo');
    await marca(p);await foto(p,'tienda-portal-caja.png','[data-wp-sheet="tienda"]');
    // Enviar.
    await p.click('[data-wp-ts-step="3"].wp-is-next');
    txt=await p.locator('[data-wp-sheet="tienda"]').innerText();
    assert.ok(/Cigarros vendidos\s+6 cajetillas/.test(txt)&&/Repuestos en el turno\s+10 cajetillas/.test(txt)&&/Vapers vendidos\s+0/.test(txt)&&/Consumo interno\s+\$2\.690/.test(txt),txt);
    assert.ok(/Compras \(1\)\s+\$141\.700/.test(txt)&&/Faltan \$15\.300/.test(txt)&&/Falta alguna foto/.test(txt),txt);
    await p.click('[data-wp-ts-send]');
    assert.ok(/Marca la confirmación/.test(await p.locator('[data-wp-sheet="tienda"]').innerText()));
    await p.check('[data-wp-ts-f="confirm"]');
    await foto(p,'tienda-portal-enviar.png','[data-wp-sheet="tienda"]');
    await p.click('[data-wp-ts-send]');
    await p.waitForSelector('[data-wp-sheet="tienda"]',{state:'detached',timeout:4000});
    const sent=await p.evaluate(()=>window.__TIENDA);
    assert.strictEqual(sent.length,1);
    const d=sent[0].p_data;
    assert.deepStrictEqual([d.shift_date,d.shift_code,d.rendible,d.envelope_number,d.note],['2026-12-20','B','300000','0512','Queda poco sencillo']);
    assert.deepStrictEqual(d.counts,{AZUL:7,ROJO:6,BLANCO:9,GO1:1});
    assert.deepStrictEqual(d.consumos,[{employee_id:'e9',amount:2690,detail:'bebida'}]);
    assert.strictEqual(d.compras.length,1);
    assert.deepStrictEqual([d.compras[0].supplier,d.compras[0].invoice,d.compras[0].amount],['Proveedor Demo','235150',141700]);
    assert.ok(d.compras[0].photo.startsWith('c1/u-w0/2026-12-20/')&&d.rendible_photo.startsWith('c1/u-w0/2026-12-20/'));
    assert.deepStrictEqual(d.envelope,{20000:2,1000:3});
    const up=await p.evaluate(()=>window.__uploads);
    assert.ok(up.length===2&&up.every(u=>u.bucket==='island-cash'),JSON.stringify(up));
    assert.ok(await p.evaluate(()=>!Object.keys(localStorage).some(k=>k.startsWith('wp-tienda-')&&localStorage.getItem(k))),'el borrador debería borrarse');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal: la planilla pide todos los saldos y no aparece en isla ni sin migración',async()=>{
    let p=await portal({antes:PORTAL(INFO)});
    await p.waitForSelector('.wp-ts-card',{timeout:6000});
    await p.click('[data-wp-ts-open]');
    await p.fill('[data-wp-ts-c="AZUL"]','7');
    await p.click('[data-wp-ts-step="3"]');
    txt=await p.locator('[data-wp-sheet="tienda"]').innerText();
    assert.ok(/Te faltan 3 productos por anotar/.test(txt),txt);
    await p.check('[data-wp-ts-f="confirm"]');
    await p.click('[data-wp-ts-send]');
    assert.ok(/Anota el saldo de todos los productos/.test(await p.locator('[data-wp-sheet="tienda"]').innerText()));
    assert.strictEqual((await p.evaluate(()=>window.__TIENDA)).length,0);
    // El borrador queda guardado: al cerrar y volver a abrir sigue el saldo anotado.
    await p.reload();await p.waitForSelector('.wp-ts-card',{timeout:6000});
    assert.ok(/Seguir planilla/.test(await p.locator('.wp-ts-card').innerText()));
    await p.context().close();
    p=await portal({antes:PORTAL({...INFO,area:'ISLA'})});
    await p.waitForSelector('.wp-nav',{timeout:6000});await p.waitForTimeout(500);
    assert.strictEqual(await p.locator('.wp-ts-card').count(),0);
    await p.context().close();
    p=await portal({antes:`window.__WP_RPC={worker_tienda_info:()=>{const e=new Error('Could not find the function public.worker_tienda_info');e.code='PGRST202';throw e}};`});
    await p.waitForSelector('.wp-nav',{timeout:6000});await p.waitForTimeout(500);
    assert.strictEqual(await p.locator('.wp-ts-card').count(),0);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
let txt;

// ------------------------------------------------------------ administración
const FILAS=[
  {id:'t1',employee_id:'e8',employee_name:'Cajera Demo A',shift_date:'2026-12-19',shift_code:'C',counts:{AZUL:8,ROJO:10,GO1:1},rendible:250000,brinks_total:250000,envelope_total:0,purchases_total:0,consumption_total:0,difference:0,
    created_at:'2026-12-19T23:05:00',links:{},data:{brinks:[{voucher:'1',amount:250000}],envelope:{},compras:[],consumos:[]}},
  {id:'t2',employee_id:'e9',employee_name:'Cajera Demo B',shift_date:'2026-12-20',shift_code:'A',counts:{AZUL:6,ROJO:7,GO1:0},rendible:300000,brinks_total:100000,envelope_total:43000,purchases_total:141700,consumption_total:2690,difference:-15300,
    envelope_number:'0512',created_at:'2026-12-20T07:04:00',links:{},data:{rendible_photo:'c1/u-w9/2026-12-20/p.jpg',brinks:[{voucher:'884120',amount:100000,time:'06:40',photo:null}],envelope:{20000:2,1000:3},
      compras:[{supplier:'Proveedor Demo',invoice:'235150',amount:141700,photo:'c1/u-w9/2026-12-20/f.jpg'}],consumos:[{employee_id:'e10',name:'Cajera Demo C',amount:2690,detail:'bebida'}],note:'Queda poco sencillo'}}
];
const adminTests=async function({abrir,prueba}){
  await prueba('planillas de tienda: día, cigarros vendidos, faltante, cuadre y revisión',async()=>{
    const semilla=require('./semilla.js')();
    // Entrega a la vitrina entre las dos planillas: +10 Rojo.
    semilla.cigDeliveries=[{id:'cd1',date:'2026-12-20',time:'02:00',employeeId:'',items:[{code:'ROJO',cartons:1,factor:10,packs:0,qty:10}]}];
    const p=await abrir({estado:semilla,antes:`window.__REV=[];window.__TABLES={tienda_planillas:${JSON.stringify(FILAS)}};window.__RPC={
      tienda_planilla_review:a=>{window.__REV.push(a);const r=window.__TABLES.tienda_planillas.find(x=>x.id===a.p_id);const l=Object.assign({},r.links||{});
        if('shortage_id' in a.p_patch)l.shortage_id=a.p_patch.shortage_id;if('count_id' in a.p_patch)l.count_id=a.p_patch.count_id;r.links=l;
        if('reviewed' in a.p_patch)r.reviewed_at=a.p_patch.reviewed?'2026-12-20T10:05:00Z':null;if('note' in a.p_patch)r.review_note=a.p_patch.note||null;
        return {id:r.id,reviewed_at:r.reviewed_at,review_note:r.review_note,links:l}}};`});
    await marca(p);
    await p.waitForTimeout(3300);
    await ir(p,'admin-inbox');
    txt=await p.locator('#tiendaInboxCard').innerText();
    assert.ok(/Tienda: 1 planilla con faltante por revisar/.test(txt),txt);
    await ir(p,'planillasTienda');
    await p.waitForSelector('.ic-t',{timeout:5000});
    txt=await p.locator('#planillasTiendaRoot').innerText();
    // Rojo 10 + 10 − 7 = 13, Azul 8 − 6 = 2, GO 1 − 0 = 1 → 16.
    assert.ok(/Cigarros vendidos\s+16/i.test(txt),txt.slice(0,900));
    assert.ok(/Diferencia del día\s+−\$15\.300/i.test(txt),txt.slice(0,900));
    assert.ok(/Consumo interno del mes\s+\$2\.690/i.test(txt),txt.slice(0,900));
    assert.ok(/Planillas del día\s+1 de/i.test(txt),txt.slice(0,900));
    const row=await p.locator('tr[data-st-open="t2"]').innerText();
    assert.ok(/turno extra/.test(row)&&/compras \$141\.700 · consumo \$2\.690/.test(row)&&/16/.test(row)&&/\$300\.000/.test(row)&&/\$284\.700/.test(row)&&/−\$15\.300/.test(row)&&/revisar/.test(row),row);
    assert.ok(/Proveedor Demo · 235150/.test(txt)&&/Queda poco sencillo/.test(txt)&&/1 vez\s+\$2\.690/.test(txt),txt);
    await foto(p,'tienda-admin.png','#planillasTiendaRoot');
    // Detalle: cigarros con había/repuso/saldo/vendió y la compra con foto.
    await p.click('tr[data-st-open="t2"]');
    await p.waitForSelector('.st-mod');await p.waitForTimeout(300);
    txt=await p.locator('.st-mod').innerText();
    assert.ok(/Cigarros y vapers · vendió 16/i.test(txt)&&/ROJO\s+10\s+\+10\s+7\s+13/.test(txt)&&/Proveedor Demo/.test(txt)&&/Factura 235150/.test(txt)&&/Faltan \$15\.300/.test(txt),txt);
    assert.ok(/ · bebida\s+\$2\.690/.test(txt),txt);
    assert.strictEqual(await p.locator('.st-mod .ic-ph img').count(),2);
    await foto(p,'tienda-admin-detalle.png','.op-mod');
    // Pasar al cuadre de cigarros.
    await p.click('.st-mod [data-st-count="t2"]');await p.waitForTimeout(400);
    let s=await estado(p);
    const cc=(s.cigCounts||[]).find(x=>x.sourceKey==='tienda:t2');
    assert.ok(cc&&cc.date==='2026-12-20'&&cc.time==='07:04'&&cc.moment==='close'&&cc.counts.ROJO===7&&cc.counts.AZUL===6&&!('GO1' in cc.counts),JSON.stringify(cc));
    assert.ok(/ya está en el Cuadre de cigarros/.test(await p.locator('.st-mod').innerText()));
    // Pasar a faltantes.
    await p.fill('.st-mod [data-st-note]','Conversado');
    await p.click('.st-mod [data-st-short="t2"]');await p.waitForTimeout(400);
    s=await estado(p);
    const sh=(s.cashShortages||[]).find(x=>x.sourceKey==='tienda:t2');
    assert.ok(sh&&sh.amount===15300&&sh.employeeId==='e9'&&sh.shift==='A'&&sh.date==='2026-12-20'&&/compras \$141\.700/.test(sh.notes),JSON.stringify(sh));
    const rev=await p.evaluate(()=>window.__REV);
    assert.deepStrictEqual(rev.map(r=>r.p_patch),[{count_id:cc.id},{shortage_id:sh.id,note:'Conversado'}]);
    await p.click('.st-mod [data-st-review="t2"]');await p.waitForTimeout(400);
    await p.click('.st-mod [data-op-close]');await p.waitForTimeout(300);
    assert.ok(/revisada/.test(await p.locator('tr[data-st-open="t2"]').innerText()));
    // Día anterior: la primera planilla no tiene con qué comparar.
    await p.click('[data-st-day="-1"]');await p.waitForTimeout(200);
    assert.ok(/—/.test(await p.locator('tr[data-st-open="t1"]').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('planillas de tienda: sin la migración avisa y no rompe',async()=>{
    const semilla=require('./semilla.js')();
    const p=await abrir({estado:semilla,antes:`window.__MISSING_TABLES=['tienda_planillas'];`});
    await ir(p,'planillasTienda');await p.waitForTimeout(400);
    const t=await p.locator('#planillasTiendaRoot').innerText();
    assert.ok(/Falta activar la planilla/.test(t)&&/20270128120000_planilla_tienda\.sql/.test(t),t);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};

module.exports=async function(t){await portalTests(t);await adminTests(t)};
