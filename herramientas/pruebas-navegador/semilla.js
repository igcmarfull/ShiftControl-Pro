// Datos de demostración para las pruebas en navegador (nombres ficticios).
// Fechas alrededor de diciembre de 2026: correr.js fija el reloj del navegador en 2026-12-20.
function base(){
  const names=[['Camila Rojas','Isla'],['Valentina Muñoz','Isla'],['Javiera Soto','Isla'],['Fernanda Díaz','Isla'],['Catalina Pérez','Isla'],['Daniela Torres','Isla'],['Constanza Vega','Isla'],['Francisca Silva','Isla'],['Paula Contreras','Tienda'],['Andrea Morales','Tienda'],['Isidora Fuentes','Tienda'],['Martina Reyes','Tienda']];
  const employees=names.map(([n,a],i)=>({id:'e'+i,name:n,rut:(10000000+i*731123)+'-'+(i%9),area:a,shift:'ABC'[i%3],active:true,start:'2025-0'+(1+i%8)+'-15',phone:'+56 9 1234 56'+String(10+i),position:a==='Isla'?'Pistolera':'Vendedora',documents:[]}));
  const plans=[];const seq=['B','B','C','C','A','A','D','D'];
  const start=new Date('2026-11-25T12:00:00');
  for(let d=0;d<40;d++){const dt=new Date(start);dt.setDate(dt.getDate()+d);const iso=dt.toISOString().slice(0,10);
    employees.forEach((e,i)=>{let code=seq[(d+i*2)%8]; if(i===4&&d>=20&&d<26)code='V'; if(i===9&&d>=21&&d<24)code='L'; plans.push({id:'p'+d+'_'+i,employeeId:e.id,date:iso,code});});}
  const executions=[];
  for(let d=0;d<23;d++){const dt=new Date(start);dt.setDate(dt.getDate()+d);const iso=dt.toISOString().slice(0,10);
    plans.filter(p=>p.date===iso&&'ABC'.includes(p.code)).forEach((p,k)=>executions.push({id:'x'+iso+k,employeeId:p.employeeId,date:iso,code:p.code,status:(k+d)%11===0?'Ausente':((k*3+d)%7===0?'Atrasado':'Presente')}));}
  return {settings:{company:'Estación Demo',A:'23:00–07:00',B:'07:00–15:00',C:'15:00–23:00',theme:'dark'},employees,plans,executions,additional:[{id:'ad1',employeeId:'e2',date:'2026-12-14',shift:'C',amount:35000,paid:'Pendiente'},{id:'ad2',employeeId:'e5',date:'2026-12-06',shift:'A',amount:35000,paid:'Pagado'},{id:'ad3',employeeId:'e8',date:'2026-12-10',shift:'B',amount:28000,paid:'Pagado'}],holidays:[{id:'h1',date:'2026-12-08',name:'Inmaculada Concepción'},{id:'h2',date:'2026-12-25',name:'Navidad'}],absences:[{id:'ab1',employeeId:'e4',type:'V',from:'2026-12-15',to:'2026-12-20',start:'2026-12-15',end:'2026-12-20'}],closedMonths:[],audit:[]};
};

function semilla(){
  const s=base();
  const now=Date.now(),h=x=>new Date(now-x*3600e3).toISOString();
  s.requests=[
    {id:'rq1',employeeId:'e1',type:'Vacaciones',from:'2026-12-22',to:'2026-12-26',note:'Viaje familiar a Temuco por Navidad.',status:'pendiente',requestedBy:'Paula Contreras',requestedAt:h(2),area:'ISLA'},
    {id:'rq2',employeeId:'e6',type:'Cambio de turno',from:'2026-12-24',to:'2026-12-24',swapWithId:'e7',note:'Tiene control médico en la mañana.',status:'pendiente',requestedBy:'Paula Contreras',requestedAt:h(5),area:'ISLA'},
    {id:'rq3',employeeId:'e5',type:'Permiso',from:'2026-12-23',to:'2026-12-23',note:'Trámite médico 09:00–13:00',status:'pendiente',requestedBy:'Paula Contreras',requestedAt:h(26),area:'ISLA'},
    {id:'rq4',employeeId:'e2',type:'Vacaciones',from:'2026-12-15',to:'2026-12-19',status:'aprobada',requestedBy:'Paula Contreras',requestedAt:h(240),decidedBy:'Admin Demo',decidedAt:h(230),area:'ISLA'},
    {id:'rq5',employeeId:'e3',type:'Cambio de turno',from:'2026-12-12',to:'2026-12-12',targetCode:'C',status:'rechazada',decisionNote:'Ese día ya hay poca gente en la tarde.',requestedBy:'Paula Contreras',requestedAt:h(300),decidedBy:'Admin Demo',decidedAt:h(290),area:'ISLA'}
  ];
  s.maintenance=[
    {id:'m1',name:'Extintores (8 equipos)',category:'Seguridad',frequencyMonths:12,provider:'Extintores del Sur',phone:'+56 9 5555 0101',lastDone:'2025-11-14',nextDue:'2026-11-14'},
    {id:'m2',name:'Calibración de surtidores',category:'Combustible',frequencyMonths:6,provider:'Servicios Metrológicos',lastDone:'2026-07-02',nextDue:'2027-01-02',certificate:{name:'calibracion-julio.pdf',path:'x'}},
    {id:'m3',name:'Prueba de hermeticidad de estanques',category:'Combustible',frequencyMonths:60,provider:'Hidrotest',lastDone:'2022-01-10',nextDue:'2027-01-10'},
    {id:'m4',name:'Inspección SEC',category:'Combustible',frequencyMonths:12,lastDone:'2026-02-28',nextDue:'2027-02-28'},
    {id:'m5',name:'Fumigación y control de plagas',category:'Sanitario',frequencyMonths:3,provider:'Ecoplagas',lastDone:'2026-12-05',nextDue:'2027-03-05',cost:85000},
    {id:'m6',name:'Mantención generador',category:'Eléctrico',frequencyMonths:6,provider:'Electro Norte',lastDone:'2026-10-20',nextDue:'2027-04-20',cost:220000},
    {id:'m7',name:'Seguro de incendio y responsabilidad civil',category:'Administrativo',frequencyMonths:12,provider:'Aseguradora',lastDone:'2026-06-30',nextDue:'2027-06-30',cost:1450000}
  ];
  const aforo=cap=>Array.from({length:11},(_,i)=>[i*25,Math.round(cap*(i/10)**1.1)]);
  s.settings.fuelTanks=[
    {id:'g93',name:'Gasolina 93',capacity:20000,minPct:20,color:'#34c77b',aforo:aforo(20000),product:'Aramco Gasolina 93'},
    {id:'g97',name:'Gasolina 97',capacity:15000,minPct:20,color:'#5b8def',aforo:aforo(15000),product:'Aramco ProForce Gasolina 97'},
    {id:'die',name:'Diésel',capacity:30000,minPct:20,color:'#f5a623',aforo:aforo(30000),product:'Aramco ProForce Diesel'}
  ];
  const tr=[];let k=0;const pl={};const PN={g93:'Aramco Gasolina 93',g97:'Aramco ProForce Gasolina 97',die:'Aramco ProForce Diesel'};
  const add=(o)=>tr.push({id:'t'+(k++),area:'ISLA',createdBy:'Paula Contreras',...o});
  const days=[];for(let d=6;d<=19;d++)days.push(`2026-12-${String(d).padStart(2,'0')}`);
  const lv={g93:17000,g97:14500,die:28000};const sold={g93:1500,g97:900,die:2700};
  const drift={die:[.1,-.1,.2,-.15,.05,-.3,.1,-.05,.18,-.12,-.22,.08,-.4,-.7],g93:[.1,-.05,.12,-.1,.05,.02,-.03,.08,.1,-.12,.04,.03,-.02,.08],g97:[.2,-.1,.1,-.3,.2,-.1,.3,-.2,.1,-1.4,-.1,.2,-.3,-1.3]};
  days.forEach((date,i)=>{Object.keys(lv).forEach(t=>{
    if(i===0){add({kind:'varillaje',tankId:t,date,time:'07:10',liters:lv[t]});return}
    if(t==='die'&&i===8){add({kind:'recepcion',tankId:t,date:days[i-1],time:'22:40',liters:15000,guide:'884512'});lv[t]+=15000}
    if(t==='g93'&&i===6){add({kind:'recepcion',tankId:t,date:days[i-1],time:'06:15',liters:10000,guide:'883977'});lv[t]+=10000}
    const sv=sold[t]+((i*37)%300)-150;const diff=Math.round(sv*drift[t][i]/100);lv[t]=lv[t]-sv+diff;
    const pd=days[i-1];pl[pd]=pl[pd]||{general:{},flota:{}};pl[pd].general[PN[t]]=sv-40;pl[pd].flota[PN[t]]=40;
    add({kind:'varillaje',tankId:t,date,time:'07:1'+(i%10),liters:Math.round(lv[t]),...(i>=11?{}:{soldLiters:sv})});
  })});
  s.tankReadings=tr;s.settings.fuelProductLiters=pl;
  const starts=['2019-05-02','2014-04-04','2025-11-17','2022-03-08','2022-10-10','2024-02-01','2023-09-20','2023-03-03','2021-01-15','2023-08-15','2020-06-11','2022-01-05'];
  s.employees.forEach((e,i)=>{e.start=starts[i]});
  const op=[[0,'2026-01-31',9],[1,'2026-01-31',4,0],[3,'2026-01-31',13],[4,'2026-01-31',6],[5,'2026-01-31',2],[6,'2026-01-31',0],[7,'2026-01-31',3],[8,'2026-01-31',6],[10,'2026-01-31',11]];
  op.forEach(([i,date,days])=>{s.employees[i].vacationOpening={date,days,priorYears:i===1?0:0}});
  s.absences.push({id:'av1',employeeId:'e0',type:'Vacaciones',start:'2026-02-09',end:'2026-02-20'},{id:'av2',employeeId:'e3',type:'Vacaciones',start:'2026-04-06',end:'2026-04-07'},{id:'av3',employeeId:'e9',type:'Vacaciones',start:'2027-01-11',end:'2027-01-15'},{id:'av4',employeeId:'e1',type:'Vacaciones',start:'2026-07-06',end:'2026-07-17'});
  s.cashShortages=[{id:'cs1',date:'2026-12-04',amount:52000,employeeId:'e3',shift:'C',status:'Descontado',reason:'Diferencia en arqueo'},{id:'cs2',date:'2026-12-11',amount:18500,employeeId:'e5',shift:'B',status:'Pendiente'},{id:'cs3',date:'2026-12-15',amount:16000,employeeId:'e6',shift:'A',status:'Pendiente'}];
  // Para la pestaña «Mi mes» del portal (e0): evaluaciones aprobadas, un borrador y faltantes.
  const ev=(id,period,greens,status='approved',extra={})=>{const names=['Puntualidad','Asistencia','Cumplimiento de turnos','Desempeño general','Atención al cliente','Protocolo de atención','Trabajo en equipo','Responsabilidad','Iniciativa','Disposición','Respeto','Comunicación'];
    return {id,employeeId:'e0',period,status,evaluator:'Carla Rojas',updatedAt:period+'-28T12:00:00Z',scores:Object.fromEntries(names.map((n,i)=>[n,i<greens?'green':'yellow'])),...extra}};
  s.evaluations=[ev('ev6','2026-06',6),ev('ev7','2026-07',7),ev('ev8','2026-08',7),ev('ev9','2026-09',8),ev('ev10','2026-10',7),
    ev('ev11','2026-11',9,'approved',{strengths:'Muy amable con los clientes y siempre llega antes de su turno.',improvements:'Ofrecer los productos de tienda en cada atención.',goal:'Seguir el protocolo completo de atención.'}),
    ev('ev12','2026-12',12,'draft')];
  s.cashShortages.push({id:'cs4',date:'2026-12-15',amount:4500,employeeId:'e0',shift:'B',status:'Pendiente',reason:'Diferencia de efectivo',notes:'Nota interna de la jefatura'},
    {id:'cs5',date:'2026-12-03',amount:2000,employeeId:'e0',shift:'A',status:'Recuperado',reason:'Diferencia de efectivo'},
    {id:'cs6',date:'2026-11-21',amount:1200,employeeId:'e0',shift:'C',status:'Recuperado',reason:'Diferencia de efectivo'},
    {id:'cs7',date:'2026-12-09',amount:800,employeeId:'e0',shift:'B',status:'Rechazado',reason:'Diferencia de efectivo'});
  s.invoices=[{id:'f1',fechaEmision:'2026-12-02',fechaVencimiento:'2026-12-30',montoTotal:4200000,estado:'pagada'},{id:'f2',fechaEmision:'2026-12-05',fechaVencimiento:'2026-12-12',montoTotal:1850000,estado:'pendiente'},{id:'f3',fechaEmision:'2026-12-09',fechaVencimiento:'2027-01-09',montoTotal:1300000,estado:'pendiente'}];
  s.maintenance[0].history=[];s.maintenance[4].history=[{date:'2026-12-05',cost:85000,note:'Trimestral'}];
  s.settings.monthlyReportNotes={'2026-12':'Se cambió la manguera del surtidor 3 el 10-12. Revisar con el técnico la diferencia de la Gasolina 97 antes del cierre.'};
  return s;
};

module.exports=semilla;
