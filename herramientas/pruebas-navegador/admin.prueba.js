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

  await prueba('cierre de mes: resumen para contabilidad por persona',async()=>{
    const q=await abrir();
    await q.evaluate(()=>window.MonthCloseUI.open('2026-12'));await q.waitForTimeout(400);
    assert.ok(await q.locator('.ms-table tbody tr').count()>=10,'faltan personas');
    assert.ok(/Resumen para contabilidad/.test(await q.locator('#monthClose .mc-list').nth(1).innerText()));
    const total=await q.locator('.ms-table tfoot td').nth(1).innerText();
    const esperado=await q.evaluate(()=>String(window.MonthSummaryCalc.rows(window.ShiftControlState.get(),'2026-12','2026-12-20').totals.shifts));
    assert.strictEqual(total,esperado);
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('costo de turnos extra: gráfico por motivo, comparación y PDF',async()=>{
    const q=await abrir({antes:`localStorage.setItem('shiftcontrol.rolPlanning.prefs',JSON.stringify({sim:{sueldoJornada:620000,sueldoFinde:300000,filas:[{clave:'x',cfg:{ft:12,pt:1,minimos:{habil:{M:3,T:4,N:2},festivo:{M:3,T:4,N:2}}},faltan:25,domingos:9,legal:true,anio:2027}]}}))`});
    await q.evaluate(()=>{const s=window.ShiftControlState.get();s.additional.push({id:'xx1',employeeId:'e1',date:'2026-11-08',source:'sunday',amount:30000},{id:'xx2',employeeId:'e1',date:'2026-11-09',source:'manual',reason:'Faltó gente',amount:38000})});
    await ir(q,'extraCost');
    assert.strictEqual(await q.locator('.xc-col').count(),12);
    await q.click('[data-xc-area=""]');await q.waitForTimeout(1200);
    assert.strictEqual(await q.evaluate(()=>window.ExtraCostUI.state.cost.total),68000);
    assert.ok(/\$ 68\.000/.test(await q.locator('.xc .sx-kpi').first().innerText()));
    assert.ok(/12 jornada completa \+ 1 part-time/.test(await q.locator('.xc-side').innerText()));
    await q.evaluate(()=>{window.print=()=>{}});
    await q.click('[data-xc-pdf]');
    assert.ok(/Costo de turnos extra · Todo/.test(await q.locator('#monthlyPrintSheet').innerText()));
    await q.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('documentos para firmar: quién aceptó, quién falta y sin migración',async()=>{
    const q=await abrir({antes:`window.__TABLES={sign_documents:[{id:'d1',title:'Reglamento interno',description:'',file_path:'c1/d1.pdf',file_name:'reglamento.pdf',file_sha256:'${'a'.repeat(64)}',active:true,created_at:'2026-12-15T12:00:00Z'}],sign_records:[{document_id:'d1',employee_id:'e1',employee_name:'X',signed_at:'2026-12-16T14:30:00Z'}],worker_accounts:[{employee_id:'e1',active:true},{employee_id:'e2',active:true}]}`});
    await ir(q,'signDocs');await q.waitForTimeout(300);
    const txt=await q.locator('.sd-doc').innerText();
    const activas=await q.evaluate(()=>window.ShiftControlState.get().employees.filter(e=>e.active!==false).length);
    assert.ok(txt.includes(`1 de ${activas}`),txt.slice(0,200));
    assert.ok(/aceptaron · 1/i.test(txt)&&/sin portal/i.test(txt),txt);
    await q.click('[data-sd-new]');
    assert.strictEqual(await q.locator('#sdTitle').count(),1);
    await q.click('[data-sd-save]');
    assert.ok(/Ponle un título/.test(await q.locator('#sdErr').innerText()));
    await q.click('[data-sd-cancel]');
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
    const r=await abrir({antes:`window.__TABLES={sign_documents:{}}`});
    await r.evaluate(()=>{const c=window.ShiftControlAuth.getClient();const f=c.from.bind(c);c.from=t=>t==='sign_documents'?{select:()=>({eq:()=>({order:async()=>({data:null,error:{code:'PGRST205',message:'Could not find the table public.sign_documents'}})})})}:f(t)});
    await ir(r,'signDocs');await r.waitForTimeout(300);
    assert.ok(/Falta activarlo en Supabase/.test(await r.locator('#signDocs').innerText()));
    assert.deepStrictEqual(r.errores,[]);
    await r.context().close();
  });

  await prueba('documentos: la vista previa del contrato queda dentro de su panel',async()=>{
    const q=await abrir();
    await ir(q,'documents');
    await q.click('[data-dc="use:contrato"]');
    await q.waitForSelector('#dcPage .dc-body');
    const caja=await q.evaluate(()=>{const w=document.querySelector('.dc-sheetwrap').getBoundingClientRect(),h=document.getElementById('dcPage').getBoundingClientRect();return {w:[w.left,w.right],h:[h.left,h.right]}});
    assert.ok(caja.h[0]>=caja.w[0]&&caja.h[1]<=caja.w[1]+1,`hoja fuera del panel: ${JSON.stringify(caja)}`);
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('admin: ventas por hora (se guarda el conteo y se ve el mapa)',async()=>{
    // XLSX falso: devuelve filas del «Reporte de Transacciones Realizadas» sin descargar nada.
    const filas=[['18/12/2026 08:10:00','SI'],['18/12/2026 08:40:00','NO'],['18/12/2026 09:05:00','NO'],['19/12/2026 18:30:00','NO'],['20/12/2026 10:00:00','NO']];
    const xlsx=`window.XLSX={read:()=>({SheetNames:['s'],Sheets:{s:{}}}),utils:{sheet_to_json:()=>window.__ROWS}};
      window.__ROWS=[['Reporte'],[null,'Tienda','Periodo','Turno','Fecha Transacción','Nro de Comprobante','Nro Trx','Nro Trx Original','Tipo Trx','Terminal','Cliente','Nro de cliente externo','Tipo/s de cliente','Operador','Operador original','Grupo','$Total ticket','$Neto Ventas','$Desc Manuales','$Desc PROMO','$Desc lista promocional','$Devoluciones','$Ventas Brutas (+)','$Ventas Brutas (-)','$IVA','$IIBB','Cancelada']]
        .concat(${JSON.stringify(filas)}.map(([w,c],i)=>{const r=new Array(27).fill(null);r[4]=w;r[5]='FC-'+i;r[8]='Sale';r[10]='111 - CLIENTE';r[13]='Ana Prueba';r[16]=10000;r[26]=c;return r}));`;
    const q=await abrir({antes:xlsx});
    await ir(q,'salesAnalysis');
    assert.ok(/Todavía no hay ventas por hora/.test(await q.locator('#salesHourly').innerText()));
    await q.setInputFiles('#svaFile',{name:'reporte.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('x')});
    await q.waitForTimeout(400);
    const guardado=(await estado(q)).salesHourly;
    // Sin la anulada ni el día de hoy (20-12), que puede estar a medias. Sin clientes ni montos.
    assert.deepStrictEqual(Object.keys(guardado).sort(),['2026-12-18','2026-12-19']);
    assert.strictEqual(guardado['2026-12-18'].split(',').map(Number)[8],1);
    assert.strictEqual(guardado['2026-12-18'].split(',').map(Number)[9],1);
    assert.ok(!/CLIENTE|10000/.test(JSON.stringify(guardado)));
    const txt=await q.locator('#salesHourly').innerText();
    assert.ok(/Se sumaron 2 días/.test(txt)&&/Turno más exigido/i.test(txt),txt.slice(0,300));
    // Volver a subir el mismo archivo no duplica.
    await q.click('[data-sva="again"]');
    await q.setInputFiles('#svaFile',{name:'reporte.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('x')});
    await q.waitForTimeout(400);
    assert.deepStrictEqual((await estado(q)).salesHourly,guardado);
    await q.click('[data-sh-weeks="0"]');
    assert.strictEqual(await q.locator('[data-sh-weeks="0"].on').count(),1);
    assert.strictEqual(await q.locator('#salesHourly .sh-grid .sh-c').count(),7*24);
    // ¿Cuánto cuesta cada turno?: guarda el monto por hora aparte (sin la anulada) y cruza con la planificación.
    const montos=(await estado(q)).salesHourlyAmount;
    assert.strictEqual(montos['2026-12-18'].split(',').map(Number)[8],10000);
    assert.ok(!/CLIENTE/.test(JSON.stringify(montos)));
    await q.click('[data-sc-area=""]');
    await q.waitForTimeout(100);
    assert.strictEqual(await q.locator('#shiftCost .sc-t tbody tr').count(),3);
    assert.ok(/sueldo por venta/i.test(await q.locator('#shiftCost .sh-kpis').innerText()));
    await q.fill('[data-sc-input="base"]','600.000');
    await q.locator('[data-sc-input="base"]').dispatchEvent('change');
    await q.waitForTimeout(100);
    assert.ok(/\$ 600\.000 \+ \$ 150\.000 gratificación/.test(await q.locator('#shiftCost .sc-eq').innerText()));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('planificación rol: pacto por persona y acceso al anexo',async()=>{
    const q=await abrir();
    await ir(q,'rolPlanning');
    assert.strictEqual(await q.locator('[data-firmo]').count(),0,'sin pacto no se pregunta quién firmó');
    await q.check('[data-cfg="pacto"]');await q.waitForTimeout(200);
    const n=await q.locator('[data-firmo]').count();
    assert.ok(n>=2,`${n} casillas`);
    assert.strictEqual(await q.locator('[data-firmo]:checked').count(),n,'por defecto todas firmaron');
    const id=await q.locator('[data-firmo]').first().getAttribute('data-firmo');
    await q.locator('[data-firmo]').first().uncheck();await q.waitForTimeout(200);
    const prefs=await q.evaluate(()=>JSON.parse(localStorage.getItem('shiftcontrol.rolPlanning.prefs')));
    assert.deepStrictEqual(prefs.sinPacto,{[id]:true});
    assert.strictEqual(await q.locator(`[data-firmo="${id}"]`).isChecked(),false);
    await q.click('[data-act="anexo-pacto"]');await q.waitForTimeout(500);
    assert.ok(/Pacto de jornada promedio/i.test(await q.locator('#documents').innerText()));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('planificación rol: turnos cortos, domingos del año y guardar solo un mes',async()=>{
    const q=await abrir();
    await ir(q,'rolPlanning');
    assert.ok(await q.locator('[data-cfg="cortos"]').isChecked(),'turnos cortos activados por defecto');
    await q.evaluate(()=>{
      const S=window.RolPlanningUI.state;
      Object.assign(S,{anio:2027,desdeMes:10,cantidad:7,puestos:['e0','e1','e2','e3','e4','e5','e6'],horas:{},pacto:false,sabados:0,cortos:true,
        minimos:{habil:{M:2,T:2,N:2},festivo:{M:1,T:1,N:1}}});
      window.RolPlanningUI.render();
    });
    await q.click('[data-act="generar"]');
    await q.waitForFunction(()=>window.RolPlanningUI.state.resultado&&!window.RolPlanningUI.state.busy,null,{timeout:120000});
    const r=await q.evaluate(()=>{const r=window.RolPlanningUI.state.resultado;return {legal:r.legal,cortos:Object.keys(r.cortos||{})}});
    assert.ok(r.legal,'rol legal');
    assert.ok(r.cortos.length>0,'usa turnos cortos');
    const mes=r.cortos.map(k=>k.split('|')[1].slice(5,7)).sort((a,b)=>r.cortos.filter(k=>k.includes('-'+b+'-')).length-r.cortos.filter(k=>k.includes('-'+a+'-')).length)[0];
    await q.selectOption('[data-cfg="mes"]',String(Number(mes)));await q.waitForTimeout(300);
    assert.ok(await q.locator('.rolp-grid .rolp-corto').count()>0,'la grilla marca los turnos cortos');
    assert.ok(/Turno corto/.test(await q.locator('.rolp-leg').innerText()));
    assert.strictEqual(await q.locator('.rolp-g-row:not(.head):not(.cov) .rolp-dom').count(),7,'domingos del año por persona');
    // guardar solo ese mes
    await q.check('[data-cfg="solomes"]');await q.waitForTimeout(200);
    await q.click('[data-act="guardar"]');await q.waitForTimeout(500);
    assert.ok(q.dialogos.some(d=>/solo de/.test(d)),q.dialogos.join(' | '));
    const g=await q.evaluate(m=>{
      const ps=window.ShiftControlState.get().plans.filter(p=>p.date>='2027-01-05');   // la semilla llega hasta el 03-01-2027
      return {fuera:ps.filter(p=>p.date.slice(5,7)!==m&&!(p.code==='A'&&p.date.slice(5)==='01-01')).length,
        cortos:ps.filter(p=>p.horario).map(p=>p.code+' '+p.horario)};
    },mes);
    assert.strictEqual(g.fuera,0,'no guarda otros meses');
    assert.ok(g.cortos.length>0&&g.cortos.every(x=>x==='B 07:00–14:00'||x==='C 16:00–23:00'),g.cortos.join(','));
    // la Planificación los marca
    await q.click('[data-act="ir"]');await q.waitForTimeout(800);
    assert.ok(await q.locator('#planning .cal-dot.plan-corto').count()>0,'Planificación marca el turno corto (en el mes guardado)');
    // cambiar a mano el código borra el horario corto
    const ok=await q.evaluate(()=>{const p=window.ShiftControlState.get().plans.find(x=>x.horario);window.PlanningModule.create({employeeId:p.employeeId,date:p.date,code:p.code==='B'?'C':'B'});return !('horario' in window.PlanningModule.find(p.employeeId,p.date))});
    assert.ok(ok,'el horario corto se borra al cambiar el código');
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('planificación rol: armar solo un mes avisa cuándo se acaban los domingos y guarda solo ese mes',async()=>{
    const q=await abrir();
    await ir(q,'rolPlanning');
    await q.evaluate(()=>{
      const S=window.RolPlanningUI.state;
      Object.assign(S,{anio:2027,desdeMes:10,cantidad:7,puestos:['e0','e1','e2','e3','e4','e5','e6'],horas:{},pacto:false,sabados:0,cortos:true,unMes:false,
        minimos:{habil:{M:2,T:2,N:1},festivo:{M:2,T:2,N:1}}});
      window.RolPlanningUI.render();
    });
    await q.check('[data-cfg="unmes"]');await q.waitForTimeout(200);
    assert.ok(/Armar solo el mes de octubre/.test(await q.locator('.rolp-cfg').first().innerText()));
    await q.click('[data-act="generar"]');
    await q.waitForFunction(()=>window.RolPlanningUI.state.resultado&&!window.RolPlanningUI.state.busy,null,{timeout:120000});
    const r=await q.evaluate(()=>{const S=window.RolPlanningUI.state;return {legal:S.resultado.legal,hasta:S.entrada.hasta,max:Object.keys(S.resultado.rol).map(k=>k.split('|')[1]).sort().pop()}});
    assert.ok(r.legal);assert.strictEqual(r.hasta,'2027-10-31');assert.ok(r.max<='2027-10-31',r.max);
    assert.ok(/así se gastan con este ritmo/.test(await q.locator('#rolPlanning').innerText()),'aviso de domingos');
    assert.strictEqual(await q.locator('[data-cfg="solomes"]').count(),0,'ya es un mes: no hace falta «Guardar solo»');
    await q.click('[data-act="guardar"]');await q.waitForTimeout(500);
    assert.ok(q.dialogos.some(d=>/Planificación de octubre 2027/.test(d)),q.dialogos.join(' | '));
    const fuera=await q.evaluate(()=>window.ShiftControlState.get().plans.filter(p=>p.date>='2027-01-05'&&p.date.slice(0,7)!=='2027-10'&&!(p.code==='A'&&p.date==='2027-11-01')).length);
    assert.strictEqual(fuera,0,'solo octubre');
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('operación del día: «+ Refuerzo» agrega a alguien sin turno en el rol, se confirma y queda para pagar',async()=>{
    const q=await abrir();
    await q.setViewportSize({width:1400,height:1000});
    const id=await q.evaluate(()=>{const S=window.ShiftControlState.get();const d='2026-12-20';
      const libre=S.employees.find(e=>e.active!==false&&!S.plans.some(p=>p.employeeId===e.id&&p.date===d&&!['D','P','L','V','X'].includes(p.code)));
      return libre.id});
    await ir(q,'today');
    await q.evaluate(()=>{todayUI.date.value='2026-12-20';renderToday()});
    const nombre=await q.evaluate(i=>window.ShiftControlState.get().employees.find(e=>e.id===i).name,id);
    assert.ok(!(await q.locator('#todayDesktopShiftView').innerText()).includes(nombre),'antes no está');
    await q.click('#todayDesktopShiftView [data-act="refuerzo"]');await q.waitForTimeout(300);
    assert.strictEqual(await q.inputValue('#additionalDate'),'2026-12-20');
    assert.strictEqual(await q.inputValue('#additionalReason'),'Refuerzo');
    await q.selectOption('#additionalEmployee',id);await q.selectOption('#additionalShift','B');
    await q.click('#additionalModal button.btn.primary');await q.waitForTimeout(500);
    await ir(q,'today');await q.evaluate(()=>{todayUI.date.value='2026-12-20';renderToday()});
    const fila=q.locator('.today-desktop-person',{hasText:nombre});
    assert.strictEqual(await fila.count(),1,'sale en la operación');
    assert.ok(/Refuerzo/.test(await fila.innerText()));
    await fila.locator('.today-desktop-action.present').click();await q.waitForTimeout(300);
    const r=await q.evaluate(i=>{const S=window.ShiftControlState.get();return {ex:(S.executions.find(x=>x.employeeId===i&&x.date==='2026-12-20')||{}).status,
      ad:S.additional.filter(a=>a.employeeId===i&&a.date==='2026-12-20').map(a=>a.reason+'|'+a.shift+'|'+a.paid),plan:!!S.plans.find(p=>p.employeeId===i&&p.date==='2026-12-20'&&p.code==='B')}},id);
    assert.deepStrictEqual(r,{ex:'Presente',ad:['Refuerzo|B|Pendiente'],plan:false},'confirmada, para pagar y sin tocar el rol');
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('trabajadores: se puede agregar sin RUT aunque otra tampoco tenga, y no se repite el nombre',async()=>{
    const q=await abrir();
    await q.evaluate(()=>{window.ShiftControlState.get().employees[11].rut=''});
    await ir(q,'employees');
    const agregar=async nombre=>{await q.click('.employees-desktop-head .btn.primary');await q.waitForTimeout(200);await q.fill('#employeeName',nombre);await q.click('#employeeModal button.btn.primary');await q.waitForTimeout(400)};
    await agregar('Rocío Demo Sinrut');
    const r=await q.evaluate(()=>{const e=window.ShiftControlState.get().employees.find(x=>x.name==='Rocío Demo Sinrut');return e&&{rut:e.rut,active:e.active}});
    assert.deepStrictEqual(r,{rut:'',active:true},'quedó guardada');
    assert.ok((await q.locator('#employeeTable').innerText()).includes('Rocío Demo Sinrut'),'sale en la lista');
    await agregar('rocío demo  sinrut');
    assert.ok(q.dialogos.some(d=>/No se agregó: ya existe/.test(d)),q.dialogos.join(' | '));
    assert.strictEqual(await q.evaluate(()=>window.ShiftControlState.get().employees.filter(x=>/sinrut/i.test(x.name)).length),1);
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('planificación: importar rol desde Excel (malla de demostración)',async()=>{
    const q=await abrir();
    await ir(q,'planning');
    assert.strictEqual(await q.locator('[data-act="importar-rol"]').count(),1,'opción en Herramientas');
    const dias=[...Array(31)].map((_,i)=>String(i+1));
    const L=n=>Array(n).fill('L');
    const sheets=[{nombre:'Publicar',rows:[['TURNOS ISLA: ENERO 2027'],['Nombre'],['',...dias],
      ['Camila Rojas','S','M','T*','N','N','S',...L(25)],['J. Soto','M','M','C',...L(28)],['Nadie Inventada','M',...L(30)],['N','Noche']]}];
    await q.evaluate(s=>window.PlanningImport.cargar(s,'malla.xlsx'),sheets);
    await q.waitForSelector('#planImportModal.open');
    const sel=await q.$$eval('[data-pimp-fila]',xs=>xs.map(x=>x.value));
    assert.deepStrictEqual(sel,['e0','e2',''],'empareja por nombre');
    const txt=await q.locator('#planImportBody').innerText();
    assert.ok(/1 fila\(s\) no se importan/.test(txt),txt);
    // misma trabajadora en dos filas: no deja importar
    await q.selectOption('[data-pimp-fila="2"]','e0');
    assert.ok(await q.locator('[data-pimp="importar"]').isDisabled());
    await q.selectOption('[data-pimp-fila="2"]','');
    await q.click('[data-pimp="importar"]');await q.waitForTimeout(400);
    assert.ok(q.dialogos.some(d=>/Importar el rol de enero 2027 para 2/.test(d)),q.dialogos.join(' | '));
    const r=await q.evaluate(()=>{const P=window.ShiftControlState.get().plans;const g=(e,d)=>P.find(p=>p.employeeId===e&&p.date===d)||{};
      return [g('e0','2027-01-01').code,g('e0','2027-01-03').code,g('e0','2027-01-03').horario,g('e0','2027-01-05').code,g('e0','2027-01-06').code,g('e2','2027-01-03').code,
        document.getElementById('planMonth').value,document.getElementById('planYear').value,document.getElementById('planImportModal').classList.contains('open')]});
    assert.deepStrictEqual(r,['A','C','16:00–23:00','A','A','D','01','2027',false]);
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
  });

  await prueba('ausencias: «Editar» corrige las fechas sin duplicar y rehace los registros automáticos',async()=>{
    const q=await abrir();
    await ir(q,'absences');
    const id=await q.evaluate(()=>{
      const r=window.commitAbsenceRecord({employeeId:'e1',type:'Licencia',start:'2026-12-14',end:'2026-12-31',note:'demo'},{confirmWithoutShifts:false});
      window.save();window.renderAll();return r.record.id;
    });
    const antes=await q.evaluate(id=>window.ShiftControlState.get().executions.filter(x=>x.absenceId===id).map(x=>x.date),id);
    assert.ok(antes.some(d=>d>'2026-12-20'),'sin registros después del 20');
    await q.locator(`[onclick="openAbsenceModal('${id}')"]:visible`).first().click();
    assert.strictEqual(await q.inputValue('#absenceFrom'),'2026-12-14');
    assert.strictEqual(await q.inputValue('#absenceEmployee'),'e1');
    assert.ok(/Editar ausencia/.test(await q.locator('#absenceModal .modal-head h3').innerText()));
    await q.fill('#absenceTo','2026-12-20');
    await q.locator('#absenceForm button[type="submit"], #absenceForm .btn.primary').first().click();
    await q.waitForTimeout(300);
    const st=await q.evaluate(id=>{const s=window.ShiftControlState.get();return {n:s.absences.filter(a=>a.employeeId==='e1'&&a.type==='Licencia').length,ab:s.absences.find(a=>a.id===id),ex:s.executions.filter(x=>x.absenceId===id).map(x=>x.date)}},id);
    assert.strictEqual(st.n,1);
    assert.strictEqual(st.ab.end,'2026-12-20');
    assert.ok(st.ex.length&&st.ex.every(d=>d<='2026-12-20'),JSON.stringify(st.ex));
    // «Nueva ausencia» vuelve a abrir el formulario vacío
    await q.click('button[onclick="openAbsenceModal()"]');
    assert.strictEqual(await q.inputValue('#absenceId'),'');
    assert.ok(/Registrar ausencia/.test(await q.locator('#absenceModal .modal-head h3').innerText()));
    assert.deepStrictEqual(q.errores,[]);
    await q.context().close();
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
