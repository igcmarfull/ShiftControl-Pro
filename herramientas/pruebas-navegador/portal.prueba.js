// Portal de la trabajadora (celular). Cliente falso: stub-portal.js.
'use strict';
const assert=require('assert');

module.exports=async function({abrir,prueba}){
  const portal=opts=>abrir({stub:'portal',movil:true,esquema:'light',...opts});
  let p=await portal();
  const clase=()=>p.evaluate(()=>document.querySelector('#workerPortal').className);

  await prueba('portal: tema por defecto B',async()=>{assert.ok((await clase()).includes('th-b'))});

  await prueba('portal: anular una solicitud pendiente',async()=>{
    await p.click('[data-wp-tab=requests]');
    const antes=await p.locator('.wp-rq').count();
    await p.click('[data-wp-cancel]');await p.waitForTimeout(400);
    assert.strictEqual(await p.locator('[data-wp-cancel]').count(),0);
    assert.strictEqual(await p.locator('.wp-rq').count(),antes-1);
    assert.ok(p.dialogos.some(d=>/Anular esta solicitud/.test(d)));
    assert.ok(await p.evaluate(()=>window.__calls.includes('rpc:worker_portal_cancel_request')));
  });

  await prueba('portal: botones rápidos de fecha',async()=>{
    await p.click('.wp-primary[data-wp-new]');
    await p.click('[data-wp-quick=finde]');
    let f=await p.evaluate(()=>WorkerPortal.state.form);
    const wd=new Date(f.from+'T12:00:00').getDay();assert.ok(wd===6||wd===0,'este finde');
    await p.click('[data-wp-quick=semana]');f=await p.evaluate(()=>WorkerPortal.state.form);
    assert.strictEqual(new Date(f.from+'T12:00:00').getDay(),1);assert.strictEqual(new Date(f.to+'T12:00:00').getDay(),0);
  });

  await prueba('portal: cambio de turno valida y se envía',async()=>{
    await p.click('[data-wp-type="Cambio de turno"]');const f=await p.evaluate(()=>WorkerPortal.state.form);
    assert.strictEqual(f.from,f.to);assert.strictEqual(await p.locator('[data-wp-quick=semana]').count(),0);
    await p.click('[data-wp-send]');await p.waitForTimeout(200);
    assert.ok(/Indica con quién/.test(await p.locator('.wp-err').innerText()));
    await p.click('[data-wp-target=D]');await p.click('[data-wp-send]');await p.waitForTimeout(500);
    assert.strictEqual(await p.evaluate(()=>window.__lastReq.targetCode),'D');
    assert.strictEqual(await p.evaluate(()=>WorkerPortal.state.sheet),null);
  });

  await prueba('portal: fecha a mano marca "Otra fecha" y Escape cierra',async()=>{
    await p.click('.wp-primary[data-wp-new]');
    await p.fill('[data-wp-f=from]','2027-01-20');await p.locator('[data-wp-f=from]').dispatchEvent('change');
    const f=await p.evaluate(()=>WorkerPortal.state.form);assert.strictEqual(f.quick,'otra');assert.strictEqual(f.to,'2027-01-20');
    await p.keyboard.press('Escape');assert.strictEqual(await p.evaluate(()=>WorkerPortal.state.sheet),null);
  });

  await prueba('portal: calendario dentro del rango y vista lista',async()=>{
    await p.click('[data-wp-tab=shifts]');
    await p.click('[data-wp-month="1"]');assert.ok(await p.locator('[data-wp-month="1"]').isDisabled());
    await p.click('[data-wp-month="-1"]');assert.ok(await p.locator('[data-wp-month="-1"]').isDisabled());
    await p.click('[data-wp-view=list]');assert.ok(await p.locator('.wp-day').count()>7);
  });

  await prueba('portal: el tema elegido se guarda y sobrevive a recargar',async()=>{
    await p.click('[data-wp-open=menu]');await p.click('[data-wp-theme=c]');
    assert.ok((await clase()).includes('th-c'));
    await p.click('[data-wp-pref=big]');assert.ok((await clase()).includes('big'));
    assert.ok(await p.evaluate(()=>LOGOUT_KEEP_KEYS.some(r=>r.test('shiftcontrol.portal.prefs'))));
    await p.reload({waitUntil:'networkidle'});await p.waitForTimeout(1000);
    assert.ok((await clase()).includes('th-c'));
    assert.deepStrictEqual(p.errores,[]);
  });
  await p.context().close();

  await prueba('portal: "seguir al celular" con modo oscuro usa el tema A',async()=>{
    const q=await portal({esquema:'dark',antes:'localStorage.setItem("shiftcontrol.portal.prefs",JSON.stringify({theme:"e",follow:true}))'});
    assert.ok((await q.evaluate(()=>document.querySelector('#workerPortal').className)).includes('th-a'));
    await q.context().close();
  });

  await prueba('portal: servidor sin la migración v2 (sin rango ni anular)',async()=>{
    const q=await portal({antes:'window.__WP_OLD=true'});
    await q.click('[data-wp-tab=shifts]');assert.ok(await q.locator('.cd[data-wp-day]').count()>27);
    assert.strictEqual(await q.locator('.wp-dr b',{hasText:'Contigo'}).count(),0);
    await q.click('[data-wp-tab=requests]');await q.click('[data-wp-cancel]');await q.waitForTimeout(400);
    assert.ok(/avísale a tu jefatura/.test(await q.locator('.wp-toast').first().innerText()));
    assert.strictEqual(await q.locator('[data-wp-cancel]').count(),1);
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('portal: sin conexión muestra el error',async()=>{
    const q=await portal({antes:'window.__WP_FAIL=true'});
    assert.ok(/No hay conexión/.test(await q.locator('.wp-error').innerText()));
    await q.context().close();
  });

  await prueba('portal: oferta de cambio de una compañera (aceptar)',async()=>{
    const q=await portal({antes:`window.__WP_OFFERS=[{id:'of1',date:'2026-12-27',from:'Valentina Muñoz',theirCode:'C',myCode:'B',note:'Tengo un matrimonio',peerStatus:'esperando',requestedAt:'2026-12-20T09:00:00Z'}]`});
    assert.ok(await q.locator('[data-wp-swap]').count()>0||await q.locator('.wp-offer').count()>0);
    await q.locator('[data-wp-ans=si]').first().click();await q.waitForTimeout(600);
    assert.deepStrictEqual(await q.evaluate(()=>({id:window.__swapAns.p_id,ok:window.__swapAns.p_accept})),{id:'of1',ok:true});
    assert.ok(await q.evaluate(()=>window.__calls.includes('fn:notify:swap_answered')));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('portal: turnos disponibles (ofrecerse, retirarse, motivo)',async()=>{
    const q=await portal({antes:`(()=>{const pad=n=>String(n).padStart(2,'0');const d=new Date();d.setDate(d.getDate()+4);const iso=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());window.__WP_OPEN=[{id:'os1',date:iso,code:'C',note:'Cubre vacaciones',status:'abierto',takers:1,mine:false,assignedToMe:false},{id:'os2',date:iso,code:'A',status:'abierto',takers:0,mine:false,assignedToMe:false,reason:'Pasarías tus 42 horas semanales.'}]})()`});
    await q.waitForTimeout(400);
    const card=q.locator('.wp-open');
    assert.strictEqual(await card.count(),1);
    const txt=await card.innerText();
    assert.ok(/1 puedes tomar/.test(txt)&&/Pasarías tus 42 horas/.test(txt)&&/1 compañera ya se ofreció/.test(txt),txt);
    assert.strictEqual(await q.locator('[data-wp-take]').count(),1,'solo el que le cabe');
    await q.click('[data-wp-take=os1]');
    assert.ok(/¿Tomas este turno\?/.test(await q.locator('.wp-sheet').innerText()));
    await q.click('[data-wp-take-ok=os1]');await q.waitForTimeout(600);
    assert.deepStrictEqual(await q.evaluate(()=>window.__takeArgs),{p_key:'main',p_id:'os1',p_take:true});
    assert.ok(await q.evaluate(()=>window.__calls.includes('fn:notify:open_shift_taken')));
    assert.strictEqual(await q.locator('.wp-sheet').count(),0);
    assert.ok(/Te ofreciste/.test(await q.locator('.wp-open').innerText()));
    await q.click('[data-wp-drop=os1]');await q.waitForTimeout(600);
    assert.strictEqual(await q.evaluate(()=>window.__takeArgs.p_take),false);
    assert.strictEqual(await q.locator('[data-wp-take=os1]').count(),1);
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('portal: turnos disponibles sin la migración no aparecen',async()=>{
    const q=await portal({antes:'window.__WP_OLD=true;window.__WP_OPEN=[{id:"x",date:"2099-01-01",code:"B",status:"abierto"}]'});
    await q.waitForTimeout(400);
    assert.strictEqual(await q.locator('.wp-open').count(),0);
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('portal: Mi mes muestra solo lo suyo (aprobadas, sin rechazados ni notas)',async()=>{
    const q=await portal();
    await q.click('[data-wp-tab=mine]');await q.waitForTimeout(500);
    const txt=await q.locator('.wp-body').innerText();
    assert.ok(q.evaluate&&await q.evaluate(()=>window.__calls.includes('rpc:worker_portal_my_month')));
    assert.ok(/Evaluación de noviembre/.test(txt),'la última aprobada, no el borrador de diciembre');
    assert.ok(/9 de 12/.test(txt));
    assert.ok(/2 destacados más que en octubre/.test(txt));
    assert.ok(/Meta para diciembre/.test(txt));
    assert.strictEqual(await q.locator('.wp-mm-bars').count(),2);
    assert.ok(/\$4\.500/.test(txt)&&/\$3\.200/.test(txt),'por resolver y resuelto');
    assert.ok(!/\$800/.test(txt),'sin el rechazado');
    assert.ok(!/Nota interna/.test(txt));
    assert.strictEqual(await q.locator('.wp-mm-f').count(),3);
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('portal: Mi mes sin la migración no rompe nada',async()=>{
    const q=await portal({antes:'window.__WP_OLD=true'});
    await q.click('[data-wp-tab=mine]');await q.waitForTimeout(400);
    assert.ok(/Todavía no está disponible/.test(await q.locator('.wp-body').innerText()));
    await q.click('[data-wp-tab=home]');
    assert.ok(await q.locator('.wp-week').count()>0);
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('portal: el círculo de Mi cuenta se ve en Prosercom',async()=>{
    const q=await portal();
    await q.click('[data-wp-open=menu]');await q.waitForTimeout(300);
    const bg=await q.evaluate(()=>getComputedStyle(document.querySelector('.wp-me .wp-av')).backgroundColor);
    assert.ok(!/255, 255, 255/.test(bg),bg);
    await q.context().close();
  });

  await prueba('portal: documento para firmar: leer, marcar y aceptar',async()=>{
    const q=await portal({antes:`window.__WP_SIGN=[{id:'d1',title:'Protocolo Ley Karin',description:'Cómo denunciar y a quién acudir.',file_path:'c1/d1.pdf',file_name:'karin.pdf',created_at:'2026-12-18T12:00:00Z',active:true,signed_at:null}]`});
    await q.waitForTimeout(300);
    assert.ok(/Para leer y firmar/.test(await q.locator('.wp-sign').innerText()));
    await q.click('[data-wp-sign=d1]');await q.waitForTimeout(200);
    assert.ok(await q.locator('[data-wp-sign-ok=d1]').isDisabled(),'acepta sin marcar que leyó');
    await q.click('[data-wp-read]');
    await q.click('[data-wp-sign-ok=d1]');await q.waitForTimeout(300);
    assert.deepStrictEqual(await q.evaluate(()=>window.__signArgs),{p_id:'d1'});
    assert.strictEqual(await q.locator('.wp-sign').count(),0,'la tarjeta sigue después de aceptar');
    await q.click('[data-wp-tab=mine]');await q.waitForTimeout(300);
    assert.ok(/Protocolo Ley Karin/.test(await q.locator('.wp-sign-done').innerText()));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  const QC=`window.__WP_QC={active:true,slot:'2026-12-20 M',products:[{id:'aaaaaaaa-0000-4000-8000-000000000002',code:'COCA',name:'Bebida cola 1,5 L',unit:'unidad',inventory:'Tienda',fixed:true},{id:'aaaaaaaa-0000-4000-8000-000000000003',code:'GAL',name:'Galletas de vino',unit:'unidad',inventory:'Tienda',fixed:false}]}`;
  await prueba('portal: conteo rápido de tienda (contar con + y −, enviar una vez)',async()=>{
    const q=await portal({antes:`${QC};window.__WORKER_EMP="e8"`});
    await q.waitForTimeout(300);
    assert.ok(/Conteo rápido/.test(await q.locator('.wp-qc').innerText()));
    await q.click('[data-wp-open=qc]');await q.waitForTimeout(200);
    assert.ok(await q.locator('[data-wp-qc-send]').isDisabled(),'se puede enviar sin contar todo');
    await q.fill('[data-wp-qc="aaaaaaaa-0000-4000-8000-000000000002"]','12');
    await q.click('[data-wp-qc-step="1"][data-id="aaaaaaaa-0000-4000-8000-000000000002"]');
    for(let i=0;i<3;i++)await q.click('[data-wp-qc-step="1"][data-id="aaaaaaaa-0000-4000-8000-000000000003"]');
    await q.click('[data-wp-qc-step="-1"][data-id="aaaaaaaa-0000-4000-8000-000000000003"]');
    assert.ok(!(await q.locator('[data-wp-qc-send]').isDisabled()));
    await q.click('[data-wp-qc-send]');await q.waitForTimeout(300);
    const sent=await q.evaluate(()=>window.__qcSent);
    assert.strictEqual(sent.length,1);
    assert.deepStrictEqual(sent[0].p_lines,[{product_id:'aaaaaaaa-0000-4000-8000-000000000002',qty:13},{product_id:'aaaaaaaa-0000-4000-8000-000000000003',qty:2}]);
    assert.ok(/^[0-9a-f-]{36}$/.test(sent[0].p_request_id));
    assert.strictEqual(await q.locator('.wp-qc').count(),0,'la tarjeta sigue después de enviar');
    assert.ok(/Conteo rápido enviado/.test(await q.locator('.wp-qc-done').innerText()));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('portal: conteo rápido no aparece en isla ni sin la migración',async()=>{
    const q=await portal({antes:`${QC}`});
    await q.waitForTimeout(300);
    assert.strictEqual(await q.locator('.wp-qc').count(),0,'aparece a una trabajadora de isla');
    await q.context().close();
    const r=await portal({antes:'window.__WORKER_EMP="e8"'});
    await r.waitForTimeout(300);
    assert.strictEqual(await r.locator('.wp-qc,.wp-qc-done').count(),0);
    assert.deepStrictEqual(r.errores,[]);
    await r.context().close();
  });

  await prueba('portal: los 6 temas con otra trabajadora sin errores',async()=>{
    for(const tema of 'abcdef'){
      const q=await portal({antes:`localStorage.setItem("shiftcontrol.portal.prefs",JSON.stringify({theme:"${tema}"}));window.__WORKER_EMP="e7"`});
      for(const tab of ['shifts','requests','mine','home']){await q.click(`[data-wp-tab=${tab}]`);await q.waitForTimeout(tab==='mine'?250:0)}
      await q.click('[data-wp-open=menu]');await q.keyboard.press('Escape');
      assert.deepStrictEqual(q.errores,[],`tema ${tema}`);
      await q.context().close();
    }
  });
};
