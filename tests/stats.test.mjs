// Statistik, Berichte, Meilensteine und Chronik.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/core/stats.js';
import * as road from '../js/core/road.js';
import { addDays } from '../js/core/dates.js';

const T = '2026-12-21'; // Montag
const base = () => ({ id: 'p1', sessions: [], checkins: {}, exLog: {}, pains: [], diary: {}, removedAt: {}, logs: { weight: [] }, body: { milestones: [], reached: {} }, equipment: [], cal: { days: {}, plan: {}, time: {}, events: [] } });
let n = 0;
const sess = (date, min, extra = {}) => ({ id: `s${++n}`, date, slot: 'extra', durationSec: min * 60, feedback: 'passt', ...extra });

test('Zeiträume: fest, eigen (vertauscht, nicht über heute), Vorzeitraum gleich lang', () => {
  const r = S.rangeOf(7, T);
  assert.deepEqual([r.from, r.to], ['2026-12-15', T]);
  const c = S.rangeOf('eigen', T, { from: '2027-01-05', to: '2026-12-01' });
  assert.deepEqual([c.from, c.to], ['2026-12-01', T]);
  const pr = S.previousRange(r);
  assert.deepEqual([pr.from, pr.to], ['2026-12-08', '2026-12-14']);
});

test('Sportarten: Road-Typ, Import-Sport, Challenges', () => {
  assert.equal(S.kindOf({ slot: 'road', type: 'rad' }), 'rad');
  assert.equal(S.kindOf({ slot: 'road', type: 'mobil' }), 'regen');
  assert.equal(S.kindOf({ slot: 'import', sport: 'rolle' }), 'rad');
  assert.equal(S.kindOf({ slot: 'lauftimer', sport: 'lauf' }), 'lauf');
  assert.equal(S.kindOf({ slot: 'morning' }), 'alltag');
  assert.equal(S.kindOf({ slot: 'extra', cats: { kraft: 300 } }), 'kraft');
  assert.equal(S.kindOf({ slot: 'program' }), 'workout');
});

test('Zusammenfassung: Minuten, Tage, Konstanz, fehlende Daten bleiben null', () => {
  const p = base();
  // zwei volle Wochen (Mo 30.11.–So 13.12.): erste mit 2 Trainingstagen, zweite mit 1
  p.sessions.push(sess('2026-11-30', 20), sess('2026-12-02', 30), sess('2026-12-02', 10, { slot: 'morning' }), sess('2026-12-09', 15));
  const s = S.summary(p, { from: '2026-11-30', to: '2026-12-13' }, T);
  assert.equal(s.sessions, 4);
  assert.equal(s.minutes, 75);
  assert.equal(s.activeDays, 3);
  assert.equal(s.weeks.length, 2);
  assert.equal(s.consistency, 50);
  assert.equal(s.sleep, null);
  assert.equal(s.readiness, null);
  assert.equal(s.weight, null);
  assert.equal(s.byKind.alltag, 10);
  // Schlaf nur aus vorhandenen Check-ins, Gewicht als 7-Tage-Schnitt
  p.checkins['2026-12-01'] = { kind: 'road', sleepH: 6, readiness: 80 };
  p.checkins['2026-12-03'] = { kind: 'road', sleepH: 7, readiness: 60 };
  p.logs.weight.push({ date: '2026-11-30', value: 100 }, { date: '2026-12-13', value: 98 });
  const s2 = S.summary(p, { from: '2026-11-30', to: '2026-12-13' }, T);
  assert.deepEqual(s2.sleep, { avg: 6.5, n: 2 });
  assert.equal(s2.readiness.avg, 70);
  assert.equal(s2.weight.change, -2);
  const d = S.delta(s2, S.summary(p, { from: '2026-11-16', to: '2026-11-29' }, T));
  assert.equal(d.minutes, 75);
  assert.equal(d.sleep, null); // davor keine Daten → kein Vergleich
});

test('Plan: absolviert, ausgelassen, Ruhetag eingehalten; krank zählt nicht als verpasst', () => {
  const p = base();
  p.road = road.newRoad({ date: '2026-12-07' });
  const days = Array.from({ length: 7 }, (_, i) => addDays('2026-12-07', i));
  const types = Object.fromEntries(days.map((d) => [d, road.plannedType(p, d)]));
  const train = days.filter((d) => types[d] !== 'ruhe');
  const restDays = days.filter((d) => types[d] === 'ruhe');
  assert.ok(train.length >= 3 && restDays.length >= 1);
  p.sessions.push(sess(train[0], 30, { slot: 'road', type: types[train[0]] }));
  p.cal.days[train[1]] = { status: 'krank' };
  const s = S.summary(p, { from: '2026-12-07', to: '2026-12-13' }, T);
  assert.equal(s.plan.sick, 1);
  assert.equal(s.plan.done, 1);
  assert.equal(s.plan.rest, restDays.length);
  assert.equal(s.plan.restKept, restDays.length);
  assert.equal(s.plan.planned, train.length - 1);
  assert.ok(s.plan.missed >= 1);
});

test('Bestleistungen: nur echte Verbesserungen, nicht der erste Wert', () => {
  const p = base();
  p.exLog.liegestuetz = [{ date: '2026-12-01', best: 10 }, { date: '2026-12-05', best: 12 }, { date: '2026-12-08', best: 11 }, { date: '2026-12-10', best: 14 }];
  const r = S.recordsIn(p, '2026-12-01', T);
  assert.deepEqual(r.map((x) => [x.date, x.value, x.prev]), [['2026-12-05', 12, 10], ['2026-12-10', 14, 12]]);
});

test('Berichte: Zeiträume, Vergleich, Empfehlungen (Gesundheit zuerst)', () => {
  assert.deepEqual(S.reportRange('woche', '2026-12-17'), { from: '2026-12-14', to: '2026-12-20' });
  assert.deepEqual(S.reportRange('monat', '2026-02-10'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(S.reportRange('jahr', T), { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(S.shiftAnchor('monat', '2026-01-31', 1), '2026-02-01');
  const p = base();
  p.sessions.push(sess('2026-12-15', 30), sess('2026-12-17', 20, { rated: 'beschwerden', issue: true }));
  p.checkins['2026-12-16'] = { kind: 'road', sleepH: 5, readiness: 40 };
  const rep = S.report(p, 'woche', '2026-12-17', T);
  assert.equal(rep.cur.minutes, 50);
  assert.ok(rep.notes.some((x) => x.kind === 'warn' && /Schlaf/.test(x.text)));
  assert.ok(/Erholung/.test(rep.advice[0]));
  assert.ok(!rep.advice.some((a) => /mehr trainieren|steigern/i.test(a) && !/nicht steigern/.test(a)));
  // Beschwerden-Muster → erste Empfehlung ist Abklärung, kein Steigern
  for (const d of ['2026-12-14', '2026-12-16', '2026-12-18']) p.pains.push({ id: `x${d}`, date: d, region: 'wade_l', intensity: 4, at: d });
  const rep2 = S.report(p, 'woche', '2026-12-17', T);
  assert.ok(/abklären/.test(rep2.advice[0]));
});

test('Meilensteine aus Daten: 100 Minuten, regelmäßiger Monat, 5 km, Gewicht, Phase', () => {
  const p = base();
  for (let i = 0; i < 5; i++) { const w = addDays('2026-11-02', i * 7); p.sessions.push(sess(w, 15), sess(addDays(w, 2), 15)); }
  p.sessions.push(sess('2026-12-12', 40, { slot: 'import', sport: 'lauf', run: { distanceM: 5100 } }));
  p.body.reached = { 95: '2026-12-01' };
  p.body.target = 95;
  p.road = road.newRoad({ date: '2026-11-01' });
  p.road.phaseHistory.push({ date: '2026-12-05', phase: 2, reason: 'Kriterien erfüllt' });
  const m = Object.fromEntries(S.milestones(p, T).map((x) => [x.id, x]));
  assert.equal(m.min100.date, '2026-11-23'); // siebte Einheit: 7 × 15 = 105 Minuten
  assert.equal(m.monat1.date, '2026-11-29'); // vierte Woche in Folge mit 2 Tagen
  assert.equal(m.km5.date, '2026-12-12');
  assert.equal(m.km1.date, '2026-12-12');
  assert.match(m.kg95.label, /Zielgewicht/);
  assert.equal(m.phase1.date, '2026-12-05');
  const ch = S.chronicle(p, T);
  assert.equal(ch.at(-1).kind, 'start');
  assert.ok(ch[0].date >= ch[1].date);
  // ohne Daten: alles offen, nichts erfunden
  assert.ok(S.milestones(base(), T).every((x) => x.date === null));
});

test('Heatmap und Wochenminuten', () => {
  const p = base();
  p.sessions.push(sess('2026-12-14', 20), sess('2026-12-14', 10), sess('2026-12-20', 5));
  assert.deepEqual(S.heatmap(p, '2026-12-14', '2026-12-20'), { '2026-12-14': 30, '2026-12-20': 5 });
  const w = S.weeklyMinutes(p, '2026-12-14', '2026-12-20');
  assert.equal(w.length, 1);
  assert.equal(w[0].min, 35);
});
