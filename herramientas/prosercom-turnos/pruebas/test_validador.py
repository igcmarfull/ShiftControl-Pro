"""Pruebas de mutación: se introduce a propósito un incumplimiento en un rol válido y se exige que el
validador independiente lo detecte. Uso: python3 pruebas/test_validador.py salidas/rol.json"""
import datetime as dt
import json
import os
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE)
from motor.datos import cargar  # noqa: E402
from motor.salida import asignar_colaciones  # noqa: E402
from motor.validador import Validador  # noqa: E402

D = dt.date.fromisoformat
CFG = os.path.join(BASE, "config", "prosercom.json")


def validar(P, cfg, rol):
    trab = [{**cfg["trabajadores_por_defecto"], **t} for t in cfg["trabajadores"]]
    V = Validador(P.cfg, trab, rol, asignar_colaciones(rol, P.cfg), P.escenario, P.dias, P.anio, P.feriados)
    return V.validar(), V


def incumple(h, regla):
    return [x for x in h if x["regla"] == regla and x["estado"] == "INCUMPLE"]


def main(ruta_rol):
    cfg = json.load(open(CFG, encoding="utf-8"))
    P = cargar(CFG)
    base = {(r["id"], D(r["fecha"])): r["turno"] for r in json.load(open(ruta_rol, encoding="utf-8"))}
    ids = sorted({k[0] for k in base})
    fallas = 0

    def caso(nombre, rol, regla, debe=True):
        nonlocal fallas
        h, _ = validar(P, cfg, rol)
        n = len(incumple(h, regla))
        ok = (n > 0) if debe else (n == 0)
        fallas += 0 if ok else 1
        print(f"{'PASA ' if ok else 'FALLA'} {nombre}: {n} hallazgo(s) INCUMPLE en «{regla}»")

    h, _ = validar(P, cfg, base)
    tot = sum(1 for x in h if x["estado"] == "INCUMPLE")
    print(f"{'PASA ' if tot == 0 else 'FALLA'} rol base sin incumplimientos ({tot})")
    fallas += tot > 0

    def buscar(pred):
        for (tid, d), s in sorted(base.items(), key=lambda kv: kv[0][1]):
            if d.year == 2027 and pred(tid, d, s):
                return tid, d
        raise RuntimeError("sin candidato")

    # 1. noche seguida de mañana
    tid, d = buscar(lambda t, d, s: s == "N")
    r = dict(base); r[tid, d + dt.timedelta(days=1)] = "M"
    caso("N -> M al día siguiente", r, "Descanso entre jornadas >= jornada anterior")
    # 2. noche seguida de tarde (14 h en un día calendario)
    r = dict(base); r[tid, d + dt.timedelta(days=1)] = "T"
    caso("N -> T al día siguiente", r, "Máx. 10 h ordinarias por día")
    # 3. sexta jornada en la semana -> horas extra no pactadas
    lun = D("2027-03-08")
    t0 = ids[0]
    r = {k: v for k, v in base.items() if not (k[0] == t0 and lun - dt.timedelta(days=1) <= k[1] < lun + dt.timedelta(days=8))}
    for k in range(6):
        r[t0, lun + dt.timedelta(days=k)] = "M"
    caso("6 mañanas en una semana", r, "Sin horas extraordinarias no pactadas")
    # 4. siete días seguidos
    r = {k: v for k, v in base.items() if not (k[0] == t0 and lun - dt.timedelta(days=1) <= k[1] < lun + dt.timedelta(days=10))}
    for k in range(7):
        r[t0, lun + dt.timedelta(days=k)] = "M" if k % 2 == 0 else "T"
    caso("7 días seguidos", r, "Máx. 6 días consecutivos")
    # 5. noche del sábado "come" el domingo libre (el saliente NO es día libre)
    mes = [D(f"2027-05-{k:02d}") for k in range(1, 32)]
    doms = [x for x in mes if x.weekday() == 6]
    for t in ids:
        libres = [x for x in doms if (t, x) not in base and base.get((t, x - dt.timedelta(days=1))) != "N"]
        if len(libres) == 2:
            r = dict(base)
            sab = libres[0] - dt.timedelta(days=1)
            r[t, sab] = "N"
            r.pop((t, libres[0] - dt.timedelta(days=2)), None)   # evita mezclar con otra regla
            caso(f"noche del sábado {sab} deja sin domingo libre a {t}", r, "2 domingos libres en el mes")
            break
    # 6. irrenunciable trabajado dos años seguidos (25-dic 2026 y 2027)
    for t in ids:
        r = dict(base)
        r[t, D("2026-12-25")] = "M"
        r[t, D("2027-12-25")] = "M"
        r.pop((t, D("2026-12-24")), None)
        r.pop((t, D("2027-12-24")), None)
        caso("25 de diciembre trabajado 2026 y 2027", r, "Feriado irrenunciable al menos 1 vez cada 2 años")
        break
    # 7. turno sin dotación mínima
    dia = D("2027-07-04")   # domingo: mínimo 1
    quien = [t for t in ids if base.get((t, dia)) == "M"]
    r = {k: v for k, v in base.items() if not (k[1] == dia and v == "M")}
    caso(f"mañana del {dia} sin nadie ({len(quien)} retirados)", r, "Dotación mínima por turno")
    # 8. semana con festivo trabajado y sin descanso compensatorio
    sem = D("2027-05-17")   # semana con el 21 de mayo (viernes)
    r = {k: v for k, v in base.items() if not (k[0] == t0 and sem - dt.timedelta(days=1) <= k[1] < sem + dt.timedelta(days=8))}
    for k in (0, 1, 3, 4, 5):   # lun, mar, jue, vie (festivo), sáb  -> 2 libres (mié, dom) y se exigen 2
        r[t0, sem + dt.timedelta(days=k)] = "M"
    r[t0, sem + dt.timedelta(days=2)] = "M"   # ahora 6 días y un solo descanso con festivo trabajado
    r.pop((t0, sem + dt.timedelta(days=5)))
    r[t0, sem + dt.timedelta(days=6)] = "M"
    caso("festivo trabajado sin compensatorio en la semana", r, "Descanso semanal + compensatorio por festivo")
    # 9. cambio de hora: la noche del 3-abr-2027 dura 9 h reales
    r = dict(base)
    _, V = validar(P, cfg, r)
    from motor.validador import _aware
    a, b = _aware(D("2027-04-03"), "23:00"), _aware(D("2027-04-04"), "07:00")
    dur = (b - a).total_seconds() / 3600
    ok = dur == 9
    fallas += 0 if ok else 1
    print(f"{'PASA ' if ok else 'FALLA'} noche del 3-abr-2027 = {dur} h reales (fin de horario de verano)")
    a, b = _aware(D("2027-09-04"), "23:00"), _aware(D("2027-09-05"), "07:00")
    dur = (b - a).total_seconds() / 3600
    ok = dur == 7
    fallas += 0 if ok else 1
    print(f"{'PASA ' if ok else 'FALLA'} noche del 4-sep-2027 = {dur} h reales (inicio de horario de verano)")
    print("RESULTADO:", "todas las pruebas pasan" if not fallas else f"{fallas} prueba(s) fallan")
    return 1 if fallas else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
