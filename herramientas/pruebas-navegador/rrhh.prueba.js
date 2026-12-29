// Gestión de personas, Para el contador y Reuniones (administración) y «Para firmar» en el portal.
// Reloj del navegador: 2026-12-20 10:00. Datos de demostración.
'use strict';
const assert=require('assert');
const path=require('path');

const ir=(p,v)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(700));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const marca=p=>p.evaluate(()=>{const h=document.querySelector('.brand h1');if(h)h.textContent='Estación Demo';document.querySelectorAll('.brand img,#workerPortal img').forEach(i=>i.style.visibility='hidden')});
const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:path.join(process.env.CAPTURAS,nombre)};
  if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot(o)};
const tab=async(p,k)=>{await p.click(`[data-hr-tab="${k}"]`);await p.waitForTimeout(250)};
const semillaBase=()=>{
  const s=require('./semilla.js')();
  const starts=['2019-05-02','2014-04-04','2026-11-17','2022-03-08','2022-10-10','2024-02-01','2023-09-20','2023-03-03','2021-01-15','2023-08-15','2020-06-11','2022-01-05'];
  s.employees.forEach((e,i)=>{e.start=starts[i]});
  return s;
};
// ExcelJS de mentira: anota las hojas y los valores escritos (la librería real viene de internet).
const EXCEL_FALSO=`window.__XL=[];window.__XLV=[];window.ExcelJS={Workbook:function(){
  const any=()=>new Proxy(function(){},{get:(t,k)=>k==='then'?undefined:(k in t?t[k]:(t[k]=any())),set:(t,k,v)=>{if(k==='value')window.__XLV.push(v);t[k]=v;return true},apply:()=>any()});
  this.addWorksheet=n=>{window.__XL.push(n);return any()};this.addImage=()=>0;this.xlsx={writeBuffer:async()=>new ArrayBuffer(8)};}};`;

module.exports=async function({abrir,prueba}){

  await prueba('personas: contrato desde la plantilla, se guarda en la ficha y va a firmar al portal',async()=>{
    const s=semillaBase();
    s.employees[3].address='Calle Demo 123';s.employees[3].afp='Modelo';s.employees[3].healthSystem='Fonasa';
    const p=await abrir({estado:s,antes:`window.__SAVES=[];window.__RPC={portal_item_save:a=>{window.__SAVES.push(a);return 'pi-'+window.__SAVES.length}};`});
    await ir(p,'personas');
    let txt=await p.locator('#personasRoot').innerText();
    assert.ok(/Gestión de personas/.test(txt)&&/Todavía no hay documentos guardados/.test(txt),txt.slice(0,600));
    await p.click('[data-hr-tpl="contrato"]');
    await p.waitForSelector('#dcEmp',{timeout:5000});
    assert.ok(/Elige a la persona de la lista/.test(await p.locator('#documents').innerText()));
    await p.selectOption('#dcEmp','e3');await p.waitForTimeout(300);
    // Toma de la ficha también el domicilio, la AFP y la salud.
    const vals=await p.evaluate(()=>window.DocumentsUI.state.values);
    assert.strictEqual(vals.address,'Calle Demo 123');assert.strictEqual(vals.afp,'Modelo');assert.strictEqual(vals.health,'Fonasa');
    await p.waitForSelector('[data-dc="hrsend"]');
    await marca(p);await foto(p,'rrhh-documento-enviar.png','.dc-hr');
    await p.click('[data-dc="hrsend"]');
    await p.waitForTimeout(600);
    const saves=await p.evaluate(()=>window.__SAVES);
    assert.strictEqual(saves.length,1);
    const it=saves[0].p_item;
    assert.strictEqual(it.kind,'contract');assert.strictEqual(it.employee_id,'e3');assert.strictEqual(it.ack_required,true);
    assert.ok(/CONTRATO/i.test(it.data.text)&&it.data.text.includes('Fernanda Díaz'),it.data.text.slice(0,200));
    assert.match(it.data.sha256,/^[0-9a-f]{64}$/);
    let st=await estado(p);
    assert.strictEqual(st.hrDocs.length,1);assert.strictEqual(st.hrDocs[0].portalId,'pi-1');assert.ok(st.hrDocs[0].sentAt);
    // Vuelve la firma desde el portal.
    await p.evaluate(()=>{window.__TABLES={portal_items:[{id:'pi-1',ref:window.ShiftControlState.get().hrDocs[0].id,active:true,created_at:'2026-12-20T13:00:00Z',portal_acks:[{employee_id:'e3',employee_name:'Fernanda Díaz',acked_at:'2026-12-20T13:25:00Z'}]}]}});
    await ir(p,'personas');
    await p.evaluate(()=>window.HRUI.syncSignatures(true));await p.waitForTimeout(500);
    txt=await p.locator('#personasRoot').innerText();
    assert.ok(/Fernanda Díaz/.test(txt)&&/Firmó 20-12-2026/.test(txt),txt.slice(0,900));
    st=await estado(p);assert.ok(st.hrDocs[0].signedAt);
    await marca(p);await foto(p,'rrhh-documentos.png','#personasRoot');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('personas: anexo del pacto de jornada con el calendario de la Planificación',async()=>{
    const p=await abrir({estado:semillaBase()});
    await ir(p,'personas');
    await p.click('[data-hr-tpl="pacto-22bis"]');
    await p.waitForSelector('#dcEmp',{timeout:5000});
    await p.selectOption('#dcEmp','e3');await p.waitForTimeout(300);
    const v=await p.evaluate(()=>window.DocumentsUI.state.values);
    assert.strictEqual(v.effective,'2026-12-28','el ciclo parte cuando parte el ciclo del planificador');
    const lines=v.calendar.split('\n');
    assert.strictEqual(lines.length,4);
    assert.ok(/^28-12-2026: [MTNL]( [MTNL]){6}$/.test(lines[0]),lines[0]);
    // la noche va el día en que empieza: N el día anterior a cada A de la Planificación
    const plan=await p.evaluate(()=>Object.fromEntries(window.state.plans.filter(x=>x.employeeId==='e3').map(x=>[x.date,x.code])));
    const days=lines[0].slice(12).split(' ');
    ['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03'].forEach((d,k)=>{
      const next=new Date(d+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+1);
      const esperado=plan[d]==='B'?'M':plan[d]==='C'?'T':plan[next.toISOString().slice(0,10)]==='A'?'N':'L';
      assert.strictEqual(days[k],esperado,`${d}: ${days[k]} y no ${esperado}`);
    });
    let txt=await p.locator('#documents').innerText();
    assert.ok(/desde Planificación/.test(txt));
    assert.ok(/Pacto de jornada promedio/i.test(txt)&&/45 horas ordinarias/.test(txt)&&/28 de diciembre de 2026/.test(txt),txt.slice(0,800));
    // cambiar el inicio rehace el calendario
    await p.fill('[data-dcf="effective"]','2027-01-25');await p.dispatchEvent('[data-dcf="effective"]','input');await p.waitForTimeout(200);
    assert.strictEqual(await p.inputValue('[data-dcf="calendar"]'),'','sin turnos planificados en esas fechas no deja el calendario anterior');
    await p.fill('[data-dcf="effective"]','2026-12-28');await p.dispatchEvent('[data-dcf="effective"]','input');await p.waitForTimeout(200);
    await p.waitForSelector('[data-dc="hrsend"]');
    await marca(p);await foto(p,'rrhh-pacto.png','#documents');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('personas: sin la migración nueva el documento queda en la ficha y lo avisa',async()=>{
    const p=await abrir({estado:semillaBase(),antes:`window.__RPC={portal_item_save:()=>{throw new Error('Tipo de aviso no válido')}};`});
    await ir(p,'documents');
    await p.evaluate(()=>window.DocumentsUI.openTemplate('amonestacion'));await p.waitForTimeout(300);
    await p.selectOption('#dcEmp','e5');await p.waitForTimeout(200);
    assert.ok(/acusar recibo/.test(await p.locator('[data-dc="hrsend"]').innerText()));
    await p.click('[data-dc="hrsend"]');await p.waitForTimeout(600);
    const st=await estado(p);
    assert.strictEqual(st.hrDocs.length,1);assert.strictEqual(st.hrDocs[0].kind,'warning');assert.ok(!st.hrDocs[0].sentAt);
    await ir(p,'personas');
    const txt=await p.locator('#personasRoot').innerText();
    assert.ok(/Solo en la ficha/.test(txt)&&/falta aplicar la migración 20270130120000/.test(txt),txt.slice(0,900));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('personas: finiquito estimado, licencias, rotación con salida y costo de ausencias',async()=>{
    const s=semillaBase();
    s.advanceRules={salaries:{e3:650000}};
    s.absences.push({id:'l1',employeeId:'e6',type:'Licencia',start:'2026-03-02',end:'2026-03-03'},{id:'l2',employeeId:'e6',type:'Licencia',start:'2026-05-04',end:'2026-05-05'},
      {id:'l3',employeeId:'e6',type:'Licencia',start:'2026-09-07',end:'2026-09-08'},{id:'l4',employeeId:'e1',type:'Licencia',start:'2026-12-01',end:'2026-12-14'});
    s.additional.push({id:'ad9',employeeId:'e2',date:'2026-12-05',shift:'B',amount:35000,replacedEmployeeId:'e1',reason:'Reemplazo'});
    s.employees.push({id:'e12',name:'Rocío Navarro',area:'Isla',active:false,start:'2026-06-01'});
    const p=await abrir({estado:s});
    await ir(p,'personas');
    await tab(p,'finiquito');
    await p.selectOption('[data-hr-fin="employeeId"]','e3');await p.waitForTimeout(300);
    assert.strictEqual(await p.inputValue('[data-hr-fin="salary"]'),'650000');
    await p.fill('[data-hr-fin="uf"]','39500');await p.press('[data-hr-fin="uf"]','Tab');await p.waitForTimeout(300);
    let txt=await p.locator('.hr-fin').innerText();
    // 08-03-2022 → 20-12-2026: 4 años y 9 meses = 5 años pagados.
    assert.ok(/4 años y 9 meses/.test(txt)&&/Indemnización por años de servicio/i.test(txt)&&/Aviso previo/i.test(txt)&&/\$3\.250\.000/.test(txt),txt);
    let st=await estado(p);
    assert.strictEqual(st.settings.ufValue,39500);
    await marca(p);await foto(p,'rrhh-finiquito.png','#personasRoot .hr-two');
    await tab(p,'licencias');
    txt=await p.locator('#personasRoot').innerText();
    assert.ok(/Constanza Vega/.test(txt)&&/3 licencias de 3 días o menos/.test(txt)&&/Valentina Muñoz/.test(txt),txt.slice(0,1200));
    await tab(p,'rotacion');
    txt=await p.locator('#personasRoot').innerText();
    assert.ok(/Inactivas sin fecha de salida/.test(txt)&&/Rocío Navarro/.test(txt),txt.slice(0,1500));
    await p.click('[data-hr-exit="e12"]');await p.waitForSelector('[data-hr-save-exit]');
    await p.fill('[data-hf="date"]','2026-08-10');
    await p.selectOption('[data-hf="reason"]','renuncia');
    await p.click('[data-hr-save-exit]');await p.waitForTimeout(400);
    st=await estado(p);
    const e=st.employees.find(x=>x.id==='e12');
    assert.strictEqual(e.endDate,'2026-08-10');assert.strictEqual(e.exitReason,'renuncia');
    txt=await p.locator('#personasRoot').innerText();
    assert.ok(/Se fueron antes de 3 meses/.test(txt)&&/Javiera Soto/.test(txt),txt.slice(0,1500));
    await marca(p);await foto(p,'rrhh-rotacion.png','#personasRoot');
    await tab(p,'ausencias');
    txt=await p.locator('#personasRoot').innerText();
    assert.ok(/Costo de cubrir ausencias/i.test(txt)&&/\$35\.000/.test(txt),txt.slice(0,1200));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('personas: postulante referida, contratar, evaluación de 6 meses y capacitación grupal',async()=>{
    const s=semillaBase();
    s.evaluations=['2026-07','2026-08','2026-09','2026-10','2026-11'].map((m,i)=>({id:'ev'+i,employeeId:'e0',period:m,status:'approved',goal:'Ordenar la isla antes del cambio de turno',
      scores:{a:'green',b:i>2?'green':'yellow',c:'green'}}));
    s.trainingCourses=[{id:'c-ext',name:'Uso del extintor',months:12}];
    const p=await abrir({estado:s});
    p.respuesta='';
    await ir(p,'personas');
    await tab(p,'postulantes');
    await p.click('[data-hr-app-new]');await p.waitForSelector('[data-hr-save-app]');
    await p.fill('[data-hf="name"]','Sofía Ramírez');
    await p.selectOption('[data-hf="source"]','referida');await p.waitForSelector('select[data-hf="referredBy"]');
    await p.selectOption('select[data-hf="referredBy"]','e1');
    await p.selectOption('[data-hf="stage"]','entrevista');
    await p.click('[data-hr-save-app]');await p.waitForTimeout(400);
    let txt=await p.locator('#personasRoot').innerText();
    assert.ok(/Sofía Ramírez/.test(txt)&&/referida por Valentina Muñoz/.test(txt),txt.slice(0,1200));
    await marca(p);await foto(p,'rrhh-postulantes.png','#personasRoot');
    const id=(await estado(p)).hrApplicants[0].id;
    await p.click(`[data-hr-hire="${id}"]`);await p.waitForTimeout(500);
    let st=await estado(p);
    const nueva=st.employees.find(e=>e.name==='Sofía Ramírez');
    assert.ok(nueva&&nueva.referredBy==='e1'&&nueva.start==='2026-12-20');
    assert.strictEqual(st.hrApplicants[0].stage,'contratada');
    assert.ok(p.dialogos.some(d=>/Contratar a Sofía Ramírez/.test(d))&&p.dialogos.some(d=>/Empezar su inducción/.test(d)));
    // Aceptó empezar la inducción: abre la de Capacitaciones. Se cierra sin guardar.
    assert.ok(await p.evaluate(()=>document.getElementById('capacitaciones').classList.contains('active')));
    await p.waitForSelector('.op-ov');await p.keyboard.press('Escape');await p.waitForTimeout(200);
    await ir(p,'personas');
    await tab(p,'postulantes');
    assert.ok(/recomendada por Valentina Muñoz/.test(await p.locator('#personasRoot').innerText()));
    // Evaluación de 6 meses.
    await tab(p,'evaluacion');
    await p.click('[data-hr-rev="e0"]');await p.waitForSelector('[data-hr-save-rev]');
    assert.strictEqual(await p.inputValue('[data-hr-g="text"][data-i="0"]'),'Ordenar la isla antes del cambio de turno');
    await p.selectOption('[data-hr-g="result"][data-i="0"]','logrado');
    await p.fill('[data-hf="next"]','Cuadrar la caja sin diferencias');
    await marca(p);await foto(p,'rrhh-evaluacion.png','.op-ov .op-modal, .op-ov > div');
    await p.click('[data-hr-save-rev]');await p.waitForTimeout(300);
    st=await estado(p);
    assert.strictEqual(st.hrReviews.length,1);assert.strictEqual(st.hrReviews[0].semester,'2026-S2');assert.strictEqual(st.hrReviews[0].goals[0].result,'logrado');assert.strictEqual(st.hrReviews[0].months,5);
    // Capacitación: la recién contratada aparece sin inducción; capacitación grupal con certificados.
    await tab(p,'capacitacion');
    txt=await p.locator('#personasRoot').innerText();
    assert.ok(/Nuevas sin inducción/.test(txt)&&/Sofía Ramírez/.test(txt)&&/Javiera Soto/.test(txt),txt.slice(0,1200));
    await p.click('[data-hr-ses-new]');await p.waitForSelector('[data-hr-save-ses]');
    await p.click('[data-hr-save-ses]');
    assert.ok(/quiénes asistieron/.test(await p.locator('.op-ov').innerText()));
    await p.click('[data-hr-att="e0"]');await p.click('[data-hr-att="e1"]');
    await p.fill('[data-hf="hours"]','2');
    await p.click('[data-hr-save-ses]');await p.waitForTimeout(300);
    st=await estado(p);
    assert.strictEqual(st.trainingSessions.length,1);
    assert.strictEqual(st.trainingRecords.filter(r=>r.sessionId===st.trainingSessions[0].id).length,2);
    await p.evaluate(()=>{window.__PRINTED=0;window.print=()=>{window.__PRINTED++}});
    await p.click(`[data-hr-ses-cert="${st.trainingSessions[0].id}"]`);
    const cert=await p.locator('#monthlyPrintSheet').innerText();
    assert.ok(/Certificado/i.test(cert)&&/Camila Rojas/.test(cert)&&/Uso del extintor/.test(cert)&&/2 horas/.test(cert),cert.slice(0,500));
    assert.strictEqual(await p.evaluate(()=>window.__PRINTED),1);
    assert.strictEqual(await p.locator('#monthlyPrintSheet .opp-page').count(),2);
    // «Empezar inducción» abre la de Capacitaciones con la persona elegida.
    await ir(p,'personas');await tab(p,'capacitacion');
    await p.click(`[data-hr-ind="${nueva.id}"]`);await p.waitForTimeout(500);
    assert.ok(await p.evaluate(()=>document.getElementById('capacitaciones').classList.contains('active')));
    assert.ok(await p.locator('.op-ov').count()>0,'abre la inducción');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('contador: F29 estimado, factura corregida y Excel con sus tres hojas',async()=>{
    const s=semillaBase();
    s.invoices=[
      {id:'f1',proveedor:'Distribuidora Uno',rutProveedor:'76000000-1',numeroFactura:'100',categoria:'Mercadería tienda',fechaEmision:'2026-11-03',montoTotal:1190000,aprobacion:'aprobada',estado:'Pagada'},
      {id:'f2',proveedor:'Combustibles Demo',numeroFactura:'9',categoria:'Combustible',fechaEmision:'2026-11-12',montoTotal:9520000,aprobacion:'aprobada',estado:'Pagada'}];
    const sales=[['2026-11-02',2380000],['2026-11-15',3570000],['2025-11-10',4000000]].map(([d,a])=>({sold_on:d,amount:a}));
    const fuel=Array.from({length:30},(_,i)=>({sold_on:`2026-11-${String(i+1).padStart(2,'0')}`,retail_l:12000,flota_l:500,kerosene_l:0}));
    const p=await abrir({estado:s,antes:`${EXCEL_FALSO}window.__TABLES={sales_history:${JSON.stringify(sales)},fuel_sales:${JSON.stringify(fuel)}};`});
    await ir(p,'contador');await p.waitForSelector('.ac-f29',{timeout:5000});
    let txt=await p.locator('#contadorRoot').innerText();
    // Boletas: 5.950.000 con IVA → IVA 950.000. Compras: solo la de mercadería da crédito (190.000).
    assert.ok(/Resumen F29 de Noviembre 2026/i.test(txt)&&/\$950\.000/.test(txt)&&/\$190\.000/.test(txt)&&/sin derecho a crédito/.test(txt)&&/Falta la tasa de PPM/.test(txt),txt.slice(0,2500));
    await p.fill('[data-ac-ppm]','0,25');await p.press('[data-ac-ppm]','Tab');await p.waitForTimeout(300);
    let st=await estado(p);assert.strictEqual(st.settings.ppmRate,0.25);
    txt=await p.locator('#contadorRoot').innerText();
    assert.ok(!/Falta la tasa de PPM/.test(txt));
    // Corregir la factura con su desglose real.
    await p.click('[data-ac-inv="f1"]');await p.waitForSelector('[data-ac-inv-save]');
    await p.fill('[data-acf="net"]','990000');await p.fill('[data-acf="iva"]','188100');await p.fill('[data-acf="exempt"]','11900');
    await p.click('[data-ac-inv-save]');await p.waitForTimeout(300);
    st=await estado(p);
    assert.deepStrictEqual([st.invoices[0].neto,st.invoices[0].iva,st.invoices[0].exento,st.invoices[0].credit],[990000,188100,11900,true]);
    assert.ok(/\$188\.100/.test(await p.locator('#contadorRoot').innerText()));
    await marca(p);await foto(p,'contador-f29.png','#contadorRoot');
    await p.click('[data-ac-xlsx]');await p.waitForTimeout(800);
    assert.deepStrictEqual(await p.evaluate(()=>window.__XL),['Resumen F29','Libro de ventas','Libro de compras']);
    const vals=await p.evaluate(()=>window.__XLV);
    assert.ok(vals.includes('538')&&vals.includes('Distribuidora Uno')&&vals.includes(188100),'valores del Excel');
    assert.ok(/Excel descargado: contador_2026_11\.xlsx/.test(await p.locator('#contadorRoot').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('contador: año contra año, informe para la distribuidora e informe anual',async()=>{
    const s=semillaBase();
    s.fuelClaims=[{id:'r1',folio:'R-2026-004',guide:'5512',createdAt:'2026-11-08T15:00:00Z',diff:-180,sentAt:'2026-11-08T16:00:00Z'}];
    s.inspections=[{id:'i1',entity:'Auditoría del distribuidor',date:'2026-11-20',result:'obs',score:92,observations:[{id:'o1',text:'Señalética',done:true}]}];
    const sales=[['2026-11-02',2380000],['2025-11-10',2000000]].map(([d,a])=>({sold_on:d,amount:a}));
    const fuel=[...Array.from({length:30},(_,i)=>({sold_on:`2026-11-${String(i+1).padStart(2,'0')}`,retail_l:12000,flota_l:500,kerosene_l:0})),{sold_on:'2025-11-05',retail_l:300000,flota_l:0,kerosene_l:0}];
    const p=await abrir({estado:s,antes:`window.__TABLES={sales_history:${JSON.stringify(sales)},fuel_sales:${JSON.stringify(fuel)}};`});
    await ir(p,'contador');
    await p.click('[data-ac-tab="yoy"]');await p.waitForSelector('.ac-yoy',{timeout:5000});
    let txt=await p.locator('#contadorRoot').innerText();
    assert.ok(/Noviembre 2025/i.test(txt)&&/\+\$380\.000/.test(txt)&&/\+19 %/.test(txt)&&/375\.000 L/.test(txt),txt.slice(0,1500));
    await marca(p);await foto(p,'contador-anio.png','#contadorRoot');
    await p.click('[data-ac-tab="dist"]');await p.waitForSelector('[data-ac-dist-print]',{timeout:5000});
    txt=await p.locator('#contadorRoot').innerText();
    assert.ok(/375\.000 L/.test(txt)&&/12\.500 L/.test(txt)&&/30 días cargados/.test(txt),txt.slice(0,1200));
    await p.fill('[data-ac-dist]','Distribuidora Demo');await p.press('[data-ac-dist]','Tab');
    await p.evaluate(()=>{window.print=()=>{}});
    await p.click('[data-ac-dist-print]');
    const hoja=await p.locator('#monthlyPrintSheet').innerText();
    assert.ok(/Para Distribuidora Demo/.test(hoja)&&/R-2026-004/.test(hoja)&&/180 L/.test(hoja)&&/nota 92/.test(hoja)&&/1 de 1 observaciones corregidas/.test(hoja),hoja.slice(0,1500));
    await p.click('[data-ac-tab="anual"]');await p.waitForSelector('[data-ac-anual-print]',{timeout:5000});
    txt=await p.locator('#contadorRoot').innerText();
    assert.ok(/Mes a mes/.test(txt)&&/Total 2026/.test(txt)&&/Personas/.test(txt),txt.slice(0,1500));
    await marca(p);await foto(p,'contador-anual.png','#contadorRoot');
    await p.click('[data-ac-anual-print]');
    assert.ok(/Informe anual 2026/.test(await p.locator('#monthlyPrintSheet').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('reuniones: tareas con responsable, vencidas en la Bandeja y marcar lista',async()=>{
    const s=semillaBase();
    s.meetings=[{id:'m0',date:'2026-12-10',title:'Reunión de jefas',attendees:['e0','e8'],notes:'Revisar el stock antes de Navidad.',
      tasks:[{id:'t0',text:'Pedir más carbón',ownerId:'e8',due:'2026-12-15',doneAt:null},{id:'t1',text:'Enviar la planilla al contador',owner:'Contador',due:'2026-12-28',doneAt:null}]}];
    const p=await abrir({estado:s});
    await ir(p,'admin-inbox');
    assert.ok(/Una tarea de reunión vencida/.test(await p.locator('#admin-inbox').first().innerText()));
    await ir(p,'reuniones');
    let txt=await p.locator('#reunionesRoot').innerText();
    assert.ok(/Pedir más carbón/.test(txt)&&/Paula Contreras · venció/.test(txt)&&/Contador · para el/.test(txt),txt.slice(0,1200));
    await p.click('[data-mt-new]');await p.waitForSelector('[data-mt-save]');
    await p.fill('[data-mf="title"]','Reunión con el contador');
    await p.click('[data-mt-att="e0"]');
    await p.fill('[data-mt-t="text"][data-i="0"]','Juntar las facturas de diciembre');
    await p.selectOption('[data-mt-t="ownerId"][data-i="0"]','e0');
    await p.fill('[data-mt-t="due"][data-i="0"]','2027-01-05');
    await p.click('[data-mt-save]');await p.waitForTimeout(300);
    await p.click('[data-mt-done="m0|t0"]');await p.waitForTimeout(300);
    const st=await estado(p);
    assert.strictEqual(st.meetings.length,2);
    assert.strictEqual(st.meetings[1].tasks[0].ownerId,'e0');assert.deepStrictEqual(st.meetings[1].attendees,['e0']);
    assert.strictEqual(st.meetings[0].tasks[0].doneAt,'2026-12-20');
    txt=await p.locator('#reunionesRoot').innerText();
    assert.ok(/Juntar las facturas de diciembre/.test(txt)&&!/Pedir más carbón/.test(txt),txt.slice(0,1200));
    await marca(p);await foto(p,'reuniones.png','#reunionesRoot');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal: «Para firmar» muestra el documento completo, pide leerlo y firma',async()=>{
    const text='ANEXO DE CONTRATO DE TRABAJO\n\nEn Ciudad Demo, a 20 de diciembre de 2026, entre Estación Demo y doña Camila Rojas se acuerda:\n\nPRIMERO: A contar del 1 de enero de 2027 el contrato pasa a ser indefinido.\n\nSEGUNDO: En lo demás rige el contrato vigente.';
    const items=[{id:'x1',kind:'annex',title:'Anexo de contrato · Renovación',body:'Pasa a indefinido',ack_required:true,active:true,created_at:'2026-12-20T12:00:00Z',author:'Admin Demo',acked_at:null,data:{text,date:'2026-12-20'}},
      {id:'x2',kind:'contract',title:'Contrato de trabajo',ack_required:true,active:true,created_at:'2025-01-02T12:00:00Z',acked_at:'2025-01-03T14:10:00Z',data:{text:'CONTRATO DE TRABAJO\n\nTexto del contrato.'}}];
    const p=await abrir({stub:'portal',movil:true,esquema:'light',antes:`window.__ACKS=[];window.__WP_RPC={
      worker_portal_items:()=>({area:'ISLA',production_today:[],items:${JSON.stringify(items)}}),
      worker_portal_ack:a=>{window.__ACKS.push(a.p_item_id);return {item_id:a.p_item_id,acked_at:'2026-12-20T13:05:00Z'}}};`});
    await p.waitForSelector('.wp-rr',{timeout:6000});
    let txt=await p.locator('.wp-rr').first().innerText();
    assert.ok(/Para firmar/i.test(txt)&&/Anexo de contrato · Renovación/.test(txt)&&/Leer y firmar/i.test(txt),txt);
    await p.click('[data-wp-rr-open="x1"]');await p.waitForSelector('[data-wp-sheet="rrdoc"]');
    const sheet=p.locator('[data-wp-sheet="rrdoc"]');
    txt=await sheet.innerText();
    assert.ok(/PRIMERO: A contar del 1 de enero de 2027/.test(txt)&&/Leí el documento completo/.test(txt),txt);
    assert.ok(await p.locator('[data-wp-rr-sign="x1"]').isDisabled(),'no firma sin marcar que lo leyó');
    await p.check('[data-wp-rr-read]');
    assert.ok(!(await p.locator('[data-wp-rr-sign="x1"]').isDisabled()));
    await marca(p);await foto(p,'rrhh-portal-firmar.png','[data-wp-sheet="rrdoc"]');
    await p.click('[data-wp-rr-sign="x1"]');
    await p.waitForSelector('[data-wp-sheet="rrdoc"]',{state:'detached',timeout:4000});
    assert.deepStrictEqual(await p.evaluate(()=>window.__ACKS),['x1']);
    assert.strictEqual(await p.locator('.wp-rr.wp-offers').count(),0,'ya no queda nada por firmar');
    await p.click('[data-wp-tab=requests]');await p.waitForSelector('.wp-rr-row');
    txt=await p.locator('.wp-rr').first().innerText();
    assert.ok(/Mis documentos/i.test(txt)&&/Firmaste el 20-12-2026/.test(txt)&&/Firmaste el 03-01-2025/.test(txt),txt);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
