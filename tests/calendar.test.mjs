// Kalender + Coach 2: Status, Verschieben, Alternativen, Zeitwahl, Ampel, Zustände, ICS, Abgleich.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/core/road.js';
import * as C from '../js/core/calendar.js';
import { addDays } from '../js/core/dates.js';
import { byId } from '../js/data/exercises.js';

const START = '2026-12-07'; // Montag
const TODAY = '2026-12-21'; // Montag
const mk = (o = {}) => ({ id: 'r1', sessions: [], checkins: {}, logs: { weight: [] }, cal: C.emptyCal(), road: { ...R.newRoad({ date: START, back: true, calf: true, ...o }), active: true } });
const week = (p, monday) => Array.from({ length: 7 }, (_, i) => R.plannedType(p, addDays(monday, i)));

test('Krank und trainingsfrei machen den Tag zum Ruhetag; der Tag danach ist behutsamer', () => {
  const p = mk({ phase: 2 });
  const d = Array.from({ length: 7 }, (_, i) => addDays(TODAY, i)).find((x) => R.plannedType(p, x) === 'kraft');
  C.setStatus(p, d, 'krank');
  assert.equal(R.plannedType(p, d), 'ruhe');
  const s = R.sessionFor(p, d);
  assert.equal(s.level, 'rest');
  assert.match(s.reasons[0], /krank/);
  C.setStatus(p, d, null);
  assert.equal(R.plannedType(p, d), 'kraft');
  C.setStatus(p, addDays(d, -1), 'krank');
  const after = R.sessionFor(p, d);
  assert.equal(after.type, 'regen');
  assert.match(after.reasons.join(' '), /Gestern krank/);
});

test('Verschieben tauscht zwei Tage; Wettkampf bleibt fest; Regeln warnen', () => {
  const p = mk({ phase: 4 });
  const types = week(p, TODAY);
  const lauf = types.indexOf('lauf'), ruhe = types.indexOf('ruhe');
  const r = C.moveDay(p, addDays(TODAY, lauf), addDays(TODAY, ruhe), TODAY);
  assert.equal(r.ok, true);
  assert.equal(R.plannedType(p, addDays(TODAY, ruhe)), 'lauf');
  assert.equal(R.plannedType(p, addDays(TODAY, lauf)), 'ruhe');
  assert.equal(C.moveDay(p, '2026-12-14', TODAY, TODAY).ok, false); // Vergangenheit
  p.road.raceDate = addDays(TODAY, 3);
  assert.match(C.moveDay(p, addDays(TODAY, 3), addDays(TODAY, 1), TODAY).error, /Wettkampftag/);
  // zwei Lauftage hintereinander → Warnung
  const q = mk({ phase: 4 });
  const t = week(q, TODAY);
  const i = t.indexOf('lauf');
  const j = t.findIndex((x, k) => k === i + 1 || k === i - 1);
  C.setDayType(q, addDays(TODAY, j), 'lauf');
  assert.ok(C.checkWeek(q, TODAY).some((w) => /zwei Lauftage/.test(w)));
});

test('Alternativen: kein Lauf als Ersatz, Kraft nur gegen Mobilität, immer Regeneration und Ruhe', () => {
  const p = mk({ phase: 4, rolle: true });
  for (let i = 0; i < 7; i++) {
    const d = addDays(TODAY, i);
    const t = R.plannedType(p, d);
    const alt = C.alternatives(p, d);
    if (t !== 'lauf') assert.ok(!alt.includes('lauf'), `${t}: ${alt}`);
    if (t === 'kraft') assert.deepEqual(alt.filter((x) => !['regen', 'mobil', 'ruhe'].includes(x)), []);
    if (t !== 'ruhe' && t !== 'wettkampf') assert.ok(alt.includes('ruhe'));
  }
  const d = addDays(TODAY, week(p, TODAY).indexOf('kraft'));
  C.setDayType(p, d, 'mobil');
  assert.equal(R.plannedType(p, d), 'mobil');
  assert.match(C.coachNote(p, d), /Von dir gewählt/);
  C.setDayType(p, d, null);
  assert.equal(R.plannedType(p, d), 'kraft');
});

test('Zeitwahl 5–60 Min: Einheit passt in die Zeit, mehr Zeit bedeutet nicht mehr Laufen, Warntage höchstens 20 Min', () => {
  for (const ph of [1, 3, 4]) {
    const p = mk({ phase: ph, rolle: true });
    for (let i = 0; i < 14; i++) {
      const d = addDays(TODAY, i);
      const base = R.sessionFor(p, d);
      if (!base.steps.length) continue;
      const runBase = base.steps.filter((s) => s.id === 'joggen').reduce((t, s) => t + s.amount, 0);
      for (const m of R.TIME_CHOICES) {
        const s = R.sessionFor(p, d, { minutes: m });
        assert.ok(s.durationSec <= Math.max(m * 60, 6 * 60) + 30, `Phase ${ph} ${base.type} ${m} Min: ${s.durationSec}s`);
        const run = s.steps.filter((x) => x.id === 'joggen').reduce((t, x) => t + x.amount, 0);
        assert.ok(run <= runBase, `mehr Laufen bei ${m} Min (${run} > ${runBase})`);
        for (const st of s.steps) assert.ok(byId[st.id], st.id);
        if (m >= 30 && base.type !== 'ruhe') assert.ok(s.durationSec >= base.durationSec, `${base.type} ${m} Min wird kürzer`);
      }
    }
  }
  const p = mk({ phase: 2 });
  const d = addDays(TODAY, week(p, TODAY).indexOf('kraft'));
  p.checkins[d] = R.readinessCheckin({ sleep: 1, energy: 1, legs: 3, stress: 2, back: 0, calf: 0, other: [] }); // 50 von 100 → angepasst
  const s = R.sessionFor(p, d, { minutes: 45 });
  assert.ok(s.durationSec <= R.REDUCED_MAX_MIN * 60 + 30);
  assert.equal(s.capped, true);
});

test('Ampel: unbekannt ohne Check-in, rot bei Krankheit oder akut, gelb bei Warnzeichen, sonst grün', () => {
  assert.equal(R.ampel(null), 'unbekannt');
  assert.equal(R.ampel({ skipped: true }), 'unbekannt');
  const ok = { sleep: 3, energy: 3, legs: 3, stress: 3, back: 0, calf: 0, other: [], motivation: 3, wellbeing: 3 };
  assert.equal(R.ampel(R.readinessCheckin(ok)), 'gruen');
  assert.equal(R.ampel(R.readinessCheckin({ ...ok, sleep: 1, energy: 1 })), 'gelb');
  assert.equal(R.ampel(R.readinessCheckin({ ...ok, back: 1 })), 'gelb');
  assert.equal(R.ampel(R.readinessCheckin({ ...ok, calf: 2 })), 'rot');
  const sick = R.readinessCheckin({ ...ok, wellbeing: 1 });
  assert.equal(R.ampel(sick), 'rot');
  const p = mk();
  p.checkins[TODAY] = sick;
  assert.equal(R.sessionFor(p, TODAY).type, 'ruhe');
  assert.equal(R.ampel(R.readinessCheckin({ ...ok, sleepH: 5.5 })), 'gelb'); // zu kurzer Schlaf
  assert.equal(R.ampel(R.readinessCheckin({ ...ok, legs: 2 })), 'gelb'); // leichter Muskelkater
  const short = R.readinessCheckin({ ...ok, sleepH: 5 });
  assert.ok(R.readiness(short).factors.some((f) => /5 h/.test(f.label)));
});

test('Beschwerden im letzten Training machen die nächste Einheit leichter', () => {
  const p = mk({ phase: 2 });
  const d = addDays(TODAY, week(p, TODAY).findIndex((t, i) => i > 0 && !['ruhe', 'regen', 'mobil'].includes(t)));
  p.sessions.push({ id: 'x', date: addDays(d, -1), slot: R.ROAD_SLOT, title: 'Kraftzirkel', issue: true, durationSec: 600 });
  const s = R.sessionFor(p, d);
  assert.equal(s.level, 'reduce');
  assert.match(s.reasons.join(' '), /Beschwerden/);
});

test('Tageszustände: absolviert, angepasst, ausgelassen, geplant, krank', () => {
  const p = mk({ phase: 2 });
  const days = Array.from({ length: 7 }, (_, i) => addDays('2026-12-14', i));
  const training = days.filter((d) => !['ruhe', 'regen', 'mobil'].includes(R.plannedType(p, d)));
  p.sessions.push({ date: training[0], slot: R.ROAD_SLOT, type: R.plannedType(p, training[0]), durationSec: 900 });
  p.sessions.push({ date: training[1], slot: R.ROAD_SLOT, type: R.plannedType(p, training[1]), durationSec: 600, adjusted: true });
  C.setStatus(p, training[3], 'krank');
  assert.equal(C.dayInfo(p, training[0], TODAY).state, 'absolviert');
  assert.equal(C.dayInfo(p, training[1], TODAY).state, 'angepasst');
  assert.equal(C.dayInfo(p, training[2], TODAY).state, 'ausgelassen');
  assert.equal(C.dayInfo(p, training[3], TODAY).state, 'krank');
  const next = addDays(TODAY, week(p, TODAY).findIndex((t) => !['ruhe', 'regen', 'mobil'].includes(t)));
  assert.equal(C.dayInfo(p, next, TODAY).state, 'geplant');
});

test('Eigene Einheiten: wöchentlich wiederkehrend, bis-Datum, einzelner Termin ausgelassen', () => {
  const p = mk();
  const e = C.newEvent({ date: TODAY, title: 'Betriebssport', kind: 'training', type: 'rad', time: '18:00', minutes: 60, repeat: { dows: [0, 2] , until: '2027-01-31' } });
  e.skip.push('2026-12-23');
  p.cal.events.push(e);
  assert.equal(C.eventsOn(p, TODAY).length, 1);
  assert.equal(C.eventsOn(p, '2026-12-22').length, 0);
  assert.equal(C.eventsOn(p, '2026-12-23').length, 0);
  assert.equal(C.eventsOn(p, '2026-12-28').length, 1);
  assert.equal(C.eventsOn(p, '2027-02-01').length, 0);
  assert.match(C.validateEvent({ date: TODAY, repeat: { dows: [1], until: '2026-12-01' } }), /vor dem Start/);
});

test('Monatsraster und Jahresübersicht', () => {
  const g = C.monthGrid(2026, 11); // Dezember 2026 beginnt Dienstag
  assert.equal(g[0][0], null);
  assert.equal(g[0][1], '2026-12-01');
  assert.equal(g.flat().filter(Boolean).length, 31);
  const p = mk();
  p.sessions.push({ date: '2026-12-15', slot: 'extra', durationSec: 1800 });
  const y = C.yearSummary(p, 2026, TODAY);
  assert.equal(y[11].minutes, 30);
  assert.equal(y[11].perDay.find((d) => d.date === '2026-12-15').minutes, 30);
  assert.equal(y[0].skipped, 0); // vor dem Start von Road to 5K wird nichts als ausgelassen gezählt
});

test('ICS: gültige Struktur, Umbrüche unter 75 Byte, RRULE, keine Ruhetage', () => {
  const p = mk({ phase: 3 });
  C.setStatus(p, '2026-12-24', 'urlaub');
  p.cal.events.push(C.newEvent({ date: TODAY, title: 'Physio, Termin; Rücken', kind: 'termin', time: '07:30', minutes: 45, repeat: { dows: [0] } }));
  const ics = C.toICS(p, TODAY, addDays(TODAY, 13), new Date('2026-12-21T10:00:00Z'));
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, (ics.match(/END:VEVENT/g) || []).length);
  assert.match(ics, /SUMMARY:Physio\\, Termin\\; Rücken/);
  assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=MO/);
  assert.match(ics, /DTSTART:20261221T073000/);
  assert.match(ics, /DTEND:20261221T081500/);
  assert.match(ics, /SUMMARY:Aufwind: Urlaub/);
  assert.ok(!/SUMMARY:Aufwind: Ruhetag/.test(ics));
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
});

test('Abgleich: jüngerer Eintrag je Tag gewinnt (auch Zurücksetzen), gelöschte Termine bleiben weg', () => {
  const a = { days: { '2026-12-22': { status: null, at: '2026-12-21T10:00:00Z' } }, plan: {}, time: {}, events: [{ id: 'v1', at: '2026-12-20T00:00:00Z' }] };
  const b = { days: { '2026-12-22': { status: 'krank', at: '2026-12-21T08:00:00Z' }, '2026-12-23': { status: 'urlaub', at: '2026-12-21T08:00:00Z' } }, plan: { '2026-12-24': { type: 'regen', at: 'x' } }, time: {}, events: [{ id: 'v2', at: '2026-12-19T00:00:00Z' }] };
  const m = C.mergeCal(a, b, { 'ev:v2': '2026-12-20T00:00:00Z' });
  assert.equal(m.days['2026-12-22'].status, null);
  assert.equal(m.days['2026-12-23'].status, 'urlaub');
  assert.equal(m.plan['2026-12-24'].type, 'regen');
  assert.deepEqual(m.events.map((e) => e.id), ['v1']);
});
