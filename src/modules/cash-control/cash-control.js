(function(){
'use strict';

/* Centro de Control de Efectivo (Finanzas → Control de efectivo, solo administrador).
   Datos en Supabase (tablas cash_*), escritos solo con las funciones del servidor; cálculo en cash-calc.js;
   lectura de archivos en cash-import.js; gráficos en cash-charts.js. Muestra solo datos importados: sin datos,
   cada bloque dice «Sin información». Los registros antiguos de «Depósitos y arqueo» siguen abajo, solo lectura. */

const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const C=()=>window.CashCalc,I=()=>window.CashImport,G=()=>window.CashCharts;
const money=n=>(n<0?'-$':'$')+Math.abs(Math.round(Number(n)||0)).toLocaleString('es-CL');
const toast=t=>{if(typeof window.showToast==='function')window.showToast(t)};
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const userName=()=>window.AuthContext?.get?.()?.displayName||'Administración';
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const pad=n=>String(n).padStart(2,'0');
const dmy=iso=>iso?String(iso).slice(0,10).split('-').reverse().join('-'):'—';
const hm=ts=>ts?String(ts).slice(11,16):'';
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const SHEETJS_URL='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
// Huella del archivo: el navegador no lo ejecuta si el CDN entrega otro.
const SHEETJS_SRI='sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw';
const MAX_BYTES=8*1024*1024;
const KIND_LABEL={trabajadora:'Trabajadora',custodia:'Transferencia de custodia',otro:'No es venta de isla',sin_atribuir:'Sin atribuir'};
const ENV_LABEL={recibido:'Recibido',verificado:'Verificado',observado:'Observado',anulado:'Anulado'};
const MESSAGES={forbidden:'Solo el administrador puede hacer esto.',day_closed:'La jornada está cerrada. Reábrela con un motivo para cambiarla.'};

function nowLocal(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`}
const todayOp=()=>C().operationalDateOf(nowLocal());

const S={area:(()=>{try{const v=localStorage.getItem('cc.area');return ['isla','tienda','todo'].includes(v)?v:'isla'}catch(e){return 'isla'}})(),tab:'resumen',trendDays:30,showAlerts:false,status:'idle',mode:'day',date:null,shift:'',message:'',loading:false,busy:false,data:null,sort:{},layer:null,imp:null,showTx:false,showEnv:false,openWorker:null,cross:'efectivo',morning:null,audf:'todo'};

/* Secciones en archivos propios (cash-control-aramco.js, -banco.js, -hoy.js, -importar.js y -ficha.js, que se cargan antes que
   este): sus funciones se asignan al final, en «partes». */
let piDepSum,loadAramco,aramcoView,loadPago,openPago,piToggle,piUse,savePago,voidPago,saveVoidPago,loadBank,loadKlap,
  bankedOf,bankView,openBank,bankEnvs,bankSum,saveBank,openBankLink,saveBankLink,openReceipt,loadMorningSafe,morningRetry,morningDone,
  morning,openImport,readImport,renderImport,saveImport,openIdentify,saveIdentify;

/* ------------------------------------------------------------------ servidor */
function toError(error){
  const raw=String(error?.message||'');
  if(raw.startsWith('inv:')){const code=raw.slice(4);const e=new Error(error.hint||MESSAGES[code]||'No se pudo completar la operación.');e.code=code;return e}
  if(['PGRST202','PGRST205','42P01','42883'].includes(error?.code)){const e=new Error('El control de efectivo todavía no está habilitado en el servidor.');e.code='unavailable';return e}
  if(/Failed to fetch|NetworkError|Load failed/i.test(raw)||navigator.onLine===false){const e=new Error('Sin conexión. Revisa tu internet e inténtalo de nuevo.');e.code='network';return e}
  return error instanceof Error?error:new Error('No se pudo completar la operación.');
}
async function rpc(name,args){
  let r;try{r=await client().rpc(name,args)}catch(e){throw toError(e)}
  if(r.error)throw toError(r.error);
  return r.data;
}
async function q(builder){const r=await builder;if(r.error)throw toError(r.error);return r.data||[]}
/* El servidor entrega como máximo 1.000 filas por consulta y corta el resto sin avisar. Lo que puede pasar de eso se
   pide por tramos: primero cuenta cuántas filas hay y después pide hasta tenerlas todas. make(opts) arma la consulta
   con un orden estable (termina en id) y pasa opts a select(). Si no logra leerlas todas, falla con un mensaje en
   vez de mostrar un total incompleto. */
const PAGE=1000,MAX_ROWS=200000;
async function pages(make){
  const first=await make({count:'exact'}).range(0,PAGE-1);
  if(first.error)throw toError(first.error);
  let out=first.data||[];
  const total=Number.isFinite(first.count)?first.count:out.length;
  if(total>MAX_ROWS){const e=new Error('Hay demasiados registros para mostrarlos. Elige un período más corto.');e.code='too_many';throw e}
  while(out.length<total){
    const r=await make().range(out.length,out.length+PAGE-1);
    if(r.error)throw toError(r.error);
    if(!r.data||!r.data.length)break;
    out=out.concat(r.data);
  }
  if(out.length<total){const e=new Error('No se alcanzaron a leer todos los registros. Recarga la página.');e.code='partial';throw e}
  return out;
}

/* ------------------------------------------------------------------ período */
function range(mode=S.mode,date=S.date){
  if(mode==='day')return {from:date,to:date};
  if(mode==='week'){const n=C().dayNum(date),dow=(new Date(n*864e5).getUTCDay()+6)%7;return {from:C().isoOf(n-dow),to:C().isoOf(n-dow+6)}}
  const y=+date.slice(0,4),m=+date.slice(5,7),last=new Date(Date.UTC(y,m,0)).getUTCDate();
  return {from:`${date.slice(0,7)}-01`,to:`${date.slice(0,7)}-${pad(last)}`};
}
function prevRange(r){const len=C().dayNum(r.to)-C().dayNum(r.from)+1;return {from:C().addDays(r.from,-len),to:C().addDays(r.from,-1)}}
const monthRange=()=>range('month',S.date);
// Ventana de análisis: últimos 7, 30 o 90 días hasta el fin del período mirado.
const TREND_MAX=90;
const trendRange=(days=S.trendDays)=>{const r=range();return {from:C().addDays(r.to,-(days-1)),to:r.to}};
function periodLabel(){
  const r=range();
  if(S.mode==='day')return `Jornada del ${dmy(r.from)}`;
  if(S.mode==='week')return `Semana del ${dmy(r.from)} al ${dmy(r.to)}`;
  return `${MONTHS[+S.date.slice(5,7)-1]} ${S.date.slice(0,4)}`.replace(/^./,c=>c.toUpperCase());
}
/* Rótulo corto para el celular: «Mié 9 dic», «7–13 dic», «Diciembre 2026». */
function periodShort(){
  const r=range(),mon=iso=>MONTHS[+iso.slice(5,7)-1].slice(0,3),d=iso=>+iso.slice(8,10);
  if(S.mode==='day')return `${['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'][new Date(r.from+'T12:00:00Z').getUTCDay()]} ${d(r.from)} ${mon(r.from)}`;
  if(S.mode==='week')return r.from.slice(5,7)===r.to.slice(5,7)?`${d(r.from)}–${d(r.to)} ${mon(r.to)}`:`${d(r.from)} ${mon(r.from)} – ${d(r.to)} ${mon(r.to)}`;
  return periodLabel();
}
function shiftPeriod(k){
  if(S.mode==='day')S.date=C().addDays(S.date,k);
  else if(S.mode==='week')S.date=C().addDays(S.date,7*k);
  else{const y=+S.date.slice(0,4),m=+S.date.slice(5,7)-1+k,d=new Date(Date.UTC(y,m,1));S.date=`${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-01`}
  load();
}

/* ------------------------------------------------------------------ personas */
const employees=()=>(window.state?.employees||[]).filter(e=>e&&e.id);
const activeEmployees=()=>employees().filter(e=>e.active!==false).sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
function nameOf(id){
  if(!id)return 'Sin identificar';
  if(id==='@custodia')return 'Administración (custodia)';
  if(id==='@otro')return 'No es venta de isla';
  return employees().find(e=>e.id===id)?.name||`Trabajadora ${id}`;
}
const people=()=>employees().map(e=>({id:e.id,name:e.name,rut:e.rut}));
/* Isla o tienda según el área de la persona en ShiftControl. Sin persona o sin área: isla (Brink's es solo de isla). */
function areaOf(id){const e=id?employees().find(x=>x.id===id):null;return /tienda/i.test(String(e?.area||''))?'tienda':'isla'}
const inArea=(id,a=S.area)=>a==='todo'||areaOf(id)===a;
const AREA_LABEL={isla:'Isla',tienda:'Tienda',todo:'Todo'};
function withArea(a,fn){const prev=S.area;S.area=a;try{return fn()}finally{S.area=prev}}
const planned=id=>C().plannedShifts(window.state?.plans||[],id);
// Horas de los otros depósitos Brink's guardados de la persona (para el depósito al salir del turno).
const depositTimes=(id,except)=>id?S.data.txs.filter(t=>t.employee_id===id&&t.kind==='trabajadora'&&t.id!==except).map(t=>String(t.started_at).slice(0,19)):[];
function aliases(){return (S.data?.aliases||[]).filter(a=>a.active).map(a=>({source:a.source,key:a.key,employeeId:a.employee_id}))}

/* ------------------------------------------------------------------ carga */
async function load(){
  const company=companyId();
  if(!company||!client()||!window.CashCalc||partsError){S.status='idle';render();return}
  // Si se cambia de período antes de que termine una carga, gana la última: la anterior se descarta al llegar.
  const seq=S.seq=(S.seq||0)+1,stale=()=>seq!==S.seq;
  S.loading=true;S.message='';render();
  const r=range(),p=prevRange(r),m=monthRange();
  const from=[p.from,m.from,trendRange(TREND_MAX).from].sort()[0],to=[r.to,m.to].sort().pop();
  const db=client(),eq=(t,o,cols='*')=>db.from(t).select(cols,o).eq('company_id',company);
  // Aramco, banco, Klap, Pago iTam y «Para hoy» no dependen de lo demás: se piden a la vez (cada uno maneja sus errores).
  const extra=Promise.all([loadAramco(m),loadBank(),loadKlap(m),loadPago(m),loadMorningSafe()]);
  try{
    // Sobres, custodia y enlaces se cargan completos (la custodia es un saldo que arrastra todo lo anterior).
    const [itamImps,txs,custodyTx,envelopes,moves,links,adjustments,days,aliasRows,recent,audit]=await Promise.all([
      pages(o=>eq('cash_imports',o,'id, operational_date, closure').eq('kind','itam').is('voided_at',null).gte('operational_date',from).lte('operational_date',to).order('id')),
      pages(o=>eq('cash_brinks_tx',o).is('voided_at',null).gte('operational_date',from).lte('operational_date',to).order('started_at').order('id')),
      pages(o=>eq('cash_brinks_tx',o,'id, tx_id, amount, operational_date, started_at, user_name').eq('kind','custodia').is('voided_at',null).order('id')),
      pages(o=>eq('cash_envelopes',o).order('operational_date').order('id')),
      pages(o=>eq('cash_custody_moves',o).is('voided_at',null).order('moved_on').order('id')),
      pages(o=>eq('cash_custody_links',o).is('voided_at',null).order('id')),
      pages(o=>eq('cash_adjustments',o).gte('operational_date',from).lte('operational_date',to).order('requested_at').order('id')),
      pages(o=>eq('cash_days',o).gte('operational_date',from).lte('operational_date',to).order('id')),
      pages(o=>eq('cash_aliases',o).order('id')),
      q(eq('cash_imports').order('created_at',{ascending:false}).limit(30)),
      q(db.from('inv_audit').select('at, user_name, action, details').eq('company_id',company).like('action','cash.%').order('at',{ascending:false}).limit(40))
    ]);
    const ids=itamImps.map(i=>i.id);
    const parts=[];for(let i=0;i<ids.length;i+=100)parts.push(ids.slice(i,i+100));
    const lines=(await Promise.all(parts.map(part=>pages(o=>eq('cash_itam_lines',o).in('import_id',part).order('id'))))).flat();
    const [aramco,bank,klap,pago,morningData]=await extra;
    if(stale())return;
    S.data={itamImps,lines,txs,custodyTx,envelopes,moves,links,adjustments,days,aliases:aliasRows,recent,audit,from,to,aramco,bank,klap,pago};
    S.morning=morningData;
    S.status='ready';
    X.clearWorkerCache?.();
    // La ficha y Faltantes de caja vuelven a leer el mes cuando cambian los datos de aquí.
    window.dispatchEvent(new CustomEvent('cashcontrol:data'));
  }catch(e){if(stale())return;S.status=e.code==='unavailable'?'unavailable':'error';S.message=e.message}
  finally{if(!stale()){S.loading=false;render()}}
  if(stale())return;
  if(S.linksAfterImport&&S.status==='ready'){S.linksAfterImport=false;if(pendingTransfers().length)openLinks(true)}
}

/* ------------------------------------------------------------------ cálculo */
function calcInput(r){
  const d=S.data,inR=x=>x>=r.from&&x<=r.to;
  return {
    itam:d.lines.filter(l=>inR(l.operational_date)&&inArea(l.employee_id)).map(l=>({date:l.operational_date,employeeId:l.employee_id,worker:l.worker_name,method:l.method,sales:+l.sales,cash:+l.cash})),
    itamDays:d.itamImps.map(i=>i.operational_date).filter(inR),
    brinks:d.txs.filter(t=>inR(t.operational_date)&&S.area!=='tienda').map(t=>({txId:t.id,amount:+t.amount,date:t.operational_date,shift:t.shift,employeeId:t.employee_id,kind:t.kind})),
    envelopes:d.envelopes.filter(e=>inR(e.operational_date)&&inArea(e.employee_id)).map(e=>({id:e.id,employeeId:e.employee_id,date:e.operational_date,shift:e.shift,declared:+e.declared,
      counted:e.counted==null?null:+e.counted,status:e.status==='observado'?'verificado':e.status})),
    adjustments:d.adjustments.filter(a=>inR(a.operational_date)&&inArea(a.employee_id)).map(a=>({id:a.id,employeeId:a.employee_id,date:a.operational_date,amount:+a.amount,status:a.status})),
    period:{from:r.from,to:r.to,closed:r.to<todayOp()}
  };
}
const storedDay=date=>S.data.days.find(d=>d.operational_date===date)?.status||null;
function dayRows(m=monthRange()){
  const out=[];
  for(let n=C().dayNum(m.from);n<=C().dayNum(m.to);n++){
    const date=C().isoOf(n),res=C().reconcile(calcInput({from:date,to:date}));
    const state=C().dayState(storedDay(date),res.status);
    out.push({date,state,label:C().DAY_LABEL[state],noItam:state!=='sin_informacion'&&res.missingDays.length>0,difference:res.totals.expected-res.totals.identified-res.totals.envelopesVerified-res.totals.adjustments,res});
  }
  return out;
}
/* Custodia: isla sale por transferencias a Brink's y por depósitos en el banco; tienda, por depósitos en el banco. De
   cada depósito cuenta lo que salió de los sobres del área mirada (un mismo depósito puede llevar sobres de isla y de
   tienda); si el depósito no calza con sus sobres, esa diferencia se muestra aparte. */
function custodyCalc(){
  const d=S.data,isla=S.area!=='tienda';
  const bank=d.bank?.ok?d.bank:{deposits:[],links:[]};
  const envs=d.envelopes.filter(e=>inArea(e.employee_id)),envIn=new Set(envs.map(e=>e.id));
  const bLinks=bank.links.filter(l=>envIn.has(l.envelope_id));
  const bankOut=bank.deposits.filter(x=>!x.voided_at).map(x=>({txId:'bank:'+x.id,date:x.deposited_on,amount:bLinks.filter(l=>l.deposit_id===x.id).reduce((s,l)=>s+ +l.amount,0)})).filter(t=>t.amount>0);
  return C().custody({
    moves:(isla?d.moves:[]).map(m=>({id:m.id,date:m.moved_on,type:m.kind,amount:+m.amount})),
    envelopes:envs.map(e=>({id:e.id,date:e.operational_date,receivedDate:e.received_on,declared:+e.declared,counted:e.counted==null?null:+e.counted,status:e.status})),
    transfers:(isla?d.custodyTx:[]).map(t=>({txId:t.id,date:t.operational_date,amount:+t.amount})).concat(bankOut),
    links:(isla?d.links:[]).map(l=>({txId:l.brinks_tx,envelopeId:l.envelope_id,amount:+l.amount}))
      .concat(bLinks.map(l=>({txId:'bank:'+l.deposit_id,envelopeId:l.envelope_id,amount:+l.amount})))
  });
}
/* Cada depósito vigente en el banco, separado por área según la persona de cada sobre: isla, tienda y lo que no viene
   de sobres. Lo de isla se paga después a iTam desde el banco: forPago es lo que todavía puede respaldar un Pago iTam
   (la parte de isla, o todo el depósito si no lleva sobres) menos lo ya usado. */
function bankSplit(){
  const B=S.data?.bank;if(!B?.ok)return [];
  const envArea=new Map(S.data.envelopes.map(e=>[e.id,areaOf(e.employee_id)]));
  const used=new Map();(B.pago||[]).forEach(i=>used.set(i.bank_deposit_id,(used.get(i.bank_deposit_id)||0)+ +i.amount));
  return B.deposits.filter(d=>!d.voided_at).map(d=>{
    let isla=0,tienda=0;
    B.links.filter(l=>l.deposit_id===d.id).forEach(l=>{if(envArea.get(l.envelope_id)==='tienda')tienda+= +l.amount;else isla+= +l.amount});
    const loose=+d.amount-isla-tienda,u=used.get(d.id)||0,base=isla||tienda?isla:+d.amount;
    return {d,isla,tienda,loose,used:u,forPago:Math.max(0,base-u),noEnv:!isla&&!tienda};
  });
}
function compute(){
  const r=range(),p=prevRange(r);
  const res=C().reconcile(calcInput(r)),prev=C().reconcile(calcInput(p));
  const cust=custodyCalc();
  const balAt=date=>{let b=0;cust.series.forEach(s=>{if(s.date<=date)b=s.balance});return b};
  let state;
  if(S.mode==='day')state=C().dayState(storedDay(r.from),res.status);
  else state=res.status==='sin_informacion'?'sin_informacion':res.status==='cuadrada'?'cuadrada':'pendiente';
  return {r,p,res,prev,cust,days:dayRows(),custodyNow:balAt(r.to),custodyPrev:balAt(p.to),state};
}

/* ------------------------------------------------------------------ vista */
function delta(cur,prev,{invert=false,pct=false,isMoney=true}={}){
  if(!prev)return '';
  const d=cur-prev;
  if(Math.abs(d)<(pct?0.05:1))return '<span class="cc-dl">= Igual que el período anterior</span>';
  const up=d>0,good=invert?!up:up;
  const rel=!pct&&Math.sign(cur)===Math.sign(prev)&&Math.abs(d/prev)<10?` (${Math.round(Math.abs(d/prev)*100)} %)`:'';
  const amount=pct?`${Math.abs(d).toLocaleString('es-CL',{maximumFractionDigits:1})} pts`:isMoney?money(Math.abs(d)):Math.abs(d).toLocaleString('es-CL');
  return `<span class="cc-dl ${good?'up':'down'}">${up?'▲':'▼'} ${amount}${rel} vs período anterior</span>`;
}
function kpi(label,value,sub,extra='',tone=''){return `<article class="cc-k ${tone}"><small>${label}</small><b>${value}</b>${extra}${sub}</article>`}
function stateChip(state){
  const [cls,ic]=G().DAY_IC[state]||G().DAY_IC.pendiente;
  return `<span class="cc-st ${cls}">${ic} ${esc(C().DAY_LABEL[state]||state)}</span>`;
}
function head(x){
  const r=x?x.r:range();
  const day=S.mode==='day'&&x;
  const stored=day?storedDay(r.from):null;
  const dayActs=!day?'':stored==='cerrada'
    ?`<button class="cc-btn" data-cc="reopen">Reabrir jornada</button>`
    :`${stored==='en_revision'?'<button class="cc-btn" data-cc="unreview">Quitar «En revisión»</button>':'<button class="cc-btn" data-cc="review">Marcar en revisión</button>'}<button class="cc-btn cc-om" data-cc="close">Cerrar jornada</button>`;
  const menu=day?`<details class="cc-mm"><summary class="cc-btn ic" aria-label="Acciones de la jornada" title="Acciones de la jornada">⋯</summary><div class="cc-mmp">${dayActs}</div></details>`:'';
  const closeBtn=day&&stored!=='cerrada'?'<button class="cc-btn cc-od" data-cc="close">Cerrar jornada</button>':'';
  return `<div class="cc-nav cc-bar">
    <h2 class="cc-bt">Control de efectivo</h2>
    <div class="cc-seg cc-area" role="group" aria-label="Área">${['isla','tienda','todo'].map(k=>`<button class="${S.area===k?'on':''}" data-cc="area" data-area="${k}" aria-pressed="${S.area===k}">${AREA_LABEL[k]}</button>`).join('')}</div>
    <div class="cc-seg" role="group" aria-label="Período">${[['day','Día'],['week','Semana'],['month','Mes']].map(([k,l])=>`<button class="${S.mode===k?'on':''}" data-cc="mode" data-mode="${k}" aria-pressed="${S.mode===k}">${l}</button>`).join('')}</div>
    <div class="cc-step"><button class="cc-btn ic" data-cc="prev" aria-label="Período anterior">‹</button>
      <input type="date" class="cc-in" data-cc="date" value="${esc(S.date)}" aria-label="Fecha">
      <button class="cc-btn ic" data-cc="next" aria-label="Período siguiente">›</button>
      <button class="cc-btn" data-cc="today">Hoy</button></div>
    <div class="cc-pl"><b><span class="cc-od">${esc(periodLabel())}</span><span class="cc-om">${esc(periodShort())}</span></b>${x?stateChip(x.state):''}</div>
    <div class="cc-acts cc-imp">
      <button class="cc-btn" data-cc="import" data-kind="itam"><span aria-hidden="true">↥ </span>iTam</button>
      <button class="cc-btn" data-cc="import" data-kind="brinks"><span aria-hidden="true">↥ </span>Brink's</button>
      <button class="cc-btn pri" data-cc="envelope">＋ Sobre</button>
      ${closeBtn}</div>${menu}
  </div>`;
}
function alerts(x){
  const list=[];
  const {res,cust}=x;
  res.pending.forEach(t=>list.push(['warn',t]));
  const unident=[...new Set(S.data.lines.filter(l=>S.area!=='tienda'&&l.operational_date>=x.r.from&&l.operational_date<=x.r.to&&!l.employee_id&&+l.cash).map(l=>l.worker_name))];
  if(unident.length)list.push(['warn',`Sin identificar en iTam: ${unident.slice(0,4).map(esc).join(', ')}${unident.length>4?'…':''}. Identifícalas desde la tabla de importaciones.`]);
  const envWait=S.data.envelopes.filter(e=>e.status==='recibido'&&inArea(e.employee_id)&&e.operational_date>=x.r.from&&e.operational_date<=x.r.to);
  if(envWait.length)list.push(['warn',`${envWait.length} sobre(s) sin contar por ${money(envWait.reduce((s,e)=>s+ +e.declared,0))}.`]);
  const pendAdj=S.data.adjustments.filter(a=>a.status==='pendiente'&&inArea(a.employee_id)&&a.operational_date>=x.r.from&&a.operational_date<=x.r.to);
  if(pendAdj.length)list.push(['warn',`${pendAdj.length} ajuste(s) esperan aprobación.`]);
  const OLD_DAYS=3,old=envelopesInCustody().filter(e=>C().dayNum(todayOp())-C().dayNum(e.date)>OLD_DAYS).sort((a,b)=>a.date<b.date?-1:1);
  if(old.length)list.push(['warn',`${old.length} sobre(s) llevan más de ${OLD_DAYS} días en custodia sin depositar por ${money(old.reduce((s,e)=>s+e.remaining,0))} (el más antiguo: ${esc(old[0].folio)}, jornada ${dmy(old[0].date)}).`]);
  const pt=S.area==='tienda'?[]:pendingTransfers();
  if(pt.length){const sug=suggestions(pt),hits=pt.filter(t=>sug[t.id].envelopeId).length;
    list.push(['warn',`${pt.length} depósito(s) de custodia sin sobres enlazados por ${money(pt.reduce((s,t)=>s+t.remaining,0))}${hits?` · ${hits} calzan con un sobre`:''}. <button class="cc-lnk" data-cc="links">Enlazar sobres</button>`])}
  cust.errors.forEach(t=>list.push(['crit',t]));
  const odd=S.data.txs.filter(t=>t.kind==='trabajadora'&&t.operational_date>=x.r.from&&t.operational_date<=x.r.to).filter(t=>{
    const pl=planned(t.employee_id);if(!pl.length)return false;
    return C().assignShift(String(t.started_at).slice(0,19),pl,{others:depositTimes(t.employee_id,t.id)}).how!=='plan';
  });
  const early=misassigned();
  if(early.length){const t=early[0];
    list.push(['warn',`${early.length} depósito(s) quedaron en un turno que todavía no empezaba a la hora del depósito (por ejemplo ${esc(t.user_name)}, ${dmy(t.started_at)} ${hm(t.started_at)} quedó en jornada ${dmy(t.operational_date)} turno ${esc(t.shift)}). <button class="cc-lnk" data-cc="refix" data-id="${t.id}">Corregir</button>`])}
  if(odd.length)list.push(['info',`${odd.length} depósito(s) no coinciden con el turno planificado de la persona. Es solo un aviso para revisar; no indica una falta laboral.`]);
  if(!list.length)return '';
  const icon={warn:'!',crit:'▲',info:'i'};
  list.sort((a,b)=>(a[0]==='crit'?0:a[0]==='warn'?1:2)-(b[0]==='crit'?0:b[0]==='warn'?1:2));
  const shown=S.showAlerts?list:list.slice(0,3);
  const plain=list[0][1].replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim();
  // En el celular, cerrado, se ve solo una línea: cantidad + primer aviso.
  return `<div class="cc-alerts${S.showAlerts?' open':''}" role="status"><button class="cc-alsum" data-cc="alertsm" aria-label="Ver los ${list.length} avisos"><span class="cc-badge ${list[0][0]}">${list.length}</span><span class="t">${plain}</span><b>Ver ›</b></button><div class="cc-alh"><b>Para revisar</b><span class="cc-badge">${list.length}</span></div>${shown.map(([t,m])=>`<div class="cc-al ${t}"><span>${icon[t]}</span><p>${m}</p></div>`).join('')}
    ${list.length>3?`<button class="cc-lnk" data-cc="alerts">${S.showAlerts?'Ver menos':`Ver ${list.length-3} más`}</button>`:''}</div>`;
}
function kpis(x){
  const t=x.res.totals,pt=x.prev.totals;
  const envN=S.data.envelopes.filter(e=>e.status!=='anulado'&&inArea(e.employee_id)&&e.operational_date>=x.r.from&&e.operational_date<=x.r.to).length;
  const inCust=envelopesInCustody().length;
  if(S.area==='tienda')return `<div class="cc-kp">
    ${kpi('Sobres verificados',money(t.envelopesVerified),`<span class="cc-dl">${envN} sobre(s) de tienda en el período</span>${delta(t.envelopesVerified,pt.envelopesVerified)}`)}
    ${kpi('Sin contar',money(t.envelopesPending),t.envelopesPending?'<span class="cc-dl warn">Sobres recibidos que falta contar</span>':'<span class="cc-dl up">✓ Todo contado</span>','',t.envelopesPending?'warn':'')}
    ${kpi('Por depositar en el banco',money(x.custodyNow),`<span class="cc-dl">${inCust} sobre(s) de tienda en el buzón</span>`)}
    ${kpi('Ajustes aprobados',money(t.adjustments),'<span class="cc-dl">Con documento de respaldo</span>')}
  </div>`;
  return `<div class="cc-kp">
    ${kpi('Certificado Brink\'s',money(t.brinksTotal),`<span class="cc-dl">Identificado ${money(t.identified)}</span>${delta(t.brinksTotal,pt.brinksTotal)}`)}
    ${kpi('Por atribuir',money(t.unattributed),t.unattributed?'<span class="cc-dl warn">Depósitos sin dueño asignado</span>':'<span class="cc-dl up">✓ Todo atribuido</span>','',t.unattributed?'warn':'')}
    ${kpi('Sobres del buzón',money(t.envelopesVerified),t.envelopesPending?`<span class="cc-dl warn">${money(t.envelopesPending)} sin contar</span>`:`<span class="cc-dl">${envN} sobre(s) en el período</span>`)}
    ${kpi('Saldo en custodia',money(x.custodyNow),`<span class="cc-dl">${inCust} sobre(s) por depositar</span>${delta(x.custodyNow,x.custodyPrev)}`,'',x.custodyNow<0?'crit':'')}
  </div>`;
}
const finalDay=x=>x.state==='cerrada'||x.state==='cuadrada';
const signOf=v=>v>0?'▲':v<0?'▼':'=';
/* Diferencia acumulada día a día (las jornadas sin información repiten el valor anterior). */
function cumulative(days){
  let cum=null;
  const counts=x=>x.state!=='sin_informacion'&&!x.noItam;   // sin reporte iTam no hay esperado: no es sobra
  const pts=days.map(x=>{if(counts(x))cum=(cum||0)+x.difference;
    return {date:x.date,v:{c:cum},note:x.state==='sin_informacion'?'sin información':x.noItam?'falta el reporte iTam: no se suma':`${x.label}${finalDay(x)?'':' (preliminar)'} · del día ${money(x.difference)}`}});
  const info=days.filter(counts),total=cum||0;
  return {pts,total,n:info.length,avg:info.length?Math.round(total/info.length):0,pre:info.filter(x=>!finalDay(x)).length};
}
function cumulativeHead(c){
  return G().stockHead({label:`Acumulado en ${c.n} jornada(s)`,value:money(c.total),change:`${signOf(c.total)} ${c.total>0?'Falta':c.total<0?'Sobra':'Cuadra'} · ${money(c.avg)} por jornada`,
    tone:c.total>0?'crit':c.total<0?'warn':'good',sub:c.pre?`${c.pre} jornada(s) sin cerrar: cifra preliminar`:''});
}
const narrowView=()=>!!window.matchMedia?.('(max-width:640px)').matches;
/* % rendido de cada jornada (null si no hay reporte iTam). */
const pctPoints=days=>days.map(d=>{const t=d.res.totals,has=d.state!=='sin_informacion'&&!d.noItam&&t.expected>0;
  return {date:d.date,p:has?(t.identified+t.envelopesVerified+t.adjustments)/t.expected:null,note:has?`${d.label}${finalDay(d)?'':' (preliminar)'}`:d.noItam?'falta el reporte iTam':'sin información'}});
/* Efectivo de iTam sin persona identificada en el período: se cuenta como isla, así que si es de la tienda infla lo
   por resolver de isla. Se dice al lado de la cifra, con el botón para identificar. */
function unidentChip(x){
  if(S.area==='tienda')return '';
  const ls=S.data.lines.filter(l=>!l.employee_id&&+l.cash&&l.operational_date>=x.r.from&&l.operational_date<=x.r.to);
  if(!ls.length)return '';
  const tot=ls.reduce((s,l)=>s+ +l.cash,0),names=[...new Set(ls.map(l=>l.worker_name))],imps=[...new Set(ls.map(l=>l.import_id))];
  return `<span class="cc-st warn" data-tip="${esc(names.join(', '))}">! Sin identificar en iTam ${money(tot)} (cuenta como isla)</span>
    ${imps.length===1?`<button class="cc-lnk" data-cc="identify" data-id="${esc(imps[0])}">Identificar</button>`:`<button class="cc-lnk" data-cc="tab" data-tab="historial">Identificar en Importaciones</button>`}`;
}
/* Bloque principal del Resumen: lo por resolver en grande, el anillo de con qué se rindió y el % rendido de 14 días. */
function heroB(x,note){
  const t=x.res.totals;
  if(!t.expected&&!t.brinksTotal&&!t.envelopesVerified)return G().hero(t,{});
  const rend=t.identified+t.envelopesVerified+t.adjustments,left=t.expected-rend,fin=finalDay(x);
  const lab=left<0?'Rendido de más':fin?'Diferencia':'Por resolver';
  const pct=t.expected?rend/t.expected:null;
  const parts=[{k:'Brink\'s',v:t.identified,c:'var(--cc-s2)'},{k:'Sobres',v:t.envelopesVerified,c:'var(--cc-s3)'},{k:'Ajustes',v:t.adjustments,c:'var(--cc-exp)'},{k:'Por resolver',v:Math.max(0,left),hatch:true}];
  const narrow=narrowView();
  return `<article class="cc-card cc-hb">
    <div class="cc-hbt"><div class="cc-hbn ${left>0?(fin?'crit':'pend'):left<0?'over':'ok'}"><small>${lab}</small><b>${left===0?'✓ $0':money(Math.abs(left))}</b></div>
      <div class="cc-hbn ref"><small>Esperado en iTam</small><b>${money(t.expected)}</b></div>
      <div class="cc-hbn ref"><small>Rendido</small><b>${money(rend)}</b></div>
      <div class="cc-hbs">${t.unattributed?`<span class="cc-st warn">! Brink's sin atribuir ${money(t.unattributed)}</span>`:''}${unidentChip(x)}</div></div>
    <div class="cc-hbg"><div>${G().donut(parts,{center:pct==null?'—':`${Math.round(pct*100)} %`,sub:'rendido'})}</div>
      <div><small class="cc-hbl">% rendido · últimos 14 días</small>${G().pctTrend(pctPoints(dayRows(trendRange(14))),{width:narrow?420:560,height:200})}</div></div>
    ${note?`<p class="cc-hnote">${note}</p>`:''}</article>`;
}
/* Tarjeta chica del Resumen: tendencia de los últimos 30 días, lleva a Análisis. */
function trendCard(){
  const c=cumulative(dayRows(trendRange(30)));
  return card('Diferencia acumulada · 30 días','Si la línea sube parejo, se está perdiendo efectivo de a poco.',
    cumulativeHead(c)+G().stock(c.pts,[{k:'c',label:'Acumulado',color:'var(--cc-s1)',area:true}],{height:200,width:narrowView()?420:520}),'',
    '<button class="cc-lnk" data-cc="tab" data-tab="analisis">Ver análisis</button>');
}
/* Análisis: tendencias de los últimos 30 días con datos importados. */
function analysis(){
  const tr=trendRange(),days=dayRows(tr),d=S.data,dn=C().dayNum;
  // turno de cada trabajadora en cada jornada, según sus propios depósitos y sobres (no según el reloj)
  const shiftOf=new Map();
  d.txs.filter(t=>t.kind==='trabajadora'&&t.employee_id&&t.shift).forEach(t=>shiftOf.set(t.operational_date+'|'+t.employee_id,t.shift));
  d.envelopes.filter(e=>e.status!=='anulado'&&e.shift).forEach(e=>{const k=e.operational_date+'|'+e.employee_id;if(!shiftOf.has(k))shiftOf.set(k,e.shift)});
  const sh={B:{k:'Turno B',hours:'07–15',expected:0,rendered:0},C:{k:'Turno C',hours:'15–23',expected:0,rendered:0},A:{k:'Turno A',hours:'23–07',expected:0,rendered:0},'-':{k:'Sin turno',hours:'sin depósito propio',expected:0,rendered:0}};
  days.filter(day=>!day.noItam).forEach(day=>day.res.rows.forEach(r=>{const o=sh[shiftOf.get(day.date+'|'+r.employeeId)||'-'];o.expected+=r.expected;o.rendered+=r.brinks+r.envelopes+r.adjustments}));
  const shiftList=['B','C','A','-'].map(k=>sh[k]).filter(o=>o.k!=='Sin turno'||o.expected||o.rendered);
  // sobres: cuántos días pasan entre que se reciben y se depositan en Brink's
  const txDate=new Map(d.custodyTx.map(t=>[t.id,t.operational_date]));
  const lag=[0,0,0,0];
  d.envelopes.filter(e=>e.status!=='anulado'&&e.operational_date>=tr.from).forEach(e=>{
    const ds=d.links.filter(l=>l.envelope_id===e.id).map(l=>txDate.get(l.brinks_tx)).filter(Boolean).sort();
    if(ds.length)lag[Math.min(3,Math.max(0,dn(ds[0])-dn(e.received_on)-1))]++;
  });
  const now=dn(todayOp()),age=[[0,0],[0,0],[0,0]];
  envelopesInCustody().forEach(e=>{const a=now-dn(e.receivedDate||e.date),i=a<=1?0:a<=3?1:2;age[i][0]++;age[i][1]+=e.remaining});
  const lbl=`${dmy(tr.from)} al ${dmy(tr.to)}`;
  // series para los gráficos de líneas
  const info=days.filter(x=>x.state!=='sin_informacion'&&!x.noItam);
  const {pts:cumPts,total,avg,pre}=cumulative(days);
  const erPts=days.map(x=>{const t=x.res.totals,has=x.state!=='sin_informacion'&&!x.noItam;return {date:x.date,v:{e:has?t.expected:null,r:has?t.identified+t.envelopesVerified+t.adjustments:null},note:has?x.label:x.noItam?'falta el reporte iTam':'sin información'}});
  const E=info.reduce((a,x)=>a+x.res.totals.expected,0),Rn=info.reduce((a,x)=>a+x.res.totals.identified+x.res.totals.envelopesVerified+x.res.totals.adjustments,0);
  const cust=custodyCalc(),balAt=date=>{let b=0;cust.series.forEach(q=>{if(q.date<=date)b=q.balance});return b};
  const bPts=days.map(x=>({date:x.date,v:{b:balAt(x.date)}})),b0=balAt(C().addDays(tr.from,-1)),b1=balAt(tr.to);
  const sign=signOf;
  // en el celular se dibuja más angosto para que el texto del gráfico se lea
  const narrow=narrowView(),wBig=narrow?420:760,wSmall=narrow?420:520;
  const ranges=[[7,'7 días'],[14,'14 días'],[30,'30 días'],[90,'90 días']];
  // diferencia acumulada por persona, jornada a jornada (las jornadas sin iTam no suman)
  const ppl=new Map();
  info.forEach((x,i)=>x.res.rows.forEach(r=>{if(!ppl.has(r.employeeId))ppl.set(r.employeeId,new Array(info.length).fill(null));ppl.get(r.employeeId)[i]=r.difference}));
  const sparks=[...ppl.entries()].map(([id,arr])=>{let c=0;const pts=arr.map(v=>(c+=v||0));return {id,name:nameOf(id),pts,total:c}})
    .filter(o=>o.total).sort((a,b)=>Math.abs(b.total)-Math.abs(a.total)).slice(0,12);
  const sales=C().reconcile(calcInput(tr)).totals.salesByMethod;
  return `<div class="cc-anl"><p class="cc-sub">${lbl}. Solo datos importados; las jornadas sin cerrar se marcan como preliminares.</p>
      <div class="cc-seg sm" role="group" aria-label="Rango">${ranges.map(([dd,l])=>`<button type="button" class="${dd===S.trendDays?'on':''}" aria-pressed="${dd===S.trendDays}" data-cc="trend" data-days="${dd}">${l}</button>`).join('')}</div></div>
    ${card('Quién y cuándo','Diferencia de cada trabajadora en cada jornada; más rojo, más faltó. A la derecha, lo acumulado en el período.',G().heatmap(days,nameOf))}
    ${card('Ventas por persona','Lo que vendió cada una según iTam, con todos los medios de pago. El autoservicio PES va en otro color: es el surtidor, no una persona.',G().bars(salesByPerson(tr)))}
    <div class="cc-g2">
      ${card('Diferencia acumulada por persona',`Cómo se fue sumando lo de cada una en ${info.length} jornada(s) con iTam${pre?'; incluye jornadas sin cerrar (preliminar)':''}. La que sube sin parar es la que hay que mirar.`,G().sparkRows(sparks))}
      ${card('Turno contra turno','Turno según los depósitos y sobres de cada trabajadora ese día. Sirve para ver dónde se pierde la plata, no para culpar a alguien por la hora.',G().shiftCols(shiftList))}
    </div>
    <div class="cc-g2">
      ${card('% rendido por jornada','Brink\'s + sobres + ajustes sobre el efectivo esperado en iTam.',G().pctTrend(pctPoints(days),{width:wSmall,height:220}))}
      ${card('Ventas por medio de pago','Según los reportes iTam del período.',G().methods(sales))}
    </div>
    ${card('Diferencia acumulada','Suma día a día de lo que faltó (sube) o sobró (baja). Pasa el dedo sobre la línea para ver cada jornada.',
      cumulativeHead({total,avg,pre,n:info.length})+
      G().stock(cumPts,[{k:'c',label:'Acumulado',color:'var(--cc-s1)',area:true}],{height:250,width:wBig}))}
    <div class="cc-g2">
      ${card('Esperado vs rendido','Efectivo de iTam contra lo depositado en Brink\'s y sobres, por jornada.',
        G().stockHead({label:'Rendido en el período',value:money(Rn),change:E?`${Math.round(Rn/E*1000)/10} % de lo esperado`:'',tone:Rn>=E?'good':'',sub:`Esperado ${money(E)}`})+
        G().stock(erPts,[{k:'e',label:'Esperado',color:'var(--cc-exp)',area:true},{k:'r',label:'Rendido',color:'var(--cc-s2)'}],{height:250,width:wSmall}))}
      ${card('Saldo en custodia','Efectivo de sobres que administración tiene por depositar, al cierre de cada día.',
        G().stockHead({label:'Saldo hoy',value:money(b1),change:`${sign(b1-b0)} ${money(Math.abs(b1-b0))} en el período`,tone:b1<0?'crit':'',sub:`${envelopesInCustody().length} sobre(s) por depositar`})+
        G().stock(bPts,[{k:'b',label:'Saldo',color:'var(--cc-s3)',area:true}],{height:250,width:wSmall}),'','<button class="cc-lnk" data-cc="tab" data-tab="sobres">Ver detalle</button>')}
    </div>
    <div class="cc-g2">
      ${card('Sobres: días hasta el depósito','Desde que se recibe el sobre hasta su transferencia a Brink\'s.',G().bars([['1 día o menos',0],['2 días',1],['3 días',2],['4 días o más',3]].map(([k,i])=>({k,v:lag[i],label:`${lag[i]}`,sub:'sobre(s)',tone:i===3?'warn':''})),{note:'Lo del fin de semana que se deposita el lunes cae en 2 o 3 días.'}))}
      ${card('Sobres en custodia hoy','Antigüedad del efectivo que aún no se deposita.',G().bars([['0–1 día',0],['2–3 días',1],['Más de 3 días',2]].map(([k,i])=>({k,v:age[i][1],label:G().short(age[i][1]),sub:`${age[i][0]} sobre(s)`,tone:i===2?'warn':''}))))}
    </div>`;
}
function card(title,sub,body,cls='',act=''){return `<article class="cc-card ${cls}"><div class="cc-ch"><h3>${title}</h3>${act}</div>${sub?`<p class="cc-sub">${sub}</p>`:''}${body}</article>`}

/* tablas ordenables */
function sortRows(name,rows,cols,def){
  const s=S.sort[name]||def;
  const col=cols.find(c=>c.k===s.k)||cols[0];
  return rows.slice().sort((a,b)=>{const va=col.v(a),vb=col.v(b);return (typeof va==='number'?va-vb:String(va).localeCompare(String(vb),'es'))*(s.dir)});
}
function th(name,cols,def){
  const s=S.sort[name]||def;
  return `<tr>${cols.map(c=>`<th class="${c.num?'n':''}" aria-sort="${s.k===c.k?(s.dir>0?'ascending':'descending'):'none'}"><button data-cc="sort" data-t="${name}" data-k="${c.k}">${c.l}${s.k===c.k?(s.dir>0?' ↑':' ↓'):''}</button></th>`).join('')}${cols.act?'<th></th>':''}</tr>`;
}
/* Resultado de una persona: falta (rojo), sobra (azul) o cuadra, siempre con el monto escrito. */
function diffChip(d){return d>0?`<span class="cc-st crit">Falta ${money(d)}</span>`:d<0?`<span class="cc-st rev">Sobra ${money(-d)}</span>`:'<span class="cc-st good">✓ Cuadra</span>'}
/* Conciliación por persona en una sola lista: barra de lo rendido sobre lo esperado (Brink's, sobres y ajustes), montos
   y resultado. Lo que deja pendiente a todas se dice una vez arriba; cada fila muestra solo lo suyo. Tocar una fila abre
   sus depósitos y sobres; «Ver detalle y ajustes» abre la ficha completa. */
function workersTable(x){
  const cols=[{k:'n',l:'Trabajadora',v:r=>nameOf(r.employeeId)},{k:'e',l:'Esperado',num:1,v:r=>r.expected},
    {k:'b',l:'Brink\'s',num:1,v:r=>r.brinks},{k:'s',l:'Sobres',num:1,v:r=>r.envelopes+r.adjustments},{k:'d',l:'Resultado',num:1,v:r=>r.difference}];
  const def={k:'d',dir:-1};
  const rows=sortRows('workers',x.res.rows,cols,def),self=selfRow(x);
  if(!rows.length&&!self)return '<div class="cc-empty">Sin trabajadoras en el período.</div>';
  const common=rows.length?rows[0].reasons.filter(m=>rows.every(r=>r.reasons.includes(m))):[];
  const inR=d=>d>=x.r.from&&d<=x.r.to,many=x.r.from!==x.r.to;
  const detail=r=>{const id=r.employeeId;
    const txs=S.data.txs.filter(t=>t.employee_id===id&&t.kind==='trabajadora'&&inR(t.operational_date)).sort((a,b)=>String(a.started_at).localeCompare(String(b.started_at)));
    const envs=S.data.envelopes.filter(e=>e.employee_id===id&&e.status!=='anulado'&&inR(e.operational_date));
    return `<tr class="cc-wx"><td colspan="5"><div class="cc-wxg">
      <div><small>Brink's ${money(r.brinks)}</small><div class="cc-chs">${txs.length?txs.map(t=>`<span class="cc-ch1">${many?dmy(t.operational_date)+' · ':''}${hm(t.started_at)} · <b>${money(t.amount)}</b></span>`).join(''):'<span class="cc-mini">Sin depósitos.</span>'}</div></div>
      <div><small>Sobres ${money(r.envelopes)}${r.envelopesPending?` · ${money(r.envelopesPending)} sin contar`:''}</small><div class="cc-chs">${envs.length?envs.map(e=>`<span class="cc-ch1">${esc(e.folio)} · <b>${money(e.counted??e.declared)}</b> ${e.status==='verificado'?'✓ contado':esc(ENV_LABEL[e.status].toLowerCase())}</span>`).join(''):'<span class="cc-mini">Sin sobres.</span>'}</div></div>
      <div class="cc-wxa">${r.adjustments?`<small>Ajustes aprobados ${money(r.adjustments)}</small>`:''}<button class="cc-btn sm" data-cc="worker" data-id="${esc(id)}">Ver detalle y ajustes</button></div></div></td></tr>`};
  return `${common.length?`<div class="cc-note">Pendiente para todas: ${common.map(esc).join(' · ')}</div>`:''}
    <div class="cc-tw"><table class="cc-t cc-wt"><thead>${th('workers',cols,def)}</thead><tbody>${rows.map(r=>{const open=S.openWorker===r.employeeId,e=r.expected;
      const own=r.reasons.filter(m=>!common.includes(m));
      const dash=v=>v?money(v):'<span class="cc-faint">—</span>';
      return `<tr class="cc-wrow${open?' on':''}" data-cc="wopen" data-id="${esc(r.employeeId)}" tabindex="0" aria-expanded="${open}"><td><b>${open?'▾':'▸'} ${esc(nameOf(r.employeeId))}</b></td>
        <td class="n">${e?money(e):'<small>Sin venta en iTam</small>'}</td><td class="n">${dash(r.brinks)}</td><td class="n">${dash(r.envelopes)}${r.adjustments?`<small>+ ajustes ${money(r.adjustments)}</small>`:''}${r.envelopesPending?`<small>+${money(r.envelopesPending)} sin contar</small>`:''}</td>
        <td class="n">${diffChip(r.difference)}${own.length?`<small>◷ ${own.map(esc).join(' · ')}</small>`:''}</td></tr>${open?detail(r):''}`}).join('')}${self}</tbody></table></div>`;
}
/* Autoservicio (PES): el surtidor que cobra solo con tarjeta en su propio Klap. En Control de efectivo se muestra como
   una atendedora más (fila, ficha y ventas), pero no es una trabajadora: no tiene efectivo que rendir ni sobres, y no
   entra en Personal, el rol, el portal ni en las diferencias por persona. */
const isSelf=l=>!!I()?.isSelfService?.(l.worker_name,l.method);
function selfInfo(r){
  const inR=d=>d>=r.from&&d<=r.to;
  const ls=(S.data?.lines||[]).filter(l=>inR(l.operational_date)&&isSelf(l)&&inArea(l.employee_id));
  if(!ls.length)return null;
  const byDay={};ls.forEach(l=>{byDay[l.operational_date]=(byDay[l.operational_date]||0)+(+l.sales||0)});
  const sales=ls.reduce((s,l)=>s+(+l.sales||0),0);
  const isla=(S.data.lines||[]).filter(l=>inR(l.operational_date)&&areaOf(l.employee_id)==='isla').reduce((s,l)=>s+(+l.sales||0),0);
  return {sales,byDay,days:Object.keys(byDay).sort(),share:isla?sales/isla:0};
}
function selfRow(x){
  const s=selfInfo(x.r);if(!s)return '';
  return `<tr class="cc-wrow cc-self" data-cc="self" tabindex="0"><td><b>⛽ Autoservicio PES</b><small>Surtidor · solo tarjeta</small></td>
    <td class="n">$0<small>vendió ${money(s.sales)}</small></td><td class="n"><span class="cc-faint">—</span></td><td class="n"><small>No rinde sobres</small></td>
    <td class="n"><span class="cc-st good">✓ Cuadra</span><small>Sin efectivo que rendir</small></td></tr>`;
}
function openSelf(){
  const x=S.last;if(!x)return;
  const s=selfInfo(x.r);if(!s)return;
  // Aramco: el medio del autoservicio por día, si el resumen lo trae aparte.
  const ar=new Map();(S.data.aramco?.days||[]).forEach(r=>{const k=X.pesKey?.(r.medios);if(k)ar.set(r.day,+(r.medios[k]?.venta||0))});
  const chip=(a,b)=>{const d=a-b;return d===0?'<span class="cc-st good">✓ Igual</span>':`<span class="cc-st warn">${d>0?'Aramco +':'Aramco −'}${money(Math.abs(d))}</span>`};
  const max=Math.max(1,...s.days.map(d=>s.byDay[d]));
  layer(`<h3>⛽ Autoservicio PES</h3><p>${esc(periodLabel())} · <span class="cc-st good">✓ Sin efectivo que rendir</span></p>
    <div class="cc-wk"><div><small>Vendió</small><b>${money(s.sales)}</b></div><div><small>Jornadas</small><b>${s.days.length}</b></div>
      <div><small>Promedio por jornada</small><b>${money(Math.round(s.sales/s.days.length))}</b></div><div><small>De la venta de isla</small><b>${(s.share*100).toLocaleString('es-CL',{maximumFractionDigits:1})} %</b></div>
      <div><small>Efectivo esperado</small><b>$0</b></div></div>
    <div class="cc-note">Se paga solo con tarjeta (débito, crédito o prepago) en el Klap del surtidor: no hay efectivo que rendir ni sobres. La estación no devuelve efectivo por el autoservicio; las diferencias se le devuelven al cliente en su cuenta.</div>
    <h4>Ventas por jornada</h4><div class="cc-self-days">${s.days.slice().reverse().map(d=>{const v=s.byDay[d],a=ar.get(d);
      return `<div class="cc-li"><span>${dmy(d)}</span><span class="cc-mtb"><i class="self" style="width:${v/max*100}%"></i></span><b>${money(v)}</b><em>${a!=null?`Aramco ${money(a)} · ${chip(a,v)}`:''}</em></div>`}).join('')}</div>
    <p class="cc-mini">${ar.size?'Aramco: lo que el resumen de estación trae como «PES».':'Aramco todavía no trae el autoservicio aparte; cuando lo traiga, aparece al lado de cada jornada.'} No es una trabajadora: no aparece en Personal, el rol, el portal ni en las diferencias por persona.</p>
    <div class="cc-err" id="ccErr"></div><div class="cc-mf">${S.data.aramco?.days?.length?'<button class="cc-btn" data-cc="selfcross">Ver cruce con Aramco</button>':''}<button class="cc-btn pri" data-cc="cancel">Cerrar</button></div>`,'wide');
}
/* Ventas de cada persona según iTam (todos los medios), con el autoservicio en otro color. */
function salesByPerson(r){
  const inR=d=>d>=r.from&&d<=r.to,by=new Map();let self=0;
  (S.data.lines||[]).filter(l=>inR(l.operational_date)&&inArea(l.employee_id)).forEach(l=>{
    if(isSelf(l)){self+=+l.sales||0;return}
    if(!l.employee_id)return;
    by.set(l.employee_id,(by.get(l.employee_id)||0)+(+l.sales||0));
  });
  const total=[...by.values()].reduce((a,b)=>a+b,0)+self;
  const pct=v=>total?`${Math.round(v/total*100)} %`:'';
  const items=[...by.entries()].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([id,v])=>({k:nameOf(id),v,sub:pct(v),tip:`${nameOf(id)}: ${money(v)}`}));
  if(self)items.push({k:'⛽ Autoservicio PES',v:self,sub:pct(self),tone:'self',tip:`Autoservicio PES: ${money(self)} · solo tarjeta, sin efectivo`});
  return items.sort((a,b)=>b.v-a.v);
}
/* Lado de un gráfico: filas etiqueta / monto. */
const sideRows=rows=>rows.map(r=>r==='-'?'<div class="cc-sidesep"></div>':`<div class="cc-sider"><span>${r[0]}</span><b class="${r[2]||''}">${r[1]}</b></div>`).join('');
const side=(chart,title,rows,note='')=>`<div class="cc-side"><div class="cc-sidec">${chart}</div><div class="cc-sidel"><h4>${title}</h4>${sideRows(rows)}${note?`<p class="cc-mini">${note}</p>`:''}</div></div>`;
/* Trabajadoras: mosaico de la jornada y cuánto faltó, sobró y cuadró. */
function workersMosaic(x){
  const rows=x.res.rows.filter(r=>r.expected>0),t=x.res.totals;
  if(!rows.length)return '';
  const f=rows.filter(r=>r.difference>0),o=rows.filter(r=>r.difference<0),z=rows.filter(r=>r.difference===0),sum=l=>l.reduce((s,r)=>s+Math.abs(r.difference),0);
  const pp=n=>`${n} persona${n===1?'':'s'}`;
  return card('La jornada por persona','Cada bloque es del ancho de su efectivo esperado en iTam; el color dice si faltó o sobró. Toca una para ver su detalle.',
    side(G().mosaic(x.res.rows,nameOf),`${S.mode==='day'?dmy(x.r.from):periodShort()} · ${AREA_LABEL[S.area].toLowerCase()}`,[
      [`Faltó · ${pp(f.length)}`,money(sum(f)),f.length?'crit':''],[`Sobró · ${pp(o.length)}`,money(sum(o)),o.length?'cool':''],[`Cuadró · ${pp(z.length)}`,z.length?'✓':'—'],'-',
      ['Esperado iTam',money(t.expected)],['Rendido',money(t.identified+t.envelopesVerified+t.adjustments)]],
      t.unattributed?`Las faltas pueden bajar al atribuir los depósitos Brink's pendientes (${money(t.unattributed)}).`:finalDay(x)?'':'Jornada sin cerrar: las cifras son preliminares.'));
}
/* Dónde terminó la plata del período: lo esperado en iTam, lo rendido y por dónde salieron los sobres contados
   (al banco, a Brink's como transferencia de custodia, o siguen en custodia). */
function moneyFlow(x){
  const t=x.res.totals,inR=d=>d>=x.r.from&&d<=x.r.to;
  let bank=0,br=0;
  S.data.envelopes.filter(e=>inR(e.operational_date)&&inArea(e.employee_id)&&e.status!=='anulado'&&e.counted!=null).forEach(e=>{
    const a=+e.counted,b1=Math.min(a,bankedOf(e.id)),b2=Math.min(a-b1,brinksOf(e.id));bank+=b1;br+=b2});
  const env=t.envelopesVerified;bank=Math.min(bank,env);br=Math.min(br,env-bank);
  return {expected:t.expected,brinks:t.identified,env,adj:t.adjustments,envBank:bank,envBrinks:br,envLeft:Math.max(0,env-bank-br)};
}
/* Depósitos Brink's: la jornada hora a hora (solo al mirar un día) y los totales por turno. */
function txTimeline(x){
  if(x.r.from!==x.r.to||S.area==='tienda')return '';
  const txs=S.data.txs.filter(t=>t.operational_date===x.r.from);
  if(!txs.length)return '';
  const who=t=>t.kind==='trabajadora'?nameOf(t.employee_id):t.kind==='sin_atribuir'?`Sin atribuir (${titleName(t.user_name)})`:KIND_LABEL[t.kind];
  const list=txs.map(t=>({...t,tip:`${hm(t.started_at)} · ${who(t)} · ${money(t.amount)}${t.shift?` · turno ${t.shift}`:''}`}));
  const by=k=>txs.filter(t=>t.shift===k),tot=l=>l.reduce((s,t)=>s+ +t.amount,0),un=txs.filter(t=>t.kind==='sin_atribuir');
  const n=l=>`${l.length} depósito${l.length===1?'':'s'}`;
  return card('La jornada hora a hora','Cada círculo es un depósito, del tamaño de su monto. Toca uno para atribuirlo o cambiarlo. La hora sirve para ordenar, no para concluir una falta.',
    side(G().timeline(x.r.from,list),'Por turno',[...['A','B','C'].map(k=>[`Turno ${k} · ${n(by(k))}`,money(tot(by(k)))]),'-',
      ...(un.length?[[`<span class="cc-st warn">Sin atribuir</span> ${un.length}`,money(tot(un)),'crit']]:[]),['Total de la jornada',money(tot(txs))]]));
}
/* Nombres de Brink's (vienen en mayúsculas) con mayúscula inicial, y si el usuario que depositó es la persona atribuida. */
const LOWER_WORDS=new Set(['de','del','la','las','los','y']);
const titleName=s=>String(s||'').toLowerCase().replace(/\S+/g,(w,i)=>i&&LOWER_WORDS.has(w)?w:w.charAt(0).toUpperCase()+w.slice(1));
const foldName=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().split(/\s+/).filter(Boolean);
// Brink's suele traer el nombre corto («CARLA MUÑOZ VERA») y la ficha el completo: basta que uno contenga al otro.
const sameName=(user,name)=>{const u=foldName(user),n=foldName(name),has=(a,b)=>{const s=new Set(b);return a.length>0&&a.every(w=>s.has(w))};return has(u,n)||has(n,u)};
/* Depósitos Brink's por jornada y turno, con subtotal. Solo se marca lo que no es lo de siempre: depositó con el usuario
   de otra persona, se abona otro día, está sin atribuir o es una transferencia de custodia sin todos sus sobres. */
function txTable(x){
  const inR=t=>t.operational_date>=x.r.from&&t.operational_date<=x.r.to&&(!S.shift||t.shift===S.shift);
  const SH={A:0,B:1,C:2};
  const all=S.data.txs.filter(inR).sort((a,b)=>a.operational_date!==b.operational_date?(a.operational_date<b.operational_date?-1:1):(SH[a.shift]??3)-(SH[b.shift]??3)||String(a.started_at).localeCompare(String(b.started_at)));
  if(!all.length)return '<div class="cc-empty">Sin depósitos Brink\'s en el período.</div>';
  const many=x.r.from!==x.r.to,key=t=>t.operational_date+'|'+(t.shift||'');
  const linked=id=>S.data.links.filter(l=>l.brinks_tx===id).reduce((s,l)=>s+ +l.amount,0);
  const shown=S.showTx?all:all.slice(0,25);
  const groups=[];shown.forEach(t=>{const k=key(t);let g=groups[groups.length-1];if(!g||g.k!==k){g={k,t,rows:[]};groups.push(g)}g.rows.push(t)});
  const row=t=>{const day=String(t.started_at).slice(0,10),cus=t.kind==='custodia';
    let who;
    if(t.kind==='trabajadora'){const n=nameOf(t.employee_id);who=`<b>${esc(n)}</b>${sameName(t.user_name,n)?'':`<small>con el usuario de ${esc(titleName(t.user_name))}</small>`}`}
    else who=`<span class="cc-kd ${t.kind}">${KIND_LABEL[t.kind]}</span>${cus?'':`<small>${esc(titleName(t.user_name))}</small>`}`;
    let act;
    if(cus){const left=+t.amount-linked(t.id);act=left>0?`<span class="cc-st warn">! ${left===+t.amount?'sin sobres':'faltan '+money(left)}</span> <button class="cc-lnk" data-cc="attr" data-id="${t.id}">Enlazar</button>`:`<span class="cc-st good">✓ con sobres</span> <button class="cc-lnk dim" data-cc="attr" data-id="${t.id}">Sobres</button>`}
    else act=t.kind==='sin_atribuir'?`<button class="cc-btn sm pri" data-cc="attr" data-id="${t.id}">Atribuir</button>`:`<button class="cc-lnk dim" data-cc="attr" data-id="${t.id}">Cambiar</button>`;
    return `<tr${t.kind==='sin_atribuir'?' class="cc-hl"':''}><td><b>${hm(t.started_at)}</b>${day!==t.operational_date?`<small>${dmy(day)}</small>`:''}</td><td>${who}</td><td class="n"><b>${money(t.amount)}</b></td>
      <td>${t.deposit_date&&t.deposit_date!==day?`<span class="cc-st none">abona ${dmy(t.deposit_date)}</span>`:''}</td><td class="r">${act}</td></tr>`};
  return `<div class="cc-tw"><table class="cc-t cc-tt"><thead><tr><th>Hora</th><th>Persona</th><th class="n">Monto</th><th>Abono</th><th></th></tr></thead><tbody>${groups.map(g=>{
    const full=all.filter(t=>key(t)===g.k),t=g.t;
    return `<tr class="cc-grp"><td colspan="2">${many?`Jornada ${dmy(t.operational_date)} · `:''}${t.shift?`Turno ${t.shift}`:'Sin turno'} <span>· ${full.length} depósito(s)</span></td><td class="n">${money(full.reduce((s,o)=>s+ +o.amount,0))}</td><td colspan="2"></td></tr>${g.rows.map(row).join('')}`}).join('')}</tbody></table></div>
    ${all.length>25?`<button class="cc-more" data-cc="moretx">${S.showTx?'Ver menos':`Ver los ${all.length} depósitos`}</button>`:''}`;
}
const brinksOf=envId=>S.data.links.filter(l=>l.envelope_id===envId).reduce((s,l)=>s+ +l.amount,0);
// Lo que ya salió de un sobre: a Brink's o al banco.
function linkedOf(envId){return brinksOf(envId)+bankedOf(envId)}
function envTable(x){
  const all=S.data.envelopes.filter(e=>e.operational_date>=x.r.from&&e.operational_date<=x.r.to&&inArea(e.employee_id)&&(!S.shift||e.shift===S.shift));
  const amt=e=>e.counted==null?+e.declared:+e.counted;
  const cols=[{k:'f',l:'Folio',v:e=>e.folio},{k:'n',l:'Trabajadora',v:e=>nameOf(e.employee_id)},{k:'j',l:'Jornada · turno',v:e=>e.operational_date+(e.shift||'')},
    {k:'m',l:'Monto',num:1,v:amt},{k:'s',l:'Estado',v:e=>e.status}];
  const def={k:'j',dir:1};
  const rows=sortRows('env',all,cols,def);
  if(!rows.length)return '<div class="cc-empty">Sin sobres del buzón en el período.</div>';
  const ST={recibido:'none',verificado:'good',observado:'warn',anulado:'none'};
  return `<div class="cc-tw"><table class="cc-t cc-et"><thead>${th('env',cols,def)}</thead><tbody>${rows.map(e=>{const linked=linkedOf(e.id),a=amt(e),br=brinksOf(e.id),bk=bankedOf(e.id);
    const where=e.status==='anulado'?esc(e.void_reason||''):linked?[br&&`${money(br)} en Brink's`,bk&&`${money(bk)} en el banco`].filter(Boolean).join(' · ')+(linked<a?` · quedan ${money(a-linked)} en custodia`:''):'En custodia';
    return `<tr class="${e.status==='anulado'?'void':''}"><td><b>${esc(e.folio)}</b></td><td>${esc(nameOf(e.employee_id))}</td><td>${dmy(e.operational_date)} · ${e.shift||'—'}</td>
    <td class="n"><b>${money(a)}</b>${e.counted==null?'<small>declarado, sin contar</small>':+e.counted!==+e.declared?`<small class="cc-neg">declaró ${money(e.declared)} · ${+e.counted<+e.declared?'faltan':'sobran'} ${money(Math.abs(e.counted-e.declared))}</small>`:''}</td>
    <td><span class="cc-st ${ST[e.status]||'none'}">${e.status==='verificado'?'✓ ':''}${ENV_LABEL[e.status]}</span><small>${where}</small></td>
    <td class="r">${e.status==='anulado'?'':`<button class="cc-lnk" data-cc="count" data-id="${e.id}">${e.counted==null?'Contar':'Recontar'}</button> <button class="cc-lnk dim" data-cc="voidenv" data-id="${e.id}">Anular</button>`}</td></tr>`}).join('')}</tbody></table></div>`;
}
function importsTable(){
  const rows=S.data.recent;
  if(!rows.length)return '<div class="cc-empty">Aún no hay archivos importados.</div>';
  return `<div class="cc-tw"><table class="cc-t"><thead><tr><th>Archivo</th><th>Jornada / período</th><th class="n">Filas</th><th class="n">Efectivo</th><th>Importado</th><th></th></tr></thead><tbody>${rows.map(i=>`<tr class="${i.voided_at?'void':''}">
    <td><span class="cc-kd ${i.kind}">${KIND_FILE[i.kind]||i.kind}</span> ${esc(i.file_name)}${i.closure?`<small>Cierre ${esc(i.closure)}</small>`:''}</td>
    <td>${i.kind==='itam'?dmy(i.operational_date):i.kind==='aramco'&&i.period_from?`Días ${dmy(i.period_from)} al ${dmy(i.period_to)}`:i.period_from?`${dmy(i.period_from)}${i.period_to!==i.period_from?' al '+dmy(i.period_to):''}`:'Solo repetidas'}</td>
    <td class="n">${i.rows_count}</td><td class="n">${money(i.total)}</td><td>${new Date(i.created_at).toLocaleString('es-CL',{dateStyle:'short',timeStyle:'short'})}<small>${esc(i.created_by_name||'')}</small></td>
    <td class="r">${i.voided_at?`<small>Anulado: ${esc(i.void_reason)}</small>`:`${i.kind==='itam'?`<button class="cc-lnk" data-cc="identify" data-id="${i.id}">Identificar</button> `:''}<button class="cc-lnk dim" data-cc="voidimp" data-id="${i.id}">Anular</button>`}</td></tr>`).join('')}</tbody></table></div>`;
}
const KIND_FILE={itam:'iTam',brinks:'Brink\'s',aramco:'Aramco',klap:'Klap'};
const AUDIT={'cash.import.itam':'Importó iTam','cash.import.brinks':'Importó Brink\'s','cash.import.aramco':'Importó resumen de Aramco','cash.import.klap':'Importó liquidación Klap','cash.bank.deposit':'Registró un depósito en el banco','cash.bank.deposit.void':'Anuló un depósito en el banco','cash.pago_itam.explain':'Explicó un Pago iTam','cash.pago_itam.explain.void':'Anuló una explicación del Pago iTam','cash.import.void':'Anuló una importación','cash.brinks.attribute':'Cambió una atribución',
  'cash.alias':'Confirmó una equivalencia','cash.itam.identify':'Identificó en iTam','cash.envelope.create':'Registró un sobre','cash.envelope.verify':'Contó un sobre',
  'cash.envelope.void':'Anuló un sobre','cash.custody.move':'Movimiento de custodia','cash.custody.move.void':'Anuló un movimiento de custodia','cash.custody.link':'Enlazó un sobre a Brink\'s',
  'cash.custody.link.void':'Quitó un enlace de sobre','cash.adjustment.request':'Registró un ajuste','cash.adjustment.decide':'Decidió un ajuste','cash.day.revision':'Marcó una jornada en revisión',
  'cash.day.pendiente':'Quitó «En revisión»','cash.day.cierre':'Cerró una jornada','cash.day.reapertura':'Reabrió una jornada'};
/* Historial como línea de tiempo, filtrable por tipo. Lo anulado queda con su motivo. */
const AUDIT_GROUP=[['todo','Todo',()=>true],['import','Importaciones',a=>/^cash\.import/.test(a)],['sobres','Sobres y custodia',a=>/^cash\.(envelope|custody)/.test(a)],
  ['banco','Banco y Pago iTam',a=>/^cash\.(bank|pago_itam)/.test(a)],['jornada','Jornadas y ajustes',a=>/^cash\.(day|adjustment|brinks|alias|itam)/.test(a)]];
function auditList(){
  const all=S.data.audit,g=AUDIT_GROUP.find(x=>x[0]===S.audf)||AUDIT_GROUP[0],rows=all.filter(a=>g[2](a.action));
  const seg=`<div class="cc-seg sm" role="group" aria-label="Tipo">${AUDIT_GROUP.map(([k,l])=>`<button type="button" class="${g[0]===k?'on':''}" aria-pressed="${g[0]===k}" data-cc="audf" data-f="${k}">${l}</button>`).join('')}</div>`;
  if(!rows.length)return seg+'<div class="cc-empty">Sin movimientos registrados.</div>';
  const det=a=>{const d=a.details||{};return [d.date&&dmy(d.date),d.from&&d.to&&`${dmy(d.from)} al ${dmy(d.to)}`,d.folio&&`folio ${d.folio}`,d.file,d.amount!=null&&money(d.amount),d.total!=null&&money(d.total),d.note||d.reason].filter(Boolean).map(esc).join(' · ')};
  const tone=a=>/void|reapertura|reject/.test(a)?'warn':/cierre/.test(a)?'good':/^cash\.import/.test(a)?'exp':'';
  const day=a=>new Date(a.at).toLocaleDateString('es-CL',{weekday:'short',day:'numeric',month:'short'});
  let last='';const shown=S.showAudit?rows:rows.slice(0,30);
  return `${seg}<div class="cc-tl">${shown.map(a=>{const d=day(a),h=d!==last?`<div class="cc-tlh">${esc(d)}</div>`:'';last=d;
    return `${h}<div class="cc-ti"><span class="cc-tdot ${tone(a.action)}"></span><div><b>${esc(AUDIT[a.action]||a.action)}</b>${det(a)?`<small>${det(a)}</small>`:''}</div><span class="cc-tt">${new Date(a.at).toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'})}${a.user_name?` · ${esc(a.user_name)}`:''}</span></div>`}).join('')}</div>
    ${rows.length>30?`<button class="cc-more" data-cc="moreaud">${S.showAudit?'Ver menos':`Ver los ${rows.length} movimientos`}</button>`:''}`;
}
/* Custodia resumida: el saldo y de qué se compone. Con todos los enlaces hechos, saldo = inicial + lo que queda en los
   sobres − otras salidas; lo que salió a Brink's sin decir qué sobres llevó todavía figura en los sobres y se descuenta
   aparte («Brink's sin sobres»). */
function custodyStatus(a=S.area){
  const c=withArea(a,custodyCalc),envs=envelopesInCustody(a),inEnv=envs.reduce((s,e)=>s+e.remaining,0);
  const pend=a==='tienda'?[]:pendingTransfers(),loose=pend.reduce((s,t)=>s+t.remaining,0);
  return {c,balance:c.balance,envs,inEnv,pend,loose,initial:c.totals.initial,outflows:c.totals.outflows};
}
const custodyParts=cs=>[`Sobres sin depositar ${money(cs.inEnv)}`,cs.loose&&`− Brink's sin sobres ${money(cs.loose)}`,cs.initial&&`+ inicial ${money(cs.initial)}`,cs.outflows&&`− otras salidas ${money(cs.outflows)}`].filter(Boolean).join(' ');
/* Saldo de custodia de los últimos 15 días hasta hoy, en escalera, con la línea de $0. */
function custodySpark(series){
  const to=todayOp(),from=C().isoOf(C().dayNum(to)-14),W=300,H=56;
  let b=0;series.forEach(s=>{if(s.date<from)b=s.balance});
  const pts=[[from,b]];series.filter(s=>s.date>=from&&s.date<=to).forEach(s=>pts.push([s.date,s.balance]));
  const vals=pts.map(p=>p[1]).concat(0),min=Math.min(...vals),max=Math.max(...vals),span=max-min||1;
  const X=d=>(C().dayNum(d)-C().dayNum(from))/14*(W-6)+1,Y=v=>4+(max-v)/span*(H-8);
  let d=`M${X(from)} ${Y(pts[0][1])}`;pts.slice(1).forEach(([dt,v])=>{d+=` H${X(dt).toFixed(1)} V${Y(v).toFixed(1)}`});d+=` H${W-5}`;
  const last=pts[pts.length-1][1];
  return `<svg class="cc-spk" viewBox="0 0 ${W} ${H}" role="img" aria-label="Saldo en custodia del ${dmy(from)} al ${dmy(to)}: hoy ${money(last)}"><title>Saldo en custodia, últimos 15 días</title>
    <line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" class="z"/><path d="${d}"/><circle cx="${W-5}" cy="${Y(last)}" r="3.5"/></svg>`;
}
/* Sobres y custodia: cuánto hay hoy y dónde está cada sobre (en la caja, enviado a Brink's, depositado en el banco). */
function sobresView(x){
  const a=S.area,cs=custodyStatus(a),today=todayOp(),tienda=a==='tienda';
  const seen=x.r.to<today?x.custodyNow:null;
  const age=e=>C().dayNum(today)-C().dayNum(e.receivedDate||e.date);
  const envs=cs.envs.slice().sort((p,q)=>(p.receivedDate||p.date)<(q.receivedDate||q.date)?-1:1),old=envs.filter(e=>age(e)>3);
  const envCard=e=>`<div class="cc-env"><span><b>${esc(e.folio)}</b><small>${esc(nameOf(e.employeeId))} · ${dmy(e.date)}${a==='todo'?` · ${AREA_LABEL[areaOf(e.employeeId)].toLowerCase()}`:''}</small></span><span class="r"><b>${money(e.remaining)}</b><span class="cc-st ${age(e)>3?'warn':'none'}">${age(e)} día${age(e)===1?'':'s'}</span></span></div>`;
  const shownEnv=S.showEnv?envs:envs.slice(0,6);
  const colBox=`<div class="cc-kcol"><h4>${tienda?'Por depositar':'En el buzón / caja'}</h4><b class="cc-kt">${money(cs.inEnv)}</b><small>${envs.length} sobre(s)${old.length?` · ${old.length} con más de 3 días`:''}</small>
    ${envs.length?shownEnv.map(envCard).join(''):'<div class="cc-mini">No hay sobres con dinero en custodia.</div>'}
    ${envs.length>6?`<button class="cc-more" data-cc="moreenv">${S.showEnv?'Ver menos':`Ver los ${envs.length} sobres`}</button>`:''}</div>`;
  const tx=S.data.custodyTx||[],linkedTx=id=>S.data.links.filter(l=>l.brinks_tx===id).reduce((s,l)=>s+ +l.amount,0);
  const m=monthRange(),txM=tx.filter(t=>t.operational_date>=m.from&&t.operational_date<=m.to);
  const colBrinks=tienda?'':`<div class="cc-kcol${cs.loose?' warn':''}"><h4>Enviado a Brink's</h4><b class="cc-kt">${money(txM.reduce((s,t)=>s+ +t.amount,0))}</b><small>${txM.length} transferencia(s) en ${MONTHS[+m.from.slice(5,7)-1]}${cs.pend.length?` · ${cs.pend.length} sin todos sus sobres`:''}</small>
    ${cs.pend.length?cs.pend.slice(0,6).map(t=>`<div class="cc-env dash"><span><b>${dmy(t.operational_date)} · ${hm(t.started_at)}</b><small>${t.remaining===+t.amount?'sin sobres enlazados':`faltan sobres por ${money(t.remaining)}`}</small></span><span class="r"><b>${money(t.amount)}</b><button class="cc-lnk" data-cc="attr" data-id="${t.id}">Elegir sobres</button></span></div>`).join('')+(cs.pend.length>6?`<div class="cc-mini">… ${cs.pend.length-6} más</div>`:'')+'<button class="cc-btn sm pri" data-cc="links">Enlazar sobres</button>'
      :`<div class="cc-mini">✓ Cada transferencia tiene sus sobres.</div>`}</div>`;
  const B=S.data.bank,split=B?.ok?bankSplit():[],part=s=>a==='todo'?+s.d.amount:a==='isla'?s.isla:s.tienda;
  const deps=split.filter(s=>s.d.deposited_on>=m.from&&s.d.deposited_on<=m.to&&(a==='todo'||part(s)>0)).sort((p,q)=>p.d.deposited_on<q.d.deposited_on?1:-1);
  const colBank=`<div class="cc-kcol"><h4>Depositado en el banco</h4><b class="cc-kt">${money(deps.reduce((s,o)=>s+part(o),0))}</b><small>${deps.length} depósito(s) en ${MONTHS[+m.from.slice(5,7)-1]}</small>
    ${!B?.ok?`<div class="cc-mini">${esc(B?.message||NOT_YET)}</div>`:deps.length?deps.slice(0,5).map(s=>`<div class="cc-env"><span><b>${dmy(s.d.deposited_on)}</b><small>${esc([s.d.bank,s.d.reference].filter(Boolean).join(' · ')||'Depósito')}</small></span><span class="r"><b>${money(part(s))}</b></span></div>`).join('')+(deps.length>5?`<button class="cc-more" data-cc="tab" data-tab="banco">Ver los ${deps.length} depósitos</button>`:'')
      :`<div class="cc-env dash"><span class="cc-mini" style="margin:0">Sin depósitos este mes.</span><button class="cc-btn sm" data-cc="bank">＋ Depósito</button></div>`}</div>`;
  const head=`<article class="cc-card cc-csh"><div><div class="cc-cs2"><div><small>${tienda?'Por depositar hoy':'En custodia hoy'}</small><b>${money(cs.balance)}</b></div>
      ${seen!=null&&seen!==cs.balance?`<div><small>Al ${dmy(x.r.to)} (día mirado)</small><b class="${seen<0?'neg':''}">${money(seen)}</b></div>`:''}</div>
      <p class="cc-sub">${custodyParts(cs)}${cs.balance<0?'. Queda bajo $0: falta registrar un sobre, el saldo inicial o enlazar lo enviado a Brink\'s.':''}</p>
      ${tienda?'':'<div class="cc-row"><button class="cc-btn sm" data-cc="move" data-kind="inicial">Saldo inicial</button><button class="cc-btn sm" data-cc="move" data-kind="salida">Otra salida autorizada</button></div>'}
      ${S.data.moves.length&&!tienda?`<div class="cc-mv">${S.data.moves.map(m=>`<div><span>${dmy(m.moved_on)}</span><b>${m.kind==='inicial'?'Saldo inicial':'Salida'} ${money(m.amount)}</b><em>${esc(m.reason)}</em><button class="cc-lnk dim" data-cc="voidmove" data-id="${m.id}">Anular</button></div>`).join('')}</div>`:''}</div>
    <div class="cc-spw">${G().custody(cs.c.series,{from:C().addDays(today,-14),to:today,width:440,height:190})}<small>Saldo en custodia, últimos 15 días</small></div></article>`;
  return `${head}<div class="cc-kan${tienda?' two':''}">${colBox}${colBrinks}${colBank}</div>
    ${card('Sobres del buzón','El monto es lo contado, o lo declarado si aún no se cuenta. Toca «Contar» al recibirlo.',envTable(x),'','<button class="cc-btn sm pri" data-cc="envelope">＋ Sobre</button>')}`;
}
function render(){
  const root=$('cashRoot');if(!root)return;
  if(!isAdmin()){root.innerHTML='';return}
  if(!S.date)S.date=todayOp();
  if(!window.CashCalc||!window.CashCharts||partsError){root.innerHTML='<div class="cc-card"><p class="cc-err">No se cargó el módulo de control de efectivo. Recarga la página.</p></div>';return}
  if(S.status==='unavailable'||S.status==='error'||S.status==='idle'||!S.data){
    root.innerHTML=(S.loading||S.status==='idle')&&window.uiSkeleton?`<div class="cc-root">${head(null)}${window.uiSkeleton('Cargando control de efectivo…',{tabs:false})}</div>`:`<div class="cc-root">${head(null)}<div class="cc-card">${S.loading||S.status==='idle'?'<div class="cc-empty">Cargando…</div>':`<p class="cc-err">${esc(S.message)}</p>${S.status==='error'?'<button class="cc-btn" data-cc="reload">Reintentar</button>':''}`}</div></div>`;
    return;
  }
  const x=compute();S.last=x;
  const m=monthRange(),monthName=MONTHS[+m.from.slice(5,7)-1];
  const inR=d=>d>=x.r.from&&d<=x.r.to;
  const nTx=S.data.txs.filter(t=>inR(t.operational_date)).length,nEnv=S.data.envelopes.filter(e=>inR(e.operational_date)&&inArea(e.employee_id)).length;
  const hideTab=k=>(S.area==='tienda'&&(k==='depositos'||k==='aramco'||k==='controlador'))||(k==='controlador'&&!X.controladorView);
  if(hideTab(S.tab))S.tab='resumen';
  const tabs=[['resumen','Resumen'],['analisis','Análisis'],['trabajadoras','Trabajadoras',x.res.rows.length],['depositos','Depósitos Brink\'s',nTx],['sobres','Sobres y custodia',nEnv],['banco',S.area==='isla'?'Banco':'Banco y Klap'],['aramco','Aramco'],['controlador','Controlador'],['historial','Historial']]
    .filter(([k])=>!hideTab(k));
  const tabBar=`<div class="cc-tabs" role="tablist">${tabs.map(([k,l,n])=>`<button role="tab" aria-selected="${S.tab===k}" class="${S.tab===k?'on':''}" data-cc="tab" data-tab="${k}">${l}${n?`<span>${n}</span>`:''}</button>`).join('')}</div>`;
  const t=x.res.totals,pend=x.res.status!=='cuadrada';
  const heroNote=pend&&t.expected?'Mientras haya pendientes, lo «por resolver» no es un faltante.':'';
  let body='';
  if(S.tab==='analisis')body=analysis();
  else if(S.tab==='resumen')body=`<div class="cc-lay">
    <aside class="cc-rail">${morning()}${alerts(x)}
      ${card(`Calendario · ${monthName}`,'Toca un día para verlo.',G().calendar(+m.from.slice(0,4),+m.from.slice(5,7),x.days,S.mode==='day'?S.date:null),'cc-rcal')}</aside>
    <div class="cc-main">${heroB(x,heroNote)}${kpis(x)}
      ${card('Esperado contra rendido','La raya entre los dos puntos es lo que falta (roja) o sobra (azul). Toca una persona para ver su detalle.',G().dumbbell(x.res.rows,nameOf,{limit:10}),'','<button class="cc-lnk" data-cc="tab" data-tab="trabajadoras">Ver todas ›</button>')}</div>
  </div>`;
  else if(S.tab==='trabajadoras')body=workersMosaic(x)+card('Conciliación por trabajadora','Esperado iTam − Brink\'s − sobres verificados − ajustes aprobados. Toca una para ver sus depósitos y sobres.',workersTable(x),'','<button class="cc-btn sm" data-cc="csv">Exportar CSV</button>');
  else if(S.tab==='depositos')body=txTimeline(x)+card('Depósitos Brink\'s','Por turno, con su subtotal. El turno A se registra en la fecha en que termina. Solo se marca lo distinto: otro usuario, abono otro día, sin atribuir o sin sobres.',txTable(x),'',
    `<span class="cc-fl">${pendingTransfers().length?'<button class="cc-btn sm" data-cc="links">Enlazar sobres</button>':''}<select class="cc-in sm" data-cc="shift" aria-label="Turno"><option value="">Todos los turnos</option>${['A','B','C'].map(s=>`<option value="${s}" ${S.shift===s?'selected':''}>Turno ${s}</option>`).join('')}</select></span>`);
  else if(S.tab==='sobres')body=sobresView(x);
  else if(S.tab==='aramco')body=aramcoView();
  else if(S.tab==='controlador')body=X.controladorView();
  else if(S.tab==='banco')body=bankView();
  else body=`${card('Historial','Todo lo que se hizo, quién y cuándo. Nada se borra: lo anulado queda con su motivo.',auditList())}
    ${card('Importaciones','Un mismo archivo no se importa dos veces. Anular deja el registro y su motivo.',importsTable())}`;
  root.innerHTML=`<div class="cc-root${S.loading?' busy':''}">${head(x)}${tabBar}${body}</div>`;
  // En el celular la barra de pestañas se desplaza de lado: deja visible la pestaña abierta.
  const bar=root.querySelector('.cc-tabs'),on=bar?.querySelector('.on');
  if(bar&&on&&bar.scrollWidth>bar.clientWidth){const l=on.offsetLeft-bar.offsetLeft;if(l<bar.scrollLeft||l+on.offsetWidth>bar.scrollLeft+bar.clientWidth)bar.scrollLeft=Math.max(0,l-24)}
}

// Aviso de las secciones cuya tabla todavía no existe en el servidor: ese bloque lo dice y el resto sigue funcionando.
const NOT_YET='Esta parte todavía no está habilitada en el servidor.';

/* ------------------------------------------------------------------ capas (modales) */
function layer(html,cls=''){
  closeLayer();
  const el=document.createElement('div');el.className='cc-ov';el.id='ccLayer';
  el.innerHTML=`<div class="cc-mod ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(el);
  setTimeout(()=>el.querySelector('input:not([type=hidden]):not([type=file]),select,textarea,button.pri')?.focus(),30);
}
function closeLayer(){$('ccLayer')?.remove();S.imp=null;S.layer=null;S.back=null}
const err=t=>{const e=$('ccErr');if(e)e.textContent=t||''};
const foot=(ok,label='Guardar',extra='')=>`<div class="cc-err" id="ccErr"></div><div class="cc-mf">${extra}<button class="cc-btn" data-cc="cancel">Cancelar</button><button class="cc-btn pri" data-cc="${ok}" id="ccOk">${label}</button></div>`;
const empOptions=(sel,{blank='— Elegir —'}={})=>`<option value="">${blank}</option>${activeEmployees().map(e=>`<option value="${esc(e.id)}" ${sel===e.id?'selected':''}>${esc(e.name)}</option>`).join('')}`;
async function run(fn,okText){
  if(S.busy)return;S.busy=true;const b=$('ccOk');if(b)b.disabled=true;err('');
  try{await fn();closeLayer();if(okText)toast(okText);await load();return true}
  catch(e){err(e.message);return false}
  finally{S.busy=false;const b2=$('ccOk');if(b2)b2.disabled=false}
}
const val=id=>($(id)?.value??'').trim();
const num=id=>{const v=val(id).replace(/[.$\s]/g,'');return v===''?null:Number(v)};

/* sobres */
// Folio propuesto: AAMMDD-turno-iniciales (p. ej. 261206-C-MPC); si ya existe, -2, -3… Se puede cambiar a mano.
const initialsOf=name=>String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/\s+/).filter(w=>w.length>1).map(w=>w[0].toUpperCase()).join('').slice(0,4);
function suggestFolio(emp,date,shift){
  if(!emp||!date)return '';
  const base=`${date.slice(2,4)}${date.slice(5,7)}${date.slice(8,10)}${shift?'-'+shift:''}-${initialsOf(nameOf(emp))||'X'}`;
  const used=new Set(S.data.envelopes.map(e=>String(e.folio).toUpperCase()));
  let f=base,k=2;while(used.has(f.toUpperCase()))f=`${base}-${k++}`;
  return f;
}
// fromTx: crea el sobre de un depósito de custodia ya hecho y lo enlaza a ese depósito.
function openEnvelope(fromTx){
  const t=fromTx?S.data.txs.find(x=>x.id===fromTx):null;
  const left=t?+t.amount-S.data.links.filter(l=>l.brinks_tx===t.id).reduce((a,l)=>a+ +l.amount,0):0;
  const date=t?t.operational_date:S.mode==='day'?S.date:todayOp();
  layer(`<h3>Sobre del buzón</h3><p>${t?`Registra el sobre que fue en el depósito Brink's de <b>${money(t.amount)}</b> del ${dmy(t.started_at)} ${hm(t.started_at)}. Al guardar queda enlazado a ese depósito. Pon la <b>jornada en que se vendió</b> esa plata, no la del depósito.`:'Registra el sobre al sacarlo del buzón. Si lo cuentas ahora, ingresa el monto contado; si no, queda «Recibido» hasta contarlo.'}</p>
    <div class="cc-fg"><label class="cc-f">Trabajadora<select id="ccEmp" class="cc-in">${empOptions('')}</select></label>
    <label class="cc-f">Folio interno<input id="ccFolio" class="cc-in" maxlength="40" autocomplete="off" data-auto="1" placeholder="Se propone solo"><small>Propuesto: fecha-turno-iniciales. Puedes cambiarlo.</small></label>
    <label class="cc-f">Jornada<input id="ccDate" type="date" class="cc-in" value="${date}"></label>
    <label class="cc-f">Turno<select id="ccShift" class="cc-in"><option value="">—</option><option>A</option><option>B</option><option>C</option></select><small id="ccShiftHint"></small></label>
    <label class="cc-f">Monto declarado<input id="ccDecl" class="cc-in" inputmode="numeric" autocomplete="off" value="${t?left:''}"></label>
    <label class="cc-f">Monto contado (opcional)<input id="ccCount" class="cc-in" inputmode="numeric" autocomplete="off" value="${t?left:''}"></label></div>
    ${t?`<input type="hidden" id="ccFromTx" value="${t.id}">`:''}
    <div id="ccDiff" class="cc-mini"></div>
    <label class="cc-f">Observaciones<textarea id="ccNotes" class="cc-in" maxlength="500" rows="2"></textarea></label>
    <p class="cc-mini">Verifica: <b>${esc(userName())}</b>. El turno A se registra en la fecha en que termina. La foto del sobre queda para una próxima etapa.</p>
    ${foot('envelope-ok')}`);
}
function envHint(){
  const emp=val('ccEmp'),date=val('ccDate');
  const p=planned(emp).find(x=>x.date===date);
  if(p&&!val('ccShift'))$('ccShift').value=p.shift;
  const f=$('ccFolio');if(f&&f.dataset.auto==='1')f.value=suggestFolio(emp,date,val('ccShift'));
  const h=$('ccShiftHint');if(h)h.textContent=emp&&date?(p?`Planificado: turno ${p.shift}`:'Sin turno planificado ese día'):'';
  const d=num('ccDecl'),c=num('ccCount'),box=$('ccDiff');
  if(box)box.textContent=d!=null&&c!=null?(c===d?'Contado igual a lo declarado: quedará verificado.':`Diferencia ${money(c-d)}: quedará observado y necesitas una observación.`):'';
}
function saveEnvelope(){
  const env={employee_id:val('ccEmp'),folio:val('ccFolio'),operational_date:val('ccDate'),shift:val('ccShift')||null,declared:num('ccDecl'),counted:num('ccCount'),notes:val('ccNotes')};
  if(!env.employee_id)return err('Elige la trabajadora.');
  if(!env.folio)return err('Falta el folio.');
  if(env.declared==null||!(env.declared>=0))return err('Falta el monto declarado.');
  if(env.counted!=null&&env.counted!==env.declared&&env.notes.length<5)return err('El contado no coincide con lo declarado: escribe una observación.');
  const tx=val('ccFromTx');
  run(async()=>{
    const e=await rpc('cash_envelope_create',{p_company_id:companyId(),p_env:env});
    if(tx)await rpc('cash_custody_link',{p_company_id:companyId(),p_tx:tx,p_envelope_id:e.id,p_amount:env.counted??env.declared});
  },tx?'Sobre registrado y enlazado al depósito.':'Sobre registrado.');
}
function openCount(id){
  const e=S.data.envelopes.find(x=>x.id===id);if(!e)return;
  layer(`<h3>Contar sobre ${esc(e.folio)}</h3><p>${esc(nameOf(e.employee_id))} · ${dmy(e.operational_date)} · turno ${e.shift||'—'} · declarado ${money(e.declared)}</p>
    <label class="cc-f">Monto contado<input id="ccCount" class="cc-in big" inputmode="numeric" value="${e.counted??''}"></label>
    <label class="cc-f">Nota (obligatoria si no coincide)<textarea id="ccNotes" class="cc-in" rows="2" maxlength="300"></textarea></label>
    <input type="hidden" id="ccId" value="${e.id}">${foot('count-ok','Guardar conteo')}`);
}
function saveCount(){
  const c=num('ccCount');if(c==null||!(c>=0))return err('Ingresa el monto contado.');
  run(()=>rpc('cash_envelope_verify',{p_company_id:companyId(),p_id:val('ccId'),p_counted:c,p_note:val('ccNotes')||null}),'Conteo guardado.');
}
/* back: ventana a la que se vuelve al cancelar o después de guardar (por ejemplo, la del Pago iTam). */
function openReason(title,text,action,id,label='Anular',back=null){
  layer(`<h3>${title}</h3><p>${text}</p><label class="cc-f">Motivo<textarea id="ccNotes" class="cc-in" rows="2" maxlength="300"></textarea></label><input type="hidden" id="ccId" value="${esc(id)}">${foot(action,label)}`);
  S.back=back;
}
// Guarda con motivo y, si salió bien, vuelve a la ventana anterior.
function runBack(fn,okText){const back=S.back;return run(fn,okText).then(ok=>{if(ok&&back)back()})}

/* atribución y enlaces de custodia */
// Depósitos guardados en una jornada/turno que empieza después de su hora (asignaciones antiguas a corregir).
function misassigned(){
  return S.data.txs.filter(t=>t.operational_date&&C().beforeShiftStart(String(t.started_at).slice(0,19),t.operational_date,t.shift))
    .sort((a,b)=>String(a.started_at).localeCompare(String(b.started_at)));
}
// Abre la atribución con la jornada y turno que corresponden a la hora del depósito.
function openRefix(id){
  const t=S.data.txs.find(x=>x.id===id);if(!t)return;
  const s=C().assignShift(String(t.started_at).slice(0,19),t.employee_id?planned(t.employee_id):null,{others:depositTimes(t.employee_id,t.id)});
  openAttr(id,{date:s.date,shift:s.shift,note:`Corrección: el depósito de las ${hm(t.started_at)} es anterior al inicio del turno ${t.shift} del ${dmy(t.operational_date)}.`});
}
function openAttr(id,fix){
  const t=S.data.txs.find(x=>x.id===id);if(!t)return;
  const links=S.data.links.filter(l=>l.brinks_tx===id),used=links.reduce((s,l)=>s+ +l.amount,0);
  const envs=S.data.envelopes.filter(e=>e.status!=='anulado').map(e=>({e,left:(e.counted==null?+e.declared:+e.counted)-linkedOf(e.id)})).filter(o=>o.left>0);
  const sug=I().matchPerson({source:'brinks',name:t.user_name,rut:t.user_ref},people(),aliases());
  layer(`<h3>Depósito Brink's ${money(t.amount)}</h3><p>${esc(t.user_name)} · ${dmy(t.started_at)} ${hm(t.started_at)} · abono ${dmy(t.deposit_date)} · transacción ${esc(t.tx_id)}</p>
    <div class="cc-fg"><label class="cc-f">Tipo<select id="ccKind" class="cc-in">${Object.entries(KIND_LABEL).map(([k,l])=>`<option value="${k}" ${t.kind===k?'selected':''}>${l}</option>`).join('')}</select></label>
    <label class="cc-f" id="ccEmpWrap">Trabajadora<select id="ccEmp" class="cc-in">${empOptions(t.employee_id||'')}</select>${sug.suggestions?.length?`<small>Sugerida por nombre: ${sug.suggestions.map(nameOf).map(esc).join(', ')}. Confírmala solo si estás segura.</small>`:''}</label>
    <label class="cc-f">Jornada<input id="ccDate" type="date" class="cc-in" value="${fix?fix.date:t.operational_date}"></label>
    <label class="cc-f">Turno<select id="ccShift" class="cc-in">${['A','B','C'].map(s=>`<option ${(fix?fix.shift:t.shift)===s?'selected':''}>${s}</option>`).join('')}</select></label></div>
    ${fix?`<div class="cc-mini">Estaba en jornada ${dmy(t.operational_date)} turno ${esc(t.shift)}, que empieza después de la hora del depósito. Se propone jornada ${dmy(fix.date)} turno ${esc(fix.shift)}.</div>`:''}
    <label class="cc-chk"><input type="checkbox" id="ccRemember"> Recordar para este usuario Brink's (ID ${esc(t.user_ref)})</label>
    <label class="cc-f">Motivo o respaldo (opcional)<input id="ccNotes" class="cc-in" maxlength="200" value="${fix?esc(fix.note):''}"></label>
    <input type="hidden" id="ccId" value="${t.id}">
    ${t.kind==='custodia'?`<h4>Sobres en esta transferencia · ${money(used)} de ${money(t.amount)}</h4>
      ${links.length?links.map(l=>{const e=S.data.envelopes.find(x=>x.id===l.envelope_id);return `<div class="cc-li"><span>${esc(e?.folio||'?')} · ${esc(nameOf(e?.employee_id))}</span><b>${money(l.amount)}</b><button class="cc-lnk dim" data-cc="unlink" data-id="${l.id}">Quitar</button></div>`}).join(''):'<div class="cc-mini">Aún no hay sobres enlazados.</div>'}
      ${used<+t.amount&&envs.length?`<div class="cc-fg"><label class="cc-f">Sobre<select id="ccEnv" class="cc-in">${envs.map(o=>`<option value="${o.e.id}" data-left="${o.left}">${esc(o.e.folio)} · ${esc(nameOf(o.e.employee_id))} · quedan ${money(o.left)}</option>`).join('')}</select></label>
        <label class="cc-f">Monto<input id="ccLinkAmt" class="cc-in" inputmode="numeric" value="${Math.min(+t.amount-used,envs[0].left)}"></label></div>
        <button class="cc-btn" data-cc="link">Enlazar sobre</button>`:''}
      ${used<+t.amount?`<button class="cc-btn" data-cc="envfromtx" data-id="${t.id}">＋ Registrar el sobre de este depósito</button>`:''}`:''}
    ${foot('attr-ok','Guardar atribución')}`,'wide');
  attrToggle();
}
function attrToggle(){const k=val('ccKind'),w=$('ccEmpWrap');if(w)w.style.display=k==='trabajadora'?'':'none'}
function saveAttr(){
  const id=val('ccId'),kind=val('ccKind'),emp=kind==='trabajadora'?val('ccEmp'):null;
  if(kind==='trabajadora'&&!emp)return err('Elige la trabajadora.');
  const t=S.data.txs.find(x=>x.id===id);
  run(async()=>{
    if($('ccRemember')?.checked&&kind!=='sin_atribuir')
      await rpc('cash_alias_save',{p_company_id:companyId(),p_source:'brinks',p_key:I().aliasKey('brinks',t.user_name,t.user_ref),p_employee_id:kind==='trabajadora'?emp:'@'+kind,p_active:true});
    await rpc('cash_brinks_attribute',{p_company_id:companyId(),p_tx:id,p_kind:kind,p_employee_id:emp,p_operational_date:val('ccDate'),p_shift:val('ccShift'),p_reason:val('ccNotes')||null});
  },'Atribución guardada.');
}
async function link(){
  const amt=num('ccLinkAmt');if(!(amt>0))return err('Ingresa el monto del sobre que fue en esta transferencia.');
  const id=val('ccId');
  try{await rpc('cash_custody_link',{p_company_id:companyId(),p_tx:id,p_envelope_id:val('ccEnv'),p_amount:amt});toast('Sobre enlazado.');await load();openAttr(id)}
  catch(e){err(e.message)}
}
async function unlink(linkId){
  const id=val('ccId');
  try{await rpc('cash_custody_link_void',{p_company_id:companyId(),p_id:linkId,p_reason:'Enlace corregido desde el depósito'});await load();openAttr(id)}
  catch(e){err(e.message)}
}

/* enlace de transferencias de custodia con sobres */
// Transferencias de custodia (todas las fechas) con monto aún sin enlazar a sobres.
function pendingTransfers(){
  return S.data.custodyTx.map(t=>({...t,remaining:+t.amount-S.data.links.filter(l=>l.brinks_tx===t.id).reduce((s,l)=>s+ +l.amount,0)}))
    .filter(t=>t.remaining>0).sort((a,b)=>String(a.started_at).localeCompare(String(b.started_at)));
}
function envelopesInCustody(a=S.area){
  return S.data.envelopes.filter(e=>e.status!=='anulado'&&(a==='todo'||areaOf(e.employee_id)===a)).map(e=>({id:e.id,folio:e.folio,employeeId:e.employee_id,date:e.operational_date,receivedDate:e.received_on,
    remaining:(e.counted==null?+e.declared:+e.counted)-linkedOf(e.id)})).filter(e=>e.remaining>0);
}
const suggestions=pt=>C().suggestLinks(pt.map(t=>({txId:t.id,date:t.operational_date,amount:+t.amount,remaining:t.remaining})),envelopesInCustody('isla'));
function openLinks(afterImport){
  const pt=pendingTransfers(),envs=envelopesInCustody('isla'),sug=suggestions(pt);
  if(!pt.length){toast('No hay depósitos de custodia por enlazar.');return}
  const row=t=>{const g=sug[t.id],el=envs.filter(e=>(e.receivedDate||e.date)<=t.operational_date);
    const note=g.envelopeId?(g.alternatives?`Mismo monto. Hay ${g.alternatives} sobre(s) más con ese monto: revisa el folio.`:'Mismo monto que el sobre.'):el.length?'No calza con ningún sobre: elige uno o déjalo para revisar.':'No hay sobres en custodia recibidos hasta ese día.';
    return `<div class="cc-lk${g.envelopeId?' ok':''}" data-tx="${t.id}" data-left="${t.remaining}">
      <div><b>${money(t.amount)}</b><small>${dmy(t.started_at)} ${hm(t.started_at)} · ${esc(t.user_name||'')}${t.remaining<+t.amount?` · faltan ${money(t.remaining)}`:''}</small></div>
      <select class="cc-in sm" data-cc="lk-env"><option value="">— Sin enlazar —</option>${el.map(e=>`<option value="${e.id}" data-left="${e.remaining}" ${g.envelopeId===e.id?'selected':''}>${esc(e.folio)} · ${esc(nameOf(e.employeeId))} · ${dmy(e.date)} · queda ${money(e.remaining)}</option>`).join('')}</select>
      <input class="cc-in sm" data-cc="lk-amt" inputmode="numeric" value="${g.envelopeId?g.amount:''}" aria-label="Monto a enlazar">
      <label class="cc-chk sm"><input type="checkbox" data-cc="lk-on" ${g.envelopeId?'checked':''}> Enlazar</label>
      <em>${note}${el.length?'':` <button class="cc-lnk" data-cc="envfromtx" data-id="${t.id}">Registrar el sobre</button>`}</em></div>`};
  layer(`<h3>Enlazar depósitos de custodia con sobres</h3>
    <p>${afterImport?'Se importaron depósitos de administración. ':''}Cada depósito que hace administración con dinero del buzón se enlaza al sobre que llevó: así no se cuenta dos veces y la custodia cuadra. Se sugiere el sobre con el mismo monto; confirma revisando el folio.</p>
    <div class="cc-lks">${pt.map(row).join('')}</div>
    <p class="cc-mini">Si un depósito llevó varios sobres, enlaza uno aquí y los demás desde «Sobres» en la tabla de depósitos.</p>
    ${foot('links-ok','Enlazar marcados')}`,'wide');
}
function linkRowChange(sel){
  const r=sel.closest('.cc-lk'),opt=sel.selectedOptions[0],amt=r.querySelector('[data-cc="lk-amt"]'),on=r.querySelector('[data-cc="lk-on"]');
  if(!sel.value){amt.value='';on.checked=false;return}
  amt.value=Math.min(+r.dataset.left,+opt.dataset.left);on.checked=true;
}
function saveLinks(){
  const rows=[...document.querySelectorAll('#ccLayer .cc-lk')].map(r=>({tx:r.dataset.tx,env:r.querySelector('[data-cc="lk-env"]').value,
    amt:Number(String(r.querySelector('[data-cc="lk-amt"]').value).replace(/[.$\s]/g,'')),on:r.querySelector('[data-cc="lk-on"]').checked})).filter(r=>r.on);
  if(!rows.length)return err('Marca al menos un depósito para enlazar.');
  if(rows.some(r=>!r.env||!(r.amt>0)))return err('Cada depósito marcado necesita un sobre y un monto mayor que cero.');
  const used={};for(const r of rows){used[r.env]=(used[r.env]||0)+r.amt}
  const envs=Object.fromEntries(envelopesInCustody('todo').map(e=>[e.id,e]));
  const over=Object.entries(used).find(([id,a])=>a>(envs[id]?.remaining||0));
  if(over)return err(`El sobre ${envs[over[0]]?.folio||''} quedaría con más enlazado de lo que tiene.`);
  run(async()=>{for(const r of rows)await rpc('cash_custody_link',{p_company_id:companyId(),p_tx:r.tx,p_envelope_id:r.env,p_amount:r.amt})},
    `${rows.length} depósito(s) enlazado(s).`);
}

/* custodia */
function openMove(kind){
  layer(`<h3>${kind==='inicial'?'Saldo inicial de custodia':'Otra salida autorizada'}</h3>
    <p>${kind==='inicial'?'El dinero que administración tenía guardado al empezar este control. Solo hay uno; para cambiarlo, anúlalo con un motivo.':'Dinero que sale de la custodia sin ir a Brink\'s (por ejemplo, un pago autorizado). Deja el respaldo en el motivo.'}</p>
    <div class="cc-fg"><label class="cc-f">Fecha<input id="ccDate" type="date" class="cc-in" value="${todayOp()}"></label><label class="cc-f">Monto<input id="ccAmt" class="cc-in" inputmode="numeric"></label></div>
    <label class="cc-f">Motivo<input id="ccNotes" class="cc-in" maxlength="300"></label><input type="hidden" id="ccKind" value="${kind}">${foot('move-ok')}`);
}
function saveMove(){
  const amt=num('ccAmt');if(!(amt>0))return err('El monto debe ser mayor que cero.');
  if(val('ccNotes').length<3)return err('Escribe el motivo.');
  run(()=>rpc('cash_custody_move',{p_company_id:companyId(),p_kind:val('ccKind'),p_moved_on:val('ccDate'),p_amount:amt,p_reason:val('ccNotes')}),'Movimiento registrado.');
}

/* trabajadora (detalle) y ajustes */
function openWorker(id){
  const x=S.last;if(!x)return;
  const r=x.res.rows.find(o=>o.employeeId===id)||{expected:0,brinks:0,envelopes:0,adjustments:0,difference:0,status:'pendiente',reasons:[]};
  const inR=d=>d>=x.r.from&&d<=x.r.to;
  const lines=S.data.lines.filter(l=>l.employee_id===id&&inR(l.operational_date));
  const txs=S.data.txs.filter(t=>t.employee_id===id&&t.kind==='trabajadora'&&inR(t.operational_date));
  const envs=S.data.envelopes.filter(e=>e.employee_id===id&&inR(e.operational_date));
  const adjs=S.data.adjustments.filter(a=>a.employee_id===id&&inR(a.operational_date));
  const [cls,ic,lab]=G().STATUS[r.status]||G().STATUS.pendiente;
  layer(`<h3>${esc(nameOf(id))}</h3><p>${esc(periodLabel())} · <span class="cc-st ${cls}">${ic} ${lab}</span></p>
    <div class="cc-wk"><div><small>Esperado iTam</small><b>${money(r.expected)}</b></div><div><small>Brink's</small><b>${money(r.brinks)}</b></div><div><small>Sobres</small><b>${money(r.envelopes)}</b></div><div><small>Ajustes</small><b>${money(r.adjustments)}</b></div><div><small>Diferencia</small><b>${money(r.difference)}</b></div></div>
    ${r.reasons.length?`<div class="cc-note">Pendiente por: ${r.reasons.map(esc).join(' · ')}</div>`:''}
    <h4>Ventas iTam</h4>${lines.length?lines.map(l=>`<div class="cc-li"><span>${dmy(l.operational_date)} · ${esc(l.method)}</span><b>${money(l.sales)}</b><em>${+l.cash?`efectivo ${money(l.cash)}`:''}</em></div>`).join(''):'<div class="cc-mini">Sin líneas iTam.</div>'}
    <h4>Depósitos Brink's</h4>${txs.length?txs.map(t=>`<div class="cc-li"><span>${dmy(t.started_at)} ${hm(t.started_at)} · turno ${t.shift||'—'}</span><b>${money(t.amount)}</b></div>`).join(''):'<div class="cc-mini">Sin depósitos identificados.</div>'}
    <h4>Sobres</h4>${envs.length?envs.map(e=>`<div class="cc-li"><span>${esc(e.folio)} · ${dmy(e.operational_date)} · ${ENV_LABEL[e.status]}</span><b>${money(e.counted??e.declared)}</b></div>`).join(''):'<div class="cc-mini">Sin sobres.</div>'}
    <h4>Ajustes</h4>${adjs.length?adjs.map(a=>`<div class="cc-li"><span>${dmy(a.operational_date)} · ${esc(a.reason)}${a.document_ref?` · ${esc(a.document_ref)}`:''}</span><b>${money(a.amount)}</b>
      ${a.status==='pendiente'?`<button class="cc-lnk" data-cc="adj-approve" data-id="${a.id}" data-emp="${esc(id)}">Aprobar</button><button class="cc-lnk dim" data-cc="adj-reject" data-id="${a.id}" data-emp="${esc(id)}">Rechazar</button>`:`<em>${a.status==='aprobado'?'Aprobado':'Rechazado'} por ${esc(a.decided_by_name||'')}</em>`}</div>`).join(''):'<div class="cc-mini">Sin ajustes.</div>'}
    <details class="cc-adj"><summary>Registrar un ajuste documentado</summary>
      <div class="cc-fg"><label class="cc-f">Jornada<input id="ccDate" type="date" class="cc-in" value="${x.r.to}"></label><label class="cc-f">Monto (positivo rebaja la diferencia)<input id="ccAmt" class="cc-in" inputmode="numeric"></label></div>
      <label class="cc-f">Motivo<input id="ccNotes" class="cc-in" maxlength="500"></label><label class="cc-f">Documento de respaldo<input id="ccDoc" class="cc-in" maxlength="200"></label>
      <button class="cc-btn" data-cc="adj-ok">Registrar ajuste</button></details>
    <input type="hidden" id="ccId" value="${esc(id)}"><div class="cc-err" id="ccErr"></div><div class="cc-mf"><button class="cc-btn" data-cc="cancel">Cerrar</button></div>`,'wide');
}
async function saveAdj(){
  const v=val('ccAmt').replace(/[.$\s]/g,''),amt=Number(v);
  if(!v||!Number.isFinite(amt)||amt===0)return err('El monto debe ser distinto de cero.');
  if(val('ccNotes').length<5)return err('Escribe el motivo del ajuste.');
  const id=val('ccId');
  try{await rpc('cash_adjustment_request',{p_company_id:companyId(),p_adj:{employee_id:id,operational_date:val('ccDate'),amount:amt,reason:val('ccNotes'),document_ref:val('ccDoc')||null}});toast('Ajuste registrado: queda pendiente de aprobación.');await load();openWorker(id)}
  catch(e){err(e.message)}
}
async function decideAdj(adjId,emp,status){
  if(status==='rechazado')return openReason('Rechazar ajuste','El ajuste no cuenta y queda registrado con el motivo del rechazo.','adj-reject-ok',adjId,'Rechazar',()=>openWorker(emp));
  try{await rpc('cash_adjustment_decide',{p_company_id:companyId(),p_id:adjId,p_status:status,p_note:null});await load();openWorker(emp)}
  catch(e){err(e.message)}
}
function saveRejectAdj(){
  if(val('ccNotes').length<5)return err('Escribe por qué se rechaza.');
  runBack(()=>rpc('cash_adjustment_decide',{p_company_id:companyId(),p_id:val('ccId'),p_status:'rechazado',p_note:val('ccNotes')}),'Ajuste rechazado.');
}

/* jornadas */
function openClose(){
  const x=withArea('todo',compute),t=x.res.totals,diff=t.expected-t.identified-t.envelopesVerified-t.adjustments,ok=x.res.status==='cuadrada';
  layer(`<h3>Cerrar jornada del ${dmy(S.date)}</h3>
    <p>Al cerrar se guarda una foto de los totales${S.area!=='todo'?' de <b>toda la estación</b> (isla y tienda)':''} y la jornada no acepta cambios hasta reabrirla con un motivo.</p>
    <div class="cc-wk"><div><small>Esperado</small><b>${money(t.expected)}</b></div><div><small>Brink's identificado</small><b>${money(t.identified)}</b></div><div><small>Sobres</small><b>${money(t.envelopesVerified)}</b></div><div><small>Por atribuir</small><b>${money(t.unattributed)}</b></div><div><small>Diferencia</small><b>${money(diff)}</b></div></div>
    ${ok?'<div class="cc-note good">✓ La jornada está cuadrada.</div>':`<div class="cc-note warn">! La jornada no está cuadrada: ${x.res.pending.concat(x.res.rows.filter(r=>r.status!=='cuadrada').map(r=>`${nameOf(r.employeeId)} ${money(r.difference)}`)).map(esc).join(' · ')||'hay diferencias'}. Si cierras igual, deja documentado el motivo.</div>`}
    <label class="cc-f">Nota de cierre${ok?' (opcional)':''}<textarea id="ccNotes" class="cc-in" rows="2" maxlength="300"></textarea></label>
    <input type="hidden" id="ccOkState" value="${ok?1:0}">${foot('close-ok','Cerrar jornada')}`,'wide');
}
function saveClose(){
  const x=withArea('todo',compute),ok=val('ccOkState')==='1',note=val('ccNotes');
  if(!ok&&note.length<5)return err('La jornada tiene pendientes: escribe el motivo del cierre.');
  const t=x.res.totals;
  const snapshot={status:x.res.status,expected:t.expected,brinks:t.brinksTotal,identified:t.identified,unattributed:t.unattributed,custodyTransfers:t.custodyTransfers,
    envelopesVerified:t.envelopesVerified,envelopesPending:t.envelopesPending,adjustments:t.adjustments,pending:x.res.pending,
    rows:x.res.rows.map(r=>({employeeId:r.employeeId,expected:r.expected,brinks:r.brinks,envelopes:r.envelopes,adjustments:r.adjustments,difference:r.difference,status:r.status}))};
  run(()=>rpc('cash_day_set',{p_company_id:companyId(),p_date:S.date,p_action:'cierre',p_note:note||null,p_snapshot:snapshot}),'Jornada cerrada.');
}
async function dayAction(action){
  try{await rpc('cash_day_set',{p_company_id:companyId(),p_date:S.date,p_action:action,p_note:null,p_snapshot:null});await load()}
  catch(e){toast(e.message)}
}

/* CSV de la conciliación (solo lo que se ve en pantalla) */
function exportCsv(){
  const x=S.last;if(!x)return;
  const cell=v=>`"${String(v).replace(/"/g,'""')}"`;
  const lines=[['Trabajadora','Esperado iTam','Brinks','Sobres verificados','Sobres sin contar','Ajustes','Diferencia','Estado','Pendiente por'].map(cell).join(';')];
  x.res.rows.forEach(r=>lines.push([nameOf(r.employeeId),r.expected,r.brinks,r.envelopes,r.envelopesPending,r.adjustments,r.difference,r.status,r.reasons.join(' / ')].map(cell).join(';')));
  const blob=new Blob(['﻿'+lines.join('\n')],{type:'text/csv;charset=utf-8'}),a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=`conciliacion_efectivo_${x.r.from}_${x.r.to}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}

/* ------------------------------------------------------------------ eventos */
function onClick(ev){
  const el=ev.target.closest('[data-cc]');if(!el)return;
  const a=el.dataset.cc,id=el.dataset.id;
  if(el.tagName==='SELECT'||el.tagName==='INPUT')return;
  const act={
    reload:load,import:()=>openImport(el.dataset.kind),envelope:openEnvelope,cancel:()=>{const back=S.back;closeLayer();if(back)back()},
    mode:()=>{S.mode=el.dataset.mode;load()},prev:()=>shiftPeriod(-1),next:()=>shiftPeriod(1),today:()=>{S.date=todayOp();load()},
    day:()=>{S.mode='day';S.date=el.dataset.date;load()},worker:()=>openWorker(id),self:openSelf,selfcross:()=>{closeLayer();S.cross='pes';S.tab='aramco';render()},
    sort:()=>{const t=el.dataset.t,k=el.dataset.k,cur=S.sort[t];S.sort[t]={k,dir:cur&&cur.k===k?-cur.dir:(k==='n'||k==='f'||k==='u'||k==='h'||k==='j'?1:-1)};render()},
    moretx:()=>{S.showTx=!S.showTx;render()},moreenv:()=>{S.showEnv=!S.showEnv;render()},wopen:()=>{S.openWorker=S.openWorker===id?null:id;render()},csv:exportCsv,
    attr:()=>openAttr(id),attrdot:()=>openAttr(id),envfromtx:()=>openEnvelope(id),refix:()=>openRefix(id),'attr-ok':saveAttr,link,unlink:()=>unlink(id),
    count:()=>openCount(id),'count-ok':saveCount,'envelope-ok':saveEnvelope,
    voidenv:()=>openReason('Anular sobre','El sobre deja de contar, pero queda registrado con el motivo.','voidenv-ok',id),
    'voidenv-ok':()=>{if(val('ccNotes').length<5)return err('Escribe el motivo.');run(()=>rpc('cash_envelope_void',{p_company_id:companyId(),p_id:val('ccId'),p_reason:val('ccNotes')}),'Sobre anulado.')},
    voidimp:()=>openReason('Anular importación','Sus líneas dejan de contar, pero el archivo y su motivo quedan registrados. Después puedes volver a importarlo.','voidimp-ok',id),
    'voidimp-ok':()=>{if(val('ccNotes').length<5)return err('Escribe el motivo.');run(()=>rpc('cash_import_void',{p_company_id:companyId(),p_import_id:val('ccId'),p_reason:val('ccNotes')}),'Importación anulada.')},
    identify:()=>openIdentify(id),'identify-ok':saveIdentify,
    move:()=>openMove(el.dataset.kind),'move-ok':saveMove,
    voidmove:()=>openReason('Anular movimiento de custodia','El movimiento deja de contar y queda registrado con el motivo.','voidmove-ok',id),
    'voidmove-ok':()=>{if(val('ccNotes').length<5)return err('Escribe el motivo.');run(()=>rpc('cash_custody_move_void',{p_company_id:companyId(),p_id:val('ccId'),p_reason:val('ccNotes')}),'Movimiento anulado.')},
    'adj-ok':saveAdj,'adj-approve':()=>decideAdj(id,el.dataset.emp,'aprobado'),'adj-reject':()=>decideAdj(id,el.dataset.emp,'rechazado'),'adj-reject-ok':saveRejectAdj,
    review:()=>dayAction('revision'),unreview:()=>dayAction('pendiente'),close:openClose,'close-ok':saveClose,
    reopen:()=>openReason(`Reabrir jornada del ${dmy(S.date)}`,'Queda en revisión. Se registra quién la reabrió, cuándo y por qué; la foto del cierre se conserva.','reopen-ok',S.date,'Reabrir'),
    'reopen-ok':()=>{if(val('ccNotes').length<5)return err('Escribe el motivo de la reapertura.');run(()=>rpc('cash_day_set',{p_company_id:companyId(),p_date:S.date,p_action:'reapertura',p_note:val('ccNotes'),p_snapshot:null}),'Jornada reabierta.')},
    'import-ok':saveImport,tab:()=>{S.tab=el.dataset.tab;closeLayer();render();document.getElementById('cashRoot')?.scrollIntoView({block:'start',behavior:'smooth'})},alerts:()=>{S.showAlerts=!S.showAlerts;render()},alertsm:()=>{S.showAlerts=true;render()},area:()=>{S.area=el.dataset.area;try{localStorage.setItem('cc.area',S.area)}catch(e){}render()},trend:()=>{S.trendDays=+el.dataset.days||30;render()},audf:()=>{S.audf=el.dataset.f;render()},moreaud:()=>{S.showAudit=!S.showAudit;render()},links:()=>openLinks(false),'links-ok':saveLinks,
    cross:()=>{S.cross=el.dataset.k;render()},pago:()=>openPago(el.dataset.day),'pi-use':()=>piUse(el),'pi-ok':savePago,'pi-void':()=>voidPago(id),'pi-void-ok':saveVoidPago,
    bank:openBank,'bank-ok':saveBank,banklink:()=>openBankLink(id),'banklink-ok':saveBankLink,receipt:()=>openReceipt(id),
    voidbank:()=>openReason('Anular depósito en el banco','Sus sobres vuelven a quedar por depositar. El depósito y el motivo quedan registrados.','voidbank-ok',id),
    'voidbank-ok':()=>{if(val('ccNotes').length<5)return err('Escribe el motivo.');run(()=>rpc('cash_bank_deposit_void',{p_company_id:companyId(),p_id:val('ccId'),p_reason:val('ccNotes')}),'Depósito anulado.')},
    'morning-done':morningDone,'morning-retry':morningRetry
  }[a];
  if(act){ev.preventDefault();act();return}
  if(X.ctlClick&&X.ctlClick(el))ev.preventDefault();
}
function onChange(ev){
  const el=ev.target;
  if(el.id==='ccFile'&&el.files?.[0])return readImport(el.files[0]);
  if(el.id==='ccKind')return attrToggle();
  if(el.id==='ccPiKind')return piToggle();
  if(el.id==='ccReceipt'){const n=$('ccReceiptName');if(n)n.textContent=el.files?.[0]?.name||'';return}
  if($('ccBankEnvs')){if(el.id==='ccDate')return bankEnvs();if(el.closest('.cc-pk')||el.id==='ccAmt')return bankSum()}
  if(el.closest?.('#ccPiDeps'))return piDepSum();
  if(el.dataset?.cc==='lk-env')return linkRowChange(el);
  if(el.id==='ccImpDate'&&S.imp){S.imp.date=el.value;renderImport();return}
  if(['ccEmp','ccDate','ccShift'].includes(el.id)&&$('ccFolio'))envHint();
  const a=el.dataset?.cc;
  if(a==='date'&&el.value){S.date=el.value;load()}
  if(a==='shift'){S.shift=el.value;render()}
  if(a==='imp-choice'&&S.imp){const c=S.imp.choices[el.dataset.key]||{remember:true};S.imp.choices[el.dataset.key]={...c,id:el.value}}
  if(a==='imp-remember'&&S.imp){const c=S.imp.choices[el.dataset.key]||{id:''};S.imp.choices[el.dataset.key]={...c,remember:el.checked}}
}
let tip=null;
function onOver(ev){
  const el=ev.target.closest?.('[data-tip]');
  if(!el||!el.closest('.cc-root')){if(tip)tip.hidden=true;return}
  if(!tip){tip=document.createElement('div');tip.className='cc-tip';tip.setAttribute('role','tooltip');document.body.appendChild(tip)}
  tip.textContent=el.dataset.tip;tip.hidden=false;
  const r=el.getBoundingClientRect(),w=tip.offsetWidth;
  tip.style.left=`${Math.min(window.innerWidth-w-8,Math.max(8,r.left+r.width/2-w/2))}px`;
  tip.style.top=`${Math.max(8,r.top-tip.offsetHeight-8+window.scrollY)}px`;
}

/* ------------------------------------------------------------------ montaje en Finanzas */
function mount(){
  const panel=document.querySelector('[data-finance-panel="deposits"]');
  if(!panel||$('cashRoot'))return;
  const root=document.createElement('div');root.id='cashRoot';
  const legacy=document.createElement('details');legacy.className='cc-legacy';
  legacy.innerHTML='<summary>Registros anteriores de «Depósitos y arqueo» (solo lectura)</summary>';
  [...panel.childNodes].forEach(n=>legacy.appendChild(n));
  panel.appendChild(root);panel.appendChild(legacy);
  const tab=document.querySelector('[data-finance-tab="deposits"]');
  if(tab)tab.innerHTML=(tab.querySelector('.ft-ico')?.outerHTML||'')+'Control de efectivo';
}
function onTab(){
  const panel=document.querySelector('[data-finance-panel="deposits"]');
  // El selector de mes y «◎ Hoy» de Finanzas no mueven esta pestaña: se ocultan mientras está abierta (tiene su propio período).
  document.body.classList.toggle('cc-tab-on',!!panel?.classList.contains('active'));
  if(panel?.classList.contains('active')&&isAdmin()&&S.status!=='ready'&&!S.loading)load();
}
function init(){
  mount();
  // Finanzas cambia de pestaña y redibuja con funciones globales: se envuelven para cargar al abrir esta pestaña.
  ['switchFinanceTab','renderFinance'].forEach(fn=>{const prev=window[fn];if(typeof prev==='function')window[fn]=function(){const r=prev.apply(this,arguments);setTimeout(onTab,0);return r}});
  document.addEventListener('click',ev=>{if(ev.target.closest('#cashRoot,#ccLayer'))onClick(ev);if(ev.target.id==='ccLayer')closeLayer()});
  document.addEventListener('change',ev=>{if(ev.target.closest('#cashRoot,#ccLayer'))onChange(ev)});
  document.addEventListener('input',ev=>{if($('ccBankEnvs')&&(ev.target.id==='ccAmt'||ev.target.closest('.cc-pk')))bankSum();if(ev.target.closest?.('#ccPiDeps'))piDepSum();if(ev.target.id==='ccFolio')ev.target.dataset.auto=ev.target.value?'0':'1';if(ev.target.closest('#ccLayer')&&['ccDecl','ccCount'].includes(ev.target.id)&&$('ccFolio'))envHint()});
  document.addEventListener('keydown',ev=>{
    if(ev.key==='Escape'&&$('ccLayer'))closeLayer();
    if(ev.key==='Enter'&&ev.target.matches?.('#cashRoot tr[data-cc="self"]'))openSelf();
    if(ev.key==='Enter'&&ev.target.matches?.('#cashRoot tr[data-cc="wopen"]')){const id=ev.target.dataset.id;S.openWorker=S.openWorker===id?null:id;render();document.querySelector(`#cashRoot tr[data-cc="wopen"][data-id="${CSS.escape(id)}"]`)?.focus()}
  });
  document.addEventListener('mouseover',onOver);
  document.addEventListener('focusin',onOver);
  window.addEventListener('scroll',()=>{if(tip)tip.hidden=true},{passive:true});
  onTab();
}
/* ------------------------------------------------------------------ partes */
// Cada sección recibe lo común (y lo de las secciones anteriores) en X y devuelve sus funciones. Si falta un archivo,
// la pestaña lo dice en vez de fallar a medias.
const X={$,esc,C,I,G,money,toast,client,companyId,userName,isAdmin,pad,dmy,hm,MONTHS,SHEETJS_URL,SHEETJS_SRI,MAX_BYTES,KIND_LABEL,
  ENV_LABEL,MESSAGES,nowLocal,todayOp,S,toError,rpc,q,PAGE,MAX_ROWS,pages,range,prevRange,monthRange,TREND_MAX,
  trendRange,periodLabel,periodShort,shiftPeriod,employees,activeEmployees,nameOf,people,areaOf,inArea,
  AREA_LABEL,withArea,planned,depositTimes,aliases,load,calcInput,storedDay,dayRows,custodyCalc,compute,delta,
  kpi,stateChip,head,alerts,kpis,heroB,pctPoints,side,sideRows,workersMosaic,txTimeline,moneyFlow,finalDay,signOf,cumulative,cumulativeHead,narrowView,trendCard,analysis,card,
  sortRows,th,diffChip,workersTable,selfInfo,openSelf,salesByPerson,titleName,sameName,txTable,brinksOf,linkedOf,envTable,importsTable,KIND_FILE,AUDIT,auditList,custodyStatus,custodyParts,custodySpark,sobresView,
  render,bankSplit,NOT_YET,layer,closeLayer,err,foot,empOptions,run,val,num,initialsOf,suggestFolio,openEnvelope,envHint,
  saveEnvelope,openCount,saveCount,openReason,runBack,misassigned,openRefix,openAttr,attrToggle,saveAttr,link,
  unlink,pendingTransfers,envelopesInCustody,suggestions,openLinks,linkRowChange,saveLinks,openMove,saveMove,
  openWorker,saveAdj,decideAdj,saveRejectAdj,openClose,saveClose,dayAction,exportCsv,onClick,onChange,onOver,
  mount,onTab,init};
let partsError=null;
try{
  for(const k of ['aramco','banco','hoy','importar','ficha']){const f=window.CashControlParts?.[k];if(typeof f!=='function')throw new Error(k);Object.assign(X,f(X))}
  ({piDepSum,loadAramco,aramcoView,loadPago,openPago,piToggle,piUse,savePago,voidPago,saveVoidPago,loadBank,loadKlap,
    bankedOf,bankView,openBank,bankEnvs,bankSum,saveBank,openBankLink,saveBankLink,openReceipt,loadMorningSafe,morningRetry,morningDone,
    morning,openImport,readImport,renderImport,saveImport,openIdentify,saveIdentify}=X);
}catch(e){partsError=e;console.error('Control de efectivo: falta la sección',e.message)}
// Pestaña «Controlador» (efectivo del controlador contra iTam): opcional, si no cargó no aparece.
try{const f=window.CashControlParts?.controlador;if(!partsError&&typeof f==='function')Object.assign(X,f(X))}catch(e){console.error('Control de efectivo: pestaña Controlador',e.message)}
// La ficha de la trabajadora (index.html) pide el efectivo del mes por aquí.
// «Subir lo del día» abre aquí la importación de un archivo ya elegido (iTam, Brink's, Aramco o Klap): se revisa y
// confirma igual que desde este módulo.
async function importFile(kind,file){
  if(partsError||!isAdmin()||!IMPORT_KINDS.includes(kind)||!file)return false;
  if(!S.data)await load();
  if(!S.data)return false;
  openImport(kind);
  await readImport(file);
  return true;
}
const IMPORT_KINDS=['itam','brinks','aramco','klap'];
window.CashControlUI={init,load,render,state:S,importFile,workerMonth:m=>partsError?Promise.resolve(null):X.workerMonth(m)};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
