# Codiva

Módulo `src/modules/codiva/` (vista `codiva`, menú Dinero y reportes → Codiva, solo administrador). Deja listos para copiar y pegar los numerales de la planilla Codiva (hoja NUMERALES), para no escribirlos a mano cada día.

## De dónde salen

- De los informes del controlador (PDF del período) que se suben en Estanques › Informe diario, guardados en `state.tankReadings` (`kind: 'informe'`). Codiva no guarda nada propio ni necesita migración.
- También se puede subir el informe desde Codiva («Subir informe»): usa el mismo lector y lo guarda igual que en Estanques.

## Cómo calza con la planilla

- Una fila por manguera desde la fila 13, ordenadas por surtidor y manguera. El código es surtidor + manguera (2 dígitos) + producto (2 dígitos): 01 = GAS93, 03 = GAS95 BL, 04 = GAS97, 06 = DIESEL, 07 = KEROSENE. Ejemplo: 30101 = surtidor 3, manguera 1, gasolina 93.
- Columnas: C = numerales de inicio de mes, D = día 1 … AH = día 31.
- Cada día lleva el **numeral final** del informe que termina ese día (el controlador cierra cerca de las 23:00), **sin decimales**: se corta, no se redondea (692.498,620 → 692498), como se venía llenando a mano.
- El numeral inicial de un informe es el final del día anterior. Si falta el informe de un día, su columna sale del inicial del informe del día siguiente (se avisa en pantalla).
- Si un día tiene dos informes (dos períodos), vale el que termina más tarde.
- Calce: si el día tiene informe y el día anterior también, se compara el inicial con el final anterior (sin decimales) manguera por manguera. Si no calza, se avisa cuáles y cuánto, porque puede faltar un período entremedio.

## Pantalla

- Selector de mes y fila de días: verde = con informe, línea punteada = sale del inicial del informe siguiente, apagado = sin datos, naranjo = no calza con el día anterior.
- Tarjeta del día: la celda donde pegar (por ejemplo `T13` para el día 17), de qué informe sale, el calce y el botón **Copiar numerales** (una columna, un número por línea, que Excel pega hacia abajo).
- «Copiar días X al Y»: los días seguidos con numerales que terminan en el día elegido, como bloque separado por tabulaciones para pegar desde la primera celda. No se ofrece un tramo con días vacíos para no borrar lo que haya en la planilla.
- Día 1: también «Inicio de mes» para la columna C (final del último día del mes anterior o, si no está, inicial del día 1).
- Tabla: código, producto, surtidor · manguera, numeral del día anterior, numeral que se pega y litros vendidos.

## Pruebas

- `node src/modules/codiva/codiva-calc.test.js` (columnas, códigos, corte de decimales, día sin informe, calce, dos informes el mismo día, texto para pegar, inicio de mes).
- Navegador: suite `estanques` («codiva: …»).
