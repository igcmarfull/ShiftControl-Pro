(function(){
'use strict';

/* Piezas compartidas por las pantallas de operación (Mis pendientes, Recepción del camión, Residuos y derrames,
   Vencimientos y mermas, Producción del día, Uniformes, Comunicados, Inducción y capacitaciones, Anticipos y
   préstamos): formato, guardado del estado, ventana modal, montaje de la vista y los avisos del portal.
   Los avisos del portal usan la migración 20270102120000_portal_operacion.sql. Sin ella, `portal.status` queda en
   'missing' y cada pantalla sigue funcionando solo con lo que guarda la app (sin firma ni registros del celular). */

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const pad=n=>String(n).padStart(2,'0');
const isoOf=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const today=()=>isoOf(new Date());
function addDays(iso,n){const d=new Date(`${iso}T12:00:00`);d.setDate(d.getDate()+n);return isoOf(d)}
const dmy=iso=>String(iso||'').slice(0,10).split('-').reverse().join('-');
const dm=iso=>{const s=String(iso||'');return s.length>=10?`${s.slice(8,10)}-${s.slice(5,7)}`:''};
const WD=['dom','lun','mar','mié','jue','vie','sáb'];
const wdm=iso=>iso?`${WD[new Date(`${String(iso).slice(0,10)}T12:00:00`).getDay()]} ${dm(iso)}`:'';
const hm=iso=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':`${pad(d.getHours())}:${pad(d.getMinutes())}`};
const money=v=>`$${Math.round(Number(v)||0).toLocaleString('es-CL')}`;
const num=(v,dec=0)=>(Number(v)||0).toLocaleString('es-CL',{maximumFractionDigits:dec,minimumFractionDigits:0});
const parseNum=v=>{const s=String(v??'').trim().replace(/\$|\s/g,'');if(!s)return NaN;const n=Number(/,\d{1,2}$/.test(s)?s.replace(/\./g,'').replace(',','.'):s.replace(/[.,](?=\d{3}\b)/g,''));return n};
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const monthLabel=ym=>`${MONTHS[Number(String(ym).slice(5,7))-1]||''} ${String(ym).slice(0,4)}`;
const appState=()=>window.ShiftControlState?.get?.()||null;
const role=()=>window.ShiftControlPermissions?.getRole?.()||'';
const isAdmin=()=>role()==='ADMIN';
const save=()=>{window.ShiftControlState?.save?.();window.snapshot?.()};
const toast=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const who=()=>{try{return (typeof window.authenticatedDisplayName==='function'&&window.authenticatedDisplayName())||window.AuthContext?.get?.()?.displayName||'Administración'}catch(_e){return 'Administración'}};
const newId=(p='op')=>crypto.randomUUID?crypto.randomUUID():`${p}-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
const client=()=>window.ShiftControlAuth?.getClient?.()||null;
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const missing=error=>['PGRST202','PGRST205','42P01','42883'].includes(error?.code)||/could not find|does not exist|schema cache/i.test(String(error?.message||''));
const svg=path=>`<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICON={
  plus:'<path d="M12 5v14M5 12h14"/>',ok:'<path d="m5 12 5 5 9-10"/>',x:'<path d="M6 6l12 12M18 6 6 18"/>',
  doc:'<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>',bell:'<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  alert:'<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',truck:'<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  drop:'<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',send:'<path d="M4 12 20 4l-6 16-3-7z"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  box:'<path d="M3 7.5 12 3l9 4.5-9 4.5z"/><path d="M3 7.5V17l9 4.5 9-4.5V7.5M12 12v9.5"/>',edit:'<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',cam:'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'
};
const employees=()=>((appState()||{}).employees||[]).filter(e=>e&&e.active!==false&&String(e.active)!=='false');
const empById=id=>((appState()||{}).employees||[]).find(e=>String(e?.id)===String(id))||null;
const nameOf=id=>empById(id)?.name||'Trabajadora';
const areaOf=e=>/tienda/i.test(String(e?.area||''))?'Tienda':'Isla';
const opt=(pairs,cur)=>pairs.map(([v,l])=>`<option value="${esc(v)}"${String(v)===String(cur??'')?' selected':''}>${esc(l)}</option>`).join('');
const empOptions=(cur,{blank='Elige…',area=''}={})=>`${blank!==null?`<option value="">${esc(blank)}</option>`:''}${employees().filter(e=>!area||areaOf(e)===area).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es')).map(e=>`<option value="${esc(e.id)}"${String(e.id)===String(cur??'')?' selected':''}>${esc(e.name)}</option>`).join('')}`;
const kpi=(label,value,note,tone='')=>`<div class="sx-kpi ${tone}"><small>${esc(label)}</small><b>${value}</b><span>${note}</span></div>`;
const chip=(text,tone='')=>`<span class="sx-chip ${tone}">${esc(text)}</span>`;
const plural=(n,one,many)=>`${num(n)} ${n===1?one:many}`;

/* ------------------------------------------------------------ ventana modal */
function modal(html,{wide=false,label=''}={}){
  let ov=document.querySelector('.op-ov');
  if(!html){ov?.remove();return null}
  if(!ov){ov=document.createElement('div');ov.className='sx-ov op-ov';document.body.appendChild(ov)}
  ov.innerHTML=`<div class="sx-mod op-mod${wide?' wide':''}" role="dialog" aria-modal="true" aria-label="${esc(label)}">${html}</div>`;
  return ov;
}
const closeModal=()=>modal(null);
const modalOpen=()=>Boolean(document.querySelector('.op-ov'));

/* Sube un archivo al bucket de evidencia (carpeta permitida para administración). */
async function upload(file,folder){
  if(!file)return null;
  if(typeof window.uploadEvidenceFile!=='function')throw new Error('No se pueden subir archivos en este momento.');
  const out=await window.uploadEvidenceFile(file,`maintenance/${folder}/${today().slice(0,4)}`);
  return out?.path?{path:out.path,name:out.name||file.name}:null;
}
const openFile=path=>{if(path&&typeof window.openEvidenceFile==='function')window.openEvidenceFile(path)};

/* ------------------------------------------------------------ montaje de una vista
   view(id, {render, click(t,event), input(t,event), change(t,event)}): pinta al abrir la pestaña y en cada renderAll
   (si no hay una ventana abierta). Los clics dentro de la sección y de la ventana modal llegan a `click`. */
const VIEWS=new Map();
function view(id,hooks){
  VIEWS.set(id,hooks);
  const start=()=>{
    const section=$(id);
    if(!section||section.dataset.opReady)return;
    section.dataset.opReady='1';
    const paint=()=>{try{if(section.classList.contains('active'))hooks.render()}catch(error){console.error(`[${id}]`,error)}};
    let was=false;
    const sync=()=>{const active=section.classList.contains('active');if(active&&!was){paint();hooks.open?.()}was=active};
    new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['class']});
    sync();
    const previous=window.renderAll;
    if(typeof previous==='function'){
      const wrapped=function(){const out=previous.apply(this,arguments);if(!modalOpen()&&(!section.contains(document.activeElement)||document.activeElement===document.body))paint();return out};
      window.renderAll=wrapped;
    }
    section.addEventListener('click',event=>{const t=event.target.closest('button,[data-op-click]');if(t)hooks.click?.(t,event)});
    section.addEventListener('input',event=>hooks.input?.(event.target,event));
    section.addEventListener('change',event=>hooks.change?.(event.target,event));
    section.addEventListener('keydown',event=>hooks.key?.(event.target,event));
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
}
const activeView=()=>[...VIEWS.keys()].find(id=>$(id)?.classList.contains('active'))||null;
// Los clics de la ventana modal van a la vista abierta.
document.addEventListener('click',event=>{
  const ov=event.target.closest('.op-ov');if(!ov)return;
  if(event.target===ov){closeModal();return}
  const t=event.target.closest('button');if(!t)return;
  if(t.hasAttribute('data-op-close')){closeModal();return}
  const id=activeView();const h=id&&VIEWS.get(id);
  if(h?.modalClick)h.modalClick(t,event);
});
document.addEventListener('input',event=>{const ov=event.target.closest?.('.op-ov');if(!ov)return;const id=activeView();VIEWS.get(id)?.modalInput?.(event.target,event)});
document.addEventListener('change',event=>{const ov=event.target.closest?.('.op-ov');if(!ov)return;const id=activeView();VIEWS.get(id)?.modalChange?.(event.target,event)});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&modalOpen())closeModal()});
/* Vuelve a pintar sin perder el campo donde se estaba escribiendo (por su data-k). */
function keep(render){
  setTimeout(()=>{
    const a=document.activeElement,k=a?.dataset?.k;
    let pos=null;try{pos=a&&'selectionStart' in a?a.selectionStart:null}catch(_e){}
    render();
    if(k){const el=document.querySelector(`[data-k="${CSS.escape(k)}"]`);if(el){el.focus();try{if(pos!==null)el.setSelectionRange(pos,pos)}catch(_e){}}}
  },0);
}
const rerender=()=>{const id=activeView();if(id)try{VIEWS.get(id).render()}catch(error){console.error(error)}};

/* ------------------------------------------------------------ avisos del portal */
const portal={
  status:'unknown',
  async save(item){
    const db=client(),company=companyId();
    if(!db||!company||this.status==='missing')return null;
    try{
      const {data,error}=await db.rpc('portal_item_save',{p_company_id:company,p_item:{author:who(),...item}});
      if(error)throw error;
      this.status='ok';return data||null;
    }catch(error){
      if(missing(error)){this.status='missing';return null}
      console.warn('[Portal]',error);return null;
    }
  },
  // Avisos de un tipo con sus confirmaciones: Map ref → {id, active, acks:[{employee_id, employee_name, acked_at}]}
  async items(kind){
    const db=client(),company=companyId();
    if(!db||!company||this.status==='missing')return null;
    try{
      const {data,error}=await db.from('portal_items').select('id, ref, active, created_at, portal_acks(employee_id, employee_name, acked_at)').eq('company_id',company).eq('kind',kind).order('created_at',{ascending:false}).range(0,999);
      if(error)throw error;
      this.status='ok';
      return new Map((data||[]).map(r=>[String(r.ref||r.id),{id:r.id,active:r.active,acks:r.portal_acks||[]}]));
    }catch(error){
      if(missing(error)){this.status='missing';return null}
      console.warn('[Portal]',error);return null;
    }
  },
  async reports(kind){
    const db=client(),company=companyId();
    if(!db||!company||this.status==='missing')return [];
    try{
      const {data,error}=await db.from('portal_reports').select('id, kind, employee_id, employee_name, data, created_at').eq('company_id',company).eq('kind',kind).is('handled_at',null).order('created_at').range(0,499);
      if(error)throw error;
      this.status='ok';return data||[];
    }catch(error){
      if(missing(error))this.status='missing';else console.warn('[Portal]',error);
      return [];
    }
  },
  async handle(ids){
    const db=client(),company=companyId();
    if(!db||!company||!ids?.length)return;
    try{await db.rpc('portal_report_handle',{p_company_id:company,p_ids:ids})}catch(_e){}
  },
  note(){return this.status==='missing'?'<p class="op-note op-warn">El portal todavía no tiene activa esta parte (falta la migración 20270102120000). Todo lo demás funciona igual; las firmas se marcan a mano.</p>':''}
};

const push=(event,payload)=>{try{return window.ShiftControlPush?.send?.(event,payload)||Promise.resolve(null)}catch(_e){return Promise.resolve(null)}};
const go=viewId=>{if(typeof window.showView==='function'&&$(viewId))window.showView(viewId)};
const list=(key)=>{const s=appState();if(!s)return [];if(!Array.isArray(s[key]))s[key]=[];return s[key]};
const obj=(key,def={})=>{const s=appState();if(!s)return def;if(!s[key]||typeof s[key]!=='object'||Array.isArray(s[key]))s[key]=def;return s[key]};
const adminOnly=root=>{root.innerHTML='<div class="sx"><div class="sx-card"><div class="sx-empty">Solo administración.</div></div></div>'};

window.OpsKit={$,esc,pad,today,addDays,dmy,dm,wdm,hm,money,num,parseNum,MONTHS,monthLabel,appState,role,isAdmin,save,toast,who,newId,client,companyId,
  missing,svg,ICON,employees,empById,nameOf,areaOf,opt,empOptions,kpi,chip,plural,modal,closeModal,modalOpen,upload,openFile,view,rerender,keep,portal,push,go,list,obj,adminOnly};
})();
