(function(){
'use strict';

/* Mis pendientes (solo administrador): la lista de cosas por hacer con fecha. Algunas llegan solas desde otros
   módulos (diferencia del camión, aceite usado al 80 %, uniformes sin stock, productos vencidos sin revisar).
   Salen en La semana y, si está activo el aviso, llega uno al celular a las 08:00 (notify, evento «day»).
   Guarda en state.todos y state.todoDone. Cálculos en todos-calc.js. */

const K=window.OpsKit;
const C=()=>window.TodosCalc;
const S={date:''};

/* Pendientes automáticos de los otros módulos (cada uno se calcula solo si su módulo está cargado). */
function autoItems(st,t){
  const tol=window.TankModule?.tolerance?.()||0.5;
  const src=[
    ()=>window.ReceptionCalc?.todoItems?.(st,t,tol),
    ()=>window.WasteCalc?.todoItems?.(st,t),
    ()=>window.UniformsCalc?.todoItems?.(st,t),
    ()=>window.ShrinkCalc?.todoItems?.(st,t)
  ];
  return src.flatMap(f=>{try{return f()||[]}catch(_e){return []}});
}
/* Para La semana: abiertos con fecha (los automáticos con la de hoy). */
function forWeek(){
  const st=K.appState()||{},t=K.today();
  if(!C())return [];
  return C().open(st,autoItems(st,t),t).map(x=>({title:x.text,date:x.date,detail:x.detail,view:x.view||'pendientes',late:x.late}));
}

const GLABEL={overdue:'Atrasados',today:'',week:'Esta semana',later:'Más adelante'};
function row(x){
  const when=x.group==='overdue'?`era para el ${K.wdm(x.date)}`:x.group==='week'||x.group==='later'?(x.date?K.wdm(x.date):'sin fecha'):'';
  const meta=[when,x.detail].filter(Boolean).join(' · ');
  return `<div class="op-todo ${x.group}"><div><b>${K.esc(x.text)}</b>${meta?`<small>${K.esc(meta)}</small>`:''}</div>
    <div class="op-todo-r">${x.late?K.chip(`${x.late} día${x.late===1?'':'s'}`,'bad'):''}${x.tag?`<button type="button" class="op-tag" data-td-go="${K.esc(x.view)}">${K.esc(x.tag)}</button>`:''}
    <button type="button" class="btn" data-td-done="${K.esc(x.key)}">${K.svg(K.ICON.ok)}Hecho</button></div></div>`;
}
function render(){
  const root=K.$('pendientesRoot');if(!root)return;
  if(!K.isAdmin()||!C())return K.adminOnly(root);
  const st=K.appState()||{},t=K.today();
  const groups=C().groups(st,autoItems(st,t),t);
  const wd=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'][new Date(`${t}T12:00:00`).getDay()];
  const body=groups.length?groups.map(g=>`<div class="op-tg"><h4 class="${g.key}">${K.esc(g.key==='today'?`Hoy · ${wd} ${Number(t.slice(8,10))}`:GLABEL[g.key])}</h4>${g.items.map(row).join('')}</div>`).join('')
    :`<div class="sx-empty"><span class="sx-ico ok">${K.svg(K.ICON.ok)}</span><b>Nada pendiente</b>Agrega lo que tengas que hacer con su fecha: sale en La semana y te avisa el día que toca.</div>`;
  const done=C().recentDone(st,t).slice(0,6);
  const doneHtml=done.length?`<div class="op-tg"><h4>Hechos esta semana</h4>${done.map(d=>`<div class="op-todo done"><div><b>${K.esc(d.text)}</b><small>hecho ${K.esc(K.wdm(d.doneAt))} ${K.esc(K.hm(d.doneAt))}</small></div><div class="op-todo-r"><button type="button" class="btn" data-td-undo="${K.esc(d.id)}">Deshacer</button></div></div>`).join('')}</div>`:'';
  root.innerHTML=`<div class="sx op">
    <div class="sx-head"><div><h1>Mis pendientes</h1><p>Tu lista de cosas por hacer con fecha. Salen en La semana y algunas llegan solas desde otros módulos.</p></div></div>
    <div class="sx-card"><form class="op-add" data-td-form><input id="tdText" maxlength="200" placeholder="Agregar pendiente… (ej.: llamar al técnico del compresor)" aria-label="Nuevo pendiente" autocomplete="off">
      <input type="date" id="tdDate" value="${K.esc(S.date||t)}" aria-label="Fecha"><button type="submit" class="btn primary">${K.svg(K.ICON.plus)}Agregar</button></form>
      ${body}${doneHtml}</div>
    <p class="op-note">Los que llegan de otros módulos (Recepción del camión, Residuos, Uniformes, Vencimientos y mermas) desaparecen al marcarlos hechos. Con el aviso «Mis pendientes» activo en Avisos al celular, a las 08:00 te llega «Hoy tienes N pendientes» con los que anotaste aquí.</p></div>`;
}
function add(){
  const text=String(K.$('tdText')?.value||'').trim(),date=K.$('tdDate')?.value||'';
  if(!text){K.$('tdText')?.focus();return}
  K.list('todos').push({id:K.newId('td'),text,date,createdAt:new Date().toISOString(),by:K.who()});
  S.date=date;K.save();render();
  setTimeout(()=>K.$('tdText')?.focus(),0);
}
function done(key){
  const st=K.appState();if(!st)return;
  if(key.startsWith('own:')){const x=K.list('todos').find(t=>`own:${t.id}`===key);if(x)x.doneAt=new Date().toISOString()}
  else{K.obj('todoDone')[key]=K.today()}
  K.save();render();K.toast('Listo');
}
K.view('pendientes',{
  render,
  click(t){
    if(t.dataset.tdDone){done(t.dataset.tdDone);return}
    if(t.dataset.tdUndo){const x=K.list('todos').find(d=>d.id===t.dataset.tdUndo);if(x){delete x.doneAt;K.save();render()}return}
    if(t.dataset.tdGo){K.go(t.dataset.tdGo);return}
  },
  key(t,event){if(event.key==='Enter'&&(t.id==='tdText'||t.id==='tdDate')){event.preventDefault();add()}}
});
document.addEventListener('submit',event=>{if(event.target.matches?.('[data-td-form]')){event.preventDefault();add()}});
window.TodosUI={render,autoItems,forWeek};
})();
