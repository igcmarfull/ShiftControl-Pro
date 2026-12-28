/* Cliente incógnito, página pública (incognito.html?t=<token>): la persona que visita responde el checklist en su
   celular, sin cuenta. El link sirve una sola vez. Solo usa mystery_form y mystery_submit. Lo respondido a medias se
   guarda en este navegador (por si se cierra la página) y se borra al enviar. */
(function(){
'use strict';
const C=window.MysteryCalc;
const root=document.getElementById('mx');
const token=(new URLSearchParams(location.search).get('t')||'').trim().toLowerCase();
const DRAFT=`mx.draft.${token.slice(0,16)}`;
const S={form:null,answers:{},visitor:'',date:'',time:'',comment:'',busy:false,error:'',done:false,step:0};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const now=new Date();
const today=`${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
let db=null;
function client(){
  if(db)return db;
  const cfg=window.SHIFTCONTROL_CONFIG;
  if(!cfg||!window.supabase?.createClient)throw new Error('No se pudo cargar la página. Revisa tu conexión y vuelve a abrir el link.');
  db=window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  return db;
}
const friendly=e=>{const m=String(e?.message||'');return /fetch|network|Failed/i.test(m)?'No hay conexión. Revisa internet e inténtalo de nuevo.':m||'No se pudo enviar. Inténtalo de nuevo.'};
function message(title,text,tone=''){root.innerHTML=`<section class="mx-card mx-msg ${tone}"><span class="mx-ic" aria-hidden="true">${tone==='ok'?'✓':'!'}</span><h1>${esc(title)}</h1><p>${esc(text)}</p></section>`}
function saveDraft(){try{localStorage.setItem(DRAFT,JSON.stringify({answers:S.answers,visitor:S.visitor,date:S.date,time:S.time,comment:S.comment}))}catch(_e){}}
function loadDraft(){try{const d=JSON.parse(localStorage.getItem(DRAFT)||'null');if(d){S.answers=d.answers||{};S.visitor=d.visitor||'';S.date=d.date||'';S.time=d.time||'';S.comment=d.comment||''}}catch(_e){}}

async function start(){
  if(!/^[0-9a-f]{64}$/.test(token))return message('Link incompleto','Abre el link completo que te mandaron. Si lo copiaste a mano, revisa que esté entero.');
  try{
    const {data,error}=await client().rpc('mystery_form',{p_token:token});
    if(error)throw error;
    if(data?.status==='used')return message('Esta visita ya fue enviada','¡Gracias! Tus respuestas ya llegaron.','ok');
    if(data?.status!=='open'||!data?.form)return message('Este link ya no está disponible','Pide uno nuevo a quien te lo mandó.');
    S.form={title:String(data.form.title||C.TITLE),intro:String(data.form.intro||C.INTRO),questions:C.cleanQuestions(data.form.questions)};
    if(!S.form.questions.length)return message('Este link no tiene preguntas','Avísale a quien te lo mandó.');
    S.date=today;loadDraft();
    render();
  }catch(e){message(/no es válido/i.test(String(e?.message||''))?'Este link no es válido':'No se pudo abrir',/no es válido/i.test(String(e?.message||''))?'Revisa que hayas abierto el link completo.':friendly(e))}
}

function question(q){
  const a=S.answers[q.id];
  if(q.type==='yesno')return `<fieldset class="mx-q"><legend>${esc(q.text)}</legend><div class="mx-seg" role="radiogroup">${[['si','Sí'],['no','No'],['na','No aplica']].map(([v,l])=>`<button type="button" role="radio" aria-checked="${a===v}" class="${a===v?`on ${v}`:''}" data-a="${esc(q.id)}" data-v="${v}">${l}</button>`).join('')}</div></fieldset>`;
  if(q.type==='score')return `<fieldset class="mx-q"><legend>${esc(q.text)}</legend><div class="mx-seg mx-five" role="radiogroup">${[1,2,3,4,5].map(n=>`<button type="button" role="radio" aria-checked="${Number(a)===n}" aria-label="${n} de 5" class="${Number(a)===n?`on s${n}`:''}" data-a="${esc(q.id)}" data-v="${n}">${n}</button>`).join('')}</div><div class="mx-five-l"><span>Muy mal</span><span>Muy bien</span></div></fieldset>`;
  return `<label class="mx-q"><span class="mx-lg">${esc(q.text)}</span><textarea data-t="${esc(q.id)}" rows="3" maxlength="1000" placeholder="Escribe aquí (opcional)">${esc(a||'')}</textarea></label>`;
}
function render(){
  const f=S.form,secs=C.sections(f.questions);
  const total=f.questions.filter(q=>q.type!=='text').length;
  const done=f.questions.filter(q=>q.type!=='text'&&S.answers[q.id]!==undefined&&S.answers[q.id]!=='').length;
  root.innerHTML=`<header class="mx-card mx-head"><small>Cliente incógnito</small><h1>${esc(f.title)}</h1><p>${esc(f.intro)}</p></header>
    <section class="mx-card"><h2>Tu visita</h2><div class="mx-grid"><label class="mx-f"><span>Día</span><input type="date" data-f="date" value="${esc(S.date)}" max="${today}"></label><label class="mx-f"><span>Hora aprox.</span><input type="time" data-f="time" value="${esc(S.time)}"></label></div>
      <label class="mx-f"><span>Tu nombre (opcional)</span><input data-f="visitor" value="${esc(S.visitor)}" maxlength="120" autocomplete="name"></label></section>
    ${secs.map(s=>`<section class="mx-card"><h2>${esc(s)}</h2>${f.questions.filter(q=>q.section===s).map(question).join('')}</section>`).join('')}
    <section class="mx-card"><label class="mx-q"><span class="mx-lg">¿Algo más que contar?</span><textarea data-f="comment" rows="3" maxlength="3000" placeholder="Opcional">${esc(S.comment)}</textarea></label></section>
    <div class="mx-bar"><div class="mx-prog"><i style="width:${total?Math.round(done/total*100):0}%"></i></div><span>${done} de ${total} respondidas</span>
      ${S.error?`<p class="mx-err" role="alert">${esc(S.error)}</p>`:''}<button type="button" class="mx-send" data-send${S.busy?' disabled':''}>${S.busy?'Enviando…':'Enviar respuestas'}</button></div>`;
}
async function send(){
  if(S.busy)return;
  const qs=S.form.questions,answers=C.cleanAnswers(qs,S.answers);
  const missing=qs.filter(q=>q.type!=='text'&&answers[q.id]===undefined).length;
  if(!Object.keys(answers).length){S.error='Responde al menos una pregunta.';return render()}
  if(missing&&!confirm(`Te faltan ${missing} ${missing===1?'pregunta':'preguntas'}. ¿Enviar igual?`))return;
  S.busy=true;S.error='';render();
  try{
    const {error}=await client().rpc('mystery_submit',{p_token:token,p_data:{visitor:S.visitor.trim(),visited_on:/^\d{4}-\d{2}-\d{2}$/.test(S.date)?S.date:'',visited_time:/^\d{2}:\d{2}$/.test(S.time)?S.time:'',answers,comment:S.comment.trim()}});
    if(error)throw error;
    try{localStorage.removeItem(DRAFT)}catch(_e){}
    window.scrollTo(0,0);
    message('¡Gracias!','Tus respuestas llegaron. Ya puedes cerrar esta página.','ok');
  }catch(e){S.busy=false;S.error=friendly(e);render()}
}
root.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.a){const q=S.form.questions.find(x=>x.id===b.dataset.a);S.answers[b.dataset.a]=q?.type==='score'?Number(b.dataset.v):b.dataset.v;S.error='';saveDraft();const y=window.scrollY;render();window.scrollTo(0,y);return}
  if(b.hasAttribute('data-send'))send();
});
root.addEventListener('input',e=>{
  const t=e.target;
  if(t.dataset.t){S.answers[t.dataset.t]=t.value;saveDraft();return}
  if(t.dataset.f){S[t.dataset.f]=t.value;saveDraft()}
});
start();
})();
