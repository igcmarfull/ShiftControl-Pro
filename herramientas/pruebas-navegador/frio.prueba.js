// Temperaturas de equipos, Insumos de la tienda, Cliente incógnito (administración y página pública), los 5 números
// de Mi día y lo de la tienda en el portal. Reloj del navegador: 2026-12-20 10:00. Datos de demostración.
'use strict';
const assert=require('assert');
const path=require('path');

const ir=(p,v)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(700));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const marca=p=>p.evaluate(()=>{const h=document.querySelector('.brand h1');if(h)h.textContent='Estación Demo';document.querySelectorAll('.brand img,#workerPortal img').forEach(i=>i.style.visibility='hidden')});
const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:path.join(process.env.CAPTURAS,nombre)};
  if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot(o)};
const semilla=()=>require('./semilla.js')();
const saves=`window.__SAVES=[];window.__HANDLED=[];window.__RPC=Object.assign(window.__RPC||{},{portal_item_save:a=>{window.__SAVES.push(a.p_item);return 'pi-'+window.__SAVES.length},portal_report_handle:a=>{window.__HANDLED.push(...a.p_ids);return a.p_ids.length}});`;

module.exports=async function({abrir,prueba}){

  await prueba('temperaturas: lo anotado en el portal llega a la planilla, marca lo fuera de rango e imprime',async()=>{
    const s=semilla();
    s.fridgeTemps={area:'TIENDA',fridges:[{id:'f1',name:'Bebidas',kind:'frio',min:'',max:''},{id:'f2',name:'Helados',kind:'congelado',min:'',max:''}],
      logs:{'2026-12-19':{am:{readings:{f1:3,f2:-20},by:'Ana Demo',at:'2026-12-19T11:00:00Z'},pm:{readings:{f1:4,f2:-21},by:'Ana Demo',at:'2026-12-19T19:00:00Z'}},
        '2026-12-18':{am:{readings:{f1:2,f2:-19},by:'Ana Demo',at:'2026-12-18T11:00:00Z'}}}};
    const reps=[{id:'r1',kind:'temperature',employee_id:'e5',employee_name:'Camila Rojas',created_at:'2026-12-20T12:40:00Z',data:{date:'2026-12-20',slot:'am',readings:[{id:'f1',name:'Bebidas',temp:'7'},{id:'f2',name:'Helados',temp:'-19'}],note:'Cerré bien la puerta'}}];
    const p=await abrir({estado:s,antes:`${saves}window.__TABLES={portal_reports:${JSON.stringify(reps)}};window.print=()=>{window.__PRINTED=true};`});
    await ir(p,'temperaturas');await p.waitForTimeout(500);
    let txt=await p.locator('#temperaturasRoot').innerText();
    assert.ok(/Temperaturas de equipos/.test(txt)&&/Bebidas marcó 7 °C/.test(txt),txt.slice(0,700));
    assert.ok(/HOY · MAÑANA\s*Listo/i.test(txt)&&/Camila Rojas/.test(txt),txt.slice(0,900));
    let st=await estado(p);
    assert.strictEqual(st.fridgeTemps.logs['2026-12-20'].am.readings.f1,7);
    assert.strictEqual(st.fridgeTemps.logs['2026-12-20'].am.note,'Cerré bien la puerta');
    assert.deepStrictEqual(await p.evaluate(()=>window.__HANDLED),['r1']);
    const pub=await p.evaluate(()=>window.__SAVES.find(x=>x.kind==='fridges'));
    assert.ok(pub&&pub.area==='TIENDA'&&pub.data.fridges.length===2&&pub.data.fridges[1].max===-18,JSON.stringify(pub));
    // Cumplimiento del mes: 18 (falta la tarde), 19 completo, 20 en la mañana; los días 1 a 17 sin nada.
    assert.ok(/Cumplimiento del mes\s*\d+ %/i.test(txt),txt);
    // Escribir a mano en la planilla.
    await p.fill('[data-k="t.2026-12-18.pm.f1"]','4,5');await p.press('[data-k="t.2026-12-18.pm.f1"]','Tab');await p.waitForTimeout(300);
    st=await estado(p);assert.strictEqual(st.fridgeTemps.logs['2026-12-18'].pm.readings.f1,4.5);
    await p.fill('[data-k="t.2026-12-18.pm.f2"]','frío');await p.press('[data-k="t.2026-12-18.pm.f2"]','Tab');await p.waitForTimeout(300);
    st=await estado(p);assert.strictEqual(st.fridgeTemps.logs['2026-12-18'].pm.readings.f2,undefined);
    assert.ok(await p.locator('td.ft-c.bad [data-k="t.2026-12-20.am.f1"]').count()===1,'7 °C en rojo');
    await marca(p);await foto(p,'frio-temperaturas.png','#temperaturasRoot');
    // Agregar un equipo.
    await p.click('[data-ft-config]');await p.waitForSelector('[data-ft-save]');
    await p.click('[data-ft-add]');
    const names=p.locator('[data-ft-p="name"]');await names.nth(2).fill('Lácteos');
    await p.locator('[data-ft-p="min"]').nth(2).fill('1');await p.locator('[data-ft-p="max"]').nth(2).fill('4');
    await foto(p,'frio-equipos.png','.op-mod');
    await p.click('[data-ft-save]');await p.waitForTimeout(500);
    st=await estado(p);
    assert.deepStrictEqual(st.fridgeTemps.fridges.map(f=>f.name),['Bebidas','Helados','Lácteos']);
    assert.strictEqual(st.fridgeTemps.fridges[2].max,4);
    const last=await p.evaluate(()=>window.__SAVES.filter(x=>x.kind==='fridges').pop());
    assert.strictEqual(last.data.fridges.length,3);
    // Imprimir.
    await p.click('[data-ft-print]');await p.waitForTimeout(300);
    const sheet=await p.locator('#monthlyPrintSheet').innerText();
    assert.ok(await p.evaluate(()=>window.__PRINTED)&&/Registro de temperaturas/.test(sheet)&&/Lácteos/.test(sheet)&&/Cumplimiento/.test(sheet),sheet.slice(0,400));
    // En la Bandeja: fuera de rango hoy.
    await ir(p,'admin-inbox');await p.waitForTimeout(500);
    txt=await p.locator('#admin-inbox').innerText();
    assert.ok(/Bebidas fuera de rango/.test(txt),txt.slice(0,1200));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('temperaturas: sin equipos invita a agregarlos y sin la migración sigue funcionando',async()=>{
    const p=await abrir({antes:`window.__MISSING_TABLES=['portal_reports'];window.__RPC={portal_item_save:()=>{const e=new Error('Could not find the function');e.code='PGRST202';throw e}};`});
    await ir(p,'temperaturas');
    const txt=await p.locator('#temperaturasRoot').innerText();
    assert.ok(/Agrega los equipos/.test(txt),txt);
    await p.click('#temperaturasRoot [data-ft-config]');await p.waitForSelector('[data-ft-save]');
    await p.locator('[data-ft-p="name"]').first().fill('Vitrina');
    await p.click('[data-ft-save]');await p.waitForTimeout(500);
    const st=await estado(p);assert.strictEqual(st.fridgeTemps.fridges[0].name,'Vitrina');
    assert.ok(/Planilla de diciembre/i.test(await p.locator('#temperaturasRoot').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('insumos: aviso de la tienda, lista de compras, ya lo compré y WhatsApp',async()=>{
    const s=semilla();
    s.supplies={items:[{id:'v',name:'Vasos 12 oz',unit:'paquetes',stock:1,min:2,buy:5,cost:3500,supplier:'Distribuidora Demo'},{id:'sv',name:'Servilletas',unit:'paquetes',stock:6,min:2,buy:'',cost:'',supplier:''},{id:'c',name:'Café en grano',unit:'kilos',stock:4,min:2,buy:'',cost:'',supplier:''}],alerts:[]};
    const reps=[{id:'q1',kind:'supply',employee_id:'e5',employee_name:'Camila Rojas',created_at:'2026-12-20T12:10:00Z',data:{id:'sv',name:'Servilletas',level:'agotado'}}];
    const p=await abrir({estado:s,antes:`${saves}window.__TABLES={portal_reports:${JSON.stringify(reps)}};window.__OPENED=[];window.open=u=>{window.__OPENED.push(u);return null};`});
    await ir(p,'insumos');await p.waitForTimeout(500);
    let txt=await p.locator('#insumosRoot').innerText();
    assert.ok(/Insumos de la tienda/.test(txt)&&/POR COMPRAR\s*2/i.test(txt),txt.slice(0,700));
    assert.ok(/Camila Rojas: se acabó/.test(txt),txt);
    assert.deepStrictEqual(await p.evaluate(()=>window.__HANDLED),['q1']);
    const pub=await p.evaluate(()=>window.__SAVES.find(x=>x.kind==='supplies'));
    assert.ok(pub&&pub.data.items.length===3&&pub.area==='TIENDA',JSON.stringify(pub));
    // Bajar el café al mínimo con «−».
    await p.click('[data-sp-step="c|-1"]');await p.waitForTimeout(200);await p.click('[data-sp-step="c|-1"]');await p.waitForTimeout(300);
    let st=await estado(p);assert.strictEqual(st.supplies.items[2].stock,2);
    txt=await p.locator('#insumosRoot').innerText();assert.ok(/POR COMPRAR\s*3/i.test(txt),txt.slice(0,400));
    await marca(p);await foto(p,'frio-insumos.png','#insumosRoot');
    await p.click('[data-sp-wa]');await p.waitForTimeout(200);
    const url=await p.evaluate(()=>window.__OPENED[0]);
    const msg=decodeURIComponent(url.split('text=')[1]);
    assert.ok(url.startsWith('https://wa.me/?text=')&&/Lista de compras de la tienda/.test(msg)&&/Distribuidora Demo:\n• Vasos 12 oz: 5 paquetes/.test(msg)&&/Servilletas: 4 paquetes \(se acabó\)/.test(msg),msg);
    await p.click('[data-sp-bought="sv"]');await p.waitForTimeout(300);
    st=await estado(p);
    assert.strictEqual(st.supplies.items[1].stock,4);assert.ok(st.supplies.alerts[0].doneAt);
    txt=await p.locator('#insumosRoot').innerText();assert.ok(/POR COMPRAR\s*2/i.test(txt));
    await ir(p,'admin-inbox');await p.waitForTimeout(400);
    assert.ok(/2 insumos por comprar/.test(await p.locator('#admin-inbox').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('insumos: la lista típica para partir',async()=>{
    const p=await abrir({antes:saves});
    await ir(p,'insumos');
    await p.click('[data-sp-defaults]');await p.waitForTimeout(400);
    const st=await estado(p);
    assert.ok(st.supplies.items.length>=12&&st.supplies.items.some(i=>/Vasos/.test(i.name)));
    const pub=await p.evaluate(()=>window.__SAVES.filter(x=>x.kind==='supplies').pop());
    assert.strictEqual(pub.data.items.length,st.supplies.items.length);
    assert.ok(/Lo que queda/.test(await p.locator('#insumosRoot').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('incógnito: visita del link con su nota, link nuevo, anotar a mano y mes a mes',async()=>{
    const qs=[{id:'q1',section:'Isla',text:'¿Te saludaron al llegar?',type:'yesno'},{id:'q2',section:'Isla',text:'¿Te ofrecieron boleta?',type:'yesno'},{id:'q3',section:'Baño',text:'Limpieza del baño',type:'score'}];
    const tables={
      mystery_links:[{id:'l1',token:'b'.repeat(64),label:'Visita de diciembre',form:{title:'Visita',questions:qs},expires_at:'2026-12-30T12:00:00Z',used_at:'2026-12-12T20:00:00Z',revoked_at:null,created_at:'2026-12-10T12:00:00Z'},
        {id:'l3',token:'d'.repeat(64),label:'Visita de enero',form:{questions:qs},expires_at:'2027-01-20T12:00:00Z',used_at:null,revoked_at:null,created_at:'2026-12-19T12:00:00Z'}],
      mystery_visits:[{id:'v1',link_id:'l1',visitor:'Persona Demo',visited_on:'2026-12-12',visited_time:'16:20',answers:{q1:'si',q2:'no',q3:4},comment:'La atención fue rápida.',created_at:'2026-12-12T20:00:00Z'}]};
    const p=await abrir({antes:`window.__TABLES=${JSON.stringify(tables)};window.__LINKS=[];window.__OPENED=[];window.open=u=>{window.__OPENED.push(u);return null};
      window.__RPC={mystery_link_create:a=>{window.__LINKS.push(a);return {id:'l2',token:'a'.repeat(64),expires_at:'2027-01-03T12:00:00Z'}},mystery_link_revoke:()=>true};`});
    await ir(p,'incognito');await p.waitForTimeout(600);
    let txt=await p.locator('#incognitoRoot').innerText();
    // Sí = 1, No = 0, 4 de 5 = 0,75 → 58 %.
    assert.ok(/Cliente incógnito/.test(txt)&&/ÚLTIMA VISITA\s*58 %/i.test(txt),txt.slice(0,800));
    assert.ok(/Por mejorar: ¿Te ofrecieron boleta\?/.test(txt)&&/Respondido/.test(txt)&&/Abierto hasta/.test(txt),txt);
    await p.click('[data-mx-visit="v1"]');await p.waitForSelector('.mx-det');
    const det=await p.locator('.op-mod').innerText();
    assert.ok(/Visita del sáb 12-12 a las 16:20 · 58 %/.test(det)&&/Persona Demo/.test(det)&&/La atención fue rápida/.test(det),det);
    await foto(p,'frio-incognito-visita.png','.op-mod');
    await p.keyboard.press('Escape');await p.click('.op-ov',{position:{x:5,y:5}}).catch(()=>{});await p.waitForTimeout(200);
    // Link nuevo con el checklist sugerido.
    await p.click('[data-mx-new]');await p.waitForSelector('[data-mx-create]');
    await p.click('[data-mx-create]');await p.waitForSelector('.mx-url');
    const link=await p.evaluate(()=>window.__LINKS[0]);
    assert.ok(link.p_form.questions.length>=15&&link.p_days===14&&/Visita de diciembre/.test(link.p_label),JSON.stringify(link).slice(0,300));
    const url=await p.inputValue('.mx-url');
    assert.ok(/\/incognito\.html\?t=a{64}$/.test(url),url);
    await p.click('[data-mx-mwa]');
    const wa=await p.evaluate(()=>window.__OPENED[0]);
    assert.ok(/^https:\/\/wa\.me\/\?text=/.test(wa)&&decodeURIComponent(wa).includes(url),wa);
    await p.click('.op-ov',{position:{x:5,y:5}});await p.waitForTimeout(200);
    // Anotar una visita de noviembre a mano.
    await p.click('[data-mx-manual]');await p.waitForSelector('[data-mx-msave]');
    await p.fill('[data-mx-m="date"]','2026-11-15');
    const sel=p.locator('select[data-mx-a]');
    for(let i=0;i<4;i++)await sel.nth(i).selectOption({index:1});
    await p.click('[data-mx-msave]');await p.waitForTimeout(400);
    const st=await estado(p);
    assert.strictEqual(st.mystery.visits.length,1);assert.strictEqual(st.mystery.visits[0].date,'2026-11-15');
    txt=await p.locator('#incognitoRoot').innerText();
    assert.ok(/noviembre 2026\s*100 %/i.test(txt)&&/diciembre 2026\s*58 %/i.test(txt),txt);
    assert.ok(/CONTRA LA ANTERIOR\s*−42 pts/i.test(txt),txt.slice(0,700));
    await marca(p);await foto(p,'frio-incognito.png','#incognitoRoot');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('incógnito: sin la migración se anota a mano y no ofrece links',async()=>{
    const p=await abrir({antes:`window.__MISSING_TABLES=['mystery_links','mystery_visits'];`});
    await ir(p,'incognito');await p.waitForTimeout(500);
    const txt=await p.locator('#incognitoRoot').innerText();
    assert.ok(/Los links todavía no están activos/.test(txt)&&!(await p.locator('[data-mx-new]').count()),txt.slice(0,900));
    assert.ok(await p.locator('[data-mx-manual]').count());
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('incógnito: la página pública se responde una vez, sin cuenta',async()=>{
    const qs=[{id:'q1',section:'Isla',text:'¿Te saludaron al llegar?',type:'yesno'},{id:'q2',section:'Baño',text:'Limpieza del baño',type:'score'},{id:'q3',section:'En general',text:'¿Qué mejorarías?',type:'text'}];
    const p=await abrir({movil:true,esquema:'light',antes:`window.__SUBMITS=[];window.__RPC={
      mystery_form:a=>a.p_token==='${'e'.repeat(64)}'?{status:'used',form:null}:{status:'open',form:{title:'Visita a la estación',intro:'Visita la estación como un cliente más.',questions:${JSON.stringify(qs)}}},
      mystery_submit:a=>{window.__SUBMITS.push(a);return {ok:true}}};`});
    await p.route(/\/incognito\.html(\?.*)?$/,async r=>{const res=await r.fetch();r.fulfill({response:res,body:(await res.text()).replace(/ integrity="sha384-[^"]+"/g,'')})});
    const base=new URL(p.url()).origin;
    await p.goto(`${base}/incognito.html?t=${'c'.repeat(64)}`,{waitUntil:'networkidle'});
    await p.waitForSelector('.mx-seg');
    let txt=await p.locator('#mx').innerText();
    assert.ok(/Visita a la estación/.test(txt)&&/¿Te saludaron al llegar\?/.test(txt)&&/0 de 2 respondidas/.test(txt),txt);
    assert.ok(!/Estación Demo|ShiftControl/.test(txt),'no muestra a quién se visita');
    await p.click('[data-a="q1"][data-v="si"]');await p.click('[data-a="q2"][data-v="4"]');
    await p.fill('[data-t="q3"]','Más café');await p.fill('[data-f="visitor"]','Persona Demo');await p.fill('[data-f="time"]','16:30');
    txt=await p.locator('#mx').innerText();assert.ok(/2 de 2 respondidas/.test(txt),txt);
    await foto(p,'frio-incognito-publica.png');
    await p.click('[data-send]');await p.waitForSelector('.mx-msg.ok');
    const sub=await p.evaluate(()=>window.__SUBMITS[0]);
    assert.strictEqual(sub.p_token,'c'.repeat(64));
    assert.deepStrictEqual(sub.p_data.answers,{q1:'si',q2:4,q3:'Más café'});
    assert.strictEqual(sub.p_data.visitor,'Persona Demo');assert.strictEqual(sub.p_data.visited_time,'16:30');assert.strictEqual(sub.p_data.visited_on,'2026-12-20');
    assert.ok(/¡Gracias!/.test(await p.locator('#mx').innerText()));
    await p.goto(`${base}/incognito.html?t=${'e'.repeat(64)}`,{waitUntil:'networkidle'});await p.waitForSelector('.mx-msg');
    assert.ok(/ya fue enviada/.test(await p.locator('#mx').innerText()));
    await p.goto(`${base}/incognito.html?t=xyz`,{waitUntil:'networkidle'});await p.waitForSelector('.mx-msg');
    assert.ok(/Link incompleto/.test(await p.locator('#mx').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('Mi día: los 5 números del día y el aviso con ese formato',async()=>{
    const s=semilla();
    const rep=(date,total)=>({id:`inf-${date}`,kind:'informe',period:date.slice(8),date,from:`${date}T00:00`,to:`${date}T23:03`,total,amount:total*1500,pay:[{name:'Efectivo',amount:1000000}]});
    s.tankReadings=[...(s.tankReadings||[]),rep('2026-12-19',15000),rep('2026-12-12',12000)];
    s.cashShortages=[...(s.cashShortages||[]).filter(x=>x.date!=='2026-12-19'),{id:'cs-demo',date:'2026-12-19',amount:15000,employeeId:'e1',shift:'B',status:'Pendiente'}];
    s.todos=[{id:'t1',text:'Pagar la luz',date:'2026-12-20'},{id:'t2',text:'Llamar al técnico',date:'2026-12-18'}];
    const sales=[{sold_on:'2026-12-19',pos_code:'1',qty:3,amount:1100000},{sold_on:'2026-12-12',pos_code:'1',qty:3,amount:1000000}];
    const p=await abrir({estado:s,antes:`window.__TABLES={sales_history:${JSON.stringify(sales)}};`});
    await ir(p,'dia');await p.waitForTimeout(900);
    const card=p.locator('.dy-five');
    let txt=await card.innerText();
    assert.ok(/Los 5 números del sábado 19 de diciembre/i.test(txt),txt);
    assert.ok(/15\.000 L/.test(txt)&&/\+25 %/.test(txt)&&/\$1\.100\.000/.test(txt)&&/\+10 %/.test(txt)&&/\$15\.000/.test(txt)&&/PENDIENTES URGENTES\s*2/i.test(txt),txt);
    const phone=await p.locator('.dy-phone').innerText();
    assert.ok(/Los 5 números del sábado 19-12/.test(phone)&&/Litros 15\.000 \(\+25 %\) · Tienda \$1\.100\.000 \(\+10 %\) · Faltantes \$15\.000/.test(phone),phone);
    await marca(p);await foto(p,'frio-cinco-numeros.png','.dy-five');
    await p.selectOption('[data-dy-pref="five"]','0');await p.waitForTimeout(400);
    assert.ok(/Resumen del sábado 19-12/.test(await p.locator('.dy-phone').innerText()));
    let st=await estado(p);assert.strictEqual(st.settings.dayPush.five,false);
    await p.selectOption('[data-dy-pref="five"]','1');await p.waitForTimeout(300);
    st=await estado(p);assert.strictEqual(st.settings.dayPush.five,true);
    await p.click('.dy-five-t:nth-child(5)');await p.waitForTimeout(500);
    assert.ok(await p.evaluate(()=>document.getElementById('pendientes').classList.contains('active')),'abre Mis pendientes');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal: temperaturas de la mañana y avisar que un insumo se acabó',async()=>{
    const items=[{id:'i1',kind:'fridges',title:'Temperaturas de equipos',active:true,ack_required:false,created_at:'2026-12-20T08:00:00Z',data:{fridges:[{id:'f1',name:'Bebidas',kind:'frio',min:0,max:5},{id:'f2',name:'Helados',kind:'congelado',min:-25,max:-18}],slots:[]}},
      {id:'i2',kind:'supplies',title:'Insumos de la tienda',active:true,ack_required:false,created_at:'2026-12-20T08:00:00Z',data:{items:[{id:'s1',name:'Vasos de café',unit:'paquetes'},{id:'s2',name:'Servilletas',unit:'paquetes'}]}}];
    const p=await abrir({stub:'portal',movil:true,esquema:'light',antes:`window.__REPS=[];window.__WP_RPC={
      worker_portal_items:()=>({area:'TIENDA',production_today:[],temps_today:[],items:${JSON.stringify(items)}}),
      worker_portal_report:a=>{window.__REPS.push(a);return {id:'r'+window.__REPS.length,created_at:'2026-12-20T13:00:00Z'}}};`});
    await p.waitForSelector('.wp-fr',{timeout:6000});
    let txt=await p.locator('.wp-fr').innerText();
    assert.ok(/Anota la temperatura de la mañana/.test(txt)&&/antes de las 12:00/.test(txt)&&/Bebidas, Helados/.test(txt),txt);
    await marca(p);await foto(p,'frio-portal-tarjeta.png','.wp-fr');
    await p.click('[data-wp-fr-open]');await p.waitForSelector('[data-wp-sheet="frtemps"]');
    await p.fill('[data-wp-fr-t="f1"]','8');await p.waitForTimeout(200);
    assert.ok(await p.locator('.wp-fr-row.bad').count()===1&&await p.locator('[data-wp-fr-note]').count()===1,'avisa fuera de rango y pide qué se hizo');
    await p.click('[data-wp-fr-send]');await p.waitForTimeout(200);
    assert.ok(/Falta la temperatura de Helados/.test(await p.locator('[data-wp-sheet="frtemps"]').innerText()));
    await p.fill('[data-wp-fr-t="f2"]','18');await p.fill('[data-wp-fr-note]','Cerré bien la puerta');await p.waitForTimeout(200);
    await foto(p,'frio-portal-temperaturas.png','[data-wp-sheet="frtemps"]');
    await p.click('[data-wp-fr-send]');
    await p.waitForSelector('[data-wp-sheet="frtemps"]',{state:'detached',timeout:4000});
    const r=await p.evaluate(()=>window.__REPS[0]);
    assert.strictEqual(r.p_kind,'temperature');assert.strictEqual(r.p_data.slot,'am');assert.strictEqual(r.p_data.date,'2026-12-20');
    assert.deepStrictEqual(r.p_data.readings.map(x=>x.temp),['8','-18']);assert.strictEqual(r.p_data.note,'Cerré bien la puerta');
    assert.strictEqual(await p.locator('.wp-fr').count(),0,'ya no pide la temperatura de la mañana');
    // Insumos.
    await p.click('[data-wp-sp-open]');await p.waitForSelector('[data-wp-sheet="frsupply"]');
    await p.click('[data-wp-sp="s2|agotado"]');await p.waitForTimeout(400);
    const r2=await p.evaluate(()=>window.__REPS[1]);
    assert.strictEqual(r2.p_kind,'supply');assert.deepStrictEqual(r2.p_data,{id:'s2',name:'Servilletas',level:'agotado'});
    txt=await p.locator('[data-wp-sheet="frsupply"]').innerText();
    assert.ok(/Avisado: se acabó/.test(txt),txt);
    await foto(p,'frio-portal-insumos.png','[data-wp-sheet="frsupply"]');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
