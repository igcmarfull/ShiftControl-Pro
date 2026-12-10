"""Pruebas del modo replanificar.

Uso: python3 pruebas/test_replanificar.py salidas/rol.json salidas/replan_2027-04-01 datos/ejemplo_registro_real.csv

1. Lectura del registro real: CSV, JSON propio y JSON de ShiftControl (A = noche fechada el día en que termina).
2. Errores de datos: turnos futuros, trabajadores inexistentes, registros contradictorios.
3. Sobre una replanificación ya ejecutada: lo anterior al corte coincide con el registro real y, donde no hay
   registro, con el rol vigente; las ausencias se respetan; el validador independiente no encuentra
   incumplimientos desde el corte; cambios.json coincide con la diferencia real entre ambos roles.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import sys
import tempfile

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE)

from motor import replanificar as R  # noqa: E402
from motor.datos import cargar  # noqa: E402
from motor.salida import asignar_colaciones  # noqa: E402
from motor.validador import Validador  # noqa: E402

CFG = os.path.join(BASE, "config", "prosercom.json")
fallas = []


def caso(nombre, ok, detalle=""):
    print(("PASA " if ok else "FALLA"), nombre, detalle)
    if not ok:
        fallas.append(nombre)


def temporal(texto, ext):
    f = tempfile.NamedTemporaryFile("w", suffix=ext, delete=False, encoding="utf-8")
    f.write(texto)
    f.close()
    return f.name


def lectura():
    r = R.leer_registro_real(temporal("id,fecha,turno\nT01,2027-03-02,m\nT02,2027-03-02,Licencia\nT03,2027-03-02,L\n", ".csv"))
    caso("CSV normaliza códigos", [x["turno"] for x in r] == ["M", "A", "L"])
    sc = json.dumps([{"employeeId": "T01", "date": "2027-03-05", "code": "A"},
                     {"employeeId": "T02", "date": "2027-03-05", "code": "B"},
                     {"employeeId": "T03", "date": "2027-03-05", "code": "Vacaciones"}])
    r = R.leer_registro_real(temporal(sc, ".json"))
    caso("ShiftControl: A del 5 = noche que empieza el 4", (r[0]["fecha"], r[0]["turno"]) == (dt.date(2027, 3, 4), "N"))
    caso("ShiftControl: B = mañana; Vacaciones = ausencia", (r[1]["turno"], r[2]["turno"]) == ("M", "A"))
    sc = json.dumps({"formato": "prosercom-rol/1", "plans": [{"employeeId": "T01", "date": "2027-03-05", "code": "D"},
                                                             {"employeeId": "T02", "date": "2027-03-05", "code": "L"}]})
    r = R.leer_registro_real(temporal(sc, ".json"))
    caso("ShiftControl: D = descanso; L = licencia (no libre)", [x["turno"] for x in r] == ["L", "A"])
    # el paquete exportado completo debe volver a leerse sin contradicciones (D del día en que entra a la noche)
    paquete = os.path.join(BASE, "salidas", "shiftcontrol_plans.json")
    if os.path.exists(paquete):
        r = R.leer_registro_real(paquete)
        claves = [(x["id"], x["fecha"]) for x in r]
        caso("paquete exportado se relee sin días duplicados", len(claves) == len(set(claves)), f"({len(r)} registros)")
        rol = R.leer_rol(os.path.join(BASE, "salidas", "rol.json"))
        noches_ok = all(rol.get((x["id"], x["fecha"])) == x["turno"] for x in r if x["turno"] in ("M", "T", "N")
                        and dt.date(2027, 1, 1) <= x["fecha"])
        caso("paquete exportado se relee igual al rol (M/T/N)", noches_ok)
    try:
        R.leer_registro_real(temporal("id,fecha,turno\nT01,2027-03-02,Q\n", ".csv"))
        caso("código desconocido se rechaza", False)
    except R.ErrorDatos:
        caso("código desconocido se rechaza", True)


def errores(previo):
    desde = dt.date(2027, 4, 1)
    for nombre, reg in [
        ("turno futuro se rechaza", [{"id": "T01", "fecha": dt.date(2027, 4, 3), "turno": "M"}]),
        ("trabajador inexistente se rechaza", [{"id": "T99", "fecha": dt.date(2027, 3, 3), "turno": "M"}]),
        ("registros contradictorios se rechazan", [{"id": "T01", "fecha": dt.date(2027, 3, 3), "turno": "M"},
                                                   {"id": "T01", "fecha": dt.date(2027, 3, 3), "turno": "T"}]),
    ]:
        try:
            R.preparar(cargar(CFG), desde, previo, reg)
            caso(nombre, False)
        except R.ErrorDatos as e:
            caso(nombre, True, f"({e})")
    P = cargar(CFG)
    _, _, aus, _, _ = R.preparar(P, desde, previo, [{"id": "T05", "fecha": dt.date(2027, 5, 10), "turno": "A"}])
    caso("ausencia futura queda programada", dt.date(2027, 5, 10) in aus["T05"] and
         dt.date(2027, 5, 10) in next(t for t in P.trabajadores if t.id == "T05").ausencias)


def resultado(previo, carpeta, ruta_real):
    res = json.load(open(os.path.join(carpeta, "resultado.json"), encoding="utf-8"))
    desde = dt.date.fromisoformat(res["desde"])
    nuevo = R.leer_rol(os.path.join(carpeta, "rol.json"))
    reg = R.leer_registro_real(ruta_real)
    real = {(x["id"], x["fecha"]): x["turno"] for x in reg}
    P = cargar(CFG)
    _, _, aus, _, _ = R.preparar(P, desde, previo, reg)
    malos = []
    for t in P.trabajadores:
        for d in P.dias:
            if d >= desde:
                continue
            esperado = real.get((t.id, d))
            esperado = (None if esperado in ("A", "L") else esperado) if esperado else previo.get((t.id, d))
            if nuevo.get((t.id, d)) != esperado:
                malos.append((t.id, str(d), esperado, nuevo.get((t.id, d))))
    caso("pasado = registro real o rol vigente", not malos, str(malos[:5]))
    trabaja_ausente = [(t.id, str(d)) for t in P.trabajadores for d in aus[t.id] if d >= desde and
                       (nuevo.get((t.id, d)) or nuevo.get((t.id, d - dt.timedelta(days=1))) == "N")]
    caso("nadie trabaja durante su ausencia", not trabaja_ausente, str(trabaja_ausente[:5]))

    cfg = json.load(open(CFG, encoding="utf-8"))
    trab = []
    for t in cfg["trabajadores"]:
        tc = {**cfg["trabajadores_por_defecto"], **t}
        tc["ausencias"] = list(tc.get("ausencias", [])) + [{"desde": d.isoformat(), "hasta": d.isoformat()} for d in aus[tc["id"]]]
        trab.append(tc)
    hall = Validador(P.cfg, trab, nuevo, asignar_colaciones(nuevo, P.cfg), P.escenario, P.dias, P.anio, P.feriados).validar()
    fut = [h for h in hall if h["estado"] == "INCUMPLE" and str(h["fecha"]).split("..")[0] >= desde.isoformat()]
    caso("validador independiente: 0 incumplimientos desde el corte", not fut, str(fut[:3]))
    dif = R.cambios(P, desde, previo, nuevo)
    guardado = json.load(open(os.path.join(carpeta, "cambios.json"), encoding="utf-8"))
    caso("cambios.json coincide con la diferencia real", dif == guardado, f"({len(dif)} cambios)")


def main():
    previo = R.leer_rol(sys.argv[1])
    lectura()
    errores(previo)
    if len(sys.argv) > 3:
        resultado(previo, sys.argv[2], sys.argv[3])
    print("RESULTADO:", "todas las pruebas pasan" if not fallas else f"{len(fallas)} falla(s): {fallas}")
    return 1 if fallas else 0


if __name__ == "__main__":
    sys.exit(main())
