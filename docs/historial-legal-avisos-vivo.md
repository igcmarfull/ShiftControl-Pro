# Historial, control legal, avisos, cambios entre compañeras, resumen, edición en vivo y vencimientos

Diciembre 2026. Ocho mejoras. Cuatro necesitan migraciones en Supabase y una
necesita una Edge Function nueva; sin ellas la app sigue funcionando como antes
(cada pantalla nueva avisa qué falta). Los pasos para activarlas están al
final, en «Para activarlo».

Todas las pantallas nuevas usan los estilos `sx-*` (`src/ui-estacion.css`) y
`src/ui-control.css`. Cada cálculo está en un archivo `*-calc.js` sin DOM, con
pruebas `*-calc.test.js` que corre `herramientas/verificar-app.js`.

## 1. Historial y restaurar (vista `history`, solo administrador)

- **Archivos**:
  - `src/modules/history/history-calc.js` (con pruebas).
  - `history.js`.
  - Migración `20261224120000_app_state_history.sql`.
- **Copias**: un trigger guarda una copia de `app_state` antes de cada
  cambio, en `app_state_versions`:
  - Una cada 15 minutos como máximo.
  - Siempre, sin esperar, cuando se borra una persona o 3 o más registros de
    una lista.
  - Las de las últimas 48 horas se guardan todas.
  - Hasta los 30 días queda una por día, más las de borrados y las de «antes
    de restaurar».
  - Lo que tiene más de 30 días se borra.
- **RPC (solo administración)**:
  - `app_state_history`: la lista.
  - `app_state_version`: una copia completa.
  - `app_state_restore`: vuelve todo a una copia. Antes guarda el estado
    actual, así que también se puede deshacer.
- **Pantalla**:
  - Lista de copias con lo que cambió después.
  - «Recuperar» a una persona borrada con sus turnos, asistencias, etc.
  - «Recuperar los borrados» de una lista: se agregan sin tocar lo demás.
  - «Volver todo a esta copia».

## 2. Control legal del rol (vista `legal`, administración y jefas)

- **Archivos**: `src/modules/legal/legal-calc.js` (13 pruebas) y `legal.js`.
- **Qué revisa**: la planificación de dos semanas contra:
  - **Ley 21.561**:
    - 44 h semanales hasta el 25-04-2026.
    - 42 h desde el 26-04-2026.
    - 40 h desde el 26-04-2028 (cambia sola).
  - **Art. 28**:
    - Máximo 10 h al día.
    - Máximo 6 días por semana.
    - Descanso entre turnos de al menos lo que duró el anterior.
  - **Art. 38**:
    - Máximo 6 días seguidos.
    - 2 domingos completos libres al mes. La noche que termina el domingo a
      las 07:00 no deja ese domingo libre.
  - **Aviso, no falta**: menos de 12 h de descanso.
- **Colación**: se descuentan 30 minutos en los turnos de 6 horas o más.
- **«Aplicar»**:
  - Pasa a descanso (D) el día que resuelve el problema.
  - Respeta los meses cerrados y el permiso `planning.manage`.
- **En Planificación**: la tarjeta «Alertas de carga» usa este cálculo y tiene
  el enlace «Ver control legal».

## 3. Avisos al celular (vista `pushAlerts`, administración y jefas; portal en «Mi cuenta»)

- **Archivos**:
  - `src/push-client.js`.
  - `src/modules/notifications/notifications.js`.
  - `sw.js` en la raíz: solo recibe avisos; no tiene caché ni intercepta
    pedidos.
  - Edge Function `supabase/functions/notify/` (6 pruebas).
  - Migración `20261225120000_push_avisos.sql`.
- **Cómo funciona**:
  - Cada equipo se suscribe con Web Push (VAPID). La suscripción queda en
    `push_subscriptions` mediante las RPC `push_subscribe` y
    `push_unsubscribe`.
  - La app llama a `notify` después de guardar. La función no confía en el
    texto de la app: lee `app_state` con service_role, comprueba quién llama
    y arma el mensaje.
- **Eventos**:

  | Evento | Avisa a |
  |---|---|
  | Solicitud nueva | Administración y jefa del área |
  | Solicitud respondida | La trabajadora |
  | Turnos cambiados (próximos 21 días) | Cada trabajadora afectada |
  | Cambio ofrecido | La compañera |
  | Cambio aceptado o rechazado | Quien lo pidió y la jefatura |
  | Aviso diario | Recordatorio del próximo turno y documentos por vencer (30, 7, 1 y 0 días) |

- **Configuración** (administración, guardada en `settings.push`):
  - Interruptor general.
  - Interruptor por tipo de aviso.
  - Horario de silencio: en ese horario el aviso llega sin sonido, no se
    pierde.
- **Por equipo**: cada persona activa los avisos en su propio equipo. En
  iPhone hay que agregar la app a la pantalla de inicio (iOS 16.4 o
  posterior).
- **No envía correos**: para eso hace falta contratar un servicio de envío.

## 4. Cambio de turno entre compañeras (portal)

- **Archivos**:
  - Migración `20261226120000_cambio_entre_companeras.sql`.
  - `worker-portal.js`.
  - `requests.js`.
- **Flujo**:
  1. Cuando una trabajadora pide un cambio con una compañera, primero le
     llega a la compañera: tarjeta «Te ofrecen un cambio» con «Acepto» o «No
     puedo».
  2. Si acepta, la solicitud sigue a la jefatura con «La compañera: aceptó el
     cambio».
  3. Si no acepta, la solicitud queda rechazada con la nota «X no aceptó el
     cambio.».
- **Reglas en la base**:
  - Solo con alguien de la misma área.
  - Sin duplicados.
- **Aprobación antes de tiempo**: Solicitudes pide confirmar si administración
  aprueba antes de que la compañera responda.

## 5. Resumen de la semana (vista `weekSummary`, solo administrador)

- **Archivos**: `src/modules/weekly-summary/weekly-summary-calc.js` (6
  pruebas) y `weekly-summary.js`. No guarda nada.
- **Semana**: de lunes a domingo, comparada con la anterior. La semana en
  curso se compara con los mismos días ya cargados de la anterior.
- **Indicadores**:
  - Ventas de la tienda (`sales_history`).
  - Litros (`fuel_sales`).
  - Horas extra (jornadas adicionales).
  - Faltantes de caja.
  - Asistencia del registro real.
- **Contenido**:
  - Gráfico de ventas por día, esta semana contra la anterior.
  - «Lo que pasó»: mejor día, faltantes por turno, adicionales, ausencias y
    solicitudes respondidas.
  - «Lo que viene»: feriados, solicitudes por responder, problemas legales del
    rol, documentos por vencer, quién vuelve y fin de mes.
  - PDF de una hoja (`body.print-monthly`).
- **Envío**: la app no manda el resumen por correo (no hay servicio de envío);
  se comparte el PDF.

## 6. Edición en vivo (administración y jefas)

- **Archivos**:
  - `src/live.js`.
  - Migración `20261227120000_edicion_en_vivo.sql`.
- **Canal**: privado de Supabase Realtime por empresa, `sc-live:<company_id>`.
  Solo entran administración y jefas activas de esa empresa.
- **Presencia**: debajo de «Sincronizado» aparece quién más está conectado y
  si está en la misma pantalla.
- **Al guardar**:
  1. Quien termina de guardar avisa por el canal.
  2. Los demás traen el estado al tiro, sin esperar la consulta de cada 15
     segundos.
  3. Si cambiaron turnos, aparece «X cambió N turnos» con «Ver» y «Deshacer»,
     y las celdas se marcan en Planificación.
- **Qué viaja**: por el canal no viajan datos de la empresa, solo nombre,
  vista y hora.
- **Sin migración o sin conexión**: la app sigue igual que antes (consulta cada
  15 segundos).

## 7. Vencimientos (vista `expiries`, solo administrador)

- **Archivos**: `src/modules/expiries/expiries-calc.js` (5 pruebas) y
  `expiries.js`.
- **Fecha de vencimiento**: la ficha del trabajador («Datos y documentos»)
  tiene el campo opcional «Vence» (`doc.expires`). La ficha 360 también lo
  muestra.
- **Qué lista** (próximos 90 días):
  - Documentos que vencen.
  - Términos de contrato (`employee.contractEnd`).
  - Licencias y vacaciones que terminan.
- **Acciones**:
  - Renovar (nueva fecha).
  - Pasar a indefinido.
  - Listo.
- **Plazo fijo** (art. 159 N°4):
  - Se renueva una vez.
  - La segunda renovación lo deja indefinido, y la pantalla lo hace así.
- **Avisos al celular**: si están activos, administración recibe el aviso
  diario.
- **Corrección incluida**: agregar o borrar un documento en la ficha ahora
  guarda de inmediato.

## 8. Pruebas en navegador en CI

`herramientas/pruebas-navegador/` abre la app en Chromium (Playwright) con un
Supabase falso y datos de demostración, con el reloj fijo en 2026-12-20.

- **Administración**:
  - Todas las vistas del menú abren sin errores.
  - Control legal, resumen semanal con PDF, vencimientos, avisos.
  - Edición en vivo con «Deshacer».
  - Historial: recuperar y restaurar.
  - Vistas de la jefa.
- **Portal**: 12 pruebas (temas, solicitudes, anular, calendario, oferta de
  cambio, sin conexión, servidor sin la migración v2).

En local:

```bash
npm install --no-save --no-package-lock playwright@1.63.0
```

```bash
npx playwright install chromium
```

```bash
node herramientas/pruebas-navegador/correr.js
```

En GitHub Actions es el trabajo «Navegador» de `.github/workflows/pruebas.yml`.
El plan para achicar `index.html` está en `docs/plan-index-html.md`.

## Para activarlo

Ya hecho en producción el 20-12-2026: las cuatro migraciones, la v2 del
portal y la Edge Function `notify` con sus secretos. Se deja como referencia.

El orden importa: `20261226120000` modifica funciones que crea la v2 del
portal.

1. **Portal v2**: si no se ha aplicado, aplicar primero
   `20261223120000_worker_portal_v2.sql` (ver `docs/pedido-resultado-portal.md`).
2. **Migraciones**: aplicar en el SQL Editor, en este orden:
   1. `20261224120000_app_state_history.sql`: historial.
   2. `20261225120000_push_avisos.sql`: avisos.
   3. `20261226120000_cambio_entre_companeras.sql`: cambio entre compañeras.
   4. `20261227120000_edicion_en_vivo.sql`: edición en vivo.

   Cada una tiene su reversión en `supabase/rollback/`. Las cuatro se probaron
   en una base vacía: se aplican, se revierten y se vuelven a aplicar.
3. **Edición en vivo**: en Realtime → Settings, dejar activado que los canales
   privados usen autorización (es lo predeterminado en proyectos nuevos). Sin
   esto la app sigue con la consulta cada 15 segundos.
4. **Edge Function `notify`**: publicarla desde `supabase/functions/notify/`
   como `assign-chief` e `invite-worker`. Detalles en `docs/avisos-celular.md`:
   - Los secretos.
   - El aviso diario con `pg_cron`.
   - Por qué se publica con «Verify JWT» apagado.
