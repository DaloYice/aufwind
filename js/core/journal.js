// Trainingstagebuch und Beschwerden (ab v0.22.0). Nur Rechnen, kein DOM.
// Grundsatz: keine Diagnosen. Auffälligkeiten werden beschrieben, und bei Auffälligem wird eine Abklärung empfohlen.
import { addDays, diffDays, toKey } from './dates.js';
import { EX_MUSCLES, SPORT_MUSCLES, MUSCLES } from '../data/muscles.js';

const now = () => new Date().toISOString();
const rid = (pre) => `${pre}${Math.random().toString(36).slice(2, 10)}`;

// ---------- Körperregionen der Beschwerdekarte ----------
/**
 * id → Bezeichnung, Ansicht, Seite und grobe Region (wie im Check-in, steuert den Plan).
 * Vorderansicht: links im Bild = rechte Körperseite. Rückansicht: links im Bild = linke Körperseite.
 */
const R = (label, view, coarse, side = null) => ({ label, view, coarse, side });
export const REGIONS = {
  kopf: R('Kopf', 'front', null), brust: R('Brust', 'front', null), bauch: R('Bauch', 'front', null),
  schulter_r: R('Schulter', 'front', 'schulter', 'r'), schulter_l: R('Schulter', 'front', 'schulter', 'l'),
  oberarm_r: R('Oberarm', 'front', null, 'r'), oberarm_l: R('Oberarm', 'front', null, 'l'),
  handgelenk_r: R('Handgelenk / Unterarm', 'front', 'handgelenk', 'r'), handgelenk_l: R('Handgelenk / Unterarm', 'front', 'handgelenk', 'l'),
  leiste_r: R('Hüfte / Leiste', 'front', 'huefte', 'r'), leiste_l: R('Hüfte / Leiste', 'front', 'huefte', 'l'),
  oberschenkel_r: R('Oberschenkel vorne', 'front', null, 'r'), oberschenkel_l: R('Oberschenkel vorne', 'front', null, 'l'),
  knie_r: R('Knie', 'front', 'knie', 'r'), knie_l: R('Knie', 'front', 'knie', 'l'),
  schienbein_r: R('Schienbein', 'front', 'fuss', 'r'), schienbein_l: R('Schienbein', 'front', 'fuss', 'l'),
  sprunggelenk_r: R('Sprunggelenk / Fuß', 'front', 'fuss', 'r'), sprunggelenk_l: R('Sprunggelenk / Fuß', 'front', 'fuss', 'l'),
  nacken: R('Nacken', 'back', null), bws: R('Oberer Rücken', 'back', 'ruecken'), lws: R('Unterer Rücken', 'back', 'ruecken'),
  schulterblatt_l: R('Schulter hinten', 'back', 'schulter', 'l'), schulterblatt_r: R('Schulter hinten', 'back', 'schulter', 'r'),
  gesaess_l: R('Gesäß', 'back', 'huefte', 'l'), gesaess_r: R('Gesäß', 'back', 'huefte', 'r'),
  oberschenkel_h_l: R('Oberschenkel hinten', 'back', null, 'l'), oberschenkel_h_r: R('Oberschenkel hinten', 'back', null, 'r'),
  kniekehle_l: R('Kniekehle', 'back', 'knie', 'l'), kniekehle_r: R('Kniekehle', 'back', 'knie', 'r'),
  wade_l: R('Wade', 'back', 'wade', 'l'), wade_r: R('Wade', 'back', 'wade', 'r'),
  achilles_l: R('Achillessehne / Ferse', 'back', 'wade', 'l'), achilles_r: R('Achillessehne / Ferse', 'back', 'wade', 'r'),
};
export const regionLabel = (id) => { const r = REGIONS[id]; return r ? `${r.label}${r.side ? (r.side === 'l' ? ' links' : ' rechts') : ''}` : id; };
/** Grobe Regionen (Check-in, Einheit) → eine Kartenregion für Anzeige und Muster. */
const COARSE_FINE = { ruecken: 'lws', wade: 'wade', knie: 'knie', huefte: 'leiste', schulter: 'schulter', handgelenk: 'handgelenk', fuss: 'sprunggelenk' };
export const COARSE_LABEL = { ruecken: 'Rücken', wade: 'Wade', knie: 'Knie', huefte: 'Hüfte', schulter: 'Schulter', handgelenk: 'Handgelenk', fuss: 'Fuß / Sprunggelenk', andere: 'Andere Stelle' };

export const WHEN = { vor: 'Vor dem Training', waehrend: 'Während des Trainings', nach: 'Nach dem Training', alltag: 'Im Alltag / ohne Training' };
export const DURATION = { kurz: 'Ein paar Minuten', stunden: 'Einige Stunden', tag: 'Etwa einen Tag', tage: 'Mehrere Tage', anhaltend: 'Hält an' };
export const INTENSITY_LABEL = (n) => (n <= 0 ? 'keine' : n <= 3 ? 'leicht' : n <= 6 ? 'mittel' : n <= 8 ? 'stark' : 'sehr stark');

/** Neue Beschwerde. intensity 0–10 (0 = abgeklungen, als Verlaufspunkt). */
export function newPain({ date = toKey(), region, intensity, time = '', duration = '', when = '', note = '', sessionId = '' }) {
  return { id: rid('pn'), date, region, intensity: Math.max(0, Math.min(10, Math.round(Number(intensity) || 0))), ...(time ? { time } : {}),
    ...(duration ? { duration } : {}), ...(when ? { when } : {}), ...(note ? { note: String(note).trim().slice(0, 300) } : {}), ...(sessionId ? { sessionId } : {}), at: now() };
}
export function validatePain(e) {
  const err = [];
  if (!REGIONS[e.region]) err.push('Bitte eine Körperregion wählen.');
  if (!(e.intensity >= 0 && e.intensity <= 10)) err.push('Stärke 0–10.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || '') || e.date > toKey()) err.push('Datum liegt in der Zukunft.');
  if (e.time && !/^\d{2}:\d{2}$/.test(e.time)) err.push('Uhrzeit bitte als HH:MM.');
  return err;
}
export const activePains = (p) => (p.pains || []).filter((e) => !e.removed);
export function removePain(p, id) {
  const e = (p.pains || []).find((x) => x.id === id);
  if (e) Object.assign(e, { removed: true, at: now() });
  return e;
}
export function restorePain(p, id) {
  const e = (p.pains || []).find((x) => x.id === id);
  if (e) { delete e.removed; e.at = now(); }
}

/**
 * Alle Beschwerde-Angaben als einheitliche Liste: Karte, Check-in (Rücken/Wade/andere) und Bewertung nach Einheiten.
 * Check-in und Einheit haben keine Stärke 0–10 – dort wird keine erfunden (intensity null, nur „gemeldet“).
 */
export function allPainEvents(p, from = '0000-00-00', to = '9999-12-31') {
  const out = activePains(p).filter((e) => e.date >= from && e.date <= to).map((e) => ({ ...e, src: 'karte', coarse: REGIONS[e.region]?.coarse || null }));
  for (const [date, ci] of Object.entries(p.checkins || {})) {
    if (date < from || date > to || !ci || ci.skipped) continue;
    for (const c of ci.pain || []) {
      const level = c === 'ruecken' ? ci.back : c === 'wade' ? ci.calf : null;
      out.push({ id: `ci:${date}:${c}`, date, region: COARSE_FINE[c] || c, coarse: c, intensity: null, level: level || 1, acute: !!ci.acute && level === 2, src: 'checkin' });
    }
  }
  for (const s of p.sessions || []) {
    if (s.date < from || s.date > to) continue;
    if (s.pain?.region) out.push({ id: `s:${s.id}`, date: s.date, region: COARSE_FINE[s.pain.region] || s.pain.region, coarse: COARSE_FINE[s.pain.region] ? s.pain.region : null, intensity: null, when: 'waehrend', note: s.pain.note, sessionId: s.id, src: 'einheit' });
    else if (s.issue || s.rated === 'beschwerden') out.push({ id: `s:${s.id}`, date: s.date, region: null, coarse: null, intensity: null, when: 'waehrend', sessionId: s.id, src: 'einheit' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));
}
/** Gruppenschlüssel: Region ohne Seite (Wade links/rechts getrennt zählen wäre zu fein für Muster). */
export const groupOf = (e) => (e.region ? String(e.region).replace(/_(l|r)$/, '') : null);
export const GROUP_LABEL = (g) => REGIONS[g]?.label || REGIONS[`${g}_l`]?.label || COARSE_LABEL[g] || g;

/** Beschwerden der Karte, die den Plan heute betreffen: heute oder gestern (gestern nur ab Stärke 5 oder „mehrere Tage“/„hält an“). */
export function loggedPain(p, date) {
  const y = addDays(date, -1);
  const hits = activePains(p).filter((e) => e.intensity > 0 && (e.date === date || (e.date === y && (e.intensity >= 5 || ['tage', 'anhaltend'].includes(e.duration)))));
  const regions = [...new Set(hits.map((e) => REGIONS[e.region]?.coarse).filter(Boolean))];
  return { regions, acute: hits.some((e) => e.intensity >= 8), entries: hits };
}

/**
 * Muster in den letzten 28 Tagen (je Region ohne Seite). Keine Diagnose – nur, was in den Daten steht.
 * kind: wiederkehrend | stark | zunehmend | anhaltend | kontext. recommend = Abklärung empfehlen.
 */
export function patterns(p, today = toKey()) {
  const from = addDays(today, -27);
  const ev = allPainEvents(p, from, today).filter((e) => e.region);
  const by = {};
  for (const e of ev) (by[groupOf(e)] ||= []).push(e);
  const out = [];
  const sessionsOn = (d) => (p.sessions || []).filter((s) => s.date === d);
  const kindOf = (s) => (s.slot === 'lauftimer' || s.type === 'lauf' || s.sport === 'lauf' ? 'lauf' : s.type === 'rad' || s.sport === 'rolle' || s.sport === 'rad' ? 'rad' : s.type === 'kraft' ? 'kraft' : null);
  for (const [g, list] of Object.entries(by)) {
    const label = GROUP_LABEL(g);
    const days = [...new Set(list.map((e) => e.date))];
    const recent = days.filter((d) => d >= addDays(today, -13));
    const rated = list.filter((e) => e.intensity != null);
    if (recent.length >= 3) out.push({ group: g, kind: 'wiederkehrend', recommend: true, text: `${label}: an ${recent.length} Tagen in den letzten 2 Wochen notiert.` });
    const strong = rated.filter((e) => e.intensity >= 7 && e.date >= addDays(today, -13));
    if (strong.length || list.some((e) => e.acute && e.date >= addDays(today, -13))) out.push({ group: g, kind: 'stark', recommend: true, text: `${label}: ${strong.length ? `Stärke ${Math.max(...strong.map((e) => e.intensity))}/10` : 'als stark oder zunehmend gemeldet'} in den letzten 2 Wochen.` });
    const last = rated.slice(-3);
    if (last.length === 3 && last[0].intensity < last[1].intensity && last[1].intensity < last[2].intensity && last[2].intensity >= 3) out.push({ group: g, kind: 'zunehmend', recommend: true, text: `${label}: die letzten drei Einträge wurden stärker (${last.map((e) => e.intensity).join(' → ')}).` });
    const lasting = list.filter((e) => ['tage', 'anhaltend'].includes(e.duration));
    if (lasting.length) out.push({ group: g, kind: 'anhaltend', recommend: true, text: `${label}: hielt ${lasting.length === 1 ? 'einmal' : `${lasting.length}-mal`} mehrere Tage an.` });
    // Zusammenhang mit einer Trainingsart (nur Beschreibung)
    const withTraining = list.filter((e) => ['waehrend', 'nach'].includes(e.when) || e.src === 'einheit');
    if (withTraining.length >= 2) {
      const kinds = withTraining.map((e) => (e.sessionId ? kindOf((p.sessions || []).find((s) => s.id === e.sessionId) || {}) : sessionsOn(e.date).map(kindOf).find(Boolean)) || null).filter(Boolean);
      const top = Object.entries(kinds.reduce((m, k) => ({ ...m, [k]: (m[k] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] >= 2 && top[1] / withTraining.length >= 0.66) out.push({ group: g, kind: 'kontext', recommend: false, text: `${label}: trat ${top[1]}-mal während oder nach ${{ lauf: 'dem Laufen', rad: 'der Rolle', kraft: 'dem Kraftzirkel' }[top[0]]} auf.` });
    }
  }
  return out;
}
export const RECOMMEND_TEXT = 'Das ist keine Diagnose. Wiederkehrende, starke, zunehmende oder anhaltende Beschwerden solltest du ärztlich oder physiotherapeutisch abklären lassen – besonders, bevor du die Belastung steigerst.';

/** Verlauf einer Region (ohne Seite): je Tag die höchste Stärke der Karteneinträge. */
export function painSeries(p, group, days = 90, today = toKey()) {
  const from = addDays(today, -(days - 1));
  const m = new Map();
  for (const e of activePains(p)) if (groupOf(e) === group && e.date >= from && e.date <= today) m.set(e.date, Math.max(m.get(e.date) ?? 0, e.intensity));
  return [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([date, value]) => ({ date, value }));
}

// ---------- Tagebuch ----------
export const DIARY_SCALES = {
  form: { label: 'Tagesform', opts: ['sehr schlecht', 'schlecht', 'mittel', 'gut', 'sehr gut'] },
  feel: { label: 'Trainingsgefühl', opts: ['sehr schwer', 'schwer', 'okay', 'gut', 'richtig gut'] },
  motivation: { label: 'Motivation', opts: ['keine', 'wenig', 'mittel', 'hoch', 'sehr hoch'] },
};
export const DIARY_TEXTS = { note: 'Notizen', success: 'Erfolge', difficulty: 'Schwierigkeiten' };
export const diaryOf = (p, date) => p.diary?.[date] || null;
/** Eintrag setzen; leere Felder fallen weg, ein ganz leerer Eintrag wird entfernt (mit Löschmerker für den Abgleich). */
export function setDiary(p, date, patch) {
  p.diary ||= {};
  const e = { ...(p.diary[date] || {}), ...patch };
  for (const k of Object.keys(e)) if (e[k] === '' || e[k] == null) delete e[k];
  delete e.at;
  if (!Object.keys(e).length) { delete p.diary[date]; (p.removedAt ||= {})[`d:${date}`] = now(); return null; }
  p.diary[date] = { ...e, at: now() };
  return p.diary[date];
}
/** Abgleich: je Tag der zuletzt geänderte Eintrag; gelöschte Tage bleiben gelöscht, wenn der Löschmerker neuer ist. */
export function mergeDiary(a = {}, b = {}, removedAt = {}) {
  const out = {};
  for (const d of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[d], y = b[d];
    const e = !x ? y : !y ? x : (x.at || '') >= (y.at || '') ? x : y;
    if (removedAt[`d:${d}`] && removedAt[`d:${d}`] > (e.at || '')) continue;
    out[d] = e;
  }
  return out;
}
/** Beschwerden abgleichen: je ID der neuere Stand (auch „entfernt“). */
export function mergePains(a = [], b = []) {
  const m = new Map();
  for (const e of [...a, ...b]) if (!m.has(e.id) || (e.at || '') > (m.get(e.id).at || '')) m.set(e.id, e);
  return [...m.values()].sort((x, y) => x.date.localeCompare(y.date));
}

// ---------- Muskelkarte ----------
/**
 * Beanspruchung je Muskelgruppe im Zeitraum aus dem Übungsprotokoll (je Übung und Tag) und importierten Aktivitäten.
 * Nichts wird geschätzt: Muskeln ohne dokumentierte Übung bleiben bei 0 (neutral).
 */
export function muscleLoad(p, from, to = toKey()) {
  const load = Object.fromEntries(Object.keys(MUSCLES).map((k) => [k, 0]));
  const add = (map, w = 1) => { for (const k of map.P) load[k] += w; for (const k of map.S) load[k] += w * 0.5; };
  let exDays = 0, imports = 0;
  const days = new Set();
  for (const [id, list] of Object.entries(p.exLog || {})) {
    const map = EX_MUSCLES[id];
    for (const e of list) {
      if (e.date < from || e.date > to) continue;
      days.add(e.date);
      if (!map) continue;
      add(map);
      exDays++;
    }
  }
  for (const s of p.sessions || []) {
    if (s.slot !== 'import' || s.date < from || s.date > to || !SPORT_MUSCLES[s.sport]) continue;
    add(SPORT_MUSCLES[s.sport], Math.max(1, Math.min(3, Math.round((s.durationSec || 0) / 1200))));
    imports++;
    days.add(s.date);
  }
  const max = Math.max(0, ...Object.values(load));
  const level = (v) => (v <= 0 ? 0 : max <= 0 ? 0 : v / max > 0.66 ? 3 : v / max > 0.33 ? 2 : 1);
  return { load, max, level, exEntries: exDays, imports, days: days.size, span: diffDays(to, from) + 1 };
}
