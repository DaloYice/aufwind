// Auswertung Ausdauer (ab v0.21.0): Rolle/Rad und Laufen. Nur Rechnen, kein DOM.
// Grundsatz: Es wird nichts geschätzt, was nicht gemessen wurde. Fehlt ein Wert, bleibt er leer;
// Schätzungen (z. B. Gehanteil aus dem Tempo) sind als solche gekennzeichnet.
import { addDays, diffDays, toKey, fromKey } from './dates.js';

export const STEP = 5;
const RUN_IDS = new Set(['joggen']);
const WALK_IDS = new Set(['gehen', 'zuegiggehen', 'langsamgehen']);
const avg = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// ---------- Welche Einheit ist was ----------
export const isRide = (s) => (s.slot === 'road' && s.type === 'rad') || (s.slot === 'import' && (s.sport === 'rolle' || s.sport === 'rad'));
export const isRun = (s) => (s.slot === 'road' && s.type === 'lauf') || s.slot === 'lauftimer' || (s.slot === 'import' && s.sport === 'lauf');
/** Drinnen gefahren? Aufwind-Rolleneinheiten und als „Rolle / indoor“ erkannte Importe. */
export const isIndoor = (s) => s.slot === 'road' || s.sport === 'rolle';
export const rides = (p) => p.sessions.filter(isRide).sort((a, b) => (a.startAt || a.date).localeCompare(b.startAt || b.date));
export const runs = (p) => p.sessions.filter(isRun).sort((a, b) => (a.startAt || a.date).localeCompare(b.startAt || b.date));

// ---------- Leistungszonen (nur mit hinterlegter FTP) ----------
/** Zonen nach Coggan in % der FTP. Ohne FTP gibt es keine Zonen – sie werden nicht erfunden. */
export const ZONES = [
  { n: 1, name: 'Erholung', lo: 0, hi: 55 }, { n: 2, name: 'Grundlage', lo: 56, hi: 75 }, { n: 3, name: 'Tempo', lo: 76, hi: 90 },
  { n: 4, name: 'Schwelle', lo: 91, hi: 105 }, { n: 5, name: 'VO2max', lo: 106, hi: 120 }, { n: 6, name: 'Anaerob', lo: 121, hi: 150 }, { n: 7, name: 'Sprint', lo: 151, hi: Infinity },
];
export function zoneWatts(ftp) {
  if (!(ftp > 0)) return null;
  return ZONES.map((z) => ({ ...z, wLo: Math.round((z.lo * ftp) / 100), wHi: z.hi === Infinity ? null : Math.round((z.hi * ftp) / 100) }));
}
export function zoneOf(w, ftp) {
  const pct = (w / ftp) * 100;
  return ZONES.find((z) => pct <= z.hi) || ZONES[ZONES.length - 1]; // 75,5 % gehört schon zu Zone 3
}
/** Sekunden je Zone aus dem Leistungsverlauf. */
export function timeInZones(stream, ftp) {
  if (!(ftp > 0) || !stream?.pw) return null;
  const out = ZONES.map(() => 0);
  for (const w of stream.pw) if (w != null) out[zoneOf(w, ftp).n - 1] += stream.step || STEP;
  return out;
}

// ---------- Kennzahlen aus dem Verlauf ----------
/** Normalized Power: gleitender 30-s-Schnitt, vierte Potenz. Erst ab 5 Minuten Leistungsdaten. */
export function normalizedPower(pw, step = STEP) {
  const v = (pw || []).filter((x) => x != null);
  const win = Math.max(1, Math.round(30 / step));
  if (v.length * step < 300) return null;
  const roll = [];
  let sum = 0;
  for (let i = 0; i < v.length; i++) { sum += v[i]; if (i >= win) sum -= v[i - win]; if (i >= win - 1) roll.push(sum / win); }
  return Math.round(Math.pow(avg(roll.map((x) => x ** 4)), 0.25));
}

/** Watt je Pulsbereich (10 bpm) und Puls je Leistungsbereich (20 W): [Mittelwert, Minuten]. Nur Bereiche mit ≥ 2 Min. */
export function bins(stream) {
  if (!stream?.pw || !stream?.hr) return null;
  const step = stream.step || STEP;
  const hrB = {}, pwB = {};
  for (let i = 0; i < stream.pw.length; i++) {
    const w = stream.pw[i], h = stream.hr[i];
    if (w == null || h == null || w <= 0 || h < 60) continue;
    (hrB[Math.floor(h / 10) * 10] ||= []).push(w);
    (pwB[Math.floor(w / 20) * 20] ||= []).push(h);
  }
  const pack = (o) => Object.fromEntries(Object.entries(o).filter(([, a]) => a.length * step >= 120).map(([k, a]) => [k, [Math.round(avg(a)), Math.round((a.length * step) / 6) / 10]]));
  const hrPw = pack(hrB), pwHr = pack(pwB);
  return Object.keys(hrPw).length || Object.keys(pwHr).length ? { hrPw, pwHr } : null;
}

/**
 * Entkopplung Leistung zu Puls (Pw:Hr) zwischen erster und zweiter Hälfte, in %.
 * Nur bei ≥ 20 Min mit Leistung und Puls; aussagekräftig nur für gleichmäßige Fahrten.
 */
export function decoupling(stream) {
  if (!stream?.pw || !stream?.hr) return null;
  const pairs = [];
  for (let i = 0; i < stream.pw.length; i++) if (stream.pw[i] > 0 && stream.hr[i] > 60) pairs.push([stream.pw[i], stream.hr[i]]);
  if (pairs.length * (stream.step || STEP) < 1200) return null;
  const half = pairs.length >> 1;
  const ef = (a) => avg(a.map((x) => x[0])) / avg(a.map((x) => x[1]));
  const e1 = ef(pairs.slice(0, half)), e2 = ef(pairs.slice(half));
  return Math.round(((e1 - e2) / e1) * 1000) / 10;
}

/**
 * Gehen und Laufen aus dem Verlauf. Trittfrequenz (Schritte je Bein/min ≥ 65 = Laufen), sonst Tempo ≥ 1,9 m/s.
 * Immer als Schätzung gekennzeichnet.
 */
export function walkRunFromStream(stream) {
  if (!stream) return null;
  const step = stream.step || STEP;
  const by = stream.cad?.some((x) => x > 0) ? 'cad' : stream.spd?.some((x) => x > 0) ? 'spd' : null;
  if (!by) return null;
  let run = 0, walk = 0, cur = 0, longest = 0;
  for (const v of stream[by]) {
    if (v == null || v <= 0) { cur = 0; continue; }
    const cadence = by === 'cad' ? (v > 130 ? v / 2 : v) : null; // manche Geräte zählen beide Beine
    const isRunning = by === 'cad' ? cadence >= 65 : v >= 1.9;
    if (isRunning) { run += step; cur += step; longest = Math.max(longest, cur); } else { walk += step; cur = 0; }
  }
  return run + walk ? { runSec: run, walkSec: walk, longestRunSec: longest, src: 'geschaetzt', by } : null;
}

/** Gehen und Laufen aus den geschafften Abschnitten einer Aufwind-Einheit (zusammenhängende Laufabschnitte zählen zusammen). */
export function walkRunOf(steps = []) {
  let run = 0, walk = 0, cur = 0, longest = 0;
  for (const x of steps) {
    if (RUN_IDS.has(x.id)) { run += x.amount; cur += x.amount; longest = Math.max(longest, cur); } else { if (WALK_IDS.has(x.id)) walk += x.amount; cur = 0; }
  }
  return run + walk ? { runSec: run, walkSec: walk, longestRunSec: longest, src: 'plan' } : null;
}

/** Zusätzliche Messwerte einer importierten Aktivität aus ihrem Verlauf (klein genug für den Abgleich). */
export function streamMetrics(stream, sport) {
  if (!stream) return {};
  const out = {};
  const np = normalizedPower(stream.pw, stream.step);
  if (np) out.np = np;
  const b = bins(stream);
  if (b) Object.assign(out, b);
  const d = decoupling(stream);
  if (d != null) out.decoupling = d;
  if (sport === 'lauf' || sport === 'gehen') { const wr = walkRunFromStream(stream); if (wr) out.walkRun = wr; }
  return out;
}

// ---------- Rolle: Zusammenfassung und Vergleiche ----------
/** Werte einer Fahrt für Liste und Vergleich. Nur Gemessenes. */
export function rideInfo(s) {
  const m = s.metrics || {};
  const ef = m.avgPower && m.avgHr ? Math.round((m.avgPower / m.avgHr) * 100) / 100 : null;
  const vi = m.np && m.avgPower ? Math.round((m.np / m.avgPower) * 100) / 100 : null;
  return { id: s.id, date: s.date, title: s.title, durationSec: s.durationSec, indoor: isIndoor(s), avgPower: m.avgPower ?? null, np: m.np ?? null, avgHr: m.avgHr ?? null, maxHr: m.maxHr ?? null,
    avgCad: m.avgCad ?? null, distanceM: m.distanceM ?? null, ef, vi, decoupling: m.decoupling ?? null, rpe: s.rpe ?? null, feedback: s.rated || s.feedback || null, measured: m.avgPower != null || m.avgHr != null };
}

/** Häufigster gemeinsamer Pulsbereich (für „Watt bei gleichem Puls“). */
export function commonBins(list, key = 'hrPw') {
  const count = {};
  for (const s of list) for (const k of Object.keys(s.metrics?.[key] || {})) count[k] = (count[k] || 0) + 1;
  return Object.entries(count).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([k]) => Number(k));
}

/**
 * Vergleich über die Zeit: Watt bei gleichem Pulsbereich (key 'hrPw') oder Puls bei gleicher Leistung ('pwHr').
 * Jeder Punkt trägt Hinweise, warum der Vergleich eingeschränkt ist.
 */
export function compare(list, bin, key = 'hrPw') {
  const pts = list.filter((s) => s.metrics?.[key]?.[bin]).map((s) => ({ id: s.id, date: s.date, value: s.metrics[key][bin][0], minutes: s.metrics[key][bin][1], s }));
  if (!pts.length) return { points: [], notes: [] };
  const medDur = median(pts.map((x) => x.s.durationSec));
  const mixed = pts.some((x) => isIndoor(x.s)) && pts.some((x) => !isIndoor(x.s));
  const notes = new Set();
  for (const x of pts) {
    x.flags = [];
    if (x.minutes < 5) x.flags.push('nur kurz in diesem Bereich');
    if (medDur && Math.abs(x.s.durationSec - medDur) / medDur > 0.5) x.flags.push('deutlich andere Dauer');
    if (mixed && !isIndoor(x.s)) x.flags.push('draußen gefahren');
    const vi = rideInfo(x.s).vi;
    if (vi && vi > 1.1) x.flags.push('Intervalle (ungleichmäßig)');
    if (x.flags.length) notes.add(x.flags[0]);
    delete x.s;
  }
  return { points: pts, notes: [...notes], limited: pts.some((x) => x.flags.length) };
}

/** Umfang je Woche (Montag), die letzten n Wochen bis heute: Minuten, Anzahl, km. */
export function weekly(list, today = toKey(), weeks = 12) {
  const dowMon = (k) => (fromKey(k).getDay() + 6) % 7;
  const start = addDays(addDays(today, -dowMon(today)), -(weeks - 1) * 7);
  const out = Array.from({ length: weeks }, (_, i) => ({ week: addDays(start, i * 7), min: 0, n: 0, km: 0 }));
  for (const s of list) {
    const i = Math.floor(diffDays(s.date, start) / 7);
    if (i < 0 || i >= weeks) continue;
    out[i].min += Math.round((s.durationSec || 0) / 60);
    out[i].n++;
    const d = runDistance(s);
    if (d) out[i].km = Math.round((out[i].km + d / 1000) * 100) / 100;
  }
  return out;
}

// ---------- Laufen ----------
export const SURFACES = { asphalt: 'Asphalt', wald: 'Waldweg', bahn: 'Laufbahn', band: 'Laufband', gemischt: 'Gemischt' };
export const WEATHER = { angenehm: 'Angenehm', warm: 'Warm', heiss: 'Heiß', kalt: 'Kalt', regen: 'Regen', wind: 'Windig' };
export const runDistance = (s) => s.run?.distanceM ?? s.metrics?.distanceM ?? null;

/** Werte eines Laufs. Pace nur mit Distanz ≥ 200 m. Gehanteil aus Plan (Aufwind) oder geschätzt (Verlauf). */
export function runInfo(s) {
  const m = s.metrics || {};
  const distanceM = runDistance(s);
  const walkRun = s.walkRun || m.walkRun || null;
  const total = walkRun ? walkRun.runSec + walkRun.walkSec : 0;
  return {
    id: s.id, date: s.date, title: s.title, durationSec: s.durationSec, distanceM, distSrc: s.run?.distanceM != null ? 'eingetragen' : m.distanceM != null ? 'Datei' : null,
    paceSec: pace(s.durationSec, distanceM),
    avgHr: m.avgHr ?? null, walkRun, runShare: total ? Math.round((walkRun.runSec / total) * 100) : null,
    surface: s.run?.surface || null, shoeId: s.run?.shoeId || null, weather: s.run?.weather || null, rpe: s.rpe ?? null, issue: !!s.issue, pain: s.pain || null,
  };
}
/** Pace in s/km; unter 2:30 /km gilt als Messfehler (z. B. falsche Distanz oder Radfahrt als Lauf) und wird nicht gezeigt. */
export const MIN_PACE = 150;
function pace(sec, m) {
  if (!(m >= 200) || !sec) return null;
  const v = Math.round(sec / (m / 1000));
  return v >= MIN_PACE ? v : null;
}
export const fmtPace = (sec) => (sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} /km` : '');

/** Persönliche Bestwerte aus den vorhandenen Läufen (nur Gemessenes / Eingetragenes). */
export function runBests(list) {
  const info = list.map(runInfo);
  const best = (f, cmp) => info.filter((x) => f(x) != null).reduce((b, x) => (!b || cmp(f(x), f(b)) ? x : b), null);
  return {
    longestDist: best((x) => x.distanceM, (a, b) => a > b),
    longestTime: best((x) => x.durationSec, (a, b) => a > b),
    longestRun: best((x) => x.walkRun?.longestRunSec || null, (a, b) => a > b),
    fastestKm: best((x) => (x.distanceM >= 1000 && x.runShare !== null && x.runShare >= 90 ? x.paceSec : x.distanceM >= 1000 && !x.walkRun ? x.paceSec : null), (a, b) => a < b),
  };
}

/** Kilometer je Schuh. */
export function shoeKm(p, shoeId) {
  return Math.round(p.sessions.filter((s) => s.run?.shoeId === shoeId).reduce((t, s) => t + (runDistance(s) || 0), 0) / 100) / 10;
}
export function newShoe(name, since = toKey()) {
  return { id: `sh${Math.random().toString(36).slice(2, 9)}`, name: String(name).trim().slice(0, 60), since, retired: false, at: new Date().toISOString() };
}

/** Eigener Geh-Lauf-Wechsel als Player-Einheit: Einlaufen gehen, n × (laufen, gehen), Ausgehen. */
export function walkRunSession({ run = 60, walk = 120, reps = 3, warm = 180, cool = 120 } = {}) {
  const steps = [];
  if (warm) steps.push({ id: 'zuegiggehen', amount: warm, label: 'zügig einlaufen' });
  for (let i = 0; i < reps; i++) {
    steps.push({ id: 'joggen', amount: run, label: `Laufen ${i + 1} von ${reps}` });
    if (walk && i < reps - 1) steps.push({ id: 'gehen', amount: walk, label: 'gehen' });
  }
  if (cool) steps.push({ id: 'langsamgehen', amount: cool, label: 'locker ausgehen' });
  const durationSec = steps.reduce((t, x) => t + x.amount, 0);
  return { slot: 'lauftimer', type: 'lauf', title: `Geh-Lauf ${reps} × ${run >= 60 ? `${String(run / 60).replace('.', ',')} Min` : `${run} s`}`, icon: '🏃', steps, rest: 0, rounds: 1, durationSec, minutes: Math.max(1, Math.round(durationSec / 60)) };
}

// ---------- Zwift-Workout (.zwo) ----------
const x = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/**
 * Strukturierte Rolleneinheit als Zwift-Datei. parts: [[Sekunden, %FTP von, %FTP bis, Hinweis]].
 * Zwift rechnet mit der FTP aus dem eigenen Zwift-Profil – Aufwind braucht dafür keine FTP.
 */
export function toZwo({ name, description = '', parts }) {
  const rows = parts.filter((p) => p[1] != null).map(([sec, lo, hi, cue = ''], i, arr) => {
    const cad = /(\d+)(?:–(\d+))? U\/min/.exec(cue);
    const cadence = cad ? Math.round(cad[2] ? (Number(cad[1]) + Number(cad[2])) / 2 : Number(cad[1])) : null;
    const msg = cue ? `<textevent timeoffset="0" message="${x(cue)}"/>` : '';
    const ca = cadence ? ` Cadence="${cadence}"` : '';
    if (i === 0 && arr.length > 1 && /einrollen/.test(cue)) return `    <Warmup Duration="${sec}" PowerLow="${(lo / 100).toFixed(2)}" PowerHigh="${(hi / 100).toFixed(2)}"${ca}>${msg}</Warmup>`;
    if (i === arr.length - 1 && /ausrollen/.test(cue)) return `    <Cooldown Duration="${sec}" PowerLow="${(hi / 100).toFixed(2)}" PowerHigh="${(lo / 100).toFixed(2)}"${ca}>${msg}</Cooldown>`;
    return `    <SteadyState Duration="${sec}" Power="${((lo + hi) / 200).toFixed(3)}"${ca}>${msg}</SteadyState>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<workout_file>
  <author>Aufwind</author>
  <name>${x(name)}</name>
  <description>${x(description)}</description>
  <sportType>bike</sportType>
  <tags><tag name="Aufwind"/></tags>
  <workout>
${rows.join('\n')}
  </workout>
</workout_file>
`;
}
export const zwoName = (name) => `Aufwind - ${String(name).replace(/[^\wäöüÄÖÜß ×+-]+/g, ' ').replace(/\s+/g, ' ').trim()}.zwo`;
