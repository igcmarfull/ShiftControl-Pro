# Informe del rol de turnos 2027 — Prosercom

## Resultado

- Escenario aplicado: **B** — 2 por turno en días hábiles (colación cubierta); 1 por turno en domingos y festivos.
- Solver: FEASIBLE.
- Auditoría independiente: **0 incumplimientos**, 80 alertas.

| Regla | INCUMPLE | ALERTA | OK | INFO |
|---|---|---|---|---|
| 7 domingos adicionales por año de contrato | 0 | 0 | 12 | 12 |
| Colación cubierta (siempre alguien atendiendo) | 0 | 64 | 0 | 0 |
| Feriado irrenunciable al menos 1 vez cada 2 años | 0 | 16 | 0 | 0 |
| Feriados del generador = tabla manual del validador | 0 | 0 | 1 | 0 |

## Equidad por trabajador

| ID | Mañanas | Tardes | Noches | Total jornadas | Domingos trabajados | Domingos libres |
|---|---|---|---|---|---|---|
| T01 | 81 | 74 | 80 | 235 | 21 | 31 |
| T02 | 80 | 88 | 68 | 236 | 21 | 31 |
| T03 | 78 | 74 | 77 | 229 | 21 | 31 |
| T04 | 82 | 89 | 68 | 239 | 21 | 31 |
| T05 | 80 | 78 | 79 | 237 | 21 | 31 |
| T06 | 82 | 78 | 74 | 234 | 21 | 31 |
| T07 | 79 | 75 | 81 | 235 | 21 | 31 |
| T08 | 82 | 91 | 70 | 243 | 21 | 31 |
| T09 | 82 | 81 | 79 | 242 | 21 | 31 |
| T10 | 78 | 84 | 79 | 241 | 21 | 31 |
| T11 | 81 | 78 | 81 | 240 | 21 | 31 |
| T12 | 82 | 82 | 76 | 240 | 21 | 31 |

Turnos con una sola persona (colación sin cobertura): **64** de 1095.

## Escenarios de dotación

| Esc. | Descripción | Hábil M/T/N | Dom-fest M/T/N | Cota analítica | Con 12 | Reglas en conflicto con 12 | Mínimo verificado |
|---|---|---|---|---|---|---|---|
| A | 1 persona por turno todos los días (la colación deja el turno sin atención) | 1/1/1 | 1/1/1 | 8 | OPTIMAL | — | 12 |
| B | 2 por turno en días hábiles (colación cubierta); 1 por turno en domingos y festivos | 2/2/2 | 1/1/1 | 10 | OPTIMAL | — | 12 |
| C | 2 por turno todos los días (colación siempre cubierta) | 2/2/2 | 2/2/2 | 15 | INFEASIBLE | DOMINGOS_38BIS; COBERTURA; DESCANSO_ENTRE_JORNADAS | 15 |
| D | 2 en mañana y tarde, 1 en noche, todos los días | 2/2/1 | 2/2/1 | 13 | INFEASIBLE | DOMINGOS_38BIS; COBERTURA; DESCANSO_ENTRE_JORNADAS | 13 |
| E | 3 por turno todos los días (2 presentes siempre, colación cubierta) | 3/3/3 | 3/3/3 | 23 | INFEASIBLE | COBERTURA; HORAS_SEMANALES | 23 |

## Ausencias simultáneas (un mes completo)

| Mes | Ausentes | N° | Turnos bajo el mínimo |
|---|---|---|---|
| 2027-02 | T08 | 1 | 0 de 84 (FEASIBLE) |
| 2027-02 | T09 | 1 | 0 de 84 (FEASIBLE) |
| 2027-02 | T08, T12 | 2 | 2 de 84 (FEASIBLE) |
| 2027-02 | T09, T10 | 2 | 2 de 84 (FEASIBLE) |
| 2027-02 | T03, T04, T09 | 3 | 3 de 84 (FEASIBLE) |
| 2027-02 | T08, T10, T11 | 3 | 3 de 84 (FEASIBLE) |
| 2027-09 | T02 | 1 | 0 de 90 (FEASIBLE) |
| 2027-09 | T03 | 1 | 0 de 90 (FEASIBLE) |
| 2027-09 | T02, T03 | 2 | 0 de 90 (FEASIBLE) |
| 2027-09 | T05, T08 | 2 | 0 de 90 (FEASIBLE) |
| 2027-09 | T01, T09, T11 | 3 | 2 de 90 (FEASIBLE) |
| 2027-09 | T07, T08, T10 | 3 | 3 de 90 (FEASIBLE) |
