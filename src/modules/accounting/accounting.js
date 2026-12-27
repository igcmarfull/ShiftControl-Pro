/* Para el contador (solo administración), vista «contador». Cuatro pestañas:
   1. F29 y libros: resumen del F29 estimado del mes (débito, crédito, IVA, PPM) y Excel con Resumen F29, Libro de
      ventas y Libro de compras. Por factura se puede corregir neto, IVA y exento y marcar si da crédito.
   2. Año contra año: el mes contra el mismo mes del año anterior.
   3. Distribuidora: informe del mes para la distribuidora de combustible (litros por día, comisión, reclamos,
      auditorías y lo que dice su resumen de efectivo). Para imprimir.
   4. Informe anual: los 12 meses del Resultado del mes, totales y personas. Para la declaración de renta o los
      socios. Para imprimir.
   Los datos del servidor (ventas de la tienda, litros, efectivo de la distribuidora) se leen al abrir; si alguna
   tabla no está, se informa como «falta» y lo demás funciona. Cálculos en accounting-calc.js. */
(function(){
'use strict';

const K=window.OpsKit;
const A=()=>window.AccountingCalc;
const P=()=>window.OpsPrint;
const TABS=[['f29','F29 y libros'],['yoy','Año contra año'],['dist','Distribuidora'],['anual','Informe anual']];
const S={tab:'f29',month:null,year:null,cache:{},loading:{},busy:false,msg:'',form:null};
const st=()=>K.appState()||{};
const esc=v=>K.esc(v);
const money=v=>v==null?'—':K.money(v);
const pad=n=>String(n).padStart(2,'0');
const prevMonth=m=>A().monthAdd(m,-1);
const defaultMonth=()=>prevMonth(K.today().slice(0,7));
const bounds=m=>({from:`${m}-01`,to:`${m}-${pad(A().lastDay(m))}`});
const label=m=>{const s=K.monthLabel(m);return s.charAt(0).toUpperCase()+s.slice(1)};
const settings=()=>K.obj('settings');
const distName=()=>String(settings().distributorName||'').trim()||'la distribuidora';

/* ------------------------------------------------------------ datos del servidor */
async function pages(build){
  const PAGE=1000,out=[];
  for(let start=0,guard=0;guard<400;guard++,start+=PAGE){
    const {data,error}=await build().range(start,start+PAGE-1);
    if(error)throw error;
    out.push(...(data||[]));
    if(!data||data.length<PAGE)break;
  }
  return out;
}
// Ventas de la tienda por día entre dos fechas: {día: total con IVA} | null (sin conexión o sin tabla).
async function salesDays(from,to){
  const db=K.client(),company=K.companyId();if(!db||!company)return null;
  try{
    const rows=await pages(()=>db.from('sales_history').select('sold_on, amount').eq('company_id',company).gte('sold_on',from).lte('sold_on',to).order('sold_on'));
    const out={};rows.forEach(r=>{const d=String(r.sold_on).slice(0,10);out[d]=(out[d]||0)+(Number(r.amount)||0)});
    return out;
  }catch(e){console.warn('[Contador] ventas',e?.message||e);return null}
}
async function fuelData(from,to){
  const db=K.client(),company=K.companyId(),F=window.FuelCalc;if(!db||!company||!F)return null;
  try{
    const [c,rows]=await Promise.all([db.from('fuel_contract').select('*').eq('company_id',company).maybeSingle(),
      pages(()=>db.from('fuel_sales').select('sold_on, retail_l, flota_l, kerosene_l').eq('company_id',company).gte('sold_on',from).lte('sold_on',to).order('sold_on'))]);
    return {contract:c.error?null:(c.data||{...F.DEFAULT_CONTRACT}),rows};
  }catch(e){console.warn('[Contador] combustible',e?.message||e);return null}
}
async function aramcoDays(m){
  const db=K.client(),company=K.companyId();if(!db||!company)return [];
  const b=bounds(m);
  try{
    const {data:imps,error}=await db.from('cash_imports').select('id, created_at').eq('company_id',company).eq('kind','aramco').is('voided_at',null)
      .lte('period_from',b.to).gte('period_to',b.from).order('created_at',{ascending:false}).limit(100);
    if(error||!imps?.length)return [];
    const rank=Object.fromEntries(imps.map((i,k)=>[i.id,k]));
    const rows=await pages(()=>db.from('cash_aramco_days').select('import_id, day, venta_consignada, venta_electronica, venta_efectivo, efectivo_depositado, deuda_efectivo').eq('company_id',company)
      .in('import_id',imps.map(i=>i.id)).gte('day',b.from).lte('day',b.to).order('day'));
    const by={};rows.forEach(r=>{const cur=by[r.day];if(!cur||rank[r.import_id]<rank[cur.import_id])by[r.day]=r});
    return Object.values(by);
  }catch(_e){return []}
}
function commissionOf(fuel,m){
  if(!fuel||!window.FuelCalc)return {summary:null,now:null,liters:null};
  const [y,mm]=m.split('-').map(Number);
  const r=window.FuelCalc.monthSummary(fuel.contract,fuel.rows,{year:y,month:mm,today:K.today()});
  return {summary:r,now:r.now||null,liters:r.loaded?r.totals.retail+r.totals.flota+r.totals.kerosene:null};
}
const sumDays=(days,m)=>{if(!days)return null;let t=0,has=false;Object.entries(days).forEach(([d,v])=>{if(d.startsWith(m)){t+=v;has=true}});return has?t:null};

// Carga lo que necesita la pestaña (una vez por mes o año; «Actualizar» vuelve a leer).
async function load(force){
  const key=S.tab==='anual'?`y${S.year}`:`${S.tab}:${S.month}`;
  if(S.cache[key]&&!force)return;
  if(S.loading[key])return;
  S.loading[key]=true;render();
  try{
    if(S.tab==='f29'||S.tab==='dist'){
      const b=bounds(S.month);
      const [days,fuel,ar]=await Promise.all([salesDays(b.from,b.to),fuelData(b.from,b.to),S.tab==='dist'?aramcoDays(S.month):Promise.resolve([])]);
      S.cache[key]={days,fuel,aramco:ar,com:commissionOf(fuel,S.month)};
    }else if(S.tab==='yoy'){
      const m=S.month,p=A().monthAdd(m,-12);
      const [d1,d2,f1,f2]=await Promise.all([salesDays(bounds(m).from,bounds(m).to),salesDays(bounds(p).from,bounds(p).to),fuelData(bounds(m).from,bounds(m).to),fuelData(bounds(p).from,bounds(p).to)]);
      S.cache[key]={cur:{days:d1,com:commissionOf(f1,m)},prev:{days:d2,com:commissionOf(f2,p)}};
    }else{
      const y=S.year;
      const [d1,d0,f1,f0]=await Promise.all([salesDays(`${y}-01-01`,`${y}-12-31`),salesDays(`${y-1}-01-01`,`${y-1}-12-31`),fuelData(`${y}-01-01`,`${y}-12-31`),fuelData(`${y-1}-01-01`,`${y-1}-12-31`)]);
      S.cache[key]={days:{...(d0||{}),...(d1||{})},ok:d1!==null,fuel:f1&&f0?{contract:f1.contract,rows:[...f0.rows,...f1.rows]}:f1||f0};
    }
  }finally{S.loading[key]=false}
  render();
}

/* ------------------------------------------------------------ 1. F29 y libros */
function f29Model(){
  const c=S.cache[`f29:${S.month}`];if(!c)return null;
  const carry=Number(settings().f29Carry?.[S.month])||0;
  const rate=Number(settings().ppmRate)||0;
  return A().f29(st(),S.month,{storeSales:sumDays(c.days,S.month),commission:c.com.now?{net:c.com.now.net,iva:c.com.now.iva}:null,ppmRate:rate,carry});
}
function f29Html(){
  const c=S.cache[`f29:${S.month}`],r=f29Model();
  if(!r)return `<div class="sx-card"><div class="sx-empty">${S.loading[`f29:${S.month}`]?'Leyendo ventas y litros…':'Cargando…'}</div></div>`;
  const val=l=>l.value==null?'<span class="ac-miss">falta</span>':l.count?K.num(l.value):l.rate?`${K.num(l.value,2)} %`:money(l.value);
  const p=r.purchases;
  const rows=p.rows.map(x=>`<tr${x.credit?'':' class="ac-nocred"'}><td>${esc(K.dmy(x.date))}</td><td><b>${esc(x.supplier)}</b><small>${esc([x.rut,x.category].filter(Boolean).join(' · '))}</small></td><td>${esc(x.folio)}</td>
    <td class="n">${money(x.exempt)}</td><td class="n">${money(x.net)}${x.estimated?'<small>estimado</small>':''}</td><td class="n">${money(x.iva)}</td><td class="n">${money(x.total)}</td><td>${x.credit?K.chip('Con crédito','ok'):K.chip('Sin crédito','')}</td>
    <td><button type="button" class="btn small" data-ac-inv="${esc(x.inv.id)}">Corregir</button></td></tr>`).join('');
  return `<div class="ac-bar"><label class="sx-f ac-mini">Mes<input type="month" data-ac-month value="${esc(S.month)}"></label>
      <label class="sx-f ac-mini">Tasa PPM (%)<input data-ac-ppm inputmode="decimal" value="${esc(String(settings().ppmRate??'').replace('.',','))}" placeholder="Ej.: 0,25"></label>
      <label class="sx-f ac-mini">Remanente mes anterior ($)<input data-ac-carry inputmode="numeric" value="${esc(settings().f29Carry?.[S.month]?K.num(settings().f29Carry[S.month]):'')}" placeholder="0"></label>
      <span class="ac-sp"></span><button type="button" class="btn" data-ac-reload>Actualizar</button><button type="button" class="btn primary" data-ac-xlsx${S.busy?' disabled':''}>${K.svg(K.ICON.doc)}${S.busy?'Generando…':'Excel para el contador'}</button></div>
    ${S.msg?`<p class="op-note">${esc(S.msg)}</p>`:''}
    <div class="hr-kpis">${K.kpi('IVA débito',money(r.debit),r.store?`boletas ${money(r.store.iva)} · factura ${money(r.commission?.iva||0)}`:'faltan las ventas')}${K.kpi('IVA crédito',money(p.iva),`${p.count} factura${p.count===1?'':'s'} con crédito`)}
      ${K.kpi(r.pay?'IVA a pagar':'Remanente',money(r.pay||r.remanente),r.pay?'débito − crédito':'para el mes siguiente',r.pay?'warn':'ok')}${K.kpi('PPM',money(r.ppm),r.ppmRate?`${K.num(r.ppmRate,2)} % de ${money(r.ppmBase)}`:'falta la tasa')}${K.kpi('Total F29 estimado',money(r.total),'IVA + PPM')}</div>
    ${r.missing.length?`<p class="op-note op-warn">Falta: ${esc(r.missing.join(' · '))}. El resumen sale incompleto.</p>`:''}
    ${r.warnings.map(w=>`<p class="op-note">${esc(w)}</p>`).join('')}
    <div class="hr-two ac-two"><div class="sx-card"><h3>Resumen F29 de ${esc(label(S.month))}</h3>
      <table class="sx-table ac-f29"><tbody>${r.lines.map(l=>`<tr${l.total?' class="tot"':''}><td class="ac-code">${esc(l.code)}</td><td>${esc(l.label)}</td><td class="n">${val(l)}</td></tr>`).join('')}</tbody></table>
      <p class="op-note">Códigos de referencia: verifícalos con tu contador antes de declarar. No incluye retenciones de honorarios ni impuesto único de los sueldos.</p></div>
      <div class="sx-card"><h3>Libro de ventas</h3>${c.days?`<p class="sx-sub">${Object.keys(c.days).filter(d=>d.startsWith(S.month)).length} días con ventas de la tienda · ${money(r.store?.gross)} con IVA</p>`:'<p class="sx-sub">No se pudieron leer las ventas de la tienda.</p>'}
        <p class="sx-sub">Comisión de combustible: ${c.com.now?`${money(c.com.now.net)} neto + ${money(c.com.now.iva)} IVA`:'sin litros o sin contrato en Comisiones'}${c.com.summary?.missing?.length?` · faltan ${c.com.summary.missing.length} días de litros`:''}</p>
        <p class="op-note">Las ventas de la tienda se toman como boletas con IVA incluido. Si emites facturas en la tienda, el contador las separa.</p></div></div>
    <div class="sx-card"><h3>Libro de compras</h3>${rows?`<div class="sx-tw"><table class="sx-table"><thead><tr><th>Fecha</th><th>Proveedor</th><th>Folio</th><th class="n">Exento</th><th class="n">Neto</th><th class="n">IVA</th><th class="n">Total</th><th>Crédito</th><th></th></tr></thead><tbody>${rows}
      <tr class="tot"><td colspan="3">Total</td><td class="n">${money(p.exempt)}</td><td class="n">${money(p.rows.reduce((t,x)=>t+x.net,0))}</td><td class="n">${money(p.rows.reduce((t,x)=>t+x.iva,0))}</td><td class="n">${money(p.total)}</td><td colspan="2"></td></tr></tbody></table></div>`:'<div class="sx-empty">No hay facturas aprobadas con fecha de este mes.</div>'}
      <p class="op-note">Salen de Facturas (aprobadas, por fecha de emisión). El combustible en consignación no da crédito.</p></div>`;
}
function invModal(id){
  const inv=(st().invoices||[]).find(i=>i.id===id);if(!inv)return;
  const t=A().invoiceTax(inv);
  S.form={id,net:String(t.net),iva:String(t.iva),exempt:String(t.exempt||''),credit:t.credit};
  K.modal(`<h3>Factura ${esc(inv.numeroFactura||'')} · ${esc(inv.proveedor||'')}</h3>
    <p class="sx-sub">Total ${money(t.total)}. Copia el neto, el IVA y el exento como vienen en la factura.</p>
    <div class="hr-row"><label class="sx-f">Neto<input data-acf="net" inputmode="numeric" value="${esc(S.form.net)}"></label><label class="sx-f">IVA<input data-acf="iva" inputmode="numeric" value="${esc(S.form.iva)}"></label></div>
    <label class="sx-f">Exento<input data-acf="exempt" inputmode="numeric" value="${esc(S.form.exempt)}" placeholder="0"></label>
    <label class="op-chk"><input type="checkbox" data-acf="credit"${S.form.credit?' checked':''}>Da derecho a crédito fiscal</label>
    <div class="sx-mod-acts"><button type="button" class="op-link" data-ac-inv-reset>Volver al cálculo automático</button><button type="button" class="btn" data-op-close>Cancelar</button><button type="button" class="btn primary" data-ac-inv-save>Guardar</button></div>`,{label:'Factura'});
}
function saveInv(reset){
  const inv=(st().invoices||[]).find(i=>i.id===S.form?.id);if(!inv)return;
  if(reset){delete inv.neto;delete inv.iva;delete inv.exento;delete inv.credit}
  else{const f=S.form;inv.neto=Math.round(K.parseNum(f.net)||0);inv.iva=Math.round(K.parseNum(f.iva)||0);inv.exento=Math.round(K.parseNum(f.exempt)||0);inv.credit=Boolean(f.credit)}
  K.save();K.closeModal();render();
}
async function excel(){
  const r=f29Model(),c=S.cache[`f29:${S.month}`],k=window.ReportExcel?.kit;
  if(!r||!k){K.toast('El Excel todavía no está disponible.');return}
  S.busy=true;S.msg='';render();
  try{
    const ExcelJS=await k.loadLib();
    const wb=new ExcelJS.Workbook(),now=new Date();
    wb.creator='ShiftControl Pro';wb.created=now;
    const logo=await k.loadLogo(wb);
    const company=st().settings?.company||'';
    const sub=`${label(S.month)}${company?` · ${company}`:''} · Estimado, para revisar con el contador · ${K.dmy(K.today())}`;
    // Resumen F29
    const ws=wb.addWorksheet('Resumen F29');
    const cols=[{header:'Código',width:10},{header:'Concepto',width:58},{header:'Monto',width:18}];
    k.setupSheet(ws,{title:'Resumen F29 (estimado)',subtitle:sub,columns:cols,logoId:logo});
    r.lines.forEach((l,i)=>{
      const row=ws.getRow(6+i);row.height=20;
      row.getCell(1).value=l.code;row.getCell(2).value=l.label;
      row.getCell(3).value=l.value==null?'falta':l.value;
      row.getCell(3).numFmt=l.count?'0':l.rate?'0.00" %"':k.CLP;
      [1,2,3].forEach(ci=>{const cell=row.getCell(ci);cell.font={name:k.FONT,size:10.5,bold:Boolean(l.total),color:{argb:l.total?k.BLUE:k.INK}};cell.alignment={horizontal:ci===2?'left':ci===3?'right':'center',vertical:'middle'};cell.border={bottom:{style:'thin',color:{argb:k.LINE}}};if(l.total)cell.fill=k.fill(k.BLUE_SOFT)});
    });
    let n=6+r.lines.length+1;
    const notes=['Códigos de referencia del formulario 29: verifícalos con tu contador antes de declarar.',
      'Ventas de la tienda tomadas como boletas con IVA incluido (neto = total ÷ 1,19). Comisión de combustible como factura emitida a la distribuidora.',
      'No incluye retenciones de honorarios (código 151) ni impuesto único de segunda categoría (código 48).',...r.missing.map(m=>`Falta: ${m}.`),...r.warnings];
    notes.forEach(t=>k.note(ws,n++,t));
    // Libro de ventas
    const book=A().salesBook(S.month,c.days||{},c.com.now);
    const vs=wb.addWorksheet('Libro de ventas');
    const vcols=[{header:'Fecha',width:12},{header:'Documento',width:12},{header:'Detalle',width:44,align:'left'},{header:'Neto',width:16,align:'right',total:true,numFmt:k.CLP},{header:'IVA',width:14,align:'right',total:true,numFmt:k.CLP},{header:'Total',width:16,align:'right',total:true,numFmt:k.CLP}];
    k.setupSheet(vs,{title:'Libro de ventas',subtitle:sub,columns:vcols,logoId:logo});
    const vt=k.fillTable(vs,vcols,book.rows.map(x=>[K.dmy(x.date),x.doc,x.detail,x.net,x.iva,x.gross]));
    k.note(vs,vt.totalRow+2,'Ventas de la tienda por día (sistema de caja). Revisa con el reporte de boletas del SII.');
    // Libro de compras
    const cs=wb.addWorksheet('Libro de compras');
    const ccols=[{header:'Fecha',width:12},{header:'RUT proveedor',width:15},{header:'Proveedor',width:30,align:'left'},{header:'Folio',width:11},{header:'Categoría',width:20,align:'left'},
      {header:'Exento',width:13,align:'right',total:true,numFmt:k.CLP},{header:'Neto',width:15,align:'right',total:true,numFmt:k.CLP},{header:'IVA',width:14,align:'right',total:true,numFmt:k.CLP},{header:'Total',width:15,align:'right',total:true,numFmt:k.CLP},{header:'Crédito',width:10},{header:'Desglose',width:11}];
    k.setupSheet(cs,{title:'Libro de compras',subtitle:sub,columns:ccols,logoId:logo});
    const ct=k.fillTable(cs,ccols,r.purchases.rows.map(x=>[K.dmy(x.date),window.ReportExcel.formatRut(x.rut),x.supplier,x.folio,x.category,x.exempt,x.net,x.iva,x.total,x.credit?'Sí':'No',x.estimated?'Estimado':'Factura']));
    k.note(cs,ct.totalRow+2,'Facturas aprobadas por fecha de emisión. «Estimado»: sin desglose en la app, calculado como total ÷ 1,19. Cruza con el Registro de Compras del SII.');
    const buffer=await wb.xlsx.writeBuffer();
    const blob=new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url=URL.createObjectURL(blob),a=document.createElement('a'),file=`contador_${S.month.replace('-','_')}.xlsx`;
    a.href=url;a.download=file;a.style.display='none';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(url);a.remove()},500);
    window.log?.(`Excel para el contador de ${S.month} descargado`);
    S.msg=`Excel descargado: ${file}`;
  }catch(e){console.warn('[Contador] Excel',e);S.msg='No se pudo generar el Excel.'}
  S.busy=false;render();
}

/* ------------------------------------------------------------ 2. año contra año */
function yoyRows(){
  const c=S.cache[`yoy:${S.month}`];if(!c)return null;
  const m=S.month,p=A().monthAdd(m,-12);
  const side=(mm,x)=>({...A().stateMonth(st(),mm),storeSales:sumDays(x.days,mm),fuelLiters:x.com.liters,commission:x.com.now?x.com.now.net:null});
  return A().yoy(side(m,c.cur),side(p,c.prev));
}
function fmt(kind,v){if(v==null)return '—';return kind==='money'?K.money(v):kind==='liters'?`${K.num(Math.round(v))} L`:K.num(v)}
function yoyHtml(){
  const rows=yoyRows(),m=S.month,p=A().monthAdd(m,-12);
  const head=`<div class="ac-bar"><label class="sx-f ac-mini">Mes<input type="month" data-ac-month value="${esc(m)}"></label><span class="ac-sp"></span><button type="button" class="btn" data-ac-reload>Actualizar</button></div>`;
  if(!rows)return `${head}<div class="sx-card"><div class="sx-empty">Leyendo…</div></div>`;
  const good={storeSales:1,fuelLiters:1,commission:1,purchases:0,additional:-1,shortages:-1,licenseDays:-1,headcount:0};
  return `${head}<div class="sx-card"><div class="sx-tw"><table class="sx-table ac-yoy"><thead><tr><th></th><th class="n">${esc(label(m))}</th><th class="n">${esc(label(p))}</th><th class="n">Diferencia</th><th class="n">%</th></tr></thead><tbody>
    ${rows.map(r=>{const tone=r.diff==null||!good[r.key]||!r.diff?'':(r.diff*good[r.key]>0?'up':'down');
      return `<tr><td>${esc(r.label)}</td><td class="n">${fmt(r.kind,r.cur)}</td><td class="n">${fmt(r.kind,r.prev)}</td><td class="n ${tone}">${r.diff==null?'—':`${r.diff>0?'+':''}${fmt(r.kind,r.diff)}`}</td><td class="n ${tone}">${r.pct==null?'—':`${r.pct>0?'+':''}${K.num(r.pct*100,1)} %`}</td></tr>`}).join('')}</tbody></table></div>
    <p class="op-note">Ventas con IVA; comisión neta. Verde es mejor para el negocio y rojo peor. «—» cuando ese mes no tiene datos cargados.</p></div>`;
}

/* ------------------------------------------------------------ 3. distribuidora */
function distModel(){
  const c=S.cache[`dist:${S.month}`];if(!c)return null;
  return A().distributor(S.month,{rows:c.fuel?.rows||[],summary:c.com.summary,claims:st().fuelClaims||[],inspections:st().inspections||[],aramcoDays:c.aramco||[]});
}
function distHtml(){
  const d=distModel();
  const head=`<div class="ac-bar"><label class="sx-f ac-mini">Mes<input type="month" data-ac-month value="${esc(S.month)}"></label><label class="sx-f ac-mini">Distribuidora<input data-ac-dist value="${esc(settings().distributorName||'')}" placeholder="Ej.: nombre de la distribuidora" maxlength="60"></label><span class="ac-sp"></span><button type="button" class="btn" data-ac-reload>Actualizar</button>${d?'<button type="button" class="btn primary" data-ac-dist-print>Imprimir informe</button>':''}</div>`;
  if(!d)return `${head}<div class="sx-card"><div class="sx-empty">Leyendo litros…</div></div>`;
  return `${head}<div class="hr-kpis">${K.kpi('Litros del mes',`${K.num(Math.round(d.total.total))} L`,`${d.days.length} días cargados`)}${K.kpi('Promedio diario',`${K.num(Math.round(d.avg))} L`,d.best?`mejor día ${K.dmy(d.best.date)}`:'—')}
      ${K.kpi('Comisión',d.commission?money(d.commission.net):'—',d.commission?`neto · tramo ${d.tramo==='high'?'alto':'bajo'}`:'sin contrato o sin litros')}${K.kpi('Reclamos',K.num(d.claims.length),'por diferencias en guías',d.claims.length?'warn':'')}</div>
    ${d.missing.length?`<p class="op-note op-warn">Faltan ${d.missing.length} días de litros: ${d.missing.slice(0,12).join(', ')}${d.missing.length>12?'…':''}.</p>`:''}
    <div class="sx-card"><h3>Litros por día</h3>${distTable(d,false)}</div>`;
}
function distTable(d,print){
  if(!d.days.length)return print?'<p>Sin litros cargados.</p>':'<div class="sx-empty">No hay litros cargados en el mes (Comisiones).</div>';
  const cls=print?'':' class="sx-table"';
  return `${print?'':'<div class="sx-tw">'}<table${cls}><thead><tr><th>Día</th><th class="n">Retail</th><th class="n">Flota</th><th class="n">Kerosene</th><th class="n">Total</th></tr></thead><tbody>
    ${d.days.map(x=>`<tr><td>${esc(K.wdm(x.date))}</td><td class="n">${K.num(Math.round(x.retail))}</td><td class="n">${K.num(Math.round(x.flota))}</td><td class="n">${K.num(Math.round(x.kerosene))}</td><td class="n">${K.num(Math.round(x.total))}</td></tr>`).join('')}
    <tr class="tot"><td>Total</td><td class="n">${K.num(Math.round(d.total.retail))}</td><td class="n">${K.num(Math.round(d.total.flota))}</td><td class="n">${K.num(Math.round(d.total.kerosene))}</td><td class="n">${K.num(Math.round(d.total.total))}</td></tr></tbody></table>${print?'':'</div>'}`;
}
function printDist(){
  const d=distModel();if(!d)return;
  const kpis=`<div class="opp-kpis"><div><small>Litros</small><b>${K.num(Math.round(d.total.total))} L</b></div><div><small>Promedio diario</small><b>${K.num(Math.round(d.avg))} L</b></div><div><small>Comisión neta</small><b>${d.commission?money(d.commission.net):'—'}</b></div><div><small>Días cargados</small><b>${d.days.length}</b></div></div>`;
  const claims=d.claims.length?`<h2>Reclamos por diferencias</h2><table><thead><tr><th>Folio</th><th>Guía</th><th>Fecha</th><th class="n">Diferencia</th><th>Estado</th></tr></thead><tbody>${d.claims.map(c=>`<tr><td>${esc(c.folio||'')}</td><td>${esc(c.guide||'')}</td><td>${esc(K.dmy(String(c.createdAt||'').slice(0,10)))}</td><td class="n">${c.diff!=null?`${K.num(Math.round(c.diff))} L`:'—'}</td><td>${c.closedAt?'Cerrado':c.sentAt?'Enviado':'Por enviar'}</td></tr>`).join('')}</tbody></table>`:'<p>Sin reclamos por diferencias en el mes.</p>';
  const ins=d.inspections.length?`<h2>Auditorías de la distribuidora</h2><ul>${d.inspections.map(i=>`<li>${esc(K.dmy(i.date))} · ${esc(i.result==='ok'?'sin observaciones':i.result==='multa'?'con multa':'con observaciones')}${i.score!=null&&i.score!==''?` · nota ${esc(String(i.score))}`:''}${(i.observations||[]).length?` · ${(i.observations||[]).filter(o=>o.done).length} de ${(i.observations||[]).length} observaciones corregidas`:''}</li>`).join('')}</ul>`:'';
  const cash=d.cash.days?`<h2>Efectivo según su resumen</h2><table><tbody><tr><td>Venta consignada</td><td class="n">${money(d.cash.consignada)}</td></tr><tr><td>Venta electrónica</td><td class="n">${money(d.cash.electronica)}</td></tr><tr><td>Venta en efectivo</td><td class="n">${money(d.cash.efectivo)}</td></tr><tr><td>Efectivo depositado</td><td class="n">${money(d.cash.depositado)}</td></tr><tr class="tot"><td>Deuda de efectivo</td><td class="n">${money(d.cash.deuda)}</td></tr></tbody></table>`:'';
  P().pages(`Informe ${label(S.month)} para ${distName()}`,[`${P().head(`Informe de ${label(S.month)}`,`Para ${distName()}`)}${kpis}<h2>Litros por día</h2>${distTable(d,true)}`,`${P().head(`Informe de ${label(S.month)}`,'Reclamos, auditorías y efectivo')}${claims}${ins}${cash}`]);
}

/* ------------------------------------------------------------ 4. informe anual */
function annualModel(){
  const c=S.cache[`y${S.year}`];if(!c||!window.MonthResultCalc)return null;
  const M=window.MonthResultCalc;
  const fuelMonth=m=>commissionOf(c.fuel,m);
  const build=y=>Array.from({length:12},(_,i)=>{
    const m=`${y}-${pad(i+1)}`;if(m>K.today().slice(0,7))return {month:m,income:0,outcome:0,result:0,hasData:false,future:true};
    const sales=sumDays(c.days,m),f=fuelMonth(m);
    const r=M.month(st(),m,{sales,fuel:f.now?f.now.gross:null,today:K.today()});
    return {month:m,income:r.income,outcome:r.outcome,result:r.result,hasData:r.hasData,missing:r.missing,storeSales:sales||0,commission:f.now?f.now.net:0,liters:f.liters||0,lines:r.lines};
  });
  const months=build(S.year),prev=build(S.year-1);
  const ann=A().annual(S.year,months,prev);
  const H=window.HRCalc;
  ann.people=H?{turnover:H.turnover(st(),S.year),licenses:H.licenses(st(),S.year)}:null;
  return ann;
}
function annualHtml(){
  const a=annualModel();
  const years=[0,1,2,3].map(i=>Number(K.today().slice(0,4))-i);
  const head=`<div class="ac-bar"><label class="sx-f ac-mini">Año<select data-ac-year>${K.opt(years.map(y=>[y,String(y)]),S.year)}</select></label><span class="ac-sp"></span><button type="button" class="btn" data-ac-reload>Actualizar</button>${a?'<button type="button" class="btn primary" data-ac-anual-print>Imprimir informe</button>':''}</div>`;
  if(!a)return `${head}<div class="sx-card"><div class="sx-empty">Leyendo los 12 meses…</div></div>`;
  const d=(x,y)=>y?`${x>=y?'+':''}${K.num((x-y)/Math.abs(y)*100,1)} %`:'—';
  return `${head}<div class="hr-kpis">${K.kpi('Ingresos',money(a.total.income),a.prev?`${d(a.total.income,a.prev.income)} vs ${S.year-1}`:'')}${K.kpi('Egresos',money(a.total.outcome),`${a.complete} mes${a.complete===1?'':'es'} con datos`)}
      ${K.kpi('Resultado',money(a.total.result),a.prev?`${d(a.total.result,a.prev.result)} vs ${S.year-1}`:'',a.total.result>=0?'ok':'bad')}${K.kpi('Litros',`${K.num(Math.round(a.total.liters))} L`,a.prev?`${d(a.total.liters,a.prev.liters)} vs ${S.year-1}`:'')}</div>
    <div class="sx-card"><h3>Mes a mes</h3>${annualTable(a,false)}<p class="op-note">Igual que Resultado del mes: montos con IVA, caja (lo pagado y lo vendido). No es el balance tributario: sirve para conversar con el contador o los socios.</p></div>
    ${a.people?`<div class="sx-card"><h3>Personas</h3><p>Dotación ${a.people.turnover.start} → ${a.people.turnover.end} · ${a.people.turnover.hires.length} ingreso${a.people.turnover.hires.length===1?'':'s'} · ${a.people.turnover.exits.length} salida${a.people.turnover.exits.length===1?'':'s'} · rotación ${Math.round(a.people.turnover.rate*100)} % · ${K.num(a.people.licenses.days)} días de licencia.</p></div>`:''}`;
}
function annualTable(a,print){
  const rows=a.months.map(m=>`<tr${m.future?' class="ac-fut"':''}><td>${esc(label(m.month))}</td><td class="n">${m.future?'':money(m.storeSales)}</td><td class="n">${m.future?'':money(m.commission)}</td><td class="n">${m.future?'':money(m.income)}</td><td class="n">${m.future?'':money(m.outcome)}</td><td class="n${m.result<0?' down':''}">${m.future?'':money(m.result)}</td><td>${m.future?'':m.missing?.length?`<small>falta ${m.missing.length}</small>`:''}</td></tr>`).join('');
  return `${print?'':'<div class="sx-tw">'}<table${print?'':' class="sx-table"'}><thead><tr><th>Mes</th><th class="n">Ventas tienda</th><th class="n">Comisión neta</th><th class="n">Ingresos</th><th class="n">Egresos</th><th class="n">Resultado</th><th></th></tr></thead><tbody>${rows}
    <tr class="tot"><td>Total ${a.year}</td><td class="n">${money(a.total.storeSales)}</td><td class="n">${money(a.total.commission)}</td><td class="n">${money(a.total.income)}</td><td class="n">${money(a.total.outcome)}</td><td class="n">${money(a.total.result)}</td><td></td></tr></tbody></table>${print?'':'</div>'}`;
}
function printAnnual(){
  const a=annualModel();if(!a)return;
  const pp=a.people;
  const people=pp?`<h2>Personas</h2><table><tbody><tr><td>Dotación al inicio y al cierre</td><td class="n">${pp.turnover.start} → ${pp.turnover.end}</td></tr><tr><td>Ingresos</td><td class="n">${pp.turnover.hires.length}</td></tr><tr><td>Salidas</td><td class="n">${pp.turnover.exits.length}</td></tr><tr><td>Rotación</td><td class="n">${Math.round(pp.turnover.rate*100)} %</td></tr><tr><td>Días de licencia médica</td><td class="n">${K.num(pp.licenses.days)}</td></tr></tbody></table>`:'';
  const best=a.best?`<p>Mejor mes: ${esc(label(a.best.month))} (${money(a.best.result)}). Mes más bajo: ${esc(label(a.worst.month))} (${money(a.worst.result)}).</p>`:'';
  P().pages(`Informe anual ${a.year}`,[`${P().head(`Informe anual ${a.year}`,'Resultado mes a mes')}
    <div class="opp-kpis"><div><small>Ingresos</small><b>${money(a.total.income)}</b></div><div><small>Egresos</small><b>${money(a.total.outcome)}</b></div><div><small>Resultado</small><b>${money(a.total.result)}</b></div><div><small>Litros</small><b>${K.num(Math.round(a.total.liters))} L</b></div></div>
    ${annualTable(a,true)}${best}${a.prev?`<p>Contra ${a.year-1}: ingresos ${money(a.prev.income)}, resultado ${money(a.prev.result)}, litros ${K.num(Math.round(a.prev.liters))} L.</p>`:''}${people}
    <p class="opp-note">Montos con IVA, en base a lo vendido y lo pagado (caja). Ventas netas de la tienda estimadas: ${money(a.netStore)}. No reemplaza el balance ni la declaración de renta: es la base para revisarla con el contador.</p>`]);
}

/* ------------------------------------------------------------ pantalla */
function body(){
  if(S.tab==='yoy')return yoyHtml();
  if(S.tab==='dist')return distHtml();
  if(S.tab==='anual')return annualHtml();
  return f29Html();
}
function render(){
  const root=K.$('contadorRoot');if(!root)return;
  if(!K.isAdmin()||!A())return K.adminOnly(root);
  if(!S.month)S.month=defaultMonth();
  if(!S.year)S.year=Number(K.today().slice(0,4));
  root.innerHTML=`<div class="sx op ac">
    <div class="sx-head"><div><h1>Para el contador</h1><p>Resumen del F29 y libros de compras y ventas en Excel, el mes contra el año pasado, el informe para la distribuidora y el informe anual.</p></div></div>
    <div class="sx-seg hr-tabs" role="tablist">${TABS.map(([k,l])=>`<button type="button" role="tab" class="${S.tab===k?'on':''}" data-ac-tab="${k}">${esc(l)}</button>`).join('')}</div>
    <div class="hr-body">${body()}</div></div>`;
  const key=S.tab==='anual'?`y${S.year}`:`${S.tab}:${S.month}`;
  if(!S.cache[key]&&!S.loading[key])load();
}
K.view('contador',{
  render,
  click(t){
    const d=t.dataset;
    if(d.acTab){S.tab=d.acTab;S.msg='';render();return}
    if(t.hasAttribute('data-ac-reload')){const key=S.tab==='anual'?`y${S.year}`:`${S.tab}:${S.month}`;delete S.cache[key];load(true);return}
    if(t.hasAttribute('data-ac-xlsx'))return excel();
    if(d.acInv)return invModal(d.acInv);
    if(t.hasAttribute('data-ac-dist-print'))return printDist();
    if(t.hasAttribute('data-ac-anual-print'))return printAnnual();
  },
  change(t){
    if(t.hasAttribute('data-ac-month')&&/^\d{4}-\d{2}$/.test(t.value)){S.month=t.value;S.msg='';render();return}
    if(t.hasAttribute('data-ac-year')){S.year=Number(t.value);render();return}
    if(t.hasAttribute('data-ac-ppm')){const v=K.parseNum(t.value);settings().ppmRate=v>0&&v<30?v:null;K.save();render();return}
    if(t.hasAttribute('data-ac-carry')){const s=settings();s.f29Carry=s.f29Carry||{};const v=Math.round(K.parseNum(t.value)||0);if(v)s.f29Carry[S.month]=v;else delete s.f29Carry[S.month];K.save();render();return}
    if(t.hasAttribute('data-ac-dist')){settings().distributorName=String(t.value).trim().slice(0,60);K.save();return}
  },
  modalInput(t){if(S.form&&t.dataset.acf&&t.type!=='checkbox')S.form[t.dataset.acf]=t.value},
  modalChange(t){if(S.form&&t.dataset.acf)S.form[t.dataset.acf]=t.type==='checkbox'?t.checked:t.value},
  modalClick(t){
    if(t.hasAttribute('data-ac-inv-save'))return saveInv(false);
    if(t.hasAttribute('data-ac-inv-reset'))return saveInv(true);
  }
});
window.AccountingUI={render,state:S};
})();
