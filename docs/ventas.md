# Ventas

Módulo `src/modules/sales/` (vista `sales`, menú Dinero y reportes → Ventas, solo administrador). Muestra cuánto se vende por producto, a partir del informe del POS, en pestañas: **Lubricantes**, **Cigarros**, **Tienda** (con sub-pestañas por categoría y el total) y **Café**. Es independiente del stock: no descuenta ni modifica inventario. El café no entra aquí: se cuadra en «Máquinas de café» (`docs/maquinas-cafe.md`).

## Estado

- **Código en el repositorio:** pantalla con pestañas, selector de período (últimos 7 días, últimos 30 días, cada mes con datos, todo el período), comparación con el período anterior de igual largo, evolución por mes, importación que guarda el historial, migraciones y pruebas.
- **Migración `20261017120000_sales_history.sql`: aplicada en producción (16-10-2026)**, en dos partes (`sales_history_table` y `sales_history_save_fn`). Verificado: tabla con RLS y una política de lectura, función sin acceso para `anon`.
- **Migración `20261017180000_sales_history_skip_coffee.sql`: aplicada en producción (16-10-2026)** como `sales_history_skip_coffee`. Hace que `sales_history_save` omita los códigos de máquinas de café. Verificado: la función sigue sin acceso para `anon` y contiene la omisión. La pantalla además oculta los productos de café de la pestaña Tienda.
- **No integrado (trabajo futuro):** entrada única «Importar ventas del POS» en el menú, exportación, pestañas para otros inventarios.
- La pantalla antes se llamaba «Ventas de lubricantes» (PR anterior); ahora es general y reemplaza a esa vista.

## Cómo llegan los datos

«Importar ventas» (Inventarios, Máquinas de café o esta pantalla) lee el «Informe de Ventas por Artículos». Además de descontar stock como hasta ahora, envía todas las líneas con unidades y `$ Venta Total Neta` a `sales_history_save`, que guarda las de productos activos de inventarios a los que el usuario tiene acceso. Una fila por empresa, fecha y código del POS; repetir el archivo actualiza la misma fila. Con la migración `20261231140000` es una fila por empresa, fecha, código y **período del controlador**: dos períodos del mismo día se suman, y un informe con menos unidades del mismo período no pisa lo guardado (ver «Ventas por período» en `docs/inventarios.md`). El historial se guarda aunque el producto no tenga saldo inicial. El archivo no se almacena: solo se guardan esas filas.

El historial parte desde la primera vez que se sube cada informe con esta versión: las ventas importadas antes no tienen monto guardado y se completan volviendo a subir el archivo.

## Qué muestra

Pestañas y filtros (período y categoría o marca) en la misma fila; tarjeta principal «Vendido» con variación contra el período anterior y mini tendencia, más unidades, producto que más vende y productos con ventas; gráfico de venta por día (barras suaves, mejor día destacado; por semana si el período pasa de 62 días); venta por mes (hasta 6 meses, el mes en curso marcado como parcial); y una tabla por producto con iniciales y color por categoría, unidades, $, variación, mini tendencia y participación. Los productos sin ventas quedan plegados al final. Un mes en curso se compara con los mismos días del mes anterior. Se carga por pestaña, con los últimos 400 días. En celular las tarjetas y la tabla se compactan.

## Pruebas

`supabase/tests/ventas_historial_local.sql` (base local desechable) y reversiones en `supabase/rollback/`.

## Pestaña «Café» (migración 20261018120000, pendiente de aplicar en producción)

- Quinta pestaña, con el mismo diseño que Cigarros: total en pesos, unidades (vasos), producto más vendido, gráfico por día y por mes, y tabla por producto con tendencia. El filtro de categoría pasa a ser por **máquina** (aparece si hay más de una).
- Los datos salen de `coffee_sales` (no de `sales_history`): la migración le agrega `amount` (venta neta en pesos) y `description` (nombre del producto en el POS), ambos opcionales. La importación del POS los guarda junto con los vasos.
- Los días importados antes de la migración quedan sin monto ni nombre (se ven como «Código 219113» y $0). Basta **volver a subir el mismo informe**: con la misma cantidad, la importación completa el monto y el nombre sin tocar lo demás (`machine_filled`). La pantalla avisa cuántas ventas de café aún no los tienen.
- Reglas de la importación de café: más vasos que lo guardado actualiza cantidad, monto y nombre; menos vasos no pisa nada; un monto o nombre ya guardado no se reemplaza con la misma cantidad.
- La pestaña aparece solo si hay al menos una máquina activa. No hay historial anterior a lo que se haya importado.
- Reversión: `supabase/rollback/20261018120000_coffee_sales_amount.rollback.sql` (vuelve a la función anterior y deja las columnas). Pruebas: `supabase/tests/maquinas_cafe_local.sql` (46 comprobaciones).
- **Orden de despliegue:** aplicar la migración primero (es aditiva y compatible con la pantalla actual) y después fusionar el código; si la pantalla nueva llega antes, la consulta de `amount` falla.

## Cuánto se vendió de cada producto por día (25-01-2027)

- **Tocar un día filtra la lista.** Al tocar una barra de «Venta por día», la tabla muestra solo lo vendido ese día: unidades, monto, la diferencia en unidades contra el mismo día de la semana anterior (si hay ventas guardadas ese día), el promedio diario del período y la parte del día. Arriba de la tabla van el total del día, su diferencia en pesos contra el mismo día de la semana anterior y los botones «Día anterior», «Día siguiente» y «Ver todo el mes» (o «Ver todo el período»), que vuelve a la lista de siempre. Tocar la misma barra otra vez también vuelve. Con un período de más de 62 días las barras son semanas y la lista muestra la semana, comparada con la anterior.
- Los productos que se venden en el período y no se vendieron ese día quedan plegados al final. Si ese día no tiene ventas guardadas, se avisa que puede faltar subir el informe del POS.
- **Cada producto se abre con su venta día por día.** Al tocar un producto (o con Enter), se abre bajo su fila el período en barras con las unidades de cada día, el día tocado marcado, el total, el día que más vendió, el promedio y los días sin venta. Si el período tiene una semana o más, también muestra el promedio por día de la semana, con el más alto destacado. Tocar una barra del producto cambia el día de toda la lista.
- Sin migración: usa las mismas filas de `sales_history` (y `coffee_sales` en Café) que ya carga la pantalla. Las tarjetas de arriba y las sub-pestañas siguen mostrando el período completo.
- En celular, los botones quedan en una fila propia, las barras del producto ocultan sus números (se tocan para ver el día en la lista) y las fechas se muestran salteadas.
- Pruebas en navegador: `herramientas/pruebas-navegador/ventas.prueba.js` («tocar un día muestra lo vendido ese día…» y la del celular).

## Sub-pestañas por categoría (21-12-2026)

- Bajo las pestañas hay una segunda fila de sub-pestañas en vez del selector de categoría. La primera es el total («Toda la tienda» en Tienda, «Todo» en Lubricantes y Cigarros, «Todas las máquinas» en Café); después viene cada categoría en orden alfabético, con «Sin categoría» al final. Si la pestaña tiene una sola categoría y varias marcas, las sub-pestañas son las marcas (como antes el selector).
- Cada sub-pestaña muestra lo vendido en el período elegido; «—» si no vendió nada.
- **Tienda** muestra el inventario completo sin café: energéticas, hot dogs, bebidas, dulces, etc. suman en «Toda la tienda». Un producto con «hot dog» en el nombre y otra categoría (por ejemplo una promo) se cuenta en la sub-pestaña Hot dog.
- En celular la fila se desliza de lado y deja a la vista la sub-pestaña elegida.

## Pestañas y gráficos (17-10-2026)

- Pestañas: Lubricantes · Cigarros · **Tienda** · Café. Desde el 21-12-2026 Energéticas y Hot dogs ya no son pestañas aparte: son sub-pestañas de Tienda (ver «Sub-pestañas por categoría»).
- Solo aparecen en Ventas los productos que están en el catálogo del inventario: una venta de un código que no existe en Inventarios se ignora al importar. Para ver más productos de la tienda hay que crearlos primero en Inventarios (o ampliar la importación a productos fuera del catálogo; no hecho).
- «Venta por día»: tocar o pasar el mouse por una barra muestra su día, el monto y las unidades en una línea bajo el gráfico (por defecto, el día de más ventas). Desde el 25-01-2027, tocarla además filtra la lista de productos a ese día (ver arriba). En pantallas anchas con hasta 20 barras, todas llevan su valor; en celular solo la más alta y el resto por toque.
- «Por mes»: cada mes se puede tocar para abrir su propio gráfico por día. Un mes con unidades pero sin monto (ventas de café anteriores a la migración de montos) dice «sin monto» y muestra las unidades.
