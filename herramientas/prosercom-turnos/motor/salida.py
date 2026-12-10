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


# ShiftControl Pro: A = 23:00-07:00 fechado el día en que TERMINA; B = 07:00-15:00; C = 15:00-23:00; D = descanso.
MAPA_SHIFTCONTROL = {"M": ("B", 0), "T": ("C", 0), "N": ("A", 1)}
FORMATO_PAQUETE = "prosercom-rol/1"


def codigo_shiftcontrol(rol, tid, d, ausencias=frozenset()) -> str | None:
    """Código del día en la Planificación de ShiftControl (o None si es ausencia: no se escribe nada)."""
    if rol.get((tid, d - dt.timedelta(days=1))) == "N":
        return "A"
    s = rol.get((tid, d))
    if s in ("M", "T"):
        return MAPA_SHIFTCONTROL[s][0]
    if d in ausencias:
        return None
    return "D"


def exportar_shiftcontrol(rol, desde: dt.date, hasta: dt.date, trabajadores=None) -> list[dict]:
    """Un registro por trabajador y día del rango, con el código que usa la Planificación de ShiftControl.
    Los días sin jornada van como D (descanso), igual que los patrones de la aplicación; los días de ausencia
    no se escriben, para no pisar licencias, vacaciones o permisos registrados en la aplicación."""
    if trabajadores is None:
        ids = sorted({tid for tid, _ in rol})
        aus = {tid: frozenset() for tid in ids}
    else:
        ids = [t.id for t in trabajadores]
        aus = {t.id: frozenset(t.ausencias) for t in trabajadores}
    planes = []
    d = desde
    while d <= hasta:
        for tid in ids:
            code = codigo_shiftcontrol(rol, tid, d, aus[tid])
            if code:
                planes.append({"employeeId": tid, "date": d.isoformat(), "code": code})
        d += dt.timedelta(days=1)
    return planes


def paquete_shiftcontrol(P, rol, desde: dt.date, hasta: dt.date, hallazgos, origen: str,
                         corte: dt.date | None = None) -> dict:
    """Archivo que importa ShiftControl (Planificación → Importar rol)."""
    def cuenta(estado, momento=None):
        return sum(1 for h in hallazgos if h["estado"] == estado and (momento is None or h.get("momento", "plan") == momento))
    return {
        "formato": FORMATO_PAQUETE,
        "empresa": P.cfg.get("empresa", ""),
        "origen": origen,
        "generado": dt.datetime.now().replace(microsecond=0).isoformat(),
        "desde": desde.isoformat(),
        "hasta": hasta.isoformat(),
        "corte": corte.isoformat() if corte else None,
        "trabajadores": [{"id": t.id, "nombre": t.nombre} for t in P.trabajadores],
        "auditoria": {
            "incumplimientos": cuenta("INCUMPLE", "plan"),
            "incumplimientos_ocurridos": cuenta("INCUMPLE", "ocurrido"),
            "alertas": cuenta("ALERTA"),
            "reglas_verificadas": sorted({h["regla"] for h in hallazgos}),
        },
        "plans": exportar_shiftcontrol(rol, desde, hasta, P.trabajadores),
    }


def guardar_json(ruta, obj):
    with open(ruta, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, indent=1, default=str)
