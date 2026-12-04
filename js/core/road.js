// Road to 5K – regelbasierte, überprüfbare Trainingsplanung (bewusst ohne KI).
// Grundsätze (Vault: Projekte/Aufwind/Road to 5K - Plan):
//  • Reguläre Einheit höchstens 15 Minuten inklusive Auf- und Abwärmen (MAX_SEC). Länger nur freiwillig (long).
//  • Der Plan hängt nur von Datum, Phase und heutigem Befinden ab – verpasste Tage werden nie nachgeholt.
//  • Phasenwechsel nach Kriterien (Konstanz, Beschwerdefreiheit, Belastungstests) – nie nach Körpergewicht.
//  • Sicherheitsregeln gehen vor: Beschwerden → schonen oder ersetzen; akut/zunehmend → keine Belastung, Abklärung.
//  • Die App stellt keine Diagnosen und gibt keine medizinische Trainingsfreigabe.
import { summarize, exerciseSeconds, hashString, rng } from './challenges.js';
import { STRAIN, PAIN_LABELS } from '../data/focus.js';
import { checkinOf } from './checkin.js';
import { addDays, diffDays, fromKey } from './dates.js';

export const MAX_SEC = 15 * 60;
export const LONG_SEC = 35 * 60;
export const DEFAULT_RACE = '2027-06-13';
export const ROAD_SLOT = 'road';
/** Beschwerden, die für den 5-km-Weg besonders zählen (Vorgeschichte Rücken und Wade). */
export const KEY_REGIONS = ['ruecken', 'wade'];

/** Tagesarten. kind: grobe Gruppe für Statistik und Regeln. */
export const TYPES = {
  rad: { title: 'Rollentrainer', icon: '🚴', kind: 'ausdauer', desc: 'Gelenkschonende Ausdauer auf der Rolle.' },
  gehen: { title: 'Gehen', icon: '🚶', kind: 'ausdauer', desc: 'Gleichmäßig gehen im Sprechtempo.' },
  zuegig: { title: 'Zügig gehen', icon: '🚶‍♂️', kind: 'ausdauer', desc: 'Zügiges Gehen als Vorbereitung auf das Laufen.' },
  lauf: { title: 'Geh-Lauf', icon: '🏃', kind: 'lauf', desc: 'Laufabschnitte im Wechsel mit Gehpausen.' },
  kraft: { title: 'Kraft & Stabilität', icon: '💪', kind: 'kraft', desc: 'Waden, Gesäß, Beine und Rumpf – rückenfreundlich.' },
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
    focus: ['Gelenkschonende Ausdauer auf Rolle und zu Fuß', 'Mobilität', 'Leichte Ganzkörper-Kraft', 'Noch kein Laufen, keine Sprünge'],
    week: ['rad', 'kraft', 'gehen', 'regen', 'rad', 'kraft', 'ruhe'],
  },
  {
    n: 2, name: 'Strength & Stability', de: 'Kraft & Stabilität',
    goal: 'Waden, Gesäß, Beine und Rumpf so stärken, dass sie später das Laufen tragen.',
    focus: ['Waden stufenweise aufbauen', 'Gesäß und Beine', 'Rumpf nach dem McGill-Prinzip', 'Gleichgewicht und Fußgelenke'],
    week: ['kraft', 'rad', 'kraft', 'regen', 'gehen', 'kraft', 'ruhe'],
  },
  {
    n: 3, name: 'Transition', de: 'Übergang',
    goal: 'Zügig gehen, die Ausdauer steigern und Sehnen auf die federnde Laufbelastung vorbereiten.',
    focus: ['Zügiges Gehen', 'Aerobe Ausdauer', 'Langsames Absenken für Wade und Achillessehne', 'Belastbarkeit prüfen'],
    week: ['zuegig', 'kraft', 'zuegig', 'regen', 'kraft', 'zuegig', 'ruhe'],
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
export function newRoad({ date, raceDate = DEFAULT_RACE, raceName = '5-km-Staffellauf', phase = 1, rolle = true, back = false, calf = false, notes = '', targetWeight = null } = {}) {
  return {
    active: true, startedAt: date, raceDate, raceName,
    phase, phaseSince: date, phaseHistory: [{ date, phase, reason: phase === 1 ? 'Start' : 'Start in späterer Phase (selbst gewählt)' }],
    gear: { rolle: !!rolle }, conditions: { back: !!back, calf: !!calf, notes },
    targetWeight, tests: [], updatedAt: date,
  };
}

export const phaseOf = (p) => PHASES[Math.max(1, Math.min(5, p.road?.phase || 1)) - 1];
/** Ganze Wochen seit Beginn der aktuellen Phase (für die Steigerung innerhalb der Phase). */
export const weekInPhase = (p, date) => Math.max(0, Math.floor(diffDays(date, p.road.phaseSince) / 7));
export const daysToRace = (p, date) => diffDays(p.road.raceDate, date);
const dow = (date) => (fromKey(date).getDay() + 6) % 7;

/** Geplante Tagesart (ohne Befinden). Rennwoche: kürzer werden, Tag davor Ruhe. */
export function plannedType(p, date) {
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
 * Sicherheitsregeln auf Basis des heutigen Befindens. Reine Funktion, eigenständig testbar.
 * Liefert die tatsächliche Tagesart, zu meidende Übungen und Begründungen.
 * level: ok | reduce (angepasst) | rest (heute keine Belastung) | stop (keine Belastung + Abklärung empfehlen)
 */
export function safety(p, date, planned = plannedType(p, date)) {
  const ci = checkinOf(p, date);
  const res = { type: planned, level: 'ok', avoid: new Set(), reasons: [], advice: '' };
  if (!ci || ci.skipped) return res;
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
  } else if (pain.length && (planned === 'lauf' || planned === 'zuegig') && pain.some((r) => r === 'knie' || r === 'huefte')) {
    res.level = 'reduce';
    res.type = rolle ? 'rad' : 'regen';
    res.reasons.push(`Beschwerden ${pain.map((r) => PAIN_LABELS[r]).join(', ')}: heute ${TYPES[res.type].title} statt ${TYPES[planned].title}.`);
  } else if (pain.length) {
    res.level = 'reduce';
    res.reasons.push(`Beschwerden ${pain.map((r) => PAIN_LABELS[r]).join(', ')}: belastende Übungen fallen heute weg.`);
  }

  // Wenig Energie / schlecht erholt → Krafteinheit und Lauf werden zur Regeneration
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

/** Mengen der Kraftübungen je Phase 1–5. */
const AMOUNT = {
  aufstehen: [8, 10, 12, 12, 12], wandliegestuetz: [8, 10, 12, 12, 12], fersenheben: [10, 15, 20, 20, 20],
  vierfuessler: [5, 6, 8, 8, 8], bruecke: [8, 10, 12, 12, 12], wadenhalten: [20, 30, 40, 40, 40],
  wadeneinbein: [5, 8, 12, 15, 15], wadenexzentrisch: [5, 6, 8, 10, 10], soleussitzend: [12, 15, 20, 20, 20],
  deadbug: [4, 6, 8, 8, 8], mcgillcurlup: [4, 5, 6, 6, 6], seitstuetzknie: [15, 20, 25, 30, 30],
  einbeinstand: [20, 30, 30, 30, 30], ausfallschritt: [5, 6, 8, 10, 10], einbeinbruecke: [5, 6, 8, 10, 10],
  einbeinkreuzheben: [5, 6, 6, 8, 8], pogo: [10, 15, 20, 20, 25],
};

/** Übungsgruppen je Phase: aus jeder Gruppe kommt eine Übung (Wade, Beine/Gesäß, Rumpf, Gleichgewicht/Extra). */
const KRAFT = {
  1: [['fersenheben', 'wadenhalten'], ['aufstehen', 'bruecke'], ['vierfuessler', 'wandliegestuetz'], ['wandliegestuetz', 'einbeinstand']],
  2: [['wadenhalten', 'wadeneinbein', 'soleussitzend'], ['aufstehen', 'bruecke'], ['deadbug', 'mcgillcurlup', 'seitstuetzknie', 'vierfuessler'], ['einbeinstand', 'seitstuetzknie']],
  3: [['wadeneinbein', 'wadenexzentrisch', 'soleussitzend'], ['ausfallschritt', 'aufstehen', 'einbeinbruecke'], ['deadbug', 'seitstuetzknie', 'mcgillcurlup'], ['einbeinstand', 'einbeinkreuzheben']],
  4: [['wadeneinbein', 'wadenexzentrisch'], ['ausfallschritt', 'einbeinbruecke'], ['seitstuetzknie', 'deadbug', 'vierfuessler'], ['soleussitzend', 'einbeinkreuzheben']],
  5: [['wadeneinbein', 'wadenexzentrisch'], ['ausfallschritt', 'einbeinbruecke'], ['seitstuetzknie', 'deadbug'], ['soleussitzend', 'einbeinkreuzheben']],
};
/** Wechsel aus Gehen und Laufen in Phase 4, Woche für Woche: [Laufen s, Gehen s, Wiederholungen]. */
export const WALK_RUN = [[60, 120, 3], [60, 90, 4], [90, 90, 3], [120, 90, 3], [180, 90, 2], [240, 60, 2], [300, 60, 2], [420, 0, 1], [540, 0, 1]];

const COOL = () => [st('waden', 30, 'Waden dehnen'), st('bauchatmung', 60, 'Durchatmen')];

function build(type, p, date, { long = false, avoid = new Set(), lowEnergy = false } = {}) {
  const ph = p.road.phase;
  const w = weekInPhase(p, date);
  const max = long ? LONG_SEC : MAX_SEC;
  const f = lowEnergy ? 0.8 : 1;
  const sec = (s) => Math.max(30, Math.round((s * f) / 15) * 15);

  if (type === 'rad') {
    const warm = [st('rolle', 120, 'locker einrollen')];
    let main;
    if (long) main = [st('rolle', sec(ph <= 1 ? 1500 : 1680), 'gleichmäßig im Sprechtempo')];
    else if (ph <= 1) main = [st('rolle', sec(Math.min(600, 420 + w * 60)), 'gleichmäßig im Sprechtempo')];
    else {
      main = [];
      const reps = lowEnergy ? 2 : 3;
      for (let i = 0; i < reps; i++) main.push(st('rolle', 120, 'zügig – kurze Sätze gehen noch'), st('rolle', 60, 'locker'));
    }
    return { warm, main, cool: [st('rolle', 90, 'ausrollen'), ...COOL()], rest: 0 };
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
    const rand = rng(hashString(`${p.id}|road|${date}`));
    const ids = [];
    for (const group of KRAFT[ph]) {
      const pool = group.filter((id) => !avoid.has(id) && !ids.includes(id) && (id !== 'pogo' || ph >= 4));
      if (pool.length) ids.push(pool[Math.floor(rand() * pool.length)]);
    }
    if (ph >= 4 && w >= 2 && !avoid.has('pogo')) ids.push('pogo');
    const rounds = lowEnergy || (ph === 1 && w < 2) ? 1 : 2;
    const main = [];
    for (let r = 1; r <= rounds; r++) for (const id of ids) main.push({ ...st(id, AMOUNT[id][ph - 1]), round: r });
    const warm = [st('marschsitzend', 60, 'warm werden'), st('fussgelenke', 20, 'Fußgelenke lockern')];
    return { warm, main, cool: COOL(), rest: 20 };
  }
  // regen / mobil: locker, kein Gelenk unter Druck
  const mob = [st('fussgelenke', 30), st('schulterkreisen', 30), st('brustdehnung', 30), st('waden', 30), st('kinnzurueck', 8), st('bauchatmung', 90, 'ruhig atmen')];
  if (type === 'mobil') return { warm: [], main: mob, cool: [], rest: 10 };
  return { warm: [st('langsamgehen', 300, 'locker gehen')], main: mob.filter((x) => x.id !== 'kinnzurueck'), cool: [], rest: 10 };
}

const total = (steps, rest) => steps.reduce((t, x) => t + exerciseSeconds(x), 0) + rest * Math.max(0, steps.length - 1);

/** Hält die Einheit unter max Sekunden: erst Hauptteil von hinten kürzen, dann Zeitabschnitte strecken/stauchen. */
export function fitSteps({ warm, main, cool, rest }, max) {
  let m = main.map((x) => ({ ...x }));
  const all = () => [...warm, ...m, ...cool];
  while (total(all(), rest) > max && m.length > 1) m.pop();
  if (total(all(), rest) > max) {
    const over = total(all(), rest) - max;
    const timed = m.filter((x) => exerciseSeconds(x) && x.amount >= 60 && !x.unit && ['rolle', 'gehen', 'zuegiggehen', 'joggen', 'langsamgehen'].includes(x.id));
    const T = timed.reduce((t, x) => t + x.amount, 0);
    if (T > over) timed.forEach((x) => { x.amount = Math.floor((x.amount * (T - over)) / T / 5) * 5; });
  }
  return all();
}

/**
 * Die Einheit für einen Tag. Ergebnis ist im Format des Players (wie challenges.js), dazu:
 * type (tatsächlich), planned, level, reasons, advice, long.
 */
export function sessionFor(p, date, { long = false } = {}) {
  const planned = plannedType(p, date);
  const safe = safety(p, date, planned);
  const type = safe.type;
  const base = { slot: ROAD_SLOT, type, planned, level: safe.level, reasons: safe.reasons, advice: safe.advice, phase: p.road.phase, long };
  if (type === 'ruhe' || type === 'wettkampf') {
    return { ...base, title: TYPES[type].title, icon: TYPES[type].icon, steps: [], rest: 0, rounds: 1, durationSec: 0, minutes: 0 };
  }
  const ci = checkinOf(p, date);
  const allowLong = long && ['rad', 'gehen', 'zuegig', 'lauf'].includes(type) && safe.level === 'ok';
  const parts = build(type, p, date, { long: allowLong, avoid: safe.avoid, lowEnergy: ci?.energy === 1 });
  parts.main = parts.main.filter((x) => !safe.avoid.has(x.id));
  if (!parts.main.length) parts.main = build('regen', p, date).main;
  const steps = fitSteps(parts, allowLong ? LONG_SEC : MAX_SEC);
  const title = allowLong ? `${TYPES[type].title} (lang)` : TYPES[type].title;
  const rounds = Math.max(1, ...steps.map((s) => s.round || 1));
  return { ...base, long: allowLong, ...summarize(ROAD_SLOT, title, TYPES[type].icon, steps, parts.rest, rounds), type, planned };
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
  for (let i = 0; i < days; i++) {
    const ci = checkinOf(p, addDays(today, -i));
    if (ci && !ci.skipped && ((ci.pain || []).some((r) => regions.includes(r)) || ci.acute)) n++;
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
