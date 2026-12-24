# Números de tienda

Pestaña de Inventarios (`S.view === 'num'`) con seis miradas a la tienda, hechas con los datos
que ya están en la app: productos y movimientos de Inventarios, ventas importadas del POS
(`sales_history`, `inv_sales_lines`) y el mapa de ventas por hora (`state.salesHourly`).

- Cálculo puro: `src/modules/inventory/inventory-insights-calc.js` (`window.StoreInsightsCalc`).
  Pruebas: `node src/modules/inventory/inventory-insights-calc.test.js`.
- Pantalla: `src/modules/inventory/inventory-insights.js` (`window.StoreInsights`) y
  `inventory-insights.css`. Usa `InventoryUI.parts` como Pedido sugerido.
- Pruebas en navegador: `herramientas/pruebas-navegador/tienda.prueba.js` (suite `tienda`).

## Quién la ve

| Sección | Administrador | Jefa de tienda | Jefa de isla |
| --- | --- | --- | --- |
| ¿Qué me deja plata? | sí | no | no |
| Lo que dejaste de vender | sí | no | no |
| Vencimientos | sí | sí | no |
| Plata parada | sí | no | no |
| Mermas en plata | sí | no | no |
| Conteo rápido | sí (con plata y configuración) | sí (sin plata) | no |
| Costos | sí | no | no |

La jefa de isla no ve la pestaña.

## Las secciones

1. **¿Qué me deja plata?** Margen de los últimos 60 días por producto: precio promedio del POS
   (neto) menos el costo cargado. Avisa cuando la última factura subió el costo más de 2 % en los
   últimos 120 días y el precio no acompañó.
2. **Lo que dejaste de vender.** Días en que un producto empezó en 0 y no vendió nada, por lo que
   vende al día cuando tiene stock (28 días antes del mes y el mes, mínimo 5 días con stock). El
   stock de cada día se reconstruye desde el stock actual con los movimientos y las ventas
   descontadas (`inv_sales_lines` por `sold_on`). No cuenta días sin ventas importadas ni días
   antes de la apertura. Sugiere subir el mínimo si no cubre 3 días de venta.
3. **Vencimientos.** Por lote, en orden FEFO: cuánto alcanza a venderse antes de vencer y cuánto
   sobraría. Sugiere oferta, bajar precio o retirar. Botón para copiar la lista.
4. **Plata parada.** Productos con stock y sin venta en 30 días o más (ventana de 180 días),
   valorizados a costo. Se saltan los productos creados hace menos de 30 días.
5. **Mermas en plata.** Mermas de los últimos 6 meses a costo, por motivo (sin las anuladas).
6. **Conteo rápido.** Al recibir el turno se cuentan unos pocos productos (fijos + algunos que
   rotan). La diferencia sale de comparar con el conteo anterior más lo que entró y lo que se
   vendió entremedio; las ventas del POS son por día, así que se reparten por hora con
   `state.salesHourly`. Mientras no estén importadas las ventas del día, queda «esperando ventas».
7. **Precio sugerido** (solo administrador). Cuando el costo de un producto sube más de 2 % y el precio
   del POS sigue igual, sugiere un precio nuevo para mantener el margen (o el margen elegido: 25, 30
   o 35 %). Toma las alzas de los últimos 120 días desde dos fuentes:
   - **Factura**: el costo vigente contra el anterior de `state.productCosts`.
   - **Catálogo**: el precio del catálogo del proveedor (`state.supplierCatalogs`) contra el que
     tenía antes. Al guardar un catálogo, cada código guarda su precio anterior (`prev`) y la fecha
     del cambio (`since`); el panel del proveedor en Pedido sugerido avisa «Subieron N precios en el
     catálogo» y lleva directo a esta sección.
   El precio de antes es el promedio de los 45 días previos al alza; el de hoy, el de los últimos 7
   días (o desde el alza). El sugerido se redondea hacia arriba: múltiplos de $10 bajo $1.000 y
   terminado en 90 desde $1.000. «Ganas más» es lo que se deja de ganar en 30 días con lo que se
   vende. «Copiar precios nuevos para el POS» copia una línea por producto (`Nombre (CÓDIGO):
   $1.290`) y «Ya lo cambié» lo esconde hasta la próxima alza (`state.priceDone[productId]` guarda
   la fuente, el costo y la fecha del alza).

## Dónde se guarda

- **Costos**: `state.productCosts` = `{productId: "costo|fecha|anterior|fechaAnterior"}`, solo
  el administrador (no necesita migración; la tabla `inv_product_costs` se retiró en
  `20261020120000`). Se cargan a mano en la sección Costos o desde **Costo de facturas → «Guardar
  costos en Inventarios»**, que guarda el costo por unidad con ILA, sin IVA, con la fecha de la
  factura. Un costo con fecha más antigua que el vigente no lo reemplaza.
- **Enlaces de facturas**: `state.productCostLinks` = `{códigoProveedor: productId}`, para que la
  próxima factura del proveedor quede enlazada sola. Si el código coincide con el código o el
  código de barras del producto no se guarda enlace.
- **Conteo rápido**: tablas de Supabase (migración `20261231120000_conteo_rapido.sql`,
  **pendiente de aplicar**), porque las trabajadoras del portal no escriben `app_state`.
  - `inv_quick_count_config`: activo, productos fijos, inventarios que rotan y cuántos.
  - `inv_quick_counts`: cada conteo (turno `AAAA-MM-DD M|T|N` en hora de Chile, quién contó,
    líneas). Nadie lo cambia ni lo borra; se lee con RLS (administrador y jefa de tienda).
  - Funciones: `inv_quick_count_today`, `inv_quick_count_submit`, `inv_quick_count_config_save`
    (solo administrador), `worker_portal_quick_count` y `worker_portal_quick_count_submit`.
    Los envíos son idempotentes por `request_id`.
  - Reversión: `supabase/rollback/20261231120000_conteo_rapido.rollback.sql`.
  - Pruebas: `supabase/tests/conteo_rapido_local.sql`.

Sin la migración, la sección Conteo rápido muestra «Falta activarlo en Supabase», la tarjeta del
portal no aparece y el resto de la pestaña funciona igual.

## Portal

Tarjeta «Conteo rápido» en el inicio, solo para trabajadoras del área Tienda y si el conteo está
activo. Abre una hoja con botones − y + por producto y se envía una vez por turno (el navegador
recuerda el turno ya enviado en `localStorage`, clave `shiftcontrol.portal.qc`).

## Límites

- El margen y la plata parada solo valen para los productos con costo cargado.
- La venta perdida es un estimado.
- Una diferencia de 1 en el conteo rápido puede ser ruido; varias seguidas en el mismo turno, no.
