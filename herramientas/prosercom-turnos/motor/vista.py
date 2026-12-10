"""Vista web del rol (un solo archivo HTML) con la estética de la aplicación de Prosercom.

Reproduce la «Planificación mensual» de ShiftControl Pro: tokens de color de `src/ui-papel.css` con la
paleta de `src/brand-prosercom.css`, grilla con nombre fijo a la izquierda, fichas de turno con los colores
de la aplicación (mañana = B naranja, tarde = C violeta, noche = A azul) y tema claro u oscuro.
El archivo es autónomo: datos, estilos y logo van incrustados; se abre con doble clic, sin servidor.
"""
from __future__ import annotations

import base64
import datetime as dt
import html
import json
import os

from .salida import codigo_dia

RAIZ_APP = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
LOGO = os.path.join(RAIZ_APP, "src", "assets", "prosercom-mark.png")


def _logo_b64() -> str | None:
    try:
        with open(LOGO, "rb") as fh:
            return "data:image/png;base64," + base64.b64encode(fh.read()).decode()
    except OSError:
        return None


def construir(ruta: str, P, rol: dict, hallazgos: list[dict], titulo: str, subtitulo: str,
              corte: dt.date | None = None, cambios: list[dict] | None = None, avisos: list[str] | None = None):
    anio = P.anio
    dias = [d for d in P.dias if d.year == anio]
    trab = []
    for t in P.trabajadores:
        cods = "".join(codigo_dia(rol, t.id, d, t.ausencias) for d in dias)
        horas = {}
        for d in dias:
            mins = 0
            for s in ("M", "T", "N"):
                if rol.get((t.id, d)) == s:
                    mins += P.jornadas[P.idx[d], s].efectivo_por_dia.get(d, 0)
            ayer = d - dt.timedelta(days=1)
            if ayer in P.idx and rol.get((t.id, ayer)) == "N":
                mins += P.jornadas[P.idx[ayer], "N"].efectivo_por_dia.get(d, 0)
            horas[d.month] = horas.get(d.month, 0) + mins
        trab.append({"id": t.id, "nombre": t.nombre, "jornada": t.jornada_min / 60, "c": cods,
                     "hm": {str(k): round(v / 60, 1) for k, v in horas.items()}})
    req = {}
    for d in dias:
        i = P.idx[d]
        req[d.isoformat()] = [P.requerido(i, s) for s in ("M", "T", "N")]
    datos = {
        "anio": anio, "desde": dias[0].isoformat(), "n": len(dias),
        "trab": trab, "req": req,
        "fer": {d.isoformat(): n for d, n in P.feriados.items() if d.year == anio},
        "hall": [h for h in hallazgos if h["estado"] in ("INCUMPLE", "ALERTA")],
        "corte": corte.isoformat() if corte else None,
        "cambios": [f"{c['id']}|{c['fecha']}" for c in (cambios or [])],
        "turnos": {s: [P.cfg["turnos"][s]["inicio"], P.cfg["turnos"][s]["fin"]] for s in ("M", "T", "N")},
        "avisos": avisos or [],
    }
    logo = _logo_b64()
    marca = (f'<img src="{logo}" alt="Prosercom">' if logo else '<b>P</b>')
    doc = (PLANTILLA
           .replace("{{TITULO}}", html.escape(titulo))
           .replace("{{SUBTITULO}}", html.escape(subtitulo))
           .replace("{{MARCA}}", marca)
           .replace("{{DATOS}}", json.dumps(datos, ensure_ascii=False).replace("</", "<\\/")))
    with open(ruta, "w", encoding="utf-8") as fh:
        fh.write(doc)
    return ruta


PLANTILLA = r"""<!DOCTYPE html>
<html lang="es-CL">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{TITULO}} · Prosercom</title>
<style>
/* Tokens de src/ui-papel.css con la paleta de src/brand-prosercom.css */
body.light{
  --bg:#f5f6fa;--panel:#fff;--panel2:#f6f7fb;--panel3:#eceff5;--line:#e3e6ee;--text:#151a26;--muted:#687083;
  --blue:#0f4c9c;--green:#2f9e44;--yellow:#c77d08;--red:#d9455b;--orange:#e0701b;--purple:#7357e0;--cyan:#1d6fd6;
  --shadow:0 1px 2px rgba(16,24,40,.05),0 8px 20px -12px rgba(16,24,40,.14);
  --act-bg:#e8f0fb;--act-fg:#0c3b82;--soft-bd:#cfe0f5;--dan-bg:#fff1f3;--dan-fg:#c0314a;--dan-bd:#ffd3da;
  --ok-bg:#e6f5ea;--ok-fg:#1b7a32;--ok-bd:#bfe3c8;--warn-bg:#fff6e6;--warn-fg:#a15c00;--warn-bd:#ffe0a8;--pri-bg:#0c3b82;--pri-fg:#fff;
  --head:#f3f6fa;--head-fg:#526071;--weekend:#fafbfc;
  --tM-bg:rgba(255,159,67,.18);--tM-fg:#b4530a;--tT-bg:rgba(155,108,255,.16);--tT-fg:#5b3cc4;
  --tN-bg:rgba(15,76,156,.12);--tN-fg:#0c3b82;--tA-bg:rgba(255,101,101,.16);--tA-fg:#c0314a;--tF:#1d6fd6;
}
body:not(.light){
  --bg:#0c0f15;--panel:#141922;--panel2:#1a202b;--panel3:#232a38;--line:#262d3b;--text:#eef1f7;--muted:#8f98ad;
  --blue:#5c9aea;--green:#4cc364;--yellow:#f0b43a;--red:#f26b7f;--orange:#f58a3d;--purple:#a08cf5;--cyan:#6db2f5;
  --shadow:0 1px 2px rgba(0,0,0,.4),0 14px 30px -18px rgba(0,0,0,.8);
  --act-bg:rgba(92,154,234,.16);--act-fg:#dbe9ff;--soft-bd:rgba(92,154,234,.32);--dan-bg:rgba(242,107,127,.12);--dan-fg:#ffb0bb;--dan-bd:rgba(242,107,127,.32);
  --ok-bg:rgba(76,195,100,.14);--ok-fg:#8be3a0;--ok-bd:rgba(76,195,100,.34);--warn-bg:rgba(240,180,58,.12);--warn-fg:#f6cd78;--warn-bd:rgba(240,180,58,.3);--pri-bg:#eef1f7;--pri-fg:#10131a;
  --head:#121820;--head-fg:#bbc4cf;--weekend:rgba(255,255,255,.018);
  --tM-bg:rgba(255,159,67,.18);--tM-fg:#ffc181;--tT-bg:rgba(155,108,255,.18);--tT-fg:#c7b0ff;
  --tN-bg:rgba(79,140,255,.18);--tN-fg:#9ab9ff;--tA-bg:rgba(255,101,101,.18);--tA-fg:#ffaaaa;--tF:#80eee4;
}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:14px}
.main{max-width:1680px;margin:0 auto;padding:28px 32px 48px}
.topbar{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:20px}
.brand{display:flex;align-items:center;gap:14px}
.brand-mark{width:46px;height:46px;border-radius:12px;background:#fff;border:1px solid rgba(120,135,170,.28);padding:6px;display:grid;place-items:center;overflow:hidden}
.brand-mark img{width:100%;height:100%;object-fit:contain}
.section-kicker{font-size:11px;letter-spacing:.12em;font-weight:700;color:var(--blue);text-transform:uppercase}
h2{margin:2px 0 2px;font-size:27px;font-weight:700;letter-spacing:-.035em}
.topbar p{margin:0;color:var(--muted)}
.actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.btn{height:36px;padding:0 13px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--text);font:inherit;font-weight:550;cursor:pointer;box-shadow:0 1px 1px rgba(16,24,40,.06);display:inline-flex;align-items:center;gap:7px}
.btn:hover{background:var(--panel2)}
.btn.primary{background:var(--pri-bg);color:var(--pri-fg);border-color:var(--pri-bg)}
.month-nav{display:flex;align-items:center;gap:6px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:3px}
.month-nav button{width:32px;height:30px;border:0;border-radius:9px;background:transparent;color:var(--text);font-size:18px;cursor:pointer}
.month-nav button:hover{background:var(--panel2)}
.month-nav select{border:0;background:transparent;color:var(--text);font:inherit;font-weight:650;padding:0 6px;cursor:pointer}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);padding:15px 17px}
.kpi span{display:block;color:var(--muted);font-size:12px;font-weight:600}
.kpi strong{display:block;font-size:26px;letter-spacing:-.03em;margin-top:4px}
.kpi small{color:var(--muted);font-size:12px}
.chip{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:99px;font-size:11.5px;font-weight:650;border:1px solid}
.chip.ok{background:var(--ok-bg);color:var(--ok-fg);border-color:var(--ok-bd)}
.chip.bad{background:var(--dan-bg);color:var(--dan-fg);border-color:var(--dan-bd)}
.chip.warn{background:var(--warn-bg);color:var(--warn-fg);border-color:var(--warn-bd)}
.chip.info{background:var(--act-bg);color:var(--act-fg);border-color:var(--soft-bd)}
.card{background:var(--panel);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow)}
.card-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid var(--line)}
.card-head h3{margin:0;font-size:15px;letter-spacing:-.01em}
.legend{display:flex;gap:12px;flex-wrap:wrap;color:var(--muted);font-size:11.5px;align-items:center}
.legend span{display:inline-flex;align-items:center;gap:6px}
.calendar-shell{overflow:auto;border-radius:0 0 16px 16px}
.grid{display:grid;min-width:1180px}
.grid>div{border-right:1px solid var(--line);border-bottom:1px solid var(--line)}
.h{position:sticky;top:0;z-index:5;background:var(--head);color:var(--head-fg);text-align:center;font-size:10.5px;padding:7px 2px;line-height:1.25}
.h b{display:block;font-size:12px;color:var(--text)}
.h.dom b,.h.fer b{color:var(--blue)}
.h.fer{box-shadow:inset 0 -3px 0 var(--tF)}
.h.hoy{background:var(--act-bg)}
.name{position:sticky;left:0;z-index:4;background:var(--panel);padding:8px 10px;display:flex;align-items:center;gap:9px;min-width:0}
.h.sticky{left:0;z-index:7;text-align:left;padding-left:12px}
.h.sum{right:0;z-index:7}
.avatar{width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:var(--act-bg);color:var(--act-fg);font-size:11px;font-weight:800;flex:none}
.name strong{display:block;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.name small{display:block;color:var(--muted);font-size:10.5px}
.ns{display:none}
.cell{min-height:44px;display:grid;place-items:center;position:relative}
.cell.we{background:var(--weekend)}
.cell.past{opacity:.55}
.cell.cut{box-shadow:inset 2px 0 0 var(--blue)}
.dot{width:25px;height:25px;border-radius:8px;display:grid;place-items:center;font-size:10.5px;font-weight:800;font-style:normal}
.dot.M{background:var(--tM-bg);color:var(--tM-fg)}.dot.T{background:var(--tT-bg);color:var(--tT-fg)}
.dot.N{background:var(--tN-bg);color:var(--tN-fg)}.dot.A{background:var(--tA-bg);color:var(--tA-fg)}
.dot.S{width:auto;height:auto;font-size:9px;font-weight:700;color:var(--muted);background:transparent}
.chg:after{content:"";position:absolute;right:4px;top:4px;width:7px;height:7px;border-radius:50%;background:var(--blue)}
.sum{position:sticky;right:0;z-index:4;background:var(--panel);padding:6px 9px;font-size:10.5px;color:var(--muted);line-height:1.45;white-space:nowrap}
.sum b{color:var(--text)}
.cov{position:sticky;left:0;z-index:4;background:var(--panel2);padding:6px 12px;font-size:11px;font-weight:650;color:var(--muted);display:flex;align-items:center;gap:8px}
.covc{display:grid;place-items:center;font-size:11px;font-weight:700;background:var(--panel2);min-height:28px}
.covc.lo{background:var(--warn-bg);color:var(--warn-fg)}
.covc.bad{background:var(--dan-bg);color:var(--dan-fg)}
.covs{background:var(--panel2);position:sticky;right:0;z-index:4}
.cols{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:16px;margin-top:16px}
.cols>section{min-width:0}
.list{padding:6px 18px 14px}
.row{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--line)}
.row:last-child{border-bottom:0}
.row .t{font-size:12.5px;font-weight:600}
.row .d{font-size:11.5px;color:var(--muted);margin-top:2px}
.empty{padding:22px 18px;color:var(--muted);font-size:13px}
.notice{margin:0 0 16px;padding:11px 13px;border:1px solid var(--line);background:var(--panel2);border-radius:12px;color:var(--muted);font-size:12.5px}
.notice b{color:var(--text)}
table.mini{width:100%;border-collapse:collapse;font-size:12px}
table.mini th{text-align:left;color:var(--muted);font-weight:600;font-size:11px;padding:8px 18px;border-bottom:1px solid var(--line)}
table.mini td{padding:8px 18px;border-bottom:1px solid var(--line)}
table.mini tr:last-child td{border-bottom:0}
.foot{margin-top:18px;color:var(--muted);font-size:11.5px}
@media (max-width:980px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.cols{grid-template-columns:1fr}}
@media (max-width:820px){.main{padding:16px 14px 40px}h2{font-size:22px}.name small{display:none}.nf{display:none}.ns{display:inline}.name{padding:6px 7px;gap:6px}.name strong{font-size:11.5px}.avatar{width:26px;height:26px;font-size:10px}.sum,.h.sum,.covs{position:static}.actions{width:100%}.month-nav{flex:1}.month-nav select{flex:1}#tabla{overflow-x:auto}.cov{font-size:10px;padding:6px 7px}}
@media print{
  @page{size:A4 landscape;margin:8mm}
  body{background:#fff}.actions,.cols,.foot,.notice.avisos{display:none}.main{padding:0;max-width:none}
  .card,.kpi{box-shadow:none}.calendar-shell{overflow:visible}.grid{min-width:0}
  .h,.name,.sum,.cov{position:static}.cell{min-height:30px}.dot{width:20px;height:20px;font-size:9px}
}
</style>
</head>
<body class="light">
<main class="main">
  <div class="topbar">
    <div class="brand">
      <div class="brand-mark">{{MARCA}}</div>
      <div>
        <div class="section-kicker">Prosercom · Planificación</div>
        <h2>{{TITULO}}</h2>
        <p>{{SUBTITULO}}</p>
      </div>
    </div>
    <div class="actions">
      <div class="month-nav">
        <button type="button" id="prev" aria-label="Mes anterior">‹</button>
        <select id="mes" aria-label="Mes"></select>
        <button type="button" id="next" aria-label="Mes siguiente">›</button>
      </div>
      <button class="btn" type="button" id="tema">Tema oscuro</button>
      <button class="btn primary" type="button" onclick="window.print()">Imprimir mes</button>
    </div>
  </div>
  <div id="avisos"></div>
  <section class="kpis" id="kpis"></section>
  <section class="card">
    <div class="card-head">
      <h3 id="tituloMes"></h3>
      <div class="legend" id="leyenda"></div>
    </div>
    <div class="calendar-shell"><div class="grid" id="grid"></div></div>
  </section>
  <div class="cols">
    <section class="card">
      <div class="card-head"><h3>Revisión legal del mes</h3><span id="chipRev"></span></div>
      <div class="list" id="revision"></div>
    </section>
    <section class="card">
      <div class="card-head"><h3>Horas y domingos por trabajador</h3></div>
      <div id="tabla"></div>
    </section>
  </div>
  <p class="foot">Cada celda indica el turno que <b>empieza</b> ese día. Noche = entra a las 23:00 y sale a las 07:00 del día siguiente;
  «sal.» = saliente de noche (no cuenta como día libre). En ShiftControl la noche se registra como turno A en el día en que termina.
  Generado por el planificador de turnos (herramientas/prosercom-turnos).</p>
</main>
<script>
const D = {{DATOS}};
const MESES=["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
const DOW=["D","L","M","X","J","V","S"];
const NOMBRE={M:"Mañana",T:"Tarde",N:"Noche",A:"Ausencia",S:"Saliente de noche",L:"Libre"};
const base=new Date(D.desde+"T12:00:00");
const fechas=[...Array(D.n)].map((_,k)=>{const f=new Date(base);f.setDate(base.getDate()+k);return f});
const iso=f=>f.getFullYear()+"-"+String(f.getMonth()+1).padStart(2,"0")+"-"+String(f.getDate()).padStart(2,"0");
const cambios=new Set(D.cambios);
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const ini=(n,id)=>{const p=n.split(/\s+/).filter(w=>/^[A-Za-zÁÉÍÓÚÑ]/.test(w));return p.length>=2?(p[0][0]+p[1][0]).toUpperCase():id.replace(/^T0?/,'T')};
let mes=D.corte?Number(D.corte.slice(5,7))-1:0;

$("mes").innerHTML=MESES.map((m,k)=>`<option value="${k}">${m} ${D.anio}</option>`).join("");
$("prev").onclick=()=>{if(mes>0){mes--;pintar()}};
$("next").onclick=()=>{if(mes<11){mes++;pintar()}};
$("mes").onchange=e=>{mes=Number(e.target.value);pintar()};
$("tema").onclick=()=>{document.body.classList.toggle("light");$("tema").textContent=document.body.classList.contains("light")?"Tema oscuro":"Tema claro"};
$("leyenda").innerHTML=["M","T","N"].map(s=>`<span><i class="dot ${s}">${s}</i>${NOMBRE[s]} ${D.turnos[s][0]}–${D.turnos[s][1]}</span>`).join("")
  +`<span><i class="dot S">sal.</i>Saliente</span><span><i class="dot A">A</i>Ausencia</span>`
  +(D.cambios.length?`<span><i class="dot chg" style="position:relative;width:12px"></i>Cambio vs rol vigente</span>`:"");
if(D.avisos.length) $("avisos").innerHTML=`<div class="notice avisos">${D.avisos.map(a=>"· "+esc(a)).join("<br>")}</div>`;

function pintar(){
  $("mes").value=mes;
  const idx=fechas.map((f,k)=>[f,k]).filter(([f])=>f.getMonth()===mes);
  const nd=idx.length;
  const g=$("grid");
  const movil=matchMedia('(max-width:820px)').matches;
  g.style.gridTemplateColumns=movil?`104px repeat(${nd},32px) 118px`:`188px repeat(${nd},minmax(29px,1fr)) 138px`;
  g.style.minWidth=movil?'0':'';
  let h=`<div class="h sticky">Trabajador</div>`;
  for(const [f] of idx){
    const k=iso(f),fer=D.fer[k],dom=f.getDay()===0;
    h+=`<div class="h${dom?" dom":""}${fer?" fer":""}" title="${esc(fer||"")}"><b>${f.getDate()}</b>${DOW[f.getDay()]}</div>`;
  }
  h+=`<div class="h sum">Resumen</div>`;
  const cnt={M:Array(nd).fill(0),T:Array(nd).fill(0),N:Array(nd).fill(0)};
  const domLib={},resumen=[];
  for(const t of D.trab){
    h+=`<div class="name"><div class="avatar">${esc(ini(t.nombre,t.id))}</div><div style="min-width:0"><strong><span class="nf">${esc(t.nombre)}</span><span class="ns">${esc(/^Trabajador\b/.test(t.nombre)?t.id:t.nombre.split(/\s+/)[0])}</span></strong><small>${t.id} · ${String(t.jornada).replace(".",",")} h semanales</small></div></div>`;
    const c={M:0,T:0,N:0};let dl=0,dt=0;
    idx.forEach(([f,k],j)=>{
      const cod=t.c[k],key=iso(f),we=f.getDay()===0||f.getDay()===6;
      const past=D.corte&&key<D.corte,cut=D.corte&&key===D.corte,chg=cambios.has(t.id+"|"+key);
      if(c[cod]!=null){c[cod]++;cnt[cod][j]++}
      if(f.getDay()===0){if(cod==="L"||cod==="A")dl++;else dt++}
      const tip=`${t.nombre} · ${f.toLocaleDateString("es-CL",{weekday:"long",day:"numeric",month:"long"})} · ${NOMBRE[cod]}${D.turnos[cod]?" "+D.turnos[cod][0]+"–"+D.turnos[cod][1]:""}${D.fer[key]?" · "+D.fer[key]:""}${chg?" · cambiado":""}${past?" · registrado":""}`;
      const dot=cod==="L"?"":cod==="S"?`<i class="dot S">sal.</i>`:`<i class="dot ${cod}">${cod}</i>`;
      h+=`<div class="cell${we?" we":""}${past?" past":""}${cut?" cut":""}${chg?" chg":""}" title="${esc(tip)}">${dot}</div>`;
    });
    h+=`<div class="sum"><b>M</b> ${c.M} · <b>T</b> ${c.T} · <b>N</b> ${c.N}<br>${dl} dom. libres · ${String(t.hm[mes+1]||0).replace(".",",")} h</div>`;
    resumen.push({t,c,dl,dt,h:t.hm[mes+1]||0});
  }
  let solos=0,bajo=0;
  for(const s of ["M","T","N"]){
    h+=`<div class="cov"><i class="dot ${s}">${s}</i>Personas ${NOMBRE[s].toLowerCase()}</div>`;
    idx.forEach(([f],j)=>{
      const n=cnt[s][j],r=D.req[iso(f)][["M","T","N"].indexOf(s)];
      const cls=n<r?" bad":n<2?" lo":"";
      if(n<r)bajo++; else if(n<2)solos++;
      h+=`<div class="covc${cls}" title="Mínimo requerido: ${r}">${n}</div>`;
    });
    h+=`<div class="covs"></div>`;
  }
  g.innerHTML=h;
  $("tituloMes").textContent=`${MESES[mes]} ${D.anio}`+(D.corte&&iso(idx[0][0])<D.corte&&iso(idx[nd-1][0])>=D.corte?` · replanificado desde el ${Number(D.corte.slice(8))}`:"");

  const enMes=x=>{const f=String(x.fecha).split("..");return f.some(z=>z.slice(0,7)===`${D.anio}-${String(mes+1).padStart(2,"0")}`)};
  const hm=D.hall.filter(enMes);
  const inc=hm.filter(x=>x.estado==="INCUMPLE"),ale=hm.filter(x=>x.estado==="ALERTA");
  const incPas=inc.filter(x=>D.corte&&String(x.fecha).slice(0,10)<D.corte);
  const dls=resumen.map(r=>r.dl);
  const nCambios=D.cambios.filter(c=>c.slice(-10,-3)===`${D.anio}-${String(mes+1).padStart(2,"0")}`).length;
  $("kpis").innerHTML=
    kpi("Incumplimientos legales",inc.length,inc.length?(incPas.length===inc.length?`<span class="chip warn">Ocurridos antes del corte</span>`:`<span class="chip bad">Revisar</span>`):`<span class="chip ok">Cumple</span>`)
   +kpi("Turnos con 1 sola persona",solos,`<small>colación sin reemplazo${bajo?` · <b style="color:var(--dan-fg)">${bajo} bajo el mínimo</b>`:""}</small>`)
   +kpi("Domingos libres por persona",`${Math.min(...dls)}–${Math.max(...dls)}`,`<small>mínimo legal: 2 por mes</small>`)
   +(D.cambios.length?kpi("Cambios vs rol vigente",nCambios,`<small>días-trabajador en ${MESES[mes].toLowerCase()}</small>`)
                     :kpi("Alertas del mes",ale.length,`<small>no son incumplimientos</small>`));
  $("chipRev").innerHTML=inc.length?`<span class="chip bad">${inc.length} incumplimiento(s)</span>`:`<span class="chip ok">Sin incumplimientos</span>`;
  const items=[...inc,...ale];
  $("revision").innerHTML=items.length?items.slice(0,40).map(x=>`<div class="row"><span class="chip ${x.estado==="INCUMPLE"?"bad":"warn"}">${x.estado==="INCUMPLE"?"Incumple":"Alerta"}</span><div><div class="t">${esc(x.regla)}${x.trabajador&&x.trabajador!=="-"?" · "+esc(x.trabajador):""} · ${esc(fechaCorta(x.fecha))}</div><div class="d">${esc(x.norma)} — ${esc(x.detalle)}</div></div></div>`).join("")
    +(items.length>40?`<div class="empty">… y ${items.length-40} más (ver hoja Auditoría del Excel).</div>`:"")
    :`<div class="empty">Ninguna regla legal ni contractual incumplida en este mes.</div>`;
  $("tabla").innerHTML=`<table class="mini"><thead><tr><th>Trabajador</th><th>Noches</th><th>Dom. trabajados</th><th>Dom. libres</th><th>Horas del mes</th></tr></thead><tbody>`
    +resumen.map(r=>`<tr><td>${esc(r.t.id)}</td><td>${r.c.N}</td><td>${r.dt}</td><td>${r.dl<2?`<span class="chip bad">${r.dl}</span>`:r.dl}</td><td>${String(r.h).replace(".",",")}</td></tr>`).join("")+`</tbody></table>`;
}
function fechaCorta(s){return String(s).split("..").map(z=>/^\d{4}-\d\d-\d\d$/.test(z)?new Date(z+"T12:00:00").toLocaleDateString("es-CL",{weekday:"short",day:"numeric",month:"short"}):z).join(" – ")}
function kpi(t,v,extra){return `<div class="kpi"><span>${t}</span><strong>${v}</strong>${extra}</div>`}
pintar();
let ancho=innerWidth;addEventListener('resize',()=>{if((innerWidth<=820)!==(ancho<=820)){ancho=innerWidth;pintar()}});
</script>
</body>
</html>
"""
