"""Códigos diarios del rol, colaciones escalonadas y exportación compatible con ShiftControl Pro."""
from __future__ import annotations

import datetime as dt
import json

from .datos import TURNOS


def codigo_dia(rol, tid, d, ausencias=frozenset()) -> str:
    """M/T/N = jornada que empieza ese día; S = saliente (termina una noche y no empieza otra); L = libre; A = ausencia."""
    s = rol.get((tid, d))
    if s:
        return s
    if rol.get((tid, d - dt.timedelta(days=1))) == "N":
        return "S"
    if d in ausencias:
        return "A"
    return "L"


def asignar_colaciones(rol, cfg) -> dict[tuple[str, dt.date], int]:
    """Escalona la colación de quienes comparten turno: cada uno en una ventana distinta."""
    grupos: dict[tuple[dt.date, str], list[str]] = {}
    for (tid, d), s in rol.items():
        grupos.setdefault((d, s), []).append(tid)
    out = {}
    for (d, s), ids in grupos.items():
        ventanas = cfg["colacion_ventanas"][s]
        for k, tid in enumerate(sorted(ids)):
            out[tid, d] = ventanas[k % len(ventanas)]
    return out


# ShiftControl Pro: A = 23:00-07:00 fechado el día en que TERMINA; B = 07:00-15:00; C = 15:00-23:00.
MAPA_SHIFTCONTROL = {"M": ("B", 0), "T": ("C", 0), "N": ("A", 1)}


def exportar_shiftcontrol(rol, desde: dt.date, hasta: dt.date) -> list[dict]:
    planes = []
    for (tid, d), s in sorted(rol.items(), key=lambda kv: (kv[0][1], kv[0][0])):
        code, desfase = MAPA_SHIFTCONTROL[s]
        fecha = d + dt.timedelta(days=desfase)
        if desde <= fecha <= hasta:
            planes.append({"employeeId": tid, "date": fecha.isoformat(), "code": code,
                           "origen": "motor-turnos", "inicio_real": f"{d.isoformat()} {s}"})
    return planes


def guardar_json(ruta, obj):
    with open(ruta, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, indent=1, default=str)
