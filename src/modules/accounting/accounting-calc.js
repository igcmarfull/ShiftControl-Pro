/* Para el contador: cálculos sin DOM ni red (accounting-calc.test.js).
   - Resumen del F29 del mes: débito (ventas de la tienda como boletas + factura de comisión a la distribuidora),
     crédito (facturas de compra aprobadas), IVA a pagar o remanente y PPM sobre los ingresos netos.
   - Libro de compras (facturas) y de ventas (ventas por día) para el Excel.
   - Año contra año (este mes y el mismo mes del año anterior) e informe anual.
   - Informe del mes para la distribuidora (litros por día y producto, comisión, reclamos, fiscalizaciones).
   Montos en pesos. Las ventas de la tienda se registran con IVA: neto = total ÷ 1,19. Lo que no se pudo leer viene en
   null y se informa como «falta», para no declarar de menos. Los códigos del F29 son referenciales: los confirma el
   contador. */
(function(root){
'use strict';

const IVA=0.19;
const pad=n=>String(n).padStart(2,'0');
const isIso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const round=n=>Math.round(n);
const monthAdd=(m,k)=>{const [y,mm]=m.split('-').map(Number);const d=new Date(y,mm-1+k,1);return `${d.getFullYear()}-${pad(d.getMonth()+1)}`};
const lastDay=m=>{const [y,mm]=m.split('-').map(Number);return new Date(y,mm,0).getDate()};
const split=gross=>{const g=round(num(gross));const net=round(g/(1+IVA));return {gross:g,net,iva:g-net}};
const approved=inv=>(inv?.aprobacion||'aprobada')==='aprobada';
const invDate=inv=>inv?.fechaEmision||inv?.fecha||'';

/* Una factura de compra: exento, neto e IVA. Si la factura no trae el desglose, se estima con el total (÷ 1,19).
   Combustible no da crédito por defecto (el combustible es en consignación); se puede cambiar por factura (credit). */
function invoiceTax(inv){
  const total=round(num(inv?.montoTotal??inv?.total));
  const hasSplit=inv&&(inv.neto!=null||inv.iva!=null);
  let exempt=round(num(inv?.exento)),net,iva;
  if(hasSplit){net=round(num(inv.neto));iva=round(num(inv.iva))}
  else{const s=split(total-exempt);net=s.net;iva=s.iva}
  const fuel=/combust/i.test(String(inv?.categoria||''));
  const credit=inv?.credit!=null?Boolean(inv.credit):!fuel;
  return {total,exempt,net,iva,credit,estimated:!hasSplit,fuel};
}
function purchases(state,month){
  const rows=(state?.invoices||[]).filter(i=>approved(i)&&isIso(invDate(i))&&invDate(i).slice(0,7)===month)
    .map(i=>({inv:i,date:invDate(i),rut:i.rutProveedor||'',supplier:i.proveedor||'',folio:String(i.numeroFactura||''),category:i.categoria||'',...invoiceTax(i)}))
    .sort((a,b)=>a.date.localeCompare(b.date)||a.folio.localeCompare(b.folio));
  const withCredit=rows.filter(r=>r.credit);
  return {rows,count:withCredit.length,net:withCredit.reduce((t,r)=>t+r.net,0),iva:withCredit.reduce((t,r)=>t+r.iva,0),
    exempt:rows.reduce((t,r)=>t+r.exempt,0),total:rows.reduce((t,r)=>t+r.total,0),
    noCredit:rows.filter(r=>!r.credit),estimated:rows.filter(r=>r.estimated).length};
}

/* input: {storeSales: total con IVA del mes | null, commission: {net, iva} | null, ppmRate: % (ej. 0.25),
   carry: remanente del mes anterior}. */
function f29(state,month,input={}){
  const store=input.storeSales==null?null:split(input.storeSales);
  const com=input.commission==null?null:{net:round(num(input.commission.net)),iva:round(num(input.commission.iva))};
  const buy=purchases(state,month);
  const carry=round(num(input.carry));
  const debit=(store?store.iva:0)+(com?com.iva:0);
  const credit=buy.iva+carry;
  const rate=num(input.ppmRate);
  const ppmBase=(store?store.net:0)+(com?com.net:0);
  const ppm=round(ppmBase*rate/100);
  const lines=[
    {code:'503',label:'Facturas emitidas (comisión a la distribuidora): cantidad',value:com&&com.net>0?1:0,count:true},
    {code:'502',label:'Débito de facturas emitidas',value:com?com.iva:null},
    {code:'111',label:'Débito de boletas (ventas de la tienda)',value:store?store.iva:null},
    {code:'538',label:'Total débitos',value:debit,total:true},
    {code:'519',label:'Facturas recibidas del giro: cantidad',value:buy.count,count:true},
    {code:'520',label:'Crédito de facturas recibidas del giro',value:buy.iva},
    {code:'504',label:'Remanente de crédito del mes anterior',value:carry},
    {code:'537',label:'Total créditos',value:credit,total:true},
    {code:'89',label:'IVA determinado (a pagar)',value:Math.max(0,debit-credit),total:true},
    {code:'77',label:'Remanente de crédito para el mes siguiente',value:Math.max(0,credit-debit)},
    {code:'563',label:'Base imponible PPM (ingresos netos del mes)',value:ppmBase},
    {code:'115',label:'Tasa PPM (%)',value:rate,rate:true},
    {code:'62',label:'PPM neto determinado',value:ppm,total:true}
  ];
  const missing=[];
  if(!store)missing.push('ventas de la tienda sin cargar');
  if(!com)missing.push('comisión de combustible sin calcular');
  const warnings=[];
  if(buy.estimated)warnings.push(`${buy.estimated} factura${buy.estimated===1?'':'s'} sin desglose de neto e IVA: se estimó con el total ÷ 1,19.`);
  if(buy.noCredit.length)warnings.push(`${buy.noCredit.length} factura${buy.noCredit.length===1?'':'s'} sin derecho a crédito (combustible en consignación o marcadas así).`);
  if(!rate)warnings.push('Falta la tasa de PPM: pídesela al contador.');
  return {month,store,commission:com,purchases:buy,debit,credit,carry,pay:Math.max(0,debit-credit),remanente:Math.max(0,credit-debit),
    ppmBase,ppmRate:rate,ppm,total:Math.max(0,debit-credit)+ppm,lines,missing,warnings};
}

/* Libro de ventas: un renglón por día con el total de la tienda (con IVA) y la factura de comisión al final. */
function salesBook(month,storeByDay,commission){
  const rows=[];
  for(let d=1;d<=lastDay(month);d++){
    const day=`${month}-${pad(d)}`,g=storeByDay?.[day];
    if(g==null||!num(g))continue;
    const s=split(g);rows.push({date:day,doc:'Boletas',detail:'Ventas de la tienda',...s});
  }
  if(commission&&num(commission.net)>0){
    const net=round(num(commission.net)),iva=round(num(commission.iva));
    rows.push({date:`${month}-${pad(lastDay(month))}`,doc:'Factura',detail:'Comisión de combustible a la distribuidora',net,iva,gross:net+iva});
  }
  return {rows,net:rows.reduce((t,r)=>t+r.net,0),iva:rows.reduce((t,r)=>t+r.iva,0),gross:rows.reduce((t,r)=>t+r.gross,0)};
}

/* ------------------------------------------------------------ año contra año */
// cur/prev: {storeSales, fuelLiters, commission, purchases, additional, shortages, licenseDays, headcount}
const YOY=[
  ['storeSales','Ventas de la tienda','money'],['fuelLiters','Litros de combustible','liters'],['commission','Comisión de combustible','money'],
  ['purchases','Compras (facturas)','money'],['additional','Jornadas adicionales','money'],['shortages','Faltantes de caja','money'],
  ['licenseDays','Días de licencia','int'],['headcount','Dotación activa','int']
];
function yoy(cur,prev){
  return YOY.map(([key,label,kind])=>{
    const a=cur?.[key],b=prev?.[key];
    const diff=a!=null&&b!=null?a-b:null;
    const pct=diff!=null&&b?diff/Math.abs(b):null;
    return {key,label,kind,cur:a??null,prev:b??null,diff,pct};
  });
}
// Lo que sale del estado de la app para un mes (lo de la base de datos se pasa aparte).
function stateMonth(state,month){
  const s=state||{};
  const inM=d=>isIso(d)&&d.slice(0,7)===month;
  const end=`${month}-${pad(lastDay(month))}`,start=`${month}-01`;
  const additional=(s.additional||[]).filter(a=>inM(a.date)).reduce((t,a)=>t+num(a.amount),0);
  const shortages=(s.cashShortages||[]).filter(x=>inM(x.date)&&x.status!=='Rechazado').reduce((t,x)=>t+num(x.amount),0);
  const buy=(s.invoices||[]).filter(i=>approved(i)&&inM(invDate(i))).reduce((t,i)=>t+num(i.montoTotal),0);
  let licenseDays=0;
  (s.absences||[]).filter(a=>/licen/i.test(String(a.type||''))||a.type==='L').forEach(a=>{
    const f=a.start||a.from,t=a.end||a.to||f;if(!isIso(f)||!isIso(t))return;
    const from=f>start?f:start,to=t<end?t:end;if(to<from)return;
    licenseDays+=Math.round((Date.parse(`${to}T12:00:00Z`)-Date.parse(`${from}T12:00:00Z`))/864e5)+1;
  });
  const headcount=(s.employees||[]).filter(e=>e&&(!isIso(e.start)||e.start<=end)&&(isIso(e.endDate)?e.endDate>=end:e.active!==false)).length;
  return {additional,shortages,purchases:buy,licenseDays,headcount};
}

/* ------------------------------------------------------------ informe anual */
// months: [{month, income, outcome, result, hasData, missing, storeSales, commission, liters}]
function annual(year,months,prevMonths){
  const sum=(list,k)=>list.reduce((t,m)=>t+num(m[k]),0);
  const withData=months.filter(m=>m.hasData);
  const tot={income:sum(withData,'income'),outcome:sum(withData,'outcome'),result:sum(withData,'result'),storeSales:sum(months,'storeSales'),commission:sum(months,'commission'),liters:sum(months,'liters')};
  const prev=prevMonths?{income:sum(prevMonths.filter(m=>m.hasData),'income'),result:sum(prevMonths.filter(m=>m.hasData),'result'),storeSales:sum(prevMonths,'storeSales'),liters:sum(prevMonths,'liters')}:null;
  const best=withData.slice().sort((a,b)=>b.result-a.result)[0]||null;
  const worst=withData.slice().sort((a,b)=>a.result-b.result)[0]||null;
  return {year,months,total:tot,prev,best,worst,complete:withData.length,netStore:split(tot.storeSales).net};
}

/* ------------------------------------------------------------ informe para la distribuidora */
// rows: fuel_sales del mes; summary: FuelCalc.monthSummary; claims: state.fuelClaims; inspections: state.inspections.
function distributor(month,{rows=[],summary=null,claims=[],inspections=[],aramcoDays=[]}={}){
  const inM=d=>isIso(String(d||'').slice(0,10))&&String(d).slice(0,7)===month;
  const days=(rows||[]).filter(r=>inM(r.sold_on)).sort((a,b)=>a.sold_on.localeCompare(b.sold_on))
    .map(r=>({date:r.sold_on,retail:num(r.retail_l),flota:num(r.flota_l),kerosene:num(r.kerosene_l),total:num(r.retail_l)+num(r.flota_l)+num(r.kerosene_l)}));
  const tot=days.reduce((t,d)=>({retail:t.retail+d.retail,flota:t.flota+d.flota,kerosene:t.kerosene+d.kerosene,total:t.total+d.total}),{retail:0,flota:0,kerosene:0,total:0});
  const best=days.slice().sort((a,b)=>b.total-a.total)[0]||null;
  const cl=(claims||[]).filter(c=>inM(c.createdAt||c.date));
  const ins=(inspections||[]).filter(i=>inM(i.date)&&/distribuidor/i.test(String(i.entity||'')));
  const ar=(aramcoDays||[]).filter(r=>inM(r.day));
  const cash={consignada:ar.reduce((t,r)=>t+num(r.venta_consignada),0),electronica:ar.reduce((t,r)=>t+num(r.venta_electronica),0),
    efectivo:ar.reduce((t,r)=>t+num(r.venta_efectivo),0),depositado:ar.reduce((t,r)=>t+num(r.efectivo_depositado),0),deuda:ar.reduce((t,r)=>t+num(r.deuda_efectivo),0),days:ar.length};
  return {month,days,total:tot,avg:days.length?tot.total/days.length:0,best,missing:summary?.missing||[],commission:summary?.now||null,tramo:summary?.tramo||null,pivot:summary?.pivot||null,
    claims:cl,inspections:ins,cash};
}

const api={IVA,split,invoiceTax,purchases,f29,salesBook,YOY,yoy,stateMonth,annual,distributor,monthAdd,lastDay};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.AccountingCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
