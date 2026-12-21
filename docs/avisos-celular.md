# Avisos al celular: puesta en marcha

La parte de la app ya está en el repositorio. Para que lleguen avisos falta
hacer esto en Supabase, una sola vez. La descripción de la función está en
`docs/historial-legal-avisos-vivo.md`, sección 3.

## 1. Migración

Aplicar `supabase/migrations/20261225120000_push_avisos.sql` en el SQL Editor.

- Crea `push_subscriptions`, que no se lee directo desde la app, y las RPC
  `push_subscribe`, `push_unsubscribe` y `push_devices`.
- Reversión: `supabase/rollback/20261225120000_push_avisos.rollback.sql`.

## 2. Claves VAPID

Web Push usa un par de claves P-256 (VAPID):

- **Clave pública**: está en `src/config.js` (`vapidPublicKey`).
- **Clave privada**: **nunca** va en el repositorio. Se guarda solo como
  secreto de Supabase.

Si alguna vez hay que cambiarlas:

1. Generar un par nuevo, por ejemplo con `npx web-push generate-vapid-keys`.
2. Reemplazar la pública en `src/config.js` y la privada en el secreto.

Los equipos suscritos con la clave anterior tienen que volver a activar los
avisos.

## 3. Secretos de la función

En Edge Functions → Secrets, agregar:

| Secreto | Valor |
|---|---|
| `VAPID_PUBLIC_KEY` | la misma de `src/config.js` |
| `VAPID_PRIVATE_KEY` | la privada del par (formato base64url, 43 caracteres) |
| `VAPID_SUBJECT` | `mailto:` + un correo de contacto de la estación, o una URL `https://` |
| `CRON_SECRET` | una frase larga al azar, solo para el aviso diario |

`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` ya existen en todas las funciones.

## 4. Publicar la función `notify`

1. En Edge Functions → Deploy a new function → Via Editor, nombre `notify`.
2. Pegar `supabase/functions/notify/index.ts` completo (es un solo archivo).
3. En la configuración de la función, **apagar «Verify JWT»**:
   - La app usa una clave publicable (`sb_publishable_…`), que el gateway no
     acepta como JWT.
   - El cron no tiene sesión de usuario.
   - La función igual valida la sesión ella misma (`auth.getUser`) en todos
     los eventos, salvo el aviso diario, que exige la cabecera
     `x-cron-secret`.

Sin la función, la pantalla «Avisos al celular» dice que falta publicarla, y
el resto de la app no cambia.

## 5. Aviso diario (recordatorio de turno y documentos por vencer)

1. Activar las extensiones `pg_cron` y `pg_net` (Database → Extensions).
2. En el SQL Editor, reemplazando `TU_CRON_SECRET` por el mismo valor del
   secreto:

   ```sql
   select cron.schedule(
     'shiftcontrol-aviso-diario',
     '0 21 * * *',
     $$
     select net.http_post(
       url := 'https://uhbfmgywxmlmdaacnorr.supabase.co/functions/v1/notify',
       headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'TU_CRON_SECRET'),
       timeout_milliseconds := 30000,
       body := '{"event":"daily"}'::jsonb
     );
     $$
   );
   ```

**Horario**: 21:00 UTC son las 18:00 en verano de Chile y las 17:00 en
invierno. A esa hora:

- Recuerda los turnos que empiezan entre 2 y 26 horas después (la noche A de
  hoy y los turnos B y C de mañana).
- Avisa a administración de los documentos que vencen en 30, 7, 1 o 0 días.

**Para sacarlo**:

```sql
select cron.unschedule('shiftcontrol-aviso-diario');
```

## 5b. Mi día (resumen y lo que falta, cada hora)

El evento `day` corre cada hora y solo manda algo a la hora elegida en Mi día. El SQL para programarlo
está en `docs/mi-dia.md`.

## 5c. Reposición atrasada

El mismo evento `day` revisa la reposición antes del peak: a la hora límite, si quedan productos sin marcar,
avisa a la jefa de tienda y a la administración. Necesita la migración `20270101120000_rondas_reposicion.sql`;
ver `docs/operacion.md`.

## 5d. Comunicados, derrame grande y Mis pendientes

- `notice`: lo manda la administración al publicar un comunicado o al tocar «Recordar»; llega a las trabajadoras
  del área que no lo han leído.
- `spill`: lo manda el portal cuando se registra un derrame de más de 20 litros; llega a la administración y a la
  jefa de isla.
- `todos`: a las 08:00, dentro del evento `day`, «Hoy tienes N pendientes» a la administración.

Necesitan la migración `20270102120000_portal_operacion.sql` (los dos primeros) y la función `notify` publicada con
esta versión. Cada uno se apaga en «Avisos al celular». Ver `docs/operacion-2.md`.

## 6. Probar

1. Administración abre «Avisos al celular».
2. Activa los avisos en ese equipo.
3. Toca «Enviar prueba».

En iPhone primero hay que agregar la app a la pantalla de inicio (Compartir →
Agregar a inicio) y abrirla desde ahí: iOS solo permite avisos así (iOS 16.4 o
posterior).

## Límites

- Si el teléfono está sin conexión o con el ahorro de batería al máximo, el
  aviso puede llegar tarde.
- En horario de silencio el aviso llega sin sonido.
- No hay envío de correos ni SMS.
