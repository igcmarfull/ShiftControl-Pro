# Planilla de tienda

La cajera de tienda llena su planilla de turno desde el portal: el saldo de la vitrina de cigarros y vapers, el consumo interno de cada trabajadora, las compras pagadas a proveedores con plata de la caja y la caja (como en isla). La administración la revisa en **Dinero y reportes › Planillas de tienda**.

## En el portal (solo cajeras de tienda)

En Inicio aparece la tarjeta **Planilla de tienda** con el turno que corresponde según su planificación. Arriba de la hoja va el turno («Turno B · hoy»), con **Cambiar** para elegir otro turno o fecha, igual que en la rendición de isla. Si el turno no está en su planificación, dice «turno extra».

La hoja tiene cuatro pasos:

1. **Cigarros**: una fila por cajetilla, en el orden de la planilla del Cuadre de cigarros. Cada fila muestra lo que **había** y lo que le **repusieron** en el turno. La cajera anota solo el **saldo**, y la app calcula la venta. Arriba sale cuántos lleva anotados («3 de 3»).
   - *Había* es el saldo de la última planilla de tienda. Si todavía no hay una, es el último conteo de la vitrina del Cuadre de cigarros.
   - *Repuso* son las entregas a la vitrina (`state.cigDeliveries`) posteriores a ese saldo.
2. **Vapers y más**
   - **Vapers**: lo mismo que los cigarros. La app reconoce como vaper el producto cuyo nombre, categoría o marca dice *vape*, *vaper* o *puff*.
   - **Consumo interno**: qué trabajadora sacó algo, el monto y el detalle. Solo se anota: no cambia la caja.
   - **Compra a proveedor**: proveedor, número de factura, monto y foto. Cuenta como rendido.
3. **Caja**: el rendible de su papel con foto, los depósitos Brinks y el sobre (billetes y monedas). La diferencia es Brinks + sobre + compras − rendible.
4. **Enviar**: resumen (cigarros vendidos, repuestos, vapers, consumo y caja) con avisos si falta un saldo, si se anotó más de lo que había o si falta una foto. Se envía con la confirmación. No deja enviar mientras falte un saldo (si no queda, se anota 0).

El borrador queda en el teléfono hasta que se envía. Las cajeras de isla no ven la tarjeta.

## En la administración

Vista `planillasTienda` (solo administrador, `src/modules/store-sheet/`), un día a la vez:

- **Indicadores**:
  - planillas del día contra los turnos de tienda que ya terminaron;
  - diferencia del día;
  - cigarros vendidos según las planillas;
  - consumo interno del mes.
- **Tabla por turno**: cajera (con *turno extra* si corresponde), cigarros vendidos, rendible, lo que rindió, diferencia y estado. Quien no envió aparece como *pendiente*, y los turnos en curso como *más tarde*.
- **Compras a proveedor del día**, **recados** y **consumo interno del mes por trabajadora**, para descontarlo en la liquidación.
- **Detalle** (tocar una fila): fotos, una tabla de cigarros y vapers (había, repuso, saldo, vendió), compras, consumos y nota de la revisión. Desde ahí:
  - **Pasar al cuadre de cigarros**: guarda el saldo como conteo de la vitrina (`state.cigCounts`, momento *cierre*, `sourceKey: 'tienda:<id>'`; los saldos en 0 no se guardan porque el cuadre los toma como 0). No se duplica.
  - **Pasar a faltantes**: crea el faltante en Faltantes de caja (`source: 'store-sheet'`, `sourceKey: 'tienda:<id>'`).
  - **Marcar revisada** o **Volver a pendiente**.
- **Bandeja ADMIN**: muestra planillas con faltante de más de $5.000 sin revisar (últimos 7 días) y cajeras sin planilla ayer.

## Base de datos

Migración `supabase/migrations/20270128120000_planilla_tienda.sql`. Va después de la rendición de isla, porque usa su bucket `island-cash` para las fotos. La reversión está en `supabase/rollback/` y la prueba en `supabase/tests/planilla_tienda_local.sql`.

- **`public.tienda_planillas`**: una fila por cajera, fecha y turno. Guarda los saldos (`counts`) y los totales. La lee solo la administración.
- **`worker_tienda_info()`**:
  - área de la persona y carpeta de fotos;
  - productos activos del inventario Cigarrillos (con orden y si es vaper);
  - saldo anterior y entregas posteriores;
  - trabajadoras activas, para el consumo interno;
  - sus últimas 8 planillas.
- **`worker_tienda_submit(p_request_id, p_data)`**:
  - valida fecha, saldos, montos, billetes, que las fotos sean de su carpeta y que la trabajadora de cada consumo exista;
  - recalcula los totales y la diferencia en el servidor;
  - no deja enviar dos veces el mismo turno, y un reintento con el mismo `p_request_id` no duplica.
- **`tienda_planilla_review(p_company_id, p_id, p_patch, p_by)`**: revisada o pendiente, nota, y enlaces al faltante y al conteo.

Sin la migración, el portal no muestra la tarjeta y la vista avisa que falta. El resto de la app funciona igual.

## Cálculos

`src/modules/store-sheet/store-sheet-calc.js` (pruebas en `store-sheet-calc.test.js`; usa `island-cash-calc.js`):

- `lines` y `shelf`: saldo y venta por producto en el portal;
- `totals`: caja;
- `withSales`: venta entre planillas consecutivas;
- `day`: planillas del día y quién falta;
- `consumption`: consumo interno del mes por persona;
- `toCount`: conteo para el Cuadre de cigarros.

Pruebas en navegador: `herramientas/pruebas-navegador/planilla.prueba.js`.
