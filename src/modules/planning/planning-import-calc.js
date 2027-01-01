/* Importar rol desde Excel: lee una malla hecha a mano y la convierte en turnos de la Planificación.
   Formato esperado (el de las mallas «Publicar»): una fila con «Nombre», debajo (o en la misma fila) los
   números de día 1..31 y una fila por persona con M, T, N, S (sale de noche), L (libre) y C (libre
   compensatorio). M* y T* son turnos cortos (07:00–14:00 y 16:00–23:00). Una hoja aparte con columnas
   Nombre / Día / Horario también marca turnos cortos.
   Códigos de la aplicación: B mañana, C tarde, A noche (se anota el día en que sale), D libre.
   Ojo: la L del Excel es «Libre» (D); en la aplicación la L es licencia. */
(function(root){
'use strict';

const MESES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const CORTO={B:'07:00–14:00',C:'16:00–23:00'};
const norm=s=>String(s==null?'':s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[.,]/g,' ').replace(/\s+/g,' ').trim();
const celda=v=>String(v==null?'':v).trim();
const pad=n=>String(n).padStart(2,'0');
const diasMes=(a,m)=>new Date(Date.UTC(a,m,0)).getUTCDate();
const isoDe=(a,m,d)=>new Date(Date.UTC(a,m-1,d)).toISOString().slice(0,10);

// mes y año: «TURNOS ISLA: ENERO 2027» en las primeras filas o en el nombre del archivo
function detectarMes(textos){
  for(const t of textos){
    const n=norm(t);
    const m=MESES.findIndex(x=>new RegExp(`\\b${x}\\b`).test(n));
    const a=n.match(/\b(20\d{2})\b/);
    if(m>=0&&a)return {anio:Number(a[1]),mes:m+1};
  }
  return null;
}

function leerHojaMalla(rows){
  for(let r=0;r<Math.min(rows.length,30);r++){
    const fila=rows[r]||[];
    const c=fila.findIndex(v=>norm(v)==='nombre');
    if(c<0)continue;
    // los números de día están en la misma fila o en la siguiente
    const diasEn=i=>{const f=rows[i]||[],m={};let esperado=1;
      for(let k=c+1;k<f.length;k++){const v=celda(f[k]);if(v==='')continue;if(Number(v)===esperado&&/^\d{1,2}$/.test(v)){m[k]=esperado;esperado++}else break}
      return esperado>28?m:null};
    const filaDias=diasEn(r)?r:diasEn(r+1)?r+1:-1;
    if(filaDias<0)continue;
    const cols=diasEn(filaDias);
    const personas=[];
    for(let i=filaDias+1;i<rows.length;i++){
      const f=rows[i]||[],nombre=celda(f[c]);
      if(nombre.length<=2)break;                                   // fin de la tabla (fila vacía o leyenda N, S, L, C)
      if(/^(cobertura|total|manana|tarde|noche|necesario|cumple)/.test(norm(nombre)))break;
      const dias={};
      Object.entries(cols).forEach(([k,d])=>{const v=celda(f[k]).toUpperCase().replace(/\s+/g,'');if(v)dias[d]=v});
      personas.push({nombre,dias});
    }
    if(personas.length)return {personas,nDias:Object.keys(cols).length};
  }
  return null;
}

// hoja «Nombre | Día | Turno | Horario» con los turnos cortos
function leerCortos(rows){
  const out=[];
  for(let r=0;r<rows.length;r++){
    const f=(rows[r]||[]).map(norm);
    const cn=f.indexOf('nombre'),cd=f.findIndex(v=>/^dia\b/.test(v)),ch=f.findIndex(v=>/^horario/.test(v));
    if(cn<0||cd<0||ch<0)continue;
    for(let i=r+1;i<rows.length;i++){
      const g=rows[i]||[],nombre=celda(g[cn]),dia=parseInt(celda(g[cd]),10),h=celda(g[ch]).match(/(\d{1,2}):?(\d{2})\s*[-–a]+\s*(\d{1,2}):?(\d{2})/);
      if(!nombre||!dia)break;
      if(h)out.push({nombre,dia,horario:`${pad(h[1])}:${h[2]}–${pad(h[3])}:${h[4]}`});
    }
  }
  return out;
}

/* sheets: [{nombre, rows:[[...]]}]. Devuelve {hoja, personas:[{nombre,dias:{1:'M',...}}], cortos, mes, avisos} */
function leerLibro(sheets,nombreArchivo){
  const orden=[...sheets].sort((a,b)=>(/publicar/i.test(b.nombre)?1:0)-(/publicar/i.test(a.nombre)?1:0));
  let hoja=null,malla=null;
  for(const s of orden){const m=leerHojaMalla(s.rows);if(m){hoja=s;malla=m;break}}
  if(!malla)return {error:'No encontré la tabla del rol: tiene que haber una fila con «Nombre» y los días 1, 2, 3… al lado.'};
  const cortos=[];sheets.forEach(s=>leerCortos(s.rows).forEach(x=>cortos.push(x)));
  const titulos=[];(hoja.rows.slice(0,3)).forEach(f=>(f||[]).forEach(v=>{if(celda(v))titulos.push(celda(v))}));
  const mes=detectarMes([...titulos,nombreArchivo||'']);
  const conocidos=new Set(['M','T','N','S','L','C','M*','T*','V','LM']);
  const raros=new Set();
  malla.personas.forEach(p=>Object.values(p.dias).forEach(v=>{if(!conocidos.has(v))raros.add(v)}));
  const avisos=[];
  if(raros.size)avisos.push(`Códigos que no reconozco y no se importan: ${[...raros].join(', ')}.`);
  return {hoja:hoja.nombre,personas:malla.personas,nDias:malla.nDias,cortos,mes,avisos};
}

// junta cada nombre del Excel con una trabajadora de la aplicación («M. Alejandra C.» → María Alejandra Cxxx)
function puntaje(nombreExcel,nombreApp){
  const a=norm(nombreExcel).split(' ').filter(Boolean),b=norm(nombreApp).split(' ').filter(Boolean);
  let s=0,usados=new Set();
  for(const t of a){
    let mejor=0,cual=-1;
    b.forEach((u,i)=>{if(usados.has(i))return;const v=u===t?2:(t.length>=3&&u.startsWith(t))?1.5:(t.length===1&&u.startsWith(t))?0.5:0;if(v>mejor){mejor=v;cual=i}});
    if(cual>=0)usados.add(cual);
    s+=mejor;
  }
  return s;
}
function emparejar(personas,empleados){
  const pares=[];
  personas.forEach((p,i)=>empleados.forEach(e=>{const s=puntaje(p.nombre,e.name||'')+(e.active===false?-0.25:0);if(s>=2)pares.push({i,id:e.id,s})}));
  pares.sort((x,y)=>y.s-x.s);
  const out=personas.map(()=>null),usado=new Set();
  // si dos trabajadoras empatan para el mismo nombre, no se adivina
  const empate=new Set();
  personas.forEach((p,i)=>{const mias=pares.filter(x=>x.i===i);if(mias.length>1&&mias[0].s===mias[1].s)empate.add(i)});
  pares.forEach(x=>{if(out[x.i]||usado.has(x.id)||empate.has(x.i))return;out[x.i]=x.id;usado.add(x.id)});
  return out;
}

/* lectura + {anio, mes} + asignación (id por persona, o null) -> turnos para PlanningModule.upsertMany */
function aPlanes(lectura,anio,mes,asignacion){
  const nd=Math.min(diasMes(anio,mes),lectura.nDias||31);
  const out=[];
  lectura.personas.forEach((p,i)=>{
    const id=asignacion[i];if(!id)return;
    const cortos={};
    lectura.cortos.filter(x=>norm(x.nombre)===norm(p.nombre)).forEach(x=>{cortos[x.dia]=x.horario});
    const cod=d=>p.dias[d]||'';
    for(let d=1;d<=nd+1;d++){
      const v=cod(d),ayer=cod(d-1);
      let code=null,horario;
      if(ayer==='N'||(d===1&&v==='S'))code='A';                     // noche que sale este día (la del 31-12 si el 1 dice S)
      else if(d>nd)continue;
      else if(v==='M'||v==='M*'){code='B';if(v==='M*'||cortos[d]===CORTO.B)horario=CORTO.B}
      else if(v==='T'||v==='T*'){code='C';if(v==='T*'||cortos[d]===CORTO.C)horario=CORTO.C}
      else if(v==='V')code='V';
      else if(v==='LM')code='L';                                      // licencia médica
      else if(v==='L'||v==='C'||v==='S'||v==='N')code='D';            // libre, o día en que a las 23:00 empieza la noche
      if(!code)continue;
      const fecha=d>nd?(mes===12?isoDe(anio+1,1,1):isoDe(anio,mes+1,1)):isoDe(anio,mes,d);
      out.push({employeeId:id,date:fecha,code,horario});
    }
  });
  return out;
}

function resumen(p){
  const c={M:0,T:0,N:0,libres:0};
  Object.values(p.dias).forEach(v=>{if(v[0]==='M')c.M++;else if(v[0]==='T')c.T++;else if(v==='N')c.N++;else if(v==='L'||v==='C')c.libres++});
  return c;
}

const api={leerLibro,emparejar,aPlanes,resumen,detectarMes,_interno:{norm,puntaje,leerHojaMalla,leerCortos}};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.PlanningImportCalc=api;
})(typeof window!=='undefined'?window:globalThis);
