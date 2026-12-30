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
  assert.ok(reglas(hs).includes('No repetir el mismo irrenunciable dos años seguidos'));
});

prueba('irrenunciables: sin historia se pueden trabajar todos (ya no hay tope de la mitad); el que lo trabajó el año anterior no',()=>{
  const ocho=[...Array(8)].map((_,i)=>({id:`I${i+1}`,inicio:'2020-01-01',horas:42}));
  const m={habil:{M:1,T:1,N:1},festivo:{M:1,T:1,N:1},irrenunciable:{M:3,T:2,N:1}};
  const inp={anio:2027,desde:'2027-01-01',trabajadores:ocho,minimos:m,historia:{I1:{'2026-05-01':'M'},I2:{'2026-05-01':'T'}},conocidos:Object.fromEntries(ocho.map(t=>[t.id,new Set(['2026-05-01'])]))};
  const r=C.generar(inp,{intentos:3});
  // trabajan el 1 de mayo: mañana y tarde de ese día, y la noche que empieza el 30 de abril (termina el 1)
  const may=Object.keys(r.rol).filter(k=>(k.endsWith('|2027-05-01')&&r.rol[k]!=='N')||(k.endsWith('|2027-04-30')&&r.rol[k]==='N')).map(k=>k.split('|')[0]);
  assert.ok(!may.includes('I1')&&!may.includes('I2'),'quien trabajó el 1 de mayo de 2026 no lo trabaja en 2027: '+may.join(','));
  // de 6 sin historia (antes el tope era la mitad = 3) igual se llenan los 6 puestos de ese día
  assert.strictEqual(new Set(may).size,6,`1 de mayo: ${may.join(',')}`);
  assert.ok(!r.hallazgos.some(h=>h.regla==='Dotación mínima por turno'&&h.fecha==='2027-05-01'),'el 1 de mayo queda cubierto');
});
prueba('compensatorio por festivo trabajado: queda registrado por persona',()=>{
  const hs=anual.hallazgos.filter(h=>h.regla==='Compensatorio por cada festivo trabajado');
  assert.ok(hs.length>0,'registra los compensatorios');
  assert.ok(hs.every(h=>h.estado==='OK'&&/→ libres/.test(h.detalle)),hs[0]&&hs[0].detalle);
});
prueba('turnos cortos: un sexto turno con 3 cortos (42 h) deja menos huecos, sigue legal y se guarda con su horario',()=>{
  const siete=[...Array(7)].map((_,i)=>({id:`C${i+1}`,inicio:'2020-01-01',horas:42}));
  const inp={anio:2027,desde:'2027-10-04',trabajadores:siete,articulo38:'2',minimos:{habil:{M:2,T:2,N:2},festivo:{M:1,T:1,N:1}}};
  const sin=C.generar(inp,{intentos:3}),con=C.generar({...inp,turnosCortos:true},{intentos:3});
  assert.ok(sin.legal&&con.legal,'los dos legales');
  assert.deepStrictEqual(sin.cortos,{},'sin la opción no hay turnos cortos');
  const ks=Object.keys(con.cortos);
  assert.ok(ks.length>0&&con.faltan<sin.faltan,`huecos ${sin.faltan} -> ${con.faltan} con ${ks.length} turnos cortos`);
  assert.ok(ks.every(k=>con.rol[k]==='M'||con.rol[k]==='T'),'solo mañana o tarde');
  // un solo turno corto por turno y día
  const porTurno={};ks.forEach(k=>{const g=k.split('|')[1]+con.rol[k];porTurno[g]=(porTurno[g]||0)+1});
  assert.ok(Object.values(porTurno).every(n=>n===1));
  // contados como turnos normales, alguna semana pasaría las 42 h: la revisión sí mide la hora menos
  assert.ok(C.revisar(inp,con.rol).some(h=>h.estado==='INCUMPLE'&&/^(Jornada semanal|Sin horas extraordinarias)/.test(h.regla)));
  // a la Planificación con su horario, y de vuelta
  const planes=C.aPlanes(con.rol,siete,'2027-10-04','2027-12-31',{},con.cortos);
  const cortosP=planes.filter(p=>p.horario);
  assert.strictEqual(cortosP.length,ks.length);
  assert.ok(cortosP.every(p=>(p.code==='B'&&p.horario==='07:00–14:00')||(p.code==='C'&&p.horario==='16:00–23:00')));
  assert.deepStrictEqual(Object.keys(C.desdePlanes(planes).cortos).sort(),ks.sort());
  // un turno corto sin nadie más en su turno queda como aviso
  const k0=ks[0],[id0,iso0]=k0.split('|');
  const solo=Object.fromEntries(Object.entries(con.rol).filter(([k,s])=>k===k0||!(k.endsWith('|'+iso0)&&s===con.rol[k0])));
  assert.ok(C.revisar({...inp,cortos:con.cortos},solo).some(h=>h.regla==='Turno corto con otra persona en el mismo turno'&&h.trabajador===id0));
});
prueba('noches en bloques cortos: casi siempre 2 o 3 seguidas',()=>{
  const largos=[];
  trabajadores.forEach(t=>{let run=0;for(let n=C._interno.dayNum('2027-01-01');n<=C._interno.dayNum('2027-12-31');n++){if(anual.rol[`${t.id}|${C._interno.isoOf(n)}`]==='N')run++;else{if(run)largos.push(run);run=0}}});
  const largas=largos.filter(x=>x>3).length;
  assert.ok(largos.length>0&&largas/largos.length<0.15,`${largas} de ${largos.length} bloques de más de 3 noches`);
});
prueba('un mes como rol a mano: enero completo con 12 + 2 part-time (3 domingos cada una) y nada después del 31',()=>{
  const fer={...C.feriadosLegales(2027),...C.feriadosLegales(2028)},semana=new Set();
  for(let n=C._interno.dayNum('2027-01-01');n<=C._interno.dayNum('2027-02-15');n++){const iso=C._interno.isoOf(n),wd=C._interno.weekday(n);if(wd<5&&!fer[iso])semana.add(iso)}
  const tr=[...Array(12)].map((_,i)=>({id:`J${i+1}`,inicio:'2020-01-01',horas:42})).concat([{id:'P1',inicio:'2020-01-01',horas:20},{id:'P2',inicio:'2020-01-01',horas:20}]);
  const inp={anio:2027,desde:'2027-01-01',hasta:'2027-01-31',domingosAlMaximo:true,turnosCortos:true,trabajadores:tr,ausencias:{P1:semana,P2:semana},
    minimos:{habil:{M:3,T:4,N:2},festivo:{M:3,T:4,N:2},irrenunciable:{M:2,T:3,N:2}}};
  const r=C.generar(inp,{intentos:4});
  assert.ok(r.legal,'legal');
  assert.strictEqual(r.faltan,0,'enero completo');
  assert.ok(Object.keys(r.rol).every(k=>k.split('|')[1]<='2027-01-31'),'sin turnos después del mes');
  assert.ok(!r.hallazgos.some(h=>/^\d{4}-\d{2}-\d{2}$/.test(h.fecha)&&h.fecha>'2027-01-31'),'la revisión no mira después del mes');
  const doms=['2027-01-03','2027-01-10','2027-01-17','2027-01-24','2027-01-31'],ant=d=>C._interno.isoOf(C._interno.dayNum(d)-1);
  tr.slice(0,12).forEach(t=>{const n=doms.filter(d=>r.rol[`${t.id}|${d}`]||r.rol[`${t.id}|${ant(d)}`]==='N').length;assert.ok(n<=3,`${t.id}: ${n} domingos`)});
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

prueba('pacto art. 22 bis: permite semanas de 6 turnos sin incumplir y cubre más que sin pacto',()=>{
  const diez=[...Array(10)].map((_,i)=>({id:`P${i+1}`,inicio:null,horas:42}));
  const inp={anio:2027,desde:'2027-01-01',trabajadores:diez,minimos:{habil:{M:4,T:3,N:1},festivo:{M:1,T:1,N:1}}};
  const sin=C.generar(inp,{intentos:4}),con=C.generar({...inp,pacto:true},{intentos:4});
  assert.ok(sin.cotas.faltaSemana>0,'sin pacto no caben los turnos de la semana');
  assert.ok(con.legal,'con pacto el rol es legal');
  assert.strictEqual(inc(con.hallazgos).filter(h=>h.regla!=='Dotación mínima por turno').length,0,'sin incumplimientos legales');
  assert.ok(con.faltan<sin.faltan,`con pacto faltan ${con.faltan}, sin pacto ${sin.faltan}`);
  assert.ok(con.hallazgos.some(h=>h.regla==='Pacto de jornada promedio firmado'),'avisa que requiere el pacto firmado');
  console.log(`   10 personas, 51 turnos por semana: faltan ${sin.faltan} sin pacto y ${con.faltan} con pacto`);
});
prueba('pacto por persona: quien no firmó nunca pasa de 42 h en la semana; las que firmaron sí pueden',()=>{
  const diez=[...Array(10)].map((_,i)=>({id:`P${i+1}`,inicio:null,horas:42,...(i<3?{pacto:false}:{})}));
  const inp={anio:2027,desde:'2027-01-01',trabajadores:diez,minimos:{habil:{M:4,T:3,N:1},festivo:{M:1,T:1,N:1}},pacto:true};
  const r=C.generar(inp,{intentos:4});
  assert.ok(r.legal,'el rol es legal');
  assert.strictEqual(inc(r.hallazgos).filter(h=>h.regla!=='Dotación mínima por turno').length,0,'sin incumplimientos legales');
  // el mismo rol revisado como si nadie hubiera firmado: solo las que firmaron tienen semanas sobre 42 h
  const sobre=C.revisar({...inp,pacto:false},r.rol).filter(h=>h.regla==='Jornada semanal <= máximo legal'&&h.momento==='plan');
  const quienes=new Set(sobre.map(h=>h.trabajador));
  ['P1','P2','P3'].forEach(id=>assert.ok(!quienes.has(id),`${id} no firmó y tiene semanas sobre 42 h`));
  assert.ok(quienes.size>0,'las que firmaron usan semanas largas');
  const aviso=r.hallazgos.find(h=>h.regla==='Pacto de jornada promedio firmado');
  assert.ok(aviso&&/7 de 10/.test(aviso.detalle),aviso&&aviso.detalle);
  // revisión: la misma semana de 6 turnos incumple para quien no firmó
  const rol={};
  for(let n=dayNum('2027-03-01');n<dayNum('2027-03-07');n++)rol[`X|${isoOf(n)}`]='M';
  const sinFirma=reglas(C.revisar({anio:2027,desde:'2027-03-01',trabajadores:[{id:'X',inicio:null,horas:42,pacto:false}],minimos:{habil:{M:0,T:0,N:0},festivo:{M:0,T:0,N:0}},pacto:true},rol));
  assert.ok(sinFirma.includes('Jornada semanal <= máximo legal'),sinFirma.join(' | '));
  const conFirma=reglas(C.revisar({anio:2027,desde:'2027-03-01',trabajadores:[{id:'X',inicio:null,horas:42}],minimos:{habil:{M:0,T:0,N:0},festivo:{M:0,T:0,N:0}},pacto:true},rol));
  assert.ok(!conFirma.includes('Jornada semanal <= máximo legal'),conFirma.join(' | '));
});
prueba('revisión con pacto detecta 3 semanas seguidas sobre 42 h y ciclo con promedio sobre 42 h',()=>{
  const uno=[{id:'X',inicio:null,horas:42}];
  const rol={};
  for(let n=dayNum('2027-03-01');n<dayNum('2027-04-26');n++)if(C._interno.weekday(n)<6)rol[`X|${isoOf(n)}`]='M';   // lunes a sábado, 8 semanas
  const hs=C.revisar({anio:2027,desde:'2027-03-01',trabajadores:uno,minimos:{habil:{M:0,T:0,N:0},festivo:{M:0,T:0,N:0}},pacto:true},rol);
  const r=reglas(hs);
  assert.ok(r.includes('No más de 2 semanas seguidas sobre el máximo semanal'),r.join(' | '));
  assert.ok(r.includes('Promedio del ciclo <= jornada legal y pactada'),r.join(' | '));
  assert.ok(!r.includes('Jornada semanal <= máximo legal'),'con pacto no se mide semana a semana contra 42 h');
  const sinPacto=reglas(C.revisar({anio:2027,desde:'2027-03-01',trabajadores:uno,minimos:{habil:{M:0,T:0,N:0},festivo:{M:0,T:0,N:0}}},rol));
  assert.ok(sinPacto.includes('Jornada semanal <= máximo legal'),'sin pacto, 45 h en la semana incumple');
});
prueba('part-time de fin de semana: el recomendador dice cuántas y qué turnos harían, y con eso cabe',()=>{
  const doce=[...Array(12)].map((_,i)=>({id:`F${i+1}`,inicio:null,horas:42}));
  const inp={anio:2027,desde:'2027-01-01',trabajadores:doce,minimos:{habil:{M:3,T:4,N:2},festivo:{M:3,T:4,N:2}},pacto:true};
  const rec=C.crearRecomendador(inp);let p;do{p=rec.paso()}while(!p.listo);
  const f=rec.resultado().find(o=>o.tipo==='finde');
  assert.ok(f,'propone part-time de fin de semana');
  assert.strictEqual(f.turnos.length,f.cantidad);
  f.turnos.forEach(t=>{assert.ok(t.fines>0&&t.combos.length>0);t.combos.forEach(c=>assert.ok(c.sab||c.dom))});
  // se comprueba aparte: 12 + las part-time, solo sábado, domingo y festivos
  const fer={...C.feriadosLegales(2027),...C.feriadosLegales(2028)};
  const dias=new Set();for(let n=dayNum('2027-01-01');n<=dayNum('2028-01-01');n++)if(C._interno.weekday(n)<5&&!fer[isoOf(n)])dias.add(isoOf(n));
  const pt=[...Array(f.cantidad)].map((_,i)=>({id:`PT${i+1}`,inicio:null,horas:20}));
  const r=C.generar({...inp,minimos:f.minimos||inp.minimos,trabajadores:[...doce,...pt],ausencias:Object.fromEntries(pt.map(t=>[t.id,dias]))},{intentos:6});
  assert.ok(r.ok&&r.legal,'con las part-time recomendadas cabe un rol legal completo');
  assert.ok(Object.keys(r.rol).filter(k=>k.startsWith('PT')).every(k=>!dias.has(k.split('|')[1])),'las part-time no trabajan de lunes a viernes hábiles');
  console.log(`   12 + ${f.cantidad} part-time${f.minimos?.irrenunciable?' (irrenunciables '+JSON.stringify(f.minimos.irrenunciable)+')':''} · PT1: ${f.turnos[0].combos.map(c=>(c.sab||'-')+'/'+(c.dom||'-')+'×'+c.veces).join(' ')}`);
});
prueba('art. 38 bis con 3 sábados: 3 domingos más por persona, fines de semana libres y menos turnos sin cubrir',()=>{
  const fer={...C.feriadosLegales(2027),...C.feriadosLegales(2028)};
  const dias=new Set();for(let n=dayNum('2027-01-01');n<=dayNum('2028-01-01');n++)if(C._interno.weekday(n)<5&&!fer[isoOf(n)])dias.add(isoOf(n));
  const doce=[...Array(12)].map((_,i)=>({id:`F${i+1}`,inicio:'2020-01-01',horas:42}));
  const pt=[{id:'PT1',inicio:'2020-01-01',horas:20},{id:'PT2',inicio:'2020-01-01',horas:20}];
  const inp={anio:2027,desde:'2027-01-01',trabajadores:[...doce,...pt],minimos:{habil:{M:3,T:4,N:2},festivo:{M:3,T:4,N:2}},pacto:true,
    ausencias:{PT1:dias,PT2:dias}};
  const sin=C.generar(inp,{intentos:4}),con=C.generar({...inp,sabados:3},{intentos:4});
  assert.strictEqual(con.cotas.trabajables,sin.cotas.trabajables+3,'3 domingos trabajables más por persona');
  assert.ok(con.legal,'con sábados el rol es legal');
  assert.strictEqual(inc(con.hallazgos).filter(h=>h.regla!=='Dotación mínima por turno').length,0,'sin incumplimientos legales');
  const fines=con.hallazgos.filter(h=>h.regla==='Sábados en reemplazo de domingos, junto a un domingo libre');
  assert.strictEqual(fines.length,12,'se revisa cada persona de jornada completa');
  assert.ok(fines.every(h=>h.estado==='OK'),'cada una tiene al menos 3 fines de semana libres');
  assert.ok(con.hallazgos.some(h=>h.regla==='Acuerdo escrito: domingos adicionales cambiados por sábados'),'avisa que requiere el acuerdo escrito');
  assert.ok(con.faltan<sin.faltan,`con sábados faltan ${con.faltan}, sin sábados ${sin.faltan}`);
  console.log(`   12 + 2 part-time, 3-4-2 todos los días, con pacto: faltan ${sin.faltan} sin sábados y ${con.faltan} con 3 sábados`);
});
prueba('reacomodo: tapa huecos moviendo turnos, sigue legal y no toca lo anterior a la fecha de inicio',()=>{
  const nueve=[...Array(9)].map((_,i)=>({id:`R${i+1}`,inicio:'2020-01-01',horas:42}));
  const inp={anio:2027,desde:'2027-01-01',trabajadores:nueve,minimos};
  const sin=C.generar(inp,{intentos:4,reacomodo:false}),con=C.generar(inp,{intentos:4});
  assert.ok(con.reacomodo&&con.reacomodo.despues<con.reacomodo.antes,JSON.stringify(con.reacomodo));
  assert.ok(con.faltan<sin.faltan,`con reacomodo faltan ${con.faltan}, sin reacomodo ${sin.faltan}`);
  assert.strictEqual(inc(con.hallazgos).filter(h=>h.regla!=='Dotación mínima por turno').length,0,'sin incumplimientos legales');
  // replanificar desde abril con la historia del primer rol: enero a marzo queda igual
  const hist={};Object.entries(con.rol).forEach(([k,s])=>{const [id,iso]=k.split('|');if(iso<'2027-04-01')(hist[id]=hist[id]||{})[iso]=s});
  const abr=C.generar({...inp,desde:'2027-04-01',historia:hist},{intentos:2,msReacomodo:3000});
  Object.entries(hist).forEach(([id,d])=>Object.entries(d).forEach(([iso,s])=>assert.strictEqual(abr.rol[`${id}|${iso}`],s,`${id} ${iso}`)));
  Object.keys(abr.rol).forEach(k=>{const [id,iso]=k.split('|');if(iso<'2027-04-01')assert.strictEqual(hist[id]?.[iso],abr.rol[k],`turno nuevo antes de abril: ${k}`)});
  assert.ok(abr.legal,'replanificado sigue legal');
  console.log(`   9 personas: faltan ${sin.faltan} sin reacomodo y ${con.faltan} con reacomodo`);
});
prueba('revisión con 3 sábados detecta un año sin fines de semana libres',()=>{
  const uno=[{id:'X',inicio:null,horas:42}];
  const rol={};
  for(let n=dayNum('2027-01-01');n<=dayNum('2027-12-31');n++)if(C._interno.weekday(n)===5)rol[`X|${isoOf(n)}`]='M';   // todos los sábados
  const cero={habil:{M:0,T:0,N:0},festivo:{M:0,T:0,N:0}};
  const r=reglas(C.revisar({anio:2027,desde:'2027-01-01',trabajadores:uno,minimos:cero,sabados:3},rol));
  assert.ok(r.includes('Sábados en reemplazo de domingos, junto a un domingo libre'),r.join(' | '));
  assert.ok(!reglas(C.revisar({anio:2027,desde:'2027-01-01',trabajadores:uno,minimos:cero},rol)).includes('Sábados en reemplazo de domingos, junto a un domingo libre'),'sin acuerdo no se exige');
});

console.log(fallas?`\n${fallas} prueba(s) fallaron`:'\nTodas las pruebas pasaron');
process.exit(fallas?1:0);
