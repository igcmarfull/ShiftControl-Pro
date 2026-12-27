// Banco de reemplazos: la trabajadora se anota y toma turnos; la administración publica, ve el seguimiento y el banco.
// Reloj del navegador: 2026-12-20 10:00. Datos de demostración.
'use strict';
const assert=require('assert');
const path=require('path');

const ir=(p,v)=>p.evaluate(v=>{window.showView(v);window.scrollTo(0,0)},v).then(()=>p.waitForTimeout(700));
const estado=p=>p.evaluate(()=>window.ShiftControlState.get());
const marca=p=>p.evaluate(()=>{const h=document.querySelector('.brand h1');if(h)h.textContent='Estación Demo';document.querySelectorAll('.brand img,#workerPortal img').forEach(i=>i.style.visibility='hidden')});
const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:path.join(process.env.CAPTURAS,nombre)};
  if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot(o)};

const OPEN=[
  {id:'b1',date:'2026-12-23',code:'B',status:'abierto',mode:'first',amount:35000,fits:true,takers:0,mine:false,assignedToMe:false,note:'Cubre licencia'},
  {id:'b2',date:'2026-12-26',code:'C',status:'abierto',mode:'choose',amount:35000,takers:1,mine:false,assignedToMe:false}];
const PORTAL=relief=>`window.__RB=[];window.__DEC=[];window.__TAKE=[];window.__WP_OPEN_B=${JSON.stringify(OPEN)};window.__WP_RPC={
  worker_relief_get:()=>(${JSON.stringify(relief)}),
  worker_relief_set:a=>{window.__RB.push(a);return {area:'ISLA',inPool:a.p_active,days:a.p_days,note:a.p_note,coveredMonth:0,covered:0}},
  worker_portal_open_shifts:()=>({shifts:window.__WP_OPEN_B.map(o=>({...o})),pool:true}),
  worker_portal_decline_shift:a=>{window.__DEC.push(a);const o=window.__WP_OPEN_B.find(x=>x.id===a.p_id);o.declined=true;return {...o}},
  worker_portal_take_shift:a=>{window.__TAKE.push(a);const o=window.__WP_OPEN_B.find(x=>x.id===a.p_id);
    if(o.mode==='first')Object.assign(o,{status:'asignado',assignedToMe:true,auto:true,mine:true});else o.mine=a.p_take;return {...o}}
};`;

const portalTests=async function({abrir,prueba}){
  const portal=opts=>abrir({stub:'portal',movil:true,esquema:'light',...opts});

  await prueba('portal: anotarse en el banco de reemplazos con días y turnos',async()=>{
    const p=await portal({antes:PORTAL({area:'ISLA',inPool:false,days:{},coveredMonth:0,covered:0})});
    await p.waitForSelector('.wp-nav',{timeout:6000});await p.waitForTimeout(400);
    assert.strictEqual(await p.locator('.wp-rb-card').count(),0,'en Inicio no aparece si no está en el banco');
    await p.click('[data-wp-tab=requests]');await p.waitForSelector('.wp-rb-card');
    let txt=await p.locator('.wp-rb-card').innerText();
    assert.ok(/¿Quieres turnos extra\?/.test(txt)&&/Anotarme/.test(txt),txt);
    await p.click('[data-wp-rb-open]');await p.waitForSelector('[data-wp-sheet="banco"]');
    await p.click('[data-wp-rb-save]');
    assert.ok(/Marca al menos un día/.test(await p.locator('[data-wp-sheet="banco"]').innerText()));
    await p.click('[data-wp-rb-q="end"]');
    await p.click('[data-wp-rb-cell="1:B"]');await p.click('[data-wp-rb-cell="1:C"]');
    await p.click('[data-wp-rb-cell="7:A"]');   // saca el domingo A
    assert.ok(/7 marcados/.test(await p.locator('[data-wp-sheet="banco"] .wp-is-bh').first().innerText()));
    await p.fill('[data-wp-rb-note]','Con un día de aviso');
    await marca(p);await foto(p,'banco-portal-dias.png','[data-wp-sheet="banco"]');
    await p.click('[data-wp-rb-save]');
    await p.waitForSelector('[data-wp-sheet="banco"]',{state:'detached',timeout:4000});
    const sent=await p.evaluate(()=>window.__RB);
    assert.strictEqual(sent.length,1);
    assert.strictEqual(sent[0].p_active,true);
    assert.deepStrictEqual(sent[0].p_days,{1:['B','C'],6:['B','C','A'],7:['B','C']});
    assert.strictEqual(sent[0].p_note,'Con un día de aviso');
    txt=await p.locator('.wp-rb-card').innerText();
    assert.ok(/Anotada/i.test(txt)&&/Lun B·C · Sáb B·C·A · Dom B·C/.test(txt),txt);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal: turno con monto, «esta vez no puedo» y «la primera que acepta»',async()=>{
    const p=await portal({antes:PORTAL({area:'ISLA',inPool:true,days:{3:['B']},coveredMonth:2,covered:5,adminNote:'Gracias por cubrir'})});
    await p.waitForSelector('.wp-open',{timeout:6000});await p.waitForSelector('.wp-rb-card',{timeout:6000});
    let txt=await p.locator('.wp-rb-card').innerText();
    assert.ok(/Mié B/.test(txt)&&/Este mes cubriste 2 turnos/.test(txt)&&/Gracias por cubrir/.test(txt),txt);
    txt=await p.locator('.wp-open').innerText();
    assert.ok(/\$35\.000/.test(txt)&&/La primera que acepta se lo queda/.test(txt)&&/Calza con tu banco/.test(txt)&&/Tomo el turno/.test(txt)&&/Lo quiero/.test(txt),txt);
    await marca(p);await foto(p,'banco-portal-turnos.png','.wp-open');
    await p.click('[data-wp-decline="b2"]');await p.waitForTimeout(300);
    assert.deepStrictEqual((await p.evaluate(()=>window.__DEC)).map(a=>a.p_id),['b2']);
    assert.ok(/Avisaste que esta vez no puedes/.test(await p.locator('.wp-open').innerText()));
    await p.click('[data-wp-take="b1"]');await p.waitForSelector('[data-wp-sheet]');
    txt=await p.locator('[data-wp-sheet]').innerText();
    assert.ok(/el turno es tuyo al tiro/.test(txt)&&/Se paga \$35\.000 como jornada adicional/.test(txt),txt);
    await p.evaluate(()=>document.querySelectorAll('.wp-toast').forEach(t=>t.remove()));await foto(p,'banco-portal-tomar.png','[data-wp-sheet]');
    await p.click('[data-wp-take-ok="b1"]');await p.waitForTimeout(500);
    assert.deepStrictEqual((await p.evaluate(()=>window.__TAKE)).map(a=>[a.p_id,a.p_take]),[['b1',true]]);
    assert.ok(/Es tuyo: lo tomaste primero/.test(await p.locator('.wp-open').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('portal: sin la migración del banco todo sigue como antes',async()=>{
    const p=await portal({antes:`window.__WP_OPEN=[{id:'os1',date:'2026-12-23',code:'C',status:'abierto',takers:0,mine:false,assignedToMe:false}];
      window.__WP_RPC={worker_relief_get:()=>{const e=new Error('Could not find the function public.worker_relief_get');e.code='PGRST202';throw e},
        worker_portal_decline_shift:()=>{const e=new Error('Could not find the function public.worker_portal_decline_shift');e.code='PGRST202';throw e}};`});
    await p.waitForSelector('.wp-open',{timeout:6000});
    await p.click('[data-wp-tab=requests]');await p.waitForTimeout(400);
    assert.strictEqual(await p.locator('.wp-rb-card').count(),0);
    const txt=await p.locator('.wp-open').first().innerText();
    assert.ok(/Lo quiero/.test(txt)&&!/\$/.test(txt),txt);
    await p.click('[data-wp-decline="os1"]');await p.waitForTimeout(300);
    assert.ok(/todavía no está activa/.test(await p.locator('.wp-toast').first().innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};

// ------------------------------------------------------------ administración
const adminTests=async function({abrir,prueba}){
  await prueba('banco: el asignado solo pasa a la planificación con jornada adicional; seguimiento, banco y publicar',async()=>{
    const semilla=require('./semilla.js')();
    semilla.openShifts=[
      {id:'oa',date:'2026-12-23',code:'B',area:'ISLA',status:'asignado',mode:'first',amount:35000,createdAt:'2026-12-20T09:00:00.000Z',createdBy:'Admin',
        takers:[{id:'e0',employeeId:'e0',name:'x',at:'2026-12-20T09:12:00.000Z'}],assignedTo:'e0',assignedAt:'2026-12-20T09:12:00.000Z',assignedBy:'Portal · la primera que aceptó',autoAssigned:true},
      {id:'ob',date:'2026-12-24',code:'C',area:'ISLA',status:'abierto',mode:'choose',amount:35000,createdAt:'2026-12-20T06:30:00.000Z',createdBy:'Admin',takers:[]}];
    const pool=[{employee_id:'e1',active:true,days:{4:['C'],5:['C']},note:'Con un día de aviso',admin_note:null},
      {employee_id:'e2',active:true,days:{1:['B']},note:null,admin_note:null},{employee_id:'e5',active:false,days:{},note:null,admin_note:'Por ahora no'}];
    const ev=[{shift_id:'oa',employee_id:'e1',kind:'seen',at:'2026-12-20T09:03:00Z'},{shift_id:'oa',employee_id:'e2',kind:'seen',at:'2026-12-20T09:04:00Z'},
      {shift_id:'oa',employee_id:'e2',kind:'declined',at:'2026-12-20T09:05:00Z'},{shift_id:'oa',employee_id:'e0',kind:'seen',at:'2026-12-20T09:11:00Z'},
      {shift_id:'oa',employee_id:'e0',kind:'taken',at:'2026-12-20T09:12:00Z'},{shift_id:'ob',employee_id:'e1',kind:'seen',at:'2026-12-20T07:00:00Z'}];
    const p=await abrir({estado:semilla,antes:`window.__ADM=[];window.__TABLES={relief_pool:${JSON.stringify(pool)},open_shift_events:${JSON.stringify(ev)}};
      window.__RPC={relief_pool_admin_set:a=>{window.__ADM.push(a);return {employee_id:a.p_employee_id,active:a.p_active,admin_note:a.p_admin_note}}};`});
    await marca(p);
    await ir(p,'admin-inbox');
    let txt=await p.locator('#admin-inbox').first().innerText();
    assert.ok(/Turno sin tomar/.test(txt),txt.slice(0,800));
    await p.waitForTimeout(300);
    let s=await estado(p);
    const oa=s.openShifts.find(o=>o.id==='oa');
    assert.ok(oa.applied,'aplicado');
    assert.strictEqual(s.plans.find(x=>x.employeeId==='e0'&&x.date==='2026-12-23').code,'B');
    const ad=s.additional.find(a=>a.id==='os-oa');
    assert.ok(ad&&ad.amount===35000&&ad.employeeId==='e0'&&ad.shift==='B'&&ad.paid==='Pendiente'&&ad.source==='open-shift',JSON.stringify(ad));
    await ir(p,'requests');
    await p.click('[data-rq-view=turnos]');await p.waitForTimeout(700);
    txt=await p.locator('#requestsRoot').innerText();
    assert.ok(/lo tomó primero desde su portal/.test(txt)&&/ lo tomó primero en 12 min/.test(txt)&&/Lo vieron 3/.test(txt)&&/No pueden: /.test(txt),txt.slice(0,2500));
    assert.ok(/Banco: 1 pueden ese turno/.test(txt),'e1 puede el jueves C');
    assert.ok(/Banco de reemplazos/.test(txt)&&/Con un día de aviso/.test(txt)&&/Jue C · Vie C/.test(txt)&&/Fuera del banco/i.test(txt)&&/Tu nota: Por ahora no/.test(txt),txt);
    await p.fill('[data-rp-amount="ISLA"]','38000');await p.dispatchEvent('[data-rp-amount="ISLA"]','change');await p.waitForTimeout(300);
    s=await estado(p);
    assert.strictEqual(s.settings.reliefAmount.ISLA,38000);
    await p.selectOption('[data-os-f=mode]','first');await p.waitForTimeout(250);
    await p.fill('[data-os-f=date]','2026-12-24');await p.selectOption('[data-os-f=code]','B');await p.waitForTimeout(150);
    assert.ok(/Nadie del banco marcó ese día y turno/.test(await p.locator('#osHint').innerText()),await p.locator('#osHint').innerText());
    assert.strictEqual(await p.getAttribute('[data-os-f=amount]','placeholder'),'38000');
    await foto(p,'banco-admin.png','#requestsRoot');
    await p.click('[data-os-publish]');await p.waitForTimeout(300);
    s=await estado(p);
    const nw=s.openShifts.find(o=>o.date==='2026-12-24'&&o.code==='B');
    assert.ok(nw&&nw.mode==='first'&&nw.amount===38000,JSON.stringify(nw));
    await p.click('[data-rp-set="e1"]');await p.waitForTimeout(300);
    const adm=await p.evaluate(()=>window.__ADM);
    assert.deepStrictEqual(adm.map(a=>[a.p_employee_id,a.p_active]),[['e1',false]]);
    assert.ok(p.dialogos.some(d=>/Sacar a .* del banco/.test(d)));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('banco: sin la migración, Turnos disponibles sigue igual',async()=>{
    const semilla=require('./semilla.js')();
    const p=await abrir({estado:semilla,antes:`window.__MISSING_TABLES=['relief_pool','open_shift_events'];`});
    await ir(p,'requests');
    await p.click('[data-rq-view=turnos]');await p.waitForTimeout(600);
    assert.ok(/falta aplicar la migración/.test(await p.locator('#requestsRoot').innerText()));
    await p.fill('[data-os-f=date]','2026-12-23');await p.selectOption('[data-os-f=code]','B');
    await p.click('[data-os-publish]');await p.waitForTimeout(300);
    const s=await estado(p);
    assert.strictEqual(s.openShifts.length,1);
    assert.strictEqual(s.openShifts[0].mode,undefined);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};

module.exports=async function(t){await portalTests(t);await adminTests(t)};
