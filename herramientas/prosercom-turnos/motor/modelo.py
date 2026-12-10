"""Modelo CP-SAT del rol de turnos.

Restricciones OBLIGATORIAS (legales y contractuales) se agrupan en familias con un literal
habilitador; así, si no hay solución, el solver puede señalar qué familias chocan.
Las PREFERENCIAS van solo en la función objetivo: nunca se relaja una obligación para mejorarlas.
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass

from ortools.sat.python import cp_model

from . import calendario as C
from .datos import TURNOS, Problema

FAMILIAS = {
    "COBERTURA": "Dotación mínima por turno (operacional)",
    "CONTRATO": "Una jornada por día, ausencias, días libres pactados, turnos no permitidos, historial real",
    "DESCANSO_ENTRE_JORNADAS": "Descanso >= duración de la jornada anterior y máx. 10 h por día calendario (art. 28 inc. 2; doctrina DT ORD 3686/2016)",
    "HORAS_SEMANALES": "Jornada semanal <= pactada y <= máximo legal; sin horas extra sin pacto (arts. 22, 30, 31, 32)",
    "DIAS_POR_SEMANA": "Máx. 6 días calendario con trabajo por semana (art. 28 inc. 1)",
    "DIAS_CONSECUTIVOS": "Máx. 6 días consecutivos con trabajo (art. 38 inc. 3, descanso semanal)",
    "DESCANSO_SEMANAL": "Un día completo de descanso por semana + uno por festivo trabajado (art. 38 inc. 3, art. 36, art. 38 ter, ORD 487/36)",
    "DOMINGOS_MES": "Al menos 2 domingos completos libres por mes calendario (art. 38 inc. 4)",
    "DOMINGOS_38BIS": "7 domingos adicionales por año de vigencia del contrato (art. 38 bis, Ley 20.823)",
    "IRRENUNCIABLES": "Feriados de la Ley 19.973 libres al menos una vez cada dos años (art. 2 inc. 2)",
    "POLITICA_12H": "Política interna: 12 h entre jornadas (solo si se configura como obligatoria)",
}


@dataclass
class Resultado:
    estado: str
    rol: dict[tuple[str, dt.date], str] | None   # (id, fecha) -> turno que EMPIEZA ese día
    objetivo: float | None
    familias_en_conflicto: list[str]
    detalle: dict


class Modelo:
    def __init__(self, P: Problema, familias_activas: set[str] | None = None,
                 cobertura_blanda: bool = False, fijar: dict | None = None,
                 corte: int | None = None, previo: dict | None = None):
        """corte: índice del primer día que se replanifica. Los días anteriores vienen fijados (lo que
        realmente pasó) y las restricciones que caen ENTERAS en ese pasado no se imponen: ya no se pueden
        cambiar y el validador las informa tal como ocurrieron. Las que cruzan la fecha de corte sí se
        imponen, de modo que el futuro debe compensar lo que el pasado dejó pendiente (p. ej. domingos).
        previo: rol vigente {(id, fecha): turno}; se penaliza cambiarlo para que el rol publicado sea estable."""
        self.P = P
        self.m = cp_model.CpModel()
        self.lit = {f: self.m.NewBoolVar(f"fam_{f}") for f in FAMILIAS}
        self.activas = familias_activas if familias_activas is not None else set(FAMILIAS)
        if not P.cfg.get("politica_descanso_interno_obligatoria"):
            self.activas.discard("POLITICA_12H")
        self.cobertura_blanda = cobertura_blanda
        self.fijar = fijar or {}
        self.corte = corte
        self.previo = previo or {}
        self.deficit_cobertura = []
        self._construir()

    # ------------------------------------------------------------------ utilidades
    def _req(self, fam, ct):
        ct.OnlyEnforceIf(self.lit[fam])
        return ct

    def _pasado(self, ultimo_indice: int) -> bool:
        """True si la restricción solo involucra días ya ocurridos (anteriores al corte)."""
        return self.corte is not None and ultimo_indice < self.corte

    def _construir(self):
        P, m = self.P, self.m
        D, W = len(P.dias), len(P.trabajadores)
        self.x = {(w, i, s): m.NewBoolVar(f"x{w}_{i}_{s}") for w in range(W) for i in range(D) for s in TURNOS}
        x = self.x
        # trabaja[w,i]: hay presencia en algún minuto del día calendario i (incluye la salida de una noche)
        self.trab = {}
        for w in range(W):
            for i in range(D):
                v = m.NewBoolVar(f"tr{w}_{i}")
                partes = [x[w, i, s] for s in TURNOS] + ([x[w, i - 1, "N"]] if i > 0 else [])
                m.AddMaxEquality(v, partes)
                self.trab[w, i] = v
        trab = self.trab

        # ---------------- CONTRATO
        for w, t in enumerate(P.trabajadores):
            for i, d in enumerate(P.dias):
                self._req("CONTRATO", m.Add(sum(x[w, i, s] for s in TURNOS) <= 1))
                if self._pasado(i):
                    continue   # el pasado viene fijado en `fijar` con lo realmente trabajado
                if d in t.ausencias or d.weekday() in t.dias_libres_pactados:
                    self._req("CONTRATO", m.Add(trab[w, i] == 0))
                for s in t.turnos_no_permitidos:
                    self._req("CONTRATO", m.Add(x[w, i, s] == 0))
                h = P.historial.get((t.id, d))
                if h is not None:
                    for s in TURNOS:
                        self._req("CONTRATO", m.Add(x[w, i, s] == (1 if h == s else 0)))
        for (w, i, s), val in self.fijar.items():
            m.Add(x[w, i, s] == val)

        # ---------------- COBERTURA
        for i in range(D):
            if self._pasado(i):
                continue
            for s in TURNOS:
                req = P.requerido(i, s)
                tot = sum(x[w, i, s] for w in range(W))
                if self.cobertura_blanda:
                    falta = m.NewIntVar(0, req, f"falta{i}{s}")
                    m.Add(tot + falta >= req)
                    self.deficit_cobertura.append(falta)
                else:
                    self._req("COBERTURA", m.Add(tot >= req))

        # ---------------- DESCANSO ENTRE JORNADAS y máx. 10 h diarias
        # N(i) termina 07:00 de i+1: M(i+1) deja 0 h de descanso; T(i+1) suma 6,5+7,5 = 14 h el día i+1.
        for w in range(W):
            for i in range(D - 1):
                if self._pasado(i + 1):
                    continue
                for s2 in ("M", "T"):
                    self._req("DESCANSO_ENTRE_JORNADAS", m.AddBoolOr([x[w, i, "N"].Not(), x[w, i + 1, s2].Not()]))
        # verificación general del tope diario de 10 h con los minutos exactos (incluye cambio de hora)
        efe = self._efectivo_dia()
        for w in range(W):
            for i in range(D):
                if self._pasado(i):
                    continue
                self._req("DESCANSO_ENTRE_JORNADAS", m.Add(efe[w, i] <= 600))

        # ---------------- POLÍTICA 12 h (T -> M al día siguiente deja 8 h)
        self.viol12 = []
        for w in range(W):
            for i in range(D - 1):
                v = m.NewBoolVar(f"v12_{w}_{i}")
                m.AddBoolAnd([x[w, i, "T"], x[w, i + 1, "M"]]).OnlyEnforceIf(v)
                m.AddBoolOr([x[w, i, "T"].Not(), x[w, i + 1, "M"].Not()]).OnlyEnforceIf(v.Not())
                self.viol12.append(v)
                if not self._pasado(i + 1):
                    self._req("POLITICA_12H", m.Add(v == 0))

        # ---------------- HORAS SEMANALES y DÍAS POR SEMANA
        semanas = P.semanas()
        self.horas_sem = {}
        for w, t in enumerate(P.trabajadores):
            tope = min(P.jornada_legal_min, t.jornada_min) if not t.pacto_horas_extra else P.jornada_legal_min
            for lunes, idxs in semanas.items():
                h = sum(efe[w, i] for i in idxs)
                self.horas_sem[w, lunes] = h
                if self._pasado(max(idxs)):
                    continue
                self._req("HORAS_SEMANALES", m.Add(h <= tope))
                self._req("DIAS_POR_SEMANA", m.Add(sum(trab[w, i] for i in idxs) <= 6))

        # ---------------- DÍAS CONSECUTIVOS
        k = int(P.cfg["max_dias_consecutivos"])
        for w in range(W):
            for i in range(D - k):
                if self._pasado(i + k):
                    continue
                self._req("DIAS_CONSECUTIVOS", m.Add(sum(trab[w, j] for j in range(i, i + k + 1)) <= k))

        # ---------------- DESCANSO SEMANAL + compensatorio por festivo trabajado
        # Día de descanso = día calendario completo sin presencia (ORD 487/36, ORD 3969/2018).
        # Art. 38 ter: el descanso semanal no puede coincidir con un feriado de la Ley 19.973 (salvo que sea domingo, ORD 712/20).
        for w in range(W):
            for lunes, idxs in semanas.items():
                if len(idxs) < 7 or self._pasado(max(idxs)):
                    continue
                desc = []
                fest_trab = []
                for i in idxs:
                    d = P.dias[i]
                    irr = C.es_irrenunciable(d) and d.weekday() != 6 and P.cfg["regimen_art38"] == "N7"
                    if not irr:
                        desc.append(1 - trab[w, i])
                    if d in P.feriados:
                        fest_trab.append(trab[w, i])
                self._req("DESCANSO_SEMANAL", m.Add(sum(desc) >= 1 + sum(fest_trab)))

        # ---------------- DOMINGOS
        meses = P.meses()
        self.dom_libre = {}
        for w, t in enumerate(P.trabajadores):
            for i, d in enumerate(P.dias):
                if d.weekday() == 6:
                    self.dom_libre[w, i] = 1 - trab[w, i]
            if t.exento_domingos:
                continue
            for (y, mo), idxs in meses.items():
                doms = [i for i in idxs if P.dias[i].weekday() == 6]
                if not doms or self._pasado(max(doms)):
                    continue
                self._req("DOMINGOS_MES", m.Add(sum(self.dom_libre[w, i] for i in doms) >= 2))
            if P.cfg["regimen_art38"] == "N7":
                for a0, a1 in self._anios_contrato(t):
                    doms = [i for i, d in enumerate(P.dias) if a0 <= d < a1 and d.weekday() == 6]
                    base = 0
                    for (y, mo), idxs in meses.items():
                        n = sum(1 for i in idxs if a0 <= P.dias[i] < a1 and P.dias[i].weekday() == 6)
                        base += min(2, n)
                    extra = sum(self.dom_libre[w, i] for i in doms)
                    if t.sabados_38bis:
                        sabs = []
                        for i in doms:
                            if i - 1 >= 0:
                                b = m.NewBoolVar("")
                                m.AddBoolAnd([trab[w, i - 1].Not(), trab[w, i].Not()]).OnlyEnforceIf(b)
                                sabs.append(b)
                        sv = m.NewIntVar(0, t.sabados_38bis, "")
                        m.Add(sv <= sum(sabs))
                        extra = extra + sv
                    self._req("DOMINGOS_38BIS", m.Add(extra >= base + 7))

        # ---------------- FERIADOS IRRENUNCIABLES (Ley 19.973 art. 2 inc. 2)
        self.irr_pendientes = {}
        hist = P.cfg.get("irrenunciables_historial", {})
        idx = P.idx
        for w, t in enumerate(P.trabajadores):
            for clave in C.IRRENUNCIABLES:
                mm, dd = map(int, clave.split("-"))
                fechas = [dt.date(y, mm, dd) for y in range(P.dias[0].year, P.dias[-1].year + 1)]
                fechas = [f for f in fechas if f in idx]
                ult = hist.get(t.id, {}).get(clave)
                for a, b in zip(fechas, fechas[1:]):
                    if self._pasado(idx[b]):
                        continue
                    self._req("IRRENUNCIABLES", m.Add(trab[w, idx[a]] + trab[w, idx[b]] <= 1))
                if len(fechas) == 1 and ult is not None:
                    f = fechas[0]
                    if f.year - int(ult) >= 2 and not self._pasado(idx[f]):
                        self._req("IRRENUNCIABLES", m.Add(trab[w, idx[f]] == 0))
        # Sin historial: en cada feriado del año del plan deben quedar libres al menos tantos como
        # trabajarán, para que el resto pueda tenerlo libre el año siguiente (alternancia).
        for clave in C.IRRENUNCIABLES:
            mm, dd = map(int, clave.split("-"))
            f = dt.date(P.anio, mm, dd)
            if f not in idx or self._pasado(idx[f]):
                continue
            i = idx[f]
            sin_hist = [w for w, t in enumerate(P.trabajadores) if clave not in hist.get(t.id, {})]
            if not sin_hist:
                continue
            libres = sum(1 - trab[w, i] for w in sin_hist)
            ocupados = sum(trab[w, i] for w in sin_hist)
            self._req("IRRENUNCIABLES", m.Add(libres >= ocupados))

        self._objetivo(efe, semanas)

    def _anios_contrato(self, t):
        P = self.P
        out = []
        a0 = t.inicio_contrato
        while a0 <= P.dias[-1]:
            try:
                a1 = a0.replace(year=a0.year + 1)
            except ValueError:
                a1 = a0.replace(year=a0.year + 1, day=28)
            if a0 >= P.dias[0] and a1 <= P.dias[-1] + dt.timedelta(days=1):
                out.append((a0, a1))
            a0 = a1
        return out

    def _efectivo_dia(self):
        P, x = self.P, self.x
        W, D = len(P.trabajadores), len(P.dias)
        efe = {}
        for w in range(W):
            for i, d in enumerate(P.dias):
                terms = []
                for s in TURNOS:
                    j = P.jornadas[i, s]
                    if d in j.efectivo_por_dia:
                        terms.append(j.efectivo_por_dia[d] * x[w, i, s])
                if i > 0:
                    j = P.jornadas[i - 1, "N"]
                    if d in j.efectivo_por_dia:
                        terms.append(j.efectivo_por_dia[d] * x[w, i - 1, "N"])
                efe[w, i] = sum(terms)
        return efe

    # ------------------------------------------------------------------ preferencias
    def _objetivo(self, efe, semanas):
        P, m, x, trab = self.P, self.m, self.x, self.trab
        W, D = len(P.trabajadores), len(P.dias)
        obj = []
        en_anio = [i for i, d in enumerate(P.dias) if d.year == P.anio]

        # 1) cobertura (solo en modo simulación de ausencias)
        obj += [100000 * f for f in self.deficit_cobertura]

        # 2) cumplir la jornada pactada (evita dejar gente subutilizada; nunca la excede: eso es obligatorio)
        for w, t in enumerate(P.trabajadores):
            for lunes, idxs in semanas.items():
                if len(idxs) < 7 or any(P.dias[i] in t.ausencias for i in idxs):
                    continue
                falta = m.NewIntVar(0, t.jornada_min, "")
                m.Add(falta >= t.jornada_min - self.horas_sem[w, lunes])
                obj.append(falta)   # 1 punto por minuto bajo la jornada pactada
        # escala: 450 min (un turno) = 450 puntos

        # 3) equidad: noches, domingos trabajados, festivos trabajados (rango máx-mín en el año)
        def rango(vals, peso, nombre):
            mx = m.NewIntVar(0, 400, f"max_{nombre}")
            mn = m.NewIntVar(0, 400, f"min_{nombre}")
            m.AddMaxEquality(mx, vals)
            m.AddMinEquality(mn, vals)
            obj.append(peso * (mx - mn))

        noches = []
        domt = []
        fest = []
        for w in range(W):
            nv = m.NewIntVar(0, 400, "")
            m.Add(nv == sum(x[w, i, "N"] for i in en_anio))
            noches.append(nv)
            dv = m.NewIntVar(0, 60, "")
            m.Add(dv == sum(trab[w, i] for i in en_anio if P.dias[i].weekday() == 6))
            domt.append(dv)
            fv = m.NewIntVar(0, 30, "")
            m.Add(fv == sum(trab[w, i] for i in en_anio if P.dias[i] in P.feriados))
            fest.append(fv)
        mans, tards = [], []
        for w in range(W):
            mv = m.NewIntVar(0, 400, "")
            m.Add(mv == sum(x[w, i, "M"] for i in en_anio))
            mans.append(mv)
            tv = m.NewIntVar(0, 400, "")
            m.Add(tv == sum(x[w, i, "T"] for i in en_anio))
            tards.append(tv)
        rango(mans, 60, "mananas")
        rango(tards, 60, "tardes")
        rango(noches, 300, "noches")
        rango(domt, 600, "domingos")
        rango(fest, 600, "festivos")

        # 3b) cobertura operacional: reforzar turnos con una sola persona (colación sin cubrir) y no
        #     amontonar gente en un mismo turno; nunca a costa de una regla legal (son obligatorias).
        for i in range(D):
            for s in TURNOS:
                tot = sum(x[w, i, s] for w in range(W))
                bajo2 = m.NewBoolVar("")
                m.Add(tot >= 2).OnlyEnforceIf(bajo2.Not())
                obj.append(1500 * bajo2)
                exceso = m.NewIntVar(0, W, "")
                m.Add(exceso >= tot - 3)
                obj.append(250 * exceso)

        # 4) política interna 12 h
        obj += [2000 * v for v in self.viol12]

        # 5) descanso de 48 h (dos días completos seguidos) al menos una vez por semana
        for w in range(W):
            for lunes, idxs in semanas.items():
                if len(idxs) < 7:
                    continue
                pares = []
                for i in idxs:
                    if i + 1 < D:
                        b = m.NewBoolVar("")
                        m.AddBoolAnd([trab[w, i].Not(), trab[w, i + 1].Not()]).OnlyEnforceIf(b)
                        pares.append(b)
                sin48 = m.NewBoolVar("")
                m.AddBoolOr(pares + [sin48])
                obj.append(400 * sin48)

        # 6) rotación progresiva M -> T -> N y pocos cambios bruscos
        orden = {"M": 0, "T": 1, "N": 2}
        for w in range(W):
            for i in range(D - 1):
                for a in TURNOS:
                    for b in TURNOS:
                        if a == b:
                            continue
                        hacia_adelante = (orden[b] - orden[a]) % 3 == 1
                        # jornadas en días seguidos
                        c1 = m.NewBoolVar("")
                        m.AddBoolAnd([x[w, i, a], x[w, i + 1, b]]).OnlyEnforceIf(c1)
                        m.AddBoolOr([x[w, i, a].Not(), x[w, i + 1, b].Not(), c1])
                        obj.append((150 if hacia_adelante else 600) * c1)
                        # separadas por un día sin inicio de jornada
                        if i + 2 < D:
                            c2 = m.NewBoolVar("")
                            sin_inicio = [x[w, i + 1, s].Not() for s in TURNOS]
                            m.AddBoolOr([x[w, i, a].Not(), x[w, i + 2, b].Not()] + [x[w, i + 1, s] for s in TURNOS] + [c2])
                            obj.append((40 if hacia_adelante else 200) * c2)

        # 7) estabilidad al replanificar: cada cambio respecto del rol vigente cuesta, mucho más en las
        #    dos primeras semanas (la gente ya organizó su vida con ese rol) que en los meses lejanos.
        if self.previo and self.corte is not None:
            for w, t in enumerate(P.trabajadores):
                for i in range(self.corte, D):
                    peso = 500 if i < self.corte + 14 else 50
                    p = self.previo.get((t.id, P.dias[i]))
                    for s in TURNOS:
                        m.AddHint(x[w, i, s], 1 if p == s else 0)
                    if p in TURNOS:
                        obj.append(peso * (1 - x[w, i, p]))
                    else:
                        obj.append(peso * sum(x[w, i, s] for s in TURNOS))
        self.m.Minimize(sum(obj))

    # ------------------------------------------------------------------ resolución
    def resolver(self, segundos: float = 120, hilos: int = 8, diagnosticar: bool = False,
                 solo_factibilidad: bool = False, semilla: int = 7) -> Resultado:
        m = self.m
        for f, l in self.lit.items():
            if f in self.activas:
                if diagnosticar:
                    continue
                m.Add(l == 1)
            else:
                m.Add(l == 0)
        if diagnosticar:
            m.ClearObjective()
            m.AddAssumptions([self.lit[f] for f in FAMILIAS if f in self.activas])
        elif solo_factibilidad:
            m.ClearObjective()
        s = cp_model.CpSolver()
        s.parameters.max_time_in_seconds = segundos
        s.parameters.num_workers = 1 if diagnosticar else hilos
        s.parameters.random_seed = semilla
        st = s.Solve(m)
        nombre = s.StatusName(st)
        conflicto = []
        if diagnosticar and st == cp_model.INFEASIBLE:
            idxs = s.SufficientAssumptionsForInfeasibility()
            inv = {self.lit[f].Index(): f for f in FAMILIAS}
            conflicto = [inv[k] for k in idxs if k in inv]
        rol = None
        if st in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            rol = {}
            P = self.P
            for w, t in enumerate(P.trabajadores):
                for i, d in enumerate(P.dias):
                    for sft in TURNOS:
                        if s.Value(self.x[w, i, sft]):
                            rol[t.id, d] = sft
        det = {"tiempo_s": round(s.WallTime(), 1), "cota": s.BestObjectiveBound() if rol and not solo_factibilidad else None}
        if self.cobertura_blanda and rol is not None:
            det["deficit_turnos"] = int(sum(s.Value(f) for f in self.deficit_cobertura))
        obj = s.ObjectiveValue() if rol and not (solo_factibilidad or diagnosticar) else None
        return Resultado(nombre, rol, obj, conflicto, det)
