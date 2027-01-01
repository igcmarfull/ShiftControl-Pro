/* Vista para un socio, solo para mirar: arma el resumen que se publica (sin datos sueltos de personas) y lo dibuja.
   Lo usan la pantalla de administración (vista previa) y la página pública socio.html. Sin DOM ni red.
   - snapshot({b, company, state, today, now}): b = PartnerReportCalc.build(...) del mes en curso.
   - render(data): HTML del resumen (todo escapado). */
(function(root){
'use strict';

const MESES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const CORTO=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const nz=v=>v===null||v===undefined||v===''?null:num(v);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>(num(v)<0?'−$':'$')+Math.round(Math.abs(num(v))).toLocaleString('es-CL');
const int=v=>Math.round(num(v)).toLocaleString('es-CL');
const mes=ym=>`${MESES[Number(String(ym).slice(5,7))-1]||''} ${String(ym).slice(0,4)}`;
const pad=n=>String(n).padStart(2,'0');
const WORK=['A','B','C'];
const AUS={L:'Licencia',Licencia:'Licencia',V:'Vacaciones',Vacaciones:'Vacaciones',P:'Permiso',Permiso:'Permiso',X:'Ausencia',Ausente:'Ausencia'};

// Equipo: cuántas están activas, quiénes trabajan hoy y cuántas faltan por licencia o vacaciones (solo cantidades).
function team(state,today){
  const emps=(state?.employees||[]).filter(e=>e&&e.active!==false&&String(e.active)!=='false');
  const ids=new Set(emps.map(e=>String(e.id)));
  const plans=(state?.plans||[]).filter(p=>p&&ids.has(String(p.employeeId)));
  const hoy=plans.filter(p=>p.date===today);
  const aus={};
  hoy.forEach(p=>{const t=AUS[p.code];if(t)aus[t]=(aus[t]||0)+1});
  const ym=String(today).slice(0,7);
  const delMes=plans.filter(p=>String(p.date).slice(0,7)===ym&&WORK.includes(p.code));
  return {active:emps.length,working:hoy.filter(p=>WORK.includes(p.code)).length,absent:aus,
    shiftsMonth:delMes.length,shiftsDone:delMes.filter(p=>p.date<=today).length};
}
const pickSt=s=>s?{sales:nz(s.sales),fuel:nz(s.fuel),purchases:nz(s.purchases),people:nz(s.people),operations:nz(s.operations),taxes:nz(s.taxes),
  income:num(s.income),gross:num(s.gross),result:num(s.result),resultPct:s.resultPct??null}:null;

function snapshot({b,company='',state=null,today='',now=new Date().toISOString()}={}){
  const out={v:1,company:String(company||'').slice(0,120),generatedAt:now,today,month:b?.month||String(today).slice(0,7)};
  if(b){
    out.statement=pickSt(b.statement);
    out.prevStatement=pickSt(b.prevStatement);
    out.months=(b.months||[]).slice(-12).map(m=>({month:m.month,income:m.hasData?num(m.income):null,result:m.hasData?num(m.result):null,liters:m.liters>0?num(m.liters):null}));
    out.highlights=(b.highlights||[]).filter(h=>h.key!=='capacity').slice(0,6).map(h=>({tone:h.tone||'',text:String(h.text||'').slice(0,300)}));
    out.liters=b.liters>0?num(b.liters):null;
  }
  if(state)out.team=team(state,today);
  return out;
}

/* ---------------------------------------------------------------- dibujo */
function barras(months,key,titulo,color){
  const vals=months.map(m=>m[key]);
  const nums=vals.filter(v=>v!==null);
  if(!nums.length||nums.every(v=>v===0))return `<div class="pv-graf"><h3>${esc(titulo)}</h3><p class="pv-vacio">Sin datos todavía.</p></div>`;
  const max=Math.max(0,...nums),min=Math.min(0,...nums),span=max-min||1;
  const cero=max/span*100;
  return `<div class="pv-graf"><h3>${esc(titulo)}</h3><div class="pv-barras" role="img" aria-label="${esc(titulo)} de los últimos 12 meses">
    ${months.map((m,i)=>{const v=vals[i];const h=v===null?0:Math.abs(v)/span*100;const neg=v!==null&&v<0;
      return `<div class="pv-col" title="${esc(`${mes(m.month)}: ${v===null?'sin datos':money(v)}`)}"><div class="pv-area"><i class="pv-bar${neg?' neg':''}" style="${neg?`top:${cero.toFixed(1)}%`:`bottom:${(100-cero).toFixed(1)}%`};height:${Math.max(v===null?0:1.5,h).toFixed(1)}%;${neg?'':`background:${color}`}"></i></div><span>${CORTO[Number(m.month.slice(5,7))-1]}</span></div>`}).join('')}
  </div></div>`;
}
function fila(label,now,prev,strong){
  if(now===null&&(prev===null||prev===undefined))return '';
  return `<tr${strong?' class="pv-fuerte"':''}><th>${esc(label)}</th><td>${now===null?'—':money(now)}</td><td>${prev===null||prev===undefined?'—':money(prev)}</td></tr>`;
}
function render(d){
  if(!d||typeof d!=='object')return '<p class="pv-vacio">Todavía no hay un resumen publicado.</p>';
  const st=d.statement,pv=d.prevStatement||{};
  const out=[];
  out.push(`<header class="pv-cab"><small>Solo para mirar</small><h1>${esc(d.company||'Resumen de la estación')}</h1>
    <p>Actualizado el ${esc(fecha(d.generatedAt))}</p></header>`);
  if(st){
    const r=st.result;
    out.push(`<section class="pv-kpis">
      <div class="pv-kpi"><small>Ingresos de ${esc(mes(d.month))}</small><b>${money(st.income)}</b><span>${pv.income!==undefined?`mes anterior ${money(pv.income)}`:'en curso'}</span></div>
      <div class="pv-kpi ${r>=0?'ok':'bad'}"><small>Resultado</small><b>${money(r)}</b><span>${st.resultPct!==null&&st.resultPct!==undefined?`${Math.round(st.resultPct*100)} % de lo que entró`:'—'}</span></div>
      ${d.liters?`<div class="pv-kpi"><small>Litros vendidos</small><b>${int(d.liters)} L</b><span>en el mes</span></div>`:''}
    </section>`);
    if(d.highlights?.length)out.push(`<section class="pv-card"><h2>Lo principal</h2><ul class="pv-frases">${d.highlights.map(h=>`<li class="${esc(h.tone)}">${esc(h.text)}</li>`).join('')}</ul></section>`);
    out.push(`<section class="pv-card"><h2>Estado de resultados</h2><p class="pv-nota">${esc(mes(d.month))}${String(d.today||'').slice(0,7)===d.month?' (mes en curso, hasta hoy)':''} contra el mes anterior. Montos con IVA.</p>
      <table class="pv-tabla"><thead><tr><th></th><th>${esc(mes(d.month))}</th><th>Mes anterior</th></tr></thead><tbody>
      ${fila('Ventas de la tienda',st.sales,pv.sales)}${fila('Comisión de combustible',st.fuel,pv.fuel)}${fila('Ingresos',st.income,pv.income,true)}
      ${fila('Compras de la tienda',st.purchases,pv.purchases)}${fila('Personal',st.people,pv.people)}${fila('Gastos de operación',st.operations,pv.operations)}${fila('Impuestos',st.taxes,pv.taxes)}
      ${fila('Resultado',st.result,pv.result,true)}</tbody></table></section>`);
  }
  if(d.months?.length)out.push(`<section class="pv-card pv-dos">${barras(d.months,'income','Ingresos por mes','#2f6fe0')}${barras(d.months,'result','Resultado por mes','#1f9d6b')}</section>`);
  if(d.team){
    const t=d.team,aus=Object.entries(t.absent||{});
    out.push(`<section class="pv-card"><h2>Equipo</h2><div class="pv-kpis pv-min">
      <div class="pv-kpi"><small>Personas activas</small><b>${int(t.active)}</b></div>
      <div class="pv-kpi"><small>Trabajando hoy</small><b>${int(t.working)}</b><span>${aus.length?esc(aus.map(([k,n])=>`${n} con ${k.toLowerCase()}`).join(' · ')):'nadie con licencia ni vacaciones'}</span></div>
      <div class="pv-kpi"><small>Turnos del mes</small><b>${int(t.shiftsDone)} de ${int(t.shiftsMonth)}</b><span>hechos hasta hoy</span></div></div></section>`);
  }
  out.push('<p class="pv-pie">Este resumen lo publica la administración. No muestra datos personales y no permite cambiar nada.</p>');
  return out.join('');
}
function fecha(iso){const d=new Date(iso);if(Number.isNaN(d.getTime()))return '—';return `${pad(d.getDate())}-${pad(d.getMonth()+1)}-${d.getFullYear()} a las ${pad(d.getHours())}:${pad(d.getMinutes())}`}

const api={snapshot,team,render,fecha};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.PartnerViewCalc=api;
})(typeof window!=='undefined'?window:globalThis);
