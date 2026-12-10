# Información faltante antes de publicar un rol real

El motor funciona con los valores marcados SUPUESTO en `config/prosercom.json`. El rol generado es un **borrador técnico** hasta completar esto. Para cada punto se indica por qué importa.

## A. Por trabajador (contratos)

| Dato | Por qué importa | Supuesto actual |
|---|---|---|
| **Fecha de ingreso** | Define el "año de vigencia del contrato" para los 7 domingos adicionales (art. 38 bis) | 01-01-2027 para todos |
| **Jornada pactada** (horas y días) | Todo exceso sobre lo pactado es hora extra (art. 30). Si alguien tiene ≤ 20 h, queda fuera de los domingos (art. 38 inc. 4 y 38 bis) | 37,5 h efectivas en 5 días |
| **Plazo del contrato** (indefinido, plazo fijo ≤ 30 días) | Los contratos de ≤ 30 días quedan fuera de los 2 domingos al mes y de los 7 adicionales | Indefinido |
| **Cláusula de horario o turnos** | ¿El contrato fija turno rotativo M/T/N o un turno fijo? Cambiar a alguien de un turno fijo a uno rotativo es una modificación del contrato (Dictamen 3.996/52) | Todos rotativos en los 3 turnos |
| **Días libres pactados** | Hay que respetarlos (regla 12) | Ninguno |
| **Pactos escritos vigentes** | Horas extra (art. 32), sábados por domingos 38 bis (máx. 3), compensación del art. 38 inc. 6, promedio 22 bis | Ninguno |
| **Restricciones** (médicas, fuero maternal, trabajo nocturno, estudios) | Pueden prohibir ciertos turnos, como la noche para una trabajadora embarazada (art. 202) | Ninguna |
| **Vacaciones 2027** (15 días hábiles, art. 67) y licencias conocidas | Reducen la capacidad. Con 12 personas sacan entre 0,5 y 1 persona-año | No cargadas |
| ¿Alguien excluido de límite de jornada (art. 22 inc. 2)? | Cambia los límites aplicables | Nadie |

## B. Historial (frontera de períodos)

| Dato | Por qué importa |
|---|---|
| **Rol real de diciembre 2026** (al menos las 2 últimas semanas) | Días consecutivos, descanso entre jornadas, saliente del 31-12 y semana del 28-12 al 03-01. Hoy diciembre se planifica junto con el año solo para controlar la frontera |
| **Domingos libres de 2026 por trabajador y fecha de inicio de su año de contrato** | Saber cuántos de los 7 domingos adicionales lleva cada uno en su año de contrato en curso |
| **Quién tuvo libre cada feriado irrenunciable en 2026** (1-ene, 1-may, 18-sep, 19-sep, 25-dic) | La alternancia "una vez cada dos años". Sin esto el motor deja libre a la mitad en 2027 y marca a la otra mitad como pendiente para 2028 |
| **Festivos trabajados sin compensar** a la fecha | Descansos pendientes que hay que otorgar |

## C. Operación

| Dato | Por qué importa |
|---|---|
| **Dotación mínima real por turno** y si cambia entre días hábiles, fines de semana y festivos | Es la variable que decide cuánta gente se necesita (ver hoja Escenarios) |
| **¿Cómo se cubre la colación hoy?** ¿Se cierra la caja, cubre otro trabajador, cubre el encargado? | Con 1 persona por turno la estación queda sin atención 30 minutos. Para cubrirla siempre (2 por turno todos los días) se necesitan **15 trabajadores** |
| **¿La tienda de conveniencia tiene personal propio?** | Su régimen de feriados irrenunciables puede ser distinto al de pista (Ley 19.973) |
| **¿Hay un encargado o administrador fuera del rol?** | Si cubre colaciones o turnos, cambia la dotación necesaria |
| **Horario real de colación** | Ubica las horas efectivas en el día calendario correcto |
| **Sistema de registro de asistencia** | Debe cumplir la Res. Ex. N° 38/2024 de la DT si es electrónico (art. 33) |

## D. Calendario

- Confirmar los feriados 2027 con el calendario oficial, incluidos feriados regionales de la comuna de la estación y eventuales elecciones (art. 38 N° 7 y Ley 18.700).
- Confirmar el decreto de horario de verano 2027.
