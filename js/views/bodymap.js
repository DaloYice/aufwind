// Körperdarstellung vorne/hinten als SVG (ab v0.22.0): Beschwerdekarte (antippbare Regionen) und Muskelkarte.
// Vereinfachte, geschlechtsneutrale Silhouette; Regionen als Flächen darüber. Vorderansicht: links im Bild = rechte Körperseite.
import { esc } from '../ui.js';

const E = (cx, cy, rx, ry = rx) => ({ t: 'ellipse', cx, cy, rx, ry });
const Rc = (x, y, w, h, r = 6) => ({ t: 'rect', x, y, width: w, height: h, rx: r });
/** Zwei Formen: links im Bild bei x, rechts gespiegelt (200 − x). */
const pair = (f) => [f, { ...f, ...(f.cx != null ? { cx: 200 - f.cx } : { x: 200 - f.x - f.width }) }];

const SIL = `<ellipse cx="100" cy="30" rx="19" ry="23"/><rect x="91" y="48" width="18" height="20" rx="6"/>
  <path d="M62 70 Q100 60 138 70 L146 84 L140 150 Q134 190 134 214 L136 238 Q100 252 64 238 L66 214 Q66 190 60 150 L54 84 Z"/>
  <path d="M56 74 Q42 80 42 104 L40 160 L35 226 Q35 242 43 248 Q52 242 52 226 L58 162 L64 112 Z"/><ellipse cx="43" cy="256" rx="7" ry="11"/>
  <path d="M144 74 Q158 80 158 104 L160 160 L165 226 Q165 242 157 248 Q148 242 148 226 L142 162 L136 112 Z"/><ellipse cx="157" cy="256" rx="7" ry="11"/>
  <path d="M66 234 Q63 282 70 330 L72 350 Q69 382 75 416 L72 428 Q71 437 84 437 L95 435 L93 416 Q97 382 95 350 L97 330 Q101 284 100 246 Z"/>
  <path d="M134 234 Q137 282 130 330 L128 350 Q131 382 125 416 L128 428 Q129 437 116 437 L105 435 L107 416 Q103 382 105 350 L103 330 Q99 284 100 246 Z"/>`;

/** Beschwerde-Regionen: [id, Form]. Vorne: _r links im Bild; hinten: _l links im Bild. */
export const PAIN_SHAPES = {
  front: [
    ['kopf', E(100, 30, 16, 20)], ['brust', E(100, 98, 30, 15)], ['bauch', E(100, 166, 24, 30)],
    ...[['schulter', E(64, 80, 10)], ['oberarm', E(51, 120, 8, 22)], ['handgelenk', E(41, 224, 7, 14)], ['leiste', E(84, 226, 12, 9)],
      ['oberschenkel', E(83, 282, 13, 32)], ['knie', E(83, 340, 10, 10)], ['schienbein', E(83, 382, 8, 22)], ['sprunggelenk', E(84, 424, 9, 8)]]
      .flatMap(([id, f]) => pair(f).map((g, i) => [`${id}_${i ? 'l' : 'r'}`, g])),
  ],
  back: [
    ['nacken', E(100, 60, 11, 10)], ['bws', E(100, 124, 14, 20)], ['lws', E(100, 184, 22, 20)],
    ...[['schulterblatt', E(76, 96, 15, 13)], ['gesaess', E(84, 234, 15, 15)], ['oberschenkel_h', E(83, 290, 13, 30)], ['kniekehle', E(83, 338, 9, 9)],
      ['wade', E(83, 374, 10, 22)], ['achilles', E(84, 422, 7, 10)]]
      .flatMap(([id, f]) => pair(f).map((g, i) => [`${id}_${i ? 'r' : 'l'}`, g])),
  ],
};

/** Muskelgruppen: [id, Formen]. */
export const MUSCLE_SHAPES = {
  front: [
    ['brust', pair(E(85, 98, 14, 11))], ['schulter_v', pair(E(62, 82, 9))], ['bizeps', pair(E(51, 118, 7, 18))], ['unterarm', pair(E(43, 196, 6, 26))],
    ['bauch', [Rc(89, 120, 22, 70, 8)]], ['seitbauch', pair(E(77, 162, 7, 24))], ['hueftbeuger', pair(E(86, 216, 8, 9))],
    ['quadrizeps', pair(E(82, 282, 12, 34))], ['adduktoren', pair(E(95, 262, 4, 18))], ['schienbein', pair(E(82, 384, 6, 22))],
  ],
  back: [
    ['nacken', [E(100, 74, 26, 9)]], ['schulter_h', pair(E(62, 84, 9))], ['ruecken_oben', [E(100, 104, 18, 12)]], ['lat', pair(E(80, 142, 11, 24))],
    ['rueckenstrecker', [E(100, 186, 13, 20)]], ['trizeps', pair(E(51, 120, 7, 18))], ['gesaess', pair(E(86, 234, 14, 15))], ['gesaess_seite', pair(E(69, 218, 5, 9))],
    ['beinbeuger', pair(E(83, 292, 12, 30))], ['waden', pair(E(83, 372, 9, 22))],
  ],
};

const shape = (f, extra = '') => {
  const { t, ...a } = f;
  return `<${t} ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(' ')} ${extra}/>`;
};

/**
 * Eine Ansicht. items: [{ id, shapes:[Form], cls, label, button }]. button → antippbar (Tastatur: Enter/Leertaste).
 */
export function bodySVG(view, items, { title = '' } = {}) {
  return `<figure class="bodymap"><svg viewBox="0 0 200 444" role="${items.some((i) => i.button) ? 'group' : 'img'}" aria-label="${esc(title || (view === 'front' ? 'Körper von vorne' : 'Körper von hinten'))}">
    <g class="bm-sil" aria-hidden="true">${SIL}</g>
    ${items.map((i) => (i.button
      ? `<g class="bm-r ${i.cls || ''}" data-region="${i.id}" role="button" tabindex="0" aria-label="${esc(i.label)}"><title>${esc(i.label)}</title>${i.shapes.map((f) => shape(f)).join('')}</g>`
      : `<g class="bm-m ${i.cls || ''}"><title>${esc(i.label)}</title>${i.shapes.map((f) => shape(f)).join('')}</g>`)).join('')}
  </svg><figcaption class="small muted">${view === 'front' ? 'Vorne' : 'Hinten'}</figcaption></figure>`;
}
