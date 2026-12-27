# Banco de reemplazos

Las trabajadoras de la dotación que quieren turnos extra se anotan desde su portal y marcan qué días y turnos pueden. Cuando la administración publica un turno sin cubrir (**Solicitudes › Turnos disponibles**), el aviso les llega primero a ellas, con el monto que se paga. Al publicar se elige quién se queda con el turno: **tú eliges** (como antes) o **la primera que acepta**, que se lo queda al tiro y pasa sola a la planificación.

Es una extensión de los turnos disponibles (`docs/turnos-disponibles-generador-simulador.md`). Sin la migración, todo sigue funcionando como antes.

## En el portal

- **Solicitudes**: tarjeta «¿Quieres turnos extra?» con **Anotarme**. Abre una hoja con una grilla de 7 días × 3 turnos (B, C, A, con sus horarios), botones rápidos (Todo, Lunes a viernes, Fin de semana, Limpiar) y una nota para la jefatura («Con un día de aviso»). Para anotarse hay que marcar al menos un turno. **Salir del banco** la saca, pero guarda los días marcados por si vuelve.
- **Inicio** (solo si está anotada): tarjeta «Banco de reemplazos · Anotada» con sus días («Lun B·C · Sáb A»), los turnos que cubrió este mes y la nota de la administración, si hay una. **Cambiar días** abre la misma hoja.
- **Turnos disponibles**: cada turno muestra el monto, «La primera que acepta se lo queda» si corresponde, y «Calza con tu banco» si coincide con lo que marcó. Abajo van dos botones:
  - **Esta vez no puedo**: queda registrado para la administración. Después puede cambiar de idea con **Sí puedo**.
  - **Tomo el turno** (la primera que acepta) o **Lo quiero** (tú eliges). En «la primera que acepta», si confirma y nadie lo tomó antes, el turno es suyo («Es tuyo: lo tomaste primero. Tu jefatura ya sabe.»). Si otra lo tomó primero, le dice que ya no está disponible.
- Las reglas para poder tomarlo son las mismas de siempre: jornada semanal, 12 horas de descanso, 6 días seguidos y domingos libres.

## En la administración (Solicitudes › Turnos disponibles)

- **Publicar un turno**: además de fecha, turno y área, se elige **¿Quién se lo queda?** (Tú eliges / La primera que acepta) y el **Pago**. Si el pago queda vacío, se usa el pago por turno del área; con 0, el turno no lleva monto. Debajo dice cuántas del banco pueden ese día y turno, y a quiénes les llega primero el aviso.
- **Seguimiento** bajo cada turno: cuántas lo vieron, quiénes no pueden, quiénes se retiraron y, si se tomó solo, «Camila lo tomó primero en 12 min». En los abiertos dice cuántas del banco pueden ese turno.
- **Tarjeta Banco de reemplazos**: pago por turno de Isla y de Tienda (`state.settings.reliefAmount`; vacío = el pago por defecto de jornada adicional, `defaultExtraPayment`), y la lista de anotadas con su área, días, turnos cubiertos en 90 días, su nota y la nota de la administración. Acciones: **Nota** (la ve ella en su portal) y **Sacar** / **Volver al banco**.
- **Al asignar** (a mano o solo):
  - si el turno viene de una licencia, se registra como reemplazo (asistencia y jornada adicional) y la jornada adicional queda con el monto del turno;
  - si no, se pone en la planificación y, si tiene monto, se agrega una jornada adicional pendiente de pago (`additional`, id `os-<turno>`, `source:'open-shift'`).
- **Turnos que se tomaron solos**: el servidor solo los marca como asignados. La primera vez que una administración abre la app (y cada minuto mientras está abierta), se ponen en la planificación con su jornada adicional y quedan marcados `applied`. No toca meses cerrados.
- **Bandeja**: «Turno sin tomar» si pasaron 2 horas desde que se publicó y nadie se ofreció.

## Datos

`state.openShifts[]` suma estos campos:

| Campo | Qué es |
|---|---|
| `mode` | `'first'` = la primera que acepta; si falta, tú eliges |
| `amount` | Pago del turno en pesos (solo si es mayor que 0) |
| `autoAssigned` | Lo asignó el servidor a la primera que aceptó |
| `applied`, `appliedAt` | Ya está en la planificación y en jornadas adicionales |

## Supabase (`20270129120000_banco_reemplazos.sql`)

- `public.relief_pool` (company_id, employee_id, active, days, note, admin_note, updated_at). `days` es `{"1":["B","C"],"6":["A"]}`, con 1 = lunes … 7 = domingo. La trabajadora la escribe con `worker_relief_set` y la lee con `worker_relief_get`. Solo la administración puede leer la tabla (RLS) y cambiar `active` / `admin_note` (`relief_pool_admin_set`).
- `public.open_shift_events` (company_id, shift_id, employee_id, kind, at), con `kind` = seen / declined / taken / withdrawn. Lo escriben las funciones del portal: `worker_portal_open_shifts` (vio), `worker_portal_decline_shift` (no puede) y `worker_portal_take_shift` (tomó / se retiró). Solo la administración puede leerla.
- `worker_portal_take_shift` con `mode='first'`: asigna el turno a la primera que lo toma, dentro del mismo bloqueo de fila, y la siguiente recibe «no está disponible».
- `sc_worked_shifts` cuenta los turnos asignados que todavía no se aplican, para que las reglas de jornada los vean.
- Deshacer: `supabase/rollback/20270129120000_banco_reemplazos.rollback.sql` (vuelve las funciones a como estaban).

## Avisos al celular (Edge Function `notify`)

- **Turno publicado**: llega a las del banco del área que marcaron ese día y turno («¿Puedes cubrir un turno?», con el monto). Si ninguna lo marcó, llega a todas las del área, como antes.
- **La primera que acepta**: cuando una lo toma, la administración recibe «Turno cubierto» y a las otras del banco les llega «Ese turno ya se tomó».
- Hay que volver a desplegar `notify` para que tome estos cambios.

## Pruebas

- `node src/modules/open-shifts/relief-pool-calc.test.js`
- `node --experimental-strip-types supabase/functions/notify/notify.test.mjs`
- `supabase/tests/banco_reemplazos_local.sql` (con `herramientas/verificar-supabase.sh`)
- Navegador: `node herramientas/pruebas-navegador/correr.js reemplazos`
