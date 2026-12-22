// Rauchtest „Road to 5K“ über das Chrome DevTools Protocol (headless Chrome).
// node tools/smoke-road.mjs <projektordner> <ausgabeordner> [breite=412] [light|dark]  → Screenshots + JS-Fehler
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { enc, pack, makeFit, TCX, CSV, makeZip } from '../tests/helpers/import-fixtures.mjs';

const [proj = '.', out = join(tmpdir(), 'aufwind-road'), width = '412', theme = 'dark'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 8098, DBG = 9334, WIDTH = Number(width);

const server = spawn(process.execPath, [join(proj, 'server.mjs'), String(PORT)], { stdio: 'ignore' });
const profileDir = join(tmpdir(), 'aufwind-road-' + Date.now());
const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--mute-audio', 'about:blank',
], { stdio: 'ignore' });

let ws, id = 0;
const pending = new Map();
const errors = [];
const log = (...a) => console.log('•', ...a);
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('Eval: ' + expr.slice(0, 80) + ' → ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}
async function shot(name, full = true) {
  await sleep(500);
  const h = full ? await ev('document.documentElement.scrollHeight') : 915;
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full, clip: { x: 0, y: 0, width: WIDTH, height: h, scale: 1 } });
  writeFileSync(join(out, name + '.png'), Buffer.from(r.data, 'base64'));
}
const click = (sel) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('fehlt: ' + ${JSON.stringify(sel)}); el.click(); return true; })()`);
const fill = (sel, v) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', {bubbles:true})); })()`);
const exists = (sel) => ev(`!!document.querySelector(${JSON.stringify(sel)})`);
const nav = async (hash) => { await ev(`location.hash = '${hash}'`); await sleep(400); };
const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\\s+/g, ' ').trim()`);
const state = () => ev(`JSON.parse(localStorage.getItem('aufwind:v1'))`);
/** Zustand im localStorage ändern und neu laden (die App liest ihn beim Start). */
async function patch(fnSrc) {
  await ev(`(() => { const s = JSON.parse(localStorage.getItem('aufwind:v1')); const p = s.profiles[0];
    const key = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return key(d); };
    (${fnSrc})(p, day, s); localStorage.setItem('aufwind:v1', JSON.stringify(s)); })()`);
  await send('Page.reload'); await sleep(1500);
}

const PROFILE = `(() => {
  const key = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return key(d); };
  const p = { id: 'roadtest', name: 'Testi', emoji: '🦊', createdAt: day(30), level: 4, levelSince: day(30), levelHistory: [{ date: day(30), level: 4 }],
    intensity: 1, answers: { age: 32, heightCm: 181, weightKg: 116 }, assessment: {}, sessions: [], habits: {},
    logs: { weight: [{ date: day(28), value: 116 }, { date: day(14), value: 115.2 }, { date: day(2), value: 114.4 }], steps: [], waist: [], hip: [] },
    badges: {}, bestStreak: 0, reminders: { morning: '07:30', evening: '19:00' }, why: '', plan: { morning: '', evening: '' } };
  localStorage.setItem('aufwind:v1', JSON.stringify({ profiles: [p], activeId: p.id, deletedProfiles: [],
    settings: { speech: false, sound: false, notify: false, fontSize: 'normal', rest: 'kurz', theme: '${theme}' } }));
})()`;

try {
  let targets;
  for (let k = 0; k < 40; k++) {
    try { targets = await (await fetch(`http://localhost:${DBG}/json`)).json(); break; } catch { await sleep(250); }
  }
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result || {}); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push('console: ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error' && !/favicon/.test(msg.params.entry.url || '') && !/navigator.vibrate/.test(msg.params.entry.text)) errors.push('log: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
  };
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 915, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: `http://localhost:${PORT}/#/heute` });
  await sleep(1200);
  await ev(PROFILE);
  await send('Page.reload'); await sleep(1500);

  // 1) Einrichten über das Profil
  await nav('#/profil');
  await click('#road-setup'); await sleep(300);
  log('Vorbelegt – Alter/Größe/Gewicht:', await ev(`[document.querySelector('#rs-age').value, document.querySelector('#rs-height').value, document.querySelector('#rs-weight').value].join(' / ')`));
  await click('#rs-back'); await click('#rs-calf');
  await fill('#rs-notes', 'Bandscheibe L4/L5, Wade beim Staffellauf');
  await fill('#rs-weight', '114');
  await click('#rs-kh'); await click('#rs-band'); await fill('#rs-ftp', '250');
  await shot('r01-einrichten', false);
  await click('#rs-save'); await sleep(600);
  let st = await state();
  log('Road angelegt:', JSON.stringify({ phase: st.profiles[0].road.phase, race: st.profiles[0].road.raceDate, back: st.profiles[0].road.conditions.back, rolle: st.profiles[0].road.gear.rolle }));
  log('Heute – Einheit:', await text('.road-today h2'), '·', await text('.road-today .meta'));
  await shot('r02-heute');
  // Rolle im Player
  if (await exists('#road-start')) {
    await click('#road-start'); await sleep(600); await click('[data-act="start"]'); await sleep(400);
    for (let k = 0; k < 3; k++) { const act = await ev(`(document.querySelector('[data-act="next"]') || document.querySelector('[data-act="skip"]'))?.dataset.act`); if (act) await click(`[data-act="${act}"]`); await sleep(200); }
    log('Rolle im Player:', await ev(`[...document.querySelectorAll('.player h2, .player p.muted')].slice(0, 2).map((e) => e.textContent.trim()).join(' | ')`));
    await shot('r02b-rolle-player', false);
    await ev(`document.querySelector('[data-act="close"], .player [aria-label="Schließen"], .player .icon-btn')?.click()`); await sleep(400);
    await send('Page.reload'); await sleep(1500);
  }
  // Krafttag: Phase 1, Woche 3, Dienstag-Muster erzwingen über kraft-Tag
  await patch(`(p, day) => { const d = new Date(); const dow = (d.getDay() + 6) % 7; p.road.phase = 2; p.road.phaseSince = day(15); p.road.phaseHistory.push({ date: day(15), phase: 2, reason: 'Test' }); }`);
  log('Heute Phase 2:', await text('.road-today h2'), '·', await text('.road-today .ex-line'));
  await shot('r02c-heute-p2');
  await patch(`(p, day) => { p.road.phase = 1; p.road.phaseSince = day(0); p.road.phaseHistory = [{ date: day(0), phase: 1, reason: 'Start' }]; }`);

  // 2) Drei Wochen Verlauf → Phase 1 erfüllt
  await patch(`(p, day) => {
    p.road.phaseSince = day(24); p.road.startedAt = day(24); p.road.phaseHistory = [{ date: day(24), phase: 1, reason: 'Start' }];
    for (let n = 23; n >= 1; n -= 2) p.sessions.push({ id: 's' + n, date: day(n), slot: 'road', feedback: n % 6 === 1 ? 'leicht' : 'passt', durationSec: 780, title: 'Rollentrainer', cats: { ausdauer: 700 } });
    p.sessions.sort((a, b) => a.date.localeCompare(b.date));
  }`);
  log('Banner „Bereit“:', await exists('.banner [data-open-phase]'));
  await shot('r03-heute-bereit');
  await click('#road-phase'); await sleep(400);
  await shot('r04-phase1', false);
  await click('#ph-next'); await sleep(600);
  st = await state();
  log('Nach Wechsel:', st.profiles[0].road.phase, st.profiles[0].road.phaseHistory.at(-1).reason);

  // 3) Phase 2: Belastungstest eintragen
  await click('#road-phase'); await sleep(400);
  await click('[data-test="wade1"]'); await sleep(300);
  await fill('#tv', '14');
  await shot('r05-test', false);
  await click('#tv-save'); await sleep(500);
  await shot('r06-phase2-kriterien', false);
  await ev(`document.querySelector('[data-close]').click()`); await sleep(300);

  // 4) Rückenbeschwerden heute → angepasst
  if (await exists('#rd-edit')) { await click('#rd-edit'); await sleep(300); }
  await click('[data-rkey="sleep"] [data-v="2"]'); await click('[data-rkey="back"] [data-v="1"]');
  await shot('r06b-readiness', false);
  await click('#rd-save'); await sleep(500);
  log('Readiness-Karte:', await text('.ready-mini'));
  log('Mit Rücken:', await text('.road-today .slot-label'), '·', await text('.road-reasons'));
  await shot('r07-angepasst');

  // 5) Training durchspielen
  if (await exists('#road-start')) {
    await click('#road-start'); await sleep(800);
    await shot('r07b-vorschau', false);
    await click('[data-act="start"]'); await sleep(400);
    log('Player – erste Übung:', await ev(`[...document.querySelectorAll('.player h2, .player p.muted')].slice(0, 2).map((e) => e.textContent.trim()).join(' | ')`));
    await shot('r08-player', false);
    await click('[data-act="hurt"]'); await sleep(300);
    await shot('r08b-tut-weh', false);
    const before = await ev(`document.querySelector('.player .muted.small')?.textContent`);
    await click('[data-act="hurt-drop"]'); await sleep(400);
    log('Tut weh → weggelassen:', before, '→', await ev(`document.querySelector('.player .muted.small')?.textContent`));
    for (let k = 0; k < 80 && !(await exists('[data-fb]')); k++) {
      const act = await ev(`(document.querySelector('[data-act="next"]') || document.querySelector('[data-act="skip"]'))?.dataset.act`);
      if (!act) { await sleep(200); continue; }
      await click(`[data-act="${act}"]`); await sleep(60);
    }
    await click('[data-fb="passt"]'); await sleep(800);
    st = await state();
    log('Eingetragen:', JSON.stringify(st.profiles[0].sessions.filter((s) => s.slot === 'road').at(-1)));
    await shot('r09-erledigt');
  }

  // 6) Phase 4 an einem beliebigen Tag + akuter Fall
  await patch(`(p, day) => { p.road.phase = 4; p.road.phaseSince = day(15); p.checkins = {}; }`);
  log('Phase 4 heute:', await text('.road-today h2'), '·', await text('.road-today .meta'));
  await shot('r10-phase4');
  await patch(`(p, day) => { p.checkins[day(0)] = { energy: 2, mood: 2, pain: ['wade'], acute: true }; }`);
  log('Akut:', await text('.road-today h2'));
  await shot('r11-akut', false);

  // 6b) Körper (v0.17.0): 6 Wochen Gewicht, Ziel, Zwischenziele, Schnelleingabe, Maße, Mehr
  await patch(`(p, day) => {
    p.checkins = {};
    p.logs.weight = Array.from({ length: 42 }, (_, i) => ({ date: day(42 - i), value: Math.round((116 - i * 0.09 + (i % 3 === 0 ? 0.6 : i % 3 === 1 ? -0.3 : 0)) * 10) / 10, src: 'manual' })).filter((_, i) => i % 2 === 0 || i > 34);
    p.body = { target: 100, milestones: [], reached: {} };
  }`);
  await nav('#/koerper');
  log('Körper – Kennzahlen:', await text('.kpi-strip'));
  log('Körper – Trend:', await text('.trend-note'));
  await shot('r13-koerper');
  await click('[data-ms-add]'); await sleep(300);
  log('Zwischenziele:', await text('.ms-list'));
  await click('[data-range="30"]'); await sleep(200);
  await nav('#/heute');
  log('Gewichts-Kachel:', await text('#t-weight'));
  await click('#t-weight'); await sleep(300);
  await fill('#ws-val', '1140');
  await click('#ws-form button[type="submit"]'); await sleep(200);
  log('Plausibilität:', await text('#ws-err'));
  await fill('#ws-val', '111.8');
  await click('#ws-form button[type="submit"]'); await sleep(400);
  const last = (await state()).profiles[0].logs.weight.at(-1);
  log('Gespeichert:', JSON.stringify(last));
  await shot('r14-heute-gewicht', false);
  await nav('#/koerper/mass');
  log('Körper-Reiter:', await text('.seg-ctl'));
  await shot('r15-masse', false);
  await nav('#/mehr');
  log('Mehr:', await text('.area-list'));
  await shot('r16-mehr', false);
  await nav('#/fortschritt');
  log('Fortschritt-Reiter:', await text('.seg-ctl'));

  // 6c) Ernährung (v0.18.0): Lebensmittel anlegen, eintragen, Schnelleintrag, Rezept, Vorlage, Ziel mit Untergrenze, Woche
  await patch(`(p, day) => {
    p.food = { foods: [
      { id: 'fq', name: 'Magerquark', unit: 'g', per: 100, kcal: 67, protein: 12, carbs: 4, fat: 0.2, portion: { label: '1 Becher', amount: 500 }, est: false, fav: true, at: day(5) },
      { id: 'fh', name: 'Haferflocken', unit: 'g', per: 100, kcal: 370, protein: 13.5, carbs: 58.7, fat: 7, portion: null, est: false, fav: false, at: day(5) } ],
      recipes: [], templates: [], goals: null,
      log: Object.fromEntries([1, 2, 3, 4].map((n) => [day(n), [
        { id: 'a' + n, meal: 'fruehstueck', name: 'Haferflocken', amount: 80, unit: 'g', foodId: 'fh', kcal: 296, protein: 10.8, carbs: 47, fat: 5.6, est: false, src: 'manual', at: day(n) },
        { id: 'b' + n, meal: 'mittag', name: 'Kantine', kcal: 850 + n * 40, protein: 40, carbs: 90, fat: 30, est: true, src: 'estimate', at: day(n) },
        { id: 'c' + n, meal: 'abend', name: 'Abendbrot', kcal: 900, protein: 45, carbs: 80, fat: 38, est: false, src: 'manual', at: day(n) } ]])) };
  }`);
  await nav('#/heute');
  log('Ernährungs-Kachel:', await text('a.tile[href="#/ernaehrung"]'));
  await nav('#/ernaehrung');
  log('Ernährung leer heute:', await text('.food-hero'));
  log('Wie gestern:', await text('[data-repeat="fruehstueck"]'));
  await click('[data-repeat="fruehstueck"]'); await sleep(400);
  await click('[data-add="mittag"]'); await sleep(300);
  log('Zuletzt-Liste:', await text('.pick-body'));
  await click('[data-ptab="foods"]'); await sleep(200);
  await click('[data-pick="food:fq"]'); await sleep(200);
  await click('[data-portion="500"]'); await sleep(100);
  log('Vorschau Quark:', await text('#am-prev'));
  await click('#am-form button[type="submit"]'); await sleep(400);
  await click('[data-add="snack"]'); await sleep(300);
  await click('[data-ptab="quick"]'); await sleep(200);
  await click('#ps-quick button[type="submit"]'); await sleep(100);
  log('Schnell leer:', await text('#q-err'));
  await fill('#q-name', 'Riegel'); await fill('#q-kcal', '210'); await fill('#q-p', '8');
  await click('#ps-quick button[type="submit"]'); await sleep(400);
  await click('[data-gl="1"]'); await sleep(200); await click('[data-gl="1"]'); await sleep(200);
  log('Tag:', await text('.food-hero'));
  log('Makros:', await text('.macro-strip'));
  log('Trinken:', await text('.water-panel .row'));
  // eigenes Lebensmittel mit unplausiblen Werten
  await ev(`document.querySelectorAll('details.panel')[0].open = true`);
  await click('#lib-food'); await sleep(300);
  await fill('#ff-name', 'Testriegel'); await fill('#ff-kcal', '400'); await fill('#ff-p', '60'); await fill('#ff-c', '50');
  await click('#ff button[type="submit"]'); await sleep(100);
  log('Lebensmittel-Prüfung:', await text('#ff-err'));
  await fill('#ff-p', '20');
  await click('#ff button[type="submit"]'); await sleep(400);
  // Rezept
  await ev(`document.querySelectorAll('details.panel')[1].open = true`);
  await click('#lib-recipe'); await sleep(300);
  await fill('#rf-name', 'Porridge');
  await click('#rf-add'); await sleep(200);
  log('Rezept-Summe:', await text('#rf p.num'));
  await click('#rf button[type="submit"]'); await sleep(400);
  // Vorlage
  await click('[data-tpl="mittag"]'); await sleep(300);
  await click('#tp-form button[type="submit"]'); await sleep(400);
  // Ziel: Vorschlag, Untergrenze, Bestätigung
  await click('#g-edit'); await sleep(300);
  await click('[data-sex="m"]'); await sleep(200);
  log('Schätzung:', await text('.est-box'));
  log('Vorschlag kcal:', await ev(`document.querySelector('#gf-kcal').value`));
  await fill('#gf-kcal', '1300');
  await click('#gf button[type="submit"]'); await sleep(200);
  log('Untergrenze:', await text('#gf-err'));
  await fill('#gf-kcal', '2600');
  await click('#gf button[type="submit"]'); await sleep(400);
  log('Woche:', await text('.trend-lines'));
  log('Ziel:', await text('#g-edit')?.then ? await text('#g-edit') : '');
  const fs = (await state()).profiles[0].food;
  log('Gespeichert:', JSON.stringify({ foods: fs.foods.length, recipes: fs.recipes.length, templates: fs.templates.length, today: Object.values(fs.log).at(-1)?.length, goal: fs.goals?.kcal }));
  await shot('r17-ernaehrung');
  await click('[data-add="abend"]'); await sleep(300);
  await click('[data-ptab="recent"]'); await sleep(200);
  await shot('r18-hinzufuegen', false);
  await ev(`document.querySelector('[data-close]').click()`); await sleep(300);
  await click('#d-prev'); await sleep(300);
  log('Gestern:', await text('.day-nav'));

  // 6d) Kalender + Coach 2 (v0.19.0): Check-in mit Ampel, Zeitwahl, Alternative, Kalender Tag/Woche/Monat/Jahr, Verschieben, krank, Termin, ICS
  await patch(`(p, day) => {
    p.checkins = {};
    p.cal = { days: {}, plan: {}, time: {}, events: [] };
    p.sessions = p.sessions.filter((s) => s.slot !== 'road');
    for (const n of [9, 8, 6, 5, 3, 2]) p.sessions.push({ id: 'z' + n, date: day(n), slot: 'road', title: 'Einheit', type: 'kraft', durationSec: 840 + n * 30, feedback: 'passt', at: day(n) });
    p.sessions.push({ id: 'z4', date: day(4), slot: 'road', title: 'Einheit', type: 'rad', durationSec: 600, adjusted: true, feedback: 'passt', at: day(4) });
  }`);
  await nav('#/heute');
  log('Check-in-Kopf:', await text('#ready .ready-head'));
  await ev(`(() => { const r = document.querySelector('#rd-sleeph'); r.value = '5.5'; r.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await click('[data-rkey="motivation"] [data-v="1"]');
  await click('#rd-save'); await sleep(500);
  log('Ampel:', await text('.ready-mini'));
  const ci = (await state()).profiles[0].checkins;
  log('Check-in gespeichert:', JSON.stringify(Object.values(ci).at(-1), ['sleepH', 'motivation', 'wellbeing', 'readiness']));
  if (await exists('.time-pick [data-tmin="45"]')) {
    log('Einheit vorher:', await text('.road-today .meta'));
    await click('.time-pick [data-tmin="45"]'); await sleep(400);
    log('Einheit 45 Min:', await text('.road-today .meta'));
    log('Zeitwahl-Hinweis:', await text('.time-field .small'));
    await shot('r19-heute-zeit', false);
    await click('.time-pick [data-tmin="10"]'); await sleep(400);
    log('Einheit 10 Min:', await text('.road-today .meta'));
  } else log('Heute ohne Einheit:', await text('.road-today'));
  await click('#road-alt'); await sleep(300);
  log('Alternativen:', await text('.pick-body'));
  await ev(`document.querySelector('[data-alt]').click()`); await sleep(400);
  log('Nach Alternative:', await text('.road-today .slot-label') || await text('.road-today h2'));
  await nav('#/kalender/woche');
  log('Woche:', await text('.cal-week'));
  await shot('r20-kalender-woche');
  await ev(`document.querySelectorAll('.cal-row')[6].click()`); await sleep(500);
  log('Tag (So):', await text('.panel'));
  await click('[data-status="krank"]'); await sleep(400);
  log('Krank:', await text('.panel .cal-pill'));
  await click('[data-status=""]'); await sleep(400);
  await nav('#/kalender/tag');
  if (await exists('#d-move')) {
    await click('#d-move'); await sleep(300);
    log('Verschieben-Ziele:', (await text('.pick-body')).slice(0, 160));
    await ev(`document.querySelector('[data-to]').click()`); await sleep(500);
    log('Nach Tausch:', await text('.panel:nth-of-type(2)'));
  }
  await click('#d-add'); await sleep(300);
  await fill('#ev-title', 'Betriebssport'); await fill('#ev-time', '18:00'); await fill('#ev-min', '60');
  await click('#ev-rep'); await ev(`document.querySelector('#ev-rep').dispatchEvent(new Event('change'))`);
  await click('[data-dow="2"]');
  await click('#evf button[type="submit"]'); await sleep(400);
  log('Termin gespeichert:', JSON.stringify((await state()).profiles[0].cal.events.map((e) => ({ t: e.title, time: e.time, min: e.minutes, rep: e.repeat }))));
  log('Termin im Tag:', await ev(`[...document.querySelectorAll('.panel')].map((x) => x.textContent).find((t) => t.includes('Betriebssport'))?.replace(/\\s+/g, ' ').slice(0, 90)`));
  await nav('#/kalender/monat');
  log('Monatszellen:', await ev(`document.querySelectorAll('.cal-cell:not(.empty)').length`));
  await shot('r21-kalender-monat', false);
  await nav('#/kalender/jahr');
  log('Jahr:', (await text('.cal-year')).slice(0, 120));
  await shot('r22-kalender-jahr', false);
  const ics = await ev(`(async () => { const m = await import('./js/core/calendar.js'); const s = JSON.parse(localStorage.getItem('aufwind:v1')); const p = s.profiles[0]; const t = new Date(); const k = (d) => d.toISOString().slice(0, 10); return m.toICS(p, k(t), k(new Date(t.getTime() + 13 * 864e5))); })()`);
  log('ICS:', ics.split('\r\n').length + ' Zeilen, ' + (ics.match(/BEGIN:VEVENT/g) || []).length + ' Einträge, RRULE: ' + /RRULE/.test(ics));
  await click('#c-ics'); await sleep(300);
  log('Export-Meldung:', await text('.toast'));

  // 6e) Import (v0.20.0): Strava-ZIP + Einzeldatei, Vorschau, Doppelte, Verbinden, Übernahme, Kalender, Rückgängig
  {
    const zip = await makeZip([['activities.csv', enc.encode(CSV), 8], ['activities/111.fit.gz', await pack(makeFit(), 'gzip'), 0], ['activities/999.tcx', enc.encode(TCX), 8]]);
    const b64 = (u8) => Buffer.from(u8).toString('base64');
    const files = [['export_123.zip', b64(zip)], ['fahrt.fit', b64(makeFit())], ['notiz.txt', b64(enc.encode('x'))]];
    await patch(`(p, day) => {
      p.imports = [];
      p.sessions = p.sessions.filter((s) => s.slot !== 'import');
      p.sessions.push({ id: 'rolle20', date: '2026-12-20', slot: 'road', type: 'rad', title: 'Rolle: Tempo 3 × 2½ Min', durationSec: 840, feedback: 'passt', at: '2026-12-20T18:00:00Z' });
    }`);
    await nav('#/import');
    await shot('r23-import-leer', false);
    await ev(`(() => { const dt = new DataTransfer(); for (const [n, d] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], n)); const i = document.querySelector('#imp-file'); i.files = dt.files; i.dispatchEvent(new Event('change')); })()`);
    for (let k = 0; k < 30 && !(await exists('#imp-preview')); k++) await sleep(200);
    log('Vorschau:', (await text('#imp-preview .imp-list')).slice(0, 400));
    log('Hinweise:', await text('#imp-preview .warn-box summary'));
    log('Aktionen:', JSON.stringify(await ev(`[...document.querySelectorAll('select[data-act]')].map((s) => s.value)`)));
    log('Knopf:', await text('#imp-go'));
    await shot('r24-import-vorschau');
    await click('#imp-go'); await sleep(800);
    const st = (await state()).profiles[0];
    log('Übernommen:', JSON.stringify(st.sessions.filter((x) => x.slot === 'import').map((x) => ({ t: x.title, d: x.date, sp: x.sport, m: x.metrics?.avgPower ?? x.metrics?.avgHr }))));
    log('Verbunden:', JSON.stringify(st.sessions.filter((x) => x.id === 'rolle20').map((x) => ({ imp: !!x.importId, m: x.metrics }))));
    log('Verlauf:', await text('#imp-preview') || await text('.panel:last-of-type'));
    const streams = await ev(`new Promise((res) => { const r = indexedDB.open('aufwind'); r.onsuccess = () => { const tx = r.result.transaction('streams'); const q = tx.objectStore('streams').count(); q.onsuccess = () => res(q.result); }; r.onerror = () => res(-1); })`);
    log('Verläufe in IndexedDB:', streams);
    await nav('#/kalender/woche');
    await ev(`location.hash = '#/kalender/monat'`); await sleep(400);
    await ev(`document.querySelector('[data-day="2026-12-20"]')?.click()`); await sleep(500);
    log('Kalendertag 20.12.:', (await ev(`[...document.querySelectorAll('.panel')].map((x) => x.textContent.replace(/\\s+/g, ' ')).find((t) => t.includes('Erledigt'))`) || '').slice(0, 260));
    await shot('r25-kalender-import', false);
    await nav('#/import');
    await ev(`document.querySelector('[data-undo]').click()`); await sleep(800);
    const st2 = (await state()).profiles[0];
    log('Nach Rückgängig:', JSON.stringify({ imports: st2.sessions.filter((x) => x.slot === 'import').length, rolle: st2.sessions.find((x) => x.id === 'rolle20')?.metrics ?? null, undone: st2.imports[0].undone }));
  }

  // 6f) Rolle & Laufen (v0.21.0): zwei Zwift-Fahrten + ein Lauf importieren, FTP, Vergleich, Detail mit Verläufen, Zwift-Export, Timer, Lauf ergänzen
  {
    const b64 = (u8) => Buffer.from(u8).toString('base64');
    const files = [['z1.fit', b64(makeFit({ start: Date.UTC(2026, 10, 22, 17, 0, 0), seconds: 1500 }))], ['z2.fit', b64(makeFit({ start: Date.UTC(2026, 11, 6, 17, 0, 0), seconds: 1500 }))],
      ['lauf.fit', b64(makeFit({ start: Date.UTC(2026, 11, 19, 8, 0, 0), seconds: 900, sport: 1, sub: 0, power: false }))]];
    await nav('#/import');
    await ev(`(() => { const dt = new DataTransfer(); for (const [n, d] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], n)); const i = document.querySelector('#imp-file'); i.files = dt.files; i.dispatchEvent(new Event('change')); })()`);
    for (let k = 0; k < 30 && !(await exists('#imp-go')); k++) await sleep(200);
    await click('#imp-go'); await sleep(800);
    await nav('#/rolle');
    log('Rolle ohne FTP:', (await text('.panel')).slice(0, 160));
    await click('#ftp-edit'); await sleep(300);
    await fill('#f-w', '200'); await click('#f-save'); await sleep(500);
    const st = (await state()).profiles[0];
    log('FTP gespeichert:', JSON.stringify({ ftp: st.road?.gear?.ftp, src: st.road?.gear?.ftpSrc }));
    log('Zonen:', await ev(`document.querySelectorAll('.e-zones tbody tr').length`));
    log('Vergleich:', (await ev(`[...document.querySelectorAll('.panel')].find((x) => x.textContent.includes('Vergleich über die Zeit'))?.textContent.replace(/\\s+/g, ' ').slice(0, 260)`)));
    log('Punkte im Vergleich:', await ev(`[...document.querySelectorAll('.panel')].find((x) => x.textContent.includes('Vergleich über die Zeit'))?.querySelectorAll('.dot').length`));
    log('Fahrten:', await ev(`document.querySelectorAll('.e-list li').length`), '· Zwift-Knöpfe:', await ev(`document.querySelectorAll('[data-zwo]').length`));
    await shot('r26-rolle');
    const rid = st.sessions.find((x) => x.slot === 'import' && x.sport === 'rolle').id;
    await nav(`#/einheit/${rid}`); await sleep(800);
    log('Detail Rolle:', (await text('.e-vals')).slice(0, 220));
    log('Diagramme:', await ev(`document.querySelectorAll('.e-stream').length`), '· Zonenbalken:', await ev(`document.querySelectorAll('.e-zonebars li').length`));
    await shot('r27-einheit-rolle');
    await nav('#/lauf');
    log('Lauf:', (await text('.kpi-strip')));
    log('Timer-Hinweis:', (await text('#timer .trend-note')) || '–');
    await click('#sh-add'); await sleep(300); await fill('#s-n', 'Testschuh'); await click('#s-save'); await sleep(400);
    // Timer bis zum Ende durchklicken (Phase 1: Hinweis „ab Phase 3“, Start trotzdem möglich)
    await ev(`(() => { const r = document.querySelector('#t-reps'); r.value = '2'; r.dispatchEvent(new Event('change')); })()`); await sleep(300);
    await click('#t-go'); await sleep(500);
    await ev(`document.querySelector('.player [data-act="start"]')?.click()`); await sleep(400);
    for (let k = 0; k < 20 && !(await exists('.player [data-fb]')); k++) { await ev(`(document.querySelector('.player [data-act="next"]') || document.querySelector('.player [data-act="skip"]'))?.click()`); await sleep(250); }
    await click('.player [data-fb="passt"]'); await sleep(700);
    log('Nach Timer Ergänzen offen:', await exists('#r-save'));
    await fill('#r-d', '1.6'); await ev(`document.querySelector('#r-sh').value = document.querySelector('#r-sh option:last-child').value`); await ev(`document.querySelector('#r-s').value = 'wald'`);
    await click('[data-rpe="5"]'); await click('#r-save'); await sleep(500);
    const st3 = (await state()).profiles[0];
    log('Timer-Lauf:', JSON.stringify(st3.sessions.filter((x) => x.slot === 'lauftimer').map((x) => ({ t: x.title, wr: x.walkRun, run: x.run, rpe: x.rpe }))));
    log('Import-Lauf Gehanteil:', JSON.stringify(st3.sessions.find((x) => x.slot === 'import' && x.sport === 'lauf')?.metrics?.walkRun));
    log('Schuh-km:', await text('.panel:last-of-type .food-list'));
    await shot('r28-lauf');
  }

  // 6g) Tagebuch, Beschwerdekarte, Muskelkarte (v0.22.0)
  {
    await nav('#/tagebuch');
    await click('[data-scale="form"][data-v="4"]'); await click('[data-scale="motivation"][data-v="5"]');
    await fill('#j-note', 'Rolle lief gut, Wade ruhig.'); await fill('#j-success', '25 Minuten am Stück');
    await click('#j-save'); await sleep(400);
    log('Tagebuch:', JSON.stringify((await state()).profiles[0].diary));
    await shot('r29-tagebuch');
    await patch(`(p, day) => {
      p.pains = [
        { id: 'pa', date: day(10), region: 'wade_l', intensity: 2, when: 'nach', at: new Date().toISOString() },
        { id: 'pb', date: day(5), region: 'wade_l', intensity: 4, when: 'nach', duration: 'stunden', at: new Date().toISOString() },
      ];
    }`);
    await nav('#/tagebuch/beschwerden');
    log('Regionen antippbar:', await ev(`document.querySelectorAll('[data-region]').length`));
    await ev(`document.querySelector('[data-region="wade_l"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`); await sleep(400);
    log('Sheet:', await text('.sheet h2'));
    await ev(`(() => { const r = document.querySelector('#pn-i'); r.value = '5'; r.dispatchEvent(new Event('input')); })()`);
    await ev(`document.querySelector('#pn-w').value = 'waehrend'`); await fill('#pn-n', 'Ziehen beim Abdruck');
    await click('#pn-save'); await sleep(600);
    log('Toast:', await text('#toast'));
    log('Auffälligkeiten:', (await ev(`[...document.querySelectorAll('.panel')].find((x) => x.textContent.includes('Auffälligkeiten'))?.textContent.replace(/\\s+/g, ' ').slice(0, 330)`)));
    log('Gefärbt:', await ev(`[...document.querySelectorAll('.bm-r')].filter((x) => !x.classList.contains('lv0')).map((x) => x.dataset.region + ':' + x.className.baseVal).join(', ')`));
    await shot('r30-beschwerden');
    await nav('#/heute');
    log('Plan heute:', JSON.stringify(await ev(`import('/js/core/road.js').then((r) => { const st = JSON.parse(localStorage.getItem('aufwind:v1')); const p = st.profiles[0]; const k = new Date(); const d = k.getFullYear() + '-' + String(k.getMonth() + 1).padStart(2, '0') + '-' + String(k.getDate()).padStart(2, '0'); const s = r.safety(p, d); return { geplant: r.plannedType(p, d), typ: s.type, level: s.level, gruende: s.reasons }; })`)));
    log('Heute nach Beschwerde:', (await ev(`document.querySelector('.road-reasons')?.textContent.replace(/\\s+/g, ' ').trim()`)) || '–');
    await patch(`(p, day) => { p.exLog = { ...(p.exLog || {}), kh_goblet: [{ date: day(2), best: 12 }], kh_rudern: [{ date: day(2), best: 10 }], wadeneinbein: [{ date: day(1), best: 10 }], bodenplank: [{ date: day(3), best: 40 }] }; }`);
    await nav('#/tagebuch/muskeln');
    log('Muskelkarte:', await text('.panel .small.muted'));
    log('Beansprucht:', (await ev(`[...document.querySelectorAll('.e-zonebars li')].slice(0, 5).map((x) => x.textContent.replace(/\\s+/g, ' ').trim()).join(' | ')`)));
    await shot('r31-muskelkarte');
  }

  // 6h) Statistik, Berichte, Meilensteine (v0.23.0)
  {
    await patch(`(p, day) => {
      p.checkins = { ...(p.checkins || {}), [day(3)]: { kind: 'road', sleepH: 7.5, readiness: 85 }, [day(9)]: { kind: 'road', sleepH: 6, readiness: 65 } };
      p.logs ||= {}; p.logs.weight = [{ date: day(40), value: 104.2 }, { date: day(25), value: 103.1 }, { date: day(12), value: 102.4 }, { date: day(2), value: 101.6 }];
      p.exLog = { ...(p.exLog || {}), wandliegestuetz: [{ date: day(30), best: 8 }, { date: day(14), best: 10 }, { date: day(4), best: 12 }] };
      p.diary = { ...(p.diary || {}), [day(6)]: { success: 'Erstmals 3 × 5 Minuten am Stück gelaufen', at: new Date().toISOString() } };
      for (let i = 1; i <= 40; i += 3) p.sessions.push({ id: 'st' + i, date: day(i), slot: i % 2 ? 'morning' : 'extra', cats: { kraft: 600 }, durationSec: (10 + (i % 4) * 8) * 60, feedback: 'passt' });
    }`);
    await nav('#/statistik');
    log('Statistik:', (await ev(`document.querySelector('.kpi-strip')?.textContent.replace(/\\s+/g, ' ').trim()`)));
    await click('[data-n="90"]'); await sleep(300);
    await ev(`document.querySelector('#st-cmp').click()`); await sleep(400);
    log('Vergleich:', (await ev(`[...document.querySelectorAll('.kpi-strip em.dl')].map((x) => x.textContent).join(' | ')`)) || '–');
    log('Sportarten:', (await ev(`[...document.querySelectorAll('.st-legend li')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim()).join(' | ')`)));
    log('Heatmap-Tage:', await ev(`document.querySelectorAll('.hm-chart rect').length`), 'mit Training:', await ev(`document.querySelectorAll('.hm-chart rect:not(.l0)').length`));
    log('Gewicht:', (await ev(`[...document.querySelectorAll('.panel')].find((x) => x.querySelector('h2')?.textContent === 'Körpergewicht')?.querySelector('p')?.textContent.replace(/\\s+/g, ' ')`)));
    await shot('r32-statistik');
    await click('[data-n="eigen"]'); await sleep(300);
    log('Eigener Zeitraum Felder:', await ev(`!!document.querySelector('#st-from') && !!document.querySelector('#st-to')`));
    await nav('#/statistik/berichte');
    log('Bericht Woche:', (await ev(`document.querySelector('.rp-head h2')?.textContent`)), '·', (await ev(`[...document.querySelectorAll('.rp-sec h3')].map((x) => x.textContent).join(', ')`)));
    await click('#r-prev'); await sleep(300);
    log('Eine Woche zurück:', await text('.rp-head h2'));
    await click('[data-rk="monat"]'); await sleep(400);
    log('Monatsbericht:', await text('.rp-head h2'), '· Empfehlung:', (await ev(`[...document.querySelectorAll('.rp-sec')].at(-1).textContent.replace(/\\s+/g, ' ').trim().slice(0, 160)`)));
    await shot('r33-bericht-monat');
    await click('[data-rk="jahr"]'); await sleep(400);
    log('Jahresbericht:', await text('.rp-head h2'), '· Heatmap:', await ev(`!!document.querySelector('.report .hm-chart')`), '· Highlights:', (await ev(`[...document.querySelectorAll('.report p')].find((x) => /Highlights/.test(x.textContent))?.textContent.slice(0, 90)`)) || '–');
    // Drucken: print() abfangen, Druckansicht als PDF erzeugen
    await ev(`window.print = () => { window.__printed = true; }`);
    await click('#r-print'); await sleep(200);
    log('Druck ausgelöst:', await ev(`window.__printed === true && document.body.classList.contains('printing')`));
    await send('Emulation.setEmulatedMedia', { media: 'print' });
    log('Im Druck ausgeblendet:', await ev(`[...document.querySelectorAll('#sidenav, #tabbar, .no-print')].every((x) => getComputedStyle(x).display === 'none')`));
    await shot('r34-bericht-druck');
    const pdf = await send('Page.printToPDF', { printBackground: true, paperWidth: 8.27, paperHeight: 11.69 });
    if (pdf.result?.data || pdf.data) { const b = Buffer.from(pdf.result?.data || pdf.data, 'base64'); writeFileSync(join(out, 'r34-bericht-jahr.pdf'), b); log('PDF:', Math.round(b.length / 1024), 'KB'); } else log('PDF: nicht erzeugt', JSON.stringify(pdf).slice(0, 200));
    await send('Emulation.setEmulatedMedia', { media: '' });
    await ev(`dispatchEvent(new Event('afterprint'))`);
    log('Nach Druck zurück:', await ev(`!document.body.classList.contains('printing')`));
    await nav('#/statistik/meilensteine');
    log('Meilensteine:', (await ev(`[...document.querySelectorAll('.ms-list li')].map((x) => (x.classList.contains('done') ? '✓ ' : '○ ') + x.querySelector('b').textContent).join(' | ')`)));
    log('Chronik-Einträge:', await ev(`document.querySelectorAll('.st-timeline li').length`));
    await shot('r35-meilensteine');
  }

  // 6i) Feinschliff (v0.24.0): CSP aktiv, weitere Erinnerungen, Kalenderdatei, Datenschutz-Bereich, Export mit Verläufen
  {
    const catchDl = `(() => { window.__dl = []; URL.createObjectURL = (b) => { window.__dl.push(b); return 'blob:aufwind-test'; }; HTMLAnchorElement.prototype.click = function () { window.__dlName = this.download; }; })()`;
    log('CSP aktiv:', await ev(`fetch(location.href).then((r) => (r.headers.get('content-security-policy') || '').includes("script-src 'self'"))`));
    log('Eingebettete Skripte:', await ev(`[...document.scripts].filter((x) => !x.src).length`));
    await nav('#/profil');
    log('Erinnerungsarten:', await ev(`document.querySelectorAll('[data-nt]').length`), '· alle aus:', await ev(`[...document.querySelectorAll('[data-nt]')].every((x) => !x.checked)`));
    for (const k of ['training', 'weight', 'checkin', 'regen', 'weekly', 'race']) { await ev(`(() => { const c = document.querySelector('[data-nt="${k}"]'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await sleep(150); }
    await ev(`(() => { const c = document.querySelector('[data-nt="water"]'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await sleep(200);
    await click('[data-nt-w="5"]'); await sleep(200);
    log('Trinkzeiten:', await ev(`document.querySelector('.nt-water + .small')?.textContent`));
    await ev(`(() => { const t = document.querySelector('[data-nt-at="checkin:at"]'); t.value = '06:30'; t.dispatchEvent(new Event('change')); })()`); await sleep(200);
    log('Warnung Ruhezeit:', await text('.nt-warn'));
    const ents = await ev(`import('/js/reminders.js').then((m) => { const st = JSON.parse(localStorage.getItem('aufwind:v1')); const p = st.profiles.find((x) => x.id === st.activeId); return m.notifyEntries(p).map((e) => e.s + (e.d ? '(' + e.d.length + ' Tage)' : e.w ? '[' + e.w.join(',') + ']' : '')); })`);
    log('Einträge:', ents.join(' '));
    await ev(catchDl);
    await click('#ics'); await sleep(300);
    log('Kalenderdatei:', await ev(`window.__dl.at(-1).text().then((t) => (t.match(/BEGIN:VEVENT/g) || []).length + ' Termine, wöchentlich: ' + /FREQ=WEEKLY;BYDAY=MO/.test(t))`));
    await shot('r36-erinnerungen');
    await click('#nt-off'); await sleep(300);
    log('Alles aus → Felder gesperrt:', await ev(`[...document.querySelectorAll('[data-nt]')].every((x) => x.disabled)`), '· Einträge:', await ev(`import('/js/reminders.js').then((m) => { const st = JSON.parse(localStorage.getItem('aufwind:v1')); return m.notifyEntries(st.profiles.find((x) => x.id === st.activeId)).length; })`));
    await click('#nt-off'); await sleep(300);
    log('Datenschutz:', (await ev(`document.querySelector('#data-card ul')?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 160)`)));
    await ev(catchDl);
    await click('#export'); await sleep(800);
    log('Export:', await ev(`window.__dl.at(-1).text().then((t) => { const d = JSON.parse(t); return d.app + ', Profile ' + d.profiles.length + ', Verläufe ' + Object.keys(d.streams || {}).length; })`), await ev(`window.__dlName`));
    await click('#wipe'); await sleep(300);
    log('Löschen-Dialog:', await text('.sheet h2'), '· Knopf gesperrt:', await ev(`document.querySelector('#w-go').disabled`));
    await fill('#w-confirm', 'löschen'); await sleep(100);
    log('Nach Eingabe frei:', await ev(`!document.querySelector('#w-go').disabled`));
    await click('#w-cancel'); await sleep(300);
    await shot('r37-datenschutz');
  }

  // 6k) Offline (§25): nach dem ersten Laden ohne Netz neu starten, Gewicht und Tagesform erfassen, Training öffnen
  {
    await ev(`navigator.serviceWorker.ready.then(() => new Promise((ok) => { if (navigator.serviceWorker.controller) ok(); else navigator.serviceWorker.addEventListener('controllerchange', () => ok()); setTimeout(ok, 4000); }))`);
    await send('Page.reload'); await sleep(1500);
    log('Service Worker steuert die Seite:', await ev(`!!navigator.serviceWorker.controller`));
    await send('Network.enable');
    await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await send('Page.reload'); await sleep(2000);
    log('Offline gestartet:', await ev(`navigator.onLine === false`), '· Seite da:', await ev(`!!document.querySelector('#view h1, #view .page-head, #view .hero')`));
    const before = (await state()).profiles[0].logs.weight.length;
    await nav('#/koerper'); await click('#w-add'); await sleep(300);
    await fill('#ws-val', '101.4'); await ev(`document.querySelector('#ws-form').requestSubmit()`); await sleep(500);
    log('Gewicht offline gespeichert:', (await state()).profiles[0].logs.weight.length === before + 1);
    await nav('#/tagebuch'); await click('[data-scale="form"][data-v="3"]'); await click('#j-save'); await sleep(300);
    log('Tagesform offline gespeichert:', await ev(`!!JSON.parse(localStorage.getItem('aufwind:v1')).profiles[0].diary[Object.keys(JSON.parse(localStorage.getItem('aufwind:v1')).profiles[0].diary).sort().at(-1)]?.form`));
    for (const r of ['uebungen', 'kalender', 'lauf', 'statistik']) { await nav('#/' + r); }
    log('Seiten offline ohne Fehler geöffnet:', await ev(`!!document.querySelector('#view h1')`));
    await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await sleep(300);
  }

  // 6j) Barrierefreiheit (v0.24.0): Prüfung je Seite mit tools/a11y-audit.js
  {
    const audit = readFileSync(join(proj, 'tools', 'a11y-audit.js'), 'utf8');
    const routes = ['heute', 'uebungen', 'kalender', 'rolle', 'lauf', 'koerper', 'ernaehrung', 'tagebuch', 'tagebuch/beschwerden', 'tagebuch/muskeln', 'statistik', 'statistik/berichte', 'statistik/meilensteine', 'fortschritt', 'import', 'profil', 'mehr'];
    const sum = { name: 0, label: 0, target: 0, contrast: 0, ids: 0, noH1: 0 };
    const detail = [];
    for (const r of routes) {
      await nav('#/' + r); await sleep(300);
      const a = await ev(audit);
      for (const k of ['name', 'label', 'target', 'contrast', 'ids']) { sum[k] += a[k].length; if (a[k].length) detail.push(r + ' ' + k + ': ' + a[k].slice(0, 6).join(' | ')); }
      if (!a.h1) { sum.noH1++; detail.push(r + ': keine h1'); }
    }
    log('A11y gesamt:', JSON.stringify(sum));
    if (process.env.A11Y_DETAIL) for (const d of detail) console.log('   ', d);
  }

  // 7) Profil: Road-Bereich + beenden
  await patch(`(p) => { p.checkins = {}; }`);
  await nav('#/profil');
  await shot('r12-profil', false);
  await click('#road-end'); await sleep(400);
  await nav('#/heute');
  log('Nach Beenden zurück bei Challenges:', await exists('.session[class*="morning"], .session.evening, .session.morning'));

  // 8) Alle Daten löschen (v0.24.0)
  await nav('#/profil');
  await click('#wipe'); await sleep(300);
  await fill('#w-confirm', 'LÖSCHEN'); await sleep(100);
  await click('#w-go'); await sleep(2500);
  log('Nach Löschen:', await ev(`location.hash`), '· Speicher leer:', await ev(`Object.keys(localStorage).filter((k) => k.startsWith('aufwind:v1')).length === 0 || JSON.parse(localStorage.getItem('aufwind:v1')).profiles.length === 0`),
    '· Datenbank-Verläufe:', await ev(`new Promise((ok) => { const r = indexedDB.open('aufwind'); r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains('streams')) { ok(0); db.close(); return; } const q = db.transaction('streams').objectStore('streams').count(); q.onsuccess = () => { ok(q.result); db.close(); }; }; r.onerror = () => ok('–'); })`));

  console.log(errors.length ? 'FEHLER:\n' + errors.join('\n') : 'Keine JS-Fehler.');
} catch (e) {
  console.log('ABBRUCH:', e.message, '\n', errors.join('\n'));
  try { await shot('zz-abbruch'); } catch {}
} finally {
  ws?.close();
  chrome.kill(); server.kill();
  await sleep(500);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch {}
  process.exit(0);
}
