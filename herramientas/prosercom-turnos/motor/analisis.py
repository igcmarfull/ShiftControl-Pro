"""Cotas analíticas, búsqueda de dotación mínima, diagnóstico de infactibilidad y simulación de ausencias."""
from __future__ import annotations

import datetime as dt
import math
import random

from . import calendario as C
from .datos import TURNOS, cargar
from .modelo import FAMILIAS, Modelo


def cotas(P) -> dict:
    """Cotas inferiores de trabajadores necesarios, sin solver (explican por qué algo no cabe)."""
    anio = P.anio
    dom = [d for d in P.dias if d.year == anio and d.weekday() == 6]
    toque_dom = []
    for d in dom:
        i = P.idx[d]
        m = P.requerido(i, "M")
        t = P.requerido(i, "T")
        n_prev = P.requerido(i - 1, "N")   # noche que termina el domingo a las 07:00
        n_dom = P.requerido(i, "N")        # noche que empieza el domingo a las 23:00
        toque_dom.append(m + t + max(n_prev, n_dom))
    meses_con_2 = sum(min(2, sum(1 for d in dom if d.month == mo)) for mo in range(1, 13))
    libres_min = meses_con_2 + (7 if P.cfg["regimen_art38"] == "N7" else 0)
    max_trab_por_persona = len(dom) - libres_min
    cota_dom_anual = math.ceil(sum(toque_dom) / max_trab_por_persona)
    cota_dom_mes = 0
    for mo in range(1, 13):
        dm = [k for k, d in enumerate(dom) if d.month == mo]
        cota_dom_mes = max(cota_dom_mes, math.ceil(sum(toque_dom[k] for k in dm) / max(1, len(dm) - 2)))
    # feriados irrenunciables sin historial: la mitad libre cada año
    cota_irr = 0
    det_irr = {}
    for clave in C.IRRENUNCIABLES:
        mm, dd = map(int, clave.split("-"))
        f = dt.date(anio, mm, dd)
        i = P.idx[f]
        toque = P.requerido(i, "M") + P.requerido(i, "T") + max(P.requerido(i - 1, "N"), P.requerido(i, "N"))
        det_irr[clave] = toque
        cota_irr = max(cota_irr, 2 * toque)
    # horas: demanda semanal de jornadas vs jornada pactada
    sem = [d for d in P.dias if d.year == anio]
    jornadas = sum(P.requerido(P.idx[d], s) for d in sem for s in TURNOS)
    min_jornada = min(t.jornada_min for t in P.trabajadores)
    horas_dem = jornadas * 450 / (len(sem) / 7)
    cota_horas = math.ceil(horas_dem / min_jornada)
    return {
        "domingos_en_anio": len(dom),
        "domingos_libres_minimos_por_persona": libres_min,
        "domingos_trabajables_por_persona": max_trab_por_persona,
        "personas_que_tocan_cada_domingo": max(toque_dom) if toque_dom else 0,
        "cota_domingos_anual": cota_dom_anual,
        "cota_domingos_mensual": cota_dom_mes,
        "cota_irrenunciables": cota_irr,
        "personas_que_tocan_cada_irrenunciable": det_irr,
        "cota_horas": cota_horas,
        "cota_inferior": max(cota_dom_anual, cota_dom_mes, cota_irr, cota_horas),
    }


def factible(ruta, esc, n, segundos=200):
    P = cargar(ruta, escenario=esc, n_trabajadores=n)
    r = Modelo(P).resolver(segundos=segundos, solo_factibilidad=True)
    return r.estado, r.detalle.get("tiempo_s")


def diagnosticar(ruta, esc, n, segundos=120, log=print):
    """Filtro de eliminación sobre familias de restricciones: devuelve un subconjunto mínimo de familias
    que, juntas, no admiten solución (cada una es necesaria para el conflicto)."""
    P = cargar(ruta, escenario=esc, n_trabajadores=n)
    return diagnosticar_modelo(lambda fams: Modelo(cargar(ruta, escenario=esc, n_trabajadores=n), familias_activas=fams),
                               P.cfg, segundos, log)


def diagnosticar_modelo(fabrica, cfg, segundos=120, log=print):
    """Filtro de eliminación genérico: `fabrica(familias_activas)` construye el modelo a probar."""
    activas = [f for f in FAMILIAS if f != "POLITICA_12H" or cfg.get("politica_descanso_interno_obligatoria")]
    conjunto = list(activas)
    for f in list(activas):
        prueba = set(conjunto) - {f}
        r = fabrica(prueba).resolver(segundos=segundos, solo_factibilidad=True)
        log(f"      sin {f}: {r.estado}")
        if r.estado == "INFEASIBLE":
            conjunto = list(prueba)          # f no es necesaria para el conflicto
    return [(f, FAMILIAS[f]) for f in conjunto]


def dotacion_minima(ruta, esc, desde, hasta=30, segundos=200, log=print):
    """Recorre n desde la cota inferior. Devuelve (n mínimo factible, registro de intentos)."""
    intentos = []
    for n in range(desde, hasta + 1):
        st, t = factible(ruta, esc, n, segundos)
        intentos.append((n, st, t))
        log(f"   escenario {esc}, {n} trabajadores: {st} ({t} s)")
        if st in ("OPTIMAL", "FEASIBLE"):
            return n, intentos
    return None, intentos


def simular_ausencias(P, rol_base, meses: list[tuple[int, int]], ks=(1, 2, 3), combinaciones=3,
                      segundos=90, semilla=11, log=print):
    """Ausencias simultáneas durante un mes completo. Se replanifica solo ese mes (el resto del año queda fijo)
    y la cobertura pasa a ser blanda para medir cuántos turnos quedarían bajo la dotación mínima.
    Ninguna regla legal se relaja."""
    rnd = random.Random(semilla)
    ids = [t.id for t in P.trabajadores]
    out = []
    for (y, mo) in meses:
        dias_mes = [i for i, d in enumerate(P.dias) if d.year == y and d.month == mo]
        # también se libera el día anterior: una noche que empieza ese día termina dentro del mes
        libres_var = set(dias_mes) | {dias_mes[0] - 1}
        for k in ks:
            combos = set()
            while len(combos) < combinaciones:
                combos.add(tuple(sorted(rnd.sample(ids, k))))
            for combo in sorted(combos):
                Q = cargar_desde(P)
                for t in Q.trabajadores:
                    if t.id in combo:
                        t.ausencias = set(Q.dias[i] for i in dias_mes)
                fijar = {}
                for w, t in enumerate(Q.trabajadores):
                    for i, d in enumerate(Q.dias):
                        if i in libres_var:
                            continue
                        for s in TURNOS:
                            fijar[w, i, s] = 1 if rol_base.get((t.id, d)) == s else 0
                # el día previo al mes puede tener una noche que entra al mes: también queda fija (ya está en fijar)
                r = Modelo(Q, cobertura_blanda=True, fijar=fijar).resolver(segundos=segundos)
                fila = {"mes": f"{y}-{mo:02d}", "ausentes": ", ".join(combo), "k": k, "estado": r.estado,
                        "turnos_bajo_minimo": r.detalle.get("deficit_turnos"),
                        "turnos_del_mes": len(dias_mes) * 3}
                out.append(fila)
                log(f"   {fila}")
    return out


def cargar_desde(P):
    import copy
    return copy.deepcopy(P)
