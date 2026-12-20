// Administración y jefas (escritorio). Cliente falso: stub-admin.js.
'use strict';
const assert=require('assert');

const ir=(p,vista)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},vista).then(()=>p.waitForTimeout(350));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());

module.exports=async function({abrir,prueba}){
  let p=await abrir();

  await prueba('admin: todas las vistas del menú abren sin errores',async()=>{
    const vistas=await p.evaluate(()=>[...new Set([...document.querySelectorAll('.nav-btn[data-view]')].map(b=>b.dataset.view))]);
    assert.ok(vistas.length>30,`solo ${vistas.length} vistas`);
    const malas=[];
    for(const v of vistas){
      const antes=p.errores.length;
      await ir(p,v);
      const activa=await p.evaluate(()=>document.querySelector('section.view.active')?.id);
      if(activa!==v||p.errores.length>antes)malas.push(`${v}${activa!==v?` (quedó ${activa})`:''}${p.errores.length>antes?`: ${p.errores.slice(antes).join(' | ')}`:''}`);
    }
    assert.deepStrictEqual(malas,[]);
  });

  await prueba('control legal: muestra problemas y "Aplicar" deja el día en descanso',async()=>{
    await ir(p,'legal');
    assert.ok(await p.locator('.lg-is').count()>0,'sin problemas en la semilla');
    const btn=p.locator('[data-lg-fix]').first();
    const antes=(await estado(p)).plans.filter(x=>x.code==='D').length;
    await btn.click();await p.waitForTimeout(300);
    const despues=(await estado(p)).plans.filter(x=>x.code==='D').length;
    assert.strictEqual(despues,antes+1);
  });

  await prueba('resumen de la semana: KPIs, semana anterior y PDF',async()=>{
    await ir(p,'weekSummary');
    assert.strictEqual(await p.locator('#weekSummary .sx-kpi').count(),5);
    assert.ok(/14 al 20 de diciembre/.test(await p.locator('#weekSummary .sx-head p').innerText()));
    await p.click('[data-ws-move="-7"]');await p.waitForTimeout(200);
    assert.ok(/7 al 13 de diciembre/.test(await p.locator('#weekSummary .sx-head p').innerText()));
    await p.evaluate(()=>{window.print=()=>{}});
    await p.click('[data-ws-pdf]');
    assert.ok(/Resumen de la semana · 7 al 13 de diciembre/.test(await p.locator('#monthlyPrintSheet').innerText()));
    await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  });

  await prueba('vencimientos: la fecha "Vence" de la ficha aparece y se renueva',async()=>{
    const id=await p.evaluate(()=>window.ShiftControlState.get().employees[0].id);
    await p.evaluate(id=>{window.openWorkerDrawer(id);window.switchWorkerProfileTab('data')},id);
    await p.fill('#workerDocName','Contrato plazo fijo');
    await p.fill('#workerDocExpires','2026-12-30');
    await p.evaluate(id=>window.addWorkerDocument(id),id);
    await p.evaluate(()=>window.closeWorkerDrawer());
    await ir(p,'expiries');
    const fila=p.locator('.dc-row',{hasText:'Contrato plazo fijo'});
    assert.strictEqual(await fila.count(),1);
    assert.ok(/Se puede renovar una sola vez/.test(await fila.innerText()));
    await fila.locator('[data-dc-act=renovar]').click();
    await p.fill('[data-dc-date]','2027-01-31');
    await p.click('[data-dc-save]');await p.waitForTimeout(200);
    const doc=(await estado(p)).employees[0].documents.slice(-1)[0];
    assert.deepStrictEqual({expires:doc.expires,renewals:doc.renewals},{expires:'2027-01-31',renewals:1});
    // segunda renovación: la ley lo deja indefinido
    await p.locator('.dc-row',{hasText:'Contrato plazo fijo'}).locator('[data-dc-act=renovar]').click();
    await p.fill('[data-dc-date]','2027-03-31');
    await p.click('[data-dc-save]');await p.waitForTimeout(200);
    const fin=(await estado(p)).employees[0].documents.slice(-1)[0];
    assert.ok(fin.done&&fin.indefinite,'no quedó indefinido');
    assert.ok(p.dialogos.some(d=>/segunda renovación lo deja indefinido/.test(d)));
  });

  await prueba('avisos al celular: el interruptor general guarda la configuración',async()=>{
    await ir(p,'pushAlerts');
    const antes=!!(await estado(p)).settings?.push?.enabled;
    await p.click('[data-nv-master]');await p.waitForTimeout(200);
    assert.strictEqual(!!(await estado(p)).settings.push.enabled,!antes);
  });

  await prueba('edición en vivo: canal privado, aviso de cambio y Deshacer',async()=>{
    await ir(p,'planning');
    const r=await p.evaluate(async()=>{
      const w=ms=>new Promise(r=>setTimeout(r,ms));
      for(let i=0;i<20&&!window.__CHANNELS.length;i++)await w(250);
      const ch=window.__CHANNELS[0];
      const st=JSON.parse(JSON.stringify(window.ShiftControlState.get()));
      const plan=st.plans.find(x=>x.date==='2026-12-24'&&x.employeeId==='e0');
      const antes=plan.code;plan.code=antes==='D'?'A':'D';
      window.__APPSTATE={data:st,updated_at:'2026-12-20T15:00:00Z'};
      await window.ShiftControlLive._onRemoteSaved({id:'u2',name:'Valentina Rojas',view:'planning'});
      const aviso=document.getElementById('lvToast')?.innerText||'';
      const cambiado=window.ShiftControlState.get().plans.find(x=>x.date==='2026-12-24'&&x.employeeId==='e0').code;
      document.querySelector('[data-lv=undo]').click();await w(200);
      const deshecho=window.ShiftControlState.get().plans.find(x=>x.date==='2026-12-24'&&x.employeeId==='e0').code;
      return {topic:ch.name,privado:ch.opts.config.private,aviso,antes,cambiado,deshecho};
    });
    assert.strictEqual(r.topic,'sc-live:c1');assert.strictEqual(r.privado,true);
    assert.ok(/Valentina cambió 1 turno/.test(r.aviso),r.aviso);
    assert.notStrictEqual(r.cambiado,r.antes);
    assert.strictEqual(r.deshecho,r.antes);
  });

  await prueba('edición en vivo: al terminar de guardar avisa por el canal',async()=>{
    await p.waitForTimeout(1500);
    assert.ok(await p.evaluate(()=>window.__CALLS.some(c=>c.broadcast&&c.broadcast.event==='saved')));
  });

  assert.deepStrictEqual(p.errores,[]);
  await p.context().close();

  await prueba('historial: recuperar a una persona borrada y volver todo a una copia',async()=>{
    const semilla=require('./semilla.js')();
    const copia=JSON.parse(JSON.stringify(semilla));
    copia.employees.push({id:'e99',name:'Rosa Demo',area:'Isla',active:true,documents:[]});
    copia.plans.push({id:'p99',employeeId:'e99',date:'2026-12-21',code:'B'});
    const stats=s=>Object.fromEntries(Object.entries(s).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length]));
    const antes=`window.__RPC={
      app_state_history:()=>[{id:2,savedAt:'2026-12-20T09:00:00Z',reason:'auto',savedBy:'Admin Demo',stats:${JSON.stringify(stats(copia))}}],
      app_state_version:()=>({id:2,savedAt:'2026-12-20T09:00:00Z',reason:'auto',stats:${JSON.stringify(stats(copia))},data:${JSON.stringify(copia)}}),
      app_state_restore:a=>{sessionStorage.setItem('restaurado',String(a.p_id));return {ok:true}}
    };`;
    const q=await abrir({antes});
    await ir(q,'history');await q.waitForTimeout(400);
    await q.click('[data-hx-pick="2"]');await q.waitForTimeout(400);
    assert.ok(/Rosa Demo/.test(await q.locator('#history').innerText()));
    await q.click('[data-hx-person="0"]');await q.waitForTimeout(300);
    const st=await estado(q);
    assert.ok(st.employees.some(e=>e.id==='e99'),'no recuperó a la persona');
    assert.ok(st.plans.some(x=>x.id==='p99'),'no recuperó sus turnos');
    // Lo que el servidor devolvería después de restaurar: la copia (así no recarga la página).
    await q.evaluate(c=>{window.__APPSTATE={data:c,updated_at:'2026-12-20T16:00:00Z'}},copia);
    await q.click('[data-hx-all]');await q.waitForTimeout(1500);
    assert.strictEqual(await q.evaluate(()=>sessionStorage.getItem('restaurado')),'2');
    assert.ok(q.dialogos.some(d=>/Volver TODO a como estaba/.test(d)));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('turnos disponibles: publicar, ver quién puede y asignar',async()=>{
    const p=await abrir();
    await ir(p,'requests');
    await p.click('[data-rq-view=turnos]');await p.waitForTimeout(250);
    assert.ok(/Turnos disponibles/.test(await p.locator('#requestsRoot h1').innerText()));
    await p.fill('[data-os-f=date]','2026-12-23');
    await p.selectOption('[data-os-f=code]','B');await p.waitForTimeout(150);
    assert.ok(/Pueden tomarlo|Nadie de Isla/.test(await p.locator('#osHint').innerText()));
    await p.fill('[data-os-f=note]','Cubre licencia');
    await p.click('[data-os-publish]');await p.waitForTimeout(300);
    let os=(await estado(p)).openShifts;
    assert.strictEqual(os.length,1);
    assert.deepStrictEqual({date:os[0].date,code:os[0].code,area:os[0].area,status:os[0].status,note:os[0].note},{date:'2026-12-23',code:'B',area:'ISLA',status:'abierto',note:'Cubre licencia'});
    // Repetido: no.
    await p.fill('[data-os-f=date]','2026-12-23');await p.selectOption('[data-os-f=code]','B');
    await p.click('[data-os-publish]');await p.waitForTimeout(200);
    assert.ok(/ya está publicado/.test(await p.locator('#osErr').innerText()));
    // Una trabajadora se ofrece (lo haría worker_portal_take_shift).
    const emp=await p.evaluate(()=>{const s=window.ShiftControlState.get();const o=s.openShifts[0];const c=window.OpenShiftsCalc.candidates(s,o);const pick=(c.find(x=>!x.reason)||c[0]).employee;o.takers=[{id:pick.id,employeeId:pick.id,name:pick.name,at:new Date().toISOString()}];window.RequestsUI.render();return pick.id});
    assert.ok(/1 interesada/.test(await p.locator('.os-item').first().innerText()));
    await p.click(`[data-os-assign][data-emp="${emp}"]`);await p.waitForTimeout(300);
    const st=await estado(p);
    os=st.openShifts;
    assert.strictEqual(os[0].status,'asignado');
    assert.strictEqual(os[0].assignedTo,emp);
    assert.strictEqual(st.plans.find(x=>x.employeeId===emp&&x.date==='2026-12-23').code,'B');
    assert.ok(/Lo toma/.test(await p.locator('#requestsRoot').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('turnos disponibles: publicar desde los reemplazos de una licencia',async()=>{
    const p=await abrir();
    const r=await p.evaluate(()=>{
      const s=window.ShiftControlState.get();
      s.absences.push({id:'abT',employeeId:'e3',type:'Licencia médica',start:'2026-12-24',end:'2026-12-24'});
      s.executions.push({id:'xT',employeeId:'e3',date:'2026-12-24',status:'Ausente',absenceId:'abT',source:'absence-period',plannedShift:'C'});
      window.openAbsenceReplacementCenter('abT');
      const btn=[...document.querySelectorAll('#absenceReplacementContent button')].find(b=>/Publicar en el portal/.test(b.textContent));
      if(!btn)return 'sin botón';
      btn.click();
      const o=s.openShifts.find(x=>x.executionId==='xT');
      const on=/Publicado en el portal/.test(document.getElementById('absenceReplacementContent').textContent);
      window.closeModal('absenceReplacementModal');
      return o?{code:o.code,date:o.date,repl:o.replacedEmployeeId,abs:o.absenceId,on}:'no publicó';
    });
    assert.deepStrictEqual(r,{code:'C',date:'2026-12-24',repl:'e3',abs:'abT',on:true});
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('jefa de isla: sus vistas abren sin errores',async()=>{
    const q=await abrir({antes:"window.__ROLE='CHIEF';window.__AREA='ISLA'"});
    const vistas=await q.evaluate(()=>[...new Set([...document.querySelectorAll('.nav-btn[data-view]')].map(b=>b.dataset.view))].filter(v=>window.ShiftControlPermissions.canOpenView(v)));
    assert.ok(vistas.includes('legal')&&vistas.includes('pushAlerts'),'faltan vistas nuevas de jefa');
    assert.ok(!vistas.includes('weekSummary')&&!vistas.includes('expiries')&&!vistas.includes('history'),'la jefa ve vistas de administración');
    for(const v of vistas){
      await ir(q,v);
      assert.strictEqual(await q.evaluate(()=>document.querySelector('section.view.active')?.id),v);
    }
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });
};
