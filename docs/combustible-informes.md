# Informe diario del controlador y guías de despacho

Estanques tiene ahora seis pestañas. «Varillaje» es la pantalla de siempre (tabla de aforo,
recepciones, cuadratura contra Comisiones). Las otras cinco salen del **informe del período del
controlador de surtidores**: el PDF de «Versión para Imprimir», que se descarga una vez al día. A eso
se suma la **guía de despacho** del distribuidor cuando llega camión.

- Lector y cálculo puro: `src/modules/tanks/fuel-report-calc.js` (`window.FuelReportCalc`).
  Pruebas: `node src/modules/tanks/fuel-report-calc.test.js`. Los textos de prueba están en
  `fuel-report-fixtures.js`: el texto que entrega pdf.js, sin el nombre de la estación, con una guía de
  demostración.
- Pantalla: `src/modules/tanks/fuel-reports.js` (`window.FuelReportsUI`) y `fuel-reports.css`.
  Las pestañas las dibuja `tanks.js` (`TanksUI.state.view`). Si falta `fuel-reports.js`, Estanques
  queda como antes.
- Pruebas en navegador: `herramientas/pruebas-navegador/estanques.prueba.js` (suite `estanques`).

## Cómo se guarda (sin migración)

El PDF se lee en el navegador con `InvoicePdf.extractText(file, 12)`. `extractText` ahora acepta
un máximo de páginas; sin ese parámetro sigue leyendo 4, como antes, para las facturas. Se guarda en
`state.tankReadings`, que la jefa de isla ya puede escribir:

| kind | id | Qué guarda |
| --- | --- | --- |
| `informe` | `inf-<período>` | período, desde/hasta, total y monto, formas de pago, productos, totalizadores por manguera (como `[surtidor, manguera, producto, inicial, final, ventas]`), estanques (stock inicial y final, descarga, agua en mm y litros, según stock, surtidores, capacidad) y registros de ventas sin control y pruebas |
| `guia` | `guia-<número>` | número, fecha de emisión, distribuidor, litros por producto (m³ × 1000), neto |

Cada informe ocupa cerca de 3 KB. Se guardan los últimos 400 informes. Si se sube otra vez el mismo
período o la misma guía, se reemplaza. Las otras pantallas que leen `tankReadings` (cierre de mes,
informe mensual, historial) filtran por `varillaje`/`recepcion`, así que no los ven.

El día del informe es el día en que termina el período: el controlador cierra cerca de las 23:00.

## Las pestañas

1. **Informe diario.** Cuadratura por estanque: según stock (lo que bajó el estanque, con
   descargas) contra lo que vendieron los surtidores. La 95 no tiene estanque: sale mitad del 93 y
   mitad del 97. Tolerancia: la de Estanques (0,5 % por defecto). Un día con descarga se marca aparte,
   porque la sonda mide corto mientras se sigue vendiendo. El kerosene con menos de 50 L vendidos no
   se evalúa. Incluye un gráfico de la diferencia de cada día por estanque y la lista de informes;
   solo el administrador puede eliminar.
2. **Agua.** Litros y mm de agua por estanque en el último informe, con su variación. Avisa sobre
   `settings.fuelWaterLimit` (40 L por defecto) o si sube 5 L o más de un informe al siguiente.
3. **Cuándo pedir.** Venta por día = litros de los surtidores ÷ horas reales de los últimos 3 o 7
   días (un día sin informe sale de los totalizadores). Días que alcanza = stock final ÷ venta por
   día. Caben = 95 % de la capacidad − stock. «Pedir hoy» bajo `settings.fuelOrderDays` (2,5 días por
   defecto), «Pedir mañana» hasta 1,5 días más. El administrador cambia los dos límites en «Cambiar
   cuándo avisa».
4. **Surtidores.** Litros por surtidor y producto de los últimos 7 informes. Revisa que los
   totalizadores sigan de un informe al siguiente: si entre dos informes seguidos el inicial no es el
   final anterior, es venta fuera del controlador. También muestra surtidores con menos de 100 L al
   día, ventas sin control y pruebas de surtidor.
5. **Descargas y guías.** Lo que entró de verdad a cada estanque:
   - Día con informe: lo que midió la sonda + lo que no cuadró ese día.
   - Día sin informe (hueco entre dos informes): stock inicial siguiente − stock final anterior +
     lo que vendieron los surtidores en el hueco.

   Cada línea de guía se junta con la descarga del mismo producto entre el día de emisión y 4 días
   después. Sobre la tolerancia se marca «Reclamar»; una descarga sin guía queda como «Falta guía».
   Desde el celular, la jefa de isla usa «Subir guía».

   **Reclamos al distribuidor** (solo administrador): las guías marcadas «Reclamar» aparecen en su
   tarjeta con «Armar reclamo». La carta sale armada con el detalle del controlador (stock, descarga
   de la sonda, vendido, agua y lo que entró de verdad); se elige el distribuidor, se copia el texto
   para el correo o se descarga en PDF, y «Marcar como enviado» la deja registrada. Se guarda en
   `state.fuelClaims` con folio `REC-AAAA-NNN` (el folio se asigna al copiar, descargar o enviar).

   El informe también guarda el efectivo por surtidor (`cash`), que usa la pestaña Controlador de
   Control de efectivo.

**Comisiones** (`fuel.js`, solo administrador) muestra «Informe del controlador vs. POS» cuando hay
informes del mes. Litros que cuentan = total − flota (también «FLEET») − kerosene. Se comparan día a
día con lo cargado del POS: bajo 0,5 % en total, «Cuadra». Es solo «modo prueba»: no cambia la
comisión. En un día sin datos del POS, «Usar» abre «Cargar litros» con los litros del informe para
revisarlos y guardarlos con `fuel_sales_save`.

## Aviso al celular

Al guardar un informe, si es el más nuevo, la app llama a `notify` con
`{event:'fuel_report', reportId}`. La función:

1. Revisa que quien llama sea administrador o jefa de isla.
2. Calcula con `fuelAlerts(state, reportId)`: agua sobre el límite o que subió 5 L, y combustibles
   que alcanzan para menos de `fuelOrderDays` días con los últimos 3 informes.
3. Si hay algo que avisar, lo manda a administración y a la jefa de isla, menos a quien subió el
   informe.

Solo avisa con un informe subido en los últimos 30 minutos. La preferencia es `fuel` en
Avisos al celular.

**Hay que volver a publicar `notify`** (Edge Functions › notify › pegar `supabase/functions/notify/index.ts`
y Deploy). Mientras no se publique, la función responde «Evento desconocido» y la app no muestra nada:
todo lo demás funciona igual.
