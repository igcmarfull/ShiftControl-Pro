(function(){
'use strict';

/* Residuos y derrames (solo administrador): cada derrame con lo que se hizo y fotos, cada retiro de residuos con la
   empresa y la guía, y cuánto se ha acumulado (aceite usado, paños y arena, filtros, envases). Al 80 % aparece como
   pendiente en Mis pendientes. Los derrames que se registran desde el portal (portal_reports, migración
   20270102120000) se traen aquí al abrir la pantalla.
   Guarda en state.spills, state.wasteLevels, state.wasteRemovals y state.wasteStreams; archivos en
   <empresa>/maintenance/RESIDUOS/<año>/. Cálculos en waste-calc.js. */

const K=window.OpsKit;
const C=()=>window.WasteCalc;
const S={form:null,busy:false,error:'',all:false};

function render(){
  const root=K.$('residuosRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const st=K.appState()||{},t=K.today(),sm=C().summary(st,t);
  const oil=sm.streams[0];
  const kp=[
    oil?K.kpi(oil.name,`${K.num(oil.value)} ${K.esc(oil.unit)}`,`de ${K.num(oil.capacity)} ${K.esc(oil.unit)}${oil.alert?' · llamar a retiro':''}`,oil.alert?'warn':''):'',
    sm.streams[1]?K.kpi(sm.streams[1].name,`${K.num(sm.streams[1].value)} ${K.esc(sm.streams[1].unit)}`,`de ${K.num(sm.streams[1].capacity)} en el contenedor`,sm.streams[1].alert?'warn':''):'',
    K.kpi('Derrames del año',String(sm.yearSpills),`${K.num(sm.yearLiters,1)} L en total${sm.big?` · ${sm.big} sobre ${C().BIG_SPILL} L`:' · ninguno grave'}`,sm.big?'bad':''),
    K.kpi('Último retiro',sm.last?K.esc(K.wdm(sm.last.date)):'—',sm.last?K.esc([sm.last.guide?`guía N° ${sm.last.guide}`:'',sm.last.kg?`${K.num(sm.last.kg)} kg`:''].filter(Boolean).join(' · ')||sm.last.company||''):'sin retiros registrados')
  ].join('');
  const shown=S.all?sm.spills:sm.spills.slice(0,6);
  const spills=sm.spills.length?`<div class="op-tw"><table class="op-t"><thead><tr><th>Fecha</th><th>Dónde</th><th>Litros</th><th>Qué se hizo</th><th>Quién</th><th></th></tr></thead><tbody>${shown.map(s=>`<tr>
      <td>${K.esc(K.wdm(s.date))}${s.time?` ${K.esc(s.time)}`:''}</td><td><b>${K.esc(s.place||'—')}</b>${s.cause?`<small>${K.esc(s.cause)}</small>`:''}</td>
      <td class="op-n ${Number(s.liters)>C().BIG_SPILL?'op-bad':''}">${K.num(s.liters,1)}</td><td>${K.esc(s.action||'—')}</td><td>${K.esc(s.byName||K.nameOf(s.by)||'—')}${s.source==='portal'?' <small>desde el portal</small>':''}</td>
      <td class="op-r">${(s.photos||[]).length?`<button type="button" class="op-tag" data-ws-photo="${K.esc(s.id)}">${K.svg(K.ICON.cam)}${s.photos.length} foto${s.photos.length===1?'':'s'}</button>`:''}<button type="button" class="op-tag" data-ws-edit="${K.esc(s.id)}">Editar</button></td></tr>`).join('')}</tbody></table></div>
      ${sm.spills.length>6?`<button type="button" class="btn op-more" data-ws-all>${S.all?'Ver menos':`Ver los ${sm.spills.length}`}</button>`:''}`
    :`<div class="sx-empty">Sin derrames registrados. ¡Bien!</div>`;
  const bars=sm.streams.map(s=>`<div class="op-bar ${s.alert?'warn':''}"><div class="op-bar-h"><b>${K.esc(s.name)}</b><span>${K.num(s.value)} / ${K.num(s.capacity)} ${K.esc(s.unit)}</span></div>
      <div class="op-bar-t" role="img" aria-label="${K.esc(`${s.name}: ${Math.round(s.pct*100)} %`)}"><i style="width:${Math.min(100,Math.round(s.pct*100))}%"></i></div>
      <button type="button" class="op-link" data-ws-level="${K.esc(s.id)}">Anotar nivel${s.date?` · último ${K.esc(K.dm(s.date))}`:''}</button></div>`).join('');
  const alert=sm.alerts[0]?`<div class="op-alert warn">${K.svg(K.ICON.alert)}<div><b>${K.esc(sm.alerts[0].name)} al ${Math.round(sm.alerts[0].pct*100)} %</b><small>${sm.alerts[0].fullIn!==null?`A este ritmo se llena en ${sm.alerts[0].fullIn<14?`${sm.alerts[0].fullIn} días`:`${Math.round(sm.alerts[0].fullIn/7)} semanas`}. `:''}Sale en Mis pendientes y en La semana.</small></div></div>`:'';
  const rem=sm.removals.slice(0,5).map(r=>`<div class="op-hist"><b>${K.esc(K.wdm(r.date))}</b><small>${K.esc([r.company,r.guide?`guía ${r.guide}`:'',r.kg?`${K.num(r.kg)} kg`:''].filter(Boolean).join(' · '))}${r.detail?`<br>${K.esc(r.detail)}`:''}</small>${r.file?.path?`<button type="button" class="op-tag" data-ws-rfile="${K.esc(r.id)}">${K.svg(K.ICON.doc)}Guía</button>`:''}</div>`).join('');
  root.innerHTML=`<div class="sx op">
    <div class="sx-head"><div><h1>Residuos y derrames</h1><p>Cada derrame con lo que se hizo y fotos, y cada retiro de residuos con la empresa y la guía. Muestra cuánto se acumuló y cuándo hay que llamar a retiro.</p></div>
      <div class="sx-acts"><button type="button" class="btn primary" data-ws-spill>${K.svg(K.ICON.drop)}Registrar derrame</button><button type="button" class="btn" data-ws-removal>${K.svg(K.ICON.truck)}Registrar retiro</button></div></div>
    <div class="sx-kpis">${kp}</div>
    <div class="op-two"><div class="sx-card"><div class="sx-ph"><div><h3>Derrames</h3></div></div>${spills}
      <p class="op-note">Desde el portal se puede registrar un derrame en el momento. Si pasa de ${C().BIG_SPILL} litros, avisa al celular a la administración.</p>${K.portal.note()}</div>
    <div><div class="sx-card"><h3>Lo que se está acumulando</h3>${bars}${alert}<button type="button" class="op-link" data-ws-streams>Cambiar residuos y capacidades</button></div>
      ${rem?`<div class="sx-card"><h3>Retiros</h3><div class="op-hists">${rem}</div></div>`:''}</div></div></div>`;
}

/* ---------------------------------------------------------- formularios */
function spillForm(){
  const f=S.form;
  return `<h3>${f.id?'Editar derrame':'Registrar derrame'}</h3><p>Lo que pasó, cuántos litros y qué se hizo.</p>
    <div class="sx-grid3"><label class="sx-f">Fecha<input type="date" data-f="date" value="${K.esc(f.date)}"></label><label class="sx-f">Hora<input type="time" data-f="time" value="${K.esc(f.time)}"></label>
      <label class="sx-f">Litros (aprox.)<input data-f="liters" inputmode="decimal" value="${K.esc(f.liters)}"></label></div>
    <div class="sx-grid2"><label class="sx-f">Dónde<input data-f="place" maxlength="80" value="${K.esc(f.place)}" placeholder="Ej.: Isla 2 · surtidor 3"></label>
      <label class="sx-f">Quién<select data-f="by">${K.empOptions(f.by,{blank:'—'})}</select></label></div>
    <label class="sx-f">Qué pasó<input data-f="cause" maxlength="160" value="${K.esc(f.cause)}" placeholder="Ej.: cliente sacó la pistola andando"></label>
    <label class="sx-f">Qué se hizo<input data-f="action" maxlength="200" value="${K.esc(f.action)}" placeholder="Ej.: arena absorbente, se barrió y embolsó"></label>
    <label class="sx-f">Fotos<input type="file" id="wsFiles" accept="image/*" multiple></label>
    <div class="sx-err">${K.esc(S.error)}</div>
    <div class="sx-mod-acts">${f.id?'<button type="button" class="btn rq-no" data-ws-del style="margin-right:auto">Eliminar</button>':''}<button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-ws-save-spill${S.busy?' disabled':''}>${S.busy?'Guardando…':'Guardar'}</button></div>`;
}
function removalForm(){
  const f=S.form,st=K.appState()||{};
  const streams=C().streams(st).map(s=>`<label class="op-chk"><input type="checkbox" data-ws-stream="${K.esc(s.id)}"${f.streams.includes(s.id)?' checked':''}>${K.esc(s.name)}</label>`).join('');
  return `<h3>Registrar retiro</h3><p>Al guardar, lo que se retiró vuelve a 0.</p>
    <div class="sx-grid2"><label class="sx-f">Fecha<input type="date" data-f="date" value="${K.esc(f.date)}"></label><label class="sx-f">Empresa<input data-f="company" maxlength="80" value="${K.esc(f.company)}" placeholder="Gestora de residuos"></label></div>
    <div class="sx-grid2"><label class="sx-f">Guía N°<input data-f="guide" maxlength="30" value="${K.esc(f.guide)}"></label><label class="sx-f">Kilos<input data-f="kg" inputmode="numeric" value="${K.esc(f.kg)}"></label></div>
    <label class="sx-f">Detalle<input data-f="detail" maxlength="160" value="${K.esc(f.detail)}" placeholder="Ej.: aceite 190 L · 4 sacos"></label>
    <div class="op-chks"><b>Qué se retiró</b>${streams}</div>
    <label class="sx-f">Guía (PDF o foto)<input type="file" id="wsFiles" accept="application/pdf,image/*"></label>
    <div class="sx-err">${K.esc(S.error)}</div>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-ws-save-removal${S.busy?' disabled':''}>${S.busy?'Guardando…':'Guardar'}</button></div>`;
}
function levelForm(){
  const s=C().streams(K.appState()).find(x=>x.id===S.form.streamId);
  return `<h3>${K.esc(s?.name||'Nivel')}</h3><p>Cuánto hay hoy en el ${s?.unit==='L'?'tambor':'contenedor'}.</p>
    <label class="sx-f">Cantidad (${K.esc(s?.unit||'')})<input data-f="level" inputmode="decimal" value="${K.esc(S.form.level)}" autofocus></label>
    <div class="sx-err">${K.esc(S.error)}</div><div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-ws-save-level>Guardar</button></div>`;
}
function streamsForm(){
  const rows=S.form.streams.map((s,i)=>`<div class="op-row4"><input data-ws-s="name" data-i="${i}" value="${K.esc(s.name)}" maxlength="60" aria-label="Residuo"><input data-ws-s="unit" data-i="${i}" value="${K.esc(s.unit)}" maxlength="10" aria-label="Unidad"><input data-ws-s="capacity" data-i="${i}" value="${K.esc(s.capacity)}" inputmode="numeric" aria-label="Capacidad"><button type="button" class="btn" data-ws-srm="${i}" aria-label="Quitar">${K.svg(K.ICON.x)}</button></div>`).join('');
  return `<h3>Residuos y capacidades</h3><p>Nombre, unidad y cuánto cabe antes de llamar a retiro.</p>${rows}<button type="button" class="btn" data-ws-sadd>${K.svg(K.ICON.plus)}Agregar</button>
    <div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-ws-save-streams>Guardar</button></div>`;
}
function show(){const map={spill:spillForm,removal:removalForm,level:levelForm,streams:streamsForm};K.modal(map[S.form.kind](),{wide:S.form.kind!=='level',label:'Residuos'})}
const nowHm=()=>{const d=new Date();return `${K.pad(d.getHours())}:${K.pad(d.getMinutes())}`};
function open(kind,extra={}){
  S.error='';S.busy=false;
  if(kind==='spill'){const s=extra.id?K.list('spills').find(x=>x.id===extra.id):null;S.form=s?{kind,...JSON.parse(JSON.stringify(s))}:{kind,date:K.today(),time:nowHm(),liters:'',place:'',by:'',cause:'',action:'',photos:[]}}
  if(kind==='removal')S.form={kind,date:K.today(),company:'',guide:'',kg:'',detail:'',streams:C().streams(K.appState()).map(s=>s.id)};
  if(kind==='level'){const lv=C().level(K.appState(),C().streams(K.appState()).find(s=>s.id===extra.id)||{});S.form={kind,streamId:extra.id,level:lv.value||''}}
  if(kind==='streams')S.form={kind,streams:JSON.parse(JSON.stringify(C().streams(K.appState())))};
  show();
}
async function files(folder,multiple){
  const input=document.getElementById('wsFiles');const out=[];
  for(const f of [...(input?.files||[])].slice(0,multiple?6:1)){const up=await K.upload(f,folder);if(up)out.push(up)}
  return out;
}
async function saveSpill(){
  const f=S.form,liters=K.parseNum(f.liters);
  if(!Number.isFinite(liters)||liters<0){S.error='Indica los litros aproximados.';return show()}
  if(!String(f.place||'').trim()){S.error='Indica dónde fue.';return show()}
  S.busy=true;show();
  try{
    const photos=await files('RESIDUOS',true);
    const rec={id:f.id||K.newId('sp'),date:f.date,time:f.time,liters,place:f.place.trim(),by:f.by,byName:f.by?K.nameOf(f.by):f.byName||'',cause:f.cause,action:f.action,photos:[...(f.photos||[]),...photos],source:f.source||'admin',reportId:f.reportId||null,createdAt:f.createdAt||new Date().toISOString()};
    const arr=K.list('spills'),i=arr.findIndex(x=>x.id===rec.id);
    if(i>=0)arr[i]=rec;else arr.push(rec);
    K.save();K.closeModal();render();K.toast('Derrame guardado');
  }catch(error){S.busy=false;S.error=error.message||'No se pudo guardar.';show()}
}
async function saveRemoval(){
  const f=S.form;
  if(!f.date){S.error='Indica la fecha.';return show()}
  S.busy=true;show();
  try{
    const [file]=await files('RESIDUOS',false);
    K.list('wasteRemovals').push({id:K.newId('wr'),date:f.date,company:f.company.trim(),guide:f.guide.trim(),kg:Number.isFinite(K.parseNum(f.kg))?K.parseNum(f.kg):null,detail:f.detail.trim(),streams:f.streams,file:file||null,by:K.who()});
    K.save();K.closeModal();render();K.toast('Retiro guardado');
  }catch(error){S.busy=false;S.error=error.message||'No se pudo guardar.';show()}
}
/* Derrames enviados desde el portal → a la lista. */
async function importReports(){
  const reps=await K.portal.reports('spill');
  if(!reps.length)return;
  const arr=K.list('spills');let added=0;
  reps.forEach(r=>{
    if(arr.some(s=>s.reportId===r.id))return;
    const d=r.data||{},at=new Date(r.created_at);
    arr.push({id:K.newId('sp'),date:/^\d{4}-\d{2}-\d{2}$/.test(d.date||'')?d.date:`${at.getFullYear()}-${K.pad(at.getMonth()+1)}-${K.pad(at.getDate())}`,time:d.time||K.hm(r.created_at),
      liters:K.parseNum(d.liters)||0,place:String(d.place||'').slice(0,80),cause:String(d.cause||'').slice(0,160),action:String(d.action||'').slice(0,200),
      by:r.employee_id,byName:r.employee_name||'',photos:[],source:'portal',reportId:r.id,createdAt:r.created_at});
    added++;
  });
  if(added){K.save();render();K.toast(`${added} derrame${added===1?'':'s'} desde el portal`)}
  K.portal.handle(reps.map(r=>r.id));
}
K.view('residuos',{
  render,
  open(){importReports()},
  click(t){
    if(t.hasAttribute('data-ws-spill'))return open('spill');
    if(t.dataset.wsEdit)return open('spill',{id:t.dataset.wsEdit});
    if(t.hasAttribute('data-ws-removal'))return open('removal');
    if(t.dataset.wsLevel)return open('level',{id:t.dataset.wsLevel});
    if(t.hasAttribute('data-ws-streams'))return open('streams');
    if(t.hasAttribute('data-ws-all')){S.all=!S.all;render();return}
    if(t.dataset.wsPhoto){const s=K.list('spills').find(x=>x.id===t.dataset.wsPhoto);(s?.photos||[]).forEach(p=>K.openFile(p.path));return}
    if(t.dataset.wsRfile){const r=K.list('wasteRemovals').find(x=>x.id===t.dataset.wsRfile);if(r?.file)K.openFile(r.file.path);return}
  },
  modalInput(t){
    if(t.dataset.f&&S.form)S.form[t.dataset.f]=t.value;
    if(t.dataset.wsS&&S.form){S.form.streams[Number(t.dataset.i)][t.dataset.wsS]=t.value}
  },
  modalChange(t){
    if(t.dataset.f&&S.form)S.form[t.dataset.f]=t.value;
    if(t.dataset.wsStream&&S.form){const id=t.dataset.wsStream;S.form.streams=t.checked?[...new Set([...S.form.streams,id])]:S.form.streams.filter(x=>x!==id)}
  },
  modalClick(t){
    if(t.hasAttribute('data-ws-save-spill'))return saveSpill();
    if(t.hasAttribute('data-ws-save-removal'))return saveRemoval();
    if(t.hasAttribute('data-ws-del')){const st=K.appState();st.spills=K.list('spills').filter(x=>x.id!==S.form.id);K.save();K.closeModal();render();return}
    if(t.hasAttribute('data-ws-save-level')){
      const v=K.parseNum(S.form.level);if(!Number.isFinite(v)||v<0){S.error='Indica la cantidad.';return show()}
      K.list('wasteLevels').push({id:K.newId('wl'),streamId:S.form.streamId,date:K.today(),level:v});K.save();K.closeModal();render();return;
    }
    if(t.hasAttribute('data-ws-sadd')){S.form.streams.push({id:K.newId('ws'),name:'',unit:'u.',capacity:10});show();return}
    if(t.dataset.wsSrm!==undefined){S.form.streams.splice(Number(t.dataset.wsSrm),1);show();return}
    if(t.hasAttribute('data-ws-save-streams')){
      const clean=S.form.streams.filter(s=>String(s.name).trim()).map(s=>({id:s.id||K.newId('ws'),name:String(s.name).trim(),unit:String(s.unit||'u.').trim(),capacity:Math.max(1,K.parseNum(s.capacity)||1)}));
      K.appState().wasteStreams=clean;K.save();K.closeModal();render();return;
    }
  }
});
window.WasteUI={render,importReports};
})();
