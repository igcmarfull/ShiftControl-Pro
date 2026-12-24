/* Informe para el banco o un socio: el resultado del mes ordenado como un
   estado de resultados simple, con la tendencia de 12 meses y frases que se
   escriben solas. Sin DOM ni red, para probarlo con node
   (partner-report-calc.test.js). Usa lo que entrega MonthResultCalc:
   - now: compare(month(...), month(anterior)) del mes del informe;
   - months: history(...).months, cada uno con {month,income,outcome,result,hasData}
     más liters (litros vendidos en el mes, o null si no hay datos);
   - lines de cada mes (opcional, para el promedio por grupo): {mes: lines}.
   Montos con IVA, igual que en el Resultado del mes. */
(function(root){
'use strict';

const num=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const sum=(list,fn)=>list.reduce((t,x)=>t+num(fn(x)),0);

// Grupos del estado de resultados. Personal junta sueldos, jornadas e
// imposiciones; operación junta servicios, gastos, mantenciones y faltantes.
const GROUPS=[
  ['sales','in','Ventas de la tienda',['sales']],
  ['fuel','in','Comisión de combustible',['fuel']],
  ['purchases','out','Compras de la tienda',['purchases']],
  ['people','out','Personal',['salaries','additional','contributions']],
  ['operations','out','Gastos de operación',['services','expenses','maintenance','shortages']],
  ['taxes','out','Impuestos',['taxes']]
];
const DETAIL={people:['salaries','additional','contributions'],operations:['services','expenses','maintenance','shortages']};

// lines de un mes (MonthResultCalc) → montos por grupo, margen bruto y resultado.
function statement(lines){
  const amount=k=>{const l=(lines||[]).find(x=>x.key===k);return l&&l.amount!==null&&l.amount!==undefined?num(l.amount):null};
  const g={};
  GROUPS.forEach(([key,,,keys])=>{
    const vals=keys.map(amount);
    g[key]=vals.every(v=>v===null)?null:sum(vals,v=>v||0);
  });
  const income=num(g.sales)+num(g.fuel);
  const gross=income-num(g.purchases);
  const result=gross-num(g.people)-num(g.operations)-num(g.taxes);
  return {...g,income,gross,result,grossPct:income>0?gross/income:null,resultPct:income>0?result/income:null,
    detail:Object.fromEntries(Object.entries(DETAIL).map(([k,keys])=>[k,keys.map(x=>({key:x,amount:amount(x)})).filter(x=>x.amount)]))};
}

const avg=list=>list.length?sum(list,x=>x)/list.length:null;
const change=(a,b)=>a===null||b===null||!b?null:(a-b)/Math.abs(b);

// Datos del informe. recipient: 'banco' o 'socio'.
function build({now,months=[],lines={},recipient='banco'}={}){
  const m=now?.month||'';
  const data=months.filter(x=>x.hasData);
  const past=data.filter(x=>x.month!==m);
  const cur=months.find(x=>x.month===m)||null;
  const st=statement(now?.lines);
  const prevSt=now?.prev?statement(now.prev.lines):null;
  const avgIncome=avg(past.map(x=>x.income));
  const avgResult=avg(data.map(x=>x.result));
  const positive=data.filter(x=>x.result>=0).length;
  const total=sum(data,x=>x.result);
  const litersList=months.filter(x=>x.liters>0);
  const liters=cur&&cur.liters>0?cur.liters:null;
  const avgLiters=avg(litersList.filter(x=>x.month!==m).map(x=>x.liters));
  // Tendencia: los últimos 3 meses con datos contra los 3 anteriores.
  const last6=data.slice(-6);
  const trend=last6.length===6?change(avg(last6.slice(3).map(x=>x.income)),avg(last6.slice(0,3).map(x=>x.income))):null;
  // Promedio por grupo en los meses con detalle.
  const avgGroups={};
  const stList=Object.entries(lines).filter(([k])=>data.some(x=>x.month===k)).map(([,l])=>statement(l));
  ['sales','fuel','purchases','people','operations','taxes','income','gross','result'].forEach(k=>{
    const vals=stList.map(s=>s[k]).filter(v=>v!==null&&v!==undefined);
    avgGroups[k]=vals.length?avg(vals):null;
  });
  const best=data.slice().sort((a,b)=>b.result-a.result)[0]||null;
  const worst=data.slice().sort((a,b)=>a.result-b.result)[0]||null;

  const hl=[];
  const pctTxt=v=>`${Math.abs(Math.round(v*100))} %`;
  if(now){
    const vsAvg=change(now.income,avgIncome);
    hl.push({tone:vsAvg===null?'':vsAvg>=-0.03?'ok':'warn',key:'income',
      text:`Ingresos del mes: ${money(now.income)}${vsAvg===null?'':Math.abs(vsAvg)<0.03?', en línea con el promedio de los meses anteriores':`, ${pctTxt(vsAvg)} ${vsAvg>0?'sobre':'bajo'} el promedio de los meses anteriores (${money(avgIncome)})`}.`});
    hl.push({tone:now.result>=0?'ok':'bad',key:'result',
      text:now.result>=0?`Quedaron ${money(now.result)} después de todos los gastos: ${pctTxt(now.pct||0)} de lo que entró.`:`El mes cerró con pérdida de ${money(-now.result)}.`});
  }
  if(data.length>=3)hl.push({tone:positive===data.length?'ok':positive>=data.length/2?'':'warn',key:'streak',
    text:`${positive} de ${data.length} meses con resultado positivo; ${total>=0?'quedaron':'se perdieron'} ${money(Math.abs(total))} en total y ${money(Math.abs(avgResult))} ${avgResult>=0?'de resultado':'de pérdida'} al mes en promedio.`});
  if(trend!==null&&Math.abs(trend)>=0.03)hl.push({tone:trend>0?'ok':'warn',key:'trend',
    text:`Los ingresos de los últimos 3 meses van ${pctTxt(trend)} ${trend>0?'sobre':'bajo'} los 3 meses anteriores.`});
  if(liters){
    const vl=change(liters,avgLiters);
    hl.push({tone:vl===null||vl>=-0.03?'':'warn',key:'liters',
      text:`Se vendieron ${int(liters)} litros de combustible${vl===null?'':Math.abs(vl)<0.03?', igual que el promedio':`, ${pctTxt(vl)} ${vl>0?'más':'menos'} que el promedio (${int(avgLiters)} L)`}.`});
  }
  if(st.grossPct!==null&&now?.lines?.find(l=>l.key==='sales')?.amount>0&&now.storeMargin!==null&&now.storeMargin!==undefined)
    hl.push({tone:'',key:'margin',text:`La tienda vende con un margen de ${pctTxt(now.storeMargin)} sobre lo que compra.`});
  if(recipient==='banco'&&avgResult!==null&&data.length>=3)hl.push({tone:avgResult>0?'ok':'warn',key:'capacity',
    text:avgResult>0?`Capacidad de pago estimada: hasta ${money(Math.floor(avgResult*0.5/10000)*10000)} al mes (la mitad del resultado promedio).`:'Sin resultado positivo promedio: no hay capacidad de pago con los números actuales.'});

  return {month:m,recipient,statement:st,prevStatement:prevSt,avgGroups,months,
    avgIncome,avgResult,positive,count:data.length,total,liters,avgLiters,trend,best,worst,highlights:hl};
}

// Formatos usados en las frases (es-CL).
function money(v){return (Number(v)<0?'−$':'$')+Math.round(Math.abs(Number(v)||0)).toLocaleString('es-CL')}
function int(v){return Math.round(Number(v)||0).toLocaleString('es-CL')}

const api={GROUPS,statement,build};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.PartnerReportCalc=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
