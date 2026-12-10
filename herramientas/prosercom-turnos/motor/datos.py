"""Carga de configuración y precálculo exacto de jornadas (minutos reales por día calendario)."""
from __future__ import annotations

import calendar as _cal
import copy
import datetime as dt
import json
from dataclasses import dataclass, field

from . import calendario as C

TURNOS = ("M", "T", "N")


def _hm(s: str) -> tuple[int, int]:
    h, m = s.split(":")
    return int(h), int(m)


@dataclass
class Trabajador:
    id: str
    nombre: str
    jornada_min: int                 # jornada ordinaria semanal pactada, en minutos efectivos
    dias_pactados: int
    inicio_contrato: dt.date
    plazo_dias: int | None
    pacto_horas_extra: bool
    sabados_38bis: int
    dias_libres_pactados: list[int]  # 0=lunes ... 6=domingo
    ausencias: set[dt.date]
    turnos_no_permitidos: set[str]

    @property
    def exento_domingos(self) -> bool:
        """Art. 38 inc. 4 y art. 38 bis inc. 2: contrato <=30 días o jornada <=20 h."""
        return (self.plazo_dias is not None and self.plazo_dias <= 30) or self.jornada_min <= 20 * 60


@dataclass
class Jornada:
    """Un turno concreto que empieza en `fecha`."""
    fecha: dt.date
    turno: str
    inicio: dt.datetime
    fin: dt.datetime
    presencia_por_dia: dict[dt.date, int]     # minutos de presencia en cada día calendario
    efectivo_por_dia: dict[dt.date, int]      # presencia menos colación (no imputable)

    @property
    def duracion(self) -> int:
        return C.minutos(self.inicio, self.fin)


@dataclass
class Problema:
    cfg: dict
    dias: list[dt.date]
    trabajadores: list[Trabajador]
    jornadas: dict[tuple[int, str], Jornada]  # (índice día, turno)
    feriados: dict[dt.date, str]
    escenario: dict
    anio: int
    jornada_legal_min: int
    historial: dict[tuple[str, dt.date], str] = field(default_factory=dict)

    @property
    def idx(self) -> dict[dt.date, int]:
        return {d: i for i, d in enumerate(self.dias)}

    def tipo_dia(self, d: dt.date) -> str:
        return "domingo_festivo" if (d.weekday() == 6 or d in self.feriados) else "habil"

    def requerido(self, i: int, s: str) -> int:
        """Dotación mínima. El turno N se clasifica por el día en que termina (cubre 7 de sus 8 horas)."""
        d = self.dias[i]
        ref = d + dt.timedelta(days=1) if s == "N" else d
        return int(self.escenario[self.tipo_dia(ref)][s])

    def semanas(self) -> dict[dt.date, list[int]]:
        out: dict[dt.date, list[int]] = {}
        for i, d in enumerate(self.dias):
            out.setdefault(d - dt.timedelta(days=d.weekday()), []).append(i)
        return out

    def meses(self) -> dict[tuple[int, int], list[int]]:
        out: dict[tuple[int, int], list[int]] = {}
        for i, d in enumerate(self.dias):
            out.setdefault((d.year, d.month), []).append(i)
        return out


def construir_jornada(cfg: dict, f: dt.date, s: str) -> Jornada:
    t = cfg["turnos"][s]
    h0, m0 = _hm(t["inicio"])
    h1, m1 = _hm(t["fin"])
    ini = C.local(f, h0, m0)
    fin_fecha = f + dt.timedelta(days=1) if (h1, m1) <= (h0, m0) else f
    fin = C.local(fin_fecha, h1, m1)
    # colación de referencia: primera ventana (todas caen en el mismo día calendario)
    off = cfg["colacion_ventanas"][s][0]
    col0 = ini + dt.timedelta(minutes=off)
    col1 = col0 + dt.timedelta(minutes=cfg["colacion_minutos"])
    pres, efe = {}, {}
    d = f
    while d <= fin_fecha:
        a, b = C.inicio_dia(d), C.inicio_dia(d + dt.timedelta(days=1))
        p = C.solape(ini, fin, a, b)
        if p:
            col = 0 if cfg["colacion_imputable"] else C.solape(col0, col1, a, b)
            pres[d], efe[d] = p, p - col
        d += dt.timedelta(days=1)
    return Jornada(f, s, ini, fin, pres, efe)


def cargar(ruta: str, escenario: str | None = None, n_trabajadores: int | None = None,
           anio: int | None = None) -> Problema:
    with open(ruta, encoding="utf-8") as fh:
        cfg = json.load(fh)
    cfg = copy.deepcopy(cfg)
    anio = anio or cfg["anio_plan"]
    y0, m0 = map(int, cfg["mes_previo"].split("-"))
    y1, m1 = map(int, cfg["mes_siguiente"].split("-"))
    d0 = dt.date(y0, m0, 1)
    d1 = dt.date(y1, m1, _cal.monthrange(y1, m1)[1])
    dias = [d0 + dt.timedelta(days=k) for k in range((d1 - d0).days + 1)]

    fer: dict[dt.date, str] = {}
    for y in range(d0.year, d1.year + 1):
        fer.update({k: v for k, v in C.feriados(y).items() if d0 <= k <= d1})

    base = cfg["trabajadores_por_defecto"]
    lista = list(cfg["trabajadores"])
    if n_trabajadores is not None:
        while len(lista) < n_trabajadores:
            k = len(lista) + 1
            lista.append({"id": f"T{k:02d}", "nombre": f"Trabajador {k:02d} (adicional)"})
        lista = lista[:n_trabajadores]
    dias_sem = {"LUN": 0, "MAR": 1, "MIE": 2, "JUE": 3, "VIE": 4, "SAB": 5, "DOM": 6}
    trab = []
    for t in lista:
        r = {**base, **t}
        aus = set()
        for a in r["ausencias"]:
            a0, a1 = dt.date.fromisoformat(a["desde"]), dt.date.fromisoformat(a["hasta"])
            aus |= {a0 + dt.timedelta(days=k) for k in range((a1 - a0).days + 1)}
        trab.append(Trabajador(
            id=r["id"], nombre=r["nombre"], jornada_min=round(float(r["jornada_semanal_horas"]) * 60),
            dias_pactados=int(r["dias_semana_pactados"]), inicio_contrato=dt.date.fromisoformat(r["inicio_contrato"]),
            plazo_dias=r["plazo_dias"], pacto_horas_extra=bool(r["pacto_horas_extra"]),
            sabados_38bis=int(r["pacto_sabados_por_domingos_38bis"]),
            dias_libres_pactados=[dias_sem[x] for x in r["dias_libres_pactados"]],
            ausencias=aus, turnos_no_permitidos=set(r["turnos_no_permitidos"])))

    jornadas = {(i, s): construir_jornada(cfg, d, s) for i, d in enumerate(dias) for s in TURNOS}
    esc = cfg["escenarios"][escenario or cfg["escenario_dotacion"]]
    hist = {(h["id"], dt.date.fromisoformat(h["fecha"])): h["turno"] for h in cfg.get("historial_mes_previo", [])}
    return Problema(cfg=cfg, dias=dias, trabajadores=trab, jornadas=jornadas, feriados=fer, escenario=esc,
                    anio=anio, jornada_legal_min=int(cfg["jornada_maxima_legal_horas"] * 60), historial=hist)
