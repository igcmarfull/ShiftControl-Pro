/* Cliente incógnito: el checklist de la visita, la nota y la comparación mes a mes. Funciones puras, sin DOM ni red
   (se prueban con node: mystery-calc.test.js). Lo usan la pantalla de administración (mystery.js) y la página pública
   que responde la persona que visita (incognito.html). */
(function(root){
'use strict';

/* type: 'yesno' (Sí / No / No aplica), 'score' (1 a 5) o 'text' (comentario, no cuenta en la nota). */
const DEFAULT_QUESTIONS=[
  ['Llegada a la isla','¿Te atendieron en menos de 2 minutos?','yesno'],
  ['Llegada a la isla','¿Te saludaron al llegar?','yesno'],
  ['Llegada a la isla','¿La atendedora tenía el uniforme completo y limpio?','yesno'],
  ['Llegada a la isla','¿Te mostraron el surtidor en cero antes de cargar?','yesno'],
  ['Llegada a la isla','¿Te ofrecieron revisar aceite, agua o limpiar el parabrisas?','yesno'],
  ['Pago','¿Te ofrecieron boleta o factura?','yesno'],
  ['Pago','¿Te entregaron el vuelto y la boleta correctamente?','yesno'],
  ['Pago','¿Se despidieron con amabilidad?','yesno'],
  ['Tienda','¿La tienda estaba limpia y ordenada?','yesno'],
  ['Tienda','¿Los productos tenían el precio a la vista?','yesno'],
  ['Tienda','¿Te ofrecieron algún producto adicional (café, promoción)?','yesno'],
  ['Tienda','¿La comida y el café se veían frescos?','yesno'],
  ['Baño','Limpieza del baño','score'],
  ['Baño','¿Había papel higiénico, jabón y algo para secarse las manos?','yesno'],
  ['Exterior','¿La pista y los basureros estaban limpios?','yesno'],
  ['Exterior','¿La iluminación y los letreros funcionaban?','yesno'],
  ['En general','Atención en general','score'],
  ['En general','¿Qué fue lo mejor y qué se puede mejorar?','text']
].map(([section,text,type],i)=>({id:`q${i+1}`,section,text,type}));

const TITLE='Visita a la estación';
const INTRO='Visita la estación como un cliente más: carga combustible o compra en la tienda. Responde después de salir, con calma. Nadie sabe que vienes.';

// Valor de una respuesta entre 0 y 1; null si no cuenta (no aplica, sin responder o texto).
function valueOf(q,a){
  if(!q||a===undefined||a===null||a==='')return null;
  if(q.type==='yesno')return a==='si'?1:a==='no'?0:null;
  if(q.type==='score'){const n=Number(a);return Number.isInteger(n)&&n>=1&&n<=5?(n-1)/4:null}
  return null;
}
// Nota de 0 a 100 (promedio de las preguntas que cuentan) o null si no hay ninguna.
function score(questions,answers){
  const vals=(questions||[]).map(q=>valueOf(q,(answers||{})[q.id])).filter(v=>v!==null);
  return vals.length?Math.round(vals.reduce((a,b)=>a+b,0)/vals.length*100):null;
}
function bySection(questions,answers){
  const map=new Map();
  (questions||[]).forEach(q=>{const v=valueOf(q,(answers||{})[q.id]);if(v===null)return;const s=map.get(q.section)||[];s.push(v);map.set(q.section,s)});
  return [...map.entries()].map(([section,vals])=>({section,pct:Math.round(vals.reduce((a,b)=>a+b,0)/vals.length*100)}));
}
// Lo que salió mal: «No» y notas de 1 o 2.
function fails(questions,answers){
  return (questions||[]).filter(q=>{const a=(answers||{})[q.id];return (q.type==='yesno'&&a==='no')||(q.type==='score'&&Number(a)>0&&Number(a)<=2)}).map(q=>q.text);
}
const answered=(questions,answers)=>(questions||[]).filter(q=>{const a=(answers||{})[q.id];return a!==undefined&&a!==null&&String(a).trim()!==''}).length;

/* visits: [{date:'YYYY-MM-DD', score}] → promedio por mes, del más antiguo al más nuevo (máximo 12 meses). */
function monthly(visits){
  const map=new Map();
  (visits||[]).filter(v=>v&&/^\d{4}-\d{2}/.test(String(v.date||''))&&v.score!==null&&v.score!==undefined).forEach(v=>{const k=String(v.date).slice(0,7);const s=map.get(k)||[];s.push(v.score);map.set(k,s)});
  return [...map.entries()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-12).map(([ym,s])=>({ym,score:Math.round(s.reduce((a,b)=>a+b,0)/s.length),visits:s.length}));
}
/* Limpia el checklist antes de guardarlo o mandarlo en un link. */
function cleanQuestions(list){
  const seen=new Set();
  return (list||[]).map(q=>({id:String(q.id||'').slice(0,20),section:String(q.section||'').trim().slice(0,60)||'General',text:String(q.text||'').trim().slice(0,200),type:['yesno','score','text'].includes(q.type)?q.type:'yesno'}))
    .filter(q=>q.text&&q.id&&!seen.has(q.id)&&seen.add(q.id)).slice(0,60);
}
/* Respuestas válidas para esas preguntas (descarta lo que no corresponde). */
function cleanAnswers(questions,answers){
  const out={};
  (questions||[]).forEach(q=>{
    const a=(answers||{})[q.id];if(a===undefined||a===null||a==='')return;
    if(q.type==='yesno'&&['si','no','na'].includes(a))out[q.id]=a;
    else if(q.type==='score'&&Number.isInteger(Number(a))&&Number(a)>=1&&Number(a)<=5)out[q.id]=Number(a);
    else if(q.type==='text'&&String(a).trim())out[q.id]=String(a).trim().slice(0,1000);
  });
  return out;
}
const sections=questions=>[...new Set((questions||[]).map(q=>q.section))];
const linkUrl=(base,token)=>`${String(base||'').replace(/[^/]*$/,'')}incognito.html?t=${token}`;

const api={DEFAULT_QUESTIONS,TITLE,INTRO,valueOf,score,bySection,fails,answered,monthly,cleanQuestions,cleanAnswers,sections,linkUrl};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.MysteryCalc=api;
})(typeof window!=='undefined'?window:globalThis);
