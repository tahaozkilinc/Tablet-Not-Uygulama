/**
 * Not deposu: notlari olusturur, okur, kaydeder ve liste ekrani icin hafif bir
 * dizin (NoteMeta) tutar. Dinleyiciler degisikliklerde haberdar edilir.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

import { notify } from './confirm';
import { friendlyMessage } from './errors';
import { uid } from './ink';
import { getJson, setJson } from './kv';
import { deleteNoteFile, listNoteFileIds, readNoteFile, writeNoteFile } from './noteFiles';
import { type MeetingInfo, type Note, type NoteMeta, toMeta } from './types';
import { getLang, tx } from '../i18n';
import { formatTime, months } from './dates';

const INDEX_KEY = 'notes:index:v1';

let index: NoteMeta[] | null = null;
const cache = new Map<string, Note>();
const listeners = new Set<() => void>();
const noteListeners = new Map<string, Set<() => void>>();
const pendingWrites = new Map<string, ReturnType<typeof setTimeout>>();

function emit() {
  for (const l of listeners) l();
}
function emitNote(id: string) {
  noteListeners.get(id)?.forEach((l) => l());
}

async function loadIndex(): Promise<NoteMeta[]> {
  if (index) return index;
  const stored = await getJson<NoteMeta[] | null>(INDEX_KEY, null);
  if (stored) {
    index = stored;
  } else {
    // Dizin yoksa dosyalardan yeniden olustur.
    const ids = await listNoteFileIds();
    const metas: NoteMeta[] = [];
    for (const id of ids) {
      const n = await readNoteFile(id);
      if (n) metas.push(toMeta(n));
    }
    index = metas;
    await setJson(INDEX_KEY, index);
  }
  index.sort((a, b) => b.updatedAt - a.updatedAt);
  return index;
}

async function persistIndex() {
  if (index) await setJson(INDEX_KEY, index);
}

export async function listNotes(): Promise<NoteMeta[]> {
  return [...(await loadIndex())];
}

/** Bellekte yuklu notu senkron okur (yoksa null). */
export function peekNote(id: string): Note | null {
  return cache.get(id) ?? null;
}

export async function getNote(id: string): Promise<Note | null> {
  const c = cache.get(id);
  if (c) return c;
  const n = await readNoteFile(id);
  if (n) {
    // Eski surumlerden gelen eksik alanlari tamamla.
    n.insights ??= [];
    n.strokes ??= [];
    n.textEdited ??= false;
    cache.set(id, n);
  }
  return n;
}

/** Yeni notun gecici basligi: "Not, 30 Kas 09:00" / "Note, Nov 30 9:00 AM" (okununca degisir). */
export function defaultTitle(now = new Date()): string {
  if (getLang() === 'en') return `Note, ${months()[now.getMonth()].slice(0, 3)} ${now.getDate()} ${formatTime(now)}`;
  const short = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  return `Not, ${now.getDate()} ${short[now.getMonth()]} ${formatTime(now)}`;
}

export async function createNote(meeting: MeetingInfo | null = null): Promise<Note> {
  const now = Date.now();
  const note: Note = {
    id: uid('n'),
    title: meeting?.eventTitle || defaultTitle(new Date(now)),
    createdAt: now,
    updatedAt: now,
    height: 1600,
    strokes: [],
    analysis: null,
    insights: [],
    meeting,
    textEdited: false,
  };
  // Dizin dosya yazilmadan once yuklenir: dizin dosyalardan yeniden kuruluyorsa yeni not
  // listede iki kez gorunmesin.
  const idx = await loadIndex();
  cache.set(note.id, note);
  await writeNoteFile(note);
  if (!idx.some((m) => m.id === note.id)) idx.unshift(toMeta(note));
  await persistIndex();
  emit();
  return note;
}

/** Hazir bir notu (ornek not ya da baska cihazdan gelen) oldugu gibi kaydeder. */
export async function putNote(note: Note): Promise<void> {
  cache.set(note.id, note);
  await writeNoteFile(note);
  const idx = await loadIndex();
  const i = idx.findIndex((m) => m.id === note.id);
  if (i >= 0) idx.splice(i, 1);
  idx.push(toMeta(note));
  idx.sort((a, b) => b.updatedAt - a.updatedAt);
  await persistIndex();
  emit();
  emitNote(note.id);
}

/**
 * Notu gunceller. Disk yazimi kisa bir gecikmeyle birlestirilir; boylece her
 * kalem darbesinde dosya yeniden yazilmaz.
 */
export function updateNote(id: string, patch: Partial<Note> | ((n: Note) => Partial<Note>)) {
  const cur = cache.get(id);
  if (!cur) return;
  const p = typeof patch === 'function' ? patch(cur) : patch;
  // Surum her degisiklikte ilerler; cihazin saati geri kalmis olsa da (esitlemede
  // son degisiklik kazanir).
  const next: Note = { ...cur, ...p, updatedAt: Math.max(Date.now(), cur.updatedAt + 1) };
  cache.set(id, next);
  emitNote(id);
  scheduleWrite(id);
}

function scheduleWrite(id: string) {
  const prev = pendingWrites.get(id);
  if (prev) clearTimeout(prev);
  pendingWrites.set(
    id,
    setTimeout(() => {
      pendingWrites.delete(id);
      flushNote(id).catch(reportSaveError);
    }, 600),
  );
}

// Arka planda kaydedilemeyen not sessizce kaybolmasin: kullaniciya anlasilir bir
// uyari gosterilir (yazarken art arda cikmasin diye iki dakikada en fazla bir kez).
let lastSaveWarning = 0;
export function reportSaveError(e: unknown) {
  if (Date.now() - lastSaveWarning < 120_000) return;
  lastSaveWarning = Date.now();
  notify(tx('Not kaydedilemedi'), friendlyMessage(e));
}

/** Notu hemen kaydeder; kaydedilemezse uyari gosterir ama akisi durdurmaz. */
export async function flushNoteSafe(id: string): Promise<void> {
  await flushNote(id).catch(reportSaveError);
}

export async function flushNote(id: string): Promise<void> {
  const prev = pendingWrites.get(id);
  if (prev) {
    clearTimeout(prev);
    pendingWrites.delete(id);
  }
  const n = cache.get(id);
  if (!n) return;
  await writeNoteFile(n);
  const idx = await loadIndex();
  const meta = toMeta(n);
  const i = idx.findIndex((m) => m.id === id);
  if (i >= 0) idx.splice(i, 1);
  idx.unshift(meta);
  idx.sort((a, b) => b.updatedAt - a.updatedAt);
  await persistIndex();
  emit();
}

type DeleteListener = (id: string, lastUpdatedAt: number) => void;
let deleteListener: DeleteListener | null = null;

/** Kullanici bir notu sildiginde haber alinir (esitleme diger cihazlardan da siler). */
export function onNoteDeleted(listener: DeleteListener | null): void {
  deleteListener = listener;
}

/**
 * Notu siler. localOnly: yalnizca bu cihazdan (baska cihazda silinmis not ya da
 * cihazdaki verilerin silinmesi); hesaptaki not ve diger cihazlar etkilenmez.
 */
export async function deleteNote(id: string, opts: { localOnly?: boolean } = {}): Promise<void> {
  const prev = pendingWrites.get(id);
  if (prev) clearTimeout(prev);
  pendingWrites.delete(id);
  const idx = await loadIndex();
  const lastUpdatedAt = cache.get(id)?.updatedAt ?? idx.find((m) => m.id === id)?.updatedAt ?? 0;
  cache.delete(id);
  await deleteNoteFile(id);
  const i = idx.findIndex((m) => m.id === id);
  if (i >= 0) idx.splice(i, 1);
  await persistIndex();
  emit();
  emitNote(id);
  if (!opts.localOnly) deleteListener?.(id, lastUpdatedAt);
}

/** Tum notlari (darbeleriyle) yukler: gorev listesi ve arama icin. */
export async function loadAllNotes(): Promise<Note[]> {
  const idx = await loadIndex();
  const out: Note[] = [];
  for (const m of idx) {
    const n = await getNote(m.id);
    if (n) out.push(n);
  }
  return out;
}

/**
 * Acik ogesi (bitmemis is / hatirlatma ya da cevapsiz soru) olan notlar. Hatirlatmalar
 * her acilista kurulurken butun notlari (cizgileriyle) bellege yuklememek icin.
 * Eski surumden kalan, acik oge sayisi bilinmeyen notlar da yuklenir.
 */
export async function loadNotesWithOpenItems(): Promise<Note[]> {
  const idx = await loadIndex();
  const out: Note[] = [];
  for (const m of idx) {
    if (m.openItems === 0) continue;
    const n = await getNote(m.id);
    if (n) out.push(n);
  }
  return out;
}

export function subscribeNotes(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Liste ekrani icin React kancasi. */
export function useNoteList(): NoteMeta[] | null {
  const [list, setList] = useState<NoteMeta[] | null>(index ? [...index] : null);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void listNotes().then((l) => alive && setList(l));
    };
    refresh();
    const unsub = subscribeNotes(refresh);
    return () => {
      alive = false;
      unsub();
    };
  }, []);
  return list;
}

/** Tek bir notu izleyen React kancasi. */
export function useNote(id: string): Note | null | undefined {
  const [loaded, setLoaded] = useState(cache.has(id));
  useEffect(() => {
    let alive = true;
    if (!cache.has(id)) {
      void getNote(id).then(() => alive && setLoaded(true));
    }
    return () => {
      alive = false;
    };
  }, [id]);
  const note = useSyncExternalStore(
    (cb) => {
      let set = noteListeners.get(id);
      if (!set) {
        set = new Set();
        noteListeners.set(id, set);
      }
      set.add(cb);
      return () => set!.delete(cb);
    },
    () => cache.get(id) ?? null,
  );
  if (!loaded && !note) return undefined;
  return note;
}
