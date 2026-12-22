// Erinnerungen (§26, ab v0.24.0): reine Logik ohne Abhängigkeiten – genutzt von der App (Erinnerung bei geöffneter App)
// und vom Push-Worker (push/schedule.js). Übertragen werden nur Art, Uhrzeit, Tage bzw. Wochentage – keine Gesundheitswerte.
//
// Einstellung je Profil: p.notify = {
//   off: false,                                  // alle Erinnerungen dieses Profils aus (auch Morgen/Abend)
//   quiet: { from: '22:00', to: '07:00' } | null, // Ruhezeit: keine Erinnerung in diesem Zeitraum
//   training: { on, at }, weight: { on, at, w: [0..6] }, checkin: { on, at }, water: { on, from, to, every },
//   regen: { on, at }, weekly: { on, at }, race: { on, at },
// }
// Eintrag fürs Senden: { k, s, at, d?: ['YYYY-MM-DD'], w?: [0..6 (Mo=0)], n? } – ohne d und w: täglich.

export const KINDS = {
  training: { label: 'Geplantes Training', hint: 'An Tagen mit geplanter Einheit (Road to 5K oder eigener Kalendereintrag).', at: '17:00', done: true },
  weight: { label: 'Gewicht erfassen', hint: 'An den gewählten Wochentagen, wenn noch kein Wert eingetragen ist.', at: '07:15', done: true },
  checkin: { label: 'Tagesform erfassen', hint: 'Täglich, wenn noch kein Check-in gemacht ist.', at: '07:30', done: true },
  water: { label: 'Trinken', hint: 'Zwischen den Uhrzeiten im gewählten Abstand.', at: '10:00', done: false },
  regen: { label: 'Regeneration', hint: 'An Ruhe- und Regenerationstagen des Plans – Ruhetage gehören dazu.', at: '18:00', done: false },
  weekly: { label: 'Wochenbericht', hint: 'Montags: Rückblick auf die letzte Woche.', at: '09:00', done: false },
  race: { label: 'Bevorstehender Wettkampf', hint: '7 Tage und 1 Tag vor dem Wettkampftermin.', at: '18:00', done: false },
};
export const DOW_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const HORIZON = 21; // Tage, für die Termine (Training, Ruhe, Wettkampf) im Voraus übertragen werden

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const toMin = (hm) => (HM.test(hm || '') ? Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) : null);
const fromMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const addDays = (k, n) => { const [y, m, d] = k.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); };
export const dowOf = (k) => { const [y, m, d] = k.split('-').map(Number); return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; };

/** Liegt die Minute (seit Mitternacht) in der Ruhezeit? Ruhezeit über Mitternacht (22:00–07:00) wird unterstützt. */
export function inQuiet(min, quiet) {
  if (min == null) return false;
  const a = toMin(quiet?.from), b = toMin(quiet?.to);
  if (a == null || b == null || a === b) return false;
  return a < b ? min >= a && min < b : min >= a || min < b;
}

export function defaults() {
  const out = { off: false, quiet: { from: '22:00', to: '07:00' } };
  for (const [k, v] of Object.entries(KINDS)) out[k] = { on: false, at: v.at };
  out.weight.w = [0, 3]; // Mo und Do
  out.water = { on: false, from: '09:00', to: '19:00', every: 2 };
  return out;
}

/** Trinkzeiten: von–bis im Abstand von every Stunden (höchstens 10). */
export function waterTimes(w) {
  const a = toMin(w?.from), b = toMin(w?.to), e = Math.max(1, Math.min(6, Number(w?.every) || 2)) * 60;
  if (a == null || b == null || b <= a) return [];
  const out = [];
  for (let m = a; m <= b && out.length < 10; m += e) out.push(fromMin(m));
  return out;
}

/**
 * Einträge eines Profils für die nächsten HORIZON Tage.
 * plan(date) → 'training' | 'rest' | null (aus Road-Plan, Kalenderstatus und eigenen Terminen – liefert die App).
 * raceDate: 'YYYY-MM-DD' | null.
 */
export function entriesFor(n, today, { plan = () => null, raceDate = null } = {}) {
  if (!n || n.off) return [];
  const out = [];
  const days = Array.from({ length: HORIZON }, (_, i) => addDays(today, i));
  const at = (k) => (HM.test(n[k]?.at || '') ? n[k].at : KINDS[k].at);
  if (n.training?.on) { const d = days.filter((x) => plan(x) === 'training'); if (d.length) out.push({ k: 'training', s: 'training', at: at('training'), d }); }
  if (n.regen?.on) { const d = days.filter((x) => plan(x) === 'rest'); if (d.length) out.push({ k: 'regen', s: 'regen', at: at('regen'), d }); }
  if (n.weight?.on) { const w = [...new Set((n.weight.w || []).filter((x) => x >= 0 && x <= 6))].sort(); if (w.length) out.push({ k: 'weight', s: 'weight', at: at('weight'), ...(w.length < 7 ? { w } : {}) }); }
  if (n.checkin?.on) out.push({ k: 'checkin', s: 'checkin', at: at('checkin') });
  if (n.water?.on) for (const t of waterTimes(n.water)) out.push({ k: 'water', s: `water${t.replace(':', '')}`, at: t });
  if (n.weekly?.on) out.push({ k: 'weekly', s: 'weekly', at: at('weekly'), w: [0] });
  if (n.race?.on && raceDate && DATE.test(raceDate)) {
    for (const before of [7, 1]) { const d = addDays(raceDate, -before); if (d >= today) out.push({ k: 'race', s: `race${before}`, at: at('race'), d: [d], n: before }); }
  }
  return out.filter((e) => !inQuiet(toMin(e.at), n.quiet));
}

/** Prüft übertragene Einträge (Server). Gibt die bereinigte Liste oder null zurück. */
export function cleanEntries(list) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > 24) return null;
  const out = [];
  for (const e of list) {
    if (!e || !KINDS[e.k] || typeof e.s !== 'string' || !/^[a-z0-9]{3,16}$/.test(e.s) || !HM.test(e.at || '')) return null;
    const x = { k: e.k, s: e.s, at: e.at };
    if (e.d != null) { if (!Array.isArray(e.d) || e.d.length > 31 || !e.d.every((d) => DATE.test(d))) return null; x.d = e.d; }
    if (e.w != null) { if (!Array.isArray(e.w) || e.w.length > 7 || !e.w.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return null; x.w = e.w; }
    if (e.n != null) { if (!Number.isInteger(e.n) || e.n < 1 || e.n > 60) return null; x.n = e.n; }
    out.push(x);
  }
  return out;
}
export function cleanQuiet(q) {
  if (q == null) return null;
  return HM.test(q.from || '') && HM.test(q.to || '') ? { from: q.from, to: q.to } : undefined;
}

/** Ist ein Eintrag an diesem Tag fällig? */
export const dueOn = (e, date) => (e.d ? e.d.includes(date) : e.w ? e.w.includes(dowOf(date)) : true);

/** Fällige Einträge zu (date, minutes): ab der Uhrzeit bis window Minuten danach, nie in der Ruhezeit. */
export function dueEntries(entries, date, minutes, quiet, window = 60) {
  return (entries || []).filter((e) => {
    const at = toMin(e.at);
    if (at == null || !dueOn(e, date) || inQuiet(at, quiet)) return false;
    const diff = minutes - at;
    return diff >= 0 && diff < window;
  });
}

/** Text der Benachrichtigung – ohne Gesundheitswerte. */
export function payloadFor(e, name = '') {
  const who = name ? `${name}, ` : '';
  const T = {
    training: [`${who}heute steht Training an`, 'Dein Plan für heute wartet. Fühlst du dich nicht gut, passt der Check-in die Einheit an.', './#/heute'],
    weight: ['Gewicht eintragen', 'Am besten morgens nach dem Aufstehen – für einen ruhigen 7-Tage-Schnitt.', './#/koerper'],
    checkin: ['Wie geht es dir heute?', 'Kurzer Check-in zu Schlaf, Energie und Beschwerden – der Plan richtet sich danach.', './#/heute'],
    water: ['Trinken nicht vergessen', 'Ein Glas Wasser zwischendurch.', './#/ernaehrung'],
    regen: ['Heute ist Regeneration', 'Ruhetage gehören zum Plan: locker bewegen, dehnen, gut schlafen.', './#/heute'],
    weekly: ['Dein Wochenbericht', 'Rückblick auf die letzte Woche mit Empfehlungen für die neue.', './#/statistik/berichte'],
    race: [`Noch ${e.n || ''} ${e.n === 1 ? 'Tag' : 'Tage'} bis zum Wettkampf`, e.n === 1 ? 'Morgen ist es so weit. Heute locker bleiben und gut schlafen.' : 'Die letzte Woche: nichts Neues ausprobieren, Umfang eher senken.', './#/kalender'],
  }[e.k] || ['Aufwind', '', './#/heute'];
  return { title: T[0], body: T[1], url: T[2], tag: `aufwind-${e.s}` };
}
