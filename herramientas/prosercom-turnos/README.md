# Motor de turnos Prosercom (CP-SAT)

Genera y audita el rol de turnos 24/7 de una estación de servicio con 3 turnos (M 07-15, T 15-23, N 23-07) cumpliendo el Código del Trabajo chileno. Base legal en `docs/BASE_LEGAL.md`.

```
config/prosercom.json         datos de entrada (trabajadores, pactos, historial, escenarios)
motor/calendario.py           feriados por regla legal + aritmética de tiempo con zona horaria
motor/datos.py                carga y precálculo exacto de cada jornada (minutos por día calendario)
motor/modelo.py               modelo CP-SAT: familias de reglas obligatorias + objetivo de preferencias
motor/validador.py            validador INDEPENDIENTE (no usa el modelo; tabla de feriados propia)
motor/analisis.py             cotas analíticas, dotación mínima, diagnóstico de reglas en conflicto, ausencias
motor/excel.py                libro Excel con fórmulas y alertas (colores de la marca Prosercom)
motor/vista.py                vista web del rol con la estética de la aplicación (un solo HTML)
motor/salida.py               códigos diarios, colaciones escalonadas, exportación a ShiftControl
motor/replanificar.py         lectura del registro real y fijación de lo ya trabajado
ejecutar.py                   plan anual completo
replanificar.py               replanifica desde una fecha de corte
datos/ejemplo_registro_real.csv  ejemplo de registro real (licencia ya ocurrida + vacaciones futuras)
pruebas/test_validador.py     pruebas de mutación (incumplimientos insertados a propósito)
pruebas/test_excel.py         recalcula el Excel con LibreOffice y lo compara con el validador
pruebas/test_replanificar.py  pruebas del modo replanificar
```

## Uso

```bash
pip install ortools openpyxl
python3 ejecutar.py --segundos 1200
python3 pruebas/test_validador.py salidas/rol.json
python3 pruebas/test_excel.py salidas/Rol_Prosercom_2027.xlsx salidas/rol.json
```

El plan anual deja en `salidas/` el Excel, la vista web `Rol_Prosercom_2027.html` (se abre con doble clic:
mes a mes, tema claro u oscuro, botón para imprimir), `rol.json` y `shiftcontrol_plans.json`.

## Replanificar durante el año

El plan se calcula para el año completo, porque varias reglas se cuentan por año: los 7 domingos del
art. 38 bis, los irrenunciables cada dos años y el reparto parejo. Cuando la realidad se aparta del plan
(licencias, cambios de turno, vacaciones, renuncias), se replanifica desde una fecha:

```bash
python3 replanificar.py --desde 2027-04-01 --real datos/registro_real.csv
python3 pruebas/test_replanificar.py salidas/rol.json salidas/replan_2027-04-01 datos/registro_real.csv
```

- `--real` trae lo realmente trabajado antes del corte: CSV `id,fecha,turno` (M, T, N, L o A = ausencia),
  el mismo formato en JSON, o el JSON de `plans` de ShiftControl (A/B/C; la noche A se fecha el día en
  que termina y se traslada sola). Lo que no venga en el registro se asume trabajado según el rol vigente.
  También acepta ausencias futuras ya conocidas (A): licencias o vacaciones programadas.
- Lo anterior al corte queda fijo. Si tuvo incumplimientos, la auditoría los informa como «ocurridos»:
  no se pueden corregir, pero no bloquean el plan nuevo.
- Las reglas que cruzan el corte se siguen exigiendo. Por ejemplo, si a alguien le faltan domingos libres
  del art. 38 bis, el plan nuevo se los da.
- Se minimizan los cambios respecto del rol vigente, sobre todo en las dos primeras semanas.
  `cambios.json` lista cada día que cambió, y la vista web los marca con un punto azul.
- Si con lo ya trabajado no existe un rol que cumpla, no se genera rol: se informan las reglas en conflicto.
- El resultado queda en `salidas/replan_<fecha>/`. Para replanificar de nuevo más adelante, use ese
  `rol.json` como `--previo`.

## Principios

- **Reglas obligatorias vs. preferencias.** Las reglas legales y contractuales son restricciones duras. Las preferencias (equidad, 48 h seguidas, rotación M→T→N, política de 12 h, reforzar turnos de una persona) solo entran en la función objetivo y nunca relajan una regla.
- **Sin solución no hay rol.** Si no existe un rol válido, el motor no inventa uno. Identifica las familias de reglas en conflicto (filtro de eliminación) y busca cuántos trabajadores harían falta, partiendo de una cota analítica.
- **Doble validación.** Cada rol pasa por un validador escrito aparte, que lo recalcula desde los instantes reales. Además, el Excel se recalcula con LibreOffice y se compara.
- **Frontera de períodos.** El horizonte incluye el mes anterior y el siguiente (diciembre 2026 a enero 2028). Las semanas, los días consecutivos y los descansos que cruzan de un mes a otro se controlan igual que el resto.
