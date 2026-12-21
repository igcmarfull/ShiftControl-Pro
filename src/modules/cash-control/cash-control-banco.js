(function(){
'use strict';

/* Centro de Control de Efectivo · tienda: depósitos en el banco con comprobante y sobres, y liquidación Klap.
   Sección de cash-control.js en su propio archivo (se carga antes que él): recibe en X las utilidades y el estado
   comunes, y devuelve sus funciones. */
(window.CashControlParts=window.CashControlParts||{}).banco=function(X){
const {$,AREA_LABEL,C,G,MONTHS,NOT_YET,S,areaOf,bankSplit,card,moneyFlow,periodShort,side,client,companyId,custodyParts,custodyStatus,dmy,envelopesInCustody,err,esc,foot,itamByDay,
  kpi,layer,money,monthRange,nameOf,nowLocal,num,pages,q,rpc,run,toast,todayOp,val,weekTable}=X;

/* Depósitos en el banco (todos: la custodia los necesita), con sus sobres y lo que cada uno ya respalda de un Pago
   iTam; y liquidación Klap del mes, sumada por día en el servidor (por código MC, la fila del archivo vigente más
   reciente). */
async function loadBank(){
  const db=client(),company=companyId();
  try{
    const [deposits,links,pago]=await Promise.all([
      pages(o=>db.from('cash_bank_deposits').select('*',o).eq('company_id',company).order('deposited_on',{ascending:false}).order('id')),
      pages(o=>db.from('cash_bank_links').select('*',o).eq('company_id',company).is('voided_at',null).order('id')),
      pages(o=>db.from('cash_pago_itam_items').select('id, bank_deposit_id, amount, aramco_day',o).eq('company_id',company).eq('kind','banco').is('voided_at',null).order('id')).catch(()=>null)]);
    return {ok:true,deposits,links,pago:pago||[],pagoOk:!!pago};
  }catch(e){return {ok:false,deposits:[],links:[],pago:[],message:e.code==='unavailable'?NOT_YET:e.message}}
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
/* ------------------------------------------------------------------ banco (isla y tienda) */
/* Al banco de la estación va plata de tienda y de isla (la de isla se paga después a iTam desde el banco). Un depósito
   lleva los sobres que fueron en él; el área de cada sobre (la de su persona) dice cuánto es de isla y cuánto de
   tienda. */
const RECEIPT_BUCKET='shiftcontrol-cash-receipts';
const bankLinksOf=depId=>(S.data.bank?.links||[]).filter(l=>l.deposit_id===depId);
const bankedOf=envId=>(S.data.bank?.links||[]).filter(l=>l.envelope_id===envId).reduce((s,l)=>s+ +l.amount,0);
const OLD_DAYS=3;
const ageOf=iso=>C().dayNum(todayOp())-C().dayNum(iso);
// Plata de isla en el banco que todavía no respalda un Pago iTam (solo depósitos con sobres de isla).
function islaUnpaid(){
  const l=bankSplit().filter(x=>x.isla>0&&x.forPago>0).sort((a,b)=>a.d.deposited_on<b.d.deposited_on?-1:1);
  return {list:l,total:l.reduce((s,x)=>s+x.forPago,0),oldest:l[0]?.d.deposited_on||null};
}
function bankView(){
  const B=S.data.bank,m=monthRange(),mes=`${MONTHS[+m.from.slice(5,7)-1]} ${m.from.slice(0,4)}`,a=S.area;
  if(!B?.ok)return card('Depósitos en el banco','',`<div class="cc-empty">${esc(B?.message||NOT_YET)}</div>`);
  const inM=d=>d.deposited_on>=m.from&&d.deposited_on<=m.to;
  const split=new Map(bankSplit().map(x=>[x.d.id,x]));
  const part=x=>a==='todo'?+x.d.amount:a==='isla'?x.isla:x.tienda;
  // en isla o tienda se ven los depósitos con plata de esa área y los que no llevan sobres (sin área)
  const mine=d=>{const x=split.get(d.id);return a==='todo'||!x||x.noEnv||part(x)>0};
  const deps=B.deposits.filter(d=>inM(d)&&mine(d)),live=deps.filter(d=>!d.voided_at).map(d=>split.get(d.id)).filter(Boolean);
  const odd=live.filter(x=>x.loose!==0);
  const noEnv=live.filter(x=>x.noEnv).length;
  const cs=custodyStatus(a),inCust=cs.envs;
  const old=inCust.filter(e=>ageOf(e.receivedDate||e.date)>OLD_DAYS),oldT=old.reduce((s,e)=>s+e.remaining,0);
  const un=islaUnpaid(),unOld=un.oldest&&ageOf(un.oldest)>OLD_DAYS;
  const depT=live.reduce((s,x)=>s+(x.noEnv&&a!=='todo'?0:part(x)),0);
  const depSub=`${live.length} depósito(s) en ${mes}${noEnv&&a!=='todo'?` · ${noEnv} sin sobres (no suman)`:''}`;
  // Saldo de custodia: la barra es lo que sigue en los sobres; la parte rayada ya salió a Brink's sin decir de qué sobres.
  const bar=cs.loose&&cs.inEnv>0?`<span class="cc-cbar" aria-hidden="true"><i style="width:${Math.max(0,cs.inEnv-cs.loose)/cs.inEnv*100}%"></i><i class="out" style="width:${Math.min(cs.loose,cs.inEnv)/cs.inEnv*100}%"></i></span>`:'';
  const oddK=odd.length?kpi('Depósitos que no calzan',`${odd.length}`,'<span class="cc-dl warn">El monto no es la suma de sus sobres</span>','','warn'):'';
  const cards=a==='tienda'?[
      kpi('Sobres de tienda por depositar',money(cs.inEnv),old.length?`<span class="cc-dl warn">! ${old.length} con más de ${OLD_DAYS} días</span>`:`<span class="cc-dl">${inCust.length} sobre(s) en el buzón</span>`,'',old.length?'warn':''),
      kpi('Depositado de tienda en el banco',money(depT),`<span class="cc-dl">${depSub}</span>`),
      kpi('Depósitos que no calzan',`${odd.length}`,odd.length?'<span class="cc-dl warn">El monto no es la suma de sus sobres</span>':'<span class="cc-dl up">✓ Cada depósito calza con sus sobres</span>','',odd.length?'warn':'')]
    :[kpi('En custodia (saldo)',money(cs.balance),`<span class="cc-dl">${esc(custodyParts(cs))}</span>`,bar,cs.balance<0?'crit':''),
      kpi('Brink\'s sin sobres enlazados',money(cs.loose),cs.loose?`<span class="cc-dl warn">${cs.pend.length} transferencia(s) de custodia no dicen qué sobres llevaron</span><button class="cc-btn sm pri cc-kb" data-cc="links">Enlazar sobres</button>`:'<span class="cc-dl up">✓ Cada transferencia a Brink\'s tiene sus sobres</span>','',cs.loose?'warn':'good'),
      kpi(a==='todo'?'Depositado en el banco':'Isla en el banco',money(depT),un.total?`<span class="cc-dl${unOld?' warn':''}">${money(un.total)} sin Pago iTam · el más antiguo del ${dmy(un.oldest)}</span>`:`<span class="cc-dl up">✓ Nada esperando Pago iTam · ${depSub}</span>`,'',unOld?'warn':un.total?'':'good'),oddK];
  const shownCards=cards.filter(Boolean);
  const kp=`<div class="cc-kp${shownCards.length===3?' three':''}">${shownCards.join('')}</div>`;
  const rows=deps.map(d=>{const ls=bankLinksOf(d.id),x=split.get(d.id),s=ls.reduce((t,l)=>t+ +l.amount,0),diff=+d.amount-s;
    const folios=ls.map(l=>S.data.envelopes.find(e=>e.id===l.envelope_id)?.folio).filter(Boolean);
    const chip=d.voided_at?`<small>Anulado: ${esc(d.void_reason||'')}</small>`:!ls.length?'<span class="cc-st warn">Sin sobres</span>':diff===0?'<span class="cc-st good">✓ Calza</span>':`<span class="cc-st warn">${diff>0?'Depósito':'Sobres'} +${money(Math.abs(diff))}</span>`;
    const det=x?[x.isla&&`isla ${money(x.isla)}`,x.tienda&&`tienda ${money(x.tienda)}`,(x.isla||x.noEnv)&&B.pagoOk&&(x.used?`Pago iTam ${money(x.used)}`:'sin Pago iTam')].filter(Boolean).join(' · '):'';
    return `<tr class="${d.voided_at?'void':''}"><td>${dmy(d.deposited_on)}<small>${esc([d.bank,d.reference].filter(Boolean).join(' · '))}</small></td><td class="n"><b>${money(d.amount)}</b></td>
      <td>${folios.length?esc(folios.slice(0,3).join(', '))+(folios.length>3?` y ${folios.length-3} más`:''):'—'}<small>${esc(det)}</small></td><td>${chip}</td>
      <td class="r">${!d.voided_at&&diff>0?`<button class="cc-lnk" data-cc="banklink" data-id="${d.id}">Elegir sobres</button> `:''}${d.photo_path?`<button class="cc-lnk" data-cc="receipt" data-id="${d.id}">Comprobante</button> `:''}${d.voided_at?'':`<button class="cc-lnk dim" data-cc="voidbank" data-id="${d.id}">Anular</button>`}</td></tr>`}).join('');
  const list=deps.length?card(`Depósitos en el banco · ${mes}`,`Cada depósito lleva los sobres que fueron en él (de isla, de tienda o de ambas) y su comprobante.${a==='tienda'?'':' La plata de isla se paga después a iTam desde el banco: márcalo en «¿Qué cubrió el Pago iTam?» de la pestaña Aramco.'}`,
      `<div class="cc-tw"><table class="cc-t"><thead><tr><th>Fecha</th><th class="n">Monto</th><th>Sobres</th><th></th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`,
      '','<button class="cc-btn sm pri" data-cc="bank">＋ Depósito en el banco</button>')
    :`<div class="cc-emp1"><span>Sin depósitos en el banco en ${mes}.</span><button class="cc-btn sm pri" data-cc="bank">＋ Depósito en el banco</button></div>`;
  const pend=inCust.length?card(a==='isla'?'Sobres de isla en el buzón':a==='tienda'?'Sobres de tienda en el buzón':'Sobres en el buzón',
    `${old.length?`${old.length} con más de ${OLD_DAYS} días · ${money(oldT)}. `:''}Del más antiguo al más nuevo.${a==='tienda'?'':' Los de isla pueden ir a Brink\'s o al banco.'}`,
    `<div class="cc-tw"><table class="cc-t cc-ark"><thead><tr><th>Folio</th><th>Persona · jornada</th><th>En el buzón</th><th class="n">Queda</th></tr></thead><tbody>${inCust.slice().sort((p,q)=>(p.receivedDate||p.date)<(q.receivedDate||q.date)?-1:1).map(e=>{const age=ageOf(e.receivedDate||e.date);
      return `<tr><td><b>${esc(e.folio)}</b></td><td>${esc(nameOf(e.employeeId))}<small>${dmy(e.date)}${a==='todo'?` · ${AREA_LABEL[areaOf(e.employeeId)].toLowerCase()}`:''}</small></td><td><span class="cc-st ${age>OLD_DAYS?'warn':'none'}">${age} día${age===1?'':'s'}</span></td><td class="n"><b>${money(e.remaining)}</b></td></tr>`}).join('')}</tbody></table></div>`):'';
  const klap=a==='isla'?'':klapCard();
  const x=S.last,f=x?moneyFlow(x):null,rest=f?Math.max(0,f.expected-f.brinks-f.env-f.adj):0;
  const flow=f&&(f.expected||f.env)?card('Dónde terminó la plata',`Del efectivo esperado en iTam (${esc(periodShort())}) a Brink's, sobres y ajustes; los sobres contados, al banco, a Brink's o en custodia.`,
    side(G().sankey(f),`${esc(periodShort())} · ${AREA_LABEL[a].toLowerCase()}`,[['Esperado iTam',money(f.expected)],...(f.brinks?[['→ Brink\'s',money(f.brinks)]]:[]),['→ Sobres',money(f.env)],
      ...(f.envBank?[['<span class="cc-ind">de esos, al banco</span>',money(f.envBank)]]:[]),...(f.envBrinks?[['<span class="cc-ind">de esos, a Brink\'s</span>',money(f.envBrinks)]]:[]),...(f.envLeft?[['<span class="cc-ind">de esos, en custodia</span>',money(f.envLeft)]]:[]),
      ...(f.adj?[['→ Ajustes',money(f.adj)]]:[]),'-',[rest?'Por resolver':'✓ Todo rendido',money(rest),rest?'crit':'']])):'';
  return `${kp}${flow}${list}${pend&&klap?`<div class="cc-g2">${pend}${klap}</div>`:pend+klap}`;
}
function openBank(){
  const B=S.data.bank;if(!B?.ok){toast(B?.message||NOT_YET);return}
  const lastBank=B.deposits.find(d=>d.bank)?.bank||'';
  layer(`<h3>Depósito en el banco</h3><p>Registra el depósito con su comprobante y marca los sobres que fueron en él, de isla o de tienda: así salen de la custodia de su área y no se pueden usar dos veces. La parte de isla queda lista para respaldar el Pago iTam.</p>
    <div class="cc-fg"><label class="cc-f">Fecha del depósito<input id="ccDate" type="date" class="cc-in" value="${todayOp()}"></label>
      <label class="cc-f">Monto depositado<input id="ccAmt" class="cc-in" inputmode="numeric" autocomplete="off"></label>
      <label class="cc-f">Banco<input id="ccBank" class="cc-in" maxlength="60" value="${esc(lastBank)}"></label>
      <label class="cc-f">N° de comprobante<input id="ccRef" class="cc-in" maxlength="60" autocomplete="off"></label></div>
    <label class="cc-drop sm"><input type="file" id="ccReceipt" accept="image/*,application/pdf"><b>Foto o PDF del comprobante</b><span id="ccReceiptName">Opcional, pero recomendado. Las fotos se achican antes de subirlas.</span></label>
    <h4>Sobres en este depósito</h4><div id="ccBankEnvs"></div>
    <div id="ccBankSum" class="cc-note"></div>
    <label class="cc-f">Observaciones<input id="ccNotes" class="cc-in" maxlength="500"></label>
    ${foot('bank-ok','Registrar depósito')}`,'wide');
  bankEnvs();
}
// pre: Map id→{on} con los sobres que vienen marcados (sugerencia al enlazar un depósito ya registrado).
function bankEnvs(pre){
  const box=$('ccBankEnvs');if(!box)return;
  const date=val('ccDate')||todayOp(),keep=pre instanceof Map?pre:new Map([...box.querySelectorAll('.cc-pk')].map(r=>[r.dataset.id,{on:r.querySelector('input[type=checkbox]').checked,amt:r.querySelector('input[inputmode]').value}]));
  const envs=envelopesInCustody('todo').filter(e=>e.date<=date).sort((a,b)=>(a.receivedDate||a.date)<(b.receivedDate||b.date)?-1:1);
  // primero el área que se está mirando
  const order=S.area==='tienda'?['tienda','isla']:['isla','tienda'];
  const groups=order.map(k=>[k,envs.filter(e=>areaOf(e.employeeId)===k)]).filter(([,l])=>l.length);
  box.innerHTML=groups.length?groups.map(([k,l])=>`<p class="cc-pkh">Sobres de ${AREA_LABEL[k].toLowerCase()}</p><div class="cc-pks">${l.map(e=>{const c=keep.get(e.id);return `<label class="cc-pk" data-id="${e.id}" data-left="${e.remaining}" data-area="${k}"><input type="checkbox" ${c?.on?'checked':''}>
      <span><b>${esc(e.folio)}</b><small>${esc(nameOf(e.employeeId))} · jornada ${dmy(e.date)}</small></span>
      <input class="cc-in sm" inputmode="numeric" value="${c&&c.amt!=null?c.amt:e.remaining}" aria-label="Monto del sobre ${esc(e.folio)}"></label>`}).join('')}</div>`).join('')
    :'<div class="cc-mini">No hay sobres en custodia de jornadas hasta esa fecha. Puedes registrar el depósito igual y anotar de qué es.</div>';
  bankSum();
}
function bankPicked(){
  return [...document.querySelectorAll('#ccBankEnvs .cc-pk')].filter(r=>r.querySelector('input[type=checkbox]').checked)
    .map(r=>({envelope_id:r.dataset.id,area:r.dataset.area,left:+r.dataset.left,amount:Number(String(r.querySelector('input[inputmode]').value).replace(/[.$\s]/g,''))}));
}
function bankSum(){
  const box=$('ccBankSum');if(!box)return;
  const p=bankPicked(),s=p.reduce((a,x)=>a+(x.amount||0),0),amt=num('ccAmt');
  if(!p.length){box.className='cc-note';box.textContent=amt?'Sin sobres marcados: el depósito quedará «sin sobres» para revisar.':'Marca los sobres que fueron en el depósito.';return}
  const d=amt==null?null:amt-s;
  box.className=`cc-note ${d===0?'good':'warn'}`;
  const by=k=>p.filter(x=>x.area===k).reduce((a,x)=>a+(x.amount||0),0),si=by('isla'),st=by('tienda');
  box.textContent=`${p.length} sobre(s) por ${money(s)}${si&&st?` (isla ${money(si)} · tienda ${money(st)})`:si?' de isla':' de tienda'}.${d==null?'':d===0?' ✓ Calza con el monto depositado.':` No calza: el depósito tiene ${money(Math.abs(d))} ${d>0?'más':'menos'} que los sobres.`}`;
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
/* Sobres de un depósito ya registrado «sin sobres» (o con menos sobres que su monto): se sugieren los sobres en custodia
   que suman justo lo que falta; se confirma a mano. Necesita cash_bank_deposit_link (migración cash_banco_enlazar). */
function openBankLink(id){
  const d=(S.data.bank?.deposits||[]).find(x=>x.id===id);if(!d||d.voided_at)return;
  const x=bankSplit().find(s=>s.d.id===id),have=x?x.isla+x.tienda:0,missing=+d.amount-have;
  if(!(missing>0)){toast('Ese depósito ya tiene sobres por todo su monto.');return}
  const sug=C().suggestBankEnvelopes(envelopesInCustody('todo'),missing,d.deposited_on);
  layer(`<h3>Sobres del depósito del ${dmy(d.deposited_on)} · ${money(d.amount)}</h3>
    <p>Marca los sobres que fueron en este depósito: salen de la custodia de su área y no se pueden usar dos veces. ${have?`Ya tiene ${money(have)} en sobres; f`:'F'}altan ${money(missing)}.</p>
    ${sug?`<div class="cc-note good">✓ Estos ${sug.ids.length} sobre(s) suman justo ${money(missing)} y vienen marcados. Revisa los folios antes de enlazar.</div>`
      :`<div class="cc-note warn">Ningún grupo de sobres en custodia suma justo ${money(missing)}. Márcalos a mano o deja el depósito sin sobres.</div>`}
    ${x?.used?`<p class="cc-mini">Este depósito ya respalda ${money(x.used)} de Pago iTam: la parte de isla tiene que seguir alcanzando para eso.</p>`:''}
    <input type="hidden" id="ccDate" value="${d.deposited_on}"><input type="hidden" id="ccAmt" value="${missing}"><input type="hidden" id="ccId" value="${d.id}">
    <h4>Sobres en custodia hasta el ${dmy(d.deposited_on)}</h4><div id="ccBankEnvs"></div>
    <div id="ccBankSum" class="cc-note"></div>
    ${foot('banklink-ok','Enlazar sobres')}`,'wide');
  bankEnvs(sug?new Map(sug.ids.map(i=>[i,{on:true}])):new Map());
}
function saveBankLink(){
  const id=val('ccId'),picked=bankPicked();
  if(!picked.length)return err('Marca los sobres que fueron en el depósito.');
  if(picked.some(x=>!(x.amount>0)))return err('Cada sobre marcado necesita un monto mayor que cero.');
  const over=picked.find(x=>x.amount>x.left);
  if(over)return err(`Al sobre ${S.data.envelopes.find(e=>e.id===over.envelope_id)?.folio||''} le quedan ${money(over.left)}.`);
  const x=bankSplit().find(s=>s.d.id===id),by=k=>picked.filter(p=>p.area===k).reduce((s,p)=>s+p.amount,0);
  if(x?.used&&x.isla+by('isla')<x.used)
    return err(`Este depósito ya respalda ${money(x.used)} de Pago iTam y con estos sobres la parte de isla queda en ${money(x.isla+by('isla'))}. Anula primero esa explicación en la pestaña Aramco.`);
  run(async()=>{
    try{await rpc('cash_bank_deposit_link',{p_company_id:companyId(),p_deposit_id:id,p_links:picked.map(p=>({envelope_id:p.envelope_id,amount:p.amount}))})}
    catch(e){if(e.code==='unavailable')throw new Error('Para enlazar sobres a un depósito ya registrado falta aplicar en Supabase la migración «cash_banco_enlazar». Lo demás sigue funcionando.');throw e}
  },'Sobres enlazados al depósito.');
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

return {loadBank,loadKlap,RECEIPT_BUCKET,bankLinksOf,bankedOf,OLD_DAYS,ageOf,islaUnpaid,bankView,openBank,bankEnvs,bankPicked,bankSum,openBankLink,saveBankLink,
  receiptBlob,saveBank,openReceipt,klapCard};
};
})();
