/* Vista del socio, página pública (socio.html?t=<token>): muestra el resumen que publica la administración.
   Sin cuenta y solo para mirar. Solo llama a partner_view (migración 20270201120000_vista_socio.sql). */
(function(){
'use strict';
const root=document.getElementById('pv');
const token=(new URLSearchParams(location.search).get('t')||'').trim().toLowerCase();
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function message(title,text){root.innerHTML=`<section class="pv-msg"><h1>${esc(title)}</h1><p>${esc(text)}</p></section>`}
async function start(){
  if(!/^[0-9a-f]{64}$/.test(token))return message('Link incompleto','Abre el link completo que te mandaron.');
  const cfg=window.SHIFTCONTROL_CONFIG;
  if(!cfg||!window.supabase?.createClient||!window.PartnerViewCalc)return message('No se pudo abrir','Revisa tu conexión y vuelve a abrir el link.');
  try{
    const db=window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const {data,error}=await db.rpc('partner_view',{p_token:token});
    if(error)throw error;
    if(data?.status==='revoked')return message('Este link ya no está disponible','Pide uno nuevo a quien te lo mandó.');
    if(data?.status!=='ok'||!data.data)return message('Todavía no hay un resumen','La administración aún no publica el resumen. Vuelve a abrir el link más tarde.');
    if(data.data.company)document.title=`Resumen · ${data.data.company}`;
    root.innerHTML=`<div class="pv">${window.PartnerViewCalc.render(data.data)}</div>`;
  }catch(e){
    const m=String(e?.message||'');
    if(/no es válido/i.test(m))return message('Este link no es válido','Revisa que hayas abierto el link completo.');
    message('No se pudo abrir',/fetch|network|Failed/i.test(m)?'No hay conexión. Revisa internet e inténtalo de nuevo.':'Inténtalo de nuevo en un rato.');
  }
}
start();
})();
