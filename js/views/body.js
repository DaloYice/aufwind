// Bereich „Körper“ › Gewicht & Maße (ab v0.17.0). Rechenlogik in js/core/body.js, hier nur Darstellung und Eingabe.
import * as store from '../store.js';
import { $, $$, esc, toast, undoToast, openSheet, closeSheet } from '../ui.js';
import { trendChart, lineChart } from '../chart.js';
import { bindTips } from '../dashboard.js';
import { toKey, formatDate } from '../core/dates.js';
import { bmi, bmiClass } from '../core/assessment.js';
import { ICON } from '../icons.js';
import * as B from '../core/body.js';

let tab = 'gewicht';
let range = '90';
let kind = 'waist';
let listOpen = false;

const MORE_KINDS = { ...Object.fromEntries(Object.entries(B.BODY_KINDS).filter(([k]) => k !== 'weight')), steps: { label: 'Schritte', unit: 'Schritte', step: 1, min: 0, max: 100000 } };
const fmt = (v, d = 1) => (v == null ? '–' : (Math.round(v * 10 ** d) / 10 ** d).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: d }));
const signed = (v, d = 1) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt(Math.abs(v), d)}`);
const nowTime = () => new Date().toTimeString().slice(0, 5);
const srcLabel = (src) => B.SOURCE_LABEL[src || 'manual'] || 'Manuell erfasst';
/** Breite Ansicht (PC): Diagramme mit eigenem Seitenverhältnis statt hochskaliert. */
const wide = () => typeof matchMedia === 'function' && matchMedia('(min-width: 1000px)').matches;
const longDate = (d) => formatDate(d, { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Seite „Körper“. ctx: { finishUpdate(p), rerender() } aus app.js. */
export function renderBody(view, p, ctx) {
  const tabs = [['gewicht', 'Gewicht'], ['mass', 'Maße & Werte']];
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Körper</div><h1>${tab === 'gewicht' ? 'Gewicht' : 'Maße & Werte'}</h1></header>
    <div class="seg-ctl" role="tablist" aria-label="Bereich">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? 'on' : ''}" data-btab="${k}">${l}</button>`).join('')}</div>
    ${tab === 'gewicht' ? weightHTML(p) : moreHTML(p)}`;
  $$('[data-btab]', view).forEach((b) => b.addEventListener('click', () => { tab = b.dataset.btab; ctx.rerender(); }));
  bindTips(view);
  if (tab === 'gewicht') bindWeight(view, p, ctx); else bindMore(view, p, ctx);
}

// ---------- Gewicht ----------
function weightHTML(p) {
  const all = p.logs.weight || [];
  const today = toKey();
  const cur = B.current(all, today);
  const trend = B.weeklyTrend(all, today);
  const note = B.trendNote(trend, cur?.avg ?? cur?.value);
  const goal = B.goalProgress(all, p.body.target, today);
  const total = all.length > 1 ? (cur?.avg ?? cur.value) - all[0].value : null;
  const h = p.answers?.heightCm;
  const curBmi = h && cur ? bmi(h, cur.avg ?? cur.value) : null;
  const shown = B.inRange(B.movingAvg(all), range, today);
  const ms = B.milestoneList(p.body, all);
  const goals = ms.map((m) => ({ kg: m.kg, label: m.final ? `Ziel ${fmt(m.kg)}` : fmt(m.kg) }));
  const sugg = B.suggestMilestones(all[0]?.value, p.body.target).filter((g) => !ms.some((m) => m.kg === g));
  const months = B.monthly(all).slice(-6).reverse();

  return `<div class="body-hero">
      <div class="hero-main">
        <span class="tile-label">${cur?.avg != null ? '7-Tage-Schnitt' : 'Letzter Wert'}</span>
        <div class="hero-num">${cur ? fmt(cur.avg ?? cur.value) : '–'}<small> kg</small></div>
        <span class="small muted">${cur ? `Zuletzt ${fmt(cur.value)} kg am ${longDate(cur.date)}${cur.age > 7 ? ` – vor ${cur.age} Tagen` : ''}` : 'Noch kein Wert erfasst'}</span>
      </div>
      <button type="button" class="btn hero-add" id="w-add">${ICON.plus}Gewicht eintragen</button>
    </div>
    ${all.length ? `<div class="kpi-strip">
      <div><span class="tile-label">Seit Start</span><b class="num">${signed(total)}<small> kg</small></b><span class="small muted">${all.length > 1 ? `seit ${longDate(all[0].date)}` : '–'}</span></div>
      <div><span class="tile-label">Trend pro Woche</span><b class="num">${trend == null ? '–' : signed(trend, 2)}<small>${trend == null ? '' : ' kg'}</small></b><span class="small muted">letzte 4 Wochen</span></div>
      <div><span class="tile-label">Bis zum Ziel</span><b class="num">${goal ? (goal.left > 0 ? fmt(goal.left) : '0') : '–'}<small>${goal ? ' kg' : ''}</small></b><span class="small muted">${goal ? `${goal.pct} % geschafft` : 'Kein Ziel gesetzt'}</span></div>
      ${curBmi ? `<div><span class="tile-label">BMI</span><b class="num">${fmt(curBmi)}</b><span class="small muted">${esc(bmiClass(curBmi))}</span></div>` : ''}
    </div>
    ${goal ? `<div class="goal-bar" role="progressbar" aria-valuenow="${goal.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Fortschritt zum Zielgewicht"><i style="width:${goal.pct}%"></i></div>` : ''}
    <p class="trend-note ${note.tone}">${esc(note.text)}</p>` : ''}

    <section class="panel">
      <div class="panel-head"><h2>Verlauf</h2>
        <div class="seg-ctl mini" role="tablist" aria-label="Zeitraum">${[['30', '30 T'], ['90', '90 T'], ['365', '1 J'], ['all', 'Alle']].map(([k, l]) => `<button role="tab" aria-selected="${k === range}" class="${k === range ? 'on' : ''}" data-range="${k}">${l}</button>`).join('')}</div></div>
      ${all.length ? trendChart(shown, { unit: 'kg', goals, srcLabel, ...(wide() ? { w: 820, h: 260 } : {}) }) : '<p class="muted">Trag deinen ersten Wert ein – ab drei Messungen zeigt die Kurve den 7-Tage-Schnitt.</p>'}
    </section>

    <section class="panel">
      <div class="panel-head"><h2>Ziel & Zwischenziele</h2></div>
      <form id="w-target" class="row form-row">
        <label class="field grow"><span>Zielgewicht in kg (frei wählbar)</span><input type="number" id="w-target-val" inputmode="decimal" step="0.5" min="30" max="350" value="${p.body.target ?? ''}" placeholder="z. B. 95"></label>
        <button class="btn soft" type="submit">Speichern</button>
      </form>
      ${ms.length ? `<ul class="ms-list">${ms.map((m) => {
        const left = cur ? (cur.avg ?? cur.value) - m.kg : null;
        return `<li class="${m.reached ? 'done' : ''}"><span class="ms-dot" aria-hidden="true">${m.reached ? ICON.check : ''}</span>
          <span class="grow"><b>${fmt(m.kg)} kg</b>${m.final ? ' <span class="chip">Ziel</span>' : ''}<br><span class="small muted">${m.reached ? `Erreicht am ${longDate(m.reached)} (7-Tage-Schnitt)` : left != null && left > 0 ? `noch ${fmt(left)} kg` : 'im Schnitt noch nicht erreicht'}</span></span>
          ${m.final ? '' : `<button type="button" class="icon-btn" data-ms-del="${m.kg}" aria-label="Zwischenziel ${fmt(m.kg)} kg entfernen">${ICON.close}</button>`}</li>`;
      }).join('')}</ul>` : ''}
      <form id="w-ms" class="row form-row" style="margin-top:12px">
        <label class="field grow"><span>Eigenes Zwischenziel (kg)</span><input type="number" id="w-ms-val" inputmode="decimal" step="0.5" min="30" max="350"></label>
        <button class="btn soft" type="submit">Hinzufügen</button>
      </form>
      ${sugg.length ? `<p class="small muted" style="margin:12px 0 6px">Vorschläge – nur übernehmen, wenn sie für dich passen:</p><div class="chips">${sugg.map((g) => `<button type="button" class="chip-btn" data-ms-add="${g}">${ICON.plus}${g} kg</button>`).join('')}</div>` : ''}
      <p class="small muted" style="margin:12px 0 0">Ein Zwischenziel gilt als erreicht, wenn dein 7-Tage-Schnitt es erreicht – nicht ein einzelner Wert auf der Waage.</p>
    </section>

    ${months.length ? `<section class="panel"><div class="panel-head"><h2>Monate</h2></div>
      <table class="num-table"><thead><tr><th>Monat</th><th>Schnitt</th><th>Spanne</th><th>Veränderung</th></tr></thead><tbody>
      ${months.map((m) => `<tr><td>${new Date(`${m.month}-01T12:00`).toLocaleDateString('de-DE', { month: 'short', year: 'numeric' })}<span class="small muted"> · ${m.n}×</span></td><td>${fmt(m.avg)} kg</td><td>${fmt(m.min)}–${fmt(m.max)}</td><td class="${m.change < 0 ? 'down' : m.change > 0 ? 'up' : ''}">${m.change == null ? '–' : `${signed(m.change)} kg`}</td></tr>`).join('')}
      </tbody></table></section>` : ''}

    <details class="panel explain"><summary><b>Warum schwankt mein Gewicht von Tag zu Tag?</b></summary>
      <p>Schwankungen von 1–2 kg innerhalb weniger Tage sind normal. Sie kommen vor allem von Wasser: Salz, Kohlenhydrate (die Wasser binden), Darminhalt, Hitze, Training oder Muskelkater, Schlaf und Stress. Fett verändert sich dagegen langsam.</p>
      <p>Deshalb zeigt Aufwind den <b>7-Tage-Schnitt</b> als Linie: Er glättet einzelne Ausreißer. Ob du auf dem richtigen Weg bist, zeigt der Trend über mehrere Wochen – nicht der heutige Wert.</p>
      <p class="small muted">Tipp: zur gleichen Zeit wiegen, am besten morgens nach dem Aufstehen. Nachhaltig sind etwa 0,25–1 % des Körpergewichts pro Woche. Aufwind ist kein Ersatz für ärztliche Beratung.</p>
    </details>

    ${entriesHTML(all, 'weight', 'kg')}`;
}

function entriesHTML(entries, k, unit) {
  if (!entries.length) return '';
  return `<details class="panel" id="b-list" ${listOpen ? 'open' : ''}><summary><span><b>Alle Einträge</b> <span class="muted">(${entries.length})</span></span></summary>
    <ul class="log-list">${entries.slice().reverse().map((e) => `<li><span><b>${longDate(e.date)}</b>${e.time ? ` · ${esc(e.time)}` : ''}<br><span class="small muted">${esc(srcLabel(e.src))}${e.note ? ` · ${esc(e.note)}` : ''}</span></span>
      <span class="row"><b class="num">${fmt(e.value, k === 'steps' ? 0 : 1)}</b>&nbsp;${esc(unit)}<button class="icon-btn" data-del="${e.date}" aria-label="Eintrag vom ${longDate(e.date)} löschen">${ICON.close}</button></span></li>`).join('')}</ul></details>`;
}

function bindList(view, p, k, ctx) {
  $('#b-list', view)?.addEventListener('toggle', (e) => { listOpen = e.target.open; });
  $$('[data-del]', view).forEach((b) => b.addEventListener('click', () => {
    const entry = store.removeLog(p, k, b.dataset.del);
    ctx.rerender();
    if (entry) undoToast('Eintrag gelöscht', () => { store.restoreLog(p, k, entry); ctx.rerender(); toast('Wiederhergestellt'); });
  }));
}

function bindWeight(view, p, ctx) {
  $('#w-add', view).addEventListener('click', () => weightSheet(p, ctx));
  $$('[data-range]', view).forEach((b) => b.addEventListener('click', () => { range = b.dataset.range; ctx.rerender(); }));
  $('#w-target', view).addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = $('#w-target-val', view).value.replace(',', '.');
    const v = raw === '' ? null : Number(raw);
    if (v != null && B.validate('weight', v)) { toast(B.validate('weight', v)); return; }
    p.body.target = v;
    if (p.road) p.road.targetWeight = v; // Road to 5K liest dasselbe Ziel
    afterChange(p, ctx);
    toast(v == null ? 'Ziel entfernt' : 'Ziel gespeichert');
  });
  const addMs = (v) => {
    if (B.validate('weight', v)) { toast(B.validate('weight', v)); return; }
    if (!p.body.milestones.includes(v)) p.body.milestones.push(v);
    afterChange(p, ctx);
  };
  $('#w-ms', view).addEventListener('submit', (e) => { e.preventDefault(); addMs(Number($('#w-ms-val', view).value.replace(',', '.'))); });
  $$('[data-ms-add]', view).forEach((b) => b.addEventListener('click', () => addMs(Number(b.dataset.msAdd))));
  $$('[data-ms-del]', view).forEach((b) => b.addEventListener('click', () => {
    const v = Number(b.dataset.msDel);
    p.body.milestones = p.body.milestones.filter((x) => x !== v);
    delete p.body.reached[v];
    afterChange(p, ctx);
  }));
  bindList(view, p, 'weight', ctx);
}

/** Speichern + Zwischenziele prüfen (sachliche Meldung, kein Konfetti-Druck). */
function afterChange(p, ctx) {
  const fresh = B.updateMilestones(p.body, p.logs.weight || []);
  ctx.finishUpdate(p);
  ctx.rerender();
  fresh.forEach((g, i) => setTimeout(() => toast(`Zwischenziel erreicht: ${fmt(g)} kg im 7-Tage-Schnitt`, 3500), 400 + i * 3600));
}

/** Schnelleingabe Gewicht – auch vom Dashboard aus. Wert, Datum, Uhrzeit, optional Bauchumfang und Notiz. */
export function weightSheet(p, ctx) {
  const last = p.logs.weight?.at(-1)?.value;
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Gewicht eintragen</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <form id="ws-form" class="stack" style="margin-top:12px" novalidate>
      <label class="field"><span>Gewicht in kg</span><input type="number" id="ws-val" inputmode="decimal" step="0.1" min="30" max="350" value="${last ?? ''}" required></label>
      <div class="grid2">
        <label class="field"><span>Datum</span><input type="date" id="ws-date" value="${toKey()}" max="${toKey()}"></label>
        <label class="field"><span>Uhrzeit</span><input type="time" id="ws-time" value="${nowTime()}"></label>
      </div>
      <details><summary class="small">Mehr erfassen (optional)</summary>
        <div class="stack" style="margin-top:10px">
          <label class="field"><span>Bauchumfang in cm</span><input type="number" id="ws-waist" inputmode="decimal" step="0.5" min="40" max="250"></label>
          <label class="field"><span>Notiz</span><input type="text" id="ws-note" maxlength="120" placeholder="z. B. nach dem Urlaub"></label>
        </div></details>
      <p class="small muted" id="ws-err" role="alert" style="margin:0"></p>
      <button class="btn block" type="submit">Speichern</button>
    </form>`);
  const inp = $('#ws-val', sheet);
  inp.select();
  $('#ws-form', sheet).addEventListener('submit', (e) => {
    e.preventDefault();
    const v = Number(inp.value.replace(',', '.'));
    const err = B.validate('weight', v);
    if (err) { $('#ws-err', sheet).textContent = err; inp.focus(); return; }
    const date = $('#ws-date', sheet).value || toKey();
    const time = $('#ws-time', sheet).value;
    const note = $('#ws-note', sheet).value.trim();
    store.addLog(p, 'weight', Math.round(v * 10) / 10, date, { time, note, src: 'manual' });
    const waist = Number($('#ws-waist', sheet).value.replace(',', '.'));
    if (waist && !B.validate('waist', waist)) store.addLog(p, 'waist', waist, date, { time, src: 'manual' });
    closeSheet();
    afterChange(p, ctx);
    toast('Gespeichert');
  });
}

// ---------- Maße & weitere Werte ----------
function moreHTML(p) {
  const k = MORE_KINDS[kind];
  const entries = p.logs[kind] || [];
  const first = entries[0]?.value, last = entries.at(-1)?.value;
  const delta = entries.length > 1 ? last - first : null;
  const dec = kind === 'steps' ? 0 : 1;
  return `<div class="filters">${Object.entries(MORE_KINDS).map(([key, v]) => `<button data-kind="${key}" class="${key === kind ? 'on' : ''}" aria-pressed="${key === kind}">${v.label}</button>`).join('')}</div>
    <section class="panel">
      <div class="kpi-strip">
        <div><span class="tile-label">Letzter Wert</span><b class="num">${last == null ? '–' : fmt(last, dec)}<small> ${esc(k.unit)}</small></b><span class="small muted">${entries.length ? longDate(entries.at(-1).date) : 'noch keiner'}</span></div>
        <div><span class="tile-label">Seit Start</span><b class="num">${delta == null ? '–' : signed(delta, dec)}<small>${delta == null ? '' : ` ${esc(k.unit)}`}</small></b><span class="small muted">${entries.length > 1 ? `seit ${longDate(entries[0].date)}` : '–'}</span></div>
      </div>
      ${lineChart(entries, { unit: k.unit, ...(wide() ? { w: 820, h: 240 } : {}) })}
      <form id="m-form" class="row" style="margin-top:12px" novalidate>
        <input type="number" id="m-val" inputmode="decimal" step="${k.step}" min="${k.min}" max="${k.max}" placeholder="${esc(k.label)} (${esc(k.unit)})" aria-label="${esc(k.label)}" style="flex:1;min-width:0">
        <input type="date" id="m-date" value="${toKey()}" max="${toKey()}" aria-label="Datum" style="max-width:150px">
        <button class="btn" type="submit" aria-label="Speichern">${ICON.plus}</button>
      </form>
      ${kind === 'fat' || kind === 'muscle' ? '<p class="small muted" style="margin:8px 0 0">Werte von Körperfettwaagen schwanken stark (z. B. mit dem Wassergehalt). Vergleiche nur Messungen unter gleichen Bedingungen.</p>' : ''}
      ${kind === 'waist' ? '<p class="small muted" style="margin:8px 0 0">Messen auf Höhe des Bauchnabels, entspannt ausatmen, Maßband waagrecht.</p>' : ''}
    </section>
    ${entriesHTML(entries, kind, k.unit)}`;
}

function bindMore(view, p, ctx) {
  $$('[data-kind]', view).forEach((b) => b.addEventListener('click', () => { kind = b.dataset.kind; ctx.rerender(); }));
  $('#m-form', view).addEventListener('submit', (e) => {
    e.preventDefault();
    const v = Number($('#m-val', view).value.replace(',', '.'));
    const k = MORE_KINDS[kind];
    if (!Number.isFinite(v) || v < k.min || v > k.max || $('#m-val', view).value === '') { toast(`${k.label}: bitte einen Wert zwischen ${k.min} und ${k.max} eingeben`); return; }
    store.addLog(p, kind, v, $('#m-date', view).value || toKey(), { src: 'manual' });
    ctx.finishUpdate(p);
    ctx.rerender();
    toast('Gespeichert');
  });
  bindList(view, p, kind, ctx);
}

/** Kleine Kachel für Heute: 7-Tage-Schnitt, Trend, Mini-Verlauf. */
export function weightTileHTML(p) {
  const all = p.logs.weight || [];
  const cur = B.current(all);
  const trend = B.weeklyTrend(all);
  return `<button type="button" class="tile" id="t-weight"><div class="tile-top"><span class="tile-label">Gewicht</span><span class="tile-ico violet">${ICON.scale}</span></div>
    <div>${cur ? `<div class="tile-num">${fmt(cur.avg ?? cur.value)}<small> kg</small></div><div class="small muted">${cur.avg != null ? '7-Tage-Schnitt' : `zuletzt ${longDate(cur.date)}`}${trend != null ? ` · ${signed(trend, 1)} kg/Wo.` : ''}</div>` : '<div class="tile-text">Eintragen</div><div class="small muted">Noch kein Wert</div>'}</div></button>`;
}
