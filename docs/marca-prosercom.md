# Marca Prosercom

La aplicación se presenta como la herramienta de **Prosercom** («Prosercom · Operaciones»). El nombre «ShiftControl Pro» ya no se muestra en la interfaz; sigue en comentarios del código, en los nombres de las variables globales (`ShiftControlAuth`, `ShiftControlState`, …) y en documentos históricos, que no se modifican.

## Estado

- **Activo:**
  - Pantalla de acceso nueva (`#loginScreen`) con el logo de Prosercom: panel azul con franjas de la marca en escritorio; en celular, pantalla blanca con el logo centrado y las franjas en la esquina. Se conservan los tres formularios (ingreso, activar cuenta y recuperar contraseña), sus ids y la lógica de autenticación.
  - Logo de la barra lateral y de los informes impresos, título de la pestaña («Prosercom · Operaciones») e íconos del navegador.
  - Textos visibles sin el nombre del producto (acceso, impresión, Configuración).
  - Paleta de la marca en toda la aplicación, en tema claro y oscuro: azul marino `#0c3b82` (acción principal), azul `#0f4c9c` (acento de datos), verde `#2f9e44` (positivo) y azul claro `#e8f0fb` (fondos suaves). Se aplica sobrescribiendo las variables de color de `ui-papel.css` (`--blue`, `--green`, `--act-*`, `--soft-*`, `--ok-*`, `--pri-*`) y el color de los avatares del usuario. Los colores de estado (naranja, rojo, amarillo) no cambian. Hay colores fijos en el código de algunas pantallas que no usan esas variables y siguen con su tono anterior.
- **Archivos:** `src/brand-prosercom.css` (se carga al final de `<head>`; reafirma con `!important` el estilo de los campos del acceso porque `ui-papel.css` fuerza el fondo de todos los `input`), y `src/assets/prosercom-logo.png`, `prosercom-mark.png` y `prosercom-icon.png`.
- **Provisional:** el nombre «Operaciones» que acompaña a Prosercom en la barra lateral, el acceso y el título.
- **No integrado (trabajo futuro):** revisar pantalla por pantalla los colores fijos que no usan variables, modo oscuro del acceso, marca configurable por empresa en la base de datos y logo vectorial (SVG).

## Pantalla Evaluaciones

Se reorganizó la presentación de «Evaluación mensual» sin cambiar el modelo de datos ni el editor: `src/ui-evaluaciones.css` (se carga después de `ui-papel.css`) y ajustes menores en `src/ui-evaluaciones.js`.

- **Activo:** selector de mes con flechas (‹ ›) junto al `<select>` existente; pastillas de estado y controles (buscador con lupa de línea fina y Todas/Isla/Tienda) en una misma fila; lista dentro de una tarjeta, con inicial de color por persona, estado «Sin evaluar» con punto naranja y botón «Evaluar ›»; en celular, filas compactas (inicial, nombre y cargo, botón a la derecha), pastillas deslizables con degradado y espacio al final para el botón flotante. La tarjeta de resumen (anillo y tres cajas) se mantiene.
- **Cambio de comportamiento visual:** el estado de quien no tiene evaluación pasó de «Pendiente» (rojo) a «Sin evaluar» (naranja). En celular se oculta la tarjeta «Promedio del mes» mientras no haya evaluaciones enviadas.

## iPad (13") · capa táctil

Activa solo con `(min-width:821px) and (max-width:1400px) and (pointer:coarse)`; escritorio con mouse y celular no cambian.

- `src/ui-tablet.css` (cargado después de `ui-evaluaciones.css`): menú lateral compacto de 76px (solo íconos), zonas táctiles de 44px, encabezados que se ajustan, KPIs en 3 columnas (4 en horizontal), "Operación del día" con KPIs en dos filas, sombra de paneles cerrados sin asomar y botón flotante junto al borde.
- `src/ui-tablet.js`: al tocar la marca se abre el menú completo como panel superpuesto; se cierra al elegir una vista o tocar fuera.
- Limitación conocida: el calendario de Planificación mensual conserva scroll horizontal propio para los días finales del mes.
- Verificado con Playwright (emulación táctil) a 1032×1376 y 1376×1032; no probado en un iPad físico.

## Ajustes visuales (diciembre 2026)

Correcciones puntuales sin cambiar datos, permisos ni cálculos. `src/ui-ajustes.css` se carga al final de `<head>`, después de `ui-tablet.css`.

- **Activo:**
  - Menú lateral: el contenido que se desplaza se desvanece arriba y abajo en vez de cortarse bajo la tarjeta del usuario; `html` y `body` usan `overflow-x:clip` en vez de `hidden` para que el menú (`position:sticky`) quede fijo al bajar. Los navegadores sin `clip` ignoran la regla.
  - Inicio operativo: el aviso sin actividad reciente ocupa todo el ancho de la línea de tiempo; la caja «Atención requerida» muestra «!» en vez de ✓ (en `index.html`). El anillo «Salud operacional» no cambia: sigue mostrando 38, 68 o 94 % según la cantidad de asuntos.
  - Celular: el botón «+» de Trabajadores queda en la misma línea que el botón del menú.
  - Trabajadores (escritorio): «Eliminar» en gris; se pone rojo al pasar el mouse o enfocarlo.
  - Planificación: un solo nombre por fila (completo en escritorio, nombre de pila en celular) y desvanecido en las columnas fijas cuando hay días ocultos a un lado (`updateCalendarScrollHints()` en `index.html`).
  - Títulos: sobre el título de cada pantalla aparece el nombre de su grupo del menú (por ejemplo «TIENDA Y COMPRAS»); los rótulos propios que tenían algunas pantallas se ocultan. Las pantallas del grupo «Hoy» no llevan.
  - Pantallas vacías: Máquinas de café, Ventas, Historial de actividad y la tabla de Facturas usan el mismo estilo de Finanzas (borde punteado) con un ícono.
  - Cifras en cero ($0, 0, —) se muestran atenuadas para que resalten las que tienen valor (clase `.mk-zero`).
  - Centro de pagos en celular: filtros completos en dos columnas y el total pendiente en una línea, sin montarse sobre el aviso.
  - Celular: las cifras de resumen de las pantallas van de a dos por fila.
  - Inicio operativo: el aviso de «Estado del turno» queda al pie de su tarjeta y «Próximo evento» se centra en la suya.
  - Costo de facturas y Análisis de ventas: la zona para subir archivos ocupa todo el ancho y lleva ícono.
  - Asistente de reemplazos: antes de analizar muestra «Presiona «Analizar operación» para revisar las ausencias del día.» en vez de una fecha fija de ejemplo.
- Verificado con Playwright en escritorio (1440×900), celular (iPhone 13) y tema claro, con datos ficticios; no probado en un iPad físico.

## Gráficos y dock del celular (diciembre 2026)

Presentación sobre los mismos datos; no cambia datos, permisos ni cálculos guardados.

- **Dock del celular** (`src/ui-dock.js`, `src/ui-dock.css`): hasta 767 px, el botón ⊞ suelto pasa a una barra flotante con cuatro pantallas y el Centro de acciones al medio. Administrador: Hoy, Turnos, Personal y Dinero. Jefas: Inicio, Hoy, Entrega y Checklist. Solo aparecen las pantallas que el rol puede abrir; `applyAppRole()` llama a `refreshMobileDock()`. El cambio de pantalla y la pestaña activa usan el manejador existente de `.mobile-nav-btn[data-mobile-view]`. Con el Centro abierto, la hoja lo cubre y se cierra con su ×, como antes.
- **Centro ejecutivo, asistencia de 7 días** (`attendance()` en `src/ui-executive.js`): columnas con presentes, atrasos, ausencias y sin registrar, escala 0–100 % y línea de promedio. Antes el promedio contaba el día en curso como 0 % y salía más bajo; ahora hoy se marca «en curso» y no entra en el promedio.
- **Reportes** (`renderReportCharts()` en `index.html`): en escritorio, sobre la tabla, asistencia del mes por trabajador (de menor a mayor) y turnos planificados por tipo. Asistencia = presentes y atrasos sobre presentes, atrasos y ausencias; licencias, vacaciones y permisos no cuentan. En celular (hasta 820 px) la tabla se reemplaza por una tarjeta por trabajador con su asistencia, turnos A/B/C/D, atrasos, ausencias y «Ver ficha». No se imprimen.
- **Planificación, fila «Cobertura diaria»** (`planningCoverageRow()` en `index.html`): bajo los días, cuántas personas visibles hay en A, B y C cada día, sin contar a quien tiene una ausencia registrada. Marca en rojo con «!» el día en que un turno queda sin nadie, solo si ese turno tiene gente otros días del mes en esa vista. Respeta los filtros de área y trabajador. No se imprime.
- **Colores** (`src/ui-graficos.css`): turnos A/B/C y estados presente/atrasado/ausente con tonos propios para claro y oscuro, revisados para que se distingan con daltonismo y contrasten con el fondo.
- Verificado con Playwright: todas las vistas sin errores (escritorio, celular, tema claro y jefa); el dock navega a cada pestaña y abre/cierra el Centro; la fila de cobertura marca un turno vacío y la selección de celdas sigue funcionando; no se probó en un teléfono físico.

## Temas por equipo (diciembre 2026)

Cinco temas a elegir; solo cambian colores. `src/ui-temas.css` se carga después de `ui-ajustes.css`.

- **Temas:** Oscuro (el de siempre), Grafito (gris neutro), Marino Prosercom (oscuro con menú lateral azul marino `#0c3b82`), Claro (el de siempre) y Claro Prosercom (claro con menú lateral azul marino). Las variantes usan `body[data-palette=grafito|marino|prosercom]` sobre el modo base (`body.light` / `body[data-theme]`), que no cambia.
- **Por equipo:** la elección se guarda en el navegador (`localStorage`, clave `shiftcontrol.theme`) y no en los datos de la empresa, así que no se sincroniza ni cambia el tema de otras personas. Se conserva al cerrar sesión (`LOGOUT_KEEP_KEYS`). Sin elección guardada se usa `state.settings.theme` (claro u oscuro), como antes.
- **Dónde se elige:** Configuración → Apariencia (cinco tarjetas con miniatura) y, para cualquier rol incluidas las jefas, el botón ◐ de la tarjeta del usuario en el menú lateral; en celular, «Tema de este equipo» en el centro de acciones. Ya no pide el permiso de administrar configuración.
- **Código:** `THEME_OPTIONS`, `currentThemeId()`, `applyTheme()`, `setTheme(id)` y el menú flotante `#themeMenu` (`toggleThemeMenu`, `closeThemeMenu`) en `index.html`.
- Verificado con Playwright: los cinco temas en escritorio, tablet (1024 y 820 px) y celular, como administrador y como jefa; todas las vistas sin errores en Grafito, Marino Prosercom y Claro Prosercom; recargar conserva el tema y el estado remoto no cambia.

## Pulido visual (diciembre 2026)

Reglas en `src/ui-pulido.css` (se carga al final) y cierre de menús en `src/ui-pulido.js`.

- **Íconos de línea**: «Hoy», las herramientas de Planificación y las cifras de Reportes usan SVG con el mismo trazo que el dock (`.ui-ico`), en vez de símbolos sueltos (◎ ↶ ♧ ▣ …).
- **Planificación (escritorio)**: Deshacer y Rehacer quedan solo con ícono; Duplicar mes, Aplicar patrón, Asignación masiva y Alertas pasan al menú «Herramientas ▾» (`details.ui-menu`). «Cerrar mes» sigue como botón principal. En el celular no cambia la fila de botones con ícono.
- **Reportes**: un solo botón «Exportar o imprimir ▾» (Excel, CSV o imprimir/guardar PDF) junto a «Generar liquidación mensual». En el celular el año ya no se corta.
- **Finanzas**: el mes se elige con dos listas en español (mes y año); el valor sigue en `#financeMonth`, ahora oculto, porque el control nativo salía en inglés.
- **Páginas vacías**: Ventas (sin inventarios) y Máquinas de café (sin máquinas) muestran primeros pasos numerados y botones directos (`.ui-empty`).
- **Trabajadores**: Editar y Eliminar son íconos de lápiz y papelero con nombre al pasar el mouse; el papelero se pone rojo solo al pasar el mouse.
- **Celular**: los botones flotantes «+» de Trabajadores y Facturas van sobre el dock (antes el de Trabajadores lo tapaba).

### Segunda pasada (diciembre 2026)

- **Íconos sin repetir**: en el menú lateral (`src/ui-papel.js`) Planificación rol, Ausencias, Jornadas adicionales, Ventas, Análisis de ventas, Reportes, Costo de facturas e Historial tienen su propio ícono. Las pestañas de Finanzas usan íconos de línea (`.ft-ico`); al reescribir una pestaña (Aprobaciones, Control de efectivo) se conserva su ícono.
- **Esqueletos de carga**: `window.uiSkeleton(texto, {tabs, chart, rows})` en `src/ui-pulido.js` (se carga antes de los módulos) devuelve la forma de la página con brillo suave. Lo usan Ventas, Máquinas de café, Comisiones, Control de efectivo y Proveedores; Inventarios ya tenía el suyo. Sin el helper, cada módulo vuelve a su «Cargando…».
- **Acceso**: formulario en tarjeta con «ShiftControl Pro», ojo para ver la contraseña, «¿Olvidaste tu contraseña?» (ver `docs/architecture.md`) y, en el celular, banda azul con el logo.
- **App instalable**: `manifest.webmanifest` en la raíz, íconos en `src/assets/app/` (192, 512, 512 enmascarable y 180 para iPhone) y metadatos en el `<head>`. Sin service worker: no guarda datos sin conexión, solo se instala y abre a pantalla completa. `applyTheme` copia el fondo del tema a `<meta name="theme-color">`.

### Paneles «relieve suave» (diciembre 2026)

- Sección 10 de `src/ui-pulido.css`: todos los paneles de las vistas (`.abx-panel`, `.dashboard-panel`, `.ops-panel`, `.card`, `.chief-home-*`, `.fv-card`, `.ic-cp`, tablas, etc.) llevan un brillo sutil arriba, borde superior más claro, esquinas de 18 px y una línea fina bajo el título del panel. Los títulos de panel pasan a 15 px.
- Las cajas vacías (`.ops-empty`, `.task-empty`, `.ic-empty`, notas) ya no usan borde punteado: son cajas suaves.
- Quedan fuera los paneles con fondo propio: la alerta roja de Cierre del día (`.cd-block`), las tarjetas KPI y la tabla de Facturas, la lista de Evaluaciones y los indicadores de Planificación. Si un panel nuevo trae su propio fondo de color, agrégalo como excepción ahí.

### Impresión de reportes

- La regla general `table{min-width:900px}` hacía la tabla más ancha que la hoja A4 y cortaba «Ausente» y «Total turnos»; en impresión `#printPortal .print-report-table` usa `min-width:0`.
- El número de página va en el margen de la hoja (`@page @bottom-right`), porque `counter(pages)` dentro del contenido daba «Página 0 de 0». Chrome y Edge lo muestran; Safari no dibuja ese margen y la hoja sale sin número.
- El degradado inferior del celular (`body::after`) no se imprime.
- «Generar liquidación mensual» lleva su hoja (`#payrollPrintSheet`) a `#printPortal`; antes imprimía el reporte operativo en su lugar.

### Tercera pasada estética (diciembre 2026)

Secciones 11 a 15 de `src/ui-pulido.css`:

- **Vista semanal compacta** (`renderWeekly`): cada celda muestra el turno (o la ausencia como etiqueta: Vacaciones, Licencia, Permiso, Ausencia), «Libre» en vez de «D» y un ícono de resultado (✓ presente, ! atrasado, ✕ ausente, círculo punteado si falta marcar), con una línea de color abajo. El detalle completo queda en el `title` de la celda y en el modal del día. La columna de hoy va resaltada. Las celdas pasan de 105 a 62 px de alto.
- **Registro real** (`renderActualCalendar`): en oscuro las fichas PR/AT/AU usan tinte oscuro en vez de colores pastel; en el celular cada estado es un punto de color sólido. Columna de hoy con «HOY», fin de semana sombreado y el resumen como barra de colores con números (el texto completo queda en el `title`). El resumen sigue oculto bajo 1101 px.
- **Tabla de Reportes** (`renderReports`): fila de grupos (Turnos, Asistencia, Permisos y licencias, Pagos), ceros en gris, atrasos (3 o más) y ausencias (2 o más) destacados, monto pendiente como etiqueta y fila de Total (`#reportTotals`). El grupo «Pagos» se angosta a una columna si el rol no tiene `reports.financial`.
- **Encabezados**: en escritorio todos los títulos de página miden 28 px y parten a la misma altura. `ui-papel.js` ahora también pone la etiqueta «Hoy» en ese grupo (menos en Inicio operativo, que tiene su portada); en la Bandeja la pone sobre `.abx-head h3`.
- **Movimiento suave** (`ui-pulido.js`): al entrar a una pantalla se agrega `.ui-enter` por 700 ms (fundido con leve subida, escalonado) y las cifras grandes (22 px o más) suben contando; si el módulo redibuja la cifra durante el conteo, se deja de tocar. Las tarjetas que se pueden tocar se levantan 1 px al pasar el mouse. Con «reducir movimiento» del sistema no se anima nada. El bloque con el formulario fijo de Incidencias no se anima, porque un `transform` en su contenedor lo movería.

### Auditoría estética (diciembre 2026)

- **Dock solo en el celular** (`src/ui-dock.css`): desde 768 px el dock (`.v48-mobile-nav`) y su degradado inferior (`body::after`) no se muestran. Antes sus botones aparecían sin estilo al final de cada página del computador, y entre 768 y 820 px el degradado tapaba «Cerrar sesión».
- **Centro de acciones en el menú** (sección 16 de `src/ui-pulido.css`): el antiguo botón flotante ⌘ (`#v19CommandFab`) ahora vive en `.sidebar-foot`, sobre «Cerrar sesión», con campana, texto y el número de pendientes. Abre lo mismo que antes. Ojo: Ctrl+K hoy abre tres paneles a la vez (paleta de comandos, búsqueda v16 y Centro v19); por eso el botón no anuncia el atajo.
- **Íconos de línea** (sección 17 y `uiIcon`/`uiGlyph` en `src/ui-pulido.js`): `uiIcon('mail')` devuelve el `<svg class="ui-ico">`; `uiGlyph('◷')` traduce un símbolo de texto antiguo y, si no lo conoce, lo devuelve igual. Ya se usan en Documentos (por `id` del modelo), Trabajadores, Vista semanal, Checklist, Entrega de turno, Centro de trabajo, Configuración, Evaluaciones e Inicio operativo. En HTML fijo el `<svg>` va escrito directamente. Para un ícono nuevo, agrégalo a `ICON_PATHS` y no uses símbolos de texto.
- **Celular: letra y toques** (sección 18): ningún texto bajo 10 px (antes había de 7 px en Planificación y en la Vista semanal) y filtros, botones de acción, flechas de mes y avatares de al menos 40 px (o 30 px en los avatares de la semanal). Los enlaces de texto tienen un área de toque invisible más grande.
- **Ejecución diaria** (`renderExecution`, sección 19): iniciales, «Sin registrar» como etiqueta gris, guiones atenuados, marca ámbar en filas con turno y sin registro (`tr.ex-pending`) y «＋ Registrar» en azul suave (`.ex-act.ex-new`). El nombre ahora pasa por `escapeHtml`.
- **Gráficos vacíos de Incidencias** (sección 20): `.ic-chart-empty` muestra un ✓, la frase de siempre, «el gráfico aparece con la primera incidencia» y el contorno del gráfico en cero.
