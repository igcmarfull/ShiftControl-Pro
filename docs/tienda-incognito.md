# Temperaturas, insumos de la tienda y cliente incógnito

Tres vistas de administración (menú «Tienda y compras» y «Hoy») y lo que les corresponde en el portal. Migración
`supabase/migrations/20270131120000_tienda_incognito.sql` (vuelta atrás en `supabase/rollback/`, pruebas en
`supabase/tests/tienda_incognito_local.sql`). Sin la migración las tres vistas funcionan igual: lo que viene del
portal o del link simplemente no llega, y en Cliente incógnito las visitas se anotan a mano.

## Temperaturas (`temperaturas`)

- Equipos en «Equipos»: nombre, tipo (refrigerador 0 a 5 °C, congelador −25 a −18 °C) y, si se quiere, otro rango.
  También a qué área le aparece en el portal (Tienda o todas).
- Dos tomas al día: mañana (antes de las 12:00) y tarde (antes de las 20:00).
- La planilla del mes se puede llenar a mano; lo fuera de rango queda en rojo. Cumplimiento = tomas hechas de las
  que correspondían hasta hoy. «Imprimir» saca la planilla para mostrar en una fiscalización.
- Portal (área del equipo): cuando toca una toma aparece «Anota la temperatura de la mañana/tarde». En los
  congeladores el signo menos se pone solo. Si algo sale fuera de rango, pide anotar qué se hizo.
- Lo enviado llega como registro `temperature` (`portal_reports`) y se pasa a la planilla al abrir la vista o la
  Bandeja. En la Bandeja aparecen lo fuera de rango de hoy y la toma atrasada.
- Datos: `state.fridgeTemps = {area, fridges:[{id,name,kind,min,max}], logs:{fecha:{am|pm:{readings:{id:°C},by,at,note}}}}`.
  Cálculo en `fridges-calc.js`.

## Insumos de la tienda (`insumos`)

- Cada insumo con lo que queda, el mínimo, cuánto se compra normalmente, costo y proveedor. «Usar la lista típica»
  carga una lista para partir.
- Lista de compras: lo que está en el mínimo o bajo él y lo que la tienda avisó (lo que se acabó primero), agrupada
  por proveedor. Se manda por WhatsApp o se copia. «Ya lo compré» suma al stock y cierra el aviso.
- Si la tienda avisó que algo se acabó, para la cuenta vale 0 aunque lo anotado diga otra cosa; si avisó que queda
  poco, vale como mucho el mínimo.
- Portal (Tienda): botón «Se está acabando algo» con «Queda poco» o «Se acabó» por insumo (registro `supply`).
- Datos: `state.supplies = {items:[{id,name,unit,stock,min,buy,cost,supplier}], alerts:[…]}`. Cálculo en
  `supplies-calc.js`.

## Cliente incógnito (`incognito`)

- Checklist editable (preguntas Sí/No, nota de 1 a 5 o texto, por sección); viene uno sugerido de 18 preguntas.
- «Link nuevo»: crea un link de un solo uso (7, 14 o 30 días) para mandar por WhatsApp a alguien de confianza. La
  persona abre `incognito.html?t=…` en el celular, sin cuenta, y responde. La página no muestra el nombre de la
  empresa ni la marca. Lo respondido a medias queda guardado en ese celular hasta enviarlo.
- Nota de la visita: Sí = 1, No = 0, nota de 1 a 5 = 0 a 1; «No aplica» y texto no cuentan. Se ven la última
  visita, la diferencia con la anterior, el promedio del año, lo que salió mal y el mes a mes.
- También se puede «Anotar visita» a mano (por ejemplo, una visita de la distribuidora o una propia).
- Base de datos: `mystery_links` (token de 64 caracteres, formulario congelado al crear, vence, usado, anulado) y
  `mystery_visits` (una por link). Solo administración las lee. La página pública solo puede llamar
  `mystery_form` (devuelve el formulario si el link está abierto, sin datos de la empresa) y `mystery_submit` (una
  sola vez). Máximo 20 links abiertos por empresa.
- Cálculo en `mystery-calc.js`.

## Pruebas

```bash
node src/modules/fridges/fridges-calc.test.js
node src/modules/supplies/supplies-calc.test.js
node src/modules/mystery/mystery-calc.test.js
node herramientas/pruebas-navegador/correr.js frio
```
