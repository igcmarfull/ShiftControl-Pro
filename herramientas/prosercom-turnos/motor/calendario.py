"""Calendario legal chileno y aritmética de tiempo exacta (con cambio de hora).

Los feriados se calculan desde las reglas legales citadas en cada entrada.
DEBEN contrastarse con el calendario oficial antes de publicar un rol: un
feriado nuevo, uno regional o una elección modifican el resultado.
"""
from __future__ import annotations

import datetime as dt
from zoneinfo import ZoneInfo

TZ = ZoneInfo("America/Santiago")

# Ley 19.973 art. 2 (feriados obligatorios e irrenunciables del comercio).
IRRENUNCIABLES = {"01-01": "1 de enero", "05-01": "1 de mayo",
                  "09-18": "18 de septiembre", "09-19": "19 de septiembre",
                  "12-25": "25 de diciembre"}


def _pascua(y: int) -> dt.date:
    """Domingo de Pascua (algoritmo de Meeus/Jones/Butcher)."""
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    mes = (h + l - 7 * m + 114) // 31
    dia = ((h + l - 7 * m + 114) % 31) + 1
    return dt.date(y, mes, dia)


def _traslado_19668(f: dt.date) -> dt.date:
    """Ley 19.668: martes, miércoles o jueves -> lunes de esa semana; viernes -> lunes siguiente."""
    wd = f.weekday()
    if wd in (1, 2, 3):
        return f - dt.timedelta(days=wd)
    if wd == 4:
        return f + dt.timedelta(days=3)
    return f


def _iglesias_20299(y: int) -> dt.date:
    f = dt.date(y, 10, 31)
    if f.weekday() == 2:      # miércoles -> viernes de la misma semana
        return f + dt.timedelta(days=2)
    if f.weekday() == 1:      # martes -> viernes de la semana anterior
        return f - dt.timedelta(days=4)
    return f


# Solsticio de invierno (Ley 21.357). Fechas astronómicas en hora de Chile.
SOLSTICIO = {2026: dt.date(2026, 6, 21), 2027: dt.date(2027, 6, 21), 2028: dt.date(2028, 6, 20)}


def feriados(anio: int) -> dict[dt.date, str]:
    p = _pascua(anio)
    out = {
        dt.date(anio, 1, 1): "Año Nuevo (irrenunciable Ley 19.973)",
        p - dt.timedelta(days=2): "Viernes Santo",
        p - dt.timedelta(days=1): "Sábado Santo",
        dt.date(anio, 5, 1): "Día del Trabajo (art. 35 CT; irrenunciable Ley 19.973)",
        dt.date(anio, 5, 21): "Glorias Navales",
        SOLSTICIO[anio]: "Día Nacional de los Pueblos Indígenas (Ley 21.357)",
        _traslado_19668(dt.date(anio, 6, 29)): "San Pedro y San Pablo (Ley 19.668)",
        dt.date(anio, 7, 16): "Virgen del Carmen (Ley 20.148)",
        dt.date(anio, 8, 15): "Asunción de la Virgen",
        dt.date(anio, 9, 18): "Independencia Nacional (irrenunciable Ley 19.973)",
        dt.date(anio, 9, 19): "Glorias del Ejército (irrenunciable Ley 19.973)",
        _traslado_19668(dt.date(anio, 10, 12)): "Encuentro de Dos Mundos (Ley 19.668)",
        _iglesias_20299(anio): "Iglesias Evangélicas y Protestantes (Ley 20.299)",
        dt.date(anio, 11, 1): "Todos los Santos",
        dt.date(anio, 12, 8): "Inmaculada Concepción",
        dt.date(anio, 12, 25): "Navidad (irrenunciable Ley 19.973)",
    }
    s18 = dt.date(anio, 9, 18)
    if s18.weekday() == 1:                       # art. 35 ter
        out[dt.date(anio, 9, 17)] = "Feriado art. 35 ter CT"
    elif s18.weekday() == 2:
        out[dt.date(anio, 9, 20)] = "Feriado art. 35 ter CT"
    elif s18.weekday() == 5:                     # Ley 20.983
        out[dt.date(anio, 9, 17)] = "Feriado Ley 20.983 (18 y 19 en sábado y domingo)"
    if dt.date(anio, 1, 1).weekday() == 6:       # Ley 20.983
        out[dt.date(anio, 1, 2)] = "Feriado Ley 20.983 (1 de enero en domingo)"
    return out


def es_irrenunciable(f: dt.date) -> str | None:
    return IRRENUNCIABLES.get(f.strftime("%m-%d"))


def local(f: dt.date, hh: int, mm: int = 0) -> dt.datetime:
    """Hora de pared local -> instante con zona. Para horas ambiguas usa la primera ocurrencia."""
    return dt.datetime(f.year, f.month, f.day, hh, mm, tzinfo=TZ)


def inicio_dia(f: dt.date) -> dt.datetime:
    return local(f, 0, 0)


def minutos(a: dt.datetime, b: dt.datetime) -> int:
    """Minutos reales transcurridos (en UTC) entre dos instantes."""
    return int((b.astimezone(dt.timezone.utc) - a.astimezone(dt.timezone.utc)).total_seconds() // 60)


def solape(a0, a1, b0, b1) -> int:
    ini = max(a0.astimezone(dt.timezone.utc), b0.astimezone(dt.timezone.utc))
    fin = min(a1.astimezone(dt.timezone.utc), b1.astimezone(dt.timezone.utc))
    return max(0, int((fin - ini).total_seconds() // 60))
