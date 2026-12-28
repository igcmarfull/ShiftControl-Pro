# Mi día

Vista `dia` (solo administrador, `src/modules/daily/`). Junta en un solo lugar lo que se hace cada día con los
archivos de la estación. No tiene migración: guarda solo `state.settings.dayPush` y lee lo demás de lo que ya
guardan los otros módulos.

## La jornada

La jornada es la del controlador: el informe cierra cerca de las 23:00 y se sube a la mañana siguiente. Hasta las
23:00 se mira la jornada de ayer y desde las 23:00, la de hoy. Las flechas de arriba cambian de jornada.

## Subir lo del día

«Subir lo del día» acepta varios archivos juntos (o arrastrados) y reconoce cada uno por su contenido, no por el
nombre:

| Archivo | Cómo se reconoce | Qué pasa |
| --- | --- | --- |
| PDF del controlador | `FuelReportCalc.parseReport` | Se guarda al tiro en Estanques (como «Subir informe») |
| Guía de despacho (PDF) | `FuelReportCalc.parseGuide` | Se guarda al tiro en Estanques › Descargas |
| Informe de Ventas por Artículos (Excel) | encabezados Código, Cantidad y Fecha | Abre la vista previa de siempre de Inventarios para confirmarlo |
| iTam, Brink's, Aramco, Klap | parsers de `CashImport` | Abre la vista previa de siempre de Control de efectivo |

Cada archivo muestra a dónde va. Lo que ya estaba se marca «Revisar» (se reemplaza) y lo que no se reconoce
(una factura, por ejemplo) no se guarda. Los archivos que necesitan confirmación se abren uno tras otro: se sigue
con el próximo cuando se cierra la vista previa del anterior. Al final se muestra qué falta de la jornada.

## ¿Qué me falta hoy?

Lista de lo que se sube cada día, marcada sola al subirlo. También aparece como tarjeta arriba de la Bandeja ADMIN.

| Ítem | Hecho cuando | De dónde sale |
| --- | --- | --- |
| Informe del controlador | hay un informe que termina en la jornada | `state.tankReadings` (`kind:'informe'`) |
| Ventas del POS | hay ventas con `sold_on` = jornada | tabla `sales_history` |
| Conciliaciones iTam | hay un import iTam de la jornada | tabla `cash_imports` |
| Brink's | el último depósito cargado es de la jornada o después | tabla `cash_brinks_tx` |
| Codiva | se copió en Codiva el día o el tramo que la incluye | `state.settings.codivaCopiedUntil` |
| Varillaje (apagado por defecto) | hay un varillaje con esa fecha | `state.tankReadings` (`kind:'varillaje'`) |

Los ítems activos están en `state.settings.dayChecklist` (por defecto informe, POS, iTam, Brink's y Codiva).
Si una tabla no se puede leer, el ítem dice «No se pudo revisar» en vez de marcarse como falta.

## Resumen del día

Litros vendidos contra el mismo día de la semana pasada, ventas del POS, vasos de café, efectivo del controlador
contra iTam de isla, el combustible con menos autonomía, el agua y lo más vendido. Al lado, la vista previa del
aviso al celular con sus horas.

### Los 5 números del día

Arriba de todo, una tarjeta con los 5 números de la jornada (ayer hasta las 23:00), cada uno contra el mismo día de
la semana pasada y con un botón a su módulo:

| Número | De dónde sale |
| --- | --- |
| Litros | Informe de turno o día de Fusion (`tankReadings`, `dayLiters`) |
| Venta tienda | Ventas del POS (`sales_history`) |
| Faltantes de caja | `cashShortages` de ese día, menos los rechazados |
| Asistencia | Vinieron (Presente o Atrasado en Registro real) de las planificadas con turno ese día |
| Pendientes urgentes | Mis pendientes sin terminar con fecha de hoy o antes |

El aviso de las 21:00 manda esos 5 números en una línea, por ejemplo: «Litros 15.000 (+25 %) · Tienda $1.100.000 (+10 %)
· Faltantes $15.000 · Asistencia 11 de 12 · 2 pendientes urgentes», y al final lo que falta subir. En «Qué dice el
resumen» se puede volver al resumen detallado de antes (`state.settings.dayPush.five`, `true` por defecto). El cálculo
está en `daily-calc.js` (`five`, `fiveText`) y copiado en `notify` (`dayFive`, `fiveText`): si se cambia una regla,
cambiar las dos.

## Aviso al celular (evento `day` de `notify`)

Solo le llega a administración. Se configura en Mi día y se guarda en `state.settings.dayPush`:

- `summary` / `summaryHour` (21 por defecto): el resumen de la jornada.
- `five` (`true` por defecto): el resumen manda los 5 números; con `false`, el resumen detallado.
- `remind` / `remindHour` (11 por defecto): si falta algo de la jornada, qué falta.

La Edge Function `notify` corre cada hora con `{"event":"day"}` y la cabecera `x-cron-secret`; solo manda algo en
la hora elegida por cada empresa (hora de Santiago). Programarlo (SQL Editor, con el mismo `CRON_SECRET` del aviso
diario):

```sql
select cron.schedule(
  'shiftcontrol-mi-dia',
  '0 * * * *',
  $$
  select net.http_post(
    url := 'https://uhbfmgywxmlmdaacnorr.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'TU_CRON_SECRET'),
    timeout_milliseconds := 30000,
    body := '{"event":"day"}'::jsonb
  );
  $$
);
```

Para sacarlo: `select cron.unschedule('shiftcontrol-mi-dia');`

`timeout_milliseconds` es importante: por defecto `pg_net` espera solo 5 segundos y la función puede tardar más
(recorre todas las empresas). Si se corta, `net._http_response` queda con `status_code` vacío. Para agregarlo a
trabajos ya creados sin volver a escribir el secreto:

```sql
select cron.alter_job(jobid, command := replace(command, 'body :=', 'timeout_milliseconds := 30000, body :='))
from cron.job
where jobname in ('shiftcontrol-mi-dia', 'shiftcontrol-aviso-diario') and command not like '%timeout_milliseconds%';
```

## Pruebas

- `node src/modules/daily/daily-calc.test.js` (jornada, lista, texto del aviso).
- `node --experimental-strip-types supabase/functions/notify/notify.test.mjs` (evento `day`).
- Navegador: `node herramientas/pruebas-navegador/correr.js dia` (Mi día, tarjeta de la bandeja, subir lo del día,
  pestaña Controlador y reclamo al distribuidor).
