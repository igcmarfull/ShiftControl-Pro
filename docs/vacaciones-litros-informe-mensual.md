# Saldo de vacaciones, litros automáticos e informe mensual

Tres funciones agregadas en diciembre de 2026, sobre lo que ya existía.
**Ninguna necesita una migración nueva.** Los estilos están en
`src/ui-estacion.css`: secciones 5 (vacaciones), estanques y 6 (informe).

## Saldo de vacaciones (Solicitudes → «Saldos de vacaciones»)

- Archivos:
  - `src/modules/vacations/vacations-calc.js` (cálculo, pruebas en
    `vacations-calc.test.js`);
  - `src/modules/vacations/vacations.js` (`window.VacationsUI`), que se
    muestra como segunda pestaña de la vista `requests`.
- Reglas (Código del Trabajo):
  - 15 días hábiles por año cumplido desde `employee.start`. Los días hábiles
    van de lunes a viernes, sin feriados.
  - Progresivo: un día más por cada 3 años nuevos después de 10 años
    trabajados. Pueden contarse hasta 10 años con empleadores anteriores
    (`priorYears`).
  - Lo proporcional del año en curso se muestra aparte, en meses completos ×
    días por año ÷ 12.
  - Las vacaciones tomadas (ausencias de tipo Vacaciones) se descuentan de los
    períodos más antiguos primero.
  - Estados:
    - «2 períodos» (tope): hay más de un período pendiente. Debe salir antes
      del próximo aniversario.
    - «Acumulando»: el saldo pasa de un período.
    - «Al día».
    - «Primer año»: todavía no cumple un año y no tiene saldo inicial.
    - «Sin ingreso»: falta la fecha de ingreso.
- Saldo inicial: `employee.vacationOpening = {date, days, priorYears}`.
  - Es lo que la persona tenía pendiente a esa fecha, según el registro en
    papel o de la empresa.
  - Solo lo carga el administrador («Ajustar saldo inicial») y se guarda con
    `EmployeeModule.update`.
  - Sin saldo inicial, se calcula desde la fecha de ingreso con las
    vacaciones registradas en la app.
- La ficha de cada persona muestra:
  - sus períodos;
  - las vacaciones recientes y las programadas;
  - «Mejor semana para salir»: las semanas de las próximas 12 en que la
    dotación planificada no queda corta (`RequestsCalc.impact` y `warnings`).
- En una solicitud de vacaciones se ve el saldo antes y después
  («Saldo 12 → 7 días»).
- Las personas en el tope aparecen en la Bandeja ADMIN.
- La jefa ve solo a las personas de su área y no puede ajustar saldos.

## Litros vendidos automáticos (Estanques)

- Al importar el «Resumen de venta combustible» en Comisiones,
  `FuelImport.parseReport` ahora también devuelve los litros por producto y
  día.
- `fuel.js` los guarda en `settings.fuelProductLiters`, con la forma
  `{fecha:{general:{producto:litros}, flota:{…}}}`. Detalles:
  - Se guardan los últimos 400 días.
  - Cada informe reemplaza solo su tipo, general o flota
    (`FuelImport.mergeProductLiters`).
  - Si falla, la importación de Comisiones sigue igual (try/catch).
  - Van en `settings` porque las jefas ya lo reciben de solo lectura, así que
    la Jefa de Isla lo ve sin cambiar el servidor.
- Cada estanque tiene un «Producto en el informe de Comisiones»
  (`settings.fuelTanks[].product`). La app lo adivina por el nombre (93, 95,
  97, diésel, kerosene) y se puede cambiar en Configurar.
- Al anotar un varillaje, la app suma los litros del producto (general +
  flota) desde el varillaje anterior (`TanksCalc.soldFromPos`):
  - Se cuentan los días de venta entre los dos varillajes.
  - Un varillaje antes de las 12:00 corta el día anterior; uno después de las
    12:00 corta ese mismo día.
  - Si falta el informe de algún día de ese rango, avisa y pide el número a
    mano.
  - Siempre se puede anotar a mano («anotar a mano»).
- Un varillaje automático se guarda con `soldLiters: null` y
  `soldSource: 'pos'`. Los litros se calculan al mostrarlo, así que si el
  informe se corrige, la cuadratura se corrige sola. En las tablas sale como
  «Comisiones» o «POS».

## Informe mensual en PDF (Reportes → «Informe mensual», solo administrador)

- Archivos:
  - `src/modules/monthly-report/monthly-report-calc.js` (cálculo, pruebas en
    `monthly-report-calc.test.js`);
  - `src/modules/monthly-report/monthly-report.js` (`window.MonthlyReport`).
- La ventana tiene:
  - el mes: por defecto el anterior, o el mes en curso desde el día 28;
  - las secciones que salen;
  - las observaciones, que se guardan en `settings.monthlyReportNotes[mes]`
    (últimos 24 meses);
  - la vista previa de las dos hojas A4.
- Página 1:
  - litros, comisión neta, ventas de tienda y faltantes de caja, comparados
    con el mes anterior;
  - «Lo más importante»: hasta 5 avisos (mantenciones vencidas, estanques que
    no cuadran, faltantes, asistencia, día de más litros, personas con dos
    períodos de vacaciones);
  - litros por día;
  - tabla de combustible por estanque o producto: litros, recepciones y
    diferencia de varillaje.
- Página 2:
  - personal: dotación, turnos, asistencia, atrasos, ausencias, jornadas
    adicionales, solicitudes y saldo de vacaciones;
  - caja: faltantes;
  - tienda: ventas y facturas;
  - mantenciones: hechas, vencidas y por vencer;
  - observaciones y firmas.
- Fuentes:
  - `fuel_sales` y `fuel_contract` (comisión con `FuelCalc`);
  - `sales_history` (suma de `amount`, paginada);
  - `state`: `executions`, `plans`, `absences`, `additional`, `requests`,
    `cashShortages`, `invoices`, `maintenance`, `tankReadings` (con
    `TanksUI.reconcileRows`) y `settings`.
  - Si una consulta a Supabase falla, esa parte sale como «sin datos».
- Mes en curso: se marca en el encabezado y se compara con los mismos días del
  mes anterior.
- Impresión:
  - El informe arma `#monthlyPrintSheet` dentro de `#printPortal`, pone
    `body.print-monthly` y llama a `window.print()`. La clase se quita en
    `afterprint`.
  - Los dos `beforeprint` de `index.html` no tocan el reporte operativo ni el
    contable cuando está esa clase, igual que con la liquidación
    (`print-payroll`).
  - La hoja mide 794 × 1123 px y se imprime con `zoom: .92` para entrar en la
    A4 con márgenes de 8 mm.

## Verificación

- Pruebas:
  - `node herramientas/verificar-app.js`: incluye
    `vacations-calc.test.js`, `tanks-calc.test.js`,
    `monthly-report-calc.test.js` y `fuel-import.test.js`.
- Navegador con Supabase simulado:
  - admin y jefa, escritorio, celular y tema claro;
  - varillaje automático y manual;
  - informe de un mes con datos y de un mes sin datos;
  - PDF de 2 páginas;
  - el reporte operativo se sigue imprimiendo después del informe.
- No se probó contra Supabase real.
