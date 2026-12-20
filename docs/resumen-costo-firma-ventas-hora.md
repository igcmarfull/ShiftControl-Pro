# Resumen para contabilidad, costo de turnos extra, documentos para firmar y ventas por hora

Cuatro funciones que se agregaron juntas:

1. **Resumen del mes para contabilidad** (Cierre de mes): Excel con una hoja por persona.
2. **Costo de turnos extra** (vista `extraCost`): cuánto se paga en extras por motivo y la comparación con contratar.
3. **Para leer y firmar** (vista `signDocs` y portal): reglamento interno, protocolo Ley Karin u otros; cada
   trabajadora toca «Leí y acepto» y queda el registro. Migración `20261230120000`, **pendiente de aplicar**.
4. **¿Cuándo hay más pega?** (dentro de Análisis de ventas): mapa de calor de ventas por día y hora y ventas por
   hora por persona en cada turno.

Solo la 3 necesita Supabase. Las demás viven en el estado de la app o no guardan nada.

## 1. Resumen del mes para contabilidad

- En **Cierre de mes** hay una fila nueva, «Resumen para contabilidad», y una tabla con una línea por persona:
  turnos, horas, domingos, festivos, extras, reemplazos, vacaciones, licencias, permisos y faltantes.
- **Descargar Excel** (`resumen_contabilidad_AAAA_MM.xlsx`) trae:
  - **Resumen**: la misma tabla con totales.
  - **Una hoja por persona**: cada día del mes con lo planificado, lo registrado, horas, si fue domingo o festivo,
    adicionales y faltantes. Domingos y festivos en rojo. «Sin registrar» marca turnos planificados que ya pasaron
    sin asistencia.
  - **Faltantes** y **Adicionales**: el detalle.
- No incluye sueldos: la liquidación sigue siendo la del botón de siempre.
- Código: `src/modules/month-summary/month-summary-calc.js` (cálculo puro, con pruebas) y
  `month-summary-excel.js` (usa `ReportExcel.kit`, el mismo estilo de los otros Excel).

## 2. Costo de turnos extra

- Vista **Costo de turnos extra** (Dinero y reportes, solo administrador), con área Isla / Tienda / Todo.
- Toma los adicionales de los últimos 12 meses y los separa por motivo:
  - **Pago de domingo** (`source:'sunday'`).
  - **Licencias**, **Vacaciones**: según el estado del día de la persona reemplazada (asistencia o ausencia).
  - **Falta de gente y otros**: el resto.
- Gráfico de barras apiladas por mes con línea de promedio, tooltip y vista de tabla. Indicadores: total de los
  últimos 12 meses, promedio al mes, motivo que más pesa y cuánto costaría contratar.
- **¿Extras o contratar?** compara «Hoy» (la dotación activa del área con los sueldos del simulador + el promedio
  real de extras por vacaciones y falta de gente) con las alternativas que se probaron en el simulador
  «¿Cuánta gente necesito?» (Planificación rol). Licencias y pago de domingo se muestran aparte porque se pagan igual.
- **PDF para el abogado**: hoja A4 con el gráfico, la tabla por mes y la comparación.
- No guarda nada. El simulador ahora recuerda las alternativas probadas (`shiftcontrol.rolPlanning.prefs`, en el
  navegador), por eso aparecen en esta vista.
- Código: `src/modules/extra-cost/` y `MonthSummaryCalc.extraCost` / `motive` en `month-summary-calc.js`.

## 3. Documentos para leer y firmar

### Cómo funciona

1. El administrador entra a **Para leer y firmar** (Personas) y toca **Subir documento**: título, descripción
   opcional y el PDF (hasta 10 MB). Puede avisar al celular a las trabajadoras.
2. En su portal, la trabajadora ve la tarjeta **Para leer y firmar**, abre el PDF, marca «Leí el documento completo»
   y toca **Leí y acepto**. Los ya aceptados quedan en la pestaña de su cuenta.
3. El administrador ve por documento quién aceptó (con fecha y hora) y quién falta, marca a quienes no tienen
   portal, y puede **Recordar** (aviso al celular a las que faltan), **Imprimir** una hoja de toma de conocimiento
   con columna de firma para quienes firman en papel, descargar el **Registro (Excel)** con la huella SHA-256 del
   archivo, y **Archivar** o volver a publicar.

### Supabase (`20261230120000_documentos_firma.sql`, pendiente de aplicar)

- Bucket privado `sign-documents` (solo PDF, 10 MB). Ruta `<empresa>/<id>.pdf`.
- `public.sign_documents`: los documentos. Solo el administrador de la empresa los lee, crea y archiva. No se borran
  (las firmas apuntan a ellos). El trigger `sc_sign_documents_guard` no deja cambiar el archivo, la huella ni la
  empresa de un documento ya publicado.
- `public.sign_records`: una fila por documento y trabajadora, con la hora del servidor y la huella del archivo.
  Solo la crea `worker_portal_sign_doc` (security definer). Nadie la cambia ni la borra.
- `sc_sign_file_access`: el administrador sube y lee; una trabajadora solo lee el PDF de un documento activo de su
  empresa.
- `worker_portal_sign_docs()` y `worker_portal_sign_doc(p_id)` para el portal.
- Se puede correr dos veces. Reversión: `supabase/rollback/20261230120000_documentos_firma.rollback.sql` (borra
  también los registros de firma). Prueba: `supabase/tests/documentos_firma_local.sql`.
- Sin la migración, la vista muestra «Falta activarlo en Supabase» y el portal no muestra la tarjeta.
- El recordatorio usa el evento `sign_doc_reminder` de la Edge Function `notify`, que hay que **volver a publicar**.

### Alcance legal

«Leí y acepto» deja constancia de que la trabajadora recibió y leyó el documento (quién, cuándo y qué versión exacta
del archivo). No es firma electrónica avanzada. Para documentos que la exigen, o si el abogado lo pide, se imprime la
hoja de toma de conocimiento y se firma en papel.

## 4. ¿Cuándo hay más pega? (ventas por hora)

- Al subir el «Reporte de Transacciones Realizadas» en **Análisis de ventas**, se guarda en el estado de la app
  (`state.salesHourly`) **solo el número de ventas por hora de cada día**: sin clientes, RUT, montos ni operadoras.
  Formato: `{'2026-12-01': '0,0,1,…'}` (24 números como texto, para que la fusión de 3 vías trate cada día como un
  dato entero).
  - No cuenta ventas anuladas ni el día de hoy (puede estar a medias).
  - Si un día ya estaba, queda la versión con más ventas: subir el mismo archivo dos veces no duplica.
  - Guarda los últimos 400 días.
- Debajo de la carga aparece la sección **¿Cuándo hay más pega?**:
  - Indicadores: semanas con datos, hora más cargada, turno más exigido (ventas por hora por persona) y horas más
    tranquilas.
  - Mapa de calor lunes a domingo × 24 horas con el promedio de ventas, 8 semanas / 4 semanas / todo. Rampa azul:
    en oscuro, más claro = más ventas; en claro, más oscuro = más ventas. Los cuadros rayados son días sin datos.
  - Fila «turno» con cuántas personas hay en promedio en cada turno según la planificación (Isla, Tienda o todas).
  - Tarjetas por turno: personas y ventas por hora por persona; si el fin de semana es más de un 15 % más pesado, lo
    destaca.
  - «Ver como tabla» con los números.
- Los turnos usan los horarios de Configuración (A noche, B mañana, C tarde). El turno de noche suma las horas del
  día siguiente.
- `state.salesHourly` es solo del administrador: las funciones de jefatura no la entregan ni la aceptan, y no
  necesita migración (igual que `state.monthCloseSteps`).
- Código: `src/modules/sales-analysis/sales-hourly-calc.js` (puro, con pruebas) y `sales-hourly.js` /
  `sales-hourly.css`. `sales-analysis.js` llama a `SalesHourlyUI.store()` al leer el archivo y pinta
  `SalesHourlyUI.html()`; si algo falla ahí, el análisis de ventas sigue igual.

## Pruebas

- `node herramientas/verificar-app.js`: `month-summary-calc.test.js`, `sales-hourly-calc.test.js` y
  `notify.test.mjs` (destinatarias del recordatorio).
- `herramientas/verificar-supabase.sh`: `documentos_firma_local.sql`.
- Navegador (`herramientas/pruebas-navegador/`): cierre con resumen, costo de turnos extra con PDF, documentos para
  firmar (también sin migración), ventas por hora (con un XLSX falso) y documento para firmar en el portal.
