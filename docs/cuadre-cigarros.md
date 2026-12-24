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

## Datos

No hay migración nueva.

- `state.cigCounts`: `{id, date, time, moment:'close'|'open', counts:{código:cajetillas}, by, createdAt}`
- `state.cigDeliveries`: `{id, date, time, employeeId, items:[{code, cartons, packs, factor, qty}], by, createdAt, signedAt, signedVia:'portal'|'papel'}`
- Las ventas se leen de `sales_history` del inventario cuyo código o nombre contiene «cigarr».
- La firma del portal reutiliza `portal_items` de tipo `uniform` con `data.type = 'cigarros'`, porque la base limita los tipos. `worker-portal-ops.js` cambia el ícono y el botón a «Recibí conforme» para ese caso.

Ventana de un cuadre: entregas con fecha y hora después del conteo inicial y hasta el final (inclusive); ventas con `sold_on` después del día de ventas del conteo inicial y hasta el del final. El día de ventas de un conteo es su fecha si fue al cierre, o el día anterior si fue antes de abrir.

## Pruebas

- `src/modules/cigarettes/cigarettes-calc.test.js`: fórmula y plata, conteo antes de abrir, sin conteos, sueltas y factor.
- `herramientas/pruebas-navegador/cigarros.prueba.js`: entrega, firma del portal, conteo que cierra el cuadre, borrar entrega, sin portal (papel), celular sin desbordar y la tarjeta del portal.
