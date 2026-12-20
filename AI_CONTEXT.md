# Contexto para IA

## Resumen

ShiftControl Pro es una SPA de navegador en español, sin build ni dependencias instaladas localmente. Se inicia abriendo `index.html`. El repositorio está en una modularización incremental, pero el monolito sigue siendo el núcleo del sistema.

Fecha de este levantamiento: 26 de julio de 2026. Las áreas, la autenticación y Supabase se actualizaron el 14 de octubre de 2026 (ver `docs/architecture.md` y `docs/auditoria-2026-10-14.md`); la lista de scripts de más abajo es la de julio, y la fuente de verdad es el orden de las etiquetas `<script>` de `index.html`.

## Leer primero

1. `SHIFTCONTROL_OS.md`
2. `docs/architecture.md`
3. `docs/modules.md`
4. `docs/coding-standards.md`
5. `AGENTS.md`

## Hechos esenciales

- `index.html` contiene aproximadamente 17.000 líneas y concentra DOM, CSS inline, datos iniciales, renderizadores, eventos, autenticación local y la mayoría de los flujos.
- `src/v20-interface.css` y `src/v20-interface.js` agregan la interfaz vigente.
- La única dependencia externa cargada es `@supabase/supabase-js@2` desde jsDelivr.
- La integración entre archivos se hace con globals: `window.state`,
  `window.ShiftControlState` y los módulos de trabajadores, planificación,
  asistencia, jornadas adicionales, ausencias, feriados, auditoría,
  configuración y cierres.
- No hay `package.json`, bundler, imports ESM, servidor de aplicación ni linter. Sí hay pruebas y CI (ver más abajo). `supabase/` contiene migraciones, Edge Functions (`assign-chief`, `invite-worker`, `notify`) y scripts SQL (`supabase/tests/`, `supabase/rollback/`).
- Supabase aplica RLS por empresa y área. Las fases 1 y 2 del aislamiento de `app_state` están aplicadas (la fase 2, `20261014200100`, el 14-10-2026: `app_state` solo para el administrador; ver `docs/fase2-aislamiento-app-state.md`). No aplicar migraciones ni tocar producción sin autorización expresa.

## Estado y persistencia

- El estado principal se crea en `index.html` y se lee inicialmente desde `localStorage`.
- `window.ShiftControlState` mantiene la referencia canónica. Su operación
  `replace()` sincroniza `state`, `window.state` y `ShiftControlState.data` sin
  clonar ni normalizar el objeto recibido.
- `src/storage.js` reemplaza `window.save` por un wrapper que conserva el guardado local y programa un `upsert` a Supabase.
- Supabase usa la tabla `app_state`, una fila identificada por la clave de `src/config.js` y un campo JSON `data`.
- Incidencias operativas, checklists, entregas, evaluaciones, autenticación, finanzas, depósitos, tareas y otros datos auxiliares también usan claves separadas de almacenamiento del navegador.

No asumir que `window.AppState` es canónico: hoy solo se declara y se marca como inicializado.

## Inventarios

El módulo `src/modules/inventory/` (vista `inventory`) tiene almacenamiento propio en tablas `inv_*` de Supabase y no pasa por `state` ni `save()`. Las migraciones `20261015000100/200/300` están aplicadas en producción; sin ellas la vista muestra un aviso. No escribir inventario en `app_state`. Ver `docs/inventarios.md`.

Solicitudes (`state.requests`), Mantenciones (`state.maintenance`) y Estanques (`settings.fuelTanks`, `state.tankReadings`) viven en `app_state` y publican pendientes en la Bandeja ADMIN mediante `window.ShiftControlInboxSources`. Para que las jefas guarden solicitudes y varillajes se usa la migración `20261219120000` (aplicada en producción el 19-12-2026, igual que `20261218120000`). Ver `docs/solicitudes-mantenciones-estanques.md`.

Saldo de vacaciones (`src/modules/vacations/`, pestaña de Solicitudes, saldo inicial en `employee.vacationOpening`), litros por producto del POS para Estanques (`settings.fuelProductLiters`, guardado por Comisiones al importar) e informe mensual en PDF (`src/modules/monthly-report/`, botón en Reportes, imprime con `body.print-monthly` dentro de `#printPortal`) no necesitan migración. Ver `docs/vacaciones-litros-informe-mensual.md`.

Informe diario del controlador de surtidores y guías de despacho (`src/modules/tanks/fuel-report-calc.js`, `fuel-reports.js`): pestañas de Estanques (Informe diario, Agua, Cuándo pedir, Surtidores, Descargas y guías) y panel «Informe del controlador vs. POS» en Comisiones. Se guardan en `state.tankReadings` como `kind:'informe'` (`inf-<período>`) y `kind:'guia'` (`guia-<número>`), sin migración. `InvoicePdf.extractText(file, maxPages)` lee 4 páginas si no se indica. Aviso `fuel_report` en `notify` (preferencia `fuel`): requiere volver a publicar la función. Ver `docs/combustible-informes.md`.

Cierre de mes guiado (vista `monthClose`, `src/modules/month-close/`), análisis de faltantes (Finanzas → Faltantes → «Análisis», `src/modules/shortages/shortages-analysis*.js`), Ficha 360 (vista oculta `profile`, `EmployeeProfile.open(id)`, también para jefas sin montos) y calendario de pagos (vista `payments`, `src/modules/payments/`) no necesitan migración. Colecciones nuevas solo del administrador: `state.payments` y `state.monthCloseSteps`. Ver `docs/cierre-faltantes-ficha-pagos.md`.

Pedido sugerido (Inventarios → pestaña `ped`, `src/modules/inventory/inventory-order*.js`) y Resultado del mes (vista `monthResult`, `src/modules/month-result/`) no guardan datos ni necesitan migración. El Portal de la trabajadora (`src/modules/worker-portal/`) usa el rol `WORKER`, que NO está en `company_memberships`: vive en `worker_accounts` y solo lee con funciones `worker_portal_*` (migración `20261222120000` y Edge Function `invite-worker` en producción; migración `20261223120000` con `worker_portal_cancel_request` pendiente de aplicar). Una sesión `WORKER` no carga el estado ni el panel (`openWorkerPortalIfWorker()` en `index.html`, `resolveContext()` devuelve null). No agregar trabajadoras a `company_memberships`. Sus estilos (6 temas) están en `src/modules/worker-portal/worker-portal.css` y todos van dentro de `#workerPortal`, porque la ficha del trabajador del panel también usa clases `wp-*`. Ver `docs/pedido-resultado-portal.md`.

Historial (`history`), Control legal (`legal`), Avisos al celular (`pushAlerts`, `src/push-client.js`, `sw.js`, Edge Function `notify`), cambio entre compañeras en el portal, Resumen de la semana (`weekSummary`), Edición en vivo (`src/live.js`, canal Realtime privado `sc-live:<company_id>`) y Vencimientos (`expiries`, `doc.expires`) están en `docs/historial-legal-avisos-vivo.md`. Las migraciones `20261223120000` a `20261227120000` ya están aplicadas en producción (`20261226120000` renombra `worker_portal_data` y `worker_portal_request` a `sc_worker_portal_*_base` y las envuelve), y la Edge Function `notify` está publicada con sus secretos. Pendiente de aplicar: `20261228120000` (pestaña «Mi mes» del portal: `worker_portal_my_month` entrega a la trabajadora sus evaluaciones aprobadas y sus faltantes de caja; ver `docs/pedido-resultado-portal.md`). La clave privada VAPID nunca va al repositorio (ver `docs/avisos-celular.md`).

Turnos disponibles (`src/modules/open-shifts/`, pestaña de Solicitudes, `state.openShifts`; portal: tarjeta «Turnos disponibles»), reacomodo del generador del rol y simulador «¿Cuánta gente necesito?» (Planificación rol) están en `docs/turnos-disponibles-generador-simulador.md`. La migración `20261229120000` (`worker_portal_open_shifts` y `worker_portal_take_shift`, con la revisión legal en el servidor `sc_open_shift_check`) ya está aplicada; falta volver a publicar `notify` (eventos `open_shift_*`).

Resumen para contabilidad (Cierre de mes, `src/modules/month-summary/`), Costo de turnos extra (vista `extraCost`, `src/modules/extra-cost/`), Para leer y firmar (vista `signDocs`, `src/modules/sign-docs/`, tarjeta del portal) y ¿Cuándo hay más pega? (Análisis de ventas, `src/modules/sales-analysis/sales-hourly*.js`, `state.salesHourly` solo con el número de ventas por hora) están en `docs/resumen-costo-firma-ventas-hora.md`. La migración `20261230120000` (bucket `sign-documents`, tablas `sign_documents` y `sign_records`, `worker_portal_sign_docs` y `worker_portal_sign_doc`) ya se aplicó; falta confirmar que se volvió a publicar `notify` (evento `sign_doc_reminder`).

Números de tienda (Inventarios → pestaña `num`, `src/modules/inventory/inventory-insights*.js`): margen, venta perdida, vencimientos, plata parada, mermas en plata y conteo rápido. Los costos van en `state.productCosts` y los enlaces de facturas en `state.productCostLinks` (solo administrador, sin migración; Costo de facturas los guarda con «Guardar costos en Inventarios»). El conteo rápido usa tablas propias (`inv_quick_count_config`, `inv_quick_counts`) y la tarjeta del portal; migración `20261231120000`, pendiente de aplicar. Ver `docs/numeros-tienda.md`.

Pruebas: `node herramientas/verificar-app.js` (sintaxis, `*.test.js`, pruebas de Edge Functions y referencias de `index.html`), `herramientas/verificar-supabase.sh` (migraciones y `supabase/tests/*_local.sql` en PostgreSQL 16) y `herramientas/pruebas-navegador/correr.js` (Chromium con Supabase falso). Las tres corren en GitHub Actions (`.github/workflows/pruebas.yml`). Plan para achicar `index.html`: `docs/plan-index-html.md`.

## Orden de carga relevante

Antes del bloque monolítico se cargan:

1. `src/app/state-manager.js`
2. `src/modules/employees/employees.js`
3. `src/modules/settings/settings.js`
4. `src/modules/additional/additional.js`
5. `src/modules/absences/absences.js`
6. `src/modules/holidays/holidays.js`
7. `src/modules/audit/audit.js`
8. `src/modules/daily-closures/daily-closures.js`
9. `src/modules/planning/planning.js`
10. `src/modules/month-closures/month-closures.js`
11. `src/modules/attendance/attendance.js`

Estos archivos están disponibles para la inicialización y normalización del
estado.

Al final del documento se cargan, en orden relevante:

1. CDN de Supabase.
2. `src/config.js`
3. `src/v20-interface.js`
4. `src/storage.js`
5. `src/app/state.js`
6. `src/app/bridge.js`
7. fallback inline de `EmployeeModule`, que no reemplaza el módulo ya cargado
8. `src/app/app.js`
9. inicialización ligada a `DOMContentLoaded`

`src/storage/local.js`, `src/storage/supabase.js` y `src/storage/sync.js` no se cargan desde el documento actual. Los archivos `employees-schema.js`, `employees-service.js` y `employees-ui.js` están vacíos.

## Riesgos de compatibilidad

- Cambiar el orden de scripts puede romper dependencias globales.
- Hay funciones redefinidas o envueltas por capas históricas de la interfaz.
- Existen dos representaciones nominales de estado (`AppState` y el estado legacy), pero solo la segunda alimenta el runtime.
- La inicialización de almacenamiento aparece tanto al cargar `src/storage.js` como desde `initApp()`.
- Parte de la persistencia está en el objeto principal y parte en claves locales independientes.
- Toda sustitución completa debe usar `ShiftControlState.replace()`. Undo, redo,
  importación y recuperación remota ya usan esta operación.

## Forma correcta de razonar sobre un cambio

1. Encontrar el elemento o función en `index.html`.
2. Buscar redefiniciones posteriores del mismo símbolo.
3. Identificar qué archivo externo se carga y en qué orden.
4. Seguir la escritura desde el módulo hasta `ShiftControlState.save()`, `save()` y almacenamiento.
5. Distinguir el código presente del código efectivamente cargado.
6. Verificar el comportamiento en navegador y la consola si se autoriza modificar la aplicación.

No inferir requisitos desde los documentos `CAMBIOS_V*.md` ni desde archivos vacíos. Esos archivos son antecedentes, no especificaciones vigentes.
