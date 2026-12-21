// Ernährung: Skalieren, Summen ohne erfundene Werte, Rezepte, Bedarfsschätzung mit Untergrenze, Woche, Abgleich.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/core/food.js';

const haferflocken = { id: 'f1', name: 'Haferflocken', unit: 'g', per: 100, kcal: 370, protein: 13.5, carbs: 58.7, fat: 7, est: false };
const milch = { id: 'f2', name: 'Milch 1,5 %', unit: 'ml', per: 100, kcal: 47, protein: 3.4, carbs: 4.8, fat: 1.5, est: false };
const apfel = { id: 'f3', name: 'Apfel', unit: 'stk', per: 1, kcal: 80, protein: null, carbs: 19, fat: null, est: true };

test('Menge skalieren; fehlende Makros bleiben leer', () => {
  assert.deepEqual(F.scale(haferflocken, 60), { kcal: 222, protein: 8.1, carbs: 35.2, fat: 4.2 });
  assert.deepEqual(F.scale(apfel, 2), { kcal: 160, protein: null, carbs: 38, fat: null });
});

test('Summe: ein Makro gilt nur als bekannt, wenn alle Einträge ihn haben', () => {
  const s = F.sum([F.scale(haferflocken, 60), F.scale(apfel, 1)]);
  assert.equal(s.kcal, 302);
  assert.equal(s.protein, null);
  assert.equal(s.partial.protein, true);
  assert.equal(s.carbs, 54.2);
});

test('Rezept: Gesamt und pro Portion, fehlende Zutat macht es unvollständig', () => {
  const r = { id: 'r1', name: 'Porridge', servings: 2, items: [{ foodId: 'f1', amount: 120 }, { foodId: 'f2', amount: 400 }] };
  const t = F.recipeTotals(r, [haferflocken, milch]);
  assert.equal(t.total.kcal, 444 + 188);
  assert.equal(t.per.kcal, 316);
  assert.equal(t.missing, 0);
  const e = F.entryFromRecipe(r, [haferflocken, milch], 1.5, 'fruehstueck');
  assert.equal(e.kcal, 474);
  assert.equal(e.est, false);
  assert.equal(F.recipeTotals({ ...r, items: [...r.items, { foodId: 'weg', amount: 50 }] }, [haferflocken, milch]).missing, 1);
});

test('Schätzungen sind gekennzeichnet', () => {
  assert.equal(F.entryFromFood(apfel, 1, 'snack').est, true);
  assert.equal(F.quickEntry({ name: 'Kantine', kcal: 750 }, 'mittag').est, true);
  assert.equal(F.quickEntry({ name: 'Riegel', kcal: 210, est: false }, 'snack').src, 'manual');
  assert.equal(F.hasEstimate([F.entryFromFood(haferflocken, 50, 'fruehstueck')]), false);
});

test('Lebensmittel prüfen', () => {
  assert.equal(F.validateFood({ name: 'Quark', unit: 'g', per: 100, kcal: 67, protein: 12, carbs: 4, fat: 0.2 }), '');
  assert.match(F.validateFood({ name: '', unit: 'g', per: 100, kcal: 1 }), /Namen/);
  assert.match(F.validateFood({ name: 'X', unit: 'g', per: 100, kcal: 100, protein: 60, carbs: 50, fat: 10 }), /mehr als die Bezugsmenge/);
});

test('Grundumsatz nach Mifflin-St Jeor, ohne Angaben keine Schätzung', () => {
  assert.equal(F.bmr({ sex: 'm', age: 32, heightCm: 181, weightKg: 114 }), 2116); // 1140 + 1131,25 − 160 + 5
  assert.equal(F.bmr({ sex: 'w', age: 32, heightCm: 181, weightKg: 114 }), 1950);
  assert.equal(F.bmr({ sex: 'm', age: 32, heightCm: 181 }), null);
});

test('Zielvorschlag: Defizit höchstens 500 kcal, nie unter Grundumsatz; Eiweiß nach Bezugsgewicht', () => {
  const basis = { sex: 'm', age: 32, heightCm: 181, weightKg: 114, activity: 1.375 };
  const g = F.suggestGoals(basis, 'moderat');
  assert.equal(g.tdee, 2910);
  assert.ok(g.deficit <= 500 && g.deficit >= 450, `Defizit ${g.deficit}`);
  assert.ok(g.kcal >= g.bmr);
  assert.equal(g.protein, Math.round(1.6 * 25 * 1.81 ** 2)); // 131 g, nicht 182 g
  const small = F.suggestGoals({ sex: 'w', age: 60, heightCm: 155, weightKg: 52, activity: 1.2 }, 'moderat');
  assert.equal(small.kcal, small.floor); // Untergrenze greift
  assert.ok(small.kcal >= 1200);
  assert.equal(F.suggestGoals({ age: 32 }, 'sanft'), null);
});

test('Ziel unter der Untergrenze wird nicht übernommen', () => {
  const basis = { sex: 'm', age: 32, heightCm: 181, weightKg: 114 };
  assert.match(F.validateGoal({ kcal: 1400 }, basis), /übernimmt es nicht/);
  assert.equal(F.validateGoal({ kcal: 2500, protein: 130 }, basis), '');
});

test('Woche: Schnitt nur über erfasste Tage, Trend erst ab 3 Tagen', () => {
  const food = F.emptyFood();
  const add = (d, kcal, protein) => { (food.log[d] ||= []).push({ id: d + kcal, kcal, protein, carbs: 100, fat: 50, at: d }); };
  add('2026-12-14', 2400, 120); add('2026-12-15', 2600, 140);
  let t = F.weekTrend(food, '2026-12-14', { kcal: 2500, protein: 130 });
  assert.match(t.lines[0], /erst 2 Tage/);
  assert.equal(F.recent({ log: { '2026-12-14': [{ name: 'Kantine', kcal: 800 }], '2026-12-15': [{ name: 'Kantine', kcal: 900 }] } }, '2026-12-15').length, 1);
  add('2026-12-17', 2500, 130);
  t = F.weekTrend(food, '2026-12-14', { kcal: 2500, protein: 130 });
  assert.equal(t.cur.avg.kcal, 2500);
  assert.equal(t.cur.logged, 3);
  assert.match(t.lines[0], /nah an deinem Ziel/);
  assert.match(t.lines[1], /Ziel erreicht/);
});

test('Abgleich: Einträge beider Geräte, Gelöschtes bleibt weg, neueres Ziel gewinnt', () => {
  const a = { ...F.emptyFood(), foods: [{ ...haferflocken, at: '2026-12-20T10:00:00Z' }], log: { '2026-12-20': [{ id: 'e1', kcal: 300, at: '2026-12-20T08:00:00Z' }] }, goals: { kcal: 2500, confirmedAt: '2026-12-20' } };
  const b = { ...F.emptyFood(), foods: [{ ...haferflocken, kcal: 360, at: '2026-12-19T10:00:00Z' }, { ...milch, at: '2026-12-19T10:00:00Z' }],
    log: { '2026-12-20': [{ id: 'e2', kcal: 500, at: '2026-12-20T12:00:00Z' }, { id: 'e3', kcal: 100, at: '2026-12-20T07:00:00Z' }] }, goals: { kcal: 2700, confirmedAt: '2026-12-18' } };
  const m = F.mergeFood(a, b, { 'meal:e3': '2026-12-20T09:00:00Z' });
  assert.equal(m.foods.length, 2);
  assert.equal(m.foods.find((f) => f.id === 'f1').kcal, 370);
  assert.deepEqual(m.log['2026-12-20'].map((e) => e.id), ['e1', 'e2']);
  assert.equal(m.goals.kcal, 2500);
});
