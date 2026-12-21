// Gewicht & Körper (ab v0.17.0): reine Rechenfunktionen, ohne DOM – getestet in tests/body.test.mjs.
// Grundsatz: Zwischenziele und Trends rechnen mit dem gleitenden 7-Tage-Schnitt, nie mit einem einzelnen Tageswert –
// so zählt kein „Glückstag“ auf der Waage, und ein schlechter Tag wirft niemanden zurück.
import { diffDays, addDays, toKey } from './dates.js';

/** Messarten mit Einheit und Plausibilitätsgrenzen. src/status je Eintrag: Herkunft und Art des Werts. */
export const BODY_KINDS = {
  weight: { label: 'Gewicht', unit: 'kg', step: 0.1, min: 30, max: 350 },
  waist: { label: 'Bauchumfang', unit: 'cm', step: 0.5, min: 40, max: 250 },
  hip: { label: 'Hüftumfang', unit: 'cm', step: 0.5, min: 40, max: 250 },
  fat: { label: 'Körperfett', unit: '%', step: 0.1, min: 3, max: 70 },
  muscle: { label: 'Muskelmasse', unit: 'kg', step: 0.1, min: 10, max: 150 },
};

export const SOURCE_LABEL = { manual: 'Manuell erfasst', import: 'Importiert', ocr: 'Aus Bild erkannt', calc: 'Berechnet', estimate: 'Geschätzt' };

/** Prüft einen Eingabewert; gibt eine Fehlermeldung oder '' zurück. */
export function validate(kind, value) {
  const k = BODY_KINDS[kind];
  if (!k) return 'Unbekannte Messart';
  if (!Number.isFinite(value)) return 'Bitte eine Zahl eingeben';
  if (value < k.min || value > k.max) return `${k.label} muss zwischen ${k.min} und ${k.max} ${k.unit} liegen`;
  return '';
}

const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
/** Zahl mit deutschem Komma für Texte. */
const de = (v, d = 1) => round(v, d).toLocaleString('de-DE', { maximumFractionDigits: d });

/** Je Messpunkt der Schnitt aller Werte der letzten `days` Kalendertage (inkl. heute). */
export function movingAvg(entries, days = 7) {
  return entries.map((e) => {
    const win = entries.filter((q) => q.date <= e.date && diffDays(e.date, q.date) < days);
    return { ...e, avg: round(win.reduce((t, q) => t + q.value, 0) / win.length, 2), n: win.length };
  });
}

/** Aktueller Stand: letzter Wert, 7-Tage-Schnitt (nur wenn der letzte Wert höchstens 7 Tage alt ist). */
export function current(entries, today = toKey()) {
  if (!entries.length) return null;
  const last = entries.at(-1);
  const age = diffDays(today, last.date);
  const avg = movingAvg(entries).at(-1);
  return { value: last.value, date: last.date, age, avg: age <= 7 ? avg.avg : null, n: avg.n };
}

/**
 * Trend in kg pro Woche: lineare Regression über die 7-Tage-Schnitte der letzten `days` Tage.
 * Erst ab 4 Messungen über mindestens 10 Tage – sonst null (zu wenig Daten, nichts erfinden).
 */
export function weeklyTrend(entries, today = toKey(), days = 28) {
  const from = addDays(today, -days);
  const pts = movingAvg(entries).filter((e) => e.date > from && e.date <= today);
  if (pts.length < 4 || diffDays(pts.at(-1).date, pts[0].date) < 10) return null;
  const xs = pts.map((e) => diffDays(e.date, pts[0].date));
  const ys = pts.map((e) => e.avg);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
  return den ? round((num / den) * 7, 2) : null;
}

/**
 * Einordnung des Wochentrends. Empfohlener Bereich für nachhaltiges Abnehmen: etwa 0,25–1 % des Körpergewichts pro Woche.
 * Schneller wird nicht gefeiert, sondern sachlich angesprochen (kein Anreiz für Crash-Diäten).
 */
export function trendNote(trend, weight) {
  if (trend == null || !weight) return { tone: 'unknown', text: 'Für einen Trend braucht es mindestens 4 Messungen über 10 Tage.' };
  const pct = (-trend / weight) * 100;
  if (pct > 1) return { tone: 'warn', text: `Du verlierst gerade mehr als 1 % pro Woche (${de(pct)} %). Das ist schneller als für nachhaltiges Abnehmen empfohlen – achte auf genug Essen, Eiweiß und Schlaf. Bei anhaltend schneller Abnahme ohne Absicht bitte ärztlich abklären.` };
  if (pct >= 0.25) return { tone: 'ok', text: `Gleichmäßiger Abwärtstrend (${de(pct)} % pro Woche) – im nachhaltigen Bereich.` };
  if (pct > -0.25) return { tone: 'flat', text: 'Dein Gewicht ist zurzeit stabil. Ob das passt, hängt von deinem Ziel ab – ein paar Wochen Plateau sind normal.' };
  return { tone: 'up', text: `Leicht steigender Trend (+${de(-pct)} % pro Woche). Kein Grund zur Sorge – schau in Ruhe, was sich in den letzten Wochen geändert hat.` };
}

/** Monatsübersicht: Schnitt, Spanne, Anzahl, Veränderung zum Vormonat (Schnitt gegen Schnitt). */
export function monthly(entries) {
  const m = new Map();
  for (const e of entries) {
    const k = e.date.slice(0, 7);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(e.value);
  }
  const out = [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, vals]) => ({
    month, n: vals.length, avg: round(vals.reduce((a, b) => a + b, 0) / vals.length), min: Math.min(...vals), max: Math.max(...vals),
  }));
  out.forEach((r, i) => { r.change = i ? round(r.avg - out[i - 1].avg) : null; });
  return out;
}

/** Fortschritt zum Ziel in Prozent (0–100) – Start = erster Eintrag, Stand = 7-Tage-Schnitt. */
export function goalProgress(entries, target, today = toKey()) {
  if (!entries.length || !target) return null;
  const start = entries[0].value;
  const cur = current(entries, today);
  const now = cur?.avg ?? cur?.value;
  if (start === target) return { pct: 100, start, now, left: round(now - target) };
  const pct = Math.max(0, Math.min(100, ((start - now) / (start - target)) * 100));
  return { pct: Math.round(pct), start, now, left: round(now - target) };
}

/**
 * Zwischenziele (vom User gesetzt) mit Status. Erreicht, sobald der 7-Tage-Schnitt das Ziel erreicht –
 * das Datum wird in body.reached festgehalten und bleibt erreicht, auch wenn das Gewicht wieder schwankt.
 * Gibt die neu erreichten Ziele zurück.
 */
export function updateMilestones(body, entries) {
  const goals = [...(body.milestones || [])];
  if (body.target && !goals.includes(body.target)) goals.push(body.target);
  body.reached ||= {};
  if (!entries.length) return [];
  const start = entries[0].value;
  const fresh = [];
  const avgs = movingAvg(entries);
  for (const g of goals) {
    if (body.reached[g]) continue;
    const down = g < start;
    const hit = avgs.find((e) => e.n >= 3 && (down ? e.avg <= g : e.avg >= g));
    if (hit) { body.reached[g] = hit.date; fresh.push(g); }
  }
  return fresh;
}

/** Zwischenziele sortiert in Richtung des Ziels, mit Status – für die Anzeige. */
export function milestoneList(body, entries) {
  const start = entries[0]?.value;
  const goals = [...new Set([...(body.milestones || []), ...(body.target ? [body.target] : [])])];
  const down = start == null || !body.target || body.target < start;
  return goals.sort((a, b) => (down ? b - a : a - b)).map((kg) => ({ kg, final: kg === body.target, reached: body.reached?.[kg] || null }));
}

/** Vorschläge für Zwischenziele: volle 5-kg-Schritte unter dem Startgewicht bis zum Ziel (nur Vorschläge, der User entscheidet). */
export function suggestMilestones(start, target) {
  if (!start) return [];
  const out = [];
  const lo = target || start - 15;
  for (let g = Math.floor((start - 0.01) / 5) * 5; g > lo && out.length < 4; g -= 5) out.push(g);
  return out;
}

/** Zeitraum-Filter für Diagramme. */
export function inRange(entries, range, today = toKey()) {
  const days = { '30': 30, '90': 90, '365': 365 }[range];
  if (!days) return entries;
  const from = addDays(today, -days);
  return entries.filter((e) => e.date > from);
}
