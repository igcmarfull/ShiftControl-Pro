/* Ventas del POS por período del controlador (cálculo puro, sin pantalla).
   - period(rows): lee de la cabecera del «Informe de Ventas por Artículos» el período del archivo
     («Periodo desde : 371 - 1(19/12/26 22:56 >> 20/12/26 17:04) Periodo hasta : …»). Devuelve
     {key:'2026-12-19T22:56/2026-12-20T17:04', label, from, to} o null si no lo trae.
   - rel(old, now) y classify(line, rows, kind): las mismas reglas que inv_apply_sales y
     sales_history_save (migración 20261231140000), para que la vista previa diga lo que hará el servidor.
   Se carga en el navegador (window.InventorySalesCalc) y en node para las pruebas. */
(function(root){
'use strict';

const pad=n=>String(n).padStart(2,'0');
const RANGE=/\((\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+(\d{1,2}):(\d{2})\s*>>\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+(\d{1,2}):(\d{2})\)/;
const KEY=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function iso(d,m,y,h,mi){
  const year=String(y).length===2?2000+Number(y):Number(y);
  return `${year}-${pad(m)}-${pad(d)}T${pad(h)}:${pad(mi)}`;
}
function part(text,word){
  // «Periodo desde : 371 - 1(19/12/26 22:56 >> 20/12/26 17:04)»
  const at=text.search(new RegExp(`periodo\\s+${word}\\s*:`,'i'));
  if(at<0)return null;
  const rest=text.slice(at).replace(/^periodo\s+\w+\s*:\s*/i,'');
  const match=RANGE.exec(rest);
  if(!match||match.index>40)return null;
  return {label:rest.slice(0,match.index).trim(),from:iso(match[1],match[2],match[3],match[4],match[5]),to:iso(match[6],match[7],match[8],match[9],match[10])};
}
function period(rows){
  const text=(rows||[]).slice(0,8).map(row=>(row||[]).filter(cell=>cell!==null&&cell!==undefined).join(' ')).join(' ');
  const from=part(text,'desde');
  if(!from)return null;
  const to=part(text,'hasta')||from;
  const key=`${from.from}/${to.to}`;
  if(!KEY.test(key)||from.from>to.to)return null;
  const same=from.label===to.label&&from.from===to.from;
  return {key,label:same?from.label:`${from.label} a ${to.label}`,from:from.from,to:to.to,periods:same?1:2};
}

function rel(old,now){
  old=old||'';now=now||'';
  if(old===now)return 'same';
  if(old==='')return 'legacy';
  if(now==='')return 'cross';
  const [os,oe]=old.split('/');const [ns,ne]=now.split('/');
  if(os===ns&&oe<ne)return 'extends';
  if(oe<=ns||ne<=os)return 'apart';
  if(os<=ns&&ne<=oe)return 'inside';
  return 'cross';
}

/* line: {qty, period}. rows: lo ya guardado para esa fecha y código [{period, qty}].
   kind 'stock' (inv_sales_lines, qty = qty_reported) o 'coffee' (coffee_sales).
   Devuelve {status, target, diff}:
     new      se guarda aparte (stock: descuenta line.qty)
     more     ya había una parte de este período: stock descuenta diff; café reemplaza los vasos
     already  ya estaba
     changed  stock: otra cantidad, no se toca
     less     café: menos vasos que lo guardado, se conserva
     overlap  se cruza con períodos ya subidos: no se aplica */
function classify(line,rows,kind){
  const now=line.period||'';
  let target=null,rank=0,cross=false,inside=false;
  (rows||[]).forEach(row=>{
    const r=rel(row.period,now);
    if(r==='cross')cross=true;
    else if(r==='inside')inside=true;
    else if(r==='same'&&rank<3){target=row;rank=3}
    else if(r==='extends'&&rank<2){target=row;rank=2}
    else if(r==='legacy'&&now!==''&&rank<1){target=row;rank=1}
  });
  if(cross)return {status:'overlap'};
  if(target){
    const had=Number(target.qty)||0;
    if(had===line.qty)return {status:'already',target};
    if(kind==='coffee')return line.qty>had?{status:'more',target,diff:line.qty-had}:{status:'less',target};
    if(line.qty<had||now==='')return {status:'changed',target};
    return {status:'more',target,diff:line.qty-had};
  }
  if(inside)return {status:'already'};
  if(now===''&&(rows||[]).length)return {status:'overlap'};
  return {status:'new'};
}

/* Para crear un producto que vende el POS y no existe en Inventarios: en qué inventario y con qué
   categoría proponerlo según su nombre. inventories: [{id, code}] (tienda, cigarrillos, lubricantes).
   known: categorías que ya existen en el catálogo; si una coincide (sin importar mayúsculas ni tildes)
   se usa tal como está escrita allí. Las pestañas de Ventas usan «Energéticas» y «Hot dog». */
const CIG=/\b(CIGARR\w*|TABACO|LUCKY|PALL MALL|MARLBORO|KENT|BELMONT|VICEROY|CAMEL|DUNHILL|ROTHMANS|CHESTERFIELD|PHILIP MORRIS|MALBORO|WINSTON|L&M|VUSE|IQOS|HEETS|VAPE\w*)\b/;
const LUB=/\b(ACEITE|LUBRICANTE\w*|REFRIGERANTE|ANTICONGELANTE|LIQUIDO DE FRENOS?|\d{1,2}W-?\d{2})\b/;
// En orden: la primera que calza gana (un muffin de chocolate es Bakery, un helado de chocolate es Helados).
const CATEGORIES=[
  ['Hot dog',/HOT ?DOG|\bCOMPLETO|\bITALIANO\b|\bVIENESA/],
  ['Energéticas',/\b(RED ?BULL|MONSTER|ADRENALINE|SCORE|VOLT|BURN|SPEED|ENERGETIC\w*)\b/],
  ['Helados',/\b(HELAD\w*|PALETA|MAGNUM|CASSATA|BRESLER|SAVORY|CONO)\b/],
  ['Hielo',/\bHIELO\b/],
  ['Bakery',/\b(MUFFIN|BROWNIE|QUEQUE|CROISSANT|MEDIALUNA|DONA|DONUT|BERLIN|KUCHEN|EMPANADA|SANDWICH|SANDWICHE|SAND|PAN|PANESCO|CIABATTA|COOKIE|HOJA|PIE|TORTA|CHURRO|MAGDALENA|CINNAMON|DANESA|TRENZA|REJITA|BRETZEL|DAILY FRESH)\b/],
  ['Snacks',/\bGALLETA\w*/],
  ['Dulces',/\b(CHOCOLATE\w*|CHOCO\w*|CARAMELO\w*|CHICLE\w*|GOMITA\w*|ALFAJOR\w*|BON ?O ?BON|SAHNE|PRESTIGIO|MM|M&M|SNICKERS|TRENCITO|SUPER ?8|KIT ?KAT|TRIUNFO|MENTITA|HALLS|BELDENT|TRIDENT|ROCKLETS|BRAUNICHOC|GANSITO|CUBANITO|COFLER|NEGRITA|CHUBI|MANJAR|BATON|MENTA\w*|DULCE\w*|TOFFEE|MOGUL|AMBROSOLI|NUTELLA|OREO|GALLETON|PINGUINO|CHOCMAN|GOLPE|ALKA|OBLEA|MENTOS|SKITTLES|TWIX)\b/],
  ['Snacks',/\b(PAPAS?|LAYS|DORITOS|CHEETOS|RAMITAS|MANI|SNACK\w*|GALLETA\w*|KRYZPO|PRINGLES|TAKIS|NACHOS|SUFLE|EVERCRISP|TOSTADITAS|PALITOS|FRUTOS SECOS|ALMENDRAS|BARRA\w*|CEREAL)\b/],
  ['Bebidas',/\b(COCA ?COLA|COLA|PEPSI|SPRITE|FANTA|BILZ|PAP|KEM|LIMON SODA|SODA|CANADA DRY|GINGER|VITAL|CACHANTUN|BENEDICTINO|AGUA|JUGO|WATTS|NECTAR|ANDINA|POWERADE|GATORADE|SCHWEPPES|LIPTON|NESTEA|ICE TEA|TE|LECHE|YOGU\w*|CHAMYTO|SPORADE|MAS|FUZE|AQUARIUS|PET|LATA|\d+(\.\d+)? ?(ML|CC|LT|L))\b/],
  ['Accesorios',/\b(ENCENDEDOR\w*|CARGADOR\w*|CABLE|AUDIFONO\w*|PILAS?|AMBIENTADOR\w*|LIMPIA\w*|ESPONJA|PANO|FUNDA|ADAPTADOR|BIC|CLIPPER|PARABRISAS|PLUMILLA\w*|GUANTE\w*|PANAL\w*|TOALLA\w*|PRESERVATIVO\w*|MASCARILLA\w*|PANUELO\w*)\b/]
];
const plain=text=>String(text||'').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/Ñ/g,'N').trim();
// Vasos de café (14OZ, 9OZ…): son de una máquina de café, no un producto con stock.
const COFFEE=/\b\d+(\.\d+)? ?OZ\b/;
function guess(name,inventories,known){
  const text=plain(name);
  if(COFFEE.test(text))return {inventoryId:((inventories||[]).find(inv=>inv.code==='tienda')||(inventories||[])[0]||{}).id||null,category:'',coffee:true};
  const by=code=>(inventories||[]).find(inv=>inv.code===code);
  const pick=by(CIG.test(text)?'cigarrillos':LUB.test(text)?'lubricantes':'tienda')||by('tienda')||(inventories||[])[0]||null;
  let category='';
  if(pick&&pick.code==='tienda'){
    const hit=CATEGORIES.find(([,re])=>re.test(text));
    if(hit){
      const same=(known||[]).find(cat=>plain(cat)===plain(hit[0]));
      category=same||hit[0];
    }
  }
  return {inventoryId:pick?pick.id:null,category};
}

const api={period,rel,classify,guess};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.InventorySalesCalc=api;
})(typeof window!=='undefined'?window:globalThis);
