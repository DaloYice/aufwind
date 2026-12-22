// Erinnerungen (§26): Arten, Ruhezeit, Hauptschalter, Server-Prüfung, Push-Zeitplan.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../js/core/remind.js';
import { dueReminders, reminderPayload } from '../push/schedule.js';

const T = '2026-12-21'; // Montag

test('Ruhezeit: auch über Mitternacht', () => {
  const q = { from: '22:00', to: '07:00' };
  assert.equal(N.inQuiet(N.toMin('23:30'), q), true);
  assert.equal(N.inQuiet(N.toMin('06:59'), q), true);
  assert.equal(N.inQuiet(N.toMin('07:00'), q), false);
  assert.equal(N.inQuiet(N.toMin('12:00'), { from: '12:00', to: '14:00' }), true);
  assert.equal(N.inQuiet(600, null), false);
  assert.equal(N.inQuiet(null, q), false); // ohne Uhrzeit nie „in der Ruhezeit“
});

test('Standard: alles aus, keine Einträge', () => {
  const n = N.defaults();
  assert.ok(Object.keys(N.KINDS).every((k) => n[k].on === false));
  assert.deepEqual(N.entriesFor(n, T), []);
});

test('Einträge: Training/Ruhe nach Plan, Gewicht an Wochentagen, Trinken, Wochenbericht, Wettkampf; Ruhezeit filtert', () => {
  const n = N.defaults();
  for (const k of Object.keys(N.KINDS)) n[k].on = true;
  n.water = { on: true, from: '06:00', to: '12:00', every: 3 };
  const plan = (d) => (d === T ? 'training' : d === '2026-12-22' ? 'rest' : d === '2026-12-23' ? 'training' : null);
  const e = N.entriesFor(n, T, { plan, raceDate: '2026-12-28' });
  const by = Object.fromEntries(e.map((x) => [x.s, x]));
  assert.deepEqual(by.training.d, [T, '2026-12-23']);
  assert.deepEqual(by.regen.d, ['2026-12-22']);
  assert.deepEqual(by.weight.w, [0, 3]);
  assert.deepEqual(by.weekly.w, [0]);
  assert.ok(!by.water0600, '06:00 liegt in der Ruhezeit (22–7)');
  assert.ok(by.water0900 && by.water1200);
  assert.deepEqual([by.race7.d, by.race7.n, by.race1.d], [['2026-12-21'], 7, ['2026-12-27']]);
  // Hauptschalter
  assert.deepEqual(N.entriesFor({ ...n, off: true }, T, { plan }), []);
  // Uhrzeit in der Ruhezeit → Eintrag entfällt
  n.checkin.at = '06:30';
  assert.ok(!N.entriesFor(n, T, { plan }).some((x) => x.k === 'checkin'));
});

test('Fällig: Tag, Wochentag, Fenster, Ruhezeit', () => {
  const list = [{ k: 'weight', s: 'weight', at: '07:15', w: [0] }, { k: 'training', s: 'training', at: '17:00', d: ['2026-12-22'] }, { k: 'checkin', s: 'checkin', at: '07:30' }];
  assert.deepEqual(N.dueEntries(list, T, 7 * 60 + 40, null).map((x) => x.s), ['weight', 'checkin']);
  assert.deepEqual(N.dueEntries(list, '2026-12-22', 7 * 60 + 40, null).map((x) => x.s), ['checkin']); // Dienstag: kein Gewicht
  assert.deepEqual(N.dueEntries(list, '2026-12-22', 17 * 60 + 5, null).map((x) => x.s), ['training']);
  assert.deepEqual(N.dueEntries(list, T, 9 * 60, null), []);
  assert.deepEqual(N.dueEntries(list, T, 7 * 60 + 40, { from: '07:00', to: '08:00' }), []);
});

test('Server-Prüfung der Einträge: nur bekannte Arten und Formate', () => {
  assert.deepEqual(N.cleanEntries(undefined), []);
  assert.equal(N.cleanEntries([{ k: 'x', s: 'xxx', at: '07:00' }]), null);
  assert.equal(N.cleanEntries([{ k: 'weight', s: 'weight', at: '7 Uhr' }]), null);
  assert.equal(N.cleanEntries([{ k: 'weight', s: 'weight', at: '07:00', w: [9] }]), null);
  assert.equal(N.cleanEntries([{ k: 'training', s: 'training', at: '07:00', d: ['morgen'] }]), null);
  assert.equal(N.cleanEntries(Array(25).fill({ k: 'checkin', s: 'checkin', at: '07:00' })), null);
  const ok = N.cleanEntries([{ k: 'race', s: 'race7', at: '18:00', d: ['2026-12-21'], n: 7, extra: 'weg' }]);
  assert.deepEqual(ok, [{ k: 'race', s: 'race7', at: '18:00', d: ['2026-12-21'], n: 7 }]);
  assert.equal(N.cleanQuiet({ from: '22:00', to: '07:00' }).from, '22:00');
  assert.equal(N.cleanQuiet({ from: 'x' }), undefined);
});

test('Push-Zeitplan: weitere Arten, Ruhezeit auch für Morgen/Abend, Hauptschalter', () => {
  const rec = { tz: 'Europe/Berlin', people: [
    { pid: 'p1', name: 'Anna', morning: '06:30', evening: '', quiet: { from: '22:00', to: '07:00' }, extra: [{ k: 'checkin', s: 'checkin', at: '07:30' }] },
    { pid: 'p2', name: 'Ben', morning: '07:30', evening: '', off: true },
  ] };
  const due = dueReminders(rec, new Date('2026-12-21T06:35:00Z')); // 07:35 Berlin
  assert.deepEqual(due.map((d) => `${d.pid}:${d.slot}`), ['p1:checkin']);
  assert.deepEqual(dueReminders(rec, new Date('2026-12-21T05:35:00Z')), [], '06:35 liegt in der Ruhezeit');
  const pl = reminderPayload(due[0]);
  assert.match(pl.title, /Wie geht es dir/);
  assert.equal(pl.tag, 'aufwind-checkin');
  assert.ok(!/\d+\s?kg|Puls|Schmerz/.test(JSON.stringify(N.payloadFor({ k: 'weight', s: 'weight' }))), 'keine Gesundheitswerte im Text');
});
