// Kleine IndexedDB-Hülle ohne Bibliothek (ab v0.20.0).
// Speichert große Datensätze, die nicht in localStorage gehören und nicht über den Geräte-Abgleich laufen:
// Verläufe importierter Aktivitäten (Puls, Leistung, Trittfrequenz, Tempo in 5-s-Schritten), Schlüssel = Einheiten-ID.
const NAME = 'aufwind';
const VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB nicht verfügbar')); return; }
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('streams')) db.createObjectStore('streams');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const r = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(r?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const putStream = (id, stream) => run('streams', 'readwrite', (s) => s.put(stream, id));
export const getStream = (id) => run('streams', 'readonly', (s) => s.get(id));
export const deleteStream = (id) => run('streams', 'readwrite', (s) => s.delete(id));
export async function deleteStreams(ids) { for (const id of ids) await deleteStream(id).catch(() => {}); }
/** Alles löschen (z. B. beim Löschen aller Daten). */
export const clearStreams = () => run('streams', 'readwrite', (s) => s.clear());
/** Belegter Speicher (Schätzung des Browsers), falls verfügbar. */
export async function usage() {
  try { const e = await navigator.storage?.estimate?.(); return e ? { used: e.usage, quota: e.quota } : null; } catch { return null; }
}
