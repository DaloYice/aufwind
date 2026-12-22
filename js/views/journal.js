// Bereich „Tagebuch“ (ab v0.22.0): Tagebuch je Tag, Beschwerdekarte mit Verlauf und Mustern, Muskelkarte.
import { $, $$, esc, toast, undoToast, openSheet, closeSheet } from '../ui.js';
import { toKey, addDays, formatDate } from '../core/dates.js';
import * as J from '../core/journal.js';
import { MUSCLES } from '../data/muscles.js';
import { checkinOf } from '../core/checkin.js';
import * as road from '../core/road.js';
import { bodySVG, PAIN_SHAPES, MUSCLE_SHAPES } from './bodymap.js';
import { seriesChart } from './endurance.js';
import { bindTips } from '../dashboard.js';
import { ICON } from '../icons.js';

const dLong = (k) => formatDate(k, { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
const dShort = (k) => formatDate(k, { weekday: 'short', day: '2-digit', month: '2-digit' });
const fmtMin = (s) => `${Math.round((s || 0) / 60)} Min`;
const FB = { leicht: 'zu leicht', passt: 'angemessen', schwer: 'zu anstrengend', beschwerden: 'mit Beschwerden', unvollstaendig: 'nicht ganz geschafft' };
const SRC = { karte: 'Karte', checkin: 'Check-in', einheit: 'nach Einheit' };
const lvl = (n) => (n == null ? 0 : n <= 0 ? 0 : n <= 3 ? 1 : n <= 6 ? 2 : 3);
const nowHM = () => new Date().toTimeString().slice(0, 5);

export const journalTabs = (active) => `<nav class="seg-ctl" aria-label="Tagebuch">${[['tagebuch', 'Tagebuch'], ['tagebuch/beschwerden', 'Beschwerden'], ['tagebuch/muskeln', 'Muskelkarte']]
  .map(([h, l]) => `<a href="#/${h}" class="${h === active ? 'on' : ''}" ${h === active ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;

export function renderJournal(view, p, ctx, arg) {
  if (arg === 'beschwerden') return renderPains(view, p, ctx);
  if (arg === 'muskeln') return renderMuscles(view, p, ctx);
  return renderDiary(view, p, ctx);
}

// ---------- Tagebuch ----------
function renderDiary(view, p, ctx) {
  const today = toKey();
  const date = ctx.state.date && ctx.state.date <= today ? ctx.state.date : today;
  const e = J.diaryOf(p, date) || {};
  const sessions = p.sessions.filter((s) => s.date === date);
  const ci = checkinOf(p, date);
  const rd = road.readiness(ci);
  const pains = J.allPainEvents(p, date, date);
  const recent = Object.entries(p.diary || {}).filter(([d]) => d !== date).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 12);
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Körper</div><h1>Tagebuch</h1></header>
    ${journalTabs('tagebuch')}
    <div class="day-nav"><button type="button" class="icon-btn" id="j-prev" aria-label="Vorheriger Tag">${ICON.chevron}</button>
      <b>${date === today ? 'Heute' : esc(dLong(date))}</b><button type="button" class="icon-btn" id="j-next" aria-label="Nächster Tag" ${date >= today ? 'disabled' : ''}>${ICON.chevron}</button></div>
    <section class="panel"><div class="panel-head"><h2>Der Tag in Zahlen</h2></div>
      <ul class="trend-lines">
        <li><b>Training:</b> ${sessions.length ? sessions.map((s) => `${esc(s.title || 'Einheit')} (${fmtMin(s.durationSec)}${s.rated || s.feedback ? `, ${esc(FB[s.rated || s.feedback] || '')}` : ''}${s.rpe ? `, RPE ${s.rpe}` : ''})`).join(' · ') : '<span class="muted">nichts eingetragen</span>'}</li>
        <li><b>Check-in:</b> ${ci && !ci.skipped ? `${rd ? `Bereitschaft ${rd.score}/100 · Ampel ${road.AMPEL_LABEL[road.ampel(ci)]}` : 'eingetragen'}${ci.sleepH ? ` · ${String(ci.sleepH).replace('.', ',')} h Schlaf` : ''}` : '<span class="muted">keiner</span>'}</li>
        <li><b>Beschwerden:</b> ${pains.length ? pains.map((x) => `${esc(x.region ? (x.src === 'karte' ? J.regionLabel(x.region) : J.GROUP_LABEL(J.groupOf(x))) : 'nicht näher angegeben')}${x.intensity != null ? ` ${x.intensity}/10` : ''} <span class="muted">(${SRC[x.src]})</span>`).join(' · ') : '<span class="muted">keine</span>'}
          · <a href="#/tagebuch/beschwerden">eintragen</a></li>
      </ul></section>
    <section class="panel"><div class="panel-head"><h2>Dein Eintrag</h2><span class="small muted" id="j-status" role="status" aria-live="polite">${e.at ? 'gespeichert' : ''}</span></div>
      ${Object.entries(J.DIARY_SCALES).map(([k, d]) => `<fieldset class="field"><legend>${d.label}</legend><div class="chips-select" role="radiogroup" aria-label="${d.label}">
        ${d.opts.map((o, i) => `<button type="button" role="radio" aria-checked="${e[k] === i + 1}" class="${e[k] === i + 1 ? 'selected' : ''}" data-scale="${k}" data-v="${i + 1}">${esc(o)}</button>`).join('')}</div></fieldset>`).join('')}
      ${Object.entries(J.DIARY_TEXTS).map(([k, l]) => `<label class="field"><span>${l}</span><textarea id="j-${k}" rows="${k === 'note' ? 3 : 2}" maxlength="1000" placeholder="${{ note: 'Wie war der Tag? Was ist dir aufgefallen?', success: 'Was lief gut?', difficulty: 'Was war schwer?' }[k]}">${esc(e[k] || '')}</textarea></label>`).join('')}
      <div class="row" style="gap:8px"><button type="button" class="btn" id="j-save">Speichern</button>${e.at ? '<button type="button" class="btn ghost" id="j-del">Eintrag löschen</button>' : ''}</div>
      <p class="small muted">Das Tagebuch bleibt auf deinen Geräten (und im verschlüsselten Abgleich, falls eingerichtet).</p></section>
    ${recent.length ? `<section class="panel"><div class="panel-head"><h2>Frühere Einträge</h2></div><ul class="food-list">${recent.map(([d, x]) => `<li><button type="button" class="link-row grow" data-day="${d}"><b>${esc(dShort(d))}</b>
      <span class="small muted">${Object.entries(J.DIARY_SCALES).filter(([k]) => x[k]).map(([k, s]) => `${s.label}: ${s.opts[x[k] - 1]}`).join(' · ')}</span>
      ${x.note || x.success || x.difficulty ? `<span class="small">${esc((x.note || x.success || x.difficulty).slice(0, 120))}${(x.note || x.success || x.difficulty).length > 120 ? ' …' : ''}</span>` : ''}</button></li>`).join('')}</ul></section>` : ''}`;
  const draft = { ...e };
  $$('[data-scale]', view).forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.scale, v = Number(b.dataset.v);
    draft[k] = draft[k] === v ? null : v;
    $$(`[data-scale="${k}"]`, view).forEach((x) => { const on = Number(x.dataset.v) === draft[k]; x.classList.toggle('selected', on); x.setAttribute('aria-checked', String(on)); });
    $('#j-status', view).textContent = 'nicht gespeichert';
  }));
  $$('textarea', view).forEach((t) => t.addEventListener('input', () => { $('#j-status', view).textContent = 'nicht gespeichert'; }));
  $('#j-save', view).addEventListener('click', () => {
    const patch = { form: draft.form, feel: draft.feel, motivation: draft.motivation };
    for (const k of Object.keys(J.DIARY_TEXTS)) patch[k] = $(`#j-${k}`, view).value.trim();
    const r = J.setDiary(p, date, patch);
    ctx.finishUpdate(p);
    ctx.rerender();
    toast(r ? 'Tagebuch gespeichert' : 'Leerer Eintrag – nichts gespeichert');
  });
  $('#j-del', view)?.addEventListener('click', () => {
    const old = { ...p.diary[date] };
    J.setDiary(p, date, Object.fromEntries(Object.keys(old).map((k) => [k, null])));
    ctx.finishUpdate(p); ctx.rerender();
    undoToast('Eintrag gelöscht', () => { J.setDiary(p, date, old); ctx.finishUpdate(p); ctx.rerender(); });
  });
  $('#j-prev', view).addEventListener('click', () => { ctx.state.date = addDays(date, -1); ctx.rerender(); });
  $('#j-next', view).addEventListener('click', () => { ctx.state.date = addDays(date, 1) > today ? today : addDays(date, 1); ctx.rerender(); });
  $$('[data-day]', view).forEach((b) => b.addEventListener('click', () => { ctx.state.date = b.dataset.day; ctx.rerender(); scrollTo(0, 0); }));
}

// ---------- Beschwerden ----------
function renderPains(view, p, ctx) {
  const today = toKey();
  const from14 = addDays(today, -13);
  const recentMax = {};
  for (const e of J.activePains(p)) if (e.date >= from14) recentMax[e.region] = Math.max(recentMax[e.region] ?? 0, e.intensity);
  const items = (v) => PAIN_SHAPES[v].map(([id, f]) => ({ id, shapes: [f], button: true, cls: `lv${lvl(recentMax[id])}`, label: `${J.regionLabel(id)}${recentMax[id] != null ? ` – zuletzt bis ${recentMax[id]}/10` : ''}` }));
  const pat = J.patterns(p, today);
  const rec = pat.filter((x) => x.recommend);
  const groups = [...new Set(J.activePains(p).filter((e) => e.date >= addDays(today, -89)).map(J.groupOf))];
  const g = groups.includes(ctx.state.group) ? ctx.state.group : groups[0];
  const series = g ? J.painSeries(p, g, 90, today) : [];
  const list = J.allPainEvents(p, addDays(today, -59), today).reverse().slice(0, 40);
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Körper</div><h1>Beschwerden</h1></header>
    ${journalTabs('tagebuch/beschwerden')}
    <section class="panel"><div class="panel-head"><h2>Wo zwickt es?</h2></div>
      <p class="small muted" style="margin-top:0">Tippe auf die Stelle. Farbig: Einträge der letzten 14 Tage. Auf der Vorderansicht ist links im Bild deine rechte Seite.</p>
      <div class="bodymaps" data-target-alt="pn-pick">${bodySVG('front', items('front'), { title: 'Beschwerdekarte vorne' })}${bodySVG('back', items('back'), { title: 'Beschwerdekarte hinten' })}</div>
      <div class="bm-legend small"><span><i class="lv0"></i>nichts</span><span><i class="lv1"></i>leicht 1–3</span><span><i class="lv2"></i>mittel 4–6</span><span><i class="lv3"></i>stark 7–10</span></div>
      <label class="field" style="margin-top:var(--s3)"><span>Oder Stelle aus der Liste wählen</span><select id="pn-pick"><option value="">Stelle wählen …</option>
        ${['front', 'back'].map((v) => `<optgroup label="${v === 'front' ? 'Vorne' : 'Hinten'}">${Object.entries(J.REGIONS).filter(([, r]) => r.view === v).map(([k]) => `<option value="${k}">${esc(J.regionLabel(k))}</option>`).join('')}</optgroup>`).join('')}</select></label>
    </section>
    <section class="panel"><div class="panel-head"><h2>Auffälligkeiten</h2><span class="small muted">letzte 4 Wochen</span></div>
      ${pat.length ? `<ul class="trend-lines">${pat.map((x) => `<li>${x.recommend ? '<b>' : ''}${esc(x.text)}${x.recommend ? '</b>' : ''}</li>`).join('')}</ul>` : '<p class="small" style="margin:0">Keine wiederkehrenden, starken oder zunehmenden Beschwerden in den Einträgen.</p>'}
      ${rec.length ? `<div class="trend-note warn"><b>Empfehlung:</b> ${esc(J.RECOMMEND_TEXT)}</div>` : '<p class="small muted">Aufwind stellt keine Diagnosen. Bei starken, neuen oder anhaltenden Schmerzen lass sie ärztlich oder physiotherapeutisch abklären.</p>'}
    </section>
    <section class="panel viz"><div class="panel-head"><h2>Verlauf</h2><span class="small muted">Stärke 0–10 · 90 Tage</span></div>
      ${groups.length ? `<div class="chips-select" role="radiogroup" aria-label="Region">${groups.map((x) => `<button type="button" role="radio" aria-checked="${x === g}" class="${x === g ? 'selected' : ''}" data-group="${x}">${esc(J.GROUP_LABEL(x))}</button>`).join('')}</div>
        ${seriesChart(series, { range: [0, 10], fmt: (v) => String(Math.round(v)), unit: '/10' })}
        <p class="small muted">Trag auch ein, wenn es abgeklungen ist (Stärke 0) – dann zeigt der Verlauf, ob es besser wird.</p>`
      : '<p class="small muted" style="margin:0">Noch keine Einträge auf der Karte.</p>'}
    </section>
    <section class="panel"><div class="panel-head"><h2>Einträge</h2><span class="small muted">60 Tage</span></div>
      ${list.length ? `<ul class="food-list">${list.map((x) => `<li><span class="grow"><b>${esc(x.region ? (x.src === 'karte' ? J.regionLabel(x.region) : J.GROUP_LABEL(J.groupOf(x))) : 'Beschwerden (ohne Ort)')}</b>${x.intensity != null ? ` · ${x.intensity}/10 ${J.INTENSITY_LABEL(x.intensity)}` : x.level === 2 ? ' · stark / zunehmend' : ''} <span class="chip est">${SRC[x.src]}</span><br>
        <span class="small muted">${esc(dShort(x.date))}${x.time ? `, ${x.time}` : ''}${x.when ? ` · ${esc(J.WHEN[x.when])}` : ''}${x.duration ? ` · ${esc(J.DURATION[x.duration])}` : ''}${x.sessionId ? ` · ${esc(p.sessions.find((s) => s.id === x.sessionId)?.title || 'Einheit')}` : ''}</span>
        ${x.note ? `<br><span class="small">${esc(x.note)}</span>` : ''}</span>
        ${x.src === 'karte' ? `<button type="button" class="icon-btn" data-del="${x.id}" aria-label="Eintrag löschen">${ICON.close}</button>` : ''}</li>`).join('')}</ul>` : '<p class="small muted" style="margin:0">Keine Einträge.</p>'}
    </section>`;
  bindTips(view);
  const open = (id) => painSheet(p, ctx, id);
  $('#pn-pick', view)?.addEventListener('change', (e) => { if (e.target.value) open(e.target.value); });
  $$('[data-region]', view).forEach((r) => {
    r.addEventListener('click', () => open(r.dataset.region));
    r.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(r.dataset.region); } });
  });
  $$('[data-group]', view).forEach((b) => b.addEventListener('click', () => { ctx.state.group = b.dataset.group; ctx.rerender(); }));
  $$('[data-del]', view).forEach((b) => b.addEventListener('click', () => {
    J.removePain(p, b.dataset.del); ctx.finishUpdate(p); ctx.rerender();
    undoToast('Eintrag gelöscht', () => { J.restorePain(p, b.dataset.del); ctx.finishUpdate(p); ctx.rerender(); });
  }));
}

function painSheet(p, ctx, region) {
  const today = toKey();
  const prev = J.activePains(p).filter((e) => e.region === region).at(-1);
  const sel = (id, obj, none) => `<select id="${id}"><option value="">${none}</option>${Object.entries(obj).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>`;
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">${esc(J.regionLabel(region))}</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    ${prev ? `<p class="small muted" style="margin-top:0">Letzter Eintrag: ${esc(dShort(prev.date))} · ${prev.intensity}/10</p>` : ''}
    <label class="field"><span>Stärke: <b id="pn-il">${prev ? `${prev.intensity}` : '3'}/10 · ${J.INTENSITY_LABEL(prev?.intensity ?? 3)}</b></span><input type="range" id="pn-i" min="0" max="10" step="1" value="${prev?.intensity ?? 3}" aria-describedby="pn-il"></label>
    <p class="small muted" style="margin-top:-6px">0 = abgeklungen · 10 = stärkster vorstellbarer Schmerz</p>
    <div class="e-timer"><label class="field"><span>Datum</span><input type="date" id="pn-d" value="${today}" max="${today}"></label>
      <label class="field"><span>Uhrzeit</span><input type="time" id="pn-t" value="${nowHM()}"></label>
      <label class="field"><span>Dauer</span>${sel('pn-du', J.DURATION, '–')}</label></div>
    <label class="field"><span>Wann trat es auf?</span>${sel('pn-w', J.WHEN, '–')}</label>
    <label class="field"><span>Zu welcher Einheit?</span><select id="pn-s"><option value="">keine</option></select></label>
    <label class="field"><span>Beschreibung</span><textarea id="pn-n" rows="2" maxlength="300" placeholder="z. B. stechend beim Abdruck, zieht nach oben"></textarea></label>
    <button class="btn" id="pn-save">Speichern</button>`);
  const fillSessions = () => {
    const d = $('#pn-d', sheet).value;
    $('#pn-s', sheet).innerHTML = `<option value="">keine</option>${p.sessions.filter((s) => s.date === d).map((s) => `<option value="${s.id}">${esc(s.title || 'Einheit')} (${fmtMin(s.durationSec)})</option>`).join('')}`;
  };
  fillSessions();
  $('#pn-d', sheet).addEventListener('change', fillSessions);
  $('#pn-i', sheet).addEventListener('input', (e) => { const v = Number(e.target.value); $('#pn-il', sheet).textContent = `${v}/10 · ${J.INTENSITY_LABEL(v)}`; });
  $('#pn-save', sheet).addEventListener('click', () => {
    const e = J.newPain({ region, intensity: $('#pn-i', sheet).value, date: $('#pn-d', sheet).value, time: $('#pn-t', sheet).value, duration: $('#pn-du', sheet).value, when: $('#pn-w', sheet).value, note: $('#pn-n', sheet).value, sessionId: $('#pn-s', sheet).value });
    const err = J.validatePain(e);
    if (err.length) { toast(err[0]); return; }
    (p.pains ||= []).push(e);
    closeSheet(); ctx.finishUpdate(p); ctx.rerender();
    const pat = J.patterns(p, toKey()).filter((x) => x.recommend && x.group === J.groupOf(e));
    if (e.intensity >= 8) toast('Notiert. Bei so starken Schmerzen heute bitte nicht trainieren und ärztlich abklären lassen, wenn es nicht schnell besser wird.', 7000);
    else if (pat.length) toast(`Notiert. ${pat[0].text} Lass das ärztlich oder physiotherapeutisch abklären.`, 7000);
    else toast(e.intensity > 0 && e.date === toKey() && J.REGIONS[region].coarse ? 'Notiert. Der Plan nimmt heute Rücksicht darauf.' : 'Notiert.');
  });
}

// ---------- Muskelkarte ----------
function renderMuscles(view, p, ctx) {
  const today = toKey();
  const days = [7, 30, 90].includes(ctx.state.mdays) ? ctx.state.mdays : 30;
  const r = J.muscleLoad(p, addDays(today, -(days - 1)), today);
  const items = (v) => MUSCLE_SHAPES[v].map(([id, shapes]) => ({ id, shapes, cls: `mv${r.level(r.load[id])}`, label: `${MUSCLES[id].label}: ${r.load[id] ? `${String(r.load[id]).replace('.', ',')} Punkte` : 'nicht trainiert'}` }));
  const ranked = Object.entries(r.load).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const idle = Object.entries(r.load).filter(([, v]) => v === 0).map(([k]) => MUSCLES[k].label);
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Körper</div><h1>Muskelkarte</h1></header>
    ${journalTabs('tagebuch/muskeln')}
    <div class="seg-ctl mini" role="radiogroup" aria-label="Zeitraum">${[7, 30, 90].map((d) => `<button type="button" role="radio" aria-checked="${d === days}" class="${d === days ? 'on' : ''}" data-mdays="${d}">${d} Tage</button>`).join('')}</div>
    <section class="panel">
      <div class="bodymaps">${bodySVG('front', items('front'), { title: 'Muskelkarte vorne' })}${bodySVG('back', items('back'), { title: 'Muskelkarte hinten' })}</div>
      <div class="bm-legend small"><span><i class="mv0"></i>nicht trainiert</span><span><i class="mv1"></i>wenig</span><span><i class="mv2"></i>mittel</span><span><i class="mv3"></i>viel</span></div>
      <p class="small muted">Aus ${r.days} Trainingstagen der letzten ${days} Tage: ${r.exEntries} Übungseinträge${r.imports ? ` und ${r.imports} importierte Aktivitäten` : ''}. „Wenig / viel“ ist relativ zur meistbeanspruchten Gruppe. Dehnen, Entspannung und Beckenboden zählen nicht.</p>
    </section>
    <section class="panel"><div class="panel-head"><h2>Beansprucht</h2></div>
      ${ranked.length ? `<ul class="e-zonebars">${ranked.map(([k, v]) => `<li><span>${esc(MUSCLES[k].label)}</span><span class="e-zb"><i style="width:${(v / r.max) * 100}%"></i></span><span>${String(v).replace('.', ',')}</span></li>`).join('')}</ul>
        <p class="small muted">Punkte: Übung an einem Tag als Hauptmuskel 1, als mitbeanspruchter Muskel 0,5.</p>`
      : '<p class="small muted" style="margin:0">In diesem Zeitraum ist kein Training dokumentiert.</p>'}
      ${ranked.length && idle.length ? `<p class="small"><b>Nicht trainiert:</b> ${esc(idle.join(', '))}</p>` : ''}
    </section>`;
  $$('[data-mdays]', view).forEach((b) => b.addEventListener('click', () => { ctx.state.mdays = Number(b.dataset.mdays); ctx.rerender(); }));
}
