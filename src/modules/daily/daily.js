(function(){
'use strict';

/* Mi día (administración): las tres cosas del día en un solo lugar.
   1. «Subir lo del día»: se sueltan juntos el PDF del controlador, las guías, el Excel del POS y los archivos de iTam,
      Brink's, Aramco o Klap. Cada archivo se reconoce por su contenido y se muestra a dónde va. Informes y guías se
      guardan directo (como en Estanques); el Excel del POS y los de efectivo abren, uno tras otro, la misma vista
      previa de siempre de su módulo para confirmarlos. Lo que no se reconoce no se guarda.
   2. «¿Qué me falta hoy?»: lo que se sube cada día, marcado solo al subirlo (también como tarjeta en la Bandeja ADMIN).
   3. «Resumen del día»: litros, ventas, café, efectivo contra iTam, autonomía, agua, asistencia y lo más vendido,
      y la vista previa del aviso al celular (lo manda la Edge Function notify, evento «day», si está programado).
   Los cálculos están en daily-calc.js. Lee de Supabase con la sesión del administrador; si algo no se puede leer,
   esa parte dice «sin revisar» y lo demás sigue igual. No guarda nada propio salvo state.settings.dayPush. */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const D=()=>window.DailyCalc;
const FR=()=>window.FuelReportCalc;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const isAdmin=()=>window.ShiftControlPermissions?.getRole?.()==='ADMIN';
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const notify=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const num=(v,d=0)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('es-CL',{minimumFractionDigits:d,maximumFractionDigits:d});
const money=v=>v===null||v===undefined?'—':`${v<0?'−':''}$${num(Math.abs(v))}`;
const pad=n=>String(n).padStart(2,'0');
const localNow=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`};
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const longDate=iso=>`${D().weekday(iso)} ${Number(iso.slice(8,10))} de ${MONTHS[Number(iso.slice(5,7))-1]}`;
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  up:'<path d="M12 20V9M7 14l5-5 5 5"/><path d="M5 4h14"/>',
  pump:'<path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M4 21h12M8 8h4"/><path d="M15 9h2l2 2v6a1.5 1.5 0 0 1-3 0v-3h-1"/>',
  bag:'<path d="M6 8h12l-1 13H7z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  truck:'<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  cash:'<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  ok:'<path d="m5 12 5 5 9-10"/>',
  wait:'<circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/><path d="M12 8v4"/><path d="M12 15.5h.01"/>',
  bell:'<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',
  doc:'<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>'
};

const S={date:null,remote:null,loading:false,seq:0,up:null,names:null};
const readings=()=>{const s=state();return Array.isArray(s?.tankReadings)?s.tankReadings:[]};
const settings=()=>state()?.settings||{};
const pushPrefs=()=>{const p=settings().dayPush||{};return {remind:p.remind!==false,remindHour:Number.isInteger(p.remindHour)?p.remindHour:11,summary:p.summary!==false,summaryHour:Number.isInteger(p.summaryHour)?p.summaryHour:21,five:p.five!==false}};
const jornada=()=>S.date||D().jornadaOf(localNow());

/* ------------------------------------------------------------ datos de Supabase */
async function loadRemote(date){
  const db=client(),company=companyId();
  if(!db||!company||!isAdmin())return null;
  const prev=D().addDays(date,-7);
  const safe=p=>Promise.resolve(p).then(r=>r&&!r.error?(r.data||[]):null,()=>null);
  const [sales,coffee,imps,brinks]=await Promise.all([
    safe(db.from('sales_history').select('sold_on, pos_code, qty, amount').eq('company_id',company).in('sold_on',[date,prev]).range(0,4999)),
    safe(db.from('coffee_sales').select('sold_on, qty').eq('company_id',company).in('sold_on',[date,prev]).range(0,4999)),
    safe(db.from('cash_imports').select('id, operational_date, closure').eq('company_id',company).eq('kind','itam').is('voided_at',null).gte('operational_date',D().addDays(date,-3)).lte('operational_date',date).limit(200)),
    safe(db.from('cash_brinks_tx').select('operational_date').eq('company_id',company).is('voided_at',null).order('operational_date',{ascending:false}).limit(1))
  ]);
  const out={posDays:null,pos:null,coffee:null,itamDays:null,itamCash:null,brinksLast:undefined,top:[]};
  if(sales){
    const day=sales.filter(r=>r.sold_on===date),before=sales.filter(r=>r.sold_on===prev);
    out.posDays={[date]:new Set(day.filter(r=>Number(r.qty)>0).map(r=>String(r.pos_code))).size};
    out.pos={amount:day.reduce((s,r)=>s+(Number(r.amount)||0),0),prev:before.reduce((s,r)=>s+(Number(r.amount)||0),0)};
    const by=new Map();day.forEach(r=>by.set(String(r.pos_code),(by.get(String(r.pos_code))||0)+(Number(r.qty)||0)));
    out.top=[...by.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([code,qty])=>({code,qty}));
  }
  if(coffee)out.coffee={qty:coffee.filter(r=>r.sold_on===date).reduce((s,r)=>s+(Number(r.qty)||0),0),prev:coffee.filter(r=>r.sold_on===prev).reduce((s,r)=>s+(Number(r.qty)||0),0)};
  if(imps){
    out.itamDays={};
    imps.forEach(i=>{(out.itamDays[i.operational_date]=out.itamDays[i.operational_date]||[]).push(i.closure||'')});
    const ids=imps.filter(i=>i.operational_date===date).map(i=>i.id);
    if(ids.length){
      const lines=await safe(db.from('cash_itam_lines').select('import_id, cash, employee_id').eq('company_id',company).in('import_id',ids).range(0,4999));
      if(lines){
        // Solo la isla (lo sin identificar cuenta como isla), como en Control de efectivo.
        const emps=(state()?.employees||[]);
        const tienda=id=>/tienda/i.test(String(emps.find(e=>e&&e.id===id)?.area||''));
        out.itamCash=lines.filter(l=>ids.includes(l.import_id)&&!tienda(l.employee_id)).reduce((s,l)=>s+(Number(l.cash)||0),0);
      }
    }
  }
  if(brinks)out.brinksLast=brinks[0]?.operational_date||null;
  if(out.top.length)out.top=await nameTop(out.top);
  return out;
}
// Nombres de los más vendidos: de Inventarios (una vez por sesión); si no se pueden leer, queda el código.
async function nameTop(top){
  const A=window.InventoryApi;
  if(!S.names&&A?.overview){
    try{
      const ov=await A.overview(companyId());
      const lists=await Promise.all((ov?.inventories||[]).filter(i=>i.active).map(i=>A.products(i.id).catch(()=>[])));
      S.names=new Map(lists.flat().filter(Boolean).map(p=>[String(p.code),p.name]));
    }catch(_e){S.names=new Map()}
  }
  return top.map(t=>({...t,name:S.names?.get(t.code)||`Código ${t.code}`}));
}
async function refresh(){
  const date=jornada(),seq=++S.seq;
  S.loading=true;renderAll();
  let remote=null;
  try{remote=await loadRemote(date)}catch(_e){remote=null}
  if(seq!==S.seq)return;
  S.remote=remote;S.loading=false;S.loadedFor=date;
  renderAll();
}

/* ------------------------------------------------------------ cálculo */
function check(){
  const r=S.remote||{};
  return D().checklist({date:jornada(),enabled:D().enabledItems(settings()),readings:readings(),
    posDays:S.remote?r.posDays:null,itamDays:S.remote?r.itamDays:null,brinksLast:S.remote?r.brinksLast:undefined,codivaUntil:settings().codivaCopiedUntil||null});
}
function summary(){
  const date=jornada(),r=S.remote||{};
  const fuel=D().fuelDay(readings(),date),prevFuel=D().fuelDay(readings(),D().addDays(date,-7));
  const list=readings();
  let low=null,water=[],tanks=[];
  try{
    // Autonomía y agua del último informe hasta esta jornada.
    const upTo=list.filter(x=>x&&(x.kind!=='informe'||String(x.date)<=date));
    const au=FR().autonomy(upTo,{orderDays:Number(settings().fuelOrderDays)>0?Number(settings().fuelOrderDays):2.5});
    tanks=au.tanks.filter(t=>t.days!==null&&t.product!=='KERO');
    low=tanks.slice().sort((a,b)=>a.days-b.days)[0]||null;
    const limit=Number(settings().fuelWaterLimit)>0?Number(settings().fuelWaterLimit):40;
    const w=FR().water(upTo,{limit});
    water=w.tanks;
  }catch(_e){}
  const rows=typeof window.todayPlannedRows==='function'?(()=>{try{return window.todayPlannedRows(date)||[]}catch(_e){return []}})():[];
  const execs=(state()?.executions||[]).filter(e=>e&&e.date===date);
  const present=rows.filter(row=>execs.some(e=>e.employeeId===row.employee?.id&&['Presente','Atrasado'].includes(e.status))).length;
  const claims=(state()?.fuelClaims||[]).filter(c=>c&&!c.sentAt);
  return {date,fuel,prevFuel,pos:S.remote?r.pos:null,coffee:S.remote?r.coffee:null,cash:{controller:fuel?fuel.cash:null,itam:S.remote?r.itamCash:null},
    low,tanks,water,attendance:{planned:rows.length,present},top:r.top||[],claims};
}
function pushPreview(sum,ck){
  if(pushPrefs().five)return D().fiveText(fiveList(sum),sum.date,ck.missing.map(i=>i.label));
  const name=t=>FR()?.productName?.(t.product)||t.label;
  return D().pushText({date:sum.date,fuel:sum.fuel?{liters:sum.fuel.liters,prev:sum.prevFuel?.liters}:null,pos:sum.pos,coffee:sum.coffee,cash:sum.cash,
    low:sum.low?{label:name(sum.low),days:sum.low.days}:null,
    water:(sum.water||[]).filter(w=>w.status==='bad').map(w=>`agua en ${name(w).toLowerCase()} ${num(w.liters,1)} L`),
    missing:ck.missing.map(i=>i.label)});
}

/* ------------------------------------------------------------ los 5 números */
const fiveList=sum=>D().five(state()||{},{date:sum.date,today:localNow().slice(0,10),pos:sum.pos||null});
function fiveHtml(sum){
  const list=fiveList(sum),wd=D().weekday(D().addDays(sum.date,-7)).slice(0,3);
  const vs=x=>x.change===null||x.change===undefined?'':`${chg(x.value,x.prev)} vs ${wd}. pasado`;
  const tile=x=>{
    let value='—',note='',tone='';
    if(x.key==='liters'){value=x.value===null?'—':`${num(x.value)} L`;note=x.value===null?'falta el informe':vs(x)||`sin informe del ${wd}. pasado`}
    if(x.key==='store'){value=x.value===null?'—':money(x.value);note=x.value===null?(S.loading?'revisando…':'sin revisar'):vs(x)||(x.value?`sin ventas del ${wd}. pasado`:'sin ventas cargadas')}
    if(x.key==='shortages'){value=x.value?money(x.value):'$0';tone=x.value?'warn':'ok';note=x.value?`${x.count===1?'1 faltante':`${x.count} faltantes`}${x.prev?` · ${wd}. pasado ${money(x.prev)}`:''}`:(x.prev?`${wd}. pasado ${money(x.prev)}`:'sin faltantes')}
    if(x.key==='attendance'){value=x.planned?`${x.value} de ${x.planned}`:'—';tone=x.planned?(x.value>=x.planned?'ok':'warn'):'';note=x.planned?(x.value>=x.planned?'vinieron todas':`${x.planned-x.value===1?'falta confirmar 1':`faltan confirmar ${x.planned-x.value}`}`):'sin turnos planificados'}
    if(x.key==='urgent'){value=String(x.value);tone=x.value?'warn':'ok';note=x.value?(x.late?`${x.late===1?'1 atrasado':`${x.late} atrasados`}`:'para hoy'):'nada urgente'}
    const go={liters:'tanks',store:'sales',shortages:'finance',attendance:'today',urgent:'pendientes'}[x.key];
    return `<button type="button" class="dy-five-t ${tone}" data-dy-go="${go}"><small>${esc(x.label)}</small><b>${value}</b><span>${note}</span></button>`;
  };
  return `<div class="sx-card dy-five"><div class="sx-ph"><div><h3>Los 5 números del ${esc(longDate(sum.date))}</h3><p class="sx-sub">Comparados con el mismo día de la semana pasada. Toca uno para ver el detalle.</p></div></div>
    <div class="dy-five-g">${list.map(tile).join('')}</div></div>`;
}

/* ------------------------------------------------------------ piezas */
const RING=2*Math.PI*52;
function ring(done,total){
  const f=total?done/total:0;
  return `<div class="dy-ring" role="img" aria-label="${done} de ${total} listos"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg${f>=1?' full':''}" cx="60" cy="60" r="52" stroke-dasharray="${RING.toFixed(1)}" stroke-dashoffset="${(RING*(1-f)).toFixed(1)}"/></svg><b>${done} de ${total}</b></div>`;
}
const stIcon=st=>st==='ok'?`<span class="sx-ico ok">${svg(ICON.ok)}</span>`:st==='na'?`<span class="sx-ico">${svg(ICON.wait)}</span>`:`<span class="sx-ico warn">${svg(ICON.alert)}</span>`;
function itemRow(i){
  const act=i.status==='todo'?(i.key==='codiva'?`<button type="button" class="btn" data-dy-go="codiva">Abrir Codiva</button>`:i.key==='varillaje'?`<button type="button" class="btn" data-dy-go="tanks">Abrir</button>`:`<button type="button" class="btn" data-dy-upload>Subir</button>`):i.status==='ok'?'<span class="sx-chip ok">Listo</span>':'<span class="sx-chip">Sin revisar</span>';
  return `<div class="dy-it ${i.status}">${stIcon(i.status)}<div><b>${esc(i.label)}</b><small>${esc(i.detail)}</small></div>${act}</div>`;
}
function checkCard(ck,{compact=false}={}){
  const left=ck.missing.length;
  const p=pushPrefs();
  const head=`<div class="dy-ringc">${ring(ck.done,ck.total)}<div><h3>Jornada del ${esc(longDate(ck.date))}</h3>
    <p>${S.loading&&!S.remote?'Revisando…':left?`${left===1?'Falta 1 cosa':`Faltan ${left} cosas`}.`:ck.done===ck.total?'Todo al día.':'Lo que falta revisar no se pudo leer.'}</p>
    ${compact?'':`<p class="dy-mini">${svg(ICON.bell)}${p.remind?`Si falta algo a las ${pad(p.remindHour)}:00, avisa al celular.`:'Aviso al celular apagado.'}</p>`}
    <div class="dy-acts"><button type="button" class="btn primary" data-dy-upload>${svg(ICON.up)}Subir lo del día</button>${compact?'<button type="button" class="btn" data-dy-go="dia">Ver mi día</button>':''}</div></div></div>`;
  const items=compact?ck.items.filter(i=>i.status!=='ok'):ck.items;
  const list=items.length?`<div class="dy-list">${items.map(itemRow).join('')}</div>`:'';
  return `<div class="sx-card dy-check${compact?' compact':''}">${compact?`<div class="sx-ph"><div><h3>¿Qué me falta hoy?</h3><p class="sx-sub">Se marca solo al subir cada cosa.</p></div></div>`:''}<div class="dy-cg">${head}${list}</div></div>`;
}
const chg=(now,before)=>{const c=D().change(now,before);return c===null?'':`<em class="dy-chg ${c>=0?'up':'down'}">${c>0?'+':c<0?'−':''}${num(Math.abs(c))} %</em>`};
function summaryHtml(sum,ck){
  const wd=D().weekday(D().addDays(sum.date,-7)).slice(0,3);
  const kp=[
    ['Combustible',sum.fuel?`${num(sum.fuel.liters)} L`:'—',sum.fuel?(sum.prevFuel?.liters?`${chg(sum.fuel.liters,sum.prevFuel.liters)} vs ${wd}. anterior`:`sin informe del ${wd}. anterior`):'falta el informe'],
    ['Ventas del POS',sum.pos?money(sum.pos.amount):'—',sum.pos?(sum.pos.amount?(sum.pos.prev?`${chg(sum.pos.amount,sum.pos.prev)} neto, vs ${wd}. anterior`:`sin ventas del ${wd}. anterior`):'sin ventas cargadas'):'sin revisar'],
    ['Café',sum.coffee?`${num(sum.coffee.qty)} vasos`:'—',sum.coffee?(sum.coffee.qty?(sum.coffee.prev?`${chg(sum.coffee.qty,sum.coffee.prev)} vs ${wd}. anterior`:`sin café del ${wd}. anterior`):'sin ventas de café'):'sin revisar'],
    ['Efectivo (controlador)',sum.cash.controller!==null?money(sum.cash.controller):'—',sum.cash.controller===null?'falta el informe':sum.cash.itam===null?'falta iTam para comparar':(()=>{const d=Math.round(sum.cash.controller-sum.cash.itam);return Math.abs(d)<=1000?'<span class="sx-chip ok">cuadra con iTam</span>':`<span class="sx-chip warn">${d>0?'+':'−'}${money(Math.abs(d))} vs iTam</span>`})()]
  ].map(([l,v,n])=>`<div class="sx-kpi"><small>${esc(l)}</small><b>${v}</b><span>${n}</span></div>`).join('');
  const lines=[];
  const name=t=>FR()?.productName?.(t.product)||t.label;
  if(sum.low){
    const orderDays=Number(settings().fuelOrderDays)>0?Number(settings().fuelOrderDays):2.5;
    const bad=sum.low.days<orderDays;
    lines.push([bad?'bad':'ok',`${name(sum.low)} alcanza para ${num(sum.low.days,1)} días`,`${num(sum.low.stock)} L en el estanque ${sum.low.n}${sum.low.perDay?` · se venden ~${num(sum.low.perDay)} L al día`:''}${bad?' · pide el camión':''}`,
      `<i class="dy-bar ${bad?'bad':''}"><b style="width:${Math.max(4,Math.min(100,sum.low.days/7*100)).toFixed(0)}%"></b></i>`]);
  }
  if(sum.water.length){
    const badW=sum.water.filter(w=>w.status==='bad'||w.status==='warn');
    lines.push([badW.length?'warn':'ok',badW.length?`Agua: revisar ${badW.map(name).join(' y ').toLowerCase()}`:'Agua en los estanques, bien',sum.water.filter(w=>w.mm).map(w=>`${name(w)} ${num(w.mm,1)} mm`).join(' · ')||'todos en 0']);
  }
  if(sum.cash.controller!==null&&sum.cash.itam!==null){
    const d=Math.round(sum.cash.controller-sum.cash.itam);
    if(Math.abs(d)>1000)lines.push(['warn',`Efectivo: el ${d>0?'controlador':'iTam'} marca ${money(Math.abs(d))} más`,'Revísalo en Finanzas › Control de efectivo › Controlador.']);
  }
  if(sum.attendance.planned)lines.push([sum.attendance.present>=sum.attendance.planned?'ok':'warn',sum.attendance.present>=sum.attendance.planned?'Asistencia completa':'Asistencia incompleta',`${sum.attendance.present} de ${sum.attendance.planned} turnos con asistencia confirmada`]);
  if(sum.top.length)lines.push(['ok','Lo más vendido de la tienda',sum.top.map(t=>`${t.name} (${num(t.qty)})`).join(' · ')]);
  if(sum.claims.length)lines.push(['warn',`${sum.claims.length===1?'Un reclamo':`${sum.claims.length} reclamos`} al distribuidor sin enviar`,sum.claims.map(c=>`${c.folio} · guía ${c.guide}`).join(' · ')]);
  const body=lines.length?lines.map(([tone,t,s,extra])=>`<div class="dy-it ${tone==='ok'?'ok':'todo'}">${stIcon(tone==='ok'?'ok':'todo')}<div><b>${esc(t)}</b><small>${esc(s)}</small>${extra||''}</div></div>`).join(''):'<div class="sx-empty" style="padding:18px 8px">Sube lo del día para ver el resumen.</div>';
  const pv=pushPreview(sum,ck),p=pushPrefs();
  const hours=sel=>Array.from({length:24},(_,h)=>`<option value="${h}"${h===sel?' selected':''}>${pad(h)}:00</option>`).join('');
  const push=`<div class="sx-card dy-push"><div class="sx-ph"><div><h3>Aviso al celular</h3><p class="sx-sub">Solo le llega a administración. Lo manda el servidor a la hora elegida (ver docs/mi-dia.md).</p></div></div>
    <div class="dy-phone"><small>SHIFTCONTROL PRO · aviso</small><b>${esc(pv.title)}</b><span>${esc(pv.body)}</span></div>
    <label class="dy-sw"><input type="checkbox" data-dy-pref="summary"${p.summary?' checked':''}><span>Resumen del día a las</span><select data-dy-pref="summaryHour" aria-label="Hora del resumen">${hours(p.summaryHour)}</select></label>
    <label class="dy-sw"><span>Qué dice el resumen</span><select data-dy-pref="five" aria-label="Qué dice el resumen"><option value="1"${p.five?' selected':''}>Los 5 números</option><option value="0"${p.five?'':' selected'}>Detallado</option></select></label>
    <label class="dy-sw"><input type="checkbox" data-dy-pref="remind"${p.remind?' checked':''}><span>Si falta algo, avisar a las</span><select data-dy-pref="remindHour" aria-label="Hora del aviso de lo que falta">${hours(p.remindHour)}</select></label></div>`;
  return `<div class="sx-kpis dy-kpis">${kp}</div><div class="dy-sg"><div class="sx-card"><div class="sx-ph"><div><h3>Resumen del ${esc(longDate(sum.date))}</h3><p class="sx-sub">Se arma con lo que se subió de esa jornada.</p></div></div><div class="dy-list">${body}</div></div>${push}</div>`;
}

/* ------------------------------------------------------------ pantallas */
function render(){
  const root=$('diaRoot');
  if(!root||!$('dia')?.classList.contains('active'))return;
  if(!isAdmin()||!D()){root.innerHTML='<div class="sx"><div class="sx-card"><div class="sx-empty">Solo administración.</div></div></div>';return}
  if(S.loadedFor!==jornada()&&!S.loading){refresh();return}
  const ck=check(),sum=summary();
  const today=D().jornadaOf(localNow());
  root.innerHTML=`<div class="sx dy"><div class="sx-head"><div><h1>Mi día</h1><p>Lo que falta subir de la jornada, un solo lugar para subirlo todo y el resumen de lo importante.</p></div>
      <div class="sx-acts"><div class="dy-nav"><button type="button" class="btn" data-dy-day="-1" aria-label="Jornada anterior">${svg(ICON.left)}</button><span>${esc(D().dm(jornada()))}</span><button type="button" class="btn" data-dy-day="1" aria-label="Jornada siguiente" ${jornada()>=today?'disabled':''}>${svg(ICON.right)}</button></div></div></div>
    ${fiveHtml(sum)}${checkCard(ck)}${summaryHtml(sum,ck)}</div>`;
}
function renderInbox(){
  const box=$('dayInboxCard');
  if(!box)return;
  if(!isAdmin()||!D()||!$('admin-inbox')?.classList.contains('active')){if(!isAdmin())box.innerHTML='';return}
  if(S.loadedFor!==jornada()&&!S.loading){refresh();return}
  box.innerHTML=`<div class="sx dy-inbox">${checkCard(check(),{compact:true})}</div>`;
}
function renderAll(){try{render()}catch(e){console.error('Mi día',e)}try{renderInbox()}catch(e){console.error('Mi día (bandeja)',e)}}

/* ------------------------------------------------------------ subir lo del día */
const SHEETJS_URL='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
const SHEETJS_SRI='sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw';
let libPromise=null;
function loadLib(){
  if(window.XLSX)return Promise.resolve(window.XLSX);
  if(!libPromise)libPromise=new Promise((res,rej)=>{const s=document.createElement('script');s.src=SHEETJS_URL;s.integrity=SHEETJS_SRI;s.crossOrigin='anonymous';s.onload=()=>res(window.XLSX);
    s.onerror=()=>{libPromise=null;rej(new Error('No se pudo cargar el lector de Excel. Revisa tu conexión.'))};document.head.appendChild(s)});
  return libPromise;
}
const norm=t=>String(t??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
async function sheetRows(file){
  const buf=await file.arrayBuffer(),I=window.CashImport;
  if(/\.(csv|txt)$/i.test(file.name)&&I?.parseCsv){let text=new TextDecoder('utf-8').decode(buf);if(text.includes('\uFFFD'))text=new TextDecoder('windows-1252').decode(buf);return I.parseCsv(text)}
  if(/\.xlsx$/i.test(file.name)&&I?.readXlsxRows){try{return await I.readXlsxRows(buf)}catch(_e){}}
  const X=await loadLib();
  const wb=X.read(new Uint8Array(buf),{type:'array'});
  return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:null});
}
const DEST={
  informe:['Estanques','Codiva (numerales y TK)','Comisiones','Efectivo › Controlador'],
  guia:['Estanques › Descargas','Codiva (DESPACHOS)'],
  pos:['Ventas','Inventarios (descuenta stock)','Máquinas de café'],
  itam:['Control de efectivo'],brinks:['Control de efectivo'],aramco:['Control de efectivo › Aramco'],klap:['Control de efectivo › Banco y Klap']
};
const KIND_ICON={informe:'pump',guia:'truck',pos:'bag',itam:'cash',brinks:'cash',aramco:'cash',klap:'cash'};
const dmy=iso=>iso?String(iso).slice(0,10).split('-').reverse().join('-'):'—';
async function detect(file){
  if(file.size>15*1024*1024)throw new Error('Pesa más de 15 MB.');
  if(/\.pdf$/i.test(file.name)||file.type==='application/pdf'){
    if(!window.InvoicePdf?.extractText)throw new Error('El lector de PDF no está disponible.');
    const text=await window.InvoicePdf.extractText(file,12);
    const rep=FR().parseReport(text);
    if(rep.ok){
      const dup=readings().some(r=>r.id===`inf-${rep.period}`);
      return {kind:'informe',data:rep,title:`Informe del controlador · ${D().dm(rep.date)}`,detail:`Período ${rep.period} · ${D().dm(rep.from)} ${rep.from.slice(11,16)} → ${D().dm(rep.to)} ${rep.to.slice(11,16)} · ${num(rep.total)} L · ${rep.tanks.length} estanques${dup?' · ya estaba: se reemplaza':''}`,direct:true,dup};
    }
    const g=FR().parseGuide(text);
    if(g.ok){
      const dup=readings().some(r=>r.id===`guia-${g.number}`);
      return {kind:'guia',data:g,title:`Guía de despacho N° ${g.number}`,detail:`Emitida ${D().dm(g.issued)} · ${g.lines.map(l=>`${FR().productName(l.product)} ${num(l.liters)} L`).join(' · ')}${dup?' · ya estaba: se reemplaza':''}`,direct:true,dup};
    }
    return null;
  }
  if(!/\.(xlsx|xls|csv|txt)$/i.test(file.name))return null;
  const rows=await sheetRows(file);
  const head=rows.findIndex(r=>Array.isArray(r)&&r.some(c=>norm(c)==='codigo')&&r.some(c=>norm(c)==='cantidad')&&r.some(c=>norm(c).startsWith('fecha')));
  if(head>=0&&window.InventorySales?.openWith){
    let info='';
    try{const p=await window.InventorySales.readFile(file);const dates=[...new Set(p.lines.map(l=>l.date))].sort();
      info=`${p.period?`Período ${p.period.label} · `:''}${dates.length>1?`${dmy(dates[0])} al ${dmy(dates[dates.length-1])}`:dmy(dates[0])} · ${num(new Set(p.lines.map(l=>l.code)).size)} productos · ${num(p.lines.reduce((s,l)=>s+l.qty,0))} unidades`}catch(_e){info='Informe de ventas por artículos del POS'}
    return {kind:'pos',title:'Ventas por artículos del POS',detail:`${info} · se revisa antes de descontar el stock`,direct:false};
  }
  const I=window.CashImport;
  if(I&&window.CashControlUI?.importFile){
    const tries=[['itam',I.parseItam],['brinks',I.parseBrinks],['aramco',I.parseAramco],['klap',I.parseKlap]];
    for(const [kind,fn] of tries){
      let p=null;try{p=fn?fn(rows):null}catch(_e){p=null}
      if(!p||!p.ok)continue;
      const detail=kind==='itam'?`Cierre ${p.closure||'—'} · ${p.workers.length} personas${p.selfTotal?` · autoservicio PES ${money(p.selfTotal)}`:''} · efectivo ${money(p.cashTotal)} · se confirma la jornada`
        :kind==='brinks'?`${p.txs.length} depósitos · ${money(p.total)} · ${dmy(p.from)}${p.to!==p.from?` al ${dmy(p.to)}`:''}`
        :kind==='aramco'?`${p.days.length} día(s) · ${dmy(p.from)} al ${dmy(p.to)}`:`${p.txs.length} transacciones · ${dmy(p.from)}${p.to!==p.from?` al ${dmy(p.to)}`:''}`;
      const title={itam:'Conciliaciones iTam',brinks:'Historial de Brink\'s',aramco:'Resumen de estación Aramco',klap:'Liquidación Klap'}[kind];
      return {kind,title,detail,direct:false};
    }
  }
  return null;
}
function openUpload(){
  if(!isAdmin())return;
  S.up={step:'pick',files:[],busy:false,result:null};
  renderUp();
}
function closeUp(){S.up=null;renderUp()}
async function readFiles(files){
  const up=S.up;if(!up)return;
  up.step='list';
  const start=up.files.length;
  files.slice(0,20).forEach(f=>up.files.push({file:f,name:f.name,status:'reading'}));
  renderUp();
  for(let i=start;i<up.files.length;i++){
    const it=up.files[i];
    if(it.status!=='reading')continue;
    try{const d=await detect(it.file);if(!S.up)return;if(d){Object.assign(it,d);it.status=d.dup?'dup':'ok'}else{it.status='skip';it.detail='No lo reconozco: no se guarda. Si es una boleta o factura, súbela en Facturas y compras.'}}
    catch(e){it.status='error';it.detail=e?.message||'No se pudo leer.'}
    renderUp();
  }
}
const chipOf=it=>it.status==='reading'?'<span class="sx-chip">Leyendo…</span>':it.status==='ok'?`<span class="sx-chip ${it.direct?'ok':'info'}">${it.direct?'Listo':'Se revisa'}</span>`:it.status==='dup'?'<span class="sx-chip warn">Revisar</span>':it.status==='skip'?'<span class="sx-chip bad">Se omite</span>':'<span class="sx-chip bad">Error</span>';
function fileRow(it,i){
  const icon=it.status==='skip'||it.status==='error'?`<span class="sx-ico bad">${svg(ICON.x)}</span>`:it.status==='dup'?`<span class="sx-ico warn">${svg(ICON.alert)}</span>`:it.status==='reading'?`<span class="sx-ico">${svg(ICON.doc)}</span>`:`<span class="sx-ico ${it.direct?'ok':'info'}">${svg(ICON[KIND_ICON[it.kind]]||ICON.doc)}</span>`;
  const tags=it.kind&&DEST[it.kind]?`<div class="dy-tags">${DEST[it.kind].map(t=>`<span>→ ${esc(t)}</span>`).join('')}</div>`:'';
  return `<div class="dy-f ${it.status}">${icon}<div><b>${esc(it.title||it.name)}</b><small>${esc(it.status==='reading'?it.name:it.detail||'')}</small>${tags}</div><div class="dy-fe">${chipOf(it)}${it.status!=='reading'&&!S.up.busy?`<button type="button" class="dy-rm" data-dy-rm="${i}" aria-label="Quitar ${esc(it.name)}">${svg(ICON.x)}</button>`:''}</div></div>`;
}
function upHtml(){
  const up=S.up;
  if(up.step==='done'){
    const ck=check(),r=up.result||{};
    const rows=ck.items.map(itemRow).join('');
    return `<div class="sx-mod wide dy-up" role="dialog" aria-modal="true" aria-label="Lo del día"><h3>${ck.missing.length?'Guardado: queda poco':'Listo, quedó todo al día'}</h3>
      <p>${[r.reports?`${r.reports} informe${r.reports>1?'s':''}`:'',r.guides?`${r.guides} guía${r.guides>1?'s':''}`:'',r.reviewed?`${r.reviewed} archivo${r.reviewed>1?'s':''} revisado${r.reviewed>1?'s':''} en su módulo`:''].filter(Boolean).join(' · ')||'Nada nuevo guardado'}. Jornada del ${esc(longDate(ck.date))}.</p>
      <div class="dy-list">${rows}</div><div class="sx-mod-acts"><button type="button" class="btn" data-dy-go="dia">Ver mi día</button><button type="button" class="btn primary" data-dy-close>Listo</button></div></div>`;
  }
  const ready=up.files.filter(f=>f.status==='ok'||f.status==='dup');
  const busy=up.files.some(f=>f.status==='reading');
  const drop=`<label class="dy-drop" data-dy-drop><input type="file" id="dyFile" multiple accept=".pdf,.xlsx,.xls,.csv,application/pdf" hidden><span class="sx-ico info">${svg(ICON.up)}</span><b>Suelta aquí los archivos del día</b><small>PDF del controlador, guías del camión, Excel del POS, iTam, Brink's, Aramco o Klap · o toca para elegirlos</small></label>`;
  return `<div class="sx-mod wide dy-up" role="dialog" aria-modal="true" aria-label="Subir lo del día"><h3>Subir lo del día</h3>
    <p>La app reconoce cada archivo y te muestra a dónde va. Informes y guías se guardan al tiro; el Excel del POS y los de efectivo abren su vista previa de siempre para confirmarlos. Lo que no reconoce no se guarda.</p>
    ${drop}${up.files.length?`<div class="dy-fl"><small class="dy-cap">Lo que leí · ${up.files.length} archivo${up.files.length>1?'s':''}</small>${up.files.map(fileRow).join('')}</div>`:''}
    <div class="sx-mod-acts"><button type="button" class="btn" data-dy-close ${up.busy?'disabled':''}>Cancelar</button><button type="button" class="btn primary" data-dy-save ${busy||!ready.length||up.busy?'disabled':''}>${up.busy?'Guardando…':ready.length>1?`Guardar ${ready.length} archivos`:'Guardar'}</button></div></div>`;
}
function renderUp(){
  let ov=document.querySelector('.dy-ov');
  if(!S.up||S.up.hidden){ov?.remove();return}
  if(!ov){ov=document.createElement('div');ov.className='sx-ov dy-ov';document.body.appendChild(ov)}
  ov.innerHTML=upHtml();
}
// Espera a que se cierre la vista previa de otro módulo (POS o Control de efectivo).
function waitClosed(isOpen){
  return new Promise(resolve=>{const t0=Date.now();const tick=()=>{if(!isOpen()||Date.now()-t0>45*60000)return resolve();setTimeout(tick,400)};setTimeout(tick,600)});
}
async function saveUp(){
  const up=S.up;if(!up||up.busy)return;
  const ready=up.files.filter(f=>f.status==='ok'||f.status==='dup');
  if(!ready.length)return;
  up.busy=true;renderUp();
  const fuel=ready.filter(f=>f.kind==='informe'||f.kind==='guia');
  const rest=ready.filter(f=>!(f.kind==='informe'||f.kind==='guia'));
  const result={reports:0,guides:0,reviewed:0};
  if(fuel.length){
    const r=window.FuelReportsUI?.storeParsed?.(fuel.map(f=>({kind:f.kind,data:f.data})));
    if(r){result.reports=r.reports;result.guides=r.guides}
    else notify('No se pudieron guardar los informes: ábrelos en Estanques.');
  }
  // Uno tras otro: cada archivo abre la vista previa de su módulo y se sigue cuando se cierra.
  up.hidden=true;renderUp();
  for(const [i,f] of rest.entries()){
    notify(`Archivo ${i+1} de ${rest.length}: ${f.title}. Revísalo y confírmalo.`);
    try{
      if(f.kind==='pos'){window.InventorySales.openWith(f.file);await waitClosed(()=>window.InventorySales?.state?.open)}
      else{const ok=await window.CashControlUI.importFile(f.kind,f.file);if(ok)await waitClosed(()=>!!document.getElementById('ccLayer'))}
      result.reviewed++;
    }catch(e){notify(`${f.title}: ${e?.message||'no se pudo abrir'}`)}
  }
  if(!S.up)return;
  up.busy=false;up.hidden=false;up.step='done';up.result=result;
  try{S.remote=await loadRemote(jornada())}catch(_e){}
  S.loadedFor=jornada();
  renderUp();renderAll();
}
function go(view){closeUp();window.showView?.(view);window.scrollTo?.({top:0,behavior:'smooth'})}

/* ------------------------------------------------------------ eventos */
function savePref(key,value){
  const s=state();if(!s||!isAdmin())return;
  const p={...pushPrefs()};
  if(key==='remind'||key==='summary')p[key]=!!value;else if(key==='five')p.five=String(value)==='1';else p[key]=Math.max(0,Math.min(23,Number(value)||0));
  s.settings={...(s.settings||{}),dayPush:p};
  window.log?.(`Mi día: aviso ${p.summary?`resumen a las ${pad(p.summaryHour)}:00`:'resumen apagado'} · ${p.remind?`faltantes a las ${pad(p.remindHour)}:00`:'faltantes apagado'}`);
  window.save?.();
  render();notify('Aviso guardado');
}
document.addEventListener('click',event=>{
  const t=event.target.closest('[data-dy-upload],[data-dy-go],[data-dy-day],[data-dy-close],[data-dy-save],[data-dy-rm]');
  if(!t){if(event.target.classList?.contains('dy-ov')&&S.up&&!S.up.busy)closeUp();return}
  if(t.hasAttribute('data-dy-upload'))return openUpload();
  if(t.dataset.dyGo)return go(t.dataset.dyGo);
  if(t.dataset.dyDay){const today=D().jornadaOf(localNow());const next=D().addDays(jornada(),Number(t.dataset.dyDay));S.date=next>=today?null:next;S.remote=null;S.loadedFor=null;return render()}
  if(t.hasAttribute('data-dy-close')){if(S.up&&!S.up.busy)closeUp();return}
  if(t.hasAttribute('data-dy-save'))return saveUp();
  if(t.dataset.dyRm&&S.up&&!S.up.busy){S.up.files.splice(Number(t.dataset.dyRm),1);if(!S.up.files.length)S.up.step='pick';return renderUp()}
});
document.addEventListener('change',event=>{
  const t=event.target;
  if(t.id==='dyFile'&&S.up&&t.files?.length){const files=[...t.files];t.value='';readFiles(files);return}
  if(t.dataset?.dyPref)savePref(t.dataset.dyPref,t.type==='checkbox'?t.checked:t.value);
});
// Arrastrar archivos: cualquier parte de la ventana sirve (y el navegador no abre el PDF encima de la app).
const dropZone=()=>document.querySelector('.dy-ov [data-dy-drop]');
['dragenter','dragover'].forEach(type=>document.addEventListener(type,event=>{
  if(!S.up||S.up.hidden||S.up.step==='done'||!event.target.closest?.('.dy-ov'))return;
  event.preventDefault();dropZone()?.classList.add('on');
}));
document.addEventListener('dragleave',event=>{if(S.up&&event.target.closest?.('[data-dy-drop]'))dropZone()?.classList.remove('on')});
document.addEventListener('drop',event=>{
  if(!S.up||S.up.hidden||S.up.step==='done'||!event.target.closest?.('.dy-ov'))return;
  event.preventDefault();dropZone()?.classList.remove('on');
  const files=[...(event.dataTransfer?.files||[])];
  if(files.length&&!S.up.busy)readFiles(files);
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.up&&!S.up.busy&&!S.up.hidden)closeUp()});

function init(){
  ['dia','admin-inbox'].forEach(id=>{
    const section=$(id);
    if(!section||section.dataset.dyReady)return;
    section.dataset.dyReady='1';
    let was=false;
    const sync=()=>{const active=section.classList.contains('active');if(active&&!was){S.loadedFor=null;renderAll()}was=active};
    new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
    sync();
  });
  // Lo que se guarda en otros módulos cambia la lista: se vuelve a revisar.
  ['fuel-reports:saved','inventory:changed','cashcontrol:data','codiva:copied'].forEach(ev=>window.addEventListener(ev,()=>{if(!S.up||S.up.step!=='done'){S.loadedFor=null;renderAll()}}));
  const previous=window.renderAll;
  if(typeof previous==='function'&&!previous.__dy){
    const wrapped=function(){const out=previous.apply(this,arguments);try{if($('dia')?.classList.contains('active'))render()}catch(_e){}return out};
    wrapped.__dy=true;window.renderAll=wrapped;
  }
}
window.DailyUI={init,render,renderInbox,openUpload,state:S,detect};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
