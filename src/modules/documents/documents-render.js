/* Convierte un documento (lista de bloques de documents-data.js) a HTML: vista previa en pantalla y hoja para
   imprimir o guardar como PDF, con el membrete de la empresa. Sin dependencias del DOM. */
(function(root){
'use strict';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

function runHtml(run,highlight){
  const text=esc(run.text);
  let out=run.b?`<b>${text}</b>`:text;
  if(run.f&&highlight)out=`<span class="dc-hl${run.empty?' empty':''}">${out}</span>`;
  return out;
}
const runsHtml=(runs,highlight)=>(runs||[]).map(run=>runHtml(run,highlight)).join('');

// El párrafo que antecede a las firmas se mantiene junto a ellas (no queda la firma sola en una hoja).
function withKeep(blocks){
  return blocks.map((block,i)=>block.t==='p'&&blocks[i+1]&&blocks[i+1].t==='sign'?{...block,keep:true}:block);
}

function blockHtml(block,highlight){
  switch(block.t){
    case 'title':return `<h2 class="dc-title">${esc(block.text)}</h2>`;
    case 'heading':return `<h3 class="dc-heading">${esc(block.text)}</h3>`;
    case 'p':return `<p class="dc-p${block.align?` al-${block.align}`:''}${block.indent?' in':''}${block.keep?' keep':''}"${block.after!==undefined?` style="margin-bottom:${block.after}px"`:''}>${runsHtml(block.runs,highlight)}</p>`;
    case 'table':return `<table class="dc-table${block.cls?' dc-t-'+esc(block.cls):''}"><thead><tr>${block.head.map(cell=>`<th>${esc(cell)}</th>`).join('')}</tr></thead><tbody>${block.body.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    case 'amounts':return `<table class="dc-amounts"><tbody>${block.rows.map(row=>`<tr class="${row.bold?'tot':''}"><td>${esc(row.label)}</td><td>${esc(row.amount)}</td></tr>`).join('')}</tbody></table>`;
    case 'sign':return `<div class="dc-sign cols-${block.cols.length}">${block.cols.map(col=>`<div><span class="line"></span>${col.filter(Boolean).map((line,i)=>i===0?`<b>${esc(line)}</b>`:`<span>${esc(line)}</span>`).join('')}</div>`).join('')}</div>`;
    case 'spacer':return `<div style="height:${block.h||10}px"></div>`;
    case 'break':return '<div class="dc-break"></div>';
    default:return '';
  }
}

function letterheadHtml(company,logoUrl){
  return `<div class="dc-lh">${logoUrl?`<img src="${esc(logoUrl)}" alt="${esc(company.name)}">`:'<span></span>'}<div class="dc-co"><b>${esc(company.name)}</b><span>RUT ${esc(company.rut)}</span><span>${esc(company.address)} · ${esc(company.city)}</span></div></div>`;
}
function footerHtml(company,title){
  return `<div class="dc-foot"><span>${esc(company.name)} · RUT ${esc(company.rut)} · ${esc(company.address)}, ${esc(company.city)}</span><span>${esc(title)}</span></div>`;
}

// Largo del texto del documento → cuánto aire darle: los cortos (constancia, certificado) con letra y espacios
// más generosos; los largos (finiquito, contrato) más compactos para que quepan en pocas hojas.
function textLength(doc){
  return doc.blocks.reduce((sum,block)=>{
    if(block.runs)return sum+block.runs.reduce((n,run)=>n+run.text.length,0);
    if(block.body)return sum+block.body.reduce((n,row)=>n+row.join('').length+30,0);
    if(block.rows)return sum+block.rows.reduce((n,row)=>n+row.label.length+row.amount.length,0);
    if(block.cols)return sum+block.cols.flat().join('').length;
    return sum+(block.text?block.text.length:0);
  },0);
}
function density(doc){
  const n=textLength(doc);
  return n<850?'roomy':n<1750?'normal':'compact';
}

// Contenido de la hoja (membrete + bloques + pie) para la vista previa en pantalla.
function pageHtml(doc,{company,logoUrl,highlight=true}={}){
  return `${letterheadHtml(company,logoUrl)}<div class="dc-body">${withKeep(doc.blocks).map(block=>blockHtml(block,highlight)).join('')}</div>${footerHtml(company,doc.title)}`;
}

const PAGE_CSS=`
.dc-lh{display:flex;justify-content:space-between;align-items:center;border-bottom:2.5px solid #0f4c9c;padding-bottom:10px;margin-bottom:16px;font-family:Arial,Helvetica,sans-serif}
.dc-lh img{width:64px;height:auto}.dc-co{text-align:right;font-size:10.5px;color:#52607a;line-height:1.5;display:grid}.dc-co b{color:#0f4c9c;font-size:13px}
.dc-title{text-align:center;letter-spacing:.14em;font-size:14.5px;margin:6px 0 14px;font-family:Arial,Helvetica,sans-serif;color:#0f4c9c}
.dc-heading{text-align:center;letter-spacing:.14em;font-size:14px;margin:4px 0 12px;font-family:Arial,Helvetica,sans-serif;color:#0f4c9c}
.dc-p{margin:0 0 8px}.dc-p.keep{break-after:avoid;page-break-after:avoid}.dc-p.in{margin-left:22px}.al-justify{text-align:justify}.al-right{text-align:right}.al-center{text-align:center}
.dc-amounts{border-collapse:collapse;margin:2px 0 8px 22px;min-width:60%}.dc-amounts td{padding:1px 22px 1px 0}.dc-amounts td:last-child{text-align:right;padding-right:0;white-space:nowrap}.dc-amounts tr.tot td{font-weight:bold;border-top:1px solid #555}
.dc-table{width:100%;min-width:0;border-collapse:collapse;margin:4px 0 10px;font-size:.95em}.dc-table th,.dc-table td{border:1px solid #8a93a6;padding:3px 8px;text-align:left}.dc-table th{background:#e8effb;color:#1f2a44;text-transform:none;letter-spacing:0;font-weight:700;font-family:Arial,Helvetica,sans-serif;font-size:.85em}.dc-table td:nth-child(n+2),.dc-table th:nth-child(n+2){width:90px;text-align:center}.dc-table tr{break-inside:avoid;page-break-inside:avoid}.dc-table.dc-t-cal{font-size:.82em}.dc-table.dc-t-cal td,.dc-table.dc-t-cal th{width:auto;padding:3px 4px}.dc-table.dc-t-cal td:first-child{white-space:nowrap}
.dc-sign{display:grid;gap:46px;margin-top:34px;text-align:center;font-size:.92em;page-break-inside:avoid;break-inside:avoid}.dc-sign.cols-1{grid-template-columns:1fr;justify-items:center;width:50%;margin-left:25%}.dc-sign.cols-2{grid-template-columns:1fr 1fr}
.dc-sign>div{display:grid;gap:1px;align-content:start}.dc-sign .line{display:block;border-top:1px solid #555;margin-bottom:4px}
.dc-foot{margin-top:24px;border-top:1px solid #cfd6e6;padding-top:7px;font-family:Arial,Helvetica,sans-serif;font-size:9px;color:#7a869c;display:flex;justify-content:space-between;gap:12px}
.dc-break{page-break-after:always;break-after:page;height:0}
.dens-roomy .dc-title{margin:18px 0 26px;font-size:16.5px}.dens-roomy .dc-lh{margin-bottom:26px}
.dens-normal .dc-title{margin:12px 0 20px}.dens-normal .dc-lh{margin-bottom:20px}
.dc-hl.empty{color:#9aa4b8}`;

// Documento completo listo para imprimir (hoja carta). El navegador ofrece «Guardar como PDF».
function printHtml(doc,{company,logoUrl}={}){
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(doc.fileName||doc.title)}</title><style>
@page{size:Letter;margin:15mm 20mm 18mm}
*{box-sizing:border-box}html,body{margin:0;padding:0}
body{font-family:"Times New Roman",Times,serif;font-size:10.8pt;line-height:1.38;color:#111}
body.dens-roomy{font-size:13pt;line-height:1.85}body.dens-roomy .dc-p{margin-bottom:16px}body.dens-roomy .dc-sign{margin-top:150px}
body.dens-normal{font-size:11.5pt;line-height:1.55}body.dens-normal .dc-p{margin-bottom:10px}body.dens-normal .dc-sign{margin-top:90px}
${PAGE_CSS}
.dc-foot{position:fixed;left:0;right:0;bottom:0;margin:0;background:#fff}
.dc-body{padding-bottom:26px}
</style></head><body class="dens-${density(doc)}">${letterheadHtml(company,logoUrl)}<div class="dc-body">${withKeep(doc.blocks).map(block=>blockHtml(block,false)).join('')}</div>${footerHtml(company,doc.title)}</body></html>`;
}

const api={pageHtml,printHtml,density,withKeep,PAGE_CSS,esc};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.DocumentRender=api;
})(typeof window!=='undefined'?window:globalThis);
