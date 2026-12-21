/* Centro de Control de Efectivo: lectores del reporte de conciliaciones de iTam (.xls) y del historial de
   depósitos de Brink's (.xlsx), del resumen de estación de Aramco (.xlsx), más la equivalencia de nombres.
   Funciones puras sobre filas (arreglo de arreglos), sin DOM ni red: se prueban con node (cash-import.test.js).
   El .xlsx de Brink's viene como ZIP con «data descriptors» y entradas sin comprimir, que SheetJS 0.18.5 no abre
   («Bad compressed size»); por eso trae su propio lector de .xlsx (readXlsxRows), que usa DecompressionStream.
   El .xls de iTam es BIFF y se lee con SheetJS (cargado por la pantalla). */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const norm=value=>String(value??'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const normRut=value=>String(value??'').replace(/[^0-9kK]/g,'').toUpperCase().replace(/^0+/,'');

/* ------------------------------------------------------------------ montos y fechas */
// «$1.085.199», «-$1.000», «$-1.000», «($1.000)», 1085199 -> número entero en pesos (NaN si no se puede leer).
function toMoney(value){
  if(typeof value==='number')return Number.isFinite(value)?Math.round(value):NaN;
  let text=String(value??'').trim();
  if(!text)return 0;
  let neg=false;
  if(/^\(.*\)$/.test(text)){neg=true;text=text.slice(1,-1)}
  if(text.includes('-')){neg=!neg;text=text.replace(/-/g,'')}
  text=text.replace(/[$\s]/g,'');
  if(!/^[\d.,]+$/.test(text))return NaN;
  if(text.includes(','))text=text.replace(/\./g,'').replace(',','.');
  else text=text.replace(/\./g,'');
  const n=Number(text);
  return Number.isFinite(n)?(neg?-1:1)*Math.round(n):NaN;
}
// Fecha y hora local de Chile tal como la muestra el archivo: número de serie de Excel, Date o texto
// «dd-mm-yyyy hh:mm:ss». Devuelve {date:'YYYY-MM-DD', time:'HH:MM:SS', iso:'YYYY-MM-DDTHH:MM:SS'} o null.
function toLocalDateTime(value){
  let y,m,d,hh=0,mi=0,ss=0;
  if(typeof value==='number'&&Number.isFinite(value)&&value>20000&&value<80000){
    const days=Math.floor(value),secs=Math.round((value-days)*86400);
    const base=new Date(Date.UTC(1899,11,30)+days*864e5+Math.floor(secs/86400)*864e5);
    y=base.getUTCFullYear();m=base.getUTCMonth()+1;d=base.getUTCDate();
    const s=secs%86400;hh=Math.floor(s/3600);mi=Math.floor(s%3600/60);ss=s%60;
  }else if(value instanceof Date&&!Number.isNaN(value.getTime())){
    y=value.getFullYear();m=value.getMonth()+1;d=value.getDate();hh=value.getHours();mi=value.getMinutes();ss=value.getSeconds();
  }else{
    const t=String(value??'').trim();
    let x=t.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if(x){d=+x[1];m=+x[2];y=+x[3];hh=+(x[4]||0);mi=+(x[5]||0);ss=+(x[6]||0)}
    else if((x=t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/))){y=+x[1];m=+x[2];d=+x[3];hh=+(x[4]||0);mi=+(x[5]||0);ss=+(x[6]||0)}
    else return null;
  }
  if(!(y>=2000&&y<=2100&&m>=1&&m<=12&&d>=1&&d<=31&&hh<24&&mi<60&&ss<60))return null;
  const date=`${y}-${pad(m)}-${pad(d)}`,time=`${pad(hh)}:${pad(mi)}:${pad(ss)}`;
  return {date,time,iso:`${date}T${time}`};
}

/* ------------------------------------------------------------------ lector .xlsx propio */
const XML_ENT={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
const unxml=s=>String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi,(all,e)=>e[0]==='#'?String.fromCodePoint(e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):parseInt(e.slice(1),10)):(XML_ENT[e]??all));
const colIndex=ref=>{const letters=String(ref).match(/^[A-Z]+/i)?.[0]?.toUpperCase()||'A';let n=0;for(const ch of letters)n=n*26+ch.charCodeAt(0)-64;return n-1};
const texts=xml=>{let out='';xml.replace(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g,(_,t)=>{out+=unxml(t);return ''});return out};

async function inflateRaw(bytes){
  if(typeof DecompressionStream==='undefined')throw new Error('Este navegador no puede abrir archivos .xlsx (falta DecompressionStream).');
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
// Lee las entradas del ZIP desde el directorio central (allí los tamaños son correctos aunque haya data descriptors).
async function unzip(buffer){
  const u8=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
  const dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
  let eocd=-1;
  for(let i=u8.length-22;i>=Math.max(0,u8.length-65557);i--)if(dv.getUint32(i,true)===0x06054b50){eocd=i;break}
  if(eocd<0)throw new Error('El archivo no es un .xlsx válido.');
  const count=dv.getUint16(eocd+10,true);
  let p=dv.getUint32(eocd+16,true);
  const files={},dec=new TextDecoder();
  for(let k=0;k<count;k++){
    if(dv.getUint32(p,true)!==0x02014b50)throw new Error('El archivo .xlsx está dañado.');
    const method=dv.getUint16(p+10,true),csize=dv.getUint32(p+20,true);
    const nlen=dv.getUint16(p+28,true),xlen=dv.getUint16(p+30,true),clen=dv.getUint16(p+32,true),off=dv.getUint32(p+42,true);
    const name=dec.decode(u8.subarray(p+46,p+46+nlen));
    files[name]={method,csize,off};
    p+=46+nlen+xlen+clen;
  }
  return {
    names:Object.keys(files),
    async text(name){
      const f=files[name];if(!f)return null;
      const start=f.off+30+dv.getUint16(f.off+26,true)+dv.getUint16(f.off+28,true);
      const raw=u8.subarray(start,start+f.csize);
      const data=f.method===0?raw:f.method===8?await inflateRaw(raw):null;
      if(!data)throw new Error('El .xlsx usa una compresión no soportada.');
      return dec.decode(data);
    }
  };
}
// Primera hoja del libro como arreglo de filas. Números como número; textos (compartidos o en línea) como texto.
async function readXlsxRows(buffer){
  const zip=await unzip(buffer);
  let sheetPath='xl/worksheets/sheet1.xml';
  const wb=await zip.text('xl/workbook.xml'),rels=await zip.text('xl/_rels/workbook.xml.rels');
  if(wb&&rels){
    const rid=wb.match(/<(?:\w+:)?sheet\s[^>]*?r:id="([^"]+)"/)?.[1];
    const target=rid&&rels.match(new RegExp(`<(?:\\w+:)?Relationship\\s[^>]*?Id="${rid}"[^>]*?Target="([^"]+)"`))?.[1]
      ||rid&&rels.match(new RegExp(`<(?:\\w+:)?Relationship\\s[^>]*?Target="([^"]+)"[^>]*?Id="${rid}"`))?.[1];
    if(target)sheetPath=target.startsWith('/')?target.slice(1):`xl/${target.replace(/^\.\//,'')}`;
  }
  const xml=await zip.text(sheetPath);
  if(!xml)throw new Error('El .xlsx no trae hojas.');
  const sstXml=await zip.text('xl/sharedStrings.xml');
  const sst=[];
  if(sstXml)sstXml.replace(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g,(_,si)=>{sst.push(texts(si));return ''});
  const rows=[];
  xml.replace(/<(?:\w+:)?row(\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?row>/g,(_,attrs,body)=>{
    const r=Number(String(attrs||'').match(/\sr="(\d+)"/)?.[1]||rows.length+1)-1;
    const row=[];
    body.replace(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g,(__,ca='',inner='')=>{
      const ref=ca.match(/\sr="([A-Z]+\d+)"/i)?.[1],t=ca.match(/\st="(\w+)"/)?.[1]||'n';
      const v=inner.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
      let val=null;
      if(t==='inlineStr')val=texts(inner);
      else if(t==='s')val=v==null?null:(sst[Number(v)]??null);
      else if(t==='str'||t==='e')val=v==null?null:unxml(v);
      else if(t==='b')val=v==='1';
      else if(v!=null&&v!==''){const n=Number(v);val=Number.isFinite(n)?n:unxml(v)}
      row[ref?colIndex(ref):row.length]=val;
      return '';
    });
    for(let i=0;i<row.length;i++)if(row[i]===undefined)row[i]=null;
    rows[r]=row;
    return '';
  });
  for(let i=0;i<rows.length;i++)if(!rows[i])rows[i]=[];
  return rows;
}

/* ------------------------------------------------------------------ Brink's */
const BRINKS_COLS={
  machine:['maquina'],point:['punto de servicio'],service:['servicio'],txId:['id transaccion'],userId:['id usuario'],
  userName:['usuario'],amount:['monto certificado'],dc:['dc'],depositDate:['fecha deposito'],startedAt:['inicio'],
  endedAt:['fin'],brinksAt:['fecha brinks']
};
const BRINKS_REQUIRED=['txId','userId','userName','amount','startedAt','depositDate','brinksAt','machine','point'];

// rows: filas de la hoja. Devuelve {ok:true, txs, total, from, to, warnings} o {ok:false, error}.
function parseBrinks(rows){
  if(!Array.isArray(rows)||!rows.length)return {ok:false,error:'El archivo está vacío.'};
  const hi=rows.slice(0,10).findIndex(r=>Array.isArray(r)&&r.some(c=>norm(c)==='id transaccion'));
  if(hi<0)return {ok:false,error:'No parece un historial de depósitos de Brink\'s: no encuentro la columna «ID Transacción».'};
  const head=rows[hi].map(norm),col={};
  Object.entries(BRINKS_COLS).forEach(([k,names])=>{const i=head.findIndex(h=>names.includes(h));if(i>=0)col[k]=i});
  const faltan=BRINKS_REQUIRED.filter(k=>col[k]===undefined);
  if(faltan.length)return {ok:false,error:`Al historial de Brink's le faltan columnas: ${faltan.map(k=>BRINKS_COLS[k][0]).join(', ')}.`};
  const txs=[],warnings=[],vistos=new Set();
  for(let i=hi+1;i<rows.length;i++){
    const r=rows[i]||[];
    if(!r.some(c=>c!==null&&c!==''))continue;
    const fila=i+1,get=k=>col[k]===undefined?null:r[col[k]];
    const txId=String(get('txId')??'').trim();
    if(!txId)return {ok:false,error:`Fila ${fila}: falta el ID de transacción.`};
    if(vistos.has(txId)){warnings.push(`Fila ${fila}: la transacción ${txId} viene repetida en el archivo; se toma una sola vez.`);continue}
    const amount=toMoney(get('amount'));
    if(!Number.isFinite(amount)||amount<=0)return {ok:false,error:`Fila ${fila}: el monto certificado no es válido.`};
    const started=toLocalDateTime(get('startedAt')),brinks=toLocalDateTime(get('brinksAt')),dep=toLocalDateTime(get('depositDate'));
    // «Inicio» fija la jornada y el turno: sin ella no se puede conciliar. La fecha Brink's y la de abono son
    // informativas: Brink's a veces las exporta vacías o como 01-01-1900; se guardan vacías y se avisa.
    if(!started)return {ok:false,error:`Fila ${fila}: la fecha y hora de inicio del depósito no se puede leer.`};
    if(!brinks||!dep)warnings.push(`Fila ${fila}: la transacción ${txId} trae ${!dep&&!brinks?'la fecha de depósito y la fecha Brink\'s':!dep?'la fecha de depósito (abono)':'la fecha Brink\'s'} en blanco o inválida; se importa sin ese dato.`);
    const ended=toLocalDateTime(get('endedAt'));
    vistos.add(txId);
    txs.push({
      txId,machine:String(get('machine')??'').trim(),point:String(get('point')??'').trim(),service:String(get('service')??'').trim(),
      userId:normRut(get('userId')),userName:String(get('userName')??'').replace(/\s+/g,' ').trim(),amount,
      dc:Number.isFinite(toMoney(get('dc')))?toMoney(get('dc')):0,
      startedAt:started.iso,endedAt:ended?ended.iso:started.iso,brinksAt:brinks?brinks.iso:null,
      depositDate:dep?dep.date:null        // fecha de abono que informa Brink's (para la liquidación), distinta de la fecha en que se hizo
    });
  }
  if(!txs.length)return {ok:false,error:'El historial de Brink\'s no trae transacciones.'};
  txs.sort((a,b)=>a.startedAt<b.startedAt?-1:a.startedAt>b.startedAt?1:0);
  const total=txs.reduce((s,t)=>s+t.amount,0);
  if(txs.some(t=>t.dc))warnings.push('Hay transacciones con DC distinto de 0: revísalas con Brink\'s.');
  return {ok:true,kind:'brinks',txs,total,from:txs[0].startedAt.slice(0,10),to:txs[txs.length-1].startedAt.slice(0,10),warnings};
}

/* ------------------------------------------------------------------ iTam */
// El reporte de conciliaciones no trae encabezados de columna ni fecha: la fila 1 es el título
// («Conciliaciones 9319 RD Coltauco - 359 - 1») y cada fila siguiente es [ , trabajadora, medio de pago, 8 montos].
// Autoservicio: el pago en el surtidor (medio «PES», a nombre de «PES Autoservicio») no es una persona: no se
// identifica, no lleva efectivo esperado y su venta se muestra aparte.
const isSelfService=(worker,method)=>/autoservicio/.test(norm(worker))||norm(method)==='pes';
// El efectivo esperado es la última columna de la fila «Efectivo». Los 8 montos se guardan tal cual (c1..c8) para
// el análisis; la venta del medio es la tercera (c3). La fecha operativa la elige quien importa.
function parseItam(rows){
  if(!Array.isArray(rows)||!rows.length)return {ok:false,error:'El archivo está vacío.'};
  const title=String((rows[0]||[]).find(c=>c!=null&&String(c).trim())??'').trim();
  if(!/^conciliaciones\b/i.test(norm(title)))return {ok:false,error:'No parece un reporte de conciliaciones de iTam: la primera fila debería decir «Conciliaciones …».'};
  const lines=[],workers={},byMethod={},vistos=new Set();
  for(let i=1;i<rows.length;i++){
    const r=rows[i]||[];
    if(!r.some(c=>c!==null&&c!==''))continue;
    const fila=i+1;
    const worker=String(r[1]??'').replace(/\s+/g,' ').trim(),method=String(r[2]??'').replace(/\s+/g,' ').trim();
    if(!worker||!method)return {ok:false,error:`Fila ${fila}: falta la trabajadora o el medio de pago.`};
    const values=[];
    for(let c=3;c<=10;c++){const v=toMoney(r[c]);if(!Number.isFinite(v))return {ok:false,error:`Fila ${fila}: hay un monto que no se puede leer.`};values.push(v)}
    const key=`${norm(worker)}|${norm(method)}`;
    if(vistos.has(key))return {ok:false,error:`Fila ${fila}: ${worker} tiene dos veces el medio «${method}».`};
    vistos.add(key);
    const isCash=norm(method)==='efectivo';
    const line={worker,method,isCash,values,sales:values[2],cash:isCash?values[7]:0,self:isSelfService(worker,method)};
    lines.push(line);
    byMethod[method]=(byMethod[method]||0)+line.sales;
    if(line.self)continue;
    const w=workers[worker]=workers[worker]||{worker,cash:0,sales:0,methods:{}};
    w.methods[method]=(w.methods[method]||0)+line.sales;w.sales+=line.sales;w.cash+=line.cash;
  }
  if(!lines.length)return {ok:false,error:'El reporte de iTam no trae líneas.'};
  const warnings=[];
  lines.filter(l=>!l.isCash&&!l.self&&l.values[7]!==0).forEach(l=>warnings.push(`${l.worker} · ${l.method}: trae monto en la columna de efectivo y no se cuenta como efectivo.`));
  Object.values(workers).filter(w=>!lines.some(l=>l.worker===w.worker&&l.isCash)).forEach(w=>warnings.push(`${w.worker} no tiene línea de efectivo: su efectivo esperado queda en $0.`));
  const ref=title.match(/-\s*(\d+)\s*-\s*(\d+)\s*$/);
  return {ok:true,kind:'itam',title,closure:ref?`${ref[1]}-${ref[2]}`:'',lines,workers:Object.values(workers),
    cashTotal:lines.reduce((s,l)=>s+l.cash,0),salesTotal:lines.reduce((s,l)=>s+l.sales,0),selfTotal:lines.filter(l=>l.self).reduce((s,l)=>s+l.sales,0),byMethod,warnings};
}

/* ------------------------------------------------------------------ Aramco */
/* «Resumen de estación» de iTam, una fila por día calendario y, al final, una fila de totales sin fecha (se ignora).
   Viene en dos formatos y los dos se guardan igual:
   - simple: Venta Consignada, Venta Electrónica, Propina / Vuelto, Venta Efectivo, Efectivo Depositado, Ingresos
     Manuales, Pago Itam y Deuda Efectivo.
   - con detalle por medio de pago (se actualiza a diario): Venta Total y, por medio (Efectivo, APP-ARAMCO, Transbank,
     Klap, MercadoPago…), Venta, Pago, CTG, Propina / Vuelto y Deuda; más Consignada, Diferencia Consignada y Pago
     Itam. Ahí la venta en efectivo de Aramco es Venta Efectivo + su propina / vuelto + Diferencia Consignada, el
     depositado es Pago Efectivo y la deuda es venta en efectivo − depositado − ingreso manual − CTG − Pago Itam
     (con el formato simple esas cuentas dan las mismas cifras).
   Un día con Consignada 0 es un día que Aramco todavía no cierra: con detalle por medio de pago su deuda es
   preliminar (sale de la venta de la estación); en el simple no se puede calcular. Un día sin ningún monto no se
   guarda. */
const ARAMCO_COLS={
  day:['fecha'],local:['local'],venta_consignada:['venta consignada'],venta_electronica:['venta electronica'],
  propina_vuelto:['propina / vuelto','propina/vuelto','propina vuelto'],venta_efectivo:['venta efectivo'],
  efectivo_depositado:['efectivo depositado'],ingresos_manuales:['ingresos manuales'],pago_itam:['pago itam'],deuda_efectivo:['deuda efectivo']
};
const ARAMCO_REQUIRED=['day','venta_consignada','venta_electronica','venta_efectivo','efectivo_depositado','pago_itam','deuda_efectivo'];
const ARAMCO_MONEY=['venta_consignada','venta_electronica','propina_vuelto','venta_efectivo','efectivo_depositado','ingresos_manuales','pago_itam','deuda_efectivo'];
const PROPINA=['propina / vuelto','propina/vuelto','propina vuelto'];

// Columnas del formato con detalle: por cada medio, sus columnas Venta/Pago/CTG/Propina/Deuda (las «Propina / Vuelto»
// se repiten: cada una es del medio cuya «Venta …» la precede). Devuelve null si no es ese formato.
function aramcoDetailCols(head){
  const at=name=>head.indexOf(name);
  if(at('pago efectivo')<0||at('venta efectivo')<0||at('consignada')<0)return null;
  const methods={},order=[];let cur=null;
  head.forEach((h,i)=>{
    const m=h.match(/^venta (.+)$/);
    if(m&&m[1]!=='total'){cur=m[1];methods[cur]={venta:i};order.push(cur);return}
    if(!cur)return;
    const g=methods[cur];
    if(PROPINA.includes(h)){if(g.propina==null)g.propina=i;return}
    const k=h.match(/^(pago|ctg|deuda) (.+)$/);
    if(k&&k[2]===cur)g[k[1]]=i;
    else if(h==='ingreso manual'&&cur==='efectivo')g.manual=i;
  });
  return {day:at('fecha'),local:at('local'),total:at('venta total'),consignada:at('consignada'),dif:at('diferencia consignada'),
    pagoItam:at('pago itam'),methods,order};
}

// rows: filas de la hoja. Devuelve {ok:true, format, days, from, to, local, totals, warnings} o {ok:false, error}.
function parseAramco(rows){
  if(!Array.isArray(rows)||!rows.length)return {ok:false,error:'El archivo está vacío.'};
  const hi=rows.slice(0,10).findIndex(r=>Array.isArray(r)&&r.some(c=>norm(c)==='fecha')&&r.some(c=>['efectivo depositado','pago efectivo'].includes(norm(c))));
  if(hi<0)return {ok:false,error:'No parece un resumen de estación de Aramco: no encuentro las columnas «Fecha» y «Efectivo Depositado» (o «Pago Efectivo»).'};
  const head=rows[hi].map(norm);
  const D=head.includes('efectivo depositado')?null:aramcoDetailCols(head);
  let col={};
  if(D){
    const ef=D.methods.efectivo||{};
    const faltan=[['consignada',D.consignada],['pago itam',D.pagoItam],['venta efectivo',ef.venta],['pago efectivo',ef.pago]].filter(([,i])=>i==null||i<0).map(([n])=>n);
    if(faltan.length)return {ok:false,error:`Al resumen de Aramco le faltan columnas: ${faltan.join(', ')}.`};
  }else{
    for(const [k,names] of Object.entries(ARAMCO_COLS)){const i=head.findIndex(h=>names.includes(h));if(i>=0)col[k]=i}
    const faltan=ARAMCO_REQUIRED.filter(k=>col[k]==null);
    if(faltan.length)return {ok:false,error:`Al resumen de Aramco le faltan columnas: ${faltan.map(k=>ARAMCO_COLS[k][0]).join(', ')}.`};
  }
  const dayCol=D?D.day:col.day,localCol=D?D.local:col.local;
  const days=[],vistos=new Set(),locales=new Set(),warnings=[],dmy=iso=>iso.split('-').reverse().join('-');
  for(let i=hi+1;i<rows.length;i++){
    const r=rows[i]||[];
    if(!r.some(c=>c!==null&&c!==''))continue;
    const fila=i+1,raw=r[dayCol];
    if(raw==null||String(raw).trim()==='')continue; // fila de totales
    const dt=toLocalDateTime(raw);
    if(!dt)return {ok:false,error:`Fila ${fila}: la fecha «${String(raw).trim()}» no se puede leer.`};
    if(vistos.has(dt.date))return {ok:false,error:`Fila ${fila}: el día ${dmy(dt.date)} aparece dos veces.`};
    vistos.add(dt.date);
    const money=(idx,name)=>{if(idx==null||idx<0)return 0;const v=toMoney(r[idx]);if(!Number.isFinite(v))throw new Error(`Fila ${fila}: el monto de «${name}» no se puede leer.`);return v};
    const day={day:dt.date,local:localCol==null||localCol<0?'':String(r[localCol]??'').replace(/\s+/g,' ').trim()};
    try{
      if(D){
        const ef=D.methods.efectivo,v={};
        for(const m of D.order){const g=D.methods[m];v[m]={venta:money(g.venta,`venta ${m}`),pago:money(g.pago,`pago ${m}`),ctg:money(g.ctg,`ctg ${m}`),
          propina:money(g.propina,'propina / vuelto'),deuda:money(g.deuda,`deuda ${m}`),manual:money(g.manual,'ingreso manual')}}
        const total=money(D.total,'venta total'),cons=money(D.consignada,'consignada'),dif=money(D.dif,'diferencia consignada'),pi=money(D.pagoItam,'pago itam');
        const e=v.efectivo,elec=D.order.filter(m=>m!=='efectivo').reduce((a,m)=>a+v[m].venta,0);
        day.venta_consignada=cons;day.venta_electronica=elec;day.propina_vuelto=e.propina;
        day.venta_efectivo=e.venta+e.propina+dif;day.efectivo_depositado=e.pago;day.ingresos_manuales=e.manual;day.pago_itam=pi;
        day.deuda_efectivo=day.venta_efectivo-e.pago-e.manual-e.ctg-pi;
        day.empty=!total&&!e.pago&&!cons&&!pi&&!elec;
        if(!day.empty&&total&&total!==e.venta+elec)warnings.push(`${dmy(dt.date)}: la venta total no es la suma de la venta de cada medio de pago.`);
        if(cons&&cons-total!==dif)warnings.push(`${dmy(dt.date)}: la diferencia consignada no es consignada − venta total.`);
        day.preliminar=!cons&&!day.empty;
        // Para el cruce con iTam: venta total, efectivo de la estación (sin propina ni diferencia) y cada medio de pago.
        day.venta_total=total;day.venta_efectivo_pos=e.venta;day.diferencia_consignada=dif;
        day.medios=Object.fromEntries(D.order.map(m=>[m,v[m]]));
      }else{
        for(const k of ARAMCO_MONEY)day[k]=money(col[k],ARAMCO_COLS[k][0]);
        day.empty=ARAMCO_MONEY.every(k=>!day[k]);
        day.preliminar=false;
      }
    }catch(err){return {ok:false,error:err.message}}
    day.open=day.venta_consignada===0;
    if(day.empty)continue;
    if(day.local)locales.add(day.local);
    delete day.empty;
    days.push(day);
  }
  if(!days.length)return {ok:false,error:'El resumen de Aramco no trae días.'};
  if(locales.size>1)return {ok:false,error:`El resumen trae más de un local (${[...locales].join(', ')}). Descarga el resumen de un solo local.`};
  days.sort((a,b)=>a.day<b.day?-1:1);
  if(!D)for(const d of days){
    if(d.open)continue;
    if(d.venta_consignada-d.venta_electronica+d.propina_vuelto!==d.venta_efectivo)
      warnings.push(`${dmy(d.day)}: la venta en efectivo no es consignada − electrónica + propina / vuelto.`);
    if(d.venta_efectivo-d.efectivo_depositado-d.ingresos_manuales-d.pago_itam!==d.deuda_efectivo)
      warnings.push(`${dmy(d.day)}: la deuda no es efectivo − depositado − ingresos manuales − pago iTam.`);
  }
  const open=days.filter(d=>d.open),pl=open.length===1?'':'s',lista=open.map(d=>dmy(d.day)).join(', ');
  if(open.length)warnings.push(D
    ?`${lista}: Aramco todavía no cierra ${open.length===1?'ese día':'esos días'} (sin venta consignada). Su deuda se muestra como preliminar y no se suma hasta que cierre${open.length===1?'':'n'}.`
    :`${lista}: Aramco todavía no cierra ${open.length===1?'ese día':'esos días'} (venta consignada en $0). Se guarda${pl===''?'':'n'}, pero no se cuenta${pl===''?'':'n'} en la deuda hasta que cierre${pl===''?'':'n'}.`);
  const sum=(l,k)=>l.reduce((s,d)=>s+d[k],0),closed=days.filter(d=>!d.open);
  return {ok:true,kind:'aramco',format:D?'detalle':'simple',days,from:days[0].day,to:days[days.length-1].day,local:[...locales][0]||'',
    totals:{deuda:sum(closed,'deuda_efectivo'),preliminar:sum(days.filter(d=>d.preliminar),'deuda_efectivo'),pago:sum(days,'pago_itam'),
      depositado:sum(days,'efectivo_depositado'),closed:closed.length,open:open.length},warnings};
}

/* ------------------------------------------------------------------ liquidación Klap (CSV) */
// Texto CSV -> filas. Acepta «;» o «,», comillas dobles y la marca BOM del comienzo.
function parseCsv(text){
  const t=String(text??'').replace(/^﻿/,'');
  const first=t.split(/\r?\n/,1)[0]||'';
  const sep=(first.match(/;/g)||[]).length>=(first.match(/,/g)||[]).length?';':',';
  const rows=[];let row=[],cell='',q=false;
  for(let i=0;i<t.length;i++){
    const ch=t[i];
    if(q){
      if(ch==='"'){if(t[i+1]==='"'){cell+='"';i++}else q=false}
      else cell+=ch;
    }else if(ch==='"')q=true;
    else if(ch===sep){row.push(cell);cell=''}
    else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&t[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell=''}
    else cell+=ch;
  }
  if(cell!==''||row.length){row.push(cell);rows.push(row)}
  return rows.filter(r=>r.some(c=>String(c).trim()!==''));
}

/* Liquidación de ventas Klap (portal de comercios). Solo se guarda lo necesario para cuadrar la venta con lo abonado:
   código MC, terminal, código de sucursal, fechas, número de liquidación, tipo, cuotas, montos, marca y emisor.
   Se descartan siempre RUT, nombres, cuenta y titular del abono, correo, número de tarjeta y código de autorización. */
const KLAP_COLS={
  code:['codigo mc'],terminal:['terminal'],branch_code:['codigo sucursal'],liquidation_date:['fecha liquidacion'],
  liquidation_number:['numero liquidacion'],sale_date:['fecha venta'],tx_type:['tipo tx','tipo transaccion'],installments:['cuotas'],
  sale:['monto venta'],tip:['propina'],total:['total'],commission:['comision'],paid:['monto pagado'],payment_date:['fecha pago'],
  brand:['marca'],issuer:['emisor']
};
const KLAP_REQUIRED=['code','sale_date','sale','total','paid'];
function parseKlap(rows){
  if(!Array.isArray(rows)||!rows.length)return {ok:false,error:'El archivo está vacío.'};
  const head=(rows[0]||[]).map(norm);
  const col={};
  for(const [k,names] of Object.entries(KLAP_COLS)){const i=head.findIndex(h=>names.includes(h));if(i>=0)col[k]=i}
  if(col.code==null||col.sale_date==null)return {ok:false,error:'No parece una liquidación de Klap: no encuentro las columnas «codigo mc» y «fecha venta».'};
  const faltan=KLAP_REQUIRED.filter(k=>col[k]==null);
  if(faltan.length)return {ok:false,error:`A la liquidación de Klap le faltan columnas: ${faltan.map(k=>KLAP_COLS[k][0]).join(', ')}.`};
  const txs=[],vistos=new Set(),warnings=[],dmy=iso=>iso.split('-').reverse().join('-');
  const txt=(r,k,max)=>col[k]==null?null:(String(r[col[k]]??'').replace(/\s+/g,' ').trim().slice(0,max)||null);
  for(let i=1;i<rows.length;i++){
    const r=rows[i]||[],fila=i+1;
    const code=String(r[col.code]??'').trim();
    if(!code)return {ok:false,error:`Fila ${fila}: falta el código MC.`};
    if(vistos.has(code))return {ok:false,error:`Fila ${fila}: la transacción ${code} viene dos veces.`};
    vistos.add(code);
    const date=k=>{if(col[k]==null)return null;const raw=r[col[k]];if(raw==null||String(raw).trim()==='')return null;const d=toLocalDateTime(raw);if(!d)throw new Error(`Fila ${fila}: la fecha «${String(raw).trim()}» no se puede leer.`);return d.date};
    const money=k=>{if(col[k]==null)return 0;const v=toMoney(r[col[k]]);if(!Number.isFinite(v))throw new Error(`Fila ${fila}: el monto de «${KLAP_COLS[k][0]}» no se puede leer.`);return v};
    let tx;
    try{
      tx={code:code.slice(0,40),terminal:txt(r,'terminal',30),branch_code:txt(r,'branch_code',30),sale_date:date('sale_date'),
        liquidation_date:date('liquidation_date'),liquidation_number:txt(r,'liquidation_number',40),payment_date:date('payment_date'),
        tx_type:txt(r,'tx_type',40),installments:col.installments==null?0:(parseInt(r[col.installments],10)||0),
        sale:money('sale'),tip:money('tip'),total:money('total'),commission:money('commission'),paid:money('paid'),
        brand:txt(r,'brand',40),issuer:txt(r,'issuer',60)};
    }catch(err){return {ok:false,error:err.message}}
    if(!tx.sale_date)return {ok:false,error:`Fila ${fila}: falta la fecha de venta.`};
    if(tx.total-tx.commission!==tx.paid)warnings.push(`${code}: lo pagado no es total − comisión.`);
    txs.push(tx);
  }
  if(!txs.length)return {ok:false,error:'La liquidación de Klap no trae transacciones.'};
  const terms=new Set(txs.map(t=>t.terminal).filter(Boolean));
  if(terms.size>1)warnings.push(`La liquidación trae ${terms.size} terminales: revisa que sean todos de la tienda.`);
  if(warnings.length>5)warnings.splice(5,warnings.length-5,`…y ${warnings.length-5} avisos más.`);
  const days=[...new Set(txs.map(t=>t.sale_date))].sort(),sum=k=>txs.reduce((s,t)=>s+t[k],0);
  return {ok:true,kind:'klap',txs,from:days[0],to:days[days.length-1],days:days.length,terminals:[...terms],
    totals:{n:txs.length,sale:sum('sale'),total:sum('total'),commission:sum('commission'),paid:sum('paid')},warnings};
}

/* ------------------------------------------------------------------ equivalencia de nombres */
const tokens=name=>norm(name).split(' ').filter(t=>t.length>1);
// ¿Mismo nombre salvo mayúsculas, tildes y espacios? Es la única equivalencia que se acepta sin confirmar.
const sameName=(a,b)=>!!norm(a)&&norm(a)===norm(b);
// Sugerencia (siempre se confirma a mano): todas las palabras del nombre más corto están en el más largo,
// son al menos 3 y coincide la primera (el nombre de pila). Ej.: «CARLA MUÑOZ VERA» ⊂ «Carla Beatriz Muñoz Vera».
// Con 2 palabras solo si son el nombre de pila y el apellido paterno del nombre completo (el penúltimo):
// «Olga Tapia» → «Olga Paz Tapia Soto»; «Carla Vera» (apellido materno) no se sugiere.
function suggestName(a,b){
  const x=tokens(a),y=tokens(b);
  if(!x.length||!y.length||sameName(a,b))return false;
  const [corto,largo]=x.length<=y.length?[x,y]:[y,x];
  if(corto.length===2)return largo.length>=3&&corto[0]===largo[0]&&corto[1]===largo[largo.length-2];
  return corto.length>=3&&corto[0]===largo[0]&&corto.every(t=>largo.includes(t));
}
/* Busca a quién corresponde un nombre (y un RUT, si lo hay) de un reporte.
   people: [{id, name, rut?}] (trabajadoras de ShiftControl); aliases: [{source, key, employeeId}] confirmados.
   Devuelve {employeeId, how:'rut'|'alias'|'nombre'} o {employeeId:null, suggestions:[ids]}. Nunca une por parecido. */
function matchPerson({source,name,rut},people,aliases){
  const key=aliasKey(source,name,rut);
  const alias=(aliases||[]).find(a=>a.source===source&&a.key===key);
  if(alias)return {employeeId:alias.employeeId,how:'alias'};
  const r=normRut(rut);
  if(r){const p=(people||[]).filter(x=>normRut(x.rut)===r);if(p.length===1)return {employeeId:p[0].id,how:'rut'}}
  const exact=(people||[]).filter(x=>sameName(x.name,name));
  if(exact.length===1)return {employeeId:exact[0].id,how:'nombre'};
  const sug=(people||[]).filter(x=>suggestName(x.name,name)).map(x=>x.id);
  return {employeeId:null,suggestions:exact.length>1?exact.map(x=>x.id):sug};
}
// Clave de una equivalencia: el usuario de Brink's se identifica por su ID; iTam solo trae el nombre.
const aliasKey=(source,name,rut)=>source==='brinks'&&normRut(rut)?`id:${normRut(rut)}`:`nombre:${norm(name)}`;

const api={toMoney,toLocalDateTime,readXlsxRows,unzip,parseBrinks,parseItam,isSelfService,parseAramco,parseCsv,parseKlap,norm,normRut,sameName,suggestName,matchPerson,aliasKey};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.CashImport=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
