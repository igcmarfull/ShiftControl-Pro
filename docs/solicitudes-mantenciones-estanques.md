# Solicitudes, Mantenciones y Estanques

Tres vistas agregadas en diciembre de 2026. Comparten estilos en
`src/ui-estacion.css` (clase raíz `.sx`, prefijos `rq-`, `mt-` y `tk-`) y
publican sus pendientes en la Bandeja ADMIN mediante
`window.ShiftControlInboxSources` (lista de funciones que devuelven filas con
el mismo formato que la bandeja).

> **Requiere la migración `supabase/migrations/20261219120000_requests_tank_readings.sql`.**
> Sin ella el administrador puede usar todo, pero las solicitudes y los
> varillajes que registra una jefa no quedan guardados en el servidor (la app
> lo avisa a los 9 segundos) y no se pueden subir certificados de
> mantenciones.

## Solicitudes (`requests`)

- Archivos: `src/modules/requests/requests-calc.js` (cálculo, con pruebas en
  `requests-calc.test.js`) y `src/modules/requests/requests.js` (vista y
  `window.RequestModule`).
- Datos: `state.requests`, uno por solicitud:
  `{id, type, employeeId, from, to, swapWithId, newShift, reason, status,
  requestedBy, requestedAt, decidedBy, decidedAt, decisionNote,
  appliedAbsenceId}`.
- Tipos: Vacaciones, Permiso y Cambio de turno. Estados: `pendiente`,
  `aprobada`, `rechazada`.
- Las jefas (isla y tienda, acción `requests.create`) crean solicitudes para
  el personal de su área y pueden anular las pendientes. El servidor fuerza
  `status: 'pendiente'`, completa `requestedBy`/`requestedAt` y no deja
  modificar ni borrar una solicitud ya decidida.
- El administrador ve la dotación por turno de los días afectados (antes y
  después), las advertencias cuando un turno queda con una persona o vacío y
  una sugerencia de reemplazo (`findReplacementCandidates`).
- Aprobar una ausencia llama a `commitAbsenceRecord()` de `index.html` (la
  misma función que usa el formulario de Ausencias): registra la ausencia y
  sincroniza las ejecuciones. Aprobar un cambio de turno actualiza la
  planificación con `PlanningModule.upsertMany`. Ambas se pueden deshacer.
  No se aprueba en meses cerrados ni un cambio de turno con fecha pasada.
- El menú muestra un contador de pendientes; las pendientes con advertencia de
  dotación aparecen primero en la Bandeja ADMIN.

## Mantenciones (`maintenance`, solo administrador)

- Archivos: `src/modules/maintenance/maintenance-calc.js` (frecuencias,
  vencimientos y línea de 12 meses, con pruebas) y
  `src/modules/maintenance/maintenance.js`.
- Datos: `state.maintenance`:
  `{id, name, category, frequencyMonths, provider, phone, lastDone, nextDue,
  cost, notes, certificate:{path,name,...}, history:[...]}`.
  `frequencyMonths = 0` es una mantención que se hace una sola vez.
- Estado: vencida, por vencer (30 días), al día o sin fecha. Si `nextDue` está
  vacío se calcula con el último servicio y la frecuencia.
- «Marcar como hecha» guarda fecha, costo, nota y certificado en el historial
  (máximo 30) y calcula el próximo vencimiento.
- Los certificados van al bucket privado `shiftcontrol-evidence` en
  `<empresa>/maintenance/GENERAL/<año>/<archivo>`; solo el administrador puede
  subirlos y verlos (`can_access_evidence_path`).
- Una lista sugerida (extintores, calibración de surtidores, hermeticidad de
  estanques, SEC, seguros, etc.) se carga cuando no hay ninguna.
- Vencidas y por vencer aparecen en la Bandeja ADMIN.

## Estanques (`tanks`, administrador y Jefa de Isla)

- Archivos: `src/modules/tanks/tanks-calc.js` (tabla de aforo, cuadratura y
  autonomía, con pruebas) y `src/modules/tanks/tanks.js` (vista,
  `window.TankModule` y `window.TanksUI`).
- Configuración (solo administrador) en `settings.fuelTanks`:
  `[{id, name, capacity, minPct, color, product, aforo:[[cm, litros], ...]}]` y
  `settings.fuelTankTolerance` (% de lo vendido, 0,5 por defecto). La tabla de
  aforo se pega como texto, una fila `cm;litros` por línea (sirve copiarla
  desde Excel). Sin tabla, el varillaje se anota directo en litros.
- Registros en `state.tankReadings`, siempre con `area: 'ISLA'`:
  - varillaje `{kind:'varillaje', tankId, date, time, cm, liters,
    soldLiters, soldSource, note, createdBy, createdAt}` (`soldSource:'pos'`
    con `soldLiters: null` cuando los litros salen del informe);
  - recepción `{kind:'recepcion', tankId, date, time, guide, liters, note,
    createdBy, createdAt}`.
- Cuadratura de cada varillaje contra el anterior del mismo estanque:
  teórico = litros anteriores + recepciones entre ambos − litros vendidos;
  diferencia en litros y en % de lo vendido. Fuera de la tolerancia se marca
  en rojo y pide confirmación al guardar.
- Los litros vendidos se toman solos del informe del POS que se importa en
  Comisiones (si el estanque tiene su producto configurado), o se anotan a
  mano. Ver `docs/vacaciones-litros-informe-mensual.md`.
- Nivel estimado = último varillaje + recepciones posteriores. Autonomía =
  nivel ÷ promedio diario vendido (últimos 7 varillajes con venta). «Pedir
  carga» cuando el nivel queda en el mínimo configurado o menos.
- La Jefa de Isla registra varillajes y recepciones (acción `tanks.record`);
  solo el administrador configura estanques y elimina registros. La Jefa de
  Tienda no ve la vista.
- Varillajes que no cuadran (últimos 3 días) y estanques bajo el mínimo
  aparecen en la Bandeja ADMIN.

## Base de datos (`20261219120000_requests_tank_readings.sql`)

Redefine las funciones de la fase 1 (`20261014021748`) para que las jefas
lean y guarden `requests` (por trabajador, como `absences`) y `tankReadings`
(por área, como `incidents`), y `can_access_evidence_path` (`20261014013820`)
para la carpeta `maintenance` (solo administrador). La prueba local es
`supabase/tests/solicitudes_estanques_local.sql`. Para revertir, volver a
ejecutar las definiciones de esas dos migraciones.
