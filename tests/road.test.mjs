// Road to 5K: Trainingsengine, Sicherheitsregeln, Phasenkriterien.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/core/road.js';
import { byId } from '../js/data/exercises.js';
import { STRAIN } from '../js/data/focus.js';
import { addDays } from '../js/core/dates.js';
import { POSES } from '../js/data/poses.js';

const START = '2026-12-07'; // Montag
const mk = (o = {}) => ({ id: 'r1', sessions: [], checkins: {}, logs: { weight: [] }, road: R.newRoad({ date: START, back: true, calf: true, ...o }) });
const days = (from, n) => Array.from({ length: n }, (_, i) => addDays(from, i));
const ids = (s) => s.steps.map((x) => x.id);

test('Jede reguläre Einheit dauert höchstens 15 Minuten – in allen Phasen, Wochen, mit und ohne Rolle', () => {
  for (const rolle of [true, false]) {
    const p = mk({ rolle });
    for (let ph = 1; ph <= 5; ph++) {
      p.road.phase = ph;
      for (const d of days(START, 70)) {
        const s = R.sessionFor(p, d);
        assert.ok(s.durationSec <= R.MAX_SEC, `Phase ${ph}, ${d}: ${s.durationSec} s`);
        for (const st of s.steps) assert.ok(byId[st.id], `unbekannte Übung ${st.id}`);
      }
    }
  }
});

test('Jede Woche hat einen Ruhetag und eine aktive Regeneration; nie zwei Lauftage hintereinander', () => {
  for (const ph of R.PHASES) {
    assert.equal(ph.week.length, 7);
    assert.ok(ph.week.includes('ruhe'), `Phase ${ph.n} ohne Ruhetag`);
    assert.ok(ph.week.includes('regen') || ph.week.includes('mobil'), `Phase ${ph.n} ohne Regeneration`);
    const w = [...ph.week, ...ph.week];
    for (let i = 0; i < 7; i++) assert.ok(!(w[i] === 'lauf' && w[i + 1] === 'lauf'), `Phase ${ph.n}: zwei Lauftage hintereinander`);
  }
});

test('Phase 1–3: kein Laufen und keine Sprünge', () => {
  const p = mk();
  for (const ph of [1, 2, 3]) {
    p.road.phase = ph;
    for (const d of days(START, 63)) {
      const s = R.sessionFor(p, d);
      assert.ok(!ids(s).includes('joggen'), `Phase ${ph} läuft am ${d}`);
      assert.ok(!ids(s).some((id) => byId[id].jump), `Phase ${ph} springt am ${d}`);
    }
  }
});

test('Verpasste Tage werden nicht nachgeholt: der Plan hängt nicht von vergangenen Einheiten ab', () => {
  const a = mk();
  const b = mk();
  // b hat eine Woche lang nichts gemacht, a jeden Tag trainiert
  for (const d of days(START, 7)) a.sessions.push({ date: d, slot: R.ROAD_SLOT, feedback: 'passt', durationSec: 800 });
  for (const d of days(addDays(START, 7), 14)) {
    assert.deepEqual(R.sessionFor(a, d), R.sessionFor(b, d), d);
  }
});

test('Rückenbeschwerden: Lauf wird ersetzt, rückenbelastende Übungen fallen weg, Hinweis auf Abklärung', () => {
  const p = mk();
  p.road.phase = 4;
  const d = '2026-12-14'; // Montag = Lauftag in Phase 4
  assert.equal(R.plannedType(p, d), 'lauf');
  p.checkins[d] = { energy: 2, mood: 2, pain: ['ruecken'] };
  const s = R.sessionFor(p, d);
  assert.equal(s.type, 'rad');
  assert.equal(s.level, 'reduce');
  assert.ok(s.reasons.length && s.advice);
  for (const id of ids(s)) assert.ok(!STRAIN.ruecken.includes(id), id);
});

test('Wadenbeschwerden ohne Rolle: keine Wadenübung, kein Lauf', () => {
  const p = mk({ rolle: false });
  p.road.phase = 3;
  for (const d of days('2026-12-14', 7)) {
    p.checkins[d] = { energy: 2, mood: 2, pain: ['wade'] };
    const s = R.sessionFor(p, d);
    assert.ok(!['lauf', 'zuegig'].includes(s.type), `${d}: ${s.type}`);
    for (const id of ids(s)) assert.ok(!STRAIN.wade.includes(id), `${d}: ${id}`);
  }
});

test('Akute oder zunehmende Beschwerden: keine Belastung, Empfehlung zur Abklärung', () => {
  const p = mk();
  const d = '2026-12-08';
  p.checkins[d] = { energy: 3, mood: 3, pain: ['wade'], acute: true };
  const s = R.sessionFor(p, d);
  assert.equal(s.type, 'ruhe');
  assert.equal(s.level, 'stop');
  assert.equal(s.steps.length, 0);
  assert.match(s.advice, /ärztlich|physiotherap/i);
  // Auch die freiwillige lange Einheit wird nicht angeboten
  assert.equal(R.sessionFor(p, d, { long: true }).steps.length, 0);
});

test('Wenig Energie: Krafteinheit wird zur aktiven Regeneration', () => {
  const p = mk();
  const d = '2026-12-08'; // Dienstag = Kraft in Phase 1
  assert.equal(R.plannedType(p, d), 'kraft');
  p.checkins[d] = { energy: 1, mood: 2, pain: [] };
  const s = R.sessionFor(p, d);
  assert.equal(s.type, 'regen');
  assert.ok(s.reasons.some((r) => /Energie/.test(r)));
});

test('Freiwillig länger: nur Ausdauertage, nur ohne Beschwerden, höchstens 35 Minuten', () => {
  const p = mk();
  p.road.phase = 4;
  const run = '2026-12-14';
  const s = R.sessionFor(p, run, { long: true });
  assert.ok(s.long && s.durationSec > R.MAX_SEC && s.durationSec <= R.LONG_SEC, String(s.durationSec));
  assert.equal(R.sessionFor(p, '2026-12-15', { long: true }).long, false); // Krafttag
  p.checkins[run] = { energy: 2, mood: 2, pain: ['ruecken'] };
  assert.ok(R.sessionFor(p, run, { long: true }).durationSec <= R.MAX_SEC);
});

test('Rennwoche: Wettkampftag, Tag davor Ruhe', () => {
  const p = mk({ raceDate: '2027-06-13' });
  p.road.phase = 5;
  assert.equal(R.plannedType(p, '2027-06-13'), 'wettkampf');
  assert.equal(R.plannedType(p, '2027-06-12'), 'ruhe');
  assert.equal(R.sessionFor(p, '2027-06-13').steps.length, 0);
});

test('Phasenkriterien: am Anfang nicht erfüllt, mit Konstanz, Zeit und ohne Beschwerden erfüllt', () => {
  const p = mk();
  const t0 = addDays(START, 6);
  assert.equal(R.phaseCheck(p, t0).ready, false);
  const today = addDays(START, 23);
  for (const d of days(addDays(START, 3), 20).filter((_, i) => i % 2 === 0)) p.sessions.push({ date: d, slot: R.ROAD_SLOT, feedback: 'passt', durationSec: 800 });
  const c = R.phaseCheck(p, today);
  assert.equal(c.next, 2);
  assert.ok(c.ready, JSON.stringify(c.criteria.filter((x) => !x.met)));
  // Drei Tage mit Wadenbeschwerden → nicht bereit
  for (const d of days(addDays(today, -5), 3)) p.checkins[d] = { energy: 2, mood: 2, pain: ['wade'] };
  assert.equal(R.phaseCheck(p, today).ready, false);
});

test('Körpergewicht ist kein Kriterium für den Phasenwechsel', () => {
  const p = mk();
  const today = addDays(START, 23);
  for (const d of days(addDays(START, 3), 20).filter((_, i) => i % 2 === 0)) p.sessions.push({ date: d, slot: R.ROAD_SLOT, feedback: 'passt', durationSec: 800 });
  const before = R.phaseCheck(p, today);
  p.logs.weight = [{ date: START, value: 140 }, { date: today, value: 139 }];
  p.road.targetWeight = 90;
  assert.deepEqual(R.phaseCheck(p, today), before);
  assert.ok(!before.criteria.some((c) => /gewicht|kg|bmi/i.test(c.label)));
});

test('Phase 2 braucht Belastungstests; Werte älter als 6 Wochen zählen nicht', () => {
  const p = mk();
  R.setPhase(p, 2, START, 'Test');
  const today = addDays(START, 35);
  for (const d of days(addDays(START, 14), 21).filter((_, i) => i % 2 === 0)) p.sessions.push({ date: d, slot: R.ROAD_SLOT, feedback: 'passt', durationSec: 800 });
  assert.equal(R.phaseCheck(p, today).ready, false);
  R.addTest(p, 'wade1', 16, addDays(today, -60));
  R.addTest(p, 'seitstuetz', 35, today);
  assert.equal(R.phaseCheck(p, today).ready, false);
  R.addTest(p, 'wade1', 16, today);
  assert.equal(R.phaseCheck(p, today).ready, true);
});

test('Rückschritt wird nur vorgeschlagen (bei gehäuften Beschwerden)', () => {
  const p = mk();
  R.setPhase(p, 3, START, 'Test');
  const today = addDays(START, 10);
  assert.equal(R.stepBack(p, today).suggest, false);
  for (const d of days(addDays(today, -4), 3)) p.checkins[d] = { energy: 2, mood: 2, pain: ['ruecken'] };
  const sb = R.stepBack(p, today);
  assert.equal(sb.suggest, true);
  assert.equal(p.road.phase, 3, 'Phase darf sich nicht automatisch ändern');
});

test('Phasenwechsel wird mit Begründung im Verlauf festgehalten', () => {
  const p = mk();
  assert.ok(R.setPhase(p, 2, '2027-01-10', 'Kriterien erfüllt'));
  assert.equal(p.road.phase, 2);
  assert.equal(p.road.phaseSince, '2027-01-10');
  assert.equal(p.road.phaseHistory.at(-1).reason, 'Kriterien erfüllt');
  assert.equal(R.setPhase(p, 2, '2027-01-11', 'nochmal'), false);
  assert.match(R.phaseWhy(p, '2027-01-12'), /Phase 2/);
});

test('Wochenplan: 7 Tage ab Montag, heute markiert', () => {
  const p = mk();
  const w = R.weekPlan(p, '2026-12-10');
  assert.equal(w.length, 7);
  assert.equal(w[0].date, '2026-12-07');
  assert.equal(w.filter((d) => d.today).length, 1);
  assert.equal(w[6].type, 'ruhe');
});

test('Neue Road-Übungen haben Figuren und erscheinen nicht in den täglichen Challenges', () => {
  for (const id of ['rolle', 'zuegiggehen', 'wadenhalten', 'wadeneinbein', 'wadenexzentrisch', 'soleussitzend', 'deadbug', 'mcgillcurlup', 'seitstuetzknie', 'pogo']) {
    assert.ok(POSES[id], `Figur fehlt: ${id}`);
    assert.equal(byId[id].special, 'road', id);
  }
});

test('Abgleich: Belastungstests und Phasenverlauf beider Geräte bleiben erhalten', async () => {
  const { mergeProfile } = await import('../js/core/syncdata.js');
  const a = { ...mk(), updatedAt: '2027-01-02T10:00:00Z', logs: { weight: [], steps: [], waist: [], hip: [] } };
  const b = JSON.parse(JSON.stringify(a));
  b.updatedAt = '2027-01-03T10:00:00Z';
  R.addTest(a, 'wade1', 12, '2027-01-01');
  R.addTest(b, 'seitstuetz', 30, '2027-01-02');
  R.setPhase(b, 2, '2027-01-03', 'Kriterien erfüllt');
  const m = mergeProfile(a, b);
  assert.equal(m.road.phase, 2);
  assert.equal(m.road.tests.length, 2);
  assert.equal(m.road.phaseHistory.length, 2);
});
