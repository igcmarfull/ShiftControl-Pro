"""Replanifica el rol desde una fecha de corte, dejando fijo lo que realmente se trabajó antes.

Uso:
  python3 replanificar.py --desde 2027-04-01 --real datos/registro_real.csv
  python3 replanificar.py --desde 2027-04-01 --real plans_exportados_de_shiftcontrol.json --segundos 600

  --desde     primer día que se vuelve a planificar (normalmente el 1 del mes siguiente).
  --real      registro de lo realmente trabajado ANTES del corte (CSV id,fecha,turno; JSON propio; o el
              JSON de plans de ShiftControl). Se aceptan también ausencias futuras (A) ya conocidas:
              licencias o vacaciones. Lo que no venga en el registro se asume trabajado según el rol vigente.
  --previo    rol vigente (por defecto salidas/rol.json). Cambiarlo cuesta: se prefiere tocar lo mínimo,
              sobre todo en las dos primeras semanas.

Salidas en salidas/replan_<fecha>/: rol.json, cambios.json, auditoria.json, shiftcontrol_plans.json,
Rol_Prosercom_<año>.xlsx, Rol_Prosercom_<año>.html y resultado.json.
"""
from __future__ import annotations

import argparse
import copy
import datetime as dt
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from motor import analisis, excel, replanificar as R, salida, vista  # noqa: E402
from motor.datos import cargar  # noqa: E402
from motor.modelo import Modelo  # noqa: E402
from motor.validador import Validador  # noqa: E402

BASE = os.path.dirname(os.path.abspath(__file__))


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def fecha_inicio(h) -> str:
    return str(h.get("fecha", "")).split("..")[0][:10]


def main():
    ap = argparse.ArgumentParser(description="Replanificar el rol desde una fecha de corte")
    ap.add_argument("--desde", required=True, help="AAAA-MM-DD, primer día a replanificar")
    ap.add_argument("--real", help="registro real (CSV o JSON)")
    ap.add_argument("--previo", default=os.path.join(BASE, "salidas", "rol.json"))
    ap.add_argument("--config", default=os.path.join(BASE, "config", "prosercom.json"))
    ap.add_argument("--segundos", type=float, default=300)
    ap.add_argument("--salida")
    a = ap.parse_args()

    desde = dt.date.fromisoformat(a.desde)
    out = a.salida or R.carpeta_por_defecto(BASE, desde)
    os.makedirs(out, exist_ok=True)
    with open(a.config, encoding="utf-8") as fh:
        cfg = json.load(fh)
    P = cargar(a.config)
    previo = R.leer_rol(a.previo)
    try:
        registro = R.leer_registro_real(a.real) if a.real else []
        P0 = copy.deepcopy(P)
        corte, fijar, aus_extra, avisos, origen = R.preparar(P, desde, previo, registro)
    except R.ErrorDatos as e:
        log("ERROR EN LOS DATOS:", e)
        return 3
    log(f"Corte {desde}: {len(registro)} registros reales · días fijados: {origen}")
    for x in avisos:
        log("  aviso:", x)

    log(f"Optimizando desde {desde} hasta {P.dias[-1]} (máx. {a.segundos:.0f} s)")
    r = Modelo(P, fijar=fijar, corte=corte, previo=previo).resolver(segundos=a.segundos)
    log(f"  estado {r.estado}, objetivo {r.objetivo}, {r.detalle['tiempo_s']} s")
    if r.rol is None:
        log("  SIN SOLUCIÓN: con lo ya trabajado no existe un rol que cumpla todas las reglas desde el corte.")
        def fabrica(fams):
            Q = copy.deepcopy(P0)
            _, fj, _, _, _ = R.preparar(Q, desde, previo, registro)
            return Modelo(Q, familias_activas=fams, fijar=fj, corte=corte)
        fams = analisis.diagnosticar_modelo(fabrica, P.cfg, segundos=120, log=log) if r.estado == "INFEASIBLE" else []
        for f, d in fams:
            log(f"  regla en conflicto: {f} — {d}")
        salida.guardar_json(os.path.join(out, "resultado.json"),
                            {"estado": r.estado, "desde": desde.isoformat(), "conflicto": [f for f, _ in fams], "avisos": avisos})
        return 2

    rol = r.rol
    col = salida.asignar_colaciones(rol, P.cfg)
    trab_cfg = []
    for t in cfg["trabajadores"]:
        tc = {**cfg["trabajadores_por_defecto"], **t}
        tc["ausencias"] = list(tc.get("ausencias", [])) + [
            {"desde": d.isoformat(), "hasta": d.isoformat()} for d in sorted(aus_extra.get(tc["id"], ()))]
        trab_cfg.append(tc)
    hall = Validador(P.cfg, trab_cfg, rol, col, P.escenario, P.dias, P.anio, P.feriados).validar()
    for h in hall:
        h["momento"] = "ocurrido" if fecha_inicio(h)[:4].isdigit() and fecha_inicio(h) < desde.isoformat() else "plan"
    inc_fut = [h for h in hall if h["estado"] == "INCUMPLE" and h["momento"] == "plan"]
    inc_pas = [h for h in hall if h["estado"] == "INCUMPLE" and h["momento"] == "ocurrido"]
    ale = [h for h in hall if h["estado"] == "ALERTA"]
    log(f"Auditoría: {len(inc_fut)} incumplimientos en el plan nuevo · {len(inc_pas)} ya ocurridos antes del corte · {len(ale)} alertas")
    for h in inc_fut[:20]:
        log("  INCUMPLE", h)

    dif = R.cambios(P, desde, previo, rol)
    en_14 = [c for c in dif if dt.date.fromisoformat(c["fecha"]) < desde + dt.timedelta(days=14)]
    log(f"Cambios respecto del rol vigente: {len(dif)} días-trabajador ({len(en_14)} en las dos primeras semanas)")

    anio = P.anio
    titulo = f"Rol de turnos {anio}"
    sub = (f"Replanificado desde el {desde.day} de {excel.MESES[desde.month].lower()} · {len(P.trabajadores)} trabajadores · "
           f"{len(inc_fut)} incumplimientos en el plan nuevo")
    vista.construir(os.path.join(out, f"Rol_Prosercom_{anio}.html"), P, rol, hall, titulo, sub,
                    corte=desde, cambios=dif, avisos=avisos)
    meta = {"empresa": cfg["empresa"], "escenario": cfg["escenario_dotacion"],
            "reglas_verificadas": sorted({h["regla"] for h in hall}),
            "leeme": leeme(cfg, desde, r, inc_fut, inc_pas, ale, dif, avisos, origen)}
    excel.construir(os.path.join(out, f"Rol_Prosercom_{anio}.xlsx"), P, rol, col, hall, [], [], [], meta)
    salida.guardar_json(os.path.join(out, "rol.json"),
                        [{"id": k[0], "fecha": k[1].isoformat(), "turno": v} for k, v in sorted(rol.items(), key=lambda kv: (kv[0][1], kv[0][0]))])
    salida.guardar_json(os.path.join(out, "cambios.json"), dif)
    salida.guardar_json(os.path.join(out, "auditoria.json"), hall)
    salida.guardar_json(os.path.join(out, "shiftcontrol_plans.json"),
                        salida.paquete_shiftcontrol(P, rol, desde, dt.date(anio, 12, 31), hall,
                                                    f"Replanificación desde {desde.isoformat()}", corte=desde))
    salida.guardar_json(os.path.join(out, "resultado.json"),
                        {"estado": r.estado, "desde": desde.isoformat(), "objetivo": r.objetivo,
                         "incumplimientos_plan": len(inc_fut), "incumplimientos_ocurridos": len(inc_pas),
                         "alertas": len(ale), "cambios": len(dif), "cambios_primeras_2_semanas": len(en_14),
                         "dias_fijados": origen, "avisos": avisos})
    log("Listo:", out)
    return 0 if not inc_fut else 1


def leeme(cfg, desde, r, inc_fut, inc_pas, ale, dif, avisos, origen):
    L = [f"ROL REPLANIFICADO DESDE EL {desde.strftime('%d-%m-%Y')} — {cfg['empresa']}", ""]
    L.append("■ QUÉ SE HIZO")
    L.append(f"Los días anteriores al {desde.strftime('%d-%m-%Y')} quedaron fijos con lo realmente trabajado "
             f"({origen['real']} días-trabajador del registro real; {origen['plan_previo']} asumidos según el rol vigente). "
             "Desde esa fecha se volvió a optimizar el resto del año con todas las reglas legales.")
    L.append("Las reglas anuales siguen contando el año completo: domingos del art. 38 bis, feriados irrenunciables y reparto "
             "parejo de noches y domingos. Si en los meses ya trabajados alguien quedó atrasado, el plan nuevo lo compensa.")
    L.append(f"Cambios respecto del rol vigente: {len(dif)} días-trabajador (se minimizan, sobre todo en las dos primeras semanas).")
    L.append("")
    L.append("■ ESTADO")
    L.append(f"Solver: {r.estado}. Plan nuevo: {len(inc_fut)} incumplimiento(s). Ya ocurridos antes del corte: {len(inc_pas)} "
             "(no se pueden corregir; quedan informados en Auditoría). Alertas: " + str(len(ale)) + ".")
    for x in avisos:
        L.append("· " + x)
    L.append("")
    L.append("■ CÓMO LEER")
    L.append("Rol_Anual: jornada que EMPIEZA cada día (M 07-15, T 15-23, N 23-07). S = saliente de noche (no es día libre). "
             "L = libre. A = ausencia (licencia, vacaciones o permiso).")
    L.append("ESTE ROL SIGUE USANDO LOS DATOS SUPUESTOS de la configuración (ver DATOS_FALTANTES.md).")
    return L


if __name__ == "__main__":
    sys.exit(main())
