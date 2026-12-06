/**
 * Web: tarayicinin IndexedDB veritabani (notlar ve ayarlar).
 *
 * localStorage'in siniri site basina yaklasik 5 MB'dir ve ayni github.io
 * adresindeki baska sayfalarla paylasilir; dolunca kayit yapilamiyordu.
 * IndexedDB'nin siniri cok daha buyuktur. Kullanilamazsa (cok eski ya da
 * kisitli tarayici) null doner ve cagiran localStorage'a yazar.
 */
const DB_NAME = 'hatt';
const VERSION = 2;
export type StoreName = 'notes' | 'kv';

let dbPromise: Promise<IDBDatabase | null> | null = null;

export function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        for (const name of ['notes', 'kv'] as const) {
          if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export function idbRun<T>(db: IDBDatabase, store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error ?? req.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB islemi iptal edildi'));
  });
}
