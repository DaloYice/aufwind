// Trainingskalender (ab v0.19.0): reine Funktionen ohne DOM – getestet in tests/calendar.test.mjs.
// Daten: p.cal = { days: {datum: {status, note, at}}, plan: {datum: {type, why, from?, at}}, time: {datum: {min, at}}, events: [...] }
//  - days.status: 'urlaub' | 'krank' | 'frei' | null (null = zurückgesetzt, bleibt für den Abgleich stehen)
//  - plan: vom User verschobene/getauschte/gewählte Tagesart; der Coach (road.plannedType) richtet sich danach
//  - events: eigene Einheiten und persönliche Termine, optional wöchentlich wiederkehrend
import { addDays, diffDays, fromKey, toKey } from './dates.js';
import { now, alive } from './records.js';
import { TYPES, ROAD_SLOT, plannedType, basePlannedType, daysToRace } from './road.js';
import { SPORT_TYPE } from './importers.js';

export const STATUS = { urlaub: 'Urlaub', krank: 'Krank', frei: 'Trainingsfrei' };
export const STATE_LABEL = {
  geplant: 'Geplant', absolviert: 'Absolviert', angepasst: 'Angepasst', ausgelassen: 'Ausgelassen', regeneration: 'Regeneration',
  ruhe: 'Ruhetag', krank: 'Krank', urlaub: 'Urlaub', frei: 'Trainingsfrei', wettkampf: 'Wettkampf', offen: 'Offen',
};
export const DOW = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const ICS_DOW = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const rid = () => Math.random().toString(36).slice(2, 10);
export const dow = (date) => (fromKey(date).getDay() + 6) % 7;

export const emptyCal = () => ({ days: {}, plan: {}, time: {}, events: [] });
export const statusOf = (p, date) => p.cal?.days?.[date]?.status || null;

/** Status setzen oder zurücksetzen (null). */
export function setStatus(p, date, status, note = '') {
  p.cal.days[date] = { status: status || null, ...(note ? { note } : {}), at: now() };
}
/** Status für einen Zeitraum (z. B. Urlaub). */
export function setStatusRange(p, from, to, status) {
  for (let d = from; d <= to; d = addDays(d, 1)) setStatus(p, d, status);
}

const REST_TYPES = new Set(['ruhe', 'regen', 'mobil']);

/**
 * Prüft eine Woche (Mo–So) nach den Plan-Regeln. Gibt Warnungen zurück (leer = in Ordnung):
 * nie zwei Lauftage hintereinander, kein Kraftzirkel zwei Tage hintereinander, mindestens ein Ruhe- oder Regenerationstag.
 */
export function checkWeek(p, monday) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const types = days.map((d) => plannedType(p, d));
  const warn = [];
  for (let i = 1; i < 7; i++) {
    if (types[i] === 'lauf' && types[i - 1] === 'lauf') warn.push(`${DOW[i - 1]} und ${DOW[i]}: zwei Lauftage hintereinander – Wade und Sehnen brauchen einen Tag Pause dazwischen.`);
    if (types[i] === 'kraft' && types[i - 1] === 'kraft') warn.push(`${DOW[i - 1]} und ${DOW[i]}: zweimal Kraftzirkel hintereinander – die Muskeln erholen sich besser mit einem Tag dazwischen.`);
  }
  if (!types.some((t) => REST_TYPES.has(t))) warn.push('Diese Woche hat keinen Ruhe- oder Regenerationstag mehr.');
  return warn;
}

/**
 * Einheit eines Tages auf einen anderen legen: die beiden Tage tauschen ihre Art (so bleibt die Woche vollständig).
 * Nicht möglich für Wettkampf, Tag vor dem Wettkampf und vergangene Tage. Gibt { ok, error, warnings }.
 */
export function moveDay(p, from, to, today = toKey()) {
  if (from === to) return { ok: false, error: 'Das ist derselbe Tag.' };
  if (from < today || to < today) return { ok: false, error: 'Vergangene Tage lassen sich nicht mehr verschieben.' };
  for (const d of [from, to]) {
    const dr = daysToRace(p, d);
    if (dr === 0 || dr === 1) return { ok: false, error: 'Der Wettkampftag und der Tag davor bleiben fest.' };
    if (statusOf(p, d) === 'krank' || statusOf(p, d) === 'frei') return { ok: false, error: `Am ${fromKey(d).toLocaleDateString('de-DE', { weekday: 'long' })} ist ${STATUS[statusOf(p, d)].toLowerCase()} eingetragen.` };
  }
  const a = plannedType(p, from), b = plannedType(p, to);
  const at = now();
  p.cal.plan[to] = { type: a, why: 'move', from, at };
  p.cal.plan[from] = { type: b, why: 'move', from: to, at };
  const weeks = [...new Set([from, to].map((d) => addDays(d, -dow(d))))];
  return { ok: true, warnings: weeks.flatMap((m) => checkWeek(p, m)) };
}

/** Tagesart für einen Tag selbst festlegen (Alternative oder bearbeitet). type null = zurück zum Plan. */
export function setDayType(p, date, type, why = 'alt') {
  p.cal.plan[date] = type ? { type, why, at: now() } : { type: null, why: 'reset', at: now() };
}

/**
 * Alternativen für einen Tag – nur, was zur Absicht des Tages passt und Rücken/Wade nicht mehr belastet:
 * Ausdauer ↔ Ausdauer (Laufen nur, wenn es ohnehin Lauftag ist), Kraft → Mobilität, immer Regeneration und Ruhetag.
 */
export function alternatives(p, date) {
  const t = plannedType(p, date);
  if (t === 'wettkampf') return [];
  const rolle = !!p.road.gear?.rolle;
  const endurance = [...(rolle ? ['rad'] : []), 'zuegig', 'gehen'];
  let list;
  if (t === 'lauf') list = [...endurance];
  else if (['rad', 'zuegig', 'gehen'].includes(t)) list = endurance.filter((x) => x !== t);
  else if (t === 'kraft') list = ['mobil'];
  else list = [];
  return [...new Set([...list, 'regen', 'mobil', 'ruhe'])].filter((x) => x !== t);
}

/** Verfügbare Zeit für einen Tag (5–60 Min) oder null = nach Plan. */
export function setTime(p, date, min) {
  p.cal.time[date] = { min: min ? Math.max(5, Math.min(60, Math.round(min))) : null, at: now() };
}

// ---------- Eigene Einheiten und Termine ----------
/**
 * Eigener Eintrag. kind: 'training' | 'termin'. repeat: { dows: [0..6], until?: 'YYYY-MM-DD' } (wöchentlich) oder null.
 * Wiederkehrende Einträge gelten ab date; einzelne Termine lassen sich auslassen (skip).
 */
export function newEvent({ date, title, kind = 'training', type = null, time = '', minutes = null, note = '', repeat = null }) {
  return {
    id: `v${rid()}`, date, title: String(title || '').trim() || (kind === 'termin' ? 'Termin' : 'Training'), kind,
    type: kind === 'training' && TYPES[type] ? type : null, time: /^\d{2}:\d{2}$/.test(time) ? time : '', minutes: minutes > 0 ? Math.round(minutes) : null,
    note: String(note || '').trim(), repeat: repeat?.dows?.length ? { dows: [...new Set(repeat.dows)].sort(), ...(repeat.until ? { until: repeat.until } : {}) } : null,
    skip: [], at: now(),
  };
}
export function validateEvent(e) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) return 'Bitte ein Datum wählen';
  if (e.repeat?.until && e.repeat.until < e.date) return 'Das Ende der Wiederholung liegt vor dem Start';
  if (e.minutes != null && (e.minutes < 1 || e.minutes > 600)) return 'Dauer bitte zwischen 1 und 600 Minuten';
  return '';
}
const occurs = (e, date) => {
  if ((e.skip || []).includes(date)) return false;
  if (!e.repeat) return e.date === date;
  return date >= e.date && (!e.repeat.until || date <= e.repeat.until) && e.repeat.dows.includes(dow(date));
};
export const eventsOn = (p, date) => (p.cal?.events || []).filter((e) => occurs(e, date)).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));

// ---------- Zustand eines Tages ----------
const roadDone = (p, date) => (p.sessions || []).filter((s) => s.date === date && s.slot === ROAD_SLOT);
const anyDone = (p, date) => (p.sessions || []).filter((s) => s.date === date);

/**
 * Was war bzw. ist an einem Tag? Für Kalender und Statistik.
 * state: absolviert | angepasst | ausgelassen | geplant | offen | regeneration | ruhe | krank | urlaub | frei | wettkampf
 * „angepasst“: durchgeführt, aber anders als im Phasenplan (anderer Typ, verschoben, Teil-Einheit, angepasst ans Befinden).
 */
export function dayInfo(p, date, today = toKey()) {
  const status = statusOf(p, date);
  const sessions = anyDone(p, date);
  const events = eventsOn(p, date);
  const minutes = Math.round(sessions.reduce((t, s) => t + (s.durationSec || 0), 0) / 60);
  const roadOn = !!p.road?.active && (!p.road.startedAt || date >= p.road.startedAt) && date <= p.road.raceDate; // nur im Planzeitraum
  const type = roadOn ? plannedType(p, date) : null;
  const base = roadOn ? basePlannedType(p, date) : null;
  const ov = p.cal?.plan?.[date];
  const changed = roadOn && (type !== base || (ov?.type && ov.why !== 'reset'));
  const rd = roadDone(p, date);
  // Importierte Aktivität der passenden Art (z. B. Rolle am Rad-Tag) zählt wie die geplante Einheit
  const full = rd.find((s) => !s.partial) || (type && sessions.find((s) => (s.slot === 'import' || s.slot === 'lauftimer') && (SPORT_TYPE[s.sport] === type || (type === 'zuegig' && s.sport === 'gehen'))));
  let state;
  if (type === 'wettkampf') state = 'wettkampf';
  else if (status === 'krank') state = 'krank';
  else if (full) state = changed || (full.type && full.type !== type) || full.adjusted ? 'angepasst' : 'absolviert';
  else if (rd.length) state = 'angepasst';
  else if (status === 'urlaub' || status === 'frei') state = sessions.length ? 'absolviert' : status;
  else if (!roadOn) state = sessions.length ? 'absolviert' : date < today ? null : 'offen';
  else if (type === 'ruhe') state = sessions.length ? 'absolviert' : 'ruhe';
  else if (REST_TYPES.has(type)) state = date < today ? (sessions.length ? 'absolviert' : 'ausgelassen') : 'regeneration';
  else state = date < today ? (sessions.length ? 'angepasst' : 'ausgelassen') : 'geplant';
  return { date, status, type, base, changed, state, sessions, events, minutes, today: date === today, past: date < today };
}

/** Monatsraster (Wochen ab Montag; Tage außerhalb des Monats sind null). month: 0–11. */
export function monthGrid(year, month) {
  const first = toKey(new Date(year, month, 1));
  const n = new Date(year, month + 1, 0).getDate();
  const cells = [...Array(dow(first)).fill(null), ...Array.from({ length: n }, (_, i) => addDays(first, i))];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

/** Jahresübersicht: je Monat Minuten, Tage mit Training, ausgelassene, kranke Tage. */
export function yearSummary(p, year, today = toKey()) {
  return Array.from({ length: 12 }, (_, m) => {
    const days = monthGrid(year, m).flat().filter(Boolean);
    const info = days.map((d) => (d <= today ? dayInfo(p, d, today) : null)).filter(Boolean);
    return {
      month: m, days: days.length,
      minutes: info.reduce((t, x) => t + x.minutes, 0),
      active: info.filter((x) => x.sessions.length).length,
      skipped: info.filter((x) => x.state === 'ausgelassen').length,
      sick: info.filter((x) => x.state === 'krank').length,
      perDay: days.map((d) => ({ date: d, minutes: d <= today ? Math.round(anyDone(p, d).reduce((t, s) => t + (s.durationSec || 0), 0) / 60) : null })),
    };
  });
}

// ---------- ICS-Export ----------
const icsEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (d) => d.replace(/-/g, '');
/** Zeilen über 75 Zeichen umbrechen (RFC 5545). */
// Umlaute zählen doppelt – mit 60 Zeichen je Stück bleibt jede Zeile sicher unter 75 Byte.
const fold = (line) => {
  if (line.length <= 60) return line;
  const out = [line.slice(0, 60)];
  for (let i = 60; i < line.length; i += 59) out.push(' ' + line.slice(i, i + 59));
  return out.join('\r\n');
};

/**
 * Kalender als ICS-Text: geplante Road-Einheiten (ganztägig), Urlaub/krank/frei, eigene Einheiten und Termine (mit RRULE).
 * Nur lokal erzeugt und als Datei heruntergeladen – nichts wird übertragen.
 */
export function toICS(p, from, to, stamp = new Date()) {
  const dt = stamp.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const ev = [];
  const all = (uid, date, summary, desc = '') => ev.push(['BEGIN:VEVENT', `UID:${uid}@aufwind`, `DTSTAMP:${dt}`, `DTSTART;VALUE=DATE:${icsDate(date)}`, `DTEND;VALUE=DATE:${icsDate(addDays(date, 1))}`,
    `SUMMARY:${icsEsc(summary)}`, ...(desc ? [`DESCRIPTION:${icsEsc(desc)}`] : []), 'TRANSP:TRANSPARENT', 'END:VEVENT']);
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const st = statusOf(p, d);
    if (st) all(`status-${d}`, d, `Aufwind: ${STATUS[st]}`);
    if (p.road?.active) {
      const t = plannedType(p, d);
      if (t !== 'ruhe') all(`road-${d}`, d, `Aufwind: ${TYPES[t].title}`, `${TYPES[t].desc}${p.cal?.plan?.[d]?.type ? ' (im Kalender geändert)' : ''}`);
    }
  }
  for (const e of p.cal?.events || []) {
    if (!e.repeat && (e.date < from || e.date > to)) continue;
    const start = e.time ? `DTSTART:${icsDate(e.date)}T${e.time.replace(':', '')}00` : `DTSTART;VALUE=DATE:${icsDate(e.date)}`;
    const end = e.time ? (() => { const [h, m] = e.time.split(':').map(Number); const t = h * 60 + m + (e.minutes || 60); const d2 = addDays(e.date, Math.floor(t / 1440)); const r = t % 1440; return `DTEND:${icsDate(d2)}T${String(Math.floor(r / 60)).padStart(2, '0')}${String(r % 60).padStart(2, '0')}00`; })() : `DTEND;VALUE=DATE:${icsDate(addDays(e.date, 1))}`;
    ev.push(['BEGIN:VEVENT', `UID:${e.id}@aufwind`, `DTSTAMP:${dt}`, start, end, `SUMMARY:${icsEsc(e.title)}`,
      ...(e.note ? [`DESCRIPTION:${icsEsc(e.note)}`] : []),
      ...(e.repeat ? [`RRULE:FREQ=WEEKLY;BYDAY=${e.repeat.dows.map((i) => ICS_DOW[i]).join(',')}${e.repeat.until ? `;UNTIL=${icsDate(e.repeat.until)}` : ''}`] : []),
      ...((e.skip || []).length ? [`EXDATE${e.time ? '' : ';VALUE=DATE'}:${e.skip.map((s) => icsDate(s) + (e.time ? `T${e.time.replace(':', '')}00` : '')).join(',')}`] : []),
      'END:VEVENT']);
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Aufwind//Trainingskalender//DE', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Aufwind Training', ...ev.flat(), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

// ---------- Geräte-Abgleich ----------
/** Je Tag gewinnt der jüngere Eintrag (auch Zurücksetzen), Termine nach ID mit Löschmerker `ev:`. */
export function mergeCal(newer, older, removedAt = {}) {
  if (!newer && !older) return null;
  const a = newer || emptyCal(), b = older || emptyCal();
  const byDate = (x = {}, y = {}) => {
    const out = { ...y };
    for (const [k, v] of Object.entries(x)) if (!out[k] || (v.at || '') >= (out[k].at || '')) out[k] = v;
    return out;
  };
  const m = new Map();
  for (const e of [...(b.events || []), ...(a.events || [])]) { const cur = m.get(e.id); if (!cur || (e.at || '') >= (cur.at || '')) m.set(e.id, e); }
  return { days: byDate(a.days, b.days), plan: byDate(a.plan, b.plan), time: byDate(a.time, b.time), events: [...m.values()].filter((e) => alive(removedAt, `ev:${e.id}`, e.at)) };
}

/** Kurztext, was der Coach aus dem Kalender macht (für die Heute-Seite). */
export function coachNote(p, date) {
  const st = statusOf(p, date);
  if (st === 'urlaub') return 'Urlaub: Training ist freiwillig. Wenn du Lust hast, passt die geplante Einheit – sonst genieß die Pause.';
  const ov = p.cal?.plan?.[date];
  if (ov?.type && ov.why === 'move') return `Aus dem Kalender: heute ${TYPES[ov.type].title} (getauscht mit ${fromKey(ov.from).toLocaleDateString('de-DE', { weekday: 'long' })}).`;
  if (ov?.type && ov.why === 'alt') return `Von dir gewählt: heute ${TYPES[ov.type].title} statt ${TYPES[basePlannedType(p, date)].title}.`;
  const prev = statusOf(p, addDays(date, -1));
  if (prev === 'krank') return 'Gestern warst du krank eingetragen – heute geht es behutsam wieder los.';
  return '';
}

export const weeksBetween = (a, b) => Math.ceil((diffDays(b, a) + 1) / 7);
