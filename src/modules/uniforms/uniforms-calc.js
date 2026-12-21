/* Uniformes y elementos de seguridad: cálculo puro (sin DOM). Lo usan uniforms.js y las pruebas (uniforms-calc.test.js).
   state.uniformItems     = [{id, name, months (tiempo de uso), area:'ambas'|'isla'|'tienda', sizes:'ropa'|'zapatos'|'unica'}]
   state.uniformSizes     = {employeeId:{top:'M', shoe:'38'}}
   state.uniformDeliveries= [{id, employeeId, itemId, size, date, qty, by, signedAt, signedVia:'portal'|'papel'}]
   state.uniformStock     = {itemId:{talla: cantidad}}   al entregar se descuenta. */
(function(root){
'use strict';

const ITEMS=[
  {id:'polera',name:'Polera',months:6,area:'ambas',sizes:'ropa'},
  {id:'chaqueta',name:'Chaqueta',months:12,area:'ambas',sizes:'ropa'},
  {id:'zapatos',name:'Zapatos de seguridad',months:12,area:'isla',sizes:'zapatos'},
  {id:'chaleco',name:'Chaleco reflectante',months:12,area:'isla',sizes:'ropa'},
  {id:'guantes',name:'Guantes',months:3,area:'isla',sizes:'unica'}
];
const SIZES={ropa:['S','M','L','XL','XXL'],zapatos:['35','36','37','38','39','40','41','42','43','44'],unica:['Única']};
const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
function addMonths(iso,k){const [y,m,d]=iso.split('-').map(Number);const t=new Date(Date.UTC(y,m-1+k,1));const last=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,0)).getUTCDate();t.setUTCDate(Math.min(d,last));return t.toISOString().slice(0,10)}
const areaKey=e=>/tienda/i.test(String(e?.area||''))?'tienda':'isla';
const items=state=>Array.isArray(state?.uniformItems)&&state.uniformItems.length?state.uniformItems:ITEMS;
const applies=(item,emp)=>!item.area||item.area==='ambas'||item.area===areaKey(emp);
const sizeOf=(state,emp,item)=>{const s=state?.uniformSizes?.[emp.id]||{};return item.sizes==='zapatos'?String(s.shoe||''):item.sizes==='unica'?'Única':String(s.top||'')};

/* Estado de cada prenda para cada persona: na (no aplica), none (nunca se entregó), unsigned, due (pasó su tiempo), ok. */
function cell(state,emp,item,today){
  if(!applies(item,emp))return {status:'na'};
  const list=(state?.uniformDeliveries||[]).filter(d=>d&&String(d.employeeId)===String(emp.id)&&d.itemId===item.id).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const last=list[0];
  if(!last)return {status:'none'};
  const until=addMonths(last.date,n(item.months)||12);
  if(!last.signedAt)return {status:'unsigned',date:last.date,until,delivery:last};
  if(until<=today)return {status:'due',date:last.date,until,delivery:last};
  return {status:'ok',date:last.date,until,delivery:last};
}
function grid(state,today){
  const its=items(state);
  const emps=(state?.employees||[]).filter(e=>e&&e.active!==false).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es'));
  return {items:its,rows:emps.map(e=>({emp:e,area:areaKey(e),sizes:state?.uniformSizes?.[e.id]||{},cells:its.map(i=>({item:i,...cell(state,e,i,today)}))}))};
}
/* Stock: cantidades por talla y lo que hay que comprar (talla en 0 o 1, o que alguien necesita y no hay). */
function stock(state,today){
  const its=items(state),st=state?.uniformStock||{};
  const g=grid(state,today);
  const needs=[];
  // Cuenta lo vencido y, de lo que nunca se entregó, solo a quien ya tiene tallas anotadas (así una base nueva no pide comprar todo).
  const hasSizes=e=>{const s=state?.uniformSizes?.[e.id]||{};return !!(s.top||s.shoe)};
  g.rows.forEach(r=>r.cells.forEach(c=>{if(c.status==='due'||(c.status==='none'&&hasSizes(r.emp))){const size=sizeOf(state,r.emp,c.item);if(size)needs.push({emp:r.emp,item:c.item,size,status:c.status})}}));
  const tables=its.map(i=>{
    const sizes=SIZES[i.sizes]||SIZES.unica;
    const cells=sizes.map(s=>{const q=n(st[i.id]?.[s]);return {size:s,qty:q,needed:needs.filter(x=>x.item.id===i.id&&x.size===s).length}});
    return {item:i,cells};
  });
  const low=[];
  tables.forEach(t=>t.cells.forEach(c=>{if((c.needed>0&&c.qty<c.needed)||(c.qty===0&&c.needed>0))low.push({item:t.item,size:c.size,qty:c.qty,needed:c.needed})}));
  return {tables,needs,low};
}
function summary(state,today){
  const g=grid(state,today),year=String(today).slice(0,4);
  const all=g.rows.flatMap(r=>r.cells);
  const dels=(state?.uniformDeliveries||[]).filter(d=>d&&String(d.date).startsWith(year));
  return {deliveries:dels.length,people:new Set(dels.map(d=>String(d.employeeId))).size,due:all.filter(c=>c.status==='due').length,
    unsigned:all.filter(c=>c.status==='unsigned').length,stock:stock(state,today)};
}
/* Pendientes automáticos: comprar lo que falta. */
function todoItems(state,today){
  const low=stock(state,today).low;
  if(!low.length)return [];
  const text=low.slice(0,3).map(l=>`${l.item.name.toLowerCase()} ${l.size}`).join(', ');
  return [{key:`unif:${low.map(l=>`${l.item.id}${l.size}`).join(',')}`,text:`Comprar ${text}`,detail:'desde Uniformes · no hay stock para lo que toca entregar',date:today,view:'uniformes',tag:'Uniformes'}];
}

const api={ITEMS,SIZES,items,applies,sizeOf,cell,grid,stock,summary,todoItems,addMonths};
if(typeof module==='object'&&module.exports)module.exports=api;
root.UniformsCalc=api;
})(typeof window!=='undefined'?window:globalThis);
