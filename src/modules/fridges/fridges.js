(function(){
'use strict';

/* Temperaturas de equipos (solo administrador): refrigeradores y congeladores de la tienda, registro de la mañana y
   de la tarde. La tienda lo anota desde su portal (portal_items «fridges» y portal_reports «temperature», migración
   20270131120000_tienda_incognito.sql) y llega aquí al abrir la pantalla o la Bandeja. Sin la migración, se anota a
   mano en la planilla y todo lo demás funciona igual.
   Guarda en state.fridgeTemps. Cálculos en fridges-calc.js. */

const K=window.OpsKit;
const C=()=>window.FridgesCalc;
const SEEN=new Set();
const S={ym:'',form:null,error:'',published:'',importing:false};
const cfg=()=>{const st=K.appState();if(!st)return {fridges:[],logs:{},area:'TIENDA'};const c=st.fridgeTemps;
  if(!c||typeof c!=='object'||Array.isArray(c))st.fridgeTemps={fridges:[],logs:{},area:'TIENDA'};
  const x=st.fridgeTemps;if(!Array.isArray(x.fridges))x.fridges=[];if(!x.logs||typeof x.logs!=='object')x.logs={};if(!x.area)x.area='TIENDA';return x};
const ym=()=>S.ym||K.today().slice(0,7);
const T=v=>v===null||v===undefined||v===''?'—':`${K.num(v,1)} °C`;
const rangeText=f=>{const r=C().range(f);return `${K.num(r.min,1)} a ${K.num(r.max,1)} °C`};
const ICON_T='<path d="M10 4a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 9v6"/>';

/* Publica la lista de equipos al portal (si cambió). */
async function publish(){
  const c=cfg();
  const data=C().portalData(c);
  const sig=JSON.stringify([data,c.area]);if(S.published===sig)return;
  const id=await K.portal.save({kind:'fridges',ref:'list',area:c.area==='TODAS'?'TODAS':'TIENDA',title:'Temperaturas de equipos',data,ack_required:false,active:c.fridges.length>0});
  if(id)S.published=sig;
}
/* Registros del portal → planilla. */
async function importReports(){
  if(S.importing||!K.isAdmin())return 0;
  S.importing=true;
  let reps=[];
  try{reps=await K.portal.reports('temperature')}finally{S.importing=false}
  // Cada registro una sola vez por sesión (por si se lee de nuevo antes de quedar marcado como recibido).
  reps=reps.filter(r=>r&&r.id&&!SEEN.has(r.id));reps.forEach(r=>SEEN.add(r.id));
  if(!reps.length)return 0;
  const c=cfg();
  reps.forEach(r=>{
    const d=r.data||{},at=new Date(r.created_at);
    const date=/^\d{4}-\d{2}-\d{2}$/.test(d.date||'')?d.date:`${at.getFullYear()}-${K.pad(at.getMonth()+1)}-${K.pad(at.getDate())}`;
    const readings={};(Array.isArray(d.readings)?d.readings:[]).forEach(x=>{if(x&&x.id)readings[String(x.id)]=x.temp});
    C().record(c,{date,slot:d.slot,readings,by:r.employee_name||'Portal',at:r.created_at,note:String(d.note||'').slice(0,300)||undefined});
  });
  K.save();
  if(K.$('temperaturas')?.classList.contains('active'))render();
  K.portal.handle(reps.map(r=>r.id));
  return reps.length;
}

function slotKpi(s){
  if(s.done)return K.kpi(`Hoy · ${s.label.toLowerCase()}`,'Listo',`${K.esc(K.hm(s.at)||'')}${s.by?` · ${K.esc(s.by)}`:''}`,'ok');
  return K.kpi(`Hoy · ${s.label.toLowerCase()}`,s.late?'Atrasado':'Pendiente',s.late?`debía estar antes de las ${s.until}:00`:`antes de las ${s.until}:00`,s.late?'bad':'');
}
function render(){
  const root=K.$('temperaturasRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const c=cfg(),t=K.today(),m=ym();
  const months=[0,1,2,3,4,5].map(i=>{const d=new Date(`${t.slice(0,7)}-15T12:00:00`);d.setMonth(d.getMonth()-i);return `${d.getFullYear()}-${K.pad(d.getMonth()+1)}`});
  const head=`<div class="sx-head"><div><h1>Temperaturas de equipos</h1><p>Refrigeradores y congeladores, en la mañana y en la tarde. La tienda lo anota desde su portal y queda la planilla del mes lista para mostrar en una fiscalización.</p></div>
    <div class="sx-acts"><select class="op-sel" data-ft-month aria-label="Mes">${K.opt(months.map(x=>[x,K.monthLabel(x)]),m)}</select>
    <button type="button" class="btn" data-ft-config>${K.svg(K.ICON.edit)}Equipos</button>${c.fridges.length?`<button type="button" class="btn" data-ft-print>${K.svg(K.ICON.doc)}Imprimir planilla</button>`:''}</div></div>`;
  if(!c.fridges.length){
    root.innerHTML=`<div class="sx op">${head}<div class="sx-card"><div class="sx-empty"><span class="sx-ico info">${K.svg(ICON_T)}</span><b>Agrega los equipos</b>Refrigerador de bebidas, vitrina de lácteos, congelador de helados… con su rango de temperatura. Después la tienda los ve en su portal.<div style="margin-top:12px"><button type="button" class="btn primary" data-ft-config>${K.svg(K.ICON.plus)}Agregar equipos</button></div></div></div>${K.portal.note()}</div>`;
    return;
  }
  const now=new Date(),ts=C().todayState(c,t,now.getHours());
  const upTo=m===t.slice(0,7)?t:m<t.slice(0,7)?`${m}-31`:`${m}-00`;
  const mo=C().month(c,m,upTo);
  const todayOuts=mo.outs.filter(o=>o.date===t);
  const kp=[
    slotKpi(ts.slots[0]),slotKpi(ts.slots[1]),
    K.kpi('Cumplimiento del mes',mo.pct===null?'—':`${mo.pct} %`,mo.expected?`${mo.done} de ${mo.expected} registros${mo.missing?` · faltan ${mo.missing}`:''}`:'sin días todavía',mo.pct===null?'':mo.pct>=95?'ok':mo.pct>=80?'warn':'bad'),
    K.kpi('Fuera de rango',String(mo.out),mo.out?K.esc(`último: ${mo.outs[mo.outs.length-1].fridge} ${T(mo.outs[mo.outs.length-1].temp)} el ${K.wdm(mo.outs[mo.outs.length-1].date)}`):'en el mes',mo.out?'warn':'ok')
  ].join('');
  const alert=todayOuts.length?`<div class="op-alert bad">${K.svg(K.ICON.alert)}<div><b>${K.esc(todayOuts.map(o=>`${o.fridge} marcó ${T(o.temp)}`).join(' · '))}</b><small>Fuera de su rango hoy. Revisa el equipo (puerta, carga, termostato) y anota en la nota del día qué se hizo.</small></div></div>`:'';
  const fr=c.fridges;
  const th1=fr.map(f=>`<th colspan="2" class="ft-eq">${K.esc(f.name)}<small>${K.esc(rangeText(f))}</small></th>`).join('');
  const th2=fr.map(()=>'<th>Mañana</th><th>Tarde</th>').join('');
  const rows=mo.rows.filter(r=>!r.future).slice().reverse().map(r=>{
    const cells=fr.map((f,i)=>r.cells.map(cell=>{
      const x=cell.temps[i];
      const cls=x.status==='ok'?'ok':x.status?'bad':'';
      return `<td class="ft-c ${cls}"><input data-k="t.${r.date}.${cell.slot}.${K.esc(f.id)}" value="${x.temp===null?'':K.esc(String(x.temp).replace('.',','))}" inputmode="decimal" aria-label="${K.esc(`${f.name} ${cell.slot==='am'?'mañana':'tarde'} ${K.wdm(r.date)}`)}" placeholder="—"></td>`;
    }).join('')).join('');
    const who=r.cells.map(cell=>cell.has?`${cell.slot==='am'?'M':'T'} ${K.esc(cell.by||'—')}${cell.at?` ${K.esc(K.hm(cell.at))}`:''}`:'').filter(Boolean).join('<br>');
    const note=r.cells.map(cell=>cell.note).filter(Boolean).join(' · ');
    const missing=r.cells.filter(cell=>!cell.has).length;
    return `<tr class="${r.date===t?'ft-today':''}${missing&&r.date<t?' op-late':''}"><td><b>${K.esc(K.wdm(r.date))}</b>${missing&&r.date<t?`<small class="op-bad">${missing===2?'sin registros':'falta uno'}</small>`:''}</td>${cells}
      <td><small>${who||'—'}</small></td><td><input class="ft-note" data-k="n.${r.date}" value="${K.esc(note)}" maxlength="300" placeholder="Qué se hizo" aria-label="${K.esc(`Nota del ${K.wdm(r.date)}`)}"></td></tr>`;
  }).join('');
  root.innerHTML=`<div class="sx op ft">${head}${alert}<div class="sx-kpis">${kp}</div>
    <div class="sx-card"><div class="sx-ph"><div><h3>Planilla de ${K.esc(K.monthLabel(m))}</h3><p class="sx-sub">Verde dentro del rango, rojo fuera. Se puede escribir aquí si alguien lo anotó en papel.</p></div></div>
    <div class="op-tw"><table class="op-t ft-t"><thead><tr><th rowspan="2">Día</th>${th1}<th rowspan="2">Quién</th><th rowspan="2">Nota</th></tr><tr>${th2}</tr></thead><tbody>${rows||`<tr><td colspan="${fr.length*2+3}"><div class="sx-empty">Este mes todavía no empieza.</div></td></tr>`}</tbody></table></div>
    <p class="op-note">La mañana se anota antes de las 12:00 y la tarde antes de las 20:00. ${c.area==='TODAS'?'Lo ven en el portal la isla y la tienda.':'Lo ve la tienda en su portal.'}</p>${K.portal.note()}</div></div>`;
}
function setVal(k,v){
  const c=cfg();
  let m=/^t\.(\d{4}-\d{2}-\d{2})\.(am|pm)\.(.+)$/.exec(k);
  if(m){
    const day=c.logs[m[1]]=c.logs[m[1]]||{},e=day[m[2]]=day[m[2]]||{readings:{}};
    e.readings=e.readings||{};
    const t=C().parseTemp(v);
    if(Number.isFinite(t)){e.readings[m[3]]=t;if(!e.by)e.by=K.who();if(!e.at)e.at=new Date().toISOString()}
    else if(String(v).trim()===''){delete e.readings[m[3]];if(!Object.keys(e.readings).length&&!e.note)delete day[m[2]]}
    else{K.toast('Escribe la temperatura con números, por ejemplo 4 o -18.');return render()}
    K.save();K.keep(render);return;
  }
  m=/^n\.(\d{4}-\d{2}-\d{2})$/.exec(k);
  if(m){
    const day=c.logs[m[1]]=c.logs[m[1]]||{};
    const slot=day.pm&&day.pm.readings&&Object.keys(day.pm.readings).length?'pm':'am';
    ['am','pm'].forEach(s=>{if(day[s])day[s].note=''});
    if(String(v).trim()){day[slot]=day[slot]||{readings:{}};day[slot].note=String(v).trim().slice(0,300)}
    K.save();K.keep(render);
  }
}

/* ------------------------------------------------------------ equipos */
function configForm(){
  const f=S.form;
  const rows=f.fridges.map((x,i)=>`<div class="ft-row"><input data-ft-p="name" data-i="${i}" value="${K.esc(x.name)}" maxlength="50" placeholder="Equipo (p. ej. Bebidas)" aria-label="Equipo">
    <select data-ft-p="kind" data-i="${i}" aria-label="Tipo">${K.opt([['frio','Refrigerado (0 a 5 °C)'],['congelado','Congelado (−25 a −18 °C)']],x.kind)}</select>
    <input data-ft-p="min" data-i="${i}" value="${K.esc(x.min??'')}" inputmode="decimal" placeholder="Mín." aria-label="Mínimo">
    <input data-ft-p="max" data-i="${i}" value="${K.esc(x.max??'')}" inputmode="decimal" placeholder="Máx." aria-label="Máximo">
    <button type="button" class="btn" data-ft-rm="${i}" aria-label="Quitar">${K.svg(K.ICON.x)}</button></div>`).join('');
  return `<h3>Equipos</h3><p>Cada refrigerador o congelador que se controla. Si su rango es otro, escribe el mínimo y el máximo; si no, se usa el del tipo.</p>
    ${rows||'<p class="op-dim">Todavía no hay equipos.</p>'}<button type="button" class="btn" data-ft-add>${K.svg(K.ICON.plus)}Agregar equipo</button>
    <label class="sx-f" style="margin-top:12px">Quién lo anota en el portal<select data-ft-area>${K.opt([['TIENDA','La tienda'],['TODAS','Todas (isla y tienda)']],f.area)}</select></label>
    <div class="sx-err">${K.esc(S.error)}</div><div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-ft-save>Guardar</button></div>`;
}
const showConfig=()=>K.modal(configForm(),{wide:true,label:'Equipos'});
function saveConfig(){
  const c=cfg(),f=S.form;
  const list=f.fridges.filter(x=>String(x.name).trim());
  for(const x of list){
    for(const k of ['min','max']){if(String(x[k]??'').trim()!==''&&!Number.isFinite(C().parseTemp(x[k]))){S.error=`Revisa el ${k==='min'?'mínimo':'máximo'} de ${x.name}: escribe un número, por ejemplo 4 o -18.`;return showConfig()}}
  }
  c.fridges=list.map(x=>({id:x.id||K.newId('fr'),name:String(x.name).trim().slice(0,50),kind:x.kind==='congelado'?'congelado':'frio',
    min:String(x.min??'').trim()===''?'':C().parseTemp(x.min),max:String(x.max??'').trim()===''?'':C().parseTemp(x.max)}));
  c.area=f.area==='TODAS'?'TODAS':'TIENDA';
  K.save();K.closeModal();render();publish();
  window.log?.(`Temperaturas: ${c.fridges.length} equipos`);
}

/* ------------------------------------------------------------ imprimir */
function printSheet(){
  const P=window.OpsPrint;if(!P)return K.toast('No se pudo preparar la impresión.');
  const c=cfg(),m=ym(),t=K.today();
  const upTo=m===t.slice(0,7)?t:m<t.slice(0,7)?`${m}-31`:`${m}-00`;
  const mo=C().month(c,m,upTo),fr=c.fridges,e=P.esc;
  const th=fr.map(f=>`<th colspan="2">${e(f.name)}<br><small>${e(rangeText(f))}</small></th>`).join('');
  const rows=mo.rows.map(r=>`<tr><td>${e(K.dmy(r.date))}</td>${fr.map((f,i)=>r.cells.map(cell=>{const x=cell.temps[i];return `<td class="n"${x.status&&x.status!=='ok'?' style="font-weight:700;text-decoration:underline"':''}>${x.temp===null?'':e(K.num(x.temp,1))}</td>`}).join('')).join('')}
    <td>${e(r.cells.filter(cell=>cell.has).map(cell=>`${cell.slot==='am'?'M':'T'}: ${cell.by||''}`).join(' · '))}</td><td>${e(r.cells.map(cell=>cell.note).filter(Boolean).join(' · '))}</td></tr>`).join('');
  P.pages(`Temperaturas ${K.monthLabel(m)}`,[`${P.head('Registro de temperaturas de equipos de frío',`${K.monthLabel(m)} · mañana (M) y tarde (T), en °C`)}
    <table><thead><tr><th>Día</th>${th}<th>Registró</th><th>Observaciones</th></tr><tr><th></th>${fr.map(()=>'<th class="n">M</th><th class="n">T</th>').join('')}<th></th><th></th></tr></thead><tbody>${rows}</tbody></table>
    <p class="opp-note">Cumplimiento: ${mo.pct===null?'—':`${mo.pct} %`} (${mo.done} de ${mo.expected} registros). Fuera de rango: ${mo.out} (subrayados). Rango refrigerado 0 a 5 °C y congelado −25 a −18 °C, salvo que el equipo indique otro.</p>
    <div class="opp-sign"><div>Responsable de la tienda</div><div>Administración</div></div>`]);
}

K.view('temperaturas',{
  render,
  open(){importReports();publish()},
  click(t){
    if(t.hasAttribute('data-ft-config')){const c=cfg();S.form={fridges:JSON.parse(JSON.stringify(c.fridges)),area:c.area};if(!S.form.fridges.length)S.form.fridges.push({id:K.newId('fr'),name:'',kind:'frio',min:'',max:''});S.error='';showConfig();return}
    if(t.hasAttribute('data-ft-print'))printSheet();
  },
  change(t){
    if(t.matches('[data-ft-month]')){S.ym=t.value;render();return}
    if(t.dataset.k)setVal(t.dataset.k,t.value);
  },
  modalInput(t){if(t.dataset.ftP&&S.form)S.form.fridges[Number(t.dataset.i)][t.dataset.ftP]=t.value},
  modalChange(t){if(t.dataset.ftP&&S.form)S.form.fridges[Number(t.dataset.i)][t.dataset.ftP]=t.value;if(t.matches('[data-ft-area]')&&S.form)S.form.area=t.value},
  modalClick(t){
    if(t.hasAttribute('data-ft-add')){S.form.fridges.push({id:K.newId('fr'),name:'',kind:'frio',min:'',max:''});showConfig();setTimeout(()=>{const l=document.querySelectorAll('[data-ft-p="name"]');l[l.length-1]?.focus()},0);return}
    if(t.dataset.ftRm!==undefined){S.form.fridges.splice(Number(t.dataset.ftRm),1);showConfig();return}
    if(t.hasAttribute('data-ft-save'))saveConfig();
  }
});

// Al abrir la Bandeja también se traen los registros del portal (así el aviso de abajo está al día).
function watchInbox(){
  const box=K.$('admin-inbox');if(!box)return;
  let was=false;
  new MutationObserver(()=>{const on=box.classList.contains('active');if(on&&!was&&K.isAdmin()&&cfg().fridges.length)importReports().then(n=>{if(n)window.renderAll?.()});was=on}).observe(box,{attributes:true,attributeFilter:['class']});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',watchInbox);else watchInbox();
// Registro atrasado o fuera de rango hoy, en la Bandeja.
(window.ShiftControlInboxSources=window.ShiftControlInboxSources||[]).push(({jsArg})=>{
  if(!K.isAdmin()||!C())return [];
  const c=cfg();if(!c.fridges.length)return [];
  const t=K.today(),ts=C().todayState(c,t,new Date().getHours());
  const out=C().month(c,t.slice(0,7),t).outs.filter(o=>o.date===t);
  const late=ts.slots.filter(s=>s.late);
  const res=[];
  if(out.length)res.push({cat:'ops',rank:2,tone:'red',icon:'alert',title:out.length===1?`${out[0].fridge} fuera de rango`:`${out.length} temperaturas fuera de rango`,
    detail:out.slice(0,3).map(o=>`${o.fridge} ${T(o.temp)} en la ${o.slot==='am'?'mañana':'tarde'}`).join(' · '),tag:'Temperaturas',actions:[{label:'Ver',js:`showView(${jsArg('temperaturas')})`,primary:true}]});
  if(late.length)res.push({cat:'ops',rank:3,tone:'yellow',icon:'clock',title:`Falta la temperatura de la ${late.map(s=>s.label.toLowerCase()).join(' y de la ')}`,
    detail:'La tienda la anota desde su portal. Si la anotaron en papel, escríbela en la planilla.',tag:'Temperaturas',actions:[{label:'Ver',js:`showView(${jsArg('temperaturas')})`,primary:true}]});
  return res;
});
window.FridgesUI={render,importReports,publish};
})();
