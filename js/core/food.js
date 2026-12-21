// Ernährung & Trinken (ab v0.18.0): reine Funktionen ohne DOM – getestet in tests/food.test.mjs.
// Grundsätze: Nährwerte kommen nur aus Eingaben des Users (keine externe Datenbank), Schätzungen sind gekennzeichnet,
// Bedarfswerte sind Schätzwerte, Ziele gelten erst nach Bestätigung, kein Ziel unter dem geschätzten Grundumsatz.
import { addDays, diffDays } from './dates.js';
import { now, alive } from './records.js';

export const MEALS = [['fruehstueck', 'Frühstück'], ['mittag', 'Mittagessen'], ['abend', 'Abendessen'], ['snack', 'Snacks']];
export const MEAL_LABEL = Object.fromEntries(MEALS);
export const UNITS = { g: 'g', ml: 'ml', stk: 'Stück' };
export const NUTRIENTS = [['kcal', 'Energie', 'kcal'], ['protein', 'Eiweiß', 'g'], ['carbs', 'Kohlenhydrate', 'g'], ['fat', 'Fett', 'g']];
export const GLASS_ML = 250;

const rid = () => Math.random().toString(36).slice(2, 10);
const r1 = (v) => Math.round(v * 10) / 10;
const r0 = (v) => Math.round(v);

export function emptyFood() {
  return { foods: [], recipes: [], templates: [], log: {}, goals: null };
}

/** Prüft ein eigenes Lebensmittel; gibt Fehlermeldung oder ''. */
export function validateFood(f) {
  if (!String(f.name || '').trim()) return 'Bitte einen Namen eingeben';
  if (!UNITS[f.unit]) return 'Bitte eine Einheit wählen';
  if (!(f.per > 0)) return 'Bezugsmenge muss größer als 0 sein';
  if (!(f.kcal >= 0) || f.kcal > 9000) return 'Energie: bitte 0–9000 kcal';
  for (const k of ['protein', 'carbs', 'fat']) if (f[k] != null && (!(f[k] >= 0) || f[k] > 1000)) return 'Nährwerte bitte zwischen 0 und 1000 g';
  if (f.unit !== 'stk' && f.per <= 100 && (f.protein || 0) + (f.carbs || 0) + (f.fat || 0) > f.per * 1.05) return 'Eiweiß, Kohlenhydrate und Fett zusammen sind mehr als die Bezugsmenge';
  return '';
}

export function newFood(data) {
  return { id: `f${rid()}`, name: data.name.trim(), unit: data.unit, per: Number(data.per), kcal: Number(data.kcal),
    protein: data.protein ?? null, carbs: data.carbs ?? null, fat: data.fat ?? null,
    portion: data.portion?.amount > 0 ? { label: String(data.portion.label || 'Portion').trim(), amount: Number(data.portion.amount) } : null,
    est: !!data.est, fav: !!data.fav, at: now() };
}

/** Nährwerte für eine Menge eines Lebensmittels (fehlende Makros bleiben null – nichts erfinden). */
export function scale(food, amount) {
  const f = amount / food.per;
  const v = (x) => (x == null ? null : r1(x * f));
  return { kcal: r0(food.kcal * f), protein: v(food.protein), carbs: v(food.carbs), fat: v(food.fat) };
}

/** Summe über Zutaten oder Einträge; ein Makro ist nur dann bekannt, wenn er bei allen bekannt ist. */
export function sum(items) {
  const out = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const known = { protein: true, carbs: true, fat: true };
  for (const it of items) {
    out.kcal += it.kcal || 0;
    for (const k of ['protein', 'carbs', 'fat']) { if (it[k] == null) known[k] = false; else out[k] += it[k]; }
  }
  return { kcal: r0(out.kcal), protein: known.protein ? r1(out.protein) : null, carbs: known.carbs ? r1(out.carbs) : null, fat: known.fat ? r1(out.fat) : null,
    partial: { protein: !known.protein && items.some((i) => i.protein != null), carbs: !known.carbs && items.some((i) => i.carbs != null), fat: !known.fat && items.some((i) => i.fat != null) } };
}

/** Rezept: Gesamtwerte und pro Portion. Fehlende Zutat → Rezept unvollständig (missing > 0). */
export function recipeTotals(recipe, foods) {
  const byId = new Map(foods.map((f) => [f.id, f]));
  const parts = recipe.items.map((it) => (byId.has(it.foodId) ? { ...scale(byId.get(it.foodId), it.amount), est: byId.get(it.foodId).est } : null));
  const ok = parts.filter(Boolean);
  const total = sum(ok);
  const n = Math.max(1, recipe.servings || 1);
  const per = { kcal: r0(total.kcal / n), protein: total.protein == null ? null : r1(total.protein / n), carbs: total.carbs == null ? null : r1(total.carbs / n), fat: total.fat == null ? null : r1(total.fat / n) };
  return { total, per, missing: parts.length - ok.length, est: ok.some((p) => p.est) };
}

/** Tagebuch-Eintrag aus Lebensmittel, Rezept oder freier Eingabe. */
export function entryFromFood(food, amount, meal) {
  return { id: `e${rid()}`, meal, name: food.name, amount, unit: food.unit, foodId: food.id, ...scale(food, amount), est: !!food.est, src: 'manual', at: now() };
}
export function entryFromRecipe(recipe, foods, servings, meal) {
  const t = recipeTotals(recipe, foods);
  const m = (x) => (x == null ? null : r1(x * servings));
  return { id: `e${rid()}`, meal, name: recipe.name, amount: servings, unit: 'portion', recipeId: recipe.id,
    kcal: r0(t.per.kcal * servings), protein: m(t.per.protein), carbs: m(t.per.carbs), fat: m(t.per.fat), est: t.est || t.missing > 0, src: 'manual', at: now() };
}
export function quickEntry({ name, kcal, protein = null, carbs = null, fat = null, est = true }, meal) {
  return { id: `e${rid()}`, meal, name: String(name || '').trim() || 'Schnelleintrag', kcal: r0(kcal), protein, carbs, fat, est: !!est, src: est ? 'estimate' : 'manual', at: now() };
}
/** Kopie eines Eintrags (für „Gestern wiederholen“ und Vorlagen) mit neuer ID. */
export const copyEntry = (e, meal = e.meal) => ({ ...e, id: `e${rid()}`, meal, at: now() });

export const dayEntries = (food, date) => food.log[date] || [];
export const dayTotals = (food, date) => sum(dayEntries(food, date));
export const hasEstimate = (entries) => entries.some((e) => e.est);

/** Zuletzt und oft genutzt: für die Schnellauswahl (Favoriten zuerst). */
export function recent(food, today, days = 21, limit = 8) {
  const seen = new Map();
  for (let i = 0; i < days; i++) {
    for (const e of dayEntries(food, addDays(today, -i))) {
      const key = e.foodId || e.recipeId || `q:${e.name}`; // freie Einträge nach Name (jüngster Wert zählt)
      const cur = seen.get(key) || { key, entry: e, n: 0 };
      cur.n++;
      seen.set(key, cur);
    }
  }
  return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, limit);
}

// ---------- Bedarf (Schätzung) und Ziele ----------
export const ACTIVITY = [[1.2, 'Überwiegend sitzend, kaum Bewegung'], [1.375, 'Sitzend + leichtes Training (1–3×/Woche)'], [1.55, 'Mäßig aktiv (3–5×/Woche)'], [1.725, 'Sehr aktiv (6–7×/Woche oder körperliche Arbeit)']];
export const PLANS = [['halten', 'Gewicht halten', 0], ['sanft', 'Sanft abnehmen', 300], ['moderat', 'Moderat abnehmen', 500]];

/**
 * Grundumsatz nach Mifflin-St Jeor (Schätzformel). sex: 'm' | 'w' | '' (ohne Angabe: Mittel beider Formeln).
 * Gibt null zurück, wenn Angaben fehlen – dann wird nichts geschätzt.
 */
export function bmr({ sex = '', age, heightCm, weightKg }) {
  if (!(age > 0 && heightCm > 0 && weightKg > 0)) return null;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return r0(sex === 'm' ? base + 5 : sex === 'w' ? base - 161 : base - 78);
}

/** Untergrenze für ein Kalorienziel: nie unter dem geschätzten Grundumsatz und nie unter 1200 (w) / 1500 (m) kcal. */
export function kcalFloor(basis) {
  const b = bmr(basis) || 0;
  return Math.max(b, basis.sex === 'w' ? 1200 : basis.sex === 'm' ? 1500 : 1350);
}

/**
 * Vorschlag (nur Vorschlag – der User bestätigt oder ändert): Gesamtbedarf − Defizit (max. 500), nie unter der Untergrenze.
 * Eiweiß 1,6 g je kg Bezugsgewicht (bei hohem BMI das Gewicht bei BMI 25, sonst das aktuelle), Fett 30 % der Energie, Rest Kohlenhydrate.
 */
export function suggestGoals(basis, plan = 'sanft') {
  const b = bmr(basis);
  if (!b) return null;
  const tdee = r0(b * (basis.activity || 1.375));
  const deficit = Math.min(500, PLANS.find((x) => x[0] === plan)?.[2] ?? 300);
  const floor = kcalFloor(basis);
  const kcal = Math.max(floor, Math.ceil((tdee - deficit) / 50) * 50); // aufrunden: Defizit bleibt ≤ Vorgabe
  const refW = Math.min(basis.weightKg, 25 * (basis.heightCm / 100) ** 2);
  const protein = Math.round(1.6 * refW);
  const fat = Math.round((kcal * 0.3) / 9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { bmr: b, tdee, deficit: tdee - kcal, floor, kcal, protein, carbs, fat };
}

/** Prüft ein vom User bestätigtes Ziel. Unter der Untergrenze wird es nicht übernommen (kein Anreiz für extreme Defizite). */
export function validateGoal(g, basis) {
  if (!(g.kcal > 0)) return 'Bitte ein Kalorienziel eingeben';
  const floor = basis ? kcalFloor(basis) : 1200;
  if (g.kcal < floor) return `Das Ziel liegt unter ${floor.toLocaleString('de-DE')} kcal (geschätzter Grundumsatz bzw. Untergrenze). Das ist für nachhaltiges Abnehmen zu wenig – Aufwind übernimmt es nicht. Sprich ein sehr niedriges Ziel bitte mit Arzt oder Ernährungsberatung ab.`;
  if (g.kcal > 6000) return 'Das Ziel wirkt unrealistisch hoch';
  for (const k of ['protein', 'carbs', 'fat']) if (g[k] != null && (!(g[k] >= 0) || g[k] > 800)) return 'Makroziele bitte zwischen 0 und 800 g';
  return '';
}

// ---------- Wochenübersicht & Trend ----------
/** 7 Tage ab `start`: Summen je Tag; Schnitt nur über Tage mit Einträgen (leere Tage zählen nicht als 0 kcal). */
export function week(food, start) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    const e = dayEntries(food, date);
    return { date, n: e.length, est: hasEstimate(e), ...sum(e) };
  });
  const logged = days.filter((d) => d.n > 0);
  const avg = (k) => {
    const v = logged.filter((d) => d[k] != null);
    return v.length ? r0(v.reduce((t, d) => t + d[k], 0) / v.length) : null;
  };
  return { days, logged: logged.length, avg: { kcal: logged.length ? avg('kcal') : null, protein: avg('protein'), carbs: avg('carbs'), fat: avg('fat') } };
}

/**
 * Verständlicher Trend gegenüber der Vorwoche – nur wenn beide Wochen mindestens 3 erfasste Tage haben.
 * Bewertet nichts moralisch, beschreibt nur.
 */
export function weekTrend(food, start, goals) {
  const cur = week(food, start);
  const prev = week(food, addDays(start, -7));
  const lines = [];
  if (cur.logged < 3) lines.push(cur.logged === 1 ? 'Diese Woche ist erst 1 Tag erfasst – für eine Aussage braucht es mindestens 3.' : `Diese Woche sind erst ${cur.logged} Tage erfasst – für eine Aussage braucht es mindestens 3.`);
  else {
    if (goals?.kcal) {
      const diff = cur.avg.kcal - goals.kcal;
      lines.push(Math.abs(diff) <= goals.kcal * 0.05 ? `Im Schnitt ${cur.avg.kcal} kcal – nah an deinem Ziel (${goals.kcal}).`
        : `Im Schnitt ${cur.avg.kcal} kcal, ${Math.abs(diff)} kcal ${diff > 0 ? 'über' : 'unter'} deinem Ziel (${goals.kcal}).`);
    } else lines.push(`Im Schnitt ${cur.avg.kcal} kcal an ${cur.logged} erfassten Tagen.`);
    if (goals?.protein && cur.avg.protein != null) {
      const pct = Math.round((cur.avg.protein / goals.protein) * 100);
      lines.push(pct >= 90 ? `Eiweiß: im Schnitt ${cur.avg.protein} g – Ziel erreicht.` : `Eiweiß: im Schnitt ${cur.avg.protein} g (${pct} % des Ziels). Eiweiß hilft, beim Abnehmen Muskeln zu erhalten.`);
    }
    if (prev.logged >= 3 && prev.avg.kcal != null) {
      const d = cur.avg.kcal - prev.avg.kcal;
      if (Math.abs(d) >= 100) lines.push(`Gegenüber der Vorwoche ${d > 0 ? 'etwa ' + d + ' kcal mehr' : 'etwa ' + -d + ' kcal weniger'} pro Tag.`);
      else lines.push('Ähnlich wie in der Vorwoche.');
    }
    if (cur.days.some((x) => x.est)) lines.push('Enthält geschätzte Werte – die Zahlen sind daher ungefähr.');
  }
  return { cur, prev, lines };
}

/** Ausgewogenheits-Hinweis für einen einzelnen Tag ohne Druck: nur wenn klar unter der Untergrenze. */
export function dayNote(totals, goals, nEntries) {
  if (!nEntries) return '';
  if (goals?.floor && totals.kcal < goals.floor * 0.7 && nEntries >= 3) return 'Heute ist deutlich weniger erfasst als dein Grundbedarf. Falls das stimmt: Sehr wenig zu essen bremst eher, als dass es hilft – iss ruhig noch etwas Vernünftiges.';
  return '';
}

// ---------- Geräte-Abgleich ----------
/** Zusammenführen zweier Stände: Listen nach ID (jüngere Fassung), Tagebuch je Eintrag, Löschmerker beachten. */
export function mergeFood(newer, older, removedAt = {}) {
  if (!newer && !older) return null;
  const a = newer || emptyFood(), b = older || emptyFood();
  const byId = (x = [], y = [], prefix) => {
    const m = new Map();
    for (const it of [...y, ...x]) { const cur = m.get(it.id); if (!cur || (it.at || '') >= (cur.at || '')) m.set(it.id, it); }
    return [...m.values()].filter((it) => alive(removedAt, `${prefix}:${it.id}`, it.at));
  };
  const log = {};
  for (const d of new Set([...Object.keys(a.log || {}), ...Object.keys(b.log || {})])) {
    const list = byId(a.log?.[d], b.log?.[d], 'meal');
    if (list.length) log[d] = list.sort((x, y) => (x.at || '').localeCompare(y.at || ''));
  }
  const goals = !a.goals ? b.goals : !b.goals ? a.goals : ((a.goals.confirmedAt || '') >= (b.goals.confirmedAt || '') ? a.goals : b.goals);
  return { foods: byId(a.foods, b.foods, 'food'), recipes: byId(a.recipes, b.recipes, 'recipe'), templates: byId(a.templates, b.templates, 'tpl'), log, goals };
}

/** Tage seit dem letzten Tagebucheintrag (für sanfte Hinweise, nie für Druck). */
export function daysSinceLog(food, today) {
  const ds = Object.keys(food.log || {}).filter((d) => food.log[d].length).sort();
  return ds.length ? diffDays(today, ds.at(-1)) : null;
}
