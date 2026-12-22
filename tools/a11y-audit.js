// Barrierefreiheits-Prüfung im Browser (WCAG 2.2 AA als Ziel, ab v0.24.0). Wird von tools/smoke-road.mjs je Seite ausgewertet.
// Prüft: zugänglicher Name, Beschriftung von Feldern, Mindestgröße 24×24 px (2.5.8, Ausnahme Links im Fließtext),
// Textkontrast (1.4.3: 4,5:1, groß 3:1), Kontrast von Bedien-Rändern ist nicht Teil dieser Prüfung, doppelte IDs, h1 vorhanden.
// Ergebnis: { name: [...], label: [...], target: [...], contrast: [...], ids: [...], h1 }
(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[hidden],[aria-hidden="true"]'); };
  const desc = (el) => { const t = (el.textContent || el.getAttribute('aria-label') || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 40); return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''} „${t}“`; };
  const nameOf = (el) => {
    const l = el.getAttribute('aria-label'); if (l && l.trim()) return l;
    const by = el.getAttribute('aria-labelledby'); if (by) { const t = by.split(' ').map((i) => document.getElementById(i)?.textContent || '').join(' ').trim(); if (t) return t; }
    if (el.labels && el.labels.length) { const t = [...el.labels].map((x) => x.textContent).join(' ').trim(); if (t) return t; }
    const t = (el.innerText || el.textContent || '').trim(); if (t && !['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return t;
    const img = el.querySelector?.('img[alt]'); if (img?.alt) return img.alt;
    const svgT = el.querySelector?.('svg title'); if (svgT?.textContent) return svgT.textContent;
    if (el.title) return el.title;
    if (el.tagName === 'INPUT' && ['button', 'submit'].includes(el.type) && el.value) return el.value;
    if (el.tagName === 'SVG' || el.tagName === 'svg') { const tt = el.querySelector('title'); if (tt) return tt.textContent; }
    return '';
  };
  const out = { name: [], label: [], target: [], contrast: [], ids: [], h1: !!document.querySelector('#view h1, .view h1') };
  const inter = [...document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="radio"], [tabindex]:not([tabindex="-1"])')].filter(vis);
  for (const el of inter) {
    const isField = ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) && !['button', 'submit', 'checkbox', 'radio', 'range', 'file'].includes(el.type);
    const isCheck = el.tagName === 'INPUT' && ['checkbox', 'radio', 'range', 'file'].includes(el.type);
    if (!nameOf(el)) (isField || isCheck ? out.label : out.name).push(desc(el));
    // Tippfläche: eigenes Rechteck oder das der umschließenden Beschriftung
    let r = el.getBoundingClientRect();
    if (isCheck && el.labels?.[0]) r = el.labels[0].getBoundingClientRect();
    if (el.type === 'file' && el.closest('label')) r = el.closest('label').getBoundingClientRect();
    const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && /\S/.test(el.parentElement?.textContent.replace(el.textContent, '') || '');
    // Ausnahme „gleichwertige Alternative“: Karte mit Auswahlliste daneben (data-target-alt)
    const alt = el.closest('[data-target-alt]') && document.getElementById(el.closest('[data-target-alt]').dataset.targetAlt);
    if (!inline && !alt && (r.width < 24 || r.height < 24) && el.type !== 'file') out.target.push(`${desc(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
  }
  // Kontrast
  const parse = (c) => {
    let m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+%?))?\)/.exec(c);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4])];
    m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)/.exec(c);
    if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] == null ? 1 : Number(m[4])];
    return null;
  };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const blend = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);
  const bgOf = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null; // Verlauf/Bild: nicht sicher prüfbar
      const c = parse(cs.backgroundColor);
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
    }
    let bg = [255, 255, 255, 1];
    if (!layers.length || layers.at(-1)[3] < 1) bg = parse(getComputedStyle(document.body).backgroundColor) || bg;
    for (const l of layers.reverse()) bg = blend(l, bg);
    return bg;
  };
  const seen = new Set();
  const walker = document.createTreeWalker(document.querySelector('#view') || document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || seen.has(el) || !n.textContent.trim() || !vis(el) || el.closest('svg, [disabled], .locked, option')) continue;
    seen.add(el);
    const cs = getComputedStyle(el);
    if (parseFloat(cs.opacity) < 1) continue;
    const fg = parse(cs.color); const bg = bgOf(el);
    if (!fg || !bg) continue;
    const c = blend(fg, bg);
    const L1 = lum(c), L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (ratio < need) out.contrast.push(`${desc(el)} ${ratio.toFixed(2)}:1 (nötig ${need})`);
  }
  const ids = {};
  for (const e of document.querySelectorAll('[id]')) ids[e.id] = (ids[e.id] || 0) + 1;
  out.ids = Object.entries(ids).filter(([, n]) => n > 1).map(([k, n]) => `${k} ×${n}`);
  return out;
})()
