/* Centro de Control de Efectivo: cálculo puro (sin DOM ni red), probado con node (cash-calc.test.js).
   - Turnos: B 07:00–15:00, C 15:00–23:00, A 23:00–07:00 registrado en la fecha en que TERMINA.
     La jornada operativa D va de las 23:00 del día anterior a las 23:00 de D (turnos A, B y C de D).
   - Conciliación individual: efectivo esperado iTam − depósitos Brink's atribuidos − sobres verificados ± ajustes
     aprobados = diferencia. Nunca se declara faltante mientras haya información pendiente.
   - Custodia de administración: saldo inicial + sobres recibidos − transferencias a Brink's − otras salidas.
     Un depósito Brink's hecho con dinero de sobres es una TRANSFERENCIA: rebaja la custodia y no rinde por nadie.
   Todo se recalcula desde los registros; no hay saldos editables. Montos en pesos enteros. */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const SHIFTS=['A','B','C'];
const SHIFT_NAME={A:'A · 23:00–07:00',B:'B · 07:00–15:00',C:'C · 15:00–23:00'};
const DEFAULT_GRACE_MIN=120;                 // tiempo después del fin de un turno en que un depósito todavía es de ese turno
const GRACE_BY_SHIFT={C:60};                 // el C termina a las 23:00 y a medianoche ya se fue: desde las 00:00 es plata de la A
const graceOf=(shift,grace)=>grace!=null?grace:(GRACE_BY_SHIFT[shift]??DEFAULT_GRACE_MIN);

/* ------------------------------------------------------------------ fechas locales (sin zona horaria) */
const dayNum=iso=>Math.round(Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10))/864e5);
const isoOf=n=>{const d=new Date(n*864e5);return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`};
const addDays=(iso,k)=>isoOf(dayNum(iso)+k);
const minutesOf=localIso=>dayNum(localIso.slice(0,10))*1440+Number(localIso.slice(11,13))*60+Number(localIso.slice(14,16));
const localIsoOf=min=>`${isoOf(Math.floor(min/1440))}T${pad(Math.floor(min%1440/60))}:${pad(min%60)}:00`;

// Ventana del turno `shift` registrado en la fecha `date` (la A empieza el día anterior).
function shiftWindow(date,shift){
  const d=dayNum(date)*1440;
  if(shift==='A')return {start:d-60,end:d+7*60};
  if(shift==='B')return {start:d+7*60,end:d+15*60};
  if(shift==='C')return {start:d+15*60,end:d+23*60};
  return null;
}
// Jornada operativa a la que pertenece un instante: de 23:00 del día anterior a 23:00.
const operationalDateOf=localIso=>{const m=minutesOf(localIso);return isoOf(Math.floor((m+60)/1440))};
// Turno en curso según el reloj.
function shiftAt(localIso){
  const date=operationalDateOf(localIso),m=minutesOf(localIso);
  const shift=SHIFTS.find(s=>{const w=shiftWindow(date,s);return m>=w.start&&m<w.end});
  return {date,shift};
}

/* Asigna la fecha de rendición operativa y el turno a un depósito.
   planned: turnos planificados de la persona como [{date, shift}] (A/B/C, la A en su fecha de término), si se conocen.
   Margen después del fin (`grace`): 2 horas, salvo el C, que llega solo hasta las 00:00.
   1) Si tiene un turno planificado cuya ventana, alargada el margen después del fin, contiene la hora: ese turno.
      Nunca un turno que todavía no empezaba: el efectivo depositado antes del inicio es de un turno anterior.
   2) Si no, por reloj: si la hora cae dentro del margen siguiente al fin de un turno, ese turno (se
      deposita al salir); si no, el turno en curso.
   0) Antes que todo: si la hora cae dentro del margen siguiente al fin de un turno y la misma persona
      depositó durante ese turno (`others`: horas locales de sus otros depósitos), es la plata de ese turno que se
      termina de depositar al salir (p. ej. el C que deposita pasadas las 23:00), aunque su rol diga el turno siguiente.
   Devuelve {date, shift, how:'plan'|'continuidad'|'reloj', notes:[...]}: las notas son avisos, nunca una falta laboral. */
function assignShift(localIso,planned,{grace=null,others=[]}={}){
  const m=minutesOf(localIso),notes=[];
  const om=(others||[]).filter(Boolean).map(o=>minutesOf(String(o).slice(0,19))).filter(x=>x!=null&&x<m);
  const ending=SHIFTS.map(s=>[0,-1,1].map(k=>({date:addDays(operationalDateOf(localIso),k),shift:s}))).flat()
    .map(p=>({...p,w:shiftWindow(p.date,p.shift)})).find(p=>m>=p.w.end&&m<p.w.end+graceOf(p.shift,grace)&&om.some(x=>x>=p.w.start&&x<p.w.end));
  if(ending){
    const inPlan=(planned||[]).some(p=>p.date===ending.date&&p.shift===ending.shift);
    notes.push(`Depósito después del fin del turno ${ending.shift}, a continuación de sus depósitos de ese turno.`);
    if(Array.isArray(planned)&&!inPlan)notes.push('No coincide con un turno planificado de la persona.');
    return {date:ending.date,shift:ending.shift,how:inPlan?'plan':'continuidad',notes};
  }
  const cand=(planned||[]).filter(p=>SHIFTS.includes(p.shift)).map(p=>({...p,w:shiftWindow(p.date,p.shift)}))
    .filter(p=>m>=p.w.start&&m<p.w.end+graceOf(p.shift,grace))
    .sort((a,b)=>Math.abs(m-a.w.end)-Math.abs(m-b.w.end));
  if(cand.length){
    const p=cand[0];
    if(m>=p.w.end)notes.push('Depósito después del fin de su turno.');
    return {date:p.date,shift:p.shift,how:'plan',notes};
  }
  const prev=SHIFTS.map(s=>[0,-1,1].map(k=>({date:addDays(operationalDateOf(localIso),k),shift:s}))).flat()
    .map(p=>({...p,w:shiftWindow(p.date,p.shift)})).find(p=>m>=p.w.end&&m<p.w.end+graceOf(p.shift,grace));
  const now=shiftAt(localIso);
  const pick=prev||now;
  if(Array.isArray(planned))notes.push(planned.length?'No coincide con un turno planificado de la persona.':'La persona no tiene turnos planificados cerca de esta hora.');
  return {date:pick.date,shift:pick.shift,how:'reloj',notes};
}

// ¿La jornada y turno guardados empiezan después de la hora del depósito? (asignación imposible, hay que corregirla)
function beforeShiftStart(localIso,date,shift){
  return SHIFTS.includes(shift)&&!!date&&minutesOf(localIso)<shiftWindow(date,shift).start;
}

// Turnos planificados de una persona a partir de los registros de Planificación ({employeeId,date,code}).
const PLAN_SHIFT={A:'A',B:'B',C:'C'};
function plannedShifts(plans,employeeId){
  return (plans||[]).filter(p=>p&&p.employeeId===employeeId&&PLAN_SHIFT[p.code]).map(p=>({date:p.date,shift:PLAN_SHIFT[p.code]}));
}

/* ------------------------------------------------------------------ conciliación individual */
const sum=(arr,f)=>arr.reduce((s,x)=>s+(Number(f(x))||0),0);
const inRange=(date,from,to)=>date>=from&&date<=to;

/* data:
   itam:        [{date, employeeId|null, worker, method, sales, cash}]      (líneas importadas; date = jornada operativa)
   itamDays:    ['YYYY-MM-DD']                                               (jornadas con reporte iTam importado)
   brinks:      [{txId, amount, date, shift, employeeId|null, kind:'trabajadora'|'custodia'|'sin_atribuir'}]
   envelopes:   [{id, employeeId, date, shift, declared, counted|null, status:'recibido'|'verificado'|'observado'|'anulado'}]
   adjustments: [{id, employeeId, date, amount, status:'pendiente'|'aprobado'|'rechazado'}]  (amount > 0 rebaja la diferencia)
   period:      {from, to, closed:boolean}  (closed = período operativo confirmado)
   Devuelve {rows, totals, pending}. */
function reconcile(data){
  const {from,to}=data.period;
  const itam=(data.itam||[]).filter(l=>inRange(l.date,from,to));
  const brinks=(data.brinks||[]).filter(t=>inRange(t.date,from,to));
  const envelopes=(data.envelopes||[]).filter(e=>inRange(e.date,from,to)&&e.status!=='anulado');
  const adjustments=(data.adjustments||[]).filter(a=>inRange(a.date,from,to));
  const itamDays=new Set((data.itamDays||[]).filter(d=>inRange(d,from,to)));
  const days=[];for(let n=dayNum(from);n<=dayNum(to);n++)days.push(isoOf(n));
  const missingDays=days.filter(d=>!itamDays.has(d));

  const unattributed=brinks.filter(t=>t.kind==='sin_atribuir'||(t.kind==='trabajadora'&&!t.employeeId));
  const unidentified=itam.filter(l=>!l.employeeId&&l.cash);
  const pendingGlobal=[];
  if(!data.period.closed)pendingGlobal.push('Período operativo sin confirmar');
  if(missingDays.length)pendingGlobal.push(`${missingDays.length} jornada(s) sin reporte iTam`);
  if(unattributed.length)pendingGlobal.push(`${unattributed.length} depósito(s) Brink's sin atribuir por ${money(sum(unattributed,t=>t.amount))}`);
  if(unidentified.length)pendingGlobal.push(`${new Set(unidentified.map(l=>l.worker)).size} trabajadora(s) de iTam sin identificar`);

  const ids=new Set();
  itam.forEach(l=>l.employeeId&&ids.add(l.employeeId));
  brinks.forEach(t=>t.kind==='trabajadora'&&t.employeeId&&ids.add(t.employeeId));
  envelopes.forEach(e=>e.employeeId&&ids.add(e.employeeId));
  adjustments.forEach(a=>a.employeeId&&ids.add(a.employeeId));

  const rows=[...ids].map(id=>{
    const exp=sum(itam.filter(l=>l.employeeId===id),l=>l.cash);
    const dep=sum(brinks.filter(t=>t.kind==='trabajadora'&&t.employeeId===id),t=>t.amount);
    const env=envelopes.filter(e=>e.employeeId===id);
    const envOk=sum(env.filter(e=>e.status==='verificado'),e=>e.counted);
    const envWait=env.filter(e=>e.status!=='verificado');
    const adj=adjustments.filter(a=>a.employeeId===id);
    const adjOk=sum(adj.filter(a=>a.status==='aprobado'),a=>a.amount);
    const diff=exp-dep-envOk-adjOk;
    const reasons=[...pendingGlobal];
    if(envWait.length)reasons.unshift(`${envWait.length} sobre(s) sin verificar (declarado ${money(sum(envWait,e=>e.declared))})`);
    if(adj.some(a=>a.status==='pendiente'))reasons.unshift('Ajuste pendiente de aprobación');
    if(!exp&&(dep||envOk))reasons.unshift('Rindió efectivo sin venta en iTam en el período');
    let status;
    if(diff===0&&!reasons.length)status='cuadrada';
    else if(reasons.length)status='pendiente';
    else status=diff>0?'faltante':'sobrante';
    return {employeeId:id,expected:exp,brinks:dep,envelopes:envOk,envelopesPending:sum(envWait,e=>e.declared),adjustments:adjOk,
      difference:diff,status,reasons};
  }).sort((a,b)=>Math.abs(b.difference)-Math.abs(a.difference));

  const expected=sum(itam,l=>l.cash);
  const identified=sum(brinks.filter(t=>t.kind==='trabajadora'&&t.employeeId),t=>t.amount);
  const totals={
    expected,brinksTotal:sum(brinks,t=>t.amount),identified,unattributed:sum(unattributed,t=>t.amount),
    custodyTransfers:sum(brinks.filter(t=>t.kind==='custodia'),t=>t.amount),
    envelopesVerified:sum(envelopes.filter(e=>e.status==='verificado'),e=>e.counted),
    envelopesPending:sum(envelopes.filter(e=>e.status!=='verificado'),e=>e.declared),
    adjustments:sum(adjustments.filter(a=>a.status==='aprobado'),a=>a.amount),
    preliminary:expected-identified,
    difference:sum(rows,r=>r.difference),
    // % conciliado: parte del efectivo esperado de personas con su cuenta cuadrada (0 si el período sigue pendiente)
    reconciledPct:expected>0?Math.round(sum(rows.filter(r=>r.status==='cuadrada'),r=>r.expected)/expected*1000)/10:0,
    salesByMethod:itam.reduce((o,l)=>{o[l.method]=(o[l.method]||0)+(Number(l.sales)||0);return o},{})
  };
  return {rows,totals,pending:pendingGlobal,missingDays,
    status:!itam.length&&!brinks.length&&!envelopes.length?'sin_informacion':rows.length&&rows.every(r=>r.status==='cuadrada')&&!pendingGlobal.length?'cuadrada':'pendiente'};
}

/* ------------------------------------------------------------------ custodia */
/* moves:     [{id, date, type:'inicial'|'salida', amount, reason}]
   envelopes: sobres (los recibidos o verificados entran a custodia por lo contado; si aún no se cuentan, por lo declarado)
   transfers: transacciones Brink's con kind 'custodia' [{txId, date, amount}]
   links:     [{txId, envelopeId, amount}]  (qué parte de cada sobre fue en qué transferencia)
   Devuelve {balance, series:[{date, balance}], byEnvelope:{id:{inCustody, transferred}}, errors}. */
function custody({moves=[],envelopes=[],transfers=[],links=[]}){
  const errors=[];
  const envAmount=e=>e.status==='verificado'||e.counted!=null?Number(e.counted)||0:Number(e.declared)||0;
  const live=envelopes.filter(e=>e.status!=='anulado');
  const events=[];
  moves.forEach(m=>{
    if(m.type==='inicial')events.push({date:m.date,delta:+m.amount,kind:'inicial',ref:m.id});
    else if(m.type==='salida')events.push({date:m.date,delta:-m.amount,kind:'salida',ref:m.id});
  });
  live.forEach(e=>events.push({date:e.receivedDate||e.date,delta:envAmount(e),kind:'sobre',ref:e.id}));
  transfers.forEach(t=>events.push({date:t.date,delta:-t.amount,kind:'transferencia',ref:t.txId}));
  if(moves.filter(m=>m.type==='inicial').length>1)errors.push('Hay más de un saldo inicial.');

  const byEnvelope={};
  live.forEach(e=>{byEnvelope[e.id]={amount:envAmount(e),transferred:0,inCustody:envAmount(e)}});
  const byTx={};
  links.forEach(l=>{
    const e=byEnvelope[l.envelopeId],t=transfers.find(x=>x.txId===l.txId);
    if(!e){errors.push(`Un enlace apunta a un sobre que no existe o está anulado (${l.envelopeId}).`);return}
    if(!t){errors.push(`Un enlace apunta a una transacción que no es transferencia de custodia (${l.txId}).`);return}
    if(!(l.amount>0)){errors.push('Un enlace tiene monto 0 o negativo.');return}
    e.transferred+=l.amount;e.inCustody=e.amount-e.transferred;
    byTx[l.txId]=(byTx[l.txId]||0)+l.amount;
  });
  Object.entries(byEnvelope).forEach(([id,e])=>{if(e.transferred>e.amount)errors.push(`Del sobre ${id} se transfirió más de lo que tenía.`)});
  Object.entries(byTx).forEach(([tx,amt])=>{const t=transfers.find(x=>x.txId===tx);if(t&&amt>t.amount)errors.push(`La transferencia ${tx} tiene más sobres enlazados que su monto.`)});

  events.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:(a.kind==='inicial'?-1:b.kind==='inicial'?1:0));
  let bal=0;const series=[];
  events.forEach(ev=>{bal+=ev.delta;const last=series[series.length-1];if(last&&last.date===ev.date)last.balance=bal;else series.push({date:ev.date,balance:bal})});
  if(bal<0)errors.push('El saldo en custodia queda negativo: falta registrar un sobre o el saldo inicial.');
  return {balance:bal,series,byEnvelope,errors,
    totals:{initial:sum(moves.filter(m=>m.type==='inicial'),m=>m.amount),envelopes:sum(live,envAmount),
      transfers:sum(transfers,t=>t.amount),outflows:sum(moves.filter(m=>m.type==='salida'),m=>m.amount)}};
}

/* Sugiere qué sobre fue en cada transferencia de custodia: el sobre con lo que queda en custodia IGUAL a lo que falta
   enlazar de la transferencia, recibido a más tardar el día del depósito. Si hay varios iguales, el más antiguo
   (por fecha de recepción, jornada y folio) y se avisa cuántos más había. Cada sobre se usa una vez. Es solo una
   sugerencia: el administrador confirma. Sin coincidencia exacta, envelopeId queda null.
   transfers: [{txId, date, amount, remaining}]  envelopes: [{id, folio, date, receivedDate, remaining}] */
function suggestLinks(transfers,envelopes){
  const left=new Map((envelopes||[]).map(e=>[e.id,Number(e.remaining)||0]));
  const recv=e=>e.receivedDate||e.date;
  const order=(a,b)=>recv(a)<recv(b)?-1:recv(a)>recv(b)?1:a.date<b.date?-1:a.date>b.date?1:String(a.folio||a.id).localeCompare(String(b.folio||b.id),'es',{numeric:true});
  const out={};
  (transfers||[]).forEach(t=>{
    const need=t.remaining!=null?Number(t.remaining):Number(t.amount);
    const cands=need>0?(envelopes||[]).filter(e=>left.get(e.id)===need&&recv(e)<=t.date).sort(order):[];
    if(cands.length){out[t.txId]={envelopeId:cands[0].id,amount:need,alternatives:cands.length-1};left.set(cands[0].id,0)}
    else out[t.txId]={envelopeId:null,amount:0,alternatives:0};
  });
  return out;
}

/* Sobres que pueden haber ido en un depósito del banco ya registrado: busca los que suman justo el monto (de
   jornadas hasta la fecha del depósito, primero los más cercanos a ella). Solo sugiere: se confirma a mano.
   Devuelve {ids, total} o null si ninguna combinación calza. */
function suggestBankEnvelopes(envelopes,amount,date,{limit=40,maxSteps=200000}={}){
  const need=Math.round(Number(amount)||0);if(!(need>0))return null;
  const recv=e=>e.receivedDate||e.date;
  const c=(envelopes||[]).filter(e=>Number(e.remaining)>0&&e.date<=date).sort((a,b)=>a.date>b.date?-1:a.date<b.date?1:recv(a)>recv(b)?-1:recv(a)<recv(b)?1:
    String(a.folio||a.id).localeCompare(String(b.folio||b.id),'es',{numeric:true})).slice(0,limit);
  const v=c.map(e=>Math.round(Number(e.remaining))),suf=v.map((_,i)=>v.slice(i).reduce((s,x)=>s+x,0));
  let steps=0,found=null;const pick=[];
  (function dfs(i,sum){
    if(found||++steps>maxSteps)return;
    if(sum===need){found=pick.slice();return}
    if(i>=v.length||sum+suf[i]<need)return;
    if(sum+v[i]<=need){pick.push(i);dfs(i+1,sum+v[i]);pick.pop()}
    dfs(i+1,sum);
  })(0,0);
  return found?{ids:found.map(i=>c[i].id),total:need}:null;
}

/* ------------------------------------------------------------------ jornadas */
const DAY_STATES=['sin_informacion','pendiente','en_revision','cuadrada','cerrada'];
const DAY_LABEL={sin_informacion:'Sin información',pendiente:'Pendiente de conciliación',en_revision:'En revisión',cuadrada:'Cuadrada',cerrada:'Cerrada por gerencia'};
// Estado mostrado de una jornada: lo guardado manda solo para «En revisión» y «Cerrada»; lo demás se calcula.
function dayState(stored,computed){
  if(stored==='cerrada')return 'cerrada';
  if(stored==='en_revision')return 'en_revision';
  return computed==='cuadrada'?'cuadrada':computed==='sin_informacion'?'sin_informacion':'pendiente';
}

const money=n=>(n<0?'-$':'$')+Math.abs(Math.round(Number(n)||0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g,'.');

const api={SHIFTS,SHIFT_NAME,DEFAULT_GRACE_MIN,GRACE_BY_SHIFT,dayNum,isoOf,addDays,minutesOf,localIsoOf,shiftWindow,operationalDateOf,shiftAt,beforeShiftStart,
  assignShift,plannedShifts,reconcile,custody,suggestLinks,suggestBankEnvelopes,DAY_STATES,DAY_LABEL,dayState,money};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.CashCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
