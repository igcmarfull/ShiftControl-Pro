# Gestión de personas, Para el contador y Reuniones

Tres vistas nuevas, solo para administración. Funcionan aunque falte la migración nueva: lo que no puede llegar al
portal queda guardado en la ficha y la pantalla lo dice.

## Gestión de personas (`personas`)

Archivos: `src/modules/hr/hr-calc.js` (cálculos, con `hr-calc.test.js`), `hr.js` (pantalla), `hr.css`
(estilos compartidos con Para el contador y Reuniones), `src/modules/ops-common/ops-print.js` y `ops-print.css`
(hojas A4 para imprimir o guardar en PDF).

| Pestaña | Qué hace | Datos |
|---|---|---|
| Documentos | Contrato, anexo y amonestación con los modelos de Documentos. Documentos completa también domicilio, AFP, salud, nacimiento, nacionalidad y estado civil si están en la ficha. «Guardar y enviar a firmar» guarda el texto con su huella SHA-256 y lo manda al portal de esa persona. La firma vuelve desde `portal_acks`. | `state.hrDocs` = `{id, kind: contract/annex/warning, tplId, employeeId, title, date, text, sha256, values, sentAt, portalId, signedAt, archived}` |
| Finiquito | Estimación por causal (159 n.º 1, 2, 4 y 5, 160 y 161): días trabajados, feriado pendiente y proporcional pasado a días corridos, aviso previo y años de servicio (tope de 90 UF y 11 años; una fracción de más de 6 meses cuenta como año). Variable = promedio de las jornadas adicionales de los 3 meses anteriores. | `employee.baseSalary`, `settings.ufValue`; si no hay sueldo, toma `advanceRules.salaries` |
| Licencias | Licencias médicas por persona y año: cantidad, días, la más larga y aviso de 3 o más licencias cortas (hasta 3 días). | `state.absences` con tipo Licencia |
| Rotación | Dotación al inicio y al cierre, ingresos, salidas, motivos, permanencia media y quienes se fueron antes de 3 meses. «Registrar una salida» deja a la persona inactiva con fecha y motivo. | `employee.endDate`, `exitReason`, `exitNote`, `rehire` |
| Costo de ausencias | Lo pagado en jornadas adicionales para cubrir cada ausencia y los turnos que quedaron sin cubrir. | `state.additional` (`replacedEmployeeId`, `absenceId`) |
| Postulantes | Tablero por etapa (nueva, entrevista, a prueba, contratada, descartada), CV en Storage (`maintenance/POSTULANTES/<año>`). «Contratar» crea la ficha en Trabajadores y ofrece empezar la inducción. Referidas: quién recomendó a quién, sin bono. | `state.hrApplicants`, `employee.referredBy` |
| Evaluación 6 meses | Junta las evaluaciones mensuales aprobadas del semestre, trae sus metas y permite marcar logrado / en parte / no logrado y dejar las del semestre siguiente. Se imprime con firmas. | `state.hrReviews` = `{employeeId, semester: 'AAAA-S1/S2', goals[], summary, next, avg, months}` |
| Capacitación | Nuevas de los últimos 90 días sin inducción (abre la inducción de Capacitaciones: `TrainingUI.newInduction`). Capacitación grupal: un curso, una fecha, varias personas; suma un registro por persona a la matriz y entrega lista de asistencia y certificados. | `state.trainingSessions`, `state.trainingRecords[].sessionId` |

### Firma en el portal

Migración `supabase/migrations/20270130120000_rrhh_firma.sql` (requiere `20270102120000_portal_operacion.sql`):

- agrega los tipos `contract`, `annex` y `warning` a `portal_items` y sube el tope de `data` a 60 KB (el texto completo
  del contrato va en `data.text`);
- `portal_item_save` exige persona y referencia para esos tipos y, si ya está firmado, no deja cambiar la persona, el
  título ni el texto (sí archivar). Para corregir algo firmado se hace un anexo.

Rollback: `supabase/rollback/20270130120000_rrhh_firma.rollback.sql`. Prueba: `supabase/tests/rrhh_firma_local.sql`.

En el portal (`src/modules/worker-portal/worker-portal-rrhh.js`), «Para firmar» muestra el texto completo; tiene
que marcar «Leí el documento completo» antes de «Firmo» (contrato o anexo) o «Recibí copia» (amonestación). Lo
firmado queda en Solicitudes › «Mis documentos».

## Para el contador (`contador`)

Archivos: `src/modules/accounting/accounting-calc.js` (con `accounting-calc.test.js`) y `accounting.js`.

- **F29 y libros**: débito = ventas de la tienda como boletas con IVA incluido (`sales_history`) + factura de comisión
  a la distribuidora (`FuelCalc`); crédito = facturas aprobadas del mes por fecha de emisión. Sin desglose, el neto
  se estima con total ÷ 1,19; el combustible en consignación no da crédito. Cada factura se puede corregir (neto, IVA,
  exento, crédito: `invoice.neto`, `iva`, `exento`, `credit`). Tasa de PPM en `settings.ppmRate` y remanente del mes
  anterior en `settings.f29Carry[mes]`. Excel con hojas «Resumen F29», «Libro de ventas» y «Libro de compras». Los
  códigos son referenciales y no incluye retenciones ni impuesto único: lo revisa el contador.
- **Año contra año**: ventas, litros, comisión, compras, adicionales, faltantes, días de licencia y dotación del mes
  contra el mismo mes del año anterior.
- **Distribuidora**: litros por día y producto, comisión y tramo, reclamos por diferencias (`state.fuelClaims`),
  auditorías de la distribuidora (`state.inspections`) y el resumen de efectivo importado (`cash_aramco_days`). El
  nombre de la distribuidora se guarda en `settings.distributorName`. Sin logo.
- **Informe anual**: los 12 meses de Resultado del mes (`MonthResultCalc`), totales, comparación con el año anterior y
  personas (rotación y licencias). Para conversar la renta con el contador o mostrar a los socios.

## Reuniones (`reuniones`)

Archivo: `src/modules/meetings/meetings.js`. `state.meetings` = `{id, date, title, attendees[], notes, tasks: [{id,
text, ownerId | owner, due, doneAt}]}`. El responsable puede ser alguien de la dotación o un nombre libre. Las tareas
vencidas aparecen en la Bandeja.

## Pruebas

- `node src/modules/hr/hr-calc.test.js` y `node src/modules/accounting/accounting-calc.test.js` (también en
  `herramientas/verificar-app.js`).
- `NODE_PATH=/opt/node-tools/node_modules node herramientas/pruebas-navegador/correr.js rrhh`.
- `bash herramientas/verificar-supabase.sh` corre `supabase/tests/rrhh_firma_local.sql`.
