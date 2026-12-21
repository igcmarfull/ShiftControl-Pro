// Pruebas del lector de iTam, Brink's, Aramco y Klap. Sin dependencias: node src/modules/cash-control/cash-import.test.js
'use strict';
const assert=require('assert');
const zlib=require('zlib');
const I=require('./cash-import.js');
const F=require('./cash-fixtures.js');
let n=0;const queue=[];
const ok=(name,fn)=>queue.push([name,fn]);

/* ------------------------------------------------------------------ montos y fechas */
ok('lee montos en pesos chilenos',()=>{
  assert.strictEqual(I.toMoney('$1.085.199'),1085199);
  assert.strictEqual(I.toMoney('-$5.000'),-5000);
  assert.strictEqual(I.toMoney('($2.500)'),-2500);
  assert.strictEqual(I.toMoney(720000),720000);
  assert.strictEqual(I.toMoney('$0'),0);
});
ok('lee fechas como número de serie de Excel en hora local',()=>{
  const r=I.toLocalDateTime(F.serial('2026-12-09','23:04:46'));
  assert.strictEqual(r.date,'2026-12-09');assert.strictEqual(r.time,'23:04:46');
});
ok('lee fechas escritas como texto dd-mm-aaaa',()=>{
  const r=I.toLocalDateTime('09-12-2026 07:15:00');
  assert.strictEqual(r.date,'2026-12-09');assert.strictEqual(r.time,'07:15:00');
});
ok('normaliza el RUT como lo trae Brink\'s (sin puntos, guion ni cero inicial)',()=>{
  assert.strictEqual(I.normRut('11.111.111-1'),'111111111');
  assert.strictEqual(I.normRut('012345678'),'12345678');
  assert.strictEqual(I.normRut('10.000.009-k'),'10000009K');
});

/* ------------------------------------------------------------------ iTam */
ok('iTam: suma el efectivo esperado de referencia',()=>{
  const r=I.parseItam(F.itamRows());
  assert.strictEqual(r.ok,true,r.error);
  assert.strictEqual(r.cashTotal,F.totals.itamCash);
  assert.strictEqual(r.workers.length,11);
  assert.strictEqual(r.closure,'359-1');
});
ok('iTam: conserva los demás medios de pago para el análisis',()=>{
  const r=I.parseItam(F.itamRows());
  assert.ok(r.byMethod['Visa Electron']>0);assert.ok(r.byMethod.Flota>0);assert.ok(r.byMethod.AramcoApp>0);
  const ana=r.workers.find(w=>w.worker==='Ana Lucía Rojas Pérez');
  assert.strictEqual(ana.cash,1100000);assert.ok(ana.methods['Visa Electron']);
});
ok('iTam: rechaza un archivo que no es el reporte de conciliaciones',()=>{
  const r=I.parseItam([['Otro reporte'],[null,'X','Efectivo','$0']]);
  assert.strictEqual(r.ok,false);
});
ok('iTam: rechaza una trabajadora con el mismo medio de pago repetido',()=>{
  const rows=F.itamRows();rows.push(rows[1].slice());
  const r=I.parseItam(rows);
  assert.strictEqual(r.ok,false);
});

ok('iTam: «PES Autoservicio» es el autoservicio, no una persona',()=>{
  const rows=F.itamRows();
  rows.splice(4,0,[null,'PES Autoservicio','PES','$0','$0','$437','$0','$437','$0','$0','$0']);
  const r=I.parseItam(rows);
  assert.strictEqual(r.ok,true,r.error);
  assert.strictEqual(r.workers.length,11,'PES no cuenta como trabajadora');
  assert.strictEqual(r.selfTotal,437);
  assert.strictEqual(r.byMethod.PES,437);
  assert.strictEqual(r.cashTotal,F.totals.itamCash);
  assert.ok(!r.warnings.some(w=>/PES/.test(w)),r.warnings.join());
  assert.ok(r.lines.find(l=>l.method==='PES').self);
  assert.ok(I.isSelfService('PES Autoservicio','PES')&&I.isSelfService('Otra','pes')&&!I.isSelfService('Ana','Efectivo'));
});

/* ------------------------------------------------------------------ Brink's */
ok('Brink\'s: lee las 25 transacciones y el total certificado',()=>{
  const r=I.parseBrinks(F.brinksRows());
  assert.strictEqual(r.ok,true,r.error);
  assert.strictEqual(r.txs.length,25);
  assert.strictEqual(r.total,F.totals.brinks);
  assert.strictEqual(r.from,'2026-12-09');assert.strictEqual(r.to,'2026-12-09');
});
ok('Brink\'s: distingue hora del depósito, fecha de abono y fecha Brink\'s',()=>{
  const t=I.parseBrinks(F.brinksRows()).txs.find(x=>x.amount===50000);
  assert.ok(t.startedAt.startsWith('2026-12-09T23:04'));
  assert.strictEqual(t.depositDate,'2026-12-10');          // abono del día siguiente
  assert.ok(t.brinksAt>t.startedAt);
});
ok('Brink\'s: no guarda banco ni cuenta',()=>{
  const t=I.parseBrinks(F.brinksRows()).txs[0];
  assert.ok(!('bank' in t)&&!('account' in t)&&!JSON.stringify(t).includes('BANCO DE PRUEBA'));
});
ok('Brink\'s: una transacción repetida dentro del archivo se cuenta una vez y avisa',()=>{
  const rows=F.brinksRows();rows.push(rows[5].slice());
  const r=I.parseBrinks(rows);
  assert.strictEqual(r.ok,true);assert.strictEqual(r.txs.length,25);assert.strictEqual(r.total,F.totals.brinks);
  assert.ok(r.warnings.length>=1);
});
ok('Brink\'s: rechaza un archivo sin la columna ID Transacción',()=>{
  const rows=F.brinksRows();rows[0]=rows[0].map(h=>h==='ID Transacción'?'Otra':h);
  assert.strictEqual(I.parseBrinks(rows).ok,false);
});
ok('Brink\'s: rechaza una fila sin monto',()=>{
  const rows=F.brinksRows();rows[3]=rows[3].slice();rows[3][6]=null;
  assert.strictEqual(I.parseBrinks(rows).ok,false);
});

ok('Brink\'s: fecha de abono 01-01-1900 (valor 2): importa la transacción sin abono y avisa',()=>{
  const rows=F.brinksRows();rows[4]=rows[4].slice();rows[4][8]=2;
  const r=I.parseBrinks(rows);
  assert.strictEqual(r.ok,true);assert.strictEqual(r.txs.length,25);assert.strictEqual(r.total,F.totals.brinks);
  const t=r.txs.find(x=>x.txId===rows[4][3]);
  assert.strictEqual(t.depositDate,null);assert.ok(t.startedAt);
  assert.ok(r.warnings.some(w=>w.includes('Fila 5')&&w.includes('abono')));
});
ok('Brink\'s: sin fecha de inicio rechaza el archivo (fija jornada y turno)',()=>{
  const rows=F.brinksRows();rows[4]=rows[4].slice();rows[4][9]=2;
  const r=I.parseBrinks(rows);
  assert.strictEqual(r.ok,false);assert.ok(r.error.includes('Fila 5')&&r.error.includes('inicio'));
});

/* ------------------------------------------------------------------ identificación de personas */
function attribute(aliases){
  const r=I.parseBrinks(F.brinksRows());let identified=0,unattributed=0;const suggestions={};
  r.txs.forEach(t=>{
    const m=I.matchPerson({source:'brinks',name:t.userName,rut:t.userId},F.people,aliases);
    if(m.employeeId)identified+=t.amount;else{unattributed+=t.amount;if(m.suggestions?.length)suggestions[t.userName]=m.suggestions}
  });
  return {identified,unattributed,suggestions};
}
ok('con la equivalencia confirmada se reproducen los totales de referencia',()=>{
  const a=attribute(F.aliases);
  assert.strictEqual(a.identified,F.totals.identified);
  assert.strictEqual(a.unattributed,F.totals.unattributed);
  assert.strictEqual(F.totals.itamCash-a.identified,F.totals.preliminary);
});
ok('sin la equivalencia, el nombre parcial queda como sugerencia y no se fusiona',()=>{
  const a=attribute([]);
  assert.strictEqual(a.identified,F.totals.identified-920000);
  assert.deepStrictEqual(a.suggestions['CARLA MUÑOZ VERA'],['e02']);
});
ok('identifica por RUT aunque el nombre difiera',()=>{
  const m=I.matchPerson({source:'brinks',name:'OTRO NOMBRE',rut:'111111111'},F.people,[]);
  assert.deepStrictEqual(m,{employeeId:'e01',how:'rut'});
});
ok('identifica por nombre exacto sin importar tildes ni mayúsculas',()=>{
  const m=I.matchPerson({source:'itam',name:'PAULA ANDREA NUNEZ SOTO'},F.people,[]);
  assert.strictEqual(m.employeeId,'e05');assert.strictEqual(m.how,'nombre');
});
ok('un nombre de dos palabras no se sugiere (similitud dudosa)',()=>{
  const m=I.matchPerson({source:'itam',name:'Carla Vera'},F.people,[]);
  assert.strictEqual(m.employeeId,null);assert.deepStrictEqual(m.suggestions,[]);
});
ok('nombre y apellido paterno de la ficha se sugieren (sin unir) para el nombre completo de iTam',()=>{
  const people=[...F.people,{id:'t1',name:'Olga Tapia'},{id:'t2',name:'Rosa Pinto'}];
  let m=I.matchPerson({source:'itam',name:'Olga Paz Tapia Soto'},people,[]);
  assert.strictEqual(m.employeeId,null);assert.deepStrictEqual(m.suggestions,['t1']);
  m=I.matchPerson({source:'itam',name:'Rosa de las Nieves Pinto Ríos'},people,[]);
  assert.strictEqual(m.employeeId,null);assert.deepStrictEqual(m.suggestions,['t2']);
  m=I.matchPerson({source:'itam',name:'Olga Soto'},people,[]);
  assert.deepStrictEqual(m.suggestions,[]);
});
ok('dos personas con el mismo nombre no se resuelven solas',()=>{
  const people=[...F.people,{id:'e99',name:'Elena Ruiz Campos'}];
  const m=I.matchPerson({source:'itam',name:'Elena Ruiz Campos'},people,[]);
  assert.strictEqual(m.employeeId,null);assert.deepStrictEqual(m.suggestions.sort(),['e04','e99']);
});
ok('los usuarios que no son atendedoras quedan por atribuir',()=>{
  F.nonStaff.forEach(id=>assert.strictEqual(I.matchPerson({source:'brinks',name:'x y z',rut:id},F.people,F.aliases).employeeId,null));
});

/* ------------------------------------------------------------------ lector xlsx propio */
// ZIP con descriptores de datos (bit 3) y una entrada sin comprimir, como el archivo real de Brink's.
function crc32(buf){let c,crc=0xFFFFFFFF;for(const b of buf){c=(crc^b)&0xFF;for(let k=0;k<8;k++)c=c&1?(c>>>1)^0xEDB88320:c>>>1;crc=(crc>>>8)^c}return (crc^0xFFFFFFFF)>>>0}
function makeZip(files){
  const locals=[],centrals=[];let offset=0;
  files.forEach(([name,text,store])=>{
    const data=Buffer.from(text,'utf8'),comp=store?data:zlib.deflateRawSync(data),nameBuf=Buffer.from(name),crc=crc32(data);
    const lh=Buffer.alloc(30);lh.writeUInt32LE(0x04034b50,0);lh.writeUInt16LE(20,4);lh.writeUInt16LE(8,6);lh.writeUInt16LE(store?0:8,8);
    lh.writeUInt16LE(nameBuf.length,26);                    // crc y tamaños en cero: van en el descriptor
    const dd=Buffer.alloc(16);dd.writeUInt32LE(0x08074b50,0);dd.writeUInt32LE(crc,4);dd.writeUInt32LE(comp.length,8);dd.writeUInt32LE(data.length,12);
    const ch=Buffer.alloc(46);ch.writeUInt32LE(0x02014b50,0);ch.writeUInt16LE(20,4);ch.writeUInt16LE(20,6);ch.writeUInt16LE(8,8);ch.writeUInt16LE(store?0:8,10);
    ch.writeUInt32LE(crc,16);ch.writeUInt32LE(comp.length,20);ch.writeUInt32LE(data.length,24);ch.writeUInt16LE(nameBuf.length,28);ch.writeUInt32LE(offset,42);
    locals.push(lh,nameBuf,comp,dd);centrals.push(ch,nameBuf);offset+=30+nameBuf.length+comp.length+16;
  });
  const cd=Buffer.concat(centrals),eo=Buffer.alloc(22);
  eo.writeUInt32LE(0x06054b50,0);eo.writeUInt16LE(files.length,8);eo.writeUInt16LE(files.length,10);eo.writeUInt32LE(cd.length,12);eo.writeUInt32LE(offset,16);
  const out=Buffer.concat([...locals,cd,eo]);return out.buffer.slice(out.byteOffset,out.byteOffset+out.length);
}
const NS='xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const xlsxFiles=[
  ['[Content_Types].xml','<?xml version="1.0"?><Types/>',true],
  ['xl/workbook.xml',`<x:workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><x:sheets><x:sheet name="Hoja" sheetId="1" r:id="rId9"/></x:sheets></x:workbook>`],
  ['xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="rId9" Type="worksheet" Target="worksheets/datos.xml"/></Relationships>'],
  ['xl/sharedStrings.xml','<sst><si><t>Monto</t></si><si><r><t>Ana </t></r><r><t>&amp; Cía</t></r></si></sst>'],
  ['xl/worksheets/datos.xml',`<x:worksheet ${NS}><x:sheetData>
    <x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="C1" t="inlineStr"><x:is><x:t>Inicio</x:t></x:is></x:c></x:row>
    <x:row r="3"><x:c r="A3"><x:v>720000</x:v></x:c><x:c r="B3" t="s"><x:v>1</x:v></x:c><x:c r="C3"><x:v>46365.5</x:v></x:c><x:c r="D3" t="b"><x:v>1</x:v></x:c></x:row>
  </x:sheetData></x:worksheet>`]
];
ok('lee un xlsx con descriptores de datos, entrada sin comprimir y etiquetas con prefijo',async()=>{
  const rows=await I.readXlsxRows(makeZip(xlsxFiles));
  assert.strictEqual(rows[0][0],'Monto');assert.strictEqual(rows[0][2],'Inicio');
  const r3=rows.find(r=>r&&r[0]===720000);
  assert.ok(r3,'fila 3');assert.strictEqual(r3[1],'Ana & Cía');assert.strictEqual(r3[2],46365.5);assert.strictEqual(r3[3],true);
});
ok('rechaza un archivo que no es zip',async()=>{
  await assert.rejects(()=>I.readXlsxRows(new Uint8Array([1,2,3,4,5]).buffer));
});

/* ------------------------------------------------------------------ Aramco */
ok('lee el resumen de estación de Aramco y deja fuera la fila de totales',()=>{
  const r=I.parseAramco(F.aramcoRows());
  assert.strictEqual(r.ok,true,r.error);
  assert.strictEqual(r.days.length,6);
  assert.deepStrictEqual([r.from,r.to],['2026-12-01','2026-12-06']);
  assert.strictEqual(r.local,'CH0000 - ESTACIÓN DEMO');
  const d4=r.days.find(d=>d.day==='2026-12-04');
  assert.deepStrictEqual([d4.venta_efectivo,d4.efectivo_depositado,d4.pago_itam,d4.deuda_efectivo,d4.open],[6997000,6500000,0,497000,false]);
});
ok('un día con venta consignada 0 queda abierto y no cuenta en la deuda',()=>{
  const r=I.parseAramco(F.aramcoRows());
  assert.strictEqual(r.days.find(d=>d.day==='2026-12-06').open,true);
  assert.deepStrictEqual(r.totals,{deuda:96000,preliminar:0,pago:391500,depositado:38400000,closed:5,open:1});
  assert.ok(r.warnings.some(w=>/06-12-2026: Aramco todavía no cierra/.test(w)));
  assert.strictEqual(r.warnings.length,1);
});
ok('avisa si las cifras de Aramco no cuadran entre sí',()=>{
  const rows=F.aramcoRows();rows[2][9]+=1000;
  const r=I.parseAramco(rows);
  assert.strictEqual(r.ok,true);
  assert.ok(r.warnings.some(w=>/^02-12-2026: la deuda no es/.test(w)));
});
ok('lee fechas como número de serie de Excel y montos con formato',()=>{
  const rows=F.aramcoRows();rows[1][0]=F.serial('2026-12-01','00:00:00');rows[1][6]='$6.800.000';
  const r=I.parseAramco(rows);
  assert.strictEqual(r.ok,true,r.error);
  assert.strictEqual(r.days[0].day,'2026-12-01');assert.strictEqual(r.days[0].efectivo_depositado,6800000);
});
ok('lee el resumen con detalle por medio de pago con las mismas cifras que el simple',()=>{
  const a=I.parseAramco(F.aramcoRows()),b=I.parseAramco(F.aramcoDetailRows());
  assert.strictEqual(b.ok,true,b.error);assert.strictEqual(b.format,'detalle');assert.strictEqual(a.format,'simple');
  assert.strictEqual(b.days.length,6,'el 07 sin datos no se guarda');
  const k=['venta_consignada','venta_electronica','propina_vuelto','venta_efectivo','efectivo_depositado','ingresos_manuales','pago_itam','deuda_efectivo'];
  for(const d of a.days.filter(x=>!x.open)){const e=b.days.find(x=>x.day===d.day);k.forEach(c=>assert.strictEqual(e[c],d[c],`${d.day} ${c}`))}
  assert.deepStrictEqual(b.warnings.filter(w=>!/todavía no cierra/.test(w)),[]);
});
ok('con detalle, un día sin cerrar trae deuda preliminar que no se suma',()=>{
  const r=I.parseAramco(F.aramcoDetailRows()),d6=r.days.find(d=>d.day==='2026-12-06');
  assert.deepStrictEqual([d6.open,d6.preliminar,d6.venta_efectivo,d6.deuda_efectivo],[true,true,6199500,999500]);
  assert.strictEqual(r.totals.deuda,96000);assert.strictEqual(r.totals.preliminar,999500);
  assert.ok(r.warnings.some(w=>/06-12-2026: Aramco todavía no cierra ese día \(sin venta consignada\)\. Su deuda se muestra como preliminar/.test(w)));
});
ok('con detalle, avisa si la venta total no es la suma de los medios',()=>{
  const rows=F.aramcoDetailRows();rows[2][2]+=700;
  assert.ok(I.parseAramco(rows).warnings.some(w=>/^02-12-2026: la venta total no es la suma/.test(w)));
  const rows2=F.aramcoDetailRows().map(r=>r.slice());rows2[0][4]='Otra';
  assert.match(I.parseAramco(rows2).error,/No parece un resumen|faltan columnas/);
});
ok('rechaza otro archivo, columnas faltantes, días repetidos, fechas y montos ilegibles y varios locales',()=>{
  assert.match(I.parseAramco(F.itamRows()).error,/No parece un resumen de estación/);
  let rows=F.aramcoRows().map(r=>r.slice());rows[0][8]='Otra';assert.match(I.parseAramco(rows).error,/faltan columnas: pago itam/);
  rows=F.aramcoRows();rows[3][0]=rows[2][0];assert.match(I.parseAramco(rows).error,/Fila 4: el día 02-12-2026 aparece dos veces/);
  rows=F.aramcoRows();rows[2][0]='ayer';assert.match(I.parseAramco(rows).error,/Fila 3: la fecha «ayer»/);
  rows=F.aramcoRows();rows[2][6]='seis millones';assert.match(I.parseAramco(rows).error,/Fila 3: el monto de «efectivo depositado»/);
  rows=F.aramcoRows();rows[2][1]='CH0001 - OTRA';assert.match(I.parseAramco(rows).error,/más de un local/);
  assert.match(I.parseAramco([F.aramcoRows()[0],[null,null,1,2,3,4,5,6,7,8]]).error,/no trae días/);
  assert.strictEqual(I.parseAramco([]).ok,false);
});

ok('el formato con detalle guarda venta total, efectivo de la estación y cada medio de pago',()=>{
  const r=I.parseAramco(F.aramcoDetailRows()),d=r.days.find(x=>x.day==='2026-12-01');
  assert.deepStrictEqual(Object.keys(d.medios),['efectivo','app-aramco','klap']);
  assert.strictEqual(d.medios.klap.venta,11700000);assert.strictEqual(d.medios['app-aramco'].venta,1300000);
  assert.strictEqual(d.venta_efectivo_pos+d.medios.klap.venta+d.medios['app-aramco'].venta,d.venta_total);
  assert.strictEqual(d.diferencia_consignada,-500);
  assert.ok(JSON.stringify(d.medios).length<4000);
  assert.strictEqual(I.parseAramco(F.aramcoRows()).days[0].medios,undefined);
});

/* ------------------------------------------------------------------ Klap */
ok('lee CSV con «;», comillas y BOM',()=>{
  assert.deepStrictEqual(I.parseCsv('﻿a;b\r\n"x;1";"di ""hola"""\r\n\r\n'),[['a','b'],['x;1','di "hola"']]);
  assert.deepStrictEqual(I.parseCsv('a,b\n1,2'),[['a','b'],['1','2']]);
});
ok('lee la liquidación Klap y descarta los datos sensibles',()=>{
  const r=I.parseKlap(I.parseCsv(F.klapCsv()));
  assert.ok(r.ok,r.error);
  assert.strictEqual(r.txs.length,4);assert.strictEqual(r.from,'2026-12-08');assert.strictEqual(r.to,'2026-12-09');
  assert.deepStrictEqual(r.totals,{n:4,sale:50700,total:50700,commission:627,paid:50073});
  assert.deepStrictEqual(r.txs[1],{code:'90000000002',terminal:'9999999',branch_code:'100',sale_date:'2026-12-08',liquidation_date:'2026-12-09',
    liquidation_number:'5000001',payment_date:'2026-12-09',tx_type:'VENTA CREDITO',installments:0,sale:25500,tip:0,total:25500,
    commission:408,paid:25092,brand:'MASTERCARD',issuer:'EMISOR DEMO'});
  const all=JSON.stringify(r);
  for(const x of ['11111111','TITULAR','555000111','example.invalid','4321','AUT001','BANCO DEMO','COMERCIO DEMO','TIENDA DEMO'])
    assert.ok(!all.includes(x),x);
  assert.deepStrictEqual(r.warnings,[]);
});
ok('la liquidación Klap avisa o rechaza lo que no cuadra',()=>{
  const rows=I.parseCsv(F.klapCsv());
  let x=rows.map(r=>r.slice());x[1][16]='11000';assert.match(I.parseKlap(x).warnings[0],/90000000001: lo pagado no es total − comisión/);
  x=rows.map(r=>r.slice());x[2][7]=x[1][7];assert.match(I.parseKlap(x).error,/Fila 3: la transacción 90000000001 viene dos veces/);
  x=rows.map(r=>r.slice());x[1][6]='ayer';assert.match(I.parseKlap(x).error,/Fila 2: la fecha «ayer»/);
  x=rows.map(r=>r.slice());x[1][14]='mucho';assert.match(I.parseKlap(x).error,/Fila 2: el monto de «total»/);
  x=rows.map(r=>r.slice());x[0][16]='otra';assert.match(I.parseKlap(x).error,/faltan columnas: monto pagado/);
  assert.match(I.parseKlap([['a','b']]).error,/No parece una liquidación de Klap/);
  assert.match(I.parseKlap([rows[0]]).error,/no trae transacciones/);
});

(async()=>{
  for(const [name,fn] of queue){
    try{await fn();n++;console.log('PASS',name)}
    catch(e){console.log('FAIL',name);console.log(e);process.exitCode=1}
  }
  console.log(`${n}/${queue.length} pruebas OK`);
})();
