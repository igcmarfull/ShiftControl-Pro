/* Combustible: lector del informe diario del controlador de surtidores (reporte de período de
   Fusion, «Versión para Imprimir» en PDF) y de la guía de despacho del distribuidor, y los cálculos de
   la pantalla Estanques › Informe diario: cuadratura por estanque, agua, cuándo pedir, litros para
   comisiones, control de surtidores y descargas contra guía.
   Funciones puras, sin DOM ni red (se prueban con node: fuel-report-calc.test.js).
   El texto es el que entrega InvoicePdf.extractText (pdf.js, líneas unidas con espacios). */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
// «15.025,925» → 15025.925 · «-9.922,165» → -9922.165
function num(text){
  const t=String(text??'').trim().replace(/\s/g,'');
  if(!t)return null;
  const n=Number(t.replace(/\./g,'').replace(',','.'));
  return Number.isFinite(n)?n:null;
}
const r3=n=>Math.round(n*1000)/1000;
const NUM='-?\\d{1,3}(?:\\.\\d{3})*,\\d+';
const LTR=`(${NUM})\\s*Ltr`;
const iso=(d,m,y)=>`${y}-${pad(m)}-${pad(d)}`;
function addDays(date,n){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const minutes=stamp=>{const m=String(stamp||'').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);return m?Date.UTC(+m[1],m[2]-1,+m[3],+m[4],+m[5])/60000:null};

// Producto en una clave corta: DIESEL, 93, 95, 97, KERO.
function productKey(name){
  const t=String(name||'').toUpperCase();
  if(/DIESEL|DI[EÉ]SEL/.test(t))return 'DIESEL';
  if(/KERO/.test(t))return 'KERO';
  const m=t.match(/9[3579]/);
  return m?m[0]:t.trim();
}
const PRODUCT_NAME={DIESEL:'Diésel','93':'Gasolina 93','95':'Gasolina 95','97':'Gasolina 97',KERO:'Kerosene'};
const productName=key=>PRODUCT_NAME[key]||key;

/* --------------------------------------------------------------- lectura */
function lines(text){return String(text||'').split(/\r?\n/).map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean)}
// Líneas de una sección: desde su título (la última vez que aparece: arriba está el menú de
// opciones con los mismos nombres) hasta el próximo título conocido.
const TITLES=['Ventas por Tipo','Ventas por Pago','Ventas por producto puro','Totalizador de Vol Final',
  'Reconciliación de Combustible - Por Tanque','Reconciliación de Combustible - Por Producto','Reconciliación de Combustible - Por Descarga',
  'Ventas Sin Control por Surtidor','Pruebas de Surtidor','Pruebas del surtidor con Retorno','Informe de Stock Por Tanque',
  'Descargas por Tanque','Descargas por Producto','Informe de Stock Por Producto','Informe de ventas por venta y pago','Ventas por PPU'];
function section(all,title){
  let start=-1;
  all.forEach((l,i)=>{if(l===title)start=i});
  if(start<0)return null;
  const out=[];
  for(let i=start+1;i<all.length;i++){if(TITLES.includes(all[i]))break;out.push(all[i])}
  return out;
}
function stampOf(text){
  const m=String(text||'').match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/);
  return m?`${iso(m[1],m[2],m[3])}T${m[4]}:${m[5]}`:null;
}

function parseReport(text){
  const all=lines(text);
  const warnings=[];
  const find=re=>{for(const l of all){const m=l.match(re);if(m)return m}return null};
  const period=find(/^Identificaci[oó]n\s+(\d+)/)?.[1]||null;
  const from=stampOf(find(/^Fecha de inicio\s+(.+)$/)?.[1]);
  const to=stampOf(find(/^Fecha de Fin\s+(.+)$/)?.[1]);
  if(!period||!from||!to)return {ok:false,warnings:['No parece un informe del controlador: falta el período o sus fechas.']};
  // La jornada es el día en que termina el período (el controlador cierra cerca de las 23:00).
  const date=to.slice(0,10);
  const pay=[];
  (section(all,'Ventas por Pago')||[]).forEach(l=>{
    const m=l.match(new RegExp(`^(.+?)\\s+${LTR}\\s+\\$\\s*([\\d.]+)$`));
    if(!m||/^Total$/i.test(m[1])||/^Tipo de Pago/i.test(m[1]))return;
    pay.push({name:m[1],liters:num(m[2]),amount:num(m[3])||0});
  });
  const totalLine=(section(all,'Ventas por Pago')||[]).find(l=>/^Total\s/.test(l));
  const totalM=totalLine&&totalLine.match(new RegExp(`${LTR}\\s+\\$\\s*([\\d.]+)`));
  const products=[];
  const ppuro=section(all,'Ventas por producto puro')||[];
  const ventasAt=ppuro.findIndex(l=>/^Combustible\s+Volumen\s+Monto/.test(l));
  if(ventasAt>=0)ppuro.slice(ventasAt+1).forEach(l=>{
    const m=l.match(new RegExp(`^(.+?)\\s+${LTR}\\s+\\$\\s*([\\d.]+)$`));
    if(m)products.push({name:m[1],key:productKey(m[1]),liters:num(m[2]),amount:num(m[3])||0});
  });
  const hoses=[];
  (section(all,'Totalizador de Vol Final')||[]).forEach(l=>{
    const m=l.match(new RegExp(`^(\\d+)\\s+(\\d+)-(.+?)\\s+${LTR}\\s+${LTR}\\s+${LTR}$`));
    if(m)hoses.push({pump:+m[1],hose:+m[2],product:productKey(m[3]),start:num(m[4]),end:num(m[5]),sold:num(m[6])});
  });
  // Estanques: la tabla de reconciliación (cortada a la derecha) y la de stock (capacidad y agua en litros).
  const stock={};
  (section(all,'Informe de Stock Por Tanque')||[]).forEach(l=>{
    const m=l.match(new RegExp(`^(\\d+)\\s+${LTR}\\s+(.+?)\\s+${LTR}\\s+${LTR}\\s+${LTR}$`));
    if(m)stock[m[1]]={capacity:num(m[2]),product:productKey(m[3]),productText:m[3],waterL:num(m[4]),empty:num(m[5]),final:num(m[6])};
  });
  const tanks=[];
  // El número del estanque va al comienzo de su fila («1 (GAS93) 24.384,820 Ltr …»), pero según cómo se imprimió
  // el informe puede quedar solo en la línea de arriba o de abajo («1 (GAS93)» bajo los números). Nunca se toma
  // el comienzo de un número con miles («14.689,614») como número de estanque.
  const rec=section(all,'Reconciliación de Combustible - Por Tanque')||[];
  const HEAD=/^(\d{1,2})(?![\d.,])(?:\s|\(|$)/;
  const isLabel=l=>HEAD.test(l)&&!/\d\s*(Ltr|MM)\b/.test(l);
  const usedLabel=new Set(),order=Object.keys(stock).sort((a,b)=>a-b);
  rec.forEach((l,li)=>{
    let m=l.match(HEAD);
    if(!m&&new RegExp(`^${NUM}\\s*Ltr`).test(l)){
      const at=[li-1,li+1].find(k=>k>=0&&k<rec.length&&!usedLabel.has(k)&&isLabel(rec[k]));
      if(at!==undefined){usedLabel.add(at);m=rec[at].match(HEAD);l=`${rec[at]} ${l}`}
      else if(order[tanks.length])m=[order[tanks.length],order[tanks.length]];
    }
    if(!m)return;
    const vals=[...l.matchAll(new RegExp(`(${NUM})\\s*(Ltr|MM|C)\\b`,'g'))].map(x=>({v:num(x[1]),u:x[2]}));
    // Si se imprimió más angosto, la última columna («Ventas por Surtidor») queda fuera: 8 valores. Se completa abajo
    // con la reconciliación por producto.
    if(vals.length<8)return;
    const [a,b,c,d,e,f,g,h]=vals;
    const i=vals[8]&&vals[8].u==='Ltr'?vals[8]:{v:null,u:'Ltr'};
    if(a.u!=='Ltr'||b.u!=='MM'||d.u!=='Ltr'||e.u!=='Ltr'||f.u!=='MM'||h.u!=='Ltr')return;
    const s=stock[m[1]]||{};
    tanks.push({n:+m[1],product:s.product||productKey((l.match(/\(([^)]*)/)||[])[1]||''),start:a.v,waterMmStart:b.v,tempStart:c.v,
      disch:d.v,end:e.v,waterMmEnd:f.v,tempEnd:g.v,byStock:h.v,byPump:i.v,capacity:s.capacity??null,waterL:s.waterL??null,empty:s.empty??null});
  });
  // «Ventas por Surtidor» que faltó en la tabla por estanque: la de la reconciliación por producto, repartida entre
  // los estanques del mismo producto según lo que bajó cada uno.
  if(tanks.some(t=>t.byPump===null)){
    const byProduct={};
    (section(all,'Reconciliación de Combustible - Por Producto')||[]).forEach(l=>{
      const m=l.match(new RegExp(`^(.+?)\\s+(${NUM})\\s*Ltr`));
      const vals=[...l.matchAll(new RegExp(`(${NUM})\\s*Ltr`,'g'))].map(x=>num(x[1]));
      if(m&&vals.length>=5&&!/^Producto\b/i.test(m[1]))byProduct[productKey(m[1])]=vals[4];
    });
    tanks.forEach(t=>{
      if(t.byPump!==null||byProduct[t.product]===undefined)return;
      const same=tanks.filter(x=>x.product===t.product);
      const base=same.reduce((sum,x)=>sum+Math.max(0,x.byStock||0),0);
      t.byPump=same.length===1?byProduct[t.product]:r3(byProduct[t.product]*(base?Math.max(0,t.byStock||0)/base:1/same.length));
    });
    if(tanks.some(t=>t.byPump===null))warnings.push('Faltan las ventas por surtidor de algún estanque.');
  }
  const records=title=>{
    const sec=section(all,title);
    if(!sec)return [];
    return sec.filter(l=>new RegExp(LTR).test(l)).map(l=>{
      const m=l.match(/^(\d+)\s+(\S+)/);
      const v=l.match(new RegExp(LTR));
      return {pump:m?+m[1]:null,hose:m?m[2]:'',liters:v?num(v[1]):null,text:l.slice(0,120)};
    });
  };
  // Efectivo por surtidor («Informe de ventas por venta y pago»: surtidor, manguera, combustible, tipo de venta y de pago).
  const cashBy={};
  (section(all,'Informe de ventas por venta y pago')||[]).forEach(l=>{
    const m=l.match(new RegExp(`^(\\d+)\\s+(\\d+)\\s+(.+?)\\s+${LTR}\\s+\\$\\s*([\\d.]+)$`));
    if(!m||!/\befectivo\b/i.test(m[3]))return;
    const c=cashBy[m[1]]=cashBy[m[1]]||{pump:+m[1],liters:0,amount:0};
    c.liters=r3(c.liters+num(m[4]));c.amount+=num(m[5])||0;
  });
  const cash=Object.values(cashBy).sort((a,b)=>a.pump-b.pump);
  const noControl=records('Ventas Sin Control por Surtidor');
  const tests=[...records('Pruebas de Surtidor'),...records('Pruebas del surtidor con Retorno')];
  if(!tanks.length)warnings.push('No se encontró la reconciliación por estanque.');
  if(!hoses.length)warnings.push('No se encontraron los totalizadores.');
  const total=totalM?num(totalM[1]):r3(pay.reduce((s,p)=>s+p.liters,0));
  return {ok:tanks.length>0,warnings,period,from,to,date,total,amount:totalM?num(totalM[2]):null,pay,products,hoses,tanks,cash,noControl,tests};
}

// Guía de despacho electrónica del distribuidor (m³ por producto).
function parseGuide(text){
  const all=lines(text);
  const joined=all.join('\n');
  const number=(joined.match(/N[º°o]\.?\s*(\d{5,})/)||[])[1]||null;
  const dm=joined.match(/Fecha de Emisi[oó]n:?\s*(\d{2})[-\/](\d{2})[-\/](\d{4})/);
  const issued=dm?iso(dm[1],dm[2],dm[3]):null;
  const rutLine=all.find(l=>/R\.?U\.?T\.?\s*:?\s*\d/i.test(l))||'';
  const supplier=rutLine.replace(/\s*R\.?U\.?T\.?.*$/i,'').trim().slice(0,80);
  const out=[];
  all.forEach(l=>{
    const m=l.match(/(DI[EÉ]SEL|GASOLINA\s*9[3579]|KEROSENE|KEROSENO)\b.*?\s(\d{1,3}(?:\.\d{3})*(?:,\d{1,3})?)\s+M3\b/i);
    if(m)out.push({product:productKey(m[1]),liters:Math.round(num(m[2])*1000)});
  });
  const net=(joined.match(/Monto Neto\s+\$\s*([\d.]+)/)||[])[1];
  if(!number||!out.length)return {ok:false,warnings:['No parece una guía de despacho de combustible: falta el número o los litros.']};
  return {ok:true,warnings:issued?[]:['No se encontró la fecha de emisión.'],number,issued,supplier,lines:out,net:net?num(net):null};
}

/* -------------------------------------------------------------- cálculo */
// En el estado las mangueras van como [surtidor, manguera, producto, inicial, final, ventas] para ocupar menos.
const expandHose=h=>Array.isArray(h)?{pump:h[0],hose:h[1],product:h[2],start:h[3],end:h[4],sold:h[5]}:h;
const sortReports=list=>(list||[]).filter(r=>r&&r.kind==='informe'&&r.to)
  .map(r=>r.hoses&&r.hoses.some(Array.isArray)?{...r,hoses:r.hoses.map(expandHose)}:r)
  .sort((a,b)=>String(a.to).localeCompare(String(b.to)));
const hoursOf=(from,to)=>{const a=minutes(from),b=minutes(to);return a!==null&&b!==null&&b>a?(b-a)/60:null};
const tankLabel=t=>`${t.n} · ${productName(t.product)}`;

// Cuadratura de un informe: «según stock» (lo que bajó el estanque) contra lo que vendieron los surtidores.
function reconcile(report,tolerance=0.5){
  return (report.tanks||[]).map(t=>{
    const diff=t.byStock!==null&&t.byPump!==null?r3(t.byStock-t.byPump):null;
    const pct=diff!==null&&t.byPump>=50?diff/t.byPump*100:null;
    const discharge=t.disch>0;
    const status=pct===null?'na':Math.abs(pct)<=tolerance?'ok':discharge?'disch':'out';
    return {...t,label:tankLabel(t),diff,pct,discharge,status};
  });
}

// Litros vendidos por estanque en un tramo, desde los totalizadores (la 95 sale mitad del 93 y mitad del 97).
function pumpsByTank(hoseSales){
  const by={};
  hoseSales.forEach(h=>{
    const add=(k,v)=>{by[k]=(by[k]||0)+v};
    if(h.product==='95'){add('93',h.sold/2);add('97',h.sold/2)}
    else add(h.product,h.sold);
  });
  return by;
}

// Tramos entre informes: uno por informe y, si falta uno, el hueco reconstruido con los totalizadores.
function timeline(list){
  const reports=sortReports(list);
  const out=[];
  reports.forEach((r,i)=>{
    const prev=reports[i-1];
    if(prev){
      const gap=hoursOf(prev.to,r.from);
      const jumps=[];
      const gapSales=[];
      (r.hoses||[]).forEach(h=>{
        const p=(prev.hoses||[]).find(x=>x.pump===h.pump&&x.hose===h.hose);
        if(!p||p.end===null||h.start===null)return;
        const d=r3(h.start-p.end);
        if(Math.abs(d)>0.05)gapSales.push({pump:h.pump,hose:h.hose,product:h.product,sold:d});
      });
      if(gap!==null&&gap>2){
        // Falta al menos un informe: lo vendido entremedio sale de los totalizadores.
        const byTank=pumpsByTank(gapSales.filter(x=>x.sold>0));
        const tanks=(r.tanks||[]).map(t=>{
          const p=(prev.tanks||[]).find(x=>x.n===t.n);
          if(!p)return null;
          const sold=r3(byTank[t.product]||0);
          const received=r3(t.start-p.end+sold);
          return {n:t.n,product:t.product,label:tankLabel(t),start:p.end,end:t.start,sold,received:received>200?received:0,loss:received>200?0:received};
        }).filter(Boolean);
        out.push({type:'gap',from:prev.to,to:r.from,date:r.from.slice(0,10),hours:gap,hoses:gapSales,tanks,
          total:r3(gapSales.reduce((s,x)=>s+Math.max(0,x.sold),0))});
      }else gapSales.forEach(x=>jumps.push(x));
      if(jumps.length)out.push({type:'jump',from:prev.to,to:r.from,date:r.date,hoses:jumps});
    }
    out.push({type:'report',report:r,date:r.date,from:r.from,to:r.to,hours:hoursOf(r.from,r.to)});
  });
  return out;
}

// Agua de cada estanque en el último informe y su variación contra el anterior.
function water(list,{limit=40,jump=5}={}){
  const reports=sortReports(list);
  const last=reports[reports.length-1];
  if(!last)return {tanks:[],series:{},alerts:[]};
  const prev=reports[reports.length-2]||null;
  const series={};
  reports.forEach(r=>(r.tanks||[]).forEach(t=>{(series[t.n]=series[t.n]||[]).push({date:r.date,liters:t.waterL,mm:t.waterMmEnd})}));
  const tanks=(last.tanks||[]).map(t=>{
    const p=prev&&(prev.tanks||[]).find(x=>x.n===t.n);
    const delta=p&&p.waterL!==null&&t.waterL!==null?r3(t.waterL-p.waterL):null;
    const status=t.waterL===null?'na':t.waterL>limit?'bad':delta!==null&&delta>=jump?'warn':t.waterL>0?'some':'ok';
    return {n:t.n,product:t.product,label:tankLabel(t),liters:t.waterL,mm:t.waterMmEnd,delta,status};
  });
  return {date:last.date,tanks,series,alerts:tanks.filter(t=>t.status==='bad'||t.status==='warn'),limit,jump};
}

// Para cuántos días alcanza cada estanque y cuánto cabe (hasta fill % de la capacidad).
function autonomy(list,{days=3,fill=95,orderDays=2.5}={}){
  const tl=timeline(list);
  const reports=sortReports(list);
  const last=reports[reports.length-1];
  if(!last)return {tanks:[],date:null};
  const recent=tl.filter(x=>x.type!=='jump').slice(-days*2);
  const tanks=(last.tanks||[]).map(t=>{
    let liters=0,hours=0;
    recent.forEach(x=>{
      if(x.type==='report'){const tt=(x.report.tanks||[]).find(y=>y.n===t.n);if(tt&&x.hours){liters+=tt.byPump||0;hours+=x.hours}}
      else{const tt=x.tanks.find(y=>y.n===t.n);if(tt&&x.hours){liters+=tt.sold;hours+=x.hours}}
    });
    const perDay=hours>=12?liters/hours*24:null;
    const left=perDay>0?t.end/perDay:null;
    const room=t.capacity?Math.max(0,t.capacity*fill/100-t.end):null;
    const status=left===null?'na':left<orderDays?'today':left<orderDays+1.5?'soon':'ok';
    return {n:t.n,product:t.product,label:tankLabel(t),stock:t.end,capacity:t.capacity,perDay,days:left,room,status,
      runsOut:left!==null&&left<60?minutes(last.to)!==null?new Date((minutes(last.to)+left*24*60)*60000).toISOString().slice(0,16):null:null};
  });
  return {date:last.date,at:last.to,tanks,orderDays,fill,basisHours:null};
}

// Litros para comisiones de cada informe: los que cuentan = total − flota − kerosene.
function commissionLiters(report){
  const flota=(report.pay||[]).filter(p=>/^(flota|fleet)$/i.test(p.name.trim())).reduce((s,p)=>s+p.liters,0);
  const kero=(report.products||[]).filter(p=>p.key==='KERO').reduce((s,p)=>s+p.liters,0);
  const total=report.total||0;
  return {date:report.date,period:report.period,total,flota:r3(flota),kerosene:r3(kero),retail:r3(total-flota-kero)};
}
// Por jornada: si el controlador cerró dos períodos el mismo día (por ejemplo 23:02→17:10 y 17:10→23:01), se suman.
function commissionDays(reports){
  const by=new Map();
  (reports||[]).filter(r=>r&&r.date).forEach(r=>{
    const c=commissionLiters(r),x=by.get(c.date);
    if(!x){by.set(c.date,{...c,periods:[String(c.period)]});return}
    x.total=r3(x.total+c.total);x.flota=r3(x.flota+c.flota);x.kerosene=r3(x.kerosene+c.kerosene);x.retail=r3(x.retail+c.retail);
    x.periods.push(String(c.period));x.period=x.periods.join(' + ');
  });
  return [...by.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

// Surtidores: litros por surtidor y producto, mangueras sin uso, saltos de totalizador, sin control y pruebas.
function pumps(list){
  const tl=timeline(list);
  const grid={};const hoseSold={};
  const add=(pump,product,v,hose)=>{
    grid[pump]=grid[pump]||{};grid[pump][product]=(grid[pump][product]||0)+v;
    const k=`${pump}|${hose}`;hoseSold[k]=(hoseSold[k]||0)+v;
  };
  tl.forEach(x=>{
    if(x.type==='report')(x.report.hoses||[]).forEach(h=>add(h.pump,h.product,h.sold||0,h.hose));
    if(x.type==='gap')x.hoses.forEach(h=>add(h.pump,h.product,Math.max(0,h.sold),h.hose));
  });
  const reports=sortReports(list);
  const last=reports[reports.length-1];
  const hoses=last?(last.hoses||[]).map(h=>({pump:h.pump,hose:h.hose,product:h.product,sold:r3(hoseSold[`${h.pump}|${h.hose}`]||0)})):[];
  // Surtidor casi sin uso: menos de 100 L por día en el período (el kerosene vende poco siempre).
  const days=Math.max(1,tl.filter(x=>x.type!=='jump').reduce((s,x)=>s+(x.hours||0),0)/24);
  const pumpsIdle=[...new Set(hoses.filter(h=>h.product!=='KERO').map(h=>h.pump))]
    .filter(p=>hoses.filter(h=>h.pump===p).reduce((s,h)=>s+h.sold,0)/days<100);
  const jumps=tl.filter(x=>x.type==='jump');
  const gaps=tl.filter(x=>x.type==='gap');
  const noControl=reports.flatMap(r=>(r.noControl||[]).map(x=>({...x,date:r.date})));
  const tests=reports.flatMap(r=>(r.tests||[]).map(x=>({...x,date:r.date})));
  return {grid,hoses,idle:hoses.filter(h=>h.sold===0),pumpsIdle,days,jumps,gaps,noControl,tests,from:reports[0]?.date||null,to:last?.date||null,count:reports.length};
}

// Descargas: lo que entró de verdad a cada estanque (sonda + lo que no cuadró ese día, o el hueco
// reconstruido) y su guía. Se junta cada línea de guía con la descarga del mismo producto entre el día
// de emisión y 4 días después.
function discharges(list,guides,{tolerance=0.5}={}){
  const out=[];
  timeline(list).forEach(x=>{
    if(x.type==='report')(x.report.tanks||[]).forEach(t=>{
      if(!(t.disch>0))return;
      const real=r3(t.disch+((t.byPump||0)-(t.byStock||0)));
      out.push({date:x.date,n:t.n,product:t.product,label:tankLabel(t),probe:t.disch,real,source:'report',period:x.report.period});
    });
    if(x.type==='gap')x.tanks.forEach(t=>{if(t.received>0)out.push({date:x.date,n:t.n,product:t.product,label:t.label,probe:null,real:t.received,source:'gap'})});
  });
  out.sort((a,b)=>a.date.localeCompare(b.date)||a.n-b.n);
  const used=new Set();
  const lines=[];
  (guides||[]).filter(g=>g&&g.kind==='guia').slice().sort((a,b)=>String(a.issued).localeCompare(String(b.issued))).forEach(g=>{
    (g.lines||[]).forEach(l=>{
      const cands=out.map((d,i)=>({d,i})).filter(({d,i})=>!used.has(i)&&d.product===l.product&&g.issued&&d.date>=g.issued&&d.date<=addDays(g.issued,4));
      const best=cands.sort((a,b)=>Math.abs(a.d.real-l.liters)-Math.abs(b.d.real-l.liters))[0];
      if(best){used.add(best.i);best.d.guide={id:g.id,number:g.number,liters:l.liters}}
      else lines.push({guide:g,line:l});
    });
  });
  out.forEach(d=>{
    if(!d.guide){d.status='noguide';return}
    d.diff=r3(d.real-d.guide.liters);d.pct=d.diff/d.guide.liters*100;
    d.status=Math.abs(d.pct)<=tolerance?'ok':'claim';
  });
  const byGuide={};
  out.filter(d=>d.guide).forEach(d=>{const k=d.guide.number;const g=byGuide[k]=byGuide[k]||{number:k,guide:0,real:0,parts:[]};g.guide+=d.guide.liters;g.real+=d.real;g.parts.push(d)});
  Object.values(byGuide).forEach(g=>{g.diff=r3(g.real-g.guide);g.pct=g.diff/g.guide*100;g.status=Math.abs(g.pct)<=tolerance?'ok':'claim'});
  return {list:out,unmatched:lines,guides:Object.values(byGuide)};
}

// Lo que se guarda de un informe en state.tankReadings (sin las ventas por manguera y forma de pago).
function compact(report,{id,createdBy,createdAt}={}){
  return {id:id||`inf-${report.period}`,kind:'informe',area:'ISLA',period:report.period,from:report.from,to:report.to,date:report.date,
    total:report.total,amount:report.amount,pay:report.pay.map(p=>({name:p.name.slice(0,60),liters:p.liters,amount:p.amount})),
    products:report.products.map(p=>({name:p.name.slice(0,40),key:p.key,liters:p.liters,amount:p.amount})),
    hoses:report.hoses.map(h=>[h.pump,h.hose,h.product,h.start,h.end,h.sold]),
    tanks:report.tanks.map(({tempStart,tempEnd,...t})=>t),...(report.cash&&report.cash.length?{cash:report.cash.map(c=>[c.pump,c.amount])}:{}),
    noControl:report.noControl,tests:report.tests,createdBy:createdBy||'',createdAt:createdAt||''};
}
// Efectivo de un informe según el controlador: la línea «Efectivo» de las ventas por pago (null si no viene).
function cashOf(report){
  const p=(report&&report.pay||[]).filter(x=>/^efectivo$/i.test(String(x.name||'').trim()));
  return p.length?p.reduce((s,x)=>s+(Number(x.amount)||0),0):null;
}
// Efectivo por surtidor de un informe guardado ([[surtidor, monto]]) o recién leído ([{pump, amount}]).
const cashByPump=report=>(report&&report.cash||[]).map(c=>Array.isArray(c)?{pump:c[0],amount:c[1]}:{pump:c.pump,amount:c.amount});
function compactGuide(g,{id,createdBy,createdAt}={}){
  return {id:id||`guia-${g.number}`,kind:'guia',area:'ISLA',number:g.number,issued:g.issued,supplier:g.supplier,lines:g.lines,net:g.net,createdBy:createdBy||'',createdAt:createdAt||''};
}

const api={num,productKey,productName,parseReport,parseGuide,reconcile,timeline,water,autonomy,commissionLiters,commissionDays,pumps,discharges,compact,compactGuide,sortReports,addDays,cashOf,cashByPump};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.FuelReportCalc=api;
})(typeof window!=='undefined'?window:globalThis);
