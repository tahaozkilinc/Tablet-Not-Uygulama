/**
 * Notlarin cihazlar arasinda esitlenmesi (telefon, tablet, bilgisayar).
 *
 * Uye girisi yapilan her cihaz notlarini hesaptaki "notes" tablosuna gonderir ve baska
 * cihazda degisenleri alir. Misafirde ve giris yapilmamisken notlar yalnizca cihazda kalir.
 *
 * Kurallar:
 * - Son degistirilen surum kazanir. Sunucu eski bir surumun yenisinin uzerine
 *   yazilmasina izin vermez (supabase/migrations/..._hatt_notes_search.sql).
 * - Ayni not iki cihazda birden degistirildiyse (ornegin biri internetsizken) kalem
 *   darbeleri ve metin kutulari birlestirilir: iki tarafta yazilanlar da kalir.
 * - Bir cihazda silinen not diger cihazlardan da silinir. Silindikten sonra baska bir
 *   cihazda degistirilmisse geri gelir (son degisiklik kazanir).
 * - Bu cihazda daha once baska bir hesapla esitlenmis notlar bu hesaba gonderilmez.
 * - Ornek not esitlenmez.
 *
 * Sunucu satir duzeyi guvenlikle her kullaniciya yalnizca kendi notlarini gosterir;
 * not sahibi (user_id) istemciden gonderilmez, oturumdan belirlenir.
 */
import { AppState, type AppStateStatus } from 'react-native';
import { useSyncExternalStore } from 'react';

import { getSession, subscribeSession, supabase } from './auth';
import { accountsEnabled } from './config';
import { getJson, setJson } from './kv';
import { decodeNote, encodeNote, type StoredNote } from './noteCodec';
import { deleteNote, getNote, listNotes, onNoteDeleted, peekNote, putNote, subscribeNotes } from './notes';
import { getSettings, subscribeSettings } from './settings';
import { searchableText } from './searchCore';
import type { Note, NoteText, Stroke } from './types';

const STATE_KEY = 'sync:v1';
/** Not kimligi: sunucudaki kuralla ayni (dosya adinda da kullanilir). */
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** Yazma ile okunabilir olma arasindaki kisa farka karsi son bir dakika yeniden okunur. */
const OVERLAP_MS = 60_000;
const PAGE = 100;
/** Notun tamami bir istekte en fazla bu kadar not icin alinir. */
const BODY_BATCH = 20;
/** Uygulama acikken arada bir baska cihazlardaki degisikliklere bakilir. */
const POLL_MS = 90_000;
/** Yerel degisiklik gonderilmeden once beklenir (yazarken her darbede gonderilmez). */
const PUSH_DELAY_MS = 4_000;
const PUSH_MAX_WAIT_MS = 30_000;

// ---------------------------------------------------------------- sunucu

/** Sunucudan gelen satir. Degisiklik listesinde notun kendisi (body) gelmez. */
export interface RemoteRow {
  id: string;
  body?: unknown;
  client_updated_at: number;
  deleted: boolean;
  server_updated_at: string;
}

/** Sunucuya giden satir. */
export interface PushRow {
  id: string;
  title: string;
  body: StoredNote | null;
  search_text: string;
  client_updated_at: number;
  created_at?: number;
  deleted: boolean;
}

export interface Cursor {
  at: string;
  id: string;
}

export interface SyncRemote {
  /** Var olan satiri gunceller. Satir yoksa ya da sunucudaki surum daha yeniyse false. */
  update(row: PushRow): Promise<boolean>;
  /** Yeni satir ekler. Ayni kimlikli satir varsa false. */
  insert(row: PushRow): Promise<boolean>;
  /**
   * Verilen noktadan (from) ya da zamandan (since) sonra degisen satirlar; degisiklik
   * zamani ve kimlige gore sirali. Notun kendisi gelmez (yalnizca gerekenler ayrica alinir).
   */
  changes(from: Cursor | null, since: string | null, limit: number): Promise<RemoteRow[]>;
  /** Notlarin tamami (en fazla birkac on kimlik). */
  getMany(ids: string[]): Promise<RemoteRow[]>;
}

/** Not sunucuda kabul edilmedi (ornegin cok buyuk); ayni surum yeniden denenmez. */
export class SyncRejected extends Error {}

function remoteError(error: { code?: string; message?: string } | null, status?: number): Error {
  const code = error?.code ?? '';
  // 23514: kural ihlali (boyut / kimlik), 22xxx: gecersiz deger, 413: istek cok buyuk.
  if (code === '23514' || code.startsWith('22') || status === 413) return new SyncRejected(code || String(status));
  return new Error(error?.message || `HTTP ${status ?? 0}`);
}

const LIST = 'id, client_updated_at, deleted, server_updated_at';
const FULL = 'id, body, client_updated_at, deleted, server_updated_at';

/** Supabase uzerinden calisan gercek sunucu baglantisi (yalnizca oturum sahibinin satirlari). */
export function supabaseRemote(): SyncRemote | null {
  const db = supabase;
  if (!db) return null;
  return {
    async update(row) {
      // Kimlik guncellenmez (yetkisi de yoktur); yalnizca icerik alanlari gonderilir.
      const { id, ...fields } = row;
      const { data, error, status } = await db.from('notes').update(fields).eq('id', id).select('id');
      if (error) throw remoteError(error, status);
      return (data?.length ?? 0) > 0;
    },
    async insert(row) {
      const { error, status } = await db.from('notes').insert(row);
      if (!error) return true;
      if (error.code === '23505') return false;
      throw remoteError(error, status);
    },
    async changes(from, since, limit) {
      let q = db.from('notes').select(LIST);
      if (from) q = q.or(`server_updated_at.gt."${from.at}",and(server_updated_at.eq."${from.at}",id.gt.${from.id})`);
      else if (since) q = q.gte('server_updated_at', since);
      const { data, error, status } = await q.order('server_updated_at', { ascending: true }).order('id', { ascending: true }).limit(limit);
      if (error) throw remoteError(error, status);
      return (data ?? []) as RemoteRow[];
    },
    async getMany(ids) {
      if (!ids.length) return [];
      const { data, error, status } = await db.from('notes').select(FULL).in('id', ids);
      if (error) throw remoteError(error, status);
      return (data ?? []) as RemoteRow[];
    },
  };
}

// ---------------------------------------------------------------- cihazdaki esitleme durumu

export interface SyncState {
  /** Notun hangi hesapla esitlendigi. */
  owner: Record<string, string>;
  /** Notun hesapla en son ayni oldugu surum (updatedAt). Farkliysa bu cihazda degismistir. */
  synced: Record<string, number>;
  /** Bu cihazda silinen, hesaba henuz bildirilmemis notlar. */
  deleted: Record<string, { t: number; owner: string }>;
  /** Hesap basina: en son alinan degisiklik. */
  cursor: Record<string, Cursor>;
  /** Sunucunun kabul etmedigi surumler (yeniden denenmez; not degisince yeniden denenir). */
  rejected: Record<string, number>;
}

const emptyState = (): SyncState => ({ owner: {}, synced: {}, deleted: {}, cursor: {}, rejected: {} });

let state: SyncState | null = null;

async function loadState(): Promise<SyncState> {
  if (state) return state;
  const s = await getJson<Partial<SyncState> | null>(STATE_KEY, null);
  state = { ...emptyState(), ...(s ?? {}) };
  return state;
}

async function saveState(): Promise<void> {
  if (state) await setJson(STATE_KEY, state);
}

/** Testler ve cihaz verisi silindiginde: bellekteki durum unutulur. */
export function resetSyncState(): void {
  state = null;
}

function forget(st: SyncState, id: string) {
  delete st.owner[id];
  delete st.synced[id];
  delete st.rejected[id];
}

// ---------------------------------------------------------------- not donusumleri

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/**
 * Sunucudan gelen notu bellekteki bicime cevirir. Baska bir surumden gelen eksik ya da
 * hatali alanlar varsayilanla tamamlanir; not kimligi her zaman satirin kimligidir.
 */
export function noteFromRow(row: RemoteRow): Note | null {
  if (!ID_RE.test(row.id) || !isObj(row.body)) return null;
  const n = decodeNote({ ...row.body, id: row.id });
  if (!n) return null;
  return {
    ...n,
    id: row.id,
    title: typeof n.title === 'string' ? n.title.slice(0, 300) : '',
    createdAt: num(n.createdAt, row.client_updated_at),
    updatedAt: row.client_updated_at,
    height: Math.max(400, num(n.height, 1600)),
    texts: Array.isArray(n.texts)
      ? n.texts.filter((x) => isObj(x) && typeof x.id === 'string' && typeof x.text === 'string' && Number.isFinite(x.x) && Number.isFinite(x.y))
      : undefined,
    analysis: isObj(n.analysis) && typeof n.analysis.text === 'string' && typeof n.analysis.summary === 'string' ? n.analysis : null,
    insights: Array.isArray(n.insights)
      ? n.insights.filter((x) => isObj(x) && typeof x.id === 'string' && typeof x.text === 'string' && typeof x.kind === 'string' && typeof x.status === 'string')
      : [],
    meeting: isObj(n.meeting) && typeof n.meeting.eventTitle === 'string' && Array.isArray(n.meeting.attendees) ? n.meeting : null,
    textEdited: n.textEdited === true,
    sample: undefined,
  };
}

export function rowFromNote(note: Note): PushRow {
  return {
    id: note.id,
    title: note.title.slice(0, 300),
    body: encodeNote(note),
    search_text: searchableText(note),
    client_updated_at: note.updatedAt,
    created_at: note.createdAt,
    deleted: false,
  };
}

function unionById<T extends { id: string; t: number }>(newer: T[], older: T[]): T[] {
  const seen = new Set(newer.map((x) => x.id));
  return [...newer, ...older.filter((x) => !seen.has(x.id))].sort((a, b) => a.t - b.t);
}

/**
 * Iki cihazda birden degismis notu birlestirir: kalem darbeleri ve metin kutulari iki
 * taraftan da alinir (ayni kimlikliyse yeni olan taraf), diger alanlar (baslik, okunan
 * metin, sorular) son degistirilen taraftan gelir.
 */
export function mergeNotes(local: Note, remote: Note): Note {
  const [newer, older] = remote.updatedAt > local.updatedAt ? [remote, local] : [local, remote];
  const texts = newer.texts || older.texts ? unionById<NoteText>(newer.texts ?? [], older.texts ?? []) : undefined;
  return {
    ...newer,
    strokes: unionById<Stroke>(newer.strokes, older.strokes),
    texts,
    height: Math.max(newer.height, older.height),
    createdAt: Math.min(newer.createdAt, older.createdAt),
    updatedAt: Math.max(local.updatedAt, remote.updatedAt) + 1,
  };
}

// ---------------------------------------------------------------- tek esitleme turu

/** Sunucu zaman damgasindan bir dakika oncesi (ISO). Okunamazsa bastan okunur. */
function overlapStart(at: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(at);
  if (!m) return null;
  const ms = Number(((m[7] ?? '') + '000').slice(0, 3));
  let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], ms);
  const tz = m[8];
  if (tz && tz !== 'Z') {
    const sign = tz[0] === '-' ? -1 : 1;
    const digits = tz.slice(1).replace(':', '');
    t -= sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || 0)) * 60_000;
  }
  return new Date(t - OVERLAP_MS).toISOString();
}

type Decision = 'same' | 'take' | 'merge' | 'keep' | 'resend';

/**
 * Sunucudaki surumle bu cihazdaki surum karsilastirilir:
 * same: ayni; take: sunucudaki alinir; merge: iki tarafta da degismis, birlestirilir;
 * keep: bu cihazdaki daha guncel, gonderilecek; resend: sunucudaki eski, yeniden gonderilecek.
 */
function decide(localUpdatedAt: number | undefined, remoteUpdatedAt: number, synced: number | undefined): Decision {
  if (localUpdatedAt === undefined) return 'take';
  if (localUpdatedAt === remoteUpdatedAt) return 'same';
  const changedHere = synced !== localUpdatedAt;
  if (!changedHere) return remoteUpdatedAt > localUpdatedAt ? 'take' : 'resend';
  return remoteUpdatedAt === synced ? 'keep' : 'merge';
}

/** Bu cihazdaki surumun degisiklik zamani (bellekte varsa oradan, yoksa listeden). */
function localVersion(id: string, metas: Map<string, number>): number | undefined {
  return peekNote(id)?.updatedAt ?? metas.get(id);
}

/** Satirin bu cihazda uygulanmasi icin notun tamami gerekir mi. */
function needsBody(row: RemoteRow, userId: string, st: SyncState, metas: Map<string, number>): boolean {
  if (row.deleted || !ID_RE.test(row.id)) return false;
  const owner = st.owner[row.id];
  if (owner && owner !== userId) return false;
  const tomb = st.deleted[row.id];
  if (tomb && tomb.owner === userId && tomb.t >= row.client_updated_at) return false;
  const d = decide(localVersion(row.id, metas), row.client_updated_at, st.synced[row.id]);
  return d === 'take' || d === 'merge';
}

/** Sunucudaki tek bir satiri bu cihaza uygular (row.body yoksa yalnizca silme uygulanabilir). */
async function applyRemote(row: RemoteRow, userId: string, st: SyncState): Promise<boolean> {
  const id = row.id;
  if (!ID_RE.test(id)) return false;
  const owner = st.owner[id];
  // Bu cihazdaki ayni kimlikli not baska bir hesabin: dokunulmaz.
  if (owner && owner !== userId) return false;
  const tomb = st.deleted[id];

  if (row.deleted) {
    if (tomb && tomb.owner === userId) delete st.deleted[id];
    const loaded = await getNote(id);
    const cur = peekNote(id) ?? loaded;
    if (!cur) {
      forget(st, id);
      return false;
    }
    if (cur.sample) return false;
    // Silindikten sonra bu cihazda degistirildiyse not kalir ve yeniden gonderilir.
    if (st.synced[id] !== cur.updatedAt && cur.updatedAt > row.client_updated_at) return false;
    await deleteNote(id, { localOnly: true });
    forget(st, id);
    return true;
  }

  if (tomb && tomb.owner === userId) {
    // Bu cihazda daha sonra silindi: silme gonderilecek.
    if (tomb.t >= row.client_updated_at) return false;
    delete st.deleted[id];
  }
  const loaded = await getNote(id);
  // Bekleme sirasinda not degismis olabilir: en guncel hali alinir ve araya baska is
  // girmeden (ayni senkron adimda) yerine konur.
  const cur = peekNote(id) ?? loaded;
  if (cur?.sample) return false;
  const d = decide(cur?.updatedAt, row.client_updated_at, st.synced[id]);
  st.owner[id] = userId;
  if (d === 'same') {
    st.synced[id] = row.client_updated_at;
    return false;
  }
  if (d === 'keep') return false;
  if (d === 'resend') {
    delete st.synced[id];
    return false;
  }
  const incoming = row.body !== undefined ? noteFromRow(row) : null;
  if (!incoming) return false;
  st.synced[id] = row.client_updated_at;
  // merge: birlesik not bu cihazda daha yeni olur ve sonra gonderilir.
  await putNote(d === 'merge' && cur ? mergeNotes(cur, incoming) : incoming);
  return true;
}

async function pull(remote: SyncRemote, userId: string, st: SyncState): Promise<boolean> {
  const saved = st.cursor[userId] ?? null;
  const since = saved ? overlapStart(saved.at) : null;
  const metas = new Map((await listNotes()).map((m) => [m.id, m.updatedAt]));
  let from: Cursor | null = null;
  let changed = false;
  for (;;) {
    const rows = await remote.changes(from, since, PAGE);
    const need = rows.filter((r) => needsBody(r, userId, st, metas)).map((r) => r.id);
    const bodies = new Map<string, RemoteRow>();
    for (let i = 0; i < need.length; i += BODY_BATCH) {
      for (const r of await remote.getMany(need.slice(i, i + BODY_BATCH))) bodies.set(r.id, r);
    }
    for (const row of rows) {
      // Liste ile not alinirken arada degismis olabilir: hangisi daha yeniyse o uygulanir.
      const full = bodies.get(row.id);
      const use = full && full.client_updated_at >= row.client_updated_at ? full : row;
      if (await applyRemote(use, userId, st)) changed = true;
    }
    if (!rows.length) break;
    const last = rows[rows.length - 1];
    from = { at: last.server_updated_at, id: last.id };
    st.cursor[userId] = from;
    await saveState();
    if (rows.length < PAGE) break;
  }
  return changed;
}

async function pushDeletes(remote: SyncRemote, userId: string, st: SyncState): Promise<void> {
  for (const [id, d] of Object.entries(st.deleted)) {
    if (d.owner !== userId) continue;
    const row: PushRow = { id, title: '', body: null, search_text: '', client_updated_at: d.t, deleted: true };
    if (!(await remote.update(row))) {
      // Sunucuda hic yoksa yapilacak bir sey yok. Silindikten sonra baska cihazda
      // degistirildiyse not geri gelir (son degisiklik kazanir).
      const [r] = await remote.getMany([id]);
      if (r && !r.deleted && r.client_updated_at > d.t) {
        delete st.deleted[id];
        await applyRemote(r, userId, st);
        await saveState();
        continue;
      }
    }
    delete st.deleted[id];
    forget(st, id);
    await saveState();
  }
}

async function pushNote(remote: SyncRemote, userId: string, st: SyncState, note: Note): Promise<void> {
  if (await sendNote(remote, note, st.synced[note.id] !== undefined)) {
    st.owner[note.id] = userId;
    st.synced[note.id] = note.updatedAt;
    return;
  }
  // Sunucuda daha yeni bir surum var (baska cihazdan, henuz alinmamis): once alinir
  // (gerekirse birlestirilir), sonra bu cihazdaki degisiklik yeniden gonderilir.
  const [r] = await remote.getMany([note.id]);
  if (!r) return;
  await applyRemote(r, userId, st);
  let cur = peekNote(note.id);
  if (!cur || st.synced[note.id] === cur.updatedAt) return;
  if (cur.updatedAt <= r.client_updated_at) {
    // Saati geri kalmis cihaz: bu cihazdaki degisiklik sunucudakinden sonra yapildi.
    cur = { ...cur, updatedAt: r.client_updated_at + 1 };
    await putNote(cur);
  }
  if (await remote.update(rowFromNote(cur))) {
    st.owner[note.id] = userId;
    st.synced[note.id] = cur.updatedAt;
  }
}

/** Notu gonderir: daha once gonderilmisse once guncelleme, ilk kez gonderiliyorsa once ekleme denenir. */
async function sendNote(remote: SyncRemote, note: Note, known: boolean): Promise<boolean> {
  const row = rowFromNote(note);
  if (known) return (await remote.update(row)) || (await remote.insert(row));
  return (await remote.insert(row)) || (await remote.update(row));
}

async function push(remote: SyncRemote, userId: string, st: SyncState): Promise<void> {
  for (const m of await listNotes()) {
    if (m.sample || !ID_RE.test(m.id)) continue;
    const owner = st.owner[m.id];
    if (owner && owner !== userId) continue;
    const updatedAt = peekNote(m.id)?.updatedAt ?? m.updatedAt;
    if (st.synced[m.id] === updatedAt || st.rejected[m.id] === updatedAt) continue;
    const note = await getNote(m.id);
    if (!note || note.sample) continue;
    try {
      await pushNote(remote, userId, st, note);
      delete st.rejected[m.id];
    } catch (e) {
      if (!(e instanceof SyncRejected)) throw e;
      st.rejected[m.id] = note.updatedAt;
    }
    await saveState();
  }
}

/**
 * Bir esitleme turu: once baska cihazlardaki degisiklikler alinir, sonra bu cihazda
 * silinenler ve degisenler gonderilir. Baska cihazdan degisiklik geldiyse true.
 */
export async function syncOnce(remote: SyncRemote, userId: string): Promise<boolean> {
  const st = await loadState();
  const changed = await pull(remote, userId, st);
  await pushDeletes(remote, userId, st);
  await push(remote, userId, st);
  await saveState();
  return changed;
}

/**
 * Bu cihazda silinen not: giris yapan uyenin (ya da henuz kimsenin olmayan) notuysa diger
 * cihazlardan da silinmek uzere kaydedilir. Baska hesabin notu yalnizca bu cihazdan silinir.
 */
export async function recordDeletion(id: string, lastUpdatedAt: number, currentUser: string | null): Promise<void> {
  const st = await loadState();
  const owner = st.owner[id];
  forget(st, id);
  if (currentUser && (!owner || owner === currentUser)) {
    st.deleted[id] = { t: Math.max(Date.now(), lastUpdatedAt + 1), owner: currentUser };
  }
  await saveState();
}

/** Hesaptan cikilirken: henuz esitlenmemis notlar o hesabin sayilir (sonra giren baska hesaba gitmez). */
export async function claimUnowned(userId: string): Promise<void> {
  const st = await loadState();
  for (const m of await listNotes()) {
    if (!m.sample && !st.owner[m.id]) st.owner[m.id] = userId;
  }
  await saveState();
}

// ---------------------------------------------------------------- uygulamadaki calisma

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'offline';
export interface SyncStatus {
  phase: SyncPhase;
  lastSync: number | null;
}

let status: SyncStatus = { phase: 'off', lastSync: null };
const statusListeners = new Set<() => void>();
function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  statusListeners.forEach((l) => l());
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (cb) => {
      statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },
    () => status,
    () => status,
  );
}

/** Oturumdaki uye (misafir ve giris yapmamis kullanici haric). */
function sessionMember(): string | null {
  if (!accountsEnabled) return null;
  const user = getSession()?.user;
  return user && !user.is_anonymous ? user.id : null;
}

/** Esitleme yapilacak uye; esitleme kapaliysa null. */
function memberId(): string | null {
  return getSettings().cloudSync ? sessionMember() : null;
}

let started = false;
let running: Promise<void> | null = null;
let again = false;
let suspended = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pushDue = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let lastRun = 0;
let afterPull: (() => void) | null = null;

async function runLoop(): Promise<void> {
  do {
    again = false;
    const userId = memberId();
    const remote = supabaseRemote();
    if (!userId || !remote || suspended) {
      setStatus({ phase: 'off' });
      return;
    }
    setStatus({ phase: 'syncing' });
    lastRun = Date.now();
    try {
      const changed = await syncOnce(remote, userId);
      setStatus({ phase: 'idle', lastSync: Date.now() });
      if (changed) afterPull?.();
    } catch {
      // Internet yok ya da sunucuya ulasilamadi: bir sonraki turda yeniden denenir.
      setStatus({ phase: 'offline' });
    }
  } while (again && !suspended);
}

/** Simdi esitle (calisiyorsa bitince bir kez daha). */
export function requestSync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = runLoop().finally(() => {
    running = null;
  });
  return running;
}

/** Kisa sure once esitlendiyse tekrarlanmaz (ekran degisimlerinde art arda istek gitmesin). */
export function syncSoon(minGapMs = 15_000): void {
  if (Date.now() - lastRun >= minGapMs) void requestSync();
}

function schedulePush() {
  if (!memberId()) return;
  const now = Date.now();
  if (!pushTimer) pushDue = now + PUSH_MAX_WAIT_MS;
  else clearTimeout(pushTimer);
  pushTimer = setTimeout(
    () => {
      pushTimer = null;
      void requestSync();
    },
    Math.max(0, Math.min(PUSH_DELAY_MS, pushDue - now)),
  );
}

function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    if (AppState.currentState === 'active') syncSoon(POLL_MS / 2);
  }, POLL_MS);
}

/** Cihazdaki verileri silerken: esitleme durdurulur (silinen notlar hesaptan silinmez). */
export async function suspendSync(): Promise<void> {
  suspended = true;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = null;
  await running?.catch(() => {});
  resetSyncState();
}

/**
 * Uye cikis yaparken: son degisiklikler gonderilir, hesapta saklanan notlar bu cihazdan
 * kaldirilir (baska birinin cihazinda notlar kalmasin; yeniden giriste geri gelir).
 * Hesaba gonderilemeyen notlar kaybolmasin diye cihazda kalir; sayilari dondurulur.
 */
export async function removeAccountNotes(timeoutMs = 15_000): Promise<number> {
  const userId = memberId();
  if (!userId) return 0;
  await Promise.race([requestSync(), new Promise<void>((r) => setTimeout(r, timeoutMs))]);
  await suspendSync();
  const st = await loadState();
  let kept = 0;
  for (const m of await listNotes()) {
    if (m.sample) continue;
    const owner = st.owner[m.id];
    if (owner && owner !== userId) continue;
    const version = peekNote(m.id)?.updatedAt ?? m.updatedAt;
    if (owner === userId && st.synced[m.id] === version) {
      await deleteNote(m.id, { localOnly: true });
      forget(st, m.id);
    } else {
      st.owner[m.id] = userId;
      kept += 1;
    }
  }
  // Yeniden giriste notlarin hepsi yeniden indirilir.
  delete st.cursor[userId];
  await saveState();
  return kept;
}

/** Bu cihazdaki uye cikista notlari hesapta saklandigi icin cihazdan kaldirilacak mi. */
export function notesLeaveWithAccount(): boolean {
  return memberId() !== null;
}

/**
 * Uygulama acilinca bir kez cagrilir. Giris yapan uyenin notlari hemen, sonra uygulama
 * one geldikce, notlar degistikce ve arada bir esitlenir.
 * onRemoteChange: baska cihazdan not geldiginde (ornegin hatirlatmalari tazelemek icin).
 */
export function startNoteSync(onRemoteChange?: () => void): void {
  if (started || !accountsEnabled) return;
  started = true;
  afterPull = onRemoteChange ?? null;
  // Oturumdaki uye (esitleme ayari kapali olsa da) ve esitlemenin yapildigi uye.
  let member = sessionMember();
  let activeUser = memberId();
  const refresh = () => {
    const next = memberId();
    if (next === activeUser) return;
    activeUser = next;
    if (next) void requestSync();
    else setStatus({ phase: 'off' });
  };

  // Esitleme kapaliyken silinen not da kaydedilir; acilinca diger cihazlardan da silinir.
  onNoteDeleted((id, lastUpdatedAt) => {
    void recordDeletion(id, lastUpdatedAt, sessionMember())
      .then(schedulePush)
      .catch(() => {});
  });
  subscribeNotes(schedulePush);
  subscribeSession(() => {
    const next = sessionMember();
    if (next !== member) {
      // Cikan uyenin henuz gonderilmemis notlari onun sayilir; sonra giren baska bir
      // hesaba gonderilmez.
      if (member) void claimUnowned(member).catch(() => {});
      member = next;
      suspended = false;
    }
    refresh();
  });
  subscribeSettings(refresh);
  AppState.addEventListener('change', (s: AppStateStatus) => {
    if (s === 'active') syncSoon();
  });
  startPolling();
  if (activeUser) void requestSync();
}
