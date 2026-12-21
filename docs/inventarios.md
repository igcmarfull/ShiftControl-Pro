# Módulo Inventarios

Estado: las tres migraciones están **aplicadas en producción** (sin datos: los inventarios aún no se activaron). La interfaz llega con la publicación de esta rama. En cualquier entorno sin las migraciones, la sección muestra «Aún no está habilitado» y el resto de ShiftControl funciona igual.

## Qué hace

Tres inventarios independientes por empresa:

| Inventario | Unidad de control | Particularidad |
|---|---|---|
| Tienda | unidad | Categorías, ubicaciones y control opcional de lotes y vencimiento (FEFO). |
| Cigarrillos | cajetilla | Se recibe por cartón: `5 cartones × 10 = 50 cajetillas`. El factor es por producto. |
| Lubricantes | unidad | Cada presentación (1 L, 4 L…) es un producto distinto con su propio SKU y stock. |

Funciones: panel con alertas, ficha de producto, recepciones de mercadería (distintas de las facturas), saldo inicial, mermas, salidas justificadas, traslados entre ubicaciones, toma de inventario con diferencias y aprobación del administrador, correcciones compensatorias, historial de movimientos, auditoría, reportes de mermas, faltantes y vencimientos, exportación CSV.

Las fotos de producto son opcionales (ver «Fotos de productos»). No incluye integración automática con ventas (propuesto para el futuro).

## Reglas de negocio aplicadas por el servidor

- **El stock no se edita**: es la suma de movimientos inmutables. Un trigger mantiene la proyección `inv_stock` y una restricción impide stock negativo.
- **Correcciones**: un movimiento erróneo se corrige con otro de signo contrario (`inv_reverse_movement`); una recepción se anula con movimientos compensatorios (`inv_void_receipt`). Nada se borra ni se sobrescribe.
- **Idempotencia**: cada escritura lleva un `request_id`; un reintento (doble clic, red caída) no duplica el movimiento (`inv_requests`).
- **Recepciones**: una misma factura de un mismo proveedor no puede recibirse dos veces. Recibir no aprueba ni paga la factura del módulo de Facturas.
- **Conteos**: el conteo no muestra el stock del sistema hasta la revisión. Enviarlo crea ajustes pendientes con la diferencia y observación obligatoria; **no cambia el stock**. Al aprobarlo, el administrador aplica un movimiento trazable. Si dos personas cuentan el mismo producto, el servidor detecta el conflicto y no pisa el valor. Hay un solo conteo abierto por inventario.
- **Umbral de autoaprobación** (`auto_approve_max_abs`): por defecto 0, es decir, todo ajuste requiere aprobación.
- **Vencimientos**: consumo FEFO con bloqueo de filas; alerta configurable (`expiry_alert_days`, por defecto 7).
- **Auditoría**: `inv_audit` es inmutable y solo la lee el administrador.

## Permisos

- ADMIN: los tres inventarios, aprobaciones, saldo inicial, correcciones, configuración y auditoría.
- Jefa de Tienda (`CHIEF` área `TIENDA`): Tienda y Cigarrillos.
- Jefa de Isla (`CHIEF` área `ESTACION`): Lubricantes.

La distribución es configurable por inventario (`inv_update_inventory`, campo `area`: `TIENDA` o `ISLA`). **El valor inicial es el de la lista anterior; confirmar antes de activar en producción.**

Todo se valida en Supabase, no en la interfaz: las tablas tienen RLS con lectura mediante `inv_can_read(company_id, inventory_id)`; las escrituras son solo funciones `SECURITY DEFINER` con `search_path` vacío que comprueban empresa, rol y área. No se usa `app_state` ni `localStorage` para datos de inventario (solo un borrador local del conteo en curso, para no perderlo sin red).

## Archivos

Servidor (se aplican en este orden):

1. `supabase/migrations/20261015000100_inventory_core.sql`: 13 tablas `inv_*`, RLS, triggers de inmutabilidad y de stock.
2. `supabase/migrations/20261015000200_inventory_api.sql`: funciones de escritura.
3. `supabase/migrations/20261015000300_inventory_reads.sql`: funciones de lectura.

Interfaz (cargada desde `index.html` después de `src/app/areas.js`):

- `src/modules/inventory/inventory-api.js`: `window.InventoryApi`, envoltorio de las funciones; convierte errores `inv:<código>` en mensajes en español.
- `src/modules/inventory/inventory.js`: `window.InventoryUI`, se pinta dentro de `#inventoryRoot` al activarse la vista `inventory`.
- `src/modules/inventory/inventory.css`: estilos acotados a `.inv-root`.

Integración mínima con lo existente: botón de navegación «Inventarios» (grupo Tienda), `<section id="inventory">`, la vista `inventory` añadida a `CHIEF` y `CHIEF_TIENDA` en `src/app/permissions.js` y un acceso rápido en el Centro de acciones móvil (`src/v20-interface.js`). No se modificó ningún panel ni flujo existente.

## Diseño visual (estilo «Papel»)

Claro, limpio y aireado: superficies planas con línea fina, sombras suaves y color solo en íconos, estados y detalles. Sin imágenes de producto.

- **Tema:** usa las variables de la app, así que sigue el modo claro y el oscuro. En modo claro, los colores de estado usan tonos más profundos (`body.light`) para que se lean sobre blanco.
- **Íconos y gráficos:** SVG en línea (no hay archivos de imagen ni dependencias). Cada inventario tiene su ícono y su color: Tienda verde azulado, Cigarrillos violeta, Lubricantes azul.
- **Anillo de estado** por inventario (normales / bajo mínimo / agotados) y barra de stock con marca del mínimo por producto.
- **Avatares con iniciales** en vez de fotos. El color es estable por categoría, marca o presentación; así un aceite de 1 L y uno de 4 L se distinguen de un vistazo.
- **Franja de resumen** en el Panel: referencias activas, para reponer, por vencer y mermas del mes (suma de lo que ya muestra cada inventario).
- **Filas con franja de color** cuando el producto está bajo el mínimo (ámbar) o agotado (rojo).
- **Celular:** las tablas pasan a tarjetas, la barra del conteo se apoya sobre la barra inferior de ShiftControl y el formulario de recepción cabe sin desbordar.
- **Ajustes:** las medidas y los colores están como variables al inicio de `inventory.css` (radios `--r-*`, colores por inventario `--ac-*`, estados `--inv-*`, sombra `--sh`).

## Activación

1. Migraciones: aplicadas en producción (registradas como `20261015000100/200/300`).
2. Como administrador, abrir Inventarios y pulsar **Activar Inventarios** (ejecuta `inv_setup`; crea los tres inventarios con ubicaciones básicas).
3. Cargar productos y saldo inicial; ajustar el área y el umbral de autoaprobación si se desea.

## Reversión

`supabase/rollback/20261015000100_inventory.rollback.sql` elimina tablas y funciones del módulo en una transacción. **Borra los datos de inventarios**: respaldar antes. Probada localmente (aplicar → revertir → reaplicar).

## Verificación realizada (solo local, con datos ficticios)

No hay suite automatizada en el repositorio; estas pruebas se ejecutaron en un PostgreSQL 16 local con una capa de compatibilidad de Supabase y no forman parte del repositorio salvo los dos primeros archivos:

- `supabase/tests/inventario_local.sql`: 80 comprobaciones (stock, FEFO, idempotencia, permisos, RLS, inmutabilidad, conteos, ajustes, reversas).
- `supabase/tests/inventario_concurrencia.js`: 27 comprobaciones con transacciones simultáneas (sin sobreventa, sin duplicados por reintento, un conteo abierto).
- Navegador (Chromium) con tres perfiles contra esa base: activación, alta de productos, código duplicado, recepción 5 cartones → 50 cajetillas, factura duplicada, SKU 1 L y 4 L independientes, aislamiento Jefa de Isla / Jefa de Tienda, conteo con diferencia, aprobación solo del administrador, sincronización entre perfiles, merma mayor al stock, triple clic, caída de red con reintento sin duplicar, corrección compensatoria, conflicto de conteo, módulo sin migrar, carga sin errores de consola de las 24/16/15 vistas de cada rol, y ausencia de desbordamiento horizontal en 390 px y 820 px.

Después del rediseño visual se repitió la batería de navegador (31 comprobaciones, todas correctas) y se revisaron capturas de todas las vistas en modo claro, modo oscuro y celular.

No verificado: ejecución contra el Supabase de producción, lector de códigos de barras en un dispositivo real, impresión.

## Decisiones tomadas

- Áreas: Tienda y Cigarrillos → Jefa de Tienda; Lubricantes → Jefa de Isla.
- Conteo ciego en los tres inventarios.
- Umbral de autoaprobación 0: todo ajuste lo aprueba el administrador.
- Integración con ventas y fotos de producto: fuera de alcance.


## Fotos de productos

Estado: **la migración `20261015164843_inventory_product_photos.sql` está aplicada en producción** desde el 2026-10-15. Ningún producto tiene foto todavía: se muestra la inicial de color hasta que el administrador suba una.

- **Datos**: columna opcional `inv_products.image_path` (ruta en Storage, validada con una restricción para que pertenezca al propio producto).
- **Archivos**: bucket privado `shiftcontrol-product-photos`, límite 300 KB, solo `webp/jpeg/png`. Ruta `<empresa>/<inventario>/<producto>/<archivo>.webp`.
- **Permisos**: leen el administrador y la jefa del área dueña del inventario (`inv_can_read`). Suben, cambian o borran solo administradores (`can_manage_product_photo_path`). Guardar la ruta es la función `inv_set_product_image`, solo administrador, con control de versión y auditoría (`product.image`).
- **Interfaz**: en «Editar producto» (administrador) aparece «Subir foto / Cambiar foto / Quitar». La imagen se recorta al producto (márgenes casi blancos), se deja cuadrada de 480 px y se comprime a WebP en el navegador, y se sube al instante. Las fotos se muestran en las tarjetas del Panel (hasta 4), en «Requiere atención», en los últimos movimientos, en las listas y en la ficha. Se piden URLs firmadas por lote y se guardan en memoria.
- **Sin foto**: se muestra la inicial de color. En Cigarrillos, Kent, Lucky Strike y Pall Mall tienen color propio.
- **Pruebas**: `supabase/tests/inventario_fotos_local.sql` (base local desechable, 25 comprobaciones: permisos por rol, otra empresa, rutas inválidas, versión, auditoría y políticas de Storage).
- **Reversión**: `supabase/rollback/20261015164843_inventory_product_photos.rollback.sql` (borra las fotos y la columna; el resto del módulo no cambia).
- **Derechos de las imágenes**: el sistema no trae fotos. Cada foto la sube el administrador; las de internet o de terceros pueden tener derechos de autor y las cajetillas traen advertencias gráficas obligatorias.

## Importar ventas del POS (descuenta stock)

- **Código en el repositorio:** `src/modules/inventory/inventory-sales.js` y `.css`, botón «Importar ventas» en Tienda y Cigarrillos (no en Lubricantes), `InventoryApi.applySales`, tipo de movimiento «Venta» y filtro «Ventas» en Movimientos.
- **Migración `20261016120000_inventory_sales_import.sql`: aplicada en producción** (verificado: RLS activa con una política de lectura, sin escritura directa, función solo para `authenticated`, tabla y movimientos de venta vacíos). Agrega el tipo de movimiento `sale`, la tabla `inv_sales_lines` y la función `inv_apply_sales`. Si faltara, el botón abre la pantalla pero al confirmar el servidor responde que la función no existe. Reversión: `supabase/rollback/20261016120000_inventory_sales_import.rollback.sql` (se niega a correr si ya hay ventas registradas). Pruebas SQL locales: `supabase/tests/inventario_ventas_local.sql`.
- **Formato:** el «Informe de Ventas por Artículos» del POS en Excel (columnas Fecha contable, Código, Descripción y Cantidad). Se lee en el navegador con SheetJS (`xlsx@0.18.5`, cargado desde `cdn.jsdelivr.net` solo al usarlo). También se acepta el «Reporte de ventas por artículo» en CSV (separado por «;», fechas dd/mm/aaaa y cifras con punto de miles y coma decimal): ese se lee directo, sin SheetJS, porque el lector de Excel toma 01/12/2026 como 12 de enero y 1.290,00 como 1,29. Un archivo de varios días con más de 3.000 líneas se manda al servidor en tramos de hasta 2.500 líneas sin partir un día, cada uno con su propio n° de solicitud (reintentar no repite los tramos ya aplicados), y la vista previa lee lo ya cargado de a 1.000 filas. Un archivo con otro formato se rechaza.
- **Emparejamiento:** por el código del POS, que debe ser el código del producto en Inventarios. Las líneas sin producto se ignoran y se cuentan; no se crean productos.
- **Reglas del servidor:**
  - Una línea ya cargada (misma fecha y código) no se vuelve a descontar. Si el archivo trae otra cantidad para ese día, se informa y no se toca. Desde la migración `20261231140000` esto es **por período del controlador**: ver «Ventas por período» más abajo.
  - Si el stock no alcanza, se descuenta hasta cero y se informa la diferencia; nunca queda negativo.
  - Se ignoran las ventas hasta el día del saldo inicial de cada producto (ese conteo ya las incluye). Las del propio día del saldo inicial también se ignoran: puede subestimar lo vendido después del conteo hasta el siguiente inventario.
  - El saldo inicial acepta una **fecha del conteo** opcional (`inv_register_opening(..., p_opened_on)`, función nueva de 4 parámetros que convive con la de 3; de hoy a 31 días atrás; migración `20261018150000_opening_date.sql`). El movimiento queda a las 12:00 de ese día (hora de Santiago), así que la importación descuenta desde el día siguiente. Las ventas del propio día del conteo siguen ignorándose: si se contó a media jornada hay que restarlas del conteo antes de cargarlo.
  - El administrador aplica a cualquier inventario; una jefa solo al de su área. Cada aplicación queda en la auditoría de Inventarios.
  - Corregir un movimiento de venta devuelve el stock, pero la línea sigue registrada como cargada y no se vuelve a descontar.
- **Alcance real de la primera versión:** el servidor aplica cualquier producto que exista con ese código; el alcance «cigarros, Red Bull, Monster, café y hot dog» depende de cuáles productos estén creados en Inventarios. Requiere cargar antes el saldo inicial de esos productos.
- **Verificado:** Playwright con Supabase simulado y el informe real del POS (300 líneas), más 30 comprobaciones SQL en Postgres local. Sin probar con una importación real en producción ni con el rol de jefa en el navegador.
- **Trabajo futuro (no implementado):** insumos de café y hot dog (hoy se controlan los vasos y unidades vendidas), alertas de diferencia, marcar productos sensibles.

Los códigos del POS que pertenecen a una **máquina de café** no descuentan stock: la importación los registra aparte para cuadrar el numeral. Ver `docs/maquinas-cafe.md` (migración `20261016180000`, no aplicada al escribir esto).

La importación también guarda las unidades y el monto vendidos en `sales_history` para la pantalla «Ventas». Ver `docs/ventas.md`.

## Ventas por período (migración `20261231140000_ventas_por_periodo.sql`, pendiente de aplicar)

El POS saca el «Informe de Ventas por Artículos» por **período del controlador**: normalmente un corte al día cerca de las 23:00, a veces dos o tres. Cada venta trae su fecha contable, así que la última hora de un día queda en el archivo del período siguiente. Antes, ese segundo archivo chocaba con el primero: la línea del mismo día y código decía «otra cantidad, no se toca» y esas unidades no se descontaban.

- **Lectura:** `inventory-sales-calc.js` (`window.InventorySalesCalc`) toma de la cabecera del archivo «Periodo desde : 371 - 1(19/12/26 22:56 >> 20/12/26 17:04) Periodo hasta : …» y arma el período `2026-12-19T22:56/2026-12-20T17:04`. Si el archivo junta varios períodos, va desde el inicio del primero hasta el fin del último. La vista previa muestra el período y avisa si parece seguir abierto (termina hace menos de 45 minutos).
- **Guardado:** `inv_sales_lines`, `coffee_sales` y `sales_history` tienen la columna `period` (`''` en lo cargado antes). Hay una fila por empresa, fecha, código y período. Las pantallas ya sumaban las filas de cada día, así que no cambian.
- **Reglas para cada fecha y código** (iguales en el servidor y en la vista previa):
  - Si el período no se cruza con los ya cargados, se guarda aparte y se suma. Así, dos o tres períodos del mismo día no chocan.
  - Si es el mismo período, uno con el mismo inicio y un fin posterior (el período estaba abierto al sacar el informe, o el archivo sigue con el período siguiente), o una fila de antes del cambio: con más unidades se descuenta **solo la diferencia** y la fila pasa al período nuevo. Con las mismas, ya estaba. Con menos, se informa y no se toca. En café se reemplazan los vasos, y en Ventas la cantidad y el monto.
  - Si se cruza de otra forma (un archivo que junta períodos que ya se subieron por separado), no se aplica. Se informa en la vista previa y en el resultado (`overlap`), para no contar dos veces.
  - Un archivo sin período en la cabecera sigue la regla anterior.
- **Sin la migración:** la pantalla no encuentra la columna, importa como antes y lo avisa («se guarda sin período»).
- **Pruebas:** `supabase/tests/ventas_periodo_local.sql` (25 comprobaciones, incluidos tres períodos en un día, el período abierto y el archivo que junta períodos), `src/modules/inventory/inventory-sales-calc.test.js` y la suite de navegador `ventas`. Reversión: `supabase/rollback/20261231140000_ventas_por_periodo.rollback.sql`, que se niega a correr si ya hay ventas guardadas por período.

## Crear desde el informe los productos que faltan (solo administrador)

En la vista previa de «Importar ventas», si el informe trae códigos que no existen en Inventarios, el administrador ve **«Crear productos»**. Ese botón abre la lista de esos códigos, con el nombre del POS y las unidades vendidas.

- Cada código propone un inventario y una categoría según su nombre (`InventorySalesCalc.guess`):
  - Marcas de cigarrillos van a **Cigarrillos**.
  - Aceites, lubricantes y viscosidades como «20W-50» van a **Lubricantes**.
  - Los Vuse, IQOS y vapes también van a **Cigarrillos**.
  - El resto va a **Tienda**, con la primera categoría que calce con su nombre, en este orden: Hot dog, Energéticas, Helados, Hielo, Bakery (muffins, brownies, medialunas, sándwiches…), Snacks para galletas, Dulces (chocolates, caramelos, chicles…), Snacks (papas, maní, barras), Bebidas (gaseosas, aguas, jugos, isotónicas o cualquier «PET», «LATA» o «ml») y Accesorios (encendedores, preservativos, pañuelos…). Si no calza ninguna, queda sin categoría.
  - Si la categoría ya existe en el catálogo con otra forma de escribirla (por ejemplo «bakery»), se usa tal como está.
  - Los vasos de café («9OZ», «14OZ»…) aparecen **desmarcados**, con el aviso de asociarlos a su máquina en Máquinas de café, porque no son productos con stock.
  - Probado con los 160 nombres de un informe real: todos quedaron con inventario y categoría, salvo los 5 vasos de café.
  - Todo se puede cambiar antes de crear, y cada código se puede desmarcar (por ejemplo, un café que falta asociar a una máquina).
- Se crean con `inv_save_product`, de a 4 a la vez, con el código y el nombre del POS y mínimo 0. No hay migración nueva. Si uno falla (por ejemplo, ya existe inactivo con ese código), se informa y se crean los demás.
- Después vuelve a la vista previa con los productos recargados: sus ventas ya cuentan en esa importación y quedan en Ventas.
- Los recién creados no tienen saldo inicial. La vista previa los muestra como «recién creado · sin saldo inicial» y no como falta de stock. El botón cuenta solo las unidades que de verdad bajan del stock. El stock se empieza a descontar cuando se les carga el saldo inicial con el conteo; conviene usar la fecha del día del conteo.
- La jefa no ve el botón: crear productos es solo del administrador en el servidor.
- Pruebas: `inventory-sales-calc.test.js` y la suite de navegador `ventas` (creación, desmarcar, cambiar categoría, error de uno, jefa sin botón).
