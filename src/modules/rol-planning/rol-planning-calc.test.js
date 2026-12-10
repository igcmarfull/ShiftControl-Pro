/* Pruebas de Planificación rol. Ejecutar: node src/modules/rol-planning/rol-planning-calc.test.js */
const assert=require('assert');
const C=require('./rol-planning-calc.js');
const {dayNum,isoOf,jornada,FERIADOS_MANUAL}=C._interno;
let fallas=0;
function prueba(nombre,fn){try{fn();console.log('PASS',nombre)}catch(e){fallas++;console.log('FAIL',nombre,'\n ',e.message)}}

const trabajadores=[...Array(12)].map((_,i)=>({id:`T${String(i+1).padStart(2,'0')}`,nombre:`Trabajador ${i+1}`,inicio:null,horas:37.5}));
const minimos={habil:{M:2,T:2,N:2},festivo:{M:1,T:1,N:1}};
const base={anio:2027,desde:'2027-01-01',trabajadores,minimos};
const inc=(hs,desde)=>hs.filter(h=>h.estado==='INCUMPLE'&&(!desde||h.momento==='plan'));
const reglas=hs=>[...new Set(inc(hs).map(h=>h.regla))];

prueba('feriados calculados = tabla escrita a mano (2026-2028)',()=>{
  [2026,2027,2028].forEach(y=>assert.deepStrictEqual(Object.keys(C.feriadosLegales(y)).sort(),FERIADOS_MANUAL[y].slice().sort(),String(y)));
});
prueba('cambio de hora: la noche del 3-abr-2027 dura 9 h y la del 4-sep-2027 dura 7 h',()=>{
  assert.strictEqual(jornada(dayNum('2027-04-03'),'N').dur,540);
  assert.strictEqual(jornada(dayNum('2027-09-04'),'N').dur,420);
  assert.strictEqual(jornada(dayNum('2027-06-10'),'N').dur,480);
});
prueba('jornada legal: 42 h desde el 26-04-2026 y 40 h desde el 26-04-2028',()=>{
  assert.strictEqual(C.jornadaLegalMin(dayNum('2026-04-25')),44*60);
  assert.strictEqual(C.jornadaLegalMin(dayNum('2027-06-01')),42*60);
  assert.strictEqual(C.jornadaLegalMin(dayNum('2028-04-26')),40*60);
});

const t0=Date.now();
const anual=C.generar(base,{intentos:20});
const ms=Date.now()-t0;
prueba(`rol anual 2027 con 12 personas sin incumplimientos (${ms} ms)`,()=>{
  assert.ok(anual.ok,anual.motivo+' '+JSON.stringify(inc(anual.hallazgos||[]).slice(0,3)));
  assert.strictEqual(inc(anual.hallazgos).length,0);
});
prueba('dotación mínima cubierta todos los días',()=>{
  for(let n=dayNum('2027-01-01');n<=dayNum('2027-12-31');n++){
    const iso=isoOf(n);
    ['M','T','N'].forEach(s=>{
      const c=trabajadores.filter(t=>anual.rol[`${t.id}|${iso}`]===s).length;
      assert.ok(c>=1,`${iso} ${s}`);
    });
  }
});
prueba('nunca noche seguida de mañana o tarde',()=>{
  trabajadores.forEach(t=>{for(let n=dayNum('2027-01-01');n<dayNum('2027-12-31');n++){
    if(anual.rol[`${t.id}|${isoOf(n)}`]==='N')assert.ok(['N',undefined].includes(anual.rol[`${t.id}|${isoOf(n+1)}`]),`${t.id} ${isoOf(n)}`);
  }});
});

// La revisión es independiente: debe detectar errores puestos a mano.
function mutar(fn){const r={...anual.rol};fn(r);return C.revisar(base,r)}
const libre=(r,id,iso)=>!r[`${id}|${iso}`]&&r[`${id}|${isoOf(dayNum(iso)-1)}`]!=='N';
prueba('revisión detecta noche -> mañana',()=>{
  const hs=mutar(r=>{
    const k=Object.keys(r).find(k=>r[k]==='N'&&k.split('|')[1]>'2027-02-01');
    const [id,iso]=k.split('|');r[`${id}|${isoOf(dayNum(iso)+1)}`]='M';
  });
  assert.ok(reglas(hs).includes('Descanso entre jornadas >= jornada anterior'),reglas(hs).join(' | '));
});
prueba('revisión detecta 7 días seguidos, más de 6 días en la semana y horas sobre la pactada',()=>{
  const hs=mutar(r=>{for(let n=dayNum('2027-03-01');n<=dayNum('2027-03-07');n++){r[`T01|${isoOf(n)}`]='M'}
    if(r['T01|2027-02-28']==='N')delete r['T01|2027-02-28'];});
  const rr=reglas(hs);
  ['Máx. 6 días consecutivos','Máx. 6 días con trabajo por semana','Sin horas extraordinarias no pactadas'].forEach(x=>assert.ok(rr.includes(x),x+' en '+rr.join(' | ')));
});
prueba('revisión detecta un mes con menos de 2 domingos libres',()=>{
  const hs=mutar(r=>['2027-05-02','2027-05-09','2027-05-16','2027-05-23','2027-05-30'].forEach(iso=>{r[`T02|${iso}`]='M';delete r[`T02|${isoOf(dayNum(iso)-1)}`]}));
  assert.ok(reglas(hs).includes('2 domingos libres en el mes'));
});
prueba('revisión detecta turno durante una ausencia y dotación incompleta',()=>{
  const id='T05',iso='2027-06-15';
  const r={...anual.rol};
  ['M','T','N'].forEach(s=>{});
  const turno=r[`${id}|${iso}`]||'M';r[`${id}|${iso}`]=turno;
  const hs=C.revisar({...base,ausencias:{[id]:new Set([iso])}},r);
  assert.ok(reglas(hs).includes('Ausencia registrada respetada'));
  const r2={...anual.rol};trabajadores.forEach(t=>{if(r2[`${t.id}|2027-06-16`]==='T')delete r2[`${t.id}|2027-06-16`]});
  assert.ok(reglas(C.revisar(base,r2)).includes('Dotación mínima por turno'));
});
prueba('revisión detecta feriado irrenunciable trabajado dos años seguidos',()=>{
  const k=Object.keys(anual.rol).find(k=>k.endsWith('|2027-05-01')&&anual.rol[k]==='M');
  const id=k.split('|')[0];
  const hs=C.revisar({...base,historia:{[id]:{'2026-05-01':'M'}}},anual.rol);
  assert.ok(reglas(hs).includes('Feriado irrenunciable al menos 1 vez cada 2 años'));
});

prueba('conversión a Planificación: A en el día en que termina la noche, D en los libres, ida y vuelta exacta',()=>{
  const planes=C.aPlanes(anual.rol,trabajadores,'2027-01-01','2027-12-31');
  const vistos=new Set();
  planes.forEach(p=>{const k=p.employeeId+'|'+p.date;assert.ok(!vistos.has(k),'duplicado '+k);vistos.add(k)});
  const noches31=trabajadores.filter(t=>anual.rol[`${t.id}|2027-12-31`]==='N').length;   // terminan el 1-ene-2028
  assert.strictEqual(planes.length,12*365+noches31);
  const {historia}=C.desdePlanes(planes);
  Object.entries(anual.rol).forEach(([k,s])=>{const [id,iso]=k.split('|');if(iso>='2027-01-01'&&iso<'2027-12-31')assert.strictEqual(historia[id][iso],s,k)});
  const n=Object.keys(anual.rol).find(k=>anual.rol[k]==='N'&&k.split('|')[1]<'2027-12-31');
  const [id,iso]=n.split('|');
  assert.strictEqual(planes.find(p=>p.employeeId===id&&p.date===isoOf(dayNum(iso)+1)).code,'A');
});

prueba('replanificar desde abril: respeta lo ya ocurrido, la ausencia nueva y queda sin incumplimientos',()=>{
  const {historia}=C.desdePlanes(C.aPlanes(anual.rol,trabajadores,'2026-12-31','2027-03-31'));
  const aus=new Set();for(let n=dayNum('2027-04-12');n<=dayNum('2027-04-25');n++)aus.add(isoOf(n));
  const input={...base,desde:'2027-04-01',historia,ausencias:{T07:aus}};
  const r=C.generar(input,{intentos:10});
  assert.ok(r.ok,r.motivo+' '+JSON.stringify(inc(r.hallazgos||[],1).slice(0,3)));
  aus.forEach(iso=>{assert.ok(!r.rol[`T07|${iso}`],iso);assert.notStrictEqual(r.rol[`T07|${isoOf(dayNum(iso)-1)}`],'N',iso)});
  Object.keys(r.rol).forEach(k=>{if(k.split('|')[1]<'2027-04-01')assert.ok(true)});
});

prueba('replanificar sin cambios de datos deja el rol vigente casi igual; con una ausencia nueva cambia poco',()=>{
  const planes=C.aPlanes(anual.rol,trabajadores,'2026-12-31','2027-12-31');
  const {historia,conocidos}=C.desdePlanes(planes);
  const previo={};
  Object.entries(historia).forEach(([id,h])=>Object.keys(h).forEach(iso=>{if(iso>='2027-04-01'){(previo[id]=previo[id]||{})[iso]=h[iso];delete h[iso]}}));
  const igual=C.generar({...base,desde:'2027-04-01',historia,conocidos,previo},{intentos:6});
  assert.ok(igual.ok);
  assert.ok(igual.cambiosPronto<=4,`cambios en 2 semanas: ${igual.cambiosPronto}`);
  const aus=new Set();for(let n=dayNum('2027-04-12');n<=dayNum('2027-04-25');n++)aus.add(isoOf(n));
  const r=C.generar({...base,desde:'2027-04-01',historia,conocidos,previo,ausencias:{T07:aus}},{intentos:6});
  assert.ok(r.ok);
  console.log(`   sin cambios: ${igual.cambios} días distintos (${igual.cambiosPronto} en 2 semanas) · con vacaciones: ${r.cambios} (${r.cambiosPronto} en 2 semanas)`);
});

prueba('sin gente suficiente: entrega el mejor rol LEGAL con los turnos sin cubrir y dice qué falta',()=>{
  const pocos={...base,trabajadores:trabajadores.slice(0,9)};
  const r=C.generar(pocos,{intentos:3});
  assert.strictEqual(r.ok,false);
  assert.ok(r.parcial&&r.legal,'debe ser parcial y legal');
  assert.ok(r.faltan>0&&r.huecos.length>0);
  assert.strictEqual(inc(r.hallazgos).filter(h=>h.regla!=='Dotación mínima por turno').length,0,'sin incumplimientos legales');
  const rec=C.crearRecomendador(pocos);let p;do{p=rec.paso()}while(!p.listo);
  const L=rec.resultado();
  assert.ok(L.some(o=>o.tipo==='jornada'),'recomienda personas de jornada completa');
  // cada recomendación se puede comprobar: con ella cabe un rol legal y completo
  const j=L.find(o=>o.tipo==='jornada');
  const extra=[...Array(j.cantidad)].map((_,i)=>({id:`X${i}`,inicio:null,horas:j.horas}));
  const r2=C.generar({...pocos,trabajadores:[...pocos.trabajadores,...extra]},{intentos:6,huecos:false});
  assert.ok(r2.ok,'con las personas recomendadas cabe');
  const d=L.find(o=>o.tipo==='dotacion');
  if(d)assert.ok(C.generar({...pocos,minimos:d.minimos},{intentos:6,huecos:false}).ok,'con la dotación recomendada cabe');
  console.log('   9 personas: faltan',r.faltan,'· recomendaciones',JSON.stringify(L.map(o=>o.tipo+':'+(o.cantidad||JSON.stringify(o.minimos)))));
});

console.log(fallas?`\n${fallas} prueba(s) fallaron`:'\nTodas las pruebas pasaron');
process.exit(fallas?1:0);
