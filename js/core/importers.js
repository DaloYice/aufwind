// Import von Aktivitätsdateien (ab v0.20.0): FIT, TCX, GPX, Strava-CSV, ZIP und .gz – alles lokal im Browser, ohne Bibliothek.
// Reine Funktionen (laufen auch in Node für die Tests). Nichts wird erfunden: fehlende Werte bleiben null.
// GPS-Koordinaten werden nur zur Distanzberechnung gelesen und nicht gespeichert.
import { toKey } from './dates.js';

export const SPORT_LABEL = { rad: 'Radfahren', rolle: 'Rolle / indoor', lauf: 'Laufen', gehen: 'Gehen / Wandern', kraft: 'Kraft / Fitness', sonst: 'Sonstiges' };
/** Sportart der App → Tagesart im Road-Plan (für „absolviert“ im Kalender). */
export const SPORT_TYPE = { rad: 'rad', rolle: 'rad', lauf: 'lauf', gehen: 'gehen', kraft: 'kraft' };
import { streamMetrics } from './endurance.js';
const STEP = 5; // Sekunden je Verlaufspunkt

// ---------- Hilfen ----------
const num = (v) => { const t = String(v ?? '').trim(); if (!t) return null; const n = Number(t.replace(',', '.')); return Number.isFinite(n) ? n : null; }; // leer = unbekannt, nie 0
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
const avg = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
export function fnv(bytes) {
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + '-' + bytes.length.toString(36);
}
const hav = (a, b) => {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

/** Sportart aus Texten der Dateien (FIT-Enum, TCX Sport, GPX type, Strava-Aktivitätsart, deutsch/englisch). */
export function sportOf(s, sub = '') {
  const t = `${s ?? ''} ${sub ?? ''}`.trim().toLowerCase();
  const code = { 1: 'rad', 9: 'lauf', 10: 'gehen', 11: 'gehen' }[t]; // ältere Strava-GPX: Zahlencodes
  if (code) return code;
  if (/virtual|indoor|zwift|trainer|rolle|spinning|heimtrainer/.test(t)) return 'rolle';
  if (/ride|bik|cycl|radfahr|\brad\b|fahrrad|velo/.test(t)) return 'rad';
  if (/run|lauf|jog/.test(t)) return 'lauf';
  if (/walk|hik|wander|geh|spazier/.test(t)) return 'gehen';
  if (/weight|strength|kraft|workout|training|crossfit|fitness|hiit|yoga/.test(t)) return 'kraft';
  return 'sonst';
}

/** Verlauf in 5-s-Schritten (für Diagramme; ohne Koordinaten). points: [{t (s ab Start), hr, pw, cad, spd}] */
function resample(points) {
  if (!points.length) return null;
  const out = { step: STEP, hr: [], pw: [], cad: [], spd: [] };
  const end = points.at(-1).t;
  let j = 0;
  for (let t = 0; t <= end; t += STEP) {
    const bucket = [];
    while (j < points.length && points[j].t < t + STEP) bucket.push(points[j++]);
    for (const k of ['hr', 'pw', 'cad', 'spd']) {
      const v = bucket.map((x) => x[k]).filter((x) => x != null);
      out[k].push(v.length ? Math.round(avg(v) * (k === 'spd' ? 100 : 1)) / (k === 'spd' ? 100 : 1) : null);
    }
  }
  for (const k of ['hr', 'pw', 'cad', 'spd']) if (out[k].every((x) => x == null)) delete out[k];
  return Object.keys(out).length > 1 ? out : null;
}

/** Kennzahlen aus Punkten, wo die Datei keine Zusammenfassung hat. */
function fromPoints(points) {
  const v = (k) => points.map((x) => x[k]).filter((x) => x != null && x > 0);
  const hr = v('hr'), pw = points.map((x) => x.pw).filter((x) => x != null), cad = v('cad');
  return {
    avgHr: hr.length ? Math.round(avg(hr)) : null, maxHr: hr.length ? Math.max(...hr) : null,
    avgPower: pw.length ? Math.round(avg(pw)) : null, maxPower: pw.length ? Math.max(...pw) : null,
    avgCad: cad.length ? Math.round(avg(cad)) : null,
  };
}

/** Einheitliches Ergebnis eines Parsers. */
function activity({ format, sport, name = '', start, elapsedSec, movingSec = null, distanceM = null, elevGain = null, kcal = null, avgHr = null, maxHr = null, avgPower = null, maxPower = null, avgCad = null, points = [], extId = null }) {
  const pts = fromPoints(points);
  const st = new Date(start);
  if (Number.isNaN(st.getTime())) throw new Error('Startzeit nicht erkannt');
  return {
    format, sport, name: String(name || '').trim(), extId, startAt: st.toISOString(), date: toKey(st),
    durationSec: Math.round(movingSec ?? elapsedSec ?? 0), elapsedSec: elapsedSec != null ? Math.round(elapsedSec) : null,
    distanceM: distanceM != null && distanceM > 0 ? Math.round(distanceM) : null, elevGain: elevGain != null ? Math.round(elevGain) : null,
    kcal: kcal != null && kcal > 0 ? Math.round(kcal) : null,
    avgHr: avgHr ?? pts.avgHr, maxHr: maxHr ?? pts.maxHr, avgPower: avgPower ?? pts.avgPower, maxPower: maxPower ?? pts.maxPower, avgCad: avgCad ?? pts.avgCad,
    stream: resample(points),
  };
}

// ---------- FIT (binär) ----------
const FIT_EPOCH = 631065600; // 1989-12-31 in Unix-Sekunden
const FIT_SPORT = { 0: 'sonst', 1: 'lauf', 2: 'rad', 4: 'kraft', 10: 'kraft', 11: 'gehen', 17: 'gehen', 20: 'kraft' };
const INVALID = { 1: 0x7f, 2: 0xff, 0x83: 0x7fff, 0x84: 0xffff, 0x85: 0x7fffffff, 0x86: 0xffffffff, 0x8b: 0xffff, 0x8c: 0xffffffff, 0x0a: 0, 0x0d: 0xff };

function readField(dv, off, size, base, le) {
  const b = base & 0x9f;
  const one = (o) => {
    switch (b) {
      case 0x01: return dv.getInt8(o);
      case 0x02: case 0x00: case 0x0a: case 0x0d: return dv.getUint8(o);
      case 0x83: return dv.getInt16(o, le);
      case 0x84: case 0x8b: return dv.getUint16(o, le);
      case 0x85: return dv.getInt32(o, le);
      case 0x86: case 0x8c: return dv.getUint32(o, le);
      case 0x88: return dv.getFloat32(o, le);
      case 0x89: return dv.getFloat64(o, le);
      default: return null;
    }
  };
  const w = { 0x01: 1, 0x02: 1, 0x00: 1, 0x0a: 1, 0x0d: 1, 0x83: 2, 0x84: 2, 0x8b: 2, 0x85: 4, 0x86: 4, 0x8c: 4, 0x88: 4, 0x89: 8 }[b];
  if (!w || size < w) return null;
  const v = one(off);
  if (v == null || (INVALID[b] !== undefined && v === INVALID[b] && b !== 0x0a)) return null;
  return v;
}

/** FIT-Datei lesen: Session- und Record-Nachrichten. */
export function parseFit(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const hSize = bytes[0];
  if (bytes.length < 14 || String.fromCharCode(...bytes.slice(8, 12)) !== '.FIT') throw new Error('Keine gültige FIT-Datei');
  const end = Math.min(bytes.length, hSize + dv.getUint32(4, true));
  const defs = {};
  const sessions = [], records = [];
  let fileSport = null, lastTs = null, off = hSize;
  while (off < end) {
    const h = bytes[off++];
    let local, compressedTs = null;
    if (h & 0x80) { local = (h >> 5) & 3; compressedTs = h & 0x1f; }
    else if (h & 0x40) {
      local = h & 0x0f;
      const le = bytes[off + 1] === 0;
      const global = dv.getUint16(off + 2, le);
      const n = bytes[off + 4];
      off += 5;
      const fields = [];
      for (let i = 0; i < n; i++, off += 3) fields.push({ num: bytes[off], size: bytes[off + 1], base: bytes[off + 2] });
      let devSize = 0;
      if (h & 0x20) { const nd = bytes[off++]; for (let i = 0; i < nd; i++, off += 3) devSize += bytes[off + 1]; }
      defs[local] = { le, global, fields, devSize };
      continue;
    } else local = h & 0x0f;
    const def = defs[local];
    if (!def) throw new Error('FIT-Datei beschädigt (Daten ohne Definition)');
    const m = {};
    for (const f of def.fields) { m[f.num] = readField(dv, off, f.size, f.base, def.le); off += f.size; }
    off += def.devSize;
    if (m[253] != null) lastTs = m[253];
    else if (compressedTs != null && lastTs != null) { lastTs = lastTs + ((compressedTs - (lastTs & 0x1f)) & 0x1f); m[253] = lastTs; }
    if (def.global === 18) sessions.push(m);
    else if (def.global === 20) records.push(m);
    else if (def.global === 12 && m[0] != null) fileSport = m[0]; // sport-Nachricht
  }
  const s = sessions[0] || {};
  const firstTs = s[2] ?? records.find((r) => r[253] != null)?.[253];
  if (firstTs == null) throw new Error('FIT-Datei ohne Zeitangaben');
  const points = records.filter((r) => r[253] != null).map((r) => ({
    t: r[253] - firstTs, hr: r[3], pw: r[7], cad: r[4], spd: r[73] != null ? r[73] / 1000 : r[6] != null ? r[6] / 1000 : null, dist: r[5] != null ? r[5] / 100 : null,
  }));
  const lastDist = points.map((x) => x.dist).filter((x) => x != null).at(-1) ?? null;
  const sportNum = s[5] ?? fileSport;
  let sport = FIT_SPORT[sportNum] || 'sonst';
  if (sport === 'rad' && [6, 58].includes(s[6])) sport = 'rolle';
  const sum = (k) => sessions.reduce((t, x) => t + (x[k] || 0), 0);
  return activity({
    format: 'FIT', sport, start: (firstTs + FIT_EPOCH) * 1000,
    elapsedSec: sessions.length ? sum(7) / 1000 : points.at(-1)?.t ?? 0, movingSec: sessions.length && sum(8) ? sum(8) / 1000 : null,
    distanceM: sessions.length && sum(9) ? sum(9) / 100 : lastDist, elevGain: s[22] ?? null, kcal: sessions.length && sum(11) ? sum(11) : null,
    avgHr: s[16] ?? null, maxHr: s[17] ?? null, avgPower: s[20] ?? null, maxPower: s[21] ?? null, avgCad: s[18] ?? null, points,
  });
}

// ---------- XML (TCX, GPX) mit einfachen Mustern – reicht für diese flachen Formate ----------
const tag = (xml, name) => { const m = xml.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`)); return m ? m[1].trim() : null; };
const tags = (xml, name) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g'))].map((m) => m[1]);
const attr = (xml, name, a) => { const m = xml.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*\\b${a}="([^"]*)"`)); return m ? m[1] : null; };
const unxml = (s) => String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function parseTcx(text) {
  const act = tag(text, 'Activity');
  if (!act) throw new Error('Keine Aktivität in der TCX-Datei');
  const laps = tags(act, 'Lap');
  const start = tag(act, 'Id') || attr(act, 'Lap', 'StartTime');
  const t0 = Date.parse(start);
  const points = tags(act, 'Trackpoint').map((tp) => {
    const t = Date.parse(tag(tp, 'Time'));
    const hrB = tag(tp, 'HeartRateBpm');
    return { t: (t - t0) / 1000, hr: num(hrB ? tag(hrB, 'Value') : null), cad: num(tag(tp, 'Cadence') ?? tag(tp, 'RunCadence')), pw: num(tag(tp, 'Watts')), spd: num(tag(tp, 'Speed')), dist: num(tag(tp, 'DistanceMeters')) };
  }).filter((x) => Number.isFinite(x.t));
  const lapSum = (k) => { const v = laps.map((l) => num(tag(l.replace(/<Track>[\s\S]*<\/Track>/, ''), k))).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
  const lapHr = laps.map((l) => { const b = tag(l.replace(/<Track>[\s\S]*<\/Track>/, ''), 'AverageHeartRateBpm'); return b ? num(tag(b, 'Value')) : null; });
  const maxHrs = laps.map((l) => { const b = tag(l.replace(/<Track>[\s\S]*<\/Track>/, ''), 'MaximumHeartRateBpm'); return b ? num(tag(b, 'Value')) : null; }).filter((x) => x != null);
  const secs = laps.map((l) => num(tag(l.replace(/<Track>[\s\S]*<\/Track>/, ''), 'TotalTimeSeconds')) || 0);
  const wHr = lapHr.every((x) => x != null) && secs.some(Boolean) ? lapHr.reduce((t, x, i) => t + x * secs[i], 0) / secs.reduce((a, b) => a + b, 0) : null;
  const dists = points.map((x) => x.dist).filter((x) => x != null);
  return activity({
    format: 'TCX', sport: sportOf(attr(text, 'Activity', 'Sport')), name: unxml(tag(act, 'Notes') || ''), start,
    elapsedSec: lapSum('TotalTimeSeconds') ?? points.at(-1)?.t ?? 0, distanceM: lapSum('DistanceMeters') ?? dists.at(-1) ?? null, kcal: lapSum('Calories'),
    avgHr: wHr != null ? Math.round(wHr) : null, maxHr: maxHrs.length ? Math.max(...maxHrs) : null, points,
  });
}

export function parseGpx(text) {
  const trk = tag(text, 'trk');
  if (!trk) throw new Error('Kein Track in der GPX-Datei');
  const pts = [...trk.matchAll(/<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g)].map((m) => {
    const lat = num(m[1].match(/lat="([^"]+)"/)?.[1]), lon = num(m[1].match(/lon="([^"]+)"/)?.[1]);
    const b = m[2];
    return { ll: lat != null && lon != null ? [lat, lon] : null, time: Date.parse(tag(b, 'time')), ele: num(tag(b, 'ele')), hr: num(tag(b, 'hr')), cad: num(tag(b, 'cad')), pw: num(tag(b, 'power') ?? tag(b, 'PowerInWatts')) };
  });
  const timed = pts.filter((x) => Number.isFinite(x.time));
  if (!timed.length) throw new Error('GPX-Datei ohne Zeitangaben');
  let dist = 0, gain = 0;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].ll && pts[i - 1].ll) dist += hav(pts[i - 1].ll, pts[i].ll);
    if (pts[i].ele != null && pts[i - 1].ele != null && pts[i].ele > pts[i - 1].ele) gain += pts[i].ele - pts[i - 1].ele;
  }
  const t0 = timed[0].time;
  let cum = 0;
  const points = timed.map((x, i) => {
    const prev = timed[i - 1];
    const d = prev && prev.ll && x.ll ? hav(prev.ll, x.ll) : 0;
    cum += d;
    const dt = prev ? (x.time - prev.time) / 1000 : 0;
    return { t: (x.time - t0) / 1000, hr: x.hr, cad: x.cad, pw: x.pw, spd: dt > 0 ? d / dt : null };
  });
  return activity({
    format: 'GPX', sport: sportOf(tag(trk, 'type')), name: unxml(tag(trk, 'name') || ''), start: t0,
    elapsedSec: (timed.at(-1).time - t0) / 1000, distanceM: dist || null, elevGain: pts.some((x) => x.ele != null) ? gain : null, points,
  });
}

// ---------- Strava activities.csv ----------
/** CSV mit Anführungszeichen, Kommas und Zeilenumbrüchen in Feldern. */
export function parseCsv(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const COLS = {
  id: ['activity id', 'aktivitäts-id', 'aktivitäts id'], date: ['activity date', 'aktivitätsdatum', 'datum der aktivität'], name: ['activity name', 'aktivitätsname', 'name der aktivität'],
  type: ['activity type', 'aktivitätsart', 'aktivitätstyp', 'sportart'], elapsed: ['elapsed time', 'verstrichene zeit', 'gesamtzeit'], moving: ['moving time', 'bewegungszeit', 'zeit in bewegung'],
  distance: ['distance', 'distanz', 'entfernung'], hrMax: ['max heart rate', 'maximale herzfrequenz', 'max. herzfrequenz'], hrAvg: ['average heart rate', 'durchschnittliche herzfrequenz', 'ø herzfrequenz'],
  watts: ['average watts', 'durchschnittliche leistung', 'durchschnittliche watt'], wattsMax: ['max watts', 'maximale leistung'], kcal: ['calories', 'kalorien'], cad: ['average cadence', 'durchschnittliche trittfrequenz', 'durchschnittliche kadenz'],
  elev: ['elevation gain', 'höhengewinn', 'höhenmeter'], file: ['filename', 'dateiname'],
};
const MONTHS = { jan: 0, feb: 1, mar: 2, mär: 2, apr: 3, may: 4, mai: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, okt: 9, nov: 10, dec: 11, dez: 11 };
/** Strava-Datum („Dec 1, 2026, 6:12:03 AM“ oder „1. Dez. 2026, 06:12:03“) in UTC. null, wenn nicht erkannt. */
export function stravaDate(s) {
  const t = String(s || '').trim();
  let m = t.match(/^([A-Za-zäÄ]{3})[a-z]*\.? (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2}):(\d{2}) ?(AM|PM)?$/i);
  if (m) {
    let h = Number(m[4]);
    if (m[7]) { if (m[7].toUpperCase() === 'PM' && h < 12) h += 12; if (m[7].toUpperCase() === 'AM' && h === 12) h = 0; }
    const mo = MONTHS[m[1].toLowerCase()];
    return mo == null ? null : Date.UTC(Number(m[3]), mo, Number(m[2]), h, Number(m[5]), Number(m[6]));
  }
  m = t.match(/^(\d{1,2})\. ?([A-Za-zäÄ]{3})[a-zä]*\.? (\d{4}),? (\d{1,2}):(\d{2}):(\d{2})$/);
  if (m) { const mo = MONTHS[m[2].toLowerCase()]; return mo == null ? null : Date.UTC(Number(m[3]), mo, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6])); }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return null;
}

/**
 * Strava activities.csv: eine Zeile je Aktivität. Strava schreibt manche Spalten doppelt (z. B. Distance in km und später in m) –
 * deshalb: erste „Distance“ = km, eine spätere = Meter (wenn vorhanden, bevorzugt).
 */
export function parseStravaCsv(text) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  if (rows.length < 2) return { items: [], errors: ['Die CSV-Datei enthält keine Aktivitäten.'] };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (k, last = false) => { const all = head.map((h, i) => (COLS[k].includes(h) ? i : -1)).filter((i) => i >= 0); return all.length ? (last ? all.at(-1) : all[0]) : -1; };
  if (idx('date') < 0 || idx('type') < 0) return { items: [], errors: ['Die CSV-Datei sieht nicht wie ein Strava-Export (activities.csv) aus.'] };
  const items = [], errors = [];
  for (const r of rows.slice(1)) {
    const get = (k, last) => { const i = idx(k, last); return i >= 0 ? r[i] : null; };
    const at = stravaDate(get('date'));
    if (at == null) { errors.push(`Datum nicht erkannt: „${get('date')}“`); continue; }
    const dAll = head.map((h, i) => (COLS.distance.includes(h) ? i : -1)).filter((i) => i >= 0);
    const dist = dAll.length > 1 ? num(r[dAll.at(-1)]) : num(r[dAll[0]]) != null ? num(r[dAll[0]]) * 1000 : null;
    const elapsed = num(get('elapsed', true)) ?? num(get('elapsed'));
    try {
      items.push({
        ...activity({ format: 'CSV', sport: sportOf(get('type')), name: get('name') || '', start: at, elapsedSec: elapsed ?? 0, movingSec: num(get('moving', true)),
          distanceM: dist, elevGain: num(get('elev', true)), kcal: num(get('kcal', true)), avgHr: num(get('hrAvg', true)), maxHr: num(get('hrMax', true)),
          avgPower: num(get('watts', true)), maxPower: num(get('wattsMax', true)), avgCad: num(get('cad', true)) }),
        extId: get('id') ? `strava:${get('id')}` : null, file: get('file') || null,
      });
    } catch (e) { errors.push(e.message); }
  }
  return { items, errors };
}

// ---------- ZIP und GZIP ----------
async function inflate(data, format) {
  const ds = new DecompressionStream(format);
  const out = new Response(new Blob([data]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}
export const gunzip = (data) => inflate(data, 'gzip');

/** Mini-ZIP-Leser (zentrales Verzeichnis, Methoden 0 und 8). Liefert [{name, data}] – lädt nur, was filter() will. */
export async function readZip(buf, filter = () => true) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Keine gültige ZIP-Datei');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = [];
  const dec = new TextDecoder();
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP-Verzeichnis beschädigt');
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (name.endsWith('/') || !filter(name)) continue;
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    const raw = b.subarray(start, start + csize);
    if (method === 0) out.push({ name, data: raw.slice() });
    else if (method === 8) out.push({ name, data: await inflate(raw, 'deflate-raw') });
    else throw new Error(`ZIP-Komprimierung ${method} wird nicht unterstützt`);
  }
  return out;
}

const ACT_FILE = /\.(fit|tcx|gpx)(\.gz)?$/i;
const base = (n) => n.split('/').pop();

/** Eine Aktivitätsdatei (auch .gz) lesen. */
export async function parseFile(name, data) {
  let bytes = data;
  let n = name;
  if (/\.gz$/i.test(n)) { bytes = await gunzip(bytes); n = n.replace(/\.gz$/i, ''); }
  const ext = n.split('.').pop().toLowerCase();
  if (ext === 'fit') return parseFit(bytes);
  const text = new TextDecoder().decode(bytes).trim();
  if (ext === 'tcx') return parseTcx(text);
  if (ext === 'gpx') return parseGpx(text);
  throw new Error('Unbekanntes Dateiformat');
}

/**
 * Beliebige ausgewählte Dateien lesen: einzelne FIT/TCX/GPX(.gz), activities.csv oder das Strava-Export-ZIP.
 * Liefert { items: [aktivität + file + hash], errors: [{file, msg}] }.
 */
export async function parseInputs(files) {
  const items = [], errors = [];
  const push = (a, file, hash) => items.push({ ...a, file, hash });
  for (const f of files) {
    const bytes = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
    try {
      if (/\.zip$/i.test(f.name)) {
        const entries = await readZip(bytes, (n) => /activities\.csv$/i.test(n) || ACT_FILE.test(n));
        const csvE = entries.find((e) => /activities\.csv$/i.test(e.name));
        const byName = new Map(entries.filter((e) => ACT_FILE.test(e.name)).map((e) => [e.name.replace(/^.*?(activities\/)/i, '$1'), e]));
        const used = new Set();
        if (csvE) {
          const csv = parseStravaCsv(new TextDecoder().decode(csvE.data));
          errors.push(...csv.errors.map((msg) => ({ file: 'activities.csv', msg })));
          for (const row of csv.items) {
            const e = row.file && (byName.get(row.file) || [...byName.values()].find((x) => base(x.name) === base(row.file)));
            if (e) {
              used.add(e.name);
              try {
                const a = await parseFile(e.name, e.data);
                // Datei liefert die Messwerte, die CSV Name, Strava-ID und Sportart (genauer, z. B. „Virtual Ride“)
                push({ ...a, name: row.name || a.name, extId: row.extId, sport: row.sport !== 'sonst' ? row.sport : a.sport, kcal: a.kcal ?? row.kcal, format: `${a.format} (Strava-Export)` }, base(e.name), fnv(e.data));
              } catch (err) { push(row, base(e.name), `csv-${row.extId}`); errors.push({ file: base(e.name), msg: `${err.message} – nur die Werte aus activities.csv übernommen` }); }
            } else push(row, 'activities.csv', `csv-${row.extId}`);
          }
        }
        for (const e of entries) {
          if (!ACT_FILE.test(e.name) || used.has(e.name)) continue;
          try { push(await parseFile(e.name, e.data), base(e.name), fnv(e.data)); } catch (err) { errors.push({ file: base(e.name), msg: err.message }); }
        }
        if (!entries.length) errors.push({ file: f.name, msg: 'Im ZIP sind keine Aktivitätsdateien (FIT, TCX, GPX oder activities.csv).' });
      } else if (/\.csv$/i.test(f.name)) {
        const csv = parseStravaCsv(new TextDecoder().decode(bytes));
        errors.push(...csv.errors.map((msg) => ({ file: f.name, msg })));
        for (const row of csv.items) push(row, f.name, `csv-${row.extId || row.startAt}`);
      } else if (ACT_FILE.test(f.name)) push(await parseFile(f.name, bytes), f.name, fnv(bytes));
      else errors.push({ file: f.name, msg: 'Dieses Format wird nicht unterstützt (FIT, TCX, GPX, CSV, ZIP).' });
    } catch (err) { errors.push({ file: f.name, msg: err.message }); }
  }
  items.sort((a, b) => a.startAt.localeCompare(b.startAt));
  return { items, errors };
}

// ---------- Doppelte und Übernahme ----------
const close = (a, b, pct) => Math.abs(a - b) <= Math.max(60, Math.max(a, b) * pct);
const sameKind = (sport, s) => {
  const t = SPORT_TYPE[sport];
  if (s.sport) return s.sport === sport || (SPORT_TYPE[s.sport] && SPORT_TYPE[s.sport] === t);
  if (!t) return false;
  return s.type === t || (t === 'gehen' && s.type === 'zuegig') || (t === 'rad' && /rolle|rad/i.test(s.title || ''));
};

/**
 * Prüft jede Aktivität gegen vorhandene Einheiten und frühere Importe.
 * dup: 'datei' (gleiche Datei schon importiert) | 'gleich' (gleicher Start ±2 Min, Dauer ±5 %) | 'aehnlich' (Einheit am selben Tag, ähnliche Art/Dauer) | null
 * action-Vorschlag: neu → import, gleich/datei → skip, ähnlich mit Aufwind-Einheit → merge.
 */
export function checkDuplicates(p, items) {
  const hashes = new Set((p.imports || []).flatMap((i) => i.hashes || []));
  const ext = new Set((p.sessions || []).map((s) => s.extId).filter(Boolean));
  const seen = [];
  return items.map((a) => {
    let dup = null, match = null;
    if (hashes.has(a.hash) || (a.extId && ext.has(a.extId))) dup = 'datei';
    else {
      const same = (p.sessions || []).find((s) => s.startAt && Math.abs(Date.parse(s.startAt) - Date.parse(a.startAt)) <= 120000 && close(s.durationSec || 0, a.durationSec, 0.05));
      const inBatch = seen.find((s) => Math.abs(Date.parse(s.startAt) - Date.parse(a.startAt)) <= 120000 && s.sport === a.sport && close(s.durationSec, a.durationSec, 0.05));
      if (same || inBatch) { dup = 'gleich'; match = same || null; }
      else {
        const sim = (p.sessions || []).find((s) => s.date === a.date && !s.startAt && sameKind(a.sport, s) && close(s.durationSec || 0, a.durationSec, 0.35));
        if (sim) { dup = 'aehnlich'; match = sim; }
      }
    }
    seen.push(a);
    return { ...a, dup, matchId: match?.id || null, matchTitle: match?.title || null, action: dup === 'aehnlich' ? 'merge' : dup ? 'skip' : 'import' };
  });
}

/** Messwerte, die eine Einheit übernimmt (nur vorhandene). */
export const metricsOf = (a) => ({
  ...Object.fromEntries(['distanceM', 'elevGain', 'kcal', 'avgHr', 'maxHr', 'avgPower', 'maxPower', 'avgCad', 'elapsedSec'].filter((k) => a[k] != null).map((k) => [k, a[k]])),
  ...(a.stream ? streamMetrics(a.stream, a.sport) : {}), // NP, Watt je Puls, Entkopplung, Gehanteil (ab v0.21.0)
});

/** Neue Einheit aus einer importierten Aktivität. */
export function sessionFromImport(a, importId, source = 'strava') {
  const cat = SPORT_TYPE[a.sport] === 'kraft' ? 'kraft' : 'ausdauer';
  return {
    date: a.date, slot: 'import', title: a.name || `${SPORT_LABEL[a.sport]} (Import)`, durationSec: a.durationSec, cats: { [cat]: a.durationSec },
    sport: a.sport, startAt: a.startAt, src: `import:${source}`, importId, ...(a.extId ? { extId: a.extId } : {}), metrics: metricsOf(a), format: a.format, hasStream: !!a.stream,
  };
}
