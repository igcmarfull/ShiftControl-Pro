# Plan para achicar `index.html`

Diciembre 2026. `index.html` tiene unas 19.000 líneas:

| Contenido | Tamaño |
|---|---|
| CSS en 19 bloques `<style>` | ~6.000 líneas |
| JavaScript en bloques `<script>` sin `src` | ~10.500 líneas |
| HTML de vistas y modales | El resto |
| Scripts externos (`src/…`) | 115 |

Este plan es para hacerlo **por partes, sin cambiar lo que hace la app**. No
hay nada aplicado todavía.

## Por qué ahora se puede

Las pruebas en navegador (`herramientas/pruebas-navegador/`, trabajo
«Navegador» en CI) abren todas las vistas de administración y de la jefa y
fallan ante cualquier error de JavaScript. Eso, más `verificar-app.js` (que
revisa que no haya referencias rotas), permite mover código y saber al tiro si
algo se rompió.

## Reglas

1. **Una parte por commit**: mover sin reescribir. Nada de «aprovechar» para
   cambiar lógica en el mismo commit.
2. **Mismo orden de carga**:
   - Un `<style>` movido pasa a un `<link>` en el mismo lugar.
   - Un `<script>` movido pasa a un `<script src>` en el mismo lugar.
   - El orden importa porque los bloques posteriores envuelven funciones
     globales (`renderAll`, `showView`, `save`).
3. **Siguen siendo globales**: el código movido no pasa a módulos ESM. Se
   carga como script clásico, así que `function x(){}` sigue creando
   `window.x`.
4. **Versión**: cada archivo nuevo lleva `?v=` como los demás, para que
   Vercel no sirva una copia vieja.
5. **Pruebas**: después de cada parte deben pasar `verificar-app.js` y
   `pruebas-navegador/correr.js`. Además, la auditoría visual de las 44 vistas
   no debe mostrar diferencias.

## Orden propuesto

1. **CSS (riesgo bajo)**: pasar los 19 bloques `<style>` a `src/estilos/` por
   tema, en el mismo orden:
   - `base.css`: variables y layout.
   - `vistas-turnos.css`.
   - `vistas-dinero.css`.
   - `v14…v18.css`: los parches por versión, tal cual.

   Ganancia: −6.000 líneas, y el navegador puede guardar el CSS en caché.
2. **Datos de ejemplo y textos fijos (riesgo bajo)**: listas de opciones,
   textos de ayuda y semilla inicial.
3. **Bloques «V14»…«V18» del final (riesgo medio)**: cada uno es una IIFE
   que envuelve `renderAll` o `showView`. Pasan a `src/legacy/v14.js`, etc.,
   uno por commit, en el mismo orden.
4. **Renderizadores por vista (riesgo medio)**: Planificación, Registro real,
   Ejecución, Jornadas adicionales, Reportes y Finanzas. Cada uno pasa a
   `src/vistas/<vista>.js` con sus funciones globales tal cual. Primero las que
   ya tienen módulo de cálculo en `src/modules/` (planning, attendance,
   additional).
5. **HTML de modales (riesgo medio)**: los modales se pueden generar desde el
   archivo de su vista. Va al final, porque hay código que busca los
   elementos por id al cargar.
6. **Lo que queda en `index.html`**: la estructura (barra lateral y una
   `<section>` por vista), el arranque y la autenticación. Meta: menos de
   3.000 líneas.

## Lo que no se toca en este plan

- La forma del estado (`app_state.data`).
- Los nombres de funciones globales que usan otros archivos o atributos
  `onclick=`.
- `src/storage.js` y la sincronización.

Cambiarlos sería un proyecto aparte, con su propia migración de datos.
