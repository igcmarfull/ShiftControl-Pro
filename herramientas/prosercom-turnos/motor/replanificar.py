"""Replanificación a mitad de año.

Se toma lo que realmente se trabajó hasta el día anterior a la fecha de corte, se deja fijo, y se vuelve a
optimizar desde el corte hasta el fin del horizonte. Las reglas anuales (domingos del art. 38 bis,
irrenunciables, equidad) siguen contando el año completo, así que el futuro compensa lo que el pasado
dejó pendiente. Lo ya ocurrido no se corrige (no se puede): si tuvo incumplimientos, la auditoría los
informa como «ocurridos».
"""
from __future__ import annotations

import csv
import datetime as dt
import json
import os

from .datos import TURNOS, Problema

# Códigos aceptados en el registro real.
AUSENCIA = {"A", "LIC", "LICENCIA", "VAC", "VACACIONES", "PER", "PERMISO", "AUSENTE", "AUSENCIA", "X", "V", "P"}
LIBRE = {"L", "LIBRE", "S", "SALIENTE", "-", ""}
# ShiftControl Pro: A = noche fechada el día en que TERMINA; B = mañana; C = tarde.
SHIFTCONTROL = {"B": ("M", 0), "C": ("T", 0), "A": ("N", -1)}


class ErrorDatos(ValueError):
    pass


def leer_registro_real(ruta: str) -> list[dict]:
    """Devuelve [{id, fecha, turno}] con turno en M/T/N/L/A.

    Formatos aceptados:
      · JSON  [{"id": "T01", "fecha": "2027-03-04", "turno": "M"}, ...]
      · CSV   con encabezado id,fecha,turno
      · JSON exportado de ShiftControl Pro: [{"employeeId", "date", "code"}] con A/B/C
        (A se fecha el día en que termina la noche: se traslada al día en que empieza).
    """
    if ruta.lower().endswith(".csv"):
        with open(ruta, encoding="utf-8-sig", newline="") as fh:
            filas = list(csv.DictReader(fh))
    else:
        with open(ruta, encoding="utf-8") as fh:
            filas = json.load(fh)
        if isinstance(filas, dict):
            filas = filas.get("plans") or filas.get("registros") or []
    out = []
    for k, f in enumerate(filas, start=1):
        if "employeeId" in f:
            tid, fecha, cod = f["employeeId"], dt.date.fromisoformat(f["date"]), str(f.get("code", "")).strip()
            if cod.upper() in SHIFTCONTROL:
                turno, desfase = SHIFTCONTROL[cod.upper()]
                fecha += dt.timedelta(days=desfase)
            elif cod.upper() == "D":
                turno = "L*"           # D = descanso en ShiftControl (ver abajo)
            elif cod.upper() in ("L", "V", "P", "X") or cod.upper() in AUSENCIA:
                turno = "A"            # en ShiftControl L = licencia, V = vacaciones, P = permiso, X = ausencia
            else:
                turno = cod
        else:
            try:
                tid, fecha, turno = f["id"], dt.date.fromisoformat(str(f["fecha"]).strip()), str(f["turno"])
            except (KeyError, ValueError) as e:
                raise ErrorDatos(f"Registro {k}: se esperaba id, fecha (AAAA-MM-DD) y turno ({e})") from e
        t = turno.strip().upper()
        if t == "L*":
            out.append({"id": str(tid).strip(), "fecha": fecha, "turno": "L", "_d": True})
            continue
        if t in TURNOS:
            norm = t
        elif t in AUSENCIA:
            norm = "A"
        elif t in LIBRE:
            norm = "L"
        else:
            raise ErrorDatos(f"Registro {k} ({tid} {fecha}): turno «{turno}» no reconocido (use M, T, N, L o A)")
        out.append({"id": str(tid).strip(), "fecha": fecha, "turno": norm})
    # En ShiftControl el día en que se ENTRA a la noche figura como D (la noche se anota como A al día
    # siguiente): ese D no contradice la noche que empieza ese mismo día.
    noches = {(r["id"], r["fecha"]) for r in out if r["turno"] == "N"}
    return [{k: v for k, v in r.items() if k != "_d"} for r in out
            if not (r.get("_d") and (r["id"], r["fecha"]) in noches)]


def preparar(P: Problema, desde: dt.date, rol_previo: dict, registro: list[dict]):
    """Construye las fijaciones del pasado y aplica las ausencias del registro.

    Prioridad para cada día anterior al corte: registro real > historial del mes previo (config) > rol previo.
    Ausencias (A) futuras del registro se cargan como ausencias programadas (licencias, vacaciones).
    Devuelve (corte, fijar, ausencias_extra, avisos).
    """
    if desde not in P.idx:
        raise ErrorDatos(f"La fecha de corte {desde} está fuera del horizonte {P.dias[0]}..{P.dias[-1]}")
    ids = {t.id: w for w, t in enumerate(P.trabajadores)}
    corte = P.idx[desde]
    avisos = []
    real: dict[tuple[str, dt.date], str] = {}
    aus_extra: dict[str, set[dt.date]] = {t.id: set() for t in P.trabajadores}
    for r in registro:
        if r["id"] not in ids:
            raise ErrorDatos(f"Trabajador «{r['id']}» del registro no existe en la configuración")
        if r["fecha"] not in P.idx:
            avisos.append(f"Se ignora {r['id']} {r['fecha']}: fuera del horizonte")
            continue
        if r["fecha"] >= desde:
            if r["turno"] == "A":
                aus_extra[r["id"]].add(r["fecha"])
                continue
            raise ErrorDatos(f"{r['id']} {r['fecha']}: el registro real solo puede traer turnos ANTERIORES al corte "
                             f"({desde}); para el futuro solo se aceptan ausencias (A)")
        clave = (r["id"], r["fecha"])
        if clave in real and real[clave] != r["turno"]:
            raise ErrorDatos(f"{r['id']} {r['fecha']}: dos registros distintos ({real[clave]} y {r['turno']})")
        real[clave] = r["turno"]
        if r["turno"] == "A":
            aus_extra[r["id"]].add(r["fecha"])

    for t in P.trabajadores:
        t.ausencias |= aus_extra[t.id]

    fijar = {}
    origen = {"real": 0, "historial": 0, "plan_previo": 0}
    for t in P.trabajadores:
        w = ids[t.id]
        for i in range(corte):
            d = P.dias[i]
            if (t.id, d) in real:
                cod, o = real[t.id, d], "real"
            elif (t.id, d) in P.historial:
                cod, o = P.historial[t.id, d], "historial"
            else:
                cod, o = rol_previo.get((t.id, d), "L"), "plan_previo"
            origen[o] += 1
            for s in TURNOS:
                fijar[w, i, s] = 1 if cod == s else 0
    dias_pasados = corte * len(P.trabajadores)
    if origen["plan_previo"]:
        avisos.append(f"{origen['plan_previo']} de {dias_pasados} días-trabajador anteriores al corte no vienen en el "
                      "registro real: se asume que se trabajaron tal como estaban planificados")
    return corte, fijar, aus_extra, avisos, origen


def cambios(P: Problema, desde: dt.date, previo: dict, nuevo: dict) -> list[dict]:
    """Diferencias entre el rol vigente y el replanificado, desde el corte."""
    out = []
    for t in P.trabajadores:
        for d in P.dias:
            if d < desde:
                continue
            a, b = previo.get((t.id, d), "L"), nuevo.get((t.id, d), "L")
            if a != b:
                out.append({"id": t.id, "fecha": d.isoformat(), "antes": a, "despues": b})
    return out


def leer_rol(ruta: str) -> dict:
    with open(ruta, encoding="utf-8") as fh:
        return {(x["id"], dt.date.fromisoformat(x["fecha"])): x["turno"] for x in json.load(fh)}


def carpeta_por_defecto(base: str, desde: dt.date) -> str:
    return os.path.join(base, "salidas", f"replan_{desde.isoformat()}")
