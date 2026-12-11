# Centro de Control de Efectivo (Finanzas → «Control de efectivo», solo administrador)

Módulo `src/modules/cash-control/`. Reemplaza la pestaña «Depósitos y arqueo» de Finanzas. Los registros antiguos de esa pestaña (`state.deposits` en `app_state`) no se migran ni se borran: quedan abajo, en «Registros anteriores», solo lectura.

| Archivo | Qué hace |
| --- | --- |
| `cash-import.js` | Lee el reporte de conciliaciones de iTam (.xls, con SheetJS) y el historial de depósitos de Brink's (.xlsx, con un lector propio porque SheetJS 0.18.5 no abre ese archivo: usa descriptores de datos en el ZIP). Identifica personas. |
| `cash-calc.js` | Cálculo puro: turnos y jornada operativa, conciliación individual, custodia y estado de las jornadas. |
| `cash-charts.js` | Gráficos SVG dibujados desde los datos. |
| `cash-control.js` / `.css` | Pantalla, importación con vista previa, formularios y llamadas al servidor. |
| `cash-fixtures.js` | Datos ficticios para las pruebas (no se carga en la aplicación). |

## Fuentes
- **iTam** (reporte de conciliaciones de un cierre): ventas por trabajadora y medio de pago. El efectivo esperado es la columna de efectivo de la línea «Efectivo». Los demás medios se guardan para el gráfico de medios de pago. El archivo no trae fecha: al importar se confirma la jornada operativa; se propone el día siguiente al último reporte importado (útil al subir el lunes los del fin de semana) y se avisa si la jornada elegida ya tiene un reporte. Un cierre (p. ej. `359-1`) se importa una sola vez.
- **Brink's** (historial de depósitos): una fila por transacción. Se guarda la hora del depósito (inicio), la fecha de abono que informa Brink's («Fecha Depósito»: los depósitos de la tarde se abonan al día siguiente), la hora Brink's, la jornada operativa y el turno asignados. No se guardan banco ni cuenta.
- **Buzón metálico**: cada sobre con folio interno único (la app propone `AAMMDD-turno-iniciales`, p. ej. `261206-C-MPC`, y agrega `-2`, `-3`… si se repite; se puede cambiar a mano), trabajadora, jornada, turno, monto declarado y contado, observaciones y quién lo verificó. La foto queda para una próxima etapa.

## Turnos y jornada operativa
B 07:00–15:00, C 15:00–23:00, A 23:00–07:00. **El turno A se registra en la fecha en que termina**: la jornada operativa D va de las 23:00 del día anterior a las 23:00 de D. Un depósito se asigna al turno planificado de la persona (Planificación) si su hora cae dentro de ese turno o hasta 2 horas después; el C solo hasta las 00:00, porque a medianoche ya se fue (nunca a un turno que todavía no empezaba: lo depositado antes del inicio es de un turno anterior). Si deposita dentro de ese margen después del fin de un turno en el que ya había depositado (p. ej. el C que deposita entre las 23:00 y las 00:00), queda en ese turno aunque su rol diga el siguiente; si no hay planificación, al turno que terminó dentro de su margen o al turno en curso. Si no coincide con lo planificado aparece un aviso para revisar, **nunca una falta laboral**. Si un depósito ya guardado quedó en un turno que empieza después de su hora, un aviso ofrece «Corregir», que abre la atribución con la jornada y el turno propuestos; el cambio queda auditado.

## Identificación de personas
En orden: equivalencia confirmada a mano, RUT (el «ID Usuario» de Brink's es el RUT sin puntos ni guion), nombre exacto (sin importar tildes ni mayúsculas). Un nombre parecido solo se **sugiere** (todas las palabras del nombre más corto, al menos 3, dentro del más largo y con el mismo nombre de pila); nunca se une solo. Al elegir a la persona en la vista previa se puede «recordar» la equivalencia. Un usuario de Brink's también puede quedar recordado como «Administración: transferencia de custodia» o «No es venta de isla».

## Conciliación individual
`esperado iTam − depósitos Brink's atribuidos − sobres verificados (u observados, por lo contado) ± ajustes aprobados = diferencia`.
Nadie queda como faltante mientras haya algo pendiente: período sin terminar, jornadas sin reporte iTam, depósitos sin atribuir, trabajadoras de iTam sin identificar, sobres sin contar o ajustes sin aprobar. En ese caso la diferencia es «preliminar» y el estado «Pendiente». Solo con todo resuelto: cuadrada, faltante o sobrante. «% conciliado» es la parte del efectivo esperado de personas con su cuenta cuadrada.

## Custodia de administración
`saldo inicial + sobres recibidos − transferencias a Brink's − otras salidas autorizadas = saldo esperado`. Cuando administración deposita en Brink's dinero de los sobres, ese depósito se marca como **transferencia de custodia**: rebaja la custodia y **no** cuenta como rendición de nadie (el sobre ya rindió por la trabajadora). Una transferencia puede llevar varios sobres y un sobre puede ir en partes; cada parte queda enlazada. No se puede enlazar más que el monto de la transferencia ni más de lo que tiene el sobre.

**Forma recomendada de depositar:** administración deposita con su propio usuario de Brink's (recordado una vez como «Administración: transferencia de custodia») y, si se puede, **un depósito por sobre**. Al importar Brink's se abre «Enlazar depósitos de custodia con sobres», que sugiere para cada depósito el sobre en custodia con **el mismo monto** recibido a más tardar ese día (si hay varios iguales, el más antiguo, y avisa). Se confirma revisando el folio. Si el sobre de un depósito ya hecho nunca se registró, «Registrar el sobre de este depósito» (en el depósito y en la ventana de enlaces) abre el sobre con el monto del depósito y lo deja enlazado al guardar; se le pone la jornada en que se vendió esa plata. Los depósitos que no calzan quedan en una alerta con el botón «Enlazar sobres» hasta resolverlos. Depositar al día siguiente, o el lunes lo del fin de semana, no cambia la conciliación: el sobre cuenta en la jornada de la venta y el depósito es una transferencia con la fecha en que se hace. Un sobre que lleva más de 3 días desde su jornada sin ir a Brink's aparece en las alertas. No se recomienda depositar con el RUT de cada trabajadora: el depósito se leería como una rendición nueva (doble conteo) y caería en la jornada del depósito, no en la de la venta.

## Pantalla
Pestañas: **Resumen** (alertas «Para revisar», bloque principal esperado → rendido = por resolver, 4 indicadores, barras por trabajadora (esperado iTam contra Brink's y sobres), calendario con la diferencia de cada día, medios de pago y la línea de diferencia acumulada de 30 días), **Análisis**, **Trabajadoras** («Cuánto rindió cada una»: Brink's y sobres como % del efectivo esperado iTam contra la raya del 100 %, la peor primero, con esperado, rendido y diferencia; más la tabla de conciliación), **Depósitos Brink's**, **Sobres y custodia** e **Historial**.

**Análisis** (rango de 7, 30 o 90 días hasta el período mirado; solo datos importados): diferencia acumulada, esperado vs rendido y saldo en custodia como líneas con guía al pasar el mouse; mapa de calor trabajadora × jornada (rojo falta, azul sobra, gris cuadra, atenuado si la jornada no está cerrada); esperado vs rendido por turno (turno según los depósitos y sobres de cada trabajadora, no según la hora, y nunca para deducir faltas); diferencia acumulada por trabajadora en jornadas cerradas; días entre recibir un sobre y depositarlo; antigüedad de los sobres en custodia.

**Colores** («Azul Prosercom»): Brink's en azul marino, sobres en celeste, esperado iTam en gris de referencia; el rojo queda solo para faltas. Validados para daltonismo en claro y oscuro.

**Celular**: sin título repetido; «↥ iTam», «↥ Brink's» y «＋ Sobre» en una fila; período corto («Mié 9 dic») con «Marcar en revisión» / «Cerrar jornada» dentro de «⋯»; «Para revisar» en una línea que se abre al tocarla; el bloque principal sin el anillo. Mientras está abierta esta pestaña se oculta el «◎ Hoy» y el mes de Finanzas, que no la mueven.

## Jornadas
Estados: Sin información, Pendiente de conciliación, En revisión, Cuadrada y Cerrada por gerencia. «En revisión» y «Cerrada» se guardan; los otros se calculan. Cerrar guarda una foto de los totales; si la jornada no está cuadrada, exige una nota. Una jornada cerrada no acepta sobres, atribuciones, ajustes, importaciones ni anulaciones hasta reabrirla con motivo; la reapertura queda con usuario, fecha y motivo, y la foto del cierre se conserva.

## Datos (migración `20261210120000_cash_control.sql`)
Tablas `cash_imports`, `cash_itam_lines`, `cash_brinks_tx` (única por empresa y ID de transacción), `cash_aliases`, `cash_envelopes` (folio único por empresa), `cash_custody_moves`, `cash_custody_links`, `cash_adjustments` y `cash_days`. RLS de solo lectura para el administrador de la empresa (`is_company_admin`). Se escriben solo con funciones `security definer` que exigen administrador y dejan registro en `inv_audit` (`cash.*`). Nada se borra (un trigger lo impide): las correcciones son anulaciones con motivo. El mismo archivo no se importa dos veces (huella SHA-256); un archivo que se traslapa con otro agrega solo las transacciones nuevas, y una transacción ya cargada con otro monto u hora rechaza el archivo completo. Reversión: `supabase/rollback/20261210120000_cash_control.rollback.sql` (borra los datos de efectivo; respaldar antes).

## Verificación
- `node src/modules/cash-control/cash-import.test.js` (23): montos, fechas, RUT, lectores con datos ficticios que reproducen los totales de referencia (esperado $7.726.672, Brink's $7.873.000, identificado $5.010.000, por atribuir $2.863.000, diferencia preliminar $2.716.672), duplicados, archivos inválidos, identificación sin uniones dudosas y el lector xlsx con descriptores de datos.
- `node src/modules/cash-control/cash-calc.test.js` (33): turno A en su fecha de término, asignación de turnos sin faltas laborales, totales de referencia reproducibles, nada conciliado con pendientes, sobres, ajustes, custodia sin doble conteo y transferencias parciales, sugerencia de enlaces por monto, jornadas cerradas.
- SQL local: `supabase/tests/efectivo_local.sql` (72 comprobaciones): importación idempotente, traslapes, conflictos atómicos, atribución con auditoría, sobres, custodia, ajustes, cierre/reapertura, anulación y reimportación, permisos, aislamiento entre empresas e inmutabilidad.
- Los dos archivos reales de una jornada se leyeron en el navegador con los totales esperados; no están en el repositorio.

## Pendiente de decidir
- Usuarios de Brink's compartidos: si una trabajadora deposita con el usuario de otra persona, se recuerda la equivalencia al importar (solo si ese usuario lo usa únicamente ella).
- Saldo inicial de custodia y fecha de inicio del control.
- Dónde guardar la foto del sobre.
