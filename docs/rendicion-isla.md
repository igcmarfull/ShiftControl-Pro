# Rendición de isla

La atendedora de isla rinde su turno desde el portal, sin papel extra. La administración ve en **Dinero y reportes › Rendiciones de isla** lo que rindió cada una, quién falta y las novedades del turno.

## En el portal (solo atendedoras de isla)

En Inicio aparece la tarjeta **Rendición de isla** con el turno que se está rindiendo: el que está en curso o el último que terminó (hasta 12 horas atrás), según su planificación.

Arriba de la hoja va siempre el turno que se rinde («Turno B · hoy»), con **Cambiar** para elegir otro turno (A, B o C) y la fecha (ayer, hoy o mañana). Sirve para un turno extra o para un turno distinto al planificado. Si el turno elegido no está en su planificación de ese día, dice «turno extra · no está en tu planificación»; si el turno que propone la app no está planificado, el selector parte abierto para que lo confirme. Un turno doble se rinde con dos envíos, uno por turno.

La hoja tiene tres pasos:

1. **Rendir**
   - **Rendible**: el efectivo que dice su papel, con foto del papel.
   - **Depósitos Brinks**: uno por comprobante, con número, monto, hora y foto.
   - **Efectivo en sobre**: número del sobre y cantidad de cada billete y moneda ($20.000 a $10). La app lo suma.
   - Abajo dice cuánto rindió y si cuadra, falta o sobra (Brinks + sobre − rendible).
2. **Novedades**: *Se fue sin pagar* (patente, monto, surtidor y foto), *Surtidor con problema* (surtidor, qué le pasa y foto) u *Otra novedad*, más un recado para la que entra.
3. **Enviar**: resumen, aviso si falta alguna foto y la confirmación «Confirmo que deposité y entregué el sobre con lo que anoté». Una vez enviada no se puede cambiar.

El borrador queda guardado en el teléfono hasta que se envía (si se cierra la hoja o se recarga la página, sigue donde estaba). Las fotos se achican a 1600 px y se suben al momento de sacarlas.

Las atendedoras de tienda no ven la tarjeta: ellas llenan la planilla de tienda (`docs/planilla-tienda.md`).

## En la administración

Vista `rendicionesIsla` (solo administrador, `src/modules/island-cash/`), un día a la vez:

- **Indicadores**:
  - rendiciones del día contra los turnos de isla que ya terminaron (los turnos que siguen en curso salen como «más tarde»);
  - diferencia del día;
  - depositado en Brinks y número de comprobantes;
  - fugas sin pagar del mes.
- **Tabla por turno**: la etiqueta *turno extra* junto al nombre cuando ese turno no estaba en su planificación del día (también en el detalle); rendible (con ícono si trae foto), Brinks, sobre, diferencia y estado (*cuadra*, *sobra*, *diferencia chica* hasta $5.000, *revisar*, *revisada*). Quien no ha rendido aparece como *pendiente*.
- **Novedades del día**: avisa cuando dos turnos reportan el mismo surtidor. También muestra los recados para el turno siguiente.
- **Faltantes de isla del mes** por atendedora.
- **Detalle** (tocar una fila): fotos del papel, de los comprobantes y de las novedades; billetes del sobre; nota de la revisión. Desde ahí:
  - **Pasar a faltantes**: crea el faltante en Faltantes de caja (`state.cashShortages`, `source: 'island-cash'`, `sourceKey: 'isla:<id>'`). No se duplica.
  - **Crear incidencia**: crea, a partir de un surtidor con problema, una incidencia tipo *Equipo* en Incidencias (`state.incidents`, `sourceKey: 'isla:<id>:<n° de novedad>'`).
  - **Marcar revisada** o **Volver a pendiente**.
- **Bandeja ADMIN**: muestra rendiciones de los últimos 7 días con faltante de más de $5.000 sin revisar, y atendedoras de isla que no rindieron ayer.

## Base de datos

Migración `supabase/migrations/20270127120000_rendicion_isla.sql` (reversión en `supabase/rollback/`, prueba en `supabase/tests/rendicion_isla_local.sql`):

- **Bucket `island-cash`**: privado, fotos de hasta 5 MB. Ruta `<empresa>/<usuario>/<fecha>/<archivo>.jpg`. La trabajadora sube y ve solo su carpeta; la administración de la empresa ve todo.
- **`public.island_rendiciones`**: una fila por atendedora, fecha y turno. La lee solo la administración.
- **`worker_island_info()`**: área de la persona, carpeta de fotos y sus últimas 8 rendiciones.
- **`worker_island_submit(p_request_id, p_data)`**:
  - valida fecha (hasta 3 días atrás), montos, billetes permitidos, tipos de novedad y que las fotos sean de su carpeta;
  - recalcula en el servidor los totales y la diferencia;
  - no deja enviar dos veces el mismo turno, y un reintento con el mismo `p_request_id` no duplica.
- **`island_rendicion_review(p_company_id, p_id, p_patch, p_by)`**: revisada o pendiente, nota, y enlaces al faltante y a las incidencias creadas.

Sin la migración, el portal no muestra la tarjeta y la vista avisa que falta. El resto de la app funciona igual.

## Cálculos

`src/modules/island-cash/island-cash-calc.js` (pruebas: `island-cash-calc.test.js`):

- `envelopeTotal`, `totals`, `diffText`, `tone`;
- `pickShift`, el turno que se rinde;
- `day`: rendiciones del día, quién falta y surtidor repetido;
- `fugas` y `byPerson`, del mes.

Pruebas en navegador: `herramientas/pruebas-navegador/isla.prueba.js`.
