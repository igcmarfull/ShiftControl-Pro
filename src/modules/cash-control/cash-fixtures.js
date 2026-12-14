/* Datos de prueba ANONIMIZADOS del Centro de Control de Efectivo (solo para las pruebas en node; no se carga en
   index.html). Nombres, RUT y montos individuales son inventados; reproducen la forma de los archivos reales y los
   totales de referencia del requerimiento:
     efectivo esperado iTam 7.726.672 · certificado Brink's 7.873.000 · identificados 5.010.000 ·
     por atribuir 2.863.000 · diferencia preliminar sin sobres 2.716.672. */
'use strict';

// Trabajadoras ficticias de ShiftControl (con RUT ficticio en dos de ellas). Las tres últimas son de tienda.
const people=[
  {id:'e01',name:'Ana Lucía Rojas Pérez',rut:'11.111.111-1'},
  {id:'e02',name:'Carla Beatriz Muñoz Vera'},
  {id:'e03',name:'Daniela Paz Soto Lagos'},
  {id:'e04',name:'Elena Ruiz Campos'},
  {id:'e05',name:'Paula Andrea Núñez Soto',rut:'12.222.222-2'},
  {id:'e06',name:'Fernanda Isabel Díaz Mora'},
  {id:'e07',name:'Gloria Inés Vidal Paz'},
  {id:'e08',name:'Helena Castro Ríos'},
  {id:'e09',name:'Irene Lara Fuentes',area:'Tienda'},
  {id:'e10',name:'Julia Mena Ortiz',area:'Tienda'},
  {id:'e11',name:'Karen Silva Toro',area:'Tienda'}
];

// Reporte de conciliaciones de iTam: título, y por trabajadora una fila de efectivo y algunas de otros medios.
const itamCash=[
  ['Ana Lucía Rojas Pérez',1100000],['Carla Beatriz Muñoz Vera',950000],['Daniela Paz Soto Lagos',1120000],
  ['Elena Ruiz Campos',900000],['Paula Andrea Nunez Soto',800000],['Fernanda Isabel Díaz Mora',1000000],
  ['Gloria Inés Vidal Paz',400000],['Helena Castro Ríos',720000],['Irene Lara Fuentes',230000],
  ['Julia Mena Ortiz',210000],['Karen Silva Toro',296672]
];
const $=n=>(n<0?'-':'')+'$'+Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,'.');
function itamRows(){
  const rows=[['Conciliaciones 9999 Estación de Prueba - 359 - 1',null,null,null,null,null,null,null,null,null,null]];
  itamCash.forEach(([name,cash],i)=>{
    rows.push([null,name,'Efectivo','$0','$0',$(cash),'$0','$0','$0','$0',$(cash)]);
    const card=100000+i*10000;
    rows.push([null,name,'Visa Electron','$0','$0',$(card),i%3?'$0':'$1.000',$(card+(i%3?0:1000)),'$0','$0','$0']);
    rows.push([null,name,'Flota','$0','$0',$(50000*i),'$0',$(50000*i),'$0','$0','$0']);
    if(i%2)rows.push([null,name,'AramcoApp','$0','$0',$(20000),'$0',$(20000),'$0','$0','$0']);
  });
  return rows;
}

// Historial de Brink's: número de serie de Excel para fechas y horas (hora local, como el archivo real).
const serial=(iso,hms)=>{
  const [y,m,d]=iso.split('-').map(Number),[h,mi,s]=hms.split(':').map(Number);
  return (Date.UTC(y,m-1,d)-Date.UTC(1899,11,30))/864e5+(h*3600+mi*60+s)/86400;
};
const BRINKS_HEAD=['Máquina','Punto de Servicio','Servicio','ID Transacción','ID Usuario','Usuario','Monto Certificado','DC','Fecha Depósito','Inicio','Fin','Fecha Brinks','Banco','Cuenta'];
// [hora, ID usuario, nombre como lo escribe Brink's, monto]
const brinksTx=[
  ['11:46:13','99000001','usuario prueba',1000],
  ['12:26:51','111111111','ANA LUCIA ROJAS PEREZ',590000],
  ['13:05:56','98000002','Supervisor Externo Uno',850000],
  ['13:08:48','77777777','CARLA MUÑOZ VERA',500000],
  ['13:09:46','77777777','CARLA MUÑOZ VERA',200000],
  ['14:41:32','111111111','ANA LUCIA ROJAS PEREZ',110000],
  ['15:01:16','77777777','CARLA MUÑOZ VERA',220000],
  ['16:35:47','97000003','Administración Prueba',400000],
  ['16:36:35','97000003','Administración Prueba',223000],
  ['16:40:39','97000003','Administración Prueba',141000],
  ['16:41:40','97000003','Administración Prueba',270000],
  ['16:44:00','97000003','Administración Prueba',460000],
  ['16:47:21','97000003','Administración Prueba',8000],
  ['16:50:47','97000003','Administración Prueba',200000],
  ['16:52:59','97000003','Administración Prueba',310000],
  ['19:47:14','55555555','Daniela Paz Soto Lagos',485000],
  ['20:25:49','66666666','Elena Ruiz Campos',460000],
  ['20:26:50','66666666','Elena Ruiz Campos',300000],
  ['20:36:09','122222222','PAULA ANDREA NUNEZ SOTO',600000],
  ['21:41:01','44444444','Fernanda Isabel Diaz Mora',650000],
  ['22:56:30','122222222','PAULA ANDREA NUNEZ SOTO',270000],
  ['22:58:23','66666666','Elena Ruiz Campos',240000],
  ['23:01:09','55555555','Daniela Paz Soto Lagos',215000],
  ['23:04:46','44444444','Fernanda Isabel Diaz Mora',50000],
  ['23:05:10','44444444','Fernanda Isabel Diaz Mora',120000]
];
function brinksRows(date='2026-12-09'){
  return [BRINKS_HEAD,...brinksTx.map(([hms,uid,name,amount])=>{
    const t=serial(date,hms),banco=hms<'14:00:00'?0:1;
    return ['9999','PUNTO DE PRUEBA','999920261204170827',`${date.replace(/-/g,'')}${hms.replace(/:/g,'')}9999`,uid,name,amount,0,
      Math.floor(serial(date,'00:00:00'))+banco,t,t,t+150/86400,'BANCO DE PRUEBA','000000000'];
  })];
}
// Equivalencias confirmadas que pide el caso de referencia: Brink's escribe a Carla sin su segundo nombre.
// Resumen de estación de Aramco (ficticio): local inventado, días 01 a 05, el 04 sin pago iTam (queda deuda),
// el 05 depositado de más y el 06 todavía sin cerrar (venta consignada 0). Más la fila de totales sin fecha.
const ARAMCO_HEAD=['Fecha','Local','Venta Consignada','Venta Electrónica','Propina / Vuelto','Venta Efectivo','Efectivo Depositado','Ingresos Manuales','Pago Itam','Deuda Efectivo'];
const aramcoDays=[
  // día, consignada, electrónica, propina, depositado, pago iTam
  ['01-12-2026',20000000,13000000,-5000,6800000,195000],
  ['02-12-2026',21000000,14000000,-2000,6900000,98000],
  ['03-12-2026',19500000,12800000,-1500,6600000,98500],
  ['04-12-2026',22000000,15000000,-3000,6500000,0],
  ['05-12-2026',18000000,12000000,-1000,6400000,0],
  ['06-12-2026',0,9000000,-500,5200000,0]
];
function aramcoRows(){
  const rows=[ARAMCO_HEAD];const tot=new Array(8).fill(0);
  for(const [f,vc,ve,pv,dep,pago] of aramcoDays){
    const vf=vc-ve+pv,row=[f,'CH0000 - ESTACIÓN DEMO',vc,ve,pv,vf,dep,0,pago,vf-dep-pago];
    row.slice(2).forEach((v,i)=>{tot[i]+=v});rows.push(row);
  }
  rows.push([null,null,...tot]);
  return rows;
}

// El mismo resumen en el formato con detalle por medio de pago (APP-ARAMCO y Klap), con diferencia consignada de
// -500 los días impares, un día 07 vacío (aún sin datos) y la fila de totales. Los días cerrados dan las mismas cifras.
const ARAMCO_DETAIL_HEAD=['Fecha','Local','Venta Total','Venta Efectivo','Pago Efectivo','Ingreso Manual','CTG Efectivo','Propina / Vuelto',
  'Venta APP-ARAMCO','Pago APP-ARAMCO','Propina / Vuelto','Deuda APP-ARAMCO','Venta Klap','Pago Klap','CTG Klap','Propina / Vuelto','Deuda Klap',
  'Consignada','Diferencia Consignada','CTG En Transito','Pago Itam'];
function aramcoDetailRows(){
  const rows=[ARAMCO_DETAIL_HEAD];
  for(const [f,vc,ve,pv,dep,pago] of aramcoDays){
    const d=+f.slice(0,2),open=vc===0,dif=open?0:(d%2?-500:0);
    const app=Math.round(ve*0.1),klap=ve-app;
    const vfPos=open?6200000:(vc-ve+pv)-pv-dif;                 // venta en efectivo de la estación (antes de propina)
    const total=vfPos+app+klap,cons=open?0:total+dif;
    rows.push([f,'CH0000 - ESTACIÓN DEMO',total,vfPos,dep,0,0,pv,app,app,0,0,klap,klap+500,0,500,0,cons,dif,0,pago]);
  }
  rows.push(['07-12-2026','CH0000 - ESTACIÓN DEMO',...new Array(19).fill(null)]);
  rows.push([null,null,...new Array(19).fill(0)]);
  return rows;
}

// Liquidación Klap de la tienda (ficticia): mismas columnas que el portal, incluidas las sensibles (RUT, titular,
// cuenta, correo, tarjeta, autorización) rellenas con datos inventados, para probar que el lector las descarta.
const KLAP_HEAD=['rut','nombre','sucursal','código sucursal','fecha liquidacion','numero liquidacion','fecha venta','codigo mc','terminal',
  'tipo tx','canal','cuotas','monto venta','propina','total','comision','monto pagado','banco abono','tipo cuenta abono',
  'rut titular cuenta abono','nombre titular cuenta abono','numero cuenta abono','email cuenta corriente','numero tarjeta','fecha pago',
  'codigo autorizacion','marca','emisor'];
const klapTx=[
  // código, fecha venta, tipo, total, comisión, marca
  ['90000000001','2026-12-08','VENTA DEBITO',12000,96,'VISA'],
  ['90000000002','2026-12-08','VENTA CREDITO',25500,408,'MASTERCARD'],
  ['90000000003','2026-12-09','VENTA DEBITO',8900,71,'VISA'],
  ['90000000004','2026-12-09','VENTA PREPAGO',4300,52,'MASTERCARD']
];
function klapCsv(){
  const lines=[KLAP_HEAD.join(';')];
  for(const [code,day,tipo,total,com,marca] of klapTx){
    const pay=day==='2026-12-08'?'2026-12-09':'2026-12-10';
    lines.push(['11111111-1','COMERCIO DEMO','TIENDA DEMO','100',pay,'5000001',day,code,'9999999',tipo,'POS','0',total,'0',total,com,total-com,
      'BANCO DEMO','CUENTA CORRIENTE','11111111-1','TITULAR DEMO','555000111','demo@example.invalid','123456******4321',pay,'AUT001',marca,'EMISOR DEMO'].join(';'));
  }
  return '\uFEFF'+lines.join('\r\n')+'\r\n';
}

const aliases=[{source:'brinks',key:'id:77777777',employeeId:'e02'}];
const nonStaff=['99000001','98000002','97000003'];   // usuarios Brink's que no son atendedoras (por atribuir)

module.exports={aramcoRows,aramcoDetailRows,klapCsv,people,itamRows,brinksRows,aliases,nonStaff,serial,
  totals:{itamCash:7726672,brinks:7873000,identified:5010000,unattributed:2863000,preliminary:2716672}};
