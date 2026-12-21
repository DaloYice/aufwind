// Tagebuch, Beschwerdekarte (Muster ohne Diagnose, Einfluss auf den Plan), Muskelkarte.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as J from '../js/core/journal.js';
import * as road from '../js/core/road.js';
import { mergeProfile } from '../js/core/syncdata.js';

const T = '2026-12-21';
const base = () => ({ id: 'p1', sessions: [], checkins: {}, exLog: {}, pains: [], diary: {}, removedAt: {}, equipment: [], cal: { days: {}, plan: {}, time: {}, events: [] } });
const pain = (date, region, intensity, extra = {}) => ({ ...J.newPain({ date, region, intensity, ...extra }) });

test('Beschwerde anlegen und prüfen', () => {
  const e = J.newPain({ date: T, region: 'wade_l', intensity: '4', time: '18:30', when: 'nach', note: '  zieht  ' });
  assert.equal(e.intensity, 4);
  assert.equal(e.note, 'zieht');
  assert.deepEqual(J.validatePain(e), []);
  assert.equal(J.validatePain({ ...e, region: 'xx' }).length, 1);
  assert.equal(J.validatePain({ ...e, date: '2999-01-01' }).length, 1);
  assert.equal(J.regionLabel('wade_l'), 'Wade links');
  assert.equal(J.REGIONS.achilles_r.coarse, 'wade');
  assert.equal(J.newPain({ region: 'kopf', intensity: 15 }).intensity, 10);
});

test('Alle Quellen: Karte, Check-in (ohne erfundene Stärke), Einheit', () => {
  const p = base();
  p.pains.push(pain('2026-12-20', 'knie_r', 3));
  p.checkins['2026-12-19'] = { kind: 'road', pain: ['wade'], calf: 2, acute: true };
  p.sessions.push({ id: 's1', date: '2026-12-18', slot: 'road', type: 'lauf', issue: true, pain: { region: 'wade', note: 'ab Minute 10' } });
  const ev = J.allPainEvents(p);
  assert.equal(ev.length, 3);
  const ci = ev.find((e) => e.src === 'checkin');
  assert.equal(ci.intensity, null);
  assert.equal(ci.acute, true);
  assert.equal(J.groupOf(ci), 'wade');
  assert.equal(J.groupOf(ev.find((e) => e.src === 'karte')), 'knie');
});

test('Muster: wiederkehrend, stark, zunehmend, anhaltend → Abklärung; Zusammenhang mit Laufen nur als Beschreibung', () => {
  const p = base();
  assert.deepEqual(J.patterns(p, T), []);
  p.pains.push(pain('2026-12-12', 'wade_l', 2, { when: 'nach' }), pain('2026-12-16', 'wade_r', 3, { when: 'nach' }), pain('2026-12-20', 'wade_l', 5, { when: 'nach' }));
  for (const d of ['2026-12-12', '2026-12-16', '2026-12-20']) p.sessions.push({ id: `l${d}`, date: d, slot: 'road', type: 'lauf' });
  const pat = J.patterns(p, T);
  const kinds = pat.map((x) => x.kind).sort();
  assert.deepEqual(kinds, ['kontext', 'wiederkehrend', 'zunehmend']);
  assert.ok(pat.find((x) => x.kind === 'kontext').text.includes('Laufen'));
  assert.equal(pat.find((x) => x.kind === 'kontext').recommend, false);
  assert.ok(pat.filter((x) => x.recommend).length === 2);
  const q = base();
  q.pains.push(pain('2026-12-20', 'lws', 7));
  assert.deepEqual(J.patterns(q, T).map((x) => x.kind), ['stark']);
  const r = base();
  r.pains.push(pain('2026-12-01', 'knie_l', 3, { duration: 'tage' }));
  assert.deepEqual(J.patterns(r, T).map((x) => x.kind), ['anhaltend']);
  const s = base();
  s.pains.push(pain('2026-12-20', 'knie_l', 2));
  assert.deepEqual(J.patterns(s, T), []); // einzelner leichter Eintrag: nichts Auffälliges
  assert.match(J.RECOMMEND_TEXT, /keine Diagnose/);
});

test('Verlauf je Region: höchste Stärke je Tag, entfernte zählen nicht', () => {
  const p = base();
  p.pains.push(pain('2026-12-10', 'wade_l', 4), pain('2026-12-10', 'wade_r', 6), pain('2026-12-15', 'wade_l', 2), pain('2026-12-18', 'wade_l', 0));
  const gone = pain('2026-12-19', 'wade_l', 9);
  p.pains.push(gone);
  J.removePain(p, gone.id);
  assert.deepEqual(J.painSeries(p, 'wade', 90, T).map((x) => [x.date, x.value]), [['2026-12-10', 6], ['2026-12-15', 2], ['2026-12-18', 0]]);
  J.restorePain(p, gone.id);
  assert.equal(J.painSeries(p, 'wade', 90, T).length, 4);
});

test('Plan: Karteneintrag Wade am Lauftag → Rolle; 8/10 → keine Belastung; gestern leicht zählt nicht', () => {
  const p = base();
  p.road = road.newRoad({ date: '2026-10-01', phase: 4 });
  let day = T;
  for (let i = 0; i < 7 && road.plannedType(p, day) !== 'lauf'; i++) day = `2026-12-${22 + i}`;
  assert.equal(road.plannedType(p, day), 'lauf');
  assert.equal(road.safety(p, day).level, 'ok');
  p.pains.push(pain(day, 'wade_l', 4));
  const s = road.safety(p, day);
  assert.equal(s.level, 'reduce');
  assert.equal(s.type, 'rad');
  p.pains = [pain(day, 'achilles_r', 8)];
  assert.equal(road.safety(p, day).level, 'stop');
  const before = (d) => `${d.slice(0, 8)}${String(Number(d.slice(8)) - 1).padStart(2, '0')}`;
  p.pains = [pain(before(day), 'wade_l', 2)];
  assert.equal(road.safety(p, day).level, 'ok');
  p.pains = [pain(before(day), 'wade_l', 5)];
  assert.equal(road.safety(p, day).level, 'reduce');
  p.pains = [pain(day, 'sprunggelenk_l', 3)];
  assert.equal(road.safety(p, day).type, 'rad'); // Fuß/Sprunggelenk: kein Laufen
  p.pains = [pain(day, 'kopf', 3)];
  assert.equal(road.safety(p, day).level, 'ok'); // ohne Bezug zum Plan keine Änderung
  p.pains = [pain('2026-12-20', 'wade_l', 3), pain('2026-12-19', 'lws', 0)];
  assert.equal(road.painDays(p, T, 7), 1); // Stärke 0 = abgeklungen
});

test('Tagebuch: setzen, leere Felder fallen weg, Löschen mit Merker, Abgleich', () => {
  const p = base();
  const e = J.setDiary(p, T, { form: 4, note: 'Gute Runde', success: '', motivation: null });
  assert.deepEqual(Object.keys(e).sort(), ['at', 'form', 'note']);
  assert.equal(J.setDiary(p, T, { form: null, note: '' }), null);
  assert.equal(p.diary[T], undefined);
  assert.ok(p.removedAt[`d:${T}`]);
  const a = { '2026-12-01': { form: 3, at: '2026-12-01T10:00:00Z' }, '2026-12-02': { form: 2, at: '2026-12-02T10:00:00Z' } };
  const b = { '2026-12-01': { form: 5, at: '2026-12-01T12:00:00Z' } };
  const m = J.mergeDiary(a, b, { 'd:2026-12-02': '2026-12-03T00:00:00Z' });
  assert.equal(m['2026-12-01'].form, 5);
  assert.equal(m['2026-12-02'], undefined);
  const x = pain(T, 'knie_l', 3);
  const y = { ...x, removed: true, at: '2999-01-01T00:00:00Z' };
  assert.equal(J.mergePains([x], [y])[0].removed, true);
});

test('Geräte-Abgleich behält Tagebuch und Beschwerden beider Seiten', () => {
  const a = { ...base(), updatedAt: '2026-12-21T10:00:00Z', diary: { [T]: { form: 4, at: '2026-12-21T09:00:00Z' } }, pains: [pain(T, 'lws', 3)] };
  const b = { ...base(), updatedAt: '2026-12-20T10:00:00Z', diary: { '2026-12-20': { note: 'x', at: '2026-12-20T09:00:00Z' } }, pains: [pain('2026-12-20', 'wade_l', 2)] };
  const m = mergeProfile(a, b);
  assert.deepEqual(Object.keys(m.diary).sort(), ['2026-12-20', T]);
  assert.equal(m.pains.length, 2);
});

test('Muskelkarte: nur Dokumentiertes, Untrainiertes bleibt 0, Dehnen zählt nicht, Importe nach Sportart', () => {
  const p = base();
  p.exLog = { kh_goblet: [{ date: '2026-12-20', best: 12 }], wadeneinbein: [{ date: '2026-12-19', best: 10 }, { date: '2026-12-01', best: 8 }], waden: [{ date: '2026-12-20', best: 30 }] };
  p.sessions.push({ id: 'i', date: '2026-12-18', slot: 'import', sport: 'rolle', durationSec: 2400 });
  const r = J.muscleLoad(p, '2026-12-15', T);
  assert.equal(r.load.quadrizeps, 1 + 2); // Goblet 1 + Rolle 40 Min = Gewicht 2
  assert.equal(r.load.waden, 1 + 1); // einbeiniges Fersenheben 1 + Rolle als Nebenmuskel 2 × 0,5; Wadendehnung zählt nicht
  assert.equal(r.load.brust, 0);
  assert.equal(r.level(r.load.brust), 0);
  assert.equal(r.level(r.max), 3);
  assert.equal(r.exEntries, 2);
  assert.equal(r.imports, 1);
  assert.equal(r.days, 3);
  assert.equal(J.muscleLoad(base(), '2026-12-15', T).max, 0);
});
