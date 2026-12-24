# Operación 2: pendientes, camión, residuos, mermas, producción, uniformes, comunicados, capacitaciones y anticipos

Nueve pantallas, todas **solo para administración**. Guardan en el estado de la app (`app_state`), así que funcionan
sin migración. Lo que llega al portal de las trabajadoras (comunicados, entregas de uniforme, préstamos, inducción,
producción y los registros de derrames y productos por vencer) usa la migración
`supabase/migrations/20270102120000_portal_operacion.sql` (rollback en `supabase/rollback/`). Sin ella, cada
pantalla avisa que el portal todavía no tiene activa esa parte, se puede marcar «firmó en papel» y el portal queda
igual que antes.

| Pantalla | Vista | Datos | Portal |
| --- | --- | --- | --- |
| Mis pendientes | `pendientes` | `state.todos` + los automáticos de otros módulos | — |
| Recepción del camión | `recepcion` | `state.truckReceptions`; reclamo en `state.fuelClaims` (folio `REC-año-nnn`); fotos en `maintenance/RECEPCIONES/<año>` | — |
| Residuos y derrames | `residuos` | `state.spills`, `state.wasteRemovals`, `state.wasteLevels`, `state.wasteStreams` | registrar un derrame |
| Vencimientos y mermas | `mermas` | `state.expiryItems`, `state.shrinkLog` | anotar un producto por vencer (tienda) |
| Producción del día | `produccion` | `state.production` (productos, factor y registro por día) | qué preparar y «Listo, preparado» (tienda) |
| Uniformes y EPP | `uniformes` | `state.uniformItems`, `uniformSizes`, `uniformDeliveries`, `uniformStock` | «Confirmo que la recibí» |
| Comunicados | `comunicados` | `state.notices` | «Entendido» y aviso al celular |
| Inducción y capacitaciones | `capacitaciones` | `state.inductions`, `trainingRecords`, `trainingCourses`, `inductionTemplates`; certificados en `maintenance/CAPACITACIONES/<año>` | su lista y la firma del término |
| Anticipos y préstamos | `anticipos` | `state.advances` | «Acepto el préstamo» y el saldo en «Mi mes» |

## Migración `20270102120000_portal_operacion.sql`

- `portal_items`: lo que la administración publica (`notice`, `uniform`, `advance`, `induction`, `production`),
  para un área (`ISLA`, `TIENDA` o todas) o para una persona. Se guarda con `portal_item_save` (solo administración).
- `portal_acks`: quién confirmó cada cosa y a qué hora (`worker_portal_ack`; repetir no cambia nada).
- `portal_reports`: lo que registra la trabajadora (`spill`, `expiry`, `production`) con `worker_portal_report`;
  cada registro lleva un id propio, así que un reintento no lo duplica. La administración lo importa al abrir la
  pantalla y lo marca revisado (`portal_report_handle`).
- La trabajadora lee lo suyo con `worker_portal_items` (comunicados de los últimos 60 días). Ninguna trabajadora
  puede leer las tablas directo.

## Mis pendientes

`src/modules/todos/`. Lista con fecha: atrasados, hoy, esta semana y más adelante. Salen en La semana (color
propio). Llegan solos: diferencias del camión de la última semana sin reclamo, contenedores de residuos sobre el
80 %, prendas sin stock para lo que toca entregar y productos vencidos de tienda sin marcar «Vendido» o «Se botó». Con el aviso «Mis pendientes»
activo, a las 08:00 llega «Hoy tienes N pendientes» (los anotados a mano).

## Recepción del camión

`src/modules/truck-reception/`. Patente, guía, sellos de cada compartimento contra la guía y la varilla antes y
después de cada estanque (tolerancia de Estanques). Si un sello no coincide o la diferencia pasa la tolerancia,
«Crear reclamo al distribuidor» arma el texto para el correo y lo deja en los reclamos de Estanques › Descargas.

## Residuos y derrames

`src/modules/waste/`. Cada derrame con litros, lugar, qué pasó, qué se hizo y fotos; cada retiro con empresa, guía y
kilos. Muestra cuánto se acumuló de cada residuo (aceite usado, paños y arena, filtros, envases) contra la capacidad
del contenedor. Desde el portal se registra un derrame en el momento; si pasa de 20 litros avisa al celular.

## Vencimientos y mermas

`src/modules/shrink/`. Productos por vencer con lo que conviene hacer según los días que faltan (dejar adelante, ofrecer con el café,
bajar el precio, combo, retirar), «Vendido» o
«Se botó» (pasa a merma). Las mermas del mes por motivo y en plata, y el % sobre la venta de tienda del mes.

## Producción del día

`src/modules/production/`. Para cada producto preparado (con su código del POS) calcula cuánto se vende ese día de
la semana (últimas 9 semanas de `sales_history`) y lo reparte en 4 tramos (06, 10, 14 y 18 h) según las ventas por
hora. Se anota lo preparado, lo que sobró (pasa a Mermas como «preparado que sobró») y la hora si se agotó. La
tienda ve el tramo que viene en su portal y marca «Listo, preparado».

## Uniformes y EPP

`src/modules/uniforms/`. Prendas con su tiempo de uso y a quién aplican, tallas de cada persona, entregas (se
descuentan del stock por talla) y la firma de recepción en el portal o en papel. Pide comprar solo lo vencido o lo
de quien ya tiene tallas anotadas.

## Comunicados

`src/modules/notices/`. Título, mensaje, para quién (todas, isla o tienda), si pide «Entendido» y si avisa al
celular. Muestra cuántas lo leyeron y quién falta (y si está con licencia o vacaciones), con «Recordar» a las que
faltan. Los documentos formales siguen en «Para leer y firmar».

## Inducción y capacitaciones

`src/modules/training/`. Inducción con la plantilla de isla o tienda (día 1, semana 1 y mes 1); al terminar, la
trabajadora firma el término en su portal. Matriz de capacitaciones por persona con vencimiento (extintores 12
meses, primeros auxilios y manejo de combustible 24): las que vencen en 60 días salen en Vencimientos y en la ficha.

## Anticipos y préstamos

`src/modules/advances/`. Anticipo (se descuenta entero) o préstamo en cuotas. Un préstamo no se descuenta hasta que
la trabajadora lo acepte en el portal (o firme en papel). Cada cuota se puede postergar un mes con una nota. Va a la
hoja «Anticipos» del resumen para contabilidad en Excel.

### Una sola tabla y PDF del mes

- **Pantalla**: una franja con anticipos del mes, lo que se descuenta, préstamos vigentes y firmas pendientes; y
  una sola tabla (ya no se repite la lista en «En el resumen para contabilidad») con fecha, quién lo pidió (Portal o
  Admin), la firma como etiqueta, «Del sueldo» (solo si hay sueldos en las reglas), saldo y cuota (solo si hay
  préstamos) y el descuento del mes. Al pie va el total a descontar en la liquidación. Los encabezados de montos
  quedan alineados a la derecha, igual que los montos.
- **PDF del mes** (botón «PDF del mes»): hojas A4 con el resumen, el descuento por persona, los préstamos con sus
  cuotas en cuadritos (pagada, este mes, pendiente, postergada) y líneas de firma para la administración y
  contabilidad. Con «Agregar un comprobante por persona» suma un comprobante para que cada trabajadora firme (dos
  por hoja). Se guarda con «Guardar como PDF» en la ventana de impresión. Cálculo en `AdvancesCalc.report`.

### Anticipos pedidos desde el portal (migración `20270108120000_anticipos_portal.sql`)

La trabajadora pide su anticipo en el portal (pestaña Solicitudes → «Anticipo de sueldo») y la administración lo
aprueba o rechaza en Anticipos → «Pedidos desde el portal».

- **Reglas** (botón «Reglas», `state.advanceRules`): activado o no (parte desactivado), monto máximo, porcentaje
  de lo trabajado en el mes, días del mes en que se puede pedir, cuántos por mes y el sueldo de cada persona. El
  tope del día es el menor entre el máximo y `sueldo × porcentaje × día / días del mes`, menos lo que ya tiene de
  anticipo ese mes y lo pedido sin responder, redondeado hacia abajo a $1.000. Sin sueldo cargado vale solo el
  máximo.
- **Portal**: la tarjeta muestra cuánto puede pedir hoy (o por qué no puede), los últimos pedidos con su estado y
  respuesta, y «Anular» mientras está pendiente. La hoja «Pedir anticipo» tiene montos rápidos (25, 50 y 100 %
  del tope) y un motivo opcional. La base vuelve a calcular el tope al recibir el pedido, así que no se puede pedir
  de más aunque se cambie la página. Cada pedido lleva un `request_id`: repetir el envío no crea otro.
- **Administración**: «Aprobar» deja cambiar el monto y escribir una nota; crea el anticipo en `state.advances`
  (`signedVia: 'portal'`, `portalRequestId`), lo publica en el portal y guarda la respuesta. «Rechazar» pide el
  motivo. La trabajadora ve la respuesta en su tarjeta.
- **Supabase**: tabla `advance_requests` (solo el administrador la lee con RLS) y funciones
  `worker_advance_info`, `worker_advance_request`, `worker_advance_cancel` (trabajadora) y
  `advance_request_decide` (administrador). Las reglas se leen de `app_state` dentro de la base
  (`sc_advance_limit`, sin permiso para usuarios). Reversión:
  `supabase/rollback/20270108120000_anticipos_portal.rollback.sql`. Pruebas: `supabase/tests/anticipos_portal_local.sql`.
- **Sin la migración**: la tarjeta del portal no aparece y Anticipos avisa que falta aplicarla; lo demás sigue
  igual.

## Avisos al celular

La función `notify` tiene tres avisos nuevos (cada uno se apaga en «Avisos al celular»):

- `notice` (Comunicados): al publicar y al recordar, a las trabajadoras del área que no lo han leído.
- `spill` (Derrame grande): cuando se registra en el portal un derrame de más de 20 litros, a la administración y
  la jefa de isla.
- `todos` (Mis pendientes): a las 08:00, dentro del evento `day` que ya corre cada hora.

Hay que volver a publicar `notify` con la versión nueva; ver `docs/avisos-celular.md`.

## Pruebas

- Cálculo: `todos-calc`, `reception-calc`, `waste-calc`, `shrink-calc`, `production-calc`, `uniforms-calc`,
  `training-calc`, `advances-calc` y `notices-calc` (`*.test.js`), más las de comunicados y pendientes en
  `supabase/functions/notify/notify.test.mjs` (todo con `node herramientas/verificar-app.js`).
- Navegador: `herramientas/pruebas-navegador/operacion9.prueba.js` (las nueve pantallas, el portal de isla y de
  tienda, y todo sin la migración) y `anticipos.prueba.js` (reglas, aprobar, rechazar y pedir desde el portal).
