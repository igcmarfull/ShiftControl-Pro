# Codiva

Módulo `src/modules/codiva/` (vista `codiva`, menú Dinero y reportes → Codiva, solo administrador). Deja listo para copiar y pegar lo que va en la planilla Codiva, para no escribirlo a mano cada día: numerales (hoja NUMERALES), inventario físico y descargas (hojas TK) y guías (hoja DESPACHOS). Pestañas: Numerales · Estanques (TK) · Despachos.

## De dónde salen

- De los informes del controlador (PDF del período) que se suben en Estanques › Informe diario, guardados en `state.tankReadings` (`kind: 'informe'`). Codiva no guarda nada propio ni necesita migración.
- También se puede subir el informe desde Codiva («Subir informe»): usa el mismo lector y lo guarda igual que en Estanques.

## Cómo calza con la planilla

- Una fila por manguera desde la fila 13, ordenadas por surtidor y manguera. El código es surtidor + manguera (2 dígitos) + producto (2 dígitos): 01 = GAS93, 03 = GAS95 BL, 04 = GAS97, 06 = DIESEL, 07 = KEROSENE. Ejemplo: 30101 = surtidor 3, manguera 1, gasolina 93.
- Columnas: C = numerales de inicio de mes, D = día 1 … AH = día 31.
- Cada día lleva el **numeral final** del informe que termina ese día (el controlador cierra cerca de las 23:00), **sin decimales**: se corta, no se redondea (692.498,620 → 692498), como se venía llenando a mano.
- El numeral inicial de un informe es el final del día anterior. Si falta el informe de un día, su columna sale del inicial del informe del día siguiente (se avisa en pantalla).
- Si un día tiene dos informes (dos períodos, por ejemplo 23:02→17:10 y 17:10→23:01), el numeral final y el stock final salen del que termina más tarde; el inicial, del que empieza primero; lo vendido y las descargas se suman de los dos. El calce revisa también que el segundo empiece donde terminó el primero.
- Calce: si el día tiene informe y el día anterior también, se compara el inicial con el final anterior (sin decimales) manguera por manguera. Si no calza, se avisa cuáles y cuánto, porque puede faltar un período entremedio.

## Pantalla

- Selector de mes y fila de días: verde = con informe, línea punteada = sale del inicial del informe siguiente, apagado = sin datos, naranjo = no calza con el día anterior.
- Tarjeta del día: la celda donde pegar (por ejemplo `T13` para el día 17), de qué informe sale, el calce y el botón **Copiar numerales** (una columna, un número por línea, que Excel pega hacia abajo).
- «Copiar días X al Y»: los días seguidos con numerales que terminan en el día elegido, como bloque separado por tabulaciones para pegar desde la primera celda. No se ofrece un tramo con días vacíos para no borrar lo que haya en la planilla.
- Día 1: también «Inicio de mes» para la columna C (final del último día del mes anterior o, si no está, inicial del día 1).
- Tabla: código, producto, surtidor · manguera, numeral del día anterior, numeral que se pega y litros vendidos.

Al copiar un día o un tramo se guarda `state.settings.codivaCopiedUntil` (solo avanza), que usa «¿Qué me falta hoy?» de Mi día (`docs/mi-dia.md`).

## Hojas TK (pestaña Estanques)

- Una hoja por estanque, con el mismo número del controlador (en la planilla de ejemplo TK 1 = GAS93, TK 2 = GAS97, TK 3 = DIESEL, TK 4 = KEROSENE, según NUMERALES A46:B49). Fila = 10 + día (día 17 → fila 27).
- **K (inventario físico):** stock final del estanque en el informe del día, **con decimales** (17.960,738). Si falta el informe, el stock inicial del informe siguiente.
- **R (descarga):** la descarga que marca el controlador ese día (solo si hubo y solo con el informe del día). Si ese día hay dos períodos, se suman las descargas de los dos (puede venir en el primero).
- **D11:** inventario inicial del día 1 (botón «Inv. inicial» en el día 1).
- «Días X–Y»: los días seguidos de un estanque como columna, para pegar desde K de la primera fila.
- El agua (L y M) se muestra solo como información: hoy la planilla lleva 0 en esas columnas y llenarlas cambia las columnas calculadas de la hoja.
- **Decimales con punto o coma:** por defecto punto sin separador de miles (15601.23), como se escribe en la planilla (confirmado por el usuario). Si un Excel usa coma, se cambia a coma; la elección queda guardada en el navegador (`localStorage` `codiva.decimal`).
- Las columnas con fórmulas (N, P y las demás) no se tocan: se copia una celda a la vez.

## Hoja DESPACHOS (pestaña Despachos)

- Una fila por guía de despacho subida en Estanques: D = día, E = guía Nº, F a I = litros de TK 1 a TK 4 (enteros, 5,001 m³ = 5001). Un producto sin estanque (por ejemplo 95, que no tiene estanque propio) se avisa aparte.
- El día es el de la descarga que le calzó a la guía en Estanques › Descargas y guías; si no calzó, el de emisión.
- «Copiar todas» para pegar en D7 o «Copiar fila» para pegar en la columna D de la primera fila libre. Las devoluciones (P en adelante) no se tocan.

## Pruebas

- `node src/modules/codiva/codiva-calc.test.js` (columnas, códigos, corte de decimales, día sin informe, calce, dos informes el mismo día, texto para pegar, inicio de mes).
- Navegador: suite `estanques` («codiva: …», incluye hojas TK, decimales con coma o punto y DESPACHOS).
