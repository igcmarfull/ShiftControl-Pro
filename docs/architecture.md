# Arquitectura actual

## Alcance

Este documento describe exclusivamente la arquitectura comprobada en el repositorio al 26 de julio de 2026.

## Tipo de aplicación

ShiftControl Pro es una aplicación web de una sola página, ejecutada directamente por un navegador moderno:

- documento de entrada: `index.html`;
- JavaScript: scripts clásicos, sin módulos ESM ni transpilación;
- estilos: CSS inline en `index.html` y `src/v20-interface.css`;
- dependencia externa: `@supabase/supabase-js@2.120.1`, cargada desde jsDelivr con versión fija y huella SRI (ver ADR-010 en `decisions.md`);
- persistencia: almacenamiento del navegador más sincronización del estado principal a Supabase;
- despliegue, empaquetado y servidor: no están definidos en el repositorio.

## Estructura física

```text
.
├── index.html                    # SPA, núcleo histórico y mayor parte del runtime
├── README.txt                    # instrucción breve de ejecución
├── src/
│   ├── config.js                 # URL, clave publicable y clave de estado remoto
│   ├── storage.js                # sincronización activa localStorage/Supabase
│   ├── v20-interface.css         # estilos externos de la interfaz vigente
│   ├── v20-interface.js          # extensiones de interfaz y navegación
│   ├── app/
│   │   ├── app.js                # initApp()
│   │   ├── bridge.js             # API ShiftControlBridge, sin llamada observada a start()
│   │   ├── state.js              # AppState nominal
│   │   └── state-manager.js      # referencia y guardado del estado principal
│   ├── modules/
│   │   ├── employees/            # módulo activo y tres archivos vacíos
│   │   ├── planning/             # state.plans
│   │   ├── attendance/           # state.executions
│   │   ├── additional/           # state.additional
│   │   ├── absences/             # state.absences
│   │   ├── holidays/             # state.holidays
│   │   ├── audit/                # state.audit
│   │   ├── settings/             # state.settings
│   │   ├── month-closures/       # state.closedMonths
│   │   ├── daily-closures/       # state.dailyClosures
│   │   └── checklists/           # state.checklists
│   └── storage/
│       ├── local.js              # adaptador presente, no cargado
│       ├── supabase.js           # adaptador presente, no cargado
│       └── sync.js               # coordinador presente, no cargado
└── docs/                         # documentación y respaldos históricos
```

## Arquitectura lógica efectiva

```text
Interfaz y eventos
  index.html + src/v20-interface.js
               │
               ├── renderizadores y funciones globales de index.html
               └── diez módulos globales de estado
                              │
                              ▼
                     ShiftControlState
                    get()/replace()/save()
                              │
                              ▼
                           save()
                     ┌────────┴────────┐
                     ▼                 ▼
                localStorage      src/storage.js
                                      │
                                      ▼
                               Supabase app_state
```

No hay una capa de servicios separada activa entre los módulos y el estado. Los módulos operan directamente sobre el objeto entregado por `ShiftControlState.get()`.

## Secuencia de arranque

### 1. Construcción del documento

El navegador procesa el marcado, los estilos y varios scripts inline incluidos en `index.html`.

### 2. Carga de estado y módulos requeridos por el bootstrap

Antes del bloque monolítico se cargan `ShiftControlState`, `EmployeeModule`,
`SettingsModule`, `AdditionalModule`, `AbsenceModule`, `HolidayModule`,
`AuditModule`, `DailyClosureModule`, `PlanningModule`, `MonthClosureModule`,
`AttendanceModule`, `ShortageModule`, `IncidentModule`, `EvaluationModule` y
`ChecklistModule`. Así, los módulos de estado requeridos existen antes de la
normalización y cualquier renderizado.

### 3. Creación del estado legacy

El script principal:

1. define `KEYS.data`;
2. intenta recuperar el estado JSON desde `localStorage`;
3. crea datos iniciales cuando no hay estado guardado;
4. normaliza colecciones y ajustes;
5. conecta la referencia mediante `ShiftControlState.initialize(state)`;
6. define `save()` y ejecuta un guardado;
7. registra renderizadores, eventos y flujos funcionales.

La colección principal contiene, entre otros, `settings`, `employees`, `plans`, `executions`, `additional`, `holidays`, `absences`, `closedMonths` y `audit`. El código también agrega propiedades como `dailyClosures` y una marca de carga de datos de demostración.

### 4. Carga de extensiones y persistencia

Al final del documento se cargan la librería de Supabase, la configuración, la interfaz externa y `src/storage.js`.

`src/storage.js`:

- captura la función `window.save` ya definida;
- la reemplaza con un wrapper que primero conserva el guardado original y
  marca la empresa con cambios pendientes;
- programa la escritura remota con un debounce de 500 ms;
- antes de escribir, lee la fila de `app_state`; si otro usuario guardó desde
  la última sincronización, combina ambos estados a tres bandas (registros por
  `id`, y `plans`/`executions` por trabajador y fecha; ante un conflicto sobre
  el mismo dato prevalece el cambio local);
- escribe de forma condicional sobre `updated_at`, de modo que una escritura
  concurrente obliga a releer y combinar en lugar de sobrescribir;
- consulta `updated_at` cada 15 segundos y al volver a la pestaña, y aplica los
  cambios de otros usuarios sin recargar, salvo que haya un modal abierto o un
  campo con foco;
- conserva en `localStorage` la última versión acordada con Supabase y, al
  iniciar, combina los cambios locales que hayan quedado sin subir;
- muestra el estado en `.save-status`: sincronizado, guardando o sin conexión;
- para una jefa, trabaja sobre la parte del estado de su área (ver
  «Separación por área») y combina sus cambios sobre el estado completo;
- reemplaza oficialmente la referencia completa mediante
  `ShiftControlState.replace(data.data)`;
- conserva operación local si Supabase falla;
- ejecuta `bootstrap()` al cargarse.

### 5. Carga de infraestructura y módulos

Después se declaran `AppState` y `ShiftControlBridge`. Se instala un fallback
mínimo de empleados que no reemplaza el módulo ya cargado y se carga
`initApp`.

### 6. `DOMContentLoaded`

Hay más de un listener de inicialización:

- el bloque principal conecta `state` a `ShiftControlState`, llama a `renderAll()`, restaura el período activo solo si se eligió el mismo día (si no, parte en hoy) y abre la vista diaria;
- `isoToday` es `let`: `refreshIsoToday()` (cada minuto y al volver a la pestaña) lo avanza si la app queda abierta pasada la medianoche; si se miraba el día que terminó pasa al nuevo, si se había elegido otra fecha la respeta, y espera mientras haya un formulario abierto o un campo en uso;
- otro listener llama a `initApp()`;
- `initApp()` vuelve a invocar `ShiftControlStorage.bootstrap()`, sincroniza la referencia legacy y marca `AppState.initialized`.

Por tanto, la carga remota puede iniciarse tanto al evaluar `src/storage.js` como desde `initApp()`.

## Estado

### Estado canónico efectivo

El estado consumido por el runtime es la referencia originada en `index.html`:

```text
state ───────────────┐
                     ├─ misma referencia esperada
window.state ────────┤
                     │
ShiftControlState.data
```

`ShiftControlState` ofrece:

- `replace(nextState)`;
- `initialize(defaultState)`;
- `get()`;
- `set(data)`;
- `save()`;
- `syncLegacyState()`.

Sus módulos activos leen la referencia con `get()`, la mutan y llaman a `save()`.

`replace(nextState)` conserva exactamente el objeto recibido y sincroniza las
tres referencias:

```text
state === window.state === ShiftControlState.get()
```

Undo, redo, importación de respaldo y recuperación remota usan esta operación.

Si lo recibido no es un objeto (texto, lista, número), `replace` lo ignora y
mantiene el estado actual (o parte de `{}` si no hay ninguno). A un objeto le
completa con `[]` las colecciones básicas que falten o no sean listas
(`employees`, `plans`, `executions`, `additional`, `holidays`, `absences`,
`closedMonths`, `audit`) y con `{}` `settings`. Antes, un estado así dejaba la
app sin abrir.

Antes de conectar el objeto, `replace()` recorre sus textos y cambia `<`, `>`,
`"`, `'` y las entidades HTML (`&quot;`, `&#39;`…) por equivalentes
tipográficos (`‹ › ” ’ ＆`). Muchas pantallas de `index.html` arman HTML con
esos textos sin escaparlos, y el estado puede venir del servidor con datos de
otra cuenta: así ningún nombre, motivo, nota ni `id` puede inyectar HTML ni
salir de un atributo `onclick`. El cambio queda guardado en el siguiente
`save()`. Es un respaldo, no un reemplazo de `escapeHtml()` en el código
nuevo. Los botones que pasan textos a `onclick` usan
`escapeHtml(JSON.stringify(valor))`.

### Estado nominal no canónico

`src/app/state.js` declara `window.AppState` con colecciones propias. En el código cargado solo se observa que `initApp()` cambia `initialized` a `true`; los renderizadores no lo usan como fuente principal.

## Persistencia

### Estado principal

- local: clave `shiftcontrol_pro_v2_all_replacement_candidates` (copia general, solo del administrador) y la clave de empresa `…:company:<id>`, con `:area:<ISLA|TIENDA>` para una jefa. Una sesión de jefa no escribe la copia general (su estado es parcial) y, al iniciar, borra la que hubieran dejado versiones anteriores;
- remoto: tabla `app_state`, escrita con control de concurrencia por `updated_at`;
- identidad remota: valor `stateKey` de `src/config.js`;
- contenido remoto: objeto JSON en `data`;
- seguimiento local de sincronización: `shiftcontrol_supabase_last_sync`;
- última versión acordada con Supabase: `<clave de empresa>:base`;
- marca de cambios sin subir: `<clave de empresa>:pending`.

El valor publicable de Supabase está en código cliente. Debe tratarse según el modelo de seguridad de claves publicables y políticas de la base. Las políticas RLS, funciones y migraciones están en `supabase/` (ver «Supabase en el repositorio»).

### Supabase en el repositorio

- `supabase/migrations/`: migraciones tal como están aplicadas en producción,
  con sus versiones exactas. La fase 2
  (`20261014200100_lock_app_state_to_admin.sql`) está aplicada. La tabla original `public.app_state` no
  la crea ninguna migración: existía antes y las migraciones solo la modifican,
  así que la base no se puede reconstruir desde cero solo con este directorio.
- `supabase/functions/assign-chief/`: Edge Function desplegada.
- `supabase/functions/invite-worker/`: Edge Function del Portal de la trabajadora (publicada).
- `supabase/functions/notify/`: Edge Function de avisos al celular (Web Push; publicada, ver `docs/avisos-celular.md`). Sus pruebas `notify.test.mjs` corren con `verificar-app.js`.
- `supabase/tests/`: scripts SQL. Los `*_local.sql` (base desechable con datos
  ficticios) se ejecutan en CI con `herramientas/verificar-supabase.sh`, sobre
  la capa mínima `compat_supabase_local.sql`. `fase2_produccion.sql` es de solo
  verificación en producción y se ejecuta a mano.
- `herramientas/pruebas-navegador/`: pruebas de la app en Chromium con un
  Supabase falso (trabajo «Navegador» de CI).
- `supabase/rollback/`: reversiones manuales (fase 2 y migraciones
  posteriores). No son migraciones y no deben colocarse en `supabase/migrations/`.

El procedimiento completo de la fase 2 está en `docs/fase2-aislamiento-app-state.md`.

### Textos seguros en el servidor (`20261218120000_app_state_safe_text.sql`)

**Estado: aplicada en producción el 19-12-2026.**

- Un trigger antes de insertar o actualizar `app_state.data` aplica la misma
  regla que `sanitizeState` del cliente (`< > " '` y el `&` de una entidad
  pasan a `‹ › ” ’ ＆`; las claves no se tocan). Cubre la escritura directa del
  administrador y `save_area_app_state`: nadie deja código guardado aunque llame
  a la API sin la app.
- Limpia una vez lo ya guardado (solo sube `updated_at` de las filas que
  cambian) y antes lo respalda en
  `shiftcontrol_backup.app_state_before_safe_text`. La limpieza corrige además
  que la jefa, al enviar textos ya limpios, hacía volver a «pendiente de
  aprobación» una factura rechazada o pendiente de su área con `'`, `"`, `<`
  o `>` en algún texto.
- Pruebas: `supabase/tests/texto_seguro_local.sql` (7 comprobaciones). Con la
  migración aplicada pasan también las demás pruebas `*_local.sql`. La regla
  coincide con la del cliente en 3000 textos al azar; en un estado de 53 kB
  (40 trabajadores, 8000 turnos) el trigger agrega unos 8 ms por guardado.
- Reversión: `supabase/rollback/20261218120000_app_state_safe_text.rollback.sql`
  (quita trigger y funciones; los textos limpios quedan así).
- Para aplicarla: ejecutar el archivo completo en el editor SQL de Supabase (es
  una sola transacción). Comprobar después:
  `select count(*) from pg_trigger where tgname = 'app_state_safe_text';` (debe
  dar 1).

### Almacenes paralelos observados

El monolito mantiene además claves separadas para:

- rol y roles legacy;
- período activo y ajustes auxiliares;
- incidencias operativas;
- entregas de turno;
- evaluaciones;
- avisos de asistencia;
- actividad;
- usuarios y sesiones locales;
- finanzas;
- depósitos;
- tareas, auditoría auxiliar y notificaciones revisadas.

### Cierre de sesión

`logoutShiftControl()` (`index.html`) borra de este equipo las claves que
empiezan con `shiftcontrol` y guardan datos de la empresa que ya están en el
servidor: el estado principal con sus copias por empresa y área (`:base`,
`:pending`), las copias locales de finanzas, depósitos, incidencias,
checklists, entregas y evaluaciones, la última sincronización y los campos
recordados de Documentos. Después recarga la página para descartar el estado en
memoria y la pantalla ya dibujada, y muestra «Sesión cerrada correctamente.».

Conserva (`LOGOUT_KEEP_KEYS`): las claves de sesión de `auth.js`, las marcas de
migración (`*_migrated`, `*_legacy_company`), las preferencias del menú y de
Análisis de ventas y Planificación rol, y lo que solo existe en este equipo
(pendientes agregados a mano, auditoría auxiliar, notificaciones revisadas,
actividad V12 y avisos de asistencia).

### Invitación y recuperación de contraseña

`auth.js` entra en modo invitación o recuperación (pide una contraseña nueva)
solo si la URL trae `type=invite|recovery` **y** las credenciales del enlace de
Supabase (`access_token` o `code`). Con solo `type=…`, un navegador con la
sesión de otra persona abierta permitía fijarle una contraseña nueva sin pasar
por el correo.

«¿Olvidaste tu contraseña?» en el acceso llama a
`ShiftControlAuth.requestPasswordReset(email)`, que usa
`auth.resetPasswordForEmail` con `redirectTo` igual a la página actual. El
enlace del correo vuelve a esa página y cae en el modo recuperación de arriba.
El mensaje en pantalla es el mismo exista o no la cuenta. Requisito en
Supabase (Authentication → URL Configuration): la dirección de la app debe estar
en «Redirect URLs»; si no, Supabase manda al «Site URL».

Si quedan cambios sin subir (`:pending`), primero intenta subirlos (hasta 8 s).
Si no puede, pregunta antes de cerrar: al cancelar, la sesión y los cambios
siguen en el equipo.

Estos almacenes no pasan por `src/storage.js` y no forman parte del JSON sincronizado por esa capa, salvo los datos que también estén copiados expresamente al estado principal.

## Renderizado y navegación

- Las vistas son elementos `.view` dentro de `index.html`.
- `showView(id)` alterna la vista activa, aplica restricciones según el rol y dispara renderizados específicos.
- `renderAll()` recorre por nombre un conjunto de renderizadores globales y captura errores por módulo.
- El HTML usa manejadores inline, por lo que muchos nombres globales forman parte de la interfaz interna.
- Scripts de versiones posteriores envuelven funciones como `renderAll`, `renderDashboard` o `renderActualCalendar` para agregar comportamiento.
- `src/v20-interface.js` también instala y envuelve componentes después de la carga del DOM.
- `AdditionalModule` concentra las inserciones, reemplazos de colección y
  mutaciones residuales de registros `additional`; las reglas, cálculos,
  snapshots, logs y renderizado permanecen en `index.html`.

## Separación por área

`src/app/areas.js` publica `window.ShiftControlAreas` y se carga después de
`src/app/permissions.js`.

- El administrador ve y administra la isla y la tienda.
- `company_memberships.area` (`ESTACION` o `TIENDA` en Supabase) identifica
  el área de cada jefa; la app trata `ESTACION` como isla. Una jefa sin área
  se considera de isla. La asignación usa `assign_chief_area` mediante la Edge
  Function `assign-chief`.
- El área de cada trabajador se toma de `employee.area` ("Isla" o "Tienda",
  sin distinguir mayúsculas ni tildes).
- Al cargar, una jefa recibe solo los trabajadores de su área y sus registros
  de `plans`, `executions`, `absences`, `additional`, `evaluations`,
  `cashShortages` y `requests` (solicitudes). Los datos generales se conservan.
- La Jefa de Isla conserva el criterio anterior: si nadie tiene área "Isla",
  ve a todo el personal que no sea de tienda.
- La Jefa de Tienda tiene las mismas vistas que la Jefa de Isla
  (`src/app/permissions.js`, `CHIEF_TIENDA`), sobre los datos de la tienda.
- Incidencias (`incidents`), entregas de turno (`handoffs`) y registros de
  estanques (`tankReadings`, siempre de isla) guardan `area`; los registros
  sin área son de isla. Los checklists de tienda usan la clave
  `TIENDA:<fecha>` y los de isla, `<fecha>`.
- El checklist de tienda tiene 13 puntos: los cinco generales (sin surtidores
  ni patio) y ocho controles propios (`OPS_STORE_CHECKLIST_ITEMS`). Cada punto
  respondido guarda en `details[<punto>]` responsable, fecha y hora,
  observaciones y evidencia fotográfica. Un punto con problema exige
  observaciones y responsable; al enviar el checklist queda con
  `followUp.status = 'open'` y aparece en la Bandeja ADMIN hasta que el
  gerente lo marca resuelto con un comentario. El checklist de isla no cambia.
- Las fotos se reducen en el navegador (JPEG, lado mayor 1600 px) y se suben
  al bucket privado `shiftcontrol-evidence` de Supabase Storage con la ruta
  `<empresa>/checklists/<área>/<fecha>/<archivo>`. El checklist guarda solo la
  ruta; las imágenes se muestran con enlaces firmados de una hora.
- Facturas: la Jefa de Tienda registra facturas de tienda (`area: 'TIENDA'`)
  con un respaldo opcional (foto o PDF en
  `<empresa>/invoices/<área>/<mes>/<archivo>`). Quedan con
  `aprobacion: 'pendiente_aprobacion'` hasta que el administrador las aprueba
  o rechaza con motivo; una rechazada se corrige y se reenvía. Las facturas sin
  `aprobacion` (anteriores) se consideran aprobadas. Los indicadores, el pago y
  los vencimientos usan solo facturas aprobadas. La jefa ve solo las facturas
  de su área y no registra pagos ni modifica facturas aprobadas. Las facturas
  por aprobar aparecen en la Bandeja ADMIN.
- En incidencias, checklist y entrega de turno el administrador elige el área
  que revisa con un selector Isla/Tienda.
- Las entregas de turno se guardan en `state.handoffs` mediante
  `HandoffModule` (`src/modules/handoffs/handoffs.js`). Antes quedaban solo en
  `localStorage`; `migrateLegacyHandoffs()` las incorpora una vez como entregas
  de isla.
- Aislamiento en la base de datos. **Activo en producción**: fase 1
  (migraciones `20261014021748` y `20261014021940`) y fase 2
  (`20261014200100`, aplicada el 14-10-2026), que retira a las jefaturas el
  acceso directo a `app_state`. El administrador lee y escribe `app_state`
  completo y las jefaturas usan `get_area_app_state`,
  `get_app_state_version` y `save_area_app_state` (disponibles desde la fase 1
  y usadas ya por la app publicada). El servidor recorta el
  estado por área (mismas reglas que `src/app/areas.js`), entrega vacíos
  finanzas, depósitos, faltantes de caja e historial, y al guardar solo
  acepta registros del área: no aprueba facturas ni evaluaciones, no registra
  pagos, no cambia el área de una trabajadora ni modifica registros
  aprobados, pagados, resueltos o checklists enviados. Configuración,
  feriados y cierres solo los cambia el administrador. Una colección ausente
  o mal formada en lo enviado no se modifica. La escritura es condicional
  sobre `updated_at` (error `40001` si otro usuario guardó antes).
- Solicitudes (`requests`) y registros de estanques (`tankReadings`) se
  agregaron a esas funciones con la migración `20261219120000` (aplicada en
  producción el 19-12-2026), que además abre la carpeta `maintenance` del bucket
  de evidencia solo al administrador. Ver
  `docs/solicitudes-mantenciones-estanques.md`.
- El informe diario del controlador y las guías de despacho también van en
  `tankReadings` (`kind:'informe'` y `kind:'guia'`, área ISLA), así la jefa
  de isla los sube sin migración. Los límites de aviso
  (`settings.fuelWaterLimit`, `settings.fuelOrderDays`) solo los cambia el
  administrador. Ver `docs/combustible-informes.md`.
- `settings.fuelProductLiters` (litros por producto y día que guarda
  Comisiones al importar el informe del POS) y `settings.monthlyReportNotes`
  (observaciones del informe mensual) van en `settings` para no tocar el
  servidor: las jefas ya reciben `settings` de solo lectura. Ver
  `docs/vacaciones-litros-informe-mensual.md`.
- `state.payments` (pagos anotados a mano del calendario de pagos) y
  `state.monthCloseSteps` (cuándo se generó cada documento del cierre de mes)
  son colecciones nuevas solo del administrador: las funciones de jefatura no
  las entregan ni las aceptan, y como una colección ausente no se modifica,
  no necesitan migración. Ver `docs/cierre-faltantes-ficha-pagos.md`.
- Turnos disponibles (`state.openShifts`, solo administrador; migración
  `20261229120000`, aplicada): las trabajadoras leen los de su
  área con `worker_portal_open_shifts` y se ofrecen con
  `worker_portal_take_shift`, que revisa en el servidor jornada semanal,
  descanso de 12 h, 6 días seguidos y domingos libres
  (`sc_open_shift_check`; mismas reglas en `open-shifts-calc.js`). La app
  combina `takers` con la fusión de 3 vías. Ver
  `docs/turnos-disponibles-generador-simulador.md`.
- `state.salesHourly` (número de ventas por hora de cada día, que guarda
  Análisis de ventas al leer el reporte del POS; sin clientes ni RUT) y
  `state.salesHourlyAmount` (monto vendido por hora, para «¿Cuánto cuesta cada
  turno?») son solo del administrador, como `state.monthCloseSteps`: no necesita
  migración. Documentos para leer y firmar (migración `20261230120000`,
  aplicada): no van en `app_state` sino en
  `public.sign_documents` y `public.sign_records` y el bucket privado
  `sign-documents`; la trabajadora solo acepta con `worker_portal_sign_doc`.
  Ver `docs/resumen-costo-firma-ventas-hora.md`.
- `state.productCosts` (costo por unidad de cada producto de Inventarios, con el
  costo anterior y su fecha) y `state.productCostLinks` (código del proveedor →
  producto) son solo del administrador y no necesitan migración. El conteo
  rápido de tienda (migración `20261231120000`, **pendiente de aplicar**) no va
  en `app_state` porque también lo envían las trabajadoras del portal: vive en
  `public.inv_quick_count_config` y `public.inv_quick_counts` y se escribe solo
  con funciones (`inv_quick_count_submit`, `worker_portal_quick_count_submit`).
  Ver `docs/numeros-tienda.md`.
- Portal de la trabajadora (migraciones `20261222120000` y `20261223120000`,
  aplicadas; la segunda agrega `worker_portal_cancel_request` y el mes
  completo en `worker_portal_data`; `20261228120000`, **pendiente de
  aplicar**, agrega `worker_portal_my_month` para la pestaña «Mi mes»):
  las trabajadoras no tienen membresía; están en
  `public.worker_accounts` y solo acceden con `worker_portal_me`,
  `worker_portal_data` (su ficha recortada, sus turnos, solicitudes y
  ausencias), `worker_portal_request` (agrega una solicitud pendiente a
  `app_state.requests` y sube `updated_at`) y `worker_portal_cancel_request`
  (borra una pendiente suya) y `worker_portal_my_month` (sus evaluaciones
  aprobadas y sus faltantes de caja, sin notas internas). El administrador invita con la
  Edge Function `invite-worker`. En la app, `src/auth.js` crea el contexto
  `WORKER` y `src/storage.js` no carga el estado para ese rol. Ver
  `docs/pedido-resultado-portal.md`.
- `src/storage.js` usa esas funciones cuando la sesión es de una jefa; si aún
  no existen en la base, vuelve al acceso directo anterior.

## Inventarios (módulo con almacenamiento propio)

`src/modules/inventory/` se carga después de `src/app/areas.js` y no usa `state` ni `save()`: persiste en tablas `inv_*` de Supabase mediante funciones RPC, con RLS y validación de empresa y área en el servidor. Requiere las migraciones `20261015000100`, `…0200` y `…0300`; sin ellas la vista informa que no está habilitada. Ver `docs/inventarios.md`.

## Integraciones presentes pero no activas

Los siguientes archivos existen, pero `index.html` no los carga:

- `src/storage/local.js`;
- `src/storage/supabase.js`;
- `src/storage/sync.js`;

Además:

- `ShiftControlBridge.start()` está definido, pero no se observa una invocación;
- `employees-schema.js`, `employees-service.js` y `employees-ui.js` no contienen código;

## Restricciones arquitectónicas actuales

- El orden de scripts es un contrato.
- El namespace global es el mecanismo de integración.
- La identidad de la referencia de estado importa para evitar divergencia entre legacy, módulos y sincronización.
- Las diez colecciones principales tienen módulo propietario para sus
  mutaciones runtime. `index.html` conserva lecturas, reglas, coordinación y
  renderizado.
- El bootstrap conserva asignaciones mecánicas directas sobre `employees` y
  `plans` (normalización). Desde el 20-10-2026 ya no crea datos de
  demostración: ni trabajadores, ni los turnos de junio de 2026 (marca
  `demoRealistaJunio2026`), ni la incidencia de ejemplo; una app sin datos
  parte vacía.
- Las redefiniciones tardías pueden reemplazar implementaciones anteriores.
- No toda persistencia se sincroniza remotamente.
- No hay pruebas automatizadas de la aplicación que protejan la migración. Las
  únicas pruebas del repositorio son los scripts SQL manuales de `supabase/tests/`.
- Los respaldos y documentos históricos no son parte del runtime.
