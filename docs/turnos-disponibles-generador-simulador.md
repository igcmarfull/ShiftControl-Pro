# Turnos disponibles, reacomodo del generador y simulador de dotación

Tres cambios:

1. **Turnos disponibles.** La administración publica un turno sin cubrir y las
   trabajadoras del área se ofrecen desde su portal. Usa una migración nueva,
   `20261229120000_turnos_disponibles.sql`, aplicada en producción (falta volver a publicar `notify`).
2. **Reacomodo del generador del rol.** No necesita migración.
3. **Simulador «¿Cuánta gente necesito?»** en Planificación rol. No necesita
   migración.

## 1. Turnos disponibles

> Banco de reemplazos, monto por turno y «la primera que acepta»: ver `docs/banco-reemplazos.md`.

### Cómo funciona

1. El administrador publica el turno. Hay dos formas:
   - En **Solicitudes → Turnos disponibles**, con fecha, turno, área y una
     nota.
   - En **Ausencias → Reemplazos** de una licencia, con el botón «Publicar en
     el portal» en un día que nadie cubre.
2. Las trabajadoras de esa área ven la tarjeta **Turnos disponibles** en el
   Inicio y en Solicitudes de su portal.
   - Si les cabe, tocan «Lo quiero» y confirman con «Me ofrezco».
   - Si no les cabe, ven el motivo, por ejemplo «Pasarías tus 42 horas
     semanales.».
   - Se pueden retirar mientras no se asigne.
3. El administrador ve quiénes se ofrecieron, con el motivo si algo cambió
   después, y elige con «Asignar».
   - También puede asignárselo directo a alguien que no se ofreció
     («Asignar directo»).
   - Si la persona no cumple una regla, la app pide confirmación.
   - Los turnos con interesadas aparecen en la Bandeja ADMIN.
4. Al asignar el turno:
   - **Si viene de una licencia**, queda como reemplazo, igual que en
     «Reemplazos» (`assignReplacementCore`): el reemplazo se marca en la
     asistencia y se anota una jornada adicional.
   - **Si no**, se pone el turno en la planificación de esa persona.
   - En los dos casos, el turno publicado queda «asignado» y la trabajadora
     lo ve como «Es tuyo».

Por ahora solo publica y asigna el administrador. Las jefas no ven
`openShifts`: las funciones de jefatura no entregan esa colección y, como una
colección ausente no se modifica, tampoco la borran.

### Quién puede tomarlo

Las mismas reglas están en `sc_open_shift_check` (servidor) y en
`src/modules/open-shifts/open-shifts-calc.js` (app). Se revisan contra los
turnos que la persona ya tiene: los planificados sin ausencia, los reemplazos
que cubre y sus jornadas adicionales.

- Ficha activa y de la misma área.
- Sin ausencia ese día y sin otro turno ese día.
- 12 horas de descanso con el turno del día anterior y con el del siguiente.
  La noche A empieza el día anterior a las 23:00.
- Sin pasar su jornada semanal, de lunes a domingo.
  - La jornada sale de `employee.weeklyHours`; si no está, es de 42 h.
  - Cada turno cuenta su duración menos 30 minutos de colación si dura más de
    6 horas (8 h → 7,5 h).
- No más de 6 días seguidos.
- Si es domingo y su jornada es de más de 20 horas, le tienen que quedar al
  menos 2 domingos libres en el mes.

Es un turno dentro de la jornada ordinaria, no una hora extra. Con 42 h, quien
ya tiene 5 turnos esa semana no puede tomar un sexto.

Hoy la ficha no tiene un campo para la jornada (`weeklyHours`). Por eso, una
persona part-time se revisa como si tuviera 42 h hasta que ese dato exista en
su ficha.

### Datos

`app_state.data.openShifts` (lo escribe el administrador):

```
{ id, date, code: 'A'|'B'|'C', area: 'ISLA'|'TIENDA', note,
  status: 'abierto'|'asignado'|'cancelado', createdAt, createdBy,
  executionId?, absenceId?, replacedEmployeeId?,      // si viene de una licencia
  takers: [{ id, employeeId, name, at }],
  assignedTo?, assignedAt?, assignedBy?, cancelledAt? }
```

- `date` sigue la convención de la planificación: la noche A lleva la fecha
  del día en que termina.
- La app combina `takers` con la fusión de 3 vías de `storage.js`, por `id`,
  que es el `employeeId`.

### Supabase (`20261229120000_turnos_disponibles.sql`)

- `worker_portal_open_shifts(p_key)`: los turnos abiertos de su área desde hoy
  y los que le asignaron.
  - Cada turno trae `mine` (se ofreció), `assignedToMe`, `takers` (cuántas se
    ofrecieron, sin nombres) y `reason` (por qué no puede, o nada).
- `worker_portal_take_shift(p_key, p_id, p_take)`: se ofrece (`true`) o se
  retira (`false`).
  - El servidor revisa otra vez las reglas.
  - Rechaza turnos de otra área, ya asignados o con fecha pasada.
- Funciones internas, sin permiso para `authenticated`:
  - `sc_shift_bounds`: inicio, término y horas de un turno.
  - `sc_worked_shifts`.
  - `sc_open_shift_check`.
  - `sc_open_shift_view`.
- Necesita `20261226120000` (`sc_area_of`). No cambia tablas, policies ni
  `worker_portal_data`.
- Sin la migración, el portal no muestra la tarjeta y todo lo demás sigue
  igual.
- Prueba: `supabase/tests/turnos_disponibles_local.sql`.
- Reversión: `supabase/rollback/20261229120000_turnos_disponibles.rollback.sql`.
  Deja guardados los turnos publicados.

### Avisos al celular

Son 3 eventos nuevos de la Edge Function `notify`:

| Evento | Cuándo | A quién | Preferencia |
| --- | --- | --- | --- |
| `open_shift_published` | Se publica un turno | Las trabajadoras del área, menos la persona a la que se reemplaza | «turnos» |
| `open_shift_taken` | Una trabajadora se ofrece | La administración y las jefas del área | «solicitudes» |
| `open_shift_assigned` | Se asigna el turno | La elegida y, aparte, las otras que se ofrecieron | «respuestas» |

Para que lleguen hay que volver a publicar `notify`. Mientras no se publique,
la app sigue igual y esos avisos no salen.

## 2. Reacomodo del generador del rol

Cuando la gente no alcanza y quedan turnos sin cubrir, el generador corre una
etapa más: el **reacomodo** (`crearReparador` en `rol-planning-calc.js`).

- Mueve turnos ya asignados para tapar huecos:
  - cambio directo;
  - cambio en cadena;
  - cadena de expulsión;
  - movimientos laterales.
- Vuelve a revisar cada paso con las mismas reglas: jornada, pacto, 6 días,
  descansos, domingos, sábados del art. 38 bis e irrenunciables.
- Cuando hay huecos, el relleno de horas de días hábiles se deja para el final
  (`rellenar`), para que no gaste horas que hacen falta el fin de semana.
- Solo se usa el resultado si deja menos turnos sin cubrir y no agrega
  incumplimientos legales en la revisión.
- No toca lo anterior a la fecha de inicio cuando se replanifica desde un mes.
- La pantalla muestra «bajaron de X a Y».
- Opciones de `crearGenerador`:
  - `reacomodo: false` lo apaga;
  - `msReacomodo` es el tiempo máximo (8 s por defecto).

## 3. Simulador «¿Cuánta gente necesito?»

Es una pestaña nueva en Planificación rol (`S.vista = 'sim'`).

- Arma el rol del año con personas ficticias:
  - `__simJ#`: jornada completa de 42 h, con sus vacaciones.
  - `__simF#`: part-time de fin de semana de 20 h.
- Usa la dotación mínima, el pacto, los sábados del art. 38 bis y, solo para
  comparar, el art. 38 N° 2 (sin los 7 domingos adicionales; `articulo38: '2'`).
- Muestra:
  - turnos sin cubrir al mes y cuántos caen en domingo;
  - qué falta;
  - el costo estimado: sueldos de la planta más esos turnos pagados como
    extra.
- La hora extra se calcula como sueldo ÷ 30 × 28 ÷ (4 × 42) × 1,5 × 7,5 h
  (`costoSimulacion`). No incluye cotizaciones ni licencias.
- Cada «Probar» agrega una fila a la comparación, hasta 6.
- «Usar esta» pasa la dotación, el pacto, los sábados y la cantidad de puestos
  al planificador. Los puestos nuevos quedan «por contratar», y los part-time
  con 20 h.
- Sueldos y vacaciones del simulador se guardan en
  `shiftcontrol.rolPlanning.prefs.sim`.

## Pruebas

- `node src/modules/open-shifts/open-shifts-calc.test.js`: las mismas reglas
  que la prueba SQL.
- `node src/modules/rol-planning/rol-planning-calc.test.js`: incluye el
  reacomodo. Tarda alrededor de 1 minuto.
- `supabase/functions/notify/notify.test.mjs`: a quién avisa cada evento de
  turnos disponibles.
- En navegador:
  - `admin.prueba.js`: publicar, asignar y publicar desde una licencia.
  - `portal.prueba.js`: ofrecerse, retirarse, ver el motivo y que la tarjeta
    no aparezca sin la migración.
