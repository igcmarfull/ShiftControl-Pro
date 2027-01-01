/* Planificación → Herramientas → «Confirmación del rol»: manda a cada trabajadora su rol del mes al portal y muestra
   quién confirmó que lo vio. Va como aviso del portal (sin tablas nuevas); si el portal no está disponible, lo dice y
   no cambia nada más. Cálculos en acuses-calc.js. */
(function(){
'use strict';
const K=()=>window.OpsKit;
const C=()=>window.AcusesCalc;
const S={ym:'',items:null,busy:false,push:true,cargando:false};
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const when=iso=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':`${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`};
const st=()=>window.ShiftControlState?.get?.()||{};
const horas=()=>{const s=st().settings||{};return {A:s.A||'23:00–07:00',B:s.B||'07:00–15:00',C:s.C||'15:00–23:00'}};

function modal(){
  let m=document.getElementById('rolConfirmModal');
  if(!m){
    m=document.createElement('div');m.className='modal';m.id='rolConfirmModal';
    m.innerHTML='<div class="modal-card rcf-card"><div class="modal-head"><h3>Confirmación del rol</h3><button class="close" type="button" data-rcf="cerrar">×</button></div><div id="rolConfirmBody"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click',onClick);
    m.addEventListener('change',e=>{if(e.target.dataset.rcf==='push')S.push=e.target.checked});
  }
  return m;
}
async function cargar(){
  S.cargando=true;render();
  S.items=K()?.portal?await K().portal.items('notice'):null;
  S.cargando=false;render();
}
function open(){
  const pm=document.getElementById('planMonth')?.value,py=document.getElementById('planYear')?.value;
  S.ym=py&&pm?`${py}-${pm}`:new Date().toISOString().slice(0,7);
  modal();
  if(typeof openModal==='function')openModal('rolConfirmModal');else modal().classList.add('open');
  cargar();
}
const ETQ={confirmado:['Confirmó','ok'],pendiente:['Enviado, sin confirmar','warn'],cambio:['Su rol cambió: reenviar','bad'],'sin-enviar':['Sin enviar',''],'sin-turnos':['Sin turnos este mes','']};
function filas(){
  const emps=(st().employees||[]).filter(e=>e&&e.active!==false);
  const orden={cambio:0,'sin-enviar':1,pendiente:2,confirmado:3,'sin-turnos':4};
  return C().estadoRol(emps,st().plans||[],S.ym,S.items).sort((a,b)=>orden[a.estado]-orden[b.estado]||String(a.employee.name).localeCompare(String(b.employee.name),'es'));
}
function render(){
  const body=document.getElementById('rolConfirmBody');if(!body)return;
  if(!C())return;
  const sinPortal=!S.cargando&&!S.items;
  const fs=filas(),conTurnos=fs.filter(f=>f.estado!=='sin-turnos');
  const ok=conTurnos.filter(f=>f.estado==='confirmado').length;
  const porEnviar=conTurnos.filter(f=>f.estado==='sin-enviar'||f.estado==='cambio').length;
  body.innerHTML=`
    <p class="muted rcf-txt">Cada trabajadora recibe en su portal sus turnos de <b>${esc(C().mesTexto(S.ym))}</b> y toca «Vi mi rol». Queda la fecha y hora. Si después cambias su rol, aparece «Su rol cambió» para reenviárselo.</p>
    ${S.cargando?'<p class="muted">Cargando confirmaciones…</p>':sinPortal?'<p class="rcf-aviso">El portal no está disponible en este momento (sin conexión o sin las tablas del portal). No se envió nada.</p>':''}
    ${conTurnos.length?'':'<p class="muted">Nadie tiene turnos en este mes. Arma o importa el rol primero.</p>'}<div class="rcf-res"><b>${ok} de ${conTurnos.length}</b> confirmaron${porEnviar?` · ${porEnviar} por enviar`:''}</div>
    <div class="pimp-tabla"><table><thead><tr><th>Trabajadora</th><th>Estado</th><th></th></tr></thead><tbody>
      ${conTurnos.map(f=>{const [t,tone]=ETQ[f.estado];const n=f.estado==='sin-turnos'?'':`<button type="button" class="btn small" data-rcf-uno="${esc(f.employee.id)}" ${S.busy||sinPortal||S.cargando?'disabled':''}>${f.estado==='sin-enviar'?'Enviar':'Reenviar'}</button>`;
        return `<tr data-rcf-fila="${esc(f.employee.id)}"><td><b>${esc(f.employee.name)}</b></td><td><span class="rcf-chip ${tone}">${t}</span>${f.at&&f.estado==='confirmado'?`<small>${esc(when(f.at))}</small>`:''}</td><td class="rcf-acc">${n}</td></tr>`}).join('')}
    </tbody></table></div>
    ${fs.length>conTurnos.length?`<p class="muted rcf-txt rcf-sin">Sin turnos en ${esc(C().mesTexto(S.ym))}: ${esc(fs.filter(f=>f.estado==='sin-turnos').map(f=>f.employee.name).join(', '))}.</p>`:''}
    <label class="rcf-push"><input type="checkbox" data-rcf="push" ${S.push?'checked':''}> Avisar también al celular</label>
    <p class="muted rcf-txt">Solo les llega a las que tienen cuenta en el portal.</p>
    <div class="actions pimp-acc"><button type="button" class="btn" data-rcf="cerrar">Cerrar</button>
      <button type="button" class="btn primary" data-rcf="todas" ${S.busy||sinPortal||S.cargando||!porEnviar?'disabled':''}>${S.busy?'Enviando…':`Enviar a las que faltan (${porEnviar})`}</button></div>`;
}
async function enviar(ids){
  const k=K(),c=C();if(!k||!c||!S.items)return;
  const emps=(st().employees||[]).filter(e=>ids.includes(String(e.id)));
  S.busy=true;render();
  let n=0,pushed=0;
  for(const e of emps){
    const item=c.avisoRol(e,st().plans||[],S.ym,horas());
    if(!item.body)continue;
    // archiva el rol anterior que se le había mandado ese mes
    for(const ref of c.refsViejas(S.items,S.ym,e.id,item.data.huella)){
      await k.portal.save({kind:'notice',ref,employee_id:String(e.id),title:`Rol anterior de ${c.mesTexto(S.ym)}`,body:'Este rol cambió. Revisa el más nuevo.',data:{tipo:'rol',mes:S.ym,anterior:true},ack_required:false,active:false});
    }
    const id=await k.portal.save(item);
    if(id){n++;if(S.push){const r=await k.push('notice',{itemId:id});if(r?.sent)pushed+=r.sent}}
  }
  S.items=await k.portal.items('notice');
  S.busy=false;render();
  if(typeof log==='function'&&n)log(`Envió el rol de ${c.mesTexto(S.ym)} al portal (${n} personas)`);
  if(typeof toast==='function')toast(n?`Rol enviado a ${n} persona${n===1?'':'s'}${pushed?` · ${pushed} aviso${pushed===1?'':'s'} al celular`:''}`:'No se pudo enviar. Revisa la conexión.');
}
function cerrar(){if(typeof closeModal==='function')closeModal('rolConfirmModal');else modal().classList.remove('open')}
function onClick(e){
  if(e.target.id==='rolConfirmModal')return cerrar();
  const b=e.target.closest('[data-rcf],[data-rcf-uno]');if(!b)return;
  if(b.dataset.rcf==='cerrar')cerrar();
  else if(b.dataset.rcf==='todas')enviar(filas().filter(f=>f.estado==='sin-enviar'||f.estado==='cambio').map(f=>String(f.employee.id)));
  else if(b.dataset.rcfUno)enviar([b.dataset.rcfUno]);
}
window.RolConfirm={open,state:S,render};
})();
