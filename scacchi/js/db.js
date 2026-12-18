// Archivio locale (IndexedDB): le partite restano sul telefono.
const NAME = 'scacchi-lichess';
let dbp;

function open() {
  return dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('games', { keyPath: 'id' });
      d.createObjectStore('kv');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx(store, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    const req = fn(s);
    if (req) req.onsuccess = () => { out = req.result; };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const putGames = (list) => tx('games', 'readwrite', s => { list.forEach(g => s.put(g)); });
export const allGames = () => tx('games', 'readonly', s => s.getAll());
export const clearGames = () => tx('games', 'readwrite', s => s.clear());
export const kvGet = (k) => tx('kv', 'readonly', s => s.get(k));
export const kvSet = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));
