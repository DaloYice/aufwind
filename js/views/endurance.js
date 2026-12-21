// Bereiche „Rolle“ und „Laufen“ (ab v0.21.0): Auswertung, Vergleiche mit Hinweisen, Verläufe, Zwift-Export, Geh-Lauf-Timer, Schuhe.
import { $, $$, esc, toast, openSheet, closeSheet, download } from '../ui.js';
import { toKey, addDays, formatDate } from '../core/dates.js';
import { addSession, updateSession } from '../core/records.js';
import * as E from '../core/endurance.js';
import * as road from '../core/road.js';
import { getStream } from '../db.js';
import { bindTips } from '../dashboard.js';
import { runPlayer } from '../player.js';
import { ICON } from '../icons.js';

const fmtDur = (s) => { const m = Math.round((s || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`; };
const km = (m) => (m == null ? '' : `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} km`);
const dLong = (k) => formatDate(k, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const de = (n, d = 0) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const RPE_LABEL = { 1: 'sehr leicht', 2: 'sehr leicht', 3: 'leicht', 4: 'leicht', 5: 'mittel', 6: 'mittel', 7: 'schwer', 8: 'schwer', 9: 'sehr schwer', 10: 'maximal' };
const FB = { leicht: 'zu leicht', passt: 'angemessen', schwer: 'zu anstrengend', beschwerden: 'mit Beschwerden', unvollstaendig: 'nicht ganz geschafft' };
const FTP_SRC = { test: 'eigener FTP-Test', app: 'aus Zwift oder einer anderen App', angabe: 'eigene Angabe' };
const PAIN = { wade: 'Wade', ruecken: 'Rücken', knie: 'Knie', huefte: 'Hüfte', fuss: 'Fuß / Sprunggelenk', andere: 'Andere Stelle' };

export const ftpOf = (p) => Number(p.road?.gear?.ftp || p.ride?.ftp) || null;
const ftpMeta = (p) => (p.road?.gear?.ftp ? p.road.gear : p.ride || {});
const srcChip = (s) => (s.slot === 'import' ? '<span class="chip est">Import</span>' : s.importId ? '<span class="chip est">mit Importdaten</span>' : s.slot === 'lauftimer' ? '<span class="chip">Geh-Lauf-Timer</span>' : '<span class="chip">Aufwind</span>');

export const enduranceTabs = (active) => `<nav class="seg-ctl" aria-label="Ausdauer">${[['rolle', 'Rolle'], ['lauf', 'Laufen']]
  .map(([h, l]) => `<a href="#/${h}" class="${h === active ? 'on' : ''}" ${h === active ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;

// ---------- kleine Diagramme ----------
/** Punkte über die Zeit; fmt formatiert Achse und Tooltip. invert: kleiner = besser (Pace) – Achse umgedreht. */
export function seriesChart(points, { fmt = (v) => de(v), unit = '', invert = false, flagged = () => false, w = 360, h = 170, range = null } = {}) {
  if (!points.length) return '';
  const pad = { l: 44, r: 10, t: 12, b: 24 };
  const vals = points.map((p) => p.value);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (min === max) { min -= 1; max += 1; }
  const span = max - min; const floor = Math.min(...vals) >= 0 ? 0 : -Infinity; min = Math.max(floor, min - span * 0.12); max += span * 0.12;
  if (range) [min, max] = range; // feste Skala, z. B. Stärke 0–10
  const x = (i) => pad.l + (points.length === 1 ? (w - pad.l - pad.r) / 2 : (i / (points.length - 1)) * (w - pad.l - pad.r));
  const y = (v) => { const f = (v - min) / (max - min); return pad.t + (invert ? f : 1 - f) * (h - pad.t - pad.b); };
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const ticks = [0, 0.5, 1].map((f) => min + f * (max - min));
  const lab = points.length <= 3 ? points.map((_, i) => i) : [0, points.length - 1];
  return `<svg class="chart line-chart e-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Verlauf ${esc(unit)}">
    ${ticks.map((t) => `<line class="axis" x1="${pad.l}" x2="${w - pad.r}" y1="${y(t)}" y2="${y(t)}"/><text class="lbl" x="${pad.l - 6}" y="${y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`).join('')}
    <path class="line" d="${path}"/>
    ${points.map((p, i) => `<g class="hit" data-tip="${esc(`${dLong(p.date)}: ${fmt(p.value)} ${unit}${p.note ? ` · ${p.note}` : ''}`)}"><circle cx="${x(i)}" cy="${y(p.value)}" r="12" fill="transparent"/>
      <circle class="dot${flagged(p) ? ' flag' : ''}" cx="${x(i)}" cy="${y(p.value)}" r="4"/></g>`).join('')}
    ${lab.map((i) => `<text class="lbl" x="${x(i)}" y="${h - 8}" text-anchor="${points.length > 1 && i === 0 ? 'start' : points.length > 1 ? 'end' : 'middle'}">${formatDate(points[i].date)}</text>`).join('')}
  </svg>`;
}

/** Säulen je Woche. */
export function weekBars(weeks, key, { unit = 'min', w = 360, h = 140 } = {}) {
  const max = Math.max(1, ...weeks.map((x) => x[key]));
  const pad = { l: 8, r: 8, t: 14, b: 22 };
  const slot = (w - pad.l - pad.r) / weeks.length;
  return `<svg class="chart e-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Umfang je Woche in ${unit}">
    ${weeks.map((x, i) => {
      const bh = ((h - pad.t - pad.b) * x[key]) / max;
      const label = `Woche ab ${formatDate(x.week)}: ${de(x[key], key === 'km' ? 1 : 0)} ${unit} · ${x.n} ${x.n === 1 ? 'Einheit' : 'Einheiten'}`;
      return `<g class="hit" data-tip="${esc(label)}"><rect x="${pad.l + i * slot}" y="${pad.t}" width="${slot}" height="${h - pad.t - pad.b}" fill="transparent"/>
        <rect class="e-track" x="${pad.l + i * slot + slot * 0.18}" y="${pad.t}" width="${slot * 0.64}" height="${h - pad.t - pad.b}" rx="3"/>
        <rect class="e-bar${i === weeks.length - 1 ? ' cur' : ''}" x="${pad.l + i * slot + slot * 0.18}" y="${h - pad.b - bh}" width="${slot * 0.64}" height="${bh}" rx="3"/></g>`;
    }).join('')}
    <text class="lbl" x="${pad.l}" y="${h - 6}">${formatDate(weeks[0].week)}</text><text class="lbl" x="${w - pad.r}" y="${h - 6}" text-anchor="end">diese Woche</text>
  </svg>`;
}

/** Verlauf einer Einheit (5-s-Schritte), optional mit geplantem Verlauf als Stufen dahinter. */
function streamChart(values, { step = 5, unit = '', cls = 'pw', plan = null, label = '', fmt = (v) => de(v) } = {}) {
  const w = 360, h = 150, pad = { l: 40, r: 8, t: 10, b: 22 };
  const n = values.length;
  const every = Math.max(1, Math.ceil(n / 240));
  const pts = [];
  for (let i = 0; i < n; i += every) { const s = values.slice(i, i + every).filter((v) => v != null); pts.push(s.length ? s.reduce((t, v) => t + v, 0) / s.length : null); }
  const planMax = plan ? Math.max(...plan.map((x) => x[2] ?? 0)) : 0;
  const vals = pts.filter((v) => v != null);
  if (!vals.length && !plan) return '';
  let min = Math.min(...vals, ...(plan ? [plan.reduce((m, x) => (x[1] != null ? Math.min(m, x[1]) : m), Infinity)] : [])), max = Math.max(...vals, planMax);
  if (!Number.isFinite(min)) min = 0;
  if (min === max) { min -= 1; max += 1; }
  const span = max - min; min = Math.max(0, min - span * 0.1); max += span * 0.08;
  const dur = n * step;
  const x = (sec) => pad.l + (sec / Math.max(1, dur)) * (w - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - min) / (max - min)) * (h - pad.t - pad.b);
  let path = '', pen = false;
  pts.forEach((v, i) => { if (v == null) { pen = false; return; } path += `${pen ? 'L' : 'M'}${x(i * every * step).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
  let planRects = '';
  if (plan) { let t = 0; for (const [sec, lo, hi] of plan) { if (lo != null) planRects += `<rect class="e-plan" x="${x(t)}" y="${y(hi)}" width="${Math.max(1, x(t + sec) - x(t))}" height="${Math.max(2, y(lo) - y(hi))}"/>`; t += sec; } }
  const ticks = [min, (min + max) / 2, max];
  const mins = Math.round(dur / 60);
  return `<figure class="e-stream"><figcaption class="small"><b>${esc(label)}</b>${plan ? ' <span class="muted">· Fläche = geplanter Bereich</span>' : ''}</figcaption>
    <svg class="chart e-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">
    ${ticks.map((t) => `<line class="axis" x1="${pad.l}" x2="${w - pad.r}" y1="${y(t)}" y2="${y(t)}"/><text class="lbl" x="${pad.l - 5}" y="${y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`).join('')}
    ${planRects}<path class="e-line ${cls}" d="${path}"/>
    <text class="lbl" x="${pad.l}" y="${h - 6}">0</text><text class="lbl" x="${w - pad.r}" y="${h - 6}" text-anchor="end">${mins} Min</text></svg></figure>`;
}

/** Geplanter Verlauf allein (ohne Messwerte): Stufen in Watt (mit FTP) oder % FTP. */
function planChart(plan, ftp) {
  const total = plan.reduce((t, x) => t + x[0], 0);
  const vals = [];
  for (const [sec, lo, hi] of plan) for (let t = 0; t < sec; t += 5) vals.push(lo == null ? null : ftp ? ((lo + hi) / 2) * ftp / 100 : (lo + hi) / 2);
  return streamChart(vals, { cls: 'plan', label: ftp ? `Geplante Leistung (Watt, ${total ? Math.round(total / 60) : 0} Min)` : 'Geplante Belastung in % deiner FTP', fmt: (v) => (ftp ? de(v) : `${de(v)} %`) });
}

// ---------- Rolle ----------
export function renderRolle(view, p, ctx) {
  const today = toKey();
  const list = E.rides(p);
  const last28 = list.filter((s) => s.date > addDays(today, -28));
  const withPw = last28.filter((s) => s.metrics?.avgPower != null);
  const withHr = last28.filter((s) => s.metrics?.avgHr != null);
  const ftp = ftpOf(p);
  const fm = ftpMeta(p);
  const key = ctx.state.cmp || 'hrPw';
  const binsAvail = E.commonBins(list, key);
  const bin = binsAvail.includes(ctx.state.bin) ? ctx.state.bin : binsAvail[0];
  const cmp = bin != null ? E.compare(list, bin, key) : { points: [] };
  const planned = p.road?.active ? road.sessionFor(p, today) : null;
  const zw = road.radWorkouts().filter((w) => !p.road?.active || w.from <= (p.road.phase || 1));
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Training</div><h1>Rolle</h1></header>
    ${enduranceTabs('rolle')}
    <div class="kpi-strip"><div><b>${last28.length}</b><span>Fahrten · 4 Wochen</span></div><div><b>${de(last28.reduce((t, s) => t + (s.durationSec || 0), 0) / 60)}</b><span>Minuten</span></div>
      <div><b>${withPw.length ? `${Math.round(withPw.reduce((t, s) => t + s.metrics.avgPower, 0) / withPw.length)} W` : '–'}</b><span>Ø Leistung${withPw.length ? ` · ${withPw.length} mit Watt` : ' · keine Messung'}</span></div>
      <div><b>${withHr.length ? `${Math.round(withHr.reduce((t, s) => t + s.metrics.avgHr, 0) / withHr.length)}` : '–'}</b><span>Ø Puls${withHr.length ? '' : ' · keine Messung'}</span></div></div>

    <section class="panel"><div class="panel-head"><h2>FTP und Zonen</h2>${ftp ? `<button type="button" class="btn ghost sm" id="ftp-edit">Ändern</button>` : ''}</div>
      ${ftp ? `<p class="small" style="margin-top:0"><b>${ftp} W</b> · ${esc(FTP_SRC[fm.ftpSrc] || 'im Profil eingetragen')}${fm.ftpDate ? ` vom ${formatDate(fm.ftpDate, { day: '2-digit', month: '2-digit', year: 'numeric' })}` : ''}</p>
        <table class="e-zones"><thead><tr><th>Zone</th><th>Bereich</th><th>Watt</th></tr></thead><tbody>${E.zoneWatts(ftp).map((z) => `<tr><td>${z.n} · ${esc(z.name)}</td><td>${z.lo}${z.hi === Infinity ? '+' : `–${z.hi}`} %</td><td>${z.wLo}${z.wHi ? `–${z.wHi}` : '+'} W</td></tr>`).join('')}</tbody></table>
        <p class="small muted">Zonen nach Coggan. Eine FTP gilt nur, solange sie zu deiner Form passt – nach einigen Wochen Training lohnt ein neuer Test.</p>`
      : `<p class="small" style="margin-top:0">Noch keine FTP hinterlegt. Ohne echten Wert gibt es keine Wattzonen – Aufwind schätzt keine FTP. Die Einheiten laufen dann nach Anstrengungsgefühl (1–10).</p>
        <button type="button" class="btn soft" id="ftp-edit">FTP eintragen</button>`}
    </section>

    <section class="panel viz"><div class="panel-head"><h2>Umfang je Woche</h2><span class="small muted">Minuten · 12 Wochen</span></div>
      ${list.length ? weekBars(E.weekly(list, today), 'min') : '<p class="muted small" style="margin:0">Noch keine Fahrten.</p>'}</section>

    <section class="panel"><div class="panel-head"><h2>Vergleich über die Zeit</h2></div>
      <div class="seg-ctl mini e-cmp" role="radiogroup" aria-label="Vergleich"><button type="button" role="radio" aria-checked="${key === 'hrPw'}" class="${key === 'hrPw' ? 'on' : ''}" data-cmp="hrPw">Watt bei gleichem Puls</button><button type="button" role="radio" aria-checked="${key === 'pwHr'}" class="${key === 'pwHr' ? 'on' : ''}" data-cmp="pwHr">Puls bei gleicher Leistung</button></div>
      ${binsAvail.length ? `<div class="chips-select" role="radiogroup" aria-label="Bereich">${binsAvail.slice(0, 8).map((b) => `<button type="button" role="radio" aria-checked="${b === bin}" class="${b === bin ? 'selected' : ''}" data-bin="${b}">${key === 'hrPw' ? `Puls ${b}–${b + 9}` : `${b}–${b + 19} W`}</button>`).join('')}</div>
        <div class="viz">${seriesChart(cmp.points.map((x) => ({ date: x.date, value: x.value, note: [`${de(x.minutes, 1)} Min im Bereich`, ...x.flags].join(' · '), flags: x.flags })), { unit: key === 'hrPw' ? 'W' : 'bpm', flagged: (x) => x.flags.length })}</div>
        <p class="small">${key === 'hrPw' ? `Mehr Watt bei gleichem Puls (${bin}–${bin + 9}) heißt: Die Ausdauer wird besser.` : `Weniger Puls bei gleicher Leistung (${bin}–${bin + 19} W) heißt: Die Ausdauer wird besser.`}</p>
        ${cmp.limited ? `<div class="trend-note warn"><b>Nur eingeschränkt vergleichbar.</b> Hohl markierte Punkte: ${esc(cmp.notes.join(', '))}.</div>` : ''}
        <p class="small muted">Der Puls hängt auch von Schlaf, Wärme, Koffein, Stress und Tagesform ab. Der Vergleich zeigt eine Richtung, keinen Beweis.</p>`
      : `<p class="small muted" style="margin:0">Dafür braucht es mindestens zwei Fahrten mit Puls <b>und</b> Leistung im gleichen Bereich – zum Beispiel Zwift-Fahrten über den <a href="#/import">Import</a>. Ohne Messwerte gibt es keinen Vergleich.</p>`}
    </section>

    <section class="panel"><div class="panel-head"><h2>Fahrten</h2><span class="small muted">${list.length}</span></div>
      ${list.length ? `<ul class="food-list e-list">${list.slice(-30).reverse().map((s) => { const r = E.rideInfo(s); return `<li><a class="grow" href="#/einheit/${s.id}"><b>${esc(s.title)}</b> ${srcChip(s)}<br>
        <span class="small muted">${dLong(s.date)} · ${fmtDur(s.durationSec)}${r.feedback ? ` · ${esc(FB[r.feedback] || '')}` : ''}${r.rpe ? ` · RPE ${r.rpe}` : ''}</span><br>
        <span class="small">${[r.avgPower != null ? `Ø ${r.avgPower} W` : '', r.np ? `NP ${r.np} W` : '', r.avgHr != null ? `Ø ${r.avgHr} bpm` : '', r.avgCad != null ? `Ø ${r.avgCad} U/min` : '', r.decoupling != null ? `Entkopplung ${de(r.decoupling, 1)} %` : ''].filter(Boolean).join(' · ') || '<span class="muted">keine Messwerte</span>'}</span></a>
        <span class="chev" aria-hidden="true">${ICON.chevron}</span></li>`; }).join('')}</ul>` : '<p class="muted small" style="margin:0">Noch keine Fahrten. Rolleneinheiten aus dem Plan erscheinen hier automatisch, Zwift-Fahrten über den Import.</p>'}
    </section>

    <section class="panel"><div class="panel-head"><h2>Als Zwift-Workout</h2></div>
      <p class="small" style="margin-top:0">Lade eine Einheit als <code>.zwo</code>-Datei und leg sie in <code>Dokumente\\Zwift\\Workouts\\&lt;deine Zwift-Nummer&gt;</code>. In Zwift steht sie dann unter „Eigene Workouts“. Zwift rechnet die Watt mit der FTP aus deinem Zwift-Profil.</p>
      ${planned?.type === 'rad' && planned.steps.some((s) => s.pct) ? `<button type="button" class="btn soft" id="zwo-today">${ICON.download}Heutige Einheit: ${esc(planned.title)}</button>` : ''}
      <ul class="food-list">${zw.map((w) => `<li><span class="grow"><b>${esc(w.name)}</b><br><span class="small muted">${esc(w.kind)} · ${Math.round(w.parts.reduce((t, x) => t + x[0], 0) / 60)} Min</span></span>
        <button type="button" class="btn ghost sm" data-zwo="${w.id}" aria-label="${esc(w.name)} als Zwift-Datei laden">${ICON.download}.zwo</button></li>`).join('')}</ul>
    </section>`;
  bindTips(view);
  $$('[data-cmp]', view).forEach((b) => b.addEventListener('click', () => { ctx.state.cmp = b.dataset.cmp; ctx.state.bin = null; ctx.rerender(); }));
  $$('[data-bin]', view).forEach((b) => b.addEventListener('click', () => { ctx.state.bin = Number(b.dataset.bin); ctx.rerender(); }));
  $('#ftp-edit', view)?.addEventListener('click', () => ftpSheet(p, ctx));
  $$('[data-zwo]', view).forEach((b) => b.addEventListener('click', () => {
    const w = road.radWorkouts().find((x) => x.id === b.dataset.zwo);
    download(E.zwoName(w.name), E.toZwo({ name: w.name, description: `${w.kind} · aus Aufwind`, parts: w.parts }), 'application/xml');
  }));
  $('#zwo-today', view)?.addEventListener('click', () => download(E.zwoName(planned.title), E.toZwo({ name: planned.title, description: planned.info || 'aus Aufwind', parts: road.planParts(planned.steps) }), 'application/xml'));
}

function ftpSheet(p, ctx) {
  const fm = ftpMeta(p);
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">FTP</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="small muted">Die FTP ist die Leistung, die du etwa eine Stunde halten kannst. Trag nur einen echten Wert ein – z. B. aus einem FTP-Test in Zwift.</p>
    <label class="field"><span>FTP in Watt</span><input type="number" inputmode="numeric" id="f-w" min="50" max="600" value="${ftpOf(p) ?? ''}"></label>
    <label class="field"><span>Woher stammt der Wert?</span><select id="f-src">${Object.entries(FTP_SRC).map(([k, l]) => `<option value="${k}" ${fm.ftpSrc === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="field"><span>Datum</span><input type="date" id="f-d" value="${fm.ftpDate || toKey()}" max="${toKey()}"></label>
    <div class="row" style="gap:8px"><button class="btn" id="f-save">Speichern</button>${ftpOf(p) ? '<button class="btn ghost" id="f-del">Entfernen</button>' : ''}</div>`);
  const save = (w) => {
    const meta = w ? { ftp: w, ftpSrc: $('#f-src', sheet).value, ftpDate: $('#f-d', sheet).value || toKey() } : { ftp: null, ftpSrc: null, ftpDate: null };
    if (p.road) p.road.gear = { ...(p.road.gear || {}), ...meta }; else p.ride = { ...(p.ride || {}), ...meta };
    closeSheet(); ctx.finishUpdate(p); ctx.rerender();
  };
  $('#f-save', sheet).addEventListener('click', () => {
    const w = Number($('#f-w', sheet).value);
    if (!(w >= 50 && w <= 600)) { toast('Bitte einen Wert zwischen 50 und 600 Watt eintragen.'); return; }
    save(Math.round(w));
  });
  $('#f-del', sheet)?.addEventListener('click', () => save(null));
}

// ---------- Laufen ----------
export function renderLauf(view, p, ctx) {
  const today = toKey();
  const list = E.runs(p);
  const info = list.map(E.runInfo);
  const last28 = info.filter((r) => r.date > addDays(today, -28));
  const withDist = last28.filter((r) => r.distanceM != null);
  const shares = last28.filter((r) => r.runShare != null);
  const bests = E.runBests(list);
  const shoes = (p.shoes || []).filter((s) => !s.removed);
  const st = ctx.state;
  const preset = timerPreset(p);
  st.run ??= preset.run; st.walk ??= preset.walk; st.reps ??= preset.reps;
  const safe = p.road?.active ? road.safety(p, today, 'lauf') : null;
  const early = p.road?.active && p.road.phase < 3;
  const blocked = safe?.level === 'stop';
  const sess = E.walkRunSession({ run: st.run, walk: st.walk, reps: st.reps });
  const paces = info.filter((r) => r.paceSec).map((r) => ({ date: r.date, value: r.paceSec, note: `${km(r.distanceM)}${r.runShare != null ? ` · ${r.runShare} % gelaufen` : ''}` }));
  const dists = info.filter((r) => r.distanceM != null).map((r) => ({ date: r.date, value: r.distanceM / 1000 }));
  const share = info.filter((r) => r.runShare != null).map((r) => ({ date: r.date, value: r.runShare, note: r.walkRun.src === 'geschaetzt' ? 'geschätzt' : 'laut Plan' }));
  const opt = (vals, cur, fmt) => vals.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${fmt(v)}</option>`).join('');
  const sec = (v) => (v >= 60 ? `${de(v / 60, v % 60 ? 1 : 0)} Min` : `${v} s`);
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Training</div><h1>Laufen</h1></header>
    ${enduranceTabs('lauf')}
    <div class="kpi-strip"><div><b>${last28.length}</b><span>Läufe · 4 Wochen</span></div>
      <div><b>${withDist.length ? de(withDist.reduce((t, r) => t + r.distanceM, 0) / 1000, 1) : '–'}</b><span>km${withDist.length < last28.length ? ` · ${last28.length - withDist.length} ohne Distanz` : ''}</span></div>
      <div><b>${de(last28.reduce((t, r) => t + (r.durationSec || 0), 0) / 60)}</b><span>Minuten</span></div>
      <div><b>${shares.length ? `${Math.round(shares.reduce((t, r) => t + r.runShare, 0) / shares.length)} %` : '–'}</b><span>Laufanteil</span></div></div>

    <section class="panel" id="timer"><div class="panel-head"><h2>Geh-Lauf-Timer</h2><span class="small muted">${sess.minutes} Min</span></div>
      ${early ? `<div class="trend-note warn">In deinem Plan kommt Laufen ab Phase 3 – du bist in Phase ${p.road.phase}. Bis dahin baut Aufwind Wade, Rücken und Grundlage auf. Der Timer ist für später oder nach Rücksprache gedacht.</div>` : ''}
      ${safe && safe.level !== 'ok' ? `<div class="trend-note ${blocked ? 'warn' : ''}"><b>${blocked ? 'Heute nicht laufen.' : 'Heute vorsichtig.'}</b> ${esc(safe.reasons.join(' '))}</div>` : ''}
      <div class="e-timer">
        <label class="field"><span>Laufen</span><select id="t-run">${opt([30, 45, 60, 90, 120, 180, 240, 300, 420, 600], st.run, sec)}</select></label>
        <label class="field"><span>Gehen</span><select id="t-walk">${opt([30, 60, 90, 120, 180], st.walk, sec)}</select></label>
        <label class="field"><span>Wiederholungen</span><select id="t-reps">${opt([1, 2, 3, 4, 5, 6, 8, 10], st.reps, (v) => `${v} ×`)}</select></label>
      </div>
      <p class="small muted">Mit 3 Min zügigem Einlaufen und 2 Min Ausgehen. Beim Wechsel gibt es einen Ton und eine Ansage${preset.fromPlan ? ` · Vorschlag aus deinem Plan (Woche ${preset.week + 1} in Phase 4)` : ''}.</p>
      <label class="check"><input type="checkbox" id="t-sound" ${st.sound !== false ? 'checked' : ''}> Ton und Ansage beim Wechsel</label>
      <button type="button" class="btn" id="t-go" ${blocked ? 'disabled' : ''}>${ICON.play}Timer starten</button>
    </section>

    ${paces.length ? `<section class="panel viz"><div class="panel-head"><h2>Pace</h2><span class="small muted">Minuten je km · oben = schneller</span></div>${seriesChart(paces, { fmt: (v) => E.fmtPace(Math.round(v)).replace(' /km', ''), unit: 'min/km', invert: true })}
      <p class="small muted">Läufe mit Gehpausen sind langsamer – vergleiche am besten Läufe mit ähnlichem Laufanteil.</p></section>` : ''}
    ${dists.length ? `<section class="panel viz"><div class="panel-head"><h2>Distanz</h2><span class="small muted">km je Lauf</span></div>${seriesChart(dists, { fmt: (v) => de(v, 1), unit: 'km' })}</section>` : ''}
    ${share.length ? `<section class="panel viz"><div class="panel-head"><h2>Laufanteil</h2><span class="small muted">% der Zeit gelaufen statt gegangen</span></div>${seriesChart(share, { fmt: (v) => `${de(v)} %`, unit: '' })}</section>` : ''}
    ${list.length ? `<section class="panel viz"><div class="panel-head"><h2>Umfang je Woche</h2><span class="small muted">Minuten · 12 Wochen</span></div>${weekBars(E.weekly(list, today), 'min')}</section>` : ''}

    <section class="panel"><div class="panel-head"><h2>Bestwerte</h2></div>
      ${list.length ? `<ul class="trend-lines">${[
        bests.longestRun && ['Längster Laufabschnitt am Stück', fmtDur(bests.longestRun.walkRun.longestRunSec), bests.longestRun],
        bests.longestDist && ['Weiteste Strecke', km(bests.longestDist.distanceM), bests.longestDist],
        bests.longestTime && ['Längste Einheit', fmtDur(bests.longestTime.durationSec), bests.longestTime],
        bests.fastestKm && ['Schnellste Pace (ab 1 km, fast ohne Gehen)', E.fmtPace(bests.fastestKm.paceSec), bests.fastestKm],
      ].filter(Boolean).map(([l, v, r]) => `<li><b>${esc(l)}:</b> ${esc(v)} <span class="muted small">· ${formatDate(r.date, { day: '2-digit', month: '2-digit', year: 'numeric' })}</span></li>`).join('')}</ul>` : '<p class="muted small" style="margin:0">Noch keine Läufe.</p>'}
    </section>

    <section class="panel"><div class="panel-head"><h2>Läufe</h2><span class="small muted">${list.length}</span></div>
      ${list.length ? `<ul class="food-list e-list">${list.slice(-30).reverse().map((s) => { const r = E.runInfo(s); const shoe = shoes.find((x) => x.id === r.shoeId) || (p.shoes || []).find((x) => x.id === r.shoeId); return `<li><a class="grow" href="#/einheit/${s.id}"><b>${esc(s.title)}</b> ${srcChip(s)}${r.issue ? ' <span class="chip warn">Beschwerden</span>' : ''}<br>
        <span class="small muted">${dLong(s.date)} · ${fmtDur(s.durationSec)}${r.rpe ? ` · RPE ${r.rpe}` : ''}</span><br>
        <span class="small">${[r.distanceM != null ? km(r.distanceM) : '', r.paceSec ? E.fmtPace(r.paceSec) : '', r.avgHr != null ? `Ø ${r.avgHr} bpm` : '', r.runShare != null ? `${r.runShare} % gelaufen${r.walkRun.src === 'geschaetzt' ? ' (geschätzt)' : ''}` : '', r.surface ? E.SURFACES[r.surface] : '', shoe ? shoe.name : '', r.weather ? E.WEATHER[r.weather] : ''].filter(Boolean).map(esc).join(' · ') || '<span class="muted">noch keine Details</span>'}</span></a>
        <button type="button" class="btn ghost sm" data-run="${s.id}">Ergänzen</button></li>`; }).join('')}</ul>` : '<p class="muted small" style="margin:0">Noch keine Läufe. Laufeinheiten aus dem Plan, der Timer und importierte Läufe erscheinen hier.</p>'}
    </section>

    <section class="panel"><div class="panel-head"><h2>Laufschuhe</h2><button type="button" class="btn ghost sm" id="sh-add">${ICON.plus}Schuh</button></div>
      ${shoes.length ? `<ul class="food-list">${shoes.map((s) => `<li><span class="grow"><b>${esc(s.name)}</b>${s.retired ? ' <span class="chip">ausgemustert</span>' : ''}<br><span class="small muted">${de(E.shoeKm(p, s.id), 1)} km eingetragen · seit ${formatDate(s.since, { day: '2-digit', month: '2-digit', year: 'numeric' })}</span></span>
        <button type="button" class="btn ghost sm" data-shoe="${s.id}">${s.retired ? 'Wieder nutzen' : 'Ausmustern'}</button></li>`).join('')}</ul>
        <p class="small muted">Gezählt werden nur Läufe mit eingetragener Distanz und diesem Schuh.</p>` : '<p class="muted small" style="margin:0">Trag deine Laufschuhe ein, dann zählt Aufwind die Kilometer je Paar.</p>'}
    </section>`;
  bindTips(view);
  const keep = () => { st.run = Number($('#t-run', view).value); st.walk = Number($('#t-walk', view).value); st.reps = Number($('#t-reps', view).value); };
  ['#t-run', '#t-walk', '#t-reps'].forEach((id) => $(id, view).addEventListener('change', () => { keep(); ctx.rerender(); }));
  $('#t-sound', view).addEventListener('change', (e) => { st.sound = e.target.checked; });
  $('#t-go', view).addEventListener('click', () => {
    keep();
    const c = E.walkRunSession({ run: st.run, walk: st.walk, reps: st.reps });
    const settings = { ...ctx.settings(), ...(st.sound !== false ? { sound: true, speech: true } : { sound: false, speech: false }) };
    runPlayer(c, settings, (res) => {
      if (!res) return;
      const { session } = addSession(p, {
        date: toKey(), slot: 'lauftimer', type: 'lauf', sport: 'lauf', title: c.title, durationSec: res.durationSec, cats: { ausdauer: res.durationSec },
        feedback: res.feedback, ...(res.rated ? { rated: res.rated } : {}), ...(res.issue ? { issue: true } : {}), ...(res.partial ? { partial: true } : {}),
        walkRun: E.walkRunOf(res.done),
      });
      ctx.finishUpdate(p);
      ctx.rerender();
      runSheet(p, ctx, session.id, true);
    }, { allowPartial: true });
  });
  $$('[data-run]', view).forEach((b) => b.addEventListener('click', () => runSheet(p, ctx, b.dataset.run)));
  $('#sh-add', view).addEventListener('click', () => shoeSheet(p, ctx));
  $$('[data-shoe]', view).forEach((b) => b.addEventListener('click', () => {
    const s = p.shoes.find((x) => x.id === b.dataset.shoe);
    Object.assign(s, { retired: !s.retired, at: new Date().toISOString() });
    ctx.finishUpdate(p); ctx.rerender();
  }));
}

/** Vorschlag für den Timer: in Phase 4 die Werte der aktuellen Planwoche, sonst ein vorsichtiger Einstieg. */
function timerPreset(p) {
  if (p.road?.active && p.road.phase === 4) {
    const week = road.weekInPhase(p, toKey());
    const [run, walk, reps] = road.WALK_RUN[Math.min(week, road.WALK_RUN.length - 1)];
    return { run, walk: walk || 60, reps, fromPlan: true, week };
  }
  return { run: 60, walk: 120, reps: 3 };
}

function shoeSheet(p, ctx) {
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Laufschuh</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <label class="field"><span>Name</span><input id="s-n" maxlength="60" placeholder="z. B. Marke und Modell"></label>
    <label class="field"><span>Im Einsatz seit</span><input type="date" id="s-d" value="${toKey()}" max="${toKey()}"></label>
    <button class="btn" id="s-save">Hinzufügen</button>`);
  $('#s-save', sheet).addEventListener('click', () => {
    const n = $('#s-n', sheet).value.trim();
    if (!n) { toast('Bitte einen Namen eintragen.'); return; }
    (p.shoes ||= []).push(E.newShoe(n, $('#s-d', sheet).value || toKey()));
    closeSheet(); ctx.finishUpdate(p); ctx.rerender();
  });
}

/** Lauf ergänzen: Distanz, Untergrund, Schuh, Wetter, RPE, Beschwerden. */
function runSheet(p, ctx, id, fresh = false) {
  const s = p.sessions.find((x) => x.id === id);
  if (!s) return;
  const r = s.run || {};
  const shoes = (p.shoes || []).filter((x) => !x.retired || x.id === r.shoeId);
  const fileDist = s.metrics?.distanceM;
  const sel = (idn, obj, cur, none = '–') => `<select id="${idn}"><option value="">${none}</option>${Object.entries(obj).map(([k, l]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">${fresh ? 'Gespeichert – noch ergänzen?' : 'Lauf ergänzen'}</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="small muted" style="margin-top:0">${esc(s.title)} · ${dLong(s.date)} · ${fmtDur(s.durationSec)}. Alles ist freiwillig.</p>
    <label class="field"><span>Distanz in km${fileDist != null ? ` (laut Datei ${km(fileDist)})` : ''}</span><input type="number" inputmode="decimal" step="0.01" min="0" max="60" id="r-d" value="${r.distanceM != null ? r.distanceM / 1000 : ''}" placeholder="${fileDist != null ? 'aus der Datei' : 'z. B. 2,4'}"></label>
    <div class="e-timer"><label class="field"><span>Untergrund</span>${sel('r-s', E.SURFACES, r.surface)}</label>
      <label class="field"><span>Schuh</span><select id="r-sh"><option value="">–</option>${shoes.map((x) => `<option value="${x.id}" ${r.shoeId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Wetter</span>${sel('r-w', E.WEATHER, r.weather)}</label></div>
    <fieldset class="field"><legend>Anstrengung (RPE 1–10)</legend><div class="chips-select" role="radiogroup">${Array.from({ length: 10 }, (_, i) => i + 1).map((n) => `<button type="button" role="radio" aria-checked="${s.rpe === n}" class="${s.rpe === n ? 'selected' : ''}" data-rpe="${n}" title="${RPE_LABEL[n]}">${n}</button>`).join('')}</div>
      <span class="small muted" id="r-rl">${s.rpe ? RPE_LABEL[s.rpe] : '1 = sehr leicht · 10 = maximal'}</span></fieldset>
    <label class="field"><span>Beschwerden</span>${sel('r-p', PAIN, s.pain?.region, 'Keine')}</label>
    <label class="field"><span>Notiz zu den Beschwerden</span><input id="r-pn" maxlength="140" value="${esc(s.pain?.note || '')}" placeholder="z. B. Ziehen in der linken Wade ab Minute 10"></label>
    <button class="btn" id="r-save">Speichern</button>`);
  let rpe = s.rpe ?? null;
  $$('[data-rpe]', sheet).forEach((b) => b.addEventListener('click', () => {
    rpe = rpe === Number(b.dataset.rpe) ? null : Number(b.dataset.rpe);
    $$('[data-rpe]', sheet).forEach((x) => { const on = Number(x.dataset.rpe) === rpe; x.classList.toggle('selected', on); x.setAttribute('aria-checked', String(on)); });
    $('#r-rl', sheet).textContent = rpe ? RPE_LABEL[rpe] : '1 = sehr leicht · 10 = maximal';
  }));
  $('#r-save', sheet).addEventListener('click', () => {
    const d = Number(String($('#r-d', sheet).value).replace(',', '.'));
    const run = { ...(d > 0 ? { distanceM: Math.round(d * 1000) } : {}), ...['surface:r-s', 'shoeId:r-sh', 'weather:r-w'].reduce((o, kv) => { const [k, idn] = kv.split(':'); const v = $(`#${idn}`, sheet).value; return v ? { ...o, [k]: v } : o; }, {}) };
    const region = $('#r-p', sheet).value;
    const patch = { run: Object.keys(run).length ? run : undefined, rpe: rpe ?? undefined, pain: region ? { region, note: $('#r-pn', sheet).value.trim() } : undefined };
    if (region) patch.issue = true; else if (s.pain && s.rated !== 'beschwerden') patch.issue = undefined;
    updateSession(p, id, patch);
    for (const k of Object.keys(patch)) if (patch[k] === undefined) delete s[k];
    closeSheet(); ctx.finishUpdate(p); ctx.rerender();
    if (region) toast('Notiert. Die nächsten Einheiten werden vorsichtiger. Wenn es nicht abklingt oder stärker wird, lass es ärztlich oder physiotherapeutisch abklären.', 6000);
  });
}

// ---------- Einzelne Einheit ----------
export async function renderEinheit(view, p, ctx, id) {
  const s = p.sessions.find((x) => x.id === id);
  if (!s) { view.innerHTML = `<header class="page-head"><h1>Einheit nicht gefunden</h1></header><p><a href="#/rolle">Zur Rolle</a> · <a href="#/lauf">Zum Laufen</a></p>`; return; }
  const ride = E.isRide(s), runS = E.isRun(s);
  const back = ride ? 'rolle' : runS ? 'lauf' : 'kalender';
  const ftp = ftpOf(p);
  const m = s.metrics || {};
  const r = ride ? E.rideInfo(s) : runS ? E.runInfo(s) : null;
  const vals = ride ? [
    ['Dauer', fmtDur(s.durationSec)], m.elapsedSec && Math.abs(m.elapsedSec - s.durationSec) > 60 ? ['Gesamtzeit', fmtDur(m.elapsedSec)] : null,
    r.avgPower != null ? ['Ø Leistung', `${r.avgPower} W`] : null, r.np ? ['Normalized Power', `${r.np} W`] : null, m.maxPower != null ? ['Max. Leistung', `${m.maxPower} W`] : null,
    r.avgHr != null ? ['Ø Puls', `${r.avgHr} bpm`] : null, r.maxHr != null ? ['Max. Puls', `${r.maxHr} bpm`] : null, r.avgCad != null ? ['Ø Trittfrequenz', `${r.avgCad} U/min`] : null,
    r.distanceM != null ? ['Distanz', km(r.distanceM)] : null, r.ef ? ['Watt je Herzschlag', de(r.ef, 2)] : null,
    r.decoupling != null ? ['Entkopplung Leistung/Puls', `${de(r.decoupling, 1)} %`] : null, m.kcal != null ? ['Energie', `${m.kcal} kcal (laut Datei)`] : null,
    ftp && r.np ? ['Intensität (NP/FTP)', de(r.np / ftp, 2)] : null,
  ] : runS ? [
    ['Dauer', fmtDur(s.durationSec)], r.distanceM != null ? ['Distanz', `${km(r.distanceM)} (${r.distSrc})`] : null, r.paceSec ? ['Ø Pace', E.fmtPace(r.paceSec)] : null,
    r.avgHr != null ? ['Ø Puls', `${r.avgHr} bpm`] : null, r.walkRun ? ['Laufen / Gehen', `${fmtDur(r.walkRun.runSec)} / ${fmtDur(r.walkRun.walkSec)}${r.walkRun.src === 'geschaetzt' ? ' (geschätzt aus ' + (r.walkRun.by === 'cad' ? 'Schrittfrequenz' : 'Tempo') + ')' : ' (laut Plan)'}`] : null,
    r.walkRun?.longestRunSec ? ['Längster Laufabschnitt', fmtDur(r.walkRun.longestRunSec)] : null, r.surface ? ['Untergrund', E.SURFACES[r.surface]] : null,
    r.weather ? ['Wetter', E.WEATHER[r.weather]] : null, r.shoeId ? ['Schuh', (p.shoes || []).find((x) => x.id === r.shoeId)?.name || '–'] : null, m.kcal != null ? ['Energie', `${m.kcal} kcal (laut Datei)`] : null,
  ] : [['Dauer', fmtDur(s.durationSec)]];
  view.innerHTML = `<header class="page-head"><div class="eyebrow"><a href="#/${back}">${ride ? 'Rolle' : runS ? 'Laufen' : 'Kalender'}</a></div><h1>${esc(s.title)}</h1></header>
    <p class="muted" style="margin-top:0">${dLong(s.date)}${s.startAt ? `, ${new Date(s.startAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''} · ${srcChip(s)}${s.feedback || s.rated ? ` · ${esc(FB[s.rated || s.feedback] || '')}` : ''}${s.rpe ? ` · RPE ${s.rpe} (${RPE_LABEL[s.rpe]})` : ''}</p>
    ${s.pain ? `<div class="trend-note warn"><b>Beschwerden: ${esc(PAIN[s.pain.region] || '')}</b>${s.pain.note ? ` – ${esc(s.pain.note)}` : ''}</div>` : ''}
    <section class="panel"><dl class="e-vals">${vals.filter(Boolean).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${ride && r.decoupling != null ? `<p class="small muted">Entkopplung: wie stark der Puls in der zweiten Hälfte bei gleicher Leistung steigt. Unter 5 % gilt als gute Grundlage – aber nur bei gleichmäßigen Fahrten aussagekräftig${r.vi > 1.1 ? '; diese Fahrt war ungleichmäßig (Intervalle)' : ''}.</p>` : ''}
      <div class="row" style="gap:8px;flex-wrap:wrap">${runS ? '<button type="button" class="btn soft" id="u-run">Lauf ergänzen</button>' : `<button type="button" class="btn soft" id="u-rpe">${s.rpe ? 'Anstrengung ändern' : 'Anstrengung bewerten'}</button>`}
        ${ride && s.plan?.some((x) => x[1] != null) ? `<button type="button" class="btn ghost" id="u-zwo">${ICON.download}Als Zwift-Workout</button>` : ''}</div></section>
    <section class="panel viz" id="u-charts"><p class="small muted" style="margin:0">${s.hasStream ? 'Verlauf wird geladen …' : s.plan ? '' : 'Für diese Einheit gibt es keinen aufgezeichneten Verlauf. Puls, Leistung und Trittfrequenz kommen über den Import einer FIT/TCX/GPX-Datei.'}</p></section>`;
  $('#u-run', view)?.addEventListener('click', () => runSheet(p, ctx, s.id));
  $('#u-rpe', view)?.addEventListener('click', () => rpeSheet(p, ctx, s.id));
  $('#u-zwo', view)?.addEventListener('click', () => download(E.zwoName(s.title), E.toZwo({ name: s.title, description: `Aufwind-Einheit vom ${formatDate(s.date)}`, parts: s.plan }), 'application/xml'));
  const box = $('#u-charts', view);
  let st = null;
  if (s.hasStream) st = await getStream(s.id).catch(() => null);
  if (!box.isConnected) return;
  const charts = [];
  const plan = ride && s.plan ? s.plan : null;
  if (st?.pw) charts.push(streamChart(st.pw, { step: st.step, cls: 'pw', label: 'Leistung (Watt)', plan: plan && ftp ? plan.map(([sec, lo, hi]) => [sec, lo != null ? (lo * ftp) / 100 : null, hi != null ? (hi * ftp) / 100 : null]) : null }));
  else if (plan) charts.push(planChart(plan, ftp));
  if (st?.hr) charts.push(streamChart(st.hr, { step: st.step, cls: 'hr', label: 'Puls (bpm)' }));
  if (st?.cad) charts.push(streamChart(st.cad, { step: st.step, cls: 'cad', label: ride ? 'Trittfrequenz (U/min)' : 'Schrittfrequenz (je Bein/min)' }));
  if (st?.spd) charts.push(streamChart(st.spd.map((v) => (v == null ? null : v * 3.6)), { step: st.step, cls: 'spd', label: 'Geschwindigkeit (km/h)', fmt: (v) => de(v, 1) }));
  const tz = ride && st ? E.timeInZones(st, ftp) : null;
  box.innerHTML = charts.length || tz ? `${charts.join('')}
    ${tz ? `<h3>Zeit in den Zonen</h3><ul class="e-zonebars">${E.ZONES.map((z, i) => { const tot = tz.reduce((a, b) => a + b, 0) || 1; return `<li><span>${z.n} ${esc(z.name)}</span><span class="e-zb"><i style="width:${(tz[i] / tot) * 100}%"></i></span><span>${fmtDur(tz[i])}</span></li>`; }).join('')}</ul>` : ''}
    ${ride && st?.pw && !ftp ? '<p class="small muted">Mit einer eingetragenen FTP siehst du hier die Zeit in den Leistungszonen.</p>' : ''}
    ${plan && !st ? '<p class="small muted">Gezeigt wird der Plan. Wenn du die Fahrt in Zwift aufzeichnest und importierst, legt Aufwind den echten Verlauf daneben.</p>' : ''}`
    : `<p class="small muted" style="margin:0">${s.hasStream ? 'Der Verlauf ist auf diesem Gerät nicht vorhanden (Verläufe werden nicht zwischen Geräten abgeglichen).' : 'Für diese Einheit gibt es keinen aufgezeichneten Verlauf.'}</p>`;
}

function rpeSheet(p, ctx, id) {
  const s = p.sessions.find((x) => x.id === id);
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Wie anstrengend war es?</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="small muted">RPE 1–10: 1 = sehr leicht, 5 = mittel (Sprechen geht noch in Sätzen), 8 = schwer, 10 = maximal.</p>
    <div class="chips-select" role="radiogroup" aria-label="RPE">${Array.from({ length: 10 }, (_, i) => i + 1).map((n) => `<button type="button" role="radio" aria-checked="${s.rpe === n}" class="${s.rpe === n ? 'selected' : ''}" data-rpe="${n}">${n}</button>`).join('')}</div>
    ${s.rpe ? '<button class="btn ghost" id="rp-del" style="margin-top:12px">Bewertung entfernen</button>' : ''}`);
  $$('[data-rpe]', sheet).forEach((b) => b.addEventListener('click', () => { updateSession(p, id, { rpe: Number(b.dataset.rpe) }); closeSheet(); ctx.finishUpdate(p); ctx.rerender(); }));
  $('#rp-del', sheet)?.addEventListener('click', () => { updateSession(p, id, {}); delete s.rpe; closeSheet(); ctx.finishUpdate(p); ctx.rerender(); });
}
