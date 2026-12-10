"""Arma salidas/INFORME.md a partir de los resultados de ejecutar.py."""
import collections
import datetime as dt
import json
import os

B = os.path.dirname(os.path.abspath(__file__))
S = os.path.join(B, "salidas")


def j(n):
    p = os.path.join(S, n)
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None


res, esc, aud, aus, rol = j("resultado.json"), j("escenarios.json"), j("auditoria.json"), j("ausencias.json"), j("rol.json")
cfg = json.load(open(os.path.join(B, "config", "prosercom.json"), encoding="utf-8"))
anio = cfg["anio_plan"]
L = [f"# Informe del rol de turnos {anio} — Prosercom", ""]
L += ["## Resultado", "",
      f"- Escenario aplicado: **{res['escenario']}** — {cfg['escenarios'][res['escenario']]['descripcion']}.",
      f"- Solver: {res['estado']}.",
      f"- Auditoría independiente: **{res['incumplimientos']} incumplimientos**, {res['alertas']} alertas.", ""]
c = collections.Counter((h["regla"], h["estado"]) for h in aud)
L += ["| Regla | INCUMPLE | ALERTA | OK | INFO |", "|---|---|---|---|---|"]
for rg in sorted({h["regla"] for h in aud}):
    L.append(f"| {rg} | {c[(rg,'INCUMPLE')]} | {c[(rg,'ALERTA')]} | {c[(rg,'OK')]} | {c[(rg,'INFO')]} |")
L.append("")
# equidad
y = [r for r in rol if r["fecha"].startswith(str(anio))]
ids = sorted({r["id"] for r in rol})
cnt = collections.Counter((r["id"], r["turno"]) for r in y)
R = {(r["id"], r["fecha"]): r["turno"] for r in rol}


def trab(i, d):
    return (i, d.isoformat()) in R or R.get((i, (d - dt.timedelta(days=1)).isoformat())) == "N"


doms = [dt.date(anio, 1, 1) + dt.timedelta(days=k) for k in range(366)]
doms = [d for d in doms if d.year == anio and d.weekday() == 6]
L += ["## Equidad por trabajador", "", "| ID | Mañanas | Tardes | Noches | Total jornadas | Domingos trabajados | Domingos libres |", "|---|---|---|---|---|---|---|"]
for i in ids:
    dt_ = sum(1 for d in doms if trab(i, d))
    L.append(f"| {i} | {cnt[(i,'M')]} | {cnt[(i,'T')]} | {cnt[(i,'N')]} | {cnt[(i,'M')]+cnt[(i,'T')]+cnt[(i,'N')]} | {dt_} | {len(doms)-dt_} |")
st = collections.Counter((r["fecha"], r["turno"]) for r in y)
fechas = sorted({r["fecha"] for r in y})
una = sum(1 for f in fechas for s in "MTN" if st[(f, s)] == 1)
L += ["", f"Turnos con una sola persona (colación sin cobertura): **{una}** de {len(fechas)*3}.", ""]
if esc:
    L += ["## Escenarios de dotación", "", "| Esc. | Descripción | Hábil M/T/N | Dom-fest M/T/N | Cota analítica | Con 12 | Reglas en conflicto con 12 | Mínimo verificado |", "|---|---|---|---|---|---|---|---|"]
    for e in esc:
        L.append(f"| {e['clave']} | {e['descripcion']} | {e['habil']} | {e['domfest']} | {e['cota']} | {e['con12']} | {e['conflicto'] or '—'} | {e['minimo']} |")
    L.append("")
if aus:
    L += ["## Ausencias simultáneas (un mes completo)", "", "| Mes | Ausentes | N° | Turnos bajo el mínimo |", "|---|---|---|---|"]
    for a in aus:
        L.append(f"| {a['mes']} | {a['ausentes']} | {a['k']} | {a['turnos_bajo_minimo']} de {a['turnos_del_mes']} ({a['estado']}) |")
    L.append("")
open(os.path.join(S, "INFORME.md"), "w", encoding="utf-8").write("\n".join(L))
print("\n".join(L))
