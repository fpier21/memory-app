// Storage locale: IndexedDB. Tutto resta sul telefono.
const DB_NAME = 'memoria';
const DB_VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('items')) {
        const s = db.createObjectStore('items', { keyPath: 'id' });
        s.createIndex('type', 'type');
        s.createIndex('hash', 'hash');
      }
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('vecs')) {
        const v = db.createObjectStore('vecs', { keyPath: 'id' });
        v.createIndex('itemId', 'itemId');
      }
      if (!db.objectStoreNames.contains('inbox')) db.createObjectStore('inbox', { keyPath: 'id', autoIncrement: true });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
  });
}

export async function get(store, key) {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).get(key));
}

export async function getAll(store) {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).getAll());
}

export async function getAllByIndex(store, index, value) {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).index(index).getAll(value));
}

export async function put(store, value) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  return done(tx);
}

export async function putMany(store, values) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const s = tx.objectStore(store);
  for (const v of values) s.put(v);
  return done(tx);
}

export async function del(store, key) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  return done(tx);
}

export async function clear(store) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).clear();
  return done(tx);
}

// Elimina un elemento con i suoi file e vettori.
export async function deleteItem(item) {
  const db = await open();
  const tx = db.transaction(['items', 'blobs', 'vecs'], 'readwrite');
  tx.objectStore('items').delete(item.id);
  if (item.blobKey) tx.objectStore('blobs').delete(item.blobKey);
  if (item.thumbKey) tx.objectStore('blobs').delete(item.thumbKey);
  const vs = tx.objectStore('vecs');
  const keys = await wrap(vs.index('itemId').getAllKeys(item.id));
  for (const k of keys) vs.delete(k);
  return done(tx);
}

export async function getMeta(key, fallback = null) {
  const r = await get('meta', key);
  return r ? r.value : fallback;
}

export async function setMeta(key, value) {
  return put('meta', { key, value });
}

export async function takeInbox() {
  const db = await open();
  const tx = db.transaction('inbox', 'readwrite');
  const s = tx.objectStore('inbox');
  const all = await wrap(s.getAll());
  s.clear();
  await done(tx);
  return all;
}

export { open as openDB };
