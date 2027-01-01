# Confirmación del rol, liquidaciones y vista del socio

## Confirmación del rol (Planificación → Herramientas → «Confirmación del rol»)

`src/modules/acuses/rol-confirm.js` + `acuses-calc.js`. Sin tablas nuevas: usa los avisos del portal
(`portal_items` tipo `notice`, dirigidos a una sola persona; migración `20270102120000_portal_operacion.sql`).

- Del mes que está abierto en Planificación, cada trabajadora con turnos recibe «Tu rol de <mes>» en su portal: un
  día por línea («Lun 01: Mañana 07:00–15:00», turnos cortos marcados) y el botón «Vi mi rol». Queda la hora del
  servidor (`portal_acks`).
- `ref` = `rol:AAAA-MM:<trabajadora>:<huella>`. La huella cambia si cambia cualquier turno u horario de ella en ese
  mes: el estado pasa a «Su rol cambió: reenviar». Al reenviar, el aviso anterior se archiva (`active=false`).
- Estados: Confirmó (con fecha y hora) · Enviado, sin confirmar · Su rol cambió · Sin enviar. Las que no tienen
  turnos ese mes aparecen en una línea aparte.
- «Avisar también al celular» manda el push `notice` (solo a ella). Sin el portal lo dice y no envía nada.

## Liquidaciones (Personas → «Liquidaciones», vista `liquidaciones`)

`src/modules/acuses/payslips.js` + `acuses-calc.js`. Por defecto muestra la liquidación del mes anterior.

- Por persona: fecha de entrega, «Firmó» (copia en papel) y líquido (opcional, sale en el aviso del portal).
  «Marcar todas entregadas hoy» llena las fechas que faltan.
- «Pedir confirmación en el portal» manda «Tu liquidación de <mes>» con el botón «Recibí mi liquidación»
  (`ref` = `liq:AAAA-MM:<trabajadora>`). La confirmación vuelve con fecha y hora.
- Firmada = firma en papel o confirmación del portal. Indicadores: entregadas, firmadas o confirmadas, sin firmar.
- Datos: `state.payslips[AAAA-MM][trabajadora] = {entregada, firmaPapel, liquido, enviada}`.
- Sin el portal se usa igual con la firma en papel.

## Vista del socio (Dinero y reportes → «Vista del socio», vista `socio`)

`src/modules/partner-view/` + página pública `socio.html` (`src/socio/`). Migración
`supabase/migrations/20270201120000_vista_socio.sql` (vuelta atrás en `supabase/rollback/`).

- Un link privado por socio (`socio.html?t=<token de 64 caracteres>`), sin cuenta y solo para mirar. Se crea con
  «Crear link», se copia o se manda por WhatsApp y se anula cuando se quiera. Se ve cuándo lo abrió por última vez.
- El socio no entra a la app ni lee tablas: `partner_view(token)` devuelve solo el último resumen publicado.
- El resumen (`PartnerViewCalc.snapshot`) usa los mismos números del Resultado del mes y del informe para banco o
  socio: ingresos, resultado, estado de resultados contra el mes anterior, 12 meses, frases (sin la capacidad de
  pago) y el equipo en cantidades (activas, trabajando hoy, con licencia o vacaciones, turnos del mes). Sin nombres.
- Se publica al abrir la pantalla, con «Actualizar ahora» y una vez al día al entrar a la app si hay links activos.
- Sin la migración la pantalla lo dice y no ofrece links; lo demás funciona igual.

Pruebas: `acuses-calc.test.js`, `partner-view-calc.test.js` y la suite de navegador `acuses`.
