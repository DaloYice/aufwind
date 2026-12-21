// Ausdauer-Auswertung: Rolle (NP, Watt je Puls, Entkopplung, Zonen, Vergleich mit Hinweisen), Laufen (Gehanteil, Pace, Bestwerte), Zwift-Export.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/core/endurance.js';
import * as road from '../js/core/road.js';
import * as I from '../js/core/importers.js';
import { makeFit } from './helpers/import-fixtures.mjs';

const steady = (min, w, hr) => ({ step: 5, pw: Array(min * 12).fill(w), hr: Array(min * 12).fill(hr) });

test('NP: gleichmäßig = Schnitt, Intervalle höher; unter 5 Min keine Angabe', () => {
  assert.equal(E.normalizedPower(Array(120).fill(200)), 200);
  const iv = [].concat(...Array(10).fill([...Array(12).fill(300), ...Array(12).fill(100)]));
  assert.ok(E.normalizedPower(iv) > 220, String(E.normalizedPower(iv)));
  assert.equal(E.normalizedPower(Array(50).fill(200)), null);
});

test('Watt je Pulsbereich und Puls je Leistungsbereich – nur Bereiche ab 2 Minuten', () => {
  const s = { step: 5, pw: [...Array(36).fill(150), ...Array(24).fill(250), ...Array(12).fill(400)], hr: [...Array(36).fill(124), ...Array(24).fill(155), ...Array(12).fill(170)] };
  const b = E.bins(s);
  assert.deepEqual(b.hrPw['120'], [150, 3]);
  assert.equal(b.hrPw['150'][0], 250);
  assert.deepEqual(b.pwHr['140'], [124, 3]);
  assert.equal(b.hrPw['170'], undefined); // nur 1 Minute
  assert.equal(E.bins({ step: 5, pw: [100], hr: [null] }), null);
});

test('Entkopplung: steigt der Puls bei gleicher Leistung, ist sie positiv; unter 20 Min keine Angabe', () => {
  const s = { step: 5, pw: Array(360).fill(180), hr: [...Array(180).fill(130), ...Array(180).fill(140)] };
  assert.equal(E.decoupling(s), 7.1);
  assert.equal(E.decoupling(steady(10, 180, 130)), null);
});

test('Zonen nur mit FTP; Zeit in Zonen', () => {
  assert.equal(E.zoneWatts(null), null);
  const z = E.zoneWatts(200);
  assert.equal(z[1].wLo, 112);
  assert.equal(z[1].wHi, 150);
  assert.equal(E.zoneOf(150, 200).n, 2);
  assert.equal(E.zoneOf(151, 200).n, 3);
  const t = E.timeInZones({ step: 5, pw: [100, 150, 210, 400] }, 200);
  assert.deepEqual(t, [5, 5, 0, 5, 0, 0, 5]);
  assert.equal(E.timeInZones({ step: 5, pw: [100] }, 0), null);
});

test('Vergleich: Watt bei gleichem Puls, Hinweise bei kurzer Zeit, anderer Dauer, draußen, Intervallen', () => {
  const ride = (id, date, w, extra = {}) => ({ id, date, slot: 'import', sport: 'rolle', durationSec: 2400, metrics: { avgPower: w, avgHr: 130, np: w, hrPw: { 130: [w, 15] } }, ...extra });
  const list = [ride('a', '2026-11-01', 150), ride('b', '2026-11-15', 160), ride('c', '2026-12-01', 170, { sport: 'rad' }),
    ride('d', '2026-12-10', 175, { durationSec: 600, metrics: { avgPower: 140, avgHr: 130, np: 175, hrPw: { 130: [175, 3] } } })];
  assert.deepEqual(E.commonBins(list), [130]);
  const c = E.compare(list, 130);
  assert.deepEqual(c.points.map((x) => x.value), [150, 160, 170, 175]);
  assert.deepEqual(c.points[0].flags, []);
  assert.ok(c.points[2].flags.includes('draußen gefahren'));
  assert.ok(c.points[3].flags.includes('nur kurz in diesem Bereich'));
  assert.ok(c.points[3].flags.includes('deutlich andere Dauer'));
  assert.ok(c.points[3].flags.includes('Intervalle (ungleichmäßig)'));
  assert.equal(c.limited, true);
  assert.deepEqual(E.compare([ride('x', '2026-12-01', 1)], 150).points, []);
});

test('Gehanteil: aus Plan-Abschnitten (zusammenhängend) und geschätzt aus dem Verlauf', () => {
  const wr = E.walkRunOf([{ id: 'zuegiggehen', amount: 180 }, { id: 'joggen', amount: 300 }, { id: 'joggen', amount: 20 }, { id: 'gehen', amount: 40 }, { id: 'joggen', amount: 60 }, { id: 'waden', amount: 30 }]);
  assert.deepEqual(wr, { runSec: 380, walkSec: 220, longestRunSec: 320, src: 'plan' });
  assert.equal(E.walkRunOf([{ id: 'kniebeuge', amount: 10 }]), null);
  const byCad = E.walkRunFromStream({ step: 5, cad: [80, 82, 55, 56, 81, 160] });
  assert.equal(byCad.runSec, 20); // 160 zählt beide Beine → 80
  assert.equal(byCad.walkSec, 10);
  assert.equal(byCad.longestRunSec, 10);
  assert.equal(byCad.src, 'geschaetzt');
  const bySpd = E.walkRunFromStream({ step: 5, spd: [2.2, 1.3, 1.2, null, 2.0] });
  assert.equal(bySpd.by, 'spd');
  assert.equal(bySpd.runSec, 10);
});

test('Laufen: Pace nur mit Distanz, Laufanteil, Bestwerte, Schuhe, Wochen', () => {
  const p = { sessions: [
    { id: 'r1', date: '2026-12-01', slot: 'road', type: 'lauf', durationSec: 1200, walkRun: { runSec: 540, walkSec: 660, longestRunSec: 180, src: 'plan' }, run: { distanceM: 2000, shoeId: 'sh1' } },
    { id: 'r2', date: '2026-12-08', slot: 'import', sport: 'lauf', durationSec: 900, metrics: { distanceM: 2500, avgHr: 150 } },
    { id: 'r3', date: '2026-12-15', slot: 'lauftimer', type: 'lauf', sport: 'lauf', durationSec: 1500, walkRun: { runSec: 1200, walkSec: 300, longestRunSec: 600, src: 'plan' } },
    { id: 'x', date: '2026-12-15', slot: 'road', type: 'kraft', durationSec: 900 },
  ], shoes: [{ id: 'sh1', name: 'Test' }] };
  const list = E.runs(p);
  assert.equal(list.length, 3);
  const i1 = E.runInfo(list[0]);
  assert.equal(i1.paceSec, 600);
  assert.equal(i1.runShare, 45);
  assert.equal(i1.distSrc, 'eingetragen');
  assert.equal(E.runInfo(list[2]).paceSec, null); // ohne Distanz keine Pace
  assert.equal(E.fmtPace(366), '6:06 /km');
  assert.equal(E.runInfo({ id: 'z', date: '2026-12-01', slot: 'lauftimer', durationSec: 60, run: { distanceM: 1600 } }).paceSec, null); // 0:38 /km = Messfehler
  const b = E.runBests(list);
  assert.equal(b.longestRun.id, 'r3');
  assert.equal(b.longestDist.id, 'r2');
  assert.equal(b.fastestKm.id, 'r2'); // r1 hat zu viel Gehanteil für „schnellste Pace“
  assert.equal(E.shoeKm(p, 'sh1'), 2);
  const w = E.weekly(list, '2026-12-16', 4);
  assert.equal(w.length, 4);
  assert.equal(w.at(-1).n, 1);
  assert.equal(w.at(-2).km, 2.5);
});

test('Geh-Lauf-Timer als Player-Einheit', () => {
  const c = E.walkRunSession({ run: 90, walk: 60, reps: 4 });
  assert.equal(c.steps.filter((s) => s.id === 'joggen').length, 4);
  assert.equal(c.steps.filter((s) => s.id === 'gehen').length, 3);
  assert.equal(c.rest, 0);
  assert.equal(c.durationSec, 180 + 4 * 90 + 3 * 60 + 120);
  assert.match(c.title, /4 × 1.5 Min/);
});

test('Zwift: .zwo aus Bibliothek und Plan, Trittfrequenz und Hinweise übernommen', () => {
  const ws = road.radWorkouts();
  assert.ok(ws.length >= 9);
  const tempo = ws.find((w) => w.id === 'tempo');
  const zwo = E.toZwo({ name: tempo.name, description: 'Test & mehr', parts: tempo.parts });
  assert.match(zwo, /<sportType>bike<\/sportType>/);
  assert.match(zwo, /<Warmup Duration="90" PowerLow="0.50" PowerHigh="0.60"/);
  assert.match(zwo, /<SteadyState Duration="150" Power="0.835" Cadence="90">/);
  assert.match(zwo, /<Cooldown Duration="60" PowerLow="0.55" PowerHigh="0.45"/);
  assert.match(zwo, /Test &amp; mehr/);
  assert.equal((zwo.match(/<SteadyState/g) || []).length, 1 + 6);
  assert.equal(E.zwoName('Rolle: Tempo 3 × 2½ Min'), 'Aufwind - Rolle Tempo 3 × 2 Min.zwo');
  const plan = road.planParts([{ id: 'rolle', amount: 120, pct: [50, 60], label: 'einrollen' }, { id: 'waden', amount: 30, label: 'Waden' }]);
  assert.deepEqual(plan, [[120, 50, 60, 'einrollen'], [30, null, null, 'Waden']]);
  assert.equal((E.toZwo({ name: 'x', parts: plan }).match(/Duration=/g) || []).length, 1); // Dehnen nicht als Fahrabschnitt
});

test('Plan der Rolle merkt sich %FTP je Abschnitt', () => {
  const p = { id: 'p1', sessions: [], equipment: [], checkins: {}, road: road.newRoad({ date: '2026-12-01', ftp: null }), cal: { days: {}, plan: {}, time: {}, events: [] } };
  let date = '2026-12-01';
  for (let i = 0; i < 7 && road.plannedType(p, date) !== 'rad'; i++) date = `2026-12-0${2 + i}`;
  const c = road.sessionFor(p, date);
  assert.equal(c.type, 'rad');
  assert.ok(c.steps.filter((s) => s.id === 'rolle').every((s) => Array.isArray(s.pct)));
});

test('Import: Verlauf liefert NP, Watt je Puls und Gehanteil in den Messwerten', () => {
  const ride = I.parseFit(makeFit());
  const m = I.metricsOf(ride);
  assert.ok(m.np >= m.avgPower, `${m.np} ${m.avgPower}`);
  assert.ok(Object.keys(m.hrPw).length >= 1);
  const run = I.parseFit(makeFit({ sport: 1, sub: 0, power: false }));
  const mr = I.metricsOf(run);
  assert.equal(mr.np, undefined);
  assert.ok(mr.walkRun && mr.walkRun.src === 'geschaetzt');
});
