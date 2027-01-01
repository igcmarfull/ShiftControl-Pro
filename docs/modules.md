# Módulos actuales

## Criterio de clasificación

Este inventario diferencia:

- **activo**: `index.html` carga el archivo y el runtime lo consume;
- **monolítico**: la funcionalidad existe dentro de `index.html`;
- **presente, no integrado**: el archivo existe, pero no se carga en el documento;
- **vacío**: el archivo existe sin implementación.

## Módulos técnicos extraídos

### Estado de aplicación

| Pieza | Estado | Responsabilidad observada |
|---|---|---|
| `src/app/state-manager.js` | Activo | Mantiene la referencia canónica, la reemplaza con `replace()`, la expone con `get()`/`set()` y delega en `save()`. |
| `src/app/state.js` | Parcial | Declara `AppState`; solo se observa el uso de `initialized`. |
| `src/app/app.js` | Activo | Ejecuta el bootstrap de almacenamiento, sincroniza estado legacy y marca inicialización. |
| `src/app/bridge.js` | No iniciado | Publica `ShiftControlBridge.start()`, sin llamada observada. |

### Trabajadores

Archivo activo: `src/modules/employees/employees.js`.

API observada:

- `getAll()`;
- `find(id)`;
- `count()`;
- `create(data)`;
- `update(id, data)`;
- `remove(id)`;
- `addDocument(id, document)`;
- `removeDocument(id, index)`.

Opera sobre `state.employees`. Las altas evitan duplicados por RUT o nombre, agregan identificador, fecha de ingreso y estado activo. Las operaciones CRUD principales guardan mediante `ShiftControlState.save()`. La adición y eliminación de documentos modifican el estado, pero en el propio módulo no llaman a `save()`.

Integración observada: listados, selectores, fichas, importación CSV, planificación, operación diaria, reportes, evaluaciones y finanzas consultan `EmployeeModule`.

Archivos vacíos:

- `src/modules/employees/employees-schema.js`;
- `src/modules/employees/employees-service.js`;
- `src/modules/employees/employees-ui.js`.

No se les debe atribuir responsabilidades todavía.

### Planificación

Archivo activo: `src/modules/planning/planning.js`.

**Refuerzos** (Operación del día → «+ Refuerzo»): abre «Registrar jornada adicional» con la fecha del día y motivo «Refuerzo». Una jornada adicional manual (`source` vacío o `manual`, sin reemplazo) de alguien que ese día no tiene turno de trabajo en la Planificación sale en la Operación del día con la etiqueta «Refuerzo» (`todayRefuerzoRows`), se confirma como cualquiera y queda en el Centro de pagos; no escribe en el rol.

**Importar rol desde Excel** (Herramientas → «Importar rol desde Excel»; `planning-import-calc.js` + `planning-import.js`): lee una malla hecha a mano (hoja «Publicar» o la primera con una fila «Nombre» y los días 1..31). Códigos: M→B, T→C, N→A el día en que sale (S el día 1 = noche del 31-12), L/C/S→D (la L del Excel es libre, no licencia), M*/T* o una hoja «Nombre | Día | Horario» → turno corto con `horario`; celdas vacías (part-time) no se escriben. Mes y año salen del título («TURNOS ISLA: ENERO 2027») o se eligen. Empareja cada nombre con una trabajadora (acepta abreviaturas como «M. Alejandra C.»; en empate no adivina), muestra cuántos días son nuevos y cuántos reemplazan, no deja la misma trabajadora en dos filas ni importar un mes cerrado, y escribe con `upsertMany` después de `snapshot()` (se puede deshacer).

**Confirmación del rol** (Herramientas → «Confirmación del rol»; `src/modules/acuses/rol-confirm.js`): manda a cada trabajadora su rol del mes al portal con «Vi mi rol» y muestra quién confirmó y a quién le cambió el rol después. Ver `docs/acuses-y-socio.md`.

API observada:

- `getAll()`;
- `find(employeeId, date)`;
- `create(data)`;
- `remove(id)`;
- `clearEmployee(employeeId, date)`;
- `removeEmployeePlans(employeeId)`;
- `upsertMany(list, {save})`: misma regla que `create()` para muchos registros, con un solo guardado (lo usa «Importar rol»; con `{save:false}` el llamador guarda).

Opera sobre `state.plans`. `create()` actualiza un registro existente para trabajador y fecha o crea uno nuevo. Las mutaciones guardan mediante `ShiftControlState.save()`.

**Planificación rol** (`src/modules/rol-planning/`, vista `rolPlanning`, solo administrador; escribe con permiso `planning.manage`): genera en el navegador el rol anual de turnos rotativos 24/7 (M 07-15, T 15-23, N 23-07) para la cantidad de personas que se elija (por defecto, las activas del área Isla; cada puesto lo ocupa un trabajador o queda «por contratar», que se planifica pero no se guarda; jornada por defecto 42 h), con la dotación mínima por turno, y lo revisa con una revisión legal independiente del generador (jornada semanal legal y pactada, 10 h diarias, descanso entre jornadas, 6 días seguidos, descanso semanal y compensatorios por festivo, 2 domingos libres al mes, 7 domingos adicionales por año de contrato del art. 38 bis, feriados irrenunciables, ausencias, dotación, cambio de hora de Chile). Solo deja guardar un rol con 0 incumplimientos legales. Si la gente no alcanza para la dotación, entrega el mejor rol legal posible con los turnos sin cubrir marcados y busca, probándolas con el mismo generador y la misma revisión, qué falta: cuántas personas más de jornada completa, cuántas part-time solo de sábado, domingo y festivos (hasta 20 h, art. 38 inc. 5) y qué turnos haría cada una, o qué dotación sí cabe con la gente actual (`crearRecomendador`). Opción «pacto de jornada promedio (art. 22 bis)»: si está firmado, permite semanas de hasta 45 h, no más de 2 seguidas, con promedio ≤ jornada legal y pactada en ciclos de 4 semanas (la revisión lo comprueba). Con el pacto marcado se elige quién lo firmó (`trabajadores[].pacto:false` para quien no; esa persona sigue con su semana normal) y el botón «Hacer el anexo del pacto» abre el modelo «Anexo · Pacto de jornada promedio» de Documentos, con el calendario del primer ciclo tomado de la Planificación (también desde Personas → «Pacto de jornada»). Opción «3 de los 7 domingos adicionales en sábado (art. 38 bis)»: con acuerdo escrito, cada persona de jornada completa puede trabajar 3 domingos más al año y, a cambio, tiene al menos 3 fines de semana completos libres por año de contrato (el generador los reserva y la revisión los comprueba; `input.sabados`, 0 a 3). Opción «Si falta gente, usar turnos cortos para un sexto turno» (`input.turnosCortos`, activada por defecto en la pantalla): en el reacomodo, si a una persona sin pacto le cabe un sexto turno en la semana solo con una hora menos, se acortan turnos de mañana (07:00–14:00) o tarde (16:00–23:00) de esa semana, uno por turno y día y solo donde hay otra persona en ese turno; al final vuelven a ser normales los que ya no hacen falta. El resultado trae `cortos` (`'id|AAAA-MM-DD'`), la revisión mide la hora menos (`input.cortos`) y avisa si un turno corto queda sin compañera; `aPlanes` guarda esos días con `horario` ('07:00–14:00' o '16:00–23:00'), `desdePlanes` los lee de vuelta, la Planificación y el portal los muestran, y si el código del día cambia a mano el horario corto se borra (`PlanningModule`). Las noches salen en bloques de 2 (a veces 3) con un día libre después del día en que sale. La grilla muestra por persona los domingos trabajados en el año hasta el fin del mes que se ve, con el máximo; «Guardar solo [mes]» escribe en la Planificación solo ese mes. Opción «Armar solo el mes de [mes de inicio], como un rol a mano» (`input.hasta` = fin de ese mes y `input.domingosAlMaximo`): planifica un mes a la vez, sin repartir los domingos parejo en el año (cada mes usa los que permite, 2 libres por persona, hasta agotar el cupo del año); la revisión mira solo hasta `hasta`, se guarda solo ese mes y un aviso calcula en qué mes cada persona llega a su máximo de domingos del año si se sigue a ese ritmo. Fila opcional de dotación para los feriados irrenunciables. Regla única para isla y tienda: quien trabajó un irrenunciable no puede trabajar ese mismo feriado el año siguiente; el generador además prefiere (sin exigirlo) que no lo trabaje más de la mitad de quienes no tienen registro del año anterior. La revisión deja por persona el registro de cada festivo trabajado y sus días libres de compensación de esa semana (art. 38 inc. 3). Toma de la aplicación los turnos anteriores (para empalmar), `absences`, licencias/vacaciones/permisos ya planificados (L, V, P, X), feriados registrados y la fecha de ingreso (`start`). Puede replanificar desde un mes: lo anterior queda tal cual y se intenta cambiar lo menos posible lo ya planificado. «Guardar en Planificación» escribe A/B/C/D con `upsertMany` (A en el día en que termina la noche), no toca L/V/P/X ni meses cerrados, deja registro en auditoría y se deshace con «Deshacer». Cálculo puro en `rol-planning-calc.js`; pruebas: `node src/modules/rol-planning/rol-planning-calc.test.js`. Preferencias de la pantalla en `localStorage` (`shiftcontrol.rolPlanning.prefs`). Si quedan turnos sin cubrir, una etapa de **reacomodo** (`crearReparador`) mueve turnos ya asignados para taparlos sin romper ninguna regla, y solo se usa si deja menos huecos. Pestaña **«¿Cuánta gente necesito?»**: simula el año con personas ficticias (jornada completa y part-time de fin de semana) y compara turnos sin cubrir y costo al mes; «Usar esta» pasa la combinación al planificador. Ver `docs/turnos-disponibles-generador-simulador.md`.

La interfaz de planificación, vista semanal, patrones, asignaciones masivas y eliminación relacionada con trabajadores permanece en `index.html`, consumiendo esta API.

### Asistencia

Archivo activo: `src/modules/attendance/attendance.js`.

API observada:

- `getAll()`;
- `findById(id)`;
- `add(data, options)`;
- `patch(id, changes, options)`;
- `replaceAll(items, options)`;
- `find(employeeId, date)`;
- `create(data)`;
- `remove(id)`;
- `clearDate(date)`;
- `removeWhere(callback)`;
- `removeGeneratedByAbsence(absenceId)`;
- `removeEmployee(employeeId)`;
- `removeEmployeeReferences(employeeId)`.

Aunque el módulo se llama asistencia, opera sobre `state.executions`. Gestiona registros reales, limpieza por fecha, referencias de reemplazo y ejecuciones generadas desde ausencias. Las mutaciones guardan mediante `ShiftControlState.save()`.

Los cálculos de asistencia, reemplazos, ausencias y renderizado siguen en `index.html`.

### Jornadas adicionales

Archivo activo: `src/modules/additional/additional.js`.

Se carga antes del bloque monolítico que inicializa el estado para poder normalizar, reemplazar e insertar registros desde el arranque. Después utiliza `ShiftControlState` como referencia principal.

API observada:

- `getAll()`;
- `findById(id)`;
- `patch(id, changes, options)`;
- `replaceAll(records, options)`;
- `add(data, options)`;
- `find(employeeId, date)`;
- `create(data)`;
- `update(id, data)`;
- `remove(id)`;
- `getPendingPayments()`.

Las inserciones, reemplazos de colección y mutaciones residuales de registros
usadas por la interfaz pasan por el módulo. Los flujos de negocio, pagos,
snapshots, logs y renderizado permanecen en el monolito.

### Ausencias

Archivo activo: `src/modules/absences/absences.js`.

API observada:

- `getAll()`;
- `findById(id)`;
- `add(data, options)`;
- `update(id, changes, options)`;
- `remove(id, options)`;
- `replaceAll(items, options)`.

Encapsula las escrituras mecánicas de `state.absences`. La sincronización de
ejecuciones, reglas de reemplazo, confirmaciones, snapshots, logs y renderizado
permanecen en `index.html`.

Cada ausencia de la lista tiene «Editar»: `openAbsenceModal(id)` abre el mismo
formulario con sus datos; al guardar, `commitAbsenceRecord` conserva el id y
rehace sus registros automáticos del Registro real con las fechas nuevas (no
queda duplicada).

### Feriados

Archivo activo: `src/modules/holidays/holidays.js`.

Expone `getAll()`, `findById()`, `add()`, `update()`, `remove()` y
`replaceAll()`. Encapsula `state.holidays` sin mover cálculos contables,
planificación, snapshots, logs ni renderizado.

### Auditoría principal

Archivo activo: `src/modules/audit/audit.js`.

Expone `getAll()`, `add()` y `replaceAll()` sobre `state.audit`. La función
global `log()` conserva la generación de identificador y fecha, el orden y el
límite de 250 registros. Los almacenes auxiliares V12 y V17 no pertenecen a
este módulo.

### Cierres mensuales

Archivo activo: `src/modules/month-closures/month-closures.js`.

Expone `getAll()`, `isClosed()`, `add()`, `remove()` y `replaceAll()` sobre
`state.closedMonths`. La función global `isClosed(prefix)` se conserva como
fachada para los consumidores históricos.

### Cierres diarios

Archivo activo: `src/modules/daily-closures/daily-closures.js`.

Expone `getAll()`, `isClosed()`, `add()`, `remove()` y `replaceAll()` sobre
`state.dailyClosures`. Attendance, pagos dominicales, auditoría y la interfaz
Today permanecen fuera del módulo.

### Checklists operativos

Archivo activo: `src/modules/checklists/checklists.js`.

Expone `getAll()`, `get()`, `set()`, `patch()` y `replaceAll()` sobre
`state.checklists`. Conserva la estructura indexada por `fecha|turno` y la
clave legacy `shiftcontrol_ops_checklists_v5` como respaldo local. La vista,
los estados de revisión, el centro ADMIN y las reglas de aprobación permanecen
en `index.html`.

### Configuración

Archivo activo: `src/modules/settings/settings.js`.

Expone `getAll()`, `get(key)`, `set(key, value, options)` y
`replaceAll(settings, options)` sobre `state.settings`. Los defaults, lecturas,
cálculos, formularios y la clave auxiliar `localStorage.shiftcontrol_settings`
permanecen fuera del módulo.

### Inventarios

Módulo nuevo, **fuera de `state`**: no usa `app_state` ni `save()`. Los datos viven en tablas `inv_*` de Supabase y se leen y escriben solo mediante funciones RPC (`src/modules/inventory/inventory-api.js`, `window.InventoryApi`). La interfaz (`inventory.js`, `window.InventoryUI`) se pinta en `#inventoryRoot` y se activa al abrir la vista `inventory`. Si las migraciones no están aplicadas, muestra «Aún no está habilitado». Detalle en `docs/inventarios.md`. La pestaña «Pedido sugerido» (`inventory-order-calc.js` e `inventory-order.js`) muestra un tablero con una tarjeta por proveedor (al tocarla se abre su pedido y el panel para enviarlo) y calcula cuánto pedir a cada proveedor con las ventas de 4 semanas (sin contar los días agotados) y las recepciones, para la entrega siguiente o para 7, 10 o 14 días; con el catálogo pegado del portal del proveedor (`state.supplierCatalogs`) da nombres, códigos, lo que se paga, la ganancia y un tope de plata, revisa el carro y compara lo que llegó con el último pedido copiado (`state.supplierOrders`) (ver `docs/pedido-resultado-portal.md`). La pestaña «Números de tienda» (`inventory-insights-calc.js` e `inventory-insights.js`; administrador y jefa de tienda) muestra margen, venta perdida, vencimientos, plata parada, mermas en plata, conteo rápido y precio sugerido cuando sube el costo; guarda costos en `state.productCosts` y el conteo rápido en tablas propias (migración `20261231120000`, pendiente). Ver `docs/numeros-tienda.md`. «Importar ventas» guarda cada línea con el período del controlador que trae la cabecera del Excel (`inventory-sales-calc.js`, migración `20261231140000`, pendiente): varios períodos del mismo día se suman sin chocar; ver «Ventas por período» en `docs/inventarios.md`. En su vista previa, el administrador puede crear de una vez los productos que el POS vende y no existen en Inventarios (sin migración).

## Resumen de propiedad del estado principal

| Colección | Módulo propietario |
|---|---|
| `employees` | `EmployeeModule` |
| `plans` | `PlanningModule` |
| `executions` | `AttendanceModule` |
| `additional` | `AdditionalModule` |
| `absences` | `AbsenceModule` |
| `holidays` | `HolidayModule` |
| `audit` | `AuditModule` |
| `settings` | `SettingsModule` |
| `closedMonths` | `MonthClosureModule` |
| `dailyClosures` | `DailyClosureModule` |
| `checklists` | `ChecklistModule` |

Los módulos son propietarios de las mutaciones runtime de estas colecciones.
Las lecturas y la coordinación entre dominios continúan en `index.html`. El
bootstrap conserva asignaciones directas limitadas de empleados y planes (ya no crea datos de demostración).

## Almacenamiento

### Sincronización activa

`src/storage.js` es la capa cargada actualmente. Envuelve el `save()` global, conserva `localStorage`, recupera o actualiza el estado principal en Supabase y tolera errores remotos.

API global:

- `ShiftControlStorage.pushState()`;
- `ShiftControlStorage.bootstrap()`;
- `ShiftControlStorage.isReady()`.

### Adaptadores no cargados

| Archivo | API declarada | Estado |
|---|---|---|
| `src/storage/local.js` | `ShiftControlLocal.load/save` | Presente, no integrado |
| `src/storage/supabase.js` | `ShiftControlSupabase.load/save` | Presente, no integrado |
| `src/storage/sync.js` | `ShiftControlStorageV31.load/save` | Presente, no integrado |

Estos adaptadores esperan un `window.supabaseClient`, mientras que la capa activa crea y conserva internamente su propio cliente. Son caminos distintos en el estado actual.

## Interfaz externa

### `src/v20-interface.css`

Contiene estilos adicionales y ajustes responsivos de la interfaz. Se carga desde el `<head>` después de los estilos inline previos y convive con varios bloques CSS posteriores dentro de `index.html`.

### `src/v20-interface.js`

Está activo y:

- controla el Centro de acciones;
- conecta accesos rápidos con vistas existentes;
- instala búsqueda de trabajadores;
- adapta controles móviles del registro real;
- envuelve `renderActualCalendar` cuando está disponible;
- registra eventos de teclado, DOM y resize.

No contiene el renderizado funcional completo de esas áreas; extiende funciones y elementos del monolito.

## Áreas funcionales dentro de `index.html`

Las siguientes vistas y flujos existen hoy, pero no están extraídos como módulos JavaScript independientes completos:

| Área | Evidencia principal |
|---|---|
| Operación del día | Vista `today`, planificación diaria, presentes, excepciones, reemplazos y cierre diario |
| Centro ejecutivo | Vista `dashboard`, indicadores, prioridades, notificaciones e integridad |
| Centro de trabajo | Vista `workcenter`, montaje de prioridades, flujos y pendientes |
| Planificación | Vista `planning`, con lógica UI monolítica y datos mediante `PlanningModule` |
| Vista semanal | Vista `weekly` |
| Registro real | Vista `actual`, calendario y estados de ejecución mediante `AttendanceModule` |
| Ejecución | Vista `execution` |
| Trabajadores | Vista `employees`, con lógica UI monolítica y datos mediante `EmployeeModule` |
| Jornadas adicionales | Vista `additional`, todavía monolítica |
| Finanzas | Vista `finance`, almacén local separado para movimientos y aprobaciones. Faltantes de caja → «Análisis» (`src/modules/shortages/shortages-analysis.js`): por persona, turno y día; ver `docs/cierre-faltantes-ficha-pagos.md` |
| Control de efectivo | Finanzas → pestaña «Control de efectivo» (solo administrador): reportes iTam, depósitos Brink's, sobres del buzón, custodia y cierre de jornadas en tablas `cash_*`; los registros antiguos de «Depósitos y arqueo» quedan abajo, solo lectura; ver `docs/control-efectivo.md` |
| Solicitudes | Vista `requests` (administrador y jefas): vacaciones, permisos y cambios de turno que piden las jefas; el administrador ve la dotación resultante y al aprobar registra la ausencia o cambia la planificación; ver `docs/solicitudes-mantenciones-estanques.md`. Pestaña «Saldos de vacaciones» (`src/modules/vacations/`): días pendientes por persona según la ley; ver `docs/vacaciones-litros-informe-mensual.md`. Pestaña «Turnos disponibles» (solo administrador, `src/modules/open-shifts/`, `state.openShifts`): publica turnos sin cubrir que las trabajadoras del área toman desde su portal si les cabe en la jornada; migración `20261229120000`, aplicada; ver `docs/turnos-disponibles-generador-simulador.md`. Banco de reemplazos (`relief-pool.js`, `worker-portal-banco.js`): las que quieren turnos extra se anotan desde el portal, se publica con «tú eliges» o «la primera que acepta» y con monto por área; migración `20270129120000`; ver `docs/banco-reemplazos.md` |
| Mantenciones | Vista `maintenance` (solo administrador): vencimientos de SEC, extintores, calibraciones y seguros con certificados; ver `docs/solicitudes-mantenciones-estanques.md` |
| Estanques | Vista `tanks` (administrador y Jefa de Isla): varillaje con tabla de aforo, recepciones y cuadratura contra lo vendido (litros vendidos tomados del informe importado en Comisiones o a mano); ver `docs/solicitudes-mantenciones-estanques.md`. Pestañas del informe diario del controlador (`src/modules/tanks/fuel-reports.js`, `fuel-report-calc.js`): cuadratura por estanque, agua, cuándo pedir, surtidores y descargas contra la guía de despacho, guardados en `tankReadings` como `kind:'informe'`/`'guia'`, sin migración; ver `docs/combustible-informes.md` |
| Mi día | Vista `dia` (solo administrador, `src/modules/daily/`): «Subir lo del día» (varios archivos juntos, cada uno a su módulo), «¿Qué me falta hoy?» (también como tarjeta en la Bandeja ADMIN) y el resumen del día con su aviso al celular (evento `day` de `notify`); sin migración; ver `docs/mi-dia.md` |
| La semana | Vista `semana` (solo administrador, `src/modules/week-agenda/`): los próximos 7 días con combustible, pagos, vencimientos y personas, lo más urgente, el dinero que sale y la dotación; sin migración; ver `docs/operacion.md` |
| Casos para revisar | Vista `casos` (solo administrador, `src/modules/cases/`): días en que coinciden faltantes, efectivo, surtidores, estanques y descargas, con «Marcar revisado» (`state.caseReviews`) y tarjeta en la Bandeja ADMIN; sin migración; ver `docs/operacion.md` |
| Fiscalizaciones | Vista `inspections` (solo administrador, `src/modules/inspections/`): visitas de SEC, distribuidor, Dirección del Trabajo y otras, con observaciones, responsable y plazo (`state.inspections`); sin migración; ver `docs/operacion.md` |
| Rondas | Vista `rondas` (administración y jefas, `src/modules/rounds/`): puntos con cartel QR, escaneo desde el portal y hora por hora; migración `20270101120000_rondas_reposicion.sql`; ver `docs/operacion.md` |
| Reposición | Vista `reposicion` (administración y jefa de tienda, `src/modules/restock/`): lista del día según las ventas del POS de ese día de la semana, marcada desde el portal, con aviso a la hora límite; migración `20270101120000_rondas_reposicion.sql`; ver `docs/operacion.md` |
| Mis pendientes | Vista `pendientes` (solo administrador, `src/modules/todos/`): pendientes con fecha (`state.todos`) más los que llegan de otros módulos; salen en La semana; sin migración; ver `docs/operacion-2.md` |
| Recepción del camión | Vista `recepcion` (solo administrador, `src/modules/truck-reception/`): sellos contra la guía y varilla antes y después, con reclamo al distribuidor (`state.truckReceptions`, `state.fuelClaims`); sin migración; ver `docs/operacion-2.md` |
| Residuos y derrames | Vista `residuos` (solo administrador, `src/modules/waste/`): derrames, retiros y nivel de cada contenedor; derrames desde el portal con la migración `20270102120000_portal_operacion.sql`; ver `docs/operacion-2.md` |
| Vencimientos y mermas | Vista `mermas` (solo administrador, `src/modules/shrink/`): productos por vencer y mermas del mes en plata; productos desde el portal de tienda (migración `20270102120000`); ver `docs/operacion-2.md` |
| Producción del día | Vista `produccion` (solo administrador, `src/modules/production/`): cuánto preparar por tramo según las ventas del POS, lo preparado y lo que sobró (pasa a Mermas); plan en el portal de tienda (migración `20270102120000`); ver `docs/operacion-2.md` |
| Uniformes y EPP | Vista `uniformes` (solo administrador, `src/modules/uniforms/`): entregas con talla, stock por talla y firma en el portal (migración `20270102120000`) o en papel; ver `docs/operacion-2.md` |
| Cuadre de cigarros | Vista `cigarros` (solo administrador, `src/modules/cigarettes/`): entregas de cartones a la vitrina y conteos, cuadrados contra las ventas del POS por producto y en plata; firma «Recibí conforme» en el portal; ver `docs/cuadre-cigarros.md` |
| Rendición de isla | Vista `rendicionesIsla` (solo administrador, `src/modules/island-cash/`) y tarjeta en el portal para atendedoras de isla (`worker-portal-island.js`): rendible del papel contra depósitos Brinks y sobre, novedades del turno con fotos, pasar a Faltantes de caja e Incidencias; ver `docs/rendicion-isla.md` |
| Planilla de tienda | Vista `planillasTienda` (solo administrador, `src/modules/store-sheet/`) y tarjeta en el portal para cajeras de tienda (`worker-portal-tienda.js`): saldo de cigarros y vapers con lo vendido, consumo interno por trabajadora, compras pagadas con la caja y caja como en isla; pasar a Faltantes de caja y al Cuadre de cigarros; ver `docs/planilla-tienda.md` |
| Comunicados | Vista `comunicados` (solo administrador, `src/modules/notices/`): avisos cortos con «Entendido», quién lo leyó y recordatorio al celular (migración `20270102120000`, evento `notice` de `notify`); ver `docs/operacion-2.md` |
| Inducción y capacitaciones | Vista `capacitaciones` (solo administrador, `src/modules/training/`): inducción con plantilla y firma del término en el portal, matriz de capacitaciones con vencimiento (salen en Vencimientos y en la ficha); ver `docs/operacion-2.md` |
| Anticipos y préstamos | Vista `anticipos` (solo administrador, `src/modules/advances/`): anticipos y préstamos en cuotas, aceptación en el portal (migración `20270102120000`), postergar una cuota, hoja en el resumen para contabilidad y anticipos pedidos desde el portal con tope y aprobación (migración `20270108120000`), una sola tabla con el total del mes y PDF del mes con comprobantes para firmar (sin migración); ver `docs/operacion-2.md` |
| Codiva | Vista `codiva` (solo administrador, `src/modules/codiva/`): lo que va en la planilla Codiva para copiar y pegar: numerales por manguera (hoja NUMERALES, sin decimales), inventario físico y descargas por estanque (hojas TK, con decimales) y guías (hoja DESPACHOS); salen de los informes del controlador de `tankReadings` (un día sin informe toma el inicial del siguiente); sin migración; ver `docs/codiva.md` |
| Comisiones | Vista `fuel` (solo administrador): litros por día y comisión del contrato; ver `docs/combustible-comisiones.md` |
| Costo de facturas | Vista `invcost` (solo administrador): sube una factura de proveedor en PDF y calcula el costo unitario sin IVA; no guarda la factura y, si se pide, copia el costo por unidad a Inventarios (`state.productCosts`); ver `docs/costo-facturas.md` |
| Documentos | Vista `documents` (solo administrador): modelos de contrato, finiquito, cartas y constancias en PDF y Word; no guarda datos; ver `docs/documentos.md` |
| Para leer y firmar | Vista `signDocs` (solo administrador, `src/modules/sign-docs/`): sube un PDF (reglamento, protocolo Ley Karin) que cada trabajadora acepta en su portal con «Leí y acepto»; muestra quién aceptó y quién falta, recuerda al celular, imprime hoja para firmar en papel y descarga el registro; migración `20261230120000`, aplicada; ver `docs/resumen-costo-firma-ventas-hora.md` |
| Planificación rol | Vista `rolPlanning` (solo administrador): genera el rol anual de turnos rotativos que cumple la ley laboral y lo guarda en Planificación; ver «Planificación rol» en la sección Planificación |
| Análisis de ventas | Vista `salesAnalysis` (solo administrador): sube el reporte de transacciones del POS (Excel) y busca patrones (cliente repetido por operadora, montos redondos, anulaciones, ventas fuera de turno); del archivo solo guarda el número y el monto de ventas por hora de cada día (`state.salesHourly`, `state.salesHourlyAmount`) para el mapa «¿Cuándo hay más pega?» y el informe «¿Cuánto cuesta cada turno?» (sueldo por venta de cada turno y día); ver `docs/analisis-ventas.md` y `docs/resumen-costo-firma-ventas-hora.md` |
| Reportes | Vista `reports`, reportes operativos/contables, CSV, Excel (`docs/reportes-excel.md`) e impresión. Botón «Informe mensual» (solo administrador, `src/modules/monthly-report/`): PDF de 2 páginas con lo más importante del mes; ver `docs/vacaciones-litros-informe-mensual.md` |
| Cierre de mes | Vista `monthClose` (solo administrador, `src/modules/month-close/`): revisa que no falte nada, genera liquidación, informe y respaldo, y cierra el mes con `MonthClosureModule`; también el resumen para contabilidad en Excel, con una hoja por persona (`src/modules/month-summary/`); ver `docs/cierre-faltantes-ficha-pagos.md` y `docs/resumen-costo-firma-ventas-hora.md` |
| Calendario de pagos | Vista `payments` (solo administrador, `src/modules/payments/`): facturas aprobadas, mantenciones y pagos anotados a mano (`state.payments`) por día y por semana; ver `docs/cierre-faltantes-ficha-pagos.md` |
| Resultado del mes | Vista `monthResult` (solo administrador, `src/modules/month-result/`): lo que entró, lo que salió y cuánto quedó en el mes, cascada, 12 meses, PDF e informe de dos hojas para el banco o un socio (`partner-report.js`); no guarda datos salvo las opciones del informe; ver `docs/pedido-resultado-portal.md` |
| Costo de turnos extra | Vista `extraCost` (solo administrador, `src/modules/extra-cost/`): adicionales de 12 meses por motivo (domingo, licencias, vacaciones, falta de gente), comparación con contratar usando el simulador de Planificación rol y PDF para el abogado; no guarda datos; ver `docs/resumen-costo-firma-ventas-hora.md` |
| Gestión de personas | Vista `personas` (solo administrador, `src/modules/hr/`): contratos, anexos y amonestaciones hechos con los modelos de Documentos que se guardan en la ficha (`state.hrDocs`) y se firman en el portal (`worker-portal-rrhh.js`, migración `20270130120000`); finiquito estimado, licencias por año, rotación (salidas con fecha y motivo), costo de las ausencias, postulantes y referidas (`state.hrApplicants`), evaluación de 6 meses (`state.hrReviews`) y capacitación grupal con lista de asistencia y certificados (`state.trainingSessions`); ver `docs/rrhh-contador.md` |
| Para el contador | Vista `contador` (solo administrador, `src/modules/accounting/`): resumen del F29 estimado y Excel con libro de ventas y de compras, el mes contra el mismo mes del año anterior, informe del mes para la distribuidora e informe anual; ver `docs/rrhh-contador.md` |
| Reuniones | Vista `reuniones` (solo administrador, `src/modules/meetings/`): notas, asistentes y tareas con responsable y fecha (`state.meetings`); las vencidas van a la Bandeja; ver `docs/rrhh-contador.md` |
| Temperaturas | Vista `temperaturas` (solo administrador, `src/modules/fridges/`): planilla del mes con las temperaturas de refrigeradores y congeladores dos veces al día (mañana antes de las 12:00, tarde antes de las 20:00), lo fuera de rango, cumplimiento e impresión para la SEREMI (`state.fridgeTemps`); la tienda las anota en el portal (`worker-portal-frio.js`, migración `20270131120000`); ver `docs/tienda-incognito.md` |
| Insumos de la tienda | Vista `insumos` (solo administrador, `src/modules/supplies/`): vasos, café, servilletas y lo demás con su mínimo, lista de compras por proveedor (WhatsApp o copiar) y «Ya lo compré» (`state.supplies`); la tienda avisa desde el portal que algo se acabó; ver `docs/tienda-incognito.md` |
| Cliente incógnito | Vista `incognito` (solo administrador, `src/modules/mystery/`): checklist de la visita, link de un solo uso para alguien externo (página pública `incognito.html`, sin cuenta, tablas `mystery_links` y `mystery_visits`), nota de cada visita y mes a mes; sin la migración se anotan a mano (`state.mystery`); ver `docs/tienda-incognito.md` |
| Portal de trabajadoras | Vista `workerAccess` (solo administrador, `src/modules/worker-portal/worker-access.js`): da, pausa y quita el acceso al Portal de la trabajadora (pantalla aparte `worker-portal.js` con 6 temas para cuentas `WORKER`), invita de una vez a quienes tienen correo en su ficha e imprime el cartel A4 con QR; usa las migraciones `20261222120000` y `20261223120000` (anular y mes completo), aplicadas, `20261228120000` (pestaña «Mi mes»: su evaluación aprobada y sus faltantes de caja, pendiente) y la Edge Function `invite-worker` (publicada); ver `docs/pedido-resultado-portal.md` |
| Historial | Vista `history` (solo administrador, `src/modules/history/`): copias automáticas de `app_state` (migración `20261224120000`, aplicada); recuperar a una persona o una lista borrada, o volver todo a una copia; ver `docs/historial-legal-avisos-vivo.md` |
| Control legal del rol | Vista `legal` (administrador y jefas, `src/modules/legal/`): horas semanales, domingos libres, descansos y días seguidos de dos semanas, con «Aplicar» (pasa un día a descanso); no necesita migración; ver `docs/historial-legal-avisos-vivo.md` |
| Avisos al celular | Vista `pushAlerts` (administrador y jefas, `src/modules/notifications/`, `src/push-client.js`, `sw.js`) y «Mi cuenta» del portal; Web Push con la Edge Function `notify` y la migración `20261225120000` (pendientes); ver `docs/avisos-celular.md` |
| Resumen de la semana | Vista `weekSummary` (solo administrador, `src/modules/weekly-summary/`): ventas, litros, horas extra, faltantes y asistencia contra la semana anterior, lo que pasó y lo que viene, PDF; no guarda datos |
| Vencimientos | Vista `expiries` (solo administrador, `src/modules/expiries/`): documentos con fecha «Vence» (`doc.expires`), términos de contrato y licencias que terminan; renovar, pasar a indefinido o marcar listo (`doc.done`); regla de plazo fijo del art. 159 N°4 |
| Edición en vivo | Sin vista (`src/live.js`, administrador y jefas): quién está conectado y aviso «X cambió N turnos» con Ver y Deshacer por Supabase Realtime (migración `20261227120000`, pendiente); sin ella sigue la consulta cada 15 s |
| Ficha 360 | Vista oculta `profile` (administrador y jefas, `src/modules/employee-profile/`): el último año de una persona, con PDF; se abre con `EmployeeProfile.open(id)` desde el perfil del mes; ver `docs/cierre-faltantes-ficha-pagos.md` |
| Auditoría | Vista `audit`, más una auditoría auxiliar en clave local separada |
| Ausencias | Vista `absences`, sincronización de ejecuciones y cobertura de reemplazos |
| Incidencias | Vista `incidents`, clave local independiente |
| Checklists | Vista `checklists`, persistencia mediante `ChecklistModule` y respaldo legacy |
| Entrega de turno | Vista `handoff`, clave local independiente |
| Evaluaciones | Vista `evaluations`, clave local independiente |
| Configuración | Vista `settings` |
| Autenticación y roles | Login y sesiones locales; roles observados para administrador, jefa de isla y atendedora |

Este inventario no afirma separación de dominio: muchas áreas comparten directamente `state`, globals, DOM y claves de almacenamiento.

## Relaciones de datos observadas

- `plans.employeeId` referencia trabajadores.
- `executions.employeeId` referencia trabajadores y puede contener referencias de reemplazo.
- `additional.employeeId` referencia trabajadores y puede vincular reemplazos.
- `absences.employeeId` referencia trabajadores y puede generar ejecuciones.
- evaluaciones y movimientos financieros almacenan identificadores de trabajadores.
- al eliminar un trabajador, el flujo monolítico elimina planes y limpia referencias de asistencia mediante los módulos extraídos.

No hay esquema formal, restricciones de base de datos ni validación centralizada en el repositorio.
