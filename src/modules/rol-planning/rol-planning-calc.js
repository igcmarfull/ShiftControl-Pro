/* Planificación rol: cálculo puro (sin DOM). Genera el rol anual de turnos rotativos 24/7 y lo revisa
   contra la legislación laboral chilena. Se usa desde rol-planning.js (navegador) y desde las pruebas
   (node src/modules/rol-planning/rol-planning-calc.test.js).

   Convención interna: el rol guarda el turno que EMPIEZA cada día (M 07-15, T 15-23, N 23-07 del día
   siguiente). Al guardar en Planificación se convierte a los códigos de la aplicación: B, C, A (fechado el
   día en que termina la noche) y D (descanso).

   Reglas obligatorias (nunca se relajan para mejorar la cobertura):
   - Jornada semanal <= pactada y <= máximo legal vigente (art. 22, Ley 21.561); sin horas extra no pactadas.
   - Máx. 10 h ordinarias por día calendario (art. 28) y descanso entre jornadas >= jornada anterior
     (doctrina DT, ORD 3686/2016). Noche -> mañana o tarde del día siguiente: prohibido.
   - Máx. 6 días con trabajo por semana (art. 28) y máx. 6 días seguidos (art. 38 inc. 3).
   - Un día completo libre por semana, más uno por cada festivo trabajado (art. 38 inc. 3, art. 36,
     ORD 487/36). Un feriado irrenunciable no domingo no cuenta como día de descanso (art. 38 ter).
   - 2 domingos completos libres por mes (art. 38 inc. 4) y 7 domingos adicionales por año de contrato
     (art. 38 bis, Ley 20.823). La salida de una noche el domingo a las 07:00 NO deja ese domingo libre.
     Con acuerdo escrito (input.sabados, 0 a 3), hasta 3 de esos 7 se dan en sábado, cada uno junto a un
     domingo libre: el año de contrato debe tener al menos ese número de fines de semana completos libres.
   - Feriados irrenunciables (Ley 19.973), igual para isla y tienda: quien trabajó un irrenunciable no puede
     trabajar ese mismo feriado el año siguiente (única regla dura). Para no dejar sin gente el año que viene,
     el costo prefiere que no lo trabaje más de la mitad de quienes no tienen registro del año anterior.
   - Ausencias registradas (licencias, vacaciones, permisos): sin turno.
   Modelo 5x2 (input.modelo='5x2', opcional, no es exigencia legal): cada persona de jornada completa trabaja como
   máximo 5 turnos por semana y 5 días seguidos, y sus descansos son de 2 días o más seguidos (nunca un día libre
   suelto; el día en que sale de una noche a las 07:00 no cuenta como libre). Se prefiere no cambiar de turno
   dentro de un bloque de trabajo. No aplica a las part-time de fin de semana.
   Preferencias (solo ordenan las soluciones válidas): 12 h entre jornadas, reparto parejo de noches,
   domingos y festivos, no dejar turnos con una sola persona, bloques del mismo turno, rotación M->T->N,
   48 h seguidas de descanso, completar la jornada pactada. */
(function(root){
'use strict';

const TZ='America/Santiago';
const DAY_MS=864e5;
const SHIFTS=['M','T','N'];
const SHIFT_DEF={M:{ini:[7,0],fin:[15,0]},T:{ini:[15,0],fin:[23,0]},N:{ini:[23,0],fin:[7,0]}};
// Turno corto (opcional, input.turnosCortos): una hora menos, para que quepa un sexto turno en la semana sin pasar
// la jornada (3 normales + 3 cortos = 42 h). Solo mañana y tarde, y solo donde hay otra persona en ese turno.
const SHIFT_CORTO={M:{ini:[7,0],fin:[14,0]},T:{ini:[16,0],fin:[23,0]}};
const COLACION_MIN=30;
const COLACION_VENTANAS={M:[210,240,270,300],T:[210,240,270,300],N:[210,240,270,300]};
const POLITICA_DESCANSO_MIN=12*60;
const MAX_CONSECUTIVOS=6;
const MAX_5X2=5;
const NOCHE3=20,TRAS_NOCHE=150,RESERVA_DOMINGO=250;   // domingos al máximo: no gastar en la semana las horas que necesita el domingo           // costo de una 3.ª noche seguida y de volver a trabajar justo después del día en que sale
// Pacto de jornada promedio (art. 22 bis, Ley 21.561): ciclos de 4 semanas, máx. 45 h en una semana y no más de
// dos semanas seguidas sobre el máximo semanal; el promedio del ciclo no supera la jornada legal ni la pactada.
const PACTO_MAX_SEMANA=45*60,PACTO_SEMANAS=4,PACTO_REF=Math.round(Date.UTC(2024,0,1)/864e5);   // 01-01-2024 es lunes
const cicloDe=lunes=>Math.floor((lunes-PACTO_REF)/(7*PACTO_SEMANAS));
const IRRENUNCIABLES=['01-01','05-01','09-18','09-19','12-25'];
const DEFAULTS=Object.freeze({
  horas:42,
  minimos:{habil:{M:2,T:2,N:2},festivo:{M:1,T:1,N:1}},
  intentos:60
});

/* ------------------------------------------------------------------ fechas */
const dayNum=iso=>{const [y,m,d]=iso.split('-').map(Number);return Math.round(Date.UTC(y,m-1,d)/DAY_MS)};
const isoOf=n=>new Date(n*DAY_MS).toISOString().slice(0,10);
const weekday=n=>(n+3)%7;                      // 0 = lunes … 6 = domingo
const mmdd=n=>isoOf(n).slice(5);
const ym=n=>isoOf(n).slice(0,7);

/* ------------------------------------------------------------------ zona horaria (cambio de hora real) */
let fmt=null;
const offCache=new Map();
function offsetMin(utcMs){                      // minutos que hay que sumar a UTC para obtener la hora de Santiago
  const key=Math.floor(utcMs/9e5);
  if(offCache.has(key))return offCache.get(key);
  fmt=fmt||new Intl.DateTimeFormat('en-US',{timeZone:TZ,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
  const p={};
  fmt.formatToParts(new Date(utcMs)).forEach(x=>{p[x.type]=x.value});
  const asUtc=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour%24,+p.minute);
  const off=Math.round((asUtc-Math.floor(utcMs/6e4)*6e4)/6e4);
  offCache.set(key,off);
  return off;
}
// Hora de pared local -> instante UTC. Hora repetida: la primera; hora inexistente: offset previo (como zoneinfo).
function localToUtc(n,h,m){
  const wall=n*DAY_MS+(h*60+m)*6e4;
  const cands=[...new Set([offsetMin(wall-12*36e5),offsetMin(wall+12*36e5)])];
  const ok=cands.map(o=>wall-o*6e4).filter(t=>offsetMin(t)===Math.round((wall-t)/6e4));
  if(ok.length)return Math.min(...ok);
  return wall-offsetMin(wall-12*36e5)*6e4;
}
const midnight=n=>localToUtc(n,0,0);
// minutos de [a,b) en cada día calendario local
function splitByDay(a,b){
  const out=[];
  let n=Math.floor((a+offsetMin(a)*6e4)/DAY_MS);
  for(;;){
    const d0=midnight(n),d1=midnight(n+1);
    const ini=Math.max(a,d0),fin=Math.min(b,d1);
    if(fin>ini)out.push([n,Math.round((fin-ini)/6e4)]);
    if(d1>=b)break;
    n++;
  }
  return out;
}

/* ------------------------------------------------------------------ feriados legales */
function pascua(y){
  const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
  const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
  const mes=Math.floor((h+l-7*m+114)/31),dia=((h+l-7*m+114)%31)+1;
  return dayNum(`${y}-${String(mes).padStart(2,'0')}-${String(dia).padStart(2,'0')}`);
}
function traslado19668(n){const wd=weekday(n);if(wd>=1&&wd<=3)return n-wd;if(wd===4)return n+3;return n}
function iglesias20299(y){const n=dayNum(`${y}-10-31`),wd=weekday(n);if(wd===2)return n+2;if(wd===1)return n-4;return n}
// Solsticio de invierno austral (Ley 21.357), fórmula de Meeus, convertido a la hora de Chile.
function solsticio(y){
  const Y=(y-2000)/1000;
  const jde=2451716.56767+365241.62603*Y+0.00325*Y*Y+0.00888*Y*Y*Y-0.00030*Y*Y*Y*Y;
  const utc=(jde-2440587.5)*DAY_MS;
  return Math.floor((utc+offsetMin(utc)*6e4)/DAY_MS);
}
function feriadosLegales(y){
  const p=pascua(y),f={};
  const add=(n,nombre)=>{f[isoOf(n)]=nombre};
  add(dayNum(`${y}-01-01`),'Año Nuevo (irrenunciable)');
  add(p-2,'Viernes Santo');add(p-1,'Sábado Santo');
  add(dayNum(`${y}-05-01`),'Día del Trabajo (irrenunciable)');
  add(dayNum(`${y}-05-21`),'Glorias Navales');
  add(solsticio(y),'Día Nacional de los Pueblos Indígenas');
  add(traslado19668(dayNum(`${y}-06-29`)),'San Pedro y San Pablo');
  add(dayNum(`${y}-07-16`),'Virgen del Carmen');
  add(dayNum(`${y}-08-15`),'Asunción de la Virgen');
  add(dayNum(`${y}-09-18`),'Independencia Nacional (irrenunciable)');
  add(dayNum(`${y}-09-19`),'Glorias del Ejército (irrenunciable)');
  add(traslado19668(dayNum(`${y}-10-12`)),'Encuentro de Dos Mundos');
  add(iglesias20299(y),'Iglesias Evangélicas y Protestantes');
  add(dayNum(`${y}-11-01`),'Todos los Santos');
  add(dayNum(`${y}-12-08`),'Inmaculada Concepción');
  add(dayNum(`${y}-12-25`),'Navidad (irrenunciable)');
  const s18=weekday(dayNum(`${y}-09-18`));
  if(s18===1)add(dayNum(`${y}-09-17`),'Feriado art. 35 ter');
  else if(s18===2)add(dayNum(`${y}-09-20`),'Feriado art. 35 ter');
  else if(s18===5)add(dayNum(`${y}-09-17`),'Feriado Ley 20.983');
  if(weekday(dayNum(`${y}-01-01`))===6)add(dayNum(`${y}-01-02`),'Feriado Ley 20.983');
  return f;
}
// Tabla escrita a mano (revisión independiente del cálculo de feriados).
const FERIADOS_MANUAL={
  2026:['2026-01-01','2026-04-03','2026-04-04','2026-05-01','2026-05-21','2026-06-21','2026-06-29','2026-07-16','2026-08-15','2026-09-18','2026-09-19','2026-10-12','2026-10-31','2026-11-01','2026-12-08','2026-12-25'],
  2027:['2027-01-01','2027-03-26','2027-03-27','2027-05-01','2027-05-21','2027-06-21','2027-06-28','2027-07-16','2027-08-15','2027-09-17','2027-09-18','2027-09-19','2027-10-11','2027-10-31','2027-11-01','2027-12-08','2027-12-25'],
  2028:['2028-01-01','2028-04-14','2028-04-15','2028-05-01','2028-05-21','2028-06-20','2028-06-26','2028-07-16','2028-08-15','2028-09-18','2028-09-19','2028-10-09','2028-10-27','2028-11-01','2028-12-08','2028-12-25']
};
// Máximo legal semanal (Ley 21.561): 44 h desde 26-04-2024, 42 h desde 26-04-2026, 40 h desde 26-04-2028.
function jornadaLegalMin(n){
  if(n>=dayNum('2028-04-26'))return 40*60;
  if(n>=dayNum('2026-04-26'))return 42*60;
  if(n>=dayNum('2024-04-26'))return 44*60;
  return 45*60;
}

/* ------------------------------------------------------------------ jornadas exactas */
function jornada(n,s,corto){
  const d=(corto&&SHIFT_CORTO[s])||SHIFT_DEF[s];
  const ini=localToUtc(n,d.ini[0],d.ini[1]);
  const fin=localToUtc(s==='N'?n+1:n,d.fin[0],d.fin[1]);
  return {ini,fin,dur:Math.round((fin-ini)/6e4)};
}
// minutos efectivos por día calendario, con la colación (no imputable) en una ventana dada
function efectivoPorDia(n,s,offset,corto){
  const j=jornada(n,s,corto);
  const out=new Map(splitByDay(j.ini,j.fin));
  const c0=j.ini+offset*6e4,c1=c0+COLACION_MIN*6e4;
  splitByDay(c0,c1).forEach(([dn,mn])=>out.set(dn,(out.get(dn)||0)-mn));
  return out;
}

/* ------------------------------------------------------------------ contexto común */
// domingos adicionales del art. 38 bis que se dan en sábado (acuerdo escrito): 0 a 3
function sabadosDe(input){return input&&String(input.articulo38)==='2'?0:Math.max(0,Math.min(3,Math.round(Number(input&&input.sabados)||0)))}
// domingos adicionales por año de contrato que exige el art. 38 bis: solo para el art. 38 N° 7 (comercio y servicios
// que atienden al público); input.articulo38='2' (servicios continuos) los quita. Simulación: lo define el abogado.
function adicionalesDe(input){return input&&String(input.articulo38)==='2'?0:7-sabadosDe(input)}
function tipoDia(n,feriados){return weekday(n)===6||feriados[isoOf(n)]?'festivo':'habil'}
function requerido(n,s,minimos,feriados){
  const ref=s==='N'?n+1:n;                    // la noche se clasifica por el día en que termina (7 de sus 8 horas)
  // fila opcional para los irrenunciables (cada año solo puede trabajarlos la mitad: Ley 19.973 art. 2 inc. 2)
  const tipo=minimos.irrenunciable&&IRRENUNCIABLES.includes(mmdd(ref))?'irrenunciable':tipoDia(ref,feriados);
  return Math.max(0,Number(minimos[tipo][s])||0);
}
function aniosContrato(inicio,desde,hasta){
  const out=[];
  let [y,m,d]=inicio.split('-').map(Number);
  let a0=dayNum(inicio);
  while(a0<=hasta){
    y++;
    const dd=Math.min(d,new Date(Date.UTC(y,m,0)).getUTCDate());
    const a1=dayNum(`${y}-${String(m).padStart(2,'0')}-${String(dd).padStart(2,'0')}`);
    if(a1>desde)out.push([a0,a1]);
    a0=a1;
  }
  return out;
}

/* ------------------------------------------------------------------ PRNG */
function rng(seed){let a=seed>>>0||1;return ()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}

/* ================================================================== GENERADOR */
/* input = {
     anio, desde:'AAAA-MM-DD' (primer día a planificar; los anteriores son historia),
     trabajadores:[{id,nombre,inicio:'AAAA-MM-DD'|null,horas:42}],
     historia:{[id]:{[iso]:'M'|'T'|'N'}}      turnos que empezaron antes de `desde` (rol real),
     conocidos:{[id]:Set(iso)}                 días con registro en la planificación (para saber si un feriado fue libre),
     ausencias:{[id]:Set(iso)}                 días sin turno posible,
     minimos:{habil:{M,T,N},festivo:{M,T,N}},
     pacto:bool                                pacto de jornada promedio (art. 22 bis),
     trabajadores[].pacto:false                quien no firmó el pacto sigue con su semana normal (sin el campo: firmó),
     sabados:0..3                              domingos adicionales del art. 38 bis cambiados por sábados,
     turnosCortos:bool                         si falta gente, permite un sexto turno acortando en 1 h turnos de mañana
                                               (07–14) o tarde (16–23) de esa semana; el resultado trae `cortos`,
     cortos:{['id|iso']:1}                     turnos cortos ya planificados (historia),
     domingosAlMaximo:bool                     no reparte los domingos parejo en el año: cada mes usa los que permite
                                               (2 libres al mes) hasta agotar el cupo del año de contrato,
     feriadosExtra:{[iso]:nombre}              feriados registrados en la aplicación
   } */
function preparar(input){
  const anio=Number(input.anio);
  const desde=dayNum(input.desde||`${anio}-01-01`);
  // input.hasta (opcional): planificar solo hasta ese día (un mes), sin pasar del 31-12
  const fin=input.hasta&&/^\d{4}-\d{2}-\d{2}$/.test(input.hasta)?Math.max(desde,Math.min(dayNum(input.hasta),dayNum(`${anio}-12-31`))):dayNum(`${anio}-12-31`);
  const H0=desde-400;                          // historia: año de contrato y feriados del año anterior
  const H1=fin+1;                              // incluye el 1 de enero siguiente (salida de la noche del 31)
  const D=H1-H0+1;
  const feriados={};
  for(let y=anio-2;y<=anio+1;y++)Object.assign(feriados,feriadosLegales(y));
  Object.assign(feriados,input.feriadosExtra||{});
  const minimos=input.minimos||DEFAULTS.minimos;
  const sabados=sabadosDe(input),adicionales=adicionalesDe(input);
  const W=input.trabajadores.map((t,w)=>{
    const horas=Number(t.horas)||DEFAULTS.horas;
    const inicio=t.inicio&&/^\d{4}-\d{2}-\d{2}$/.test(t.inicio)?t.inicio:`${anio}-01-01`;
    return {w,id:t.id,nombre:t.nombre||t.id,horas,pactadaMin:Math.round(horas*60),inicio,sinInicio:!t.inicio,
      pacto:!!input.pacto&&input.modelo!=='5x2'&&t.pacto!==false,
      exento:horas<=20,ausencias:input.ausencias?.[t.id]||new Set(),historia:input.historia?.[t.id]||{},
      conocidos:input.conocidos?.[t.id]||new Set(),previo:input.previo?.[t.id]||null};
  });
  // precálculo por día del horizonte
  const days=[];
  for(let k=0;k<D;k++){
    const n=H0+k;
    days.push({n,iso:isoOf(n),wd:weekday(n),fer:!!feriados[isoOf(n)],irr:IRRENUNCIABLES.includes(mmdd(n)),
      ym:ym(n),lunes:n-weekday(n),legal:jornadaLegalMin(n)});
  }
  const J={},JC={};                            // (k,s) -> {ini,fin,dur,efe:[[k,min],…]}; JC: turno corto
  for(let k=0;k<D-1;k++){
    SHIFTS.forEach(s=>{
      const j=jornada(H0+k,s);
      const e=[...efectivoPorDia(H0+k,s,COLACION_VENTANAS[s][0])].map(([dn,mn])=>[dn-H0,mn]).filter(([kk])=>kk<D);
      J[k*3+SHIFTS.indexOf(s)]={...j,efe:e};
      if(SHIFT_CORTO[s]){
        const jc=jornada(H0+k,s,true);
        const ec=[...efectivoPorDia(H0+k,s,COLACION_VENTANAS[s][0],true)].map(([dn,mn])=>[dn-H0,mn]).filter(([kk])=>kk<D);
        JC[k*3+SHIFTS.indexOf(s)]={...jc,efe:ec};
      }
    });
  }
  // semanas y meses
  const semanas=new Map();
  days.forEach((d,k)=>{if(!semanas.has(d.lunes))semanas.set(d.lunes,[]);semanas.get(d.lunes).push(k)});
  const domingosMes=new Map();
  days.forEach(d=>{if(d.wd===6)domingosMes.set(d.ym,(domingosMes.get(d.ym)||0)+1)});
  // años de contrato y cupo de domingos trabajables (art. 38 bis)
  W.forEach(t=>{
    t.anios=aniosContrato(t.inicio,H0,H1).map(([a0,a1])=>{
      const doms=[];
      for(let n=a0;n<a1;n++)if(weekday(n)===6)doms.push(n);
      const porMes={};doms.forEach(n=>{porMes[ym(n)]=(porMes[ym(n)]||0)+1});
      const base=Object.values(porMes).reduce((s,v)=>s+Math.min(2,v),0);
      const sabs=[];for(let n=a0;n+1<a1;n++)if(weekday(n)===5)sabs.push(n);   // fines de semana del año de contrato
      return {a0,a1,doms,base,sabs,cupo:Math.max(0,doms.length-base-adicionales)};
    });
  });
  const meses=[...new Set(days.map(d=>d.ym))];
  const mesIdx=Int16Array.from(days,d=>meses.indexOf(d.ym));
  const domMesTot=Int16Array.from(meses,m=>domingosMes.get(m)||0);
  const ciclos=new Map();
  semanas.forEach((ks,lunes)=>{const c=cicloDe(lunes);if(!ciclos.has(c))ciclos.set(c,[]);ciclos.get(c).push(lunes)});
  // turnos cortos ya planificados antes de `desde` (historia)
  const cortosIn={};Object.keys(input.cortos||{}).forEach(x=>{if(input.cortos[x]&&dayNum(x.split('|')[1])<desde)cortosIn[x]=1});
  return {anio,desde,fin,H0,H1,D,days,J,JC,cortosIn,cortos:!!input.turnosCortos&&input.modelo!=='5x2',domMax:!!input.domingosAlMaximo,feriados,minimos,W,semanas,domingosMes,mesIdx,nMeses:meses.length,domMesTot,
    kDesde:desde-H0,kFin:fin-H0,pacto:!!input.pacto&&input.modelo!=='5x2'&&W.some(t=>t.pacto),sabados,adicionales,ciclos,m52:input.modelo==='5x2'};
}

/* Estado mutable de un intento: arreglos planos (trabajador*D + día) para poder copiarlo barato y volver
   atrás una semana cuando el avance se traba. */
const CODE={M:1,T:2,N:3},NAME=['','M','T','N'];
function nuevoEstado(ctx){
  const {D,W}=ctx,NW=W.length,NA=Math.max(1,...W.map(t=>t.anios.length));
  const z=(T,n,v)=>{const a=new T(n);if(v!==undefined)a.fill(v);return a};
  return {S:z(Int8Array,NW*D),P:z(Uint8Array,NW*D),E:z(Int16Array,NW*D),
    ultFin:z(Float64Array,NW,-1e15),ultDur:z(Int16Array,NW),
    bS:z(Int8Array,NW),bLargo:z(Int16Array,NW),bK:z(Int32Array,NW,-99),bUlt:z(Int8Array,NW),
    noches:z(Int32Array,NW),domingos:z(Int32Array,NW),festivos:z(Int32Array,NW),cM:z(Int32Array,NW),cT:z(Int32Array,NW),
    domMes:z(Int16Array,NW*ctx.nMeses),domAnio:z(Int16Array,NW*NA),irrSinHist:z(Int16Array,D),K:z(Uint8Array,NW*D)};
}
function clonar(st){const o={};for(const k in st)o[k]=st[k].slice();return o}

function motor(ctx){
  if(ctx._motor)return ctx._motor;
  const {D,days,J,JC,W,kDesde,kFin,minimos,feriados,H0}=ctx;
  const NW=W.length,NA=Math.max(1,...W.map(t=>t.anios.length));
  const kEnero=dayNum(`${ctx.anio}-01-01`)-H0;
  const enAnio=k=>k>=kEnero&&k<=kFin;
  const AUS=new Uint8Array(NW*D);
  W.forEach((t,w)=>t.ausencias.forEach(iso=>{const k=dayNum(iso)-H0;if(k>=0&&k<D)AUS[w*D+k]=1}));
  const anioIdx=new Int8Array(NW*D).fill(-1);
  W.forEach((t,w)=>t.anios.forEach((a,i)=>{for(let n=Math.max(a.a0,H0);n<a.a1&&n-H0<D;n++)anioIdx[w*D+n-H0]=i}));
  const req=[];                                 // req[k*3+s]
  for(let k=0;k<D;k++)SHIFTS.forEach((s,i)=>{req[k*3+i]=requerido(days[k].n,s,minimos,feriados)});
  let st;
  const set=x=>{st=x};

  function contarPresencia(w,kk){               // primer turno que toca el día kk
    const d=days[kk];
    if(d.wd===6){st.domMes[w*ctx.nMeses+ctx.mesIdx[kk]]++;const a=anioIdx[w*D+kk];if(a>=0)st.domAnio[w*NA+a]++;if(enAnio(kk))st.domingos[w]++}
    if(d.fer&&enAnio(kk))st.festivos[w]++;
    if(d.irr&&kk>=kDesde&&irrHist[w*D+kk]===0)st.irrSinHist[kk]++;
  }
  function aplicar(w,k,c,corto){
    const j=(corto&&c<3?JC:J)[k*3+c-1];
    st.S[w*D+k]=c;if(corto&&c<3)st.K[w*D+k]=1;
    j.efe.forEach(([kk,mn])=>{if(!st.P[w*D+kk])contarPresencia(w,kk);st.E[w*D+kk]+=mn;st.P[w*D+kk]=1});
    st.ultFin[w]=j.fin;st.ultDur[w]=j.dur;
    if(enAnio(k)){if(c===3)st.noches[w]++;if(c===1)st.cM[w]++;if(c===2)st.cT[w]++}
    if(st.bS[w]===c&&st.bK[w]===k-1)st.bLargo[w]++;
    else{if(st.bS[w])st.bUlt[w]=st.bS[w];st.bS[w]=c;st.bLargo[w]=1}
    st.bK[w]=k;
  }
  // historia fija
  const base=nuevoEstado(ctx);st=base;
  const irrHist=new Int8Array(NW*D);            // 0 sin datos, 1 trabajó el año anterior, 2 libre el año anterior
  W.forEach((t,w)=>Object.entries(t.historia).sort().forEach(([iso,s])=>{const k=dayNum(iso)-H0;if(k>=0&&k<kDesde&&CODE[s])aplicar(w,k,CODE[s],!!ctx.cortosIn[`${t.id}|${iso}`])}));
  W.forEach((t,w)=>{
    for(let k=kDesde;k<D;k++){                  // incluye el 1 de enero siguiente
      if(!days[k].irr)continue;
      const iso=days[k].iso,prev=`${Number(iso.slice(0,4))-1}${iso.slice(4)}`,kp=dayNum(prev)-H0;
      if(kp<0)continue;
      if(base.P[w*D+kp])irrHist[w*D+k]=1;
      else if(t.conocidos.has(prev)||t.conocidos.has(isoOf(dayNum(prev)+1))||(dayNum(prev)>=dayNum(t.inicio)&&Object.keys(t.historia).some(x=>x.slice(0,4)===prev.slice(0,4))))irrHist[w*D+k]=2;
    }
  });
  // irrHist se calcula después de aplicar la historia: recontar los irrenunciables sin datos no aplica (son >= desde)
  const nSinHist=new Int16Array(D);
  for(let k=kDesde;k<D;k++)if(days[k].irr)for(let w=0;w<NW;w++)if(irrHist[w*D+k]===0)nSinHist[k]++;
  // rol vigente desde `desde` (al replanificar): se intenta cambiarlo lo menos posible
  const PREV=new Int8Array(NW*D).fill(-1);      // -1 sin dato, 0 libre, 1..3 turno
  W.forEach((t,w)=>{
    if(!t.previo)return;
    for(let k=kDesde;k<=kFin;k++){
      const iso=days[k].iso;
      if(t.previo[iso])PREV[w*D+k]=CODE[t.previo[iso]]||0;
      else if(t.conocidos.has(iso))PREV[w*D+k]=0;
    }
  });
  const pesoCambio=k=>k-kDesde<14?500:250;
  const minSemana=(w,lunes)=>{const ks=ctx.semanas.get(lunes);if(!ks)return 0;let x=0;for(const kk of ks)x+=st.E[w*D+kk];return x};
  // máximo de minutos que w puede tener en la semana `lunes` (sin pacto: jornada pactada y legal; con pacto: art. 22 bis)
  function topeLunes(w,lunes){
    const ks=ctx.semanas.get(lunes),legal=days[ks[0]].legal,prom=Math.min(W[w].pactadaMin,legal);
    if(!W[w].pacto)return prom;
    if(W[w].pactadaMin<legal)return prom;          // el promedio del art. 22 bis es para la jornada ordinaria completa
    let cap=PACTO_MAX_SEMANA;
    const l1=lunes-7,l2=lunes-14;
    if(ctx.semanas.has(l1)&&ctx.semanas.has(l2)&&minSemana(w,l1)>days[ctx.semanas.get(l1)[0]].legal&&minSemana(w,l2)>days[ctx.semanas.get(l2)[0]].legal)cap=Math.min(cap,legal);
    const cl=ctx.ciclos.get(cicloDe(lunes));
    let otros=0;cl.forEach(l=>{if(l!==lunes)otros+=minSemana(w,l)});
    return Math.max(0,Math.min(cap,prom*cl.length-otros));
  }
  const tope=(w,k)=>topeLunes(w,days[k].lunes);
  const semana=k=>ctx.semanas.get(days[k].lunes);
  const usadoSemana=(w,k)=>semana(k).reduce((s,kk)=>s+st.E[w*D+kk],0);
  // Modelo 5x2: ¿cabe un turno que empieza el día k? (máx. 5 por semana y seguidos; sin día libre suelto antes)
  function impide5x2(w,k,dias){
    const o=w*D;
    let sem=1;for(const kk of semana(k))if(kk!==k&&st.S[o+kk])sem++;
    if(sem>MAX_5X2)return '5x2: 5 turnos por semana';
    let run=1;for(let kk=k-1;kk>=0&&st.S[o+kk];kk--)run++;
    if(run>MAX_5X2)return '5x2: 5 días seguidos';
    const k0=dias[0];
    if(!st.P[o+k0]&&k0-2>=kDesde&&!st.P[o+k0-1]&&!AUS[o+k0-1]&&st.P[o+k0-2])return '5x2: descanso de 2 días';
    return '';
  }

  function impedimento(w,k,c,relajar12){
    const t=W[w],j=J[k*3+c-1],o=w*D;
    if(st.S[o+k])return 'ya tiene turno';
    if(k>0&&st.S[o+k-1]===3&&c!==3)return 'sale de noche';
    for(const [kk] of j.efe)if(AUS[o+kk])return 'ausencia registrada';
    const gap=(j.ini-st.ultFin[w])/6e4;
    if(gap<st.ultDur[w])return 'descanso entre jornadas';
    if(!relajar12&&gap<POLITICA_DESCANSO_MIN)return 'política 12 h';
    for(const [kk,mn] of j.efe)if(st.E[o+kk]+mn>600)return 'máx. 10 h diarias';
    const dias=j.efe.map(([kk])=>kk);
    const lunesVistos=[];
    for(const kk0 of dias){
      const lunes=days[kk0].lunes;
      if(lunesVistos.includes(lunes))continue;lunesVistos.push(lunes);
      const ks=ctx.semanas.get(lunes);
      let add=0;j.efe.forEach(([kk,mn])=>{if(days[kk].lunes===lunes)add+=mn});
      let usado=0,presentes=0,posibles=0,fest=0;
      for(const kk of ks){
        const ocupado=st.P[o+kk]||dias.includes(kk);
        usado+=st.E[o+kk];if(ocupado)presentes++;
        if(!ocupado&&!(days[kk].irr&&days[kk].wd!==6))posibles++;
        if(ocupado&&days[kk].fer)fest++;
      }
      if(usado+add>topeLunes(w,lunes))return 'jornada semanal';
      if(presentes>6)return 'máx. 6 días por semana';
      if(posibles+(7-ks.length)<1+fest)return 'descanso semanal';
    }
    let r=0;const ult=dias[dias.length-1];
    for(let kk=ult;kk>=0&&(st.P[o+kk]||dias.includes(kk));kk--)r++;
    if(r>MAX_CONSECUTIVOS)return 'máx. 6 días seguidos';
    if(ctx.m52&&!t.exento){const m5=impide5x2(w,k,dias);if(m5)return m5}
    for(const kk of dias){
      if(st.P[o+kk])continue;
      const d=days[kk];
      if(d.wd===6&&!t.exento){
        const mi=ctx.mesIdx[kk];
        if(st.domMes[w*ctx.nMeses+mi]+1>ctx.domMesTot[mi]-2)return '2 domingos libres al mes';
        const a=anioIdx[o+kk];
        if(a>=0){
          const an=t.anios[a],idx=an.doms.indexOf(d.n)+1;
          // parejo en el año, o (input.domingosAlMaximo) lo que permita el mes hasta agotar el cupo del año
          const ritmo=ctx.domMax?an.cupo:Math.min(an.cupo,Math.ceil(an.cupo*idx/an.doms.length)+1);
          if(st.domAnio[w*NA+a]+1>ritmo)return 'domingos del art. 38 bis';
        }
      }
      if(!t.exento&&ctx.sabados&&(d.wd===5||(d.wd===6&&kk>0&&!st.P[o+kk-1]&&!dias.includes(kk-1)))&&!finesOk(w,d.wd===5?kk:kk-1))
        return 'sábados del art. 38 bis';
      if(d.irr&&kk>=kDesde){
        if(irrHist[o+kk]===1)return 'irrenunciable ya trabajado el año anterior';
      }
    }
    return '';
  }
  // art. 38 bis con sábados: si el fin de semana que empieza el sábado kSat deja de estar libre, ¿quedan
  // fines de semana para dar los `ctx.sabados` del año de contrato? (los ya pasados se miran; los que vienen,
  // dentro o fuera del período, todavía se pueden dar)
  function finesOk(w,kSat){
    const a=anioIdx[w*D+kSat];
    if(a<0)return true;
    const o=w*D;let ok=0;
    for(const n of W[w].anios[a].sabs){
      const k=n-H0;
      if(k===kSat||k<0)continue;
      if(k>kSat||k+1>=D)ok++;
      else if(!st.P[o+k]&&!st.P[o+k+1])ok++;
      if(ok>=ctx.sabados)return true;
    }
    return false;
  }
  // ¿quedan manos para el resto de la semana si w toma ahora un turno extra?
  function puedeDomingo(x,kDom){
    if(AUS[x*D+kDom])return false;
    if(W[x].exento)return true;
    const mi=ctx.mesIdx[kDom],a=anioIdx[x*D+kDom];
    if(st.domMes[x*ctx.nMeses+mi]+1>ctx.domMesTot[mi]-2)return false;
    if(a>=0){const an=W[x].anios[a],idx=an.doms.indexOf(days[kDom].n)+1;if(st.domAnio[x*NA+a]+1>Math.min(an.cupo,Math.ceil(an.cupo*idx/an.doms.length)+1))return false}
    if(days[kDom].irr&&irrHist[x*D+kDom]===1)return false;
    return true;
  }
  function reservaOk(w,k){
    const ks=semana(k).filter(kk=>kk>k&&kk<=kFin);
    if(!ks.length)return true;
    let dem=0;ks.forEach(kk=>{dem+=req[kk*3]+req[kk*3+1]+req[kk*3+2]});
    let cap=0,dom=0,wAntes=false,wDespues=false;
    const kDom=ks.find(kk=>days[kk].wd===6);
    for(let x=0;x<NW;x++){
      const resto=tope(x,k)-usadoSemana(x,k);
      const libres=ks.filter(kk=>!AUS[x*D+kk]).length;
      const n=Math.max(0,Math.min(Math.floor((resto-(x===w?450:0))/450),libres));
      cap+=n;
      if(kDom===undefined)continue;
      const okD=puedeDomingo(x,kDom);
      if(x===w){wAntes=okD&&resto>=900;wDespues=okD&&n>0}
      if(okD&&n>0)dom++;
    }
    if(cap<dem+2)return false;
    // el turno extra solo se niega si le quita a w el domingo y sin w no alcanza para el domingo
    if(kDom!==undefined&&wAntes&&!wDespues){
      const necesita=req[kDom*3]+req[kDom*3+1]+Math.max(req[(kDom-1)*3+2],req[kDom*3+2]);
      if(dom<necesita+1)return false;
    }
    return true;
  }
  function holguraDomingo(w,kk){
    if(days[kk].fer)return false;
    const t=W[w],a=anioIdx[w*D+kk];
    if(t.exento)return true;
    if(a<0)return false;
    const an=t.anios[a],idx=an.doms.indexOf(days[kk].n)+1;
    return st.domAnio[w*NA+a]+1<=(ctx.domMax?an.cupo:Math.floor(an.cupo*idx/an.doms.length)-1);
  }
  const completos=W.map((t,w)=>w).filter(w=>!W[w].exento);
  const promDom=()=>{if(!completos.length)return 0;let s2=0;completos.forEach(w=>{s2+=st.domingos[w]});return s2/completos.length};
  function costo(w,k,c,relleno,rand,ruido){
    const t=W[w],o=w*D;
    let x=rand()*ruido;
    const pv=PREV[o+k];
    if(pv>=0)x+=pv===c?-pesoCambio(k):pesoCambio(k)*0.6;
    if(t.exento&&c===3)x+=300;                  // part-time: la noche del sábado le quita el domingo
    const ayer=k>0?st.S[o+k-1]:0;
    // bloques: mañanas y tardes de 3 a 4 días; noches de 2 (a veces 3), como en un rol armado a mano
    if(ayer&&st.bS[w]===c&&st.bK[w]===k-1){const l=st.bLargo[w];x+=c===3?(l<2?-110:l<3?NOCHE3:250):l<4?-70:l<5?-30:l<6?60:150}
    else if(ayer){x+=((c-ayer+3)%3===1)?150:600;if(ctx.m52&&!t.exento)x+=2500}
    else{
      let libres=0;for(let kk=k-1;kk>=0&&!st.P[o+kk];kk--)libres++;
      if(libres===1)x+=relleno?90:30;
      if(k>=2&&st.S[o+k-2]===3&&!st.S[o+k-1])x+=TRAS_NOCHE;   // tras las noches: el día que sale y además un día libre
      const ant=st.bS[w]||st.bUlt[w];
      if(ant){const dif=(c-ant+3)%3;x+=dif===1?-15:dif===0?10:30}
    }
    const hechos=semana(k).filter(kk=>kk<k&&st.S[o+kk]).length;
    x-=(Math.floor(tope(w,k)/450)-hechos)*12;
    // domingos al máximo: no gastar en la semana las horas de quien todavía puede trabajar el domingo
    if(ctx.domMax&&!t.exento&&days[k].wd<6){
      const kS=k+6-days[k].wd;
      if(kS<=kFin&&!st.P[o+kS]&&st.domMes[w*ctx.nMeses+ctx.mesIdx[kS]]<ctx.domMesTot[ctx.mesIdx[kS]]-2){
        const a=anioIdx[o+kS];
        if(a<0||st.domAnio[w*NA+a]<t.anios[a].cupo){
          let m=0;J[k*3+c-1].efe.forEach(([kk,mn])=>{if(days[kk].lunes===days[k].lunes)m+=mn});
          if(usadoSemana(w,k)+m+450>tope(w,k))x+=RESERVA_DOMINGO;
        }
      }
    }
    const prom=a=>{let s=0;for(let i=0;i<NW;i++)s+=a[i];return s/NW};
    if(c===3)x+=(st.noches[w]-prom(st.noches))*6;
    if(c===1)x+=(st.cM[w]-prom(st.cM))*2;
    if(c===2)x+=(st.cT[w]-prom(st.cT))*2;
    J[k*3+c-1].efe.forEach(([kk])=>{
      if(st.P[o+kk])return;
      if(days[kk].wd===6)x+=t.exento?-150:(st.domingos[w]-promDom())*14+(relleno?40:0);   // part-time de fin de semana: que tomen los domingos
      if(days[kk].fer)x+=(st.festivos[w]-prom(st.festivos))*14+(relleno?400:0);
      // preferencia (no regla): que el irrenunciable no lo trabaje más de la mitad de quienes no tienen registro,
      // así el año siguiente queda gente que puede trabajarlo
      if(days[kk].irr&&kk>=kDesde&&irrHist[o+kk]===0&&st.irrSinHist[kk]+1>Math.floor(nSinHist[kk]/2))x+=800;
    });
    return x;
  }
  function planDia(k,rand,op,motivos,nivel,huecos){
    const hoy=new Uint8Array(NW),cuenta=[0,0,0,0],cerrado=[0,0,0,0];
    for(let ronda=0;ronda<12;ronda++){
      let alguno=false;
      for(const c of [3,1,2]){
        if(cerrado[c]||cuenta[c]>=req[k*3+c-1])continue;
        alguno=true;
        let mejor=-1,mc=Infinity;
        for(const relajar of [false,true]){
          for(let w=0;w<NW;w++){
            if(hoy[w])continue;
            const imp=impedimento(w,k,c,relajar);
            if(imp){if(relajar)motivos[imp]=(motivos[imp]||0)+1;continue}
            const cc=costo(w,k,c,false,rand,op.ruido)+(relajar?3000:0);
            if(cc<mc){mc=cc;mejor=w}
          }
          if(mejor>=0)break;
        }
        if(mejor<0){
          if(!huecos)return {fecha:days[k].iso,turno:NAME[c]};
          huecos.push({fecha:days[k].iso,turno:NAME[c],faltan:req[k*3+c-1]-cuenta[c]});   // nadie puede sin romper una regla
          cerrado[c]=1;continue;
        }
        aplicar(mejor,k,c);hoy[mejor]=1;cuenta[c]++;
      }
      if(!alguno)break;
    }
    if(nivel>=3)return null;                     // semana difícil: solo la dotación mínima
    // si no alcanza la gente y después viene el reacomodo, las horas que sobran se guardan para tapar huecos
    // (el reacomodo completa la jornada al final)
    if(huecos&&op.sinRelleno)return null;
    const orden=[...Array(NW).keys()].sort(()=>rand()-0.5);
    for(const w of orden){
      if(hoy[w]||st.S[w*D+k])continue;
      const o=w*D,sem=semana(k);
      // con pacto, el relleno no usa la semana larga: esas horas salen del promedio del ciclo y se necesitan
      // para cubrir la dotación mínima en las otras semanas
      const topeR=W[w].pacto?Math.min(tope(w,k),W[w].pactadaMin,days[sem[0]].legal):tope(w,k);
      const falta=Math.floor(topeR/450)-sem.filter(kk=>kk<k&&st.S[o+kk]).length;
      if(falta<=0)continue;
      const restantes=sem.filter(kk=>kk>=k&&kk<=kFin&&!AUS[o+kk]).length;
      const enBloque=k>0&&st.S[o+k-1]&&st.bK[w]===k-1;
      let libres=0;for(let kk=k-1;kk>=0&&!st.P[o+kk];kk--)libres++;
      const urgente=falta>=restantes-1;
      const pv=PREV[o+k];
      if(pv===0&&!urgente)continue;               // estaba libre en el rol vigente
      if(pv<=0&&!(enBloque&&st.bLargo[w]<5)&&!(libres>=2)&&!urgente)continue;
      if(!reservaOk(w,k))continue;
      let mejor=0,mc=Infinity;
      for(const c of [1,2,3]){
        if(cuenta[c]>=Math.max(4,req[k*3+c-1]+2))continue;
        // festivos: solo la dotación mínima; domingos: solo quien va adelantado en su cupo anual
        if(J[k*3+c-1].efe.some(([kk])=>!st.P[o+kk]&&(days[kk].wd===6?!holguraDomingo(w,kk):days[kk].fer)))continue;
        if(impedimento(w,k,c,false))continue;
        const cc=costo(w,k,c,true,rand,op.ruido)+cuenta[c]*35-(cuenta[c]<2?120:0)-(PREV[o+k]===c?400:0);
        if(cc<mc){mc=cc;mejor=c}
      }
      if(mejor&&mc<op.umbralRelleno-nivel*60){aplicar(w,k,mejor);hoy[w]=1;cuenta[mejor]++}
    }
    return null;
  }
  /* ---- REACOMODO: después de generar, intenta tapar los turnos sin cubrir moviendo turnos ya puestos
     (cadenas de cambios). Revisa solo las reglas obligatorias, las mismas de impedimento, mirando la
     semana y el año completos (no el orden en que se armó el rol): ausencias, descanso entre jornadas,
     10 h diarias, jornada semanal (o el pacto 22 bis), 6 días por semana y seguidos, descanso semanal y
     compensatorio por festivo, 2 domingos libres al mes, cupo de domingos del año de contrato, fines de
     semana del art. 38 bis con sábados e irrenunciables. Nunca toca lo anterior a `desde`. */
  function crearReparador(st0,rand){
    const NM=ctx.nMeses;
    const S=st0.S.slice(),K=st0.K.slice(),E=new Int16Array(NW*D),P=new Uint8Array(NW*D),cov=new Int16Array(D*3);
    const cortoEn=new Int8Array(D*3);
    const jd=(w,k,c)=>(K[w*D+k]&&c<3?JC:J)[k*3+c-1];
    const domMes=new Int16Array(NW*NM),domAnio=new Int16Array(NW*NA),irrN=new Int16Array(D);
    let relajar=false,usarCortos=false;
    function marcar(w,k,c,sg){
      const o=w*D;
      for(const [kk,mn] of jd(w,k,c).efe){
        const antes=P[o+kk]>0;
        P[o+kk]+=sg;E[o+kk]+=sg*mn;
        if(antes===P[o+kk]>0)continue;
        const d=days[kk],s2=antes?-1:1;
        if(d.wd===6){domMes[w*NM+ctx.mesIdx[kk]]+=s2;const a=anioIdx[o+kk];if(a>=0)domAnio[w*NA+a]+=s2}
        if(d.irr&&irrHist[o+kk]===0)irrN[kk]+=s2;
      }
      cov[k*3+c-1]+=sg;
      if(K[o+k])cortoEn[k*3+c-1]+=sg;
    }
    for(let w=0;w<NW;w++)for(let k=0;k<D;k++)if(S[w*D+k])marcar(w,k,S[w*D+k],1);
    const minSem=(w,lunes)=>{const ks=ctx.semanas.get(lunes);if(!ks)return 0;let m=0;for(const kk of ks)m+=E[w*D+kk];return m};
    function semanaOk(w,lunes){
      const ks=ctx.semanas.get(lunes);if(!ks)return true;
      const o=w*D;let m=0,pres=0,posibles=0,fest=0;
      for(const kk of ks){
        m+=E[o+kk];const oc=P[o+kk]>0;
        if(oc)pres++;else if(!(days[kk].irr&&days[kk].wd!==6))posibles++;
        if(oc&&days[kk].fer)fest++;
      }
      if(pres>6||posibles+(7-ks.length)<1+fest)return false;
      const legal=days[ks[0]].legal,prom=Math.min(W[w].pactadaMin,legal);
      if(!W[w].pacto||W[w].pactadaMin<legal)return m<=prom;
      if(m>PACTO_MAX_SEMANA)return false;
      if(m>legal){                                  // no más de 2 semanas seguidas sobre la jornada legal
        const sobre=l=>ctx.semanas.has(l)&&minSem(w,l)>days[ctx.semanas.get(l)[0]].legal;
        let run=1;for(let l=lunes-7;sobre(l);l-=7)run++;for(let l=lunes+7;sobre(l);l+=7)run++;
        if(run>2)return false;
      }
      const cl=ctx.ciclos.get(cicloDe(lunes));let tot=0;cl.forEach(l=>{tot+=minSem(w,l)});
      return tot<=prom*cl.length;
    }
    function finesOk(w,a){
      const o=w*D;let ok=0;
      for(const n of W[w].anios[a].sabs){
        const k=n-H0;
        if(k<0)continue;
        if(k+1>=D||(!P[o+k]&&!P[o+k+1]))ok++;
        if(ok>=ctx.sabados)return true;
      }
      return false;
    }
    // ¿es legal el turno que w tiene el día k (ya marcado)?
    function legal(w,k){
      const o=w*D,t=W[w],c=S[o+k],j=jd(w,k,c);
      for(const [kk,mn] of j.efe){if(AUS[o+kk]||E[o+kk]>600)return false;void mn}
      const prev=k>0?S[o+k-1]:0,next=k+1<D?S[o+k+1]:0;
      if(prev===3&&c!==3)return false;
      if(c===3&&next&&next!==3)return false;
      if(prev){const jp=jd(w,k-1,prev),gap=(j.ini-jp.fin)/6e4;if(gap<jp.dur||(!relajar&&gap<POLITICA_DESCANSO_MIN))return false}
      if(next){const jn=jd(w,k+1,next),gap=(jn.ini-j.fin)/6e4;if(gap<j.dur||(!relajar&&gap<POLITICA_DESCANSO_MIN))return false}
      const vistos=[];
      for(const [kk] of j.efe){const l=days[kk].lunes;if(vistos.includes(l))continue;vistos.push(l);if(!semanaOk(w,l))return false}
      const k0=j.efe[0][0],k1=j.efe[j.efe.length-1][0];
      let run=k1-k0+1;for(let x=k0-1;x>=0&&P[o+x];x--)run++;for(let x=k1+1;x<D&&P[o+x];x++)run++;
      if(run>MAX_CONSECUTIVOS)return false;
      for(const [kk] of j.efe){
        const d=days[kk];
        if(!t.exento&&(d.wd===5||d.wd===6)){
          if(d.wd===6){
            const mi=ctx.mesIdx[kk];
            if(domMes[w*NM+mi]>ctx.domMesTot[mi]-2)return false;
            const a=anioIdx[o+kk];
            if(a>=0&&domAnio[w*NA+a]>t.anios[a].cupo)return false;
          }
          if(ctx.sabados){const a=anioIdx[o+kk];if(a>=0&&!finesOk(w,a))return false}
        }
        if(d.irr&&kk>=kDesde){
          if(irrHist[o+kk]===1)return false;
        }
      }
      return true;
    }
    // Modelo 5x2: el día x, si está libre, no queda como un día libre suelto entre dos días con trabajo
    function sueltoOk(w,x){
      const o=w*D,lib=y=>y>=0&&y<D&&!P[o+y]&&!AUS[o+y];
      if(!ctx.m52||W[w].exento||!lib(x))return true;
      let a=x,b=x;while(lib(a-1))a--;while(lib(b+1))b++;
      if(b>a||a-1<kDesde)return true;
      return !(a-1>=0&&P[o+a-1]&&b+1<D&&P[o+b+1]);
    }
    function legal5x2(w,k){
      if(!ctx.m52||W[w].exento)return true;
      const o=w*D,j=J[k*3+S[o+k]-1];
      let sem=0;for(const kk of ctx.semanas.get(days[k].lunes))if(S[o+kk])sem++;
      if(sem>MAX_5X2)return false;
      let run=1;for(let x=k-1;x>=0&&S[o+x];x--)run++;for(let x=k+1;x<D&&S[o+x];x++)run++;
      if(run>MAX_5X2)return false;
      const k0=j.efe[0][0],k1=j.efe[j.efe.length-1][0];
      return sueltoOk(w,k0-1)&&sueltoOk(w,k1+1);
    }
    const poner=(w,k,c)=>{S[w*D+k]=c;marcar(w,k,c,1)};
    const quitar=w=>k=>{const o=w*D,c=S[o+k];marcar(w,k,c,-1);K[o+k]=0;S[o+k]=0;return c};
    // vuelve a poner un turno recién quitado tal como estaba (normal o corto)
    const reponer=(w,k,c,corto)=>{const o=w*D;K[o+k]=corto&&c<3?1:0;S[o+k]=c;marcar(w,k,c,1)};
    function acortar(w,k,v){const o=w*D,c=S[o+k];marcar(w,k,c,-1);K[o+k]=v;marcar(w,k,c,1)}
    // Turnos cortos: si el turno nuevo pasa la jornada de la semana, acorta en una hora turnos de mañana o tarde de
    // esa semana (no el pasado) donde haya otra persona en el mismo turno y nadie más con turno corto ahí.
    function acortarPara(w,k){
      const t=W[w];
      if(!usarCortos||t.exento||t.pacto)return null;
      const o=w*D,hechos=[];
      const deshacer=()=>{hechos.forEach(kk=>acortar(w,kk,0));return null};
      const ls=[...new Set(jd(w,k,S[o+k]).efe.map(([kk])=>days[kk].lunes))];
      for(const l of ls){
        const ks=ctx.semanas.get(l);if(!ks)continue;
        let exceso=minSem(w,l)-Math.min(t.pactadaMin,days[ks[0]].legal);
        if(exceso<=0)continue;
        const holg=kk=>cov[kk*3+S[o+kk]-1]-req[kk*3+S[o+kk]-1];
        const cand=ks.filter(kk=>kk>=kDesde&&kk<=kFin&&(S[o+kk]===1||S[o+kk]===2)&&!K[o+kk]&&!cortoEn[kk*3+S[o+kk]-1]&&cov[kk*3+S[o+kk]-1]>=2)
          .sort((a,b)=>holg(b)-holg(a));
        if(cand.length*60<exceso)return deshacer();
        for(const kk of cand){if(exceso<=0)break;acortar(w,kk,1);hechos.push(kk);exceso-=60}
      }
      if(hechos.length&&legal(w,k))return hechos;
      return deshacer();
    }
    // al final: los turnos cortos que ya no hacen falta (la semana cabe con el turno normal) vuelven a ser normales
    function alargar(){
      for(let w=0;w<NW;w++)for(let k=kDesde;k<=kFin;k++){
        const o=w*D;if(!K[o+k])continue;
        acortar(w,k,0);
        if(!semanaOk(w,days[k].lunes)||!legal(w,k))acortar(w,k,1);
      }
    }
    // r: día que w acaba de soltar para tomar este (en el modelo 5x2 tampoco puede quedar suelto)
    function probar(w,k,c,r=-1){
      poner(w,k,c);
      if(legal(w,k)&&legal5x2(w,k)&&(r<0||sueltoOk(w,r)))return true;
      const h=acortarPara(w,k);
      if(h){if(legal5x2(w,k)&&(r<0||sueltoOk(w,r)))return true;h.forEach(kk=>acortar(w,kk,0))}
      quitar(w)(k);return false;
    }
    const falta=(k,c)=>req[k*3+c-1]-cov[k*3+c-1];
    const libre=(w,k)=>!S[w*D+k];
    const orden=()=>{const a=[...Array(NW).keys()];for(let i=a.length-1;i>0;i--){const r=Math.floor(rand()*(i+1));[a[i],a[r]]=[a[r],a[i]]}return a};
    // turnos de w que se podrían soltar para tomar el hueco (misma semana y vecinas; domingos del mismo año)
    function candidatos(w,k){
      const o=w*D,out=[];
      for(let x=Math.max(kDesde,k-10);x<=Math.min(kFin,k+10);x++)if(x!==k&&S[o+x])out.push(x);
      if(days[k].wd>=5||days[k+1]?.wd===6){
        const a=anioIdx[o+k];
        for(let x=kDesde;x<=kFin;x++)if(S[o+x]&&Math.abs(x-k)>10&&(days[x].wd===6||(days[x].wd===5&&S[o+x]===3))&&anioIdx[o+x]===a)out.push(x);
      }
      for(let i=out.length-1;i>0;i--){const r=Math.floor(rand()*(i+1));[out[i],out[r]]=[out[r],out[i]]}
      return out.slice(0,14);
    }
    // tapa el hueco (k,c) sin abrir otro; prof = cuántos huecos intermedios puede abrir y volver a tapar
    function tapar(k,c,prof,veto){
      for(const w of orden())if(libre(w,k)&&probar(w,k,c))return true;
      for(const w of orden()){                       // cambia de turno a quien sobra ese mismo día
        const c2=S[w*D+k],k2=K[w*D+k];
        if(!c2||c2===c||falta(k,c2)>=0)continue;
        quitar(w)(k);if(probar(w,k,c))return true;reponer(w,k,c2,k2);
      }
      if(prof<=0)return false;
      for(const w of orden()){                       // cambia de turno a quien está ese día y tapa el turno que deja
        const c2=S[w*D+k],k2=K[w*D+k];
        if(!c2||c2===c||veto.includes(w))continue;
        quitar(w)(k);
        if(probar(w,k,c)){if(tapar(k,c2,prof-1,[...veto,w]))return true;quitar(w)(k)}
        reponer(w,k,c2,k2);
      }
      for(const w of orden()){
        if(!libre(w,k)||veto.includes(w))continue;
        for(const r of candidatos(w,k)){
          const kr=K[w*D+r],cr=quitar(w)(r);
          if(probar(w,k,c,r)){
            if(falta(r,cr)<=0)return true;           // ese turno le sobraba al día
            if(tapar(r,cr,prof-1,[...veto,w]))return true;
            quitar(w)(k);
          }
          reponer(w,r,cr,kr);
        }
      }
      return false;
    }
    const huecos=()=>{const h=[];for(let k=kDesde;k<=kFin;k++)for(let c=1;c<=3;c++)for(let i=falta(k,c);i>0;i--)h.push([k,c]);return h};
    // corre un hueco a otro día (sin agregar huecos) para salir de donde ya no se puede tapar nada
    function desplazar(){
      const hs=huecos();if(!hs.length)return;
      const [k,c]=hs[Math.floor(rand()*hs.length)];
      for(const w of orden()){
        if(!libre(w,k))continue;
        for(const r of candidatos(w,k)){
          const kr=K[w*D+r],cr=quitar(w)(r);
          if(probar(w,k,c,r)){if(falta(r,cr)>0)tapar(r,cr,1,[w]);return}
          reponer(w,r,cr,kr);
        }
      }
    }
    // al final: completar la jornada pactada con turnos de lunes a sábado que no toquen domingo ni festivo,
    // donde hay menos gente sobre el mínimo (no cambia los huecos; usa las horas que ya se pagan)
    function rellenar(){
      relajar=false;
      for(let k=kDesde;k<=kFin;k++){
        const d=days[k];
        if(d.wd===6||d.fer)continue;
        for(const w of orden()){
          if(!libre(w,k)||(k>0&&S[w*D+k-1]===3))continue;
          const ks=ctx.semanas.get(d.lunes);let m=0;for(const kk of ks)m+=E[w*D+kk];
          if(m+450>W[w].pactadaMin)continue;
          const cs=[1,2,3].filter(c=>!(c===3&&(days[k+1]?.wd===6||days[k+1]?.fer))&&cov[k*3+c-1]<Math.max(4,req[k*3+c-1]+2))
            .sort((a,b)=>(cov[k*3+a-1]-req[k*3+a-1])-(cov[k*3+b-1]-req[k*3+b-1]));
          for(const c of cs)if(probar(w,k,c))break;
        }
      }
    }
    let rellenado=false;
    const fases=[{prof:0,rel:false},{prof:1,rel:false},{prof:1,rel:true},{prof:2,rel:true}];
    let fase=0,cola=null,mejoro=false,vueltas=0,saltos=0;
    const inicial=huecos().length;
    return {
      inicial,
      // ms: tiempo de esta tajada; sobra: si hay tiempo para seguir buscando después de las fases
      paso(ms,sobra=true){
        const t0=Date.now();
        while(Date.now()-t0<ms){
          if(fase>=fases.length){
            if(!sobra||!huecos().length)break;
            usarCortos=ctx.cortos;desplazar();saltos++;
            if(saltos%15===0){relajar=true;for(const [k,c] of huecos())if(falta(k,c)>0)tapar(k,c,1,[])}
            continue;
          }
          // domingos al máximo: se tapan primero los huecos de los primeros meses (cola.pop toma el último)
          if(!cola){cola=ctx.domMax?huecos().reverse():huecos();mejoro=false;relajar=fases[fase].rel;usarCortos=ctx.cortos}
          if(!cola.length){
            if(mejoro&&vueltas<3){vueltas++;cola=null;continue}
            fase++;vueltas=0;cola=null;continue;
          }
          const [k,c]=cola.pop();
          if(falta(k,c)>0&&tapar(k,c,fases[fase].prof,[]))mejoro=true;
        }
        const n=huecos().length;
        return {listo:fase>=fases.length&&(!sobra||!n),avance:Math.min(1,fase/fases.length),faltan:n};
      },
      resultado(){
        if(!rellenado){
          rellenado=true;
          if(ctx.cortos){relajar=false;usarCortos=false;alargar()}
          rellenar();
        }
        const rol={},hs=[],cortos={};
        W.forEach((t,w)=>{for(let k=0;k<=kFin;k++){const c=S[w*D+k];if(c){rol[`${t.id}|${days[k].iso}`]=NAME[c];if(K[w*D+k])cortos[`${t.id}|${days[k].iso}`]=1}}});
        for(let k=kDesde;k<=kFin;k++)for(let c=1;c<=3;c++){const f=falta(k,c);if(f>0)hs.push({fecha:days[k].iso,turno:NAME[c],faltan:f})}
        const kEne=dayNum(`${ctx.anio}-01-01`)-H0;
        const cont={noches:[],domingos:[],festivos:[],M:[],T:[]};
        let cambios=0,cambiosPronto=0;
        W.forEach((t,w)=>{
          const o=w*D;let n=0,dm=0,fe=0,m=0,ta=0;
          for(let k=kEne;k<=kFin;k++){const s=S[o+k];if(s===3)n++;if(s===1)m++;if(s===2)ta++;if(P[o+k]&&days[k].wd===6)dm++;if(P[o+k]&&days[k].fer)fe++}
          cont.noches.push(n);cont.domingos.push(dm);cont.festivos.push(fe);cont.M.push(m);cont.T.push(ta);
          for(let k=kDesde;k<=kFin;k++){const pv=PREV[o+k];if(pv>=0&&pv!==S[o+k]){cambios++;if(k-kDesde<14)cambiosPronto++}}
        });
        return {rol,cortos,huecos:hs,faltan:hs.reduce((s2,h)=>s2+h.faltan,0),cont,cambios,cambiosPronto};
      }
    };
  }
  ctx._motor={base,set,get:()=>st,planDia,impedimento,crearReparador,NW,NA,PREV,pesoCambio};
  return ctx._motor;
}

// Un intento completo: avanza semana a semana; si una semana no cabe, la repite con otro azar y, si sigue
// sin caber, retrocede una semana. Devuelve {ok, rol, puntaje} o {ok:false, motivo, motivos}.
function intento(ctx,rand,op){
  const m=motor(ctx),{days,kDesde,kFin,D,W}=ctx;
  const bloques=[];
  for(let k=kDesde;k<=kFin;){const l=days[k].lunes;const b=[];while(k<=kFin&&days[k].lunes===l)b.push(k++);bloques.push(b)}
  const snaps=[],fallos=new Int16Array(bloques.length+1);
  const motivos={};
  let i=0,atras=0,ultimo=null;
  let st=clonar(m.base);m.set(st);
  const huecos=[];
  if(op.huecos){
    for(const b of bloques){
      const ini=clonar(st);let mejorSt=null,mejorH=null;
      for(let r=0;r<=op.reintentos;r++){
        st=r?clonar(ini):st;m.set(st);
        const h=[];
        for(const k of b)m.planDia(k,rand,op,motivos,0,h);
        if(!mejorH||h.length<mejorH.length){mejorSt=st;mejorH=h}
        if(!h.length)break;
      }
      st=mejorSt;m.set(st);huecos.push(...mejorH);
    }
    i=bloques.length;
  }
  while(i<bloques.length){
    snaps[i]=clonar(st);
    let fallo=null;
    for(const k of bloques[i]){fallo=m.planDia(k,rand,op,motivos,fallos[i]);if(fallo)break}
    if(!fallo){i++;continue}
    ultimo=fallo;fallos[i]++;
    if(fallos[i]>op.reintentos){
      if(i===0||atras>=op.retrocesos)return {ok:false,motivo:`Sin trabajadores disponibles para el turno ${fallo.turno} del ${fallo.fecha}`,motivos,...fallo};
      fallos[i]=0;i--;atras++;
    }
    st=clonar(snaps[i]);m.set(st);
  }
  const rol={};
  W.forEach((t,w)=>{for(let k=0;k<=kFin;k++){const c=st.S[w*D+k];if(c)rol[`${t.id}|${days[k].iso}`]=NAME[c]}});
  let cambios=0,cambiosPronto=0;
  for(let w=0;w<W.length;w++)for(let k=kDesde;k<=kFin;k++){
    const pv=m.PREV[w*D+k];
    if(pv>=0&&pv!==st.S[w*D+k]){cambios++;if(k-kDesde<14)cambiosPronto++}
  }
  const faltan=huecos.reduce((s2,h)=>s2+h.faltan,0);
  return {ok:true,rol,st,cambios,cambiosPronto,huecos,faltan,puntaje:puntuar(ctx,st)+cambiosPronto*500+(cambios-cambiosPronto)*50+faltan*1e5,cont:{noches:[...st.noches],domingos:[...st.domingos],festivos:[...st.festivos],M:[...st.cM],T:[...st.cT]}};
}

// Preferencias (menor es mejor). Pesos alineados con el modelo de optimización de referencia.
function puntuar(ctx,st){
  const {W,days,kDesde,kFin,D}=ctx;
  const rango=a=>Math.max(...a)-Math.min(...a);
  const sinEx=a=>{const v=W.map((t,w)=>t.exento?null:a[w]).filter(x=>x!==null);return v.length?v:[0]};
  let x=300*rango(sinEx(st.noches))+600*rango(sinEx(st.domingos))+600*rango(sinEx(st.festivos))+60*rango(st.cM)+60*rango(st.cT);
  for(let k=kDesde;k<=kFin;k++){
    const n=[0,0,0,0];W.forEach((t,w)=>{n[st.S[w*D+k]]++});
    for(let c=1;c<=3;c++){if(n[c]<2)x+=1500;if(n[c]>3)x+=250*(n[c]-3)}
  }
  W.forEach((t,w)=>{
    const o=w*D;
    for(let k=kDesde;k<kFin;k++){
      const a=st.S[o+k],b=st.S[o+k+1];
      if(a&&b&&a!==b)x+=((b-a+3)%3===1)?150:600;
      if(a===2&&b===1)x+=2000;
    }
    ctx.semanas.forEach(ks=>{
      if(ks.length<7||ks[0]<kDesde||ks[6]>kFin)return;
      if(ks.some(kk=>t.ausencias.has(days[kk].iso)))return;
      const h=ks.reduce((s2,kk)=>s2+st.E[o+kk],0);
      x+=Math.max(0,t.pactadaMin-h);
      let par=false;for(const kk of ks)if(!st.P[o+kk]&&!st.P[o+kk+1])par=true;
      if(!par)x+=400;
    });
  });
  return x;
}

/* ================================================================== COTAS (por qué no cabe) */
function cotas(ctx){
  const {anio,days,minimos,feriados,W}=ctx;
  const doms=days.filter(d=>d.n>=dayNum(`${anio}-01-01`)&&d.n<=dayNum(`${anio}-12-31`)&&d.wd===6);
  const toque=doms.map(d=>requerido(d.n,'M',minimos,feriados)+requerido(d.n,'T',minimos,feriados)
    +Math.max(requerido(d.n-1,'N',minimos,feriados),requerido(d.n,'N',minimos,feriados)));
  const porMes={};doms.forEach(d=>{porMes[d.ym]=(porMes[d.ym]||0)+1});
  const libresMin=Object.values(porMes).reduce((s,v)=>s+Math.min(2,v),0)+(ctx.adicionales??7);
  const trabajables=Math.max(1,doms.length-libresMin);
  const cotaDomingos=Math.ceil(toque.reduce((s,v)=>s+v,0)/trabajables);
  const sem=['habil','habil','habil','habil','habil','habil','festivo'];
  const turnosSemana=sem.reduce((s,tipo)=>s+SHIFTS.reduce((s2,sh)=>s2+(Number(minimos[tipo][sh])||0),0),0);
  const conPacto=W.length?W.filter(t=>t.pacto&&!t.exento).length/W.length:0;   // con 5x2 nadie usa el pacto
  const cotaHoras=Math.ceil(turnosSemana/(ctx.cortos?6:5+0.6*conPacto));
  const toqueTotal=toque.reduce((s,v)=>s+v,0);
  const completos=W.filter(t=>!t.exento).length,exentos=W.length-completos;
  const capacidadDomingos=completos*trabajables+exentos*doms.length;
  // con turnos cortos, una semana de 42 h da para 6 turnos (3 normales + 3 cortos)
  const capacidadSemana=W.reduce((s,t)=>s+(t.pacto?Math.min(t.pactadaMin,42*60)/450:ctx.cortos&&!t.exento?Math.min(6,Math.floor(Math.min(t.pactadaMin,42*60)/420)):Math.floor(Math.min(t.pactadaMin,42*60)/450)),0);
  return {domingosAnio:doms.length,libresMinimos:libresMin,sabados:ctx.sabados||0,adicionales:ctx.adicionales??7,trabajables,cotaDomingos,turnosSemana,cotaHoras,
    minimo:Math.max(cotaDomingos,cotaHoras),toqueTotal,toqueDomingo:Math.max(...toque),capacidadDomingos,capacidadSemana,
    faltaDomingos:Math.max(0,toqueTotal-capacidadDomingos),faltaSemana:Math.max(0,turnosSemana-capacidadSemana)};
}

/* ================================================================== REVISIÓN LEGAL INDEPENDIENTE */
/* No usa el estado del generador: reconstruye cada jornada desde el rol como intervalo real (UTC), con la
   colación escalonada, corta por medianoche local y vuelve a medir todo. Contrasta los feriados con una
   tabla escrita a mano. */
const dmyIso=n=>isoOf(n).split('-').reverse().join('-');
function revisar(input,rol){
  const anio=Number(input.anio);
  const desde=dayNum(input.desde||`${anio}-01-01`);
  const fin=input.hasta&&/^\d{4}-\d{2}-\d{2}$/.test(input.hasta)?Math.max(desde,Math.min(dayNum(input.hasta),dayNum(`${anio}-12-31`))):dayNum(`${anio}-12-31`);
  const H0=desde-400,H1=fin+1;
  const hallazgos=[];
  const h=(norma,regla,trabajador,fecha,estado,detalle)=>hallazgos.push({norma,regla,trabajador,fecha,estado,detalle,
    momento:String(fecha).slice(0,10)<isoOf(desde)?'ocurrido':'plan'});
  const pactoRol=!!input.pacto&&input.modelo!=='5x2';
  const conPacto=pactoRol?input.trabajadores.filter(t=>t.pacto!==false):[];
  if(conPacto.length)h('Art. 22 bis (Ley 21.561)','Pacto de jornada promedio firmado','-','-','ALERTA',`El rol usa semanas de hasta 45 h promediadas en ciclos de 4 semanas para ${conPacto.length===input.trabajadores.length?'todos':conPacto.length+' de '+input.trabajadores.length+' trabajadores'}: solo es legal con el anexo del pacto firmado por cada uno y el calendario del ciclo`);
  const sabados=sabadosDe(input);
  if(sabados)h('Art. 38 bis (Ley 20.823)','Acuerdo escrito: domingos adicionales cambiados por sábados','-','-','ALERTA',`El rol da ${sabados} de los 7 domingos adicionales en sábado: solo es legal con acuerdo escrito con los trabajadores o con el sindicato, y cada sábado debe darse junto a un domingo libre`);
  // feriados: cálculo legal vs tabla manual
  const fer={};
  for(let y=anio-2;y<=anio+1;y++)Object.assign(fer,feriadosLegales(y));
  Object.assign(fer,input.feriadosExtra||{});
  const manual=FERIADOS_MANUAL[anio];
  if(manual){
    const calc=Object.keys(feriadosLegales(anio)).sort();
    const faltan=manual.filter(x=>!calc.includes(x)),sobran=calc.filter(x=>!manual.includes(x));
    if(faltan.length||sobran.length)h('Calendario','Feriados calculados = tabla de referencia','-','-','INCUMPLE',`faltan ${faltan.join(', ')||'—'}; sobran ${sobran.join(', ')||'—'}`);
  }else{
    h('Calendario','Feriados calculados = tabla de referencia','-',String(anio),'ALERTA','Año sin tabla de referencia: contrastar los feriados con el calendario oficial');
  }
  // rol completo = historia + plan
  const jor={};
  const todos={};
  input.trabajadores.forEach(t=>{
    Object.entries(input.historia?.[t.id]||{}).forEach(([iso,s])=>{if(dayNum(iso)<desde)todos[`${t.id}|${iso}`]=s});
  });
  Object.entries(rol).forEach(([k,s])=>{if(dayNum(k.split('|')[1])>=desde)todos[k]=s});
  // colaciones escalonadas por turno y día
  const grupos={};
  Object.entries(todos).forEach(([k,s])=>{const [id,iso]=k.split('|');(grupos[`${iso}|${s}`]=grupos[`${iso}|${s}`]||[]).push(id)});
  // turno corto: la hora que falta (14 a 15 o 15 a 16) la cubre otra persona del mismo turno
  Object.keys(input.cortos||{}).forEach(k=>{
    const s=todos[k],[id,iso]=k.split('|');
    if(!SHIFT_CORTO[s]||dayNum(iso)<desde)return;
    const n=(grupos[`${iso}|${s}`]||[]).length;
    if(n<2)h('Política interna (no legal)','Turno corto con otra persona en el mismo turno',id,iso,'ALERTA',`Turno ${s==='M'?'mañana 07:00–14:00':'tarde 16:00–23:00'} solo: de ${s==='M'?'14 a 15':'15 a 16'} h no queda nadie de ese turno`);
  });
  const colacion={};
  Object.entries(grupos).forEach(([g,ids])=>{const s=g.split('|')[1];ids.sort().forEach((id,i)=>{colacion[`${id}|${g.split('|')[0]}`]=COLACION_VENTANAS[s][i%COLACION_VENTANAS[s].length]})});
  Object.entries(todos).forEach(([k,s])=>{
    const [id,iso]=k.split('|');const n=dayNum(iso);
    const d=(input.cortos?.[k]&&SHIFT_CORTO[s])||SHIFT_DEF[s];
    const ini=localToUtc(n,d.ini[0],d.ini[1]),fin2=localToUtc(s==='N'?n+1:n,d.fin[0],d.fin[1]);
    const c0=ini+(colacion[k]??0)*6e4;
    (jor[id]=jor[id]||[]).push({n,s,ini,fin:fin2,c0,c1:c0+COLACION_MIN*6e4});
  });
  const pres={},efe={};
  Object.entries(jor).forEach(([id,js])=>{
    js.sort((a,b)=>a.ini-b.ini);
    js.forEach(j=>{
      splitByDay(j.ini,j.fin).forEach(([n,mn])=>{pres[`${id}|${n}`]=(pres[`${id}|${n}`]||0)+mn;efe[`${id}|${n}`]=(efe[`${id}|${n}`]||0)+mn});
      splitByDay(j.c0,j.c1).forEach(([n,mn])=>{efe[`${id}|${n}`]-=mn});
    });
  });
  const trabaja=(id,n)=>(pres[`${id}|${n}`]||0)>0;
  const dias=[];for(let n=H0;n<=fin;n++)dias.push(n);
  const enPlan=n=>n>=desde-7;                   // se revisa el plan y la semana previa (frontera)
  const semanas=new Map();dias.forEach(n=>{const l=n-weekday(n);if(!semanas.has(l))semanas.set(l,[]);semanas.get(l).push(n)});
  const meses=new Map();dias.forEach(n=>{const m=ym(n);if(!meses.has(m))meses.set(m,[]);meses.get(m).push(n)});

  input.trabajadores.forEach(t=>{
    const id=t.id,pactada=Math.round((Number(t.horas)||DEFAULTS.horas)*60);
    const pacto=pactoRol&&t.pacto!==false;
    const js=jor[id]||[];
    const aus=input.ausencias?.[id]||new Set();
    if(!t.inicio)h('Contrato','Fecha de ingreso registrada',id,'-','ALERTA','Sin fecha de ingreso en Trabajadores: el año de contrato del art. 38 bis se cuenta desde el 1 de enero');
    const porDia={};js.forEach(j=>{porDia[j.n]=(porDia[j.n]||0)+1});
    Object.entries(porDia).forEach(([n,c])=>{if(c>1&&enPlan(+n))h('Contrato','Una jornada por día',id,isoOf(+n),'INCUMPLE',`${c} jornadas empiezan el mismo día`)});
    dias.forEach(n=>{
      if(!enPlan(n))return;
      if(trabaja(id,n)&&aus.has(isoOf(n)))h('Contrato','Ausencia registrada respetada',id,isoOf(n),'INCUMPLE','Tiene turno durante una ausencia registrada');
      const e=efe[`${id}|${n}`]||0;
      if(e>600)h('Art. 28 inc. 2','Máx. 10 h ordinarias por día',id,isoOf(n),'INCUMPLE',`${(e/60).toFixed(2)} h`);
    });
    for(let i=1;i<js.length;i++){
      const a=js[i-1],b=js[i];
      if(!enPlan(b.n))continue;
      const dur=(a.fin-a.ini)/6e4,gap=(b.ini-a.fin)/6e4;
      if(gap<dur)h('Art. 28 + doctrina DT (ORD 3686/2016)','Descanso entre jornadas >= jornada anterior',id,isoOf(b.n),'INCUMPLE',`${(gap/60).toFixed(1)} h de descanso tras una jornada de ${(dur/60).toFixed(1)} h`);
      else if(gap<POLITICA_DESCANSO_MIN)h('Política interna (no legal)','Descanso interno de 12 h',id,isoOf(b.n),'ALERTA',`${(gap/60).toFixed(1)} h entre ${a.s} del ${isoOf(a.n)} y ${b.s} del ${isoOf(b.n)}`);
    }
    let run=0;
    dias.forEach(n=>{run=trabaja(id,n)?run+1:0;if(run===MAX_CONSECUTIVOS+1&&enPlan(n))h('Art. 38 inc. 3','Máx. 6 días consecutivos',id,isoOf(n),'INCUMPLE',`${run} días seguidos con presencia`)});
    const sobre=new Map(),porCiclo=new Map(),comp=[];
    semanas.forEach((ns,lunes)=>{
      const hh=ns.reduce((s2,n)=>s2+(efe[`${id}|${n}`]||0),0);
      const legal=Math.min(...ns.map(jornadaLegalMin));
      sobre.set(lunes,hh>legal);
      if(pacto){const c=cicloDe(lunes);if(!porCiclo.has(c))porCiclo.set(c,[]);porCiclo.get(c).push({lunes,hh,legal,n:ns.length})}
    });
    semanas.forEach((ns,lunes)=>{
      if(!enPlan(ns[ns.length-1])||ns[ns.length-1]<desde)return;
      const hh=ns.reduce((s,n)=>s+(efe[`${id}|${n}`]||0),0);
      const legal=Math.min(...ns.map(jornadaLegalMin));
      if(!pacto){
        if(hh>legal)h('Art. 22 / Ley 21.561','Jornada semanal <= máximo legal',id,isoOf(lunes),'INCUMPLE',`${(hh/60).toFixed(2)} h (máximo ${legal/60} h)`);
        if(hh>pactada)h('Arts. 30-32','Sin horas extraordinarias no pactadas',id,isoOf(lunes),'INCUMPLE',`${((hh-pactada)/60).toFixed(2)} h sobre la jornada pactada de ${(pactada/60).toString().replace('.',',')} h`);
      }else{
        if(hh>PACTO_MAX_SEMANA)h('Art. 22 bis','Máx. 45 h en una semana',id,isoOf(lunes),'INCUMPLE',`${(hh/60).toFixed(2)} h`);
        if(hh>legal&&sobre.get(lunes-7)&&sobre.get(lunes-14))h('Art. 22 bis','No más de 2 semanas seguidas sobre el máximo semanal',id,isoOf(lunes),'INCUMPLE',`3 semanas seguidas sobre ${legal/60} h`);
      }
      const dt=ns.filter(n=>trabaja(id,n)).length;
      if(dt>6)h('Art. 28 inc. 1','Máx. 6 días con trabajo por semana',id,isoOf(lunes),'INCUMPLE',`${dt} días`);
      if(ns.length===7){
        const validos=ns.filter(n=>!trabaja(id,n)&&!(IRRENUNCIABLES.includes(mmdd(n))&&weekday(n)!==6)).length;
        const ft=ns.filter(n=>fer[isoOf(n)]&&trabaja(id,n)).length;
        if(validos<1+ft)h('Art. 38 inc. 3, art. 36, art. 38 ter','Descanso semanal + compensatorio por festivo',id,isoOf(lunes),'INCUMPLE',`${validos} día(s) completo(s) libre(s); se requieren ${1+ft} (${ft} festivo(s) trabajado(s))`);
        else if(ft&&ns[0]>=desde&&ns[6]<=fin){
          const libres=ns.filter(n=>!trabaja(id,n)&&!(IRRENUNCIABLES.includes(mmdd(n))&&weekday(n)!==6)).map(n=>dmyIso(n).slice(0,5));
          comp.push(`${ns.filter(n=>fer[isoOf(n)]&&trabaja(id,n)).map(n=>dmyIso(n).slice(0,5)).join(' y ')} → libres ${libres.join(', ')}`);
        }
      }
    });
    if(pacto)porCiclo.forEach(ws=>{
      const ult=ws[ws.length-1].lunes+6;
      if(ult<desde||ws[0].lunes>fin)return;
      const prom=Math.min(pactada,...ws.map(x=>x.legal));
      const total=ws.reduce((s2,x)=>s2+x.hh,0),cap=prom*ws.length;
      const completo=ws.length===PACTO_SEMANAS&&ws.every(x=>x.n===7);
      const det=`${(total/60/ws.length).toFixed(2)} h de promedio en ${ws.length} semana(s) desde el ${dmyIso(ws[0].lunes)} (máximo ${(prom/60).toString().replace('.',',')} h)`;
      if(total>cap)h('Art. 22 bis, arts. 30-32','Promedio del ciclo <= jornada legal y pactada',id,isoOf(ws[0].lunes),completo?'INCUMPLE':'ALERTA',completo?det:`Ciclo que sigue fuera del período: ${det}`);
    });
    const exento=pactada<=20*60;
    if(!exento){
      meses.forEach((ns,m)=>{
        if(m<ym(desde)||m>`${anio}-12`)return;
        const libres=ns.filter(n=>weekday(n)===6&&!trabaja(id,n)).length;
        if(libres<2)h('Art. 38 inc. 4','2 domingos libres en el mes',id,m,'INCUMPLE',`${libres} domingo(s) completo(s) libre(s)`);
      });
      if(String(input.articulo38)!=='2')aniosContrato(t.inicio||`${anio}-01-01`,H0,fin).forEach(([a0,a1])=>{
        const doms=[];for(let n=a0;n<a1;n++)if(weekday(n)===6)doms.push(n);
        const conocidos=doms.filter(n=>n<=fin&&n>=H0);
        const libres=conocidos.filter(n=>!trabaja(id,n)).length;
        const porMes={};doms.forEach(n=>{porMes[ym(n)]=(porMes[ym(n)]||0)+1});
        const base=Object.values(porMes).reduce((s,v)=>s+Math.min(2,v),0);
        const extra=7-sabados;
        const cupo=doms.length-base-extra;
        const trabajados=conocidos.length-libres;
        const etiqueta=`${isoOf(a0)}..${isoOf(a1-1)}`;
        const adic=sabados?`los ${extra} domingos adicionales (más ${sabados} en sábado)`:'los 7 adicionales';
        // fines de semana completos libres (sábado + domingo), para los sábados que reemplazan domingos
        const sabs=[];for(let n=a0;n+1<a1;n++)if(weekday(n)===5)sabs.push(n);
        const finesLibres=sabs.filter(n=>n>=H0&&n+1<=fin&&!trabaja(id,n)&&!trabaja(id,n+1)).length;
        if(a1-1<=fin&&a0>=H0){
          if(a1-1<desde)return;
          h('Art. 38 bis (Ley 20.823)','7 domingos adicionales por año de contrato',id,etiqueta,libres-base>=extra?'OK':'INCUMPLE',`${libres} domingos libres; ${libres-base} sobre el mínimo mensual${sabados?` (se exigen ${extra}; los otros ${sabados} van en sábado)`:''}`);
          if(sabados)h('Art. 38 bis (Ley 20.823)','Sábados en reemplazo de domingos, junto a un domingo libre',id,etiqueta,finesLibres>=sabados?'OK':'INCUMPLE',`${finesLibres} fin(es) de semana completo(s) libre(s); se requieren ${sabados}`);
        }else if(trabajados>cupo){
          h('Art. 38 bis (Ley 20.823)','7 domingos adicionales por año de contrato',id,etiqueta,'INCUMPLE',`${trabajados} domingos trabajados: ya no alcanza para dar ${adic} (máximo ${cupo})`);
        }else{
          h('Art. 38 bis (Ley 20.823)','7 domingos adicionales por año de contrato',id,etiqueta,'INFO',`Año de contrato en curso: ${trabajados} de ${cupo} domingos trabajables usados${sabados?`; ${finesLibres} de ${sabados} fines de semana libres dados`:''}`);
        }
      });
    }
    if(comp.length)h('Art. 38 inc. 3','Compensatorio por cada festivo trabajado',id,`${isoOf(desde)}..${isoOf(fin)}`,'OK',`${comp.length} semana(s) con festivo trabajado, cada una con su día libre extra: ${comp.join(' · ')}`);
    // irrenunciables
    IRRENUNCIABLES.forEach(md=>{
      const f=dayNum(`${anio}-${md}`);
      if(f<desde||!trabaja(id,f))return;
      const prev=dayNum(`${anio-1}-${md}`);
      const conocido=input.conocidos?.[id]?.has(isoOf(prev))||input.conocidos?.[id]?.has(isoOf(prev+1))||trabaja(id,prev);
      if(trabaja(id,prev))h('Ley 19.973 art. 2 inc. 2','No repetir el mismo irrenunciable dos años seguidos',id,isoOf(f),'INCUMPLE',`Trabaja el ${md.split('-').reverse().join('-')} en ${anio-1} y en ${anio}`);
      else if(!conocido)h('Ley 19.973 art. 2 inc. 2','No repetir el mismo irrenunciable dos años seguidos',id,isoOf(f),'ALERTA',`Trabaja el ${md.split('-').reverse().join('-')}-${anio}; sin registro de ${anio-1}: debe tenerlo libre en ${anio+1}`);
    });
  });
  // dotación y colación
  for(let n=desde;n<=fin;n++){
    SHIFTS.forEach(s=>{
      const req=requerido(n,s,input.minimos||DEFAULTS.minimos,fer);
      const gente=input.trabajadores.filter(t=>todos[`${t.id}|${isoOf(n)}`]===s).map(t=>t.id);
      if(gente.length<req)h('Operacional','Dotación mínima por turno','-',isoOf(n),'INCUMPLE',`Turno ${s}: ${gente.length} de ${req}`);
      if(gente.length===1)h('Operacional','Colación cubierta (siempre alguien atendiendo)','-',isoOf(n),'ALERTA',`Turno ${s}: una sola persona, queda sin atención durante su colación`);
    });
  }
  return hallazgos;
}

/* ================================================================== API */
function crearGenerador(input,opts={}){
  const ctx=preparar(input);
  const total=opts.intentos||DEFAULTS.intentos;
  const totalHuecos=opts.huecos===false?0:(opts.intentosHuecos||8);
  const semilla=opts.semilla||7;
  const c0=cotas(ctx);
  // si las cotas ya dicen que no alcanza la gente, no tiene sentido buscar un rol completo
  let hechos=c0.faltaDomingos>0||c0.faltaSemana>0?total:0;
  let hechosH=0,mejor=null,mejorH=null,fallas=0;
  const motivos={};
  let ultimoFallo=null;
  // reacomodo (si no cupo un rol completo): unidades de avance y tiempo máximo
  const R=opts.reacomodo===false?0:10,msMax=opts.msReacomodo||8000;
  let rep=null,repRes=null,repMs=0;
  const generado=()=>hechos>=total&&(mejor||hechosH>=totalHuecos);
  const listo=()=>generado()&&(!!mejor||!R||!mejorH||!!repRes);
  return {
    ctx,total:total+totalHuecos+R,
    paso(n=5){
      if(generado()&&!listo()){
        if(!rep)rep=motor(ctx).crearReparador(mejorH.st,rng(semilla+5));
        const t0=Date.now(),p=rep.paso(Math.min(150,msMax-repMs));repMs+=Date.now()-t0;p.avance=Math.max(p.avance*0.5,repMs/msMax);
        if(p.listo||repMs>=msMax)repRes=rep.resultado();
        return {hechos:total+totalHuecos+Math.round((repRes?1:p.avance)*R),total:total+totalHuecos+R,listo:listo(),validos:hechos-fallas,mejor:null};
      }
      for(let i=0;i<n&&!listo();i++){
        if(hechos<total){
          const rand=rng(semilla+hechos*7919);
          const r=intento(ctx,rand,{ruido:hechos===0?0:40+hechos,umbralRelleno:hechos%3===0?160:220,reintentos:opts.reintentos||6,retrocesos:opts.retrocesos??40});
          hechos++;
          if(!r.ok){fallas++;ultimoFallo=r;Object.entries(r.motivos).forEach(([k,v])=>{motivos[k]=(motivos[k]||0)+v});continue}
          if(!mejor||r.puntaje<mejor.puntaje)mejor=r;
        }else{
          const rand=rng(semilla+99991+hechosH*7919);
          const r=intento(ctx,rand,{ruido:hechosH===0?0:40+hechosH*3,umbralRelleno:hechosH%2?220:160,reintentos:4,huecos:true,sinRelleno:R>0});
          hechosH++;
          if(!mejorH||r.puntaje<mejorH.puntaje)mejorH=r;
        }
      }
      const h=mejor?0:hechosH;
      return {hechos:Math.min(total,hechos)+h,total:mejor?total:total+totalHuecos+R,listo:listo(),validos:hechos-fallas,mejor:mejor?.puntaje??null};
    },
    resultado(){
      const base={cotas:c0};
      let elegido=mejor||mejorH;
      if(!elegido){
        const top=Object.entries(motivos).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k])=>k);
        return {...base,ok:false,motivo:ultimoFallo?.motivo||'No se encontró un rol válido',bloqueos:top};
      }
      const conCortos=c=>({...input,cortos:{...ctx.cortosIn,...(c||{})}});
      let hallazgos=revisar(conCortos(null),elegido.rol);
      let legales=hallazgos.filter(x=>x.estado==='INCUMPLE'&&x.momento==='plan'&&x.regla!=='Dotación mínima por turno');
      let reacomodo=null;
      if(!mejor&&repRes&&repRes.faltan<elegido.faltan){
        // el reacomodo solo se usa si la revisión legal independiente lo deja igual de limpio
        const h2=revisar(conCortos(repRes.cortos),repRes.rol);
        const l2=h2.filter(x=>x.estado==='INCUMPLE'&&x.momento==='plan'&&x.regla!=='Dotación mínima por turno');
        if(l2.length<=legales.length){
          reacomodo={antes:elegido.faltan,despues:repRes.faltan};
          elegido={...elegido,...repRes};hallazgos=h2;legales=l2;
        }
      }
      const completo=!mejorH||!!mejor||elegido.faltan===0;
      const top=Object.entries(motivos).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k])=>k);
      return {...base,ok:legales.length===0&&completo,legal:legales.length===0,parcial:!completo,rol:elegido.rol,cortos:{...ctx.cortosIn,...(elegido.cortos||{})},hallazgos,
        huecos:completo?[]:elegido.huecos,faltan:completo?0:elegido.faltan,puntaje:elegido.puntaje,cont:elegido.cont,
        cambios:elegido.cambios,cambiosPronto:elegido.cambiosPronto,bloqueos:completo?[]:top,reacomodo,
        motivo:legales.length?'El rol generado no pasó la revisión legal independiente':completo?'':'Con estos trabajadores no alcanza para cubrir la dotación mínima'};
    }
  };
}

/* ================================================================== QUÉ FALTA (recomendaciones probadas) */
/* Si no cabe la dotación, busca y PRUEBA con el mismo generador y la misma revisión legal:
   (1) cuántas personas más de jornada completa, (2) cuántas part-time solo de sábado y domingo (hasta 20 h:
   art. 38 inc. 5, sin domingos libres obligatorios) y (3) qué dotación de domingo/festivo y de semana sí cabe
   con la gente actual. Solo informa una opción si encontró un rol legal y completo con ella. */
// Qué hace cada part-time de fin de semana en el rol probado: combinaciones sábado/domingo más frecuentes.
function turnosFinde(rol,k){
  const out=[];
  for(let i=1;i<=k;i++){
    const id=`__refF${i}`,combos={};let fines=0;
    const sabados=[...new Set(Object.keys(rol).filter(x=>x.startsWith(id+'|')).map(x=>{const n=dayNum(x.split('|')[1]);return weekday(n)===5?n:weekday(n)===6?n-1:null}).filter(x=>x!==null))];
    sabados.forEach(sab=>{
      const a=rol[`${id}|${isoOf(sab)}`]||'',b=rol[`${id}|${isoOf(sab+1)}`]||'';
      if(!a&&!b)return;
      fines++;const c=`${a}|${b}`;combos[c]=(combos[c]||0)+1;
    });
    out.push({fines,combos:Object.entries(combos).sort((x,y)=>y[1]-x[1]).slice(0,3).map(([c,v])=>{const [sab,dom]=c.split('|');return {sab,dom,veces:v}})});
  }
  return out;
}
function crearRecomendador(input,opts={}){
  const ctx=preparar(input),c=cotas(ctx);
  const n=input.trabajadores.length;
  const horas=input.trabajadores.map(t=>Number(t.horas)||DEFAULTS.horas).sort((a,b)=>a-b);
  const horasRef=horas[Math.floor(horas.length/2)]||DEFAULTS.horas;
  const intentos=opts.intentos||4;
  const d0=dayNum(input.desde||`${input.anio}-01-01`),d1=dayNum(`${input.anio}-12-31`);
  const refuerzo=(k,h,finde)=>[...Array(k)].map((_,i)=>({id:`__ref${finde?'F':'J'}${i+1}`,nombre:`${finde?'Fin de semana':'Refuerzo'} ${i+1}`,inicio:null,horas:h}));
  const ausFinde=ids=>{
    const dias=new Set();for(let x=d0;x<=d1+1;x++)if(weekday(x)<5&&!ctx.feriados[isoOf(x)])dias.add(isoOf(x));   // sábado, domingo y festivos (art. 38 inc. 5)
    const o={...(input.ausencias||{})};ids.forEach(id=>{o[id]=dias});return o;
  };
  const tareas=[];
  // (1) jornada completa
  const faltaJ=Math.max(1,Math.ceil(c.faltaDomingos/(c.trabajables*0.85)),Math.ceil(c.faltaSemana/Math.floor(Math.min(horasRef*60,42*60)/450)));
  tareas.push({tipo:'jornada',horas:horasRef,piso:Math.max(1,Math.ceil(c.faltaDomingos/c.trabajables),Math.ceil(c.faltaSemana/Math.floor(Math.min(horasRef*60,42*60)/450))),desde:faltaJ,hasta:faltaJ+8,armar:k=>({...input,trabajadores:[...input.trabajadores,...refuerzo(k,horasRef)]})});
  // (2) part-time de fin de semana: cada una cubre como máximo una persona por domingo
  //     Si con la dotación de domingo y festivo tal cual no cabe, se prueba con la mitad (hacia arriba) en
  //     los feriados irrenunciables (sugerencia, no regla: así el año siguiente queda gente que puede trabajarlos).
  //     Una part-time hace a lo más sábado y domingo (2 turnos, 15 h): también alivia la semana.
  if(c.faltaSemana<=12){
    const faltaF=Math.max(1,Math.ceil(c.faltaDomingos/c.domingosAnio),Math.ceil(c.faltaSemana/2));
    const base=input.minimos||DEFAULTS.minimos;
    const mitad=base.irrenunciable?null:{...base,irrenunciable:Object.fromEntries(SHIFTS.map(x=>[x,Math.ceil((Number(base.festivo[x])||0)/2)]))};
    const lista=[];
    for(let k=faltaF;k<=faltaF+7;k++){lista.push({k,minimos:null});if(mitad)lista.push({k,minimos:mitad})}
    tareas.push({tipo:'finde',horas:20,piso:faltaF,intentos:Math.max(6,intentos),busqueda:{},desde:0,hasta:lista.length-1,lista,cantidad:i=>lista[i].k,minimos:i=>lista[i].minimos,
      armar:i=>{const {k,minimos}=lista[i];const r=refuerzo(k,20,true);
        return {...input,...(minimos?{minimos}:{}),trabajadores:[...input.trabajadores,...r],ausencias:ausFinde(r.map(t=>t.id))}}});
  }
  // (3) bajar la dotación: primero domingo/festivo, después lunes a sábado, de a una persona, nunca bajo 1
  const pasos=[];
  let m=JSON.parse(JSON.stringify(input.minimos||DEFAULTS.minimos));
  const bajar=tipo=>{const s=['N','T','M'].sort((a,b)=>m[tipo][b]-m[tipo][a])[0];if(m[tipo][s]<=1)return false;m[tipo][s]--;return true};
  for(let g=0;g<12;g++){
    const ctxM=preparar({...input,minimos:m}),cm=cotas(ctxM);
    const tipo=cm.faltaDomingos>0||g%2===0?'festivo':'habil';
    if(!bajar(tipo)&&!bajar(tipo==='festivo'?'habil':'festivo'))break;
    const cm2=cotas(preparar({...input,minimos:m}));
    if(cm2.faltaDomingos===0&&cm2.faltaSemana===0)pasos.push(JSON.parse(JSON.stringify(m)));
  }
  if(pasos.length)tareas.push({tipo:'dotacion',desde:0,hasta:pasos.length-1,armar:k=>({...input,minimos:pasos[k]}),minimos:k=>pasos[k]});
  const out=[];
  let t=0,k=tareas[0]?.desde??0,g=null;
  const totalPruebas=tareas.reduce((s,x)=>s+(x.hasta-x.desde+1),0);
  let pruebas=0;
  return {
    paso(){
      if(t>=tareas.length)return {listo:true,avance:1};
      const tarea=tareas[t];
      if(!g)g=crearGenerador(tarea.armar(k),{intentos:tarea.intentos||intentos,huecos:false,semilla:11,...(tarea.busqueda||{reintentos:4,retrocesos:12})});
      const p=g.paso(1);
      if(p.listo){
        const r=g.resultado();g=null;pruebas++;
        if(opts.log)opts.log(tarea.tipo,k,r.ok);
        if(r.ok){
          const cant=tarea.cantidad?tarea.cantidad(k):tarea.tipo==='dotacion'?0:k;
          const o={tipo:tarea.tipo,cantidad:cant,piso:tarea.piso,horas:tarea.horas,minimos:tarea.minimos?tarea.minimos(k):null,trabajadores:n};
          if(tarea.tipo==='finde'){o.turnos=turnosFinde(r.rol,cant);o.legal=r.legal}
          out.push(o);
          t++;k=tareas[t]?.desde??0;
        }else if(k<tarea.hasta)k++;
        else{t++;k=tareas[t]?.desde??0}
      }
      return {listo:t>=tareas.length,avance:Math.min(0.99,pruebas/Math.max(1,totalPruebas)*2)};
    },
    resultado(){return out}
  };
}
function generar(input,opts={}){
  const g=crearGenerador(input,opts);
  while(!g.paso(10).listo){}
  return g.resultado();
}

// Rol (turnos que empiezan) -> registros de la Planificación de la aplicación.
// cortos: {'id|iso':1} turnos de una hora menos -> el registro lleva `horario` (07:00–14:00 o 16:00–23:00)
function aPlanes(rol,trabajadores,desdeIso,hastaIso,ausencias={},cortos={}){
  const d0=dayNum(desdeIso),d1=dayNum(hastaIso);
  const out=[];
  trabajadores.forEach(t=>{
    for(let n=d0;n<=d1+1;n++){
      const iso=isoOf(n),ayer=isoOf(n-1);
      let code=null;
      if(rol[`${t.id}|${ayer}`]==='N')code='A';
      else if(n>d1)continue;
      else if(rol[`${t.id}|${iso}`]==='M')code='B';
      else if(rol[`${t.id}|${iso}`]==='T')code='C';
      else if(!(ausencias[t.id]&&ausencias[t.id].has(iso)))code='D';   // libre, o día en que a las 23:00 empieza una noche
      if(!code)continue;
      const corto=(code==='B'||code==='C')&&cortos&&cortos[`${t.id}|${iso}`];
      out.push(corto?{employeeId:t.id,date:iso,code,horario:code==='B'?'07:00–14:00':'16:00–23:00'}:{employeeId:t.id,date:iso,code});
    }
  });
  return out;
}
// Registros de la aplicación -> turnos que empiezan (A del día D = noche que empezó el día D-1).
function desdePlanes(plans){
  const historia={},conocidos={},ausencias={},cortos={};
  const EXC=['L','V','P','X','Licencia','Vacaciones','Permiso','Ausente','Ausencia'];
  (plans||[]).forEach(p=>{
    if(!p||!p.employeeId||!/^\d{4}-\d{2}-\d{2}$/.test(String(p.date||'')))return;
    const id=p.employeeId;
    (conocidos[id]=conocidos[id]||new Set()).add(p.date);
    const h=historia[id]=historia[id]||{};
    if(p.code==='A')h[isoOf(dayNum(p.date)-1)]='N';
    else if(p.code==='B'||p.code==='C'){
      h[p.date]=p.code==='B'?'M':'T';
      if(p.horario===(p.code==='B'?'07:00–14:00':'16:00–23:00'))cortos[`${id}|${p.date}`]=1;
    }
    else if(EXC.includes(p.code))(ausencias[id]=ausencias[id]||new Set()).add(p.date);
  });
  return {historia,conocidos,ausencias,cortos};
}

/* ================================================================== SIMULADOR (¿cuánta gente necesito?) */
/* Arma una entrada ficticia para probar una combinación de personal sin tocar a nadie: ft personas de jornada
   completa (42 h) y pt part-time de fin de semana (20 h, solo sábado, domingo y festivos), todas con años de
   contrato que calzan con el año calendario y `vacaciones` días corridos de feriado repartidos en el año. */
function armarSimulacion(p){
  const anio=Number(p.anio),ft=Math.max(0,Math.round(Number(p.ft)||0)),pt=Math.max(0,Math.round(Number(p.pt)||0));
  const vac=Math.max(0,Math.min(60,Math.round(Number(p.vacaciones)||0)));
  const fer={...feriadosLegales(anio),...feriadosLegales(anio+1)};
  const trabajadores=[],ausencias={};
  for(let i=0;i<ft;i++){
    const id=`__simJ${i+1}`;trabajadores.push({id,nombre:`Jornada completa ${i+1}`,inicio:`${anio-5}-01-01`,horas:42});
    if(vac){const d0=dayNum(`${anio}-${String(i%12+1).padStart(2,'0')}-${String(4+(i*7)%14).padStart(2,'0')}`),set=new Set();for(let k=0;k<vac;k++)set.add(isoOf(d0+k));ausencias[id]=set}
  }
  const semana=new Set();for(let n=dayNum(`${anio}-01-01`);n<=dayNum(`${anio+1}-01-01`);n++)if(weekday(n)<5&&!fer[isoOf(n)])semana.add(isoOf(n));
  for(let i=0;i<pt;i++){const id=`__simF${i+1}`;trabajadores.push({id,nombre:`Fin de semana ${i+1}`,inicio:`${anio-5}-01-01`,horas:20});ausencias[id]=semana}
  return {anio,desde:`${anio}-01-01`,trabajadores,ausencias,minimos:p.minimos||DEFAULTS.minimos,pacto:!!p.pacto,sabados:p.sabados||0,articulo38:p.articulo38==='2'?'2':'7'};
}
// Costo mensual de una combinación: sueldos brutos de la planta y turnos sin cubrir pagados como turno extra
// (7,5 h efectivas con 50 % de recargo; valor hora = sueldo / 30 × 28 / (4 × 42), fórmula de la DT).
function costoSimulacion(p){
  const sJ=Number(p.sueldoJornada)||0,sF=Number(p.sueldoFinde)||0;
  const hora=sJ/30*28/(4*42),turnoExtra=Math.round(hora*1.5*7.5);
  const turnosMes=(Number(p.faltan)||0)/12;
  const planta=(Number(p.ft)||0)*sJ+(Number(p.pt)||0)*sF,extra=Math.round(turnosMes*turnoExtra);
  return {turnoExtra,turnosMes,planta,extra,total:planta+extra};
}

const API={DEFAULTS,SHIFTS,IRRENUNCIABLES,feriadosLegales,jornadaLegalMin,crearGenerador,generar,revisar,cotas,
  preparar,aPlanes,desdePlanes,crearRecomendador,requerido,armarSimulacion,costoSimulacion,_interno:{dayNum,isoOf,weekday,localToUtc,splitByDay,efectivoPorDia,jornada,solsticio,FERIADOS_MANUAL}};
if(typeof module!=='undefined'&&module.exports)module.exports=API;
root.RolPlanningCalc=API;
})(typeof window!=='undefined'?window:globalThis);
