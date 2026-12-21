// Testdateien für den Import (FIT, TCX, GPX, CSV, ZIP) – künstlich erzeugt, keine echten Nutzerdaten.
export const enc = new TextEncoder();
export async function pack(data, format) {
  const s = new Blob([data]).stream().pipeThrough(new CompressionStream(format));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** Minimale FIT-Datei: file_id, sport, records (mit komprimierten Zeitstempeln), session. */
export function makeFit({ start = Date.UTC(2026, 11, 20, 17, 0, 0), seconds = 600, sport = 2, sub = 6, power = true, compressed = true } = {}) {
  const out = [];
  const u8 = (v) => out.push(v & 0xff);
  const u16 = (v) => { u8(v); u8(v >> 8); };
  const u32 = (v) => { u16(v & 0xffff); u16(v >>> 16); };
  const ts0 = Math.round(start / 1000) - 631065600;
  const def = (local, global, fields) => { u8(0x40 | local); u8(0); u8(0); u16(global); u8(fields.length); for (const [n, sz, bt] of fields) { u8(n); u8(sz); u8(bt); } };
  def(0, 0, [[0, 1, 0x00], [4, 4, 0x86]]); u8(0); u8(4); u32(ts0);
  def(1, 20, [[253, 4, 0x86], [3, 1, 0x02], [4, 1, 0x02], [7, 2, 0x84], [5, 4, 0x86]]);
  def(2, 20, [[3, 1, 0x02], [4, 1, 0x02], [7, 2, 0x84], [5, 4, 0x86]]); // ohne Zeitstempel → komprimierter Kopf
  for (let t = 0; t <= seconds; t++) {
    const hr = 120 + Math.round(20 * Math.sin(t / 60)), cad = 90, pw = power ? 150 + (t % 120 < 60 ? 100 : 0) : 0xffff, dist = Math.round(t * 8.3 * 100);
    if (compressed && t % 20 !== 0) { u8(0x80 | (2 << 5) | ((ts0 + t) & 0x1f)); u8(hr); u8(cad); u16(pw); u32(dist); }
    else { u8(1); u32(ts0 + t); u8(hr); u8(cad); u16(pw); u32(dist); }
  }
  def(3, 18, [[253, 4, 0x86], [2, 4, 0x86], [5, 1, 0x00], [6, 1, 0x00], [7, 4, 0x86], [8, 4, 0x86], [9, 4, 0x86], [11, 2, 0x84], [16, 1, 0x02], [17, 1, 0x02], [20, 2, 0x84], [21, 2, 0x84]]);
  u8(3); u32(ts0 + seconds); u32(ts0); u8(sport); u8(sub); u32(seconds * 1000); u32((seconds - 5) * 1000); u32(Math.round(seconds * 8.3 * 100)); u16(180); u8(131); u8(152); u16(power ? 200 : 0xffff); u16(power ? 260 : 0xffff);
  const data = Uint8Array.from(out);
  const h = new Uint8Array(14);
  const dv = new DataView(h.buffer);
  h[0] = 14; h[1] = 0x20; dv.setUint16(2, 2132, true); dv.setUint32(4, data.length, true); h.set(enc.encode('.FIT'), 8);
  const file = new Uint8Array(14 + data.length + 2);
  file.set(h); file.set(data, 14);
  return file;
}

export const TCX = `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="Running"><Id>2026-12-19T07:30:00Z</Id>
<Lap StartTime="2026-12-19T07:30:00Z"><TotalTimeSeconds>900</TotalTimeSeconds><DistanceMeters>2100</DistanceMeters><Calories>210</Calories>
<AverageHeartRateBpm><Value>142</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>165</Value></MaximumHeartRateBpm>
<Track>${Array.from({ length: 31 }, (_, i) => `<Trackpoint><Time>2026-12-19T07:${String(30 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}Z</Time><DistanceMeters>${i * 70}</DistanceMeters><HeartRateBpm><Value>${130 + i}</Value></HeartRateBpm><Extensions><ns3:TPX><ns3:Speed>2.3</ns3:Speed></ns3:TPX></Extensions></Trackpoint>`).join('')}</Track></Lap>
</Activity></Activities></TrainingCenterDatabase>`;

export const GPX = `<?xml version="1.0"?><gpx creator="StravaGPX" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>Abendspaziergang &amp; Hund</name><type>walking</type><trkseg>
${Array.from({ length: 61 }, (_, i) => `<trkpt lat="${52.42 + i * 0.0001}" lon="10.78"><ele>${60 + (i % 10)}</ele><time>2026-12-18T16:${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${100 + (i % 5)}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`).join('\n')}
</trkseg></trk></gpx>`;

export const CSV = `Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Max Heart Rate,Relative Effort,Commute,Activity Private Note,Activity Gear,Filename,Athlete Weight,Bike Weight,Elapsed Time,Moving Time,Distance,Max Speed,Average Speed,Elevation Gain,Average Heart Rate,Average Watts,Calories
111,"Dec 20, 2026, 5:00:00 PM",Zwift – Watopia,Virtual Ride,,600,4.98,152,30,false,,,activities/111.fit.gz,,,600,595,4980,10,8.3,12,131,200,180
222,"Dec 17, 2026, 6:12:03 AM","Lauf, kurz",Run,"mit ""Gehpausen""",1210,2.5,160,40,false,,,,,,1210,1180,2500.4,4,2.1,8,140,,250
333,"kein Datum",X,Ride,,100,1,,,,,,,,,100,100,1000,,,,,,
`;

/** ZIP mit Methode 8 (deflate) bzw. 0 (gespeichert). */
export async function makeZip(files) {
  const parts = [], central = [];
  let off = 0;
  for (const [name, data, method] of files) {
    const nb = enc.encode(name);
    const comp = method === 8 ? await pack(data, 'deflate-raw') : data;
    const lh = new Uint8Array(30 + nb.length); const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, method, true); lv.setUint32(18, comp.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, nb.length, true); lh.set(nb, 30);
    const ch = new Uint8Array(46 + nb.length); const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, method, true); cv.setUint32(20, comp.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, nb.length, true); cv.setUint32(42, off, true); ch.set(nb, 46);
    parts.push(lh, comp); central.push(ch); off += lh.length + comp.length;
  }
  const cdSize = central.reduce((t, c) => t + c.length, 0);
  const eo = new Uint8Array(22); const ev = new DataView(eo.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, cdSize, true); ev.setUint32(16, off, true);
  const all = [...parts, ...central, eo];
  const out = new Uint8Array(all.reduce((t, x) => t + x.length, 0));
  let p = 0; for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}

