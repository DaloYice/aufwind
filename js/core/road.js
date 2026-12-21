// Road to 5K – regelbasierte, überprüfbare Trainingsplanung (bewusst ohne KI).
// Grundsätze (Vault: Projekte/Aufwind/Road to 5K - Plan):
//  • Reguläre Einheit höchstens 15 Minuten inklusive Auf- und Abwärmen (MAX_SEC). Länger nur freiwillig (long).
//  • Der Plan hängt nur von Datum, Phase und heutigem Befinden ab – verpasste Tage werden nie nachgeholt.
//  • Phasenwechsel nach Kriterien (Konstanz, Beschwerdefreiheit, Belastungstests) – nie nach Körpergewicht.
//  • Sicherheitsregeln gehen vor: Beschwerden → schonen oder ersetzen; akut/zunehmend → keine Belastung, Abklärung.
//  • Die App stellt keine Diagnosen und gibt keine medizinische Trainingsfreigabe.
import { summarize, exerciseSeconds, hashString, rng } from './challenges.js';
import { byId } from '../data/exercises.js';
import { STRAIN, PAIN_LABELS } from '../data/focus.js';
import { checkinOf } from './checkin.js';
import { loggedPain, activePains, REGIONS as PAIN_REGIONS } from './journal.js';
import { addDays, diffDays, fromKey } from './dates.js';

export const MAX_SEC = 15 * 60;
export const LONG_SEC = 35 * 60;
export const DEFAULT_RACE = '2027-06-13';
export const ROAD_SLOT = 'road';
/** Beschwerden, die für den 5-km-Weg besonders zählen (Vorgeschichte Rücken und Wade). */
export const KEY_REGIONS = ['ruecken', 'wade'];

/** Tagesarten. kind: grobe Gruppe für Statistik und Regeln. */
export const TYPES = {
  rad: { title: 'Rollentrainer', icon: '🚴', kind: 'ausdauer', desc: 'Intervalle auf der Rolle – hart für Herz und Lunge, schonend für Wade und Rücken.' },
  gehen: { title: 'Gehen', icon: '🚶', kind: 'ausdauer', desc: 'Gleichmäßig gehen im Sprechtempo.' },
  zuegig: { title: 'Zügig gehen', icon: '🚶‍♂️', kind: 'ausdauer', desc: 'Zügiges Gehen als Vorbereitung auf das Laufen.' },
  lauf: { title: 'Geh-Lauf', icon: '🏃', kind: 'lauf', desc: 'Laufabschnitte im Wechsel mit Gehpausen.' },
  kraft: { title: 'Kraftzirkel', icon: '💪', kind: 'kraft', desc: 'Beine, Hüfte, Drücken, Ziehen, Rumpf und Wade – rückenfreundlich.' },
  mobil: { title: 'Mobilität', icon: '🌀', kind: 'regen', desc: 'Gelenke bewegen, Muskeln lösen.' },
  regen: { title: 'Aktive Regeneration', icon: '🌿', kind: 'regen', desc: 'Locker gehen, dehnen, atmen.' },
  ruhe: { title: 'Ruhetag', icon: '🛌', kind: 'ruhe', desc: 'Erholung gehört zum Plan. Ein Spaziergang ist erlaubt, Pflicht ist nichts.' },
  wettkampf: { title: 'Wettkampf', icon: '🏁', kind: 'wettkampf', desc: 'Dein Staffellauf.' },
};

/** Die fünf Phasen. week: Montag … Sonntag. Nie zwei Lauftage hintereinander, immer ein Ruhetag und ein Regenerationstag. */
export const PHASES = [
  {
    n: 1, name: 'Foundation', de: 'Fundament',
    goal: 'Regelmäßig bewegen, die Gewichtsabnahme unterstützen, Rücken und Waden schonend an Belastung gewöhnen.',
    focus: ['Rolle dreimal pro Woche: Intervalle, Tempo und Sweet Spot', 'Kraftzirkel mit Hantel, Band und Körpergewicht', 'Rücken stabil statt rund – kein Crunch, kein Rumpfbeugen unter Last', 'Noch kein Laufen, keine Sprünge (Wade und Gewicht)'],
    week: ['rad', 'kraft', 'rad', 'kraft', 'regen', 'rad', 'ruhe'],
  },
  {
    n: 2, name: 'Strength & Stability', de: 'Kraft & Stabilität',
    goal: 'Waden, Gesäß, Beine und Rumpf so stärken, dass sie später das Laufen tragen.',
    focus: ['Kraftzirkel dreimal pro Woche: Beine, Hüfte, Drücken, Ziehen, Rumpf', 'Waden stufenweise bis einbeinig aufbauen', 'Rolle mit Schwellen-, 30/30- und Sprint-Intervallen', 'Rumpf nach McGill: Seitstütz, Pallof, Koffer tragen'],
    week: ['kraft', 'rad', 'kraft', 'regen', 'rad', 'kraft', 'ruhe'],
  },
  {
    n: 3, name: 'Transition', de: 'Übergang',
    goal: 'Zügig gehen, die Ausdauer steigern und Sehnen auf die federnde Laufbelastung vorbereiten.',
    focus: ['Zügiges Gehen', 'Aerobe Ausdauer', 'Langsames Absenken für Wade und Achillessehne', 'Belastbarkeit prüfen'],
    week: ['rad', 'kraft', 'zuegig', 'regen', 'kraft', 'zuegig', 'ruhe'],
  },
  {
    n: 4, name: 'Running', de: 'Laufen',
    goal: 'Mit Geh-Lauf-Intervallen kontrolliert ins Laufen einsteigen und die Laufabschnitte verlängern.',
    focus: ['Geh-Lauf-Intervalle', 'Lockerer, ökonomischer Laufstil', 'Nie zwei Lauftage hintereinander', 'Kraft zweimal pro Woche halten'],
    week: ['lauf', 'kraft', 'regen', 'lauf', 'kraft', 'lauf', 'ruhe'],
  },
  {
    n: 5, name: 'Race Ready', de: 'Wettkampfbereit',
    goal: 'Zusammenhängend laufen, das eigene Tempo finden und den Wettkampf vorbereiten.',
    focus: ['Zusammenhängende Läufe', 'Kurze zügige Abschnitte', 'Wettkampfstrategie', 'Erholung vor dem Lauf'],
    week: ['lauf', 'kraft', 'regen', 'lauf', 'rad', 'lauf', 'ruhe'],
  },
];

/** Belastungstests für die Phasenkriterien. bool: geschafft ja/nein (Wert 1). */
export const TESTS = {
  wade1: { label: 'Einbeiniges Fersenheben', unit: 'Wdh.', hint: 'So viele saubere Wiederholungen wie möglich auf dem schwächeren Bein, mit Festhalten. Langsam hoch und runter.' },
  seitstuetz: { label: 'Seitstütz auf den Knien', unit: 's', hint: 'So lange wie möglich halten, schwächere Seite zählt. Abbrechen, sobald die Linie Knie–Hüfte–Schulter nicht mehr hält.' },
  geh30: { label: '30 Minuten zügig gehen', bool: true, hint: 'Am Stück, zügiges Tempo, ohne Beschwerden in Rücken und Wade – auch am Tag danach nicht.' },
  hops: { label: '30 Sekunden Fußgelenk-Hüpfer', bool: true, hint: 'Kleine, leise Hüpfer aus den Fußgelenken. Zählt nur, wenn es schmerzfrei ist – auch am Tag danach.' },
  lauf10: { label: '10 Minuten am Stück locker laufen', bool: true, hint: 'Im Sprechtempo, ohne Beschwerden – auch am Tag danach nicht.' },
};

/** Voraussetzungen für den Wechsel von Phase n zu n + 1. sessions = [Anzahl, in Tagen], painFree = Tage. */
export const REQUIREMENTS = {
  1: { minWeeks: 3, sessions: [9, 21], painFree: 14, tests: [] },
  2: { minWeeks: 4, sessions: [10, 21], painFree: 14, tests: [['wade1', 15], ['seitstuetz', 30]] },
  3: { minWeeks: 3, sessions: [10, 21], painFree: 21, tests: [['wade1', 20], ['geh30', 1], ['hops', 1]] },
  4: { minWeeks: 6, sessions: [10, 21], painFree: 21, tests: [['lauf10', 1]] },
};

// ---------- Profil-Daten ----------

/** Neuer Road-Stand (wird im Profil unter p.road gespeichert). */
export function newRoad({ date, raceDate = DEFAULT_RACE, raceName = '5-km-Staffellauf', phase = 1, rolle = true, smart = true, ftp = null, back = false, calf = false, notes = '', targetWeight = null } = {}) {
  return {
    active: true, startedAt: date, raceDate, raceName,
    phase, phaseSince: date, phaseHistory: [{ date, phase, reason: phase === 1 ? 'Start' : 'Start in späterer Phase (selbst gewählt)' }],
    gear: { rolle: !!rolle, smart: !!smart, ftp: ftp || null }, conditions: { back: !!back, calf: !!calf, notes },
    targetWeight, tests: [], updatedAt: date,
  };
}

export const phaseOf = (p) => PHASES[Math.max(1, Math.min(5, p.road?.phase || 1)) - 1];
/** Ganze Wochen seit Beginn der aktuellen Phase (für die Steigerung innerhalb der Phase). */
export const weekInPhase = (p, date) => Math.max(0, Math.floor(diffDays(date, p.road.phaseSince) / 7));
export const daysToRace = (p, date) => diffDays(p.road.raceDate, date);
const dow = (date) => (fromKey(date).getDay() + 6) % 7;

/**
 * Geplante Tagesart (ohne Befinden) mit Kalender (ab v0.19.0):
 * krank oder trainingsfrei → Ruhetag; verschobene, getauschte oder vom User gewählte Art (p.cal.plan) gilt vor dem Phasenplan.
 * Der Wettkampftag und der Tag davor bleiben fest.
 */
export function plannedType(p, date) {
  const base = basePlannedType(p, date);
  if (base === 'wettkampf' || daysToRace(p, date) === 1) return base;
  const status = p.cal?.days?.[date]?.status;
  if (status === 'krank' || status === 'frei') return 'ruhe';
  const ov = p.cal?.plan?.[date];
  if (ov?.type && TYPES[ov.type] && ov.type !== 'wettkampf') {
    if (ov.type === 'rad' && !p.road.gear?.rolle) return p.road.phase >= 3 ? 'zuegig' : 'gehen';
    return ov.type;
  }
  return base;
}

/** Art laut Phasenplan, ohne Kalender. Rennwoche: kürzer werden, Tag davor Ruhe. */
export function basePlannedType(p, date) {
  const toRace = daysToRace(p, date);
  if (toRace === 0) return 'wettkampf';
  if (toRace === 1) return 'ruhe';
  if (toRace > 1 && toRace <= 6 && p.road.phase >= 4) return ['regen', 'lauf', 'regen', 'lauf', 'regen'][toRace - 2];
  let t = phaseOf(p).week[dow(date)];
  if (t === 'rad' && !p.road.gear?.rolle) t = p.road.phase >= 3 ? 'zuegig' : 'gehen';
  return t;
}

// ---------- Befinden und Sicherheitsregeln ----------

/**
 * Readiness-Check (Road to 5K): sieben Werte, schnell angetippt.
 * sleep, energy, legs (Beine/Muskelkater), stress: 3 = gut, 2 = mittel, 1 = schlecht.
 * back, calf: 0 = nichts, 1 = leicht, 2 = stark oder zunehmend. other: weitere Regionen (knie, huefte, schulter, handgelenk).
 */
export const READINESS = {
  sleep: { label: 'Schlaf', opts: { 3: 'Gut', 2: 'Mäßig', 1: 'Schlecht' }, minus: { 2: 8, 1: 20 } },
  energy: { label: 'Energie', opts: { 3: 'Viel', 2: 'Normal', 1: 'Wenig' }, minus: { 2: 0, 1: 25 } },
  legs: { label: 'Beine', opts: { 3: 'Frisch', 2: 'Etwas Muskelkater', 1: 'Starker Muskelkater' }, minus: { 2: 8, 1: 20 } },
  stress: { label: 'Stress', opts: { 3: 'Entspannt', 2: 'Etwas', 1: 'Viel' }, minus: { 2: 5, 1: 15 } },
  motivation: { label: 'Motivation', opts: { 3: 'Hoch', 2: 'Normal', 1: 'Niedrig' }, minus: { 2: 0, 1: 10 } },
  wellbeing: { label: 'Wohlbefinden', opts: { 3: 'Gut', 2: 'Geht so', 1: 'Krank / unwohl' }, minus: { 2: 10, 1: 60 } },
  back: { label: 'Rücken', opts: { 0: 'Nichts', 1: 'Leicht', 2: 'Stark / zunehmend' }, minus: { 1: 15, 2: 60 } },
  calf: { label: 'Wade', opts: { 0: 'Nichts', 1: 'Leicht', 2: 'Stark / zunehmend' }, minus: { 1: 15, 2: 60 } },
};
export const OTHER_REGIONS = ['knie', 'huefte', 'schulter', 'handgelenk'];
export const READY_LIGHT = 75;
export const READY_REGEN = 45;

/** Aus den Antworten des Readiness-Checks das gespeicherte Befinden (kompatibel mit pain/acute/energy). */
export function readinessCheckin(v, at = new Date().toISOString()) {
  const pain = [...(v.back ? ['ruecken'] : []), ...(v.calf ? ['wade'] : []), ...(v.other || []).filter((r) => OTHER_REGIONS.includes(r))];
  const ci = { kind: 'road', sleep: v.sleep, energy: v.energy, legs: v.legs, stress: v.stress, back: v.back, calf: v.calf, mood: 2, pain, at };
  // ab v0.19.0, optional (ältere Check-ins haben sie nicht)
  if (v.motivation) ci.motivation = v.motivation;
  if (v.wellbeing) ci.wellbeing = v.wellbeing;
  if (v.sleepH > 0) ci.sleepH = v.sleepH;
  if (v.back === 2 || v.calf === 2) ci.acute = true;
  if (v.wellbeing === 1) ci.sick = true;
  ci.readiness = readiness(ci).score;
  return ci;
}

/** Nachvollziehbarer Score 0–100: 100 minus feste Abzüge je Antwort. Ohne Readiness-Check: null. */
export function readiness(ci) {
  if (!ci || ci.kind !== 'road') return null;
  const factors = [];
  for (const [key, def] of Object.entries(READINESS)) {
    const d = def.minus[ci[key]] || 0;
    if (d) factors.push({ key, label: `${def.label}: ${def.opts[ci[key]]}`, minus: d });
  }
  for (const r of (ci.pain || []).filter((x) => OTHER_REGIONS.includes(x))) factors.push({ key: r, label: `Beschwerden ${PAIN_LABELS[r]}`, minus: 10 });
  if (ci.sleepH > 0 && ci.sleepH < 6) factors.push({ key: 'sleepH', label: `Nur ${String(ci.sleepH).replace('.', ',')} h geschlafen`, minus: 8 });
  const score = Math.max(0, 100 - factors.reduce((t, f) => t + f.minus, 0));
  return { score, factors };
}

/**
 * Belastungsampel (§11): gruen | gelb | rot | unbekannt. Ohne Check-in immer „unbekannt“ – nichts wird angenommen.
 * Grün ist keine medizinische Trainingsfreigabe.
 */
export function ampel(ci) {
  if (!ci || ci.skipped) return 'unbekannt';
  if (ci.acute || ci.stop || ci.sick) return 'rot';
  const rd = readiness(ci);
  // Gelb (§11): erhöhte Müdigkeit, schlechter oder zu kurzer Schlaf, Muskelkater, Beschwerden, niedriger Index
  if (rd) return rd.score < READY_LIGHT || (ci.pain || []).length || rd.factors.some((f) => f.minus >= 8) ? 'gelb' : 'gruen';
  return ci.energy === 1 || (ci.pain || []).length ? 'gelb' : 'gruen';
}
export const AMPEL_LABEL = { gruen: 'Grün', gelb: 'Gelb', rot: 'Rot', unbekannt: 'Unbekannt' };

/**
 * Sicherheitsregeln auf Basis des heutigen Befindens. Reine Funktion, eigenständig testbar.
 * Liefert die tatsächliche Tagesart, zu meidende Übungen und Begründungen.
 * level: ok | reduce (angepasst) | rest (heute keine Belastung) | stop (keine Belastung + Abklärung empfehlen)
 */
export function safety(p, date, planned = plannedType(p, date)) {
  let ci = checkinOf(p, date);
  const logged = loggedPain(p, date);
  const res = { type: planned, level: 'ok', avoid: new Set(), reasons: [], advice: '', light: false };
  // Kalender (ab v0.19.0): krank gemeldet → Pause; Tag nach Krankheit oder Beschwerden im letzten Training → vorsichtiger
  const days = p.cal?.days || {};
  if (days[date]?.status === 'krank') {
    res.type = 'ruhe';
    res.level = 'rest';
    res.reasons.push('Im Kalender als krank eingetragen: heute Pause.');
    res.advice = 'Mit Fieber, Infekt oder Schmerzen nicht trainieren. Wenn es nicht besser wird, ärztlich abklären lassen.';
    return res;
  }
  if (days[date]?.status === 'frei') { res.type = 'ruhe'; res.reasons.push('Im Kalender als trainingsfrei eingetragen.'); return res; }
  const prevSick = days[addDays(date, -1)]?.status === 'krank';
  const lastRoad = (p.sessions || []).filter((s) => s.slot === ROAD_SLOT && s.date < date && s.date >= addDays(date, -3)).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  // Beschwerdekarte (ab v0.22.0): Einträge von heute (starke oder anhaltende auch von gestern) zählen wie Beschwerden im Check-in
  if (logged.entries.length) {
    const base = ci && !ci.skipped ? ci : { kind: 'log', energy: 2 };
    ci = { ...base, pain: [...new Set([...(base.pain || []), ...logged.regions])], acute: !!base.acute || logged.acute };
    if (logged.acute) res.reasons.push('In der Beschwerdekarte steht eine starke Beschwerde (8/10 oder mehr).');
  }
  if (!ci || ci.skipped) {
    if (prevSick && !['ruhe', 'wettkampf', 'regen', 'mobil'].includes(planned)) {
      res.type = planned === 'kraft' || planned === 'lauf' ? 'regen' : planned;
      res.light = true; res.level = 'reduce';
      res.reasons.push('Gestern krank: heute locker wieder einsteigen.');
    } else if (lastRoad?.issue && !['ruhe', 'wettkampf'].includes(planned)) {
      res.light = true; res.level = 'reduce';
      res.reasons.push(`Beim letzten Training (${lastRoad.title || 'Einheit'}) hast du Beschwerden gemeldet: heute etwas leichter. Ein kurzer Check-in hilft, das genauer einzuschätzen.`);
    }
    return res;
  }
  if (ci.sick) {
    res.type = 'ruhe';
    res.level = 'rest';
    res.reasons.push('Du fühlst dich krank oder unwohl: heute Pause.');
    res.advice = 'Mit Krankheitssymptomen nicht trainieren. Wenn es nicht besser wird, ärztlich abklären lassen.';
    return res;
  }
  const pain = ci.pain || [];
  const key = pain.filter((r) => KEY_REGIONS.includes(r));
  for (const r of pain) for (const id of STRAIN[r] || []) res.avoid.add(id);

  // Akut, zunehmend oder unklar → nichts erzwingen
  if (ci.acute || ci.stop) {
    res.type = 'ruhe';
    res.level = 'stop';
    res.reasons.push('Du hast akute, zunehmende oder unklare Beschwerden angegeben.');
    res.advice = 'Heute keine Belastung. Wenn die Beschwerden nicht schnell abklingen, stärker werden oder ausstrahlen, lass sie ärztlich oder physiotherapeutisch abklären.';
    return res;
  }
  if (planned === 'ruhe' || planned === 'wettkampf') return res;

  const rolle = !!p.road.gear?.rolle;
  if (key.length) {
    res.level = 'reduce';
    const where = key.map((r) => PAIN_LABELS[r]).join(' und ');
    if (planned === 'lauf' || planned === 'zuegig') {
      // Rolle belastet Rücken und Wade kaum – sonst lockere Regeneration
      res.type = rolle ? 'rad' : 'regen';
      res.reasons.push(`Beschwerden ${where}: heute ${TYPES[res.type].title} statt ${TYPES[planned].title}.`);
    } else if (planned === 'kraft') {
      res.reasons.push(`Beschwerden ${where}: Übungen, die das belasten, fallen heute weg.`);
    } else {
      res.reasons.push(`Beschwerden ${where}: alles bleibt locker, belastende Übungen fallen weg.`);
    }
    res.advice = 'Bei starken, neuen oder zunehmenden Schmerzen bitte nicht weitertrainieren und ärztlich abklären lassen.';
  } else if (pain.length && (planned === 'lauf' || planned === 'zuegig') && pain.some((r) => r === 'knie' || r === 'huefte' || r === 'fuss')) {
    res.level = 'reduce';
    res.type = rolle ? 'rad' : 'regen';
    res.reasons.push(`Beschwerden ${pain.map((r) => PAIN_LABELS[r]).join(', ')}: heute ${TYPES[res.type].title} statt ${TYPES[planned].title}.`);
  } else if (pain.length) {
    res.level = 'reduce';
    res.reasons.push(`Beschwerden ${pain.map((r) => PAIN_LABELS[r]).join(', ')}: belastende Übungen fallen heute weg.`);
  }

  // Readiness-Check: Score entscheidet über leichter / nur locker, starker Muskelkater ersetzt Kraft
  const rd = readiness(ci);
  if (rd) {
    const why = rd.factors.length ? ` (${rd.factors.map((f) => f.label).join(', ')})` : '';
    if (ci.legs === 1 && res.type === 'kraft') {
      res.type = rolle ? 'rad' : 'regen';
      res.light = true;
      res.reasons.push(`Starker Muskelkater: heute ${rolle ? 'locker auf der Rolle' : 'aktive Regeneration'} statt Kraftzirkel.`);
    } else if (rd.score < READY_REGEN && !['regen', 'mobil'].includes(res.type)) {
      res.reasons.push(`Bereitschaft ${rd.score}/100${why}: heute nur ${TYPES.regen.title} statt ${TYPES[res.type].title}.`);
      res.type = 'regen';
    } else if (rd.score < READY_LIGHT) {
      res.light = true;
      res.reasons.push(`Bereitschaft ${rd.score}/100${why}: heute etwas leichter.`);
    }
    if (prevSick && !res.light && !['ruhe', 'regen', 'mobil'].includes(res.type)) { res.light = true; res.reasons.push('Gestern krank: heute etwas leichter.'); }
    if (lastRoad?.issue && !res.light && !['ruhe', 'regen', 'mobil'].includes(res.type)) { res.light = true; res.reasons.push('Beim letzten Training hast du Beschwerden gemeldet: heute etwas leichter.'); }
    if (res.reasons.length && res.level === 'ok') res.level = 'reduce';
    return res;
  }

  // Ohne Readiness-Check (einfaches Befinden): wenig Energie → Krafteinheit und Lauf werden zur Regeneration
  if (ci.energy === 1 && (res.type === 'kraft' || res.type === 'lauf')) {
    res.reasons.push(`Wenig Energie: ${TYPES[res.type].title} heute durch Aktive Regeneration ersetzt.`);
    res.type = 'regen';
    if (res.level === 'ok') res.level = 'reduce';
  } else if (ci.energy === 1) {
    res.reasons.push('Wenig Energie: die Einheit ist heute etwas kürzer.');
    if (res.level === 'ok') res.level = 'reduce';
  }
  return res;
}

// ---------- Einheiten ----------

const st = (id, amount, label) => ({ id, amount, ...(label ? { label } : {}) });

/** Wechsel aus Gehen und Laufen in Phase 4, Woche für Woche: [Laufen s, Gehen s, Wiederholungen]. */
export const WALK_RUN = [[60, 120, 3], [60, 90, 4], [90, 90, 3], [120, 90, 3], [180, 90, 2], [240, 60, 2], [300, 60, 2], [420, 0, 1], [540, 0, 1]];

/**
 * Wiederholungen bzw. Sekunden je Phase 1–5 (perSide-Übungen: je Seite).
 * Ausgangspunkt: belastbarer Erwachsener mit Sportvergangenheit – fordernd, aber rücken- und wadenschonend.
 */
const AMOUNT = {
  kh_goblet: [10, 12, 12, 12, 12], kniebeuge: [12, 15, 15, 15, 15], ausfallschritt: [8, 10, 10, 10, 10], stepup: [8, 10, 10, 12, 12],
  bulgarisch: [6, 8, 8, 10, 10],
  tischliegestuetz: [10, 12, 12, 12, 12], bodenliegestuetz: [6, 8, 10, 10, 12], kh_druecken: [8, 10, 10, 10, 10],
  bruecke: [12, 15, 15, 15, 15], kh_kreuzheben: [10, 10, 12, 12, 12], einbeinbruecke: [8, 10, 10, 10, 10], einbeinkreuzheben: [6, 8, 8, 8, 8],
  band_rudern: [12, 15, 15, 15, 15], kh_rudern: [10, 10, 12, 12, 12], band_pullapart: [15, 15, 20, 20, 20],
  bodenplank: [30, 40, 45, 45, 45], seitstuetz: [20, 25, 30, 30, 30], deadbug: [6, 8, 8, 8, 8], vierfuessler: [6, 8, 8, 8, 8],
  mcgillcurlup: [5, 6, 6, 6, 6], band_pallof: [10, 10, 12, 12, 12], koffertragen: [30, 40, 45, 45, 45],
  fersenheben: [15, 20, 20, 20, 20], wadenhalten: [30, 40, 40, 40, 40], wadeneinbein: [8, 10, 12, 15, 15], wadenexzentrisch: [6, 8, 10, 10, 10],
  pogo: [10, 15, 20, 20, 25],
};

/**
 * Kraftzirkel: je Bewegungsmuster eine Übung (die erste passende aus dem Pool, Abwechslung über das Datum).
 * Rücken (L4/L5): stabil halten statt beugen – kein Crunch, kein Rumpfbeugen unter Last, Kreuzheben nur mit geradem Rücken.
 * Wade: vom beidbeinigen Fersenheben bis zum langsamen einbeinigen Absenken.
 */
const KRAFT = {
  1: { beine: ['kh_goblet', 'kniebeuge'], druck: ['tischliegestuetz', 'bodenliegestuetz'], huefte: ['bruecke'], zug: ['band_rudern', 'kh_rudern'],
    rumpf: ['bodenplank', 'seitstuetz', 'deadbug', 'vierfuessler', 'mcgillcurlup'], wade: ['fersenheben', 'wadenhalten'] },
  2: { beine: ['kh_goblet', 'ausfallschritt', 'stepup'], druck: ['bodenliegestuetz', 'kh_druecken'], huefte: ['kh_kreuzheben', 'einbeinbruecke', 'bruecke'],
    zug: ['kh_rudern', 'band_rudern', 'band_pullapart'], rumpf: ['seitstuetz', 'band_pallof', 'koffertragen', 'deadbug', 'bodenplank'], wade: ['wadeneinbein', 'wadenhalten'] },
  3: { beine: ['bulgarisch', 'ausfallschritt', 'stepup', 'kh_goblet'], druck: ['bodenliegestuetz', 'kh_druecken'], huefte: ['einbeinkreuzheben', 'kh_kreuzheben', 'einbeinbruecke'],
    zug: ['kh_rudern', 'band_rudern'], rumpf: ['seitstuetz', 'band_pallof', 'koffertragen', 'deadbug'], wade: ['wadenexzentrisch', 'wadeneinbein'] },
};
KRAFT[4] = KRAFT[3];
KRAFT[5] = KRAFT[3];

/** Hinweise für Übungen mit Gerät (stehen im Training unter dem Namen). */
const GEAR_LABEL = {
  kh_goblet: 'Hantel senkrecht vor der Brust', kh_kreuzheben: 'Hantel mit beiden Händen – Rücken bleibt gerade',
  kh_rudern: 'Hand auf Stuhl abstützen, Rücken gerade', kh_druecken: 'einarmig, Bauch fest – kein Hohlkreuz',
  koffertragen: 'Hantel in einer Hand, aufrecht auf der Stelle gehen', band_pallof: 'Band seitlich befestigen, nicht mitdrehen',
};
const HANTEL_EXTRA = {
  bruecke: 'Hantel quer aufs Becken legen', ausfallschritt: 'Hantel vor der Brust', stepup: 'Hantel vor der Brust',
  bulgarisch: 'Hantel vor der Brust', einbeinkreuzheben: 'Hantel in der Hand gegenüber dem Standbein', wadeneinbein: 'Hantel auf der Seite des Standbeins',
};

/** Ein-/Ausrollen und Workouts auf der Rolle. Zonen in % der FTP; ohne FTP gilt das Anstrengungsgefühl 1–10. */
const RPE = (pct) => (pct < 56 ? '2–3' : pct < 76 ? '4' : pct < 88 ? '5–6' : pct < 95 ? '6–7' : pct < 106 ? '7–8' : pct < 121 ? '8–9' : '9–10');
const ZONE = (lo) => (lo < 56 ? 'locker' : lo < 76 ? 'Grundlage' : lo < 88 ? 'Tempo' : lo < 95 ? 'Sweet Spot' : lo < 106 ? 'Schwelle' : lo < 121 ? 'VO2max' : 'Sprint');

/** [Sekunden, %FTP von, %FTP bis, Trittfrequenz/Hinweis] */
const RAD = {
  kadenz: { name: 'Trittfrequenz-Drills', from: 1, main: [].concat(...Array(5).fill([[60, 70, 75, 'schnell treten, 100–110 U/min'], [60, 60, 68, 'ruhig, 85 U/min']])) },
  tempo: { name: 'Tempo 3 × 2½ Min', from: 1, main: [].concat(...Array(3).fill([[150, 80, 87, '85–95 U/min'], [50, 55, 60, 'locker']])) },
  sweetspot: { name: 'Sweet Spot 2 × 4 Min', from: 1, week: 2, main: [[240, 88, 93, '85–95 U/min'], [60, 55, 60, 'locker'], [240, 88, 93, '85–95 U/min'], [60, 55, 60, 'locker']] },
  schwelle: { name: 'Schwelle 3 × 2 Min', from: 2, main: [].concat(...Array(3).fill([[120, 95, 100, '90 U/min'], [80, 55, 60, 'locker']])) },
  vo2: { name: '30/30 – 10 ×', from: 2, main: [].concat(...Array(10).fill([[30, 110, 120, 'hart, 95–105 U/min'], [30, 50, 55, 'locker']])) },
  sprints: { name: 'Kurze Sprints 6 ×', from: 2, main: [[120, 65, 72, '90 U/min'], ...[].concat(...Array(6).fill([[15, 150, 170, 'Sprint im Sattel'], [65, 50, 55, 'locker']]))] },
  ueberunter: { name: 'Über/Unter 2 ×', from: 3, main: [...[].concat(...Array(2).fill([[120, 92, 95, '90 U/min'], [60, 103, 108, 'drüber'], [60, 55, 60, 'locker']])), [120, 70, 75, 'Grundlage']] },
};
const RAD_IDS = Object.keys(RAD);

function radStep(p, [sec, lo, hi, cue]) {
  const ftp = Number(p.road.gear?.ftp) || 0;
  const smart = p.road.gear?.smart !== false;
  const load = ftp && smart ? `${Math.round((lo * ftp) / 500) * 5}–${Math.round((hi * ftp) / 500) * 5} W` : `Anstrengung ${RPE(lo)}/10`;
  return { ...st('rolle', sec, [ZONE(lo), load, cue !== ZONE(lo) ? cue : ''].filter(Boolean).join(' · ')), pct: [lo, hi] };
}

const RAD_WARM = [[90, 50, 60, 'einrollen'], [90, 65, 75, 'steigern']];
const RAD_COOL = [[60, 45, 55, 'ausrollen']];
/**
 * Rollen-Workouts als Bibliothek (für Zwift-Export und Übersicht): [Sekunden, %FTP von, %FTP bis, Hinweis].
 * from = ab welcher Phase sie im Plan vorkommen.
 */
export function radWorkouts() {
  return [
    { id: 'regen', name: 'Regeneration 15 Min', kind: 'Regeneration', from: 1, parts: [[900, 45, 55, 'ganz locker, 85–90 U/min']] },
    { id: 'grundlage', name: 'Grundlage 25 Min', kind: 'Grundlage', from: 1, parts: [...RAD_WARM, [1380, 65, 75, 'Sprechtempo, 85–95 U/min'], ...RAD_COOL] },
    { id: 'gleichmaessig', name: 'Gleichmäßig 20 Min', kind: 'Gleichmäßige Belastung', from: 1, parts: [...RAD_WARM, [1200, 70, 78, 'gleichmäßig, 90 U/min'], ...RAD_COOL] },
    ...RAD_IDS.map((id) => ({ id, name: RAD[id].name, kind: { kadenz: 'Trittfrequenz', tempo: 'Tempo', sweetspot: 'Tempo', schwelle: 'Intervalle', vo2: 'Intervalle', sprints: 'Intervalle', ueberunter: 'Intervalle' }[id], from: RAD[id].from, parts: [...RAD_WARM, ...RAD[id].main, ...RAD_COOL] })),
  ];
}
/** Abschnitte einer geplanten Aufwind-Einheit als [Sekunden, %von, %bis, Hinweis] (andere Schritte: null). */
export const planParts = (steps) => steps.map((s) => [s.amount, s.pct?.[0] ?? null, s.pct?.[1] ?? null, s.label || '']);

/** Kurzbeschreibung der Rollen-Einheit für die Heute-Karte. */
function radInfo(p, name, main) {
  const ftp = Number(p.road.gear?.ftp) || 0;
  const peak = main.reduce((m, x) => (x[1] > m[1] ? x : m), main[0]);
  return `3 Min einrollen · Hauptteil bis ${ZONE(peak[1])} ${ftp ? `${Math.round((peak[1] * ftp) / 500) * 5}–${Math.round((peak[2] * ftp) / 500) * 5} W` : `(Anstrengung ${RPE(peak[1])}/10)`} · ausrollen${ftp ? '' : ' · mit FTP im Profil gibt es Wattvorgaben'}`;
}

const COOL = () => [st('waden', 30, 'Waden dehnen'), st('bauchatmung', 30, 'Durchatmen')];
/** Kurzes Beweglichkeitsprogramm für Regenerationstage (Hüfte, Brustwirbelsäule, Waden – rückenfreundlich). */
const MOBILITY = () => [st('hueftoeffner', 30), st('vierfuessler', 6, 'langsam, Rücken bleibt flach'), st('brustdehnung', 30), st('waden', 30), st('bauchatmung', 60, 'ruhig atmen')];

function build(type, p, date, { long = false, avoid = new Set(), lowEnergy = false, maxSec = MAX_SEC } = {}) {
  const ph = p.road.phase;
  const w = weekInPhase(p, date);
  const f = lowEnergy ? 0.8 : 1;
  const sec = (s) => Math.max(30, Math.round((s * f) / 15) * 15);
  const rand = rng(hashString(`${p.id}|road|${date}`));
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const equip = new Set(p.equipment || []);

  if (type === 'rad') {
    const warm = [radStep(p, [90, 50, 60, 'einrollen']), radStep(p, [90, 65, 75, 'steigern'])];
    const cool = [radStep(p, [60, 45, 55, 'ausrollen']), st('waden', 30, 'Waden dehnen')];
    if (long) {
      const main = [[sec(ph <= 1 ? 1380 : 1500), 65, 75, 'Sprechtempo, 85–95 U/min']];
      return { warm, main: main.map((x) => radStep(p, x)), cool, rest: 0, name: 'Rolle lang: Grundlage', info: radInfo(p, 'Grundlage', main) };
    }
    if (lowEnergy) {
      const main = [[570, 60, 70, 'gleichmäßig, 85–95 U/min']];
      return { warm, main: main.map((x) => radStep(p, x)), cool, rest: 0, name: 'Rolle: Grundlage', info: radInfo(p, 'Grundlage locker', main) };
    }
    const pool = RAD_IDS.filter((id) => RAD[id].from <= ph && (!RAD[id].week || ph > 1 || w >= RAD[id].week));
    const wo = RAD[pick(pool)];
    return { warm, main: wo.main.map((x) => radStep(p, x)), cool, rest: 0, name: `Rolle: ${wo.name}`, info: radInfo(p, wo.name, wo.main) };
  }
  if (type === 'gehen') {
    const main = [st('gehen', long ? sec(1500) : sec(Math.min(720, 540 + w * 60)), 'gleichmäßig im Sprechtempo')];
    return { warm: [], main, cool: COOL(), rest: 0 };
  }
  if (type === 'zuegig') {
    const main = [st('zuegiggehen', long ? sec(1800) : sec(Math.min(600, 480 + w * 60)), 'zügig – kurze Sätze gehen noch')];
    return { warm: [st('langsamgehen', 120, 'locker angehen')], main, cool: [st('langsamgehen', 60, 'locker auslaufen'), st('waden', 30, 'Waden dehnen')], rest: 0 };
  }
  if (type === 'lauf') {
    const warm = [st('zuegiggehen', 180, 'zügig einlaufen')];
    const cool = [st('langsamgehen', 90, 'locker ausgehen'), st('waden', 30, 'Waden dehnen')];
    const main = [];
    if (ph >= 5 && daysToRace(p, date) > 6) {
      if (long) main.push(st('joggen', sec(1200 + Math.min(w, 6) * 120), 'langer, lockerer Lauf'));
      else if (dow(date) === 3 && w >= 1) {
        main.push(st('joggen', 300, 'locker laufen'));
        for (let i = 0; i < 4; i++) main.push(st('joggen', 20, 'zügig – Wettkampftempo spüren'), st('gehen', 40, 'gehen'));
        main.push(st('joggen', 120, 'locker laufen'));
      } else main.push(st('joggen', sec(Math.min(720, 540 + w * 60)), 'locker – Sprechtempo'));
    } else if (ph >= 5) {
      main.push(st('joggen', 300, 'locker – nur in Bewegung bleiben'));
    } else {
      const [run, walk, reps0] = WALK_RUN[Math.min(w, WALK_RUN.length - 1)];
      const reps = lowEnergy ? Math.max(1, reps0 - 1) : long ? reps0 * 2 : reps0;
      for (let i = 0; i < reps; i++) {
        main.push(st('joggen', run, 'locker laufen'));
        if (walk && i < reps - 1) main.push(st('gehen', walk, 'gehen'));
      }
    }
    return { warm, main, cool, rest: 0 };
  }
  if (type === 'kraft') {
    const usable = (id) => !avoid.has(id) && (!byId[id].equip || byId[id].equip.some((e) => equip.has(e)));
    const ids = [];
    let finisher = null;
    for (const [slot, pool0] of Object.entries(KRAFT[ph])) {
      // Phase 1: erst zwei Wochen erhöhte Liegestütze, dann am Boden
      const pool = ph === 1 && slot === 'druck' ? [w < 2 ? 'tischliegestuetz' : 'bodenliegestuetz'] : pool0;
      const ok = pool.filter(usable);
      if (slot === 'wade') { finisher = ok.length ? pick(ok) : null; continue; }
      // Mit Hantel lieber die Hantel-Variante, sonst Abwechslung
      const withGear = ok.filter((id) => byId[id].equip);
      const choice = withGear.length && rand() < 0.65 ? pick(withGear) : ok.length ? pick(ok) : null;
      if (choice) ids.push(choice);
    }
    const label = (id) => GEAR_LABEL[id] || (equip.has('kurzhantel') && HANTEL_EXTRA[id]) || undefined;
    let g = f; // Mengenfaktor: wird kleiner, falls zwei Runden sonst nicht in 15 Minuten passen
    const amt = (id) => Math.max(byId[id].unit === 'sek' ? 15 : 4, Math.round(AMOUNT[id][ph - 1] * g));
    const roundOf = (r) => ids.map((id) => ({ ...st(id, amt(id), label(id)), round: r }));
    const warm = [
      equip.has('band') ? st('band_pullapart', 12, 'Schultern aufwärmen') : st('armschwung', 30, 'locker aufwärmen'),
      st('hueftoeffner', 20, 'Hüfte öffnen'), st('kniebeuge', 8, 'ohne Gewicht, ruhig'),
    ].filter((x) => !avoid.has(x.id));
    const cool = [st('waden', 30, 'Waden dehnen'), st('brustdehnung', 30, 'Brust dehnen')];
    // Wade (und ab Phase 4 Fußgelenk-Hüpfer) als Abschluss nach dem Zirkel
    const fin = [finisher, ph >= 4 && w >= 2 && usable('pogo') ? 'pogo' : null].filter(Boolean)
      .flatMap((id) => [1, 2].map((set) => ({ ...st(id, amt(id), set === 1 ? 'Abschluss – Satz 1' : 'Abschluss – Satz 2') })));
    const REST = 12;
    const mainOf = (n) => [...Array.from({ length: n }, (_, i) => roundOf(i + 1)).flat(), ...fin];
    let rounds = lowEnergy ? 2 : maxSec > MAX_SEC ? 4 : 3;
    const fits = (n) => total([...warm, ...mainOf(n), ...cool], REST) <= maxSec;
    while (rounds > (maxSec < MAX_SEC ? 1 : 2) && !fits(rounds)) rounds--;
    while (!fits(rounds) && g > 0.5) g -= 0.1;
    const names = ids.map((id) => byId[id].name).join(' · ');
    return { warm, main: mainOf(rounds), cool, rest: REST, name: `Kraftzirkel · ${rounds} ${rounds === 1 ? 'Runde' : 'Runden'}`, info: `${names}${fin.length ? ` · danach ${[...new Set(fin.map((x) => byId[x.id].name))].join(' und ')}` : ''}` };
  }
  // Regeneration: locker auf der Rolle (oder gehen) und Beweglichkeit
  const mob = MOBILITY();
  if (type === 'mobil') return { warm: [], main: mob, cool: [], rest: 10 };
  if (p.road.gear?.rolle) {
    return { warm: [radStep(p, [sec(540), 45, 55, 'ganz locker, Beine ausschütteln'])], main: mob, cool: [], rest: 10, name: 'Regeneration: Rolle locker + Beweglichkeit', info: '9 Min ganz locker rollen, dann Hüfte, Brustwirbelsäule und Waden' };
  }
  return { warm: [st('langsamgehen', 300, 'locker gehen')], main: mob, cool: [], rest: 10 };
}

const total = (steps, rest) => steps.reduce((t, x) => t + exerciseSeconds(x), 0) + rest * Math.max(0, steps.length - 1);

/** Hält die Einheit unter max Sekunden: erst Hauptteil von hinten kürzen, dann Zeitabschnitte strecken/stauchen. */
export function fitSteps({ warm: warm0, main, cool: cool0, rest }, max) {
  let m = main.map((x) => ({ ...x }));
  const warm = warm0.map((x) => ({ ...x }));
  const cool = cool0.map((x) => ({ ...x }));
  const all = () => [...warm, ...m, ...cool];
  while (total(all(), rest) > max && m.length > 1) m.pop();
  if (total(all(), rest) > max) {
    const over = total(all(), rest) - max;
    const timed = m.filter((x) => exerciseSeconds(x) && x.amount >= 60 && !x.unit && ['rolle', 'gehen', 'zuegiggehen', 'joggen', 'langsamgehen'].includes(x.id));
    const T = timed.reduce((t, x) => t + x.amount, 0);
    if (T > over) timed.forEach((x) => { x.amount = Math.floor((x.amount * (T - over)) / T / 5) * 5; });
  }
  // Immer noch zu lang (sehr kurze Zeitwahl): auch lange Zeitabschnitte beim Ein- und Ausleiten stauchen, nie unter 30 s
  if (total(all(), rest) > max) {
    const over = total(all(), rest) - max;
    const timed = [...warm, ...cool].filter((x) => exerciseSeconds(x) && x.amount >= 120 && !x.unit && ['rolle', 'gehen', 'zuegiggehen', 'langsamgehen'].includes(x.id));
    const T = timed.reduce((t, x) => t + x.amount, 0);
    if (T) timed.forEach((x) => { x.amount = Math.max(30, Math.floor((x.amount * Math.max(0, T - over)) / T / 5) * 5); });
  }
  return all();
}

/** Wählbare Zeit für heute (Minuten). */
export const TIME_CHOICES = [5, 10, 15, 20, 30, 45, 60];
/** Höchstens so lange, wenn das Befinden angepasst ist (keine langen Einheiten an Warntagen). */
export const REDUCED_MAX_MIN = 20;

/**
 * Mehr Zeit sinnvoll füllen – ohne mehr Laufen oder mehr Last für Rücken und Wade:
 * Rolle bekommt Grundlage, Gehen wird länger, beim Geh-Lauf kommt zügiges Gehen dazu, Regeneration wird länger locker.
 */
function extend(type, p, parts, max) {
  const cur = total([...parts.warm, ...parts.main, ...parts.cool], parts.rest);
  const rem = Math.floor((max - cur) / 15) * 15;
  if (rem < 90) return parts;
  const out = { ...parts, warm: [...parts.warm], main: [...parts.main], cool: [...parts.cool] };
  if (type === 'rad') out.main.push(radStep(p, [rem, 65, 75, 'Grundlage, Sprechtempo']));
  else if (type === 'gehen' || type === 'zuegig') out.main = out.main.map((x, i) => (i === 0 ? { ...x, amount: x.amount + rem } : x));
  else if (type === 'lauf') out.main.push(st('zuegiggehen', rem, 'zügig gehen – der Laufanteil bleibt wie geplant'));
  else if (type === 'kraft') {
    if (p.road.gear?.rolle) out.cool.unshift(radStep(p, [rem, 55, 70, 'locker ausrollen nach dem Zirkel']));
    else out.cool.unshift(st('zuegiggehen', rem, 'zügig gehen nach dem Zirkel'));
  } else if (type === 'regen' || type === 'mobil') {
    if (p.road.gear?.rolle) out.warm.unshift(radStep(p, [rem, 45, 55, 'ganz locker']));
    else out.warm.unshift(st('langsamgehen', rem, 'locker gehen'));
  }
  return out;
}

/**
 * Die Einheit für einen Tag. Ergebnis ist im Format des Players (wie challenges.js), dazu:
 * type (tatsächlich), planned, level, reasons, advice, long, wanted (gewählte Minuten oder null).
 * minutes: verfügbare Zeit 5–60 (sonst aus p.cal.time[date]); an angepassten Tagen höchstens 20 Minuten.
 */
export function sessionFor(p, date, { long = false, minutes = null } = {}) {
  const planned = plannedType(p, date);
  const safe = safety(p, date, planned);
  const type = safe.type;
  const base = { slot: ROAD_SLOT, type, planned, level: safe.level, reasons: safe.reasons, advice: safe.advice, phase: p.road.phase, long };
  if (type === 'ruhe' || type === 'wettkampf') {
    return { ...base, title: TYPES[type].title, icon: TYPES[type].icon, steps: [], rest: 0, rounds: 1, durationSec: 0, minutes: 0 };
  }
  const ci = checkinOf(p, date);
  const wanted = minutes ?? p.cal?.time?.[date]?.min ?? null;
  const allowLong = !wanted && long && ['rad', 'gehen', 'zuegig', 'lauf'].includes(type) && safe.level === 'ok';
  let max = allowLong ? LONG_SEC : MAX_SEC;
  if (wanted) max = Math.max(5, Math.min(wanted, safe.level === 'ok' ? 60 : REDUCED_MAX_MIN)) * 60;
  let parts = build(type, p, date, { long: allowLong, avoid: safe.avoid, lowEnergy: safe.light || (ci?.kind !== 'road' && ci?.energy === 1), maxSec: max });
  parts.main = parts.main.filter((x) => !safe.avoid.has(x.id));
  if (!parts.main.length) parts.main = build('regen', p, date).main;
  if (max <= 10 * 60) parts = { ...parts, warm: parts.warm.slice(0, 1), cool: parts.cool.slice(-1) }; // kurze Zeit: knapp ein- und ausleiten
  if (max > MAX_SEC && !allowLong) parts = extend(type, p, parts, max);
  const steps = fitSteps(parts, max);
  const title = parts.name || (allowLong ? `${TYPES[type].title} (lang)` : TYPES[type].title);
  const rounds = Math.max(1, ...steps.map((s) => s.round || 1));
  return { ...base, long: allowLong, wanted, capped: !!wanted && safe.level !== 'ok' && wanted > REDUCED_MAX_MIN, info: parts.info || '', readiness: readiness(ci)?.score ?? null, ...summarize(ROAD_SLOT, title, TYPES[type].icon, steps, parts.rest, rounds), type, planned };
}

/** Lohnt sich ein Hinweis auf längere Einheiten? (5 km dauern zu Beginn eher 35–45 Minuten.) */
export const longHint = (p) => p.road.phase >= 3;

// ---------- Woche ----------

/** Montag bis Sonntag der Woche von date mit geplanter Art und Erledigt-Status. */
export function weekPlan(p, date) {
  const monday = addDays(date, -dow(date));
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(monday, i);
    const type = d === date ? sessionFor(p, d).type : plannedType(p, d);
    return {
      date: d, type, title: TYPES[type].title, today: d === date, past: d < date,
      done: p.sessions.some((s) => s.date === d && s.slot === ROAD_SLOT && !s.partial),
    };
  });
}

// ---------- Phasen ----------

const roadSessions = (p, from, to) => p.sessions.filter((s) => s.slot === ROAD_SLOT && !s.partial && s.date >= from && s.date <= to);
/** Letzte n vollständige Road-Einheiten bis heute, nach Datum sortiert. */
const lastRoad = (p, today, n) => p.sessions.filter((s) => s.slot === ROAD_SLOT && !s.partial && s.date <= today)
  .sort((a, b) => a.date.localeCompare(b.date)).slice(-n);

/** Tage mit Rücken- oder Wadenbeschwerden im Zeitraum (aus dem täglichen Befinden). */
export function painDays(p, today, days, regions = KEY_REGIONS) {
  let n = 0;
  // ab v0.22.0 zählen auch Einträge der Beschwerdekarte (Stärke > 0)
  const logDays = new Set(activePains(p).filter((e) => e.intensity > 0 && regions.includes(PAIN_REGIONS[e.region]?.coarse)).map((e) => e.date));
  for (let i = 0; i < days; i++) {
    const d = addDays(today, -i);
    const ci = checkinOf(p, d);
    if ((ci && !ci.skipped && ((ci.pain || []).some((r) => regions.includes(r)) || ci.acute)) || logDays.has(d)) n++;
  }
  return n;
}

/** Bester Testwert der letzten 6 Wochen. */
export function bestTest(p, type, today) {
  const from = addDays(today, -42);
  const vals = (p.road.tests || []).filter((t) => t.type === type && t.date >= from && t.date <= today).map((t) => t.value);
  return vals.length ? Math.max(...vals) : null;
}

/**
 * Kriterien für den Schritt in die nächste Phase. Jedes Kriterium mit Erklärung.
 * Körpergewicht ist bewusst kein Kriterium.
 */
export function phaseCheck(p, today) {
  const n = p.road.phase;
  const req = REQUIREMENTS[n];
  if (!req) return { phase: n, next: null, criteria: [], ready: false };
  const weeks = diffDays(today, p.road.phaseSince) / 7;
  const [need, window] = req.sessions;
  const done = roadSessions(p, addDays(today, -(window - 1)), today).length;
  const pain = painDays(p, today, req.painFree);
  const recent = lastRoad(p, today, 6);
  const hard = recent.filter((s) => s.feedback === 'schwer').length;
  const criteria = [
    { id: 'zeit', label: `Mindestens ${req.minWeeks} Wochen in dieser Phase`, detail: `${Math.floor(weeks)} von ${req.minWeeks} Wochen`, met: weeks >= req.minWeeks },
    { id: 'konstanz', label: `${need} Einheiten in ${window / 7} Wochen`, detail: `${done} von ${need}`, met: done >= need },
    { id: 'beschwerden', label: `${req.painFree} Tage ohne nennenswerte Rücken- oder Wadenbeschwerden`, detail: pain <= 1 ? (pain ? 'ein einzelner Tag – das ist in Ordnung' : 'keine') : `${pain} Tage mit Beschwerden`, met: pain <= 1 },
    { id: 'belastung', label: 'Die Einheiten fühlen sich meist passend an', detail: recent.length < 3 ? 'noch zu wenige Einheiten' : `${hard} von ${recent.length} zuletzt „zu anstrengend“`, met: recent.length >= 3 && hard <= 2 },
    ...req.tests.map(([type, min]) => {
      const t = TESTS[type];
      const best = bestTest(p, type, today);
      return {
        id: `test:${type}`, test: type, label: t.bool ? t.label : `${t.label}: mindestens ${min} ${t.unit}`,
        detail: best == null ? 'noch nicht getestet' : t.bool ? (best >= 1 ? 'geschafft' : 'noch nicht geschafft') : `bisher ${best} ${t.unit}`,
        met: best != null && best >= min,
      };
    }),
  ];
  return { phase: n, next: n + 1, criteria, ready: criteria.every((c) => c.met) };
}

/** Rückschritt vorschlagen? Nur Vorschlag – entschieden wird vom Menschen. */
export function stepBack(p, today) {
  const pain = painDays(p, today, 7);
  const recent = lastRoad(p, today, 4);
  const hard = recent.filter((s) => s.feedback === 'schwer').length;
  if (pain >= 3) return { suggest: true, reason: `An ${pain} der letzten 7 Tage hattest du Rücken- oder Wadenbeschwerden.` };
  if (recent.length >= 4 && hard >= 3) return { suggest: true, reason: `${hard} der letzten ${recent.length} Einheiten waren zu anstrengend.` };
  return { suggest: false, reason: '' };
}

/** Phase wechseln (vor, zurück oder selbst gewählt) – mit Begründung im Verlauf. */
export function setPhase(p, phase, date, reason) {
  const to = Math.max(1, Math.min(5, phase));
  if (to === p.road.phase) return false;
  p.road.phase = to;
  p.road.phaseSince = date;
  (p.road.phaseHistory ||= []).push({ date, phase: to, reason });
  p.road.updatedAt = date;
  return true;
}

/** Warum bin ich in dieser Phase? Kurzer, ehrlicher Text. */
export function phaseWhy(p, today) {
  const ph = phaseOf(p);
  const last = (p.road.phaseHistory || []).filter((h) => h.phase === ph.n).at(-1);
  const since = diffDays(today, p.road.phaseSince);
  const how = !last || last.reason === 'Start' ? 'Jeder Weg zu den 5 km beginnt hier.' : last.reason;
  return `Seit ${since === 0 ? 'heute' : since === 1 ? 'gestern' : `${since} Tagen`} in Phase ${ph.n}. ${how}`;
}

/** Neuer Belastungstest. */
export function addTest(p, type, value, date) {
  const id = Math.random().toString(36).slice(2, 10);
  (p.road.tests ||= []).push({ id, type, value: Number(value), date });
  p.road.updatedAt = date;
  return id;
}
