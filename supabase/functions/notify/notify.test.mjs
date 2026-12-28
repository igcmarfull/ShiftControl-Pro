// Pruebas de la Edge Function notify (sin red ni Supabase):
//   node --experimental-strip-types supabase/functions/notify/notify.test.mjs
// El cifrado se comprueba descifrando con una implementación independiente
// (crypto de Node: createECDH, hkdfSync, aes-128-gcm), como lo haría el navegador.
import assert from 'node:assert';
import crypto from 'node:crypto';
import * as N from './index.ts';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('PASS', name); };
const b64u = (buf) => Buffer.from(buf).toString('base64url');

// "Navegador": par de claves de la suscripción y secreto auth.
const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
const authSecret = crypto.randomBytes(16);
const sub = { p256dh: b64u(ua.getPublicKey()), auth: b64u(authSecret) };

function decrypt(body) {
  const buf = Buffer.from(body);
  const salt = buf.subarray(0, 16), rs = buf.readUInt32BE(16), idlen = buf[20];
  const asPublic = buf.subarray(21, 21 + idlen), cipher = buf.subarray(21 + idlen);
  assert.strictEqual(rs, 4096);
  assert.strictEqual(idlen, 65);
  const ecdh = ua.computeSecret(asPublic);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', ecdh, authSecret, info, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(cipher.subarray(cipher.length - 16));
  const plain = Buffer.concat([d.update(cipher.subarray(0, cipher.length - 16)), d.final()]);
  assert.strictEqual(plain[plain.length - 1], 2, 'delimitador de último registro');
  return plain.subarray(0, plain.length - 1).toString('utf8');
}

await ok('cifrado aes128gcm: el navegador lo descifra', async () => {
  const msg = JSON.stringify({ title: 'Cambió tu turno', body: 'lun 22-12: turno C 15:00–23:00. Ñandú' });
  const body = await N.encryptPayload(msg, sub.p256dh, sub.auth);
  assert.strictEqual(decrypt(body), msg);
  const other = await N.encryptPayload(msg, sub.p256dh, sub.auth);
  assert.notDeepStrictEqual(Buffer.from(other).subarray(0, 16), Buffer.from(body).subarray(0, 16), 'sal distinta en cada envío');
});

await ok('firma VAPID: JWT ES256 válido con la clave pública', async () => {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const pub = b64u(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]));
  const now = Date.UTC(2026, 11, 20, 12);
  const h = await N.vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', 'mailto:demo@example.com', pub, jwk.d, now);
  const m = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
  assert.ok(m, h);
  assert.strictEqual(m[4], pub);
  const claims = JSON.parse(Buffer.from(m[2], 'base64url'));
  assert.deepStrictEqual(claims, { aud: 'https://fcm.googleapis.com', exp: now / 1000 + 12 * 3600, sub: 'mailto:demo@example.com' });
  const verify = crypto.createVerify('SHA256');
  verify.update(`${m[1]}.${m[2]}`);
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, format: 'jwk' });
  assert.ok(verify.verify({ key, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url')));
});

await ok('horario silencioso 22:00–07:00 cruza la medianoche', async () => {
  const p = N.pushPrefs({});
  assert.strictEqual(N.isQuiet(p, 23 * 60), true);
  assert.strictEqual(N.isQuiet(p, 6 * 60 + 59), true);
  assert.strictEqual(N.isQuiet(p, 7 * 60), false);
  assert.strictEqual(N.isQuiet(N.pushPrefs({ push: { quietFrom: '13:00', quietTo: '15:00' } }), 14 * 60), true);
  assert.strictEqual(N.pushPrefs({ push: { events: { shifts: false } } }).events.shifts, false);
  assert.strictEqual(N.pushPrefs({}).events.requests, true);
});

await ok('textos: fecha corta y turno con horario de la empresa', async () => {
  assert.strictEqual(N.dayLabel('2026-12-22'), 'mar 22-12');
  assert.strictEqual(N.codeText({ C: '14:00–22:00' }, 'C'), 'turno C 14:00–22:00');
  assert.strictEqual(N.codeText({}, 'D'), 'libre');
  assert.strictEqual(N.santiagoNow(new Date('2026-12-20T03:30:00Z')).date, '2026-12-20');   // 00:30 en Santiago (verano, UTC-3)
  assert.strictEqual(N.santiagoNow(new Date('2026-12-20T02:30:00Z')).date, '2026-12-19');
});

await ok('recordatorio: la noche A de mañana empieza hoy a las 23:00', async () => {
  const state = { settings: {}, plans: [
    { employeeId: 'e1', date: '2026-12-21', code: 'A' },
    { employeeId: 'e1', date: '2026-12-22', code: 'B' },
  ], absences: [] };
  const r = N.nextShift(state, 'e1', { date: '2026-12-20', minutes: 18 * 60 });
  assert.strictEqual(r.text, 'Hoy a las 23:00: turno A (23:00–07:00).');
  // con licencia ese día no hay recordatorio
  const r2 = N.nextShift({ ...state, absences: [{ employeeId: 'e1', start: '2026-12-21', end: '2026-12-21' }] }, 'e1', { date: '2026-12-20', minutes: 18 * 60 });
  assert.strictEqual(r2, null, 'el B del 22 empieza en 37 h: fuera de la ventana');
});

await ok('vencimientos: avisa a 30, 7, 1 y 0 días', async () => {
  const state = { employees: [
    { id: 'e1', name: 'Ana Demo', documents: [
      { name: 'Contrato plazo fijo', expires: '2026-12-27' }, { name: 'Curso', expires: '2026-12-28' },
      { name: 'Licencia', expires: '2026-12-20' }, { name: 'Listo', expires: '2026-12-21', done: true }] },
    { id: 'e2', name: 'Inactiva', active: false, documents: [{ name: 'X', expires: '2026-12-20' }] }] };
  const r = N.expiringDocs(state, '2026-12-20');
  assert.deepStrictEqual(r.map((x) => [x.doc, x.days]), [['Licencia', 0], ['Contrato plazo fijo', 7]]);
});

await ok('turnos disponibles: a quién se avisa', async () => {
  const state = { settings: {}, employees: [
    { id: 'e1', name: 'Ana Demo', area: 'Isla' }, { id: 'e2', name: 'Bea Demo', area: 'Isla' },
    { id: 'e3', name: 'Cata Demo', area: 'Tienda' }, { id: 'e4', name: 'Dani Demo', area: 'Isla', active: false }],
    openShifts: [
      { id: 'os1', date: '2026-12-23', code: 'B', area: 'ISLA', status: 'abierto', replacedEmployeeId: 'e2', takers: [{ employeeId: 'e1', name: 'Ana Demo', at: '2026-12-20T10:00:00Z' }] },
      { id: 'os2', date: '2026-12-24', code: 'C', area: 'ISLA', status: 'asignado', assignedTo: 'e1', takers: [{ employeeId: 'e1' }, { employeeId: 'e2' }] }] };
  const pub = N.openShiftNotices(state, 'os1', 'open_shift_published');
  assert.deepStrictEqual(pub.notices[0].employeeIds, ['e1'], 'misma área, activa, no la que falta');
  assert.match(pub.notices[0].body, /^mié 23-12: turno B 07:00–15:00\./);
  const taken = N.openShiftNotices(state, 'os1', 'open_shift_taken', 'e1');
  assert.strictEqual(taken.notices[0].staff, true);
  assert.match(taken.notices[0].body, /Ana Demo quiere el turno B/);
  assert.strictEqual(N.openShiftNotices(state, 'os1', 'open_shift_taken', 'e3'), null, 'no se ofreció');
  const asg = N.openShiftNotices(state, 'os2', 'open_shift_assigned');
  assert.deepStrictEqual(asg.notices.map((x) => x.employeeIds), [['e1'], ['e2']]);
  assert.strictEqual(N.openShiftNotices(state, 'os2', 'open_shift_published'), null, 'ya asignado');
});

await ok('banco de reemplazos: primero a las del banco, con monto, y «la primera que acepta»', async () => {
  const state = { settings: {}, employees: [
    { id: 'e1', name: 'Ana Demo', area: 'Isla' }, { id: 'e2', name: 'Bea Demo', area: 'Isla' }, { id: 'e5', name: 'Eva Demo', area: 'Isla' },
    { id: 'e3', name: 'Cata Demo', area: 'Tienda' }],
    openShifts: [
      { id: 'b1', date: '2026-12-23', code: 'B', area: 'ISLA', status: 'abierto', mode: 'first', amount: 35000, takers: [] },
      { id: 'b2', date: '2026-12-23', code: 'B', area: 'ISLA', status: 'asignado', mode: 'first', autoAssigned: true, assignedTo: 'e1', takers: [{ employeeId: 'e1' }] }] };
  // 23-12-2026 es miércoles (3).
  const pool = [{ employee_id: 'e1', days: { 3: ['B'] } }, { employee_id: 'e2', days: { 3: ['C'] } }, { employee_id: 'e3', days: { 3: ['B'] } }, { employee_id: 'e5', active: false, days: { 3: ['B'] } }];
  assert.deepStrictEqual(N.poolFits(pool, '2026-12-23', 'B'), ['e1', 'e3']);
  const pub = N.openShiftNotices(state, 'b1', 'open_shift_published', '', pool);
  assert.deepStrictEqual(pub.notices[0].employeeIds, ['e1'], 'solo la del banco del área que puede');
  assert.strictEqual(pub.notices[0].title, '¿Puedes cubrir un turno?');
  assert.match(pub.notices[0].body, /\$35\.000\. La primera que lo toma en su portal se lo queda\./);
  const all = N.openShiftNotices(state, 'b1', 'open_shift_published', '', []);
  assert.deepStrictEqual(all.notices[0].employeeIds, ['e1', 'e2', 'e5'], 'sin banco, a todas las del área');
  const asg = N.openShiftNotices(state, 'b2', 'open_shift_assigned', 'e1', []);
  assert.strictEqual(asg.notices[0].staff, true);
  assert.match(asg.notices[0].body, /Ana Demo tomó el turno B/);
  assert.deepStrictEqual(asg.notices[1].employeeIds, ['e2', 'e5']);
  assert.strictEqual(N.openShiftNotices(state, 'b2', 'open_shift_assigned', 'e2', []), null, 'no la tomó ella');
});

await ok('recordatorio de documento: activas sin firma', async () => {
  const state = { employees: [{ id: 'e1', active: true }, { id: 'e2' }, { id: 'e3', active: false }, { id: 'e4', active: 'false' }] };
  assert.deepStrictEqual(N.signReminderTargets(state, ['e1']), ['e2']);
  assert.deepStrictEqual(N.signReminderTargets({}, []), []);
});

await ok('combustible: agua y cuándo pedir con el informe más nuevo', async () => {
  const tank = (n, product, end, byPump, waterL) => ({ n, product, end, byPump, waterL });
  const r1 = { id: 'inf-1', kind: 'informe', date: '2026-12-17', from: '2026-12-16T23:00', to: '2026-12-17T23:00', tanks: [tank(1, '93', 18000, 6400, 0), tank(3, 'DIESEL', 14700, 7700, 33)] };
  const r2 = { id: 'inf-2', kind: 'informe', date: '2026-12-18', from: '2026-12-17T23:00', to: '2026-12-18T23:00', tanks: [tank(1, '93', 30000, 6500, 0), tank(3, 'DIESEL', 14000, 7500, 39)] };
  const state = { settings: {}, tankReadings: [r2, { id: 'v', kind: 'varillaje' }, r1] };
  const a = N.fuelAlerts(state, 'inf-2');
  assert.deepStrictEqual(a.water, ['Diésel: el agua subió 6,0 L (39,0 L)']);
  assert.deepStrictEqual(a.order, ['Diésel alcanza para 1,8 días (14.000 L)']);
  assert.strictEqual(a.title, 'Combustible: agua y pedido');
  assert.strictEqual(N.fuelAlerts(state, 'inf-1'), null, 'un informe atrasado no avisa');
  const calm = { settings: { fuelWaterLimit: 100, fuelOrderDays: 1 }, tankReadings: [r1, r2] };
  assert.strictEqual(N.fuelAlerts(calm, 'inf-2').order.length, 0);
  calm.settings.fuelWaterLimit = 30;
  assert.deepStrictEqual(N.fuelAlerts(calm, 'inf-2').water, ['Diésel: 39,0 L de agua, sobre el aviso de 30 L']);
  assert.strictEqual(N.fuelAlerts({ settings: {}, tankReadings: [] }, 'x'), null);
  assert.strictEqual(N.pushPrefs({ push: { events: { fuel: false } } }).events.fuel, false);
});


await ok('mi día: jornada, horas, lo que falta y el texto del resumen', async () => {
  assert.strictEqual(N.dayJornada({ date: '2026-12-20', minutes: 11 * 60 }), '2026-12-19');
  assert.strictEqual(N.dayJornada({ date: '2026-12-20', minutes: 23 * 60 + 5 }), '2026-12-20');
  assert.deepStrictEqual(N.dayPrefs({}), { remind: true, remindHour: 11, summary: true, summaryHour: 21, five: true });
  assert.deepStrictEqual(N.dayPrefs({ dayPush: { remind: false, remindHour: 25, summaryHour: 22 } }), { remind: false, remindHour: 11, summary: true, summaryHour: 22, five: true });
  assert.strictEqual(N.dayPrefs({ dayPush: { five: false } }).five, false);
  const rep = (date, period, total, cash) => ({ id: `inf-${period}`, kind: 'informe', date, to: `${date}T23:00`, period, total, pay: [{ name: 'Efectivo', amount: cash }, { name: 'Tarjeta', amount: 100 }], tanks: [] });
  const state = { settings: { codivaCopiedUntil: '2026-12-18' }, tankReadings: [rep('2026-12-19', '7733', 15000, 7807924), rep('2026-12-12', '7726', 12000, 6000000)] };
  assert.deepStrictEqual(N.dayMissing(state, '2026-12-19', { posLines: 0, itamCount: 1, brinksLast: '2026-12-17' }), ['Ventas del POS', "Brink's", 'Codiva']);
  assert.deepStrictEqual(N.dayMissing(state, '2026-12-19', { posLines: null, itamCount: null, brinksLast: undefined }), ['Codiva'], 'lo que no se pudo leer no falta');
  assert.deepStrictEqual(N.dayMissing({ settings: { dayChecklist: ['informe', 'varillaje'] } }, '2026-12-19', { posLines: 0, itamCount: 0 }), ['Informe del controlador', 'Varillaje']);
  assert.strictEqual(N.dayCash(state, '2026-12-19'), 7807924);
  assert.strictEqual(N.dayCash(state, '2026-12-18'), null);
  const t = N.dayText({ date: '2026-12-19', fuel: { liters: 15000, prev: 12000 }, pos: { amount: 1250000 }, coffee: { qty: 40 }, cash: { controller: 7807924, itam: 7807000 }, missing: ['Codiva'] });
  assert.strictEqual(t.title, 'Resumen del sábado 19-12');
  assert.strictEqual(t.body, 'Combustible 15.000 L (+25 % vs sáb. pasado) · POS $1.250.000 · café 40 vasos · efectivo cuadra con iTam · falta: codiva.');
  assert.match(N.dayText({ date: '2026-12-19', cash: { controller: 100000, itam: 150000 } }).body, /efectivo −\$50\.000 vs iTam/);
  assert.strictEqual(N.dayText({ date: '2026-12-19' }).body, 'Todavía no se ha subido nada de esta jornada.');
});

await ok('reposición: avisa a la hora límite solo si falta algo', () => {
  const items = [{ name: 'Bebida 1,5 L', done_at: null }, { name: 'Agua 500 ml', done_at: '2026-12-21T16:10:00Z' }, { name: 'Hielo', done_at: null }];
  const m = N.restockText({ active: true, ready_by: 17, items }, 17);
  assert.strictEqual(m.title, 'Reposición atrasada: faltan 2 de 3');
  assert.strictEqual(m.body, 'Bebida 1,5 L, Hielo. Revisa la lista en Reposición.');
  assert.strictEqual(N.restockText({ active: true, ready_by: 17, items }, 16), null, 'otra hora');
  assert.strictEqual(N.restockText({ active: false, ready_by: 17, items }, 17), null, 'apagada');
  assert.strictEqual(N.restockText({ active: true, ready_by: 17, items: items.map((i) => ({ ...i, done_at: 'x' })) }, 17), null, 'todo listo');
  assert.strictEqual(N.restockText(null, 17), null);
  const many = Array.from({ length: 6 }, (_, i) => ({ name: `P${i}` }));
  assert.match(N.restockText({ active: true, ready_by: 9, items: many }, 9).body, /P0, P1, P2, P3 y 2 más/);
});

await ok('comunicados: a quién le llega y el aviso de pendientes de las 08:00', async () => {
  const st = { employees: [{ id: 'e0', area: 'Isla' }, { id: 'e1', area: 'Isla' }, { id: 'e8', area: 'Tienda' }, { id: 'e9', area: 'Tienda', active: false }] };
  assert.deepStrictEqual(N.noticeTargets(st, { area: 'ISLA' }, ['e1']), ['e0']);
  assert.deepStrictEqual(N.noticeTargets(st, { area: null }, []), ['e0', 'e1', 'e8']);
  assert.deepStrictEqual(N.noticeTargets(st, { employee_id: 'e8' }, []), ['e8']);
  assert.strictEqual(N.todoMorning({ todos: [] }, '2026-12-20'), null);
  const m = N.todoMorning({ todos: [{ id: 1, text: 'Uno', date: '2026-12-20' }, { id: 2, text: 'Dos', date: '2026-12-20' }, { id: 3, text: 'Viejo', date: '2026-12-18' }, { id: 4, text: 'Hecho', date: '2026-12-20', doneAt: 'x' }] }, '2026-12-20');
  assert.strictEqual(m.title, 'Hoy tienes 2 pendientes');
  assert.strictEqual(m.body, 'Dos · Uno. Y 1 atrasado.');
  assert.strictEqual(N.todoMorning({ todos: [{ id: 3, text: 'Viejo', date: '2026-12-18' }] }, '2026-12-20').title, 'Tienes 1 pendiente atrasado');
  assert.strictEqual(N.pushPrefs({}).events.notices, true);
  assert.strictEqual(N.pushPrefs({ push: { events: { spills: false } } }).events.spills, false);
});

await ok('los 5 números del día (igual que daily-calc.js)', () => {
  const st = {
    employees: [{ id: 'a' }, { id: 'b' }, { id: 'c', active: false }],
    plans: [{ employeeId: 'a', date: '2026-12-20', code: 'A' }, { employeeId: 'b', date: '2026-12-20', code: 'B' }, { employeeId: 'c', date: '2026-12-20', code: 'C' }],
    executions: [{ employeeId: 'a', date: '2026-12-20', status: 'Presente' }],
    cashShortages: [{ date: '2026-12-20', amount: -15000, status: 'Pendiente' }, { date: '2026-12-20', amount: 9000, status: 'Rechazado' }],
    todos: [{ text: 'Pagar luz', date: '2026-12-21' }, { text: 'Llamar técnico', date: '2026-12-18' }, { text: 'Después', date: '2026-12-30' }],
    tankReadings: [{ kind: 'informe', date: '2026-12-20', to: '2026-12-20T23:03', total: 15000 }, { kind: 'informe', date: '2026-12-13', to: '2026-12-13T23:03', total: 12000 }],
  };
  assert.deepStrictEqual(N.dayAttendance(st, '2026-12-20'), { planned: 2, present: 1 });
  const f = N.dayFive(st, '2026-12-20', '2026-12-21', { amount: 1100000, prev: 1000000 });
  const t = N.fiveText(f, '2026-12-20', ['Codiva']);
  assert.strictEqual(t.title, 'Los 5 números del domingo 20-12');
  assert.strictEqual(t.body, 'Litros 15.000 (+25 %) · Tienda $1.100.000 (+10 %) · Faltantes $15.000 · Asistencia 1 de 2 · 2 pendientes urgentes · falta subir: codiva.');
  assert.strictEqual(N.fiveText(N.dayFive({}, '2026-12-20', '2026-12-21', null), '2026-12-20').body, 'Sin faltantes · Sin pendientes urgentes.');
});
console.log(`notify: ${n} pruebas OK`);
