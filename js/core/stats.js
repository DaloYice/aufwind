// Statistik, Berichte, Meilensteine und Chronik (ab v0.23.0). Nur Rechnen, kein DOM.
// Grundsätze: nur vorhandene Daten auswerten, fehlende Werte als „keine Daten“ ausweisen, jede Kennzahl nachvollziehbar erklären.
// Empfehlungen drängen nie zum Training trotz Krankheit, Schmerzen oder Erschöpfung; Ruhetage nach Plan zählen positiv.
import { addDays, diffDays, toKey, fromKey } from './dates.js';
import { dayInfo, eventsOn } from './calendar.js';
import { movingAvg } from './body.js';
import * as E from './endurance.js';
import { patterns, activePains, diaryOf } from './journal.js';

const sum = (a) => a.reduce((t, x) => t + x, 0);
const avg = (a) => (a.length ? sum(a) / a.length : null);
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
const mins = (list) => Math.round(sum(list.map((s) => s.durationSec || 0)) / 60);
const days = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
const mondayOf = (k) => addDays(k, -((fromKey(k).getDay() + 6) % 7));

// ---------- Zeiträume ----------
export const PERIODS = { 7: '7 Tage', 30: '30 Tage', 90: '90 Tage', 182: '6 Monate', 365: '12 Monate' };
/** Zeitraum bis heute (n Tage) oder frei (from/to). */
export function rangeOf(n, today = toKey(), custom = null) {
  if (custom?.from && custom?.to) { const [from, to] = custom.from <= custom.to ? [custom.from, custom.to] : [custom.to, custom.from]; return { from, to: to > today ? today : to, label: 'Eigener Zeitraum' }; }
  const k = Number(n) || 30;
  return { from: addDays(today, -(k - 1)), to: today, label: PERIODS[k] || `${k} Tage` };
}
/** Gleich langer Zeitraum direkt davor (für den Vergleich). */
export function previousRange(r) {
  const len = diffDays(r.to, r.from) + 1;
  return { from: addDays(r.from, -len), to: addDays(r.from, -1), label: 'Zeitraum davor' };
}

// ---------- Sportarten ----------
export const KINDS = { rad: 'Rolle / Rad', lauf: 'Laufen', gehen: 'Gehen', kraft: 'Kraft', regen: 'Regeneration & Beweglichkeit', alltag: 'Alltags-Challenges', workout: 'Weitere Workouts', sonst: 'Sonstiges' };
export function kindOf(s) {
  if (s.slot === 'road') return { rad: 'rad', lauf: 'lauf', gehen: 'gehen', zuegig: 'gehen', kraft: 'kraft', regen: 'regen', mobil: 'regen' }[s.type] || 'sonst';
  if (s.slot === 'import' || s.slot === 'lauftimer') return { rad: 'rad', rolle: 'rad', lauf: 'lauf', gehen: 'gehen', kraft: 'kraft' }[s.sport] || 'sonst';
  if (s.slot === 'morning' || s.slot === 'evening') return 'alltag';
  if (s.slot === 'extra') { const c = Object.keys(s.cats || {})[0]; return c === 'kraft' ? 'kraft' : c === 'mobil' || c === 'entspannung' ? 'regen' : 'sonst'; }
  return 'workout';
}

// ---------- Kennzahlen eines Zeitraums ----------
/**
 * Zusammenfassung. Jede Zahl mit Grundlage:
 * - plan: Road-Tage im Zeitraum (nur Vergangenheit und heute) – geplant = Trainingstage ohne Ruhe; erledigt = absolviert/angepasst.
 * - consistency: Anteil der Wochen (Mo–So, ganz im Zeitraum) mit mindestens 2 Trainingstagen.
 * - weight: 7-Tage-Schnitt am Anfang und Ende (nur wenn Werte vorhanden).
 */
export function summary(p, range, today = toKey()) {
  const to = range.to > today ? today : range.to;
  const list = (p.sessions || []).filter((s) => s.date >= range.from && s.date <= to);
  const full = list.filter((s) => !s.partial);
  const byKind = {};
  for (const s of list) { const k = kindOf(s); byKind[k] = (byKind[k] || 0) + Math.round((s.durationSec || 0) / 60); }
  const active = new Set(list.map((s) => s.date));
  // Plan (Road to 5K)
  const plan = { planned: 0, done: 0, adapted: 0, missed: 0, rest: 0, restKept: 0, sick: 0 };
  if (p.road?.active) {
    for (const d of days(range.from, to)) {
      const i = dayInfo(p, d, today);
      if (!i.type || (p.road.startedAt && d < p.road.startedAt)) continue;
      if (i.state === 'krank') { plan.sick++; continue; }
      if (['ruhe'].includes(i.type)) { plan.rest++; if (i.state === 'ruhe' || i.state === 'absolviert') plan.restKept++; continue; }
      if (['urlaub', 'frei'].includes(i.state)) continue;
      plan.planned++;
      if (i.state === 'absolviert') plan.done++;
      else if (i.state === 'angepasst') plan.adapted++;
      else if (i.state === 'ausgelassen') plan.missed++;
      else if (i.state === 'regeneration' && i.past) plan.missed++;
    }
  }
  // Wochen-Konstanz
  const weeks = [];
  // erst ab der Woche der ersten Einheit überhaupt – Wochen vor dem Start zählen nicht gegen die Konstanz
  const firstEver = (p.sessions || []).reduce((m, x) => (!m || x.date < m ? x.date : m), null);
  const wFrom = firstEver && mondayOf(firstEver) > range.from ? mondayOf(firstEver) : range.from;
  for (let w = mondayOf(wFrom) < wFrom ? addDays(mondayOf(wFrom), 7) : wFrom; addDays(w, 6) <= to; w = addDays(w, 7)) {
    const n = new Set(list.filter((s) => s.date >= w && s.date <= addDays(w, 6)).map((s) => s.date)).size;
    weeks.push({ week: w, days: n });
  }
  // Check-ins: Schlaf (h) und Bereitschaft
  const cis = Object.entries(p.checkins || {}).filter(([d, c]) => d >= range.from && d <= to && c && !c.skipped).map(([, c]) => c);
  const sleepH = cis.map((c) => c.sleepH).filter((x) => x > 0);
  const ready = cis.map((c) => c.readiness).filter((x) => x != null);
  // Gewicht
  const w = (p.logs?.weight || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const ma = movingAvg(w);
  const inR = ma.filter((e) => e.date >= range.from && e.date <= to);
  const weight = inR.length ? { start: inR[0].avg, end: inR.at(-1).avg, change: r1(inR.at(-1).avg - inR[0].avg), n: inR.length, from: inR[0].date, to: inR.at(-1).date } : null;
  // Ausdauer
  const runs = list.filter(E.isRun).map(E.runInfo);
  const rides = list.filter(E.isRide).map(E.rideInfo);
  const rpe = list.map((s) => s.rpe).filter((x) => x != null);
  const fb = list.reduce((m, s) => { const k = s.rated || s.feedback; if (k) m[k] = (m[k] || 0) + 1; return m; }, {});
  return {
    range: { ...range, to }, sessions: list.length, fullSessions: full.length, minutes: mins(list), activeDays: active.size, spanDays: diffDays(to, range.from) + 1,
    byKind, plan, weeks, consistency: weeks.length ? Math.round((weeks.filter((x) => x.days >= 2).length / weeks.length) * 100) : null,
    sleep: sleepH.length ? { avg: r1(avg(sleepH)), n: sleepH.length } : null, readiness: ready.length ? { avg: Math.round(avg(ready)), n: ready.length } : null,
    weight, rpe: rpe.length ? { avg: r1(avg(rpe)), n: rpe.length } : null, feedback: fb,
    run: { n: runs.length, km: r1(sum(runs.map((x) => x.distanceM || 0)) / 1000), withDist: runs.filter((x) => x.distanceM != null).length, longestRunSec: Math.max(0, ...runs.map((x) => x.walkRun?.longestRunSec || 0)) || null },
    ride: { n: rides.length, minutes: Math.round(sum(rides.map((x) => x.durationSec || 0)) / 60), withPower: rides.filter((x) => x.avgPower != null).length, avgPower: rides.some((x) => x.avgPower != null) ? Math.round(avg(rides.filter((x) => x.avgPower != null).map((x) => x.avgPower))) : null },
    records: recordsIn(p, range.from, to),
    pains: activePains(p).filter((e) => e.date >= range.from && e.date <= to && e.intensity > 0).length,
  };
}

/** Veränderung zweier Zusammenfassungen (aktuell minus vorher); null, wenn eine Seite keine Daten hat. */
export function delta(a, b) {
  const d = (x, y) => (x == null || y == null ? null : r1(x - y));
  return { sessions: d(a.sessions, b.sessions), minutes: d(a.minutes, b.minutes), activeDays: d(a.activeDays, b.activeDays), consistency: d(a.consistency, b.consistency),
    sleep: d(a.sleep?.avg, b.sleep?.avg), readiness: d(a.readiness?.avg, b.readiness?.avg), weight: d(a.weight?.end, b.weight?.end), rpe: d(a.rpe?.avg, b.rpe?.avg) };
}

/** Neue Bestwerte je Übung im Zeitraum (Wert über allem davor). */
export function recordsIn(p, from, to) {
  const out = [];
  for (const [id, list] of Object.entries(p.exLog || {})) {
    let best = 0;
    for (const e of [...list].sort((a, b) => a.date.localeCompare(b.date))) {
      if (e.best > best && best > 0 && e.date >= from && e.date <= to) out.push({ id, date: e.date, value: e.best, prev: best });
      best = Math.max(best, e.best);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Minuten je Tag (für die Kalender-Heatmap). */
export function heatmap(p, from, to) {
  const m = {};
  for (const s of p.sessions || []) if (s.date >= from && s.date <= to) m[s.date] = (m[s.date] || 0) + Math.round((s.durationSec || 0) / 60);
  return m;
}

/** Minuten je Woche (Montag) im Zeitraum. */
export function weeklyMinutes(p, from, to) {
  const out = [];
  for (let w = mondayOf(from); w <= to; w = addDays(w, 7)) {
    const list = (p.sessions || []).filter((s) => s.date >= w && s.date <= addDays(w, 6) && s.date >= from && s.date <= to);
    out.push({ week: w, min: mins(list), n: list.length });
  }
  return out;
}

// ---------- Berichte ----------
export const REPORT_KIND = { woche: 'Wochenbericht', monat: 'Monatsbericht', jahr: 'Jahresbericht' };
/** Zeitraum eines Berichts. anchor = ein Tag im Zeitraum. */
export function reportRange(kind, anchor = toKey()) {
  if (kind === 'woche') { const from = mondayOf(anchor); return { from, to: addDays(from, 6) }; }
  if (kind === 'monat') { const d = fromKey(anchor); const from = toKey(new Date(d.getFullYear(), d.getMonth(), 1)); return { from, to: toKey(new Date(d.getFullYear(), d.getMonth() + 1, 0)) }; }
  const y = anchor.slice(0, 4);
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}
export function shiftAnchor(kind, anchor, dir) {
  if (kind === 'woche') return addDays(anchor, 7 * dir);
  if (kind === 'monat') { const d = fromKey(anchor); return toKey(new Date(d.getFullYear(), d.getMonth() + dir, 1)); }
  return `${Number(anchor.slice(0, 4)) + dir}-06-01`;
}

/** Bericht: Kennzahlen, Vergleich zum Vorzeitraum, Auffälligkeiten, Empfehlungen (regelbasiert, begründet). */
export function report(p, kind, anchor = toKey(), today = toKey()) {
  const r = reportRange(kind, anchor);
  const cur = summary(p, r, today);
  const prevR = kind === 'woche' ? reportRange('woche', addDays(r.from, -1)) : kind === 'monat' ? reportRange('monat', addDays(r.from, -1)) : reportRange('jahr', addDays(r.from, -1));
  const prev = summary(p, prevR, today);
  const notes = [];
  const pat = r.to >= addDays(today, -27) ? patterns(p, r.to > today ? today : r.to) : [];
  for (const x of pat) notes.push({ kind: x.recommend ? 'warn' : 'info', text: x.text });
  if (cur.plan.sick) notes.push({ kind: 'info', text: `${cur.plan.sick} ${cur.plan.sick === 1 ? 'Tag' : 'Tage'} krank – Pause war richtig.` });
  if (cur.sleep && cur.sleep.avg < 6.5) notes.push({ kind: 'warn', text: `Wenig Schlaf: im Schnitt ${String(cur.sleep.avg).replace('.', ',')} h (${cur.sleep.n} Check-ins).` });
  if (cur.readiness && cur.readiness.avg < 60) notes.push({ kind: 'warn', text: `Bereitschaft im Schnitt nur ${cur.readiness.avg}/100.` });
  const fbHard = (cur.feedback.schwer || 0) + (cur.feedback.beschwerden || 0);
  if (cur.sessions >= 3 && fbHard / cur.sessions >= 0.5) notes.push({ kind: 'warn', text: `${fbHard} von ${cur.sessions} Einheiten waren zu anstrengend oder mit Beschwerden.` });
  return { kind, title: REPORT_KIND[kind], range: r, cur, prev, delta: delta(cur, prev), notes, advice: advice(p, kind, cur, pat), milestones: milestones(p, today).filter((m) => m.date && m.date >= r.from && m.date <= r.to),
    races: kind === 'jahr' ? races(p, r) : [], bests: kind !== 'woche' ? E.runBests((p.sessions || []).filter((s) => E.isRun(s) && s.date >= r.from && s.date <= r.to)) : null,
    diary: days(r.from, r.to > today ? today : r.to).map((d) => ({ d, e: diaryOf(p, d) })).filter((x) => x.e?.success).map((x) => ({ date: x.d, text: x.e.success })) };
}

/** Empfehlungen für die kommende Zeit. Reihenfolge: Gesundheit vor Umfang. */
export function advice(p, kind, cur, pat = []) {
  const out = [];
  const next = kind === 'woche' ? 'in der kommenden Woche' : kind === 'monat' ? 'im kommenden Monat' : 'vorerst';
  if (pat.some((x) => x.recommend)) out.push(`Beschwerden zuerst: Die Belastung ${next} nicht steigern und die auffälligen Beschwerden ärztlich oder physiotherapeutisch abklären lassen.`);
  if (cur.plan.sick) out.push('Nach Krankheit locker wieder einsteigen – die Tage nachzuholen ist nicht nötig.');
  if ((cur.sleep && cur.sleep.avg < 6.5) || (cur.readiness && cur.readiness.avg < 60)) out.push('Mehr Erholung einplanen: Schlaf und Bereitschaft waren niedrig. Lieber eine Einheit kürzer als eine ausfallen lassen.');
  const pl = cur.plan;
  const doneShare = pl.planned ? (pl.done + pl.adapted) / pl.planned : null;
  if (!out.length && doneShare != null && doneShare < 0.5 && pl.planned >= 3) out.push(`Nur ${pl.done + pl.adapted} von ${pl.planned} geplanten Einheiten geschafft. Wähle im Kalender kürzere Zeiten (ab 5 Minuten) oder verschiebe Tage, statt sie ausfallen zu lassen.`);
  if (!out.length && doneShare != null && doneShare >= 0.8) out.push(`Plan zu ${Math.round(doneShare * 100)} % umgesetzt${pl.restKept ? ` und ${pl.restKept} Ruhetage eingehalten` : ''} – so weitermachen. Ruhetage gehören dazu.`);
  if (!out.length && !p.road?.active && cur.activeDays < 2 && kind === 'woche') out.push('Zwei kurze Einheiten in der Woche sind ein guter Anfang – auch 10 Minuten zählen.');
  if (!out.length) out.push('Weiter wie geplant. Steigere den Umfang höchstens in kleinen Schritten.');
  return out;
}

/** Wettkämpfe im Zeitraum: Termine der Art „Wettkampf“ und der Road-Wettkampftag. */
export function races(p, r) {
  const out = [];
  if (p.road?.raceDate && p.road.raceDate >= r.from && p.road.raceDate <= r.to) out.push({ date: p.road.raceDate, title: p.road.raceName || 'Wettkampf' });
  // Eigene Termine zählen, wenn der Titel nach Wettkampf klingt (Termine haben keine eigene Wettkampf-Art)
  for (const d of days(r.from, r.to)) for (const e of eventsOn(p, d)) if (/wettkampf|staffel|rennen|marathon|volkslauf|\d+\s?-?\s?km-?lauf/i.test(e.title || '')) out.push({ date: d, title: e.title });
  return out;
}

// ---------- Meilensteine ----------
/**
 * Persönliche Meilensteine (§22), aus den Daten berechnet – nichts wird gespeichert oder vergeben.
 * date = wann erreicht, null = noch offen. Erwachsen und ohne Punkte.
 */
export function milestones(p, today = toKey()) {
  const sessions = (p.sessions || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const out = [];
  // Erste vollständige Trainingswoche: mit Road alle geplanten Trainingstage einer Woche (Mo–So) erledigt, sonst Wochenziel erreicht
  let firstWeek = null;
  if (sessions.length) {
    for (let w = mondayOf(sessions[0].date); addDays(w, 6) < today && !firstWeek; w = addDays(w, 7)) {
      const ws = days(w, addDays(w, 6));
      if (p.road?.active && p.road.startedAt && w >= mondayOf(p.road.startedAt)) {
        const info = ws.filter((d) => !p.road.startedAt || d >= p.road.startedAt).map((d) => dayInfo(p, d, today)).filter((i) => i.type && !['ruhe'].includes(i.type));
        if (info.length >= 3 && info.every((i) => ['absolviert', 'angepasst', 'krank', 'urlaub', 'frei'].includes(i.state)) && info.some((i) => i.state === 'absolviert' || i.state === 'angepasst')) firstWeek = addDays(w, 6);
      } else {
        const n = new Set(sessions.filter((s) => s.date >= w && s.date <= addDays(w, 6)).map((s) => s.date)).size;
        if (n >= (p.weekGoals?.[w] || 3)) firstWeek = addDays(w, 6);
      }
    }
  }
  out.push({ id: 'woche1', label: 'Erste vollständige Trainingswoche', date: firstWeek, detail: p.road?.active ? 'Alle geplanten Trainingstage einer Woche erledigt (Ruhetage zählen mit).' : 'Wochenziel an Trainingstagen erreicht.' });
  // Erste 100 Trainingsminuten
  let t = 0, m100 = null;
  for (const s of sessions) { t += (s.durationSec || 0) / 60; if (t >= 100) { m100 = s.date; break; } }
  out.push({ id: 'min100', label: 'Erste 100 Trainingsminuten', date: m100, detail: m100 ? '' : `${Math.round(t)} von 100 Minuten` });
  // Erster Monat mit regelmäßigem Training: 4 Wochen in Folge mit mindestens 2 Trainingstagen
  let month = null, streak = 0;
  if (sessions.length) for (let w = mondayOf(sessions[0].date); addDays(w, 6) < today; w = addDays(w, 7)) {
    const n = new Set(sessions.filter((s) => s.date >= w && s.date <= addDays(w, 6)).map((s) => s.date)).size;
    streak = n >= 2 ? streak + 1 : 0;
    if (streak >= 4) { month = addDays(w, 6); break; }
  }
  out.push({ id: 'monat1', label: 'Erster Monat mit regelmäßigem Training', date: month, detail: 'Vier Wochen in Folge mit mindestens zwei Trainingstagen.' });
  // Laufen
  const runs = sessions.filter(E.isRun).map((s) => ({ s, i: E.runInfo(s) }));
  const cont = (i) => i.runShare == null || i.runShare >= 95;
  const km1 = runs.find(({ i }) => (i.distanceM >= 1000 && cont(i)) || (i.walkRun?.longestRunSec >= 600 && i.paceSec && i.walkRun.longestRunSec / i.paceSec >= 1));
  out.push({ id: 'km1', label: 'Erster zusammenhängender Laufkilometer', date: km1?.s.date || null, detail: 'Ein Lauf ab 1 km mit höchstens 5 % Gehanteil – braucht eine eingetragene oder importierte Distanz.' });
  const km5 = runs.find(({ i }) => i.distanceM >= 5000 && (i.runShare == null || i.runShare >= 90));
  out.push({ id: 'km5', label: 'Erste 5 km', date: km5?.s.date || null, detail: '5 km am Stück gelaufen (höchstens 10 % Gehanteil).' });
  // Gewichtsziele
  for (const [kg, d] of Object.entries(p.body?.reached || {}).sort((a, b) => a[1].localeCompare(b[1]))) {
    out.push({ id: `kg${kg}`, label: `${String(kg).replace('.', ',')} kg erreicht${Number(kg) === p.body?.target ? ' – Zielgewicht' : ''}`, date: d, detail: '7-Tage-Schnitt' });
  }
  // Phasen
  const hist = (p.road?.phaseHistory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 1; i < hist.length; i++) if (hist[i].phase > hist[i - 1].phase) out.push({ id: `phase${hist[i - 1].phase}`, label: `Phase ${hist[i - 1].phase} abgeschlossen`, date: hist[i].date, detail: `Weiter mit Phase ${hist[i].phase}` });
  // Bestleistungen (Anzahl), ohne einzelne Punkte
  const rec = recordsIn(p, '0000-00-00', today);
  if (rec.length) out.push({ id: 'rekorde', label: `${rec.length} persönliche ${rec.length === 1 ? 'Bestleistung' : 'Bestleistungen'} bei Übungen`, date: rec.at(-1).date, detail: 'zuletzt' });
  return out;
}

/**
 * Entwicklungschronik: Meilensteine, Phasenwechsel, Bestleistungen, Wettkämpfe, Tagebuch-Erfolge, Start – neueste zuerst.
 * Krankheit erscheint nicht als Rückschlag; Ruhephasen werden nicht bewertet.
 */
export function chronicle(p, today = toKey()) {
  const items = [];
  const first = (p.sessions || []).map((s) => s.date).sort()[0];
  if (first) items.push({ date: first, kind: 'start', text: 'Erste Einheit mit Aufwind' });
  if (p.road?.startedAt) items.push({ date: p.road.startedAt, kind: 'start', text: `Start „Road to 5K“ – Ziel: ${p.road.raceName || 'Wettkampf'}` });
  for (const m of milestones(p, today)) if (m.date && m.id !== 'rekorde') items.push({ date: m.date, kind: 'meilenstein', text: m.label });
  for (const r of recordsIn(p, '0000-00-00', today)) items.push({ date: r.date, kind: 'bestwert', id: r.id, text: `${r.value} (vorher ${r.prev})` });
  for (const [d, e] of Object.entries(p.diary || {})) if (e.success && d <= today) items.push({ date: d, kind: 'tagebuch', text: e.success });
  if (p.road?.raceDate && p.road.raceDate <= today) items.push({ date: p.road.raceDate, kind: 'wettkampf', text: p.road.raceName || 'Wettkampf' });
  const order = { meilenstein: 0, wettkampf: 1, bestwert: 2, tagebuch: 3, start: 4 };
  return items.sort((a, b) => b.date.localeCompare(a.date) || order[a.kind] - order[b.kind]);
}
