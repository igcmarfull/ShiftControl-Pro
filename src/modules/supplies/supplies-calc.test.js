// Pruebas de insumos: node src/modules/supplies/supplies-calc.test.js
const assert=require('assert');
const C=require('./supplies-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};
const st=()=>({items:[
  {id:'v',name:'Vasos 12 oz',unit:'paquetes',stock:1,min:2,buy:5,cost:3500,supplier:'Distribuidora Demo'},
  {id:'c',name:'Café en grano',unit:'kilos',stock:0,min:2},
  {id:'s',name:'Servilletas',unit:'paquetes',stock:8,min:3},
  {id:'a',name:'Azúcar en sobres',unit:'cajas',stock:'',min:1},
  {id:'u',name:'Jabón del baño',unit:'unidades',stock:4,min:1}
],alerts:[]});

ok('estado de cada insumo',()=>{
  const s=st();
  assert.strictEqual(C.statusOf(s.items[0]).status,'comprar');
  assert.strictEqual(C.statusOf(s.items[1]).status,'agotado');
  assert.strictEqual(C.statusOf(s.items[2]).status,'ok');
  assert.strictEqual(C.statusOf(s.items[3]).status,'sin dato');
});
ok('cuánto comprar',()=>{
  const s=st();
  assert.strictEqual(C.qtyToBuy(s.items[0]),5);
  assert.strictEqual(C.qtyToBuy(s.items[1]),4);
  assert.strictEqual(C.qtyToBuy({min:'',stock:2}),1);
});
ok('aviso de la tienda: lo pone en la lista y no se duplica',()=>{
  const s=st();
  C.addAlert(s,{id:'x1',itemId:'s',name:'Servilletas',level:'poco',by:'Tina',at:'2027-01-10T10:00'});
  C.addAlert(s,{id:'x2',itemId:'s',name:'Servilletas',level:'agotado',by:'Tina',at:'2027-01-10T15:00'});
  assert.strictEqual(s.alerts.length,1);assert.strictEqual(s.alerts[0].level,'agotado');
  assert.strictEqual(C.statusOf(s.items[2],s.alerts).status,'agotado');
  // por nombre si el id ya no existe
  C.addAlert(s,{id:'x3',itemId:'viejo',name:'azúcar en sobres',level:'poco'});
  assert.strictEqual(s.alerts[1].itemId,'a');
  const list=C.shoppingList(s.items,s.alerts);
  assert.deepStrictEqual(list.map(x=>`${x.name}:${x.status}`),['Café en grano:agotado','Servilletas:agotado','Azúcar en sobres:comprar','Vasos 12 oz:comprar']);
  assert.strictEqual(list[3].cost,17500);
});
ok('texto para WhatsApp agrupado por proveedor',()=>{
  const s=st();
  const t=C.whatsappText(C.shoppingList(s.items,s.alerts),'lun 11-01');
  assert.strictEqual(t,'Lista de compras de la tienda (lun 11-01):\n\nDistribuidora Demo:\n• Vasos 12 oz: 5 paquetes\n\nOtros:\n• Café en grano: 4 kilos (se acabó)');
  assert.strictEqual(C.whatsappText([],'x'),'');
  assert.strictEqual(C.plural(1,'unidades'),'1 unidad');assert.strictEqual(C.plural(1,'paquetes'),'1 paquete');assert.strictEqual(C.plural(2,'kilos'),'2 kilos');
});
ok('si la tienda avisó, lo anotado no manda: se acabó = 0, queda poco = el mínimo',()=>{
  const s=st();
  C.addAlert(s,{id:'x1',itemId:'s',name:'Servilletas',level:'agotado'});
  const sv=C.shoppingList(s.items,s.alerts).find(x=>x.id==='s');
  assert.strictEqual(sv.qty,6);
  assert.strictEqual(C.effectiveStock(s.items[2],s.alerts[0]),0);
  assert.strictEqual(C.effectiveStock(s.items[2],{level:'poco'}),3);
  C.bought(s,'s',6,'2027-01-11T09:00');
  assert.strictEqual(s.items[2].stock,6);
});
ok('ya lo compré: suma al stock y cierra avisos',()=>{
  const s=st();
  C.addAlert(s,{id:'x1',itemId:'v',name:'Vasos 12 oz',level:'poco'});
  assert.strictEqual(C.bought(s,'v',5,'2027-01-11T09:00'),true);
  assert.strictEqual(s.items[0].stock,6);
  C.bought(s,'s',2,'2027-01-11T09:00');assert.strictEqual(s.items[2].stock,10);assert.strictEqual(s.alerts[0].doneAt,'2027-01-11T09:00');
  assert.strictEqual(C.statusOf(s.items[0],s.alerts).status,'ok');
  assert.strictEqual(C.bought(s,'nada',1,'x'),false);
});
console.log(`${n} pruebas OK`);
