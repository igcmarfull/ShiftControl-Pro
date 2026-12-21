/* Resumen del mes para contabilidad en Excel (.xlsx), con el mismo formato
   que los reportes (ReportExcel.kit). Hojas: Resumen, una por persona con el
   detalle día a día, Faltantes y Adicionales. No lleva sueldos: los calcula
   contabilidad. Los números salen de MonthSummaryCalc. */
(function(){
'use strict';

const Calc=()=>window.MonthSummaryCalc;
const K=()=>window.ReportExcel?.kit;
const state=()=>window.ShiftControlState?.get?.()||window.state||null;
const say=text=>{if(typeof window.showToast==='function')window.showToast(text);else if(typeof window.toast==='function')window.toast(text)};
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const dmy=iso=>iso?`${iso.slice(8,10)}-${iso.slice(5,7)}-${iso.slice(0,4)}`:'';
const rut=v=>window.ReportExcel?.formatRut?.(v)||String(v||'');
const today=()=>(typeof isoToday==='string'&&isoToday)?isoToday:new Date().toISOString().slice(0,10);

function sheetName(name,used){
  let base=String(name||'Trabajador').replace(/[\[\]:*?\/\\]/g,' ').replace(/\s+/g,' ').trim().slice(0,28)||'Trabajador';
  if(['Resumen','Faltantes','Adicionales'].includes(base))base+=' ·';
  let out=base,k=2;
  while(used.has(out.toLowerCase()))out=`${base.slice(0,26)} ${k++}`;
  used.add(out.toLowerCase());
  return out;
}

function summarySheet(wb,data,subtitle,logo){
  const k=K();
  const columns=[
    {header:'Trabajador',width:24,align:'left'},{header:'RUT',width:13},{header:'Cargo',width:14},{header:'Área',width:9},
    {header:'Turnos trabajados',width:10,total:true,numFmt:'0'},{header:'Horas',width:9,total:true,numFmt:'0.0'},
    {header:'Domingos trabajados',width:11,total:true,numFmt:'0'},{header:'Festivos trabajados',width:11,total:true,numFmt:'0'},
    {header:'Turnos extra',width:9,total:true,numFmt:'0'},{header:'Reemplazos',width:11,total:true,numFmt:'0'},
    {header:'Adicionales ($)',width:13,align:'right',total:true,numFmt:k.CLP},
    {header:'Vacaciones (días)',width:11,total:true,numFmt:'0'},{header:'Licencia (días)',width:10,total:true,numFmt:'0'},
    {header:'Permisos (días)',width:10,total:true,numFmt:'0'},{header:'Ausencias',width:10,total:true,numFmt:'0'},
    {header:'Atrasos (h:mm)',width:10,total:'time',numFmt:'h:mm'},
    {header:'Faltantes de caja',width:10,total:true,numFmt:'0'},{header:'Faltantes ($)',width:12,align:'right',total:true,numFmt:k.CLP},
    {header:'Revisar',width:28,align:'left'}
  ];
  const ws=wb.addWorksheet('Resumen');
  k.setupSheet(ws,{title:'Resumen para contabilidad',subtitle,columns,logoId:logo});
  const rows=data.rows.map(r=>[r.name,rut(r.rut),r.role,r.area,r.shifts,r.hours,r.sundays,r.holidays,r.extras,r.replacements,r.additionalAmount,
    r.vacations,r.medical,r.permits,r.absences,r.lateMinutes/1440,r.shortages,r.shortageAmount,r.review.join(' · ')]);
  const {totalRow}=k.fillTable(ws,columns,rows);
  k.note(ws,totalRow+2,'No incluye sueldos. Turnos = días con asistencia Presente o Atrasado, más los turnos extra. Horas según el horario de cada turno, descontando 30 min de colación.');
  k.note(ws,totalRow+3,'Adicionales = jornadas adicionales del mes (turnos extra, reemplazos y pago de domingos). Faltantes rechazados no se cuentan.');
  return ws;
}

function personSheet(wb,st,month,row,name,subtitle,logo){
  const k=K();
  const columns=[
    {header:'Fecha',width:12},{header:'Día',width:6},{header:'Planificado',width:11},{header:'Estado',width:13},{header:'Turno',width:8},
    {header:'Horas',width:8,total:true,numFmt:'0.0'},{header:'Adicional ($)',width:13,align:'right',total:true,numFmt:k.CLP},
    {header:'Faltante ($)',width:12,align:'right',total:true,numFmt:k.CLP},{header:'Nota',width:34,align:'left'}
  ];
  const ws=wb.addWorksheet(name);
  k.setupSheet(ws,{title:row.name,subtitle:`${subtitle}${row.rut?` · RUT ${rut(row.rut)}`:''}`,columns,logoId:logo});
  const days=Calc().days(st,month,row.employeeId,today());
  const rows=days.map(d=>[dmy(d.date),d.dow,d.plan||'',d.status||(d.missing?'Sin registrar':''),d.code,d.hours,d.amount,d.shortage,d.note]);
  const {first,last,totalRow}=k.fillTable(ws,columns,rows);
  days.forEach((d,i)=>{if(d.sunday||d.holiday)ws.getCell(first+i,2).font={name:k.FONT,size:10.5,bold:true,color:{argb:'FFB42318'}}});
  if(rows.length)ws.addConditionalFormatting({ref:`D${first}:D${last}`,rules:[{type:'containsText',operator:'containsText',text:'Sin registrar',
    style:{font:{bold:true,color:{argb:'FFB42318'}},fill:{type:'pattern',pattern:'solid',bgColor:{argb:'FFFDE8E6'}}}}]});
  k.note(ws,totalRow+2,`Turnos ${row.shifts} · Domingos ${row.sundays} · Festivos ${row.holidays} · Vacaciones ${row.vacations} · Licencia ${row.medical} · Permisos ${row.permits}. Día en rojo = domingo o festivo.`);
}

function listSheet(wb,name,title,columns,rows,subtitle,logo,empty){
  const k=K();
  const ws=wb.addWorksheet(name);
  k.setupSheet(ws,{title,subtitle,columns,logoId:logo});
  const {totalRow}=k.fillTable(ws,columns,rows);
  if(!rows.length)k.note(ws,totalRow+2,empty);
}

async function download(month){
  const C=Calc(),k=K(),st=state();
  if(!C||!k||!st){say('El resumen todavía no está disponible.');return false}
  say('Generando Excel…');
  let ExcelJS;
  try{ExcelJS=await k.loadLib()}catch(error){say(error.message);return false}
  try{
    const data=C.rows(st,month,today());
    const label=`${MONTHS[Number(month.slice(5,7))-1]} ${month.slice(0,4)}`;
    const company=st.settings?.company||'Prosercom';
    const now=new Date();
    const subtitle=`${label.replace(/^./,c=>c.toUpperCase())} · ${company} · Generado el ${dmy(today())} a las ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    const wb=new ExcelJS.Workbook();
    wb.creator='Prosercom · Operaciones';wb.created=now;
    const logo=await k.loadLogo(wb);
    summarySheet(wb,data,subtitle,logo);
    const used=new Set(['resumen','faltantes','adicionales','anticipos']);
    data.rows.forEach(r=>personSheet(wb,st,month,r,sheetName(r.name,used),label,logo));
    listSheet(wb,'Faltantes','Faltantes de caja',[
      {header:'Fecha',width:12},{header:'Trabajador',width:24,align:'left'},{header:'Turno',width:8},
      {header:'Monto',width:13,align:'right',total:true,numFmt:k.CLP},{header:'Estado',width:13},{header:'Detalle',width:44,align:'left'}],
      C.shortagesOf(st,month).map(x=>[dmy(x.date),x.name,x.shift,x.amount,x.status,x.reason]),subtitle,logo,'Sin faltantes de caja en el mes.');
    listSheet(wb,'Adicionales','Jornadas adicionales',[
      {header:'Fecha',width:12},{header:'Trabajador',width:24,align:'left'},{header:'Turno',width:8},{header:'Motivo',width:20,align:'left'},
      {header:'Detalle',width:36,align:'left'},{header:'Reemplaza a',width:20,align:'left'},
      {header:'Monto',width:13,align:'right',total:true,numFmt:k.CLP},{header:'Pago',width:11}],
      C.additionalOf(st,month).map(x=>[dmy(x.date),x.name,x.shift,x.motive,x.reason,x.replaced,x.amount,x.paid]),subtitle,logo,'Sin jornadas adicionales en el mes.');
    // Anticipos y préstamos (advances-calc.js): lo que se descuenta a cada persona en el mes.
    const AC=window.AdvancesCalc;
    if(AC&&Array.isArray(st.advances)&&st.advances.length){
      listSheet(wb,'Anticipos','Anticipos y préstamos',[
        {header:'Trabajador',width:26,align:'left'},{header:'Anticipo',width:14,align:'right',total:true,numFmt:k.CLP},
        {header:'Cuota de préstamo',width:16,align:'right',total:true,numFmt:k.CLP},{header:'Total a descontar',width:16,align:'right',total:true,numFmt:k.CLP}],
        AC.monthDeductions(st,month).map(x=>[x.name,x.anticipo,x.cuota,x.total]),subtitle,logo,'Sin anticipos ni cuotas de préstamo en el mes.');
    }
    const buffer=await wb.xlsx.writeBuffer();
    const blob=new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    const file=`resumen_contabilidad_${month.replace('-','_')}.xlsx`;
    link.href=url;link.download=file;link.style.display='none';
    document.body.appendChild(link);link.click();
    setTimeout(()=>{URL.revokeObjectURL(url);link.remove()},500);
    if(typeof window.log==='function')window.log(`Resumen para contabilidad de ${month} descargado en Excel`);
    say(`Excel descargado: ${file}`);
    return true;
  }catch(error){
    console.warn('[Resumen para contabilidad]',error);
    say('No se pudo generar el Excel.');
    return false;
  }
}

window.MonthSummaryExcel=Object.freeze({download,sheetName});
})();
