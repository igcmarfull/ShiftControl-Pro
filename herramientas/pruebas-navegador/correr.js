#!/usr/bin/env node
/* Pruebas en navegador (Chromium con Playwright) de ShiftControl Pro.
 *
 * Abre index.html con un cliente de Supabase falso (stub-admin.js / stub-portal.js) y datos de
 * demostración (semilla.js). No usa red ni toca Supabase: lo externo de supabase.co se bloquea.
 * El reloj del navegador se fija en domingo 2026-12-20 10:00 (America/Santiago) y avanza normal,
 * para que las fechas de la semilla no envejezcan.
 *
 * Uso:   node herramientas/pruebas-navegador/correr.js [admin|tienda|ventas|estanques|dia|operacion|operacion9|cigarros|isla|planilla|reemplazos|rrhh|frio|banco|portal ...]
 * Necesita playwright con Chromium:  npm install --no-save playwright && npx playwright install chromium
 * Sale con código 1 si alguna prueba falla. La usa .github/workflows/pruebas.yml (trabajo "navegador").
 */
'use strict';
const http=require('http');
const fs=require('fs');
const path=require('path');
const {chromium,devices}=require('playwright');

const AQUI=__dirname;
const RAIZ=path.resolve(AQUI,'..','..');
const AHORA='2026-12-20T10:00:00-03:00';
const LOCAL_KEY='shiftcontrol_pro_v2_all_replacement_candidates';
const TIPOS={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'application/javascript','.css':'text/css; charset=utf-8',
  '.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.ico':'image/x-icon','.woff2':'font/woff2'};

function servidor(){
  return new Promise(resolve=>{
    const srv=http.createServer((req,res)=>{
      const url=decodeURIComponent(req.url.split('?')[0]);
      const file=path.join(RAIZ,url==='/'?'index.html':url);
      if(!file.startsWith(RAIZ)){res.writeHead(403);res.end();return}
      fs.readFile(file,(err,body)=>{
        if(err){res.writeHead(404);res.end();return}
        res.writeHead(200,{'Content-Type':TIPOS[path.extname(file)]||'application/octet-stream'});
        res.end(body);
      });
    });
    srv.listen(0,'127.0.0.1',()=>resolve(srv));
  });
}

/* Reloj fijo que avanza: Date y Date.now parten en AHORA. */
const RELOJ=`(()=>{const D=Date,OFF=D.parse(${JSON.stringify(AHORA)})-D.now();
  class F extends D{constructor(...a){super(...(a.length?a:[D.now()+OFF]))}static now(){return D.now()+OFF}}
  F.UTC=D.UTC;F.parse=D.parse;window.Date=F;})();`;

function crear(navegador,base){
  const fallas=[];
  let total=0;
  async function abrir({stub='admin',movil=false,esquema='dark',antes='',estado=null}={}){
    const ctx=await navegador.newContext({...(movil?devices['iPhone 13']:{viewport:{width:1440,height:900}}),colorScheme:esquema,timezoneId:'America/Santiago',locale:'es-CL'});
    const semilla=estado||require('./semilla.js')();
    await ctx.addInitScript(RELOJ);
    await ctx.addInitScript(([k,s])=>localStorage.setItem(k,s),[LOCAL_KEY,JSON.stringify(semilla)]);
    if(antes)await ctx.addInitScript(antes);
    const p=await ctx.newPage();
    p.errores=[];p.dialogos=[];
    p.on('pageerror',e=>p.errores.push(e.message));
    p.on('dialog',d=>{p.dialogos.push(d.message());d.accept(p.respuesta||'')});
    // La integridad SRI no aplica al cliente falso.
    await p.route(/\/index\.html(\?.*)?$/,async r=>{const res=await r.fetch();r.fulfill({response:res,body:(await res.text()).replace(/ integrity="sha384-[^"]+"/g,'')})});
    await p.route(/supabase-js@2/,r=>r.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(AQUI,stub==='portal'?'stub-portal.js':'stub-admin.js'),'utf8')}));
    await p.route(/supabase\.co/,r=>r.abort());
    await p.goto(`${base}/index.html`,{waitUntil:'networkidle'});
    await p.waitForTimeout(1200);
    return p;
  }
  async function prueba(nombre,fn){
    total++;
    try{await fn();console.log('ok    ',nombre)}
    catch(e){fallas.push(nombre);console.log('FALLA ',nombre);console.log('       ',String(e&&e.message||e).split('\n').slice(0,4).join('\n        '))}
  }
  return {abrir,prueba,resumen:()=>({total,fallas})};
}

(async()=>{
  const pedidas=process.argv.slice(2);
  const suites=(pedidas.length?pedidas:['admin','tienda','pedido','ventas','estanques','dia','operacion','operacion9','anticipos','cigarros','isla','planilla','reemplazos','rrhh','frio','informe','banco','acuses','portal']);
  const srv=await servidor();
  const base=`http://127.0.0.1:${srv.address().port}`;
  const navegador=await chromium.launch();
  const t=crear(navegador,base);
  try{
    for(const s of suites){
      console.log(`\n== ${s}`);
      await require(path.join(AQUI,`${s}.prueba.js`))(t);
    }
  }finally{
    await navegador.close();
    srv.close();
  }
  const {total,fallas}=t.resumen();
  console.log(`\n${total-fallas.length} de ${total} pruebas en navegador pasaron.`);
  if(fallas.length){console.log('Fallaron:\n  - '+fallas.join('\n  - '));process.exit(1)}
  console.log('NAVEGADOR: TODO OK');
})().catch(e=>{console.error('FALLA general:',e);process.exit(1)});
