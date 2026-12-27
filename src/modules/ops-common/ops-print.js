/* Imprimir o guardar en PDF hojas A4 hechas en HTML (Gestión de personas, Para el contador, Reuniones).
   Usa el mismo portal de impresión que el resto de la app (#printPortal, body.print-monthly).
   OpsPrint.pages(título, [htmlHoja, …]): cada hoja va en <section class="opp-page">. El título es el nombre del PDF. */
(function(){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function pages(title,list){
  let portal=document.getElementById('printPortal');
  if(!portal){portal=document.createElement('div');portal.id='printPortal';portal.setAttribute('aria-hidden','true');document.body.appendChild(portal)}
  let sheet=document.getElementById('monthlyPrintSheet');
  if(!sheet){sheet=document.createElement('div');sheet.id='monthlyPrintSheet';sheet.className='report-print-sheet';portal.appendChild(sheet)}
  sheet.innerHTML=(list||[]).map(h=>`<section class="opp-page">${h}</section>`).join('');
  const old=document.title;
  document.body.classList.remove('print-operational','print-accounting','print-payroll');
  document.body.classList.add('print-monthly');
  document.title=title;
  const done=()=>{document.body.classList.remove('print-monthly');document.title=old;window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);
  window.print();
}
// Encabezado común: empresa, título y fecha.
function head(title,sub){
  const st=window.OpsKit?.appState?.()||{};
  const co=st.settings?.company||'';
  return `<header class="opp-head"><div><small>${esc(co)}</small><h1>${esc(title)}</h1>${sub?`<p>${esc(sub)}</p>`:''}</div></header>`;
}
window.OpsPrint={pages,head,esc};
})();
