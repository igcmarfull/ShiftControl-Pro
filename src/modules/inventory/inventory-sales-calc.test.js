// Pruebas de las ventas por período: node src/modules/inventory/inventory-sales-calc.test.js
const assert=require('assert');
const C=require('./inventory-sales-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

const head=t=>[['Informe de Ventas por Articulos 20-12-2026'],[t],['Tienda','Fecha contable','Código','Descripción','Cantidad']];

ok('lee el período de la cabecera del informe',()=>{
  const p=C.period(head('Informe de Ventas por Articulos |  Tienda : 0001 - Estación Demo Periodo desde : 371 - 1(19/12/26 22:56 >> 20/12/26 17:04) Periodo hasta : 371 - 1(19/12/26 22:56 >> 20/12/26 17:04) Depto : [ Departamento | Indistinto] Usuario solicito : Usuario Demo'));
  assert.deepStrictEqual(p,{key:'2026-12-19T22:56/2026-12-20T17:04',label:'371 - 1',from:'2026-12-19T22:56',to:'2026-12-20T17:04',periods:1});
});
ok('un archivo con varios períodos va desde el inicio del primero hasta el fin del último',()=>{
  const p=C.period(head('Periodo desde : 365 - 1(13/12/26 22:58 >> 14/12/26 22:57) Periodo hasta : 371 - 1(19/12/26 22:56 >> 20/12/26 22:59)'));
  assert.strictEqual(p.key,'2026-12-13T22:58/2026-12-20T22:59');
  assert.strictEqual(p.label,'365 - 1 a 371 - 1');
  assert.strictEqual(p.periods,2);
});
ok('sin período en la cabecera devuelve null (se importa como antes)',()=>{
  assert.strictEqual(C.period(head('Informe de Ventas por Articulos')),null);
  assert.strictEqual(C.period([]),null);
  assert.strictEqual(C.period(head('Periodo desde : 9(20/12/26 10:00 >> 19/12/26 10:00)')),null);
});

const A='2026-12-17T22:56/2026-12-18T22:58',B='2026-12-18T22:58/2026-12-19T22:58',B1='2026-12-18T22:58/2026-12-19T15:04';
ok('relación entre períodos',()=>{
  assert.strictEqual(C.rel(A,A),'same');
  assert.strictEqual(C.rel('',A),'legacy');
  assert.strictEqual(C.rel(A,''),'cross');
  assert.strictEqual(C.rel(A,B),'apart');
  assert.strictEqual(C.rel(B1,B),'extends');
  assert.strictEqual(C.rel(B,B1),'inside');
  assert.strictEqual(C.rel(A,'2026-12-17T22:56/2026-12-19T22:58'),'extends');
  assert.strictEqual(C.rel(B,'2026-12-17T22:56/2026-12-19T22:58'),'cross');
});
ok('dos períodos del mismo día se suman aparte',()=>{
  assert.strictEqual(C.classify({qty:1,period:B},[{period:A,qty:5}],'stock').status,'new');
  assert.strictEqual(C.classify({qty:1,period:B},[{period:A,qty:5}],'coffee').status,'new');
});
ok('el mismo período otra vez ya estaba',()=>{
  assert.strictEqual(C.classify({qty:5,period:A},[{period:A,qty:5}],'stock').status,'already');
});
ok('el período cerrado descuenta solo lo que faltaba del abierto',()=>{
  const r=C.classify({qty:8,period:B},[{period:B1,qty:3}],'stock');
  assert.strictEqual(r.status,'more');assert.strictEqual(r.diff,5);
  assert.strictEqual(C.classify({qty:3,period:B1},[{period:B,qty:8}],'stock').status,'already');
});
ok('una fila de antes del cambio: con más unidades descuenta la diferencia, con menos no se toca',()=>{
  assert.deepStrictEqual(C.classify({qty:4,period:A},[{period:'',qty:2}],'stock').diff,2);
  assert.strictEqual(C.classify({qty:1,period:A},[{period:'',qty:2}],'stock').status,'changed');
  assert.strictEqual(C.classify({qty:1,period:A},[{period:'',qty:2}],'coffee').status,'less');
});
ok('sin período sigue la regla de antes',()=>{
  assert.strictEqual(C.classify({qty:4,period:''},[{period:'',qty:2}],'stock').status,'changed');
  assert.strictEqual(C.classify({qty:4,period:''},[{period:'',qty:2}],'coffee').status,'more');
  assert.strictEqual(C.classify({qty:4,period:''},[],'stock').status,'new');
  assert.strictEqual(C.classify({qty:4,period:''},[{period:A,qty:4}],'stock').status,'overlap');
});
ok('un archivo que junta períodos ya subidos no se aplica',()=>{
  assert.strictEqual(C.classify({qty:6,period:'2026-12-17T22:56/2026-12-19T22:58'},[{period:A,qty:5},{period:B,qty:1}],'stock').status,'overlap');
});

const INVS=[{id:'t',code:'tienda'},{id:'c',code:'cigarrillos'},{id:'l',code:'lubricantes'}];
ok('propone inventario y categoría para crear un producto del POS',()=>{
  assert.deepStrictEqual(C.guess('LUCKY STRIKE RED HL 20',INVS),{inventoryId:'c',category:''});
  assert.deepStrictEqual(C.guess('ACEITE MOTOR 10W-40 1LT',INVS),{inventoryId:'l',category:''});
  assert.deepStrictEqual(C.guess('RED BULL TRADICIONAL LATA 473ML',INVS),{inventoryId:'t',category:'Energéticas'});
  assert.deepStrictEqual(C.guess('HOT DOG SALSA',INVS),{inventoryId:'t',category:'Hot dog'});
  assert.deepStrictEqual(C.guess('COCA COLA PET 1.5LT',INVS),{inventoryId:'t',category:'Bebidas'});
  assert.deepStrictEqual(C.guess('COCA COLA PET 1.5LT',[{id:'c',code:'cigarrillos'}]),{inventoryId:'c',category:''});
  assert.deepStrictEqual(C.guess('VUSE MINT ICE 1KT',INVS),{inventoryId:'c',category:''});
  assert.deepStrictEqual(C.guess('X',[]),{inventoryId:null,category:''});
});

ok('propone la categoría por el nombre, en orden',()=>{
  const cat=name=>C.guess(name,INVS,['bakery','Helados']).category;
  assert.strictEqual(cat('MUFFIN CHOCO BOMB PANAMAR'),'bakery'); // usa como está escrita en el catálogo
  assert.strictEqual(cat('HELADO MEGA COOKIESCREAM 90ML'),'Helados');
  assert.strictEqual(cat('CHOCOLATE SAHNE NUSS 30GR'),'Dulces');
  assert.strictEqual(cat('CARAMELO MM PEANUT 48GR'),'Dulces');
  assert.strictEqual(cat('GALLETA TRITON CHOCOLATE MCKAY 116GR'),'Snacks');
  assert.strictEqual(cat('PAPAS FRITAS AMERICANAS LAYS 100GR'),'Snacks');
  assert.strictEqual(cat('VITAL SIN GAS PET 600ML'),'Bebidas');
  assert.strictEqual(cat('VITAMIN WATER ENERGY PET 500ML'),'Bebidas');
  assert.strictEqual(cat('MONSTER ULTRA LATA 473ML'),'Energéticas');
  assert.strictEqual(cat('SAND JAMON QUESO PREMIUM DAILY FRESH'),'bakery');
  assert.strictEqual(cat('HIELO FIESTA 2KG'),'Hielo');
  assert.strictEqual(cat('ENCENDEDOR BIC J6'),'Accesorios');
  assert.strictEqual(cat('PRODUCTO RARO'),'');
});
ok('los vasos de café se marcan como café de máquina',()=>{
  assert.deepStrictEqual(C.guess('MARLEY LATTE 9OZ',INVS),{inventoryId:'t',category:'',coffee:true});
  assert.strictEqual(C.guess('NESCAFE RTD LATTE LATA 240ML',INVS).coffee,undefined);
});

console.log(`${n} PASS`);
