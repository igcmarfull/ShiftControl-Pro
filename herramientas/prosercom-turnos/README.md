# Motor de turnos Prosercom (CP-SAT)

Genera y audita el rol de turnos 24/7 de una estación de servicio con 3 turnos (M 07-15, T 15-23, N 23-07) cumpliendo el Código del Trabajo chileno. Base legal en `docs/BASE_LEGAL.md`.

```
config/prosercom.json         datos de entrada (trabajadores, pactos, historial, escenarios)
motor/calendario.py           feriados por regla legal + aritmética de tiempo con zona horaria
motor/datos.py                carga y precálculo exacto de cada jornada (minutos por día calendario)
motor/modelo.py               modelo CP-SAT: familias de reglas obligatorias + objetivo de preferencias
motor/validador.py            validador INDEPENDIENTE (no usa el modelo; tabla de feriados propia)
motor/analisis.py             cotas analíticas, dotación mínima, diagnóstico de reglas en conflicto, ausencias
motor/excel.py                libro Excel con fórmulas y alertas
motor/salida.py               códigos diarios, colaciones escalonadas, exportación a ShiftControl
ejecutar.py                   corre todo
pruebas/test_validador.py     pruebas de mutación (incumplimientos insertados a propósito)
pruebas/test_excel.py         recalcula el Excel con LibreOffice y lo compara con el validador
```

## Uso

```bash
pip install ortools openpyxl
python3 ejecutar.py --segundos 1200
python3 pruebas/test_validador.py salidas/rol.json
python3 pruebas/test_excel.py salidas/Rol_Prosercom_2027.xlsx salidas/rol.json
```

## Principios

- **Reglas obligatorias vs. preferencias.** Las reglas legales y contractuales son restricciones duras. Las preferencias (equidad, 48 h seguidas, rotación M→T→N, política de 12 h, reforzar turnos de una persona) solo entran en la función objetivo y nunca relajan una regla.
- **Sin solución no hay rol.** Si no existe un rol válido, el motor no inventa uno. Identifica las familias de reglas en conflicto (filtro de eliminación) y busca cuántos trabajadores harían falta, partiendo de una cota analítica.
- **Doble validación.** Cada rol pasa por un validador escrito aparte, que lo recalcula desde los instantes reales. Además, el Excel se recalcula con LibreOffice y se compara.
- **Frontera de períodos.** El horizonte incluye el mes anterior y el siguiente (diciembre 2026 a enero 2028). Las semanas, los días consecutivos y los descansos que cruzan de un mes a otro se controlan igual que el resto.
