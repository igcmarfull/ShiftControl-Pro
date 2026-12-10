"""Recalcula el Excel con LibreOffice y compara sus fórmulas con el validador Python (tercer control).
Uso: python3 pruebas/test_excel.py salidas/Rol_Prosercom_2027.xlsx salidas/rol.json"""
import datetime as dt
import json
import os
import subprocess
import sys
import tempfile

from openpyxl import load_workbook

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE)
from motor.datos import cargar  # noqa: E402
from motor.salida import asignar_colaciones  # noqa: E402
from motor.validador import Validador  # noqa: E402


def recalcular(xlsx):
    out = tempfile.mkdtemp(prefix="recalculo_excel_")   # fuera del proyecto, para no ensuciar salidas/
    subprocess.run(["soffice", "--headless", "--calc", "--convert-to", "xlsx", "--outdir", out, xlsx],
                   check=True, capture_output=True, timeout=600)
    return os.path.join(out, os.path.basename(xlsx))


def main(xlsx, ruta_rol):
    cfg_path = os.path.join(BASE, "config", "prosercom.json")
    cfg = json.load(open(cfg_path, encoding="utf-8"))
    P = cargar(cfg_path)
    rol = {(r["id"], dt.date.fromisoformat(r["fecha"])): r["turno"] for r in json.load(open(ruta_rol, encoding="utf-8"))}
    trab = [{**cfg["trabajadores_por_defecto"], **t} for t in cfg["trabajadores"]]
    V = Validador(P.cfg, trab, rol, asignar_colaciones(rol, P.cfg), P.escenario, P.dias, P.anio, P.feriados)
    V.validar()
    wb = load_workbook(recalcular(xlsx), data_only=True)
    fallas = 0

    # horas semanales
    hs = wb["Horas_Semanales"]
    semanas = {}
    c = 4
    while hs.cell(3, c).value is not None:
        v = hs.cell(3, c).value
        semanas[c] = (v.date() if isinstance(v, dt.datetime) else v)
        c += 1
    dif = 0
    comp = 0
    for w, t in enumerate(trab):
        for col, lun in semanas.items():
            if lun < P.dias[0] or lun + dt.timedelta(days=6) > P.dias[-1]:
                continue   # semana parcial en el borde del horizonte
            xl = hs.cell(4 + w, col).value or 0
            py = sum(V.efe.get((t["id"], lun + dt.timedelta(days=k)), 0) for k in range(7)) / 60
            comp += 1
            if abs(xl - py) > 1e-6:
                dif += 1
                if dif <= 5:
                    print("   diferencia horas", t["id"], lun, xl, py)
    print(f"{'PASA ' if not dif else 'FALLA'} horas semanales Excel = validador ({comp} celdas, {dif} diferencias)")
    fallas += dif > 0

    # domingos libres por mes
    do = wb["Domingos"]
    dif = comp = 0
    c = 4
    while isinstance(do.cell(3, c).value, str) and do.cell(3, c).value[:2] == "20":
        y, m = map(int, do.cell(3, c).value.split("-"))
        for w, t in enumerate(trab):
            xl = do.cell(4 + w, c).value
            py = sum(1 for d in P.dias if d.year == y and d.month == m and d.weekday() == 6 and not V.trabaja(t["id"], d))
            comp += 1
            if xl != py:
                dif += 1
                print("   diferencia domingos", t["id"], y, m, xl, py)
        c += 1
    print(f"{'PASA ' if not dif else 'FALLA'} domingos libres por mes Excel = validador ({comp} celdas, {dif} diferencias)")
    fallas += dif > 0

    # alertas en Excel: negativos en descanso semanal, >pactada en horas, <2 domingos
    ds = wb["Descanso_Semanal"]
    neg = sum(1 for row in ds.iter_rows(min_row=4, max_row=3 + len(trab), min_col=4)
              for x in row if isinstance(x.value, (int, float)) and x.value < 0)
    print(f"{'PASA ' if not neg else 'FALLA'} descanso semanal en Excel sin negativos ({neg})")
    fallas += neg > 0
    jo = wb["Jornadas"]
    malos = 0
    r = 5
    while jo.cell(r, 1).value:
        gap, prev = jo.cell(r, 9).value, jo.cell(r - 1, 8).value
        if isinstance(gap, (int, float)) and gap < prev - 1e-9:
            malos += 1
        r += 1
    print(f"{'PASA ' if not malos else 'FALLA'} descanso entre jornadas en Excel >= jornada anterior ({r - 4} jornadas, {malos} bajo el mínimo)")
    fallas += malos > 0
    print("RESULTADO:", "Excel coherente con el validador" if not fallas else f"{fallas} control(es) fallan")
    return 1 if fallas else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2]))
