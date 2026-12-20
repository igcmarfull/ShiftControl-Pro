# Pedido sugerido, Resultado del mes y Portal de la trabajadora

Diciembre 2026. Tres funciones nuevas. Las dos primeras no necesitan
migración. El portal usa dos migraciones y una Edge Function (ver abajo).
Las dos primeras migraciones y la función ya están en producción. La pestaña
«Mi mes» usa una tercera (`20261228120000_portal_mi_mes.sql`), pendiente de
aplicar; sin ella el portal funciona igual y la pestaña dice que todavía no
está disponible.

## 1. Pedido sugerido (Inventarios → «Pedido sugerido»)

Archivos: `src/modules/inventory/inventory-order-calc.js` (cálculo, con
pruebas) e `inventory-order.js` (pantalla). `inventory.js` solo agrega la
pestaña `ped` y expone `window.InventoryUI.parts` para reutilizar el
encabezado y la navegación.

- **Datos**:
  - Ventas de las últimas 4 semanas: `sales_history`, con `pos_code` y `qty`.
  - Stock actual y mínimo: `inv_list_products`.
  - Recepciones: `inv_list_receipts`, para saber el último proveedor de cada
    producto y cada cuántos días llega.
- **Cálculo**:
  - Venta diaria = unidades vendidas ÷ días con ventas importadas (sin contar
    hoy).
  - Objetivo = venta diaria × (días hasta el próximo pedido + 1) + mínimo.
  - El pedido se redondea a la caja de compra (`receive_factor`).
- **Ciclo del proveedor**: mediana de los intervalos entre sus últimas
  recepciones; 7 días si hay pocas.
- **Por proveedor**:
  - «Copiar pedido» copia un texto listo para enviar.
  - «Enviar por WhatsApp» lo abre con el teléfono de Proveedores (`wa.me`).
- **Avisos**: no guarda nada. Avisa si no hay ventas importadas o si la última
  importación es antigua.

## 2. Resultado del mes (vista `monthResult`, solo administrador)

Archivos: `src/modules/month-result/month-result-calc.js` (con pruebas) y
`month-result.js`. Muestra lo que entró, lo que salió y cuánto quedó. No
guarda nada.

- **Entradas**:
  - Ventas de la tienda (`sales_history`).
  - Comisión del combustible: `fuel_sales` y `fuel_contract`, calculada con
    `FuelCalc`.
- **Salidas**:
  - Facturas aprobadas por fecha de emisión. Las de **combustible** se
    excluyen y se informan aparte, porque el combustible se vende por cuenta
    de la distribuidora y la estación cobra comisión.
  - Servicios y mantenciones facturados.
  - Pagos del Calendario de pagos (sueldos, imposiciones, impuestos, otros).
  - Gastos de Finanzas.
  - Mantenciones.
  - Faltantes no recuperados.
  - Jornadas adicionales.
- **Contenido**:
  - Cascada de lo que entra a lo que queda.
  - Comparación con el mes anterior y barras de 12 meses.
  - Detalle con enlace a la pantalla de origen de cada línea.
  - PDF de una hoja (`body.print-monthly`).
- **Datos que faltan**: si falta un dato (ventas, litros, sueldos,
  imposiciones), la línea sale como «falta» con un botón para ir a cargarlo.

## 3. Portal de la trabajadora

Cada trabajadora entra con su correo y su contraseña, en la misma dirección de
la app, y ve solo lo suyo:

- **Inicio**:
  - Próximo turno con la fecha real («Mañana dom 20») y cuenta regresiva con
    anillo. Si está en turno, cuánto le falta para salir.
  - La semana con sus horas sobre 42.
  - Saldo de vacaciones (`VacationsCalc`) y las próximas vacaciones. Al tocar
    el saldo se abre el detalle: por período, lo ganado este año, lo
    programado y hasta cuándo puede acumular.
  - Avisos de solicitudes aprobadas o rechazadas.
  - Botones para pedir.
- **Mis turnos**: calendario del mes (con flechas entre los meses que llegan),
  feriados, resumen de turnos, horas, noches y domingos, y el detalle del día
  tocado con quién más tiene ese turno en su área. Botón «Lista» con las
  semanas como antes.
- **Solicitudes**: pedir vacaciones, un permiso o un cambio de turno, con
  botones rápidos (Hoy, Mañana, Este finde, 1 semana, Otra fecha), y ver la
  respuesta. Mientras está pendiente la puede anular. Llegan a la vista
  Solicitudes como cualquier otra (`source: 'portal'`).
- **Mi mes**: su última evaluación **aprobada** (cuántos puntos destacados,
  cuánto subió o bajó, gráfico de las últimas 6, lo que hace bien, lo que debe
  mejorar, la meta y cada punto) y sus faltantes de caja de los últimos 12
  meses (por resolver y resuelto, gráfico por mes y el detalle). No muestra
  borradores, evaluaciones en revisión, faltantes rechazados ni las notas o
  archivos internos del faltante. Se lee al abrir la pestaña con
  `worker_portal_my_month`; el cálculo es `myMonth()` en
  `worker-portal-calc.js`.
- **Mi cuenta** (al tocar el avatar): sus datos, el tema, «Seguir al celular»
  (oscuro de noche, Prosercom de día), «Letra más grande», cómo instalarla en
  el celular y cerrar sesión.

### Seis temas

Cada trabajadora elige cómo se ve su portal en «Mi cuenta → Apariencia». Se
guarda en el equipo (`shiftcontrol.portal.prefs`, se conserva al cerrar
sesión). Por defecto, B.

| Tema | Cómo se ve |
| --- | --- |
| A · Oscuro | Tarjetas oscuras, el turno en el color de su letra con anillo. |
| B · Prosercom | Claro con la banda azul de la empresa y barra inferior flotante. |
| C · Pase | Negro y verde lima; el próximo turno como boleto y dos semanas en grilla. |
| D · Suave | Crema y pasteles; la semana en círculos y los feriados punteados. |
| E · Agenda | Blanco tipo calendario del celular; los próximos turnos en línea de tiempo. |
| F · Cielo | El fondo cambia con el turno (mañana naranja, tarde violeta, noche azul con luna). |

Estilos en `src/modules/worker-portal/worker-portal.css`, todos dentro de
`#workerPortal`: la ficha del trabajador del panel también usa clases `wp-*`
y no se deben cruzar.

No hay pestaña de documentos: el módulo Documentos no guarda archivos en el
servidor.

### Aislamiento

Las trabajadoras **no** se agregan a `company_memberships`. Muchas policies y
funciones existentes dan acceso a «miembro activo de la empresa» (app_state,
caja, inventarios, proveedores, combustible...). Por eso viven en una tabla
aparte, `public.worker_accounts`, y todo lo que leen pasa por funciones
`security definer` que recortan el estado a su persona.

- `worker_portal_me()`: empresa y trabajador de la cuenta, si está activa.
  También anota `last_seen_at`.
- `worker_portal_data(p_key)`: entrega solo estos datos:
  - De su ficha: nombre, área, turno, cargo, fecha de ingreso y saldo inicial
    de vacaciones.
  - Sus turnos: con la migración v2, desde una semana antes del día 1 del mes
    actual hasta una semana después del fin del mes siguiente (`range`); sin
    ella, desde 2 semanas atrás hasta 6 adelante.
  - Con la v2, `crew`: para cada día que trabaja, los nombres de su misma área
    con el mismo turno. Solo nombres.
  - Sus solicitudes de los últimos 180 días y sus ausencias.
  - Los feriados y los horarios A/B/C.
  - Nombres e id de su área, solo para elegir con quién cambiar turno.

  Nunca entrega sueldos, RUT, teléfonos, evaluaciones ni datos de otras
  personas.
- `worker_portal_request(p_key, p_request)`: agrega una solicitud pendiente a
  `app_state.requests`.
  - El servidor fija la persona, el estado, quién la pidió, la fecha, el área
    y el id.
  - Valida el tipo y las fechas, y limita a 10 pendientes.
  - Sube `updated_at`. La app del administrador la incorpora con su fusión de
    3 vías al guardar.
- `worker_portal_cancel_request(p_key, p_id)` (v2): anula una solicitud suya
  que sigue pendiente. Igual que cuando la anula la jefa, se borra de
  `app_state.requests`. Si la función no está, el portal pide avisar a la
  jefatura.
- `worker_portal_my_month(p_key)` (`20261228120000`): solo lo de quien llama.
  - `evaluations`: sus evaluaciones con `status = 'approved'`, las últimas 12,
    con puntos, fortalezas, a mejorar, meta y quién evaluó.
  - `shortages`: sus faltantes de `cashShortages` de los últimos 12 meses sin
    los `Rechazado`: fecha, turno, monto (en positivo), estado y motivo. No
    entrega `notes` ni `fileName`.
  - Prueba: `supabase/tests/portal_mi_mes_local.sql`. Reversión:
    `supabase/rollback/20261228120000_portal_mi_mes.rollback.sql`.
- `worker_account_set_active` y `worker_account_remove`: solo el
  administrador de esa empresa.
- Una cuenta con membresía (administración o jefatura) nunca entra como
  trabajadora.

### En la app

- **`src/auth.js`**: si la cuenta no tiene membresía, consulta
  `worker_portal_me`.
  - Si responde, el contexto queda con `role: 'WORKER'`.
  - Si la función no existe o falla, se mantiene el error de siempre («Tu
    cuenta no tiene una empresa activa asignada»).
- **`index.html`**: `openWorkerPortalIfWorker()` se llama en los 4 puntos de
  entrada (ingreso, invitación, recuperación y sesión guardada). Para una
  trabajadora abre `WorkerPortal.boot()` en vez de cargar el estado y el
  panel.
- **`src/storage.js`**: `resolveContext()` devuelve `null` para `WORKER`, así
  que una trabajadora nunca lee ni escribe `app_state`.
- **Pantalla del portal**:
  - `src/modules/worker-portal/worker-portal-calc.js`: cálculos, con pruebas.
  - `src/modules/worker-portal/worker-portal.js`: pantalla completa con
    `body.worker-mode`.
- **Administración** (vista `workerAccess`, «Portal de trabajadoras», solo
  administrador, en Personas): `worker-access.js`.
  - «Invitar» (o «Agregar correo» si la ficha no tiene) invita con la Edge
    Function `invite-worker`.
  - «Invitar a las N» invita de una vez a todas las que tienen correo en su
    ficha y aún no tienen acceso, una por una, y avisa cuáles fallaron.
  - «Descargar cartel»: PDF A4 con el logo, el código QR de la dirección de
    la app y los pasos para entrar. El QR se genera en el navegador con
    `src/vendor/qrcode-generator.js` (MIT, sin red).
  - «Reenviar enlace» usa la recuperación de contraseña de Supabase.
  - «Pausar» y «Quitar» usan las funciones del administrador.
  - Sin la migración, la página muestra «Falta activar el portal en Supabase».

### Convención de horarios

Igual que `window.ShiftSchedule`: el turno de noche (A, 23:00–07:00) tiene
como fecha el día en que **termina**, así que empieza la noche anterior.

### Para activarlo

1. Aplicar `supabase/migrations/20261222120000_worker_portal.sql` en el SQL
   Editor. Reversión: `supabase/rollback/20261222120000_worker_portal.rollback.sql`.
   **Aplicada en producción.**
2. Publicar la Edge Function `supabase/functions/invite-worker/`, igual que
   `assign-chief`. Usa `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.
   **Publicada.**
3. Aplicar `supabase/migrations/20261223120000_worker_portal_v2.sql` en el SQL
   Editor (anular desde el portal, mes completo y «Contigo en el turno»).
   Reversión: `supabase/rollback/20261223120000_worker_portal_v2.rollback.sql`.
   **Pendiente.**
4. La URL de la app ya está en Redirect URLs de Supabase, así que el correo
   de invitación vuelve a la app y la pantalla «Crea tu contraseña» termina
   el alta.
