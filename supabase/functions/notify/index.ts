// Edge Function: notify — avisos al celular (Web Push).
//
// La app la invoca con supabaseClient.functions.invoke('notify', { body: { event, ... } })
// Turnos disponibles: open_shift_published, open_shift_taken y open_shift_assigned (body.shiftId).
// Banco de reemplazos (migración 20270129120000): el aviso de turno publicado va primero a las del banco que pueden ese
// día y turno (si no hay ninguna, a todas las del área), con el monto; open_shift_assigned también lo manda la
// trabajadora que tomó primero un turno «la primera que acepta».
// Documentos para firmar: sign_doc_reminder (body.documentId) → quien no lo ha aceptado.
// Combustible: fuel_report (body.reportId) → administración y jefa de isla si el informe del controlador
// recién subido trae agua sobre el límite o un combustible que alcanza para pocos días.
// después de guardar algo que le interesa a otra persona. La función NO confía
// en el texto que manda la app: lee el estado de la empresa (app_state) con
// service_role, comprueba que quien llama tiene derecho a avisar de eso y arma
// el mensaje ella misma.
//
// Eventos:
//   test              a mis propios equipos ("los avisos llegan").
//   request_new       {requestId}  solicitud nueva → administración y jefa del área.
//   request_answered  {requestId}  aprobada o rechazada → la trabajadora (portal).
//   shifts_changed    {changes:[{employeeId,date}]}  turnos de los próximos 21 días → cada trabajadora.
//   swap_offer        {requestId}  cambio de turno ofrecido → la compañera.
//   swap_answered     {requestId}  la compañera aceptó o no → quien lo pidió (y la jefatura si aceptó).
//   daily             (cron, cabecera x-cron-secret) recordatorio del próximo turno y documentos por vencer.
//   day               (cron cada hora, cabecera x-cron-secret) Mi día: a la hora de settings.dayPush avisa a
//                     administración lo que falta subir de la jornada y manda el resumen del día.
//
// Secretos (Edge Functions → Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
// VAPID_SUBJECT (mailto: o https:) y, para el aviso diario, CRON_SECRET.
// Tablas: migración 20261225120000_push_avisos.sql.
//
// El cifrado (RFC 8291, aes128gcm) y la firma VAPID (RFC 8292) usan solo
// WebCrypto: no hay librerías externas que puedan fallar en el runtime.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

/* ------------------------------------------------------------------ Web Push */
const te = new TextEncoder();
export function b64uEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function b64uDecode(str: string): Uint8Array {
  const s = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

// Cuerpo cifrado aes128gcm para una suscripción (p256dh y auth en base64url).
export async function encryptPayload(payload: string, p256dh: string, auth: string): Promise<Uint8Array> {
  const uaPublic = b64uDecode(p256dh);
  const authSecret = b64uDecode(auth);
  const local = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", local.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(te.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const plain = concat(te.encode(payload), new Uint8Array([2]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plain));
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

// Cabecera Authorization VAPID (JWT ES256 firmado con la clave privada del servidor).
export async function vapidAuthorization(endpoint: string, subject: string, publicKey: string, privateKey: string, now = Date.now()): Promise<string> {
  const pub = b64uDecode(publicKey);
  const jwk = { kty: "EC", crv: "P-256", x: b64uEncode(pub.slice(1, 33)), y: b64uEncode(pub.slice(33, 65)), d: privateKey, ext: true };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64uEncode(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64uEncode(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })));
  const unsigned = `${head}.${claims}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(unsigned)));
  return `vapid t=${unsigned}.${b64uEncode(sig)}, k=${publicKey}`;
}

type Sub = { id: number; user_id: string; endpoint: string; p256dh: string; auth: string };
type Vapid = { publicKey: string; privateKey: string; subject: string };
type Message = { title: string; body: string; url?: string; tag?: string; silent?: boolean };

async function sendOne(sub: Sub, msg: Message, vapid: Vapid): Promise<number> {
  const body = await encryptPayload(JSON.stringify(msg), sub.p256dh, sub.auth);
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuthorization(sub.endpoint, vapid.subject, vapid.publicKey, vapid.privateKey),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400",
      Urgency: msg.silent ? "low" : "normal",
    },
    body,
  });
  await res.body?.cancel();
  return res.status;
}

/* ------------------------------------------------------------------ fechas y textos (zona de Santiago) */
const TZ = "America/Santiago";
const WD = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
export function santiagoNow(now = new Date()): { date: string; minutes: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function dayLabel(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${WD[d.getUTCDay()]} ${iso.slice(8, 10)}-${iso.slice(5, 7)}`;
}
const DEFAULT_SHIFTS: Record<string, string> = { A: "23:00–07:00", B: "07:00–15:00", C: "15:00–23:00" };
const CODE_NAMES: Record<string, string> = { D: "libre", V: "vacaciones", L: "licencia", P: "permiso", X: "ausencia", F: "feriado" };
export function shiftRange(settings: Record<string, unknown>, code: string): { start: number; end: number; label: string } | null {
  const m = String(settings?.[code] || DEFAULT_SHIFTS[code] || "").match(/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const start = Number(m[1]) * 60 + Number(m[2]), end = Number(m[3]) * 60 + Number(m[4]);
  const p = (x: number) => `${String(Math.floor(x / 60) % 24).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
  return { start, end, label: `${p(start)}–${p(end)}` };
}
export function codeText(settings: Record<string, unknown>, code: string): string {
  const c = String(code || "").toUpperCase();
  if (["A", "B", "C"].includes(c)) return `turno ${c} ${shiftRange(settings, c)?.label || ""}`.trim();
  return CODE_NAMES[c] || (c ? `código ${c}` : "sin turno");
}
// ¿Ahora es horario silencioso? (por defecto 22:00 a 07:00)
export function isQuiet(prefs: Prefs, minutes: number): boolean {
  const p = (v: string) => { const m = String(v || "").match(/^(\d{1,2}):(\d{2})$/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const from = p(prefs.quietFrom), to = p(prefs.quietTo);
  if (from === null || to === null || from === to) return false;
  return from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
}

type Prefs = { events: Record<string, boolean>; quietFrom: string; quietTo: string };
export function pushPrefs(settings: Record<string, unknown>): Prefs {
  const raw = (settings?.push || {}) as Record<string, unknown>;
  const ev = (raw.events || {}) as Record<string, unknown>;
  const on = (k: string) => ev[k] !== false;
  return {
    events: { requests: on("requests"), answers: on("answers"), shifts: on("shifts"), swaps: on("swaps"), reminders: on("reminders"), expiries: on("expiries"), fuel: on("fuel"), notices: on("notices"), spills: on("spills"), todos: on("todos") },
    quietFrom: typeof raw.quietFrom === "string" ? raw.quietFrom : "22:00",
    quietTo: typeof raw.quietTo === "string" ? raw.quietTo : "07:00",
  };
}
const areaOfEmployee = (e: Record<string, unknown> | undefined) => /tienda/i.test(String(e?.area || "")) ? "TIENDA" : "ISLA";
const rangeText = (r: Record<string, unknown>) => {
  const from = String(r.from || ""), to = String(r.to || from);
  return to && to !== from ? `del ${dayLabel(from)} al ${dayLabel(to)}` : `del ${dayLabel(from)}`;
};
const recent = (iso: unknown, minutes = 30) => {
  const t = Date.parse(String(iso || ""));
  return Number.isFinite(t) && Date.now() - t < minutes * 60000 && t - Date.now() < 5 * 60000;
};

// Comunicados: a quién le llega (activas del área del aviso o de una persona) sin contar a las que ya lo leyeron.
export function noticeTargets(state: Record<string, unknown>, item: { area?: string | null; employee_id?: string | null }, acked: string[]): string[] {
  const done = new Set(acked.map(String));
  const employees = (Array.isArray(state.employees) ? state.employees : []) as Record<string, unknown>[];
  return employees
    .filter((e) => e && e.active !== false && String(e.active) !== "false")
    .filter((e) => item.employee_id ? String(e.id) === String(item.employee_id) : !item.area || areaOfEmployee(e) === item.area)
    .map((e) => String(e.id))
    .filter((id) => !done.has(id));
}

// Mis pendientes (state.todos): el aviso de las 08:00 con los de hoy y los atrasados.
export function todoMorning(state: Record<string, unknown>, today: string): { title: string; body: string } | null {
  const list = ((Array.isArray(state.todos) ? state.todos : []) as Record<string, unknown>[])
    .filter((t) => t && !t.doneAt && String(t.text || "").trim() && /^\d{4}-\d{2}-\d{2}$/.test(String(t.date || "")));
  const hoy = list.filter((t) => t.date === today).map((t) => String(t.text).trim()).sort((a, b) => a.localeCompare(b, "es"));
  const late = list.filter((t) => String(t.date) < today).length;
  if (!hoy.length && !late) return null;
  const s = (n: number) => (n === 1 ? "" : "s");
  const title = hoy.length ? `Hoy tienes ${hoy.length} pendiente${s(hoy.length)}` : `Tienes ${late} pendiente${s(late)} atrasado${s(late)}`;
  const body = [hoy.slice(0, 3).join(" · "), hoy.length && late ? `Y ${late} atrasado${s(late)}.` : ""].filter(Boolean).join(". ");
  return { title, body: body || "Revísalos en Mis pendientes." };
}

// Documentos de la ficha con fecha de vencimiento: los que vencen en 30, 7, 1 o 0 días.
export function expiringDocs(state: Record<string, unknown>, today: string): { name: string; doc: string; date: string; days: number }[] {
  const out: { name: string; doc: string; date: string; days: number }[] = [];
  const employees = Array.isArray(state?.employees) ? state.employees as Record<string, unknown>[] : [];
  for (const e of employees) {
    if (e?.active === false) continue;
    for (const d of (Array.isArray(e?.documents) ? e.documents as Record<string, unknown>[] : [])) {
      const exp = String(d?.expires || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(exp) || d?.done) continue;
      const days = Math.round((Date.parse(`${exp}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5);
      if ([30, 7, 1, 0].includes(days)) out.push({ name: String(e.name || "Trabajador"), doc: String(d.name || d.type || "Documento"), date: exp, days });
    }
  }
  return out.sort((a, b) => a.days - b.days);
}

// Turnos disponibles (migración 20261229120000): a quién se avisa y qué se dice.
// staff = administración y jefas del área; employeeIds = trabajadoras (por su ficha).
type OpenNotice = { staff?: boolean; employeeIds?: string[]; title: string; body: string; tag: string };
type PoolRow = { employee_id: string; active?: boolean; days?: Record<string, string[]> };
// Del banco, quiénes pueden ese día y turno (1 = lunes … 7 = domingo).
export function poolFits(pool: PoolRow[], date: string, code: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const w = new Date(`${date}T12:00:00Z`).getUTCDay(), k = String(w === 0 ? 7 : w);
  return (pool || []).filter((r) => r && r.active !== false && (r.days?.[k] || []).map((c) => String(c).toUpperCase()).includes(String(code).toUpperCase())).map((r) => String(r.employee_id));
}
const fmtMoney = (v: number) => `$${Math.round(v).toLocaleString("es-CL")}`;
export function openShiftNotices(state: Record<string, unknown>, shiftId: string, event: string, takerId = "", pool: PoolRow[] = []): { area: string; shift: Record<string, unknown>; notices: OpenNotice[] } | null {
  const list = (Array.isArray(state?.openShifts) ? state.openShifts : []) as Record<string, unknown>[];
  const o = list.find((x) => String(x?.id) === String(shiftId));
  if (!o) return null;
  const settings = (state.settings || {}) as Record<string, unknown>;
  const employees = (Array.isArray(state.employees) ? state.employees : []) as Record<string, unknown>[];
  const area = String(o.area || "ISLA").toUpperCase() === "TIENDA" ? "TIENDA" : "ISLA";
  const date = String(o.date || ""), what = codeText(settings, String(o.code || ""));
  const when = /^\d{4}-\d{2}-\d{2}$/.test(date) ? dayLabel(date) : date;
  const takers = (Array.isArray(o.takers) ? o.takers : []) as Record<string, unknown>[];
  const tag = `abierto-${o.id}`;
  const status = String(o.status || "abierto");
  const amount = Number(o.amount) > 0 ? ` · ${fmtMoney(Number(o.amount))}` : "";
  const first = o.mode === "first";
  const areaIds = employees.filter((e) => e?.active !== false && areaOfEmployee(e) === area && String(e.id) !== String(o.replacedEmployeeId || "")).map((e) => String(e.id));
  const fit = poolFits(pool, date, String(o.code || "")).filter((id) => areaIds.includes(id));
  if (event === "open_shift_published") {
    if (status !== "abierto") return null;
    const ids = fit.length ? fit : areaIds;
    const ask = first ? "La primera que lo toma en su portal se lo queda." : "Si te calza, ofrécete en tu portal.";
    return { area, shift: o, notices: [{ employeeIds: ids, title: fit.length ? "¿Puedes cubrir un turno?" : "Hay un turno disponible", body: `${when}: ${what}${amount}. ${ask}`, tag }] };
  }
  if (event === "open_shift_taken") {
    const t = takers.find((x) => String(x?.employeeId) === String(takerId));
    if (status !== "abierto" || !t) return null;
    const name = String(t.name || employees.find((e) => String(e.id) === String(takerId))?.name || "Una trabajadora");
    const n = takers.length;
    return { area, shift: { ...o, takenAt: t.at }, notices: [{ staff: true, title: "Se ofrecieron para un turno", body: `${name} quiere el ${what} del ${when}.${n > 1 ? ` Ya son ${n} interesadas.` : ""} Elige en Solicitudes → Turnos disponibles.`, tag }] };
  }
  if (event === "open_shift_assigned" && o.autoAssigned) {
    if (status !== "asignado" || !o.assignedTo || (takerId && String(o.assignedTo) !== String(takerId))) return null;
    const name = String(employees.find((e) => String(e.id) === String(o.assignedTo))?.name || "Una trabajadora");
    const others = (fit.length ? fit : areaIds).filter((id) => id !== String(o.assignedTo));
    const notices: OpenNotice[] = [{ staff: true, title: "Turno cubierto", body: `${name} tomó el ${what} del ${when}. Pasa solo a la planificación.`, tag }];
    if (others.length) notices.push({ employeeIds: others, title: "Ese turno ya se tomó", body: `El ${what} del ${when} ya lo tomó una compañera. Gracias igual.`, tag });
    return { area, shift: o, notices };
  }
  if (event === "open_shift_assigned") {
    if (status !== "asignado" || !o.assignedTo) return null;
    const others = takers.map((x) => String(x?.employeeId || "")).filter((id) => id && id !== String(o.assignedTo));
    const notices: OpenNotice[] = [{ employeeIds: [String(o.assignedTo)], title: "Te dieron el turno", body: `${when}: ${what}. Ya está en tus turnos.`, tag }];
    if (others.length) notices.push({ employeeIds: others, title: "Turno asignado a otra compañera", body: `El ${what} del ${when} se lo dieron a otra compañera. Gracias por ofrecerte.`, tag });
    return { area, shift: o, notices };
  }
  return null;
}

// Próximo turno que empieza entre 2 y 26 horas desde ahora (el cron corre una vez al día).
// Trabajadoras activas que todavía no aceptan el documento (signed = employee_id con firma).
// Informe del controlador (state.tankReadings, kind 'informe', lo guarda fuel-reports.js): agua sobre
// el límite o que subió de golpe, y combustibles que alcanzan para menos de fuelOrderDays días. Solo el
// informe más nuevo avisa (subir uno atrasado no manda nada).
type Tank = { n: number; product: string; end: number; byPump: number; waterL: number | null };
type Report = { id: string; kind: string; date: string; from: string; to: string; tanks: Tank[]; createdAt?: string };
const FUEL_NAME: Record<string, string> = { DIESEL: "Diésel", "93": "93", "95": "95", "97": "97", KERO: "Kerosene" };
const fuelName = (k: string) => FUEL_NAME[k] || k;
const fmtL = (v: number, d = 0) => v.toLocaleString("es-CL", { minimumFractionDigits: d, maximumFractionDigits: d });
const stampMin = (s: string) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60000 : NaN; };
export function fuelAlerts(state: Record<string, unknown>, reportId: string): { report: Report; title: string; body: string; water: string[]; order: string[] } | null {
  const settings = (state.settings || {}) as Record<string, unknown>;
  const limit = Number(settings.fuelWaterLimit) > 0 ? Number(settings.fuelWaterLimit) : 40;
  const days = Number(settings.fuelOrderDays) > 0 ? Number(settings.fuelOrderDays) : 2.5;
  const list = ((Array.isArray(state.tankReadings) ? state.tankReadings : []) as Report[])
    .filter((r) => r && r.kind === "informe" && typeof r.to === "string" && Array.isArray(r.tanks))
    .sort((a, b) => a.to.localeCompare(b.to));
  const report = list[list.length - 1];
  if (!report || report.id !== reportId) return null;
  const prev = list[list.length - 2];
  const water: string[] = [], order: string[] = [];
  for (const t of report.tanks) {
    const w = Number(t.waterL);
    if (Number.isFinite(w) && w > 0) {
      const p = prev?.tanks?.find((x) => x.n === t.n);
      const delta = p && Number.isFinite(Number(p.waterL)) ? w - Number(p.waterL) : null;
      if (w > limit) water.push(`${fuelName(t.product)}: ${fmtL(w, 1)} L de agua, sobre el aviso de ${fmtL(limit)} L`);
      else if (delta !== null && delta >= 5) water.push(`${fuelName(t.product)}: el agua subió ${fmtL(delta, 1)} L (${fmtL(w, 1)} L)`);
    }
    // Venta por día con los últimos 3 informes (horas reales de cada período).
    let liters = 0, hours = 0;
    for (const r of list.slice(-3)) {
      const x = r.tanks.find((y) => y.n === t.n);
      const h = (stampMin(r.to) - stampMin(r.from)) / 60;
      if (x && Number.isFinite(h) && h > 0) { liters += Number(x.byPump) || 0; hours += h; }
    }
    const perDay = hours >= 12 ? liters / hours * 24 : 0;
    if (perDay > 50 && Number(t.end) / perDay < days) order.push(`${fuelName(t.product)} alcanza para ${fmtL(Number(t.end) / perDay, 1)} días (${fmtL(Number(t.end))} L)`);
  }
  if (!water.length && !order.length) return null;
  const title = water.length && order.length ? "Combustible: agua y pedido" : water.length ? "Agua en los estanques" : "Hay que pedir combustible";
  return { report, title, body: [...water, ...order].join(" · ") + ".", water, order };
}

export function signReminderTargets(state: Record<string, unknown>, signed: string[]): string[] {
  const done = new Set(signed.map(String));
  const employees = (Array.isArray(state.employees) ? state.employees : []) as Record<string, unknown>[];
  return employees.filter((e) => e && e.active !== false && String(e.active) !== "false" && !done.has(String(e.id))).map((e) => String(e.id));
}

export function nextShift(state: Record<string, unknown>, employeeId: string, now: { date: string; minutes: number }) {
  const settings = (state?.settings || {}) as Record<string, unknown>;
  const plans = Array.isArray(state?.plans) ? state.plans as Record<string, unknown>[] : [];
  const absences = Array.isArray(state?.absences) ? state.absences as Record<string, unknown>[] : [];
  const absent = (date: string) => absences.some((a) => a?.employeeId === employeeId &&
    date >= String(a.start || a.from || "") && date <= String(a.end || a.to || a.start || a.from || ""));
  const base = Date.parse(`${now.date}T00:00:00Z`) / 60000 + now.minutes;
  let best: { date: string; code: string; at: number; label: string } | null = null;
  for (const p of plans) {
    if (p?.employeeId !== employeeId) continue;
    const code = String(p.code || "").toUpperCase(), date = String(p.date || "");
    if (!["A", "B", "C"].includes(code) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || absent(date)) continue;
    const r = shiftRange(settings, code);
    if (!r) continue;
    const startDay = r.end <= r.start ? addDays(date, -1) : date;
    const at = Date.parse(`${startDay}T00:00:00Z`) / 60000 + r.start;
    const diff = at - base;
    if (diff >= 120 && diff < 26 * 60 && (!best || at < best.at)) best = { date, code, at, label: r.label };
  }
  if (!best) return null;
  const startDay = new Date(best.at * 60000).toISOString().slice(0, 10);
  const when = startDay === now.date ? "Hoy" : startDay === addDays(now.date, 1) ? "Mañana" : dayLabel(startDay);
  return { ...best, text: `${when} a las ${best.label.slice(0, 5)}: turno ${best.code} (${best.label}).` };
}


/* ------------------------------------------------------------------ Mi día (evento «day»)
   Misma regla que src/modules/daily/daily-calc.js: hasta las 23:00 se completa la jornada de ayer; desde las 23:00,
   la de hoy (el informe del controlador cierra cerca de las 23:00). */
export type DayPrefs = { remind: boolean; remindHour: number; summary: boolean; summaryHour: number; five: boolean };
export function dayPrefs(settings: Record<string, unknown>): DayPrefs {
  const p = (settings.dayPush || {}) as Record<string, unknown>;
  const hour = (v: unknown, d: number) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 23 ? Number(v) : d;
  return { remind: p.remind !== false, remindHour: hour(p.remindHour, 11), summary: p.summary !== false, summaryHour: hour(p.summaryHour, 21), five: p.five !== false };
}
export function dayJornada(now: { date: string; minutes: number }): string {
  return now.minutes >= 23 * 60 ? now.date : addDays(now.date, -1);
}
const DAY_ITEMS: Record<string, string> = { informe: "Informe del controlador", pos: "Ventas del POS", itam: "Conciliaciones iTam", brinks: "Brink's", codiva: "Codiva", varillaje: "Varillaje" };
const DAY_DEFAULT = ["informe", "pos", "itam", "brinks", "codiva"];
type DayReport = { kind: string; date: string; to: string; period?: string; total?: number; pay?: { name: string; amount: number }[] };
export function dayReports(state: Record<string, unknown>, date: string): DayReport[] {
  return ((Array.isArray(state.tankReadings) ? state.tankReadings : []) as DayReport[])
    .filter((r) => r && r.kind === "informe" && r.date === date).sort((a, b) => String(a.to).localeCompare(String(b.to)));
}
// Lo que falta de la jornada. Lo que no se pudo leer (null / undefined) no se cuenta como falta.
export function dayMissing(state: Record<string, unknown>, date: string, remote: { posLines: number | null; itamCount: number | null; brinksLast?: string | null }): string[] {
  const settings = (state.settings || {}) as Record<string, unknown>;
  const list = Array.isArray(settings.dayChecklist) ? (settings.dayChecklist as string[]).filter((k) => DAY_ITEMS[k]) : [];
  const enabled = list.length ? list : DAY_DEFAULT;
  const reps = dayReports(state, date);
  const codiva = typeof settings.codivaCopiedUntil === "string" ? settings.codivaCopiedUntil : "";
  const readings = (Array.isArray(state.tankReadings) ? state.tankReadings : []) as { kind: string; date: string }[];
  return enabled.filter((k) => {
    if (k === "informe") return !reps.length;
    if (k === "pos") return remote.posLines === 0;
    if (k === "itam") return remote.itamCount === 0;
    if (k === "brinks") return remote.brinksLast !== undefined && !(remote.brinksLast && remote.brinksLast >= date);
    if (k === "codiva") return !(codiva && codiva >= date);
    return !readings.some((r) => r && r.kind === "varillaje" && r.date === date);
  }).map((k) => DAY_ITEMS[k]);
}
export function dayCash(state: Record<string, unknown>, date: string): number | null {
  const reps = dayReports(state, date);
  if (!reps.length) return null;
  return reps.reduce((s, r) => s + (r.pay || []).filter((p) => /^efectivo$/i.test(String(p?.name || "").trim())).reduce((a, p) => a + (Number(p.amount) || 0), 0), 0);
}
// Los 5 números del día (igual que five / fiveText de src/modules/daily/daily-calc.js).
type Five = { liters: number | null; litersPrev: number | null; store: number | null; storePrev: number | null; shortages: number;
  present: number; planned: number; urgent: number };
const OFF_CODES = ["D", "P", "L", "V", "X"];
export function dayAttendance(state: Record<string, unknown>, date: string): { planned: number; present: number } {
  const arr = (k: string) => (Array.isArray(state[k]) ? state[k] : []) as Record<string, unknown>[];
  const emps = new Set(arr("employees").filter((e) => e && e.active !== false && String(e.active) !== "false").map((e) => String(e.id)));
  const ids = new Set(arr("plans").filter((p) => p && p.date === date && emps.has(String(p.employeeId)) && p.code && !OFF_CODES.includes(String(p.code).toUpperCase())).map((p) => String(p.employeeId)));
  const present = new Set(arr("executions").filter((x) => x && x.date === date && ids.has(String(x.employeeId)) && ["Presente", "Atrasado"].includes(String(x.status))).map((x) => String(x.employeeId)));
  return { planned: ids.size, present: present.size };
}
export function dayFive(state: Record<string, unknown>, date: string, today: string, pos: { amount: number; prev: number } | null): Five {
  const prev = addDays(date, -7);
  const liters = (d: string) => { const r = dayReports(state, d); return r.length ? r.reduce((s, x) => s + (Number(x.total) || 0), 0) : null; };
  const shortages = ((Array.isArray(state.cashShortages) ? state.cashShortages : []) as Record<string, unknown>[])
    .filter((x) => x && x.date === date && x.status !== "Rechazado").reduce((s, x) => s + Math.abs(Number(x.amount) || 0), 0);
  const urgent = ((Array.isArray(state.todos) ? state.todos : []) as Record<string, unknown>[])
    .filter((t) => t && !t.doneAt && String(t.text || "").trim() && /^\d{4}-\d{2}-\d{2}$/.test(String(t.date || "")) && String(t.date) <= today).length;
  const at = dayAttendance(state, date);
  return { liters: liters(date), litersPrev: liters(prev), store: pos ? pos.amount : null, storePrev: pos && pos.prev ? pos.prev : null, shortages, present: at.present, planned: at.planned, urgent };
}
export function fiveText(f: Five, date: string, missing: string[] = []): { title: string; body: string } {
  const wd = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"][new Date(`${date}T12:00:00Z`).getUTCDay()];
  const pc = (now: number, before: number | null) => {
    if (!before) return "";
    const c = (now - before) / before * 100;
    return ` (${c > 0 ? "+" : c < 0 ? "−" : ""}${Math.abs(c).toLocaleString("es-CL", { maximumFractionDigits: 0 })} %)`;
  };
  const m = (n: number) => `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`;
  const parts: string[] = [];
  if (f.liters !== null) parts.push(`Litros ${Math.round(f.liters).toLocaleString("es-CL")}${pc(f.liters, f.litersPrev)}`);
  if (f.store !== null) parts.push(`Tienda ${m(f.store)}${pc(f.store, f.storePrev)}`);
  parts.push(f.shortages ? `Faltantes ${m(f.shortages)}` : "Sin faltantes");
  if (f.planned) parts.push(`Asistencia ${f.present} de ${f.planned}`);
  parts.push(f.urgent ? `${f.urgent} pendiente${f.urgent === 1 ? "" : "s"} urgente${f.urgent === 1 ? "" : "s"}` : "Sin pendientes urgentes");
  if (missing.length) parts.push(`falta subir: ${missing.join(", ").toLowerCase()}`);
  return { title: `Los 5 números del ${wd} ${date.slice(8, 10)}-${date.slice(5, 7)}`, body: `${parts.join(" · ")}.` };
}
const WEEKDAY_LONG = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const money = (n: number) => `$${Math.round(Number(n) || 0).toLocaleString("es-CL")}`;
// Igual que pushText de daily-calc.js (la vista previa de Mi día muestra este mismo texto).
export function dayText(s: { date: string; fuel?: { liters: number | null; prev?: number | null }; pos?: { amount: number }; coffee?: { qty: number };
  cash?: { controller: number | null; itam: number | null }; low?: string[]; water?: string[]; missing?: string[] }): { title: string; body: string } {
  const wd = WEEKDAY_LONG[new Date(`${s.date}T12:00:00Z`).getUTCDay()];
  const dm = `${s.date.slice(8, 10)}-${s.date.slice(5, 7)}`;
  const parts: string[] = [];
  if (s.fuel && s.fuel.liters !== null && s.fuel.liters !== undefined) {
    const c = s.fuel.prev ? (s.fuel.liters - s.fuel.prev) / s.fuel.prev * 100 : null;
    const pc = c === null ? "" : ` (${c > 0 ? "+" : c < 0 ? "−" : ""}${Math.abs(c).toLocaleString("es-CL", { maximumFractionDigits: 0 })} % vs ${wd.slice(0, 3)}. pasado)`;
    parts.push(`Combustible ${Math.round(s.fuel.liters).toLocaleString("es-CL")} L${pc}`);
  }
  if (s.pos && s.pos.amount) parts.push(`POS ${money(s.pos.amount)}`);
  if (s.coffee && s.coffee.qty) parts.push(`café ${s.coffee.qty} vasos`);
  if (s.cash && s.cash.controller !== null && s.cash.itam !== null) {
    const d = Math.round(s.cash.controller - s.cash.itam);
    parts.push(Math.abs(d) <= 1000 ? "efectivo cuadra con iTam" : `efectivo ${d > 0 ? "+" : "−"}${money(Math.abs(d))} vs iTam`);
  }
  (s.low || []).slice(0, 1).forEach((t) => parts.push(t));
  (s.water || []).slice(0, 1).forEach((t) => parts.push(t));
  if (s.missing && s.missing.length) parts.push(`falta: ${s.missing.join(", ").toLowerCase()}`);
  return { title: `Resumen del ${wd} ${dm}`, body: parts.length ? `${parts.join(" · ")}.` : "Todavía no se ha subido nada de esta jornada." };
}

/* ------------------------------------------------------------------ servidor */
type Caller = { userId: string; companyId: string; role: "ADMIN" | "CHIEF" | "WORKER"; area: string | null; employeeId: string | null };

// deno-lint-ignore no-explicit-any
type Db = any;

async function identify(db: Db, userId: string, companyHint: string | null): Promise<Caller | null> {
  const { data: members } = await db.from("company_memberships").select("company_id, role, area").eq("user_id", userId).eq("active", true);
  const list = (members || []) as { company_id: string; role: string; area: string | null }[];
  const m = list.find((x) => !companyHint || x.company_id === companyHint);
  if (m) return { userId, companyId: m.company_id, role: m.role === "ADMIN" ? "ADMIN" : "CHIEF", area: m.area === "TIENDA" ? "TIENDA" : "ISLA", employeeId: null };
  if (list.length) return null;
  const { data: w } = await db.from("worker_accounts").select("company_id, employee_id, active").eq("user_id", userId).eq("active", true).maybeSingle();
  if (!w || (companyHint && w.company_id !== companyHint)) return null;
  return { userId, companyId: w.company_id, role: "WORKER", area: null, employeeId: w.employee_id };
}
async function staffUsers(db: Db, companyId: string, area: string | null): Promise<string[]> {
  const { data } = await db.from("company_memberships").select("user_id, role, area").eq("company_id", companyId).eq("active", true);
  return ((data || []) as { user_id: string; role: string; area: string | null }[])
    .filter((m) => m.role === "ADMIN" || (m.role === "CHIEF" && (!area || (m.area === "TIENDA" ? "TIENDA" : "ISLA") === area)))
    .map((m) => m.user_id);
}
async function workerUsers(db: Db, companyId: string, employeeIds: string[]): Promise<Map<string, string>> {
  if (!employeeIds.length) return new Map();
  const { data } = await db.from("worker_accounts").select("user_id, employee_id").eq("company_id", companyId).eq("active", true).in("employee_id", employeeIds);
  return new Map(((data || []) as { user_id: string; employee_id: string }[]).map((w) => [w.employee_id, w.user_id]));
}
async function deliver(db: Db, vapid: Vapid, companyId: string, userIds: string[], msg: Message) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return { sent: 0, failed: 0, devices: 0 };
  const { data } = await db.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").eq("company_id", companyId).in("user_id", ids);
  const subs = (data || []) as Sub[];
  let sent = 0, failed = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      const status = await sendOne(s, msg, vapid);
      if (status >= 200 && status < 300) {
        sent++;
        await db.from("push_subscriptions").update({ last_ok_at: new Date().toISOString(), fail_count: 0 }).eq("id", s.id);
      } else if (status === 404 || status === 410) {
        failed++;
        await db.from("push_subscriptions").delete().eq("id", s.id);   // el equipo ya no existe
      } else {
        failed++;
        await db.from("push_subscriptions").update({ fail_count: 1 }).eq("id", s.id);
      }
    } catch (_e) {
      failed++;
    }
  }));
  return { sent, failed, devices: subs.length };
}

async function loadState(db: Db, companyId: string, key: string): Promise<Record<string, unknown>> {
  const { data } = await db.from("app_state").select("data").eq("company_id", companyId).eq("key", key).maybeSingle();
  return (data?.data || {}) as Record<string, unknown>;
}

async function runDaily(db: Db, vapid: Vapid) {
  const now = santiagoNow();
  const { data: rows } = await db.from("app_state").select("company_id, data").eq("key", "main");
  let sent = 0;
  for (const row of (rows || []) as { company_id: string; data: Record<string, unknown> }[]) {
    const state = row.data || {};
    const settings = (state.settings || {}) as Record<string, unknown>;
    const prefs = pushPrefs(settings);
    const silent = isQuiet(prefs, now.minutes);
    if (prefs.events.reminders) {
      const { data: workers } = await db.from("worker_accounts").select("user_id, employee_id").eq("company_id", row.company_id).eq("active", true);
      for (const w of (workers || []) as { user_id: string; employee_id: string }[]) {
        const next = nextShift(state, w.employee_id, now);
        if (!next) continue;
        sent += (await deliver(db, vapid, row.company_id, [w.user_id], { title: "Tu próximo turno", body: next.text, url: "./", tag: `turno-${next.date}`, silent })).sent;
      }
    }
    if (prefs.events.expiries) {
      const docs = expiringDocs(state, now.date);
      if (docs.length) {
        const when = (d: number) => d === 0 ? "hoy" : d === 1 ? "mañana" : `en ${d} días`;
        const body = docs.slice(0, 4).map((d) => `${d.doc} de ${d.name}: vence ${when(d.days)} (${dayLabel(d.date)})`).join(" · ") + (docs.length > 4 ? ` · y ${docs.length - 4} más` : "");
        const { data: adminRows } = await db.from("company_memberships").select("user_id").eq("company_id", row.company_id).eq("active", true).eq("role", "ADMIN");
        const admins = ((adminRows || []) as { user_id: string }[]).map((m) => m.user_id);
        sent += (await deliver(db, vapid, row.company_id, admins, { title: docs.length === 1 ? "Un documento vence pronto" : `${docs.length} documentos vencen pronto`, body, url: "./?view=expiries", tag: `vence-${now.date}`, silent })).sent;
      }
    }
  }
  return { ok: true, sent };
}

// Mi día: corre cada hora; solo hace algo en la hora que eligió cada empresa (Santiago).
// Reposición antes del peak: a la hora límite, lo que falta reponer (sc_restock_list, migración 20270101120000).
export function restockText(list: { active?: boolean; ready_by?: number; items?: { name?: string; done_at?: string | null }[] } | null, hour: number): { title: string; body: string } | null {
  if (!list || !list.active || Number(list.ready_by) !== hour) return null;
  const items = Array.isArray(list.items) ? list.items : [];
  const left = items.filter((i) => !i?.done_at);
  if (!left.length) return null;
  const names = left.slice(0, 4).map((i) => String(i.name || "Producto")).join(", ") + (left.length > 4 ? ` y ${left.length - 4} más` : "");
  return { title: `Reposición atrasada: faltan ${left.length} de ${items.length}`, body: `${names}. Revisa la lista en Reposición.` };
}

async function runDay(db: Db, vapid: Vapid) {
  const now = santiagoNow();
  const hour = Math.floor(now.minutes / 60);
  const date = dayJornada(now);
  const prev = addDays(date, -7);
  const { data: rows } = await db.from("app_state").select("company_id, data").eq("key", "main");
  let sent = 0;
  for (const row of (rows || []) as { company_id: string; data: Record<string, unknown> }[]) {
    const state = row.data || {};
    const settings = (state.settings || {}) as Record<string, unknown>;
    const p = dayPrefs(settings);
    const remind = p.remind && hour === p.remindHour, summary = p.summary && hour === p.summaryHour;
    const company = row.company_id;
    // Sin la migración de reposición, la llamada falla y no se avisa nada.
    try {
      const { data: list, error } = await db.rpc("sc_restock_list", { p_company_id: company, p_day: now.date });
      const msg = error ? null : restockText(list as Parameters<typeof restockText>[0], hour);
      if (msg) sent += (await deliver(db, vapid, company, await staffUsers(db, company, "TIENDA"), { ...msg, url: "./?view=reposicion", tag: `reposicion-${now.date}` })).sent;
    } catch (_e) { /* sigue con el resumen del día */ }
    // Mis pendientes: a las 08:00, a la administración.
    if (hour === 8 && pushPrefs(settings).events.todos) {
      const msg = todoMorning(state, now.date);
      if (msg) {
        const { data: adminRows } = await db.from("company_memberships").select("user_id").eq("company_id", company).eq("active", true).eq("role", "ADMIN");
        sent += (await deliver(db, vapid, company, ((adminRows || []) as { user_id: string }[]).map((m) => m.user_id), { ...msg, url: "./?view=pendientes", tag: `pendientes-${now.date}` })).sent;
      }
    }
    if (!remind && !summary) continue;
    const safe = async (q: Promise<{ data: unknown; error: unknown }>) => { try { const r = await q; return r.error ? null : (r.data || []) as Record<string, unknown>[]; } catch (_e) { return null; } };
    const [sales, coffee, imps, brinks] = await Promise.all([
      safe(db.from("sales_history").select("sold_on, amount").eq("company_id", company).in("sold_on", [date, prev]).range(0, 9999)),
      safe(db.from("coffee_sales").select("sold_on, qty").eq("company_id", company).eq("sold_on", date).range(0, 4999)),
      safe(db.from("cash_imports").select("id").eq("company_id", company).eq("kind", "itam").eq("operational_date", date).is("voided_at", null)),
      safe(db.from("cash_brinks_tx").select("operational_date").eq("company_id", company).is("voided_at", null).order("operational_date", { ascending: false }).limit(1)),
    ]);
    const missing = dayMissing(state, date, {
      posLines: sales ? sales.filter((r) => r.sold_on === date).length : null,
      itamCount: imps ? imps.length : null,
      brinksLast: brinks ? (brinks[0]?.operational_date as string) || null : undefined,
    });
    const { data: adminRows } = await db.from("company_memberships").select("user_id").eq("company_id", company).eq("active", true).eq("role", "ADMIN");
    const admins = ((adminRows || []) as { user_id: string }[]).map((m) => m.user_id);
    if (remind && missing.length) {
      sent += (await deliver(db, vapid, company, admins, { title: `Falta subir lo del ${dayLabel(date)}`, body: `${missing.join(", ")}. Súbelo todo junto en Mi día.`, url: "./?view=dia", tag: `dia-falta-${date}` })).sent;
    }
    if (summary) {
      // Efectivo iTam de isla (tienda no pasa por el controlador).
      let itam: number | null = null;
      if (imps && imps.length) {
        const lines = await safe(db.from("cash_itam_lines").select("employee_id, cash").eq("company_id", company).in("import_id", imps.map((i) => i.id)).range(0, 4999));
        const employees = (Array.isArray(state.employees) ? state.employees : []) as Record<string, unknown>[];
        const tienda = new Set(employees.filter((e) => /tienda/i.test(String(e?.area || ""))).map((e) => String(e.id)));
        if (lines) itam = lines.filter((l) => !tienda.has(String(l.employee_id))).reduce((s, l) => s + (Number(l.cash) || 0), 0);
      }
      if (p.five) {
        const pos = sales ? { amount: sales.filter((r) => r.sold_on === date).reduce((s, r) => s + (Number(r.amount) || 0), 0), prev: sales.filter((r) => r.sold_on === prev).reduce((s, r) => s + (Number(r.amount) || 0), 0) } : null;
        const t5 = fiveText(dayFive(state, date, now.date, pos), date, missing);
        sent += (await deliver(db, vapid, company, admins, { title: t5.title, body: t5.body.slice(0, 300), url: "./?view=dia", tag: `dia-${date}` })).sent;
        continue;
      }
      const reps = dayReports(state, date), before = dayReports(state, prev);
      const all = ((Array.isArray(state.tankReadings) ? state.tankReadings : []) as { id: string; kind: string; to: string }[]).filter((r) => r && r.kind === "informe").sort((a, b) => String(a.to).localeCompare(String(b.to)));
      const alerts = reps.length && all.length ? fuelAlerts(state, all[all.length - 1].id) : null;
      const text = dayText({
        date,
        fuel: reps.length ? { liters: reps.reduce((s, r) => s + (Number(r.total) || 0), 0), prev: before.length ? before.reduce((s, r) => s + (Number(r.total) || 0), 0) : null } : undefined,
        pos: sales ? { amount: sales.filter((r) => r.sold_on === date).reduce((s, r) => s + (Number(r.amount) || 0), 0) } : undefined,
        coffee: coffee ? { qty: coffee.reduce((s, r) => s + (Number(r.qty) || 0), 0) } : undefined,
        cash: { controller: dayCash(state, date), itam },
        low: alerts?.order, water: alerts?.water, missing,
      });
      sent += (await deliver(db, vapid, company, admins, { title: text.title, body: text.body.slice(0, 300), url: "./?view=dia", tag: `dia-${date}` })).sent;
    }
  }
  return { ok: true, sent, jornada: date, hour };
}

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
  const env = (k: string) => (globalThis as unknown as { Deno: { env: { get(k: string): string | undefined } } }).Deno.env.get(k) || "";
  const vapid: Vapid = { publicKey: env("VAPID_PUBLIC_KEY"), privateKey: env("VAPID_PRIVATE_KEY"), subject: env("VAPID_SUBJECT") };
  if (!vapid.publicKey || !vapid.privateKey || !/^(mailto:|https:)/.test(vapid.subject)) {
    return jsonResponse({ error: "Faltan los secretos VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY o VAPID_SUBJECT.", code: "sin_vapid" }, 503);
  }
  const { createClient } = await import("npm:@supabase/supabase-js@2");
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const event = String(body.event || "");

  if (event === "daily" || event === "day") {
    const secret = env("CRON_SECRET");
    if (!secret || req.headers.get("x-cron-secret") !== secret) return jsonResponse({ error: "No autorizado." }, 401);
    return jsonResponse(event === "day" ? await runDay(db, vapid) : await runDaily(db, vapid));
  }

  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return jsonResponse({ error: "No autenticado." }, 401);
  const { data: auth } = await db.auth.getUser(jwt);
  if (!auth?.user) return jsonResponse({ error: "Sesión inválida o expirada." }, 401);
  const companyHint = typeof body.companyId === "string" ? body.companyId : null;
  const caller = await identify(db, auth.user.id, companyHint);
  if (!caller) return jsonResponse({ error: "Sin acceso a esta empresa." }, 403);

  const key = /^[A-Za-z0-9_-]{1,40}$/.test(String(body.key || "")) ? String(body.key) : "main";
  const state = await loadState(db, caller.companyId, key);
  const settings = (state.settings || {}) as Record<string, unknown>;
  const prefs = pushPrefs(settings);
  const now = santiagoNow();
  const silent = isQuiet(prefs, now.minutes);
  const employees = (Array.isArray(state.employees) ? state.employees : []) as Record<string, unknown>[];
  const emp = (id: unknown) => employees.find((e) => String(e?.id) === String(id));
  const requests = (Array.isArray(state.requests) ? state.requests : []) as Record<string, unknown>[];
  const request = requests.find((r) => String(r?.id) === String(body.requestId || ""));
  const plans = (Array.isArray(state.plans) ? state.plans : []) as Record<string, unknown>[];
  const codeOn = (employeeId: unknown, date: string) => String(plans.find((p) => String(p?.employeeId) === String(employeeId) && p?.date === date)?.code || "");
  const skip = (reason: string) => jsonResponse({ sent: 0, skipped: reason });
  const isStaff = caller.role === "ADMIN" || caller.role === "CHIEF";
  const inArea = (r: Record<string, unknown> | undefined) => caller.role === "ADMIN" ||
    (caller.role === "CHIEF" && (String(r?.area || "") || areaOfEmployee(emp(r?.employeeId))) === caller.area);

  if (event === "test") {
    return jsonResponse(await deliver(db, vapid, caller.companyId, [caller.userId], { title: "ShiftControl Pro", body: "Listo: los avisos llegan a este equipo.", url: "./", tag: "prueba" }));
  }

  if (event === "request_new") {
    if (!prefs.events.requests) return skip("apagado");
    if (!request || String(request.status) !== "pendiente" || !recent(request.requestedAt || request.createdAt)) return skip("sin solicitud nueva");
    if (caller.role === "WORKER" ? String(request.employeeId) !== caller.employeeId : !inArea(request)) return jsonResponse({ error: "No autorizado." }, 403);
    const area = String(request.area || "") || areaOfEmployee(emp(request.employeeId));
    const to = (await staffUsers(db, caller.companyId, area)).filter((id) => id !== caller.userId);
    const who = String(emp(request.employeeId)?.name || request.requestedBy || "Una trabajadora");
    const type = String(request.type || "Solicitud");
    return jsonResponse(await deliver(db, vapid, caller.companyId, to, {
      title: "Nueva solicitud", body: `${who} pide ${type.toLowerCase()} ${rangeText(request)}.`, url: "./?view=requests", tag: `sol-${request.id}`, silent,
    }));
  }

  if (event === "request_answered") {
    if (!prefs.events.answers) return skip("apagado");
    if (!isStaff || !inArea(request)) return jsonResponse({ error: "No autorizado." }, 403);
    const status = String(request?.status || "");
    if (!request || !["aprobada", "rechazada"].includes(status) || !recent(request.decidedAt)) return skip("sin respuesta nueva");
    const to = await workerUsers(db, caller.companyId, [String(request.employeeId)]);
    const note = request.decisionNote ? ` ${String(request.decisionNote).slice(0, 140)}` : "";
    return jsonResponse(await deliver(db, vapid, caller.companyId, [...to.values()], {
      title: status === "aprobada" ? "Solicitud aprobada" : "Solicitud rechazada",
      body: `Tu solicitud de ${String(request.type || "").toLowerCase()} ${rangeText(request)} fue ${status}.${note}`, url: "./", tag: `sol-${request.id}`, silent,
    }));
  }

  if (event === "shifts_changed") {
    if (!prefs.events.shifts) return skip("apagado");
    if (!isStaff) return jsonResponse({ error: "No autorizado." }, 403);
    const limit = addDays(now.date, 21);
    const changes = (Array.isArray(body.changes) ? body.changes : []).slice(0, 200) as Record<string, unknown>[];
    const byEmp = new Map<string, Set<string>>();
    for (const c of changes) {
      const id = String(c?.employeeId || ""), date = String(c?.date || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < now.date || date > limit) continue;
      const e = emp(id);
      if (!e || e.active === false || !inArea({ employeeId: id })) continue;
      if (!byEmp.has(id)) byEmp.set(id, new Set());
      byEmp.get(id)!.add(date);
    }
    const users = await workerUsers(db, caller.companyId, [...byEmp.keys()]);
    let sent = 0, devices = 0;
    for (const [id, dates] of byEmp) {
      const uid = users.get(id);
      if (!uid) continue;
      const list = [...dates].sort();
      const parts = list.slice(0, 4).map((d) => `${dayLabel(d)}: ${codeText(settings, codeOn(id, d))}`);
      const more = list.length > 4 ? ` y ${list.length - 4} más` : "";
      const r = await deliver(db, vapid, caller.companyId, [uid], {
        title: list.length === 1 ? "Cambió tu turno" : `Cambiaron ${list.length} turnos tuyos`,
        body: `${parts.join(" · ")}${more}.`, url: "./", tag: `turnos-${id}`, silent,
      });
      sent += r.sent; devices += r.devices;
    }
    return jsonResponse({ sent, devices, people: byEmp.size });
  }

  if (event === "swap_offer" || event === "swap_answered") {
    if (!prefs.events.swaps) return skip("apagado");
    if (!request || String(request.type) !== "Cambio de turno" || !request.swapWithId) return skip("sin cambio de turno");
    const date = String(request.swapDate || request.from || "");
    const mine = codeOn(request.employeeId, date), theirs = codeOn(request.swapWithId, date);
    const asker = String(emp(request.employeeId)?.name || "Tu compañera");
    const peer = String(emp(request.swapWithId)?.name || "Tu compañera");
    if (event === "swap_offer") {
      if (caller.role !== "WORKER" || String(request.employeeId) !== caller.employeeId || String(request.peerStatus || "") !== "esperando") return jsonResponse({ error: "No autorizado." }, 403);
      const to = await workerUsers(db, caller.companyId, [String(request.swapWithId)]);
      return jsonResponse(await deliver(db, vapid, caller.companyId, [...to.values()], {
        title: "Te ofrecen un cambio de turno",
        body: `${asker} quiere cambiar el ${dayLabel(date)}: su ${codeText(settings, mine)} por tu ${codeText(settings, theirs)}. Respóndele en el portal.`,
        url: "./", tag: `cambio-${request.id}`, silent,
      }));
    }
    const answer = String(request.peerStatus || "");
    if (caller.role !== "WORKER" || String(request.swapWithId) !== caller.employeeId || !["aceptado", "rechazado"].includes(answer)) return jsonResponse({ error: "No autorizado." }, 403);
    const to = [...(await workerUsers(db, caller.companyId, [String(request.employeeId)])).values()];
    const first = await deliver(db, vapid, caller.companyId, to, {
      title: answer === "aceptado" ? "Aceptaron tu cambio de turno" : "No aceptaron tu cambio de turno",
      body: answer === "aceptado" ? `${peer} aceptó cambiar el ${dayLabel(date)}. Falta que lo apruebe la jefatura.` : `${peer} no puede cambiar el ${dayLabel(date)}.`,
      url: "./", tag: `cambio-${request.id}`, silent,
    });
    if (answer !== "aceptado" || !prefs.events.requests) return jsonResponse(first);
    const area = String(request.area || "") || areaOfEmployee(emp(request.employeeId));
    const staff = await deliver(db, vapid, caller.companyId, await staffUsers(db, caller.companyId, area), {
      title: "Cambio de turno para aprobar", body: `${asker} y ${peer} acordaron cambiar el ${dayLabel(date)}. Falta tu aprobación.`,
      url: "./?view=requests", tag: `sol-${request.id}`, silent,
    });
    return jsonResponse({ sent: first.sent + staff.sent, failed: first.failed + staff.failed });
  }

  if (event === "open_shift_published" || event === "open_shift_taken" || event === "open_shift_assigned") {
    const pref = event === "open_shift_taken" ? prefs.events.requests : event === "open_shift_assigned" ? prefs.events.answers : prefs.events.shifts;
    if (!pref) return skip("apagado");
    let pool: PoolRow[] = [];
    if (event !== "open_shift_taken") {
      const { data: rows, error: poolError } = await db.from("relief_pool").select("employee_id, active, days").eq("company_id", caller.companyId);
      if (!poolError) pool = (rows || []) as PoolRow[];
    }
    const r = openShiftNotices(state, String(body.shiftId || ""), event, caller.role === "WORKER" ? caller.employeeId || "" : "", pool);
    if (!r) return skip("sin turno disponible");
    if (event === "open_shift_assigned" && caller.role === "WORKER") {
      if (!r.shift.autoAssigned || String(r.shift.assignedTo) !== String(caller.employeeId)) return jsonResponse({ error: "No autorizado." }, 403);
      if (!recent(r.shift.assignedAt)) return skip("sin cambio nuevo");
    } else if (event === "open_shift_taken") {
      if (caller.role !== "WORKER") return jsonResponse({ error: "No autorizado." }, 403);
      const me = emp(caller.employeeId);
      if (!me || areaOfEmployee(me) !== r.area) return jsonResponse({ error: "No autorizado." }, 403);
      if (!recent(r.shift.takenAt)) return skip("sin cambio nuevo");
    } else {
      if (!isStaff || !(caller.role === "ADMIN" || caller.area === r.area)) return jsonResponse({ error: "No autorizado." }, 403);
      if (!recent(event === "open_shift_published" ? r.shift.createdAt : r.shift.assignedAt)) return skip("sin cambio nuevo");
    }
    let sent = 0, failed = 0;
    for (const n of r.notices) {
      const to = n.staff ? await staffUsers(db, caller.companyId, r.area) : [...(await workerUsers(db, caller.companyId, n.employeeIds || [])).values()];
      const res = await deliver(db, vapid, caller.companyId, to.filter((id) => id !== caller.userId), {
        title: n.title, body: n.body, url: n.staff ? "./?view=requests" : "./", tag: n.tag, silent,
      });
      sent += res.sent; failed += res.failed;
    }
    return jsonResponse({ sent, failed });
  }

  if (event === "sign_doc_reminder") {
    if (!prefs.events.reminders) return skip("apagado");
    if (caller.role !== "ADMIN") return jsonResponse({ error: "No autorizado." }, 403);
    const { data: doc } = await db.from("sign_documents").select("id, title, active").eq("company_id", caller.companyId).eq("id", String(body.documentId || "")).maybeSingle();
    if (!doc || !doc.active) return skip("sin documento vigente");
    const { data: rows } = await db.from("sign_records").select("employee_id").eq("document_id", doc.id);
    const ids = signReminderTargets(state, (rows || []).map((r: { employee_id: string }) => r.employee_id));
    const to = [...(await workerUsers(db, caller.companyId, ids)).values()];
    return jsonResponse(await deliver(db, vapid, caller.companyId, to, {
      title: "Documento para leer y firmar", body: `${String(doc.title).slice(0, 120)}: ábrelo en tu portal y toca «Leí y acepto».`, url: "./", tag: `firma-${doc.id}`, silent,
    }));
  }

  if (event === "fuel_report") {
    if (!prefs.events.fuel) return skip("apagado");
    if (!(caller.role === "ADMIN" || (caller.role === "CHIEF" && caller.area === "ISLA"))) return jsonResponse({ error: "No autorizado." }, 403);
    const alert = fuelAlerts(state, String(body.reportId || ""));
    if (!alert) return skip("sin avisos");
    if (!recent(alert.report.createdAt)) return skip("informe antiguo");
    const to = (await staffUsers(db, caller.companyId, "ISLA")).filter((id) => id !== caller.userId);
    return jsonResponse(await deliver(db, vapid, caller.companyId, to, {
      title: alert.title, body: alert.body.slice(0, 300), url: "./?view=tanks", tag: `combustible-${alert.report.date}`, silent,
    }));
  }

  if (event === "notice") {
    if (!prefs.events.notices) return skip("apagado");
    if (caller.role !== "ADMIN") return jsonResponse({ error: "No autorizado." }, 403);
    const { data: item } = await db.from("portal_items").select("id, kind, title, body, area, employee_id, active, created_at").eq("company_id", caller.companyId).eq("id", String(body.itemId || "")).maybeSingle();
    if (!item || item.kind !== "notice" || !item.active) return skip("sin comunicado vigente");
    const remind = body.remind === true;
    if (!remind && !recent(item.created_at)) return skip("comunicado antiguo");
    const { data: acks } = await db.from("portal_acks").select("employee_id").eq("item_id", item.id);
    const ids = noticeTargets(state, item, ((acks || []) as { employee_id: string }[]).map((a) => a.employee_id));
    const to = [...(await workerUsers(db, caller.companyId, ids)).values()];
    const text = String(item.body || "").replace(/\s+/g, " ").trim();
    return jsonResponse(await deliver(db, vapid, caller.companyId, to, {
      title: remind ? `Recordatorio: ${String(item.title).slice(0, 80)}` : String(item.title).slice(0, 100),
      body: remind ? "Ábrelo en tu portal y toca «Entendido»." : (text.slice(0, 180) || "Ábrelo en tu portal."), url: "./", tag: `aviso-${item.id}`, silent,
    }));
  }

  if (event === "spill") {
    if (!prefs.events.spills) return skip("apagado");
    const { data: rep } = await db.from("portal_reports").select("id, kind, employee_id, employee_name, data, created_at").eq("company_id", caller.companyId).eq("id", String(body.reportId || "")).maybeSingle();
    if (!rep || rep.kind !== "spill") return skip("sin derrame");
    if (caller.role === "WORKER" && String(rep.employee_id) !== caller.employeeId) return jsonResponse({ error: "No autorizado." }, 403);
    if (!recent(rep.created_at)) return skip("derrame antiguo");
    const d = (rep.data || {}) as Record<string, unknown>;
    const liters = Number(String(d.liters || "").replace(",", "."));
    if (!(liters > 20)) return skip("derrame menor");
    const to = (await staffUsers(db, caller.companyId, "ISLA")).filter((id) => id !== caller.userId);
    return jsonResponse(await deliver(db, vapid, caller.companyId, to, {
      title: `Derrame de ${liters.toLocaleString("es-CL")} litros`, body: `${String(d.place || "Sin lugar").slice(0, 80)} · lo registró ${String(rep.employee_name || "una trabajadora").slice(0, 60)}.${d.action ? ` ${String(d.action).slice(0, 120)}` : ""}`,
      url: "./?view=residuos", tag: `derrame-${rep.id}`, silent: false,
    }));
  }

  return jsonResponse({ error: "Evento desconocido." }, 400);
}

const D = (globalThis as unknown as { Deno?: { serve(h: (r: Request) => Promise<Response>): void } }).Deno;
if (D?.serve) {
  D.serve(async (req) => {
    try {
      return await handle(req);
    } catch (error) {
      return jsonResponse({ error: `No se pudo enviar el aviso: ${(error as Error)?.message || error}` }, 500);
    }
  });
}
