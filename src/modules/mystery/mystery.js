(function(){
'use strict';

/* Cliente incógnito (solo administrador): una persona de confianza visita la estación como cliente y responde el
   checklist desde un link de un solo uso en su celular, sin cuenta (incognito.html). Aquí se arma el checklist, se
   crean los links y se ven las visitas con su nota y la comparación mes a mes.
   Links y respuestas: mystery_links / mystery_visits (migración 20270131120000_tienda_incognito.sql). Sin la
   migración no hay links, pero se puede anotar una visita a mano.
   Guarda en state.mystery: {title, intro, questions, visits:[visitas anotadas a mano]}. Cálculos en mystery-calc.js. */

const K=window.OpsKit;
const C=()=>window.MysteryCalc;
const S={links:null,visits:null,status:'',loading:false,loadedAt:0,form:null,error:'',made:null,detail:null,busy:false};
const cfg=()=>{const st=K.appState();if(!st)return {questions:[],visits:[]};
  if(!st.mystery||typeof st.mystery!=='object'||Array.isArray(st.mystery))st.mystery={};
  const x=st.mystery;if(!Array.isArray(x.questions)||!x.questions.length)x.questions=C().DEFAULT_QUESTIONS.map(q=>({...q}));
  if(!Array.isArray(x.visits))x.visits=[];if(!x.title)x.title=C().TITLE;if(!x.intro)x.intro=C().INTRO;return x};
const ICON_EYE='<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
const ICON_LINK='<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>';
const base=()=>`${location.origin}${location.pathname}`;
const localDate=iso=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':`${d.getFullYear()}-${K.pad(d.getMonth()+1)}-${K.pad(d.getDate())}`};
const tone=p=>p===null?'':p>=85?'ok':p>=70?'warn':'bad';

async function load(force){
  const db=K.client(),company=K.companyId();
  if(!db||!company||S.loading||S.status==='missing')return;
  if(!force&&S.loadedAt&&Date.now()-S.loadedAt<20000)return;
  S.loading=true;
  try{
    const [l,v]=await Promise.all([
      db.from('mystery_links').select('id, token, label, form, expires_at, used_at, revoked_at, created_at').eq('company_id',company).order('created_at',{ascending:false}).range(0,199),
      db.from('mystery_visits').select('id, link_id, visitor, visited_on, visited_time, answers, comment, created_at').eq('company_id',company).order('created_at',{ascending:false}).range(0,499)
    ]);
    if(l.error)throw l.error;if(v.error)throw v.error;
    S.links=l.data||[];S.visits=v.data||[];S.status='ok';
  }catch(error){if(K.missing(error))S.status='missing';else{console.warn('[Incógnito]',error);S.status='error'}}
  S.loading=false;S.loadedAt=Date.now();
  if(K.$('incognito')?.classList.contains('active'))render();
}
/* Todas las visitas (del link y anotadas a mano), con su checklist y nota. */
function allVisits(){
  const c=cfg();
  const links=new Map((S.links||[]).map(l=>[l.id,l]));
  const remote=(S.visits||[]).map(v=>{
    const l=links.get(v.link_id),qs=C().cleanQuestions(l?.form?.questions||c.questions);
    return {id:v.id,source:'link',label:l?.label||'',date:v.visited_on||localDate(v.created_at),time:v.visited_time||'',visitor:v.visitor||'',answers:v.answers||{},comment:v.comment||'',questions:qs,score:C().score(qs,v.answers),fails:C().fails(qs,v.answers)};
  });
  const manual=c.visits.map(v=>{const qs=C().cleanQuestions(v.questions||c.questions);return {...v,source:'manual',questions:qs,score:C().score(qs,v.answers),fails:C().fails(qs,v.answers)}});
  return [...remote,...manual].sort((a,b)=>String(b.date+b.time).localeCompare(String(a.date+a.time)));
}
const linkState=l=>l.used_at?'used':l.revoked_at?'revoked':new Date(l.expires_at)<=new Date()?'expired':'open';

function render(){
  const root=K.$('incognitoRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  load();
  const c=cfg(),visits=allVisits(),t=K.today();
  const head=`<div class="sx-head"><div><h1>Cliente incógnito</h1><p>Una persona de confianza visita la estación como un cliente más y responde el checklist desde un link en su celular, sin cuenta. Ves la nota de cada visita y cómo va mes a mes.</p></div>
    <div class="sx-acts"><button type="button" class="btn" data-mx-questions>${K.svg(K.ICON.edit)}Checklist</button><button type="button" class="btn" data-mx-manual>${K.svg(K.ICON.plus)}Anotar a mano</button>${S.status==='missing'?'':`<button type="button" class="btn primary" data-mx-new>${K.svg(ICON_LINK)}Nuevo link</button>`}</div></div>`;
  const last=visits.find(v=>v.score!==null),prev=last?visits.filter(v=>v.score!==null)[1]:null;
  const year=visits.filter(v=>v.score!==null&&String(v.date).slice(0,4)===t.slice(0,4));
  const avg=year.length?Math.round(year.reduce((s,v)=>s+v.score,0)/year.length):null;
  const open=(S.links||[]).filter(l=>linkState(l)==='open');
  const diff=last&&prev?last.score-prev.score:null;
  const kp=[
    K.kpi('Última visita',last?`${last.score} %`:'—',last?K.esc(`${K.wdm(last.date)}${last.fails.length?` · ${last.fails.length} por mejorar`:' · todo bien'}`):'todavía no hay visitas',tone(last?last.score:null)),
    K.kpi('Contra la anterior',diff===null?'—':`${diff>0?'+':diff<0?'−':''}${Math.abs(diff)} pts`,prev?K.esc(`antes ${prev.score} % el ${K.wdm(prev.date)}`):'se compara desde la segunda visita',diff===null?'':diff>=0?'ok':'warn'),
    K.kpi(`Promedio ${t.slice(0,4)}`,avg===null?'—':`${avg} %`,`${year.length} ${year.length===1?'visita':'visitas'}`,tone(avg)),
    K.kpi('Links abiertos',S.status==='missing'?'—':String(open.length),S.status==='missing'?'falta activar en la base':open.length?'esperando respuesta':'crea uno para la próxima visita')
  ].join('');
  const mon=C().monthly(visits);
  const chart=mon.length?mon.map(m=>`<div class="op-hb mx-hb ${tone(m.score)}"><span>${K.esc(K.monthLabel(m.ym))}</span><div><i style="width:${Math.max(3,m.score)}%"></i></div><b>${m.score} %</b></div>`).join(''):'<div class="sx-empty" style="padding:18px 8px">Aquí aparece la nota de cada mes.</div>';
  const vrows=visits.length?`<div class="op-hists">${visits.slice(0,30).map(v=>`<button type="button" class="op-hist mx-v" data-mx-visit="${K.esc(v.id)}"><span class="mx-score ${tone(v.score)}">${v.score===null?'—':`${v.score}%`}</span><span><b>${K.esc(K.wdm(v.date))}${v.time?` · ${K.esc(v.time)}`:''}${v.visitor?` · ${K.esc(v.visitor)}`:''}</b><small>${v.fails.length?K.esc(`Por mejorar: ${v.fails.slice(0,2).join(' · ')}${v.fails.length>2?` y ${v.fails.length-2} más`:''}`):'Todo bien'}${v.source==='manual'?' · anotada a mano':''}</small></span></button>`).join('')}</div>`
    :'<div class="sx-empty" style="padding:18px 8px">Crea un link y mándaselo a la persona que va a visitar la estación.</div>';
  const lrows=(S.links||[]).slice(0,10).map(l=>{
    const st=linkState(l);
    const chip=st==='open'?K.chip(`Abierto hasta ${K.wdm(localDate(l.expires_at))}`,'warn'):st==='used'?K.chip('Respondido','ok'):st==='revoked'?K.chip('Anulado'):K.chip('Vencido');
    return `<div class="mx-link"><div><b>${K.esc(l.label||'Visita')}</b><small>Creado el ${K.esc(K.wdm(localDate(l.created_at)))}</small></div>${chip}
      ${st==='open'?`<span class="op-acts"><button type="button" class="btn" data-mx-copy="${K.esc(l.id)}" aria-label="Copiar link">${K.svg(K.ICON.copy)}</button><button type="button" class="btn" data-mx-wa="${K.esc(l.id)}" aria-label="Enviar por WhatsApp">${K.svg(K.ICON.send)}</button><button type="button" class="btn" data-mx-revoke="${K.esc(l.id)}" aria-label="Anular link">${K.svg(K.ICON.x)}</button></span>`:''}</div>`;
  }).join('');
  const linksCard=S.status==='missing'?`<div class="sx-card"><p class="op-note op-warn">Los links todavía no están activos (falta la migración 20270131120000 en la base). Mientras tanto puedes anotar la visita a mano.</p></div>`
    :`<div class="sx-card"><div class="sx-ph"><div><h3>Links</h3><p class="sx-sub">Cada link sirve para una visita. La persona no necesita cuenta ni ve nada de la estación fuera del checklist.</p></div></div>${lrows||'<div class="sx-empty" style="padding:14px 8px">Todavía no hay links.</div>'}</div>`;
  root.innerHTML=`<div class="sx op mx">${head}<div class="sx-kpis">${kp}</div>
    <div class="op-two"><div><div class="sx-card"><div class="sx-ph"><div><h3>Visitas</h3><p class="sx-sub">Toca una para ver cada respuesta.</p></div></div>${S.loading&&!S.visits&&S.status!=='missing'?'<div class="sx-empty">Cargando…</div>':vrows}</div></div>
    <div><div class="sx-card"><div class="sx-ph"><div><h3>Mes a mes</h3><p class="sx-sub">Promedio de las visitas de cada mes.</p></div></div>${chart}</div>${linksCard}</div></div></div>`;
}

/* ------------------------------------------------------------ detalle */
function detailHtml(v){
  const secs=C().sections(v.questions);
  const ans=(q,a)=>q.type==='yesno'?(a==='si'?K.chip('Sí','ok'):a==='no'?K.chip('No','bad'):a==='na'?K.chip('No aplica'):'<span class="op-dim">—</span>')
    :q.type==='score'?(a?K.chip(`${a} de 5`,a>=4?'ok':a<=2?'bad':'warn'):'<span class="op-dim">—</span>'):`<span>${K.esc(a||'—')}</span>`;
  const bys=new Map(C().bySection(v.questions,v.answers).map(x=>[x.section,x.pct]));
  return `<h3>Visita del ${K.esc(K.wdm(v.date))}${v.time?` a las ${K.esc(v.time)}`:''} · ${v.score===null?'sin nota':`${v.score} %`}</h3><p>${K.esc([v.visitor&&`Visitó: ${v.visitor}`,v.label,v.source==='manual'?'Anotada a mano':''].filter(Boolean).join(' · '))||'&nbsp;'}</p>
    <div class="mx-det">${secs.map(s=>`<div class="mx-sec"><div class="mx-sec-h"><b>${K.esc(s)}</b>${bys.has(s)?`<span class="mx-score ${tone(bys.get(s))}">${bys.get(s)}%</span>`:''}</div>${v.questions.filter(q=>q.section===s).map(q=>`<div class="mx-q"><span>${K.esc(q.text)}</span>${ans(q,v.answers[q.id])}</div>`).join('')}</div>`).join('')}
    ${v.comment?`<div class="mx-sec"><div class="mx-sec-h"><b>Comentario</b></div><p class="mx-com">${K.esc(v.comment)}</p></div>`:''}</div>
    <div class="sx-mod-acts">${v.source==='manual'?`<button type="button" class="btn" data-mx-del="${K.esc(v.id)}">Eliminar</button>`:''}<button type="button" class="btn primary" data-op-close>Cerrar</button></div>`;
}

/* ------------------------------------------------------------ checklist */
function questionsForm(){
  const f=S.form;
  const rows=f.questions.map((q,i)=>`<div class="mx-row"><input data-mx-q="section" data-i="${i}" value="${K.esc(q.section)}" maxlength="60" placeholder="Sección" aria-label="Sección">
    <input data-mx-q="text" data-i="${i}" value="${K.esc(q.text)}" maxlength="200" placeholder="Pregunta" aria-label="Pregunta">
    <select data-mx-q="type" data-i="${i}" aria-label="Tipo de respuesta">${K.opt([['yesno','Sí / No'],['score','Nota 1 a 5'],['text','Comentario']],q.type)}</select>
    <button type="button" class="btn" data-mx-rm="${i}" aria-label="Quitar">${K.svg(K.ICON.x)}</button></div>`).join('');
  return `<h3>Checklist de la visita</h3><p>Lo que ve la persona en el link. Los cambios valen para los links nuevos; los que ya mandaste mantienen sus preguntas.</p>
    <label class="sx-f">Título<input data-mx-f="title" value="${K.esc(f.title)}" maxlength="80"></label>
    <label class="sx-f" style="margin-top:8px">Instrucciones<textarea data-mx-f="intro" rows="2" maxlength="400">${K.esc(f.intro)}</textarea></label>
    <div class="mx-rows">${rows}</div>
    <div class="op-acts"><button type="button" class="btn" data-mx-add>${K.svg(K.ICON.plus)}Agregar pregunta</button><button type="button" class="op-link" data-mx-reset>Volver al checklist sugerido</button></div>
    <div class="sx-err">${K.esc(S.error)}</div><div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-mx-qsave>Guardar</button></div>`;
}
const showQuestions=()=>K.modal(questionsForm(),{wide:true,label:'Checklist'});
function saveQuestions(){
  const qs=C().cleanQuestions(S.form.questions.map((q,i)=>({...q,id:q.id||`q${Date.now().toString(36)}${i}`})));
  if(!qs.length){S.error='Deja al menos una pregunta.';return showQuestions()}
  const c=cfg();c.questions=qs;c.title=String(S.form.title||'').trim().slice(0,80)||C().TITLE;c.intro=String(S.form.intro||'').trim().slice(0,400)||C().INTRO;
  K.save();K.closeModal();render();
}

/* ------------------------------------------------------------ links */
function newForm(){
  const m=new Date();const label=`Visita de ${K.MONTHS[m.getMonth()]}`;
  S.form=S.form||{label,days:'14'};
  return `<h3>Nuevo link de visita</h3><p>Mándaselo a la persona que va a visitar la estación. Sirve para una sola visita; después de responder, se cierra.</p>
    <label class="sx-f">Nombre (solo lo ves tú)<input data-mx-n="label" value="${K.esc(S.form.label)}" maxlength="120"></label>
    <label class="sx-f" style="margin-top:8px">Vale por<select data-mx-n="days">${K.opt([['7','7 días'],['14','14 días'],['30','30 días']],S.form.days)}</select></label>
    <p class="op-note">Lleva ${cfg().questions.length} preguntas del checklist actual.</p>
    <div class="sx-err">${K.esc(S.error)}</div><div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-mx-create${S.busy?' disabled':''}>${S.busy?'Creando…':'Crear link'}</button></div>`;
}
function madeHtml(){
  const url=C().linkUrl(base(),S.made.token);
  return `<h3>Link listo</h3><p>Mándaselo por WhatsApp o cópialo. No lo publiques: cualquiera que lo tenga puede responder una vez.</p>
    <input class="mx-url" readonly value="${K.esc(url)}" aria-label="Link de la visita" onfocus="this.select()">
    <div class="sx-mod-acts"><button type="button" class="btn" data-mx-mcopy>${K.svg(K.ICON.copy)}Copiar</button><button type="button" class="btn primary" data-mx-mwa>${K.svg(K.ICON.send)}Enviar por WhatsApp</button></div>`;
}
async function createLink(){
  const db=K.client(),company=K.companyId();if(!db||!company||S.busy)return;
  const c=cfg();
  S.busy=true;S.error='';K.modal(newForm(),{label:'Nuevo link'});
  try{
    const {data,error}=await db.rpc('mystery_link_create',{p_company_id:company,p_label:String(S.form.label||'').trim(),p_form:{title:c.title,intro:c.intro,questions:C().cleanQuestions(c.questions)},p_days:Number(S.form.days)||14});
    if(error)throw error;
    S.busy=false;S.made=data;S.form=null;K.modal(madeHtml(),{label:'Link listo'});
    window.log?.('Cliente incógnito: link nuevo');
    load(true);
  }catch(error){S.busy=false;S.error=K.missing(error)?'Falta activar los links en la base (migración 20270131120000).':(error?.message||'No se pudo crear el link.');K.modal(newForm(),{label:'Nuevo link'})}
}
const waText=url=>`Hola, te paso el link para la visita a la estación. Respóndelo después de salir, con calma: ${url}`;
async function copy(text){try{await navigator.clipboard.writeText(text);K.toast('Link copiado')}catch(_e){K.toast('No se pudo copiar: mantén apretado el link para copiarlo.')}}
async function revoke(id){
  if(!confirm('¿Anular este link? La persona ya no podrá responder.'))return;
  const db=K.client(),company=K.companyId();if(!db||!company)return;
  try{const {error}=await db.rpc('mystery_link_revoke',{p_company_id:company,p_id:id});if(error)throw error;K.toast('Link anulado');load(true)}catch(error){K.toast(error?.message||'No se pudo anular.')}
}

/* ------------------------------------------------------------ anotar a mano */
function manualForm(){
  const f=S.form,qs=cfg().questions;
  const field=q=>{
    const a=f.answers[q.id]??'';
    if(q.type==='text')return `<input data-mx-a="${K.esc(q.id)}" value="${K.esc(a)}" maxlength="1000" aria-label="${K.esc(q.text)}">`;
    const opts=q.type==='yesno'?[['','—'],['si','Sí'],['no','No'],['na','No aplica']]:[['','—'],['5','5 · Muy bien'],['4','4'],['3','3'],['2','2'],['1','1 · Muy mal']];
    return `<select data-mx-a="${K.esc(q.id)}" aria-label="${K.esc(q.text)}">${K.opt(opts,a)}</select>`;
  };
  return `<h3>Anotar una visita</h3><p>Si la visita se hizo en papel o por teléfono, pásala aquí.</p>
    <div class="mx-mh"><label class="sx-f">Fecha<input type="date" data-mx-m="date" value="${K.esc(f.date)}" max="${K.today()}"></label><label class="sx-f">Hora<input type="time" data-mx-m="time" value="${K.esc(f.time)}"></label><label class="sx-f">Quién visitó<input data-mx-m="visitor" value="${K.esc(f.visitor)}" maxlength="120"></label></div>
    <div class="mx-det">${C().sections(qs).map(s=>`<div class="mx-sec"><div class="mx-sec-h"><b>${K.esc(s)}</b></div>${qs.filter(q=>q.section===s).map(q=>`<label class="mx-q"><span>${K.esc(q.text)}</span>${field(q)}</label>`).join('')}</div>`).join('')}</div>
    <div class="sx-err">${K.esc(S.error)}</div><div class="sx-mod-acts"><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-mx-msave>Guardar</button></div>`;
}
const showManual=()=>K.modal(manualForm(),{wide:true,label:'Anotar visita'});
function saveManual(){
  const c=cfg(),qs=C().cleanQuestions(c.questions),f=S.form;
  const answers=C().cleanAnswers(qs,f.answers);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(f.date||'')||f.date>K.today()){S.error='Indica la fecha de la visita.';return showManual()}
  if(!Object.keys(answers).length){S.error='Responde al menos una pregunta.';return showManual()}
  c.visits.push({id:K.newId('mx'),date:f.date,time:f.time||'',visitor:String(f.visitor||'').trim().slice(0,120),answers,comment:'',questions:qs,createdAt:new Date().toISOString()});
  K.save();K.closeModal();render();K.toast('Visita guardada');
}

K.view('incognito',{
  render,
  open(){load(true)},
  click(t){
    if(t.hasAttribute('data-mx-questions')){const c=cfg();S.form={title:c.title,intro:c.intro,questions:JSON.parse(JSON.stringify(c.questions))};S.error='';showQuestions();return}
    if(t.hasAttribute('data-mx-new')){S.form=null;S.error='';K.modal(newForm(),{label:'Nuevo link'});return}
    if(t.hasAttribute('data-mx-manual')){S.form={date:K.today(),time:'',visitor:'',answers:{}};S.error='';showManual();return}
    if(t.dataset.mxVisit){const v=allVisits().find(x=>x.id===t.dataset.mxVisit);if(v)K.modal(detailHtml(v),{wide:true,label:'Visita'});return}
    const link=id=>(S.links||[]).find(l=>l.id===id);
    if(t.dataset.mxCopy){const l=link(t.dataset.mxCopy);if(l)copy(C().linkUrl(base(),l.token));return}
    if(t.dataset.mxWa){const l=link(t.dataset.mxWa);if(l)window.open(`https://wa.me/?text=${encodeURIComponent(waText(C().linkUrl(base(),l.token)))}`,'_blank','noopener');return}
    if(t.dataset.mxRevoke)revoke(t.dataset.mxRevoke);
  },
  modalInput(t){
    if(!S.form)return;
    if(t.dataset.mxQ)S.form.questions[Number(t.dataset.i)][t.dataset.mxQ]=t.value;
    if(t.dataset.mxF)S.form[t.dataset.mxF]=t.value;
    if(t.dataset.mxN)S.form[t.dataset.mxN]=t.value;
    if(t.dataset.mxM)S.form[t.dataset.mxM]=t.value;
    if(t.dataset.mxA)S.form.answers[t.dataset.mxA]=t.value;
  },
  modalChange(t){
    if(!S.form)return;
    if(t.dataset.mxQ)S.form.questions[Number(t.dataset.i)][t.dataset.mxQ]=t.value;
    if(t.dataset.mxN)S.form[t.dataset.mxN]=t.value;
    if(t.dataset.mxM)S.form[t.dataset.mxM]=t.value;
    if(t.dataset.mxA)S.form.answers[t.dataset.mxA]=t.value;
  },
  modalClick(t){
    if(t.hasAttribute('data-mx-add')){const last=S.form.questions[S.form.questions.length-1];S.form.questions.push({id:`q${Date.now().toString(36)}`,section:last?.section||'General',text:'',type:'yesno'});showQuestions();setTimeout(()=>{const l=document.querySelectorAll('[data-mx-q="text"]');l[l.length-1]?.focus()},0);return}
    if(t.dataset.mxRm!==undefined){S.form.questions.splice(Number(t.dataset.mxRm),1);showQuestions();return}
    if(t.hasAttribute('data-mx-reset')){S.form.questions=C().DEFAULT_QUESTIONS.map(q=>({...q}));showQuestions();return}
    if(t.hasAttribute('data-mx-qsave'))return saveQuestions();
    if(t.hasAttribute('data-mx-create'))return createLink();
    if(t.hasAttribute('data-mx-mcopy')&&S.made)return copy(C().linkUrl(base(),S.made.token));
    if(t.hasAttribute('data-mx-mwa')&&S.made){window.open(`https://wa.me/?text=${encodeURIComponent(waText(C().linkUrl(base(),S.made.token)))}`,'_blank','noopener');return}
    if(t.hasAttribute('data-mx-msave'))return saveManual();
    if(t.dataset.mxDel){if(!confirm('¿Eliminar esta visita?'))return;const c=cfg(),i=c.visits.findIndex(v=>v.id===t.dataset.mxDel);if(i>=0)c.visits.splice(i,1);K.save();K.closeModal();render()}
  }
});
window.MysteryUI={render,load,allVisits};
})();
