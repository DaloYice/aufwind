import * as store from './store.js';
import { $, $$, esc, toast, undoToast, openSheet, closeSheet, fmtAmount, download } from './ui.js';
import { runPlayer } from './player.js';
import { lineChart, sparkline } from './chart.js';
import { toKey, addDays, fromKey, formatDate } from './core/dates.js';
import { LEVELS, QUESTIONS, HEALTH_FLAGS, assess, bmi, bmiClass } from './core/assessment.js';
import { challengeFor, habitOfDay, swapHabit, tipOfDay, exerciseSeconds, canSwap, swapExercise } from './core/challenges.js';
import { ICON, icoTile } from './icons.js';
import { customWorkout } from './core/custom.js';
import { recordExercises, exStats } from './core/exlog.js';
import { checkinOf } from './core/checkin.js';
import { FOCUS, QUICK_MINUTES, PAIN_LABELS, focusAvailable } from './data/focus.js';
import { WORLDS, DIFFICULTY, TONE_COLOR } from './data/worlds.js';
import { addSession, updateSession, removeSession, restoreSession, addLogEntry } from './core/records.js';
import * as road from './core/road.js';
import { streak, adjustIntensity, levelSuggestion, awardBadges, BADGES } from './core/progress.js';
import { weekStart, weekStats, weekGoal, reviewDue, suggestGoal, reviewMessage, familyProgress, defaultFamilyGoal } from './core/week.js';
import { EXERCISES, CATEGORIES, POSITIONS, EQUIPMENT, byId, fitsGear, gearOf } from './data/exercises.js';
import { PROGRAMS, programById, programState, programSession } from './data/programs.js';
import { mountFigure, hasFigure, renderStatic } from './figure.js';
import { confetti, haptic } from './confetti.js';
import { startSync, syncNow, syncCode, syncStatus, onSyncStatus, setupSync, joinSync, leaveSync, syncLink, qrSVG, deleteRemote } from './sync.js';
import { allStreams, putStream, deleteStreams, clearStreams, dropDatabase } from './db.js';
import { formatCode } from './core/syncdata.js';
import { renderDashboard, bindTips } from './dashboard.js';
import { renderBody, weightSheet, weightTileHTML } from './views/body.js';
import { renderFood, foodTileHTML } from './views/food.js';
import { renderCalendar, openAlternatives } from './views/calendar.js';
import * as cal from './core/calendar.js';
import { renderImport, metricLine } from './views/import.js';
import { renderRolle, renderLauf, renderEinheit } from './views/endurance.js';
import { walkRunOf } from './core/endurance.js';
import { renderJournal } from './views/journal.js';
import { renderStats } from './views/stats.js';
import { SPORT_TYPE } from './core/importers.js';
import { startReminders, enableNotifications, notifySupported, pushSupport, pushActive, enablePush, disablePush, syncPush, reportDone, notifyEntries } from './reminders.js';
import { KINDS as NOTIFY_KINDS, DOW_SHORT, waterTimes, inQuiet, toMin, payloadFor } from './core/remind.js';

const VERSION = '0.24.0';
const SLOT_NAMES = { morning: 'Morgen-Challenge', evening: 'Abend-Challenge', program: 'Programm', extra: 'Andere Bewegung', custom: 'Training nach Wunsch', road: 'Road to 5K' };
const view = $('#view');
const tabbar = $('#tabbar');
const EMOJIS = ['🙂', '😎', '🦊', '🐻', '🐢', '🦁', '🐱', '🌻', '⭐', '🚀', '🌈', '💪'];
const WHY = ['Stärker und athletischer werden', 'Ausdauer für Laufen und Sport', 'Mehr Energie im Alltag', 'Treppen ohne Pause schaffen', 'Mit Kindern oder Enkeln toben', 'Weniger Schmerzen', 'Gesündere Blutwerte', 'Mich wohler in meinem Körper fühlen', 'Abnehmen', 'Länger fit und selbstständig bleiben'];
const ANCHORS = {
  morning: ['Nach dem Aufstehen', 'Nach dem Zähneputzen', 'Nach dem ersten Kaffee oder Tee', 'Nach dem Frühstück', 'Bevor ich aus dem Haus gehe'],
  evening: ['Nach dem Abendessen', 'Wenn ich von der Arbeit komme', 'Vor den Nachrichten oder meiner Serie', 'Vor dem Zähneputzen am Abend', 'Wenn die Kinder im Bett sind'],
};
const opts = (list, sel, empty = '— kein fester Zeitpunkt —') =>
  `<option value="">${empty}</option>${list.map((o) => `<option ${o === sel ? 'selected' : ''}>${esc(o)}</option>`).join('')}`;

const FONT_SIZES = { normal: { label: 'Normal', scale: 1 }, gross: { label: 'Groß', scale: 1.12 }, sehrgross: { label: 'Sehr groß', scale: 1.25 } };
const REST_LABELS = { kurz: 'Kurz', normal: 'Normal', lang: 'Lang' };

const THEMES = { dark: 'Dunkel', light: 'Hell', auto: 'Wie System' };
const systemDark = matchMedia('(prefers-color-scheme: dark)');

/** Schriftgröße und Hell/Dunkel (pro Gerät) auf die Wurzel anwenden. Ein Design für alle (ab v0.13.0). */
function applyFontSize() {
  const st = store.getState().settings;
  const fs = FONT_SIZES[st.fontSize] || FONT_SIZES.normal;
  const root = document.documentElement;
  root.style.setProperty('--fs', String(fs.scale));
  const theme = THEMES[st.theme] ? st.theme : 'dark';
  root.dataset.theme = theme === 'auto' ? (systemDark.matches ? 'dark' : 'light') : theme;
  // Statusleiste des Handys in der Hintergrundfarbe
  requestAnimationFrame(() => $('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).backgroundColor));
}

/** Avatar → Profile der Familie wechseln oder Profil öffnen. */
function showProfiles(p) {
  const s = store.getState();
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Wer trainiert?</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <ul class="pick-list">${s.profiles.map((x) => `<li><button type="button" data-pick="${x.id}" class="${x.id === p.id ? 'on' : ''}" aria-current="${x.id === p.id}">
      <span class="avatar sm">${x.emoji || '🙂'}</span><span class="grow"><b>${esc(x.name)}</b><br><span class="small muted">Level ${x.level} · ${esc(LEVELS[x.level - 1].name)}</span></span>
      ${x.id === p.id ? `<span class="pick-check">${ICON.check}</span>` : ''}</button></li>`).join('')}</ul>
    <div class="grid2" style="margin-top:16px"><a class="btn soft" href="#/neu">${ICON.plus}Neues Profil</a><a class="btn ghost" href="#/profil">${ICON.sliders}Einstellungen</a></div>`);
  $$('[data-pick]', sheet).forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.pick;
    closeSheet();
    if (id === p.id) return;
    store.switchProfile(id);
    route();
    toast(`Hallo, ${store.activeProfile().name}!`);
  }));
}

// ---------- Start-Knopf (Tabbar-Mitte, App-Verknüpfung #/start) ----------
/** Was ist gerade dran? Offene Challenge (passende Tageszeit zuerst), dann Programm-Einheit. */
function nextDue(p) {
  const today = toKey();
  if (p.road?.active) {
    const s = road.sessionFor(p, today);
    return s.steps.length && !p.sessions.some((x) => x.date === today && x.slot === road.ROAD_SLOT && !x.partial) ? { road: true } : null;
  }
  const open = (slot) => !p.sessions.some((x) => x.date === today && x.slot === slot && !x.partial);
  const slots = new Date().getHours() >= 15 ? ['evening', 'morning'] : ['morning', 'evening'];
  const slot = slots.find(open);
  if (slot) return { slot };
  if (p.program && programSession(p.program) && !p.sessions.some((x) => x.date === today && x.slot === 'program')) return { program: true };
  return null;
}

function goNow() {
  const p = store.activeProfile();
  if (!p) return;
  const due = nextDue(p);
  if (due?.road) startRoadSession(p);
  else if (due?.slot) startChallenge(p, due.slot);
  else if (due?.program) startProgramSession(p);
  else { location.hash = '#/uebungen'; toast('Alles erledigt – Lust auf mehr? Such dir ein Extra-Workout aus.', 3500); }
}

const PLAY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';
const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
/** Start-Knopf zeigt ▶ (etwas offen) oder ✓ (alles erledigt). */
function updateGoButton() {
  const btn = $('#tab-go');
  const p = store.activeProfile();
  if (!btn || !p) return;
  const due = nextDue(p);
  btn.classList.toggle('done', !due);
  btn.innerHTML = due ? PLAY_SVG : CHECK_SVG;
  btn.setAttribute('aria-label', due ? `Jetzt starten: ${due.road ? 'Training des Tages' : due.slot === 'morning' ? 'Morgen-Challenge' : due.slot === 'evening' ? 'Abend-Challenge' : 'Programm-Einheit'}` : 'Alles erledigt – Extra-Workout wählen');
}
$('#tab-go')?.addEventListener('click', () => { haptic(10); goNow(); });

// ---------- Router ----------
const routes = { heute: renderToday, uebungen: renderLibrary, welt: renderWorld, fortschritt: renderProgress, profil: renderProfile, neu: renderOnboarding, koerper: renderKoerper, ernaehrung: renderErnaehrung, kalender: renderKalender, import: renderImporte, rolle: renderAusdauer, lauf: renderAusdauer, einheit: renderAusdauer, tagebuch: renderTagebuch, statistik: renderStatistik, mehr: renderMore };
const TAB_OF = { welt: 'uebungen', fortschritt: 'mehr', profil: 'mehr', ernaehrung: 'koerper', kalender: 'uebungen', import: 'mehr', rolle: 'uebungen', lauf: 'uebungen', einheit: 'uebungen', tagebuch: 'koerper', statistik: 'mehr' };

// ---------- Navigation (ab v0.17.0) ----------
// Handy: Tabbar Heute · Training · Start · Körper · Mehr. PC (ab 1000 px): Seitenleiste mit denselben Gruppen.
// Es stehen nur Bereiche drin, die es wirklich gibt – neue kommen mit ihren Etappen dazu.
const NAV = [
  { group: 'Heute', items: [['heute', 'Übersicht', 'sun']] },
  { group: 'Training', items: [['uebungen', 'Training & Übungen', 'dumbbell'], ['kalender', 'Kalender', 'calendar'], ['rolle', 'Rolle', 'bike'], ['lauf', 'Laufen', 'run']] },
  { group: 'Körper', items: [['koerper', 'Gewicht & Maße', 'scale'], ['ernaehrung', 'Ernährung', 'leaf'], ['tagebuch', 'Tagebuch', 'heart']] },
  { group: 'Auswertung', items: [['statistik', 'Statistik & Berichte', 'chart'], ['fortschritt', 'Fortschritt', 'flame']] },
  { group: 'Konto', items: [['import', 'Import', 'download'], ['profil', 'Profil & Einstellungen', 'user']] },
];
function renderSidenav(active) {
  const nav = $('#sidenav');
  const st = store.getState().settings;
  document.documentElement.classList.toggle('nav-mini', !!st.navMini);
  nav.innerHTML = `<div class="sn-top"><a class="sn-brand" href="#/heute" aria-label="Aufwind – Übersicht"><img src="icons/icon.svg" alt="" width="28" height="28"><span>Aufwind</span></a>
      <button type="button" class="icon-btn sn-toggle" id="sn-toggle" aria-label="${st.navMini ? 'Seitenleiste ausklappen' : 'Seitenleiste einklappen'}" aria-expanded="${!st.navMini}">${ICON.menu}</button></div>
    <button type="button" class="btn sn-go" id="sn-go">${ICON.play}<span>Jetzt trainieren</span></button>
    ${NAV.map((g) => `<div class="sn-group"><span class="sn-label">${g.group}</span>${g.items.map(([r, l, ic]) => `<a href="#/${r}" class="${r === active ? 'active' : ''}" ${r === active ? 'aria-current="page"' : ''} title="${l}">${ICON[ic]}<span>${l}</span></a>`).join('')}</div>`).join('')}`;
  $('#sn-toggle').addEventListener('click', () => { st.navMini = !st.navMini; store.save(); renderSidenav(active); });
  $('#sn-go').addEventListener('click', () => goNow());
}

/** „Mehr“: alle weiteren Bereiche, gruppiert. */
function renderMore(p) {
  const rows = [
    ...(p.road?.active ? [['road', 'Road to 5K', 'Phasen, Kriterien, Belastungstests und Wettkampftermin', 'flag']] : []),
    ['kalender', 'Kalender', 'Tag, Woche, Monat, Jahr · verschieben, Urlaub/krank, eigene Termine, Export', 'calendar'],
    ['rolle', 'Rolle', 'Fahrten, Watt und Puls im Vergleich, FTP-Zonen, Zwift-Workouts', 'bike'],
    ['lauf', 'Laufen', 'Geh-Lauf-Timer, Pace, Laufanteil, Bestwerte, Schuhe', 'run'],
    ['statistik', 'Statistik & Berichte', 'Zeiträume und Vergleich, Kalender-Heatmap, Wochen-, Monats- und Jahresbericht als PDF, Meilensteine', 'chart'],
    ['fortschritt', 'Fortschritt', 'Wochenübersicht, Einheiten, Bestwerte und Abzeichen', 'flame'],
    ['koerper', 'Gewicht & Maße', 'Gewicht mit 7-Tage-Schnitt, Zwischenziele, Bauchumfang und weitere Werte', 'scale'],
    ['ernaehrung', 'Ernährung & Trinken', 'Mahlzeiten, eigene Lebensmittel und Rezepte, Makros, Wochenübersicht', 'leaf'],
    ['tagebuch', 'Tagebuch & Beschwerden', 'Tagesform, Notizen, Beschwerdekarte mit Verlauf, Muskelkarte', 'heart'],
    ['import', 'Import', 'Strava-Dateien und -Export (FIT, TCX, GPX, CSV, ZIP) – lokal, mit Vorschau', 'download'],
    ['profil', 'Profil & Einstellungen', 'Persönliche Angaben, Erinnerungen, Darstellung, Geräte-Abgleich, Sicherung', 'user'],
  ];
  view.innerHTML = `<header class="page-head"><div class="eyebrow">Mehr</div><h1>Alle Bereiche</h1></header>
    <ul class="area-list">${rows.map(([r, t, d, ic]) => `<li><${r === 'road' ? 'button type="button" data-road' : `a href="#/${r}"`} class="area-link">${icoTile(ic, r === 'road' ? 'orange' : 'violet')}
      <span class="grow"><b>${t}</b><span class="small muted">${d}</span></span><span aria-hidden="true" class="chev">${ICON.chevron}</span></${r === 'road' ? 'button' : 'a'}></li>`).join('')}</ul>
    <p class="small muted" style="margin-top:24px">Aufwind ${VERSION} · Deine Daten bleiben auf diesem Gerät. Aufwind ersetzt keine ärztliche Beratung.</p>`;
  $('[data-road]')?.addEventListener('click', () => showPhase(p));
}

function renderKoerper(p, arg) {
  renderBody(view, p, { finishUpdate, rerender: () => { const y = scrollY; renderKoerper(store.activeProfile(), arg); scrollTo(0, y); } }, arg);
}
const statistikState = {};
function renderStatistik(p, arg) {
  renderStats(view, p, { finishUpdate, state: statistikState, rerender: () => { const y = scrollY; renderStatistik(store.activeProfile(), arg); scrollTo(0, y); } }, arg);
}
const tagebuchState = {};
function renderTagebuch(p, arg) {
  renderJournal(view, p, { finishUpdate, state: tagebuchState, rerender: () => { const y = scrollY; renderTagebuch(store.activeProfile(), arg); scrollTo(0, y); } }, arg);
}
const ausdauerState = {};
function renderAusdauer(p, arg) {
  const name = location.hash.replace(/^#\/?/, '').split('/')[0];
  const ctx = { finishUpdate, state: ausdauerState, settings: () => store.getState().settings, rerender: () => { const y = scrollY; renderAusdauer(store.activeProfile(), arg); scrollTo(0, y); } };
  if (name === 'einheit') renderEinheit(view, p, ctx, arg);
  else if (name === 'lauf') renderLauf(view, p, ctx);
  else renderRolle(view, p, ctx);
}
function renderImporte(p) {
  renderImport(view, p, { finishUpdate, rerender: () => { const y = scrollY; renderImporte(store.activeProfile()); scrollTo(0, y); } });
}
function renderKalender(p, arg) {
  renderCalendar(view, p, { finishUpdate, rerender: () => { const y = scrollY; renderKalender(store.activeProfile(), arg); scrollTo(0, y); } }, arg);
}
function renderErnaehrung(p) {
  renderFood(view, p, { finishUpdate, rerender: () => { const y = scrollY; renderErnaehrung(store.activeProfile()); scrollTo(0, y); } });
}

function route() {
  const [name = 'heute', arg] = location.hash.replace(/^#\/?/, '').split('/');
  if (name === 'sync') {
    location.replace('#/heute'); // Code nicht im Verlauf stehen lassen
    setTimeout(() => showJoin(arg), 50);
    return;
  }
  if (name === 'start') {
    // App-Verknüpfung „Jetzt trainieren“ (langes Drücken aufs App-Symbol)
    location.replace('#/heute');
    setTimeout(goNow, 300);
    return;
  }
  const p = store.activeProfile();
  if (!p && name !== 'neu') { location.hash = '#/neu'; return; }
  closeSheet();
  tabbar.hidden = name === 'neu';
  $('#sidenav').hidden = name === 'neu';
  document.body.classList.toggle('has-sidenav', name !== 'neu');
  $$('a', tabbar).forEach((a) => a.classList.toggle('active', a.dataset.tab === (TAB_OF[name] || name)));
  renderSidenav(name === 'welt' ? 'uebungen' : name);
  currentRoute = name;
  currentArg = arg;
  view.classList.add('enter');
  clearTimeout(enterTimer);
  enterTimer = setTimeout(() => view.classList.remove('enter'), 700);
  (routes[name] || renderToday)(p, arg);
  updateGoButton();
  if (p) reportDone(p); // Erledigtes (auch Gewicht, Check-in) an den Push-Dienst melden
  window.scrollTo(0, 0);
}
let currentRoute = '';
let currentArg;
let enterTimer;

/** Nach einem Abgleich neu zeichnen – aber nie mitten in einer Eingabe, einem Dialog oder Workout. */
let redrawPending = false;
function onRemoteChange() {
  const busyUI = document.querySelector('.player') || !$('#overlay').hidden || currentRoute === 'neu'
    || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (busyUI) { redrawPending = true; return; }
  const y = scrollY;
  const p = store.activeProfile();
  if (!p) { location.hash = '#/neu'; return; }
  (routes[currentRoute] || renderToday)(p, currentArg);
  scrollTo(0, y);
}
document.addEventListener('focusout', () => setTimeout(() => { if (redrawPending && $('#overlay').hidden) { redrawPending = false; onRemoteChange(); } }, 300));
window.addEventListener('hashchange', route);

// ---------- Onboarding / Einstufung ----------
function renderOnboarding() {
  const isFirst = store.getState().profiles.length === 0;
  const data = { name: '', emoji: EMOJIS[0], age: '', heightCm: '', weightKg: '', flags: [], why: [], whyText: '', plan: { morning: ANCHORS.morning[1], evening: ANCHORS.evening[0] } };
  const screens = ['welcome', 'name', 'body', ...QUESTIONS.map((q) => q.id), 'health', 'why', 'plan', 'result'];
  let i = 0;

  const draw = () => {
    const s = screens[i];
    const pct = Math.round((i / (screens.length - 1)) * 100);
    let html = '';
    let canNext = true;

    if (s === 'welcome') {
      html = `<div class="welcome-stage" id="welcome-fig"></div>
        <h1 class="center">${isFirst ? 'Willkommen bei Aufwind' : 'Neues Profil'}</h1>
        <p>Aufwind holt dich genau da ab, wo du gerade stehst – egal, ob du gerade erst anfängst oder schon trainierst.</p>
        <div class="card stack">
          <div class="row"><span style="font-size:1.6rem">🌅</span><span><b>Morgens</b> ein kurzes Workout zum Wachwerden</span></div>
          <div class="row"><span style="font-size:1.6rem">🌙</span><span><b>Abends</b> die Haupteinheit – vom Einstieg bis HIIT und Sprungkraft</span></div>
          <div class="row"><span style="font-size:1.6rem">🥦</span><span><b>Täglich</b> eine kleine Alltags-Gewohnheit</span></div>
        </div>
        <p class="muted small" style="margin-top:16px">Zuerst ein paar Fragen (2–3 Minuten), damit wir dein Level von 1 bis 8 finden. Deine Daten bleiben auf deinen Geräten.</p>
        ${isFirst ? '<button type="button" class="btn ghost block" id="join-existing">Schon auf einem anderen Gerät? Mit Code verbinden</button>' : ''}`;
    } else if (s === 'name') {
      html = `<h1>Wie sollen wir dich nennen?</h1>
        <label class="field"><span>Name</span><input type="text" id="f-name" value="${esc(data.name)}" maxlength="30" autocomplete="given-name"></label>
        <p style="margin-top:16px"><b>Wähle ein Symbol</b></p>
        <div class="emoji-pick">${EMOJIS.map((e) => `<button type="button" data-emoji="${e}" class="${e === data.emoji ? 'selected' : ''}" aria-label="${e}">${e}</button>`).join('')}</div>`;
      canNext = data.name.trim().length > 0;
    } else if (s === 'body') {
      html = `<h1>Ein paar Eckdaten</h1>
        <p class="muted">Freiwillig – sie helfen, den Einstieg gelenkschonend zu wählen. Das Gewicht wird dein erster Eintrag im Fortschritt.</p>
        <div class="stack">
          <label class="field"><span>Alter</span><input type="number" id="f-age" inputmode="numeric" min="10" max="110" value="${esc(data.age)}"></label>
          <label class="field"><span>Größe (cm)</span><input type="number" id="f-height" inputmode="numeric" min="100" max="230" value="${esc(data.heightCm)}"></label>
          <label class="field"><span>Gewicht (kg)</span><input type="number" id="f-weight" inputmode="decimal" step="0.1" min="30" max="350" value="${esc(data.weightKg)}"></label>
        </div>`;
    } else if (s === 'health') {
      html = `<h1>Kurzer Gesundheits-Check</h1>
        <p class="muted">Trifft etwas davon auf dich zu? (Mehrfachauswahl, sonst einfach weiter)</p>
        <div class="options">${HEALTH_FLAGS.map((f) => `<button type="button" class="option ${data.flags.includes(f.id) ? 'selected' : ''}" data-flag="${f.id}">${esc(f.text)}</button>`).join('')}</div>`;
    } else if (s === 'why') {
      html = `<h1>Wofür machst du das?</h1>
        <p class="muted">Ein persönliches „Warum“ trägt dich durch Tage ohne Motivation. Wähle, was passt – oder schreib es in deinen Worten.</p>
        <div class="chips-select">${WHY.map((w) => `<button type="button" data-why="${esc(w)}" class="${data.why.includes(w) ? 'selected' : ''}">${esc(w)}</button>`).join('')}</div>
        <label class="field" style="margin-top:16px"><span>In eigenen Worten (optional)</span>
          <textarea id="f-why" maxlength="160" placeholder="z. B. Ich will im Sommer mit meinen Enkeln Rad fahren.">${esc(data.whyText)}</textarea></label>`;
    } else if (s === 'plan') {
      html = `<h1>Wann passt es in deinen Tag?</h1>
        <p class="muted">Koppel die Challenges an etwas, das du sowieso jeden Tag tust. Solche Wenn-dann-Pläne machen es deutlich wahrscheinlicher, dass du dranbleibst.</p>
        <div class="stack">
          <label class="field"><span>🌅 Meine Morgen-Challenge mache ich …</span><select id="f-pm">${opts(ANCHORS.morning, data.plan.morning)}</select></label>
          <label class="field"><span>🌙 Meine Abend-Challenge mache ich …</span><select id="f-pe">${opts(ANCHORS.evening, data.plan.evening)}</select></label>
        </div>`;
    } else if (s === 'result') {
      const r = assess(answers(data));
      data.result = r;
      const L = LEVELS[r.level - 1];
      html = `<div class="hero-emoji">🎯</div>
        <h1 class="center">Dein Startlevel</h1>
        <div class="card center stack">
          <div><span class="level-badge" style="background:${L.color};color:${inkFor(L.color)}">Level ${L.n} · ${esc(L.name)}</span></div>
          <div class="level-scale">${LEVELS.map((l) => `<i style="${l.n <= L.n ? `background:${L.color}` : ''}"></i>`).join('')}</div>
          <p>${esc(L.desc)}</p>
          ${r.bmi ? `<p class="small muted">BMI ${r.bmi} (${esc(r.bmiClass)})</p>` : ''}
        </div>
        ${r.reasons.length ? `<div class="banner small" style="margin-top:16px"><b>Warum dieses Level?</b><ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        ${r.doctorHint ? `<div class="warn small" style="margin-top:16px"><b>⚕️ Bitte sprich vor dem Start mit deiner Ärztin oder deinem Arzt.</b> Bei deinen Angaben ist es wichtig, die Belastung abzuklären. Die App ersetzt keine medizinische Beratung.</div>` : ''}
        <p class="muted small" style="margin-top:16px">Kein Stress: Nach jeder Challenge sagst du, wie es war, und die App passt sich an. Das Level kannst du jederzeit im Profil ändern.</p>`;
    } else {
      const q = QUESTIONS.find((x) => x.id === s);
      html = `<h1>${esc(q.text)}</h1>
        <div class="options">${q.options.map((o, idx) => `<button type="button" class="option ${data[q.id] === idx ? 'selected' : ''}" data-opt="${idx}">${esc(o)}</button>`).join('')}</div>`;
      canNext = data[q.id] != null;
    }

    const last = s === 'result';
    view.innerHTML = `<div class="progressbar"><i style="width:${pct}%"></i></div>
      <div class="stack">${html}</div>
      <div class="row" style="margin-top:24px">
        ${i > 0 ? '<button class="btn ghost" id="back">Zurück</button>' : !isFirst ? '<a class="btn ghost" href="#/profil">Abbrechen</a>' : ''}
        <button class="btn" id="next" style="flex:1" ${canNext ? '' : 'disabled'}>${last ? "Los geht's" : s === 'welcome' ? 'Starten' : 'Weiter'}</button>
      </div>`;

    const nextBtn = $('#next');
    $('#back')?.addEventListener('click', () => { i--; draw(); });
    nextBtn.addEventListener('click', () => {
      if (last) {
        const r = data.result;
        const why = data.whyText.trim() || data.why.join(', ');
        store.createProfile({ name: data.name.trim(), emoji: data.emoji, answers: answers(data), assessment: r, level: r.level, why, plan: data.plan });
        location.hash = '#/heute';
        route();
        toast(`Willkommen, ${data.name.trim()}! 🎉`);
        confetti();
        return;
      }
      i++;
      draw();
    });

    $('#f-name')?.addEventListener('input', (e) => { data.name = e.target.value; nextBtn.disabled = !data.name.trim(); });
    $('#f-name')?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && data.name.trim()) nextBtn.click(); });
    $$('[data-emoji]').forEach((b) => b.addEventListener('click', () => {
      data.emoji = b.dataset.emoji;
      $$('[data-emoji]').forEach((x) => x.classList.toggle('selected', x === b));
    }));
    [['f-age', 'age'], ['f-height', 'heightCm'], ['f-weight', 'weightKg']].forEach(([id, key]) =>
      $(`#${id}`)?.addEventListener('input', (e) => { data[key] = e.target.value; }));
    $$('[data-opt]').forEach((b) => b.addEventListener('click', () => { data[s] = Number(b.dataset.opt); i++; draw(); }));
    $$('[data-flag]').forEach((b) => b.addEventListener('click', () => {
      const f = b.dataset.flag;
      data.flags = data.flags.includes(f) ? data.flags.filter((x) => x !== f) : [...data.flags, f];
      b.classList.toggle('selected');
    }));
    $$('[data-why]').forEach((b) => b.addEventListener('click', () => {
      const w = b.dataset.why;
      data.why = data.why.includes(w) ? data.why.filter((x) => x !== w) : [...data.why, w];
      b.classList.toggle('selected');
    }));
    $('#f-why')?.addEventListener('input', (e) => { data.whyText = e.target.value; });
    $('#f-pm')?.addEventListener('change', (e) => { data.plan.morning = e.target.value; });
    $('#f-pe')?.addEventListener('change', (e) => { data.plan.evening = e.target.value; });
    $('#join-existing')?.addEventListener('click', () => showJoin());
    const wf = $('#welcome-fig');
    if (wf) mountFigure(wf, 'gehen', { size: 164 });
    view.querySelector('input[type=text], input[type=number]')?.focus();
  };
  draw();
}

function answers(d) {
  const num = (v) => (v === '' || v == null ? undefined : Number(String(v).replace(',', '.')));
  return {
    walk: d.walk ?? 0, chairStand: d.chairStand ?? 0, stairs: d.stairs ?? 0, joints: d.joints ?? 0, activeDays: d.activeDays ?? 0,
    pushups: d.pushups ?? 0, run: d.run ?? 0,
    age: num(d.age), heightCm: num(d.heightCm), weightKg: num(d.weightKg), flags: d.flags,
  };
}

// ---------- Heute ----------
function renderToday(p) {
  if (p.road?.active) return renderRoadToday(p);
  const today = toKey();
  const hour = new Date().getHours();
  const greet = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Hallo' : 'Guten Abend';
  const st = streak(p, today);
  const done = (slot) => p.sessions.find((s) => s.date === today && s.slot === slot);
  const anyToday = p.sessions.some((s) => s.date === today);
  const habit = habitOfDay(today, p);
  const habitDone = !!p.habits[today];
  const L = LEVELS[p.level - 1];
  const sugg = levelSuggestion(p);
  const doneSet = new Set(p.sessions.map((s) => s.date));
  const ws = weekStart(today);
  const wStats = weekStats(p, ws);
  const goal = weekGoal(p, ws);
  const review = reviewDue(p, today);

  const days = Array.from({ length: 7 }, (_, k) => addDays(today, k - 6));
  const week = days.map((d) => {
    const cls = [doneSet.has(d) ? 'on' : st.jokers.includes(d) ? 'joker' : '', d === today ? 'today' : ''].join(' ');
    const label = fromKey(d).toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2);
    return `<span class="${cls}" title="${formatDate(d)}${doneSet.has(d) ? ' – aktiv' : st.jokers.includes(d) ? ' – Joker' : ''}">${label}</span>`;
  }).join('');

  const SLOT = { morning: { label: 'Morgen', icon: 'sun', tone: 'orange' }, evening: { label: 'Abend', icon: 'moon', tone: 'violet' } };
  const card = (slot, i) => {
    const c = challengeFor(slot, today, p);
    const d = done(slot);
    const part = d?.partial;
    const ids = [...new Set(c.steps.map((s) => s.id))];
    if (d && !part) {
      // Erledigt: kompakt, damit die offenen Aufgaben oben sichtbar bleiben
      return `<section class="card session compact ${slot}">
        <span class="done-dot" aria-hidden="true">${ICON.check}</span>
        <div class="grow"><b>${esc(c.title)}</b><div class="small muted">${SLOT[slot].label} · erledigt · ${Math.max(1, Math.round(d.durationSec / 60))} Min</div></div>
        <button class="btn ghost sm" data-start="${slot}">Nochmal</button></section>`;
    }
    const figId = c.steps.find((x) => hasFigure(x.id) && byId[x.id].cat !== 'entspannung')?.id || c.steps[0].id;
    return `<section class="card session ${slot}${i === 0 ? ' hero' : ''}">
      <div class="session-top">
        <div class="grow"><div class="slot-label">${ICON[SLOT[slot].icon]}${SLOT[slot].label}${p.plan?.[slot] ? `<span class="muted"> · ${esc(p.plan[slot])}</span>` : ''}</div>
          <h2>${esc(c.title)}</h2>
          ${c.adapted ? `<div class="adapt-note">${ICON.heart}Angepasst: ${esc(c.adapted)}</div>` : ''}
          <div class="meta">${part ? `Teilweise geschafft · ${Math.max(1, Math.round(d.durationSec / 60))} Min` : `${c.minutes} Min · ${ids.length} Übungen${c.rounds > 1 ? ` · ${c.rounds} Runden` : ''}`}</div></div>
        <div class="session-fig" data-fig="${figId}">${part ? '<span class="part-badge" aria-label="teilweise erledigt">½</span>' : ''}</div>
      </div>
      <p class="ex-line">${ids.map((id) => esc(byId[id].name)).join(' · ')}</p>
      <div class="session-foot">
        <div class="links"><button type="button" class="link-btn" data-swap="${slot}">${ICON.swap}Anpassen</button><button type="button" class="link-btn" data-mark="${slot}">${ICON.check}Erledigt</button></div>
        <button class="btn${i === 0 ? '' : ' sm'}" data-start="${slot}">${part ? 'Ganz machen' : i === 0 ? `${ICON.play}Workout starten` : 'Starten'}</button>
      </div>
    </section>`;
  };
  // Passende Tageszeit zuerst, erledigte nach unten
  const slots = (hour >= 15 ? ['evening', 'morning'] : ['morning', 'evening'])
    .sort((a, b) => Number(!!done(a) && !done(a).partial) - Number(!!done(b) && !done(b).partial));

  const parts = [
    { label: 'Morgen', on: !!done('morning'), color: 'var(--accent)' },
    { label: 'Abend', on: !!done('evening'), color: 'var(--sky)' },
    { label: 'Gewohnheit', on: habitDone, color: 'var(--primary)' },
    { label: 'Trinken', on: (p.water[today] || 0) >= p.waterGoal, color: 'var(--water)' },
  ];
  const goalReached = wStats.activeDays >= goal;

  view.innerHTML = `
    <header class="greet"><div><div class="eyebrow">${fromKey(today).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      <h1>${greet}, ${esc(p.name)}</h1></div><button type="button" class="avatar" id="avatar" aria-label="Profil wechseln oder öffnen">${p.emoji || '🙂'}</button></header>
    <div class="stack">
      <section class="card today-card">
        <div class="today-top">
          ${dayRing(parts)}
          <div class="today-info">
            <div class="kpi"><span class="kpi-num">${st.count}</span><span class="kpi-unit">${ICON.flame}${st.count === 1 ? 'Tag' : 'Tage'} in Folge</span></div>
            <div class="small muted">${st.jokerAvailable ? 'Joker frei – ein Pausentag pro Woche ist okay.' : 'Joker diese Woche genutzt.'}</div>
            <div class="goal-line small">Wochenziel <b>${Math.min(wStats.activeDays, goal)}/${goal}</b>${goalReached ? ` · geschafft${wStats.activeDays > goal ? ` (+${wStats.activeDays - goal})` : ''}` : ''}
              <span class="goal-dots" aria-hidden="true">${Array.from({ length: goal }, (_, k) => `<i class="${k < wStats.activeDays ? 'on' : ''}"></i>`).join('')}</span></div>
          </div>
        </div>
        <div class="ring-legend">${parts.map((x) => `<span class="${x.on ? 'on' : ''}"><i style="--c:${x.color}"></i>${x.label}</span>`).join('')}</div>
        <div class="week" aria-label="Letzte 7 Tage">${week}</div>
      </section>
      ${checkinCard(p, today)}
      ${review ? `<div class="banner row spread"><span><b>Dein Wochenrückblick ist da</b><br><span class="small muted">Schau, was du letzte Woche geschafft hast.</span></span><button class="btn sm" id="review">Ansehen</button></div>` : ''}
      ${sugg === 'up' ? `<div class="banner"><b>Bereit für mehr?</b><p class="small">Die Challenges fallen dir zuletzt leicht. Möchtest du auf Level ${p.level + 1} (${esc(LEVELS[p.level].name)}) wechseln?${p.level + 1 === 6 ? ' Ab Level 6 kommen Sprünge und Intervalle dazu.' : ''}</p>
        <div class="row"><button class="btn sm" data-level="${p.level + 1}">Ja, Level ${p.level + 1}</button><button class="btn ghost sm" data-dismiss>Noch nicht</button></div></div>` : ''}
      ${sugg === 'down' ? `<div class="warn"><b>Etwas zu viel?</b><p class="small">Kein Problem – ein Schritt zurück ist auch ein Schritt. Auf Level ${p.level - 1} wechseln?</p>
        <div class="row"><button class="btn sm" data-level="${p.level - 1}">Ja, Level ${p.level - 1}</button><button class="btn ghost sm" data-dismiss>Nein, weiter so</button></div></div>` : ''}
      ${p.why && !anyToday ? `<section class="card why-card">${icoTile('heart', 'green')}<div><div class="eyebrow">Dein Warum</div><b>${esc(p.why)}</b></div></section>` : ''}
      ${slots.map(card).join('')}
      ${programCard(p, today)}
      <div class="bento">
        ${waterTile(p, today)}
        <a class="tile" href="#/fortschritt"><div class="tile-top"><span class="tile-label">Diese Woche</span>${icoTile('chart', 'violet')}</div>
          <div><div class="tile-num">${wStats.minutes}<small> Min</small></div><div class="small muted">${Math.min(wStats.activeDays, goal)} von ${goal} Tagen aktiv</div></div></a>
        <div class="tile habit wide${habitDone ? ' on' : ''}">
          <div class="tile-top"><span class="tile-label">Gewohnheit des Tages</span>
            ${habitDone ? '' : `<button type="button" class="link-btn" id="habit-swap" aria-label="Andere Gewohnheit vorschlagen">${ICON.swap}Andere</button>`}</div>
          <button type="button" class="row" id="habit" aria-pressed="${habitDone}" style="background:none;border:0;padding:0;text-align:left;cursor:pointer;color:inherit;font:inherit">
            <span class="hab-check" aria-hidden="true">${habitDone ? ICON.check : ''}</span>
            <span><span class="tile-text">${esc(habit.text)}</span><br><span class="small muted">${esc(habit.tip)}</span></span></button>
        </div>
        <a class="tile action" href="#/uebungen">${icoTile('zap', 'green')}<span>Schnell trainieren</span></a>
        <button type="button" class="tile action" id="extra">${icoTile('plus', 'orange')}<span>Bewegung eintragen</span></button>
      </div>
      ${familyCard(p)}
      <section class="card"><div class="card-head">${icoTile('bulb', 'orange')}<div class="eyebrow">Wusstest du?</div></div><p style="margin:0">${esc(tipOfDay(today))}</p></section>
      <p class="center small muted">Level ${p.level} · ${esc(L.name)} · Intensität ${Math.round(p.intensity * 100)} %</p>
    </div>`;

  $$('[data-fig]').forEach((el) => renderStatic(el, el.dataset.fig, 1, 76));
  $('#avatar').addEventListener('click', () => showProfiles(p));
  bindCheckin(p, today);
  $('#habit-swap')?.addEventListener('click', () => {
    swapHabit(p, today);
    store.save();
    renderToday(p);
    $('#habit-swap')?.focus();
  });
  $$('[data-start]').forEach((b) => b.addEventListener('click', () => startChallenge(p, b.dataset.start)));
  $$('[data-swap]').forEach((b) => b.addEventListener('click', () => showSwap(p, b.dataset.swap)));
  $$('[data-mark]').forEach((b) => b.addEventListener('click', () => markDone(p, b.dataset.mark)));
  $('#habit').addEventListener('click', () => {
    if (!p.habits[today]) { p.habits[today] = habit.id; haptic(); toast('Gut gemacht!'); } else delete p.habits[today];
    finishUpdate(p);
    renderToday(p);
  });
  $$('[data-water]').forEach((b) => b.addEventListener('click', () => {
    const n = Math.max(0, (p.water[today] || 0) + Number(b.dataset.water));
    p.water[today] = n;
    haptic(8);
    if (n === p.waterGoal && Number(b.dataset.water) > 0) { toast('Trinkziel erreicht!'); confetti({ count: 50 }); }
    finishUpdate(p);
    renderToday(p);
  }));
  $$('[data-level]').forEach((b) => b.addEventListener('click', () => {
    store.setLevel(p, Number(b.dataset.level));
    finishUpdate(p);
    toast(`Jetzt Level ${p.level}: ${LEVELS[p.level - 1].name}`);
    renderToday(p);
  }));
  $$('[data-dismiss]').forEach((b) => b.addEventListener('click', () => {
    p.levelSince = today; // Zähler neu starten, damit die Frage nicht sofort wiederkommt
    p.intensity = Math.min(p.intensity, 1.2);
    store.save();
    renderToday(p);
  }));
  $('#review')?.addEventListener('click', () => showReview(p, review));
  $('#prog-start')?.addEventListener('click', () => startProgramSession(p));
  $('#extra').addEventListener('click', () => extraActivity(p));
}

// ---------- Road to 5K (ab v0.14.0) ----------
const TYPE_SHORT = { rad: 'Rolle', gehen: 'Gehen', zuegig: 'Zügig', lauf: 'Lauf', kraft: 'Kraft', mobil: 'Mobil', regen: 'Locker', ruhe: 'Ruhe', wettkampf: 'Rennen' };
// Erledigt: Road-Einheit oder importierte Aktivität der geplanten Art (z. B. Zwift-Fahrt am Rad-Tag)
const roadDoneToday = (p, today, type) => p.sessions.filter((x) => x.date === today && !x.partial && (x.slot === road.ROAD_SLOT || ((x.slot === 'import' || x.slot === 'lauftimer') && type && (SPORT_TYPE[x.sport] === type || (type === 'zuegig' && x.sport === 'gehen')))));

/** Kopf: Phasenleiste (5 Abschnitte) und Countdown. Tippen öffnet Phase & Kriterien. */
function roadHead(p, today) {
  const ph = road.phaseOf(p);
  const left = road.daysToRace(p, today);
  const strip = road.PHASES.map((x) => `<i class="${x.n < ph.n ? 'past' : x.n === ph.n ? 'cur' : ''}"></i>`).join('');
  return `<button type="button" class="road-head" id="road-phase" aria-label="Phase ${ph.n} von 5: ${esc(ph.name)}. ${left > 0 ? `Noch ${left} Tage bis ${esc(p.road.raceName)}.` : ''} Phase und Kriterien öffnen">
    <span class="phase-strip" aria-hidden="true">${strip}</span>
    <span class="road-head-row">
      <span class="road-phase"><span class="road-phase-n">Phase ${ph.n} von 5</span><span class="road-phase-name">${esc(ph.name)}</span></span>
      <span class="road-count">${left > 0 ? `<b>${left}</b><span>Tage bis<br>${esc(p.road.raceName)}</span>` : left === 0 ? `<b>Heute</b><span>${esc(p.road.raceName)}</span>` : `<span>${esc(p.road.raceName)} ist vorbei</span>`}</span>
    </span></button>`;
}

function roadSessionCard(p, today) {
  const s = road.sessionFor(p, today);
  const T = road.TYPES[s.type];
  const done = roadDoneToday(p, today, s.type);
  const reasons = s.reasons.length ? `<ul class="road-reasons">${s.reasons.map((r) => `<li>${ICON.heart}<span>${esc(r)}</span></li>`).join('')}</ul>` : '';
  if (s.level === 'stop') {
    return `<section class="card road-today stop"><div class="slot-label">Heute</div><h2>Heute keine Belastung</h2>${reasons}<p class="small">${esc(s.advice)}</p>
      <p class="small muted" style="margin:0">Du musst nichts nachholen. Sobald es dir besser geht, macht der Plan einfach weiter.</p></section>`;
  }
  if (s.type === 'ruhe' || s.type === 'wettkampf') {
    const note = cal.coachNote(p, today);
    return `<section class="card road-today rest"><div class="slot-label">Heute</div><h2>${esc(T.title)}</h2><p class="muted" style="margin:0">${esc(s.type === 'wettkampf' ? `Heute ist ${p.road.raceName}. Locker einlaufen, ruhig starten, dein Tempo laufen – und genießen.` : T.desc)}</p>${reasons}
      ${note ? `<p class="small muted" style="margin:8px 0 0">${esc(note)}</p>` : ''}
      ${s.type === 'ruhe' && s.level === 'ok' && cal.statusOf(p, today) !== 'krank' && road.daysToRace(p, today) !== 1 ? '<button type="button" class="link-btn" id="road-alt" style="margin-top:8px">Lieber etwas Lockeres machen</button>' : ''}</section>`;
  }
  if (done.length) {
    const min = Math.max(1, Math.round(done.reduce((t, x) => t + x.durationSec, 0) / 60));
    return `<section class="card session compact"><span class="done-dot" aria-hidden="true">${ICON.check}</span>
      <div class="grow"><b>${esc(T.title)}</b><div class="small muted">Heute erledigt · ${min} Min</div></div>
      <button class="btn ghost sm" id="road-again">Nochmal</button></section>`;
  }
  const uniq = [...new Set(s.steps.map((x) => x.id))];
  const figId = (s.steps.find((x) => x.round && hasFigure(x.id)) || s.steps.find((x) => hasFigure(x.id) && !['bauchatmung', 'waden', 'marschsitzend', 'fussgelenke', 'langsamgehen'].includes(x.id)))?.id || s.steps[0].id;
  const canLong = ['rad', 'gehen', 'zuegig', 'lauf'].includes(s.type) && s.level === 'ok';
  const note = cal.coachNote(p, today);
  const tmin = p.cal?.time?.[today]?.min ?? null;
  return `<section class="card session hero road-today">
    <div class="session-top"><div class="grow">
      <div class="slot-label">${s.planned !== s.type ? `Heute angepasst · geplant war ${esc(road.TYPES[s.planned].title)}` : p.cal?.plan?.[today]?.type ? `Im Kalender geändert · laut Plan ${esc(road.TYPES[road.basePlannedType(p, today)].title)}` : 'Heute nach Plan'}</div>
      <h2>${esc(s.title)}</h2>
      <div class="meta">${s.minutes} Min · mit Auf- und Abwärmen</div></div>
      <div class="session-fig" data-fig="${figId}"></div></div>
    ${reasons}
    ${note ? `<p class="small muted" style="margin:0 0 8px">${esc(note)}</p>` : ''}
    <p class="ex-line">${s.info ? esc(s.info) : uniq.map((id) => esc(byId[id].name)).join(' · ')}</p>
    ${s.advice ? `<p class="small muted">${esc(s.advice)}</p>` : ''}
    <div class="field time-field"><span id="tp-l">Wie viel Zeit hast du heute?</span>
      <div class="seg-ctl mini time-pick" role="radiogroup" aria-labelledby="tp-l">${[[null, 'Plan'], ...road.TIME_CHOICES.map((m) => [m, `${m}′`])].map(([m, l]) => `<button type="button" role="radio" aria-checked="${tmin === m}" class="${tmin === m ? 'on' : ''}" data-tmin="${m ?? ''}" ${m ? `aria-label="${m} Minuten"` : ''}>${l}</button>`).join('')}</div>
      ${s.capped ? `<span class="small muted">Heute höchstens ${road.REDUCED_MAX_MIN} Minuten, weil die Einheit an dein Befinden angepasst ist.</span>` : s.wanted && s.wanted > 15 && s.type === 'lauf' ? '<span class="small muted">Mehr Zeit heißt mehr zügiges Gehen – der Laufanteil bleibt wie geplant.</span>' : ''}</div>
    <div class="session-foot"><button class="btn" id="road-start">${ICON.play}Training starten</button>
      <button type="button" class="link-btn" id="road-alt">Andere Einheit</button></div>
    ${canLong && road.longHint(p) && !tmin ? '<p class="small muted road-long-hint">Für 5 km bist du später rund 30–45 Minuten unterwegs. Ab dieser Phase hilft eine freiwillige längere Einheit pro Woche (Zeit oben wählen) – Pflicht ist sie nie.</p>' : ''}
  </section>`;
}

function roadWeek(p, today) {
  const w = road.weekPlan(p, today);
  return `<a class="road-week" href="#/kalender/woche" aria-label="Diese Woche – im Kalender öffnen">${w.map((d) => {
    const wd = fromKey(d.date).toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2);
    const label = `${formatDate(d.date, { weekday: 'long' })}: ${d.title}${d.done ? ', erledigt' : ''}`;
    return `<div class="rw-day${d.today ? ' today' : ''}${d.done ? ' done' : ''}${d.type === 'ruhe' ? ' off' : ''}" role="img" aria-label="${esc(label)}">
      <span class="rw-wd">${wd}</span><span class="rw-type">${TYPE_SHORT[d.type]}</span><span class="rw-mark" aria-hidden="true">${d.done ? ICON.check : ''}</span></div>`;
  }).join('')}</a>`;
}

function renderRoadToday(p) {
  const today = toKey();
  const hour = new Date().getHours();
  const greet = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Hallo' : 'Guten Abend';
  const habit = habitOfDay(today, p);
  const habitDone = !!p.habits[today];
  const chk = road.phaseCheck(p, today);
  const sb = road.stepBack(p, today);
  view.innerHTML = `
    <header class="greet"><div><div class="eyebrow">${fromKey(today).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      <h1>${greet}, ${esc(p.name)}</h1></div><button type="button" class="avatar" id="avatar" aria-label="Profil wechseln oder öffnen">${p.emoji || '🙂'}</button></header>
    <div class="stack">
      ${roadHead(p, today)}
      ${roadCheckinCard(p, today)}
      ${roadSessionCard(p, today)}
      ${roadWeek(p, today)}
      ${sb.suggest ? `<div class="warn"><b>Etwas viel zuletzt?</b><p class="small">${esc(sb.reason)} Schau dir an, ob ein Schritt zurück sinnvoll ist.</p><button class="btn sm" data-open-phase>Ansehen</button></div>`
        : chk.ready ? `<div class="banner"><b>Bereit für Phase ${chk.next}</b><p class="small">Alle Voraussetzungen sind erfüllt. Du entscheidest, wann du wechselst.</p><button class="btn sm" data-open-phase>Ansehen</button></div>` : ''}
      <div class="bento">
        ${waterTile(p, today)}
        <button type="button" class="tile" data-open-phase><div class="tile-top"><span class="tile-label">Nächste Phase</span>${icoTile('flag', 'violet')}</div>
          <div>${chk.next ? `<div class="tile-num">${chk.criteria.filter((c) => c.met).length}<small>/${chk.criteria.length}</small></div><div class="small muted">Voraussetzungen erfüllt</div>` : '<div class="tile-text">Letzte Phase</div><div class="small muted">Jetzt zählt der Wettkampftag</div>'}</div></button>
        <div class="tile habit wide${habitDone ? ' on' : ''}">
          <div class="tile-top"><span class="tile-label">Gewohnheit des Tages</span>
            ${habitDone ? '' : `<button type="button" class="link-btn" id="habit-swap" aria-label="Andere Gewohnheit vorschlagen">${ICON.swap}Andere</button>`}</div>
          <button type="button" class="row" id="habit" aria-pressed="${habitDone}" style="background:none;border:0;padding:0;text-align:left;cursor:pointer;color:inherit;font:inherit">
            <span class="hab-check" aria-hidden="true">${habitDone ? ICON.check : ''}</span>
            <span><span class="tile-text">${esc(habit.text)}</span><br><span class="small muted">${esc(habit.tip)}</span></span></button>
        </div>
        ${weightTileHTML(p)}
        ${foodTileHTML(p)}
        <button type="button" class="tile action" id="extra">${icoTile('plus', 'orange')}<span>Bewegung eintragen</span></button>
        <a class="tile action" href="#/uebungen">${icoTile('zap', 'green')}<span>Übungen ansehen</span></a>
      </div>
      ${familyCard(p)}
    </div>`;

  $('#t-weight').addEventListener('click', () => weightSheet(p, { finishUpdate, rerender: () => renderToday(store.activeProfile()) }));
  $$('[data-fig]').forEach((el) => renderStatic(el, el.dataset.fig, 1, 76));
  $('#avatar').addEventListener('click', () => showProfiles(p));
  bindRoadCheckin(p, today);
  $('#road-phase').addEventListener('click', () => showPhase(p));
  $$('[data-open-phase]').forEach((b) => b.addEventListener('click', () => showPhase(p)));
  $('#road-start')?.addEventListener('click', () => startRoadSession(p));
  $$('.time-pick [data-tmin]').forEach((b) => b.addEventListener('click', () => { cal.setTime(p, today, Number(b.dataset.tmin) || null); finishUpdate(p); renderToday(p); }));
  $('#road-alt')?.addEventListener('click', () => openAlternatives(p, { finishUpdate, rerender: () => renderToday(store.activeProfile()) }, today));
  $('#road-again')?.addEventListener('click', () => startRoadSession(p));
  $('#habit-swap')?.addEventListener('click', () => { swapHabit(p, today); store.save(); renderToday(p); $('#habit-swap')?.focus(); });
  $('#habit').addEventListener('click', () => {
    if (!p.habits[today]) { p.habits[today] = habit.id; haptic(); toast('Gut gemacht!'); } else delete p.habits[today];
    finishUpdate(p);
    renderToday(p);
  });
  $$('[data-water]').forEach((b) => b.addEventListener('click', () => {
    const n = Math.max(0, (p.water[today] || 0) + Number(b.dataset.water));
    p.water[today] = n;
    haptic(8);
    if (n === p.waterGoal && Number(b.dataset.water) > 0) toast('Trinkziel erreicht!');
    finishUpdate(p);
    renderToday(p);
  }));
  $('#extra').addEventListener('click', () => extraActivity(p));
}

function startRoadSession(p, { long = false } = {}) {
  const today = toKey();
  const c = road.sessionFor(p, today, { long });
  if (!c.steps.length) { renderToday(p); return; }
  runPlayer(c, store.getState().settings, (res) => {
    if (!res) return;
    recordDone(p, res);
    addSession(p, {
      date: today, slot: road.ROAD_SLOT, ...(res.partial ? { partial: true } : {}), feedback: res.partial ? 'passt' : res.feedback,
      durationSec: res.durationSec, title: c.title, type: c.type, phase: c.phase, cats: catSeconds(c, res.durationSec),
      // Plan (Rolle: Abschnitte mit %FTP) bzw. Gehen/Laufen für die Auswertung (ab v0.21.0)
      ...(c.type === 'rad' && c.steps.some((x) => x.pct) ? { plan: road.planParts(c.steps) } : {}), ...(c.type === 'lauf' && walkRunOf(res.done) ? { walkRun: walkRunOf(res.done) } : {}),
      ...(c.level !== 'ok' || c.type !== c.planned || c.wanted ? { adjusted: true } : {}), ...(res.issue ? { issue: true } : {}), ...(res.rated ? { rated: res.rated } : {}),
      ...(c.readiness != null ? { readiness: c.readiness } : {}), ...(res.hurt?.length ? { hurt: res.hurt } : {}),
    });
    finishUpdate(p);
    renderToday(p);
    if (res.issue) toast('Notiert: Beschwerden. Die nächste Einheit wird vorsichtiger. Wo genau? Trag es in der Beschwerdekarte ein.', 8000, { label: 'Eintragen', fn: () => { location.hash = '#/tagebuch/beschwerden'; } });
    else if (res.hurt?.length) toast(`Gespeichert. ${res.hurt.map((id) => byId[id].name).join(', ')} hast du wegen Beschwerden weggelassen – trag das morgen im Check ein, falls es noch zwickt.`, 5000);
    else if (res.partial) toast('Gespeichert. Nachholen musst du nichts – morgen geht es nach Plan weiter.', 3800);
    else feedbackToast(res.feedback);
  }, playerOpts(p, { allowPartial: true }));
}

/** Phase, Ziel, Begründung und Kriterien für die nächste Phase. */
function showPhase(p) {
  const today = toKey();
  const ph = road.phaseOf(p);
  const chk = road.phaseCheck(p, today);
  const sb = road.stepBack(p, today);
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Phase ${ph.n}: ${esc(ph.name)}</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <ol class="phase-list" aria-label="Alle Phasen">${road.PHASES.map((x) => `<li class="${x.n === ph.n ? 'cur' : x.n < ph.n ? 'past' : ''}"${x.n === ph.n ? ' aria-current="step"' : ''}><b>${esc(x.name)}</b><span>${esc(x.de)}</span></li>`).join('')}</ol>
    <p><b>${esc(ph.goal)}</b></p>
    <ul class="points">${ph.focus.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
    <p class="small muted">${esc(road.phaseWhy(p, today))}</p>
    ${chk.next ? `<h3 style="margin-top:20px">Voraussetzungen für Phase ${chk.next}</h3>
      <p class="small muted">Sind alle erfüllt, schlägt Aufwind den Wechsel vor. Dein Körpergewicht zählt dabei bewusst nicht – entscheidend sind Regelmäßigkeit, Beschwerdefreiheit und Belastbarkeit.</p>
      <ul class="criteria">${chk.criteria.map((c) => `<li class="${c.met ? 'met' : ''}"><span class="crit-mark" aria-hidden="true">${c.met ? ICON.check : ''}</span>
        <span class="grow"><b>${esc(c.label)}</b><br><span class="small muted">${c.met ? 'erfüllt · ' : 'offen · '}${esc(c.detail)}</span></span>
        ${c.test ? `<button class="btn soft sm" data-test="${c.test}">Eintragen</button>` : ''}</li>`).join('')}</ul>`
      : '<p>Das ist die letzte Phase. Jetzt zählen Erholung, Tempogefühl und ein guter Wettkampftag.</p>'}
    ${chk.ready ? `<button class="btn block" id="ph-next" style="margin-top:12px">In Phase ${chk.next} wechseln</button>` : ''}
    ${sb.suggest ? `<div class="warn" style="margin-top:16px"><b>${ph.n > 1 ? 'Ein Schritt zurück?' : 'Pause und abklären'}</b><p class="small">${esc(sb.reason)} ${ph.n > 1 ? 'Ein Schritt zurück ist kein Rückschlag, sondern schützt den Weg zu den 5 km.' : 'Gönn dir Ruhe. Wenn die Beschwerden bleiben, lass sie ärztlich oder physiotherapeutisch abklären.'}</p>
      ${ph.n > 1 ? `<button class="btn sm" id="ph-back">Zurück zu Phase ${ph.n - 1}</button>` : ''}</div>` : ''}
    <details style="margin-top:16px"><summary>Phase selbst festlegen</summary>
      <p class="small muted">Nur wenn du sicher bist – zum Beispiel nach Rücksprache mit Arzt oder Physiotherapie.</p>
      <div class="chips-select" role="radiogroup" aria-label="Phase">${road.PHASES.map((x) => `<button type="button" role="radio" aria-checked="${x.n === ph.n}" class="${x.n === ph.n ? 'selected' : ''}" data-setphase="${x.n}">${x.n} · ${esc(x.name)}</button>`).join('')}</div></details>`);
  const changed = (msg) => { finishUpdate(p); closeSheet(); renderToday(p); toast(msg, 3500); };
  $$('[data-test]', sheet).forEach((b) => b.addEventListener('click', () => showTest(p, b.dataset.test)));
  $('#ph-next', sheet)?.addEventListener('click', () => {
    road.setPhase(p, chk.next, today, 'Alle Voraussetzungen erfüllt');
    confetti({ count: 140 });
    changed(`Phase ${chk.next}: ${road.PHASES[chk.next - 1].name}`);
  });
  $('#ph-back', sheet)?.addEventListener('click', () => { road.setPhase(p, ph.n - 1, today, `Schritt zurück: ${sb.reason}`); changed(`Zurück in Phase ${ph.n - 1}. Gut auf dich gehört.`); });
  $$('[data-setphase]', sheet).forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.dataset.setphase);
    if (n === ph.n) return;
    road.setPhase(p, n, today, 'Selbst festgelegt');
    changed(`Phase ${n} festgelegt`);
  }));
}

function showTest(p, type) {
  const t = road.TESTS[type];
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">${esc(t.label)}</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p>${esc(t.hint)}</p>
    <p class="small muted">Nur testen, wenn du dich heute gut fühlst und aufgewärmt bist. Bei Schmerzen sofort aufhören – dann zählt der Test als „noch nicht“.</p>
    ${t.bool ? `<div class="feedback"><button class="btn" data-tv="1">Geschafft, ohne Beschwerden</button><button class="btn soft" data-tv="0">Noch nicht</button></div>`
      : `<label class="field"><span>Ergebnis in ${esc(t.unit === 's' ? 'Sekunden' : 'Wiederholungen')}</span><input type="number" inputmode="numeric" min="0" max="600" id="tv"></label>
        <button class="btn block" id="tv-save" style="margin-top:12px">Test speichern</button>`}`);
  const save = (v) => {
    if (!Number.isFinite(v) || v < 0) { toast('Bitte eine Zahl eintragen.'); return; }
    road.addTest(p, type, v, toKey());
    finishUpdate(p);
    toast('Test gespeichert');
    showPhase(p);
  };
  $$('[data-tv]', sheet).forEach((b) => b.addEventListener('click', () => save(Number(b.dataset.tv))));
  $('#tv-save', sheet)?.addEventListener('click', () => save(Number(String($('#tv', sheet).value).replace(',', '.'))));
}

/** Road to 5K einrichten oder bearbeiten. Alle Angaben bleiben änderbar. */
function showRoadSetup(p) {
  const r = p.road;
  const lastW = p.logs.weight.at(-1)?.value ?? p.answers?.weightKg ?? '';
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">${r ? 'Road to 5K bearbeiten' : 'Road to 5K starten'}</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="muted small">Täglich höchstens 15 Minuten, angepasst an dein Befinden. Erst Fundament und Kraft, dann der kontrollierte Einstieg ins Laufen.</p>
    <div class="stack">
      <label class="field"><span>Dein Lauf</span><input type="text" id="rs-name" maxlength="60" value="${esc(r?.raceName || '5-km-Staffellauf')}"></label>
      <label class="field"><span>Datum</span><input type="date" id="rs-date" value="${esc(r?.raceDate || road.DEFAULT_RACE)}"></label>
      <div class="grid2">
        <label class="field"><span>Alter</span><input type="number" inputmode="numeric" id="rs-age" min="10" max="100" value="${p.answers?.age ?? ''}"></label>
        <label class="field"><span>Größe in cm</span><input type="number" inputmode="numeric" id="rs-height" min="100" max="230" value="${p.answers?.heightCm ?? ''}"></label>
        <label class="field"><span>Gewicht heute in kg</span><input type="number" inputmode="decimal" step="0.1" id="rs-weight" value="${lastW}"></label>
        <label class="field"><span>Zielgewicht (optional)</span><input type="number" inputmode="decimal" step="0.1" id="rs-target" value="${p.body?.target ?? r?.targetWeight ?? ''}"></label>
      </div>
      <div class="field"><span>Vorgeschichte</span>
        <label class="check"><input type="checkbox" id="rs-back" ${r?.conditions?.back ? 'checked' : ''}><span>Rückenprobleme, z. B. Bandscheibenvorfall<br><span class="small muted">Rumpfübungen ohne Beugen und Drehen der Lendenwirbelsäule.</span></span></label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="rs-calf" ${r?.conditions?.calf ? 'checked' : ''}><span>Frühere Wadenverletzung<br><span class="small muted">Die Wade wird stufenweise aufgebaut, Laufen erst nach Belastungstests.</span></span></label>
      </div>
      <label class="field"><span>Notizen (optional)</span><textarea id="rs-notes" maxlength="300" placeholder="z. B. Bandscheibenvorfall L4/L5, Wade beim Staffellauf 2026">${esc(r?.conditions?.notes || '')}</textarea></label>
      <div class="field"><span>Ausstattung</span>
        <label class="check"><input type="checkbox" id="rs-rolle" ${!r || r.gear?.rolle ? 'checked' : ''}><span>Rollentrainer</span></label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="rs-smart" ${!r || r.gear?.smart !== false ? 'checked' : ''}><span>Smarttrainer mit Wattanzeige</span></label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="rs-kh" ${(p.equipment || []).includes('kurzhantel') ? 'checked' : ''}><span>Kurzhantel</span></label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="rs-band" ${(p.equipment || []).includes('band') ? 'checked' : ''}><span>Widerstandsband</span></label>
      </div>
      <label class="field"><span>FTP in Watt (optional)</span><input type="number" inputmode="numeric" id="rs-ftp" min="50" max="600" value="${r?.gear?.ftp ?? ''}" placeholder="z. B. aus Zwift">
        <span class="small muted" style="display:block;margin-top:6px">Mit FTP bekommst du auf der Rolle Wattbereiche, ohne FTP eine Anstrengung von 1 bis 10. Zwift schätzt die FTP nach ein paar Fahrten oder per Ramp-Test.</span></label>
      ${r ? '' : `<label class="field"><span>Start in Phase</span><select id="rs-phase">${road.PHASES.map((x) => `<option value="${x.n}">${x.n} · ${esc(x.name)}</option>`).join('')}</select>
        <span class="small muted" style="display:block;margin-top:6px">Empfohlen ist Phase 1. Eine spätere Phase nur, wenn du ihre Voraussetzungen schon sicher erfüllst.</span></label>`}
      <div class="warn small">Aufwind ersetzt keine ärztliche Beratung und gibt keine medizinische Trainingsfreigabe. Mit Bandscheiben-Vorgeschichte oder nach Verletzungen den Start bitte ärztlich oder physiotherapeutisch abklären.</div>
      <button class="btn block" id="rs-save">${r ? 'Speichern' : 'Los geht’s'}</button>
    </div>`);
  $('#rs-save', sheet).addEventListener('click', () => {
    const val = (id) => $(id, sheet).value.trim();
    const num = (id) => (val(id) === '' ? null : Number(val(id).replace(',', '.')));
    const raceDate = val('#rs-date');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raceDate)) { toast('Bitte ein Datum für den Lauf wählen.'); return; }
    const today = toKey();
    const data = {
      raceDate, raceName: val('#rs-name') || '5-km-Lauf', targetWeight: num('#rs-target'),
      rolle: $('#rs-rolle', sheet).checked, smart: $('#rs-smart', sheet).checked, ftp: num('#rs-ftp'), back: $('#rs-back', sheet).checked, calf: $('#rs-calf', sheet).checked, notes: val('#rs-notes'),
    };
    if (!r) p.road = road.newRoad({ date: today, phase: Number(val('#rs-phase') || 1), ...data });
    else {
      Object.assign(r, { active: true, raceDate: data.raceDate, raceName: data.raceName, targetWeight: data.targetWeight, updatedAt: today });
      r.gear = { ...(r.gear || {}), rolle: data.rolle, smart: data.smart, ftp: data.ftp };
      r.conditions = { back: data.back, calf: data.calf, notes: data.notes };
    }
    p.body.target = data.targetWeight ?? p.body.target; // ein Zielgewicht für Road to 5K und Körper
    const eq = new Set(p.equipment || []);
    for (const [id, key] of [['#rs-kh', 'kurzhantel'], ['#rs-band', 'band']]) $(id, sheet).checked ? eq.add(key) : eq.delete(key);
    p.equipment = [...eq];
    p.answers = { ...(p.answers || {}), age: num('#rs-age') ?? p.answers?.age, heightCm: num('#rs-height') ?? p.answers?.heightCm };
    const w = num('#rs-weight');
    if (w && w !== Number(lastW)) addLogEntry(p, 'weight', w, today, { src: 'manual' });
    finishUpdate(p);
    closeSheet();
    toast(r ? 'Gespeichert' : 'Road to 5K läuft – heute geht es los.', 3500);
    location.hash = '#/heute';
    route();
  });
}

function roadProfileHTML(p) {
  const r = p.road;
  if (!r?.active) {
    return `<section class="card stack"><h2>Road to 5K</h2>
      <p class="small muted" style="margin:0">Dein persönlicher Weg zu einem 5-km-Lauf: täglich höchstens 15 Minuten, fünf Phasen vom Fundament bis zum Wettkampf, angepasst an dein Befinden. Die Challenges morgens und abends pausieren in dieser Zeit.</p>
      <button class="btn" id="road-setup">${r ? 'Road to 5K wieder aufnehmen' : 'Road to 5K starten'}</button></section>`;
  }
  const ph = road.phaseOf(p);
  return `<section class="card stack"><h2>Road to 5K</h2>
    <p style="margin:0"><b>Phase ${ph.n} · ${esc(ph.name)}</b><br><span class="small muted">${esc(r.raceName)} am ${formatDate(r.raceDate, { day: 'numeric', month: 'long', year: 'numeric' })}</span></p>
    <div class="row wrap"><button class="btn soft sm" id="road-setup">Angaben bearbeiten</button><button class="btn ghost sm" id="road-end">Modus beenden</button></div>
    <p class="small muted" style="margin:0">Beenden behält alle Daten. Du kannst jederzeit weitermachen.</p></section>`;
}

function bindRoadProfile(p) {
  $('#road-setup')?.addEventListener('click', () => showRoadSetup(p));
  $('#road-end')?.addEventListener('click', () => {
    p.road.active = false;
    p.road.updatedAt = toKey();
    finishUpdate(p);
    renderProfile(p);
    toast('Road to 5K pausiert – die Challenges sind zurück.');
  });
}

// ---------- Readiness-Check (Road to 5K) ----------
let readyEdit = false;
const READY_DEFAULT = { sleep: 3, energy: 3, legs: 3, stress: 3, motivation: 3, wellbeing: 3, back: 0, calf: 0, other: [] };

function roadCheckinCard(p, today) {
  const ci = checkinOf(p, today);
  const rd = road.readiness(ci);
  if (ci && !ci.skipped && !readyEdit) {
    const score = rd ? rd.score : null;
    const sub = rd ? (rd.factors.length ? rd.factors.map((f) => f.label).join(' · ') : 'Nichts Auffälliges angegeben') : 'Kurz-Befinden';
    const a = road.ampel(ci);
    return `<section class="card ready-mini">
      <div class="row">${score != null ? `<div class="ready-score${score < road.READY_REGEN ? ' low' : score < road.READY_LIGHT ? ' mid' : ''}" aria-hidden="true">${score}</div>` : icoTile('heart', 'green')}
        <div class="grow"><div class="eyebrow">Tagesform heute${score != null ? ` · Index ${score} von 100` : ''}</div><b>${esc(sub)}</b>
          <div class="small"><span class="ampel a-${a}">Ampel: ${road.AMPEL_LABEL[a]}</span> <span class="muted">· eigene Angaben, keine medizinische Freigabe</span></div></div>
        <button type="button" class="link-btn" id="rd-edit">Ändern</button></div></section>`;
  }
  const v = rd ? { sleep: ci.sleep, energy: ci.energy, legs: ci.legs, stress: ci.stress, motivation: ci.motivation || 3, wellbeing: ci.wellbeing || 3, sleepH: ci.sleepH, back: ci.back, calf: ci.calf, other: (ci.pain || []).filter((r) => road.OTHER_REGIONS.includes(r)) } : { ...READY_DEFAULT };
  const pain = (key) => key === 'back' || key === 'calf';
  const row = (key) => {
    const def = road.READINESS[key];
    const opts = Object.entries(def.opts).sort((a, b) => (pain(key) ? a[0] - b[0] : b[0] - a[0]));
    return `<div class="ready-row"><span class="ready-label" id="rl-${key}">${def.label}</span>
      <div class="seg" role="radiogroup" aria-labelledby="rl-${key}" data-rkey="${key}">${opts.map(([k, l]) => {
        const on = Number(k) === v[key];
        const bad = pain(key) ? k === '2' : k === '1';
        return `<button type="button" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}${bad ? ' bad' : ''}" data-v="${k}">${l}</button>`;
      }).join('')}</div></div>`;
  };
  return `<section class="card ready" id="ready">
    <div class="ready-head"><h3>Wie bist du heute drauf?</h3><span class="small muted">Vorausgewählt ist „alles gut“ – nur ändern, was nicht passt.${ci && !ci.skipped ? '' : ' Bis du speicherst, ist die Ampel <b>unbekannt</b>.'}</span></div>
    ${['sleep'].map(row).join('')}
    <div class="ready-row"><label class="ready-label" for="rd-sleeph">Schlafdauer</label>
      <div class="sleep-range"><input type="range" id="rd-sleeph" min="3" max="11" step="0.5" value="${v.sleepH || 7}" ${v.sleepH ? 'data-set="1"' : ''} aria-describedby="rd-sleeph-v"><output id="rd-sleeph-v">${v.sleepH ? `${String(v.sleepH).replace('.', ',')} h` : 'nicht angegeben'}</output></div></div>
    ${['energy', 'motivation', 'legs', 'stress', 'wellbeing', 'back', 'calf'].map(row).join('')}
    <div class="ready-row"><span class="ready-label">Sonst noch?</span>
      <div class="chips-select" role="group" aria-label="Weitere Beschwerden" data-rother>${road.OTHER_REGIONS.map((r) => `<button type="button" aria-pressed="${v.other.includes(r)}" class="${v.other.includes(r) ? 'selected' : ''}" data-v="${r}">${PAIN_LABELS[r]}</button>`).join('')}</div></div>
    <p class="small muted ready-note">„Stark / zunehmend“ bei Rücken oder Wade heißt: heute keine Belastung. Die App stellt keine Diagnose.</p>
    <div class="row" style="margin-top:4px">${ci && !ci.skipped ? '<button type="button" class="btn ghost" id="rd-cancel">Abbrechen</button>' : '<button type="button" class="btn ghost" id="rd-skip">Später</button>'}<button type="button" class="btn grow" id="rd-save">Speichern</button></div>
  </section>`;
}

function bindRoadCheckin(p, today) {
  $('#rd-edit')?.addEventListener('click', () => { readyEdit = true; renderToday(p); $('#ready .seg button.on')?.focus(); });
  const card = $('#ready');
  if (!card) return;
  $$('.seg [data-v]', card).forEach((b) => b.addEventListener('click', () => {
    $$('[data-v]', b.parentElement).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
    haptic(5);
  }));
  $('#rd-sleeph', card)?.addEventListener('input', (e) => { e.target.dataset.set = '1'; $('#rd-sleeph-v', card).textContent = `${String(e.target.value).replace('.', ',')} h`; });
  $$('[data-rother] [data-v]', card).forEach((b) => b.addEventListener('click', () => {
    b.classList.toggle('selected');
    b.setAttribute('aria-pressed', String(b.classList.contains('selected')));
  }));
  $('#rd-save', card).addEventListener('click', () => {
    const val = (k) => Number($(`[data-rkey="${k}"] .on`, card)?.dataset.v ?? READY_DEFAULT[k]);
    const sh = $('#rd-sleeph', card);
    const v = {
      sleep: val('sleep'), energy: val('energy'), legs: val('legs'), stress: val('stress'), motivation: val('motivation'), wellbeing: val('wellbeing'), back: val('back'), calf: val('calf'),
      sleepH: sh?.dataset.set ? Number(sh.value) : null,
      other: $$('[data-rother] .selected', card).map((b) => b.dataset.v),
    };
    p.checkins[today] = road.readinessCheckin(v);
    readyEdit = false;
    store.save();
    renderToday(p);
    const s = road.sessionFor(p, today);
    toast(s.level === 'stop' || s.level === 'rest' ? 'Danke. Heute keine Belastung – gute Besserung.' : s.level === 'reduce' ? 'Danke – die Einheit ist angepasst.' : 'Alles klar – heute nach Plan.', 3200);
  });
  $('#rd-skip', card)?.addEventListener('click', () => { p.checkins[today] = { skipped: true, at: new Date().toISOString() }; store.save(); renderToday(p); });
  $('#rd-cancel', card)?.addEventListener('click', () => { readyEdit = false; renderToday(p); });
}

// ---------- Befinden ----------
const ENERGY = { 1: 'Wenig', 2: 'Normal', 3: 'Viel' };
const MOOD = { 1: 'Mies', 2: 'Okay', 3: 'Gut' };
let checkinEdit = false;

function checkinCard(p, today) {
  const ci = checkinOf(p, today);
  if (!ci && !checkinEdit) {
    return `<section class="card mood-bar" id="mood-bar"><div class="q">Wie fit fühlst du dich heute?<small>Ein Tipp – wir passen die Übungen an.</small></div>
      <div class="opts" role="group" aria-label="Energie heute">
        <button type="button" data-energy="1" aria-label="Wenig Energie" title="Wenig Energie">😴</button>
        <button type="button" data-energy="2" aria-label="Normal" title="Normal">🙂</button>
        <button type="button" data-energy="3" aria-label="Viel Energie" title="Viel Energie">💪</button>
        <button type="button" class="more" id="ci-more" aria-label="Mehr angeben (Stimmung, Beschwerden)" title="Mehr angeben">${ICON.sliders}</button>
      </div></section>`;
  }
  if (ci && !checkinEdit) {
    if (ci.skipped) return `<button type="button" class="card row link-card checkin-mini" id="ci-edit">${icoTile('heart', 'green')}<span class="grow">Wie geht's dir heute? <span class="muted">Eintragen</span></span><span class="chev">${ICON.chevron}</span></button>`;
    const parts = [`Energie ${ENERGY[ci.energy].toLowerCase()}`, `Stimmung ${MOOD[ci.mood].toLowerCase()}`, ...(ci.pain || []).map((r) => PAIN_LABELS[r])];
    return `<section class="card checkin-mini">
      <div class="row">${icoTile('heart', 'green')}<div class="grow"><div class="eyebrow">Befinden heute</div><b>${esc(parts.join(' · '))}</b></div><button type="button" class="link-btn" id="ci-edit">Ändern</button></div>
      ${ci.pain?.length ? '<p class="small muted" style="margin:8px 0 0">Die Übungen schonen das heute. Bei starken, neuen oder zunehmenden Schmerzen: Pause machen und ärztlich abklären.</p>' : ''}
    </section>`;
  }
  const cur = ci && !ci.skipped ? ci : { energy: 2, mood: 2, pain: [] };
  const group = (key, map, val) => `<div class="chips-select" role="radiogroup" data-group="${key}">${Object.entries(map).map(([k, l]) => `<button type="button" role="radio" aria-checked="${Number(k) === val}" class="${Number(k) === val ? 'selected' : ''}" data-v="${k}">${l}</button>`).join('')}</div>`;
  return `<section class="card checkin" id="checkin">
    <div class="card-head">${icoTile('heart', 'green')}<div class="grow"><h3>Wie geht's dir heute?</h3><span class="small muted">Dann passen wir die Übungen an.</span></div></div>
    <div class="field"><span>Energie</span>${group('energy', ENERGY, cur.energy)}</div>
    <div class="field"><span>Stimmung</span>${group('mood', MOOD, cur.mood)}</div>
    <div class="field"><span>Beschwerden heute?</span><div class="chips-select" role="group" data-group="pain">${Object.entries(PAIN_LABELS).map(([k, l]) => `<button type="button" aria-pressed="${cur.pain.includes(k)}" class="${cur.pain.includes(k) ? 'selected' : ''}" data-v="${k}">${l}</button>`).join('')}</div></div>
    <div class="row" style="margin-top:4px"><button type="button" class="btn ghost" id="ci-skip">${ci ? 'Abbrechen' : 'Überspringen'}</button><button type="button" class="btn grow" id="ci-save">Speichern</button></div>
  </section>`;
}

function bindCheckin(p, today) {
  $('#ci-edit')?.addEventListener('click', () => { checkinEdit = true; renderToday(p); $('#checkin [data-v]')?.focus(); });
  $('#ci-more')?.addEventListener('click', () => { checkinEdit = true; renderToday(p); $('#checkin [data-v]')?.focus(); });
  $$('#mood-bar [data-energy]').forEach((b) => b.addEventListener('click', () => {
    const energy = Number(b.dataset.energy);
    p.checkins[today] = { energy, mood: 2, pain: [], at: new Date().toISOString() };
    haptic(8);
    store.save();
    renderToday(p);
    toast(energy === 1 ? 'Danke – heute etwas leichter. Jede Bewegung zählt.' : energy === 3 ? 'Stark – dann gib heute Gas!' : 'Danke! Viel Spaß heute.', 3000);
  }));
  const card = $('#checkin');
  if (!card) return;
  $$('[data-group="energy"] [data-v], [data-group="mood"] [data-v]', card).forEach((b) => b.addEventListener('click', () => {
    $$('[data-v]', b.parentElement).forEach((x) => { x.classList.toggle('selected', x === b); x.setAttribute('aria-checked', String(x === b)); });
  }));
  $$('[data-group="pain"] [data-v]', card).forEach((b) => b.addEventListener('click', () => {
    b.classList.toggle('selected');
    b.setAttribute('aria-pressed', String(b.classList.contains('selected')));
  }));
  const val = (g) => Number($(`[data-group="${g}"] .selected`, card)?.dataset.v || 2);
  $('#ci-save', card).addEventListener('click', () => {
    const pain = $$('[data-group="pain"] .selected', card).map((b) => b.dataset.v);
    p.checkins[today] = { energy: val('energy'), mood: val('mood'), pain, at: new Date().toISOString() };
    checkinEdit = false;
    store.save();
    renderToday(p);
    toast(pain.length ? `Danke – heute schonen wir ${pain.map((r) => PAIN_LABELS[r]).join(', ')}.` : val('energy') === 1 ? 'Danke – heute etwas leichter. Jede Bewegung zählt.' : 'Danke! Viel Spaß heute.', 3500);
  });
  $('#ci-skip', card).addEventListener('click', () => {
    if (!checkinOf(p, today)) { p.checkins[today] = { skipped: true, at: new Date().toISOString() }; store.save(); }
    checkinEdit = false;
    renderToday(p);
  });
}

/** Tagesring: vier Segmente (Morgen, Abend, Gewohnheit, Trinken). */
function dayRing(parts) {
  const r = 47, c = 2 * Math.PI * r, gap = 9, seg = c / parts.length - gap;
  const done = parts.filter((x) => x.on).length;
  const arcs = parts.map((x, i) => {
    const off = -(i * (c / parts.length));
    return `<circle class="seg-bg" cx="56" cy="56" r="${r}" stroke-dasharray="${seg} ${c - seg}" stroke-dashoffset="${off}"/>
      ${x.on ? `<circle class="seg-on" cx="56" cy="56" r="${r}" stroke="${x.color}" stroke-dasharray="${seg} ${c - seg}" stroke-dashoffset="${off}"/>` : ''}`;
  }).join('');
  return `<div class="day-ring" role="img" aria-label="Heute ${done} von ${parts.length} erledigt: ${parts.map((x) => `${x.label} ${x.on ? 'erledigt' : 'offen'}`).join(', ')}">
    <svg viewBox="0 0 112 112">${arcs}</svg><div class="center"><b>${done}/${parts.length}</b><span class="small muted">heute</span></div></div>`;
}

function programCard(p, today) {
  const st = programState(p.program);
  if (!st) {
    return `<a class="card row link-card" href="#/uebungen">${icoTile('flag', 'violet')}
      <span class="grow"><b>Programme entdecken</b><br><span class="small muted">Mit einem 6–8-Wochen-Plan ein klares Ziel erreichen – ${p.level >= 6 ? 'z. B. 15 Burpees und 90 s Stütz im Athletik-Zirkel.' : p.level >= 4 ? 'z. B. 20 saubere Liegestütze.' : 'z. B. 30 Minuten am Stück gehen.'}</span></span><span class="chev">${ICON.chevron}</span></a>`;
  }
  const doneToday = p.sessions.some((s) => s.date === today && s.slot === 'program');
  const next = programSession(p.program);
  return `<section class="card prog-card">
    <div class="card-head">${icoTile('flag', 'green')}<div><div class="eyebrow">Programm · ${esc(st.prog.goal)}</div><h3>${esc(st.prog.name)}</h3>
      <div class="small muted">Woche ${st.week} von ${st.prog.weeks} · Einheit ${st.session} von 3</div></div></div>
    <div class="bar" style="margin:10px 0"><i style="width:${st.pct}%"></i></div>
    ${doneToday
      ? '<p class="small muted" style="margin:0">Heute erledigt. Gönn dir bis zur nächsten Einheit einen Tag Pause – Erholung gehört zum Plan.</p>'
      : `<div class="row spread"><span class="muted">ca. ${next.minutes} Min</span><button class="btn" id="prog-start">Starten</button></div>`}
  </section>`;
}

function waterTile(p, today) {
  const n = p.water[today] || 0;
  const goal = p.waterGoal;
  return `<div class="tile water"><div class="tile-top"><span class="tile-label">Trinken</span>${icoTile('drop', 'blue')}</div>
    <div class="tile-row"><div class="tile-num">${n}<small>/${goal}</small></div>
      <span class="row" style="gap:6px">${n > 0 ? `<button class="icon-btn" data-water="-1" aria-label="Ein Glas weniger">${ICON.minus}</button>` : ''}
      <button class="icon-btn primary" data-water="1" aria-label="Ein Glas mehr (jetzt ${n} von ${goal})">${ICON.plus}</button></span></div>
    <div class="mini-bar" aria-hidden="true"><i style="width:${Math.min(100, (n / goal) * 100)}%"></i></div></div>`;
}

function familyCard() {
  const s = store.getState();
  if (s.profiles.length < 2) return '';
  const goal = s.settings.familyGoal || defaultFamilyGoal(s.profiles.length);
  const f = familyProgress(s.profiles, goal);
  const max = Math.max(1, ...f.members.map((m) => m.minutes));
  return `<section class="card">
    <div class="row">${icoTile('users', 'orange')}<div><div class="eyebrow">Familien-Challenge</div><b>${f.total} von ${f.goal} Min</b></div></div>
    <div class="bar" style="margin:8px 0"><i style="width:${f.pct}%"></i></div>
    ${f.members.map((m) => `<div class="member"><span>${m.emoji}</span><div><div class="small">${esc(m.name)}</div>
      <div class="bar" style="height:8px"><i style="width:${(m.minutes / max) * 100}%;opacity:.7"></i></div></div><span class="small">${m.minutes} Min</span></div>`).join('')}
    <p class="small muted" style="margin:8px 0 0">${f.pct >= 100 ? 'Geschafft – gemeinsam stark!' : 'Gemeinsames Ziel bis Sonntag. Jede Minute von jedem zählt.'}</p>
  </section>`;
}

/** Sekunden je Kategorie einer Einheit, skaliert auf die tatsächliche Dauer. */
function catSeconds(c, durationSec) {
  const cats = {};
  let planned = 0;
  for (const s of c.steps) {
    const sec = exerciseSeconds(s);
    cats[byId[s.id].cat] = (cats[byId[s.id].cat] || 0) + sec;
    planned += sec;
  }
  const f = planned ? Math.min(1.5, durationSec / planned) : 1;
  for (const k of Object.keys(cats)) cats[k] = Math.round(cats[k] * f);
  return cats;
}

function feedbackToast(fb) {
  toast(fb === 'schwer' ? 'Danke! Beim nächsten Mal wird es etwas sanfter. 💚' : fb === 'leicht' ? 'Notiert – nächstes Mal legen wir etwas drauf! 💪' : 'Super! Weiter so. ✨');
}

/** Geschaffte Sätze in den Übungsverlauf schreiben und neue Bestwerte feiern. */
function recordDone(p, res) {
  const recs = recordExercises(p, toKey(), res?.done);
  recs.slice(0, 2).forEach((r, k) => setTimeout(() => {
    const ex = byId[r.id];
    toast(`Neuer Bestwert: ${ex.name} ${r.amount}${ex.unit === 'wdh' ? '×' : ' s'} (vorher ${r.prev})`, 3800);
    if (k === 0) confetti({ count: 70 });
  }, 3000 + k * 4000));
}

/** Player-Optionen mit „Letztes Mal / Bestwert“ aus dem Verlauf. */
const playerOpts = (p, extra = {}) => ({ history: (id) => exStats(p, id), ...extra });

function startChallenge(p, slot) {
  const today = toKey();
  const c = challengeFor(slot, today, p);
  runPlayer(c, store.getState().settings, (res) => {
    if (!res) return;
    recordDone(p, res);
    if (res.partial) {
      const { added } = addSession(p, { date: today, slot, partial: true, feedback: 'passt', durationSec: res.durationSec, title: c.title, cats: catSeconds(c, res.durationSec) });
      finishUpdate(p);
      renderToday(p);
      toast(added ? `Gespeichert: ${res.doneSteps} von ${c.steps.length} Übungen 💚` : 'Schon eingetragen – stark, dass du nochmal dran warst! 💚');
      return;
    }
    addSession(p, { date: today, slot, feedback: res.feedback, durationSec: res.durationSec, title: c.title, cats: catSeconds(c, res.durationSec) });
    p.intensity = adjustIntensity(p.intensity, res.feedback);
    finishUpdate(p);
    renderToday(p);
    feedbackToast(res.feedback);
  }, playerOpts(p, { allowPartial: true }));
}

/** Challenge ohne geführten Modus als erledigt eintragen (z. B. ohne Handy gemacht). */
function markDone(p, slot) {
  const today = toKey();
  const c = challengeFor(slot, today, p);
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Schon erledigt?</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="muted">Super! Wir tragen „${esc(c.title)}“ mit ca. ${c.minutes} Min ein. Wie war's?</p>
    <div class="feedback">
      <button class="btn soft" data-fb="leicht">😌 Zu leicht – gerne mehr</button>
      <button class="btn" data-fb="passt">👍 Genau richtig</button>
      <button class="btn soft" data-fb="schwer">😮‍💨 Zu anstrengend</button>
    </div>`);
  $$('[data-fb]', sheet).forEach((b) => b.addEventListener('click', () => {
    const fb = b.dataset.fb;
    addSession(p, { date: today, slot, manual: true, feedback: fb, durationSec: c.durationSec, title: c.title, cats: catSeconds(c, c.durationSec) });
    p.intensity = adjustIntensity(p.intensity, fb);
    closeSheet();
    finishUpdate(p);
    renderToday(p);
    haptic();
    feedbackToast(fb);
  }));
}

/** Übungen der heutigen Challenge einzeln tauschen (gilt nur für heute). */
function showSwap(p, slot) {
  const today = toKey();
  const draw = (focusId) => {
    const c = challengeFor(slot, today, p);
    const ids = [...new Set(c.steps.map((s) => s.id))];
    const swapped = Object.keys(p.swaps?.[`${today}|${slot}`] || {}).length > 0;
    const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Übungen anpassen</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
      <p class="muted small">Passt heute etwas nicht – weil ein Gelenk zwickt oder kein Stuhl da ist? Tausch die Übung gegen eine aus dem gleichen Bereich. Gilt nur für heute.</p>
      <ul class="log-list">${ids.map((id) => {
        const ex = byId[id];
        const amount = c.steps.find((s) => s.id === id).amount;
        return `<li><span><b>${ex.icon} ${esc(ex.name)}</b><br><span class="small muted">${CATEGORIES[ex.cat].label} · ${esc(fmtAmount(ex, amount))}</span></span>
          ${canSwap(slot, today, p, id) ? `<button class="btn soft sm" data-sw="${id}" aria-label="${esc(ex.name)} tauschen">${ICON.swap}Tauschen</button>` : '<span class="small muted">keine Alternative</span>'}</li>`;
      }).join('')}</ul>
      <div class="row" style="margin-top:16px">${swapped ? '<button class="btn ghost" id="sw-reset">Zurücksetzen</button>' : ''}<button class="btn" data-close style="flex:1">Fertig</button></div>`);
    $$('[data-sw]', sheet).forEach((b) => b.addEventListener('click', () => {
      const to = swapExercise(p, slot, today, b.dataset.sw);
      store.save();
      draw(to);
    }));
    $('#sw-reset', sheet)?.addEventListener('click', () => {
      delete p.swaps[`${today}|${slot}`];
      store.save();
      draw();
    });
    if (focusId) $(`[data-sw="${focusId}"]`, sheet)?.focus();
  };
  draw();
  // Heute-Ansicht nach dem Schließen aktualisieren
  const ov = $('#overlay');
  const obs = new MutationObserver(() => {
    if (!ov.hidden) return;
    obs.disconnect();
    if (currentRoute === 'heute') renderToday(p);
  });
  obs.observe(ov, { attributes: true, attributeFilter: ['hidden'] });
}

function startProgramSession(p) {
  const c = programSession(p.program);
  if (!c) return;
  runPlayer(c, store.getState().settings, (res) => {
    if (!res) return;
    const today = toKey();
    recordDone(p, res);
    if (res.partial) {
      // Teil-Einheit zählt als Bewegung, schaltet das Programm aber nicht weiter
      addSession(p, { date: today, slot: 'extra', partial: true, feedback: 'passt', durationSec: res.durationSec, title: `${c.title} (Teil)`, cats: catSeconds(c, res.durationSec) });
      finishUpdate(p);
      renderToday(p);
      toast('Gespeichert – die Programm-Einheit wartet weiter auf dich 💚', 3500);
      return;
    }
    addSession(p, { date: today, slot: 'program', feedback: res.feedback, durationSec: res.durationSec, title: c.title, cats: catSeconds(c, res.durationSec) });
    p.program.done.push(today);
    const st = programState(p.program);
    if (st.finished) {
      p.programsDone.push({ id: p.program.id, date: today });
      p.program = null;
      setTimeout(() => { toast(`🎓 Programm „${st.prog.name}“ abgeschlossen – großartig!`, 4000); confetti({ count: 160, duration: 2600 }); }, 600);
    }
    finishUpdate(p);
    renderToday(p);
    if (!st.finished) feedbackToast(res.feedback);
  }, playerOpts(p, { allowPartial: true }));
}

/** Wunsch-Training aus „Schnell trainieren“. */
function startCustom(p, c) {
  runPlayer(c, store.getState().settings, (res) => {
    if (!res) return;
    recordDone(p, res);
    addSession(p, { date: toKey(), slot: 'custom', ...(res.partial ? { partial: true } : {}), feedback: res.feedback, durationSec: res.durationSec, title: c.title, cats: catSeconds(c, res.durationSec) });
    finishUpdate(p);
    if (currentRoute === 'uebungen') renderLibrary(p);
    if (currentRoute === 'welt') renderWorld(p, currentArg);
    if (res.partial) toast('Gespeichert – jede Minute zählt 💚');
    else feedbackToast(res.feedback);
  }, playerOpts(p, { allowPartial: true }));
}

const EXTRA_KINDS = [['🚶 Spaziergang', 'ausdauer'], ['🚴 Radfahren', 'ausdauer'], ['🏊 Schwimmen / Aqua', 'ausdauer'], ['💃 Tanzen', 'ausdauer'], ['🧘 Yoga', 'mobil'],
  ['🌳 Gartenarbeit', 'ausdauer'], ['🏋️ Fitnessstudio', 'kraft'], ['⚽ Sport', 'ausdauer'], ['🧹 Hausarbeit (aktiv)', 'ausdauer']];
const QUICK_MIN = [10, 20, 30, 45, 60];

/** Datum-Chips: heute, gestern, vorgestern. */
function dayChips(selected) {
  const today = toKey();
  return [0, -1, -2].map((n) => {
    const d = addDays(today, n);
    const label = n === 0 ? 'Heute' : n === -1 ? 'Gestern' : fromKey(d).toLocaleDateString('de-DE', { weekday: 'long' });
    return `<button type="button" data-day="${d}" class="${d === selected ? 'selected' : ''}" aria-pressed="${d === selected}">${label}</button>`;
  }).join('');
}

function extraActivity(p) {
  const last = p.lastExtra || {};
  const kindIdx = Math.max(0, EXTRA_KINDS.findIndex(([k]) => k === last.title));
  let date = toKey();
  const sheet = openSheet(`<h2>Andere Bewegung</h2><p class="muted small">Alles zählt! Das hält auch deine Serie am Leben.</p>
    <div class="stack"><label class="field"><span>Was hast du gemacht?</span><select id="x-kind">${EXTRA_KINDS.map(([k], i) => `<option value="${i}" ${i === kindIdx ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
    <div class="field"><span>Wann?</span><div class="chips-select" role="group" aria-label="Tag">${dayChips(date)}</div></div>
    <div class="field"><span>Wie viele Minuten?</span>
      <div class="chips-select" role="group" aria-label="Schnellauswahl Minuten">${QUICK_MIN.map((m) => `<button type="button" data-min="${m}">${m}</button>`).join('')}</div>
      <input type="number" id="x-min" inputmode="numeric" min="1" max="600" value="${last.min || 15}" aria-label="Minuten" style="margin-top:8px"></div>
    <div class="row"><button class="btn ghost" data-close>Abbrechen</button><button class="btn" id="x-save" style="flex:1">Speichern</button></div></div>`);
  const markMin = () => $$('[data-min]', sheet).forEach((b) => b.classList.toggle('selected', b.dataset.min === $('#x-min', sheet).value));
  markMin();
  $$('[data-min]', sheet).forEach((b) => b.addEventListener('click', () => { $('#x-min', sheet).value = b.dataset.min; markMin(); }));
  $('#x-min', sheet).addEventListener('input', markMin);
  $$('[data-day]', sheet).forEach((b) => b.addEventListener('click', () => {
    date = b.dataset.day;
    $$('[data-day]', sheet).forEach((x) => { x.classList.toggle('selected', x === b); x.setAttribute('aria-pressed', String(x === b)); });
  }));
  $('#x-save', sheet).addEventListener('click', () => {
    const min = Number($('#x-min', sheet).value);
    if (!(min > 0)) return;
    const [title, cat] = EXTRA_KINDS[Number($('#x-kind', sheet).value)];
    addSession(p, { date, slot: 'extra', title, durationSec: min * 60, feedback: 'passt', cats: { [cat]: min * 60 } });
    p.lastExtra = { title, min };
    closeSheet();
    finishUpdate(p);
    renderToday(p);
    toast(date === toKey() ? 'Eingetragen – stark! 💪' : `Nachgetragen für ${formatDate(date, { weekday: 'long' })} ✓`);
  });
}

function finishUpdate(p) {
  const ws = weekStart();
  if (!p.weekReached[ws] && weekStats(p, ws).reached) {
    p.weekReached[ws] = true;
    p.weeksReached++;
    setTimeout(() => { toast('🎯 Wochenziel erreicht – stark!', 3500); confetti({ count: 120 }); }, 900);
  }
  const fresh = awardBadges(p);
  store.save();
  updateGoButton();
  reportDone(p);
  fresh.forEach((b, k) => setTimeout(() => toast(`${b.icon} Abzeichen: ${b.name}!`, 3500), 2400 + k * 3600));
}

function showReview(p, start) {
  const s = weekStats(p, start);
  let next = suggestGoal(s);
  const tile = (v, l) => `<div class="stat"><b>${v}</b><span class="small muted">${l}</span></div>`;
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Dein Wochenrückblick</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="muted small">${formatDate(s.start, { day: 'numeric', month: 'long' })} – ${formatDate(s.end, { day: 'numeric', month: 'long' })}</p>
    <p><b>${esc(reviewMessage(s))}</b></p>
    <div class="stats">${tile(s.activeDays, `aktive Tage (Ziel ${s.goal})`)}${tile(s.minutes, 'Minuten')}${tile(s.sessions, 'Einheiten')}
      ${tile(s.habits, 'Gewohnheiten')}${tile(s.waterDays, 'Tage Trinkziel')}${tile(s.weightDelta == null ? '–' : `${s.weightDelta > 0 ? '+' : ''}${s.weightDelta}`, 'kg Gewicht')}</div>
    ${s.bestDay ? `<p class="small muted" style="margin-top:12px">Dein stärkster Tag: ${formatDate(s.bestDay, { weekday: 'long' })}.</p>` : ''}
    ${p.why ? `<div class="banner small" style="margin-top:12px">💚 Dein Warum: <b>${esc(p.why)}</b></div>` : ''}
    <h3 style="margin-top:16px">Ziel für diese Woche</h3>
    <div class="row" style="justify-content:center;gap:24px"><button class="icon-btn" id="g-minus" aria-label="Weniger Tage">−</button>
      <div class="center"><b id="g-val" style="font-size:2rem">${next}</b><br><span class="small muted">aktive Tage</span></div>
      <button class="icon-btn" id="g-plus" aria-label="Mehr Tage">+</button></div>
    <p class="small muted center">Lieber ein Ziel, das du sicher schaffst, als eins, das frustriert.</p>
    <button class="btn block" id="g-save">Ziel übernehmen</button>`);
  const upd = (d) => { next = Math.max(1, Math.min(7, next + d)); $('#g-val', sheet).textContent = next; };
  $('#g-minus', sheet).addEventListener('click', () => upd(-1));
  $('#g-plus', sheet).addEventListener('click', () => upd(1));
  $('#g-save', sheet).addEventListener('click', () => {
    p.weekGoals[weekStart()] = next;
    p.weekGoalDefault = next;
    if (!p.lastReview || p.lastReview < start) p.lastReview = start;
    store.save();
    closeSheet();
    toast(`Neues Wochenziel: ${next} Tage 🎯`);
    route();
  });
}

// ---------- Übungen & Programme ----------
let libFilter = { cat: '', mine: true };
let quick = { minutes: 10, focus: 'ganzkoerper', mix: 0 };
let difficulty = null; // null = eigenes Level, sonst Schlüssel aus DIFFICULTY

/** Profil mit dem gewählten Schwierigkeits-Level (für Wunsch-Training und Übungsliste). */
const atDifficulty = (p) => (difficulty ? { ...p, level: DIFFICULTY[difficulty].level } : p);

function difficultyHTML(p) {
  const lvl = atDifficulty(p).level;
  const opts = [[null, `Mein Level (${p.level})`], ...Object.entries(DIFFICULTY).map(([k, d]) => [k, d.label])];
  return `<div class="field diff"><span>Schwierigkeit</span><div class="chips-select" role="radiogroup" aria-label="Schwierigkeit">${opts.map(([k, l]) =>
    `<button type="button" role="radio" aria-checked="${k === difficulty}" class="${k === difficulty ? 'selected' : ''}" data-diff="${k ?? ''}">${l}</button>`).join('')}</div>
    ${lvl > p.level ? `<p class="warn small" style="margin:8px 0 0">${ICON.info} Das ist über deinem Level ${p.level}${p.assessment?.doctorHint ? ' – bitte vorher ärztlich abklären, ob das für dich passt' : ''}. Hör auf deinen Körper und mach Übungen leichter oder lass sie aus, wenn etwas zu viel ist.</p>` : ''}</div>`;
}

function bindDifficulty(rerender) {
  $$('[data-diff]').forEach((b) => b.addEventListener('click', () => {
    difficulty = b.dataset.diff || null;
    rerender();
    $(`[data-diff="${difficulty ?? ''}"]`)?.focus();
  }));
}

/** Auswahl Dauer + Mischen + Start für einen Schwerpunkt (Schnell trainieren und Welten). */
function workoutPicker(p, wish, c, { title = 'Schnell trainieren', sub = 'Wie viel Zeit hast du – und worauf hast du Lust?', focusChips = true } = {}) {
  const ids = [...new Set(c.steps.map((x) => x.id))];
  const focusList = Object.entries(FOCUS).filter(([, f]) => focusAvailable(f, atDifficulty(p)));
  const ci = checkinOf(p, toKey());
  return `<section class="card quick">
    <div class="card-head">${icoTile('flag', 'green')}<div class="grow"><h2 style="margin:0">${title}</h2><span class="small muted">${sub}</span></div></div>
    <div class="seg-ctl" role="radiogroup" aria-label="Dauer">${QUICK_MINUTES.map((m) => `<button role="radio" aria-checked="${m === wish.minutes}" class="${m === wish.minutes ? 'on' : ''}" data-qmin="${m}">${m} Min</button>`).join('')}</div>
    ${focusChips ? `<div class="chips-select" role="radiogroup" aria-label="Schwerpunkt">${focusList.map(([k, f]) => `<button type="button" role="radio" aria-checked="${k === wish.focus}" class="${k === wish.focus ? 'selected' : ''}" data-qfocus="${k}">${ICON[f.icon]}${f.label}</button>`).join('')}</div>` : ''}
    ${difficultyHTML(p)}
    <p class="ex-line">${ids.map((id) => esc(byId[id].name)).join(' · ')}</p>
    ${ci?.pain?.length || ci?.energy === 1 ? `<div class="adapt-note">${ICON.heart}Angepasst an dein Befinden</div>` : ''}
    ${c.interval ? `<p class="small muted" style="margin:0">${ICON.zap} Intervall: ${esc(c.title.split('·').pop().trim())} Belastung/Pause</p>` : ''}
    <div class="session-foot"><button type="button" class="link-btn" id="q-mix">${ICON.swap}Neu mischen</button><button class="btn" id="q-go">Starten · ${c.minutes} Min</button></div>
  </section>`;
}

function bindPicker(p, wish, c, rerender) {
  $$('[data-qmin]').forEach((b) => b.addEventListener('click', () => { wish.minutes = Number(b.dataset.qmin); rerender(); $(`[data-qmin="${wish.minutes}"]`)?.focus(); }));
  $$('[data-qfocus]').forEach((b) => b.addEventListener('click', () => { wish.focus = b.dataset.qfocus; rerender(); $(`[data-qfocus="${wish.focus}"]`)?.focus(); }));
  $('#q-mix').addEventListener('click', () => { wish.mix++; rerender(); $('#q-mix')?.focus(); });
  $('#q-go').addEventListener('click', () => startCustom(p, c));
  bindDifficulty(rerender);
}

// ---------- Trainingswelten ----------
const worldWish = {};

function worldsHTML(p) {
  return `<h2 style="margin:28px 0 12px">Trainingswelten</h2>
    <div class="ex-list">${Object.entries(WORLDS).filter(([, w]) => !w.minLevel || atDifficulty(p).level >= w.minLevel).map(([id, w]) => `<a class="card row link-card world-card" href="#/welt/${id}"><span class="world-art" style="--wc:${TONE_COLOR[w.tone]}" data-art="${w.art[0]}" data-key="${w.art[1]}" aria-hidden="true"></span>
      <span class="grow"><b>${esc(w.title)}</b><br><span class="small muted">${esc(w.teaser)}</span></span><span class="chev">${ICON.chevron}</span></a>`).join('')}</div>`;
}

function renderWorld(p, id) {
  const w = WORLDS[id];
  if (!w) { location.hash = '#/uebungen'; return; }
  const wish = (worldWish[id] ||= { minutes: 10, focus: w.focus, mix: 0 });
  const c = customWorkout(wish, atDifficulty(p), toKey());
  const lvl = atDifficulty(p).level;
  const f = FOCUS[w.focus];
  const noGear = w.equip && !(p.equipment || []).length;
  const exs = (f.ids ? f.ids.map((x) => byId[x]) : EXERCISES.filter((e) => f.cats.includes(e.cat) && !e.programOnly
      && (f.only !== 'jump' || e.jump) && (f.only !== 'equip' || e.equip) && !(f.exclude || []).includes(e.id)))
    .sort((a, b) => (a.base.findIndex((v) => v != null) - b.base.findIndex((v) => v != null)));
  const short = (ex, n) => (ex.unit === 'wdh' ? `${n}×` : `${n} s`);
  view.innerHTML = `<a class="link-btn back-link" href="#/uebungen">${ICON.back}Übungen</a>
    <header class="world-banner" style="--wc:${TONE_COLOR[w.tone]}"><span data-art="${w.art[0]}" data-key="${w.art[1]}" data-size="190" aria-hidden="true"></span>
      <div class="wb-text">${icoTile(w.icon, w.tone)}<div class="eyebrow">Trainingswelt</div><h1>${esc(w.title)}</h1></div></header>
    <div class="stack">
      <section class="card"><p style="margin:0 0 12px">${esc(w.intro)}</p><ul class="points">${w.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>
      ${w.safety ? `<div class="warn small"><b>Wichtig:</b> ${esc(w.safety)}</div>` : ''}
      ${w.routines ? `<section class="card"><h3>Feste Abläufe</h3><div class="ex-list">${w.routines.map((r, k) => `<button type="button" class="ex-item" data-routine="${k}">${icoTile('target', w.tone)}
        <span class="grow"><b>${esc(r.title)}</b><br><span class="small muted">ca. ${customWorkout({ minutes: r.minutes, focus: r.focus }, atDifficulty(p), toKey()).minutes} Min · ${esc(r.desc)}</span></span><span class="chev">${ICON.play}</span></button>`).join('')}</div></section>` : ''}
      ${noGear ? `<section class="card"><p style="margin:0 0 12px">Sag uns zuerst, welche Geräte du hast – dann stellen wir die Workouts danach zusammen.</p><a class="btn soft" href="#/profil">Ausstattung im Profil wählen</a></section>`
        : workoutPicker(p, wish, c, { title: `${w.title}: Kurz-Workout`, sub: 'Dauer wählen, mischen, loslegen.', focusChips: false })}
      <section class="card"><h3>Übungen</h3><ul class="log-list world-ex">${exs.map((e) => {
        const st = exStats(p, e.id);
        const from = e.base.findIndex((v) => v != null) + 1;
        return `<li><button type="button" data-ex="${e.id}">${thumb(e, 'ex-ico')}<span class="grow"><b>${esc(e.name)}</b><br>
          <span class="small muted">${e.base[lvl - 1] != null ? esc(fmtAmount(e, e.base[lvl - 1])) : `ab Level ${from}`}${gearLabel(e)}${st ? ` · Bestwert ${short(e, st.best)}` : ''}</span></span><span class="chev">${ICON.chevron}</span></button></li>`;
      }).join('')}</ul></section>
      <section class="card"><div class="card-head">${icoTile('bulb', 'orange')}<div class="eyebrow">Tipps</div></div><ul class="points">${w.tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>
    </div>`;
  if (!noGear) bindPicker(p, wish, c, () => renderWorld(p, id));
  $$('[data-routine]').forEach((b) => b.addEventListener('click', () => {
    const r = w.routines[Number(b.dataset.routine)];
    startCustom(p, { ...customWorkout({ minutes: r.minutes, focus: r.focus }, atDifficulty(p), toKey()), title: r.title });
  }));
  drawThumbs();
  $$('[data-ex]').forEach((b) => b.addEventListener('click', () => showExercise(p, b.dataset.ex)));
}

/** Kleines Figurenbild einer Übung (statt Emoji); gezeichnet wird es nach dem Einfügen von drawThumbs(). */
function thumb(e, cls) {
  return hasFigure(e.id) ? `<span class="${cls} fig-thumb" data-thumb="${e.id}" aria-hidden="true"></span>` : `<span class="${cls}">${e.icon}</span>`;
}

/** Alle Vorschaubilder und Welt-Bilder im Bereich zeichnen. */
function drawThumbs(root = view) {
  $$('[data-thumb]', root).forEach((el) => { if (!el.firstChild) renderStatic(el, el.dataset.thumb, 1, 52); });
  $$('[data-art]', root).forEach((el) => { if (!el.firstChild) renderStatic(el, el.dataset.art, Number(el.dataset.key), Number(el.dataset.size) || 84); });
}

/** „ · Kurzhanteln/Kettlebell“ bzw. „ · Sprung“ für Übungslisten. */
function gearLabel(e) {
  return `${e.equip ? ` · ${e.equip.map((g) => EQUIPMENT[g].label).join(' oder ')}` : ''}${e.jump ? ' · Sprung' : ''}`;
}

function renderLibrary(p) {
  const lvl = atDifficulty(p).level;
  const list = EXERCISES.filter((e) => !e.programOnly && (!libFilter.cat || e.cat === libFilter.cat) && (!libFilter.mine || (e.base[lvl - 1] != null && fitsGear(e, gearOf(p)))));
  if (!focusAvailable(FOCUS[quick.focus], atDifficulty(p))) quick.focus = 'ganzkoerper';
  const qc = customWorkout(quick, atDifficulty(p), toKey());
  view.innerHTML = `${workoutPicker(p, quick, qc)}
    ${worldsHTML(p)}
    <h1 style="margin-top:28px">Programme</h1>
    <p class="small muted">Mehrwochen-Pläne mit 3 Einheiten pro Woche und einem klaren Ziel.</p>
    <div class="ex-list">${PROGRAMS.map((pr) => {
      const active = p.program?.id === pr.id;
      const done = p.programsDone.some((x) => x.id === pr.id);
      return `<button class="ex-item" data-prog="${pr.id}"><span class="ico">${pr.icon}</span>
        <span style="flex:1"><b>${esc(pr.name)}</b><br><span class="small muted">${pr.weeks} Wochen · Ziel: ${esc(pr.goal)}</span></span>
        <span class="small">${active ? '▶ läuft' : done ? '🎓' : pr.levels.includes(p.level) ? '✓ passt' : ''}</span></button>`;
    }).join('')}</div>
    <h1 style="margin-top:28px">Übungen</h1>
    <div class="filters" role="toolbar" aria-label="Filter">
      <button data-mine class="${libFilter.mine ? 'on' : ''}" aria-pressed="${libFilter.mine}">${difficulty ? DIFFICULTY[difficulty].label : 'Mein Level'}</button>
      <button data-cat="" class="${!libFilter.cat ? 'on' : ''}">Alle Bereiche</button>
      ${Object.entries(CATEGORIES).map(([k, c]) => `<button data-cat="${k}" class="${libFilter.cat === k ? 'on' : ''}"><i class="cat-dot" style="--c:var(--cat-${k})"></i> ${c.label}</button>`).join('')}
    </div>
    <p class="small muted">${list.length} Übungen${libFilter.mine ? ` für Level ${lvl}` : ''}</p>
    <div class="ex-list">${list.map((e) => `<button class="ex-item" data-ex="${e.id}">${thumb(e, 'ico')}
      <span style="flex:1"><b>${esc(e.name)}</b><br><span class="small muted">${CATEGORIES[e.cat].label} · ${POSITIONS[e.pos]}${esc(gearLabel(e))}</span></span>
      <span class="small muted">${e.base[lvl - 1] != null ? esc(fmtAmount(e, e.base[lvl - 1])) : `ab L${e.base.findIndex((v) => v != null) + 1}`}</span></button>`).join('')}</div>`;

  $('[data-mine]').addEventListener('click', () => { libFilter.mine = !libFilter.mine; renderLibrary(p); });
  bindPicker(p, quick, qc, () => renderLibrary(p));
  drawThumbs();
  $$('[data-cat]').forEach((b) => b.addEventListener('click', () => { libFilter.cat = b.dataset.cat; renderLibrary(p); }));
  $$('[data-ex]').forEach((b) => b.addEventListener('click', () => showExercise(p, b.dataset.ex)));
  $$('[data-prog]').forEach((b) => b.addEventListener('click', () => showProgram(p, b.dataset.prog)));
}

function stepLabel(s) {
  const ex = byId[s.id];
  if (s.id === 'gehen') return `🚶 ${s.amount / 60} Min gehen`;
  if (s.id === 'langsamgehen') return `🐢 ${s.amount / 60} Min locker`;
  return `${ex.icon} ${ex.name} ${fmtAmount(ex, s.amount)}`;
}

function showProgram(p, id) {
  const pr = programById[id];
  const active = p.program?.id === id;
  const st = active ? programState(p.program) : null;
  const sheet = openSheet(`<div class="row spread"><span style="font-size:3rem">${pr.icon}</span><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <h2>${esc(pr.name)}</h2>
    <p>${esc(pr.desc)}</p>
    <div class="banner small"><b>🎯 Ziel:</b> ${esc(pr.goal)} · ${pr.weeks} Wochen · 3 Einheiten pro Woche<br>
      Empfohlen für Level ${pr.levels.join(', ')}${pr.levels.includes(p.level) ? ' – passt zu dir.' : ` – du bist auf Level ${p.level}.`}</div>
    ${pr.plan.flat().some((s) => byId[s.id].jump) ? `<p class="small muted">${ICON.info} Enthält Sprungübungen${p.noJumps ? ' – du hast „Sprünge weglassen“ gewählt. Mach die leichtere Variante ohne Sprung.' : '.'}</p>` : ''}
    ${st ? `<p style="margin-top:12px"><b>Dein Stand:</b> Woche ${st.week}, Einheit ${st.session} · ${st.pct} %</p>` : ''}
    <h3 style="margin-top:16px">Ablauf</h3>
    ${pr.plan.map((w, i) => `<details ${st && st.week === i + 1 ? 'open' : ''} style="margin-bottom:8px"><summary>Woche ${i + 1}${st && st.week > i + 1 ? ' ✓' : ''}</summary>
      <div class="chips">${w.map((s) => `<span class="chip">${esc(stepLabel(s))}</span>`).join('')}</div></details>`).join('')}
    <div class="stack" style="margin-top:16px">
      ${active ? '<button class="btn danger block" id="pr-stop">Programm beenden</button>' : '<button class="btn block" id="pr-go">Programm starten</button>'}
    </div>`);
  $('#pr-go', sheet)?.addEventListener('click', () => {
    if (p.program && !confirm(`Du hast schon „${programById[p.program.id].name}“ laufen. Wechseln? Der bisherige Fortschritt geht verloren.`)) return;
    p.program = { id, startedAt: toKey(), done: [] };
    store.save();
    closeSheet();
    toast(`${pr.icon} Programm gestartet – die erste Einheit wartet unter „Heute“.`);
    location.hash = '#/heute';
  });
  $('#pr-stop', sheet)?.addEventListener('click', () => {
    if (!confirm('Programm wirklich beenden? Der Fortschritt im Programm geht verloren (deine Einheiten bleiben gezählt).')) return;
    p.program = null;
    store.save();
    closeSheet();
    renderLibrary(p);
  });
}

function showExercise(p, id) {
  const e = byId[id];
  const st = exStats(p, id);
  const short = (n) => (e.unit === 'wdh' ? `${n}×` : `${n} s`);
  const tile = (v, l) => `<div class="stat"><b>${v}</b><span class="small muted">${l}</span></div>`;
  const levels = e.base.map((v, k) => (v != null ? `<span class="chip">L${k + 1}: ${esc(fmtAmount(e, v))}</span>` : '')).join('');
  const sheet = openSheet(`<div class="row spread">${hasFigure(id) ? `<span class="eyebrow">${esc(CATEGORIES[e.cat].label)}</span>` : `<span style="font-size:2rem">${e.icon}</span>`}<button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    ${hasFigure(id) ? '<div class="fig-stage" id="ex-fig" style="margin-bottom:12px"></div>' : ''}
    <h2>${esc(e.name)}</h2>
    <p class="muted small"><i class="cat-dot" style="--c:var(--cat-${e.cat})"></i> ${CATEGORIES[e.cat].label} · ${POSITIONS[e.pos]}${e.perSide ? ' · je Seite' : ''}${esc(gearLabel(e))}</p>
    <h3>So geht's</h3><ol class="steps">${e.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <div class="banner small"><b>💡 Tipp:</b> ${esc(e.tip)}</div>
    <div class="grid2" style="margin-top:12px">
      <div class="card small"><b>⬇️ Leichter</b><br>${esc(e.easier)}</div>
      <div class="card small"><b>⬆️ Schwerer</b><br>${esc(e.harder)}</div>
    </div>
    ${st ? `<h3 style="margin-top:16px">Dein Verlauf</h3>
      <div class="stats">${tile(short(st.best), 'Bestwert')}${tile(short(st.last), 'letztes Mal')}${tile(st.days, st.days === 1 ? 'Tag' : 'Tage')}</div>
      ${st.list.length > 1 ? `<div style="margin-top:8px">${lineChart(st.list.map((x) => ({ date: x.date, value: x.best })), { unit: e.unit === 'wdh' ? '×' : 's' })}</div>` : ''}` : ''}
    <h3 style="margin-top:16px">Menge je Level</h3><div class="chips">${levels}</div>
    <button class="btn block" id="try">Jetzt ausprobieren</button>`);
  const stage = $('#ex-fig', sheet);
  if (stage) mountFigure(stage, id, { size: 220 });
  $('#try').addEventListener('click', () => {
    closeSheet();
    const amount = e.base[atDifficulty(p).level - 1] ?? e.base[p.level - 1] ?? e.base.find((v) => v != null);
    runPlayer({ title: e.name, icon: e.icon, steps: [{ id, amount, round: 1 }], rest: 0, rounds: 1, minutes: 1 }, store.getState().settings, (res) => {
      if (!res) return;
      recordDone(p, res);
      store.save();
    }, playerOpts(p));
  });
}

// ---------- Fortschritt: Überblick (Dashboard), Messwerte, Abzeichen ----------
let progTab = 'overview';
let showAllSessions = false;
const FEEDBACK_ICON = { leicht: '😌', passt: '👍', schwer: '😮‍💨' };

/** Einheit ändern (Minuten, Gefühl, bei freier Bewegung auch den Tag) oder löschen – mit Rückgängig. */
function editSession(p, id) {
  const s = p.sessions.find((x) => x.id === id);
  if (!s) return;
  const free = s.slot === 'extra'; // Morgen/Abend/Programm hängen am Tag
  let date = s.date;
  let fb = s.feedback || 'passt';
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Einheit bearbeiten</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="muted small">${esc(s.title || SLOT_NAMES[s.slot])} · ${formatDate(s.date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    <div class="stack">
      <label class="field"><span>Minuten</span><input type="number" id="e-min" inputmode="numeric" min="1" max="600" value="${Math.max(1, Math.round((s.durationSec || 0) / 60))}"></label>
      ${free && date >= addDays(toKey(), -2) ? `<div class="field"><span>Tag</span><div class="chips-select" role="group" aria-label="Tag">${dayChips(date)}</div></div>` : ''}
      <div class="field"><span>Wie war's?</span><div class="chips-select" role="group" aria-label="Gefühl">${Object.entries({ leicht: '😌 leicht', passt: '👍 passt', schwer: '😮‍💨 schwer' })
        .map(([k, l]) => `<button type="button" data-efb="${k}" class="${k === fb ? 'selected' : ''}" aria-pressed="${k === fb}">${l}</button>`).join('')}</div></div>
      <div class="row"><button class="btn danger" id="e-del">Löschen</button><button class="btn" id="e-save" style="flex:1">Speichern</button></div>
    </div>`);
  const pick = (attr, set) => $$(`[${attr}]`, sheet).forEach((b) => b.addEventListener('click', () => {
    set(b);
    $$(`[${attr}]`, sheet).forEach((x) => { x.classList.toggle('selected', x === b); x.setAttribute('aria-pressed', String(x === b)); });
  }));
  pick('data-day', (b) => { date = b.dataset.day; });
  pick('data-efb', (b) => { fb = b.dataset.efb; });
  $('#e-save', sheet).addEventListener('click', () => {
    const min = Number($('#e-min', sheet).value);
    if (!(min > 0)) return;
    const sec = min * 60;
    const f = s.durationSec ? sec / s.durationSec : 1;
    const cats = Object.fromEntries(Object.entries(s.cats || {}).map(([k, v]) => [k, Math.round(v * f)]));
    updateSession(p, id, { durationSec: sec, feedback: fb, date, cats });
    closeSheet();
    finishUpdate(p);
    renderProgress(p);
    toast('Gespeichert ✓');
  });
  $('#e-del', sheet).addEventListener('click', () => {
    const removed = removeSession(p, id);
    closeSheet();
    store.save();
    renderProgress(p);
    undoToast('Einheit gelöscht', () => {
      restoreSession(p, removed);
      store.save();
      if (currentRoute === 'fortschritt') renderProgress(p);
      toast('Wiederhergestellt ✓');
    });
  });
}

function renderProgress(p) {
  if (progTab === 'werte') progTab = 'overview'; // Werte sind seit v0.17.0 unter „Körper“
  const tabs = [['overview', 'Überblick'], ['rekorde', 'Bestwerte'], ['abzeichen', 'Abzeichen']];
  const earned = Object.keys(p.badges || {}).length;
  let body = '';
  if (progTab === 'overview') {
    body = `${renderDashboard(p)}
      <button class="btn soft block" id="last-review" style="margin-top:16px">Rückblick auf letzte Woche</button>
      <section class="card" style="margin-top:16px"><h3>${showAllSessions ? 'Alle Einheiten' : 'Letzte Einheiten'}</h3>${p.sessions.length ? `<p class="small muted" style="margin:0 0 4px">Tippe auf eine Einheit, um sie zu ändern oder zu löschen.</p>
        <ul class="log-list sess-list">${(showAllSessions ? p.sessions : p.sessions.slice(-12)).slice().reverse().map((s) => `<li><button type="button" data-sess="${s.id}">
          <span>${formatDate(s.date)} · ${esc(s.title || SLOT_NAMES[s.slot] || s.slot)}${s.partial ? ' <span class="small muted">(Teil)</span>' : ''}</span>
          <span class="small muted">${Math.round((s.durationSec || 0) / 60)} Min ${FEEDBACK_ICON[s.feedback] || '👍'} <span aria-hidden="true">›</span></span></button></li>`).join('')}</ul>
        ${p.sessions.length > 12 ? `<button class="btn ghost sm block" id="sess-all" style="margin-top:8px">${showAllSessions ? 'Weniger anzeigen' : `Alle ${p.sessions.length} anzeigen`}</button>` : ''}` : '<p class="muted">Noch keine Einheiten – deine erste Challenge wartet unter „Heute“.</p>'}</section>`;
  } else if (progTab === 'rekorde') {
    const rows = Object.keys(p.exLog || {}).filter((id) => byId[id]).map((id) => ({ id, ...exStats(p, id) })).filter((r) => r.days)
      .sort((a, b) => b.lastDate.localeCompare(a.lastDate));
    const short = (ex, n) => (ex.unit === 'wdh' ? `${n}×` : `${n} s`);
    body = rows.length ? `<p class="small muted">Deine beste Menge je Übung in einem Durchgang. Wiederholungen kannst du im Training mit − und + anpassen.</p>
      <div class="records">${rows.map((r) => {
        const ex = byId[r.id];
        const first = r.list[0].best;
        const gain = r.best - first;
        return `<button class="record" data-ex="${r.id}"><span class="rec-top">${thumb(ex, 'rec-fig')}<span class="rec-name">${esc(ex.name)}</span></span>
          <span class="rec-num">${r.best}<small>${ex.unit === 'wdh' ? ' Wdh.' : ' Sek'}</small></span>
          ${r.list.length > 1 ? sparkline(r.list.map((x) => x.best), { label: `Verlauf ${ex.name}` }) : ''}
          ${gain > 0 ? `<span class="trend-pill up">▲ ${gain} seit Start</span>` : `<span class="small muted">an ${r.days} ${r.days === 1 ? 'Tag' : 'Tagen'}</span>`}</button>`;
      }).join('')}</div>` : '<section class="card"><p class="muted" style="margin:0">Noch keine Bestwerte. Sobald du Übungen im Training machst, siehst du hier, was du schon schaffst – und wie es mehr wird.</p></section>';
  } else {
    body = `<p class="muted">${earned} von ${BADGES.length} Abzeichen verdient.</p><div class="badges">${BADGES.map((b) => {
      const got = p.badges?.[b.id];
      return `<div class="badge ${got ? '' : 'locked'}${got && got === toKey() ? ' fresh' : ''}" style="--m:${medalColor(b.id)}" title="${esc(b.desc)}">${medal(b.icon)}<b>${esc(b.name)}</b><span class="small muted">${got ? formatDate(got) : esc(b.desc)}</span></div>`;
    }).join('')}</div>`;
  }
  view.innerHTML = `<h1>Fortschritt</h1>
    <div class="seg-ctl" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${k === progTab}" class="${k === progTab ? 'on' : ''}" data-ptab="${k}">${l}</button>`).join('')}</div>
    ${body}`;
  $$('[data-ptab]').forEach((b) => b.addEventListener('click', () => { progTab = b.dataset.ptab; renderProgress(p); }));
  if (progTab === 'overview') {
    bindTips(view);
    $('#last-review').addEventListener('click', () => showReview(p, addDays(weekStart(), -7)));
    $$('[data-sess]').forEach((b) => b.addEventListener('click', () => editSession(p, b.dataset.sess)));
    $('#sess-all')?.addEventListener('click', () => { showAllSessions = !showAllSessions; renderProgress(p); });
  }
  if (progTab === 'rekorde') { $$('[data-ex]').forEach((b) => b.addEventListener('click', () => showExercise(p, b.dataset.ex))); drawThumbs(); }
}

/** Schriftfarbe mit dem besseren Kontrast auf einer Hintergrundfarbe (#rrggbb). */
function inkFor(hex) {
  const c = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!c) return '#fff';
  const L = [0, 2, 4].map((i) => { const v = parseInt(c[1].slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const lum = 0.2126 * L[0] + 0.7152 * L[1] + 0.0722 * L[2];
  return (1.05 / (lum + 0.05)) >= ((lum + 0.05) / 0.0613) ? '#fff' : '#1a1b1e';
}

/** Medaillen-Farbe je Abzeichen-Gruppe. */
function medalColor(id) {
  if (/^serie|fruehaufsteher|abendroutine|doppelpack/.test(id)) return '#ff9f43';
  if (/^minus|bauch|messen/.test(id)) return 'var(--water)';
  if (/gewohnheit|wasser/.test(id)) return 'var(--cat-ausdauer)';
  if (/wochenziel|programm|aufstieg/.test(id)) return 'var(--sky)';
  return 'var(--primary)';
}

/** Medaille: Band, Rand, Fläche, Glanz und Symbol. */
function medal(icon) {
  return `<svg class="medal" viewBox="0 0 64 72" aria-hidden="true">
    <path class="ribbon" d="M18 0h12l6 18H24zM34 0h12l-6 18H28z"/>
    <circle class="rim" cx="32" cy="42" r="26"/><circle class="face" cx="32" cy="42" r="20"/>
    <path class="gloss" d="M14 34a20 20 0 0 1 30-14 24 24 0 0 0-28 18z"/>
    <text x="32" y="50" text-anchor="middle">${icon}</text></svg>`;
}

// ---------- Profil & Einstellungen ----------
function renderProfile(p) {
  const s = store.getState();
  const L = LEVELS[p.level - 1];
  const famGoal = s.settings.familyGoal || defaultFamilyGoal(s.profiles.length);
  const notifyState = !notifySupported() ? 'unsupported' : Notification.permission;
  view.innerHTML = `<h1>Profil</h1>
    <div class="stack">
      <section class="card"><div class="row"><span style="font-size:2.5rem">${p.emoji}</span><div style="flex:1"><h2 style="margin:0">${esc(p.name)}</h2>
        <span class="small muted">dabei seit ${formatDate(p.createdAt, { day: 'numeric', month: 'long', year: 'numeric' })}</span></div></div></section>

      ${roadProfileHTML(p)}

      <section class="card stack"><h2>Mein Warum & mein Plan</h2>
        <label class="field"><span>💚 Wofür mache ich das?</span><textarea id="why" maxlength="160" placeholder="z. B. Treppen ohne Pause schaffen">${esc(p.why)}</textarea></label>
        <label class="field"><span>🌅 Morgen-Challenge …</span><select id="plan-m">${opts(ANCHORS.morning, p.plan.morning)}</select></label>
        <label class="field"><span>🌙 Abend-Challenge …</span><select id="plan-e">${opts(ANCHORS.evening, p.plan.evening)}</select></label>
        <button class="btn soft" id="save-why">Speichern</button>
      </section>

      <section class="card stack"><h2>Level & Ziele</h2>
        <div><span class="level-badge" style="background:${L.color};color:${inkFor(L.color)}">Level ${L.n} · ${esc(L.name)}</span></div>
        <p class="small muted" style="margin:0">${esc(L.desc)}</p>
        <label class="field"><span>Level manuell ändern</span><select id="lvl">${LEVELS.map((l) => `<option value="${l.n}" ${l.n === p.level ? 'selected' : ''}>Level ${l.n} – ${esc(l.name)}</option>`).join('')}</select></label>
        <div class="grid2">
          <label class="field"><span>🎯 Wochenziel</span><select id="wgoal">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}" ${n === weekGoal(p) ? 'selected' : ''}>${n} ${n === 1 ? 'Tag' : 'Tage'}</option>`).join('')}</select></label>
          <label class="field"><span>💧 Trinkziel</span><select id="water">${[4, 5, 6, 7, 8, 9, 10].map((n) => `<option value="${n}" ${n === p.waterGoal ? 'selected' : ''}>${n} Gläser</option>`).join('')}</select></label>
        </div>
        <button class="btn soft" id="reassess">Einstufungstest wiederholen</button>
      </section>

      <section class="card stack"><h2>Ausstattung</h2>
        <p class="small muted" style="margin:0">Was hast du zu Hause? Passende Übungen kommen dann auch in deine Challenges.</p>
        <div class="chips-select" role="group" aria-label="Ausstattung">${Object.entries(EQUIPMENT).map(([k, g]) => {
          const on = (p.equipment || []).includes(k);
          return `<button type="button" aria-pressed="${on}" class="${on ? 'selected' : ''}" data-equip="${k}">${g.icon} ${esc(g.label)}</button>`;
        }).join('')}</div>
        <label class="check"><input type="checkbox" id="no-jumps" ${p.noJumps ? 'checked' : ''}><span>Sprünge weglassen<br><span class="small muted">z. B. wegen Nachbarn, Knien oder Beckenboden – du bekommst leise Alternativen.</span></span></label>
      </section>

      <section class="card stack"><h2>Erinnerungen</h2>
        <div class="grid2">
          <label class="field"><span>🌅 Morgens</span><input type="time" id="r-m" value="${p.reminders.morning}"></label>
          <label class="field"><span>🌙 Abends</span><input type="time" id="r-e" value="${p.reminders.evening}"></label>
        </div>
        ${pushHTML()}
        <label class="check" ${pushActive() || pushSupport() === 'ok' ? 'hidden' : ''}><input type="checkbox" id="notify" ${s.settings.notify && notifyState === 'granted' ? 'checked' : ''} ${notifyState === 'unsupported' || notifyState === 'denied' ? 'disabled' : ''}>
          <span>Benachrichtigung zur Erinnerungszeit<br><span class="small muted">${notifyState === 'denied' ? 'Benachrichtigungen sind im Browser blockiert – bitte dort erlauben.' : notifyState === 'unsupported' ? 'Dieser Browser unterstützt keine Benachrichtigungen.' : 'Funktioniert, solange Aufwind geöffnet ist (auch im Hintergrund). Für zuverlässige Erinnerungen zusätzlich den Kalender nutzen.'}</span></span></label>
        ${notifyHTML(p, s)}
        <button class="btn soft" id="ics">Kalender-Erinnerung herunterladen (.ics)</button>
      </section>

      <section class="card stack"><h2>Darstellung</h2>
        <div class="field"><span>Modus</span><div class="seg-ctl" role="radiogroup" aria-label="Hell oder dunkel">${Object.entries(THEMES).map(([k, v]) => {
          const on = k === (THEMES[s.settings.theme] ? s.settings.theme : 'dark');
          return `<button role="radio" aria-checked="${on}" class="${on ? 'on' : ''}" data-theme-set="${k}">${v}</button>`;
        }).join('')}</div></div>
      </section>

      <section class="card stack"><h2>Einstellungen</h2>
        <p class="small muted" style="margin:0">Gelten nur auf diesem Gerät.</p>
        <div class="field"><span>Schriftgröße</span><div class="seg-ctl" role="radiogroup" aria-label="Schriftgröße">${Object.entries(FONT_SIZES).map(([k, v]) => `<button role="radio" aria-checked="${k === (s.settings.fontSize || 'normal')}" class="${k === (s.settings.fontSize || 'normal') ? 'on' : ''}" data-fs="${k}">${v.label}</button>`).join('')}</div></div>
        <div class="field"><span>Pausen zwischen den Übungen</span><div class="seg-ctl" role="radiogroup" aria-label="Pausenlänge">${Object.entries(REST_LABELS).map(([k, v]) => `<button role="radio" aria-checked="${k === (s.settings.rest || 'normal')}" class="${k === (s.settings.rest || 'normal') ? 'on' : ''}" data-rest="${k}">${v}</button>`).join('')}</div></div>
        <label class="check"><input type="checkbox" id="set-speech" ${s.settings.speech ? 'checked' : ''}><span>Sprachansagen im Workout</span></label>
        <label class="check"><input type="checkbox" id="set-sound" ${s.settings.sound ? 'checked' : ''}><span>Signaltöne im Workout</span></label>
      </section>

      <section class="card stack"><h2>Familie</h2>
        ${s.profiles.map((x) => `<div class="row spread"><span>${x.emoji} ${esc(x.name)} ${x.id === p.id ? '<span class="small muted">(aktiv)</span>' : ''}</span>
          ${x.id === p.id ? '' : `<button class="btn soft sm" data-switch="${x.id}">Wechseln</button>`}</div>`).join('')}
        ${s.profiles.length > 1 ? `<label class="field"><span>👨‍👩‍👧 Gemeinsames Wochenziel (Minuten)</span><input type="number" id="fam-goal" inputmode="numeric" min="30" max="3000" step="10" value="${famGoal}"></label>` : '<p class="small muted" style="margin:0">Leg weitere Profile an, dann sammelt ihr in der Familien-Challenge gemeinsam Minuten.</p>'}
        <a class="btn ghost" href="#/neu">${ICON.plus}Profil hinzufügen</a>
      </section>

      ${syncSectionHTML()}

      <section class="card stack" id="data-card"><h2>Daten und Datenschutz</h2>
        <ul class="trend-lines small" style="margin:0">
          <li><b>Auf diesem Gerät:</b> alle Profile und Einträge im Browser-Speicher, Verläufe importierter Einheiten (Puls, Watt, Strecke) in der Browser-Datenbank.</li>
          ${syncCode() ? '<li><b>Geräte-Abgleich:</b> zusätzlich eine verschlüsselte Kopie auf dem Server – lesbar nur mit deinem Verbindungscode.</li>' : ''}
          ${pushActive() ? '<li><b>Push-Erinnerungen:</b> Der Server kennt Vornamen, Zeitzone, Uhrzeiten und Erinnerungstage – keine Gesundheitswerte.</li>' : ''}
          <li>Kein Konto, keine Werbung, keine Weitergabe. Aufwind ist kein Medizinprodukt; eine rechtliche Prüfung (z. B. DSGVO) hat nicht stattgefunden.</li>
        </ul>
        <button class="btn soft" id="export">Sicherung exportieren (alle Profile, mit Verläufen)</button>
        <label class="btn soft">Sicherung importieren<input type="file" id="import" accept="application/json,.json" hidden></label>
        <p class="small muted" style="margin:0">Einzelne Einträge löschst du direkt dort, wo sie stehen (Einheiten, Gewicht, Mahlzeiten, Beschwerden, Tagebuch, Importe).</p>
        <button class="btn danger" id="delete">Profil „${esc(p.name)}“ löschen</button>
        <button class="btn danger ghost" id="wipe">Alle Daten auf diesem Gerät löschen</button>
      </section>

      <section class="warn small"><b>⚕️ Wichtig:</b> Aufwind ersetzt keine ärztliche Beratung. Bei Vorerkrankungen vor dem Start ärztlich abklären lassen.
        Hör auf deinen Körper: Bei Brustschmerz, starker Atemnot, Schwindel oder Gelenkschmerz sofort aufhören.</section>
      <p class="center small muted">Aufwind v${VERSION}</p>
    </div>`;

  bindRoadProfile(p);
  $('#save-why').addEventListener('click', () => {
    p.why = $('#why').value.trim();
    p.plan = { morning: $('#plan-m').value, evening: $('#plan-e').value };
    store.save();
    toast('Gespeichert 💚');
  });
  $('#lvl').addEventListener('change', (e) => { store.setLevel(p, Number(e.target.value)); finishUpdate(p); toast('Level geändert'); renderProfile(p); });
  $('#wgoal').addEventListener('change', (e) => { p.weekGoals[weekStart()] = Number(e.target.value); p.weekGoalDefault = Number(e.target.value); store.save(); toast('Wochenziel gespeichert'); });
  $('#water').addEventListener('change', (e) => { p.waterGoal = Number(e.target.value); store.save(); toast('Trinkziel gespeichert'); });
  $('#reassess').addEventListener('click', () => reassess(p));
  $$('[data-equip]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.equip;
    const list = p.equipment || [];
    p.equipment = list.includes(k) ? list.filter((x) => x !== k) : [...list, k];
    store.save();
    renderProfile(p);
    $(`[data-equip="${k}"]`)?.focus();
  }));
  $('#no-jumps').addEventListener('change', (e) => { p.noJumps = e.target.checked; store.save(); toast(e.target.checked ? 'Sprünge werden weggelassen' : 'Sprünge sind wieder dabei'); });
  const saveRem = () => { p.reminders = { morning: $('#r-m').value || '07:30', evening: $('#r-e').value || '19:00' }; store.save(); syncPush(); };
  $('#push')?.addEventListener('change', async (e) => {
    e.target.disabled = true;
    if (e.target.checked) {
      const ok = await enablePush().catch(() => false);
      toast(ok ? '🔔 Erinnerungen kommen jetzt auch bei geschlossener App' : 'Push-Erinnerungen ließen sich nicht einschalten – Benachrichtigungen erlaubt?', 3500);
    } else {
      await disablePush();
      toast('Push-Erinnerungen ausgeschaltet');
    }
    renderProfile(p);
  });
  $('#r-m').addEventListener('change', saveRem);
  $('#r-e').addEventListener('change', saveRem);
  $('#notify').addEventListener('change', async (e) => {
    if (e.target.checked) {
      const ok = await enableNotifications();
      s.settings.notify = ok;
      e.target.checked = ok;
      toast(ok ? '🔔 Erinnerungen aktiviert' : 'Benachrichtigungen wurden nicht erlaubt');
    } else s.settings.notify = false;
    store.save();
    startReminders();
  });
  $('#ics').addEventListener('click', () => { saveRem(); download('aufwind-erinnerungen.ics', buildICS(p), 'text/calendar'); });
  bindNotify(p);
  $('#set-speech').addEventListener('change', (e) => { s.settings.speech = e.target.checked; store.save(); });
  $$('[data-fs]').forEach((b) => b.addEventListener('click', () => { s.settings.fontSize = b.dataset.fs; applyFontSize(); store.save(); renderProfile(p); $(`[data-fs="${b.dataset.fs}"]`)?.focus(); }));
  $$('[data-theme-set]').forEach((b) => b.addEventListener('click', () => { s.settings.theme = b.dataset.themeSet; applyFontSize(); store.save(); renderProfile(p); $(`[data-theme-set="${b.dataset.themeSet}"]`)?.focus(); }));
  $$('[data-rest]').forEach((b) => b.addEventListener('click', () => { s.settings.rest = b.dataset.rest; store.save(); renderProfile(p); $(`[data-rest="${b.dataset.rest}"]`)?.focus(); }));
  $('#set-sound').addEventListener('change', (e) => { s.settings.sound = e.target.checked; store.save(); });
  $('#fam-goal')?.addEventListener('change', (e) => { const v = Number(e.target.value); if (v > 0) { s.settings.familyGoal = v; s.settings.familyGoalAt = new Date().toISOString(); store.save(); toast('Familienziel gespeichert'); } });
  $$('[data-switch]').forEach((b) => b.addEventListener('click', () => { store.switchProfile(b.dataset.switch); location.hash = '#/heute'; }));
  bindSyncSection(p);
  $('#export').addEventListener('click', async () => {
    const data = JSON.parse(store.exportJSON());
    data.streams = await allStreams().catch(() => ({}));
    download(`aufwind-sicherung-${toKey()}.json`, JSON.stringify(data));
  });
  $('#import').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!confirm('Die Sicherung ersetzt alle aktuellen Daten auf diesem Gerät. Fortfahren?')) return;
    try {
      const text = await f.text();
      store.importJSON(text);
      const streams = JSON.parse(text).streams || {};
      for (const [id, st] of Object.entries(streams)) if (st) await putStream(id, st).catch(() => {});
      toast('Sicherung geladen ✓'); route();
    } catch (err) { toast(err.message); }
  });
  $('#delete').addEventListener('click', () => {
    if (prompt(`Zum Löschen bitte „${p.name}“ eintippen:`) === p.name) {
      deleteStreams(p.sessions.filter((x) => x.hasStream).map((x) => x.id)); // auch die Verläufe in der Browser-Datenbank
      store.deleteProfile(p.id); location.hash = '#/heute'; route();
    }
  });
  $('#wipe').addEventListener('click', () => wipeAll());
}

/** Alle Daten löschen (§28): Profile, Verläufe, Push-Abo, wahlweise die Server-Kopie des Abgleichs. */
function wipeAll() {
  const s = store.getState();
  const sync = !!syncCode();
  openSheet(`<h2>Alle Daten löschen</h2>
    <p>Gelöscht werden auf diesem Gerät: <b>${s.profiles.length} ${s.profiles.length === 1 ? 'Profil' : 'Profile'}</b> mit allen Einheiten, Messwerten, Mahlzeiten, Beschwerden und Tagebuch, die Verläufe importierter Einheiten und die Einstellungen.${pushActive() ? ' Das Push-Abo wird beim Server abgemeldet.' : ''}</p>
    ${sync ? '<label class="check"><input type="checkbox" id="w-remote" checked><span>Auch die verschlüsselte Kopie auf dem Server löschen<br><span class="small muted">Andere verbundene Geräte behalten ihre eigenen Daten, gleichen danach aber nicht mehr ab.</span></span></label>' : ''}
    <p class="small muted">Das lässt sich nicht rückgängig machen. Exportiere vorher eine Sicherung, wenn du die Daten behalten willst.</p>
    <label class="field"><span>Zum Bestätigen LÖSCHEN eintippen</span><input id="w-confirm" autocomplete="off" autocapitalize="characters"></label>
    <div class="row"><button class="btn ghost" id="w-cancel">Abbrechen</button><button class="btn danger" id="w-go" disabled style="flex:1">Endgültig löschen</button></div>`);
  const go = $('#w-go');
  $('#w-confirm').addEventListener('input', (e) => { go.disabled = e.target.value.trim().toUpperCase() !== 'LÖSCHEN'; });
  $('#w-cancel').addEventListener('click', () => closeSheet());
  go.addEventListener('click', async () => {
    go.disabled = true; go.textContent = 'Lösche …';
    const problems = [];
    if (pushActive()) await disablePush().catch(() => problems.push('Push-Abo'));
    if (sync && $('#w-remote')?.checked) await deleteRemote().catch(() => problems.push('Server-Kopie'));
    else if (sync) leaveSync();
    await clearStreams().catch(() => {});
    await dropDatabase();
    store.wipe();
    if (problems.length) alert(`Auf diesem Gerät ist alles gelöscht. Nicht erreicht: ${problems.join(', ')} – bitte später erneut versuchen (Server offline?).`);
    location.replace(`${location.pathname}#/neu`);
    location.reload();
  });
}

/** Schalter für Push-Erinnerungen (nur wenn der Server eingerichtet ist). */
/** Weitere Erinnerungen (§26): je Art an/aus mit Uhrzeit, Ruhezeit, alles aus. */
function notifyHTML(p, s) {
  const n = p.notify;
  const via = pushActive() ? 'Sie kommen per Push, auch bei geschlossener App.' : s.settings.notify ? 'Sie kommen, solange Aufwind geöffnet ist oder im Hintergrund läuft.' : 'Schalte oben Push oder die Benachrichtigung ein – sonst bleiben sie stumm. Oder lade sie als Kalenderdatei.';
  const time = (k, key = 'at', v = n[k]?.[key]) => `<input type="time" data-nt-at="${k}:${key}" value="${esc(v || '')}" aria-label="${esc(NOTIFY_KINDS[k].label)} – Uhrzeit" ${n.off || !n[k]?.on ? 'disabled' : ''}>`;
  const quietWarn = (k) => (k !== 'water' && n[k]?.on && n.quiet && inQuiet(toMin(n[k].at), n.quiet) ? '<span class="small nt-warn">liegt in der Ruhezeit – kommt nicht</span>' : '');
  const row = (k) => {
    const d = NOTIFY_KINDS[k];
    const extra = k === 'weight' ? `<div class="chips-select nt-days" role="group" aria-label="Wochentage für Gewicht">${DOW_SHORT.map((t, i) => { const on = (n.weight.w || []).includes(i); return `<button type="button" aria-pressed="${on}" class="${on ? 'selected' : ''}" data-nt-w="${i}" ${n.off || !n.weight.on ? 'disabled' : ''}>${t}</button>`; }).join('')}</div>`
      : k === 'water' ? `<div class="nt-water"><label>von ${time('water', 'from')}</label><label>bis ${time('water', 'to')}</label><label>alle <select data-nt-every aria-label="Abstand in Stunden" ${n.off || !n.water.on ? 'disabled' : ''}>${[1, 2, 3, 4].map((h) => `<option value="${h}" ${Number(n.water.every) === h ? 'selected' : ''}>${h} h</option>`).join('')}</select></label></div>${n.water.on ? `<span class="small muted">${waterTimes(n.water).filter((t) => !inQuiet(toMin(t), n.quiet)).join(' · ') || 'keine Zeit außerhalb der Ruhezeit'}</span>` : ''}` : '';
    return `<li class="nt-row"><label class="check"><input type="checkbox" data-nt="${k}" ${n[k]?.on ? 'checked' : ''} ${n.off ? 'disabled' : ''}><span>${esc(d.label)}<br><span class="small muted">${esc(d.hint)}</span></span></label>
      ${k === 'water' ? '' : time(k)}${extra}${quietWarn(k)}</li>`;
  };
  const next = notifyEntries(p).filter((e) => e.d).map((e) => e.d.length).reduce((a, b) => a + b, 0);
  return `<div class="nt-box" id="nt-box"><h3>Weitere Erinnerungen</h3><p class="small muted" style="margin:0">Alle sind freiwillig und starten ausgeschaltet. ${via}</p>
    <ul class="nt-list">${Object.keys(NOTIFY_KINDS).map(row).join('')}</ul>
    <div class="nt-quiet"><label class="check"><input type="checkbox" id="nt-qon" ${n.quiet ? 'checked' : ''} ${n.off ? 'disabled' : ''}><span>Ruhezeit – keine Erinnerung</span></label>
      <label>von <input type="time" id="nt-qf" value="${esc(n.quiet?.from || '22:00')}" ${n.off || !n.quiet ? 'disabled' : ''}></label><label>bis <input type="time" id="nt-qt" value="${esc(n.quiet?.to || '07:00')}" ${n.off || !n.quiet ? 'disabled' : ''}></label></div>
    <p class="small muted">Die Ruhezeit gilt auch für Morgen- und Abend-Challenge. Trainings-Erinnerungen entfallen an Tagen, die im Kalender als krank, Urlaub oder trainingsfrei markiert sind, und wenn der Check-in Krankheit oder akute Beschwerden meldet.${next ? ` Termine sind für die nächsten 21 Tage geplant und werden bei jedem Öffnen erneuert.` : ''}</p>
    <label class="check nt-off"><input type="checkbox" id="nt-off" ${n.off ? 'checked' : ''}><span><b>Alle Erinnerungen für ${esc(p.name)} ausschalten</b><br><span class="small muted">Auch Morgen- und Abend-Challenge. Die Einstellungen bleiben erhalten.</span></span></label></div>`;
}
function bindNotify(p) {
  const box = $('#nt-box');
  if (!box) return;
  const commit = (focusSel) => { store.save(); syncPush(); startReminders(); renderProfile(p); if (focusSel) $(focusSel)?.focus(); };
  const n = p.notify;
  $$('[data-nt]', box).forEach((c) => c.addEventListener('change', () => { n[c.dataset.nt].on = c.checked; commit(`[data-nt="${c.dataset.nt}"]`); }));
  $$('[data-nt-at]', box).forEach((c) => c.addEventListener('change', () => { const [k, key] = c.dataset.ntAt.split(':'); if (c.value) { n[k][key] = c.value; commit(`[data-nt-at="${c.dataset.ntAt}"]`); } }));
  $$('[data-nt-w]', box).forEach((b) => b.addEventListener('click', () => { const i = Number(b.dataset.ntW); const w = n.weight.w || []; n.weight.w = w.includes(i) ? w.filter((x) => x !== i) : [...w, i].sort(); commit(`[data-nt-w="${i}"]`); }));
  $('[data-nt-every]', box)?.addEventListener('change', (e) => { n.water.every = Number(e.target.value); commit('[data-nt-every]'); });
  $('#nt-qon').addEventListener('change', (e) => { n.quiet = e.target.checked ? { from: '22:00', to: '07:00' } : null; commit('#nt-qon'); });
  ['#nt-qf', '#nt-qt'].forEach((id) => $(id)?.addEventListener('change', () => { if ($('#nt-qf').value && $('#nt-qt').value) { n.quiet = { from: $('#nt-qf').value, to: $('#nt-qt').value }; commit(id); } }));
  $('#nt-off').addEventListener('change', (e) => { n.off = e.target.checked; toast(n.off ? `Alle Erinnerungen für ${p.name} sind aus` : 'Erinnerungen wieder an'); commit('#nt-off'); });
}

function pushHTML() {
  const sup = pushSupport();
  if (sup === 'unconfigured') return '';
  const on = pushActive();
  const hint = {
    ok: 'Kommt auch, wenn Aufwind geschlossen ist – für alle Profile auf diesem Gerät. Ist die Challenge schon erledigt, bleibt es still.',
    denied: 'Benachrichtigungen sind für Aufwind blockiert – bitte in den Browser- bzw. Handy-Einstellungen erlauben.',
    'ios-install': 'Auf dem iPhone: erst über „Teilen → Zum Home-Bildschirm“ installieren und Aufwind von dort öffnen.',
    unsupported: 'Dieser Browser unterstützt keine Push-Benachrichtigungen.',
  }[sup];
  return `<label class="check"><input type="checkbox" id="push" ${on ? 'checked' : ''} ${sup !== 'ok' && !on ? 'disabled' : ''}>
    <span>Push-Erinnerung zur Erinnerungszeit<br><span class="small muted">${hint}</span></span></label>`;
}

/** Einstufung erneut durchlaufen, ohne Daten zu verlieren. */
function reassess(p) {
  const a = { ...p.answers };
  let qi = 0;
  const draw = () => {
    const q = QUESTIONS[qi];
    const sheet = openSheet(`<div class="progressbar"><i style="width:${(qi / QUESTIONS.length) * 100}%"></i></div>
      <h2>${esc(q.text)}</h2><div class="options">${q.options.map((o, k) => `<button class="option ${a[q.id] === k ? 'selected' : ''}" data-o="${k}">${esc(o)}</button>`).join('')}</div>
      <button class="btn ghost block" data-close style="margin-top:16px">Abbrechen</button>`);
    $$('[data-o]', sheet).forEach((b) => b.addEventListener('click', () => {
      a[q.id] = Number(b.dataset.o);
      if (++qi < QUESTIONS.length) { draw(); return; }
      const last = p.logs.weight.at(-1)?.value;
      const r = assess({ ...a, weightKg: last ?? a.weightKg });
      p.answers = a;
      p.assessment = r;
      closeSheet();
      if (r.level !== p.level && confirm(`Ergebnis: Level ${r.level} (${LEVELS[r.level - 1].name}). Übernehmen?`)) store.setLevel(p, r.level);
      else if (r.level === p.level) toast(`Du bleibst auf Level ${r.level} – passt!`);
      finishUpdate(p);
      renderProfile(p);
    }));
  };
  draw();
}

function buildICS(p) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const day = toKey().replace(/-/g, '');
  const ev = (uid, time, title, desc) => {
    const [h, m] = time.split(':');
    return ['BEGIN:VEVENT', `UID:${uid}-${p.id}@aufwind`, `DTSTAMP:${stamp}`, `DTSTART:${day}T${h}${m}00`, 'DURATION:PT10M',
      'RRULE:FREQ=DAILY', `SUMMARY:${title}`, `DESCRIPTION:${desc}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT'].join('\r\n');
  };
  const anchor = (slot) => (p.plan?.[slot] ? ` ${p.plan[slot]}.` : '');
  const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
  const one = (uid, date, time, title, desc, rule) => ['BEGIN:VEVENT', `UID:${uid}-${p.id}@aufwind`, `DTSTAMP:${stamp}`, `DTSTART:${date.replace(/-/g, '')}T${time.replace(':', '')}00`, 'DURATION:PT10M',
    ...(rule ? [rule] : []), `SUMMARY:${title}`, `DESCRIPTION:${desc}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT'].join('\r\n');
  const more = p.notify?.off ? [] : notifyEntries(p).flatMap((e) => {
    const t = payloadFor(e, '');
    if (e.d) return e.d.map((d) => one(`${e.s}-${d}`, d, e.at, `Aufwind: ${t.title}`, t.body));
    return [one(e.s, toKey(), e.at, `Aufwind: ${t.title}`, t.body, e.w ? `RRULE:FREQ=WEEKLY;BYDAY=${e.w.map((i) => BYDAY[i]).join(',')}` : 'RRULE:FREQ=DAILY')];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Aufwind//DE', 'CALSCALE:GREGORIAN',
    ev('morning', p.reminders.morning, '🌅 Aufwind: Morgen-Challenge', `Ein paar Minuten für dich – öffne Aufwind.${anchor('morning')}`),
    ev('evening', p.reminders.evening, '🌙 Aufwind: Abend-Challenge', `Zeit für deine Abend-Einheit – öffne Aufwind.${anchor('evening')}`),
    ...more,
    'END:VCALENDAR'].join('\r\n');
}

// ---------- Geräte-Abgleich ----------
function syncStatusText(st = syncStatus()) {
  if (st.state === 'syncing') return '⏳ Gleiche ab …';
  if (st.state === 'error') return `⚠️ ${esc(st.error)}`;
  if (st.at) return `✅ Verbunden · zuletzt abgeglichen ${new Date(st.at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
  return '✅ Verbunden';
}

function syncSectionHTML() {
  const code = syncCode();
  return `<section class="card stack" id="sync-card">
    <div class="card-head">${icoTile('swap', 'blue')}<div><h2>Handy & PC verbinden</h2><span class="small muted">Gleicher Stand auf allen Geräten – ohne Konto.</span></div></div>
    ${code ? `
      <p class="small" id="sync-status" style="margin:0">${syncStatusText()}</p>
      <button class="btn" id="sync-show">Weiteres Gerät verbinden</button>
      <div class="grid2"><button class="btn soft" id="sync-now">Jetzt abgleichen</button><button class="btn ghost" id="sync-leave">Trennen</button></div>
    ` : `
      <button class="btn" id="sync-new">Sync einrichten</button>
      <button class="btn soft" id="sync-join">Ich habe schon einen Code</button>
    `}
    <p class="small muted" style="margin:0">🔒 Deine Daten werden auf dem Gerät verschlüsselt, bevor sie gespeichert werden. Ohne deinen Code kann sie niemand lesen – auch der Server nicht.</p>
  </section>`;
}

let unsubSync = null;
function bindSyncSection(p) {
  unsubSync?.();
  unsubSync = onSyncStatus((st) => { const el = $('#sync-status'); if (el) el.innerHTML = syncStatusText(st); });
  $('#sync-new')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Richte ein …';
    try { await setupSync(); toast('Sync eingerichtet'); renderProfile(p); showSyncCode(); }
    catch (err) { toast(err.message, 4500); e.target.disabled = false; e.target.textContent = 'Sync einrichten'; }
  });
  $('#sync-join')?.addEventListener('click', () => showJoin());
  $('#sync-show')?.addEventListener('click', () => showSyncCode());
  $('#sync-now')?.addEventListener('click', async () => { if (await syncNow()) toast('Abgeglichen ✓'); });
  $('#sync-leave')?.addEventListener('click', () => {
    if (!confirm('Dieses Gerät vom Abgleich trennen? Deine Daten bleiben hier erhalten, werden aber nicht mehr abgeglichen.')) return;
    leaveSync();
    renderProfile(p);
  });
}

async function showSyncCode() {
  const code = syncCode();
  if (!code) return;
  const link = syncLink(code);
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Weiteres Gerät verbinden</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="muted small">Scanne den QR-Code mit dem anderen Gerät – oder gib dort unter <b>Profil → Handy & PC verbinden → Ich habe schon einen Code</b> diesen Code ein:</p>
    <div class="card center" id="qr" style="max-width:260px;margin:0 auto;padding:12px;background:#fff">Lade QR-Code …</div>
    <p class="center" style="font-family:ui-monospace,monospace;font-weight:700;font-size:1.05rem;letter-spacing:.04em;margin:16px 0 8px">${formatCode(code)}</p>
    <button class="btn soft block" id="copy-link">Link kopieren</button>
    <p class="small muted" style="margin-top:12px">⚠️ Wer diesen Code hat, kann deine Daten sehen und ändern. Teile ihn nur mit deinen eigenen Geräten oder deiner Familie.</p>`);
  try { $('#qr', sheet).innerHTML = await qrSVG(link); } catch (e) { $('#qr', sheet).textContent = e.message; }
  $('#copy-link', sheet).addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); toast('Link kopiert ✓'); } catch { prompt('Link kopieren:', link); }
  });
}

function showJoin(prefill = '') {
  const sheet = openSheet(`<div class="row spread"><h2 style="margin:0">Mit Code verbinden</h2><button class="icon-btn" data-close aria-label="Schließen">${ICON.close}</button></div>
    <p class="muted small">Den Code findest du auf dem ersten Gerät unter <b>Profil → Handy & PC verbinden → Weiteres Gerät verbinden</b>.</p>
    <label class="field"><span>Sync-Code</span><input type="text" id="join-code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-…" value="${esc(formatCode(prefill))}"></label>
    <p class="small muted">Profile, die schon auf diesem Gerät sind, werden mit dem gemeinsamen Stand zusammengeführt – es geht nichts verloren.</p>
    <button class="btn block" id="join-go">Verbinden</button>`);
  const btn = $('#join-go', sheet);
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Verbinde …';
    try {
      await joinSync($('#join-code', sheet).value);
      closeSheet();
      toast('Verbunden – dein Stand ist jetzt auf diesem Gerät.', 4000);
      confetti({ count: 60 });
      location.hash = store.activeProfile() ? '#/heute' : '#/neu';
      route();
    } catch (e) {
      toast(e.message, 4500);
      btn.disabled = false;
      btn.textContent = 'Verbinden';
    }
  });
}

// ---------- Start ----------
/** Hinweis, wenn eine neue Version bereitsteht – der laufende Code ist dann noch der alte. */
function showUpdateBar() {
  if ($('#update-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'update-bar';
  bar.className = 'update-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = '<span>✨ Neue Version von Aufwind ist da.</span><button type="button" class="btn light sm">Neu laden</button>';
  $('button', bar).addEventListener('click', () => location.reload());
  document.body.appendChild(bar);
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // Beim Zurückkehren in die App nach einer neuen Version schauen
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) showUpdateBar(); });
}
applyFontSize();
systemDark.addEventListener('change', () => { if (store.getState().settings.theme === 'auto') applyFontSize(); });
route();
startReminders();
syncPush();
startSync(onRemoteChange);
