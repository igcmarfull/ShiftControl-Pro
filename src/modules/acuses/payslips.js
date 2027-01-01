/* Personas → Liquidaciones: registro de entrega y firma de las liquidaciones de sueldo de cada mes.
   - Entregada (fecha) y firma en papel: se marcan aquí (state.payslips[AAAA-MM][trabajadora]).
   - Confirmación en el portal: «Recibí mi liquidación» (aviso del portal dirigido a ella, sin tablas nuevas).
   Si el portal no está disponible, se sigue usando con la firma en papel. Cálculos en acuses-calc.js. */
(function(){
'use strict';
const K=window.OpsKit;
const C=()=>window.AcusesCalc;
const S={ym:'',items:null,loaded:'',busy:false,push:true};
const ym=()=>S.ym||C().mesAnterior(K.today());
const reg=()=>{const all=K.obj('payslips');const m=ym();if(!all[m]||typeof all[m]!=='object')all[m]={};return all[m]};
const when=iso=>iso?`${K.dmy(String(iso).slice(0,10))} ${K.hm(iso)}`:'';

async function cargar(force){
  if(!force&&S.loaded===ym())return;
  S.loaded=ym();
  S.items=await K.portal.items('notice');
  render();
}
function filas(){
  const c=C(),m=ym(),r=reg();
  return K.employees().slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es')).map(e=>{
    const it=S.items?.get(c.liqRef(m,e.id));
    const ack=(it?.acks||[]).find(a=>String(a.employee_id)===String(e.id))?.acked_at||'';
    return c.filaLiquidacion(e,r[e.id],ack);
  });
}
function render(){
  const root=K.$('liquidacionesRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const t=K.today(),m=ym();
  const months=[0,1,2,3,4,5,6,7,8,9,10,11].map(i=>{const d=new Date(`${t.slice(0,7)}-15T12:00:00`);d.setMonth(d.getMonth()-i);return `${d.getFullYear()}-${K.pad(d.getMonth()+1)}`});
  if(!months.includes(m))months.push(m);
  const fs=filas(),res=C().resumenLiquidaciones(fs);
  const sinPortal=S.loaded===m&&!S.items;
  const porEnviar=fs.filter(f=>!f.firmada&&!f.portal).length;
  const estado=f=>f.portal?K.chip(`Recibió ${when(f.portal)}`,'ok'):f.enviada?K.chip('Enviada, sin confirmar','warn'):K.chip('—');
  root.innerHTML=`<div class="sx op">
    <div class="sx-head"><div><h1>Liquidaciones</h1><p>Quién recibió y firmó su liquidación de sueldo cada mes. Marca la entrega y la firma en papel, o pídele que confirme en su portal «Recibí mi liquidación».</p></div>
      <div class="sx-acts"><select class="op-sel" data-ps-month aria-label="Mes">${K.opt(months.map(x=>[x,`Liquidación de ${K.monthLabel(x).toLowerCase()}`]),m)}</select></div></div>
    <div class="sx-kpis">${[
      K.kpi('Entregadas',`${res.entregadas} de ${res.total}`,res.total-res.entregadas?`faltan ${res.total-res.entregadas}`:'todas',res.entregadas===res.total&&res.total?'ok':'warn'),
      K.kpi('Firmadas o confirmadas',`${res.firmadas} de ${res.total}`,'en papel o en el portal',res.firmadas===res.total&&res.total?'ok':res.firmadas?'warn':''),
      K.kpi('Sin firmar',String(res.total-res.firmadas),res.pendientes.slice(0,3).map(K.esc).join(', ')+(res.pendientes.length>3?'…':'')||'nadie',res.total-res.firmadas?'bad':'ok')
    ].join('')}</div>
    ${sinPortal?'<p class="op-note op-warn">El portal no está disponible en este momento: la confirmación «Recibí mi liquidación» no se puede enviar. La entrega y la firma en papel se anotan igual.</p>':''}
    <div class="sx-card">
      <div class="ps-acts"><button type="button" class="btn" data-ps-todas ${res.entregadas===res.total?'disabled':''}>Marcar todas entregadas hoy</button>
        <button type="button" class="btn primary" data-ps-enviar ${S.busy||sinPortal||!porEnviar?'disabled':''}>${S.busy?'Enviando…':`Pedir confirmación en el portal (${porEnviar})`}</button>
        <label class="ps-push"><input type="checkbox" data-ps-push ${S.push?'checked':''}> Avisar al celular</label></div>
      <div class="ps-wrap"><table class="sx-table ps-t"><thead><tr><th>Trabajadora</th><th>Entregada</th><th>Firma en papel</th><th>Portal</th><th>Líquido (opcional)</th><th></th></tr></thead><tbody>
        ${fs.map(f=>`<tr data-ps-fila="${K.esc(f.employee.id)}">
          <td><b>${K.esc(f.employee.name)}</b></td>
          <td><input type="date" class="op-in" data-ps-ent="${K.esc(f.employee.id)}" value="${K.esc(f.entregada)}" aria-label="Fecha de entrega"></td>
          <td><label class="ps-chk"><input type="checkbox" data-ps-papel="${K.esc(f.employee.id)}" ${f.firmaPapel?'checked':''}> Firmó</label></td>
          <td>${estado(f)}</td>
          <td><input class="op-in ps-liq" inputmode="numeric" data-ps-liq="${K.esc(f.employee.id)}" value="${f.liquido===''?'':K.esc(K.money(f.liquido))}" placeholder="$"></td>
          <td>${f.portal||sinPortal?'':`<button type="button" class="btn small" data-ps-uno="${K.esc(f.employee.id)}" ${S.busy?'disabled':''}>${f.enviada?'Reenviar':'Enviar'}</button>`}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="op-note">El líquido es opcional: si lo anotas, aparece en el aviso del portal. La confirmación del portal queda con fecha y hora como comprobante de que la recibió; si tu contador pide la copia firmada en papel, márcala también.</p>
    </div></div>`;
}
const setReg=(id,patch)=>{const r=reg();r[id]={...(r[id]||{}),...patch};K.save()};
async function enviar(ids){
  const c=C(),m=ym();
  S.busy=true;render();
  let n=0,pushed=0;
  for(const id of ids){
    const e=K.empById(id);if(!e)continue;
    const itemId=await K.portal.save(c.avisoLiquidacion(e,m,reg()[id]?.liquido));
    if(itemId){n++;setReg(id,{enviada:new Date().toISOString()});if(S.push){const r=await K.push('notice',{itemId});if(r?.sent)pushed+=r.sent}}
  }
  S.items=await K.portal.items('notice');
  S.busy=false;render();
  K.toast(n?`Enviada a ${n} persona${n===1?'':'s'}${pushed?` · ${pushed} aviso${pushed===1?'':'s'} al celular`:''}`:'No se pudo enviar. Revisa la conexión.');
}
K.view('liquidaciones',{
  render:()=>{render();cargar()},
  open(){cargar(true)},
  click(t){
    if(t.hasAttribute('data-ps-todas')){const hoy=K.today();K.employees().forEach(e=>{if(!reg()[e.id]?.entregada)setReg(e.id,{entregada:hoy})});render();K.toast('Marcadas como entregadas hoy');return}
    if(t.hasAttribute('data-ps-enviar')){enviar(filas().filter(f=>!f.firmada&&!f.portal).map(f=>String(f.employee.id)));return}
    if(t.dataset.psUno)enviar([t.dataset.psUno]);
  },
  change(t){
    if(t.matches('[data-ps-month]')){S.ym=t.value;K.keep(render);cargar();return}
    if(t.matches('[data-ps-push]')){S.push=t.checked;return}
    if(t.dataset.psEnt!=null){setReg(t.dataset.psEnt,{entregada:t.value});K.keep(render);return}
    if(t.dataset.psPapel!=null){setReg(t.dataset.psPapel,{firmaPapel:t.checked,...(t.checked&&!reg()[t.dataset.psPapel]?.entregada?{entregada:K.today()}:{})});K.keep(render);return}
    if(t.dataset.psLiq!=null){const v=K.parseNum(t.value);setReg(t.dataset.psLiq,{liquido:v>0?Math.round(v):''});K.keep(render)}
  }
});
})();
