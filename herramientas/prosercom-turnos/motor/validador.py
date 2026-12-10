"""Validador INDEPENDIENTE del generador.

No importa el modelo ni el precálculo de jornadas: reconstruye cada jornada como intervalo real
(UTC) desde el rol, separa la colación, corta por medianoche local y vuelve a medir todo.
Tiene su propia tabla de feriados (escrita a mano) y la contrasta con la del generador.
"""
from __future__ import annotations

import datetime as dt
from collections import defaultdict
from zoneinfo import ZoneInfo

TZ = ZoneInfo("America/Santiago")
UTC = dt.timezone.utc

# Tabla manual de feriados (verificar con calendario oficial). Clave: fecha ISO.
FERIADOS_MANUAL = {
    "2026-12-08", "2026-12-25",
    "2027-01-01", "2027-03-26", "2027-03-27", "2027-05-01", "2027-05-21", "2027-06-21", "2027-06-28",
    "2027-07-16", "2027-08-15", "2027-09-17", "2027-09-18", "2027-09-19", "2027-10-11", "2027-10-31",
    "2027-11-01", "2027-12-08", "2027-12-25",
    "2028-01-01",
}
IRREN = {"01-01", "05-01", "09-18", "09-19", "12-25"}

OK, INC, ALE, INF = "OK", "INCUMPLE", "ALERTA", "INFO"


def _aware(f: dt.date, hhmm: str) -> dt.datetime:
    h, m = map(int, hhmm.split(":"))
    return dt.datetime(f.year, f.month, f.day, h, m, tzinfo=TZ).astimezone(UTC)


def _medianoche(f: dt.date) -> dt.datetime:
    return dt.datetime(f.year, f.month, f.day, 0, 0, tzinfo=TZ).astimezone(UTC)


def _cortar_por_dia(a: dt.datetime, b: dt.datetime) -> dict[dt.date, int]:
    """Minutos de [a,b) en cada día calendario local."""
    out = {}
    f = a.astimezone(TZ).date()
    while True:
        d0, d1 = _medianoche(f), _medianoche(f + dt.timedelta(days=1))
        ini, fin = max(a, d0), min(b, d1)
        if fin > ini:
            out[f] = int((fin - ini).total_seconds() // 60)
        if d1 >= b:
            break
        f += dt.timedelta(days=1)
    return out


class Validador:
    def __init__(self, cfg: dict, trabajadores: list[dict], rol: dict[tuple[str, dt.date], str],
                 colaciones: dict[tuple[str, dt.date], int], escenario: dict, dias: list[dt.date],
                 anio: int, feriados_generador: dict[dt.date, str]):
        self.cfg, self.trab, self.rol, self.col = cfg, trabajadores, rol, colaciones
        self.esc, self.dias, self.anio = escenario, dias, anio
        self.fer = {dt.date.fromisoformat(s) for s in FERIADOS_MANUAL if dias[0] <= dt.date.fromisoformat(s) <= dias[-1]}
        self.fer_gen = set(feriados_generador)
        self.hallazgos: list[dict] = []
        self._jornadas()

    # ------------------------------------------------------------------ reconstrucción
    def _jornadas(self):
        tcfg = self.cfg["turnos"]
        cm = self.cfg["colacion_minutos"]
        self.jor = defaultdict(list)            # id -> [(ini, fin, col_ini, col_fin, fecha, turno)]
        for (tid, f), s in sorted(self.rol.items(), key=lambda kv: (kv[0][0], kv[0][1])):
            ini = _aware(f, tcfg[s]["inicio"])
            fin_f = f + dt.timedelta(days=1) if tcfg[s]["fin"] <= tcfg[s]["inicio"] else f
            fin = _aware(fin_f, tcfg[s]["fin"])
            off = self.col.get((tid, f))
            if off is None:
                c0 = c1 = ini
            else:
                c0 = ini + dt.timedelta(minutes=off)
                c1 = c0 + dt.timedelta(minutes=cm)
            self.jor[tid].append((ini, fin, c0, c1, f, s))
        self.pres = {}   # (id, día) -> minutos de presencia
        self.efe = {}    # (id, día) -> minutos efectivos (sin colación no imputable)
        imput = self.cfg["colacion_imputable"]
        for tid, js in self.jor.items():
            for ini, fin, c0, c1, f, s in js:
                for d, mnt in _cortar_por_dia(ini, fin).items():
                    self.pres[tid, d] = self.pres.get((tid, d), 0) + mnt
                    self.efe[tid, d] = self.efe.get((tid, d), 0) + mnt
                if not imput and c1 > c0:
                    for d, mnt in _cortar_por_dia(c0, c1).items():
                        self.efe[tid, d] -= mnt

    def _h(self, norma, regla, tid, fecha, estado, detalle, valor=None):
        self.hallazgos.append({"norma": norma, "regla": regla, "trabajador": tid,
                               "fecha": fecha.isoformat() if isinstance(fecha, dt.date) else fecha,
                               "estado": estado, "detalle": detalle, "valor": valor})

    def trabaja(self, tid, d) -> bool:
        return self.pres.get((tid, d), 0) > 0

    # ------------------------------------------------------------------ reglas
    def validar(self) -> list[dict]:
        self._calendario()
        semanas = defaultdict(list)
        for d in self.dias:
            semanas[d - dt.timedelta(days=d.weekday())].append(d)
        meses = defaultdict(list)
        for d in self.dias:
            meses[(d.year, d.month)].append(d)
        legal = self.cfg["jornada_maxima_legal_horas"] * 60
        n7 = self.cfg["regimen_art38"] == "N7"

        for t in self.trab:
            tid = t["id"]
            pactada = round(float(t["jornada_semanal_horas"]) * 60)
            js = self.jor.get(tid, [])
            # una jornada por día y ausencias / días pactados
            por_fecha = defaultdict(int)
            for j in js:
                por_fecha[j[4]] += 1
            for f, n in por_fecha.items():
                if n > 1:
                    self._h("Contrato", "Una jornada por día", tid, f, INC, f"{n} jornadas inician el mismo día")
            aus = set()
            for a in t.get("ausencias", []):
                a0, a1 = dt.date.fromisoformat(a["desde"]), dt.date.fromisoformat(a["hasta"])
                aus |= {a0 + dt.timedelta(days=k) for k in range((a1 - a0).days + 1)}
            libres = {"LUN": 0, "MAR": 1, "MIE": 2, "JUE": 3, "VIE": 4, "SAB": 5, "DOM": 6}
            pact = {libres[x] for x in t.get("dias_libres_pactados", [])}
            for d in self.dias:
                if self.trabaja(tid, d) and (d in aus or d.weekday() in pact):
                    self._h("Contrato", "Ausencia o día libre pactado respetado", tid, d, INC, "Hay trabajo en un día protegido")

            # 10 h por día calendario
            for d in self.dias:
                e = self.efe.get((tid, d), 0)
                if e > 600:
                    self._h("Art. 28 inc. 2", "Máx. 10 h ordinarias por día", tid, d, INC, f"{e/60:.2f} h", e / 60)

            # descanso entre jornadas
            for a, b in zip(js, js[1:]):
                dur = (a[1] - a[0]).total_seconds() / 60
                gap = (b[0] - a[1]).total_seconds() / 60
                if gap < dur:
                    self._h("Art. 28 + doctrina DT (ORD 3686/2016)", "Descanso entre jornadas >= jornada anterior",
                            tid, b[4], INC, f"{gap/60:.1f} h de descanso tras jornada de {dur/60:.1f} h", gap / 60)
                elif gap < self.cfg["politica_descanso_interno_horas"] * 60:
                    est = INC if self.cfg.get("politica_descanso_interno_obligatoria") else ALE
                    self._h("Política interna (no legal)", "Descanso interno de 12 h", tid, b[4], est,
                            f"{gap/60:.1f} h entre {a[5]} del {a[4]} y {b[5]} del {b[4]}", gap / 60)

            # días consecutivos
            run = 0
            for d in self.dias:
                run = run + 1 if self.trabaja(tid, d) else 0
                if run == self.cfg["max_dias_consecutivos"] + 1:
                    self._h("Art. 38 inc. 3", "Máx. 6 días consecutivos", tid, d, INC, f"{run} días seguidos con presencia")

            # semanas
            for lunes, ds in semanas.items():
                h = sum(self.efe.get((tid, d), 0) for d in ds)
                if h > legal:
                    self._h("Art. 22 / Ley 21.561", "Jornada semanal <= máximo legal", tid, lunes, INC, f"{h/60:.2f} h", h / 60)
                if h > pactada:
                    est = ALE if t.get("pacto_horas_extra") else INC
                    self._h("Arts. 30-32", "Sin horas extraordinarias no pactadas", tid, lunes, est,
                            f"{(h-pactada)/60:.2f} h sobre la jornada pactada de {pactada/60:.1f} h", (h - pactada) / 60)
                dtrab = sum(1 for d in ds if self.trabaja(tid, d))
                if dtrab > 6:
                    self._h("Art. 28 inc. 1", "Máx. 6 días con trabajo por semana", tid, lunes, INC, f"{dtrab} días", dtrab)
                if len(ds) == 7:
                    validos = [d for d in ds if not self.trabaja(tid, d)
                               and not (n7 and d.strftime("%m-%d") in IRREN and d.weekday() != 6)]
                    fest_trab = [d for d in ds if d in self.fer and self.trabaja(tid, d)]
                    if len(validos) < 1 + len(fest_trab):
                        self._h("Art. 38 inc. 3, art. 36, art. 38 ter", "Descanso semanal + compensatorio por festivo",
                                tid, lunes, INC,
                                f"{len(validos)} día(s) completo(s) de descanso; se requieren {1+len(fest_trab)} "
                                f"({len(fest_trab)} festivo(s) trabajado(s))")

            # domingos
            exento = (t.get("plazo_dias") or 999) <= 30 or pactada <= 20 * 60
            if not exento:
                for (y, mo), ds in meses.items():
                    libres_dom = [d for d in ds if d.weekday() == 6 and not self.trabaja(tid, d)]
                    if len(libres_dom) < 2:
                        self._h("Art. 38 inc. 4", "2 domingos libres en el mes", tid, f"{y}-{mo:02d}", INC,
                                f"{len(libres_dom)} domingo(s) completo(s) libre(s)")
                if n7:
                    self._art38bis(t, meses)
            self._irrenunciables(t)
        self._cobertura()
        return self.hallazgos

    def _art38bis(self, t, meses):
        tid = t["id"]
        a0 = dt.date.fromisoformat(t["inicio_contrato"])
        while a0 <= self.dias[-1]:
            a1 = a0.replace(year=a0.year + 1)
            dentro = a0 >= self.dias[0] and a1 - dt.timedelta(days=1) <= self.dias[-1]
            doms = [d for d in self.dias if a0 <= d < a1 and d.weekday() == 6]
            libres = sum(1 for d in doms if not self.trabaja(tid, d))
            base = 0
            for (y, mo), ds in meses.items():
                base += min(2, sum(1 for d in ds if a0 <= d < a1 and d.weekday() == 6))
            extra = libres - base
            if dentro:
                est = OK if extra >= 7 else INC
                self._h("Art. 38 bis (Ley 20.823)", "7 domingos adicionales por año de contrato", tid,
                        f"{a0}..{a1 - dt.timedelta(days=1)}", est, f"{libres} domingos libres; {extra} sobre el mínimo mensual", extra)
            elif doms:
                self._h("Art. 38 bis (Ley 20.823)", "7 domingos adicionales por año de contrato", tid,
                        f"{a0}..{a1 - dt.timedelta(days=1)}", INF,
                        f"Año de contrato parcial en el horizonte: {max(extra,0)} adicionales otorgados hasta ahora")
            a0 = a1

    def _irrenunciables(self, t):
        tid = t["id"]
        hist = self.cfg.get("irrenunciables_historial", {}).get(tid, {})
        for clave in sorted(IRREN):
            fechas = [d for d in self.dias if d.strftime("%m-%d") == clave]
            libres = [d for d in fechas if not self.trabaja(tid, d)]
            if len(fechas) >= 2:
                for a, b in zip(fechas, fechas[1:]):
                    if self.trabaja(tid, a) and self.trabaja(tid, b):
                        self._h("Ley 19.973 art. 2 inc. 2", "Feriado irrenunciable al menos 1 vez cada 2 años", tid, b, INC,
                                f"Trabaja el {clave} en {a.year} y {b.year}")
            elif len(fechas) == 1:
                f = fechas[0]
                ult = hist.get(clave)
                if f in libres:
                    continue
                if ult is None:
                    self._h("Ley 19.973 art. 2 inc. 2", "Feriado irrenunciable al menos 1 vez cada 2 años", tid, f, ALE,
                            f"Trabaja el {clave}/{f.year}; sin historial de {f.year-1}: debe tenerlo libre en {f.year+1}")
                elif f.year - int(ult) >= 2:
                    self._h("Ley 19.973 art. 2 inc. 2", "Feriado irrenunciable al menos 1 vez cada 2 años", tid, f, INC,
                            f"Último libre en {ult}")

    def _cobertura(self):
        """Dotación por turno y presencia real minuto a minuto (colación incluida)."""
        tcfg = self.cfg["turnos"]
        for d in self.dias:
            for s in ("M", "T", "N"):
                ref = d + dt.timedelta(days=1) if s == "N" else d
                tipo = "domingo_festivo" if (ref.weekday() == 6 or ref in self.fer) else "habil"
                req = int(self.esc[tipo][s])
                gente = [tid for (tid, f), x in self.rol.items() if f == d and x == s]
                if len(gente) < req:
                    self._h("Operacional", "Dotación mínima por turno", "-", d, INC, f"Turno {s}: {len(gente)} de {req}")
                # presencia durante colaciones
                ini = _aware(d, tcfg[s]["inicio"])
                fin = _aware(d + dt.timedelta(days=1) if s == "N" else d, tcfg[s]["fin"])
                pausas = []
                for tid in gente:
                    off = self.col.get((tid, d))
                    if off is not None:
                        c0 = ini + dt.timedelta(minutes=off)
                        pausas.append((c0, c0 + dt.timedelta(minutes=self.cfg["colacion_minutos"])))
                minimo = len(gente)
                for c0, c1 in pausas:
                    presentes = len(gente) - sum(1 for a, b in pausas if a < c1 and b > c0)
                    minimo = min(minimo, presentes)
                if gente and minimo < 1:
                    self._h("Operacional", "Colación cubierta (siempre alguien atendiendo)", "-", d, ALE,
                            f"Turno {s}: queda sin atención durante la colación ({len(gente)} persona/s)")

    def _calendario(self):
        faltan = sorted(self.fer - self.fer_gen)
        sobran = sorted(self.fer_gen - self.fer)
        if faltan or sobran:
            self._h("Calendario", "Feriados del generador = tabla manual del validador", "-", "-", INC,
                    f"faltan {faltan} sobran {sobran}")
        else:
            self._h("Calendario", "Feriados del generador = tabla manual del validador", "-", "-", OK,
                    f"{len(self.fer)} feriados coinciden")


def resumen(hallazgos: list[dict], desde: dt.date | None = None, hasta: dt.date | None = None) -> dict:
    out = defaultdict(lambda: defaultdict(int))
    for h in hallazgos:
        out[h["regla"]][h["estado"]] += 1
    return {k: dict(v) for k, v in out.items()}
