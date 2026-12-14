(function(){
'use strict';

/* Centro de Control de Efectivo · tienda: depósitos en el banco con comprobante y sobres, y liquidación Klap.
   Sección de cash-control.js en su propio archivo (se carga antes que él): recibe en X las utilidades y el estado
   comunes, y devuelve sus funciones. */
(window.CashControlParts=window.CashControlParts||{}).banco=function(X){
const {$,C,MONTHS,NOT_YET,S,card,client,companyId,dmy,envelopesInCustody,err,esc,foot,itamByDay,kpi,layer,money,
  monthRange,nameOf,nowLocal,num,pages,q,rpc,run,toast,todayOp,val,weekTable}=X;

/* Depósitos en el banco (todos: la custodia de tienda los necesita) y liquidación Klap del mes, sumada por día en el
   servidor (por código MC, la fila del archivo vigente más reciente). */
async function loadBank(){
  const db=client(),company=companyId();
  try{
    const [deposits,links]=await Promise.all([
      pages(o=>db.from('cash_bank_deposits').select('*',o).eq('company_id',company).order('deposited_on',{ascending:false}).order('id')),
      pages(o=>db.from('cash_bank_links').select('*',o).eq('company_id',company).is('voided_at',null).order('id'))]);
    return {ok:true,deposits,links};
  }catch(e){return {ok:false,deposits:[],links:[],message:e.code==='unavailable'?NOT_YET:e.message}}
}
async function loadKlap(m){
  const db=client(),company=companyId();
  try{
    const imps=await q(db.from('cash_imports').select('id, created_at, file_name, period_from, period_to').eq('company_id',company).eq('kind','klap')
      .is('voided_at',null).order('created_at',{ascending:false}).limit(200));
    // Sumado por fecha de venta y de pago en el servidor (un mes trae miles de transacciones).
    const days=imps.length?await rpc('cash_klap_days',{p_company_id:company,p_from:m.from,p_to:m.to}):[];
    return {ok:true,imps,days:days||[],last:imps.map(i=>i.period_to).filter(Boolean).sort().pop()||null};
  }catch(e){return {ok:false,imps:[],days:[],message:e.code==='unavailable'?NOT_YET:e.message}}
}
/* ------------------------------------------------------------------ banco (tienda) */
const RECEIPT_BUCKET='shiftcontrol-cash-receipts';
const bankLinksOf=depId=>(S.data.bank?.links||[]).filter(l=>l.deposit_id===depId);
const bankedOf=envId=>(S.data.bank?.links||[]).filter(l=>l.envelope_id===envId).reduce((s,l)=>s+ +l.amount,0);
function bankView(){
  const B=S.data.bank,m=monthRange(),mes=`${MONTHS[+m.from.slice(5,7)-1]} ${m.from.slice(0,4)}`;
  if(!B?.ok)return card('Depósitos en el banco','',`<div class="cc-empty">${esc(B?.message||NOT_YET)}</div>`);
  const inM=d=>d.deposited_on>=m.from&&d.deposited_on<=m.to;
  const deps=B.deposits.filter(inM),live=deps.filter(d=>!d.voided_at);
  const envSum=d=>bankLinksOf(d.id).reduce((s,l)=>s+ +l.amount,0);
  const odd=live.filter(d=>envSum(d)!==+d.amount);
  const inCust=envelopesInCustody('tienda'),custT=inCust.reduce((s,e)=>s+e.remaining,0);
  const OLD=3,old=inCust.filter(e=>C().dayNum(todayOp())-C().dayNum(e.receivedDate||e.date)>OLD);
  const kp=`<div class="cc-kp">
    ${kpi('Depositado en el banco',money(live.reduce((s,d)=>s+ +d.amount,0)),`<span class="cc-dl">${live.length} depósito(s) en ${mes}</span>`)}
    ${kpi('Sobres de tienda por depositar',money(custT),old.length?`<span class="cc-dl warn">! ${old.length} con más de ${OLD} días</span>`:`<span class="cc-dl">${inCust.length} sobre(s) en el buzón</span>`,'',old.length?'warn':'')}
    ${kpi('Depósitos que no calzan',`${odd.length}`,odd.length?'<span class="cc-dl warn">El monto no es la suma de sus sobres</span>':'<span class="cc-dl up">✓ Cada depósito calza con sus sobres</span>','',odd.length?'warn':'')}
  </div>`;
  const rows=deps.map(d=>{const ls=bankLinksOf(d.id),s=envSum(d),diff=+d.amount-s;
    const folios=ls.map(l=>S.data.envelopes.find(e=>e.id===l.envelope_id)?.folio).filter(Boolean);
    const chip=d.voided_at?`<small>Anulado: ${esc(d.void_reason||'')}</small>`:!ls.length?'<span class="cc-st warn">Sin sobres</span>':diff===0?'<span class="cc-st good">✓ Calza</span>':`<span class="cc-st warn">${diff>0?'Depósito':'Sobres'} +${money(Math.abs(diff))}</span>`;
    return `<tr class="${d.voided_at?'void':''}"><td>${dmy(d.deposited_on)}<small>${esc([d.bank,d.reference].filter(Boolean).join(' · '))}</small></td><td class="n"><b>${money(d.amount)}</b></td>
      <td>${folios.length?esc(folios.slice(0,3).join(', '))+(folios.length>3?` y ${folios.length-3} más`:''):'—'}<small>${ls.length?money(s):''}</small></td><td>${chip}</td>
      <td class="r">${d.photo_path?`<button class="cc-lnk" data-cc="receipt" data-id="${d.id}">Comprobante</button> `:''}${d.voided_at?'':`<button class="cc-lnk dim" data-cc="voidbank" data-id="${d.id}">Anular</button>`}</td></tr>`}).join('');
  const list=card(`Depósitos en el banco · ${mes}`,'Cada depósito lleva los sobres de tienda que fueron en él y su comprobante. Si el monto no es la suma de los sobres, se marca para revisar.',
    deps.length?`<div class="cc-tw"><table class="cc-t"><thead><tr><th>Fecha</th><th class="n">Monto</th><th>Sobres</th><th></th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:`<div class="cc-empty">Sin depósitos en el banco en ${mes}.</div>`,
    '','<button class="cc-btn sm pri" data-cc="bank">＋ Depósito en el banco</button>');
  const pend=inCust.length?card('Sobres de tienda en el buzón','Lo que falta depositar, del más antiguo al más nuevo.',
    `<div class="cc-tw"><table class="cc-t cc-ark"><thead><tr><th>Folio</th><th>Recibido</th><th class="n">Queda</th></tr></thead><tbody>${inCust.slice().sort((a,b)=>(a.receivedDate||a.date)<(b.receivedDate||b.date)?-1:1).map(e=>{const age=C().dayNum(todayOp())-C().dayNum(e.receivedDate||e.date);
      return `<tr><td><b>${esc(e.folio)}</b><small>${esc(nameOf(e.employeeId))}</small></td><td>${dmy(e.receivedDate||e.date)}${age>OLD?` <span class="cc-st warn">${age} días</span>`:''}</td><td class="n">${money(e.remaining)}</td></tr>`}).join('')}</tbody></table></div>`):'';
  return `${kp}${list}${pend?`<div class="cc-g2">${pend}${klapCard()}</div>`:klapCard()}`;
}
function openBank(){
  const B=S.data.bank;if(!B?.ok){toast(B?.message||NOT_YET);return}
  const lastBank=B.deposits.find(d=>d.bank)?.bank||'';
  layer(`<h3>Depósito en el banco</h3><p>Registra el depósito de la plata de los sobres de tienda, con su comprobante. Marca los sobres que fueron en él: así salen de la custodia y no se pueden usar dos veces.</p>
    <div class="cc-fg"><label class="cc-f">Fecha del depósito<input id="ccDate" type="date" class="cc-in" value="${todayOp()}"></label>
      <label class="cc-f">Monto depositado<input id="ccAmt" class="cc-in" inputmode="numeric" autocomplete="off"></label>
      <label class="cc-f">Banco<input id="ccBank" class="cc-in" maxlength="60" value="${esc(lastBank)}"></label>
      <label class="cc-f">N° de comprobante<input id="ccRef" class="cc-in" maxlength="60" autocomplete="off"></label></div>
    <label class="cc-drop sm"><input type="file" id="ccReceipt" accept="image/*,application/pdf"><b>Foto o PDF del comprobante</b><span id="ccReceiptName">Opcional, pero recomendado. Las fotos se achican antes de subirlas.</span></label>
    <h4>Sobres de tienda en este depósito</h4><div id="ccBankEnvs"></div>
    <div id="ccBankSum" class="cc-note"></div>
    <label class="cc-f">Observaciones<input id="ccNotes" class="cc-in" maxlength="500"></label>
    ${foot('bank-ok','Registrar depósito')}`,'wide');
  bankEnvs();
}
function bankEnvs(){
  const box=$('ccBankEnvs');if(!box)return;
  const date=val('ccDate')||todayOp(),keep=new Map([...box.querySelectorAll('.cc-pk')].map(r=>[r.dataset.id,{on:r.querySelector('input[type=checkbox]').checked,amt:r.querySelector('input[inputmode]').value}]));
  const envs=envelopesInCustody('tienda').filter(e=>e.date<=date).sort((a,b)=>(a.receivedDate||a.date)<(b.receivedDate||b.date)?-1:1);
  box.innerHTML=envs.length?`<div class="cc-pks">${envs.map(e=>{const k=keep.get(e.id);return `<label class="cc-pk" data-id="${e.id}" data-left="${e.remaining}"><input type="checkbox" ${k?.on?'checked':''}>
      <span><b>${esc(e.folio)}</b><small>${esc(nameOf(e.employeeId))} · jornada ${dmy(e.date)}</small></span>
      <input class="cc-in sm" inputmode="numeric" value="${k?k.amt:e.remaining}" aria-label="Monto del sobre ${esc(e.folio)}"></label>`}).join('')}</div>`
    :'<div class="cc-mini">No hay sobres de tienda en custodia de jornadas hasta esa fecha. Puedes registrar el depósito igual y anotar de qué es.</div>';
  bankSum();
}
function bankPicked(){
  return [...document.querySelectorAll('#ccBankEnvs .cc-pk')].filter(r=>r.querySelector('input[type=checkbox]').checked)
    .map(r=>({envelope_id:r.dataset.id,left:+r.dataset.left,amount:Number(String(r.querySelector('input[inputmode]').value).replace(/[.$\s]/g,''))}));
}
function bankSum(){
  const box=$('ccBankSum');if(!box)return;
  const p=bankPicked(),s=p.reduce((a,x)=>a+(x.amount||0),0),amt=num('ccAmt');
  if(!p.length){box.className='cc-note';box.textContent=amt?'Sin sobres marcados: el depósito quedará «sin sobres» para revisar.':'Marca los sobres que fueron en el depósito.';return}
  const d=amt==null?null:amt-s;
  box.className=`cc-note ${d===0?'good':'warn'}`;
  box.textContent=`${p.length} sobre(s) por ${money(s)}.${d==null?'':d===0?' ✓ Calza con el monto depositado.':` No calza: el depósito tiene ${money(Math.abs(d))} ${d>0?'más':'menos'} que los sobres.`}`;
}
// Achica una foto a 1600 px por lado como máximo (JPEG); un PDF se sube tal cual.
async function receiptBlob(file){
  if(file.type==='application/pdf'){if(file.size>5*1024*1024)throw new Error('El PDF pesa más de 5 MB.');return file}
  if(!/^image\//.test(file.type))throw new Error('El comprobante debe ser una foto o un PDF.');
  const url=URL.createObjectURL(file);
  try{
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('No se pudo leer la foto.'));i.src=url});
    const k=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(img.naturalWidth*k));c.height=Math.max(1,Math.round(img.naturalHeight*k));
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    let blob=await new Promise(res=>c.toBlob(res,'image/jpeg',0.82));
    if(blob&&blob.size>5*1024*1024)blob=await new Promise(res=>c.toBlob(res,'image/jpeg',0.6));
    if(!blob)throw new Error('No se pudo preparar la foto.');
    return blob;
  }finally{URL.revokeObjectURL(url)}
}
function saveBank(){
  const date=val('ccDate'),amt=num('ccAmt'),picked=bankPicked(),file=$('ccReceipt')?.files?.[0]||null;
  if(!date)return err('Falta la fecha del depósito.');
  if(!(amt>0))return err('Ingresa el monto depositado.');
  if(picked.some(x=>!(x.amount>0)))return err('Cada sobre marcado necesita un monto mayor que cero.');
  const over=picked.find(x=>x.amount>x.left);
  if(over)return err(`Al sobre ${S.data.envelopes.find(e=>e.id===over.envelope_id)?.folio||''} le quedan ${money(over.left)}.`);
  run(async()=>{
    let photo=null;
    if(file){
      const blob=await receiptBlob(file),ext=blob.type==='application/pdf'?'pdf':'jpg';
      const id=typeof window.safeRandomUUID==='function'?window.safeRandomUUID():(crypto.randomUUID?.()||String(Date.now()));
      photo=`${companyId()}/${date.slice(0,7)}/${id}.${ext}`;
      const {error}=await client().storage.from(RECEIPT_BUCKET).upload(photo,blob,{contentType:blob.type,cacheControl:'31536000',upsert:false});
      if(error)throw new Error('No se pudo subir el comprobante. Revisa tu conexión e inténtalo de nuevo.');
    }
    const r=await rpc('cash_bank_deposit_create',{p_company_id:companyId(),p_dep:{deposited_on:date,amount:amt,bank:val('ccBank')||null,reference:val('ccRef')||null,
      photo_path:photo,note:val('ccNotes')||null,links:picked.map(x=>({envelope_id:x.envelope_id,amount:x.amount}))}});
    if(r.difference)toast(`Depósito registrado. No calza con sus sobres por ${money(Math.abs(r.difference))}.`);
  },'Depósito registrado.');
}
async function openReceipt(id){
  const d=(S.data.bank?.deposits||[]).find(x=>x.id===id);if(!d?.photo_path)return;
  try{
    const r=await client().storage.from(RECEIPT_BUCKET).createSignedUrls([d.photo_path],300);
    const url=r?.data?.[0]?.signedUrl;if(!url)throw new Error();
    window.open(url,'_blank','noopener');
  }catch(_){toast('No se pudo abrir el comprobante.')}
}

/* ------------------------------------------------------------------ Klap (tienda) */
// Liquidación Klap de la tienda contra las ventas con tarjeta del reporte iTam de la tienda. Referencial: Klap
// cuenta por fecha de venta y la tienda por jornada.
function klapCard(){
  const K=S.data.klap,m=monthRange(),mes=`${MONTHS[+m.from.slice(5,7)-1]} ${m.from.slice(0,4)}`;
  const btn=(cls='')=>`<button class="cc-btn sm ${cls}" data-cc="import" data-kind="klap">↥ Importar liquidación Klap</button>`;
  if(!K?.ok)return card('Klap de la tienda','',`<div class="cc-empty">${esc(K?.message||NOT_YET)}</div>`);
  if(!K.days.length)return card(`Klap de la tienda · ${mes}`,'',`<div class="cc-empty">Sin liquidación Klap de la tienda para ${mes}.<br>Descárgala del portal de Klap (.csv) e impórtala: se compara con las ventas con tarjeta de iTam.</div>`,'',btn('pri'));
  const today=nowLocal().slice(0,10),sum=(l,k)=>l.reduce((s,t)=>s+ +t[k],0);
  const tot=sum(K.days,'total'),com=sum(K.days,'commission'),paid=sum(K.days,'paid');
  const later=K.days.filter(t=>!t.payment_date||t.payment_date>today),laterT=sum(later,'paid'),laterN=sum(later,'n');
  const byDay={};K.days.forEach(t=>{byDay[t.sale_date]=(byDay[t.sale_date]||0)+ +t.total});
  const it=itamByDay('tienda');
  const rows=Object.keys(byDay).sort().map(d=>({day:d,a:byDay[d],b:it.get(d).card,ok:it.has(d),bMissing:!it.has(d),why:'Falta iTam'}));
  return card(`Klap de la tienda · ${mes}`,`Ventas con tarjeta liquidadas por Klap (por fecha de venta) contra las ventas con tarjeta del reporte iTam de la tienda (por jornada). Lo abonado es lo que Klap informa que paga a la cuenta: confírmalo en la cartola.${K.last?` Liquidación importada hasta el ${dmy(K.last)}.`:''}`,
    `<div class="cc-wk"><div><small>Ventas Klap</small><b>${money(tot)}</b></div><div><small>Comisión</small><b>${money(com)}</b><small>${tot?`${(com/tot*100).toLocaleString('es-CL',{maximumFractionDigits:2})} %`:''}</small></div><div><small>Abonado</small><b>${money(paid-laterT)}</b></div><div><small>Por abonar</small><b>${money(laterT)}</b><small>${laterN} transacción(es)</small></div></div>
    ${weekTable(rows,{aLabel:'Klap',bLabel:'iTam tienda',empty:''})}`,'',btn());
}

return {loadBank,loadKlap,RECEIPT_BUCKET,bankLinksOf,bankedOf,bankView,openBank,bankEnvs,bankPicked,bankSum,
  receiptBlob,saveBank,openReceipt,klapCard};
};
})();
