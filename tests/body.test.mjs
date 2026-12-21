// Gewicht & Körper: Schnitt, Trend, Ziele, Zwischenziele – ohne erfundene Werte.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/core/body.js';
import { addDays } from '../js/core/dates.js';

const series = (start, from, perDay, n, step = 1) =>
  Array.from({ length: n }, (_, i) => ({ date: addDays(from, i * step), value: Math.round((start + perDay * i * step) * 10) / 10 }));

test('7-Tage-Schnitt nutzt nur die letzten 7 Kalendertage', () => {
  const e = [{ date: '2026-12-01', value: 100 }, { date: '2026-12-05', value: 102 }, { date: '2026-12-09', value: 104 }];
  const m = B.movingAvg(e);
  assert.equal(m[0].avg, 100);
  assert.equal(m[1].avg, 101);
  assert.equal(m[2].avg, 103); // 01.12. liegt 8 Tage zurück → nicht mehr dabei
});

test('Kein Schnitt für einen alten Stand, kein Trend bei zu wenig Daten', () => {
  const e = [{ date: '2026-11-01', value: 110 }];
  assert.equal(B.current(e, '2026-12-01').avg, null);
  assert.equal(B.weeklyTrend(e, '2026-11-02'), null);
  assert.equal(B.weeklyTrend(series(110, '2026-12-01', -0.1, 3), '2026-12-03'), null);
  assert.equal(B.trendNote(null, 110).tone, 'unknown');
});

test('Trend in kg pro Woche und Einordnung', () => {
  const e = series(114, '2026-11-20', -0.1, 28); // −0,7 kg/Woche
  const t = B.weeklyTrend(e, '2026-12-17');
  assert.ok(Math.abs(t + 0.7) < 0.05, `Trend ${t}`);
  assert.equal(B.trendNote(t, 112).tone, 'ok');
  assert.equal(B.trendNote(-1.6, 112).tone, 'warn'); // > 1 %/Woche → sachlicher Hinweis statt Lob
  assert.equal(B.trendNote(0.1, 112).tone, 'flat');
  assert.equal(B.trendNote(0.6, 112).tone, 'up');
});

test('Monatsübersicht mit Veränderung zum Vormonat', () => {
  const e = [{ date: '2026-11-03', value: 114 }, { date: '2026-11-20', value: 113 }, { date: '2026-12-02', value: 112 }, { date: '2026-12-20', value: 111 }];
  const m = B.monthly(e);
  assert.deepEqual(m.map((r) => [r.month, r.avg, r.change]), [['2026-11', 113.5, null], ['2026-12', 111.5, -2]]);
});

test('Fortschritt zum Ziel aus dem 7-Tage-Schnitt, begrenzt auf 0–100', () => {
  const e = [{ date: '2026-12-01', value: 114 }, { date: '2026-12-15', value: 107 }, { date: '2026-12-16', value: 107 }];
  const g = B.goalProgress(e, 100, '2026-12-16');
  assert.equal(g.pct, 50);
  assert.equal(g.left, 7);
  assert.equal(B.goalProgress([{ date: '2026-12-01', value: 114 }, { date: '2026-12-02', value: 116 }], 100, '2026-12-02').pct, 0);
  assert.equal(B.goalProgress([], 100), null);
});

test('Zwischenziel zählt erst, wenn der Schnitt aus ≥ 3 Werten es erreicht – ein einzelner Tiefwert reicht nicht', () => {
  const body = { target: 100, milestones: [110], reached: {} };
  let e = [{ date: '2026-12-01', value: 112 }, { date: '2026-12-02', value: 109.5 }];
  assert.deepEqual(B.updateMilestones(body, e), []);
  e = [...e, { date: '2026-12-03', value: 110.5 }, { date: '2026-12-04', value: 109.0 }, { date: '2026-12-05', value: 108.8 }];
  assert.deepEqual(B.updateMilestones(body, e), [110]);
  assert.equal(body.reached[110], '2026-12-05');
  // bleibt erreicht, auch wenn es wieder hochgeht
  assert.deepEqual(B.updateMilestones(body, [...e, { date: '2026-12-06', value: 112 }]), []);
  assert.equal(body.reached[110], '2026-12-05');
});

test('Zwischenzielliste in Zielrichtung, Vorschläge nur unter dem Start', () => {
  const list = B.milestoneList({ target: 95, milestones: [105, 110, 100] }, [{ date: '2026-12-01', value: 114 }]);
  assert.deepEqual(list.map((x) => x.kg), [110, 105, 100, 95]);
  assert.ok(list.at(-1).final);
  assert.deepEqual(B.suggestMilestones(114, 95), [110, 105, 100]);
  assert.deepEqual(B.suggestMilestones(110, 100), [105]);
  assert.deepEqual(B.suggestMilestones(null, 100), []);
});

test('Plausibilitätsprüfung der Eingaben', () => {
  assert.equal(B.validate('weight', 114), '');
  assert.match(B.validate('weight', 1140), /zwischen/);
  assert.match(B.validate('fat', NaN), /Zahl/);
  assert.match(B.validate('xyz', 1), /Unbekannt/);
});
