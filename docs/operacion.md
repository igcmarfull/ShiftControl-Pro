# Operación: la semana, casos, fiscalizaciones, rondas y reposición

Cinco pantallas para la operación del día a día. Tres no necesitan migración (guardan en el estado de la app o
solo leen lo que ya guardan otros módulos). Rondas y Reposición usan la migración
`supabase/migrations/20270101120000_rondas_reposicion.sql` (rollback en `supabase/rollback/`). Sin ella, esas dos
pantallas dicen que no están activadas y el resto de la app sigue igual.

| Pantalla | Vista | Quién la ve | Datos |
| --- | --- | --- | --- |
| La semana | `semana` | Administración | Solo lee (calendario de pagos, vencimientos, estanques, planificación, solicitudes, fiscalizaciones) |
| Casos para revisar | `casos` | Administración | Lee faltantes, iTam, surtidores, estanques y descargas; guarda `state.caseReviews` |
| Fiscalizaciones | `inspections` | Administración | `state.inspections`; actas y fotos en el bucket de evidencias (`maintenance/INSPECCIONES/<año>`) |
| Rondas | `rondas` | Administración y jefas (las dos áreas) | Tablas `round_points` y `round_scans` |
| Reposición | `reposicion` | Administración y jefa de tienda | Tablas `inv_restock_config`, `inv_restock_items` y `inv_restock_marks` |

## La semana

`src/modules/week-agenda/`. Siete columnas desde hoy, con un color por tipo: combustible (cuándo pedir según la
autonomía de cada estanque), pagos (calendario de pagos), vencimientos y feriados (documentos, mantenciones,
observaciones de fiscalizaciones) y personas (vacaciones que empiezan o terminan, solicitudes por responder).
Debajo:

- **Lo más urgente**: lo vencido primero (pagos, documentos, observaciones), después lo que hay que responder.
- **Dinero que sale**: los pagos con monto de la semana, sin los ya pagados.
- **Dotación**: personas en turno cada día, según la planificación, y quién está fuera.

Cada cosa tiene «Ver», que abre su módulo. Cálculo en `week-agenda-calc.js` (con pruebas).

## Casos para revisar

`src/modules/cases/`. Junta por día las señales de distintos módulos:

| Señal | De dónde sale |
| --- | --- |
| Faltante de caja | Faltantes por persona y turno |
| Efectivo distinto | El efectivo del controlador contra iTam isla (`CashControllerCalc.compare`) |
| Surtidor sin control / salto de totalizador | Informes del controlador (`FuelReportCalc.pumps`) |
| Estanque fuera de tolerancia | Varillaje contra venta (`TanksUI.reconcileRows`) |
| Agua en el estanque / descarga con diferencia | Informes del controlador y reclamos al distribuidor |

Un día es un **caso** si junta señales de dos tipos o más, si el monto es de $20.000 o más, o si tiene una señal
de estanque o de surtidor sin control. Lo demás queda en «Señales sueltas». Arriba se elige mirar 14, 30 o 60
días.

- **Marcar revisado** pide una nota y guarda quién y cuándo (`state.caseReviews[fecha]`, se borra a los 120 días).
  Si al día le aparece una señal nueva, el caso vuelve a abrirse.
- **Crear incidencia** abre Incidencias con el título y el detalle ya escritos.
- **Para conversar**: personas con tres faltantes o más en 60 días.

La pantalla lo dice: un caso no acusa a nadie, es para revisar con calma. Los casos abiertos de los últimos 14 días
aparecen en la Bandeja ADMIN.

## Fiscalizaciones y auditorías

`src/modules/inspections/`. Registro de cada visita (SEC, auditoría del distribuidor, Dirección del Trabajo,
cliente incógnito, SEREMI de Salud, municipalidad, SII, bomberos u otra) con fecha, resultado (sin observaciones,
con observaciones o multa), monto de la multa, nota o puntaje, fiscalizador, resumen y acta (PDF o foto).

Cada observación lleva responsable y plazo. «Lo que hay que corregir» las ordena por urgencia (vencidas, vencen en
7 días o menos, el resto). Al marcar una corregida se puede subir una foto o respaldo y una nota. La nota de la
auditoría del distribuidor se compara con la anterior.

Las observaciones vencidas o que vencen en 3 días o menos aparecen en la Bandeja ADMIN y en La semana.

## Rondas con QR

`src/modules/rounds/` (administración y jefas) y `src/modules/worker-portal/worker-portal-extras.js` (portal).

### Configurar (Rondas › Puntos y carteles, solo administración)

1. **Agregar punto**: nombre (por ejemplo «Baño de clientes»), área (tienda, isla o toda la estación), cada cuánto
   (de 30 minutos a 8 horas) y desde qué hora hasta qué hora (puede cruzar la medianoche). Si no hay puntos, la
   pantalla sugiere cuatro con un toque.
2. **Cartel** imprime el cartel A4 del punto con su código QR; **Imprimir los N** imprime todos.
3. Se pega cada cartel donde se revisa.

Si un cartel se pierde o se copia, **Editar › Código nuevo** cambia el código: el cartel anterior deja de servir y
hay que imprimir el nuevo. Hasta 40 puntos activos.

### Escanear

La trabajadora escanea el cartel con la cámara del celular. Se abre su portal (si no tenía la sesión iniciada,
inicia sesión y el código se guarda mientras tanto), elige cómo está (todo bien, falta papel, falta jabón, sucio,
algo roto u otro), una nota opcional y «Listo». Se guarda la hora y quién. Si quien escanea es de administración o
una jefa, se abre la app y marca desde ahí.

La misma persona no marca dos veces el mismo punto en 3 minutos, y un código de otra estación no sirve.

### Hora por hora

Para cada punto y cada hora: **a tiempo** (hasta 20 minutos después de su hora, o desde 15 minutos antes),
**atrasada**, **no hecha**, **ahora** o **más tarde**. Arriba: hechas, atrasadas, no hechas y reportes. Una ronda
no hecha no es una falta automática: puede que hubiera mucha gente en caja.

«Reportado en las rondas» muestra lo que no estaba bien en los últimos 7 días, con «Crear incidencia».

### Límites

- No se suben fotos desde la ronda: el portal no tiene un lugar donde las trabajadoras puedan subir archivos.
- En iPhone, si la app está instalada en la pantalla de inicio, la cámara puede abrir el código en Safari: ahí
  hay que iniciar sesión una vez.

## Reposición antes del peak

`src/modules/restock/` (administración y jefa de tienda) y la tarjeta «Reposición antes del peak» del portal de las
trabajadoras de tienda.

### Configurar («Qué se repone», solo administración)

- **Activo**: muestra la lista en el portal y avisa a la hora límite.
- **Hora límite**: si se subió el reporte de ventas por hora (Análisis de ventas), se sugiere una hora antes del
  peak de ese día de la semana.
- **Semanas para el promedio**: de 4 a 12 (por defecto 6).
- **Productos**: de Inventarios, con lo que **cabe en sala** (góndola, refrigerador) y **dónde** está (la lista se
  agrupa por ese nombre). Hasta 60.

### La lista del día

Para cada producto elegido se calcula cuánto se vende ese día de la semana: el promedio de las ventas del POS de
los mismos días en las últimas semanas, contando solo los días con ventas cargadas. Entra a la lista si se vende al
menos el 30 % de lo que cabe en sala. Cada producto se marca al reponerlo, desde el portal o desde la app, y queda
quién y a qué hora.

### Aviso al celular

A la hora límite, si quedan productos sin marcar, la función `notify` (evento `day`, cada hora) avisa a la jefa de
tienda y a la administración: «Reposición atrasada: faltan N de M», con los nombres. Necesita la función `notify`
publicada con la versión nueva y el cron de `docs/mi-dia.md`.

## Pruebas

- Cálculo: `rounds-calc.test.js`, `inspections-calc.test.js`, `week-agenda-calc.test.js`, `cases-calc.test.js` y
  la prueba de reposición en `supabase/functions/notify/notify.test.mjs` (todo con `node herramientas/verificar-app.js`).
- Navegador: `herramientas/pruebas-navegador/operacion.prueba.js` (las cinco pantallas, la jefa de tienda, el
  portal y las rondas sin migración).
- SQL: la migración se probó en Postgres 16 (dos veces seguidas, permisos por rol y por empresa, rollback).
