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
};
