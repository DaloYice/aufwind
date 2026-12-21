// Import: FIT, TCX, GPX, Strava-CSV, ZIP/GZ, Doppelte, Übernahme. Testdateien werden hier erzeugt (keine echten Nutzerdaten).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../js/core/importers.js';

import { enc, pack, makeFit, TCX, GPX, CSV, makeZip } from './helpers/import-fixtures.mjs';

test('FIT: Session-Werte, Rolle erkannt, komprimierte Zeitstempel, Verlauf in 5-s-Schritten', () => {
  const a = I.parseFit(makeFit());
  assert.equal(a.sport, 'rolle');
  assert.equal(a.startAt, '2026-12-20T17:00:00.000Z');
  assert.equal(a.durationSec, 595);
  assert.equal(a.elapsedSec, 600);
  assert.equal(a.distanceM, 4980);
  assert.equal(a.avgPower, 200);
  assert.equal(a.maxHr, 152);
  assert.equal(a.kcal, 180);
  assert.equal(a.stream.step, 5);
  assert.equal(a.stream.pw.length, 121);
  assert.ok(a.stream.hr.every((x) => x >= 100 && x <= 140));
  const run = I.parseFit(makeFit({ sport: 1, sub: 0, power: false }));
  assert.equal(run.sport, 'lauf');
  assert.equal(run.avgPower, null); // nicht erfinden
  assert.equal(run.stream.pw, undefined);
  assert.throws(() => I.parseFit(new Uint8Array(20)), /FIT/);
});

test('TCX: Runden summiert, Puls gewichtet, Verlauf', () => {
  const a = I.parseTcx(TCX);
  assert.equal(a.sport, 'lauf');
  assert.equal(a.durationSec, 900);
  assert.equal(a.distanceM, 2100);
  assert.equal(a.avgHr, 142);
  assert.equal(a.maxHr, 165);
  assert.equal(a.kcal, 210);
  assert.ok(a.stream.hr.length > 10);
});

test('GPX: Distanz aus Koordinaten (nicht gespeichert), Höhenmeter, Name entschlüsselt', () => {
  const a = I.parseGpx(GPX);
  assert.equal(a.sport, 'gehen');
  assert.equal(a.name, 'Abendspaziergang & Hund');
  assert.equal(a.durationSec, 1800);
  assert.ok(Math.abs(a.distanceM - 667) < 5, String(a.distanceM));
  assert.ok(a.elevGain > 0);
  assert.equal(a.avgPower, null);
  assert.ok(!JSON.stringify(a).includes('52.42'), 'Koordinaten dürfen nicht im Ergebnis stehen');
});

test('Strava-CSV: Datum (UTC), doppelte Spalten, Anführungszeichen; Fehlerzeile gemeldet', () => {
  const r = I.parseStravaCsv(CSV);
  assert.equal(r.items.length, 2);
  assert.equal(r.errors.length, 1);
  const [ride, run] = [r.items.find((x) => x.extId === 'strava:111'), r.items.find((x) => x.extId === 'strava:222')];
  assert.equal(ride.sport, 'rolle');
  assert.equal(ride.startAt, '2026-12-20T17:00:00.000Z');
  assert.equal(ride.durationSec, 595);
  assert.equal(ride.distanceM, 4980);
  assert.equal(ride.avgPower, 200);
  assert.equal(run.name, 'Lauf, kurz');
  assert.equal(run.startAt, '2026-12-17T06:12:03.000Z');
  assert.equal(run.distanceM, 2500);
  assert.equal(run.avgPower, null);
  assert.equal(I.stravaDate('1. Dez. 2026, 06:12:03'), Date.UTC(2026, 11, 1, 6, 12, 3));
});

test('Strava-ZIP: CSV verbindet Name/ID mit der .fit.gz-Datei; .gz und gespeicherte Einträge', async () => {
  const fitGz = await pack(makeFit(), 'gzip');
  const zip = await makeZip([['activities.csv', enc.encode(CSV), 8], ['activities/111.fit.gz', fitGz, 0], ['activities/999.tcx', enc.encode(TCX), 8], ['profile.csv', enc.encode('x'), 0]]);
  const r = await I.parseInputs([{ name: 'export_123.zip', data: zip }]);
  assert.equal(r.items.length, 3);
  const ride = r.items.find((x) => x.extId === 'strava:111');
  assert.equal(ride.name, 'Zwift – Watopia');
  assert.equal(ride.format, 'FIT (Strava-Export)');
  assert.ok(ride.stream?.pw?.length > 100);
  assert.ok(r.items.some((x) => x.format === 'TCX'));
  assert.ok(r.errors.some((e) => /Datum nicht erkannt/.test(e.msg)));
  const single = await I.parseInputs([{ name: 'ride.fit.gz', data: fitGz }, { name: 'notiz.txt', data: enc.encode('x') }]);
  assert.equal(single.items.length, 1);
  assert.match(single.errors[0].msg, /nicht unterstützt/);
});

test('Doppelte: gleiche Datei, gleicher Start, ähnliche Aufwind-Einheit am selben Tag', async () => {
  const fit = makeFit();
  const { items } = await I.parseInputs([{ name: 'a.fit', data: fit }, { name: 'b.fit', data: fit.slice() }]);
  const p = { sessions: [], imports: [] };
  let c = I.checkDuplicates(p, items);
  assert.equal(c[0].action, 'import');
  assert.equal(c[1].dup, 'gleich'); // zweimal dieselbe Fahrt im selben Import
  p.imports.push({ id: 'i1', hashes: [items[0].hash] });
  assert.equal(I.checkDuplicates(p, items)[0].dup, 'datei');
  const q = { sessions: [{ id: 's1', date: '2026-12-20', slot: 'road', type: 'rad', title: 'Rolle: Tempo', durationSec: 840 }], imports: [] };
  c = I.checkDuplicates(q, [items[0]]);
  assert.equal(c[0].dup, 'aehnlich');
  assert.equal(c[0].action, 'merge');
  assert.equal(c[0].matchId, 's1');
  const r = { sessions: [{ id: 's2', date: '2026-12-20', slot: 'road', type: 'kraft', title: 'Kraftzirkel', durationSec: 840 }], imports: [] };
  assert.equal(I.checkDuplicates(r, [items[0]])[0].dup, null); // Kraft ist keine Radfahrt
});

test('Übernahme: Einheit mit Herkunft, Messwerten und Kategorie', () => {
  const a = I.parseFit(makeFit());
  const s = I.sessionFromImport({ ...a, extId: 'strava:1' }, 'imp1');
  assert.equal(s.slot, 'import');
  assert.equal(s.src, 'import:strava');
  assert.equal(s.cats.ausdauer, 595);
  assert.equal(s.metrics.avgPower, 200);
  assert.equal(s.metrics.avgCad, 90);
  assert.equal(s.hasStream, true);
  assert.equal(I.sportOf('Weight Training'), 'kraft');
  assert.equal(I.sportOf('9'), 'lauf');
  assert.equal(I.sportOf('Radfahrt'), 'rad');
});
