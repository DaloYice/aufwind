// Trainingskalender (ab v0.19.0): Tag, Woche, Monat, Jahr. Rechenlogik in js/core/calendar.js.
import * as store from '../store.js';
import { $, $$, esc, toast, undoToast, openSheet, closeSheet, download } from '../ui.js';
import { toKey, addDays, fromKey, formatDate } from '../core/dates.js';
import { now } from '../core/records.js';
import * as R from '../core/road.js';
import * as C from '../core/calendar.js';
import { ICON } from '../icons.js';
import { metricLine } from './import.js';

let mode = 'woche';
let focus = null; // angezeigter Tag (null = heute)
const MODES = [['tag', 'Tag'], ['woche', 'Woche'], ['monat', 'Monat'], ['jahr', 'Jahr']];
const MARK = { absolviert: '✓', angepasst: '≈', ausgelassen: '×', geplant: '•', regeneration: '○', ruhe: '–', krank: '+', urlaub: '☀', frei: '–', wettkampf: '★', offen: '' };
const longDay = (d) => fromKey(d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const monthName = (y, m) => new Date(y, m, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
const pill = (state) => (state ? `<span class="cal-pill st-${state}"><i aria-hidden="true">${MARK[state] || ''}</i>${C.STATE_LABEL[state]}</span>` : '');
const save = (p, ctx) => { ctx.finishUpdate(p); ctx.rerender(); };

export function renderCalendar(view, p, ctx, arg) {
  if (MODES.some(([k]) => k === arg)) mode = arg;
  const today = toKey();
  const f = focus || today;
  let body = '';
  let label = '';
  let step = 1;
  if (mode === 'tag') { label = f === today ? 'Heute' : longDay(f); body = dayHTML(p, f, today); step = 1; }
  else if (mode === 'woche') {
    const mon = addDays(f, -C.dow(f));
    label = `${formatDate(mon)} – ${formatDate(addDays(mon, 6), { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
    body = weekHTML(p, mon, today); step = 7;
  } else if (mode === 'monat') {
    const d = fromKey(f);
    label = monthName(d.getFullYear(), d.getMonth());
    body = monthHTML(p, d.getFullYear(), d.getMonth(), today);
  } else {
    const y = fromKey(f).getFullYear();
    label = String(y);
    body = yearHTML(p, y, today);
  }
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Training</div><h1>Kalender</h1></header>
    <nav class="seg-ctl" aria-label="Ansicht">${MODES.map(([k, l]) => `<a href="#/kalender/${k}" class="${k === mode ? 'on' : ''}" ${k === mode ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
    <div class="day-nav"><button type="button" class="icon-btn" id="c-prev" aria-label="Zurück">${ICON.chevron}</button>
      <b>${esc(label)}</b><span class="row" style="gap:6px">${f !== today ? '<button type="button" class="btn ghost sm" id="c-today">Heute</button>' : ''}<button type="button" class="icon-btn" id="c-next" aria-label="Weiter">${ICON.chevron}</button></span></div>
    ${body}
    <section class="panel"><div class="panel-head"><h2>Zeichen</h2></div><div class="cal-legend">${['geplant', 'absolviert', 'angepasst', 'ausgelassen', 'regeneration', 'ruhe', 'krank', 'urlaub', 'wettkampf'].map(pill).join('')}</div></section>
    <div class="row" style="flex-wrap:wrap;gap:8px"><button type="button" class="btn soft" id="c-add">${ICON.plus}Eigene Einheit oder Termin</button>
      <button type="button" class="btn ghost" id="c-range">Urlaub / krank eintragen</button>
      <button type="button" class="btn ghost" id="c-ics">Als Kalenderdatei (.ics)</button></div>
    <p class="small muted">Der Export entsteht nur auf deinem Gerät. Die Datei lässt sich in Google-, Outlook- oder Apple-Kalender importieren; spätere Änderungen in Aufwind musst du neu exportieren.</p>`;

  const go = (n) => {
    if (mode === 'monat') { const d = fromKey(f); focus = toKey(new Date(d.getFullYear(), d.getMonth() + n, 1)); }
    else if (mode === 'jahr') { const d = fromKey(f); focus = toKey(new Date(d.getFullYear() + n, 0, 1)); }
    else focus = addDays(f, n * step);
    if (focus === today) focus = null;
    ctx.rerender();
  };
  $('#c-prev', view).addEventListener('click', () => go(-1));
  $('#c-next', view).addEventListener('click', () => go(1));
  $('#c-today', view)?.addEventListener('click', () => { focus = null; ctx.rerender(); });
  $$('[data-day]', view).forEach((b) => b.addEventListener('click', () => { focus = b.dataset.day === today ? null : b.dataset.day; location.hash = '#/kalender/tag'; }));
  $$('[data-month]', view).forEach((b) => b.addEventListener('click', () => { focus = b.dataset.month; location.hash = '#/kalender/monat'; }));
  $('#c-add', view).addEventListener('click', () => eventSheet(p, ctx, mode === 'tag' ? f : today));
  $('#c-range', view).addEventListener('click', () => rangeSheet(p, ctx, f < today ? today : f));
  $('#c-ics', view).addEventListener('click', () => {
    const to = addDays(today, 7 * 12);
    download(`aufwind-training-${today}.ics`, C.toICS(p, today, to), 'text/calendar');
    toast('Kalenderdatei für die nächsten 12 Wochen erstellt');
  });
  if (mode === 'tag') bindDay(view, p, ctx, f, today);
}

// ---------- Tag ----------
function dayHTML(p, d, today) {
  const info = C.dayInfo(p, d, today);
  const roadOn = !!p.road?.active;
  const st = info.status;
  const s = roadOn && d >= today && info.type ? R.sessionFor(p, d) : null;
  const note = roadOn ? C.coachNote(p, d) : '';
  const ov = p.cal.plan[d];
  const fixed = roadOn && (R.daysToRace(p, d) === 0 || R.daysToRace(p, d) === 1);
  const tmin = p.cal.time[d]?.min ?? null;
  return `<section class="panel"><div class="panel-head"><h2>Tag</h2>${pill(info.state)}</div>
      <div class="seg-ctl" role="radiogroup" aria-label="Tag ist">${[['', 'Normal'], ['urlaub', 'Urlaub'], ['krank', 'Krank'], ['frei', 'Trainingsfrei']].map(([k, l]) => `<button type="button" role="radio" aria-checked="${(st || '') === k}" class="${(st || '') === k ? 'on' : ''}" data-status="${k}">${l}</button>`).join('')}</div>
      ${st === 'krank' ? '<p class="small muted" style="margin:0">Mit Fieber oder Infekt nicht trainieren. Am Tag danach startet der Plan behutsam.</p>' : ''}
    </section>
    ${roadOn ? `<section class="panel"><div class="panel-head"><h2>Training</h2>${info.changed ? '<span class="small muted">im Kalender geändert</span>' : ''}</div>
      <p style="margin:0 0 6px"><b>${esc(R.TYPES[info.type].title)}</b>${info.base !== info.type ? ` <span class="muted small">· laut Plan ${esc(R.TYPES[info.base].title)}</span>` : ''}</p>
      ${s && s.steps.length ? `<p class="small muted" style="margin:0 0 8px">${s.minutes} Min${s.wanted ? ` · Zeitwahl ${s.wanted} Min` : ''} · ${esc(s.title)}</p>` : ''}
      ${note ? `<p class="trend-note">${esc(note)}</p>` : ''}
      ${s?.reasons?.length && d === today ? `<ul class="trend-lines">${s.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
      ${d >= today && !fixed && st !== 'krank' && st !== 'frei' ? `<div class="meal-actions" style="margin-top:10px">
        <button type="button" class="btn soft sm" id="d-move">Verschieben</button>
        <button type="button" class="btn soft sm" id="d-alt">Andere Einheit</button>
        ${ov?.type ? '<button type="button" class="link-btn small" id="d-reset">Zurück zum Plan</button>' : ''}</div>
        ${info.type !== 'ruhe' ? `<div class="field" style="margin-top:12px"><span>Verfügbare Zeit</span><div class="seg-ctl mini time-pick" role="radiogroup" aria-label="Verfügbare Zeit">${[[null, 'Plan'], ...R.TIME_CHOICES.map((m) => [m, `${m}′`])].map(([m, l]) => `<button type="button" role="radio" aria-checked="${tmin === m}" class="${tmin === m ? 'on' : ''}" data-tmin="${m ?? ''}">${l}</button>`).join('')}</div></div>` : ''}` : ''}
      ${fixed ? '<p class="small muted" style="margin:6px 0 0">Wettkampftag und Vortag bleiben fest.</p>' : ''}
    </section>` : ''}
    <section class="panel"><div class="panel-head"><h2>Erledigt</h2><span class="small muted">${info.minutes ? `${info.minutes} Min` : ''}</span></div>
      ${info.sessions.length ? `<ul class="food-list">${info.sessions.map((x) => `<li><span class="grow"><b>${esc(x.title || 'Bewegung')}</b><br><span class="small muted">${Math.round((x.durationSec || 0) / 60)} Min${x.partial ? ' · Teil' : ''}${x.rated === 'beschwerden' || x.issue ? ' · Beschwerden gemeldet' : x.feedback ? ` · ${{ leicht: 'zu leicht', passt: 'angemessen', schwer: 'zu anstrengend' }[x.feedback] || ''}` : ''}${x.src?.startsWith('import') || x.importId ? ` · <span class="chip est">${x.slot === 'import' ? 'Import' : 'mit Importdaten'}</span>` : ''}${x.metrics ? `<br>${esc(metricLine(x.metrics))}` : ''}</span></span></li>`).join('')}</ul>`
        : `<p class="muted small" style="margin:0">${d > today ? 'Noch in der Zukunft.' : 'Nichts erfasst.'}</p>`}
    </section>
    <section class="panel"><div class="panel-head"><h2>Eigene Einheiten & Termine</h2></div>
      ${info.events.length ? `<ul class="food-list">${info.events.map((e) => `<li><span class="grow"><b>${e.time ? `${e.time} · ` : ''}${esc(e.title)}</b>${e.kind === 'termin' ? ' <span class="chip est">Termin</span>' : ''}<br>
        <span class="small muted">${[e.type ? R.TYPES[e.type].title : '', e.minutes ? `${e.minutes} Min` : '', e.repeat ? `jeden ${e.repeat.dows.map((i) => C.DOW[i]).join(', ')}${e.repeat.until ? ` bis ${formatDate(e.repeat.until)}` : ''}` : '', e.note].filter(Boolean).map(esc).join(' · ')}</span></span>
        <button type="button" class="link-btn small" data-eedit="${e.id}">Ändern</button><button type="button" class="icon-btn" data-edel="${e.id}" aria-label="${esc(e.title)} löschen">${ICON.close}</button></li>`).join('')}</ul>` : '<p class="muted small" style="margin:0 0 10px">Keine.</p>'}
      <button type="button" class="btn ghost sm" id="d-add">${ICON.plus}Hinzufügen</button></section>`;
}

function bindDay(view, p, ctx, d, today) {
  $$('[data-status]', view).forEach((b) => b.addEventListener('click', () => {
    const prev = p.cal.days[d] ? { ...p.cal.days[d] } : null;
    C.setStatus(p, d, b.dataset.status || null);
    save(p, ctx);
    if (b.dataset.status) undoToast(`${C.STATUS[b.dataset.status]} eingetragen`, () => { p.cal.days[d] = prev ? { ...prev, at: now() } : { status: null, at: now() }; save(p, ctx); });
  }));
  $('#d-move', view)?.addEventListener('click', () => moveSheet(p, ctx, d, today));
  $('#d-alt', view)?.addEventListener('click', () => altSheet(p, ctx, d));
  $('#d-reset', view)?.addEventListener('click', () => {
    const ov = p.cal.plan[d];
    if (ov?.why === 'move' && ov.from) C.setDayType(p, ov.from, null);
    C.setDayType(p, d, null);
    save(p, ctx);
    toast('Wieder nach Plan');
  });
  $$('[data-tmin]', view).forEach((b) => b.addEventListener('click', () => { C.setTime(p, d, Number(b.dataset.tmin) || null); save(p, ctx); }));
  $('#d-add', view).addEventListener('click', () => eventSheet(p, ctx, d));
  $$('[data-eedit]', view).forEach((b) => b.addEventListener('click', () => eventSheet(p, ctx, d, p.cal.events.find((e) => e.id === b.dataset.eedit))));
  $$('[data-edel]', view).forEach((b) => b.addEventListener('click', () => {
    const e = p.cal.events.find((x) => x.id === b.dataset.edel);
    if (e.repeat) {
      const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Wiederkehrend löschen</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
        <p class="muted">${esc(e.title)} – nur an diesem Tag oder alle Termine?</p>
        <div class="stack"><button type="button" class="btn soft block" id="x-one">Nur ${esc(longDay(d))}</button><button type="button" class="btn ghost block" id="x-all">Alle Termine</button></div>`);
      $('#x-one', sheet).addEventListener('click', () => { e.skip = [...(e.skip || []), d]; e.at = now(); closeSheet(); save(p, ctx); toast('Dieser Termin fällt aus'); });
      $('#x-all', sheet).addEventListener('click', () => { closeSheet(); removeEvent(p, ctx, e); });
    } else removeEvent(p, ctx, e);
  }));
}

function removeEvent(p, ctx, e) {
  p.cal.events = p.cal.events.filter((x) => x.id !== e.id);
  p.removedAt[`ev:${e.id}`] = now();
  save(p, ctx);
  undoToast(`${e.title} gelöscht`, () => { p.cal.events.push({ ...e, at: now() }); save(p, ctx); });
}

function moveSheet(p, ctx, d, today) {
  const cand = Array.from({ length: 15 }, (_, i) => addDays(d, i - 7)).filter((x) => x !== d && x >= today);
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Verschieben</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="small muted">${esc(R.TYPES[R.plannedType(p, d)].title)} von ${esc(longDay(d))} auf einen anderen Tag legen. Die beiden Tage tauschen, damit die Woche vollständig bleibt.</p>
    <div class="pick-body">${cand.map((x) => `<button type="button" class="pick-row" data-to="${x}"><span class="grow"><b>${esc(longDay(x))}</b><br><span class="small muted">dort bisher: ${esc(R.TYPES[R.plannedType(p, x)].title)}${C.statusOf(p, x) ? ` · ${C.STATUS[C.statusOf(p, x)]}` : ''}</span></span>${ICON.chevron}</button>`).join('')}</div>`);
  $$('[data-to]', sheet).forEach((b) => b.addEventListener('click', () => {
    const r = C.moveDay(p, d, b.dataset.to, today);
    if (!r.ok) { toast(r.error, 3500); return; }
    closeSheet();
    save(p, ctx);
    toast(r.warnings.length ? `Getauscht. Hinweis: ${r.warnings[0]}` : 'Getauscht – der Coach plant entsprechend.', r.warnings.length ? 6000 : 2800);
  }));
}

function altSheet(p, ctx, d) {
  const alt = C.alternatives(p, d);
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Andere Einheit</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="small muted">Nur Alternativen, die zum Plan des Tages passen. Laufen kommt nur an Lauftagen vor – wegen Wade und Gewicht.</p>
    <div class="pick-body">${alt.map((t) => `<button type="button" class="pick-row" data-alt="${t}"><span class="grow"><b>${esc(R.TYPES[t].title)}</b><br><span class="small muted">${esc(R.TYPES[t].desc)}</span></span>${ICON.chevron}</button>`).join('')}</div>`);
  $$('[data-alt]', sheet).forEach((b) => b.addEventListener('click', () => {
    C.setDayType(p, d, b.dataset.alt);
    closeSheet();
    save(p, ctx);
    const w = C.checkWeek(p, addDays(d, -C.dow(d)));
    toast(w.length ? `Geändert. Hinweis: ${w[0]}` : `${R.TYPES[b.dataset.alt].title} eingeplant`, w.length ? 6000 : 2800);
  }));
}

/** Von außen (Heute) nutzbar. */
export function openAlternatives(p, ctx, d) { altSheet(p, ctx, d); }

function rangeSheet(p, ctx, from) {
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Zeitraum eintragen</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <form id="rg" class="stack" style="margin-top:12px" novalidate>
      <div class="seg-ctl" role="radiogroup" aria-label="Art">${Object.entries(C.STATUS).map(([k, l], i) => `<button type="button" role="radio" aria-checked="${i === 0}" class="${i === 0 ? 'on' : ''}" data-rs="${k}">${l}</button>`).join('')}</div>
      <div class="grid2"><label class="field"><span>Von</span><input type="date" id="rg-from" value="${from}"></label><label class="field"><span>Bis</span><input type="date" id="rg-to" value="${addDays(from, 6)}"></label></div>
      <p class="small" id="rg-err" role="alert" style="margin:0;color:var(--danger)"></p>
      <button class="btn block" type="submit">Eintragen</button>
      <button class="btn ghost block" type="button" id="rg-clear">Zeitraum zurücksetzen (normal)</button></form>`);
  let kind = 'urlaub';
  $$('[data-rs]', sheet).forEach((b) => b.addEventListener('click', () => { kind = b.dataset.rs; $$('[data-rs]', sheet).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }); }));
  const read = () => {
    const a = $('#rg-from', sheet).value, b = $('#rg-to', sheet).value;
    if (!a || !b || b < a) { $('#rg-err', sheet).textContent = 'Bitte einen gültigen Zeitraum wählen.'; return null; }
    if (addDays(a, 366) < b) { $('#rg-err', sheet).textContent = 'Höchstens ein Jahr am Stück.'; return null; }
    return [a, b];
  };
  $('#rg', sheet).addEventListener('submit', (ev) => { ev.preventDefault(); const r = read(); if (!r) return; C.setStatusRange(p, r[0], r[1], kind); closeSheet(); save(p, ctx); toast(`${C.STATUS[kind]} eingetragen: ${formatDate(r[0])} – ${formatDate(r[1])}`); });
  $('#rg-clear', sheet).addEventListener('click', () => { const r = read(); if (!r) return; C.setStatusRange(p, r[0], r[1], null); closeSheet(); save(p, ctx); toast('Zurückgesetzt'); });
}

function eventSheet(p, ctx, date, ev = null) {
  const e = ev || { date, title: '', kind: 'training', type: null, time: '', minutes: null, note: '', repeat: null };
  let kind = e.kind;
  let dows = e.repeat?.dows ? [...e.repeat.dows] : [C.dow(date)];
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">${ev ? 'Ändern' : 'Eigene Einheit oder Termin'}</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <form id="evf" class="stack" style="margin-top:12px" novalidate>
      <div class="seg-ctl" role="radiogroup" aria-label="Art">${[['training', 'Training'], ['termin', 'Persönlicher Termin']].map(([k, l]) => `<button type="button" role="radio" aria-checked="${kind === k}" class="${kind === k ? 'on' : ''}" data-kind="${k}">${l}</button>`).join('')}</div>
      <label class="field"><span>Titel</span><input type="text" id="ev-title" maxlength="60" value="${esc(e.title)}" placeholder="z. B. Betriebssport, Physio, Schwimmen"></label>
      <label class="field" id="ev-type-f" ${kind === 'termin' ? 'hidden' : ''}><span>Art (optional)</span><select id="ev-type"><option value="">–</option>${Object.entries(R.TYPES).filter(([k]) => k !== 'wettkampf' && k !== 'ruhe').map(([k, t]) => `<option value="${k}" ${e.type === k ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select></label>
      <div class="grid2"><label class="field"><span>Datum</span><input type="date" id="ev-date" value="${e.date}"></label>
        <label class="field"><span>Uhrzeit (optional)</span><input type="time" id="ev-time" value="${e.time || ''}"></label></div>
      <label class="field"><span>Dauer in Minuten (optional)</span><input type="number" id="ev-min" inputmode="numeric" min="1" max="600" value="${e.minutes ?? ''}"></label>
      <label class="check"><input type="checkbox" id="ev-rep" ${e.repeat ? 'checked' : ''}> Jede Woche wiederholen</label>
      <div id="ev-rep-f" class="stack" ${e.repeat ? '' : 'hidden'}>
        <div class="chips-select" role="group" aria-label="Wochentage">${C.DOW.map((l, i) => `<button type="button" aria-pressed="${dows.includes(i)}" class="${dows.includes(i) ? 'selected' : ''}" data-dow="${i}">${l}</button>`).join('')}</div>
        <label class="field"><span>Bis (optional)</span><input type="date" id="ev-until" value="${e.repeat?.until || ''}"></label></div>
      <label class="field"><span>Notiz (optional)</span><input type="text" id="ev-note" maxlength="120" value="${esc(e.note || '')}"></label>
      <p class="small muted" style="margin:0">Eigene Einheiten erscheinen im Kalender und im Export. Der Coach plant sie nicht um – trag Belastendes lieber an Tagen ohne Lauf oder Kraftzirkel ein.</p>
      <p class="small" id="ev-err" role="alert" style="margin:0;color:var(--danger)"></p>
      <button class="btn block" type="submit">Speichern</button></form>`);
  $$('[data-kind]', sheet).forEach((b) => b.addEventListener('click', () => {
    kind = b.dataset.kind;
    $$('[data-kind]', sheet).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
    $('#ev-type-f', sheet).hidden = kind === 'termin';
  }));
  $('#ev-rep', sheet).addEventListener('change', (x) => { $('#ev-rep-f', sheet).hidden = !x.target.checked; });
  $$('[data-dow]', sheet).forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.dow);
    dows = dows.includes(i) ? dows.filter((x) => x !== i) : [...dows, i];
    b.classList.toggle('selected', dows.includes(i));
    b.setAttribute('aria-pressed', String(dows.includes(i)));
  }));
  $('#evf', sheet).addEventListener('submit', (x) => {
    x.preventDefault();
    const rep = $('#ev-rep', sheet).checked;
    if (rep && !dows.length) { $('#ev-err', sheet).textContent = 'Bitte mindestens einen Wochentag wählen.'; return; }
    const mins = Number($('#ev-min', sheet).value) || null;
    const data = { date: $('#ev-date', sheet).value, title: $('#ev-title', sheet).value, kind, type: kind === 'training' ? $('#ev-type', sheet).value || null : null,
      time: $('#ev-time', sheet).value, minutes: mins, note: $('#ev-note', sheet).value, repeat: rep ? { dows, until: $('#ev-until', sheet).value || undefined } : null };
    const err = C.validateEvent({ ...data, minutes: mins, repeat: data.repeat });
    if (err) { $('#ev-err', sheet).textContent = err; return; }
    const out = C.newEvent(data);
    if (ev) Object.assign(ev, { ...out, id: ev.id, skip: ev.skip || [] });
    else p.cal.events.push(out);
    closeSheet();
    save(p, ctx);
    toast(ev ? 'Geändert' : 'Eingetragen');
  });
}

// ---------- Woche ----------
function weekHTML(p, mon, today) {
  const days = Array.from({ length: 7 }, (_, i) => C.dayInfo(p, addDays(mon, i), today));
  const warn = p.road?.active ? C.checkWeek(p, mon) : [];
  const total = days.reduce((t, d) => t + d.minutes, 0);
  return `<ul class="cal-week">${days.map((d) => `<li><button type="button" class="cal-row${d.today ? ' today' : ''}" data-day="${d.date}">
      <span class="cal-date"><b>${C.DOW[C.dow(d.date)]}</b><span>${fromKey(d.date).getDate()}.</span></span>
      <span class="grow"><b>${d.type ? esc(R.TYPES[d.type].title) : d.sessions.length ? esc(d.sessions[0].title || 'Bewegung') : '–'}</b>${d.changed ? ' <span class="small muted">· geändert</span>' : ''}
        ${d.events.length ? `<br><span class="small muted">${d.events.map((e) => esc(`${e.time ? e.time + ' ' : ''}${e.title}`)).join(' · ')}</span>` : ''}</span>
      <span class="cal-right">${pill(d.state)}${d.minutes ? `<span class="small muted">${d.minutes} Min</span>` : ''}</span></button></li>`).join('')}</ul>
    <p class="small muted">${total} Minuten in dieser Woche erfasst.</p>
    ${warn.map((w) => `<p class="trend-note warn">${esc(w)}</p>`).join('')}`;
}

// ---------- Monat ----------
function monthHTML(p, y, m, today) {
  const grid = C.monthGrid(y, m);
  return `<div class="cal-month" role="grid" aria-label="${esc(monthName(y, m))}">
    <div class="cal-head" role="row">${C.DOW.map((d) => `<span role="columnheader">${d}</span>`).join('')}</div>
    ${grid.map((wk) => `<div class="cal-wk" role="row">${wk.map((d) => {
      if (!d) return '<span class="cal-cell empty" role="gridcell"></span>';
      const i = C.dayInfo(p, d, today);
      const lbl = `${longDay(d)}: ${i.type ? R.TYPES[i.type].title + ', ' : ''}${C.STATE_LABEL[i.state] || ''}${i.minutes ? `, ${i.minutes} Minuten` : ''}${i.events.length ? `, ${i.events.length} eigene Einträge` : ''}`;
      return `<button type="button" role="gridcell" class="cal-cell st-${i.state || 'none'}${i.today ? ' today' : ''}" data-day="${d}" aria-label="${esc(lbl)}" title="${esc(lbl)}">
        <span class="n">${fromKey(d).getDate()}</span><i aria-hidden="true">${MARK[i.state] || ''}</i>${i.events.length ? '<em class="ev-dot" aria-hidden="true"></em>' : ''}</button>`;
    }).join('')}</div>`).join('')}</div>`;
}

// ---------- Jahr ----------
function yearHTML(p, y, today) {
  const ys = C.yearSummary(p, y, today);
  const max = Math.max(1, ...ys.flatMap((m) => m.perDay.map((d) => d.minutes || 0)));
  const lvl = (v) => (v == null ? 'f' : !v ? 0 : v < max * 0.25 ? 1 : v < max * 0.5 ? 2 : v < max * 0.75 ? 3 : 4);
  const total = ys.reduce((t, m) => t + m.minutes, 0);
  return `<p class="small muted">${total} Minuten Training im Jahr ${y}. Je dunkler ein Tag, desto mehr Minuten.</p>
    <div class="cal-year">${ys.map((m) => {
      const first = toKey(new Date(y, m.month, 1));
      return `<button type="button" class="cal-ym" data-month="${first}"><b>${new Date(y, m.month, 1).toLocaleDateString('de-DE', { month: 'short' })}</b>
        <span class="heat" aria-hidden="true">${Array(C.dow(first)).fill('<i class="pad"></i>').join('')}${m.perDay.map((d) => `<i class="h${lvl(d.minutes)}"></i>`).join('')}</span>
        <span class="small muted">${m.minutes} Min · ${m.active} Tage${m.skipped ? ` · ${m.skipped} ausgelassen` : ''}${m.sick ? ` · ${m.sick} krank` : ''}</span></button>`;
    }).join('')}</div>`;
}
