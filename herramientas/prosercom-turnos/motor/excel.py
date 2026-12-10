"""Libro Excel con fórmulas vivas y alertas.

Fuente única: la hoja Rol_Anual. Si se edita un código (M/T/N/L), las hojas de horas, domingos,
descanso semanal, feriados y cobertura se recalculan solas y marcan en rojo los incumplimientos.
"""
from __future__ import annotations

import datetime as dt
from collections import defaultdict

from openpyxl import Workbook
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as L

from . import calendario as C
from .salida import codigo_dia

DOW = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]
MESES = ["", "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre",
         "Octubre", "Noviembre", "Diciembre"]
# Paleta de la marca Prosercom (docs/marca-prosercom.md de ShiftControl Pro) y colores de turno de la
# Planificación mensual de la aplicación: mañana = turno B (naranja), tarde = C (violeta), noche = A (azul).
F_ROJO = PatternFill("solid", fgColor="FFE1E6")
F_AMB = PatternFill("solid", fgColor="FFF1D6")
F_VERDE = PatternFill("solid", fgColor="E6F5EA")
F_GRIS = PatternFill("solid", fgColor="ECEFF5")
F_CAB = PatternFill("solid", fgColor="0C3B82")
F_DOM = PatternFill("solid", fgColor="E8F0FB")
COLORES = {"M": ("FFE8D1", "B4530A"), "T": ("ECE4FF", "5B3CC4"), "N": ("DCE8FB", "0C3B82"),
           "S": ("F3F5F9", "8A93AB"), "L": ("FFFFFF", "B8C0D0"), "A": ("FFE1E6", "C0314A")}
BOLD = Font(bold=True)
BLANCO = Font(bold=True, color="FFFFFF")
CENT = Alignment(horizontal="center", vertical="center")
FINO = Border(*(Side(style="thin", color="E3E6EE"),) * 4)

R_FECHA, R_DOW, R_SEM, R_MES, R_ANIO = 3, 4, 5, 6, 7
R_HM, R_HT, R_HNS, R_HNE, R_FEST, R_IRR = 8, 9, 10, 11, 12, 13
R0 = 15          # primera fila de trabajadores
C0 = 4           # primera columna de fechas (D)


def _cab(ws, fila, textos, col=1):
    for k, t in enumerate(textos):
        c = ws.cell(fila, col + k, t)
        c.font, c.fill, c.alignment = BLANCO, F_CAB, CENT


def _colorear_codigos(ws, rango):
    for cod, (bg, fg) in COLORES.items():
        ws.conditional_formatting.add(rango, CellIsRule(operator="equal", formula=[f'"{cod}"'],
                                                        fill=PatternFill("solid", fgColor=bg), font=Font(color=fg, bold=True)))


def construir(ruta, P, rol, colaciones, hallazgos, escenarios, ausencias_sim, cotas_info, meta):
    wb = Workbook()
    dias = P.dias
    n = len(dias)
    ult = L(C0 + n - 1)
    W = P.trabajadores
    idx = {d: k for k, d in enumerate(dias)}

    # ------------------------------------------------------------------ Léeme
    ws = wb.active
    ws.title = "Léeme"
    ws.column_dimensions["A"].width = 120
    for k, linea in enumerate(meta["leeme"], start=1):
        c = ws.cell(k, 1, linea)
        c.alignment = Alignment(wrap_text=True, vertical="top")
        if linea and (linea.isupper() or linea.startswith("■")):
            c.font = BOLD

    # ------------------------------------------------------------------ Parámetros
    pa = wb.create_sheet("Parámetros")
    filas = [("Jornada máxima legal (h/semana)", P.cfg["jornada_maxima_legal_horas"], "Art. 22 CT; Ley 21.561 (42 h desde 26.04.2026)"),
             ("Máximo ordinario por día (h)", 10, "Art. 28 inc. 2 CT"),
             ("Máx. días consecutivos con trabajo", P.cfg["max_dias_consecutivos"], "Art. 38 inc. 3 CT"),
             ("Política interna: descanso entre jornadas (h)", P.cfg["politica_descanso_interno_horas"], "Política de la empresa, no obligación legal"),
             ("Colación (min, no imputable)", P.cfg["colacion_minutos"], "Art. 34 CT"),
             ("Régimen art. 38", P.cfg["regimen_art38"], "ORD DT 1490/2016"),
             ("Escenario de dotación", meta["escenario"], P.escenario["descripcion"])]
    _cab(pa, 1, ["Parámetro", "Valor", "Fuente"])
    for k, (a, b, c) in enumerate(filas, start=2):
        pa.cell(k, 1, a), pa.cell(k, 2, b), pa.cell(k, 3, c)
    pa.column_dimensions["A"].width = 48
    pa.column_dimensions["C"].width = 70
    LEG, MAXD, MAXC, POL = "Parámetros!$B$2", "Parámetros!$B$3", "Parámetros!$B$4", "Parámetros!$B$5"
    _cab(pa, 10, ["Dotación mínima", "Hábil", "Domingo/festivo"])
    for k, s in enumerate("MTN", start=11):
        pa.cell(k, 1, f"Turno {s} ({P.cfg['turnos'][s]['inicio']}-{P.cfg['turnos'][s]['fin']})")
        pa.cell(k, 2, P.escenario["habil"][s])
        pa.cell(k, 3, P.escenario["domingo_festivo"][s])

    # ------------------------------------------------------------------ cabeceras comunes
    def cabeceras(ws, con_horas=False):
        ws.cell(R_FECHA, 1, "ID"), ws.cell(R_FECHA, 2, "Nombre"), ws.cell(R_FECHA, 3, "Jornada pactada (h)")
        etiquetas = {R_DOW: "día", R_SEM: "semana (lunes)", R_MES: "mes", R_ANIO: "año"}
        if con_horas:
            etiquetas.update({R_HM: "h efectivas M", R_HT: "h efectivas T", R_HNS: "h N (día de inicio)",
                              R_HNE: "h N (día siguiente)", R_FEST: "festivo (1/0)", R_IRR: "irrenunciable no domingo"})
        for r, t in etiquetas.items():
            ws.cell(r, 3, t).font = BOLD
        for k, d in enumerate(dias):
            c = C0 + k
            ws.cell(R_FECHA, c, d).number_format = "dd-mm"
            ws.cell(R_DOW, c, DOW[d.weekday()])
            ws.cell(R_SEM, c, d - dt.timedelta(days=d.weekday())).number_format = "dd-mm-yy"
            ws.cell(R_MES, c, f"{d.year}-{d.month:02d}")
            ws.cell(R_ANIO, c, d.year)
            if con_horas:
                ws.cell(R_HM, c, P.jornadas[k, "M"].efectivo_por_dia.get(d, 0) / 60)
                ws.cell(R_HT, c, P.jornadas[k, "T"].efectivo_por_dia.get(d, 0) / 60)
                jn = P.jornadas[k, "N"]
                ws.cell(R_HNS, c, jn.efectivo_por_dia.get(d, 0) / 60)
                ws.cell(R_HNE, c, jn.efectivo_por_dia.get(d + dt.timedelta(days=1), 0) / 60)
                ws.cell(R_FEST, c, 1 if d in P.feriados else 0)
                ws.cell(R_IRR, c, 1 if (C.es_irrenunciable(d) and d.weekday() != 6) else 0)
            if d.weekday() == 6 or d in P.feriados:
                ws.cell(R_FECHA, c).fill = F_DOM
                ws.cell(R_DOW, c).fill = F_DOM
            ws.column_dimensions[L(c)].width = 4.2
        ws.column_dimensions["A"].width = 6
        ws.column_dimensions["B"].width = 16
        ws.column_dimensions["C"].width = 18
        ws.freeze_panes = ws.cell(R0, C0)

    # ------------------------------------------------------------------ Rol anual (fuente)
    ra = wb.create_sheet("Rol_Anual")
    ra.cell(1, 1, "ROL ANUAL — editar solo códigos: M (07-15), T (15-23), N (23-07, inicia ese día), S (saliente), L (libre), A (ausencia)").font = BOLD
    cabeceras(ra)
    for w, t in enumerate(W):
        r = R0 + w
        ra.cell(r, 1, t.id), ra.cell(r, 2, t.nombre), ra.cell(r, 3, t.jornada_min / 60)
        for k, d in enumerate(dias):
            c = ra.cell(r, C0 + k, codigo_dia(rol, t.id, d, t.ausencias))
            c.alignment = CENT
    rngW = f"{L(C0)}{R0}:{ult}{R0 + len(W) - 1}"
    _colorear_codigos(ra, rngW)
    # cobertura por turno (fórmulas)
    rc = R0 + len(W) + 1
    ra.cell(rc - 0, 2, "Cobertura").font = BOLD
    for j, s in enumerate("MTN"):
        r = rc + 1 + 2 * j
        ra.cell(r, 2, f"Personas en {s}"), ra.cell(r + 1, 2, f"Mínimo {s}")
        for k, d in enumerate(dias):
            col = L(C0 + k)
            ra.cell(r, C0 + k, f'=COUNTIF({col}{R0}:{col}{R0 + len(W) - 1},"{s}")')
            ra.cell(r + 1, C0 + k, P.requerido(k, s))
        ra.conditional_formatting.add(f"{L(C0)}{r}:{ult}{r}",
                                      FormulaRule(formula=[f"{L(C0)}{r}<{L(C0)}{r + 1}"], fill=F_ROJO))

    # ------------------------------------------------------------------ Horas por día (fórmulas)
    hd = wb.create_sheet("Horas_Dia")
    hd.cell(1, 1, "HORAS EFECTIVAS POR DÍA CALENDARIO (fórmula desde Rol_Anual; noches repartidas entre los dos días; incluye cambio de hora)").font = BOLD
    cabeceras(hd, con_horas=True)
    for w, t in enumerate(W):
        r = R0 + w
        hd.cell(r, 1, t.id), hd.cell(r, 2, t.nombre), hd.cell(r, 3, t.jornada_min / 60)
        for k in range(n):
            col = L(C0 + k)
            f = (f'=IF(Rol_Anual!{col}{r}="M",{col}${R_HM},IF(Rol_Anual!{col}{r}="T",{col}${R_HT},'
                 f'IF(Rol_Anual!{col}{r}="N",{col}${R_HNS},0)))')
            if k > 0:
                pc = L(C0 + k - 1)
                f += f'+IF(Rol_Anual!{pc}{r}="N",{pc}${R_HNE},0)'
            hd.cell(r, C0 + k, f).number_format = "0.0"
    rngH = f"{L(C0)}{R0}:{ult}{R0 + len(W) - 1}"
    hd.conditional_formatting.add(rngH, CellIsRule(operator="greaterThan", formula=[MAXD], fill=F_ROJO))
    hd.conditional_formatting.add(rngH, CellIsRule(operator="equal", formula=["0"], fill=F_VERDE))

    def rango_fila(sheet, r):
        return f"{sheet}!${L(C0)}${r}:${ult}${r}"

    def hdr(sheet, r):
        return f"{sheet}!${L(C0)}${r}:${ult}${r}"

    # ------------------------------------------------------------------ Horas semanales
    hs = wb.create_sheet("Horas_Semanales")
    semanas = sorted({d - dt.timedelta(days=d.weekday()) for d in dias})
    hs.cell(1, 1, "CONTROL SEMANAL (semana calendario lunes 00:00 – domingo 24:00). Rojo: supera la jornada pactada o la legal, o más de 6 días con trabajo.").font = BOLD
    _cab(hs, 3, ["ID", "Nombre", "Pactada (h)"])
    nW = len(W)
    for k, lun in enumerate(semanas):
        c = hs.cell(3, 4 + k, lun)
        c.number_format = "dd-mm-yy"
        c.font, c.fill = BLANCO, F_CAB
        hs.column_dimensions[L(4 + k)].width = 9
    hs.cell(2, 4, "Horas efectivas")
    r_dias = 5 + nW
    hs.cell(r_dias - 1, 2, "Días con trabajo en la semana").font = BOLD
    r_he = r_dias + nW + 1
    hs.cell(r_he - 1, 2, "Horas sobre la pactada (extraordinarias)").font = BOLD
    for w, t in enumerate(W):
        rr = R0 + w
        for blk, base in ((0, 4), (1, r_dias), (2, r_he)):
            r = base + w
            hs.cell(r, 1, t.id), hs.cell(r, 2, t.nombre), hs.cell(r, 3, t.jornada_min / 60)
        for k, lun in enumerate(semanas):
            col = L(4 + k)
            h = f"SUMIFS({rango_fila('Horas_Dia', rr)},{hdr('Horas_Dia', R_SEM)},{col}$3)"
            hs.cell(4 + w, 4 + k, f"={h}").number_format = "0.0"
            hs.cell(r_dias + w, 4 + k, f'=COUNTIFS({rango_fila("Horas_Dia", rr)},">0",{hdr("Horas_Dia", R_SEM)},{col}$3)')
            hs.cell(r_he + w, 4 + k, f"=MAX(0,{col}{4 + w}-$C{4 + w})").number_format = "0.0"
    end = L(3 + len(semanas))
    hs.conditional_formatting.add(f"D4:{end}{3 + nW}", FormulaRule(formula=[f"OR(D4>$C4,D4>{LEG})"], fill=F_ROJO))
    hs.conditional_formatting.add(f"D{r_dias}:{end}{r_dias + nW - 1}", CellIsRule(operator="greaterThan", formula=["6"], fill=F_ROJO))
    hs.conditional_formatting.add(f"D{r_he}:{end}{r_he + nW - 1}", CellIsRule(operator="greaterThan", formula=["0"], fill=F_ROJO))
    hs.freeze_panes = "D4"

    # ------------------------------------------------------------------ Descanso semanal
    dsw = wb.create_sheet("Descanso_Semanal")
    dsw.cell(1, 1, "DESCANSO SEMANAL: días completos (00-24) sin trabajo, sin contar feriados irrenunciables que no sean domingo (art. 38 ter), "
                   "menos lo exigido (1 + festivos trabajados en la semana). Negativo = incumplimiento.").font = BOLD
    _cab(dsw, 3, ["ID", "Nombre", ""])
    for k, lun in enumerate(semanas):
        c = dsw.cell(3, 4 + k, lun)
        c.number_format = "dd-mm-yy"
        c.font, c.fill = BLANCO, F_CAB
        dsw.column_dimensions[L(4 + k)].width = 9
    completas = [lun for lun in semanas if all((lun + dt.timedelta(days=j)) in idx for j in range(7))]
    for w, t in enumerate(W):
        rr = R0 + w
        dsw.cell(4 + w, 1, t.id), dsw.cell(4 + w, 2, t.nombre)
        for k, lun in enumerate(semanas):
            col = L(4 + k)
            if lun not in completas:
                dsw.cell(4 + w, 4 + k, "parcial")
                continue
            validos = f'COUNTIFS({rango_fila("Horas_Dia", rr)},0,{hdr("Horas_Dia", R_SEM)},{col}$3,{hdr("Horas_Dia", R_IRR)},0)'
            fest = f'COUNTIFS({rango_fila("Horas_Dia", rr)},">0",{hdr("Horas_Dia", R_SEM)},{col}$3,{hdr("Horas_Dia", R_FEST)},1)'
            dsw.cell(4 + w, 4 + k, f"={validos}-(1+{fest})")
    dsw.conditional_formatting.add(f"D4:{L(3 + len(semanas))}{3 + nW}", CellIsRule(operator="lessThan", formula=["0"], fill=F_ROJO))
    dsw.freeze_panes = "D4"

    # ------------------------------------------------------------------ Domingos
    do = wb.create_sheet("Domingos")
    meses = sorted({(d.year, d.month) for d in dias})
    do.cell(1, 1, "DOMINGOS COMPLETOS LIBRES (00:00-24:00, ORD DT 487/36). Mínimo 2 por mes (art. 38 inc. 4) y 7 adicionales por año de contrato (art. 38 bis).").font = BOLD
    _cab(do, 3, ["ID", "Nombre", ""] + [f"{y}-{m:02d}" for y, m in meses] +
         [f"Libres {P.anio}", "Base (2/mes)", "Adicionales 38 bis", "Domingos trabajados", "Horas en domingo (recargo 30%)"])
    base_anio = sum(min(2, sum(1 for d in dias if d.year == y and d.month == m and d.weekday() == 6)) for y, m in meses if y == P.anio)
    cA = 4 + len(meses)
    for w, t in enumerate(W):
        rr = R0 + w
        r = 4 + w
        do.cell(r, 1, t.id), do.cell(r, 2, t.nombre)
        for k, (y, m) in enumerate(meses):
            do.cell(r, 4 + k, f'=COUNTIFS({rango_fila("Horas_Dia", rr)},0,{hdr("Horas_Dia", R_DOW)},"dom",{hdr("Horas_Dia", R_MES)},"{y}-{m:02d}")')
        do.cell(r, cA, f'=COUNTIFS({rango_fila("Horas_Dia", rr)},0,{hdr("Horas_Dia", R_DOW)},"dom",{hdr("Horas_Dia", R_ANIO)},{P.anio})')
        do.cell(r, cA + 1, base_anio)
        do.cell(r, cA + 2, f"={L(cA)}{r}-{L(cA + 1)}{r}")
        do.cell(r, cA + 3, f'=COUNTIFS({rango_fila("Horas_Dia", rr)},">0",{hdr("Horas_Dia", R_DOW)},"dom",{hdr("Horas_Dia", R_ANIO)},{P.anio})')
        do.cell(r, cA + 4, f'=SUMIFS({rango_fila("Horas_Dia", rr)},{hdr("Horas_Dia", R_DOW)},"dom",{hdr("Horas_Dia", R_ANIO)},{P.anio})').number_format = "0.0"
    do.conditional_formatting.add(f"D4:{L(cA - 1)}{3 + nW}", CellIsRule(operator="lessThan", formula=["2"], fill=F_ROJO))
    do.conditional_formatting.add(f"{L(cA + 2)}4:{L(cA + 2)}{3 + nW}", CellIsRule(operator="lessThan", formula=["7"], fill=F_ROJO))
    do.cell(5 + nW, 1, "Nota: el año de contrato se supuso = año calendario (falta la fecha de ingreso de cada trabajador). "
                       "Con otra fecha de ingreso, el validador Python recalcula por año de vigencia; esta hoja usa el año calendario.")

    # ------------------------------------------------------------------ Feriados
    fe = wb.create_sheet("Feriados")
    fe.cell(1, 1, "FERIADOS: trabajados, compensación y alternancia de irrenunciables (Ley 19.973 art. 2 inc. 2: libre al menos una vez cada dos años).").font = BOLD
    fer = sorted(P.feriados)
    _cab(fe, 3, ["ID", "Nombre", ""] + [f.strftime("%d-%m-%Y") for f in fer] + ["Festivos trabajados " + str(P.anio)])
    fe.cell(2, 3, "Irrenunciable →")
    for k, f in enumerate(fer):
        fe.cell(2, 4 + k, "Sí" if C.es_irrenunciable(f) else "")
        fe.column_dimensions[L(4 + k)].width = 11
    for w, t in enumerate(W):
        rr = R0 + w
        r = 4 + w
        fe.cell(r, 1, t.id), fe.cell(r, 2, t.nombre)
        for k, f in enumerate(fer):
            col = L(C0 + idx[f])
            fe.cell(r, 4 + k, f'=IF(Horas_Dia!{col}{rr}>0,"Trabaja","Libre")')
        fe.cell(r, 4 + len(fer), f'=COUNTIFS({rango_fila("Horas_Dia", rr)},">0",{hdr("Horas_Dia", R_FEST)},1,{hdr("Horas_Dia", R_ANIO)},{P.anio})')
    fe.conditional_formatting.add(f"D4:{L(3 + len(fer))}{3 + nW}", CellIsRule(operator="equal", formula=['"Libre"'], fill=F_VERDE))
    fe.conditional_formatting.add(f"D4:{L(3 + len(fer))}{3 + nW}", CellIsRule(operator="equal", formula=['"Trabaja"'], fill=F_AMB))
    fe.column_dimensions["B"].width = 16
    r = 6 + nW
    fe.cell(r, 1, "Pendientes de irrenunciables para el año siguiente (sin historial del año anterior):").font = BOLD
    for h in hallazgos:
        if h["regla"].startswith("Feriado irrenunciable") and h["estado"] in ("ALERTA", "INCUMPLE"):
            r += 1
            fe.cell(r, 1, h["trabajador"]), fe.cell(r, 2, h["fecha"]), fe.cell(r, 4, h["detalle"])

    # ------------------------------------------------------------------ Jornadas y descanso entre jornadas
    jo = wb.create_sheet("Jornadas")
    jo.cell(1, 1, "CADA JORNADA con inicio y término exactos. Descanso = inicio de esta − término de la anterior (en UTC, considera cambio de hora). "
                  "Rojo: menor que la jornada anterior (doctrina DT). Amarillo: menor a la política interna de 12 h.").font = BOLD
    _cab(jo, 3, ["ID", "Fecha inicio", "Turno", "Inicio (hora local)", "Término (hora local)", "Inicio UTC", "Término UTC",
                 "Duración (h)", "Descanso previo (h)", "Colación (hora local)"])
    r = 4
    for t in W:
        for (tid, d), s in sorted(((k, v) for k, v in rol.items() if k[0] == t.id), key=lambda kv: kv[0][1]):
            j = P.jornadas[idx[d], s]
            off = colaciones.get((tid, d))
            col_ini = (j.inicio + dt.timedelta(minutes=off)).astimezone(C.TZ) if off is not None else None
            jo.cell(r, 1, tid)
            jo.cell(r, 2, d).number_format = "dd-mm-yyyy"
            jo.cell(r, 3, s)
            jo.cell(r, 4, j.inicio.astimezone(C.TZ).strftime("%d-%m-%Y %H:%M %z"))
            jo.cell(r, 5, j.fin.astimezone(C.TZ).strftime("%d-%m-%Y %H:%M %z"))
            jo.cell(r, 6, j.inicio.astimezone(dt.timezone.utc).replace(tzinfo=None)).number_format = "dd-mm-yy hh:mm"
            jo.cell(r, 7, j.fin.astimezone(dt.timezone.utc).replace(tzinfo=None)).number_format = "dd-mm-yy hh:mm"
            jo.cell(r, 8, f"=(G{r}-F{r})*24").number_format = "0.0"
            jo.cell(r, 9, f'=IF(A{r}=A{r - 1},(F{r}-G{r - 1})*24,"")' if r > 4 else "").number_format = "0.0"
            jo.cell(r, 10, col_ini.strftime("%H:%M") + "-" + (col_ini + dt.timedelta(minutes=P.cfg["colacion_minutos"])).strftime("%H:%M") if col_ini else "")
            r += 1
    jo.conditional_formatting.add(f"I5:I{r}", FormulaRule(formula=[f'AND(I5<>"",I5<H4)'], fill=F_ROJO))
    jo.conditional_formatting.add(f"I5:I{r}", FormulaRule(formula=[f'AND(I5<>"",I5>=H4,I5<{POL})'], fill=F_AMB))
    for c, wdt in zip("ABCDEFGHIJ", (6, 12, 6, 22, 22, 15, 15, 10, 12, 13)):
        jo.column_dimensions[c].width = wdt
    jo.freeze_panes = "A4"

    # ------------------------------------------------------------------ Resumen por trabajador
    rs = wb.create_sheet("Resumen_Trabajador")
    _cab(rs, 3, ["ID", "Nombre", "Noches " + str(P.anio), "Mañanas", "Tardes", "Domingos trabajados", "Festivos trabajados",
                 "Horas efectivas año", "Semanas con horas extra", "Días libres completos"])
    rs.cell(1, 1, f"RESUMEN {P.anio} POR TRABAJADOR (equidad)").font = BOLD
    for w, t in enumerate(W):
        rr = R0 + w
        r = 4 + w
        fr = rango_fila("Rol_Anual", rr)
        anio = hdr("Rol_Anual", R_ANIO)
        rs.cell(r, 1, t.id), rs.cell(r, 2, t.nombre)
        rs.cell(r, 3, f'=COUNTIFS({fr},"N",{anio},{P.anio})')
        rs.cell(r, 4, f'=COUNTIFS({fr},"M",{anio},{P.anio})')
        rs.cell(r, 5, f'=COUNTIFS({fr},"T",{anio},{P.anio})')
        rs.cell(r, 6, f"=Domingos!{L(cA + 3)}{4 + w}")
        rs.cell(r, 7, f"=Feriados!{L(4 + len(fer))}{4 + w}")
        rs.cell(r, 8, f'=SUMIFS({rango_fila("Horas_Dia", rr)},{hdr("Horas_Dia", R_ANIO)},{P.anio})').number_format = "0"
        rs.cell(r, 9, f'=COUNTIF(Horas_Semanales!D{r_he + w}:{end}{r_he + w},">0")')
        rs.cell(r, 10, f'=COUNTIFS({rango_fila("Horas_Dia", rr)},0,{hdr("Horas_Dia", R_ANIO)},{P.anio})')
    for c in range(3, 11):
        rs.column_dimensions[L(c)].width = 14
    rs.column_dimensions["B"].width = 18
    r = 5 + nW
    rs.cell(r, 2, "Diferencia máx-mín").font = BOLD
    for c in range(3, 11):
        cl = L(c)
        rs.cell(r, c, f"=MAX({cl}4:{cl}{3 + nW})-MIN({cl}4:{cl}{3 + nW})")

    # ------------------------------------------------------------------ Roles mensuales
    for (y, m) in meses:
        if y != P.anio:
            continue
        hm = wb.create_sheet(f"{MESES[m][:3]}-{y}")
        ds = [d for d in dias if d.year == y and d.month == m]
        hm.cell(1, 1, f"ROL {MESES[m].upper()} {y} — {meta['empresa']}").font = Font(bold=True, size=13, color="0C3B82")
        hm.cell(2, 1, "M 07-15 · T 15-23 · N 23-07 (inicia ese día) · S saliente de noche (NO es día libre) · L libre · A ausencia")
        hm.cell(4, 1, "ID"), hm.cell(4, 2, "Nombre")
        prev = dias[idx[ds[0]] - 1] if idx[ds[0]] > 0 else None
        cols = ([prev] if prev else []) + ds
        for k, d in enumerate(cols):
            c = 3 + k
            hm.cell(3, c, DOW[d.weekday()]).alignment = CENT
            hm.cell(4, c, d).number_format = "dd"
            if d.weekday() == 6 or d in P.feriados:
                hm.cell(3, c).fill = F_DOM
                hm.cell(4, c).fill = F_DOM
            if d is prev:
                hm.cell(3, c).fill = F_GRIS
                hm.cell(4, c).fill = F_GRIS
            hm.column_dimensions[L(c)].width = 4
        ctot = 3 + len(cols)
        _cab(hm, 4, ["N", "Domingos libres", "Horas efectivas", "S (salientes)", "L (libres)"], col=ctot)
        for w, t in enumerate(W):
            r = 5 + w
            hm.cell(r, 1, t.id), hm.cell(r, 2, t.nombre)
            for k, d in enumerate(cols):
                hm.cell(r, 3 + k, f"=Rol_Anual!{L(C0 + idx[d])}{R0 + w}").alignment = CENT
            a, b = L(3 + (1 if prev else 0)), L(2 + len(cols))
            hm.cell(r, ctot, f'=COUNTIF({a}{r}:{b}{r},"N")')
            hm.cell(r, ctot + 1, f"=Domingos!{L(4 + meses.index((y, m)))}{4 + w}")
            hm.cell(r, ctot + 2, f'=SUMIFS({rango_fila("Horas_Dia", R0 + w)},{hdr("Horas_Dia", R_MES)},"{y}-{m:02d}")').number_format = "0.0"
            hm.cell(r, ctot + 3, f'=COUNTIF({a}{r}:{b}{r},"S")')
            hm.cell(r, ctot + 4, f'=COUNTIF({a}{r}:{b}{r},"L")')
        _colorear_codigos(hm, f"C5:{L(2 + len(cols))}{4 + nW}")
        hm.conditional_formatting.add(f"{L(ctot + 1)}5:{L(ctot + 1)}{4 + nW}", CellIsRule(operator="lessThan", formula=["2"], fill=F_ROJO))
        r = 6 + nW
        for j, s in enumerate("MTN"):
            hm.cell(r + j, 2, f"Personas en {s}").font = BOLD
            for k, d in enumerate(cols):
                if d is prev:
                    continue
                col = L(3 + k)
                hm.cell(r + j, 3 + k, f'=COUNTIF({col}5:{col}{4 + nW},"{s}")')
                req = P.requerido(idx[d], s)
                hm.conditional_formatting.add(f"{col}{r + j}", CellIsRule(operator="lessThan", formula=[str(req)], fill=F_ROJO))
        hm.cell(r + 4, 1, "La primera columna gris es el último día del mes anterior (muestra quién sale de noche al iniciar el mes).")
        hm.column_dimensions["B"].width = 16
        hm.freeze_panes = "C5"
        hm.page_setup.orientation = "landscape"
        hm.page_setup.fitToWidth = 1

    # ------------------------------------------------------------------ Colaciones
    co = wb.create_sheet("Colaciones")
    _cab(co, 1, ["Fecha inicio turno", "Turno", "ID", "Colación (hora local)", "Personas en el turno", "¿Turno queda atendido durante la colación?"])
    grupos = defaultdict(list)
    for (tid, d), s in rol.items():
        grupos[d, s].append(tid)
    r = 2
    for (d, s), ids in sorted(grupos.items()):
        for tid in sorted(ids):
            off = colaciones[tid, d]
            a = (P.jornadas[idx[d], s].inicio + dt.timedelta(minutes=off)).astimezone(C.TZ)
            co.cell(r, 1, d).number_format = "dd-mm-yyyy"
            co.cell(r, 2, s), co.cell(r, 3, tid)
            co.cell(r, 4, f"{a:%H:%M}-{a + dt.timedelta(minutes=P.cfg['colacion_minutos']):%H:%M}")
            co.cell(r, 5, len(ids))
            co.cell(r, 6, "Sí" if len(ids) >= 2 else "NO: queda sin atención 30 min")
            r += 1
    co.conditional_formatting.add(f"F2:F{r}", FormulaRule(formula=['LEFT(F2,2)="NO"'], fill=F_AMB))
    for c, wdt in zip("ABCDEF", (14, 7, 6, 14, 10, 40)):
        co.column_dimensions[c].width = wdt

    # ------------------------------------------------------------------ Auditoría
    au = wb.create_sheet("Auditoría")
    au.cell(1, 1, "AUDITORÍA AUTOMÁTICA — validador independiente (recalcula desde instantes reales; no usa el código del generador)").font = BOLD
    _cab(au, 3, ["Norma", "Regla", "Trabajador", "Fecha/período", "Estado", "Detalle"])
    r0 = 4
    for k, h in enumerate(hallazgos):
        r = r0 + k
        for c, key in enumerate(("norma", "regla", "trabajador", "fecha", "estado", "detalle"), start=1):
            au.cell(r, c, h[key])
    rN = r0 + len(hallazgos) - 1
    au.conditional_formatting.add(f"E{r0}:E{rN}", CellIsRule(operator="equal", formula=['"INCUMPLE"'], fill=F_ROJO))
    au.conditional_formatting.add(f"E{r0}:E{rN}", CellIsRule(operator="equal", formula=['"ALERTA"'], fill=F_AMB))
    au.conditional_formatting.add(f"E{r0}:E{rN}", CellIsRule(operator="equal", formula=['"OK"'], fill=F_VERDE))
    for c, wdt in zip("ABCDEF", (34, 46, 10, 22, 11, 90)):
        au.column_dimensions[c].width = wdt
    # resumen con fórmulas
    rx = 3
    au.cell(rx - 1, 8, "Resumen por regla").font = BOLD
    _cab(au, rx, ["Regla", "INCUMPLE", "ALERTA", "OK", "INFO"], col=8)
    reglas = sorted({h["regla"] for h in hallazgos} | set(meta["reglas_verificadas"]))
    for k, rg in enumerate(reglas, start=1):
        au.cell(rx + k, 8, rg)
        for j, est in enumerate(("INCUMPLE", "ALERTA", "OK", "INFO")):
            au.cell(rx + k, 9 + j, f'=COUNTIFS($B${r0}:$B${max(rN, r0)},$H{rx + k},$E${r0}:$E${max(rN, r0)},"{est}")')
    au.conditional_formatting.add(f"I{rx + 1}:I{rx + len(reglas)}", CellIsRule(operator="greaterThan", formula=["0"], fill=F_ROJO))
    au.column_dimensions["H"].width = 50

    # ------------------------------------------------------------------ Escenarios
    es = wb.create_sheet("Escenarios")
    es.cell(1, 1, "COMPARACIÓN DE DOTACIONES MÍNIMAS POR TURNO").font = BOLD
    _cab(es, 3, ["Escenario", "Descripción", "Hábil M/T/N", "Dom-fest M/T/N", "Personas que tocan cada domingo",
                 "Cota analítica (trabajadores)", "¿Factible con 12?", "Familias en conflicto con 12", "Dotación mínima verificada"])
    for k, e in enumerate(escenarios, start=4):
        for c, key in enumerate(("clave", "descripcion", "habil", "domfest", "toque_dom", "cota", "con12", "conflicto", "minimo"), start=1):
            es.cell(k, c, e.get(key))
    for c, wdt in zip("ABCDEFGHI", (10, 60, 12, 14, 14, 14, 16, 50, 16)):
        es.column_dimensions[c].width = wdt
    r = 5 + len(escenarios)
    es.cell(r, 1, "Detalle de la cota de domingos:").font = BOLD
    for k, linea in enumerate(cotas_info, start=1):
        es.cell(r + k, 1, linea)

    # ------------------------------------------------------------------ Ausencias
    asim = wb.create_sheet("Simulación_Ausencias")
    asim.cell(1, 1, "AUSENCIAS SIMULTÁNEAS durante un mes completo. Se replanifica solo ese mes sin relajar ninguna regla legal; "
                    "se informa cuántos turnos quedarían bajo la dotación mínima.").font = BOLD
    _cab(asim, 3, ["Mes", "Ausentes", "N° ausentes", "Estado solver", "Turnos bajo el mínimo", "Turnos del mes"])
    for k, f in enumerate(ausencias_sim, start=4):
        for c, key in enumerate(("mes", "ausentes", "k", "estado", "turnos_bajo_minimo", "turnos_del_mes"), start=1):
            asim.cell(k, c, f.get(key))
    if ausencias_sim:
        asim.conditional_formatting.add(f"E4:E{3 + len(ausencias_sim)}", CellIsRule(operator="greaterThan", formula=["0"], fill=F_ROJO))
    for c, wdt in zip("ABCDEF", (10, 22, 10, 14, 18, 14)):
        asim.column_dimensions[c].width = wdt

    wb.save(ruta)
