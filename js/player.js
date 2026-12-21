// Geführter Workout-Modus: Übung → Pause → nächste Übung, mit Timer, Ton und Sprachansage.
import { byId, CATEGORIES } from './data/exercises.js';
import { esc, fmtAmount, fmtClock } from './ui.js';
import { mountFigure, hasFigure } from './figure.js';
import { confetti, haptic } from './confetti.js';
import { ICON } from './icons.js';

const REST_FACTOR = { kurz: 0.6, normal: 1, lang: 1.5 };

let audioCtx;
function beep(freq = 880, ms = 150) {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.2, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + ms / 1000);
    o.connect(g).connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + ms / 1000);
  } catch { /* kein Audio */ }
}

/** Ansage-Text: auf der Rolle mit Wattbereich und Trittfrequenz, sonst nur der erste Teil des Hinweises. */
function spokenLabel(ex, label) {
  if (ex.id !== 'rolle') return label.split(/ – | · /)[0];
  return label.replace(/ · /g, ', ').replace(/(\d+)–(\d+) W/, '$1 bis $2 Watt').replace('U/min', 'Umdrehungen').replace(/(\d+)–(\d+)/g, '$1 bis $2').replace('/10', ' von 10');
}

function say(text, enabled) {
  if (!enabled || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE';
  u.rate = 1;
  speechSynthesis.speak(u);
}

/**
 * @param {object} challenge  aus challenges.js
 * @param {{speech:boolean, sound:boolean, rest?:'kurz'|'normal'|'lang'}} settings
 * @param {(result:{feedback:string, durationSec:number, partial?:boolean, doneSteps?:number}|null)=>void} onDone  null = abgebrochen
 * @param {{allowPartial?:boolean, history?:(id:string)=>({last:number,best:number}|null)}} [opts]
 *   allowPartial: beim Abbrechen darf der geschaffte Teil gespeichert werden; history: Verlauf je Übung für „Letztes Mal / Bestwert“
 * Ergebnis enthält `done`: tatsächlich geschaffte Sätze [{ id, amount }] (Wdh. per −/+ angepasst, übersprungene fehlen).
 */
export function runPlayer(challenge, settings, onDone, { allowPartial = false, history = null } = {}) {
  const root = document.createElement('div');
  root.className = 'player';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.tabIndex = -1;
  const returnFocus = document.activeElement;
  document.body.appendChild(root);

  let wakeLock = null;
  navigator.wakeLock?.request('screen').then((l) => (wakeLock = l)).catch(() => {});

  const steps = challenge.steps;
  const startedAt = Date.now();
  // Pausenlänge aus den Einstellungen (Programme ohne Pause bleiben ohne Pause, Intervalle behalten ihre feste Pause)
  const restSec = !challenge.rest ? 0 : challenge.fixedRest ? challenge.rest
    : Math.max(10, Math.round((challenge.rest * (REST_FACTOR[settings.rest] || 1)) / 5) * 5);
  // Übung eines Schritts; step.unit überschreibt die Einheit (Intervall: Wdh.-Übung läuft auf Zeit)
  const exOf = (step) => (step?.unit ? { ...byId[step.id], unit: step.unit } : step && byId[step.id]);
  let idx = 0;
  let phase = 'intro'; // intro | work | rest | done
  let remaining = 0;
  let total = 0;
  let paused = false;
  let side = 1; // für perSide-Zeitübungen
  let timer = null;
  let quitting = false; // Abbrechen-Abfrage offen
  let actual = 0; // tatsächliche Wiederholungen der aktuellen Übung (per −/+ anpassbar)
  const done = {}; // Schritt-Index → geschaffte Menge
  // Intervall-Zeiten von Wdh.-Übungen nicht als Wiederholungen in den Verlauf schreiben
  const doneList = () => Object.entries(done).filter(([i]) => !steps[i].unit || steps[i].unit === byId[steps[i].id].unit)
    .map(([i, amount]) => ({ id: steps[i].id, amount }));
  const short = (ex, n) => (ex.unit === 'wdh' ? `${n}×` : `${n} s`);
  let pausedBeforeQuit = false;
  let hurting = false; // „Tut weh?“-Abfrage offen
  let easierNote = false; // leichtere Variante für die aktuelle Übung anzeigen
  const hurt = []; // Übungen, die heute wegen Beschwerden weggelassen wurden

  const sound = (f, ms) => settings.sound && beep(f, ms);

  function cleanup() {
    clearInterval(timer);
    speechSynthesis?.cancel?.();
    wakeLock?.release?.().catch(() => {});
    document.removeEventListener('visibilitychange', onVis);
    root.remove();
    returnFocus?.focus?.();
  }

  function onVis() {
    if (document.visibilityState === 'visible' && wakeLock?.released !== false) {
      navigator.wakeLock?.request('screen').then((l) => (wakeLock = l)).catch(() => {});
    }
  }
  document.addEventListener('visibilitychange', onVis);

  // Takt-Ansage (z. B. Beckenboden: „Anspannen … Lösen“) für Zeitübungen mit `cue: [[Text, Sekunden], …]`
  let cueIdx = -1;
  function updateCue() {
    const ex = phase === 'work' && exOf(steps[idx]);
    if (!ex?.cue) return;
    const cycle = ex.cue.reduce((t, c) => t + c[1], 0);
    let e = (total - remaining) % cycle;
    let i = 0;
    while (i < ex.cue.length - 1 && e >= ex.cue[i][1]) { e -= ex.cue[i][1]; i++; }
    if (i === cueIdx) return;
    const first = cueIdx === -1;
    cueIdx = i;
    const el = root.querySelector('.cue');
    if (el) { el.textContent = ex.cue[i][0]; el.dataset.phase = String(i); }
    if (first || paused) return; // Start: Übungsname wird gerade angesagt
    if (ex.cue[i][1] >= 3) say(ex.cue[i][0], settings.speech);
    else sound(i === 0 ? 880 : 520, 60);
    haptic(i === 0 ? 12 : 4);
  }

  function startTimer(sec) {
    cueIdx = -1;
    remaining = total = sec;
    clearInterval(timer);
    let last = performance.now();
    timer = setInterval(() => {
      const now = performance.now();
      if (!paused) remaining -= (now - last) / 1000;
      last = now;
      if (!paused && remaining <= 3.05 && remaining > 0 && Math.abs(remaining - Math.round(remaining)) < 0.13) sound(660, 80);
      if (remaining <= 0) {
        clearInterval(timer);
        sound(990, 250);
        next();
      } else updateRing();
    }, 250);
    updateRing();
  }

  function updateRing() {
    const fg = root.querySelector('.fg');
    const cnt = root.querySelector('.count');
    if (fg) fg.style.strokeDashoffset = String(565.5 * (1 - remaining / total));
    if (cnt) cnt.textContent = fmtClock(remaining);
    updateCue();
  }

  function ring(sec) {
    return `<div class="ring-wrap"><svg class="ring" viewBox="0 0 200 200" aria-hidden="true">
      <circle class="bg" cx="100" cy="100" r="90"/><circle class="fg" cx="100" cy="100" r="90" stroke-dasharray="565.5" stroke-dashoffset="0"/></svg>
      <div class="count" aria-live="off">${fmtClock(sec)}</div></div>`;
  }

  function header() {
    // Fortschritt als Segmente (eins je Übung) – zeigt auf einen Blick, wie viel noch kommt
    const segs = steps.length <= 40
      ? `<div class="seg-progress" aria-hidden="true">${steps.map((_, i) => `<i class="${i < idx || (i === idx && phase === 'rest') ? 'done' : i === idx ? 'cur' : ''}"></i>`).join('')}</div>`
      : `<div class="progressbar" style="margin:12px 0 0"><i style="width:${Math.round((idx / steps.length) * 100)}%"></i></div>`;
    return `<div class="row spread"><button class="icon-btn" data-act="quit" aria-label="Beenden">${ICON.close}</button>
      <span class="muted small">${Math.min(idx + 1, steps.length)} / ${steps.length}${(() => { const r = steps[Math.min(idx, steps.length - 1)].round; return challenge.rounds > 1 && r ? ` · Runde ${r}/${challenge.rounds}` : ''; })()}</span>
      <button class="icon-btn" data-act="back" aria-label="${phase === 'rest' || idx > 0 ? 'Zurück zur vorigen Übung' : 'Übung neu starten'}">${ICON.back}</button></div>
      ${segs}`;
  }

  /** Vorschau im Intro: Rolle als Abschnitte, sonst die Übungen mit Menge (je einmal). */
  function preview() {
    const seen = new Set();
    const items = [];
    for (const st of steps) {
      const ex = exOf(st);
      if (st.id === 'rolle') items.push(`<li><b>${fmtClock(st.amount)}</b> ${esc(st.label || ex.name)}</li>`);
      else if (!seen.has(st.id)) { seen.add(st.id); items.push(`<li><b>${esc(fmtAmount(ex, st.amount))}</b> ${esc(ex.name)}${st.label ? ` <span class="muted">· ${esc(st.label)}</span>` : ''}</li>`); }
    }
    return `<details class="preview"${items.length <= 14 ? ' open' : ''}><summary>Ablauf ansehen</summary><ol>${items.join('')}</ol></details>`;
  }

  function render() {
    cueIdx = -1; // Takt-Text nach dem Neuzeichnen still nachziehen
    const step = steps[idx];
    const ex = exOf(step);
    let body = '';
    let controls = '';

    if (phase === 'intro') {
      body = `<div class="hero-emoji">${challenge.icon}</div><h1>${esc(challenge.title)}</h1>
        <p class="muted">${steps.length} Übungen · ca. ${challenge.minutes} Min</p>
        ${challenge.interval
          ? `<div class="banner small" style="text-align:left"><b>Intervall-Modus:</b> ${steps.find((s) => s.unit)?.amount ?? ''} Sekunden Vollgas, ${restSec} Sekunden Pause – so viele saubere Wiederholungen wie möglich.</div>
             <div class="warn small" style="text-align:left">Bei Schmerzen, Brustenge oder Schwindel sofort aufhören.</div>`
          : challenge.slot === 'road'
            ? `<div class="warn small" style="text-align:left">${challenge.type === 'rad' ? 'Harte Abschnitte dürfen fordern, die lockeren sind wirklich locker.' : 'Saubere Technik vor Tempo: Bauch fest, Rücken gerade, kontrolliert absenken.'} Bei Schmerzen, Brustenge oder Schwindel sofort aufhören.</div>`
          : `<div class="warn small" style="text-align:left">Bewege dich in deinem Tempo. Du solltest noch sprechen können.
        Bei Schmerzen, Brustenge oder Schwindel sofort aufhören.</div>`}`;
      body += preview();
      controls = `<button class="btn block" data-act="start">Los geht's</button>`;
      body += '<p class="swipe-hint">Tipp: Im Workout nach links wischen = weiter, nach rechts = zurück.</p>';
    } else if (phase === 'work') {
      const timed = ex.unit === 'sek';
      body = `${hasFigure(ex.id) ? '<div class="fig-stage" id="fig"></div>' : `<div class="ex-icon">${ex.icon}</div>`}
        <h1>${esc(ex.name)}</h1>
        <p class="muted">${step.label ? esc(step.label) : CATEGORIES[ex.cat].label}${ex.perSide && timed ? ` · ${side === 1 ? 'erste' : 'zweite'} Seite` : ''}${step.unit && byId[ex.id].unit === 'wdh' ? ' · so viele wie möglich' : ''}</p>
        ${timed && ex.cue ? `<div class="cue" data-phase="0" aria-live="polite">${esc(ex.cue[0][0])}</div>` : ''}
        ${timed ? ring(step.amount) : `<div class="rep-adjust"><button class="icon-btn" data-act="rep-" aria-label="Eine Wiederholung weniger">${ICON.minus}</button>
          <div class="count" aria-live="polite">${actual}×</div><button class="icon-btn" data-act="rep+" aria-label="Eine Wiederholung mehr">${ICON.plus}</button></div>
          <p class="small muted">${ex.perSide ? 'je Seite · ' : ''}in deinem Tempo – mehr oder weniger geschafft? Einfach anpassen.</p>`}
        ${(() => { const h = history?.(ex.id); return h ? `<p class="small hist">Letztes Mal <b>${short(ex, h.last)}</b> · Bestwert <b>${short(ex, h.best)}</b></p>` : ''; })()}
        <details><summary>So geht's</summary><ol class="steps">${ex.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
          <p class="small"><b>Tipp:</b> ${esc(ex.tip)}</p>
          ${ex.common?.length ? `<p class="small" style="margin-bottom:4px"><b>Typische Fehler</b></p><ul class="common">${ex.common.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}</details>
        ${easierNote ? `<div class="banner small easier"><b>Leichter:</b> ${esc(ex.easier)}</div>` : `<p class="small muted"><b>Zu schwer?</b> ${esc(ex.easier)}</p>`}
        <button type="button" class="link-btn hurt-btn" data-act="hurt">Tut weh?</button>`;
      controls = timed
        ? `<button class="btn ghost" data-act="pause">${paused ? 'Weiter' : 'Pause'}</button><button class="btn soft" data-act="skip">Überspringen</button>`
        : `<button class="btn ghost" data-act="skip">Überspringen</button><button class="btn" data-act="next">✓ Geschafft</button>`;
    } else if (phase === 'rest') {
      const nx = exOf(steps[idx + 1]);
      const cur = steps[idx], nxt = steps[idx + 1];
      const roundEnd = cur.round && cur.round !== nxt.round;
      const head = roundEnd ? (nxt.round ? `Runde ${cur.round} geschafft` : 'Zirkel geschafft') : challenge.interval ? 'Pause' : 'Kurz durchatmen';
      body = `<h2 class="rest">${head}</h2>${roundEnd ? `<p class="muted round-note">${nxt.round ? `Gleich Runde ${nxt.round} von ${challenge.rounds}` : 'Jetzt noch der Abschluss'}</p>` : ''}${ring(restSec)}
        <div class="next-up">${hasFigure(nx.id) ? '<div class="fig-stage small" id="fig-next"></div>' : `<div class="ex-icon">${nx.icon}</div>`}
          <div><div class="eyebrow">Als Nächstes</div><h3>${esc(nx.name)}</h3><p class="small muted">${esc(fmtAmount(nx, steps[idx + 1].amount))}</p></div></div>`;
      controls = `<button class="btn ghost" data-act="pause">${paused ? 'Weiter' : 'Pause'}</button><button class="btn soft" data-act="more">+15 s</button><button class="btn" data-act="skip">Los</button>`;
    } else if (phase === 'done') {
      const min = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
      body = `<div class="hero-emoji">🎉</div><h1>Geschafft!</h1><p>${min} Minute${min > 1 ? 'n' : ''} Bewegung – stark.</p>
        <p class="muted">Wie war's? Danach richtet sich die nächste Planung.</p>
        <div class="feedback">
          <button class="btn soft" data-fb="leicht">😌 Zu leicht – gerne mehr</button>
          <button class="btn" data-fb="passt">👍 Angemessen</button>
          <button class="btn soft" data-fb="schwer">😮‍💨 Zu anstrengend</button>
          <button class="btn ghost" data-fb="beschwerden">🩹 Beschwerden aufgetreten</button>
          ${allowPartial ? '<button class="btn ghost" data-fb="unvollstaendig">⏹ Nicht vollständig geschafft</button>' : ''}
        </div>`;
    }

    if (quitting) {
      const doneSteps = finishedSteps();
      const min = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
      const canSave = allowPartial && doneSteps > 0;
      body = `<div class="hero-emoji">⏸</div><h1>Aufhören?</h1>
        ${canSave ? `<p>Du hast schon <b>${doneSteps} von ${steps.length}</b> Übungen geschafft (ca. ${min} Min). Das zählt!</p>` : '<p class="muted">Kein Problem – jeder Tag ist anders.</p>'}`;
      controls = `<div class="feedback">
        ${canSave ? '<button class="btn" data-act="save-partial">Geschafftes speichern</button>' : ''}
        <button class="btn soft" data-act="resume">Weitermachen</button>
        <button class="btn ghost" data-act="discard">${canSave ? 'Verwerfen' : 'Beenden'}</button></div>`;
    }

    if (hurting && !quitting) {
      body = `<h1>Tut weh?</h1>
        <div class="warn small" style="text-align:left">Stechender, ausstrahlender oder zunehmender Schmerz: sofort aufhören. Wenn es nicht schnell abklingt, ärztlich oder physiotherapeutisch abklären lassen.</div>
        <p class="muted">Bei leichtem Ziehen: ${esc(ex.easier)}</p>`;
      controls = `<div class="feedback">
        <button class="btn soft" data-act="hurt-easier">Leichter weitermachen</button>
        <button class="btn soft" data-act="hurt-drop">${esc(ex.name)} heute weglassen</button>
        <button class="btn ghost" data-act="quit">Training beenden</button>
        <button class="btn ghost" data-act="hurt-back">Zurück, geht doch</button></div>`;
    }

    root.classList.toggle('resting', phase === 'rest');
    root.innerHTML = `${phase === 'done' || phase === 'intro' || quitting ? `<div class="row"><button class="icon-btn" data-act="${quitting ? 'resume' : 'quit'}" aria-label="${quitting ? 'Zurück zur Übung' : 'Schließen'}">${ICON.close}</button></div>` : header()}
      <div class="player-body">${body}</div><div class="player-controls">${controls}</div>`;
    const stage = root.querySelector('#fig');
    if (stage && ex) mountFigure(stage, ex.id, { size: 220 });
    const nextStage = root.querySelector('#fig-next');
    if (nextStage) mountFigure(nextStage, steps[idx + 1].id, { size: 120 });
  }

  /** Vollständig geschaffte Übungen (in der Pause zählt die gerade beendete mit). */
  function finishedSteps() {
    return Math.min(steps.length, phase === 'rest' ? idx + 1 : idx);
  }

  function enterWork() {
    phase = 'work';
    side = 1;
    easierNote = false;
    paused = false;
    const step = steps[idx];
    const ex = exOf(step);
    actual = step.amount;
    render();
    say(`${ex.name}${step.label ? `, ${spokenLabel(ex, step.label)}` : ''}. ${fmtAmount(ex, step.amount).replace('Sek', 'Sekunden').replace('Min', 'Minuten').replace('×', ' mal')}`, settings.speech);
    if (ex.unit === 'sek') startTimer(step.amount);
  }

  function next(skipped = false) {
    const step = steps[idx];
    const ex = exOf(step);
    if (phase === 'work' && ex.unit === 'sek' && ex.perSide && side === 1 && !skipped) {
      side = 2;
      render();
      say('Seite wechseln', settings.speech);
      startTimer(step.amount);
      return;
    }
    clearInterval(timer);
    if (phase === 'work') {
      if (skipped) delete done[idx];
      else done[idx] = ex.unit === 'sek' ? step.amount : actual;
    }
    if (phase === 'work' && idx < steps.length - 1 && !restSec) {
      // Intervall-Modus (Programme): direkt weiter ohne Pause
      idx++;
      sound(1320, 120);
      enterWork();
    } else if (phase === 'work' && idx < steps.length - 1) {
      phase = 'rest';
      paused = false;
      render();
      say(`Pause. Als Nächstes: ${byId[steps[idx + 1].id].name}`, settings.speech);
      startTimer(restSec);
    } else if (phase === 'rest') {
      idx++;
      enterWork();
    } else {
      idx = steps.length;
      phase = 'done';
      render();
      confetti();
      haptic(30);
      say('Geschafft! Super gemacht.', settings.speech);
    }
  }

  root.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const fb = e.target.closest('[data-fb]')?.dataset.fb;
    if (fb) {
      const durationSec = Math.round((Date.now() - startedAt) / 1000);
      cleanup();
      // Fünf Stufen (§12): Beschwerden zählen als „zu anstrengend“ und werden markiert, „nicht vollständig“ als Teil-Einheit
      if (fb === 'beschwerden') onDone({ feedback: 'schwer', rated: fb, issue: true, durationSec, done: doneList(), hurt });
      else if (fb === 'unvollstaendig') onDone({ feedback: 'passt', rated: fb, partial: true, durationSec, doneSteps: steps.length, done: doneList(), hurt });
      else onDone({ feedback: fb, rated: fb, durationSec, done: doneList(), hurt });
      return;
    }
    if (act === 'hurt') { hurting = true; pausedBeforeQuit = paused; paused = true; render(); root.querySelector('[data-act="hurt-easier"]')?.focus(); return; }
    if (act === 'hurt-back' || act === 'hurt-easier') {
      hurting = false; paused = pausedBeforeQuit; easierNote = act === 'hurt-easier';
      render(); updateRing(); return;
    }
    if (act === 'hurt-drop') {
      const id = steps[idx].id;
      hurt.push(id);
      for (let i = steps.length - 1; i > idx; i--) if (steps[i].id === id) steps.splice(i, 1);
      hurting = false; paused = false;
      next(true);
      return;
    }
    if (act === 'quit') hurting = false;
    if (act === 'start') enterWork();
    else if (act === 'next') next();
    else if (act === 'skip') next(phase === 'work');
    else if (act === 'rep-' || act === 'rep+') {
      actual = Math.max(0, Math.min(999, actual + (act === 'rep+' ? 1 : -1)));
      const cnt = root.querySelector('.rep-adjust .count');
      if (cnt) cnt.textContent = `${actual}×`;
      haptic(5);
    } else if (act === 'back') {
      // In der Pause: gerade beendete Übung wiederholen; sonst eine zurück (bei der ersten: neu starten)
      clearInterval(timer);
      if (phase === 'work' && idx > 0) idx--;
      enterWork();
    } else if (act === 'more') {
      remaining += 15;
      total += 15;
      updateRing();
    } else if (act === 'pause') {
      paused = !paused;
      render();
      updateRing();
    } else if (act === 'quit') {
      if (phase === 'done' || phase === 'intro') { cleanup(); onDone(null); return; }
      quitting = true;
      pausedBeforeQuit = paused;
      paused = true;
      render();
      root.querySelector('[data-act="resume"]')?.focus();
    } else if (act === 'resume') {
      quitting = false;
      paused = pausedBeforeQuit;
      render();
      updateRing();
    } else if (act === 'discard') {
      cleanup();
      onDone(null);
    } else if (act === 'save-partial') {
      const doneSteps = finishedSteps();
      const durationSec = Math.round((Date.now() - startedAt) / 1000);
      cleanup();
      onDone({ feedback: 'passt', durationSec, partial: true, doneSteps, done: doneList(), hurt });
    }
  });

  // Wischen: nach links = weiter/überspringen, nach rechts = zurück (nur während Übung und Pause)
  let touchX = null, touchY = 0;
  root.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') { touchX = e.clientX; touchY = e.clientY; } });
  root.addEventListener('pointerup', (e) => {
    if (touchX == null) return;
    const dx = e.clientX - touchX, dy = e.clientY - touchY;
    touchX = null;
    if (quitting || hurting || (phase !== 'work' && phase !== 'rest') || Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.7) return;
    haptic(10);
    if (dx < 0) next(phase === 'work');
    else { clearInterval(timer); if (phase === 'work' && idx > 0) idx--; enterWork(); }
    root.querySelector('.player-body')?.classList.add(dx < 0 ? 'swipe-l' : 'swipe-r');
  });
  root.addEventListener('pointercancel', () => { touchX = null; });

  render();
  root.querySelector('[data-act="start"]')?.focus();
}
