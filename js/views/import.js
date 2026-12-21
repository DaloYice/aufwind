// Bereich „Import“ (ab v0.20.0): Strava-Dateien und -Export lokal lesen, Vorschau, Doppelte, Übernahme, Verlauf mit Rückgängig.
// Nichts wird hochgeladen. Verläufe landen in IndexedDB (nicht im Geräte-Abgleich), GPS-Koordinaten werden nicht gespeichert.
import { $, $$, esc, toast } from '../ui.js';
import { toKey, addDays, formatDate } from '../core/dates.js';
import { now, addSession, removeSession } from '../core/records.js';
import * as I from '../core/importers.js';
import { putStream, deleteStreams } from '../db.js';
import { ICON } from '../icons.js';

let preview = null; // { items, errors, files }
let busy = false;
let range = 'alle';
const MAX_FILE = 600 * 1024 * 1024;
const fmtDur = (s) => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`; };
const km = (m) => (m == null ? '' : `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} km`);
const when = (iso) => new Date(iso).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const rid = () => `imp${Math.random().toString(36).slice(2, 10)}`;
const DUP = { datei: 'Schon importiert', gleich: 'Doppelt (gleicher Start)', aehnlich: 'Ähnliche Einheit am selben Tag' };

/** Kurzzeile mit den vorhandenen Messwerten – für Kalender, Fortschritt und Vorschau. */
export function metricLine(m = {}) {
  return [m.distanceM != null ? km(m.distanceM) : '', m.avgHr != null ? `Ø ${m.avgHr} bpm` : '', m.avgPower != null ? `Ø ${m.avgPower} W` : '',
    m.avgCad != null ? `Ø ${m.avgCad} U/min` : '', m.elevGain ? `${m.elevGain} hm` : '', m.kcal != null ? `${m.kcal} kcal (laut Datei)` : ''].filter(Boolean).join(' · ');
}

export function renderImport(view, p, ctx) {
  const hist = (p.imports || []).slice().reverse();
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Mehr</div><h1>Import</h1></header>
    <p class="muted" style="margin-top:0">Aktivitäten aus Strava oder direkt vom Rollentrainer übernehmen. Die Dateien werden <b>nur auf diesem Gerät</b> gelesen – nichts wird hochgeladen. GPS-Koordinaten speichert Aufwind nicht, nur die Distanz.</p>
    <section class="panel drop" id="drop">
      <div class="panel-head"><h2>Dateien wählen</h2><span class="small muted">FIT · TCX · GPX · CSV · ZIP</span></div>
      <p class="small muted" style="margin:0 0 12px">Einzelne Aktivitäten (auch <code>.fit.gz</code>), die <code>activities.csv</code> oder gleich das komplette Strava-Export-ZIP. Am PC kannst du die Dateien auch hierher ziehen.</p>
      <label class="btn" for="imp-file">${ICON.plus}Dateien auswählen</label>
      <input type="file" id="imp-file" multiple accept=".fit,.tcx,.gpx,.csv,.zip,.gz" class="sr-only">
      <p class="small" id="imp-status" role="status" aria-live="polite" style="margin:10px 0 0"></p>
    </section>
    ${preview ? previewHTML(p) : ''}
    <details class="panel"><summary><span><b>So kommst du an deine Dateien</b></span></summary>
      <ul class="trend-lines">
        <li><b>Strava, alles auf einmal:</b> im Browser auf strava.com → Einstellungen → Mein Konto → „Konto herunterladen oder löschen“ → „Anfrage senden“. Strava schickt dir per E-Mail einen Link zu einem ZIP – das ZIP hier auswählen.</li>
        <li><b>Strava, eine Aktivität:</b> Aktivität öffnen → „…“ → „Original exportieren“ (FIT) oder „GPX exportieren“.</li>
        <li><b>Zwift:</b> die FIT-Dateien liegen auf dem PC unter Dokumente\\Zwift\\Activities.</li>
        <li><b>Mi Fitness:</b> kommt als Nächstes, sobald ein echter Export geprüft ist (Datenexport über das Xiaomi-Konto). Eine direkte Schnittstelle gibt es nicht.</li>
      </ul></details>
    <section class="panel"><div class="panel-head"><h2>Importverlauf</h2></div>
      ${hist.length ? `<ul class="food-list">${hist.map((h) => `<li><span class="grow"><b>${esc(when(h.at))}</b>${h.undone ? ' <span class="chip est">rückgängig gemacht</span>' : ''}<br>
        <span class="small muted">${h.count} übernommen${h.merged?.length ? ` · ${h.merged.length} verbunden` : ''}${h.skipped ? ` · ${h.skipped} übersprungen` : ''} · ${esc((h.files || []).slice(0, 3).join(', '))}${(h.files || []).length > 3 ? ` und ${h.files.length - 3} weitere` : ''}</span></span>
        ${h.undone ? '' : `<button type="button" class="btn ghost sm" data-undo="${h.id}">Rückgängig</button>`}</li>`).join('')}</ul>` : '<p class="muted small" style="margin:0">Noch nichts importiert.</p>'}
    </section>`;
  bind(view, p, ctx);
}

function filtered(p) {
  if (!preview) return [];
  const from = range === 'road' && p.road?.startedAt ? p.road.startedAt : range === '12m' ? addDays(toKey(), -365) : range === '90' ? addDays(toKey(), -90) : null;
  return preview.items.filter((a) => !from || a.date >= from);
}

function previewHTML(p) {
  const list = filtered(p);
  const n = list.filter((a) => a.action !== 'skip').length;
  return `<section class="panel" id="imp-preview"><div class="panel-head"><h2>Vorschau</h2><span class="small muted">${preview.items.length} gefunden</span></div>
    ${preview.errors.length ? `<details class="warn-box"><summary>${preview.errors.length} ${preview.errors.length === 1 ? 'Hinweis' : 'Hinweise'} beim Lesen</summary><ul class="trend-lines">${preview.errors.slice(0, 50).map((e) => `<li><b>${esc(e.file)}:</b> ${esc(e.msg)}</li>`).join('')}</ul></details>` : ''}
    ${preview.items.length > 5 ? `<div class="seg-ctl mini" role="radiogroup" aria-label="Zeitraum">${[['alle', 'Alle'], ...(p.road?.startedAt ? [['road', 'Seit Road to 5K']] : []), ['12m', '12 Monate'], ['90', '90 Tage']].map(([k, l]) => `<button type="button" role="radio" aria-checked="${range === k}" class="${range === k ? 'on' : ''}" data-range="${k}">${l}</button>`).join('')}</div>` : ''}
    <ul class="imp-list">${list.map((a) => {
      const i = preview.items.indexOf(a);
      return `<li class="${a.action === 'skip' ? 'off' : ''}"><div class="grow">
        <b>${esc(a.name || I.SPORT_LABEL[a.sport])}</b>${a.dup ? ` <span class="chip est">${DUP[a.dup]}${a.matchTitle ? `: ${esc(a.matchTitle)}` : ''}</span>` : ''}<br>
        <span class="small muted">${esc(when(a.startAt))} · ${fmtDur(a.durationSec)}${a.elapsedSec && Math.abs(a.elapsedSec - a.durationSec) > 60 ? ` (gesamt ${fmtDur(a.elapsedSec)})` : ''}</span><br>
        <span class="small">${esc(I.metricsOf(a) ? metricLine(a) : '') || '<span class="muted">keine weiteren Messwerte</span>'}</span><br>
        <span class="small muted">${esc(a.format)} · ${esc(a.file)}${a.stream ? ' · mit Verlauf' : ''}</span></div>
        <div class="imp-ctl"><label class="sr-only" for="sp-${i}">Sportart</label><select id="sp-${i}" data-sport="${i}">${Object.entries(I.SPORT_LABEL).map(([k, l]) => `<option value="${k}" ${a.sport === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <label class="sr-only" for="ac-${i}">Aktion</label><select id="ac-${i}" data-act="${i}">
            <option value="import" ${a.action === 'import' ? 'selected' : ''}>Übernehmen</option>
            ${a.matchId ? `<option value="merge" ${a.action === 'merge' ? 'selected' : ''}>Verbinden</option>` : ''}
            <option value="skip" ${a.action === 'skip' ? 'selected' : ''}>Überspringen</option></select></div></li>`;
    }).join('')}</ul>
    <p class="small muted">„Verbinden“ ergänzt eine schon vorhandene Aufwind-Einheit um die Messwerte aus der Datei – so zählt das Training nicht doppelt.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn" id="imp-go" ${n ? '' : 'disabled'}>${n} ${n === 1 ? 'Aktivität' : 'Aktivitäten'} übernehmen</button><button type="button" class="btn ghost" id="imp-cancel">Verwerfen</button></div></section>`;
}

async function readFiles(fileList) {
  const files = [];
  for (const f of fileList) {
    if (f.size > MAX_FILE) { files.push({ name: f.name, data: new Uint8Array(0), tooBig: true }); continue; }
    files.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
  }
  return files;
}

function bind(view, p, ctx) {
  const input = $('#imp-file', view);
  const status = $('#imp-status', view);
  const handle = async (fileList) => {
    if (busy || !fileList?.length) return;
    if (typeof DecompressionStream === 'undefined' && [...fileList].some((f) => /\.(zip|gz)$/i.test(f.name))) { status.textContent = 'Dieser Browser kann ZIP/GZ nicht entpacken. Bitte die Dateien vorher entpacken.'; return; }
    busy = true;
    status.textContent = `Lese ${fileList.length} ${fileList.length === 1 ? 'Datei' : 'Dateien'} …`;
    try {
      const files = await readFiles([...fileList]);
      const r = await I.parseInputs(files.filter((f) => !f.tooBig));
      for (const f of files.filter((x) => x.tooBig)) r.errors.push({ file: f.name, msg: 'Datei ist größer als 600 MB.' });
      preview = { ...r, items: I.checkDuplicates(p, r.items), files: files.map((f) => f.name) };
      range = 'alle';
    } catch (e) {
      preview = null;
      status.textContent = `Lesen fehlgeschlagen: ${e.message}`;
      busy = false;
      return;
    }
    busy = false;
    ctx.rerender();
    $('#imp-preview')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };
  input.addEventListener('change', () => handle(input.files));
  const drop = $('#drop', view);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handle(e.dataTransfer.files); });
  $$('[data-range]', view).forEach((b) => b.addEventListener('click', () => { range = b.dataset.range; ctx.rerender(); }));
  $$('[data-sport]', view).forEach((s) => s.addEventListener('change', () => { preview.items[Number(s.dataset.sport)].sport = s.value; }));
  $$('select[data-act]', view).forEach((s) => s.addEventListener('change', () => { preview.items[Number(s.dataset.act)].action = s.value; ctx.rerender(); }));
  $('#imp-cancel', view)?.addEventListener('click', () => { preview = null; ctx.rerender(); });
  $('#imp-go', view)?.addEventListener('click', async () => {
    const list = filtered(p);
    const id = rid();
    const added = [], merged = [];
    for (const a of list) {
      if (a.action === 'import') {
        const { session } = addSession(p, I.sessionFromImport(a, id));
        added.push(session.id);
        if (a.stream) await putStream(session.id, a.stream).catch(() => { session.hasStream = false; });
      } else if (a.action === 'merge' && a.matchId) {
        const s = p.sessions.find((x) => x.id === a.matchId);
        if (!s) continue;
        const prev = { metrics: s.metrics ?? null, startAt: s.startAt ?? null, importId: s.importId ?? null, extId: s.extId ?? null, hasStream: s.hasStream ?? null, src: s.src ?? null };
        Object.assign(s, { metrics: { ...(s.metrics || {}), ...I.metricsOf(a) }, startAt: a.startAt, importId: id, ...(a.extId ? { extId: a.extId } : {}), hasStream: !!a.stream || !!s.hasStream, src: s.src || 'aufwind+import', at: now() });
        if (a.stream) await putStream(s.id, a.stream).catch(() => {});
        merged.push({ id: s.id, prev });
      }
    }
    const skipped = preview.items.length - added.length - merged.length;
    p.imports.push({ id, at: now(), source: 'strava', files: preview.files, count: added.length, merged, skipped, sessions: added, hashes: [...new Set(list.filter((a) => a.action !== 'skip').map((a) => a.hash))] });
    preview = null;
    ctx.finishUpdate(p);
    ctx.rerender();
    toast(`${added.length} übernommen${merged.length ? `, ${merged.length} verbunden` : ''}. Du findest sie im Kalender.`, 4000);
  });
  $$('[data-undo]', view).forEach((b) => b.addEventListener('click', async () => {
    const h = p.imports.find((x) => x.id === b.dataset.undo);
    if (!h) return;
    for (const sid of h.sessions || []) removeSession(p, sid);
    await deleteStreams(h.sessions || []);
    for (const m of h.merged || []) {
      const s = p.sessions.find((x) => x.id === m.id);
      if (!s) continue;
      for (const [k, v] of Object.entries(m.prev)) { if (v == null) delete s[k]; else s[k] = v; }
      s.at = now();
    }
    h.undone = true;
    h.hashes = [];
    ctx.finishUpdate(p);
    ctx.rerender();
    toast(`Import vom ${formatDate(h.at.slice(0, 10))} rückgängig gemacht`);
  }));
}
