# Cierre de mes, análisis de faltantes, Ficha 360 y calendario de pagos

Cuatro funciones agregadas en diciembre de 2026, sobre lo que ya existía.
**Ninguna necesita una migración nueva.** Los estilos están en
`src/ui-estacion.css`, secciones 7 a 10. Cada módulo tiene su cálculo sin DOM
en un archivo `*-calc.js` con pruebas en `*-calc.test.js` (las corre
`herramientas/verificar-app.js`).

Colecciones nuevas en `app_state`, solo del administrador:

- `state.payments`
- `state.monthCloseSteps`

Las funciones de jefatura del servidor (`get_area_app_state` /
`save_area_app_state`) no las entregan ni las aceptan. Una colección que
falta en lo que guarda una jefa queda igual en el servidor (igual que
`state.maintenance`).

## Cierre de mes guiado (vista `monthClose`, solo administrador)

- Archivos:
  - `src/modules/month-close/month-close-calc.js`, que hace las revisiones;
  - `src/modules/month-close/month-close.js` (`window.MonthCloseUI`).
- Menú: «Dinero y reportes» → «Cierre de mes».
- Mes sugerido: hasta el día 10 se ofrece el mes anterior; después, el mes en
  curso. Se puede elegir cualquiera de los últimos 13 meses.
- Paso 1, revisar datos. La lista se revisa sola con lo que hay en la app:
  - Rojo (bloquea el cierre):
    - turnos A/B/C planificados hasta ayer sin jornada registrada (personas
      activas);
    - solicitudes pendientes que tocan el mes.
  - Amarillo (solo aviso):
    - días sin litros en Comisiones: consulta `fuel_sales` en Supabase; si no
      se puede consultar, la revisión no aparece;
    - días sin varillaje por estanque, solo si hay estanques configurados;
    - faltantes de caja Pendientes o En revisión;
    - facturas del mes esperando aprobación.
  - Siempre verde: jornadas adicionales del mes, con cuántas quedan por
    pagar.
- Paso 2, documentos:
  - liquidación mensual: elige el mes en Reportes y llama a
    `generatePayrollLiquidation()`;
  - informe mensual: `MonthlyReport.open(mes)`;
  - respaldo: `exportBackup()`.
  - Se anota cuándo se generó cada uno en
    `state.monthCloseSteps['YYYY-MM'] = {payroll, report, backup}` (fechas
    ISO; se guardan los últimos 24 meses).
- Paso 3, cerrar: usa `MonthClosureModule.add/remove` (los mismos cierres de
  siempre), con `snapshot`, registro en el Historial y `save()`. El botón se
  desactiva mientras haya algo en rojo. Reabrir pide confirmación.
- Bandeja ADMIN: entre el día 1 y el 10, si el mes anterior sigue abierto,
  muestra «Cerrar <mes>».

## Análisis de faltantes (Finanzas → Faltantes de caja → «Análisis»)

- Archivos:
  - `src/modules/shortages/shortages-analysis-calc.js`;
  - `src/modules/shortages/shortages-analysis.js`
    (`window.ShortagesAnalysisUI`).
- Agrega un selector «Lista | Análisis» al panel de faltantes. La lista de
  siempre no cambia: en «Análisis» se oculta con la clase `fa-on` en el panel.
- Usa el mes de Finanzas (`#financeMonth`). No cuenta los faltantes
  Rechazados.
- Muestra:
  - KPIs: total del mes contra el mes anterior, recuperado, turno con más
    plata y día de la semana con más;
  - aviso por cada persona con **3 o más faltantes en el mes**, con botón
    «Ver ficha»;
  - ranking por persona con los casos de los últimos 4 meses;
  - mapa turno × día de la semana (los casos sin turno se cuentan aparte);
  - los casos del mes.
- Bandeja ADMIN: la misma alerta de 3 o más faltantes en el mes en curso.

## Ficha 360 del trabajador (vista oculta `profile`)

- Archivos:
  - `src/modules/employee-profile/employee-profile-calc.js`;
  - `src/modules/employee-profile/employee-profile.js`
    (`window.EmployeeProfile`).
- Se abre con `EmployeeProfile.open(id)`:
  - botón «Ficha 360» en el perfil del mes (cajón del trabajador; se agrega
    envolviendo `renderWorkerProfile`);
  - «Ver ficha» del análisis de faltantes.
- No tiene botón en el menú. Las jefas pueden abrirla: `profile` está en sus
  vistas en `src/app/permissions.js`. Ven solo a su equipo y sin montos de
  dinero (sin faltantes, adicionales sin monto, sin filtro «Dinero»).
- Últimos 12 meses:
  - Asistencia: presentes ÷ (presentes + ausencias injustificadas). Las
    licencias, vacaciones y permisos no cuentan en contra. Se compara con
    el equipo de la misma área.
  - Atrasos del año y de los últimos 30 días.
  - Faltantes de caja (solo administrador).
  - Saldo de vacaciones (`VacationsUI.summaryOf`).
  - Adicionales y ausencias cubiertas.
  - Última evaluación de 0 a 100: verde 100, amarillo 60, rojo 20; las notas
    de 1 a 5 se multiplican por 20.
- Mapa de asistencia de 53 semanas: presente, atraso, ausente, vacaciones,
  licencia, permiso y descanso. Un turno planificado sin registro sale con
  borde.
- Conteo de turnos A/B/C/D según la planificación.
- Historial con filtro (Todo, Asistencia, Dinero, Otros). Incluye:
  - solicitudes y evaluaciones;
  - atrasos y ausencias;
  - vacaciones, licencias y permisos;
  - faltantes y adicionales;
  - documentos.
- Lista de documentos de la ficha.
- En el celular se separa en pestañas: Resumen, Historial y Documentos.
- «Ficha en PDF»: una hoja A4 con datos, resumen del año, mapa, últimos
  movimientos y firmas. Usa `#monthlyPrintSheet` con `body.print-monthly` y
  la base `.mr-a4`, igual que el informe mensual, así que las otras
  impresiones no cambian.

## Calendario de pagos (vista `payments`, solo administrador)

- Archivos:
  - `src/modules/payments/payments-calc.js`;
  - `src/modules/payments/payments.js` (`window.PaymentsUI` y
    `window.PaymentModule`, el dueño de `state.payments`).
- Menú: «Dinero y reportes» → «Calendario de pagos».
- Fuentes (no copia nada):
  - Facturas aprobadas, en su fecha de vencimiento (o de emisión si no
    tiene). Están pagadas cuando `estado === 'pagada'` y vencidas si no lo
    están y la fecha ya pasó. Se marcan con `toggleInvoicePaid`. No incluye
    las que esperan aprobación ni las rechazadas.
  - Mantenciones: el próximo vencimiento con su costo («Seguro» si el nombre
    o la categoría dicen seguro). Las hechas en el mes salen pagadas, con el
    costo de su historial. Al tocarlas se abren en Mantenciones.
  - Pagos anotados a mano:
    `state.payments = [{id, type:'sueldos'|'imposiciones'|'impuestos'|'otro',
    name, date, amount, repeat:'mensual'|null, paidMonths:['YYYY-MM']}]`.
    Los mensuales repiten el día (o el último día del mes si ese día no
    existe). Se marcan pagados mes a mes.
  - Sugerencias sin monto, mientras el mes no tenga uno anotado de ese tipo:
    - Sueldos: último día hábil.
    - Previred: el 13, o el siguiente día hábil.
    - F29: el 20, o el siguiente día hábil.
    - Al tocar una sugerencia se abre el formulario ya lleno y marcado como
      mensual.
- Muestra:
  - KPIs: total, vencido, lo de esta semana y lo que queda;
  - calendario de lunes a domingo con colores por tipo;
  - totales por semana y próximos pagos.
  - En el celular, en vez del calendario, una agenda por semana.
- Bandeja ADMIN: pagos anotados a mano vencidos, de hoy o de mañana. Las
  facturas y mantenciones ya avisan en sus propios módulos.
