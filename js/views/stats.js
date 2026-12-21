// Bereich „Statistik“ (ab v0.23.0): Auswertung mit Zeiträumen und Vergleich, Berichte (Woche/Monat/Jahr, druckbar als PDF), Meilensteine und Chronik.
import { $, $$, esc } from '../ui.js';
import { toKey, addDays, formatDate, fromKey } from '../core/dates.js';
import * as S from '../core/stats.js';
import * as E from '../core/endurance.js';
import { byId } from '../data/exercises.js';
import { weekBars, seriesChart } from './endurance.js';
import { bindTips } from '../dashboard.js';
import { ICON } from '../icons.js';

const de = (n, d = 0) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const dS = (k) => formatDate(k, { day: '2-digit', month: '2-digit', year: 'numeric' });
const dM = (k) => fromKey(k).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`);
const short = (min) => (min >= 60 ? `${de(min / 60, 1)} h` : `${min} min`); // kompakt für die Ringmitte
const sign = (v, unit = '', d = 0) => (v == null ? '' : `${v > 0 ? '+' : v < 0 ? '−' : '±'}${de(Math.abs(v), d)}${unit}`);
const KIND_CLS = { rad: 'sk1', lauf: 'sk2', gehen: 'sk3', kraft: 'sk4', regen: 'sk5', alltag: 'sk6', workout: 'sk7', sonst: 'sk8' };

export const statsTabs = (active) => `<nav class="seg-ctl" aria-label="Statistik">${[['statistik', 'Auswertung'], ['statistik/berichte', 'Berichte'], ['statistik/meilensteine', 'Meilensteine']]
  .map(([h, l]) => `<a href="#/${h}" class="${h === active ? 'on' : ''}" ${h === active ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;

export function renderStats(view, p, ctx, arg) {
  if (arg === 'berichte') return renderReports(view, p, ctx);
  if (arg === 'meilensteine') return renderMilestones(view, p, ctx);
  return renderAnalysis(view, p, ctx);
}

// ---------- Diagramme ----------
/** Ringdiagramm. parts: [{ label, value, cls }]. */
function ring(parts, { center = '', sub = '' } = {}) {
  const total = parts.reduce((t, x) => t + x.value, 0);
  const R = 42, C = 2 * Math.PI * R;
  let off = 0;
  const segs = total ? parts.filter((x) => x.value > 0).map((x) => {
    const len = (x.value / total) * C;
    const s = `<circle class="st-ring-seg ${x.cls}" r="${R}" cx="60" cy="60" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"><title>${esc(x.label)}: ${esc(x.tip || String(x.value))}</title></circle>`;
    off += len;
    return s;
  }).join('') : '';
  return `<svg class="st-ring" viewBox="0 0 120 120" role="img" aria-label="${esc(parts.map((x) => `${x.label} ${x.tip || x.value}`).join(', '))}">
    <circle class="st-ring-bg" r="${R}" cx="60" cy="60"/><g transform="rotate(-90 60 60)">${segs}</g>
    <text x="60" y="${sub ? 58 : 65}" text-anchor="middle" class="st-ring-c">${esc(center)}</text>${sub ? `<text x="60" y="76" text-anchor="middle" class="st-ring-s">${esc(sub)}</text>` : ''}</svg>`;
}

/** Kalender-Heatmap: Spalten = Wochen (Mo oben), Farbe nach Minuten. */
function heatmapSVG(p, from, to) {
  const m = S.heatmap(p, from, to);
  const start = addDays(from, -((fromKey(from).getDay() + 6) % 7));
  const cols = Math.ceil((Math.round((fromKey(to) - fromKey(start)) / 864e5) + 1) / 7);
  const c = 11, g = 2, top = 14, left = 16;
  const lvl = (v) => (!v ? 0 : v < 15 ? 1 : v < 30 ? 2 : v < 45 ? 3 : 4);
  let cells = '', months = '';
  let lastM = -1;
  for (let i = 0; i < cols; i++) {
    const wk = addDays(start, i * 7);
    const ref = wk < from ? from : wk; // erste Spalte: Monat des Zeitraumbeginns
    const mo = fromKey(ref).getMonth();
    if (mo !== lastM && cols > 6 && (i === 0 || fromKey(wk).getDate() <= 7 || lastM === -1)) { months += `<text class="lbl" x="${left + i * (c + g)}" y="9">${fromKey(ref).toLocaleDateString('de-DE', { month: 'short' }).replace('.', '')}</text>`; lastM = mo; }
    for (let d = 0; d < 7; d++) {
      const k = addDays(wk, d);
      if (k < from || k > to) continue;
      const v = m[k] || 0;
      cells += `<rect class="hm l${lvl(v)}" x="${left + i * (c + g)}" y="${top + d * (c + g)}" width="${c}" height="${c}" rx="2" data-tip="${esc(`${formatDate(k, { weekday: 'short', day: '2-digit', month: '2-digit' })}: ${v ? `${v} Min` : 'kein Training'}`)}"/>`;
    }
  }
  const W = left + cols * (c + g), H = top + 7 * (c + g);
  return `<div class="hm-wrap"><svg class="chart hm-chart" viewBox="0 0 ${W} ${H}" style="max-width:${Math.max(W * 1.6, 200)}px" role="img" aria-label="Trainingsminuten je Tag">
    ${months}${['M', '', 'M', '', 'F', '', 'S'].map((t, d) => (t ? `<text class="lbl" x="0" y="${top + d * (c + g) + 9}">${t}</text>` : '')).join('')}${cells}</svg></div>
    <div class="bm-legend small"><span><i class="hmk l0"></i>0</span><span><i class="hmk l1"></i>&lt; 15</span><span><i class="hmk l2"></i>15–29</span><span><i class="hmk l3"></i>30–44</span><span><i class="hmk l4"></i>45+ Min</span></div>`;
}

const kindParts = (byKind) => Object.entries(byKind).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: S.KINDS[k], value: v, cls: KIND_CLS[k], tip: hm(v) }));
const legend = (parts) => `<ul class="st-legend">${parts.map((x) => `<li><i class="${x.cls}"></i><span>${esc(x.label)}</span><b>${esc(x.tip)}</b></li>`).join('')}</ul>`;

function planBlock(s) {
  const pl = s.plan;
  if (!pl.planned && !pl.rest) return '';
  const parts = [{ label: 'Absolviert', value: pl.done, cls: 'ps-ok' }, { label: 'Angepasst', value: pl.adapted, cls: 'ps-mid' }, { label: 'Ausgelassen', value: pl.missed, cls: 'ps-miss' }];
  const pct = pl.planned ? Math.round(((pl.done + pl.adapted) / pl.planned) * 100) : null;
  return `<div class="st-ringrow">${ring(parts, { center: pct != null ? `${pct} %` : '–', sub: 'umgesetzt' })}
    <ul class="st-legend">${parts.map((x) => `<li><i class="${x.cls}"></i><span>${x.label}</span><b>${x.value}</b></li>`).join('')}
      <li><i class="ps-rest"></i><span>Ruhetage eingehalten</span><b>${pl.restKept} von ${pl.rest}</b></li>${pl.sick ? `<li><i class="ps-sick"></i><span>Krank (Pause)</span><b>${pl.sick}</b></li>` : ''}</ul></div>
    <p class="small muted">Grundlage: ${pl.planned} geplante Trainingstage aus „Road to 5K“. „Angepasst“ heißt: an dem Tag trainiert, aber anders als geplant – das zählt als umgesetzt. Ruhetage und Krankheitstage zählen nicht als verpasst.</p>`;
}

// ---------- Auswertung ----------
function renderAnalysis(view, p, ctx) {
  const today = toKey();
  const st = ctx.state;
  st.n ??= 30;
  const r = S.rangeOf(st.n, today, st.n === 'eigen' ? st.custom : null);
  const s = S.summary(p, r, today);
  const prev = st.cmp ? S.summary(p, S.previousRange(r), today) : null;
  const dl = prev ? S.delta(s, prev) : null;
  const kp = kindParts(s.byKind);
  const recs = s.records.filter((x) => byId[x.id]); // nur Übungen, die es in der Bibliothek gibt
  const kpi = (val, label, d, unit = '', dec = 0) => `<div><b>${val}</b><span>${label}${dl && d != null ? ` <em class="dl ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${sign(d, unit, dec)}</em>` : ''}</span></div>`;
  const weights = (p.logs?.weight || []).filter((e) => e.date >= r.from && e.date <= r.to).map((e) => ({ date: e.date, value: e.value }));
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Auswertung</div><h1>Statistik</h1></header>
    ${statsTabs('statistik')}
    <div class="seg-ctl mini e-cmp" role="radiogroup" aria-label="Zeitraum">${[...Object.entries(S.PERIODS), ['eigen', 'Eigener']].map(([k, l]) => `<button type="button" role="radio" aria-checked="${String(st.n) === String(k)}" class="${String(st.n) === String(k) ? 'on' : ''}" data-n="${k}">${l}</button>`).join('')}</div>
    ${st.n === 'eigen' ? `<div class="e-timer st-custom"><label class="field"><span>Von</span><input type="date" id="st-from" value="${r.from}" max="${today}"></label><label class="field"><span>Bis</span><input type="date" id="st-to" value="${r.to}" max="${today}"></label></div>` : ''}
    <label class="check"><input type="checkbox" id="st-cmp" ${st.cmp ? 'checked' : ''}> Mit dem gleich langen Zeitraum davor vergleichen</label>
    <p class="small muted">${dS(r.from)} – ${dS(s.range.to)}${prev ? ` · verglichen mit ${dS(prev.range.from)} – ${dS(prev.range.to)}` : ''}</p>
    <div class="kpi-strip">${kpi(s.sessions, 'Einheiten', dl?.sessions)}${kpi(hm(s.minutes), 'Trainingszeit', dl?.minutes, ' min')}${kpi(`${s.activeDays}<small>/${s.spanDays}</small>`, 'Trainingstage', dl?.activeDays)}
      ${kpi(s.consistency != null ? `${s.consistency} %` : '–', s.consistency != null ? 'Konstanz' : 'Konstanz (zu kurz)', dl?.consistency, ' %')}</div>

    ${s.plan.planned || s.plan.rest ? `<section class="panel"><div class="panel-head"><h2>Plan und Umsetzung</h2></div>${planBlock(s)}</section>` : ''}

    <section class="panel"><div class="panel-head"><h2>Sportarten</h2><span class="small muted">nach Minuten</span></div>
      ${kp.length ? `<div class="st-ringrow">${ring(kp, { center: short(s.minutes), sub: `${s.sessions} Einheiten` })}${legend(kp)}</div>` : '<p class="small muted" style="margin:0">Kein Training im Zeitraum.</p>'}</section>

    <section class="panel viz"><div class="panel-head"><h2>Trainingsminuten je Woche</h2></div>
      ${s.minutes ? weekBars(S.weeklyMinutes(p, r.from, s.range.to), 'min') : '<p class="small muted" style="margin:0">Keine Daten.</p>'}</section>

    ${s.spanDays <= 400 ? `<section class="panel viz"><div class="panel-head"><h2>Kalender</h2><span class="small muted">Minuten je Tag</span></div>${heatmapSVG(p, r.from, s.range.to)}</section>` : ''}

    <section class="panel"><div class="panel-head"><h2>Erholung und Belastung</h2></div>
      <dl class="e-vals">
        <div><dt>Schlaf (Check-in)</dt><dd>${s.sleep ? `${de(s.sleep.avg, 1)} h · ${s.sleep.n} Tage` : 'keine Daten'}${dl?.sleep != null ? ` <em class="dl">${sign(dl.sleep, ' h', 1)}</em>` : ''}</dd></div>
        <div><dt>Bereitschaft</dt><dd>${s.readiness ? `${s.readiness.avg}/100 · ${s.readiness.n} Tage` : 'keine Daten'}${dl?.readiness != null ? ` <em class="dl">${sign(dl.readiness)}</em>` : ''}</dd></div>
        <div><dt>Anstrengung (RPE)</dt><dd>${s.rpe ? `${de(s.rpe.avg, 1)} · ${s.rpe.n} bewertet` : 'keine Bewertungen'}</dd></div>
        <div><dt>Bewertung nach Einheiten</dt><dd>${Object.keys(s.feedback).length ? Object.entries(s.feedback).map(([k, v]) => `${v}× ${{ leicht: 'zu leicht', passt: 'angemessen', schwer: 'zu anstrengend', beschwerden: 'Beschwerden', unvollstaendig: 'nicht ganz' }[k] || k}`).join(', ') : 'keine'}</dd></div>
        <div><dt>Beschwerden (Karte)</dt><dd>${s.pains ? `${s.pains} Einträge · <a href="#/tagebuch/beschwerden">ansehen</a>` : 'keine'}</dd></div>
      </dl></section>

    <section class="panel viz"><div class="panel-head"><h2>Körpergewicht</h2></div>
      ${s.weight ? `<p class="small" style="margin-top:0">7-Tage-Schnitt: ${de(s.weight.start, 1)} → <b>${de(s.weight.end, 1)} kg</b> (${sign(s.weight.change, ' kg', 1)})${dl?.weight != null ? ` · Ende gegenüber Zeitraum davor ${sign(dl.weight, ' kg', 1)}` : ''}</p>${weights.length >= 2 ? seriesChart(weights, { fmt: (v) => de(v, 1), unit: 'kg' }) : ''}`
      : '<p class="small muted" style="margin:0">Keine Gewichtswerte im Zeitraum.</p>'}</section>

    <section class="panel"><div class="panel-head"><h2>Ausdauer</h2></div>
      <dl class="e-vals">
        <div><dt>Rolle / Rad</dt><dd>${s.ride.n ? `${s.ride.n} Fahrten · ${hm(s.ride.minutes)}${s.ride.avgPower ? ` · Ø ${s.ride.avgPower} W (${s.ride.withPower} gemessen)` : ''}` : 'keine'}</dd></div>
        <div><dt>Laufen</dt><dd>${s.run.n ? `${s.run.n} Läufe${s.run.withDist ? ` · ${de(s.run.km, 1)} km` : ''}${s.run.longestRunSec ? ` · längster Abschnitt ${hm(Math.round(s.run.longestRunSec / 60))}` : ''}` : 'keine'}</dd></div>
      </dl><p class="small"><a href="#/rolle">Rolle im Detail</a> · <a href="#/lauf">Laufen im Detail</a></p></section>

    <section class="panel"><div class="panel-head"><h2>Neue Bestleistungen</h2><span class="small muted">${recs.length}</span></div>
      ${recs.length ? `<ul class="trend-lines">${recs.slice(-12).reverse().map((x) => `<li><b>${esc(byId[x.id].name)}:</b> ${x.value}${byId[x.id].unit === 'wdh' ? '×' : ' s'} (vorher ${x.prev}) · ${formatDate(x.date)}</li>`).join('')}</ul>` : '<p class="small muted" style="margin:0">Keine neuen Bestleistungen im Zeitraum.</p>'}</section>

    ${p.road?.phaseHistory?.length ? `<section class="panel"><div class="panel-head"><h2>Trainingsphasen</h2></div><ol class="st-timeline">${p.road.phaseHistory.slice().sort((a, b) => a.date.localeCompare(b.date)).map((h) => `<li><b>${dS(h.date)}</b> Phase ${h.phase}<span class="small muted"> · ${esc(h.reason || '')}</span></li>`).join('')}</ol></section>` : ''}

    <details class="panel"><summary><b>So wird gerechnet</b></summary><ul class="trend-lines small">
      <li><b>Trainingszeit:</b> Summe der gespeicherten Dauer aller Einheiten (auch Teil-Einheiten).</li>
      <li><b>Trainingstage:</b> Tage mit mindestens einer Einheit.</li>
      <li><b>Konstanz:</b> Anteil der vollen Wochen (Mo–So) im Zeitraum mit mindestens 2 Trainingstagen.</li>
      <li><b>Plan:</b> Tagesstatus aus dem Kalender – absolviert, angepasst, ausgelassen; Ruhe-, Urlaubs- und Krankheitstage zählen nicht als geplant.</li>
      <li><b>Gewicht:</b> 7-Tage-Schnitt am ersten und letzten Messtag im Zeitraum.</li>
      <li><b>Schlaf, Bereitschaft, RPE:</b> Mittelwert der Tage, an denen du etwas eingetragen hast. Ohne Einträge: keine Angabe.</li>
      <li><b>Bestleistung:</b> eine Übung mit mehr Wiederholungen oder Sekunden als je zuvor.</li></ul></details>`;
  bindTips(view);
  $$('[data-n]', view).forEach((b) => b.addEventListener('click', () => { st.n = b.dataset.n === 'eigen' ? 'eigen' : Number(b.dataset.n); if (st.n === 'eigen') st.custom ||= { from: r.from, to: r.to }; ctx.rerender(); }));
  $('#st-cmp', view).addEventListener('change', (e) => { st.cmp = e.target.checked; ctx.rerender(); });
  ['#st-from', '#st-to'].forEach((id) => $(id, view)?.addEventListener('change', () => { st.custom = { from: $('#st-from', view).value, to: $('#st-to', view).value }; if (st.custom.from && st.custom.to) ctx.rerender(); }));
}

// ---------- Berichte ----------
function renderReports(view, p, ctx) {
  const today = toKey();
  const st = ctx.state;
  st.rk ||= 'woche';
  st.anchor ||= st.rk === 'woche' ? addDays(today, -7) : today;
  const rep = S.report(p, st.rk, st.anchor, today);
  const future = rep.range.from > today;
  const label = st.rk === 'woche' ? `${dS(rep.range.from)} – ${dS(rep.range.to)}` : st.rk === 'monat' ? dM(rep.range.from) : rep.range.from.slice(0, 4);
  view.innerHTML = `<header class="page-head no-print"><div class="eyebrow">Auswertung</div><h1>Berichte</h1></header>
    <div class="no-print">${statsTabs('statistik/berichte')}
    <div class="seg-ctl mini" role="radiogroup" aria-label="Bericht">${Object.entries(S.REPORT_KIND).map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === st.rk}" class="${k === st.rk ? 'on' : ''}" data-rk="${k}">${{ woche: 'Woche', monat: 'Monat', jahr: 'Jahr' }[k]}</button>`).join('')}</div>
    <div class="day-nav"><button type="button" class="icon-btn" id="r-prev" aria-label="Vorheriger Zeitraum">${ICON.chevron}</button><b>${esc(label)}</b>
      <button type="button" class="icon-btn" id="r-next" aria-label="Nächster Zeitraum" ${S.reportRange(st.rk, S.shiftAnchor(st.rk, st.anchor, 1)).from > today ? 'disabled' : ''}>${ICON.chevron}</button></div>
    <div class="row" style="gap:8px;margin-bottom:var(--s4)"><button type="button" class="btn" id="r-print">${ICON.download}Drucken oder als PDF speichern</button></div>
    <p class="small muted">Im Druckfenster „Als PDF speichern“ wählen. Der Bericht wird nur auf deinem Gerät erzeugt.</p></div>
    ${future ? '<p class="muted">Dieser Zeitraum liegt in der Zukunft.</p>' : reportHTML(p, rep, label)}`;
  bindTips(view);
  $$('[data-rk]', view).forEach((b) => b.addEventListener('click', () => { st.rk = b.dataset.rk; st.anchor = st.rk === 'woche' ? addDays(today, -7) : today; ctx.rerender(); }));
  $('#r-prev', view).addEventListener('click', () => { st.anchor = S.shiftAnchor(st.rk, st.anchor, -1); ctx.rerender(); });
  $('#r-next', view).addEventListener('click', () => { st.anchor = S.shiftAnchor(st.rk, st.anchor, 1); ctx.rerender(); });
  $('#r-print', view).addEventListener('click', () => {
    const t = document.title;
    document.title = `Aufwind ${rep.title} ${label}`.replace(/[^\wäöüÄÖÜß .–-]/g, '');
    document.body.classList.add('printing');
    const done = () => { document.title = t; document.body.classList.remove('printing'); removeEventListener('afterprint', done); };
    addEventListener('afterprint', done);
    print();
  });
}

function reportHTML(p, rep, label) {
  const c = rep.cur, pv = rep.prev, d = rep.delta;
  const kp = kindParts(c.byKind);
  const cmpLine = (v, unit = '', dec = 0) => (v == null ? '' : ` <em class="dl ${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${sign(v, unit, dec)} zum ${rep.kind === 'woche' ? 'Vorwochen' : rep.kind === 'monat' ? 'Vormonat' : 'Vorjahr'}</em>`);
  const weights = (p.logs?.weight || []).filter((e) => e.date >= rep.range.from && e.date <= rep.range.to).map((e) => ({ date: e.date, value: e.value }));
  const bests = rep.bests ? [
    rep.bests.longestRun && `Längster Laufabschnitt: ${hm(Math.round(rep.bests.longestRun.walkRun.longestRunSec / 60))}`,
    rep.bests.longestDist && `Weiteste Strecke: ${de(rep.bests.longestDist.distanceM / 1000, 2)} km`,
    rep.bests.fastestKm && `Schnellste Pace: ${E.fmtPace(rep.bests.fastestKm.paceSec)}`,
  ].filter(Boolean) : [];
  const topGain = rep.kind === 'jahr' ? biggestGain(p, rep.range) : null;
  return `<article class="report" aria-label="${esc(rep.title)}">
    <header class="rp-head"><div><div class="rp-brand">Aufwind · ${esc(rep.title)}</div><h2>${esc(label)}</h2><p class="small muted">${esc(p.name || '')} · erstellt am ${dS(toKey())}</p></div></header>
    <div class="kpi-strip"><div><b>${c.sessions}</b><span>Einheiten${cmpLine(d.sessions)}</span></div><div><b>${hm(c.minutes)}</b><span>Trainingszeit${cmpLine(d.minutes, ' min')}</span></div>
      <div><b>${c.activeDays}</b><span>Trainingstage${cmpLine(d.activeDays)}</span></div>
      ${rep.kind !== 'woche' ? `<div><b>${c.consistency != null ? `${c.consistency} %` : '–'}</b><span>Konstanz${cmpLine(d.consistency, ' %')}</span></div>` : `<div><b>${c.weight ? sign(c.weight.change, ' kg', 1) : '–'}</b><span>Gewicht (7-Tage-Schnitt)</span></div>`}</div>
    ${c.plan.planned || c.plan.rest ? `<section class="rp-sec"><h3>Geplant und tatsächlich</h3>${planBlock(c)}</section>` : ''}
    ${kp.length ? `<section class="rp-sec"><h3>${rep.kind === 'jahr' ? 'Trainingszeit je Sportart' : 'Sportarten'}</h3><div class="st-ringrow">${ring(kp, { center: short(c.minutes) })}${legend(kp)}</div></section>` : ''}
    ${rep.kind === 'jahr' ? `<section class="rp-sec"><h3>Kalender</h3>${heatmapSVG(p, rep.range.from, rep.range.to > toKey() ? toKey() : rep.range.to)}</section>` : rep.kind === 'monat' ? `<section class="rp-sec viz"><h3>Wochen</h3>${weekBars(S.weeklyMinutes(p, rep.range.from, rep.range.to), 'min')}</section>` : ''}
    <section class="rp-sec"><h3>${rep.kind === 'woche' ? 'Regeneration und Gewicht' : 'Erholung, Ausdauer und Gewicht'}</h3><dl class="e-vals">
      <div><dt>Schlaf</dt><dd>${c.sleep ? `${de(c.sleep.avg, 1)} h${cmpLine(d.sleep, ' h', 1)}` : 'keine Daten'}</dd></div>
      <div><dt>Bereitschaft</dt><dd>${c.readiness ? `${c.readiness.avg}/100${cmpLine(d.readiness)}` : 'keine Daten'}</dd></div>
      <div><dt>Gewicht</dt><dd>${c.weight ? `${de(c.weight.start, 1)} → ${de(c.weight.end, 1)} kg (${sign(c.weight.change, ' kg', 1)})` : 'keine Daten'}</dd></div>
      <div><dt>Rolle / Rad</dt><dd>${c.ride.n ? `${c.ride.n}× · ${hm(c.ride.minutes)}${c.ride.avgPower ? ` · Ø ${c.ride.avgPower} W` : ''}${pv.ride.avgPower && c.ride.avgPower ? cmpLine(c.ride.avgPower - pv.ride.avgPower, ' W') : ''}` : 'keine'}</dd></div>
      <div><dt>Laufen</dt><dd>${c.run.n ? `${c.run.n}×${c.run.withDist ? ` · ${de(c.run.km, 1)} km` : ''}${c.run.longestRunSec ? ` · längster Abschnitt ${hm(Math.round(c.run.longestRunSec / 60))}` : ''}` : 'keine'}</dd></div>
    </dl>${rep.kind === 'jahr' && weights.length >= 2 ? `<div class="viz">${seriesChart(weights, { fmt: (v) => de(v, 1), unit: 'kg' })}</div>` : ''}</section>
    <section class="rp-sec"><h3>${rep.kind === 'jahr' ? 'Bestleistungen und größte Fortschritte' : 'Fortschritte'}</h3>
      ${c.records.some((x) => byId[x.id]) || bests.length || topGain ? `<ul class="trend-lines">${topGain ? `<li><b>Größter Fortschritt:</b> ${esc(byId[topGain.id]?.name || topGain.id)} von ${topGain.from} auf ${topGain.to}</li>` : ''}${bests.map((b) => `<li>${esc(b)}</li>`).join('')}
        ${c.records.filter((x) => byId[x.id]).slice(-8).reverse().map((x) => `<li>${esc(byId[x.id].name)}: ${x.value} (vorher ${x.prev})</li>`).join('')}</ul>` : '<p class="small muted">Keine neuen Bestleistungen.</p>'}
      ${rep.milestones.length ? `<p class="small"><b>Erreicht:</b> ${rep.milestones.map((m) => esc(m.label)).join(' · ')}</p>` : ''}
      ${rep.races.length ? `<p class="small"><b>Wettkämpfe:</b> ${rep.races.map((r) => `${esc(r.title)} (${dS(r.date)})`).join(' · ')}</p>` : rep.kind === 'jahr' ? '<p class="small muted">Keine Wettkämpfe in diesem Jahr.</p>' : ''}
      ${rep.diary.length ? `<p class="small"><b>${rep.kind === 'jahr' ? 'Persönliche Highlights' : 'Aus deinem Tagebuch'}:</b> ${rep.diary.slice(-5).map((x) => `„${esc(x.text.slice(0, 100))}“`).join(' · ')}</p>` : ''}</section>
    ${rep.notes.length ? `<section class="rp-sec"><h3>Auffälligkeiten</h3><ul class="trend-lines">${rep.notes.map((n) => `<li>${n.kind === 'warn' ? '<b>' : ''}${esc(n.text)}${n.kind === 'warn' ? '</b>' : ''}</li>`).join('')}</ul></section>` : ''}
    <section class="rp-sec"><h3>${rep.kind === 'woche' ? 'Für die kommende Woche' : rep.kind === 'monat' ? 'Empfohlene Anpassungen' : 'Für das kommende Jahr'}</h3><ul class="trend-lines">${rep.advice.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>
    <footer class="rp-foot small muted">Alle Werte stammen aus deinen Einträgen in Aufwind; fehlende Daten sind als solche gekennzeichnet. Keine medizinische Bewertung.</footer>
  </article>`;
}

/** Übung mit dem größten Zuwachs im Zeitraum (erster gegen besten Wert). */
function biggestGain(p, r) {
  let best = null;
  for (const [id, list] of Object.entries(p.exLog || {})) {
    if (!byId[id]) continue;
    const inR = list.filter((e) => e.date >= r.from && e.date <= r.to);
    if (inR.length < 2) continue;
    const from = inR[0].best, to = Math.max(...inR.map((e) => e.best));
    const gain = (to - from) / Math.max(1, from);
    if (to > from && (!best || gain > best.gain)) best = { id, from, to, gain };
  }
  return best;
}

// ---------- Meilensteine und Chronik ----------
function renderMilestones(view, p) {
  const today = toKey();
  const ms = S.milestones(p, today);
  const ch = S.chronicle(p, today).filter((x) => x.kind !== 'bestwert' || byId[x.id]);
  const byMonth = {};
  for (const x of ch) (byMonth[x.date.slice(0, 7)] ||= []).push(x);
  const KIND = { meilenstein: 'Meilenstein', bestwert: 'Bestleistung', tagebuch: 'Tagebuch', wettkampf: 'Wettkampf', start: 'Start' };
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Auswertung</div><h1>Meilensteine</h1></header>
    ${statsTabs('statistik/meilensteine')}
    <section class="panel"><div class="panel-head"><h2>Persönliche Meilensteine</h2><span class="small muted">${ms.filter((m) => m.date).length} erreicht</span></div>
      <ul class="ms-list">${ms.map((m) => `<li class="${m.date ? 'done' : ''}"><span class="ms-mark" aria-hidden="true">${m.date ? ICON.check : ''}</span>
        <span class="grow"><b>${esc(m.label)}</b><br><span class="small muted">${m.date ? `${dS(m.date)}${m.detail ? ` · ${esc(m.detail)}` : ''}` : esc(m.detail || 'noch offen')}</span></span></li>`).join('')}</ul>
      <p class="small muted">Meilensteine ergeben sich aus deinen Daten. Es gibt keine Punkte und keinen Druck – Ruhe- und Krankheitstage stehen keinem Meilenstein im Weg.</p></section>
    <section class="panel"><div class="panel-head"><h2>Deine Chronik</h2></div>
      ${ch.length ? Object.entries(byMonth).map(([m, list]) => `<h3 class="ch-month">${esc(dM(`${m}-01`))}</h3><ol class="st-timeline">${list.map((x) => `<li class="ch-${x.kind}"><b>${formatDate(x.date)}</b> <span class="chip est">${KIND[x.kind]}</span> ${x.kind === 'bestwert' ? `${esc(byId[x.id].name)}: ` : ''}${esc(x.text)}</li>`).join('')}</ol>`).join('')
      : '<p class="small muted" style="margin:0">Hier entsteht deine Entwicklung – mit der ersten Einheit geht es los.</p>'}</section>`;
}
