# Integración con ShiftControl Pro

## Lo que ShiftControl tiene hoy (revisado en `igcmarfull/ShiftControl-Pro`)

- Los turnos planificados viven en `state.plans` como `{id, employeeId, date, code}` (`src/modules/planning/planning.js`). Hay **un registro por trabajador y fecha**.
- Los códigos de turno vienen de `window.ShiftSchedule` en `index.html`:
  - `A` = 23:00–07:00, **fechado el día en que termina** (la lógica `next()` suma un día cuando el turno cruza medianoche).
  - `B` = 07:00–15:00.
  - `C` = 15:00–23:00.
- No existe hoy ningún control de horas semanales, domingos, feriados ni descansos.

## Contrato de datos del motor

**Entrada**: `config/prosercom.json`.

- `trabajadores`: id, jornada, ingreso, pactos, ausencias, días libres pactados.
- `historial_mes_previo`: `[{id, fecha, turno}]` con el rol real del mes anterior.
- `irrenunciables_historial`: último año en que cada trabajador tuvo libre cada feriado irrenunciable.
- `escenarios`: dotación mínima por tipo de día.

**Salidas** (carpeta `salidas/`):

| Archivo | Contenido |
|---|---|
| `rol.json` | `[{id, fecha, turno}]`: turno M/T/N que **empieza** en `fecha` |
| `shiftcontrol_plans.json` | Paquete que importa la aplicación (formato `prosercom-rol/1`): rango, trabajadores, resumen de la auditoría y `plans` con un registro por trabajador y día en el formato de `state.plans`: M→B, T→C, N→A con **fecha + 1 día**, y D (descanso) los días sin jornada. Los días de ausencia no se escriben |
| `auditoria.json` | Hallazgos del validador independiente: norma, regla, trabajador, fecha, estado (OK/INCUMPLE/ALERTA/INFO) y detalle |
| `escenarios.json`, `ausencias.json` | Comparación de dotaciones y simulación de ausencias |
| `Rol_Prosercom_2027.xlsx` | Libro con fórmulas y alertas |

## Integrado: Planificación → «Importar rol»

En la Planificación mensual hay un botón **Importar rol** (permiso `planning.manage`). Se elige el
`shiftcontrol_plans.json` del plan anual o de una replanificación, se asigna cada fila del rol (T01…T12) a un
trabajador de la aplicación, se elige el período y se revisa la vista previa: días nuevos, turnos que
cambian, licencias y permisos que se mantienen y días en meses cerrados, que se omiten. Al importar, los turnos
quedan en `state.plans` como cualquier otro, se sincronizan con Supabase por el camino habitual de `save()` y
se pueden deshacer. Código: `src/ui-rol-import.js` y `PlanningModule.upsertMany`.

Flujo mensual: exportar lo realmente trabajado, correr `replanificar.py --desde <fecha> --real <archivo>` e
importar el `shiftcontrol_plans.json` resultante.

## Siguientes pasos posibles

1. **Validador en la app (sin solver).** `motor/validador.py` no depende de OR-Tools: se puede portar a JavaScript como `src/modules/labor-rules/`. Recibe `state.plans` (convirtiendo A→N del día anterior), `state.employees` (jornada, ingreso) y `state.holidays`, y marca en rojo en la planificación cada incumplimiento con su artículo. Es lo de mayor valor inmediato: impide guardar un rol ilegal hecho a mano.
2. **Generador como servicio.** El motor CP-SAT corre en Python, por ejemplo como función programada o pequeño servicio. ShiftControl le envía el JSON de entrada (trabajadores, historial real del mes anterior y ausencias de `absences`) y recibe `shiftcontrol_plans.json` para importarlo en `state.plans` como borrador. Un administrador lo revisa antes de publicarlo.
3. **Ciclo mensual.** Cada mes se replanifica el mes siguiente con el historial real (asistencia efectiva de `attendance`, no solo lo planificado). Se mantienen los acumulados anuales: domingos del art. 38 bis por año de contrato, irrenunciables y compensatorios pendientes. **Ya implementado del lado del motor:** `replanificar.py --desde AAAA-MM-DD --real <archivo>` acepta directamente un JSON de `plans` exportado de ShiftControl (A/B/C/D; L, V, P y X como ausencias), y la aplicación ya importa el resultado. Falta un botón en la aplicación para exportar lo realmente trabajado.

## Cuidados

- **Fecha del turno de noche.** En ShiftControl `A` del día D = 23:00 de D-1 → 07:00 de D. En el motor `N` del día D = 23:00 de D → 07:00 de D+1. El conversor ya lo maneja. Cualquier reporte de ShiftControl que cuente "domingos trabajados" por código debe contar también el `A` del lunes (empieza el domingo a las 23:00) y el `A` del domingo.
- **Saliente.** ShiftControl no distingue "saliente" de "libre". Para los controles legales, un día con `A` (que termina a las 07:00) es día trabajado.
- **Datos personales.** El motor no necesita RUT ni nombres: basta el `employeeId`.
