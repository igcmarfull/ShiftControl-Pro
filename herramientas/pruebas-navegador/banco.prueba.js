// Control de efectivo · Banco y Pago iTam: elegir los sobres de un depósito ya registrado «sin sobres» y descontar el
// Pago iTam de cada día de los depósitos más antiguos con saldo. El reloj está en domingo 2026-12-20 10:00.
// Con CAPTURAS=<carpeta> guarda capturas de las pantallas.
'use strict';
const assert=require('assert');
const path=require('path');

const SOBRE=(id,folio,emp,day,amount)=>({id,company_id:'c1',folio,employee_id:emp,operational_date:day,shift:'B',declared:amount,counted:amount,status:'verificado',received_on:day});
const DEP=(id,day,amount,ref)=>({id,company_id:'c1',deposited_on:day,amount,bank:'Banco Demo',reference:ref,photo_path:null,note:null,voided_at:null});
const tablas={
  cash_imports:[{id:'ar1',kind:'aramco',file_name:'resumen-demo.xlsx',created_by_name:'Admin Demo',period_from:'2026-12-01',period_to:'2026-12-31',created_at:'2026-12-19T09:00:00Z',voided_at:null}],
  cash_envelopes:[SOBRE('s1','F-101','e0','2026-12-09',380000),SOBRE('s2','F-102','e1','2026-12-10',450000),SOBRE('s3','F-103','e2','2026-12-10',612000),
    SOBRE('s4','F-104','e3','2026-12-10',635000),SOBRE('s5','F-105','e4','2026-12-12',820000),SOBRE('s6','F-106','e5','2026-12-13',1020000),
    SOBRE('s7','F-107','e6','2026-12-13',1015000),SOBRE('s8','F-108','e8','2026-12-13',310000)],
  cash_bank_deposits:[DEP('d4','2026-12-19',1130000,'40021'),DEP('d3','2026-12-15',3503000,'40017'),DEP('d2','2026-12-14',2855000,'40012'),DEP('d1','2026-12-11',1697000,'40008')],
  cash_bank_links:[{id:'l1',company_id:'c1',deposit_id:'d4',envelope_id:'s5',amount:820000,voided_at:null},{id:'l2',company_id:'c1',deposit_id:'d4',envelope_id:'s8',amount:310000,voided_at:null}],
  cash_pago_itam_items:[{id:'p1',company_id:'c1',aramco_day:'2026-12-12',kind:'banco',bank_deposit_id:'d1',amount:1000000,voided_at:null,created_at:'2026-12-13T10:00:00Z'}],
  cash_aramco_days:[['2026-12-12',1000000],['2026-12-13',1500000],['2026-12-16',2800000]].map(([day,pago],i)=>({id:'a'+i,company_id:'c1',import_id:'ar1',day,local:'Estación Demo',
    venta_consignada:5000000,venta_electronica:2000000,propina_vuelto:0,venta_efectivo:3000000,efectivo_depositado:0,ingresos_manuales:0,pago_itam:pago,deuda_efectivo:0})),
  cash_brinks_tx:[]
};
const stub=(extra='')=>`window.__TABLES=${JSON.stringify(tablas)};window.__RPC=window.__RPC||{};${extra}`;
const marca=p=>p.evaluate(()=>{const h=document.querySelector('.brand h1');if(h)h.textContent='Estación Demo';document.querySelectorAll('.brand img').forEach(i=>i.style.display='none')});
async function abrirEfectivo(abrir,extra){
  const p=await abrir({antes:stub(extra)});
  await p.evaluate(()=>{window.showView('finance');window.switchFinanceTab?.('deposits')});
  await p.waitForSelector('#cashRoot [data-tab="banco"]',{timeout:8000});
  await marca(p);
  return p;
}
const foto=async(p,nombre,sel)=>{if(!process.env.CAPTURAS)return;const o={path:path.join(process.env.CAPTURAS,nombre)};
  if(sel)await p.locator(sel).first().screenshot(o);else await p.screenshot(o)};

module.exports=async function({abrir,prueba}){
  await prueba('banco: elegir los sobres de un depósito sin sobres (sugiere los que suman justo)',async()=>{
    const p=await abrirEfectivo(abrir,"window.__RPC.cash_bank_deposit_link=a=>{window.__LINK=a;return {id:a.p_deposit_id,envelopes:a.p_links.length,envelopes_amount:a.p_links.reduce((s,l)=>s+l.amount,0),difference:0}};");
    await p.click('#cashRoot [data-tab="banco"]');await p.waitForTimeout(400);
    const n=await p.locator('#cashRoot [data-cc="banklink"]').count();
    assert.strictEqual(n,3,'deben verse 3 «Elegir sobres» (los 3 depósitos sin sobres)');
    await foto(p,'1-banco-lista.png','#cashRoot .cc-card:has(table)');
    await p.click('#cashRoot [data-cc="banklink"][data-id="d1"]');
    await p.waitForSelector('#ccBankEnvs .cc-pk',{timeout:3000});
    const marcados=await p.$$eval('#ccBankEnvs .cc-pk',r=>r.filter(x=>x.querySelector('input[type=checkbox]').checked).map(x=>x.dataset.id).sort());
    assert.deepStrictEqual(marcados,['s2','s3','s4']);
    // solo sobres de jornadas hasta el 11-12
    const ids=await p.$$eval('#ccBankEnvs .cc-pk',r=>r.map(x=>x.dataset.id));
    assert.ok(!ids.includes('s5')&&!ids.includes('s6'),ids.join());
    const txt=await p.locator('#ccLayer').innerText();
    assert.ok(/suman justo \$1\.697\.000/.test(txt),txt.slice(0,600));
    assert.ok(/Calza/.test(await p.locator('#ccBankSum').innerText()));
    assert.ok(/respalda \$1\.000\.000 de Pago iTam/.test(txt),'falta el aviso del Pago iTam');
    await foto(p,'2-elegir-sobres.png','#ccLayer .cc-sheet, #ccLayer > *');
    await p.click('#ccOk');await p.waitForTimeout(500);
    const a=await p.evaluate(()=>window.__LINK);
    assert.strictEqual(a.p_deposit_id,'d1');
    assert.deepStrictEqual(a.p_links.map(l=>l.amount).sort(),[450000,612000,635000]);
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('banco: sin la migración, elegir sobres avisa y no rompe nada',async()=>{
    const p=await abrirEfectivo(abrir,'window.__RPC_MISSING=true;');
    await p.click('#cashRoot [data-tab="banco"]');await p.waitForTimeout(400);
    await p.click('#cashRoot [data-cc="banklink"][data-id="d2"]');
    await p.waitForSelector('#ccBankEnvs',{timeout:3000});
    // el 14-12 por $2.855.000: ningún grupo suma justo eso
    assert.ok(/Ningún grupo de sobres/.test(await p.locator('#ccLayer').innerText()));
    await p.locator('#ccBankEnvs .cc-pk input[type=checkbox]').first().check();
    await p.click('#ccOk');await p.waitForTimeout(500);
    assert.ok(/falta aplicar en Supabase la migración/.test(await p.locator('#ccLayer').innerText()));
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('pago iTam: vienen marcados los depósitos más antiguos con saldo',async()=>{
    const p=await abrirEfectivo(abrir);
    await p.click('#cashRoot [data-tab="aramco"]');await p.waitForTimeout(500);
    await foto(p,'3-pago-itam-tabla.png','#cashRoot .cc-card:has(.cc-ark)');
    await p.click('#cashRoot [data-cc="pago"][data-day="2026-12-13"]');
    await p.waitForSelector('#ccPiDeps .cc-pk',{timeout:3000});
    const marcados=await p.$$eval('#ccPiDeps .cc-pk',r=>r.filter(x=>x.querySelector('input[type=checkbox]').checked).map(x=>[x.dataset.id,x.querySelector('input[inputmode]').value]));
    // el del 11-12 tiene $697.000 libres (ya respalda $1.000.000 del 12-12); el resto sale del 14-12
    assert.deepStrictEqual(marcados,[['d1','697000'],['d2','803000']]);
    const txt=await p.locator('#ccLayer').innerText();
    assert.ok(/los 2 depósitos más antiguos con saldo, hasta cubrir \$1\.500\.000/.test(txt),txt.slice(0,900));
    assert.ok(/Cubre lo que falta explicar/.test(await p.locator('#ccPiDepSum').innerText()));
    await foto(p,'4-pago-itam-marcado.png','#ccLayer .cc-sheet, #ccLayer > *');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
  // Autoservicio PES en el reporte iTam y reemplazo del reporte parcial del día por el final.
  const $m=n=>'$'+String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
  const itamFila=(nombre,medio,venta,efectivo=0)=>[null,nombre,medio,'$0','$0',$m(venta),'$0',$m(efectivo?0:venta),'$0','$0',$m(efectivo)];
  const itamFilas=[['Conciliaciones 0001 Estación Demo - 373 - 1',null,null,null,null,null,null,null,null,null,null],
    itamFila('Camila Rojas','Efectivo',820000,820000),itamFila('Camila Rojas','Visa Electron',410000),
    itamFila('Vale Muñoz','Efectivo',515000,515000),itamFila('Vale Muñoz','AramcoApp',60000),
    itamFila('PES Autoservicio','PES',437),
    itamFila('Javiera Soto','Efectivo',380000,380000),itamFila('Javiera Soto','KLAP',90000)];
  const pesTablas=(extra={})=>({...tablas,cash_bank_deposits:[],cash_bank_links:[],cash_pago_itam_items:[],cash_aramco_days:[],...extra});
  const pesStub=(t,mas='')=>`window.__TABLES=${JSON.stringify(t)};window.__RPC=window.__RPC||{};window.__XROWS=${JSON.stringify(itamFilas)};
    window.XLSX={read:()=>({SheetNames:['S'],Sheets:{S:{}}}),utils:{sheet_to_json:()=>window.__XROWS}};${mas}`;
  async function abrirPes(abrir,t,mas){
    const p=await abrir({antes:pesStub(t,mas)});
    await p.evaluate(()=>{window.showView('finance');window.switchFinanceTab?.('deposits')});
    await p.waitForSelector('#cashRoot [data-tab="aramco"]',{timeout:8000});
    await marca(p);
    return p;
  }

  await prueba('iTam: «PES Autoservicio» no es una persona y el reporte parcial se reemplaza por el final',async()=>{
    // Ya está el reporte parcial del cierre 373-1, con «Vale Muñoz» identificada a mano como Valentina Muñoz.
    const t=pesTablas({cash_imports:[{id:'it1',kind:'itam',closure:'373-1',operational_date:'2026-12-19',file_name:'reporteDeConciliaciones_parcial.xls',created_at:'2026-12-19T18:00:00Z',voided_at:null}],
      cash_itam_lines:[{id:'x1',import_id:'it1',operational_date:'2026-12-19',worker_name:'Vale Muñoz',employee_id:'e1',method:'Efectivo',sales:300000,cash:300000}]});
    const p=await abrirPes(abrir,t,"window.__QUERY=(t,c)=>t==='cash_imports'&&c==='created_at'?[]:undefined;window.__RPC.cash_import_void=a=>{(window.__ORD=window.__ORD||[]).push('void:'+a.p_import_id);return {voided:true}};window.__RPC.cash_import_itam=a=>{(window.__ORD=window.__ORD||[]).push('import');window.__IMP=a;return {import_id:'it2',lines:a.p_lines.length}};");
    await p.evaluate(()=>{document.getElementById('cashRoot').insertAdjacentHTML('beforeend','<button id="tImp" data-cc="import" data-kind="itam">i</button>');document.getElementById('tImp').click()});
    await p.waitForSelector('#ccFile',{state:'attached',timeout:3000});
    await p.setInputFiles('#ccFile',{name:'reporteDeConciliaciones_final.xls',mimeType:'application/vnd.ms-excel',buffer:Buffer.from('x')});
    await p.waitForFunction(()=>/Reemplazar/.test(document.getElementById('ccOk')?.textContent||''),null,{timeout:5000});
    const txt=await p.locator('#ccLayer').innerText();
    assert.ok(/Autoservicio PES\s*\$437/.test(txt),txt.slice(0,800));
    assert.ok(!/no tiene línea de efectivo/.test(txt),'sobra el aviso de PES');
    assert.strictEqual(await p.locator('#ccLayer .cc-id').filter({hasText:'PES'}).count(),0,'PES no se identifica');
    assert.ok(/por el reporte que se reemplaza/.test(txt),'falta la identificación del reporte anterior');
    assert.strictEqual(await p.$eval('#ccImpDate',el=>el.value),'2026-12-19');
    assert.ok(/Reemplazar cierre 373-1/.test(await p.locator('#ccOk').innerText()));
    await foto(p,'5-itam-pes-reemplazar.png','#ccLayer .cc-sheet, #ccLayer > *');
    await p.click('#ccOk');
    await p.waitForFunction(()=>window.__IMP,null,{timeout:5000});
    const r=await p.evaluate(()=>({ord:window.__ORD,lines:window.__IMP.p_lines}));
    assert.deepStrictEqual(r.ord,['void:it1','import']);
    const pes=r.lines.find(l=>l.method==='PES');
    assert.strictEqual(pes.employee_id,null);
    assert.strictEqual(r.lines.find(l=>l.worker==='Vale Muñoz').employee_id,'e1');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('iTam: «Identificar» no muestra el autoservicio y Aramco tiene la opción «Autoservicio PES»',async()=>{
    const L=(id,w,m,sales,cash=0,emp=null)=>({id,import_id:'it1',operational_date:'2026-12-19',worker_name:w,employee_id:emp,method:m,sales,cash});
    const t=pesTablas({cash_imports:[{id:'it1',kind:'itam',closure:'373-1',operational_date:'2026-12-19',file_name:'r.xls',created_at:'2026-12-19T23:00:00Z',voided_at:null,
        period_from:'2026-12-01',period_to:'2026-12-31'}],
      cash_itam_lines:[L('l1','Camila Rojas','Efectivo',820000,820000,'e0'),L('l2','Camila Rojas','Visa Electron',410000,0,'e0'),L('l3','PES Autoservicio','PES',437),
        L('l4','Otra Persona','Efectivo',100000,100000)],
      cash_aramco_days:[{id:'a1',company_id:'c1',import_id:'it1',day:'2026-12-19',local:'Estación Demo',venta_consignada:5000000,venta_electronica:0,propina_vuelto:0,venta_efectivo:920000,
        efectivo_depositado:0,ingresos_manuales:0,pago_itam:0,deuda_efectivo:0,venta_efectivo_pos:920000,medios:{klap:{venta:410000},'app-aramco':{venta:0}}}]});
    const p=await abrirPes(abrir,t);
    await p.evaluate(()=>{document.getElementById('cashRoot').insertAdjacentHTML('beforeend','<button id="tId" data-cc="identify" data-id="it1">i</button>');document.getElementById('tId').click()});
    await p.waitForSelector('#ccLayer .cc-ids',{timeout:3000});
    const ids=await p.locator('#ccLayer').innerText();
    assert.ok(/Otra Persona/.test(ids)&&!/PES/.test(ids),ids.slice(0,500));
    await p.keyboard.press('Escape');await p.evaluate(()=>document.getElementById('ccLayer')?.click());await p.waitForTimeout(200);
    await p.click('#cashRoot [data-tab="aramco"]');await p.waitForTimeout(500);
    await p.click('#cashRoot [data-cc="cross"][data-k="pes"]');await p.waitForTimeout(300);
    const card=p.locator('#cashRoot .cc-card').filter({hasText:'Aramco contra iTam'});
    const txt=await card.innerText();
    assert.ok(/todavía no trae el autoservicio aparte/.test(txt)&&/\$437/.test(txt),txt.slice(0,900));
    await foto(p,'6-aramco-pes.png','#cashRoot .cc-card:has([data-k="pes"])');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });

  await prueba('Autoservicio PES: fila tipo atendedora en Trabajadoras, su ficha y las ventas por persona',async()=>{
    const dias=['2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19'];
    const imps=dias.map((d,i)=>({id:'it'+i,kind:'itam',closure:(370+i)+'-1',operational_date:d,file_name:`r${i}.xls`,created_at:d+'T23:00:00Z',voided_at:null}));
    const gente=[['e0','Camila Rojas',820000],['e1','Valentina Muñoz',640000],['e2','Javiera Soto',510000]];
    const lines=[];
    dias.forEach((d,i)=>{
      gente.forEach(([e,n,v],j)=>{lines.push({id:`c${i}${j}`,import_id:'it'+i,operational_date:d,worker_name:n,employee_id:e,method:'Efectivo',sales:v+i*10000,cash:v+i*10000});
        lines.push({id:`k${i}${j}`,import_id:'it'+i,operational_date:d,worker_name:n,employee_id:e,method:'KLAP',sales:300000+j*50000,cash:0})});
      lines.push({id:'p'+i,import_id:'it'+i,operational_date:d,worker_name:'PES Autoservicio',employee_id:null,method:'PES',sales:[690000,712500,655000,801000,437][i],cash:0});
    });
    // Aramco trae «PES» aparte en dos días: uno igual y otro con diferencia.
    const AR=(day,pes)=>({id:'a'+day,company_id:'c1',import_id:'ar1',day,local:'Estación Demo',venta_consignada:5000000,venta_electronica:0,propina_vuelto:0,venta_efectivo:2000000,
      efectivo_depositado:0,ingresos_manuales:0,pago_itam:0,deuda_efectivo:0,venta_efectivo_pos:2000000,medios:{klap:{venta:1050000},PES:{venta:pes}}});
    const t=pesTablas({cash_imports:[...tablas.cash_imports,...imps],cash_itam_lines:lines,cash_envelopes:[],cash_aramco_days:[AR('2026-12-17',655000),AR('2026-12-18',795000)]});
    const p=await abrirPes(abrir,t);
    await p.click('#cashRoot [data-cc="mode"][data-mode="month"]');await p.waitForTimeout(500);
    await p.click('#cashRoot [data-tab="trabajadoras"]');await p.waitForTimeout(400);
    const fila=p.locator('#cashRoot tr[data-cc="self"]');
    assert.strictEqual(await fila.count(),1,'falta la fila del autoservicio');
    const ft=await fila.innerText();
    assert.ok(/Autoservicio PES/.test(ft)&&/vendió \$2\.858\.937/.test(ft)&&/No rinde sobres/.test(ft)&&/Cuadra/.test(ft),ft);
    // no cuenta como trabajadora: la pestaña sigue diciendo 3
    assert.ok(/Trabajadoras\s*3/.test(await p.locator('#cashRoot [data-tab="trabajadoras"]').innerText()));
    await foto(p,'7-trabajadoras-pes.png','#cashRoot .cc-card:has(tr[data-cc="self"])');
    await fila.click();await p.waitForSelector('#ccLayer .cc-self-days',{timeout:3000});
    const ly=await p.locator('#ccLayer').innerText();
    assert.ok(/Vendió\s*\$2\.858\.937/.test(ly)&&/Jornadas\s*5/.test(ly)&&/Efectivo esperado\s*\$0/.test(ly),ly.slice(0,600));
    assert.ok(/no devuelve efectivo/.test(ly));
    assert.strictEqual(await p.locator('#ccLayer .cc-self-days .cc-li').count(),5);
    assert.ok(/Aramco \$795\.000/.test(ly)&&/Aramco −\$6\.000/.test(ly)&&/✓ Igual/.test(ly),'falta el cruce con Aramco por jornada');
    await foto(p,'8-ficha-pes.png','#ccLayer .cc-mod, #ccLayer > *');
    await p.click('#ccLayer [data-cc="selfcross"]');await p.waitForTimeout(400);
    assert.ok(/Aramco contra iTam/.test(await p.locator('#cashRoot').innerText()),'no abrió el cruce con Aramco');
    assert.strictEqual(await p.locator('#cashRoot [data-cc="cross"][data-k="pes"].on').count(),1,'el cruce debe abrir en «Autoservicio PES»');
    await p.click('#cashRoot [data-tab="analisis"]');await p.waitForTimeout(500);
    const vc=p.locator('#cashRoot .cc-card').filter({hasText:'Ventas por persona'});
    const vt=await vc.innerText();
    assert.ok(/Autoservicio PES/.test(vt)&&/Camila Rojas/.test(vt),vt.slice(0,600));
    assert.strictEqual(await vc.locator('.cc-mtb i.self').count(),1);
    await foto(p,'9-ventas-por-persona.png','#cashRoot .cc-card:has(.cc-mtb i.self)');
    assert.deepStrictEqual(p.errores,[]);
    await p.context().close();
  });
};
