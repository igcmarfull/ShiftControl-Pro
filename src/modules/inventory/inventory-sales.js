/* Importar el informe de ventas del POS (Excel) y descontar el stock.
   Lee el .xlsx (o el .csv del POS) en el navegador, muestra una vista previa y aplica las ventas
   con inv_apply_sales (que evita descontar dos veces el mismo día). */
(function(){
'use strict';

const SHEETJS_URL='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
// Huella del archivo: el navegador no lo ejecuta si el CDN entrega otro.
const SHEETJS_SRI='sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw';
const MAX_BYTES=8*1024*1024;
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fmt=n=>Number(n||0).toLocaleString('es-CL');
const A=()=>window.InventoryApi;
const client=()=>window.ShiftControlAuth?.getClient?.();
const companyId=()=>window.AuthContext?.get?.()?.companyId||null;
const dmy=iso=>iso.split('-').reverse().join('-');
// Reglas por período (inventory-sales-calc.js). Si ese archivo no cargó, se importa como antes, sin período.
const Calc=()=>window.InventorySalesCalc||{period:()=>null,classify:(line,rows,kind)=>{
  const had=(rows||[])[0];
  if(!had)return {status:'new'};
  if(had.qty===line.qty)return {status:'already',target:had};
  if(kind==='coffee')return line.qty>had.qty?{status:'more',target:had,diff:line.qty-had.qty}:{status:'less',target:had};
  return {status:'changed',target:had};
}};
const hm=iso=>`${dmy(iso.slice(0,10)).slice(0,5)} ${iso.slice(11,16)}`;

let libPromise=null;
function loadLib(){
  if(window.XLSX)return Promise.resolve(window.XLSX);
  if(!libPromise){
    libPromise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=SHEETJS_URL;
      script.integrity=SHEETJS_SRI;
      script.crossOrigin='anonymous';
      script.onload=()=>resolve(window.XLSX);
      script.onerror=()=>{libPromise=null;reject(new Error('No se pudo cargar el lector de Excel. Revisa tu conexión.'))};
      document.head.appendChild(script);
    });
  }
  return libPromise;
}

/* ------------------------------------------------------------ lectura */
function isoOf(value){
  if(value instanceof Date&&!isNaN(value)){
    const pad=n=>String(n).padStart(2,'0');
    return `${value.getFullYear()}-${pad(value.getMonth()+1)}-${pad(value.getDate())}`;
  }
  const text=String(value??'').trim();
  const match=/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(text);
  if(match)return `${match[3]}-${match[2].padStart(2,'0')}-${match[1].padStart(2,'0')}`;
  const iso=/^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  return iso?iso[0]:'';
}
const norm=text=>String(text||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').trim();
// Cifra de un CSV chileno: «1.290,00» → 1290, «16.886» → 16886, «0,5» → 0.5. Un número de Excel queda igual.
function numCl(value){
  if(typeof value==='number')return value;
  let t=String(value??'').replace(/[$\s]/g,'');
  if(!t)return NaN;
  if(t.includes(','))t=t.replace(/\./g,'').replace(',','.');
  else if(/^-?\d{1,3}(\.\d{3})+$/.test(t))t=t.replace(/\./g,'');
  return Number(t);
}
/* El «Reporte de ventas por artículo» en CSV (separado por «;», fechas dd/mm/aaaa, cifras con punto de miles y coma
   decimal) se lee aquí y no con el lector de Excel, que toma 01/12/2026 como 12 de enero y 1.290,00 como 1,29. */
async function csvRows(file){
  const buf=await file.arrayBuffer();
  let text=new TextDecoder('utf-8').decode(buf);
  if(text.includes('\uFFFD'))text=new TextDecoder('windows-1252').decode(buf);
  text=text.replace(/^\uFEFF/,'');
  const first=text.split(/\r?\n/,1)[0]||'';
  const sep=[';','\t',','].map(c=>[c,first.split(c).length]).sort((a,b)=>b[1]-a[1])[0][0];
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else quoted=false}else cell+=c}
    else if(c==='"')quoted=true;
    else if(c===sep){row.push(cell);cell=''}
    else if(c==='\n'){row.push(cell.replace(/\r$/,''));rows.push(row);row=[];cell=''}
    else cell+=c;
  }
  if(cell||row.length){row.push(cell.replace(/\r$/,''));rows.push(row)}
  return rows;
}
const isCsv=file=>/\.(csv|txt)$/i.test(file.name||'')||/^text\//.test(file.type||'');

async function readFile(file){
  let rows;
  if(isCsv(file))rows=await csvRows(file);
  else{
    const XLSX=await loadLib();
    const workbook=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
    const sheet=workbook.Sheets[workbook.SheetNames[0]];
    rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null});
  }
  // Busca la fila de títulos del informe de ventas por artículo.
  const headerAt=rows.findIndex(row=>row&&row.some(cell=>norm(cell)==='codigo')&&row.some(cell=>norm(cell)==='cantidad')&&row.some(cell=>norm(cell).startsWith('fecha')));
  if(headerAt<0)throw new Error('No reconozco este archivo. Sube el «Informe de Ventas por Artículos» tal como sale del POS.');
  const head=rows[headerAt].map(norm);
  const col={date:head.findIndex(cell=>cell.startsWith('fecha')),code:head.indexOf('codigo'),name:head.indexOf('descripcion'),qty:head.indexOf('cantidad'),amount:head.findIndex(cell=>{const c=cell.replace(/^\$\s*/,'').replace(/[._]+/g,' ');return c.startsWith('venta total neta')&&!c.includes('sin')})};
  const map=new Map();
  let skipped=0;
  rows.slice(headerAt+1).forEach(row=>{
    if(!row)return;
    const code=String(row[col.code]??'').trim();
    const qty=numCl(row[col.qty]);
    const date=isoOf(row[col.date]);
    if(!code||!date||!Number.isFinite(qty)){if(code||date)skipped++;return}
    if(qty<=0||!Number.isInteger(qty)){skipped++;return}
    const key=`${date}|${code}`;
    const entry=map.get(key)||{date,code,name:col.name>=0?String(row[col.name]??''):'',qty:0,amount:0};
    entry.qty+=qty;
    if(col.amount>=0){const money=numCl(row[col.amount]);if(Number.isFinite(money)&&money>0)entry.amount+=Math.round(money)}
    map.set(key,entry);
  });
  const lines=[...map.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.code.localeCompare(b.code));
  if(!lines.length)throw new Error('El archivo no trae ventas con fecha, código y cantidad.');
  let period=null;
  try{period=Calc().period(rows.slice(0,headerAt))}catch(_error){period=null}
  return {lines,skipped,period};
}

/* ------------------------------------------------------------- estado */
const S={open:false,busy:false,step:'pick',message:'',notice:'',file:'',parsed:null,products:new Map(),inventories:[],create:null,created:new Set(),machineCodes:new Set(),existing:new Map(),existingMachine:new Map(),periodOk:false,preview:null,result:null,requestId:null};
// Período con que se guarda el archivo: solo si la base ya tiene la columna (migración 20261231140000).
const filePeriod=()=>S.periodOk&&S.parsed&&S.parsed.period?S.parsed.period.key:'';
const push=(map,key,row)=>{const list=map.get(key)||[];list.push(row);map.set(key,list)};
const isAdmin=()=>(typeof window.getAppRole==='function'?window.getAppRole():'')==='admin';

async function loadProducts(){
  const overview=await A().overview(companyId());
  const inventories=(overview?.inventories||[]).filter(inv=>inv.active);
  S.inventories=inventories;
  const lists=await Promise.all(inventories.map(inv=>A().products(inv.id).then(rows=>(rows||[]).map(row=>({...row,inventory_id:inv.id,inventory:inv.name})))));
  S.products=new Map(lists.flat().filter(product=>product.active).map(product=>[String(product.code),product]));
}
async function loadMachineCodes(){
  S.machineCodes=new Set();
  try{
    const response=await client().from('coffee_machine_codes').select('pos_code').eq('company_id',companyId());
    if(!response.error)(response.data||[]).forEach(row=>S.machineCodes.add(String(row.pos_code)));
  }catch(_error){}
}
async function loadExisting(from,to){
  S.existing=new Map();
  S.existingMachine=new Map();
  // El servidor entrega como máximo 1.000 filas por consulta: un archivo de varios días trae más, se piden por tramos.
  const read=async columns=>{
    const all=[];
    for(let at=0;at<100000;at+=1000){
      const r=await client().from('inv_sales_lines').select(columns).eq('company_id',companyId()).gte('sold_on',from).lte('sold_on',to)
        .order('sold_on').order('pos_code').range(at,at+999);
      if(r.error)return r;
      all.push(...(r.data||[]));
      if((r.data||[]).length<1000)break;
    }
    return {data:all,error:null};
  };
  // Sin la migración de períodos la columna no existe: se lee como antes y se importa sin período.
  let response=await read('sold_on, pos_code, qty_reported, period');
  S.periodOk=!response.error;
  if(response.error)response=await read('sold_on, pos_code, qty_reported');
  if(response.error)throw response.error;
  (response.data||[]).forEach(row=>push(S.existing,`${row.sold_on}|${row.pos_code}`,{period:S.periodOk?(row.period||''):'',qty:row.qty_reported}));
  try{
    const machine=await client().from('coffee_sales').select(`sold_on, pos_code, qty, amount, description${S.periodOk?', period':''}`).eq('company_id',companyId()).gte('sold_on',from).lte('sold_on',to);
    if(!machine.error)(machine.data||[]).forEach(row=>push(S.existingMachine,`${row.sold_on}|${row.pos_code}`,{period:S.periodOk?(row.period||''):'',qty:row.qty,missing:row.amount===null||row.amount===undefined||!row.description}));
  }catch(_error){}
}

function buildPreview(){
  const lines=S.parsed.lines;
  const period=filePeriod();
  const preview={matched:[],topped:0,overlap:0,noProduct:{lines:0,units:0},already:0,changed:0,machineUpdated:0,machineLower:0,machineFilled:0,byProduct:new Map(),machine:{lines:0,units:0},byMachine:new Map(),byOther:new Map()};
  lines.forEach(line=>{
    const key=`${line.date}|${line.code}`;
    if(S.machineCodes.has(line.code)){
      const c=Calc().classify({qty:line.qty,period},S.existingMachine.get(key),'coffee');
      if(c.status==='overlap'){preview.overlap++;return}
      if(c.status==='already'){if(c.target&&c.target.missing&&(line.amount>0||line.name))preview.machineFilled++;else preview.already++;return}
      if(c.status==='more'){preview.machineUpdated++;return}
      if(c.status==='less'){preview.machineLower++;return}
      preview.machine.lines++;preview.machine.units+=line.qty;
      const mk=preview.byMachine.get(line.code)||{code:line.code,name:line.name,qty:0,days:0};mk.qty+=line.qty;mk.days++;preview.byMachine.set(line.code,mk);
      return;
    }
    const product=S.products.get(line.code);
    if(!product){preview.noProduct.lines++;preview.noProduct.units+=line.qty;const ok=preview.byOther.get(line.code)||{code:line.code,name:line.name,qty:0};ok.qty+=line.qty;preview.byOther.set(line.code,ok);return}
    const c=Calc().classify({qty:line.qty,period},S.existing.get(key),'stock');
    if(c.status==='overlap'){preview.overlap++;return}
    if(c.status==='already'){preview.already++;return}
    if(c.status==='changed'){preview.changed++;return}
    // 'more': ya había una parte de este período (estaba abierto): se descuenta solo lo que falta.
    const take=c.status==='more'?c.diff:line.qty;
    if(c.status==='more')preview.topped++;
    preview.matched.push({...line,take});
    const entry=preview.byProduct.get(product.id)||{product,qty:0,days:0};
    entry.qty+=take;entry.days++;
    preview.byProduct.set(product.id,entry);
  });
  preview.products=[...preview.byProduct.values()].sort((a,b)=>b.qty-a.qty);
  preview.machines=[...preview.byMachine.values()].sort((a,b)=>b.qty-a.qty);
  preview.others=[...preview.byOther.values()].sort((a,b)=>b.qty-a.qty);
  preview.units=preview.matched.reduce((sum,line)=>sum+line.take,0);
  // Lo que de verdad baja del stock ahora (los recién creados no tienen saldo todavía).
  preview.unitsStock=preview.matched.filter(line=>!S.created.has(String(line.code))).reduce((sum,line)=>sum+line.take,0);
  // Los productos recién creados parten sin stock hasta su saldo inicial: no es una falta.
  preview.short=preview.products.filter(entry=>!S.created.has(String(entry.product.code))&&entry.qty>Number(entry.product.stock||0)).length;
  S.preview=preview;
}

/* ------------------------------------------------------------ pantalla */
function root(){
  let element=document.getElementById('invSalesRoot');
  if(!element){element=document.createElement('div');element.id='invSalesRoot';document.body.appendChild(element)}
  return element;
}
function frame(inner){
  root().innerHTML=`<div class="sv-ov" data-sv="bg"><div class="sv-m" role="dialog" aria-label="Importar ventas">${inner}</div></div>`;
}
function render(){
  if(!S.open){root().innerHTML='';return}
  if(S.step==='pick'){
    frame(`<h3>Importar ventas del POS</h3>
      <p class="sv-sub">Sube el «Informe de Ventas por Artículos» en Excel. Se descuenta del stock lo vendido de los productos que ya existen en Inventarios; el resto se ignora.</p>
      ${S.message?`<p class="sv-err">${esc(S.message)}</p>`:''}
      <label class="sv-drop"><input type="file" id="svFile" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden><b>${S.busy?'Leyendo el archivo…':'Elegir archivo Excel o CSV'}</b><small>.xlsx o .csv · hasta 8 MB</small></label>
      <div class="sv-f"><span></span><button type="button" class="inv-btn" data-sv="close">Cancelar</button></div>`);
    return;
  }
  if(S.step==='create'){
    const c=S.create;
    const chosen=c.rows.filter(row=>row.on).length;
    const options=row=>S.inventories.map(inv=>`<option value="${esc(inv.id)}" ${inv.id===row.inv?'selected':''}>${esc(inv.name)}</option>`).join('');
    const cats=[...new Set(['Energéticas','Hot dog',...[...S.products.values()].map(product=>product.category).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,'es'));
    const rows=c.rows.map((row,i)=>`<div class="sv-r sv-cr${row.on?'':' off'}"><label class="sv-ck"><input type="checkbox" data-cr-on="${i}" ${row.on?'checked':''} ${S.busy?'disabled':''}><span><b>${esc(row.name||'Sin nombre')}</b><small>código ${esc(row.code)} · ${fmt(row.qty)} vendidas${row.coffee?' · <em>¿vaso de café? Asócialo a su máquina en Máquinas de café</em>':''}</small></span></label>
      <select class="inv-in" data-cr-inv="${i}" aria-label="Inventario de ${esc(row.name)}" ${S.busy?'disabled':''}>${options(row)}</select>
      <input class="inv-in" data-cr-cat="${i}" list="svCats" value="${esc(row.cat)}" placeholder="Categoría" aria-label="Categoría de ${esc(row.name)}" ${S.busy?'disabled':''}></div>`).join('');
    frame(`<h3>Crear productos del informe</h3>
      <p class="sv-sub">${fmt(c.rows.length)} ${c.rows.length===1?'código vendido no existe':'códigos vendidos no existen'} en Inventarios. Se crean con el nombre y el código del POS; revisa el inventario y la categoría de cada uno (Energéticas y Hot dog tienen su pestaña en Ventas).</p>
      <p class="sv-note">Quedan con stock 0. Su venta se guarda en Ventas desde esta importación, y el stock se empieza a descontar cuando les cargues el saldo inicial con el conteo de hoy.</p>
      <div class="sv-crbar"><button type="button" class="inv-btn" data-sv="create-all" ${S.busy?'disabled':''}>Marcar todos</button><button type="button" class="inv-btn" data-sv="create-none" ${S.busy?'disabled':''}>Ninguno</button><span data-cr-count>${fmt(chosen)} de ${fmt(c.rows.length)} marcados</span></div>
      <datalist id="svCats">${cats.map(cat=>`<option value="${esc(cat)}"></option>`).join('')}</datalist>
      <div class="sv-t">${rows}</div>
      ${S.message?`<p class="sv-err">${esc(S.message)}</p>`:''}
      <div class="sv-f"><span></span><div class="sv-fa"><button type="button" class="inv-btn" data-sv="create-back" ${S.busy?'disabled':''}>Volver</button><button type="button" class="inv-btn pri" data-sv="create-go" ${chosen&&!S.busy?'':'disabled'}>${S.busy?`Creando ${fmt(c.done)} de ${fmt(c.total)}…`:`Crear ${fmt(chosen)} ${chosen===1?'producto':'productos'}`}</button></div></div>`);
    return;
  }
  if(S.step==='preview'){
    const pv=S.preview;
    const dates=[...new Set(S.parsed.lines.map(line=>line.date))].sort();
    const range=dates.length>1?`${dmy(dates[0])} al ${dmy(dates[dates.length-1])}`:dmy(dates[0]);
    const rows=pv.products.slice(0,60).map(entry=>{
      const stock=Number(entry.product.stock||0);
      const left=stock-entry.qty;
      if(S.created.has(String(entry.product.code)))return `<div class="sv-r"><div><b>${esc(entry.product.name)}</b><small>${esc(entry.product.inventory)} · código ${esc(entry.product.code)} · recién creado</small></div><div class="sv-n"><b>${fmt(entry.qty)}</b><small>vendidas</small></div><div class="sv-n"><b>—</b><small>sin saldo inicial</small></div><div class="sv-n"><b>en Ventas</b><small>stock desde el conteo</small></div></div>`;
      return `<div class="sv-r"><div><b>${esc(entry.product.name)}</b><small>${esc(entry.product.inventory)} · código ${esc(entry.product.code)}</small></div><div class="sv-n"><b>${fmt(entry.qty)}</b><small>vendidas</small></div><div class="sv-n"><b>${fmt(stock)}</b><small>stock ahora</small></div><div class="sv-n ${left<0?'bad':''}"><b>${left<0?`faltan ${fmt(-left)}`:fmt(left)}</b><small>${left<0?'quedaría en 0':'quedaría'}</small></div></div>`;
    }).join('');
    const machineRows=pv.machines.map(m=>`<div class="sv-r"><div><b>${esc(m.name||'Café')}</b><small>Máquina de café · código ${esc(m.code)}</small></div><div class="sv-n"><b>${fmt(m.qty)}</b><small>vasos</small></div><div class="sv-n"><b>${fmt(m.days)}</b><small>${m.days===1?'día':'días'}</small></div><div class="sv-n"><b>—</b><small>sin stock</small></div></div>`).join('');
    const otherRows=pv.others.slice(0,15).map(o=>`<div class="sv-r"><div><b>${esc(o.name||'Sin nombre')}</b><small>Sin producto · código ${esc(o.code)}</small></div><div class="sv-n"><b>${fmt(o.qty)}</b><small>vendidas</small></div><div class="sv-n"><b>—</b><small>se ignora</small></div><div class="sv-n"><b>—</b><small></small></div></div>`).join('');
    const per=S.parsed.period;
    const ended=per?new Date(+per.to.slice(0,4),+per.to.slice(5,7)-1,+per.to.slice(8,10),+per.to.slice(11,13),+per.to.slice(14,16)):null;
    const open=ended&&Date.now()-ended.getTime()<45*60000;
    const perLine=per?`<p class="sv-per"><b>${per.periods>1?'Períodos':'Período'} ${esc(per.label)}</b> · ${esc(hm(per.from))} → ${esc(hm(per.to))}${S.periodOk?'':' · <span>se guarda sin período hasta aplicar la actualización de Supabase</span>'}</p>`:'';
    const openNote=open&&S.periodOk?`<p class="sv-note">Este período parece seguir abierto (termina ${esc(per.to.slice(11,16))}). Puedes subirlo igual: cuando subas el período cerrado se descuenta solo lo que falte.</p>`:'';
    const overlapNote=pv.overlap?`<p class="sv-note o">${fmt(pv.overlap)} ${pv.overlap===1?'línea se cruza':'líneas se cruzan'} con períodos que ya subiste por separado (este archivo los junta), así que no se ${pv.overlap===1?'aplica':'aplican'} para no contar dos veces. Sube los períodos de a uno.</p>`:'';
    frame(`<h3>Importar ventas del POS</h3>
      <p class="sv-sub">${esc(S.file)} · ventas del ${esc(range)}</p>${perLine}${S.notice?`<p class="sv-note g">${esc(S.notice)}</p>`:''}
      <div class="sv-sum"><span class="g">● ${fmt(pv.matched.length)} líneas con producto (${fmt(pv.units)} unidades)</span>
        ${pv.machine.lines?`<span class="g">${fmt(pv.machine.lines)} líneas de máquinas de café (${fmt(pv.machine.units)} vasos, solo para cuadrar el numeral)</span>`:''}${pv.noProduct.lines?`<span>${fmt(pv.noProduct.lines)} sin producto en Inventarios (se ignoran)</span>`:''}
        ${pv.topped?`<span class="g">${fmt(pv.topped)} ya cargadas en parte (se descuenta solo lo que faltaba)</span>`:''}${pv.already?`<span>${fmt(pv.already)} ya cargadas</span>`:''}${pv.overlap?`<span class="o">${fmt(pv.overlap)} se cruzan con períodos ya subidos (no se aplican)</span>`:''}${pv.changed?`<span class="o">${fmt(pv.changed)} con otra cantidad (no se tocan)</span>`:''}${pv.machineUpdated?`<span class="g">${fmt(pv.machineUpdated)} ventas de café con más vasos (se actualizan)</span>`:''}${pv.machineLower?`<span class="o">${fmt(pv.machineLower)} ventas de café con menos vasos (se conserva lo guardado)</span>`:''}${pv.machineFilled?`<span class="g">${fmt(pv.machineFilled)} ventas de café por completar con monto y nombre</span>`:''}
        ${pv.short?`<span class="r">${fmt(pv.short)} productos sin stock suficiente</span>`:''}</div>
      ${pv.products.length?`<div class="sv-t"><div class="sv-h"><span>Producto</span><span>Vendidas</span><span>Stock</span><span>Resultado</span></div>${rows}${pv.products.length>60?`<div class="sv-r"><small>… y ${pv.products.length-60} productos más</small></div>`:''}</div>`
        :(pv.machines.length||pv.machineUpdated||pv.machineLower||pv.machineFilled?'':'<p class="sv-note">Ninguna línea nueva coincide con un producto de Inventarios. Revisa que los productos tengan el código del POS.</p>')}
      ${pv.machines.length?`<div class="sv-t"><div class="sv-h"><span>Café (solo cuadra el numeral)</span><span>Vasos</span><span>Días</span><span></span></div>${machineRows}</div>`:''}
      ${pv.others.length?`<details class="sv-note"><summary>${fmt(pv.others.length)} códigos sin producto (se ignoran) — revisa si falta algún café</summary><div class="sv-t">${otherRows}${pv.others.length>15?`<div class="sv-r"><small>… y ${pv.others.length-15} más</small></div>`:''}</div></details>`:''}
      ${pv.others.length&&isAdmin()&&S.inventories.length?`<div class="sv-crcta"><div><b>¿Quieres que esas ventas también cuenten?</b><small>Crea en Inventarios los ${fmt(pv.others.length)} ${pv.others.length===1?'código que falta':'códigos que faltan'}, con el nombre del POS, y vuelve a esta vista previa.</small></div><button type="button" class="inv-btn" data-sv="create">Crear productos</button></div>`:''}
      ${openNote}${overlapNote}<p class="sv-note">Se ignoran las ventas hasta el día del saldo inicial de cada producto (ese conteo ya las incluye). Si el stock no alcanza, se descuenta hasta cero y se avisa la diferencia.</p>
      ${S.message?`<p class="sv-err">${esc(S.message)}</p>`:''}
      <div class="sv-f"><span></span><div class="sv-fa"><button type="button" class="inv-btn" data-sv="close">Cancelar</button><button type="button" class="inv-btn pri" data-sv="apply" ${(pv.matched.length||pv.machine.lines||pv.machineUpdated||pv.machineFilled)&&!S.busy?'':'disabled'}>${S.busy?(S.progress||'Descontando…'):(pv.unitsStock?`Descontar ${fmt(pv.unitsStock)} unidades`:'Registrar las ventas')}</button></div></div>`);
    return;
  }
  const r=S.result;
  // Los recién creados no tienen saldo inicial: su venta queda en Ventas y no es una falta de stock.
  const realShort=(r.shortfalls||[]).filter(item=>!S.created.has(String(item.code)));
  const shorts=realShort.slice(0,12).map(item=>`<div class="sv-r"><div><b>${esc(item.name)}</b><small>${esc(dmy(item.date))} · código ${esc(item.code)}</small></div><div class="sv-n bad"><b>faltaron ${fmt(item.sold-item.applied)}</b><small>de ${fmt(item.sold)} vendidas</small></div></div>`).join('');
  frame(`<h3>Ventas descontadas</h3>
    <p class="sv-sub">${fmt(r.applied_lines)} líneas · ${fmt(r.units_applied)} unidades descontadas del stock.</p>
    <div class="sv-sum">${r.topped?`<span class="g">${fmt(r.topped)} completadas con lo que faltaba del período</span>`:''}${r.already?`<span>${fmt(r.already)} ya estaban cargadas</span>`:''}${r.overlap?`<span class="o">${fmt(r.overlap)} se cruzan con períodos ya subidos (no se aplicaron)</span>`:''}${r.machine_lines?`<span class="g">${fmt(r.machine_lines)} líneas de máquinas de café registradas (${fmt(r.machine_units)} vasos)</span>`:''}${r.machine_updated?`<span class="g">${fmt(r.machine_updated)} ventas de café actualizadas</span>`:''}${r.machine_lower?`<span class="o">${fmt(r.machine_lower)} de café con menos vasos que lo guardado (sin cambios)</span>`:''}${r.machine_filled?`<span class="g">${fmt(r.machine_filled)} ventas de café completadas con monto y nombre</span>`:''}${r.no_product?`<span>${fmt(r.no_product)} sin producto (ignoradas)</span>`:''}${r.before_opening?`<span>${fmt(r.before_opening)} anteriores al saldo inicial (ignoradas)</span>`:''}${r.no_access?`<span>${fmt(r.no_access)} de otra área (ignoradas)</span>`:''}${(r.changed||[]).length?`<span class="o">${r.changed.length} con otra cantidad (no se tocaron)</span>`:''}</div>
    ${S.created.size?`<p class="sv-note g">Las ventas de los ${S.created.size===1?'producto recién creado':`${fmt(S.created.size)} productos recién creados`} quedaron en Ventas. Su stock se empieza a descontar cuando les cargues el saldo inicial (conteo de hoy).</p>`:''}
    ${realShort.length?`<p class="sv-note">El stock no alcanzó para ${realShort.length} ${realShort.length===1?'línea':'líneas'}: se descontó hasta cero. Suele indicar un saldo inicial o una recepción sin cargar.</p><div class="sv-t">${shorts}${realShort.length>12?`<div class="sv-r"><small>… y ${realShort.length-12} más</small></div>`:''}</div>`:''}
    <div class="sv-f"><span></span><button type="button" class="inv-btn pri" data-sv="close">Listo</button></div>`);
}

/* ------------------------------------------------------------- acciones */
const CHUNK=2500;
// Parte las líneas (ordenadas por fecha) en tramos de hasta «max» sin cortar un día, salvo que un día solo pase el tope.
function chunkByDay(lines,max){
  const out=[];let cur=[];
  const byDay=new Map();lines.forEach(l=>{if(!byDay.has(l.date))byDay.set(l.date,[]);byDay.get(l.date).push(l)});
  for(const day of byDay.values()){
    if(cur.length&&cur.length+day.length>max){out.push(cur);cur=[]}
    for(let i=0;i<day.length;i+=max){const piece=day.slice(i,i+max);if(cur.length+piece.length>max){out.push(cur);cur=[]}cur=cur.concat(piece)}
  }
  if(cur.length)out.push(cur);
  return out;
}
// Junta los resultados de los tramos: suma las cifras y une las listas.
function mergeResult(a,b){
  if(!a)return b;if(!b)return a;
  const out={...a};
  Object.keys(b).forEach(k=>{const x=a[k],y=b[k];out[k]=typeof x==='number'&&typeof y==='number'?x+y:Array.isArray(x)&&Array.isArray(y)?x.concat(y):y??x});
  return out;
}
async function onFile(file){
  if(!file||S.busy)return;
  if(file.size>MAX_BYTES){S.message='El archivo supera los 8 MB.';render();return}
  S.busy=true;S.message='';render();
  try{
    S.file=file.name;
    S.parsed=await readFile(file);
    await loadProducts();
    await loadMachineCodes();
    const dates=S.parsed.lines.map(line=>line.date).sort();
    try{await loadExisting(dates[0],dates[dates.length-1])}catch(_error){S.existing=new Map()}
    buildPreview();
    S.step='preview';
  }catch(error){
    S.message=error?.message||'No se pudo leer el archivo.';
  }finally{S.busy=false;render()}
}
async function apply(){
  if(S.busy||!(S.preview?.matched.length||S.preview?.machine.lines||S.preview?.machineUpdated||S.preview?.machineFilled))return;
  const period=filePeriod();
  const withPeriod=line=>period?{...line,period}:line;
  S.busy=true;S.message='';render();
  // El servidor recibe hasta 3.000 líneas por vez: un archivo de varios días se manda por tramos de días completos,
  // cada uno con su propio n° de solicitud (si se reintenta, los tramos ya aplicados no se repiten).
  const parts=chunkByDay(S.parsed.lines,CHUNK);
  if(!Array.isArray(S.requestId)||S.requestId.length!==parts.length)S.requestId=parts.map(()=>A().uuid());
  try{
    let result=null;
    for(let i=0;i<parts.length;i++){
      if(parts.length>1){S.progress=`Descontando ${i+1} de ${parts.length}…`;render()}
      const r=await A().applySales(S.requestId[i],companyId(),parts[i].map(line=>withPeriod(S.machineCodes.has(line.code)?{date:line.date,code:line.code,qty:line.qty,amount:line.amount||0,name:line.name||''}:{date:line.date,code:line.code,qty:line.qty})));
      result=mergeResult(result,r);
    }
    S.result=result;
    // Historial para la página de ventas; si falla, el descuento de stock ya quedó aplicado.
    for(const part of parts){try{await A().saveSalesHistory(companyId(),part.map(line=>withPeriod({date:line.date,code:line.code,qty:line.qty,amount:line.amount||0})))}catch(_error){}}
    S.step='done';
    S.requestId=null;
    try{window.dispatchEvent(new CustomEvent('inventory:changed'))}catch(_error){}
  }catch(error){
    S.message=error?.message||'No se pudieron descontar las ventas.';
  }finally{S.busy=false;S.progress='';render()}
}
function startCreate(){
  if(!S.preview||S.busy)return;
  const G=window.InventorySalesCalc;
  S.message='';
  const known=[...new Set([...S.products.values()].map(product=>product.category).filter(Boolean))];
  S.create={done:0,total:0,rows:S.preview.others.map(other=>{
    const g=G&&G.guess?G.guess(other.name,S.inventories,known):{inventoryId:(S.inventories.find(inv=>inv.code==='tienda')||S.inventories[0]||{}).id,category:''};
    return {code:other.code,name:String(other.name||'').trim(),qty:other.qty,inv:g.inventoryId,cat:g.category,coffee:Boolean(g.coffee),on:!g.coffee};
  })};
  S.step='create';render();
  const box=document.querySelector('#invSalesRoot .sv-m');if(box)box.scrollTop=0;
}
function countCreate(){
  const chosen=S.create.rows.filter(row=>row.on).length;
  const count=document.querySelector('#invSalesRoot [data-cr-count]');
  if(count)count.textContent=`${fmt(chosen)} de ${fmt(S.create.rows.length)} marcados`;
  const go=document.querySelector('#invSalesRoot [data-sv="create-go"]');
  if(go){go.disabled=!chosen;go.textContent=`Crear ${fmt(chosen)} ${chosen===1?'producto':'productos'}`}
}
async function runCreate(){
  if(S.busy)return;
  const list=S.create.rows.filter(row=>row.on&&row.inv);
  if(!list.length)return;
  S.busy=true;S.message='';S.create.done=0;S.create.total=list.length;render();
  const failed=[];let created=0;
  // De a 4 a la vez: cada producto es una llamada a inv_save_product (solo administrador).
  const queue=[...list];
  const worker=async()=>{
    while(queue.length){
      const row=queue.shift();
      try{await A().saveProduct(row.inv,{code:row.code,name:(row.name||`Código ${row.code}`).slice(0,120),category:String(row.cat||'').trim().slice(0,60),min_stock:0});created++;S.created.add(String(row.code))}
      catch(error){failed.push(`${row.name||row.code} (${row.code}): ${error?.message||'no se pudo crear'}`)}
      S.create.done++;
      const go=document.querySelector('#invSalesRoot [data-sv="create-go"]');
      if(go)go.textContent=`Creando ${fmt(S.create.done)} de ${fmt(S.create.total)}…`;
    }
  };
  await Promise.all([worker(),worker(),worker(),worker()]);
  try{await loadProducts()}catch(_error){}
  buildPreview();
  S.busy=false;
  S.notice=`Se ${created===1?'creó 1 producto':`crearon ${fmt(created)} productos`}. Sus ventas ya cuentan en esta importación.`;
  S.message=failed.length?`No se ${failed.length===1?'pudo crear 1 producto':`pudieron crear ${failed.length} productos`}: ${failed.slice(0,5).join(' · ')}${failed.length>5?' …':''}`:'';
  S.step='preview';render();
  const box=document.querySelector('#invSalesRoot .sv-m');if(box)box.scrollTop=0;
  try{window.dispatchEvent(new CustomEvent('inventory:changed'))}catch(_error){}
}
function close(){S.open=false;render()}
function open(){
  if(!A()||!companyId()){alert('Inventarios no está disponible.');return}
  Object.assign(S,{open:true,busy:false,step:'pick',message:'',notice:'',create:null,created:new Set(),file:'',parsed:null,preview:null,result:null,requestId:null,periodOk:false});
  render();
}

document.addEventListener('click',event=>{
  const target=event.target.closest('[data-sv],[data-act="sales-import"]');
  if(!target)return;
  if(target.dataset.act==='sales-import'){open();return}
  if(!S.open)return;
  const action=target.dataset.sv;
  if(action==='bg'){if(event.target===target&&!S.busy)close();return}
  if(action==='close'&&!S.busy)close();
  if(action==='apply')apply();
  if(action==='create')startCreate();
  if(action==='create-back'&&!S.busy){S.step='preview';S.message='';render()}
  if(action==='create-go')runCreate();
  if((action==='create-all'||action==='create-none')&&S.create&&!S.busy){S.create.rows.forEach(row=>{row.on=action==='create-all'});render()}
});
document.addEventListener('change',event=>{
  if(S.open&&event.target&&event.target.id==='svFile')onFile(event.target.files&&event.target.files[0]);
  const t=event.target;
  if(S.open&&S.step==='create'&&S.create&&t&&t.dataset){
    if(t.dataset.crOn!==undefined){const row=S.create.rows[+t.dataset.crOn];if(row){row.on=t.checked;t.closest('.sv-cr')?.classList.toggle('off',!t.checked);countCreate()}}
    if(t.dataset.crInv!==undefined){const row=S.create.rows[+t.dataset.crInv];if(row)row.inv=t.value}
  }
});
document.addEventListener('input',event=>{
  const t=event.target;
  if(S.open&&S.step==='create'&&S.create&&t&&t.dataset&&t.dataset.crCat!==undefined){const row=S.create.rows[+t.dataset.crCat];if(row)row.cat=t.value}
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&S.open&&!S.busy)close()});

// «Subir lo del día»: abre la importación con el archivo ya elegido y muestra la vista previa de siempre.
function openWith(file){open();if(S.open&&file)onFile(file)}
window.InventorySales={open,openWith,readFile,state:S};
})();
