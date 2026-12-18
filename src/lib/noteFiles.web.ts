/**
 * Web surumu: notlar tarayicinin IndexedDB veritabaninda tutulur.
 *
 * Eskiden localStorage kullaniliyordu; onun siniri site basina yaklasik 5 MB'dir
 * ve ayni github.io adresindeki baska sayfalarla paylasilir. Dolunca not
 * kaydedilemiyordu ("exceeded the quota"). IndexedDB'nin siniri cok daha
 * buyuktur (diskin bir kismi). localStorage'da kalmis eski notlar ilk acilista
 * buraya tasinir ve oradan silinir.
 *
 * IndexedDB kullanilamayan tarayicilarda (cok eski ya da kisitli) yine
 * localStorage'a yazilir.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { idbRun, openDb as openIdb } from './idb.web';
import { decodeNote, encodeNote } from './noteCodec';
import type { Note } from './types';
import { tx } from '../i18n';

const PREFIX = 'note:';

let ready: Promise<IDBDatabase | null> | null = null;

/** Veritabanini acar; ilk seferde localStorage'da kalmis eski notlari tasir. */
function openDb(): Promise<IDBDatabase | null> {
  if (!ready) {
    ready = openIdb().then(async (db) => {
      if (db) await migrateFromLocalStorage(db);
      return db;
    });
  }
  return ready;
}

function run<T>(db: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return idbRun(db, 'notes', mode, fn);
}

/** localStorage'daki eski notlari IndexedDB'ye tasir; basarili olanlari oradan siler. */
async function migrateFromLocalStorage(db: IDBDatabase): Promise<void> {
  let keys: readonly string[];
  try {
    keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));
  } catch {
    return;
  }
  for (const key of keys) {
    try {
      const raw = await AsyncStorage.getItem(key);
      if (raw) await run(db, 'readwrite', (s) => s.put(raw, key.slice(PREFIX.length)));
      await AsyncStorage.removeItem(key);
    } catch {
      // Tasinamayan not yerinde kalir; bir sonraki acilista yeniden denenir.
    }
  }
}

function quotaError(e: unknown): Error {
  const name = e instanceof Error || (typeof DOMException !== 'undefined' && e instanceof DOMException) ? (e as Error).name : '';
  if (name === 'QuotaExceededError') {
    return new Error(tx('Tarayıcının depolama alanı doldu; not kaydedilemedi. Eski notları silin ya da tarayıcının site verilerini temizleyin.'));
  }
  return e instanceof Error ? e : new Error(String(e));
}

export async function readNoteFile(id: string): Promise<Note | null> {
  const db = await openDb();
  const raw = db ? await run<string | undefined>(db, 'readonly', (s) => s.get(id) as IDBRequest<string | undefined>) : await AsyncStorage.getItem(PREFIX + id);
  if (!raw) return null;
  try {
    return decodeNote(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function writeNoteFile(note: Note): Promise<void> {
  const db = await openDb();
  // Kalem noktalari sikistirilmis bicimde yazilir (bkz. noteCodec.ts).
  const raw = JSON.stringify(encodeNote(note));
  try {
    if (db) await run(db, 'readwrite', (s) => s.put(raw, note.id));
    else await AsyncStorage.setItem(PREFIX + note.id, raw);
  } catch (e) {
    throw quotaError(e);
  }
}

export async function deleteNoteFile(id: string): Promise<void> {
  const db = await openDb();
  if (db) await run(db, 'readwrite', (s) => s.delete(id));
  await AsyncStorage.removeItem(PREFIX + id);
}

export async function listNoteFileIds(): Promise<string[]> {
  const db = await openDb();
  if (db) return (await run(db, 'readonly', (s) => s.getAllKeys())).map(String);
  const keys = await AsyncStorage.getAllKeys();
  return keys.filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length));
}
