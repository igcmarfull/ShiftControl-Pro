"""Ejecuta todo: escenarios de dotación, plan anual optimizado, auditoría independiente, ausencias y Excel.

Uso:  python3 ejecutar.py [--config config/prosercom.json] [--segundos 900] [--sin-escenarios] [--sin-ausencias]
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from motor import analisis, excel, salida, vista  # noqa: E402
from motor.datos import cargar  # noqa: E402
from motor.modelo import FAMILIAS, Modelo  # noqa: E402
from motor.validador import Validador  # noqa: E402

BASE = os.path.dirname(os.path.abspath(__file__))


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=os.path.join(BASE, "config", "prosercom.json"))
    ap.add_argument("--segundos", type=float, default=900)
    ap.add_argument("--sin-escenarios", action="store_true")
    ap.add_argument("--sin-ausencias", action="store_true")
    ap.add_argument("--salida", default=os.path.join(BASE, "salidas"))
    ap.add_argument("--rol", help="reutilizar un rol.json ya optimizado (no vuelve a optimizar)")
    a = ap.parse_args()
    os.makedirs(a.salida, exist_ok=True)
    with open(a.config, encoding="utf-8") as fh:
        cfg = json.load(fh)
    n_base = len(cfg["trabajadores"])

    # ---------------------------------------------------------------- 1. escenarios
    escenarios = []
    cotas_txt = []
    if not a.sin_escenarios:
        log("1) Comparación de dotaciones")
        for clave, e in cfg["escenarios"].items():
            P = cargar(a.config, escenario=clave)
            c = analisis.cotas(P)
            st, t = analisis.factible(a.config, clave, n_base)
            fila = {"clave": clave, "descripcion": e["descripcion"],
                    "habil": "/".join(str(e["habil"][s]) for s in "MTN"),
                    "domfest": "/".join(str(e["domingo_festivo"][s]) for s in "MTN"),
                    "toque_dom": c["personas_que_tocan_cada_domingo"], "cota": c["cota_inferior"],
                    "con12": st, "conflicto": "", "minimo": n_base if st in ("OPTIMAL", "FEASIBLE") else None}
            log(f"   {clave}: cota {c['cota_inferior']} · con {n_base}: {st} ({t} s)")
            if st == "INFEASIBLE":
                fams = analisis.diagnosticar(a.config, clave, n_base, log=log)
                fila["conflicto"] = "; ".join(f for f, _ in fams)
                n_min, _ = analisis.dotacion_minima(a.config, clave, max(n_base + 1, c["cota_inferior"]), log=log)
                fila["minimo"] = n_min
            escenarios.append(fila)
            cotas_txt.append(
                f"Escenario {clave}: cada domingo lo tocan al menos {c['personas_que_tocan_cada_domingo']} personas "
                f"(noche del sábado + mañana + tarde + noche del domingo, contando la mayor de las dos noches). "
                f"En {P.anio} hay {c['domingos_en_anio']} domingos; cada persona debe tener libres al menos "
                f"{c['domingos_libres_minimos_por_persona']} (2 por mes + 7 del art. 38 bis), así que puede trabajar "
                f"como máximo {c['domingos_trabajables_por_persona']}. Cota: {c['cota_domingos_anual']} trabajadores. "
                f"Feriados irrenunciables (alternancia): {c['cota_irrenunciables']}. Horas: {c['cota_horas']}.")
        salida.guardar_json(os.path.join(a.salida, "escenarios.json"), escenarios)

    # ---------------------------------------------------------------- 2. plan principal
    esc = cfg["escenario_dotacion"]
    log(f"2) Plan anual optimizado: escenario {esc}, {n_base} trabajadores, hasta {a.segundos:.0f} s")
    P = cargar(a.config, escenario=esc)
    if a.rol:
        prev = json.load(open(os.path.join(a.salida, "resultado.json"), encoding="utf-8"))
        rol_prev = {(x["id"], dt.date.fromisoformat(x["fecha"])): x["turno"] for x in json.load(open(a.rol, encoding="utf-8"))}
        from motor.modelo import Resultado
        r = Resultado(prev["estado"], rol_prev, prev.get("objetivo"), [], {"cota": prev.get("cota"), "tiempo_s": 0})
        if os.path.exists(os.path.join(a.salida, "escenarios.json")) and a.sin_escenarios:
            escenarios = json.load(open(os.path.join(a.salida, "escenarios.json"), encoding="utf-8"))
            for clave in cfg["escenarios"]:
                c = analisis.cotas(cargar(a.config, escenario=clave))
                cotas_txt.append(
                    f"Escenario {clave}: cada domingo lo tocan al menos {c['personas_que_tocan_cada_domingo']} personas; "
                    f"cada persona puede trabajar como máximo {c['domingos_trabajables_por_persona']} de {c['domingos_en_anio']} domingos "
                    f"(libres mínimos {c['domingos_libres_minimos_por_persona']}: 2 por mes + 7 del art. 38 bis). "
                    f"Cotas: domingos {c['cota_domingos_anual']}, irrenunciables {c['cota_irrenunciables']}, horas {c['cota_horas']}.")
    else:
        r = Modelo(P).resolver(segundos=a.segundos)
    log(f"   estado {r.estado}, objetivo {r.objetivo}, cota {r.detalle.get('cota')}, {r.detalle['tiempo_s']} s")
    if r.rol is None:
        log("   SIN SOLUCIÓN VÁLIDA: no se genera rol. Revise escenarios.json para el diagnóstico.")
        salida.guardar_json(os.path.join(a.salida, "resultado.json"), {"estado": r.estado})
        return 2
    rol = r.rol
    col = salida.asignar_colaciones(rol, P.cfg)

    # ---------------------------------------------------------------- 3. validación independiente
    log("3) Validación independiente")
    trab_cfg = [{**cfg["trabajadores_por_defecto"], **t} for t in cfg["trabajadores"]]
    V = Validador(P.cfg, trab_cfg, rol, col, P.escenario, P.dias, P.anio, P.feriados)
    hall = V.validar()
    inc = [h for h in hall if h["estado"] == "INCUMPLE"]
    ale = [h for h in hall if h["estado"] == "ALERTA"]
    log(f"   {len(inc)} incumplimientos · {len(ale)} alertas")
    for h in inc[:20]:
        log("   INCUMPLE", h)

    # ---------------------------------------------------------------- 4. ausencias
    aus = []
    if not a.sin_ausencias:
        log("4) Simulación de ausencias simultáneas")
        aus = analisis.simular_ausencias(P, rol, [(P.anio, 2), (P.anio, 9)], ks=(1, 2, 3), combinaciones=2,
                                         segundos=60, log=log)
        salida.guardar_json(os.path.join(a.salida, "ausencias.json"), aus)
    elif a.rol and os.path.exists(os.path.join(a.salida, "ausencias.json")):
        aus = json.load(open(os.path.join(a.salida, "ausencias.json"), encoding="utf-8"))

    # ---------------------------------------------------------------- 5. salidas
    log("5) Archivos")
    reglas = sorted({h["regla"] for h in hall})
    meta = {"empresa": cfg["empresa"], "escenario": esc, "reglas_verificadas": reglas,
            "leeme": leeme(cfg, P, r, inc, ale, escenarios)}
    xlsx = os.path.join(a.salida, f"Rol_Prosercom_{P.anio}.xlsx")
    excel.construir(xlsx, P, rol, col, hall, escenarios, aus, cotas_txt, meta)
    vista.construir(os.path.join(a.salida, f"Rol_Prosercom_{P.anio}.html"), P, rol, hall, f"Rol de turnos {P.anio}",
                    f"Escenario {esc} · {n_base} trabajadores · {len(inc)} incumplimientos legales")
    salida.guardar_json(os.path.join(a.salida, "auditoria.json"), hall)
    salida.guardar_json(os.path.join(a.salida, "rol.json"),
                        [{"id": k[0], "fecha": k[1].isoformat(), "turno": v} for k, v in sorted(rol.items(), key=lambda kv: (kv[0][1], kv[0][0]))])
    salida.guardar_json(os.path.join(a.salida, "shiftcontrol_plans.json"),
                        salida.paquete_shiftcontrol(P, rol, dt.date(P.anio, 1, 1), dt.date(P.anio, 12, 31), hall,
                                                    f"Plan anual {P.anio}"))
    salida.guardar_json(os.path.join(a.salida, "resultado.json"),
                        {"estado": r.estado, "objetivo": r.objetivo, "cota": r.detalle.get("cota"),
                         "incumplimientos": len(inc), "alertas": len(ale), "escenario": esc})
    log("   listo:", xlsx)
    return 0 if not inc else 1


def leeme(cfg, P, r, inc, ale, escenarios):
    L = []
    L.append(f"ROL DE TURNOS {P.anio} — {cfg['empresa']}")
    L.append("")
    L.append("■ ESTADO")
    L.append(f"Solver: {r.estado}. Auditoría independiente: {len(inc)} incumplimiento(s) legal(es)/contractual(es), {len(ale)} alerta(s) "
             "(alertas = política interna de 12 h, colación sin cobertura cuando hay una sola persona, o feriados irrenunciables "
             "que deben darse el año siguiente).")
    L.append("ESTE ROL ES UN BORRADOR TÉCNICO: usa datos SUPUESTOS (ver hoja Léeme más abajo y DATOS_FALTANTES.md). "
             "No debe publicarse sin reemplazar esos datos y sin revisión de un abogado laboral.")
    L.append("")
    L.append("■ CÓMO LEER")
    L.append("Rol_Anual es la fuente: cada celda indica la jornada que EMPIEZA ese día (M 07-15, T 15-23, N 23-07). "
             "S = saliente de noche: el trabajador salió a las 07:00, por lo tanto ese día NO cuenta como día libre ni como domingo libre. "
             "L = día completo libre (00:00-24:00).")
    L.append("Si cambia un código en Rol_Anual, se recalculan Horas_Dia, Horas_Semanales, Descanso_Semanal, Domingos, Feriados, "
             "Resumen_Trabajador y los roles mensuales; las celdas rojas son incumplimientos.")
    L.append("La hoja Jornadas tiene inicio y término exactos (con zona horaria) y el descanso entre jornadas. "
             "La hoja Auditoría es el resultado del validador independiente (no se recalcula en Excel: volver a correr el motor).")
    L.append("")
    L.append("■ REGLAS APLICADAS (obligatorias)")
    for k, v in FAMILIAS.items():
        if k == "POLITICA_12H" and not cfg.get("politica_descanso_interno_obligatoria"):
            L.append("· Política 12 h: PREFERENCIA (no obligación legal); se minimiza y se informa como alerta.")
            continue
        L.append(f"· {v}")
    L.append("")
    L.append("■ SUPUESTOS DE ESTA VERSIÓN (reemplazar con datos reales)")
    L.append("· Fecha de ingreso de todos = 01-01-2027 (define el año de contrato del art. 38 bis).")
    L.append("· Diciembre 2026 se planificó junto con 2027 solo para controlar la frontera: debe reemplazarse por el rol REAL.")
    L.append("· Sin historial de feriados irrenunciables 2026: se reparte la mitad libre en 2027 y el resto queda pendiente para 2028.")
    L.append("· Sin vacaciones, licencias ni días libres pactados cargados. Sin pacto de horas extra, ni de 22 bis, ni sistema excepcional.")
    L.append("· La colación se asigna en tramos escalonados a partir de 3,5 h de iniciado el turno.")
    L.append("· Feriados calculados por regla legal; verificar con el calendario oficial (podría haber feriados nuevos o elecciones).")
    L.append("")
    L.append("■ ESCENARIOS")
    for e in escenarios:
        L.append(f"· {e['clave']}: {e['descripcion']} → con 12: {e['con12']}; mínimo verificado: {e['minimo']}"
                 + (f"; reglas que chocan: {e['conflicto']}" if e['conflicto'] else ""))
    return L


if __name__ == "__main__":
    sys.exit(main())
