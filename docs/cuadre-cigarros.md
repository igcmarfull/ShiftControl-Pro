# Cuadre de cigarros (25-01-2027)

Vista `cigarros` (menú **Dinero y reportes › Cuadre de cigarros**, solo administrador). Archivos en `src/modules/cigarettes/`.

## Para qué

Los cartones se sacan de bodega y se entregan a la vitrina de caja. Las ventas del POS descuentan stock sin decir de qué ubicación, así que Inventarios no puede separar vitrina de bodega. Esta pantalla cuadra solo la vitrina:

> había (último conteo) + entregado (cartones anotados) − vendido por el POS = debería haber → se compara con lo contado.

El resultado sale por producto, en cajetillas y en plata. El precio es el promedio `amount / qty` de las ventas del POS.

## Cómo se usa

1. **Contar vitrina**: es un conteo ciego (no muestra lo esperado). Se elige si se contó al cierre (las ventas del POS de ese día ya salieron) o antes de abrir. El primer conteo es el punto de partida y cada conteo siguiente cierra un cuadre y abre otro.
2. **Entregar cartones**: se elige quién recibe (o nadie, «a la vitrina»), la fecha y la hora, y por producto los cartones (con − y +) y las cajetillas sueltas. Un cartón vale el `receive_factor` del producto, o 10 si no tiene.
3. Con la migración `20270102120000` aplicada, a quien recibe le llega al portal la tarjeta «Te entregaron cigarros · **Recibí conforme**». Sin la migración, la firma se marca a mano con «Firmó en papel».

Las pestañas de arriba muestran el cuadre **En curso** («debería haber ahora») y los cuadres cerrados. Si faltan días de ventas del POS entre dos conteos, aparece un aviso para subir el informe con «Importar ventas»; el cuadre se recalcula solo.

## Entrega rápida, orden de la planilla y aviso de quiebre (26-01-2027)

- **Entrega con ticket**: cada producto tiene un ticket; marcarlo es 1 cartón (con − y + se cambia la cantidad). Hay botones para marcar los que están en 0, los que se acaban, todos o ninguno. Al abrir la entrega, los productos en 0 según el cuadre parten marcados. El total dice cuántos van marcados, cartones y cajetillas.
- **Orden de la planilla**: en «Contar vitrina», «Ordenar como mi planilla» abre una lista donde se tocan los productos en el orden del papel (se pueden subir, bajar o sacar). Se guarda en `state.cigOrder` y se usa al contar y al entregar. Al contar, Enter pasa al siguiente producto y abajo se suma lo contado.
- **Aviso de quiebre**: tarjeta «Se están quedando sin stock» arriba del cuadre en curso. Para cada producto toma lo que debería haber ahora y lo divide por lo que vende al día (promedio de los últimos 14 días con ventas guardadas). Muestra los que están en 0 y los que se acaban en 3 días o menos, y cuánto se deja de vender por día si llegan a 0. Si faltan días de ventas del POS hasta ayer, descuenta lo que se habría vendido esos días. Un producto que se vende pero se contó en 0 también sale en 0. «Entregar estos N» abre la entrega con ellos marcados.
- **Bandeja ADMIN**: si hay marcas en 0 o que se acaban hoy o mañana, aparece la tarjeta «Cigarros: …» con el botón «Ver y reponer» (`#cigInboxCard`). Las ventas se cargan al abrir la Bandeja y se guardan 10 minutos.

## Datos

No hay migración nueva.

- `state.cigCounts`: `{id, date, time, moment:'close'|'open', counts:{código:cajetillas}, by, createdAt}`
- `state.cigOrder`: códigos en el orden de la planilla de papel.
- `state.cigDeliveries`: `{id, date, time, employeeId, items:[{code, cartons, packs, factor, qty}], by, createdAt, signedAt, signedVia:'portal'|'papel'}`
- Las ventas se leen de `sales_history` del inventario cuyo código o nombre contiene «cigarr».
- La firma del portal reutiliza `portal_items` de tipo `uniform` con `data.type = 'cigarros'`, porque la base limita los tipos. `worker-portal-ops.js` cambia el ícono y el botón a «Recibí conforme» para ese caso.

Ventana de un cuadre: entregas con fecha y hora después del conteo inicial y hasta el final (inclusive); ventas con `sold_on` después del día de ventas del conteo inicial y hasta el del final. El día de ventas de un conteo es su fecha si fue al cierre, o el día anterior si fue antes de abrir.

## Pruebas

- `src/modules/cigarettes/cigarettes-calc.test.js`: fórmula y plata, conteo antes de abrir, sin conteos, sueltas y factor, aviso de quiebre y orden de la planilla.
- `herramientas/pruebas-navegador/cigarros.prueba.js`: entrega, firma del portal, conteo que cierra el cuadre, borrar entrega, sin portal (papel), celular sin desbordar, aviso de quiebre, entrega con ticket, orden de la planilla con Enter, aviso en la Bandeja y la tarjeta del portal.
