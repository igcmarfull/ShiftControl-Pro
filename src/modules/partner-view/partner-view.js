/* Dinero y reportes → «Vista del socio»: links privados de solo lectura (socio.html?t=<token>) y el resumen que ven.
   El socio no tiene cuenta ni entra a la app: ve solo el resumen publicado (PartnerViewCalc.snapshot). Se publica al
   abrir esta pantalla, con «Actualizar ahora» y solo una vez al día al entrar a la app (si hay links activos).
   Sin la migración 20270201120000_vista_socio.sql lo dice y no ofrece links; lo demás sigue igual. */
(function(){
'use strict';
const K=window.OpsKit;
const C=()=>window.PartnerViewCalc;
const S={status:'',links:[],publishedAt:'',preview:null,busy:'',made:null,label:''};
const base=()=>`${location.origin}${location.pathname}`;
const linkUrl=token=>`${base().replace(/[^/]*$/,'')}socio.html?t=${token}`;
const AUTO_KEY='sc.partner.autoPublish';

async function load(){
  const db=K.client(),company=K.companyId();
  if(!db||!company){S.status='offline';return}
  try{
    const [l,s]=await Promise.all([
      db.from('partner_links').select('id, token, label, created_at, revoked_at, last_seen_at, views').eq('company_id',company).order('created_at',{ascending:false}).range(0,99),
      db.from('partner_snapshots').select('published_at').eq('company_id',company).range(0,0)
    ]);
    if(l.error)throw l.error;if(s.error)throw s.error;
    S.links=l.data||[];S.publishedAt=s.data?.[0]?.published_at||'';S.status='ok';
  }catch(error){S.status=K.missing(error)?'missing':'error';if(S.status==='error')console.warn('[Socio]',error)}
}
// Resumen del mes en curso (usa los mismos números del Resultado del mes y del informe para banco o socio).
async function build(){
  const c=C();if(!c)return null;
  let b=null;
  try{
    const ui=window.MonthResultUI,pr=window.PartnerReportUI;
    if(ui&&pr){
      const m=K.today().slice(0,7);
      ui.state.month=m;
      await ui.load(m);
      const t0=Date.now();
      while(Date.now()-t0<15000){const first=window.MonthResultCalc?.shiftMonth(m,-11);if(!first||ui.state.data?.[first]?.ready)break;await new Promise(r=>setTimeout(r,300))}
      b=pr.model()?.b||null;
    }
  }catch(error){console.warn('[Socio] resumen',error)}
  return c.snapshot({b,company:window.AuthContext?.get?.()?.companyName||'',state:K.appState(),today:K.today()});
}
async function publish(quiet){
  const db=K.client(),company=K.companyId();
  if(!db||!company||S.status!=='ok')return false;
  S.busy='publish';if(!quiet)render();
  const data=await build();
  S.preview=data;
  let ok=false;
  try{
    const {data:at,error}=await db.rpc('partner_snapshot_publish',{p_company_id:company,p_data:data});
    if(error)throw error;
    S.publishedAt=at||new Date().toISOString();ok=true;
    try{localStorage.setItem(`${AUTO_KEY}.${company}`,String(Date.now()))}catch(_e){}
  }catch(error){console.warn('[Socio] publicar',error)}
  S.busy='';
  if(!quiet){render();K.toast(ok?'Listo: el socio ya ve lo más nuevo':'No se pudo actualizar. Revisa la conexión.')}
  return ok;
}
async function create(){
  const db=K.client(),company=K.companyId();if(!db||!company)return;
  S.busy='create';render();
  try{
    const {data,error}=await db.rpc('partner_link_create',{p_company_id:company,p_label:String(S.label||'').trim()});
    if(error)throw error;
    S.made=data;S.label='';
    await load();
    if(!S.publishedAt)await publish(true);
  }catch(error){K.toast(String(error?.message||'No se pudo crear el link.'))}
  S.busy='';render();
}
async function revoke(id){
  const db=K.client(),company=K.companyId();if(!db||!company)return;
  if(!confirm('¿Anular este link? La persona que lo tiene ya no podrá ver el resumen.'))return;
  try{const {error}=await db.rpc('partner_link_revoke',{p_company_id:company,p_id:id});if(error)throw error;await load();render();K.toast('Link anulado')}
  catch(error){K.toast(String(error?.message||'No se pudo anular.'))}
}
async function copy(text){try{await navigator.clipboard.writeText(text);K.toast('Link copiado')}catch(_e){K.toast('No se pudo copiar: mantén apretado el link para copiarlo.')}}
const waText=url=>`Te comparto el resumen de la estación (solo para mirar, se actualiza solo): ${url}`;

function render(){
  const root=K.$('socioRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const activos=S.links.filter(l=>!l.revoked_at);
  const head=`<div class="sx-head"><div><h1>Vista del socio</h1><p>Un link privado para que un socio mire cómo va la estación desde su celular, sin cuenta y sin poder cambiar nada. Ve el resultado del mes, los últimos 12 meses y el equipo del día (solo cantidades, sin nombres).</p></div>
    <div class="sx-acts">${S.status==='ok'?`<button type="button" class="btn" data-pv-publish ${S.busy?'disabled':''}>${K.svg('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>')}${S.busy==='publish'?'Actualizando…':'Actualizar ahora'}</button>`:''}</div></div>`;
  let body='';
  if(!S.status)body='<div class="sx-card"><div class="sx-empty">Cargando…</div></div>';
  else if(S.status==='missing')body='<p class="op-note op-warn">Los links del socio todavía no están activos (falta la migración 20270201120000_vista_socio.sql). Mientras tanto puedes mandarle el informe en PDF desde Resultado del mes → Informe para banco o socio.</p>';
  else if(S.status!=='ok')body='<p class="op-note op-warn">No se pudo conectar. Revisa internet y vuelve a abrir esta pantalla.</p>';
  else{
    body=`<div class="sx-card"><h3 class="pv-h">Links</h3>
      <div class="pv-nuevo"><input class="op-in" data-pv-label placeholder="¿Para quién? (ej.: Socio)" maxlength="120" value="${K.esc(S.label)}" aria-label="Para quién es el link">
        <button type="button" class="btn primary" data-pv-create ${S.busy?'disabled':''}>${S.busy==='create'?'Creando…':'Crear link'}</button></div>
      ${S.made?`<div class="pv-hecho"><b>Link listo.</b> Mándaselo solo a esa persona: quien tenga el link puede ver el resumen.<div class="pv-url"><input class="op-in pv-url-in" readonly value="${K.esc(linkUrl(S.made.token))}" aria-label="Link"><button type="button" class="btn" data-pv-copy="${K.esc(S.made.token)}">Copiar</button><button type="button" class="btn" data-pv-wa="${K.esc(S.made.token)}">WhatsApp</button></div></div>`:''}
      ${activos.length?`<table class="sx-table pv-links"><thead><tr><th>Para</th><th>Creado</th><th>Última visita</th><th></th></tr></thead><tbody>
        ${activos.map(l=>`<tr><td><b>${K.esc(l.label||'Sin nombre')}</b></td><td>${K.esc(K.dmy(l.created_at))}</td><td>${l.last_seen_at?`${K.esc(K.dmy(l.last_seen_at))} ${K.esc(K.hm(l.last_seen_at))} · ${l.views} ${l.views===1?'vez':'veces'}`:'Todavía no lo abre'}</td>
          <td class="pv-acc"><button type="button" class="btn small" data-pv-copy="${K.esc(l.token)}">Copiar</button><button type="button" class="btn small" data-pv-wa="${K.esc(l.token)}">WhatsApp</button><button type="button" class="btn small danger" data-pv-revoke="${K.esc(l.id)}">Anular</button></td></tr>`).join('')}
      </tbody></table>`:'<p class="op-note">Todavía no hay links. Crea uno y mándaselo por WhatsApp.</p>'}
      <p class="op-note">Última actualización del resumen: <b>${S.publishedAt?K.esc(C().fecha(S.publishedAt)):'nunca'}</b>. Se actualiza al abrir esta pantalla y una vez al día cuando entras a la app.</p></div>`;
  }
  const prev=S.preview?`<div class="sx-card"><h3 class="pv-h">Así lo ve el socio</h3><div class="pv-marco"><div class="pv">${C().render(S.preview)}</div></div></div>`:'';
  root.innerHTML=`<div class="sx op">${head}${body}${prev}</div>`;
}
async function openView(){
  await load();render();
  if(S.status==='ok'&&S.links.some(l=>!l.revoked_at))publish(true).then(render);
  else{S.preview=await build();render()}
}
K.view('socio',{
  render,
  open(){openView()},
  click(t){
    if(t.hasAttribute('data-pv-publish')){publish(false);return}
    if(t.hasAttribute('data-pv-create')){create();return}
    if(t.dataset.pvCopy){copy(linkUrl(t.dataset.pvCopy));return}
    if(t.dataset.pvWa){window.open(`https://wa.me/?text=${encodeURIComponent(waText(linkUrl(t.dataset.pvWa)))}`,'_blank','noopener');return}
    if(t.dataset.pvRevoke)revoke(t.dataset.pvRevoke);
  },
  input(t){if(t.matches('[data-pv-label]'))S.label=t.value}
});

// Una vez al día, al entrar a la app: si hay links activos, publica el resumen en segundo plano.
setTimeout(async()=>{
  try{
    if(!K.isAdmin())return;
    const company=K.companyId();if(!company)return;
    const last=Number(localStorage.getItem(`${AUTO_KEY}.${company}`)||0);
    if(Date.now()-last<20*3600*1000)return;
    await load();
    if(S.status==='ok'&&S.links.some(l=>!l.revoked_at))await publish(true);
  }catch(_e){}
},30000);
window.PartnerView={state:S,build,publish,load};
})();
