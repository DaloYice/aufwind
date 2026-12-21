// Bereich „Körper“ › Ernährung & Trinken (ab v0.18.0). Rechenlogik in js/core/food.js.
// Optional: Wer nichts einträgt, verliert nichts. Keine externe Lebensmitteldatenbank – Nährwerte kommen vom User.
import * as store from '../store.js';
import { $, $$, esc, toast, undoToast, openSheet, closeSheet } from '../ui.js';
import { bindTips } from '../dashboard.js';
import { toKey, addDays, fromKey, formatDate } from '../core/dates.js';
import { now } from '../core/records.js';
import { weekStart } from '../core/week.js';
import * as B from '../core/body.js';
import * as F from '../core/food.js';
import { ICON } from '../icons.js';

let day = null;          // angezeigter Tag (null = heute)
let pickTab = 'recent';
const dkey = () => day || toKey();
const fmt = (v, d = 0) => (v == null ? '–' : (Math.round(v * 10 ** d) / 10 ** d).toLocaleString('de-DE', { maximumFractionDigits: d }));
const num = (el) => { const v = String(el?.value ?? '').trim().replace(',', '.'); return v === '' ? null : Number(v); };
const unitLabel = (u, n) => (u === 'stk' ? (n === 1 ? 'Stück' : 'Stück') : u === 'portion' ? (n === 1 ? 'Portion' : 'Portionen') : F.UNITS[u] || u);

/** Reiter des Bereichs Körper (Links, damit Zurück im Browser funktioniert). */
export const bodyTabsHTML = (active) => `<nav class="seg-ctl" aria-label="Körper">${[['koerper', 'Gewicht'], ['ernaehrung', 'Ernährung'], ['koerper/mass', 'Maße & Werte']]
  .map(([h, l]) => `<a href="#/${h}" class="${h === active ? 'on' : ''}" ${h === active ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;

function ctxOf(p, ctx) { return { ...ctx, p: () => store.activeProfile() || p }; }

// ---------- Seite ----------
export function renderFood(view, p, ctx) {
  const date = dkey();
  const today = toKey();
  const food = p.food;
  const g = food.goals;
  const entries = F.dayEntries(food, date);
  const t = F.sum(entries);
  const est = F.hasEstimate(entries);
  const note = date < today ? F.dayNote(t, g, entries.length) : ''; // nur für abgeschlossene Tage
  const ws = weekStart(date);
  const wt = F.weekTrend(food, ws, g);
  const glasses = p.water[date] || 0;
  const label = date === today ? 'Heute' : date === addDays(today, -1) ? 'Gestern' : fromKey(date).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

  view.innerHTML = `<header class="page-head"><div class="eyebrow">Körper</div><h1>Ernährung</h1></header>
    ${bodyTabsHTML('ernaehrung')}
    <div class="day-nav"><button type="button" class="icon-btn" id="d-prev" aria-label="Vorheriger Tag">${ICON.chevron}</button>
      <b>${esc(label)}</b><button type="button" class="icon-btn" id="d-next" aria-label="Nächster Tag" ${date >= today ? 'disabled' : ''}>${ICON.chevron}</button></div>

    <div class="body-hero food-hero">
      <div class="hero-main"><span class="tile-label">Gegessen${est ? ' · enthält Schätzungen' : ''}</span>
        <div class="hero-num">${fmt(t.kcal)}<small> kcal</small></div>
        <span class="small muted">${g ? (t.kcal <= g.kcal ? `noch ${fmt(g.kcal - t.kcal)} kcal bis zu deinem Ziel (${fmt(g.kcal)})` : `${fmt(t.kcal - g.kcal)} kcal über deinem Ziel (${fmt(g.kcal)})`) : entries.length ? `${entries.length} ${entries.length === 1 ? 'Eintrag' : 'Einträge'}` : 'Noch nichts eingetragen'}</span>
      </div>
      <button type="button" class="btn hero-add" id="f-add">${ICON.plus}Mahlzeit eintragen</button>
    </div>
    ${macrosHTML(t, g)}
    ${note ? `<p class="trend-note warn">${esc(note)}</p>` : ''}

    <section class="panel water-panel"><div class="panel-head"><h2>Trinken</h2><span class="small muted">1 Glas ≈ ${F.GLASS_ML} ml</span></div>
      <div class="row spread"><div><b class="num water-num">${fmt((glasses * F.GLASS_ML) / 1000, 2)} l</b> <span class="muted small">${glasses} von ${p.waterGoal} Gläsern</span></div>
        <span class="row"><button type="button" class="icon-btn" data-gl="-1" aria-label="Ein Glas weniger" ${glasses ? '' : 'disabled'}>${ICON.minus}</button>
        <button type="button" class="icon-btn" data-gl="1" aria-label="Ein Glas mehr">${ICON.plus}</button></span></div>
      <div class="glass-row" aria-hidden="true">${Array.from({ length: Math.max(p.waterGoal, glasses) }, (_, i) => `<i class="${i < glasses ? 'on' : ''}"></i>`).join('')}</div>
    </section>

    ${F.MEALS.map(([m, ml]) => mealHTML(food, date, m, ml)).join('')}

    <section class="panel"><div class="panel-head"><h2>Woche</h2><span class="small muted">ab ${formatDate(ws)}</span></div>
      ${weekChart(wt.cur, g)}
      <ul class="trend-lines">${wt.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    </section>

    ${goalHTML(p)}
    ${libraryHTML(food)}
    <p class="small muted">Alle Nährwerte stammen aus deinen Eingaben. Kalorienbedarf und Vorschläge sind Schätzungen – dein tatsächlicher Bedarf schwankt. Aufwind ersetzt keine Ernährungsberatung.</p>`;

  bindTips(view);
  bindPage(view, p, ctxOf(p, ctx), date);
}

function macrosHTML(t, g) {
  const rows = [['protein', 'Eiweiß'], ['carbs', 'Kohlenhydrate'], ['fat', 'Fett']];
  return `<div class="macro-strip">${rows.map(([k, l]) => {
    const v = t[k], goal = g?.[k];
    const pct = goal && v != null ? Math.min(100, Math.round((v / goal) * 100)) : 0;
    return `<div><span class="tile-label">${l}</span><b class="num">${v == null ? (t.partial[k] ? '?' : '–') : fmt(v)}<small> ${goal ? `/ ${fmt(goal)} ` : ''}g</small></b>
      ${goal ? `<span class="mbar" role="progressbar" aria-label="${l}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></span>` : ''}
      ${v == null && t.partial[k] ? '<span class="small muted" title="nicht bei allen Einträgen angegeben">unvollständig</span>' : ''}</div>`;
  }).join('')}</div>`;
}

function mealHTML(food, date, m, ml) {
  const list = F.dayEntries(food, date).filter((e) => e.meal === m);
  const s = F.sum(list);
  const yesterday = F.dayEntries(food, addDays(date, -1)).filter((e) => e.meal === m);
  return `<section class="panel meal" data-meal="${m}">
    <div class="panel-head"><h2>${ml}</h2><span class="num small">${list.length ? `${fmt(s.kcal)} kcal` : ''}</span></div>
    ${list.length ? `<ul class="food-list">${list.map((e) => `<li><span class="grow"><b>${esc(e.name)}</b>${e.est ? ' <span class="chip est">geschätzt</span>' : ''}<br>
      <span class="small muted">${e.amount != null ? `${fmt(e.amount, 1)} ${unitLabel(e.unit, e.amount)} · ` : ''}${[['protein', 'E'], ['carbs', 'K'], ['fat', 'F']].map(([k, a]) => `${a} ${e[k] == null ? '–' : fmt(e[k], 1)}`).join(' · ')}</span></span>
      <b class="num">${fmt(e.kcal)}</b><button type="button" class="icon-btn" data-edel="${e.id}" aria-label="${esc(e.name)} löschen">${ICON.close}</button></li>`).join('')}</ul>` : ''}
    <div class="meal-actions">
      <button type="button" class="btn soft sm" data-add="${m}">${ICON.plus}Hinzufügen</button>
      ${!list.length && yesterday.length ? `<button type="button" class="btn ghost sm" data-repeat="${m}">Wie gestern (${fmt(F.sum(yesterday).kcal)} kcal)</button>` : ''}
      ${list.length ? `<button type="button" class="link-btn small" data-tpl="${m}">Als Vorlage speichern</button>` : ''}
    </div></section>`;
}

function weekChart(w, g) {
  const big = typeof matchMedia === 'function' && matchMedia('(min-width: 1000px)').matches; // PC: eigenes Seitenverhältnis
  const W = big ? 760 : 360, H = big ? 170 : 130, pad = { l: 8, r: 8, t: 14, b: 22 };
  const max = Math.max(g?.kcal || 0, ...w.days.map((d) => d.kcal), 1) * 1.12;
  const bw = (W - pad.l - pad.r) / 7;
  const y = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const today = toKey();
  return `<svg class="chart viz-week" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kalorien je Tag dieser Woche">
    ${g?.kcal ? `<line class="ref" x1="${pad.l}" x2="${W - pad.r}" y1="${y(g.kcal)}" y2="${y(g.kcal)}"/>` : ''}
    ${w.days.map((d, i) => {
      const x = pad.l + i * bw + bw * 0.18, bwi = bw * 0.64;
      const tip = `${formatDate(d.date, { weekday: 'short', day: '2-digit', month: '2-digit' })}: ${d.n ? `${fmt(d.kcal)} kcal · E ${fmt(d.protein)} g${d.est ? ' · enthält Schätzungen' : ''}` : 'nichts erfasst'}${g?.kcal ? ` · Ziel ${fmt(g.kcal)} kcal` : ''} · aus deinen Einträgen`;
      return `<g class="hit" data-tip="${esc(tip)}"><rect x="${pad.l + i * bw}" y="0" width="${bw}" height="${H}" fill="transparent"/>
        ${d.n ? `<rect class="wbar${d.date === today ? ' cur' : ''}${d.est ? ' est' : ''}" x="${x}" y="${y(d.kcal)}" width="${bwi}" height="${Math.max(2, H - pad.b - y(d.kcal))}" rx="3"/>` : `<rect class="wtrack" x="${x}" y="${H - pad.b - 2}" width="${bwi}" height="2"/>`}
        <text class="lbl" x="${x + bwi / 2}" y="${H - 6}" text-anchor="middle">${fromKey(d.date).toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2)}</text></g>`;
    }).join('')}</svg>
    <div class="kpi-strip compact"><div><span class="tile-label">Schnitt</span><b class="num">${fmt(w.avg.kcal)}<small> kcal</small></b><span class="small muted">über ${w.logged} erfasste ${w.logged === 1 ? 'Tag' : 'Tage'}</span></div>
      <div><span class="tile-label">Eiweiß</span><b class="num">${fmt(w.avg.protein)}<small> g</small></b><span class="small muted">im Schnitt</span></div></div>`;
}

function goalHTML(p) {
  const g = p.food.goals;
  return `<section class="panel"><div class="panel-head"><h2>Ziel</h2>${g ? `<span class="small muted">bestätigt am ${formatDate(g.confirmedAt.slice(0, 10), { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>` : ''}</div>
    ${g ? `<p style="margin:0 0 8px"><b class="num nowrap">${fmt(g.kcal)} kcal</b> · <span class="nowrap">Eiweiß ${fmt(g.protein)} g</span> · <span class="nowrap">Kohlenhydrate ${fmt(g.carbs)} g</span> · <span class="nowrap">Fett ${fmt(g.fat)} g</span></p>
      ${g.basis?.tdee ? `<p class="small muted" style="margin:0 0 12px">Geschätzter Gesamtbedarf damals ca. ${fmt(g.basis.tdee)} kcal (Grundumsatz ca. ${fmt(g.basis.bmr)} kcal) – Schätzwerte nach Mifflin-St Jeor.</p>` : ''}`
      : '<p class="muted" style="margin:0 0 12px">Ein Ziel ist freiwillig. Aufwind schätzt deinen Bedarf und macht einen Vorschlag – du entscheidest und bestätigst.</p>'}
    <button type="button" class="btn soft" id="g-edit">${g ? 'Ziel anpassen' : 'Ziel festlegen'}</button></section>`;
}

function libraryHTML(food) {
  const favFirst = (a, b) => (b.fav - a.fav) || a.name.localeCompare(b.name, 'de');
  return `<details class="panel"><summary><span><b>Meine Lebensmittel</b> <span class="muted">(${food.foods.length})</span></span></summary>
      <ul class="food-list lib">${food.foods.slice().sort(favFirst).map((f) => `<li><button type="button" class="icon-btn star${f.fav ? ' on' : ''}" data-fav="${f.id}" aria-pressed="${f.fav}" aria-label="${esc(f.name)} als Favorit">${f.fav ? '★' : '☆'}</button>
        <span class="grow"><b>${esc(f.name)}</b>${f.est ? ' <span class="chip est">geschätzt</span>' : ''}<br><span class="small muted">${fmt(f.kcal)} kcal je ${fmt(f.per, 1)} ${unitLabel(f.unit, f.per)}${f.portion ? ` · ${esc(f.portion.label)} = ${fmt(f.portion.amount, 1)} ${unitLabel(f.unit, f.portion.amount)}` : ''}</span></span>
        <button type="button" class="link-btn small" data-fedit="${f.id}">Ändern</button><button type="button" class="icon-btn" data-fdel="${f.id}" aria-label="${esc(f.name)} löschen">${ICON.close}</button></li>`).join('')}</ul>
      <button type="button" class="btn soft sm" id="lib-food">${ICON.plus}Neues Lebensmittel</button></details>
    <details class="panel"><summary><span><b>Rezepte</b> <span class="muted">(${food.recipes.length})</span></span></summary>
      <ul class="food-list lib">${food.recipes.slice().sort(favFirst).map((r) => {
        const t = F.recipeTotals(r, food.foods);
        return `<li><button type="button" class="icon-btn star${r.fav ? ' on' : ''}" data-rfav="${r.id}" aria-pressed="${!!r.fav}" aria-label="${esc(r.name)} als Favorit">${r.fav ? '★' : '☆'}</button>
          <span class="grow"><b>${esc(r.name)}</b><br><span class="small muted">${fmt(t.per.kcal)} kcal je Portion · ${r.servings} ${r.servings === 1 ? 'Portion' : 'Portionen'}${t.missing ? ' · Zutat fehlt' : ''}</span></span>
          <button type="button" class="link-btn small" data-redit="${r.id}">Ändern</button><button type="button" class="icon-btn" data-rdel="${r.id}" aria-label="${esc(r.name)} löschen">${ICON.close}</button></li>`;
      }).join('')}</ul>
      <button type="button" class="btn soft sm" id="lib-recipe">${ICON.plus}Neues Rezept</button></details>
    ${food.templates.length ? `<details class="panel"><summary><span><b>Vorlagen</b> <span class="muted">(${food.templates.length})</span></span></summary>
      <ul class="food-list lib">${food.templates.map((t) => `<li><span class="grow"><b>${esc(t.name)}</b><br><span class="small muted">${F.MEAL_LABEL[t.meal]} · ${t.items.length} ${t.items.length === 1 ? 'Teil' : 'Teile'} · ${fmt(F.sum(t.items).kcal)} kcal</span></span>
        <button type="button" class="icon-btn" data-tdel="${t.id}" aria-label="Vorlage ${esc(t.name)} löschen">${ICON.close}</button></li>`).join('')}</ul></details>` : ''}`;
}

// ---------- Handlungen ----------
function save(p, ctx) { ctx.finishUpdate(p); ctx.rerender(); }

function addEntries(p, ctx, date, list, msg = 'Eingetragen') {
  const log = (p.food.log[date] ||= []);
  log.push(...list);
  save(p, ctx);
  undoToast(msg, () => {
    p.food.log[date] = (p.food.log[date] || []).filter((e) => !list.some((x) => x.id === e.id));
    for (const e of list) p.removedAt[`meal:${e.id}`] = now();
    save(p, ctx);
  });
}

function removeFrom(p, listKey, id, prefix) {
  const list = p.food[listKey];
  const item = list.find((x) => x.id === id);
  p.food[listKey] = list.filter((x) => x.id !== id);
  p.removedAt[`${prefix}:${id}`] = now();
  return item;
}

function bindPage(view, p, ctx, date) {
  $('#d-prev', view).addEventListener('click', () => { day = addDays(date, -1); ctx.rerender(); });
  $('#d-next', view).addEventListener('click', () => { const n = addDays(date, 1); day = n >= toKey() ? null : n; ctx.rerender(); });
  $('#f-add', view).addEventListener('click', () => addSheet(p, ctx, date, defaultMeal(date)));
  $$('[data-add]', view).forEach((b) => b.addEventListener('click', () => addSheet(p, ctx, date, b.dataset.add)));
  $$('[data-gl]', view).forEach((b) => b.addEventListener('click', () => { p.water[date] = Math.max(0, (p.water[date] || 0) + Number(b.dataset.gl)); save(p, ctx); }));
  $$('[data-repeat]', view).forEach((b) => b.addEventListener('click', () => {
    const m = b.dataset.repeat;
    addEntries(p, ctx, date, F.dayEntries(p.food, addDays(date, -1)).filter((e) => e.meal === m).map((e) => F.copyEntry(e)), `${F.MEAL_LABEL[m]} wie gestern eingetragen`);
  }));
  $$('[data-tpl]', view).forEach((b) => b.addEventListener('click', () => templateSheet(p, ctx, date, b.dataset.tpl)));
  $$('[data-edel]', view).forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.edel;
    const entry = F.dayEntries(p.food, date).find((e) => e.id === id);
    p.food.log[date] = F.dayEntries(p.food, date).filter((e) => e.id !== id);
    p.removedAt[`meal:${id}`] = now();
    save(p, ctx);
    undoToast(`${entry.name} gelöscht`, () => { (p.food.log[date] ||= []).push({ ...entry, at: now() }); save(p, ctx); });
  }));
  $('#g-edit', view).addEventListener('click', () => goalSheet(p, ctx));
  $('#lib-food', view).addEventListener('click', () => foodForm(p, ctx));
  $('#lib-recipe', view).addEventListener('click', () => recipeForm(p, ctx));
  $$('[data-fedit]', view).forEach((b) => b.addEventListener('click', () => foodForm(p, ctx, p.food.foods.find((f) => f.id === b.dataset.fedit))));
  $$('[data-redit]', view).forEach((b) => b.addEventListener('click', () => recipeForm(p, ctx, p.food.recipes.find((r) => r.id === b.dataset.redit))));
  $$('[data-fav]', view).forEach((b) => b.addEventListener('click', () => { const f = p.food.foods.find((x) => x.id === b.dataset.fav); f.fav = !f.fav; f.at = now(); save(p, ctx); }));
  $$('[data-rfav]', view).forEach((b) => b.addEventListener('click', () => { const r = p.food.recipes.find((x) => x.id === b.dataset.rfav); r.fav = !r.fav; r.at = now(); save(p, ctx); }));
  const del = (sel, key, prefix, what) => $$(sel, view).forEach((b) => b.addEventListener('click', () => {
    const item = removeFrom(p, key, b.dataset[Object.keys(b.dataset)[0]], prefix);
    save(p, ctx);
    if (item) undoToast(`${what} gelöscht`, () => { p.food[key].push({ ...item, at: now() }); save(p, ctx); });
  }));
  del('[data-fdel]', 'foods', 'food', 'Lebensmittel');
  del('[data-rdel]', 'recipes', 'recipe', 'Rezept');
  del('[data-tdel]', 'templates', 'tpl', 'Vorlage');
}

const defaultMeal = (date) => {
  if (date !== toKey()) return 'snack';
  const h = new Date().getHours();
  return h < 11 ? 'fruehstueck' : h < 15 ? 'mittag' : h < 21 ? 'abend' : 'snack';
};

// ---------- Hinzufügen ----------
function addSheet(p, ctx, date, meal, query = '') {
  const food = p.food;
  const q = query.trim().toLowerCase();
  const match = (n) => !q || n.toLowerCase().includes(q);
  const favs = [...food.foods.filter((f) => f.fav).map((f) => ({ kind: 'food', item: f })), ...food.recipes.filter((r) => r.fav).map((r) => ({ kind: 'recipe', item: r }))];
  const rec = F.recent(food, toKey());
  const tabs = [['recent', 'Zuletzt'], ['foods', 'Lebensmittel'], ['recipes', 'Rezepte'], ['tpl', 'Vorlagen'], ['quick', 'Frei']];
  let body = '';
  if (pickTab === 'recent') {
    const rows = [...favs.filter((x) => match(x.item.name)).map((x) => pickRow(`${x.kind}:${x.item.id}`, x.item.name, x.kind === 'food' ? `${fmt(x.item.kcal)} kcal je ${fmt(x.item.per, 1)} ${unitLabel(x.item.unit, x.item.per)}` : `${fmt(F.recipeTotals(x.item, food.foods).per.kcal)} kcal je Portion`, true)),
      ...rec.filter((r) => match(r.entry.name) && !favs.some((x) => x.item.id === (r.entry.foodId || r.entry.recipeId))).map((r, i) => pickRow(`recent:${i}`, r.entry.name, `zuletzt ${r.entry.amount != null ? `${fmt(r.entry.amount, 1)} ${unitLabel(r.entry.unit, r.entry.amount)} · ` : ''}${fmt(r.entry.kcal)} kcal · ${r.n}×`))];
    body = rows.length ? rows.join('') : '<p class="muted">Noch nichts Zuletzt-Genutztes. Leg unter „Lebensmittel“ eigene an oder nutze „Frei“ für eine freie Eingabe.</p>';
  } else if (pickTab === 'foods') {
    const list = food.foods.filter((f) => match(f.name)).sort((a, b) => (b.fav - a.fav) || a.name.localeCompare(b.name, 'de'));
    body = (list.length ? list.map((f) => pickRow(`food:${f.id}`, f.name, `${fmt(f.kcal)} kcal je ${fmt(f.per, 1)} ${unitLabel(f.unit, f.per)}${f.est ? ' · geschätzt' : ''}`, f.fav)).join('') : '<p class="muted">Noch keine eigenen Lebensmittel.</p>')
      + `<button type="button" class="btn soft sm block" id="ps-newfood">${ICON.plus}Neues Lebensmittel anlegen</button>`;
  } else if (pickTab === 'recipes') {
    const list = food.recipes.filter((r) => match(r.name));
    body = (list.length ? list.map((r) => pickRow(`recipe:${r.id}`, r.name, `${fmt(F.recipeTotals(r, food.foods).per.kcal)} kcal je Portion`, r.fav)).join('') : '<p class="muted">Noch keine Rezepte. Rezepte setzen sich aus deinen Lebensmitteln zusammen.</p>')
      + `<button type="button" class="btn soft sm block" id="ps-newrecipe">${ICON.plus}Neues Rezept</button>`;
  } else if (pickTab === 'tpl') {
    const list = food.templates.filter((t) => match(t.name));
    body = list.length ? list.map((t) => pickRow(`tpl:${t.id}`, t.name, `${F.MEAL_LABEL[t.meal]} · ${fmt(F.sum(t.items).kcal)} kcal · ${t.items.length} ${t.items.length === 1 ? 'Teil' : 'Teile'}`)).join('')
      : '<p class="muted">Vorlagen entstehen aus einer eingetragenen Mahlzeit („Als Vorlage speichern“) – praktisch für Frühstück oder Kantine, die sich wiederholen.</p>';
  } else {
    body = `<form id="ps-quick" class="stack" novalidate>
      <label class="field"><span>Bezeichnung</span><input type="text" id="q-name" maxlength="60" placeholder="z. B. Kantine Nudeln"></label>
      <div class="grid2"><label class="field"><span>Energie (kcal)</span><input type="number" id="q-kcal" inputmode="numeric" min="0" max="9000" required></label>
        <label class="field"><span>Eiweiß (g)</span><input type="number" id="q-p" inputmode="decimal" min="0" max="1000" step="0.1"></label>
        <label class="field"><span>Kohlenhydrate (g)</span><input type="number" id="q-c" inputmode="decimal" min="0" max="1000" step="0.1"></label>
        <label class="field"><span>Fett (g)</span><input type="number" id="q-f" inputmode="decimal" min="0" max="1000" step="0.1"></label></div>
      <label class="check"><input type="checkbox" id="q-est" checked> Werte sind geschätzt</label>
      <p class="small muted" id="q-err" role="alert" style="margin:0"></p>
      <button class="btn block" type="submit">Eintragen</button></form>`;
  }
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Hinzufügen</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <div class="seg-ctl mealpick" role="radiogroup" aria-label="Mahlzeit">${F.MEALS.map(([m, l]) => `<button type="button" role="radio" aria-checked="${m === meal}" class="${m === meal ? 'on' : ''}" data-meal-pick="${m}">${l.replace('essen', '')}</button>`).join('')}</div>
    <div class="seg-ctl mini pick-tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${k === pickTab}" class="${k === pickTab ? 'on' : ''}" data-ptab="${k}">${l}</button>`).join('')}</div>
    ${pickTab !== 'quick' ? `<input type="search" id="ps-q" class="search" placeholder="Suchen" value="${esc(query)}" aria-label="Suchen">` : ''}
    <div class="pick-body">${body}</div>`);
  $$('[data-meal-pick]', sheet).forEach((b) => b.addEventListener('click', () => addSheet(p, ctx, date, b.dataset.mealPick, query)));
  $$('[data-ptab]', sheet).forEach((b) => b.addEventListener('click', () => { pickTab = b.dataset.ptab; addSheet(p, ctx, date, meal, query); }));
  const qi = $('#ps-q', sheet);
  if (qi) {
    if (query) { qi.focus(); qi.setSelectionRange(query.length, query.length); }
    qi.addEventListener('input', () => { clearTimeout(qi._t); qi._t = setTimeout(() => addSheet(p, ctx, date, meal, qi.value), 160); });
  }
  $('#ps-newfood', sheet)?.addEventListener('click', () => foodForm(p, ctx, null, (f) => amountSheet(p, ctx, date, meal, f)));
  $('#ps-newrecipe', sheet)?.addEventListener('click', () => recipeForm(p, ctx));
  $$('[data-pick]', sheet).forEach((b) => b.addEventListener('click', () => {
    const [kind, id] = b.dataset.pick.split(':');
    if (kind === 'food') amountSheet(p, ctx, date, meal, food.foods.find((f) => f.id === id));
    else if (kind === 'recipe') amountSheet(p, ctx, date, meal, null, food.recipes.find((r) => r.id === id));
    else if (kind === 'tpl') { const t = food.templates.find((x) => x.id === id); closeSheet(); addEntries(p, ctx, date, t.items.map((e) => F.copyEntry(e, meal)), `${t.name} eingetragen`); }
    else {
      const e = rec[Number(id)].entry;
      const f = e.foodId && food.foods.find((x) => x.id === e.foodId);
      const r = e.recipeId && food.recipes.find((x) => x.id === e.recipeId);
      if (f) amountSheet(p, ctx, date, meal, f, null, e.amount);
      else if (r) amountSheet(p, ctx, date, meal, null, r, e.amount);
      else { closeSheet(); addEntries(p, ctx, date, [F.copyEntry(e, meal)]); }
    }
  }));
  $('#ps-quick', sheet)?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const kcal = num($('#q-kcal', sheet));
    if (!(kcal >= 0) || kcal == null || kcal > 9000) { $('#q-err', sheet).textContent = 'Bitte die Energie in kcal eingeben (0–9000).'; return; }
    const m = (sel) => { const v = num($(sel, sheet)); return v != null && v >= 0 && v <= 1000 ? v : null; };
    closeSheet();
    addEntries(p, ctx, date, [F.quickEntry({ name: $('#q-name', sheet).value, kcal, protein: m('#q-p'), carbs: m('#q-c'), fat: m('#q-f'), est: $('#q-est', sheet).checked }, meal)]);
  });
}

const pickRow = (key, name, sub, fav = false) => `<button type="button" class="pick-row" data-pick="${key}"><span class="grow"><b>${fav ? '<span class="star on" aria-label="Favorit">★</span> ' : ''}${esc(name)}</b><br><span class="small muted">${esc(sub)}</span></span>${ICON.plus}</button>`;

/** Menge wählen (Lebensmittel) oder Portionen (Rezept) – Nährwerte live. */
function amountSheet(p, ctx, date, meal, food, recipe = null, preset = null) {
  const isR = !!recipe;
  const start = preset ?? (isR ? 1 : food.portion?.amount ?? (food.unit === 'stk' ? 1 : food.per));
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">${esc(isR ? recipe.name : food.name)}</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <form id="am-form" class="stack" style="margin-top:12px" novalidate>
      <label class="field"><span>${isR ? 'Portionen' : `Menge in ${unitLabel(food.unit, 2)}`}</span><input type="number" id="am-val" inputmode="decimal" min="0" step="${isR || food.unit === 'stk' ? 0.5 : 1}" value="${start}"></label>
      ${!isR && food.portion ? `<div class="chips"><button type="button" class="chip-btn" data-portion="${food.portion.amount}">${esc(food.portion.label)} (${fmt(food.portion.amount, 1)} ${unitLabel(food.unit, food.portion.amount)})</button>
        <button type="button" class="chip-btn" data-portion="${food.portion.amount * 2}">2 × ${esc(food.portion.label)}</button></div>` : ''}
      <div class="am-preview num" id="am-prev" aria-live="polite"></div>
      ${(isR ? F.recipeTotals(recipe, p.food.foods).est : food.est) ? '<p class="small muted" style="margin:0">Enthält geschätzte Nährwerte.</p>' : ''}
      <button class="btn block" type="submit">Zu ${esc(F.MEAL_LABEL[meal])} hinzufügen</button></form>`);
  const inp = $('#am-val', sheet);
  const calc = () => { const v = num(inp) || 0; return isR ? F.entryFromRecipe(recipe, p.food.foods, v, meal) : F.entryFromFood(food, v, meal); };
  const show = () => { const e = calc(); $('#am-prev', sheet).innerHTML = `<b>${fmt(e.kcal)} kcal</b> · E ${fmt(e.protein, 1)} g · K ${fmt(e.carbs, 1)} g · F ${fmt(e.fat, 1)} g`; };
  show();
  inp.select();
  inp.addEventListener('input', show);
  $$('[data-portion]', sheet).forEach((b) => b.addEventListener('click', () => { inp.value = b.dataset.portion; show(); }));
  $('#am-form', sheet).addEventListener('submit', (ev) => {
    ev.preventDefault();
    const v = num(inp);
    if (!(v > 0) || v > 5000) { toast('Bitte eine Menge größer als 0 eingeben'); inp.focus(); return; }
    closeSheet();
    addEntries(p, ctx, date, [calc()]);
  });
}

function templateSheet(p, ctx, date, meal) {
  const items = F.dayEntries(p.food, date).filter((e) => e.meal === meal);
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Als Vorlage speichern</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <form id="tp-form" class="stack" style="margin-top:12px"><p class="small muted" style="margin:0">${items.length} ${items.length === 1 ? 'Teil' : 'Teile'} · ${fmt(F.sum(items).kcal)} kcal. Vorlagen findest du beim Hinzufügen unter „Vorlagen“.</p>
      <label class="field"><span>Name</span><input type="text" id="tp-name" maxlength="50" value="${esc(F.MEAL_LABEL[meal])} (Standard)"></label>
      <button class="btn block" type="submit">Speichern</button></form>`);
  $('#tp-name', sheet).select();
  $('#tp-form', sheet).addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = $('#tp-name', sheet).value.trim() || F.MEAL_LABEL[meal];
    p.food.templates.push({ id: `t${Math.random().toString(36).slice(2, 10)}`, name, meal, items: items.map((e) => ({ ...e })), at: now() });
    closeSheet();
    save(p, ctx);
    toast('Vorlage gespeichert');
  });
}

// ---------- Eigene Lebensmittel & Rezepte ----------
function foodForm(p, ctx, food = null, then = null) {
  const f = food || { name: '', unit: 'g', per: 100, kcal: '', protein: '', carbs: '', fat: '', portion: null, est: false, fav: false };
  const v = (x) => (x == null ? '' : x);
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">${food ? 'Lebensmittel ändern' : 'Neues Lebensmittel'}</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <form id="ff" class="stack" style="margin-top:12px" novalidate>
      <label class="field"><span>Name</span><input type="text" id="ff-name" maxlength="60" value="${esc(f.name)}" placeholder="z. B. Magerquark"></label>
      <div class="grid2"><label class="field"><span>Nährwerte je</span><input type="number" id="ff-per" inputmode="decimal" min="0" step="any" value="${v(f.per)}"></label>
        <label class="field"><span>Einheit</span><select id="ff-unit">${Object.entries(F.UNITS).map(([k, l]) => `<option value="${k}" ${k === f.unit ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <p class="small muted" style="margin:-4px 0 0">Am einfachsten: Werte „je 100 g“ von der Verpackung abschreiben.</p>
      <div class="grid2"><label class="field"><span>Energie (kcal)</span><input type="number" id="ff-kcal" inputmode="numeric" min="0" value="${v(f.kcal)}"></label>
        <label class="field"><span>Eiweiß (g)</span><input type="number" id="ff-p" inputmode="decimal" min="0" step="0.1" value="${v(f.protein)}"></label>
        <label class="field"><span>Kohlenhydrate (g)</span><input type="number" id="ff-c" inputmode="decimal" min="0" step="0.1" value="${v(f.carbs)}"></label>
        <label class="field"><span>Fett (g)</span><input type="number" id="ff-f" inputmode="decimal" min="0" step="0.1" value="${v(f.fat)}"></label></div>
      <div class="grid2"><label class="field"><span>Portion (optional)</span><input type="text" id="ff-pl" maxlength="30" value="${esc(f.portion?.label || '')}" placeholder="z. B. 1 Becher"></label>
        <label class="field"><span>Portionsmenge</span><input type="number" id="ff-pa" inputmode="decimal" min="0" step="any" value="${v(f.portion?.amount)}"></label></div>
      <label class="check"><input type="checkbox" id="ff-est" ${f.est ? 'checked' : ''}> Werte sind geschätzt (nicht von der Verpackung)</label>
      <label class="check"><input type="checkbox" id="ff-fav" ${f.fav ? 'checked' : ''}> Favorit</label>
      <p class="small muted" id="ff-err" role="alert" style="margin:0"></p>
      <button class="btn block" type="submit">Speichern</button></form>`);
  $('#ff-name', sheet).focus();
  $('#ff', sheet).addEventListener('submit', (ev) => {
    ev.preventDefault();
    const data = { name: $('#ff-name', sheet).value, unit: $('#ff-unit', sheet).value, per: num($('#ff-per', sheet)), kcal: num($('#ff-kcal', sheet)),
      protein: num($('#ff-p', sheet)), carbs: num($('#ff-c', sheet)), fat: num($('#ff-f', sheet)),
      portion: num($('#ff-pa', sheet)) > 0 ? { label: $('#ff-pl', sheet).value || 'Portion', amount: num($('#ff-pa', sheet)) } : null,
      est: $('#ff-est', sheet).checked, fav: $('#ff-fav', sheet).checked };
    if (data.kcal == null) { $('#ff-err', sheet).textContent = 'Bitte die Energie in kcal eingeben.'; return; }
    const err = F.validateFood(data);
    if (err) { $('#ff-err', sheet).textContent = err; return; }
    let saved;
    if (food) { saved = Object.assign(food, F.newFood(data), { id: food.id }); } else { saved = F.newFood(data); p.food.foods.push(saved); }
    closeSheet();
    save(p, ctx);
    toast(food ? 'Geändert' : 'Lebensmittel angelegt');
    if (then) then(saved);
  });
}

function recipeForm(p, ctx, recipe = null) {
  const foods = p.food.foods;
  if (!foods.length) { toast('Leg zuerst die Zutaten als eigene Lebensmittel an.', 3500); foodForm(p, ctx); return; }
  const r = recipe ? JSON.parse(JSON.stringify(recipe)) : { name: '', servings: 2, items: [{ foodId: foods[0].id, amount: foods[0].per }], fav: false };
  const draw = () => {
    const t = F.recipeTotals(r, foods);
    const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">${recipe ? 'Rezept ändern' : 'Neues Rezept'}</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
      <form id="rf" class="stack" style="margin-top:12px" novalidate>
        <div class="grid2"><label class="field"><span>Name</span><input type="text" id="rf-name" maxlength="60" value="${esc(r.name)}" placeholder="z. B. Porridge"></label>
          <label class="field"><span>Portionen</span><input type="number" id="rf-serv" inputmode="numeric" min="1" max="50" value="${r.servings}"></label></div>
        <div class="stack">${r.items.map((it, i) => {
          const f = foods.find((x) => x.id === it.foodId);
          return `<div class="row ing"><select data-ing-food="${i}" aria-label="Zutat ${i + 1}" style="flex:1;min-width:0">${f ? '' : '<option value="">(gelöscht)</option>'}${foods.map((x) => `<option value="${x.id}" ${x.id === it.foodId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
            <input type="number" data-ing-amt="${i}" inputmode="decimal" min="0" value="${it.amount}" aria-label="Menge Zutat ${i + 1}" style="width:84px"><span class="small muted">${f ? unitLabel(f.unit, 2) : ''}</span>
            <button type="button" class="icon-btn" data-ing-del="${i}" aria-label="Zutat ${i + 1} entfernen" ${r.items.length === 1 ? 'disabled' : ''}>${ICON.close}</button></div>`;
        }).join('')}</div>
        <button type="button" class="btn ghost sm" id="rf-add">${ICON.plus}Zutat</button>
        <p class="num" style="margin:0"><b>${fmt(t.total.kcal)} kcal</b> gesamt · <b>${fmt(t.per.kcal)} kcal</b> je Portion · E ${fmt(t.per.protein, 1)} g je Portion${t.missing ? ' · eine Zutat fehlt' : ''}</p>
        <p class="small muted" id="rf-err" role="alert" style="margin:0"></p>
        <button class="btn block" type="submit">Speichern</button></form>`);
    const read = () => {
      r.name = $('#rf-name', sheet).value;
      r.servings = Math.max(1, Math.min(50, Math.round(num($('#rf-serv', sheet)) || 1)));
      $$('[data-ing-food]', sheet).forEach((s) => { r.items[Number(s.dataset.ingFood)].foodId = s.value; });
      $$('[data-ing-amt]', sheet).forEach((s) => { r.items[Number(s.dataset.ingAmt)].amount = num(s) || 0; });
    };
    $$('[data-ing-food], [data-ing-amt], #rf-serv', sheet).forEach((el) => el.addEventListener('change', () => { read(); draw(); }));
    $('#rf-add', sheet).addEventListener('click', () => { read(); r.items.push({ foodId: foods[0].id, amount: foods[0].per }); draw(); });
    $$('[data-ing-del]', sheet).forEach((b) => b.addEventListener('click', () => { read(); r.items.splice(Number(b.dataset.ingDel), 1); draw(); }));
    $('#rf', sheet).addEventListener('submit', (ev) => {
      ev.preventDefault();
      read();
      if (!r.name.trim()) { $('#rf-err', sheet).textContent = 'Bitte einen Namen eingeben.'; return; }
      if (r.items.some((it) => !(it.amount > 0))) { $('#rf-err', sheet).textContent = 'Jede Zutat braucht eine Menge.'; return; }
      const out = { ...r, name: r.name.trim(), items: r.items.filter((it) => it.foodId), at: now() };
      if (recipe) Object.assign(recipe, out); else p.food.recipes.push({ ...out, id: `r${Math.random().toString(36).slice(2, 10)}` });
      closeSheet();
      save(p, ctx);
      toast(recipe ? 'Rezept geändert' : 'Rezept gespeichert');
    });
  };
  draw();
}

// ---------- Ziel (Schätzung → Bestätigung) ----------
function goalSheet(p, ctx) {
  const cur = B.current(p.logs.weight || []);
  const g = p.food.goals;
  const basis = {
    sex: g?.basis?.sex ?? p.answers?.sex ?? '', age: g?.basis?.age ?? p.answers?.age ?? '', heightCm: p.answers?.heightCm ?? g?.basis?.heightCm ?? '',
    weightKg: cur ? (cur.avg ?? cur.value) : g?.basis?.weightKg ?? '', activity: g?.basis?.activity ?? 1.375, plan: g?.basis?.plan ?? 'sanft',
  };
  const draw = (vals = null) => {
    const s = F.suggestGoals(basis, basis.plan);
    const v = vals || (s ? { kcal: s.kcal, protein: s.protein, carbs: s.carbs, fat: s.fat } : { kcal: g?.kcal ?? '', protein: g?.protein ?? '', carbs: g?.carbs ?? '', fat: g?.fat ?? '' });
    const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Ernährungsziel</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
      <form id="gf" class="stack" style="margin-top:12px" novalidate>
        <p class="small muted" style="margin:0">Aufwind schätzt deinen Bedarf mit der Mifflin-St-Jeor-Formel. Das ist eine Schätzung – der echte Bedarf schwankt um einige hundert kcal. Prüfe nach 2–3 Wochen am Gewichtstrend, ob es passt.</p>
        <div class="field"><span>Formel rechnen für</span><div class="seg-ctl" role="radiogroup">${[['m', 'Mann'], ['w', 'Frau'], ['', 'Keine Angabe']].map(([k, l]) => `<button type="button" role="radio" aria-checked="${basis.sex === k}" class="${basis.sex === k ? 'on' : ''}" data-sex="${k}">${l}</button>`).join('')}</div></div>
        <div class="grid2"><label class="field"><span>Alter</span><input type="number" id="gf-age" inputmode="numeric" min="14" max="100" value="${basis.age}"></label>
          <label class="field"><span>Größe (cm)</span><input type="number" id="gf-h" inputmode="numeric" min="120" max="230" value="${basis.heightCm}"></label></div>
        <label class="field"><span>Gewicht (kg)${cur ? ' – aus deinem 7-Tage-Schnitt' : ''}</span><input type="number" id="gf-w" inputmode="decimal" min="30" max="350" step="0.1" value="${basis.weightKg}"></label>
        <label class="field"><span>Alltag & Training</span><select id="gf-act">${F.ACTIVITY.map(([f, l]) => `<option value="${f}" ${f === basis.activity ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <div class="field"><span>Vorgehen</span><div class="seg-ctl" role="radiogroup">${F.PLANS.map(([k, l, d]) => `<button type="button" role="radio" aria-checked="${basis.plan === k}" class="${basis.plan === k ? 'on' : ''}" data-plan="${k}">${l}${d ? `<br><small>−${d} kcal</small>` : ''}</button>`).join('')}</div></div>
        ${s ? `<p class="est-box"><span>Grundumsatz ca. <b class="num">${fmt(s.bmr)} kcal</b></span><span>Gesamtbedarf ca. <b class="num">${fmt(s.tdee)} kcal</b></span><span class="small muted">Schätzwerte · Untergrenze für ein Ziel: ${fmt(s.floor)} kcal</span></p>` : '<p class="small muted" style="margin:0">Für eine Schätzung fehlen Alter, Größe oder Gewicht. Du kannst das Ziel auch direkt eintragen.</p>'}
        <div class="grid2"><label class="field"><span>Energie (kcal)</span><input type="number" id="gf-kcal" inputmode="numeric" value="${v.kcal}"></label>
          <label class="field"><span>Eiweiß (g)</span><input type="number" id="gf-p" inputmode="numeric" value="${v.protein}"></label>
          <label class="field"><span>Kohlenhydrate (g)</span><input type="number" id="gf-c" inputmode="numeric" value="${v.carbs}"></label>
          <label class="field"><span>Fett (g)</span><input type="number" id="gf-f" inputmode="numeric" value="${v.fat}"></label></div>
        <p class="small muted" style="margin:0">Vorschlag: höchstens 500 kcal unter dem geschätzten Bedarf, Eiweiß 1,6 g je kg${s && basis.weightKg > 25 * (basis.heightCm / 100) ** 2 ? ' (bezogen auf das Gewicht bei BMI 25)' : ''}, Fett 30 % der Energie. Alles änderbar.</p>
        <p class="small" id="gf-err" role="alert" style="margin:0;color:var(--danger)"></p>
        <button class="btn block" type="submit">Ziel bestätigen</button>
        ${g ? '<button type="button" class="btn ghost block" id="gf-del">Ziel entfernen</button>' : ''}</form>`);
    const read = () => {
      basis.age = num($('#gf-age', sheet)); basis.heightCm = num($('#gf-h', sheet)); basis.weightKg = num($('#gf-w', sheet)); basis.activity = Number($('#gf-act', sheet).value);
    };
    $$('[data-sex]', sheet).forEach((b) => b.addEventListener('click', () => { read(); basis.sex = b.dataset.sex; draw(); }));
    $$('[data-plan]', sheet).forEach((b) => b.addEventListener('click', () => { read(); basis.plan = b.dataset.plan; draw(); }));
    $$('#gf-age, #gf-h, #gf-w, #gf-act', sheet).forEach((el) => el.addEventListener('change', () => { read(); draw(); }));
    $('#gf-del', sheet)?.addEventListener('click', () => { p.food.goals = null; closeSheet(); save(p, ctx); toast('Ziel entfernt'); });
    $('#gf', sheet).addEventListener('submit', (ev) => {
      ev.preventDefault();
      read();
      const goal = { kcal: num($('#gf-kcal', sheet)), protein: num($('#gf-p', sheet)), carbs: num($('#gf-c', sheet)), fat: num($('#gf-f', sheet)) };
      const hasBasis = F.bmr(basis) != null;
      const err = F.validateGoal(goal, hasBasis ? basis : null);
      if (err) { $('#gf-err', sheet).textContent = err; return; }
      const sg = hasBasis ? F.suggestGoals(basis, basis.plan) : null;
      p.food.goals = { ...goal, floor: hasBasis ? F.kcalFloor(basis) : 1200, confirmedAt: now(),
        basis: { ...basis, bmr: sg?.bmr ?? null, tdee: sg?.tdee ?? null, estimated: true } };
      p.answers = { ...(p.answers || {}), sex: basis.sex, age: basis.age ?? p.answers?.age, heightCm: basis.heightCm ?? p.answers?.heightCm };
      closeSheet();
      save(p, ctx);
      toast('Ziel bestätigt');
    });
  };
  draw();
}

/** Kachel für Heute. */
export function foodTileHTML(p) {
  const t = F.dayTotals(p.food, toKey());
  const g = p.food.goals;
  return `<a class="tile" href="#/ernaehrung"><div class="tile-top"><span class="tile-label">Ernährung</span><span class="tile-ico green">${ICON.leaf}</span></div>
    <div>${t.kcal || g ? `<div class="tile-num">${fmt(t.kcal)}<small>${g ? ` / ${fmt(g.kcal)}` : ''} kcal</small></div><div class="small muted">${t.protein != null && t.kcal ? `Eiweiß ${fmt(t.protein)} g` : 'heute'}</div>` : '<div class="tile-text">Mahlzeit eintragen</div><div class="small muted">optional</div>'}</div></a>`;
}
