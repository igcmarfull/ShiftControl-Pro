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
const MAX_BYTES=8*1024*1024;
const KIND_LABEL={trabajadora:'Trabajadora',custodia:'Transferencia de custodia',otro:'No es venta de isla',sin_atribuir:'Sin atribuir'};
const ENV_LABEL={recibido:'Recibido',verificado:'Verificado',observado:'Observado',anulado:'Anulado'};
const MESSAGES={forbidden:'Solo el administrador puede hacer esto.',day_closed:'La jornada está cerrada. Reábrela con un motivo para cambiarla.'};

function nowLocal(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`}
const todayOp=()=>C().operationalDateOf(nowLocal());

const S={area:(()=>{try{const v=localStorage.getItem('cc.area');return ['isla','tienda','todo'].includes(v)?v:'isla'}catch(e){return 'isla'}})(),tab:'resumen',trendDays:30,showAlerts:false,status:'idle',mode:'day',date:null,shift:'',message:'',loading:false,busy:false,data:null,sort:{},layer:null,imp:null,showTx:false,cross:'efectivo',morning:null};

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
  if(!company||!client()||!window.CashCalc){S.status='idle';render();return}
  S.loading=true;S.message='';render();
  const r=range(),p=prevRange(r),m=monthRange();
  const from=[p.from,m.from,trendRange(TREND_MAX).from].sort()[0],to=[r.to,m.to].sort().pop();
  const db=client(),eq=t=>db.from(t).select('*').eq('company_id',company);
  try{
    const [itamImps,txs,custodyTx,envelopes,moves,links,adjustments,days,aliasRows,recent,audit]=await Promise.all([
      q(db.from('cash_imports').select('id, operational_date, closure').eq('company_id',company).eq('kind','itam').is('voided_at',null).gte('operational_date',from).lte('operational_date',to)),
      q(eq('cash_brinks_tx').is('voided_at',null).gte('operational_date',from).lte('operational_date',to).order('started_at').limit(5000)),
      q(db.from('cash_brinks_tx').select('id, tx_id, amount, operational_date, started_at, user_name').eq('company_id',company).eq('kind','custodia').is('voided_at',null).limit(5000)),
      q(eq('cash_envelopes').order('operational_date').limit(5000)),
      q(eq('cash_custody_moves').is('voided_at',null).order('moved_on')),
      q(eq('cash_custody_links').is('voided_at',null)),
      q(eq('cash_adjustments').gte('operational_date',from).lte('operational_date',to).order('requested_at')),
      q(eq('cash_days').gte('operational_date',from).lte('operational_date',to)),
      q(eq('cash_aliases')),
      q(eq('cash_imports').order('created_at',{ascending:false}).limit(30)),
      q(db.from('inv_audit').select('at, user_name, action, details').eq('company_id',company).like('action','cash.%').order('at',{ascending:false}).limit(40))
    ]);
    const ids=itamImps.map(i=>i.id);
    let lines=[];
    for(let i=0;i<ids.length;i+=100)lines=lines.concat(await q(eq('cash_itam_lines').in('import_id',ids.slice(i,i+100)).limit(5000)));
    const [aramco,bank,klap,pago,morningData]=await Promise.all([loadAramco(m),loadBank(),loadKlap(m),loadPago(m),loadMorning().catch(()=>null)]);
    S.data={itamImps,lines,txs,custodyTx,envelopes,moves,links,adjustments,days,aliases:aliasRows,recent,audit,from,to,aramco,bank,klap,pago};
    S.morning=morningData;
    S.status='ready';
  }catch(e){S.status=e.code==='unavailable'?'unavailable':'error';S.message=e.message}
  finally{S.loading=false;render()}
  if(S.linksAfterImport&&S.status==='ready'){S.linksAfterImport=false;if(pendingTransfers().length)openLinks(true)}
}

/* Aramco del mes: resumen de estación (la importación vigente más reciente de cada día) y lo certificado por Brink's
   por día calendario de inicio del depósito, que es como cuenta Aramco. Si el servidor todavía no tiene la tabla de
   Aramco, la pestaña lo dice y el resto del control de efectivo sigue funcionando. */
async function loadAramco(m){
  const db=client(),company=companyId();
  try{
    const imps=await q(db.from('cash_imports').select('id, created_at, file_name, created_by_name, period_from, period_to').eq('company_id',company).eq('kind','aramco')
      .is('voided_at',null).lte('period_from',m.to).gte('period_to',m.from).order('created_at',{ascending:false}).limit(100));
    const rank=Object.fromEntries(imps.map((i,k)=>[i.id,k]));
    let rows=[];
    if(imps.length)rows=await q(db.from('cash_aramco_days').select('*').eq('company_id',company).in('import_id',imps.map(i=>i.id)).gte('day',m.from).lte('day',m.to).limit(5000));
    const byDay={};
    rows.forEach(r=>{const cur=byDay[r.day];if(!cur||rank[r.import_id]<rank[cur.import_id])byDay[r.day]=r});
    const brinks=await q(db.from('cash_brinks_tx').select('started_at, amount').eq('company_id',company).is('voided_at',null)
      .gte('started_at',`${m.from}T00:00:00`).lte('started_at',`${m.to}T23:59:59`).limit(10000));
    const bk={};brinks.forEach(t=>{const d=String(t.started_at).slice(0,10);bk[d]=(bk[d]||0)+ +t.amount});
    return {ok:true,from:m.from,to:m.to,imps,days:Object.values(byDay).sort((a,b)=>a.day<b.day?-1:1),brinks:bk,
      firstBrinks:Object.keys(bk).sort()[0]||null,lastBrinks:Object.keys(bk).sort().pop()||null};
  }catch(e){return {ok:false,message:e.code==='unavailable'?'La conciliación con Aramco todavía no está habilitada en el servidor.':e.message}}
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
/* Custodia: isla sale por transferencias a Brink's; tienda, por depósitos en el banco (lo que salió de los sobres
   enlazados a cada depósito; si el depósito no calza con sus sobres, esa diferencia se muestra aparte). */
function custodyCalc(){
  const d=S.data,isla=S.area!=='tienda',tienda=S.area!=='isla';
  const bank=tienda&&d.bank?.ok?d.bank:{deposits:[],links:[]};
  const bankOut=bank.deposits.filter(x=>!x.voided_at).map(x=>({txId:'bank:'+x.id,date:x.deposited_on,amount:bank.links.filter(l=>l.deposit_id===x.id).reduce((s,l)=>s+ +l.amount,0)})).filter(t=>t.amount>0);
  return C().custody({
    moves:(isla?d.moves:[]).map(m=>({id:m.id,date:m.moved_on,type:m.kind,amount:+m.amount})),
    envelopes:d.envelopes.filter(e=>inArea(e.employee_id)).map(e=>({id:e.id,date:e.operational_date,receivedDate:e.received_on,declared:+e.declared,counted:e.counted==null?null:+e.counted,status:e.status})),
    transfers:(isla?d.custodyTx:[]).map(t=>({txId:t.id,date:t.operational_date,amount:+t.amount})).concat(bankOut),
    links:(isla?d.links:[]).map(l=>({txId:l.brinks_tx,envelopeId:l.envelope_id,amount:+l.amount}))
      .concat(bank.links.map(l=>({txId:'bank:'+l.deposit_id,envelopeId:l.envelope_id,amount:+l.amount})))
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
    :`${stored==='en_revision'?'<button class="cc-btn" data-cc="unreview">Quitar «En revisión»</button>':'<button class="cc-btn" data-cc="review">Marcar en revisión</button>'}<button class="cc-btn" data-cc="close">Cerrar jornada</button>`;
  return `<div class="cc-top">
    <div><span class="cc-kick">Finanzas · Control de efectivo</span><h2>Centro de Control de Efectivo</h2>
      <p>iTam → Brink's y buzón · conciliación por trabajadora, custodia y cierre de jornadas</p></div>
    <div class="cc-acts">
      <button class="cc-btn" data-cc="import" data-kind="itam"><span class="cc-om" aria-hidden="true">↥ </span><span class="cc-od">Importar </span>iTam</button>
      <button class="cc-btn" data-cc="import" data-kind="brinks"><span class="cc-om" aria-hidden="true">↥ </span><span class="cc-od">Importar </span>Brink's</button>
      <button class="cc-btn pri" data-cc="envelope">＋ Sobre<span class="cc-od"> del buzón</span></button>
    </div></div>
  <div class="cc-nav">
    <div class="cc-seg cc-area" role="group" aria-label="Área">${['isla','tienda','todo'].map(k=>`<button class="${S.area===k?'on':''}" data-cc="area" data-area="${k}" aria-pressed="${S.area===k}">${AREA_LABEL[k]}</button>`).join('')}</div>
    <div class="cc-seg" role="group" aria-label="Período">${[['day','Día'],['week','Semana'],['month','Mes']].map(([k,l])=>`<button class="${S.mode===k?'on':''}" data-cc="mode" data-mode="${k}" aria-pressed="${S.mode===k}">${l}</button>`).join('')}</div>
    <div class="cc-step"><button class="cc-btn ic" data-cc="prev" aria-label="Período anterior">‹</button>
      <input type="date" class="cc-in" data-cc="date" value="${esc(S.date)}" aria-label="Fecha">
      <button class="cc-btn ic" data-cc="next" aria-label="Período siguiente">›</button>
      <button class="cc-btn" data-cc="today">Hoy</button></div>
    <div class="cc-pl"><b><span class="cc-od">${esc(periodLabel())}</span><span class="cc-om">${esc(periodShort())}</span></b>${x?stateChip(x.state):''}</div>
    <div class="cc-acts">${dayActs}</div>
    ${dayActs?`<details class="cc-mm"><summary class="cc-btn ic" aria-label="Acciones de la jornada" title="Acciones de la jornada">⋯</summary><div class="cc-mmp">${dayActs}</div></details>`:''}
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
  // diferencia acumulada por trabajadora en las jornadas cerradas
  const acc=new Map();
  days.filter(x=>x.state==='cerrada'||x.state==='cuadrada').forEach(x=>x.res.rows.forEach(r=>acc.set(r.employeeId,(acc.get(r.employeeId)||0)+r.difference)));
  const closedN=days.filter(x=>x.state==='cerrada'||x.state==='cuadrada').length;
  const rank=[...acc.entries()].filter(([,v])=>v).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,6)
    .map(([id,v])=>({k:nameOf(id),v:Math.abs(v),label:money(v),tone:v>0?'crit':'warn',sub:v>0?'▲ falta':'▼ sobra',tip:`${nameOf(id)}: ${money(v)} en ${closedN} jornada(s) cerradas`}));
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
  const ranges=[[7,'7 días'],[30,'30 días'],[90,'90 días']];
  return `<div class="cc-anl"><p class="cc-sub">${lbl}. Solo datos importados; las jornadas sin cerrar se marcan como preliminares.</p>
      <div class="cc-seg sm" role="group" aria-label="Rango">${ranges.map(([dd,l])=>`<button type="button" class="${dd===S.trendDays?'on':''}" aria-pressed="${dd===S.trendDays}" data-cc="trend" data-days="${dd}">${l}</button>`).join('')}</div></div>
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
    ${card('Quién y cuándo','Diferencia de cada trabajadora en cada jornada. Ordenado por diferencia acumulada.',G().heatmap(days,nameOf))}
    <div class="cc-g2">
      ${card('Por turno','Turno según los depósitos y sobres de cada trabajadora ese día.',G().shifts(shiftList))}
      ${card('Diferencia acumulada',`Jornadas cerradas del período (${closedN}).`,rank.length?G().bars(rank):'<div class="cc-empty">Sin diferencias en jornadas cerradas.</div>')}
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
function workersTable(x){
  const cols=[{k:'n',l:'Trabajadora',v:r=>nameOf(r.employeeId)},{k:'e',l:'Esperado',num:1,v:r=>r.expected},{k:'b',l:'Brink\'s',num:1,v:r=>r.brinks},
    {k:'s',l:'Sobres',num:1,v:r=>r.envelopes},{k:'a',l:'Ajustes',num:1,v:r=>r.adjustments},{k:'d',l:'Diferencia',num:1,v:r=>r.difference},{k:'t',l:'Estado',v:r=>r.status}];
  const def={k:'d',dir:-1};
  const rows=sortRows('workers',x.res.rows,cols,def);
  if(!rows.length)return '<div class="cc-empty">Sin trabajadoras en el período.</div>';
  return `<div class="cc-tw"><table class="cc-t"><thead>${th('workers',cols,def)}</thead><tbody>${rows.map(r=>{const [cls,ic,lab]=G().STATUS[r.status]||G().STATUS.pendiente;
    return `<tr data-cc="worker" data-id="${esc(r.employeeId)}" tabindex="0"><td>${esc(nameOf(r.employeeId))}</td><td class="n">${money(r.expected)}</td><td class="n">${money(r.brinks)}</td><td class="n">${money(r.envelopes)}${r.envelopesPending?`<small> +${money(r.envelopesPending)} sin contar</small>`:''}</td>
      <td class="n">${r.adjustments?money(r.adjustments):'—'}</td><td class="n"><b>${money(r.difference)}</b></td><td><span class="cc-st ${cls}" title="${esc(r.reasons.join(' · '))}">${ic} ${lab}</span></td></tr>`}).join('')}</tbody></table></div>`;
}
function txTable(x){
  const inR=t=>t.operational_date>=x.r.from&&t.operational_date<=x.r.to&&(!S.shift||t.shift===S.shift);
  const all=S.data.txs.filter(inR);
  const cols=[{k:'h',l:'Depósito',v:t=>t.started_at},{k:'u',l:'Usuario Brink\'s',v:t=>t.user_name},{k:'m',l:'Monto',num:1,v:t=>+t.amount},
    {k:'j',l:'Jornada · turno',v:t=>t.operational_date+(t.shift||'')},{k:'a',l:'Atribución',v:t=>t.kind+nameOf(t.employee_id)}];
  const def={k:'h',dir:1};
  const rows=sortRows('tx',all,cols,def);
  if(!rows.length)return '<div class="cc-empty">Sin depósitos Brink\'s en el período.</div>';
  const shown=S.showTx?rows:rows.slice(0,25);
  return `<div class="cc-tw"><table class="cc-t"><thead>${th('tx',cols,def)}</thead><tbody>${shown.map(t=>`<tr>
    <td>${dmy(t.started_at)} <b>${hm(t.started_at)}</b><small>Abono ${dmy(t.deposit_date)}</small></td><td>${esc(t.user_name)}</td><td class="n"><b>${money(t.amount)}</b></td>
    <td>${dmy(t.operational_date)} · ${t.shift||'—'}</td>
    <td><span class="cc-kd ${t.kind}">${t.kind==='trabajadora'?esc(nameOf(t.employee_id)):KIND_LABEL[t.kind]}</span></td>
    <td class="r"><button class="cc-lnk" data-cc="attr" data-id="${t.id}">${t.kind==='custodia'?'Sobres':'Atribuir'}</button></td></tr>`).join('')}</tbody></table></div>
    ${rows.length>25?`<button class="cc-more" data-cc="moretx">${S.showTx?'Ver menos':`Ver las ${rows.length} transacciones`}</button>`:''}`;
}
const brinksOf=envId=>S.data.links.filter(l=>l.envelope_id===envId).reduce((s,l)=>s+ +l.amount,0);
// Lo que ya salió de un sobre: a Brink's (isla) o al banco (tienda).
function linkedOf(envId){return brinksOf(envId)+bankedOf(envId)}
function envTable(x){
  const all=S.data.envelopes.filter(e=>e.operational_date>=x.r.from&&e.operational_date<=x.r.to&&inArea(e.employee_id)&&(!S.shift||e.shift===S.shift));
  const cols=[{k:'f',l:'Folio',v:e=>e.folio},{k:'n',l:'Trabajadora',v:e=>nameOf(e.employee_id)},{k:'j',l:'Jornada · turno',v:e=>e.operational_date+(e.shift||'')},
    {k:'d',l:'Declarado',num:1,v:e=>+e.declared},{k:'c',l:'Contado',num:1,v:e=>e.counted==null?-1:+e.counted},{k:'s',l:'Estado',v:e=>e.status}];
  const def={k:'j',dir:1};
  const rows=sortRows('env',all,cols,def);
  if(!rows.length)return '<div class="cc-empty">Sin sobres del buzón en el período.</div>';
  return `<div class="cc-tw"><table class="cc-t"><thead>${th('env',cols,def)}</thead><tbody>${rows.map(e=>{const linked=linkedOf(e.id),amt=e.counted==null?+e.declared:+e.counted;
    return `<tr class="${e.status==='anulado'?'void':''}"><td><b>${esc(e.folio)}</b></td><td>${esc(nameOf(e.employee_id))}</td><td>${dmy(e.operational_date)} · ${e.shift||'—'}</td>
    <td class="n">${money(e.declared)}</td><td class="n">${e.counted==null?'—':money(e.counted)}${e.counted!=null&&+e.counted!==+e.declared?`<small>${money(e.counted-e.declared)}</small>`:''}</td>
    <td><span class="cc-es ${e.status}">${ENV_LABEL[e.status]}</span>${e.status!=='anulado'?`<small>${linked?[brinksOf(e.id)&&`${money(brinksOf(e.id))} ya en Brink's`,bankedOf(e.id)&&`${money(bankedOf(e.id))} ya en el banco`].filter(Boolean).join(' · '):'En custodia'}${linked&&linked<amt?` · quedan ${money(amt-linked)}`:''}</small>`:`<small>${esc(e.void_reason||'')}</small>`}</td>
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
function auditList(){
  const rows=S.data.audit;
  if(!rows.length)return '<div class="cc-empty">Sin movimientos registrados.</div>';
  const det=a=>{const d=a.details||{};return [d.date&&dmy(d.date),d.from&&d.to&&`${dmy(d.from)} al ${dmy(d.to)}`,d.folio&&`folio ${d.folio}`,d.file,d.amount!=null&&money(d.amount),d.total!=null&&money(d.total),d.note||d.reason].filter(Boolean).map(esc).join(' · ')};
  return `<div class="cc-au">${rows.map(a=>`<div><span>${new Date(a.at).toLocaleString('es-CL',{dateStyle:'short',timeStyle:'short'})}</span><b>${esc(AUDIT[a.action]||a.action)}</b><em>${det(a)}</em><small>${esc(a.user_name||'')}</small></div>`).join('')}</div>`;
}
function custodyCard(x){
  const c=x.cust;
  const inCustody=S.data.envelopes.filter(e=>e.status!=='anulado'&&inArea(e.employee_id)).map(e=>({e,left:(e.counted==null?+e.declared:+e.counted)-linkedOf(e.id)})).filter(o=>o.left>0);
  return `<div class="cc-cus"><div><small>Saldo esperado hoy</small><b>${money(c.balance)}</b></div>
    <div class="cc-cuf"><span>Inicial <b>${money(c.totals.initial)}</b></span><span>+ Sobres <b>${money(c.totals.envelopes)}</b></span><span>− ${S.area==='tienda'?'Depositado en el banco':S.area==='todo'?'Brink\'s y banco':'Transferencias'} <b>${money(c.totals.transfers)}</b></span><span>− Otras salidas <b>${money(c.totals.outflows)}</b></span></div></div>
    ${G().custody(c.series,{from:x.r.from<monthRange().from?x.r.from:monthRange().from,to:x.r.to})}
    ${S.area==='tienda'?'':'<div class="cc-row"><button class="cc-btn" data-cc="move" data-kind="inicial">Saldo inicial</button><button class="cc-btn" data-cc="move" data-kind="salida">Otra salida autorizada</button></div>'}
    ${inCustody.length?`<p class="cc-sub">Sobres con dinero en custodia: ${inCustody.slice(0,6).map(o=>`${esc(o.e.folio)} (${money(o.left)})`).join(', ')}${inCustody.length>6?'…':''}</p>`:''}
    ${S.data.moves.length&&S.area!=='tienda'?`<div class="cc-mv">${S.data.moves.map(m=>`<div><span>${dmy(m.moved_on)}</span><b>${m.kind==='inicial'?'Saldo inicial':'Salida'} ${money(m.amount)}</b><em>${esc(m.reason)}</em><button class="cc-lnk dim" data-cc="voidmove" data-id="${m.id}">Anular</button></div>`).join('')}</div>`:''}`;
}
function render(){
  const root=$('cashRoot');if(!root)return;
  if(!isAdmin()){root.innerHTML='';return}
  if(!S.date)S.date=todayOp();
  if(!window.CashCalc||!window.CashCharts){root.innerHTML='<div class="cc-card"><p class="cc-err">No se cargó el módulo de control de efectivo.</p></div>';return}
  if(S.status==='unavailable'||S.status==='error'||S.status==='idle'||!S.data){
    root.innerHTML=`<div class="cc-root">${head(null)}<div class="cc-card">${S.loading||S.status==='idle'?'<div class="cc-empty">Cargando…</div>':`<p class="cc-err">${esc(S.message)}</p>${S.status==='error'?'<button class="cc-btn" data-cc="reload">Reintentar</button>':''}`}</div></div>`;
    return;
  }
  const x=compute();S.last=x;
  const m=monthRange(),monthName=MONTHS[+m.from.slice(5,7)-1];
  const inR=d=>d>=x.r.from&&d<=x.r.to;
  const nTx=S.data.txs.filter(t=>inR(t.operational_date)).length,nEnv=S.data.envelopes.filter(e=>inR(e.operational_date)&&inArea(e.employee_id)).length;
  const hideTab=k=>(S.area==='tienda'&&(k==='depositos'||k==='aramco'))||(S.area==='isla'&&k==='banco');
  if(hideTab(S.tab))S.tab='resumen';
  const tabs=[['resumen','Resumen'],['analisis','Análisis'],['trabajadoras','Trabajadoras',x.res.rows.length],['depositos','Depósitos Brink\'s',nTx],['sobres','Sobres y custodia',nEnv],['banco','Banco y Klap'],['aramco','Aramco'],['historial','Historial']]
    .filter(([k])=>!hideTab(k));
  const tabBar=`<div class="cc-tabs" role="tablist">${tabs.map(([k,l,n])=>`<button role="tab" aria-selected="${S.tab===k}" class="${S.tab===k?'on':''}" data-cc="tab" data-tab="${k}">${l}${n?`<span>${n}</span>`:''}</button>`).join('')}</div>`;
  const t=x.res.totals,pend=x.res.status!=='cuadrada';
  const heroNote=pend&&t.expected?'Mientras haya pendientes, lo «por resolver» no es un faltante.':'';
  let body='';
  if(S.tab==='analisis')body=analysis();
  else if(S.tab==='resumen')body=`${morning()}${alerts(x)}${G().hero(t,{state:x.state,note:heroNote})}${kpis(x)}
    <div class="cc-g2 r">
      ${card('Por trabajadora','Toca una para ver su detalle.',G().workersBars(x.res.rows,nameOf,{limit:8}))}
      ${card(`Calendario · ${monthName}`,'Toca un día para verlo.',G().calendar(+m.from.slice(0,4),+m.from.slice(5,7),x.days,S.mode==='day'?S.date:null))}
    </div>
    <div class="cc-g2">
      ${card('Ventas por medio de pago','Según el reporte iTam del período.',G().methods(t.salesByMethod))}
      ${trendCard()}
    </div>`;
  else if(S.tab==='trabajadoras')body=`${card('Cuánto rindió cada una','Brink\'s y sobres como % de su efectivo esperado en iTam. La raya es el 100 %.',G().workers(x.res.rows,nameOf))}
    ${card('Conciliación por trabajadora','Esperado iTam − Brink\'s − sobres verificados − ajustes aprobados.',workersTable(x),'','<button class="cc-btn sm" data-cc="csv">Exportar CSV</button>')}`;
  else if(S.tab==='depositos')body=card('Depósitos Brink\'s','El turno A se registra en la fecha en que termina. La fecha de abono es la que informa Brink\'s.',txTable(x),'',
    `<span class="cc-fl">${pendingTransfers().length?'<button class="cc-btn sm" data-cc="links">Enlazar sobres</button>':''}<select class="cc-in sm" data-cc="shift" aria-label="Turno"><option value="">Todos los turnos</option>${['A','B','C'].map(s=>`<option value="${s}" ${S.shift===s?'selected':''}>Turno ${s}</option>`).join('')}</select></span>`);
  else if(S.tab==='sobres')body=`${S.area==='tienda'?card('Sobres de tienda por depositar','Sobres de tienda recibidos en el buzón que aún no se depositan en tu banco.',custodyCard(x))
      :card('Custodia de administración','Saldo inicial + sobres recibidos − transferencias a Brink\'s − otras salidas autorizadas.',custodyCard(x))}
    ${card('Sobres del buzón','',envTable(x),'','<button class="cc-btn sm pri" data-cc="envelope">＋ Sobre</button>')}`;
  else if(S.tab==='aramco')body=aramcoView();
  else if(S.tab==='banco')body=bankView();
  else body=`<div class="cc-g2">${card('Importaciones','Un mismo archivo no se importa dos veces. Anular deja el registro y su motivo.',importsTable())}
    ${card('Historial','Importaciones, atribuciones, sobres, ajustes, cierres y reaperturas.',auditList())}</div>`;
  root.innerHTML=`<div class="cc-root${S.loading?' busy':''}">${head(x)}${tabBar}${body}</div>`;
  // En el celular la barra de pestañas se desplaza de lado: deja visible la pestaña abierta.
  const bar=root.querySelector('.cc-tabs'),on=bar?.querySelector('.on');
  if(bar&&on&&bar.scrollWidth>bar.clientWidth){const l=on.offsetLeft-bar.offsetLeft;if(l<bar.scrollLeft||l+on.offsetWidth>bar.scrollLeft+bar.clientWidth)bar.scrollLeft=Math.max(0,l-24)}
}

/* ------------------------------------------------------------------ Aramco */
/* Pestaña Aramco (isla): lo que dice el resumen de estación de Aramco del mes y si su «efectivo depositado» calza
   con lo que certificó Brink's en los archivos importados aquí. Aramco cuenta por día calendario, no por jornada;
   por eso no se mezcla con la conciliación por trabajadora. Un día sin venta consignada aún no está cerrado por
   Aramco y no se cuenta. */
function aramcoRows(A){
  // Día sin cerrar: si el archivo traía la venta en efectivo de la estación (resumen con detalle por medio de pago),
  // su deuda es preliminar; si no (resumen simple), no hay cómo calcularla.
  return A.days.map(r=>{const open=+r.venta_consignada===0,pre=open&&+r.venta_efectivo>0,dep=+r.efectivo_depositado,bk=A.brinks[r.day]||0;
    const check=!A.lastBrinks||r.day>A.lastBrinks||r.day<A.firstBrinks?'sin_brinks':bk===dep?'calza':'no_calza';
    return {day:r.day,open,pre,venta:pre||!open?+r.venta_efectivo:0,dep,pago:+r.pago_itam,manual:+r.ingresos_manuales,deuda:pre||!open?+r.deuda_efectivo:0,bk,check,local:r.local}});
}
function aramcoView(){
  const A=S.data.aramco,m=monthRange(),mes=`${MONTHS[+m.from.slice(5,7)-1]} ${m.from.slice(0,4)}`;
  const btn=(cls='')=>`<button class="cc-btn sm ${cls}" data-cc="import" data-kind="aramco">↥ Importar resumen de estación</button>`;
  if(!A||!A.ok)return card('Aramco',A?.message?`<span class="cc-err">${esc(A.message)}</span>`:'','');
  const rows=aramcoRows(A);
  if(!rows.length)return card(`Aramco · ${mes}`,'',`<div class="cc-empty">Sin resumen de estación de Aramco para ${mes}.<br>Descárgalo de iTam («Resumen de estación», .xlsx) e impórtalo: se compara con lo que certificó Brink's.</div>`,'',btn('pri'));
  const closed=rows.filter(r=>!r.open),open=rows.filter(r=>r.open);
  const owe=closed.filter(r=>r.deuda>0),fav=closed.filter(r=>r.deuda<0);
  const sum=(l,k)=>l.reduce((a,r)=>a+r[k],0);
  const oweT=sum(owe,'deuda'),favT=-sum(fav,'deuda'),net=oweT-favT,pago=sum(rows,'pago');
  const pre=rows.filter(r=>r.pre),preT=sum(pre,'deuda');
  const cmp=rows.filter(r=>r.check!=='sin_brinks'),bad=cmp.filter(r=>r.check==='no_calza');
  const dd=iso=>dmy(iso).slice(0,5);
  const kp=`<div class="cc-kp">
    ${kpi('Deuda con Aramco',money(oweT),`${owe.length?`<span class="cc-dl warn">▲ ${owe.length} día(s) sin cubrir: ${owe.slice(0,3).map(r=>dd(r.day)).join(', ')}${owe.length>3?'…':''}</span>`:'<span class="cc-dl up">✓ Ningún día cerrado con deuda</span>'}${pre.length?`<span class="cc-dl">◷ Preliminar ${preT>=0?'+':'−'}${money(Math.abs(preT))} en ${pre.length} día(s) sin cerrar</span>`:''}`,'',oweT?'crit':'')}
    ${kpi('Depositado de más',money(favT),`<span class="cc-dl">${fav.length} día(s) · neto con Aramco ${net>0?'debes':net<0?'a favor':''} ${money(Math.abs(net))}</span>`)}
    ${kpi('Pago iTam',money(pago),'<span class="cc-dl">Lo que pagaste para cubrir lo que faltó</span>')}
    ${kpi('Brink\'s vs Aramco',cmp.length?`${cmp.length-bad.length}/${cmp.length} días`:'—',!cmp.length?'<span class="cc-dl">Importa Brink\'s para comparar</span>':bad.length?`<span class="cc-dl warn">▲ ${bad.length} día(s) no calzan</span>`:'<span class="cc-dl up">✓ Lo depositado calza al peso</span>','',bad.length?'warn':'')}
  </div>`;
  const last=A.imps[0];
  const chart=card(`Lo que dice Aramco · ${mes}`,`Resumen de estación de iTam. Aramco cuenta por día calendario (00:00 a 23:59), no por jornada.${last?` Último archivo: ${esc(last.file_name)}, importado el ${new Date(last.created_at).toLocaleString('es-CL',{dateStyle:'short',timeStyle:'short'}).replace(/\.$/,'')}.`:''}`,
    G().aramco(rows),'',btn());
  const ck=rows.map(r=>{const d=r.bk-r.dep;
    const st=r.check==='calza'?'<span class="cc-st good">✓ Calza</span>':r.check==='no_calza'?`<span class="cc-st warn" data-tip="${d>0?'Brink\'s':'Aramco'} tiene ${money(Math.abs(d))} más">! ${d>0?'Brink\'s':'Aramco'} +${money(Math.abs(d))}</span>`:'<span class="cc-st none">Sin Brink\'s</span>';
    return `<tr><td>${dd(r.day)}</td><td class="n">${money(r.dep)}</td><td class="n">${r.check==='sin_brinks'?'—':money(r.bk)}</td><td>${st}</td></tr>`}).join('');
  const notes=[
    pre.length?`◷ ${pre.map(r=>dd(r.day)).join(', ')}: Aramco todavía no carga la venta consignada. La deuda de ${pre.length===1?'ese día':'esos días'} es preliminar (según la venta en efectivo de la estación) y no se suma hasta que cierre${pre.length===1?'':'n'}; importa el resumen del día siguiente para actualizarla.`:'',
    open.length>pre.length?`◷ ${open.filter(r=>!r.pre).map(r=>dd(r.day)).join(', ')}: Aramco todavía no carga la venta consignada y este resumen no trae la venta del día: no se cuenta en la deuda. El resumen con detalle por medio de pago sí la trae.`:'',
    bad.length?'! Un día que no calza puede ser un depósito que Brink\'s informó después, una transacción anulada aquí o un archivo de Brink\'s que falta. Revísalo en la pestaña Depósitos Brink\'s.':'',
    cmp.length<rows.length?'«Sin Brink\'s»: no hay depósitos Brink\'s importados de ese día. Importa el historial de Brink\'s que lo cubra para compararlo.':'',
    rows.some(r=>r.manual)?`Ingresos manuales en el mes: ${money(sum(rows,'manual'))}.`:''
  ].filter(Boolean);
  const check=card('¿Calza con Brink\'s?','«Efectivo depositado» de Aramco contra lo que certificó Brink\'s ese día calendario (archivos importados aquí).',
    `<div class="cc-tw"><table class="cc-t cc-ark"><thead><tr><th>Día</th><th class="n">Aramco</th><th class="n">Brink's</th><th></th></tr></thead><tbody>${ck}</tbody></table></div>${notes.length?`<div class="cc-note">${notes.join('<br>')}</div>`:''}`);
  return `${kp}${chart}${check}${crossCard(A)}${pagoCard(A)}`;
}

/* ------------------------------------------------------------------ banco, Klap y Pago iTam: carga */
/* Depósitos en el banco (todos: la custodia de tienda los necesita), liquidación Klap del mes (por código MC, la fila
   del archivo vigente más reciente) y explicaciones del Pago iTam del mes. Si el servidor todavía no tiene estas
   tablas, cada bloque lo dice y el resto sigue funcionando. */
const NOT_YET='Esta parte todavía no está habilitada en el servidor.';
async function loadBank(){
  const db=client(),company=companyId();
  try{
    const [deposits,links]=await Promise.all([
      q(db.from('cash_bank_deposits').select('*').eq('company_id',company).order('deposited_on',{ascending:false}).limit(2000)),
      q(db.from('cash_bank_links').select('*').eq('company_id',company).is('voided_at',null).limit(10000))]);
    return {ok:true,deposits,links};
  }catch(e){return {ok:false,deposits:[],links:[],message:e.code==='unavailable'?NOT_YET:e.message}}
}
async function loadKlap(m){
  const db=client(),company=companyId();
  try{
    const imps=await q(db.from('cash_imports').select('id, created_at, file_name, period_from, period_to').eq('company_id',company).eq('kind','klap')
      .is('voided_at',null).order('created_at',{ascending:false}).limit(200));
    const rank=Object.fromEntries(imps.map((i,k)=>[i.id,k])),ids=imps.filter(i=>i.period_from<=m.to&&i.period_to>=m.from).map(i=>i.id);
    let rows=[];
    for(let i=0;i<ids.length;i+=50)rows=rows.concat(await q(db.from('cash_klap_tx').select('code, import_id, sale_date, payment_date, liquidation_date, tx_type, brand, total, commission, paid')
      .eq('company_id',company).in('import_id',ids.slice(i,i+50)).gte('sale_date',m.from).lte('sale_date',m.to).limit(20000)));
    const byCode={};
    rows.forEach(r=>{const cur=byCode[r.code];if(!cur||rank[r.import_id]<rank[cur.import_id])byCode[r.code]=r});
    return {ok:true,imps,txs:Object.values(byCode),last:imps.map(i=>i.period_to).filter(Boolean).sort().pop()||null};
  }catch(e){return {ok:false,imps:[],txs:[],message:e.code==='unavailable'?NOT_YET:e.message}}
}
async function loadPago(m){
  try{return {ok:true,items:await q(client().from('cash_pago_itam_items').select('*').eq('company_id',companyId()).gte('aramco_day',m.from).lte('aramco_day',m.to).order('created_at'))}}
  catch(e){return {ok:false,items:[],message:e.code==='unavailable'?NOT_YET:e.message}}
}

/* ------------------------------------------------------------------ medios de pago de iTam */
// iTam trae una línea por trabajadora y medio de pago. Tarjetas: todo lo que pasa por el POS de tarjetas (Klap).
const isCardMethod=m=>/klap|visa|maestro|master|electron|d[eé]bito|cr[eé]dito|redcompra|amex|american|diners|magna|prepago|tarjeta/i.test(String(m||''));
const isAppMethod=m=>/aramco\s*app|app\s*aramco/i.test(String(m||''));
// Suma por jornada de un área: efectivo, tarjetas y APP Aramco. Sin persona identificada cuenta como isla.
function itamByDay(area){
  const out={},days=new Set(S.data.itamImps.map(i=>i.operational_date));
  S.data.lines.forEach(l=>{
    if(areaOf(l.employee_id)!==area)return;
    const o=out[l.operational_date]||(out[l.operational_date]={cash:0,card:0,app:0});
    o.cash+=+l.cash||0;
    if(isCardMethod(l.method))o.card+=+l.sales||0;
    else if(isAppMethod(l.method))o.app+=+l.sales||0;
  });
  return {has:d=>days.has(d),get:d=>out[d]||{cash:0,card:0,app:0}};
}
/* Filas por día con subtotal por semana (lunes a domingo) y total del mes. Solo suma los días que tienen los dos
   lados (a y b): un día sin uno de los dos no es diferencia. rows: [{day, a, b, ok}] */
function weekTable(rows,{aLabel,bLabel,empty}){
  if(!rows.length)return `<div class="cc-empty">${empty}</div>`;
  const dd=iso=>dmy(iso).slice(0,5),monday=iso=>{const n=C().dayNum(iso);return C().isoOf(n-(new Date(n*864e5).getUTCDay()+6)%7)};
  const chip=(a,b)=>{const d=b-a;return d===0?'<span class="cc-st good">✓ Igual</span>':`<span class="cc-st ${Math.abs(d)>Math.max(1000,Math.abs(a)*0.005)?'warn':'none'}">${d>0?'+':'−'}${money(Math.abs(d))}</span>`};
  const tot=l=>{const k=l.filter(r=>r.ok);return {n:k.length,a:k.reduce((s,r)=>s+r.a,0),b:k.reduce((s,r)=>s+r.b,0)}};
  let html='',week=null,acc=[];
  const flush=()=>{if(!acc.length)return;const t=tot(acc);
    html+=`<tr class="cc-wkr"><td>Semana ${dd(week)}${t.n<acc.length?`<small>${t.n} de ${acc.length} día(s) comparados</small>`:''}</td><td class="n">${t.n?money(t.a):'—'}</td><td class="n">${t.n?money(t.b):'—'}</td><td>${t.n?chip(t.a,t.b):''}</td></tr>`;acc=[]};
  rows.forEach(r=>{const w=monday(r.day);if(week&&w!==week)flush();week=w;acc.push(r);
    html+=`<tr><td>${dd(r.day)}</td><td class="n">${r.aMissing?'—':money(r.a)}</td><td class="n">${r.bMissing?'—':money(r.b)}</td><td>${r.ok?chip(r.a,r.b):`<span class="cc-st none">${esc(r.why)}</span>`}</td></tr>`});
  flush();
  const t=tot(rows);
  html+=`<tr class="cc-mtr"><td>Mes${t.n<rows.length?`<small>${t.n} de ${rows.length} día(s) comparados</small>`:''}</td><td class="n">${money(t.a)}</td><td class="n">${money(t.b)}</td><td>${t.n?chip(t.a,t.b):''}</td></tr>`;
  return `<div class="cc-tw"><table class="cc-t cc-ark cc-wt"><thead><tr><th>Día</th><th class="n">${aLabel}</th><th class="n">${bLabel}</th><th>Diferencia</th></tr></thead><tbody>${html}</tbody></table></div>`;
}

/* ------------------------------------------------------------------ cruce Aramco ↔ iTam (isla) */
const CROSS={efectivo:['Efectivo','venta en efectivo'],tarjetas:['Tarjetas (Klap)','venta con tarjeta (Klap)'],app:['APP Aramco','venta con APP Aramco']};
function crossCard(A){
  const det=A.days.filter(r=>r.venta_efectivo_pos!=null);
  const body=()=>{
    if(!det.length)return '<div class="cc-empty">El cruce necesita el resumen de estación con detalle por medio de pago (el que se actualiza a diario). El resumen simple no trae la venta de la estación por medio de pago.</div>';
    const it=itamByDay('isla'),k=S.cross;
    const rows=det.map(r=>{
      const md=r.medios||{},a=k==='efectivo'?+r.venta_efectivo_pos:k==='tarjetas'?+(md.klap?.venta||0):+(md['app-aramco']?.venta||0);
      const has=it.has(r.day),v=it.get(r.day),b=k==='efectivo'?v.cash:k==='tarjetas'?v.card:v.app;
      return {day:r.day,a,b,ok:has,bMissing:!has,why:'Falta iTam'}});
    return weekTable(rows,{aLabel:'Aramco',bLabel:'iTam isla',empty:''});
  };
  const seg=`<div class="cc-seg sm" role="group" aria-label="Medio de pago">${Object.entries(CROSS).map(([k,[l]])=>`<button type="button" class="${S.cross===k?'on':''}" aria-pressed="${S.cross===k}" data-cc="cross" data-k="${k}">${l}</button>`).join('')}</div>`;
  return card('Aramco contra iTam (isla)',`Lo que Aramco registró como ${CROSS[S.cross][1]} contra lo que dice el reporte iTam de la isla, por día, con la suma de cada semana y del mes. Aramco cuenta por día calendario y la estación por jornada (el turno A se registra en la fecha en que termina): una diferencia que se compensa con el día vecino no es plata perdida; mira la suma de la semana.`,
    body()+'<p class="cc-mini">iTam isla: líneas de personas que no son de tienda (sin identificar cuenta como isla). «Falta iTam»: no hay reporte iTam importado de esa jornada.</p>','',seg);
}

/* ------------------------------------------------------------------ Pago iTam: qué lo explica */
const PAGO_KIND={faltante:'Faltante de una trabajadora',custodia:'Sobre en custodia (aún sin depositar)',aramco:'Diferencia de Aramco',otro:'Otro'};
const pagoItems=day=>(S.data.pago?.items||[]).filter(i=>i.aramco_day===day&&!i.voided_at);
function pagoCard(A){
  if(!S.data.pago?.ok)return card('¿Qué cubrió el Pago iTam?','',`<div class="cc-empty">${esc(S.data.pago?.message||NOT_YET)}</div>`);
  const rows=A.days.filter(r=>+r.pago_itam>0);
  if(!rows.length)return card('¿Qué cubrió el Pago iTam?','','<div class="cc-empty">Sin Pago iTam en el mes.</div>');
  const dd=iso=>dmy(iso).slice(0,5);
  let tp=0,te=0;
  const tr=rows.map(r=>{const p=+r.pago_itam,e=pagoItems(r.day).reduce((s,i)=>s+ +i.amount,0),left=p-e;tp+=p;te+=Math.min(e,p);
    return `<tr><td>${dd(r.day)}</td><td class="n">${money(p)}</td><td class="n">${e?money(e):'—'}</td><td>${left>0?`<span class="cc-st warn">Sin explicar ${money(left)}</span>`:left<0?`<span class="cc-st warn">Explicado de más ${money(-left)}</span>`:'<span class="cc-st good">✓ Explicado</span>'}</td>
      <td class="r"><button class="cc-lnk" data-cc="pago" data-day="${r.day}">${e?'Ver':'Explicar'}</button></td></tr>`}).join('');
  return card('¿Qué cubrió el Pago iTam?','Cada pago se explica con su respaldo: el faltante de una trabajadora según la conciliación, un sobre que seguía en custodia, una diferencia de Aramco u otra causa escrita. Lo que no tiene respaldo queda «sin explicar»: no se le carga a nadie.',
    `<div class="cc-wk"><div><small>Pago iTam del mes</small><b>${money(tp)}</b></div><div><small>Explicado</small><b>${money(te)}</b></div><div><small>Sin explicar</small><b>${money(tp-te)}</b></div></div>
    <div class="cc-tw"><table class="cc-t cc-ark"><thead><tr><th>Día</th><th class="n">Pago iTam</th><th class="n">Explicado</th><th></th><th></th></tr></thead><tbody>${tr}</tbody></table></div>`);
}
function openPago(day){
  const A=S.data.aramco,r=A?.days?.find(x=>x.day===day);if(!r)return;
  const items=pagoItems(day),p=+r.pago_itam,e=items.reduce((s,i)=>s+ +i.amount,0),left=Math.max(0,p-e);
  // sugerencias: solo para elegir; cada una se confirma a mano
  const res=withArea('isla',()=>C().reconcile(calcInput({from:day,to:day})));
  const st=C().dayState(storedDay(day),res.status),final=st==='cerrada'||st==='cuadrada';
  const falt=res.rows.filter(x=>x.difference>0).sort((a,b)=>b.difference-a.difference);
  const hasItam=S.data.itamImps.some(i=>i.operational_date===day);
  const cust=envelopesInCustody('isla').filter(x=>(x.receivedDate||x.date)<=day),custT=cust.reduce((s,x)=>s+x.remaining,0);
  const dif=+(r.diferencia_consignada||0);
  const use=(kind,amt,emp='',label)=>`<button class="cc-lnk" data-cc="pi-use" data-kind="${kind}" data-amt="${Math.min(amt,left||amt)}" data-emp="${esc(emp)}">${label||'Usar'}</button>`;
  const sug=[
    !hasItam?`<div class="cc-li"><span>Faltantes de la jornada ${dmy(day)}</span><em>Sin reporte iTam de esa jornada: no hay conciliación para sugerir.</em></div>`
      :falt.length?falt.map(x=>`<div class="cc-li"><span>Faltante de ${esc(nameOf(x.employeeId))} · jornada ${dmy(day)}${final?'':' (preliminar: la jornada no está cerrada)'}</span><b>${money(x.difference)}</b>${x.employeeId?use('faltante',x.difference,x.employeeId):''}</div>`).join('')
      :`<div class="cc-li"><span>Faltantes de la jornada ${dmy(day)}</span><em>La conciliación no muestra faltantes${final?'':' (jornada sin cerrar)'}.</em></div>`,
    custT?`<div class="cc-li"><span>Sobres de isla en custodia recibidos hasta ese día (${cust.length})</span><b>${money(custT)}</b>${use('custodia',custT)}</div>`:'',
    dif>0?`<div class="cc-li"><span>Diferencia consignada de Aramco ese día</span><b>${money(dif)}</b>${use('aramco',dif)}</div>`:''
  ].filter(Boolean).join('');
  layer(`<h3>Pago iTam del ${dmy(day)} · ${money(p)}</h3>
    <p>Explicado ${money(e)}${p-e>0?` · <b>sin explicar ${money(p-e)}</b>`:''}. Registrar aquí no descuenta nada a nadie ni crea ajustes: solo documenta qué cubrió el pago.</p>
    ${items.length?`<h4>Registrado</h4>${items.map(i=>`<div class="cc-li"><span>${esc(PAGO_KIND[i.kind])}${i.employee_id?` · ${esc(nameOf(i.employee_id))}`:''}${i.operational_date?` · jornada ${dmy(i.operational_date)}`:''}${i.note?` · ${esc(i.note)}`:''}</span><b>${money(i.amount)}</b><button class="cc-lnk dim" data-cc="pi-void" data-id="${i.id}">Anular</button></div>`).join('')}`:''}
    <h4>Posibles causas</h4>${sug||'<div class="cc-mini">No hay sugerencias para ese día.</div>'}
    <p class="cc-mini">Las sugerencias salen de la conciliación y de la custodia; revisa el respaldo antes de usarlas.</p>
    <h4>Registrar una explicación</h4>
    <div class="cc-fg"><label class="cc-f">Causa<select id="ccPiKind" class="cc-in">${Object.entries(PAGO_KIND).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="cc-f" id="ccPiEmpW">Trabajadora<select id="ccEmp" class="cc-in">${empOptions('')}</select></label>
      <label class="cc-f">Jornada<input id="ccDate" type="date" class="cc-in" value="${day}"></label>
      <label class="cc-f">Monto<input id="ccAmt" class="cc-in" inputmode="numeric" value="${left||''}"></label></div>
    <label class="cc-f">Nota (obligatoria en «Otro»)<input id="ccNotes" class="cc-in" maxlength="500"></label>
    <input type="hidden" id="ccId" value="${day}">${foot('pi-ok','Registrar')}`,'wide');
  piToggle();
}
function piToggle(){const w=$('ccPiEmpW');if(w)w.style.display=val('ccPiKind')==='faltante'?'':'none'}
function piUse(el){
  $('ccPiKind').value=el.dataset.kind;piToggle();
  if(el.dataset.emp)$('ccEmp').value=el.dataset.emp;
  $('ccAmt').value=el.dataset.amt;$('ccAmt').focus();
}
async function savePago(){
  const day=val('ccId'),kind=val('ccPiKind'),amt=num('ccAmt');
  if(!(amt>0))return err('El monto debe ser mayor que cero.');
  if(kind==='faltante'&&!val('ccEmp'))return err('Elige a la trabajadora del faltante.');
  if(kind==='otro'&&val('ccNotes').length<5)return err('Escribe qué explica este monto.');
  if(S.busy)return;S.busy=true;err('');
  try{await rpc('cash_pago_itam_explain',{p_company_id:companyId(),p_item:{aramco_day:day,kind,employee_id:kind==='faltante'?val('ccEmp'):null,operational_date:val('ccDate')||null,amount:amt,note:val('ccNotes')||null}});
    toast('Explicación registrada.');await load();openPago(day)}
  catch(e){err(e.message)}
  finally{S.busy=false}
}
async function voidPago(id){
  const it=(S.data.pago?.items||[]).find(i=>i.id===id);if(!it)return;
  const reason=window.prompt('¿Por qué se anula esta explicación?')||'';
  if(reason.trim().length<5){err('Escribe el motivo (al menos 5 letras).');return}
  try{await rpc('cash_pago_itam_explain_void',{p_company_id:companyId(),p_id:id,p_reason:reason.trim()});await load();openPago(it.aramco_day)}
  catch(e){err(e.message)}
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
  if(!K.txs.length)return card(`Klap de la tienda · ${mes}`,'',`<div class="cc-empty">Sin liquidación Klap de la tienda para ${mes}.<br>Descárgala del portal de Klap (.csv) e impórtala: se compara con las ventas con tarjeta de iTam.</div>`,'',btn('pri'));
  const today=nowLocal().slice(0,10),sum=(l,k)=>l.reduce((s,t)=>s+ +t[k],0);
  const tot=sum(K.txs,'total'),com=sum(K.txs,'commission'),paid=sum(K.txs,'paid');
  const later=K.txs.filter(t=>!t.payment_date||t.payment_date>today),laterT=sum(later,'paid');
  const byDay={};K.txs.forEach(t=>{byDay[t.sale_date]=(byDay[t.sale_date]||0)+ +t.total});
  const it=itamByDay('tienda');
  const rows=Object.keys(byDay).sort().map(d=>({day:d,a:byDay[d],b:it.get(d).card,ok:it.has(d),bMissing:!it.has(d),why:'Falta iTam'}));
  return card(`Klap de la tienda · ${mes}`,`Ventas con tarjeta liquidadas por Klap (por fecha de venta) contra las ventas con tarjeta del reporte iTam de la tienda (por jornada). Lo abonado es lo que Klap informa que paga a la cuenta: confírmalo en la cartola.${K.last?` Liquidación importada hasta el ${dmy(K.last)}.`:''}`,
    `<div class="cc-wk"><div><small>Ventas Klap</small><b>${money(tot)}</b></div><div><small>Comisión</small><b>${money(com)}</b><small>${tot?`${(com/tot*100).toLocaleString('es-CL',{maximumFractionDigits:2})} %`:''}</small></div><div><small>Abonado</small><b>${money(paid-laterT)}</b></div><div><small>Por abonar</small><b>${money(laterT)}</b><small>${later.length} transacción(es)</small></div></div>
    ${weekTable(rows,{aLabel:'Klap',bLabel:'iTam tienda',empty:''})}`,'',btn());
}

/* ------------------------------------------------------------------ resumen de la mañana */
/* «Para hoy»: lo que conviene mirar al empezar el día, para toda la estación. Se arma al abrir el Control de efectivo
   (no se envía por correo). «Listo por hoy» lo oculta hasta mañana en este equipo. */
async function loadMorning(){
  const db=client(),company=companyId(),today=nowLocal().slice(0,10),ago=n=>C().addDays(today,-n),safe=p=>p.then(v=>v,()=>null);
  const [itam,brinks,unattr,aramcoImps,klapImps,days,pago]=await Promise.all([
    safe(q(db.from('cash_imports').select('operational_date').eq('company_id',company).eq('kind','itam').is('voided_at',null).gte('operational_date',ago(10)).order('operational_date',{ascending:false}).limit(30))),
    safe(q(db.from('cash_brinks_tx').select('started_at').eq('company_id',company).is('voided_at',null).order('started_at',{ascending:false}).limit(1))),
    safe(q(db.from('cash_brinks_tx').select('amount').eq('company_id',company).eq('kind','sin_atribuir').is('voided_at',null).limit(5000))),
    safe(q(db.from('cash_imports').select('id, created_at').eq('company_id',company).eq('kind','aramco').is('voided_at',null).order('created_at',{ascending:false}).limit(40))),
    safe(q(db.from('cash_imports').select('id, period_to').eq('company_id',company).eq('kind','klap').is('voided_at',null).order('created_at',{ascending:false}).limit(40))),
    safe(q(db.from('cash_days').select('operational_date, status').eq('company_id',company).gte('operational_date',ago(10)))),
    safe(q(db.from('cash_pago_itam_items').select('aramco_day, amount').eq('company_id',company).is('voided_at',null).gte('aramco_day',ago(31))))]);
  let ar=null,kl=null;
  if(aramcoImps?.length){
    const rank=Object.fromEntries(aramcoImps.map((i,k)=>[i.id,k]));
    const rows=await safe(q(db.from('cash_aramco_days').select('import_id, day, venta_consignada, venta_efectivo, deuda_efectivo, pago_itam').eq('company_id',company)
      .in('import_id',aramcoImps.map(i=>i.id)).gte('day',ago(31)).limit(2000)))||[];
    const by={};rows.forEach(r=>{const c=by[r.day];if(!c||rank[r.import_id]<rank[c.import_id])by[r.day]=r});
    ar={last:aramcoImps[0].created_at,days:by};
  }
  if(klapImps?.length){
    const pend=await safe(q(db.from('cash_klap_tx').select('code, paid').eq('company_id',company).in('import_id',klapImps.map(i=>i.id)).gt('payment_date',today).limit(5000)));
    const codes=new Map();(pend||[]).forEach(t=>codes.set(t.code,+t.paid));
    kl={last:klapImps.map(i=>i.period_to).filter(Boolean).sort().pop()||null,pend:[...codes.values()].reduce((s,v)=>s+v,0),n:codes.size};
  }
  return {today,itam,brinks,unattr,ar,kl,days,pago};
}
function morning(){
  const M=S.morning;if(!M)return '';
  let hidden=false;try{hidden=localStorage.getItem('cc.morning')===M.today}catch(_){}
  if(hidden)return '';
  const today=M.today,yest=C().addDays(today,-1),dd=iso=>dmy(iso).slice(0,5),list=[];
  const go=(label,attrs)=>` <button class="cc-lnk" ${attrs}>${label}</button>`;
  // Aramco de ayer (día calendario)
  if(M.ar){
    const y=M.ar.days[yest];
    if(y&&+y.venta_consignada===0&&+y.venta_efectivo>0){const d=+y.deuda_efectivo;
      list.push([d>0?'warn':'info',`Aramco ${dd(yest)}: deuda preliminar ${d>0?`de ${money(d)}`:d<0?`a favor ${money(-d)}`:'en cero'} (el día aún no cierra en Aramco).${go('Ver Aramco','data-cc="tab" data-tab="aramco"')}`])}
    else if(y&&+y.venta_consignada>0&&+y.deuda_efectivo>0)list.push(['warn',`Aramco ${dd(yest)}: quedó con deuda de ${money(+y.deuda_efectivo)}.${go('Ver Aramco','data-cc="tab" data-tab="aramco"')}`]);
    if(String(M.ar.last).slice(0,10)<today)list.push(['info',`El último resumen de Aramco se importó el ${dd(String(M.ar.last).slice(0,10))}.${go('Importar el de hoy','data-cc="import" data-kind="aramco"')}`]);
    const owed=Object.values(M.ar.days).filter(r=>+r.pago_itam>0).map(r=>{const e=(M.pago||[]).filter(i=>i.aramco_day===r.day).reduce((s,i)=>s+ +i.amount,0);return Math.max(0,+r.pago_itam-e)}).reduce((s,v)=>s+v,0);
    if(owed&&M.pago)list.push(['info',`Pago iTam sin explicar en los últimos 30 días: ${money(owed)}.${go('Explicar','data-cc="tab" data-tab="aramco"')}`]);
  }else list.push(['info',`Aún no hay resumen de Aramco importado.${go('Importar','data-cc="import" data-kind="aramco"')}`]);
  // archivos que faltan
  const lastItam=M.itam?.[0]?.operational_date||null,opY=C().addDays(todayOp(),-1);
  if(M.itam&&(!lastItam||lastItam<opY))list.push(['warn',`Falta el reporte iTam de la jornada ${dd(opY)}${lastItam?` (el último es del ${dd(lastItam)})`:''}.${go('Importar iTam','data-cc="import" data-kind="itam"')}`]);
  const lastBk=M.brinks?.[0]?String(M.brinks[0].started_at).slice(0,10):null;
  if(M.brinks&&(!lastBk||lastBk<yest))list.push(['info',`Brink's está importado hasta el ${lastBk?dd(lastBk):'—'}.${go('Importar Brink\'s','data-cc="import" data-kind="brinks"')}`]);
  if(M.kl&&M.kl.last&&M.kl.last<C().addDays(today,-2))list.push(['info',`La liquidación Klap de la tienda llega hasta el ${dd(M.kl.last)}.${go('Importar Klap','data-cc="import" data-kind="klap"')}`]);
  if(M.kl?.pend)list.push(['info',`Klap tiene ${money(M.kl.pend)} por abonar a la cuenta (${M.kl.n} transacción(es)).`]);
  // pendientes de toda la estación
  const ua=M.unattr||[];if(ua.length)list.push(['warn',`${ua.length} depósito(s) Brink's sin atribuir por ${money(ua.reduce((s,t)=>s+ +t.amount,0))}.${go('Revisar','data-cc="tab" data-tab="depositos"')}`]);
  const unc=S.data.envelopes.filter(e=>e.status==='recibido');
  if(unc.length)list.push(['warn',`${unc.length} sobre(s) sin contar por ${money(unc.reduce((s,e)=>s+ +e.declared,0))}.${go('Ver sobres','data-cc="tab" data-tab="sobres"')}`]);
  ['isla','tienda'].forEach(a=>{const old=envelopesInCustody(a).filter(e=>C().dayNum(todayOp())-C().dayNum(e.receivedDate||e.date)>3);
    if(old.length)list.push(['warn',`${old.length} sobre(s) de ${a} con más de 3 días sin depositar por ${money(old.reduce((s,e)=>s+e.remaining,0))}.`])});
  const pt=pendingTransfers();if(pt.length)list.push(['warn',`${pt.length} depósito(s) de custodia sin sobres enlazados.${go('Enlazar','data-cc="links"')}`]);
  if(M.itam&&M.days){const closed=new Set(M.days.filter(d=>d.status==='cerrada').map(d=>d.operational_date));
    const open=[...new Set(M.itam.map(i=>i.operational_date))].filter(d=>d<todayOp()&&d>=C().addDays(todayOp(),-7)&&!closed.has(d)).sort();
    if(open.length)list.push(['info',`Jornadas con iTam sin cerrar: ${open.map(dd).join(', ')}.`])}
  const icon={warn:'!',crit:'▲',info:'i'};
  list.sort((a,b)=>(a[0]==='warn'?0:1)-(b[0]==='warn'?0:1));
  const date=new Date(today+'T12:00:00Z').toLocaleDateString('es-CL',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
  return `<section class="cc-morn" aria-label="Para hoy"><div class="cc-mh"><b>Para hoy</b><span>${esc(date)} · toda la estación</span><button class="cc-lnk" data-cc="morning-done">Listo por hoy</button></div>
    ${list.length?list.map(([t,m])=>`<div class="cc-al ${t}"><span>${icon[t]}</span><p>${m}</p></div>`).join(''):'<div class="cc-al info"><span>✓</span><p>Nada pendiente: archivos al día y sin depósitos ni sobres por revisar.</p></div>'}</section>`;
}

/* ------------------------------------------------------------------ capas (modales) */
function layer(html,cls=''){
  closeLayer();
  const el=document.createElement('div');el.className='cc-ov';el.id='ccLayer';
  el.innerHTML=`<div class="cc-mod ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(el);
  setTimeout(()=>el.querySelector('input:not([type=hidden]):not([type=file]),select,textarea,button.pri')?.focus(),30);
}
function closeLayer(){$('ccLayer')?.remove();S.imp=null;S.layer=null}
const err=t=>{const e=$('ccErr');if(e)e.textContent=t||''};
const foot=(ok,label='Guardar',extra='')=>`<div class="cc-err" id="ccErr"></div><div class="cc-mf">${extra}<button class="cc-btn" data-cc="cancel">Cancelar</button><button class="cc-btn pri" data-cc="${ok}" id="ccOk">${label}</button></div>`;
const empOptions=(sel,{blank='— Elegir —'}={})=>`<option value="">${blank}</option>${activeEmployees().map(e=>`<option value="${esc(e.id)}" ${sel===e.id?'selected':''}>${esc(e.name)}</option>`).join('')}`;
async function run(fn,okText){
  if(S.busy)return;S.busy=true;const b=$('ccOk');if(b)b.disabled=true;err('');
  try{await fn();closeLayer();if(okText)toast(okText);await load()}
  catch(e){err(e.message)}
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
function openReason(title,text,action,id,label='Anular'){
  layer(`<h3>${title}</h3><p>${text}</p><label class="cc-f">Motivo<textarea id="ccNotes" class="cc-in" rows="2" maxlength="300"></textarea></label><input type="hidden" id="ccId" value="${esc(id)}">${foot(action,label)}`);
}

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
  let note=null;
  if(status==='rechazado'){note=window.prompt('¿Por qué se rechaza el ajuste?')||'';if(note.trim().length<5){err('Escribe por qué se rechaza.');return}}
  try{await rpc('cash_adjustment_decide',{p_company_id:companyId(),p_id:adjId,p_status:status,p_note:note});await load();openWorker(emp)}
  catch(e){err(e.message)}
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

/* ------------------------------------------------------------------ importación */
let libPromise=null;
function loadLib(){
  if(window.XLSX)return Promise.resolve(window.XLSX);
  if(!libPromise)libPromise=new Promise((res,rej)=>{const s=document.createElement('script');s.src=SHEETJS_URL;s.onload=()=>res(window.XLSX);
    s.onerror=()=>{libPromise=null;rej(new Error('No se pudo cargar el lector de Excel. Revisa tu conexión.'))};document.head.appendChild(s)});
  return libPromise;
}
async function sha256(buf){const h=await crypto.subtle.digest('SHA-256',buf);return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('')}
async function rowsOf(buf){
  try{return await I().readXlsxRows(buf)}
  catch(_){const X=await loadLib();const wb=X.read(new Uint8Array(buf),{type:'array'});return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:null})}
}
const IMPORT_TEXT={
  itam:['reporte de conciliaciones iTam','El archivo .xls «Reporte de conciliaciones» del cierre. No trae fecha: confirma la jornada antes de importar.'],
  brinks:['historial de depósitos Brink\'s','El archivo .xlsx del historial de depósitos. Las transacciones que ya estén cargadas no se repiten.'],
  klap:['liquidación Klap de la tienda','El archivo .csv de liquidación de ventas que descargas del portal de Klap. Solo se guardan fechas, montos, comisión, marca y emisor de cada transacción: no se guardan RUT, titular, cuenta, correo, número de tarjeta ni código de autorización. Las transacciones que ya estén cargadas no se repiten.'],
  aramco:['resumen de estación de Aramco','El archivo .xlsx «Resumen de estación» que descargas de iTam (simple o con detalle por medio de pago, que se actualiza a diario). Puedes importarlo cada día: para cada día se usa el archivo más reciente.']};
function openImport(kind){
  layer(`<h3>Importar ${IMPORT_TEXT[kind][0]}</h3>
    <p>${IMPORT_TEXT[kind][1]}</p>
    <label class="cc-drop"><input type="file" id="ccFile" accept="${kind==='itam'?'.xls,.xlsx':kind==='klap'?'.csv,.txt,.xlsx':'.xlsx,.xls'}"><b>Elegir archivo</b><span>Se lee en este equipo; nada se guarda hasta confirmar.</span></label>
    <div id="ccImp"></div>${foot('import-ok','Importar')}`,'wide');
  S.imp={kind};$('ccOk').disabled=true;
}
async function readImport(file){
  const imp=S.imp;if(!imp)return;
  err('');$('ccOk').disabled=true;$('ccImp').innerHTML='<div class="cc-empty">Leyendo…</div>';
  try{
    if(file.size>MAX_BYTES)throw new Error('El archivo pesa más de 8 MB.');
    const buf=await file.arrayBuffer();
    imp.file=file.name;imp.hash=await sha256(buf);
    let rows;
    if(imp.kind==='itam'){const X=await loadLib();const wb=X.read(new Uint8Array(buf),{type:'array'});rows=X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:null})}
    else if(imp.kind==='klap'&&!/\.xlsx$/i.test(file.name)){let text=new TextDecoder('utf-8').decode(buf);if(text.includes('\uFFFD'))text=new TextDecoder('windows-1252').decode(buf);rows=I().parseCsv(text)}
    else rows=await rowsOf(buf);
    const parsed=imp.kind==='itam'?I().parseItam(rows):imp.kind==='aramco'?I().parseAramco(rows):imp.kind==='klap'?I().parseKlap(rows):I().parseBrinks(rows);
    if(!parsed.ok)throw new Error(parsed.error);
    imp.parsed=parsed;imp.choices={};
    const db=client(),company=companyId();
    const dupFile=await q(db.from('cash_imports').select('created_at').eq('company_id',company).eq('kind',imp.kind).eq('file_hash',imp.hash).is('voided_at',null));
    imp.dupFile=dupFile[0]||null;
    if(imp.kind==='aramco'){renderImport();return}
    if(imp.kind==='klap'){
      const live=new Set((await q(db.from('cash_imports').select('id').eq('company_id',company).eq('kind','klap').is('voided_at',null))).map(i=>i.id));
      const codes=parsed.txs.map(t=>t.code);let have=[];
      for(let i=0;i<codes.length&&live.size;i+=150)have=have.concat(await q(db.from('cash_klap_tx').select('code, import_id').eq('company_id',company).in('code',codes.slice(i,i+150))));
      imp.existing=new Set(have.filter(h=>live.has(h.import_id)).map(h=>h.code));
      renderImport();return;
    }
    if(imp.kind==='brinks'){
      const ids=parsed.txs.map(t=>t.txId);let have=[];
      for(let i=0;i<ids.length;i+=150)have=have.concat(await q(db.from('cash_brinks_tx').select('tx_id, voided_at').eq('company_id',company).in('tx_id',ids.slice(i,i+150))));
      imp.existing=new Set(have.filter(h=>!h.voided_at).map(h=>h.tx_id));
      imp.groups=groupsOf(parsed.txs.map(t=>({name:t.userName,rut:t.userId,amount:t.amount})),'brinks');
    }else{
      imp.closureExists=parsed.closure?(await q(db.from('cash_imports').select('id').eq('company_id',company).eq('kind','itam').eq('closure',parsed.closure).is('voided_at',null))).length>0:false;
      // Jornada propuesta: el día siguiente al último reporte importado (p. ej. el sábado si el lunes se suben los del
      // fin de semana); sin reportes previos, ayer. Siempre se confirma a mano.
      const prevImps=await q(db.from('cash_imports').select('operational_date, closure').eq('company_id',company).eq('kind','itam').is('voided_at',null)
        .gte('operational_date',C().addDays(todayOp(),-60)).order('operational_date',{ascending:false}).limit(200));
      imp.itamDays=Object.fromEntries(prevImps.map(i=>[i.operational_date,i.closure]));
      imp.lastDay=prevImps[0]?.operational_date||null;
      const next=imp.lastDay?C().addDays(imp.lastDay,1):C().addDays(todayOp(),-1);
      imp.date=next<=todayOp()?next:todayOp();
      imp.groups=groupsOf(parsed.workers.map(w=>({name:w.worker,amount:w.cash})),'itam');
    }
    renderImport();
  }catch(e){$('ccImp').innerHTML='';err(e.message)}
}
function groupsOf(items,source){
  const map=new Map();
  items.forEach(it=>{
    const key=I().aliasKey(source,it.name,it.rut);
    if(!map.has(key)){const m=I().matchPerson({source,name:it.name,rut:it.rut},people(),aliases());map.set(key,{key,name:it.name,rut:it.rut,count:0,total:0,m})}
    const g=map.get(key);g.count++;g.total+=it.amount||0;
  });
  return [...map.values()].sort((a,b)=>(a.m.employeeId?1:0)-(b.m.employeeId?1:0)||b.total-a.total);
}
const HOW={alias:'equivalencia confirmada',rut:'RUT',nombre:'nombre exacto'};
function renderAramcoImport(){
  const imp=S.imp,p=imp.parsed,t=p.totals;
  const warn=[...(imp.dupFile?[`Este archivo ya se importó el ${dmy(imp.dupFile.created_at)}. No se volverá a cargar.`]:[]),...p.warnings];
  $('ccImp').innerHTML=`<div class="cc-wk"><div><small>Formato</small><b>${p.format==='detalle'?'Con detalle por medio de pago':'Simple'}</b></div><div><small>Local</small><b>${esc(p.local||'—')}</b></div><div><small>Días</small><b>${dmy(p.from)} al ${dmy(p.to)}</b></div>
      <div><small>Cerrados por Aramco</small><b>${t.closed}${t.open?` <small>(${t.open} sin cerrar)</small>`:''}</b></div><div><small>Efectivo depositado</small><b>${money(t.depositado)}</b></div>
      <div><small>Pago iTam</small><b>${money(t.pago)}</b></div><div><small>Deuda neta (días cerrados)</small><b>${money(t.deuda)}</b></div>${t.preliminar?`<div><small>Preliminar (sin cerrar)</small><b>${money(t.preliminar)}</b></div>`:''}</div>
    ${warn.length?`<div class="cc-note warn">${warn.map(esc).join('<br>')}</div>`:''}
    <p class="cc-mini">Se guardan los días tal como vienen en el archivo. No cambia ninguna jornada ni la conciliación por trabajadora.</p>`;
  $('ccOk').disabled=!!imp.dupFile;
  $('ccOk').textContent=`Importar ${p.days.length} día(s)`;
}
function renderKlapImport(){
  const imp=S.imp,p=imp.parsed,t=p.totals,news=p.txs.length-imp.existing.size;
  const warn=[...(imp.dupFile?[`Este archivo ya se importó el ${dmy(imp.dupFile.created_at)}. No se volverá a cargar.`]:[]),...p.warnings,
    ...(!imp.dupFile&&!news?['Todas las transacciones de este archivo ya están cargadas.']:[])];
  $('ccImp').innerHTML=`<div class="cc-wk"><div><small>Transacciones</small><b>${t.n}</b></div><div><small>Ventas</small><b>${dmy(p.from)}${p.to!==p.from?' al '+dmy(p.to):''}</b></div>
      <div><small>Total</small><b>${money(t.total)}</b></div><div><small>Comisión</small><b>${money(t.commission)}</b></div><div><small>Abonado por Klap</small><b>${money(t.paid)}</b></div>
      <div><small>Ya cargadas</small><b>${imp.existing.size}</b></div><div><small>Nuevas</small><b>${news}</b></div>${p.terminals.length?`<div><small>Terminal</small><b>${esc(p.terminals.join(', '))}</b></div>`:''}</div>
    ${warn.length?`<div class="cc-note warn">${warn.map(esc).join('<br>')}</div>`:''}
    <p class="cc-mini">Se compara con las ventas con tarjeta del reporte iTam de la tienda. No cambia ninguna jornada ni la conciliación por trabajadora.</p>`;
  $('ccOk').disabled=!!imp.dupFile||!news;
  $('ccOk').textContent=`Importar ${news} transacción(es)`;
}
function renderImport(){
  const imp=S.imp,p=imp.parsed;
  if(imp.kind==='aramco')return renderAramcoImport();
  if(imp.kind==='klap')return renderKlapImport();
  const pend=imp.groups.filter(g=>!g.m.employeeId);
  const choice=g=>imp.choices[g.key]||{id:'',remember:true};
  const opts=g=>{const c=choice(g).id,sug=g.m.suggestions||[];
    return `<option value="">— ${imp.kind==='brinks'?'Sin atribuir':'Sin identificar'} —</option>${imp.kind==='brinks'?`<option value="@custodia" ${c==='@custodia'?'selected':''}>Administración: transferencia de custodia</option><option value="@otro" ${c==='@otro'?'selected':''}>No es venta de isla</option>`:''}
      ${sug.length?`<optgroup label="Sugerida (confirma solo si es la misma persona)">${sug.map(id=>`<option value="${esc(id)}" ${c===id?'selected':''}>${esc(nameOf(id))}</option>`).join('')}</optgroup>`:''}
      <optgroup label="Trabajadoras">${activeEmployees().filter(e=>!sug.includes(e.id)).map(e=>`<option value="${esc(e.id)}" ${c===e.id?'selected':''}>${esc(e.name)}</option>`).join('')}</optgroup>`};
  const head=imp.kind==='brinks'
    ?`<div class="cc-wk"><div><small>Transacciones</small><b>${p.txs.length}</b></div><div><small>Certificado</small><b>${money(p.total)}</b></div><div><small>Período</small><b>${dmy(p.from)}${p.to!==p.from?' al '+dmy(p.to):''}</b></div><div><small>Ya cargadas</small><b>${imp.existing.size}</b></div><div><small>Nuevas</small><b>${p.txs.length-imp.existing.size}</b></div></div>`
    :`<div class="cc-wk"><div><small>Cierre</small><b>${esc(p.closure||'—')}</b></div><div><small>Trabajadoras</small><b>${p.workers.length}</b></div><div><small>Efectivo esperado</small><b>${money(p.cashTotal)}</b></div><div><small>Ventas totales</small><b>${money(p.salesTotal)}</b></div></div>
      <label class="cc-f">Jornada operativa del reporte<input type="date" id="ccImpDate" class="cc-in" value="${imp.date}"><small>iTam no trae la fecha: confírmala.${imp.lastDay?` Último reporte importado: ${dmy(imp.lastDay)}.`:''} El turno A se registra en la fecha en que termina.</small></label>`;
  const warn=[...(p.warnings||[]),...(imp.dupFile?[`Este archivo ya se importó el ${dmy(imp.dupFile.created_at)}. No se volverá a cargar.`]:[]),
    ...(imp.closureExists?[`El cierre ${p.closure} ya está importado con otro archivo. Anula esa importación si quieres reemplazarlo.`]:[]),
    ...(imp.kind==='itam'&&imp.itamDays?.[imp.date]?[`La jornada del ${dmy(imp.date)} ya tiene un reporte iTam (cierre ${imp.itamDays[imp.date]}). Revisa la fecha: si son dos cierres del mismo día, puedes seguir.`]:[]),
    ...(imp.kind==='itam'&&imp.date>todayOp()?['La jornada no puede ser futura.']:[])];
  $('ccImp').innerHTML=`${head}${warn.length?`<div class="cc-note warn">${warn.map(esc).join('<br>')}</div>`:''}
    <h4>Identificación ${pend.length?`· ${pend.length} por resolver`:'· todas identificadas'}</h4>
    <p class="cc-mini">Se identifica por equivalencia confirmada, RUT o nombre exacto. Un nombre parecido nunca se une solo: elige a la persona y, si quieres, recuerda la equivalencia.</p>
    <div class="cc-ids">${imp.groups.map(g=>g.m.employeeId
      ?`<div class="cc-id ok"><span>${esc(g.name)}${g.rut&&imp.kind==='brinks'?` <small>ID ${esc(g.rut)}</small>`:''}</span><b>${money(g.total)}</b><em>→ ${esc(nameOf(g.m.employeeId))} · por ${HOW[g.m.how]}</em></div>`
      :`<div class="cc-id"><span>${esc(g.name)}${g.rut&&imp.kind==='brinks'?` <small>ID ${esc(g.rut)}</small>`:''}<small>${g.count} línea(s)</small></span><b>${money(g.total)}</b>
        <select class="cc-in sm" data-cc="imp-choice" data-key="${esc(g.key)}">${opts(g)}</select>
        <label class="cc-chk sm"><input type="checkbox" data-cc="imp-remember" data-key="${esc(g.key)}" ${choice(g).remember?'checked':''}> Recordar</label></div>`).join('')}</div>`;
  $('ccOk').disabled=!!imp.dupFile||!!imp.closureExists||(imp.kind==='brinks'&&imp.existing.size===p.txs.length);
  $('ccOk').textContent=imp.kind==='brinks'?`Importar ${p.txs.length-imp.existing.size} transacción(es)`:'Importar reporte';
}
function resolved(g){const c=S.imp.choices[g.key];return g.m.employeeId||c?.id||''}
function saveImport(){
  const imp=S.imp,p=imp.parsed,company=companyId();
  if(!imp||!p)return;
  if(imp.kind==='aramco')return run(async()=>{
    const days=p.days.map(d=>({day:d.day,local:d.local,venta_consignada:d.venta_consignada,venta_electronica:d.venta_electronica,propina_vuelto:d.propina_vuelto,
      venta_efectivo:d.venta_efectivo,efectivo_depositado:d.efectivo_depositado,ingresos_manuales:d.ingresos_manuales,pago_itam:d.pago_itam,deuda_efectivo:d.deuda_efectivo,
      ...(d.medios?{venta_total:d.venta_total,venta_efectivo_pos:d.venta_efectivo_pos,diferencia_consignada:d.diferencia_consignada,medios:d.medios}:{})}));
    const r=await rpc('cash_import_aramco',{p_company_id:company,p_meta:{file_name:imp.file,file_hash:imp.hash},p_days:days});
    if(r.duplicate)throw new Error('Este archivo ya estaba importado.');
    S.tab='aramco';S.mode='month';S.date=r.to||S.date;
  },'Resumen de Aramco importado.');
  if(imp.kind==='klap')return run(async()=>{
    const r=await rpc('cash_import_klap',{p_company_id:company,p_meta:{file_name:imp.file,file_hash:imp.hash},p_txs:p.txs});
    if(r.duplicate)throw new Error('Este archivo ya estaba importado.');
    toast(`${r.inserted} transacción(es) nuevas, ${r.skipped} ya estaban.`);
    if(S.area==='isla'){S.area='tienda';try{localStorage.setItem('cc.area','tienda')}catch(e){}}
    S.tab='banco';S.date=r.to||S.date;
  });
  run(async()=>{
    for(const g of imp.groups){const c=imp.choices[g.key];if(!g.m.employeeId&&c?.id&&c.remember)
      await rpc('cash_alias_save',{p_company_id:company,p_source:imp.kind,p_key:g.key,p_employee_id:c.id,p_active:true})}
    const byKey=Object.fromEntries(imp.groups.map(g=>[g.key,resolved(g)]));
    if(imp.kind==='itam'){
      const date=val('ccImpDate');if(!date)throw new Error('Confirma la jornada del reporte.');
      if(date>todayOp())throw new Error('La jornada no puede ser futura.');
      const lines=p.lines.map(l=>({worker:l.worker,method:l.method,sales:l.sales,cash:l.cash,employee_id:byKey[I().aliasKey('itam',l.worker)]||null}));
      const r=await rpc('cash_import_itam',{p_company_id:company,p_meta:{file_name:imp.file,file_hash:imp.hash,closure:p.closure,operational_date:date},p_lines:lines});
      if(r.duplicate)throw new Error('Este archivo ya estaba importado.');
      S.mode='day';S.date=date;
    }else{
      const whoOf=t=>byKey[I().aliasKey('brinks',t.userName,t.userId)]||'';
      const inFile={};p.txs.forEach(t=>{const w=whoOf(t);if(w&&w[0]!=='@')(inFile[w]=inFile[w]||[]).push(t)});
      const txs=p.txs.map(t=>{
        const who=whoOf(t);
        const kind=who==='@custodia'?'custodia':who==='@otro'?'otro':who?'trabajadora':'sin_atribuir';
        const emp=kind==='trabajadora'?who:null;
        const others=emp?[...inFile[emp].filter(o=>o!==t).map(o=>o.startedAt),...depositTimes(emp)]:[];
        const s=C().assignShift(t.startedAt.slice(0,19),emp?planned(emp):null,{others});
        return {tx_id:t.txId,machine:t.machine,point:t.point,service:t.service,user_ref:t.userId,user_name:t.userName,amount:t.amount,dc:t.dc||0,
          started_at:t.startedAt,ended_at:t.endedAt||null,brinks_at:t.brinksAt||null,deposit_date:t.depositDate||null,operational_date:s.date,shift:s.shift,kind,employee_id:emp};
      });
      const r=await rpc('cash_import_brinks',{p_company_id:company,p_meta:{file_name:imp.file,file_hash:imp.hash},p_txs:txs});
      if(r.duplicate)throw new Error('Este archivo ya estaba importado.');
      toast(`${r.inserted} transacción(es) nuevas, ${r.skipped} ya estaban.`);
      S.linksAfterImport=txs.some(t=>t.kind==='custodia');
      if(r.from){S.date=r.from;S.mode=r.from===r.to?'day':'week'}
    }
  },imp.kind==='itam'?'Reporte iTam importado.':null);
}
async function openIdentify(importId){
  const lines=S.data.lines.filter(l=>l.import_id===importId);
  let rows=lines;
  if(!rows.length)rows=await q(client().from('cash_itam_lines').select('*').eq('import_id',importId));
  const workers=[...new Map(rows.map(l=>[l.worker_name,l])).values()];
  layer(`<h3>Identificar trabajadoras del reporte</h3><p>Elige a la persona solo si es la misma. «Recordar» guarda la equivalencia para los próximos reportes.</p>
    <div class="cc-ids">${workers.map(l=>`<div class="cc-id${l.employee_id?' ok':''}"><span>${esc(l.worker_name)}</span>
      <select class="cc-in sm" data-worker="${esc(l.worker_name)}">${empOptions(l.employee_id||'',{blank:'— Sin identificar —'})}</select>
      <label class="cc-chk sm"><input type="checkbox" data-rem="${esc(l.worker_name)}" checked> Recordar</label></div>`).join('')}</div>
    <input type="hidden" id="ccId" value="${importId}">${foot('identify-ok')}`,'wide');
}
function saveIdentify(){
  const id=val('ccId'),company=companyId();
  const rows=[...document.querySelectorAll('#ccLayer select[data-worker]')].map(s=>({worker:s.dataset.worker,emp:s.value,rem:document.querySelector(`#ccLayer input[data-rem="${CSS.escape(s.dataset.worker)}"]`)?.checked}));
  const before=Object.fromEntries((S.data.lines.filter(l=>l.import_id===id)).map(l=>[l.worker_name,l.employee_id||'']));
  run(async()=>{for(const r of rows){
    if((before[r.worker]??'')!==r.emp)await rpc('cash_itam_identify',{p_company_id:company,p_import_id:id,p_worker:r.worker,p_employee_id:r.emp||null});
    if(r.emp&&r.rem)await rpc('cash_alias_save',{p_company_id:company,p_source:'itam',p_key:I().aliasKey('itam',r.worker),p_employee_id:r.emp,p_active:true});
  }},'Identificación guardada.');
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
    reload:load,import:()=>openImport(el.dataset.kind),envelope:openEnvelope,cancel:closeLayer,
    mode:()=>{S.mode=el.dataset.mode;load()},prev:()=>shiftPeriod(-1),next:()=>shiftPeriod(1),today:()=>{S.date=todayOp();load()},
    day:()=>{S.mode='day';S.date=el.dataset.date;load()},worker:()=>openWorker(id),
    sort:()=>{const t=el.dataset.t,k=el.dataset.k,cur=S.sort[t];S.sort[t]={k,dir:cur&&cur.k===k?-cur.dir:(k==='n'||k==='f'||k==='u'||k==='h'||k==='j'?1:-1)};render()},
    moretx:()=>{S.showTx=!S.showTx;render()},csv:exportCsv,
    attr:()=>openAttr(id),envfromtx:()=>openEnvelope(id),refix:()=>openRefix(id),'attr-ok':saveAttr,link,unlink:()=>unlink(id),
    count:()=>openCount(id),'count-ok':saveCount,'envelope-ok':saveEnvelope,
    voidenv:()=>openReason('Anular sobre','El sobre deja de contar, pero queda registrado con el motivo.','voidenv-ok',id),
    'voidenv-ok':()=>{if(val('ccNotes').length<5)return err('Escribe el motivo.');run(()=>rpc('cash_envelope_void',{p_company_id:companyId(),p_id:val('ccId'),p_reason:val('ccNotes')}),'Sobre anulado.')},
    voidimp:()=>openReason('Anular importación','Sus líneas dejan de contar, pero el archivo y su motivo quedan registrados. Después puedes volver a importarlo.','voidimp-ok',id),
    'voidimp-ok':()=>{if(val('ccNotes').length<5)return err('Escribe el motivo.');run(()=>rpc('cash_import_void',{p_company_id:companyId(),p_import_id:val('ccId'),p_reason:val('ccNotes')}),'Importación anulada.')},
    identify:()=>openIdentify(id),'identify-ok':saveIdentify,
    move:()=>openMove(el.dataset.kind),'move-ok':saveMove,
    voidmove:()=>openReason('Anular movimiento de custodia','El movimiento deja de contar y queda registrado con el motivo.','voidmove-ok',id),
    'voidmove-ok':()=>{if(val('ccNotes').length<5)return err('Escribe el motivo.');run(()=>rpc('cash_custody_move_void',{p_company_id:companyId(),p_id:val('ccId'),p_reason:val('ccNotes')}),'Movimiento anulado.')},
    'adj-ok':saveAdj,'adj-approve':()=>decideAdj(id,el.dataset.emp,'aprobado'),'adj-reject':()=>decideAdj(id,el.dataset.emp,'rechazado'),
    review:()=>dayAction('revision'),unreview:()=>dayAction('pendiente'),close:openClose,'close-ok':saveClose,
    reopen:()=>openReason(`Reabrir jornada del ${dmy(S.date)}`,'Queda en revisión. Se registra quién la reabrió, cuándo y por qué; la foto del cierre se conserva.','reopen-ok',S.date,'Reabrir'),
    'reopen-ok':()=>{if(val('ccNotes').length<5)return err('Escribe el motivo de la reapertura.');run(()=>rpc('cash_day_set',{p_company_id:companyId(),p_date:S.date,p_action:'reapertura',p_note:val('ccNotes'),p_snapshot:null}),'Jornada reabierta.')},
    'import-ok':saveImport,tab:()=>{S.tab=el.dataset.tab;closeLayer();render();document.getElementById('cashRoot')?.scrollIntoView({block:'start',behavior:'smooth'})},alerts:()=>{S.showAlerts=!S.showAlerts;render()},alertsm:()=>{S.showAlerts=true;render()},area:()=>{S.area=el.dataset.area;try{localStorage.setItem('cc.area',S.area)}catch(e){}render()},trend:()=>{S.trendDays=+el.dataset.days||30;render()},links:()=>openLinks(false),'links-ok':saveLinks,
    cross:()=>{S.cross=el.dataset.k;render()},pago:()=>openPago(el.dataset.day),'pi-use':()=>piUse(el),'pi-ok':savePago,'pi-void':()=>voidPago(id),
    bank:openBank,'bank-ok':saveBank,receipt:()=>openReceipt(id),
    voidbank:()=>openReason('Anular depósito en el banco','Sus sobres vuelven a quedar por depositar. El depósito y el motivo quedan registrados.','voidbank-ok',id),
    'voidbank-ok':()=>{if(val('ccNotes').length<5)return err('Escribe el motivo.');run(()=>rpc('cash_bank_deposit_void',{p_company_id:companyId(),p_id:val('ccId'),p_reason:val('ccNotes')}),'Depósito anulado.')},
    'morning-done':()=>{try{localStorage.setItem('cc.morning',S.morning?.today||'')}catch(e){}render()}
  }[a];
  if(act){ev.preventDefault();act()}
}
function onChange(ev){
  const el=ev.target;
  if(el.id==='ccFile'&&el.files?.[0])return readImport(el.files[0]);
  if(el.id==='ccKind')return attrToggle();
  if(el.id==='ccPiKind')return piToggle();
  if(el.id==='ccReceipt'){const n=$('ccReceiptName');if(n)n.textContent=el.files?.[0]?.name||'';return}
  if($('ccBankEnvs')){if(el.id==='ccDate')return bankEnvs();if(el.closest('.cc-pk')||el.id==='ccAmt')return bankSum()}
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
  if(tab)tab.innerHTML='<span>▣</span>Control de efectivo';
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
  document.addEventListener('input',ev=>{if($('ccBankEnvs')&&(ev.target.id==='ccAmt'||ev.target.closest('.cc-pk')))bankSum();if(ev.target.id==='ccFolio')ev.target.dataset.auto=ev.target.value?'0':'1';if(ev.target.closest('#ccLayer')&&['ccDecl','ccCount'].includes(ev.target.id)&&$('ccFolio'))envHint()});
  document.addEventListener('keydown',ev=>{
    if(ev.key==='Escape'&&$('ccLayer'))closeLayer();
    if(ev.key==='Enter'&&ev.target.matches?.('#cashRoot tr[data-cc="worker"]'))openWorker(ev.target.dataset.id);
  });
  document.addEventListener('mouseover',onOver);
  document.addEventListener('focusin',onOver);
  window.addEventListener('scroll',()=>{if(tip)tip.hidden=true},{passive:true});
  onTab();
}
window.CashControlUI={init,load,render,state:S};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
