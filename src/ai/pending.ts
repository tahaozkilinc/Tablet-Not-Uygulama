/**
 * Internet yokken (ya da sunucu yogunken) yapilamayan yapay zeka isleri.
 *
 * - Okunacak notlar: yazildiktan sonra okunamayan notlar. Not sayfasi yazi gelince
 *   notu buraya ekler; okuma basarili olunca cikarilir. Uygulama okuma bitmeden
 *   kapansa da not bir dahaki acilista okunur.
 * - Cevaplanacak sorular: cevap istegi baglanti olmadigi icin gidemeyen sorular.
 *
 * Liste cihazda saklanir; baglanti gelince ya da uygulama one gelince islenir.
 */
import { getJson, setJson } from '@/lib/kv';

const KEY = 'ai.pending:v1';
/** Liste sinirsiz buyumesin (cok eski isler sirayla duser). */
const MAX = 200;

export interface PendingAnswer {
  noteId: string;
  insightId: string;
}

interface Stored {
  reads: string[];
  answers: PendingAnswer[];
}

let state: Stored | null = null;
let loading: Promise<Stored> | null = null;

async function load(): Promise<Stored> {
  if (state) return state;
  loading ??= getJson<Stored>(KEY, { reads: [], answers: [] }).then((s) => {
    state ??= {
      reads: Array.isArray(s?.reads) ? s.reads.filter((x) => typeof x === 'string') : [],
      answers: Array.isArray(s?.answers) ? s.answers.filter((a) => a && typeof a.noteId === 'string' && typeof a.insightId === 'string') : [],
    };
    return state;
  });
  return loading;
}

async function save(): Promise<void> {
  if (state) await setJson(KEY, state).catch(() => {});
}

export async function markReadPending(noteId: string): Promise<void> {
  const s = await load();
  if (s.reads.includes(noteId)) return;
  s.reads = [...s.reads, noteId].slice(-MAX);
  await save();
}

export async function clearReadPending(noteId: string): Promise<void> {
  const s = await load();
  if (!s.reads.includes(noteId)) return;
  s.reads = s.reads.filter((x) => x !== noteId);
  await save();
}

export async function markAnswerPending(noteId: string, insightId: string): Promise<void> {
  const s = await load();
  if (s.answers.some((a) => a.insightId === insightId)) return;
  s.answers = [...s.answers, { noteId, insightId }].slice(-MAX);
  await save();
}

export async function clearAnswerPending(insightId: string): Promise<void> {
  const s = await load();
  if (!s.answers.some((a) => a.insightId === insightId)) return;
  s.answers = s.answers.filter((a) => a.insightId !== insightId);
  await save();
}

export async function pendingWork(): Promise<{ reads: string[]; answers: PendingAnswer[] }> {
  const s = await load();
  return { reads: [...s.reads], answers: [...s.answers] };
}

/** Testler icin: bellekteki listeyi unutur. */
export function resetPendingForTests(): void {
  state = null;
  loading = null;
}
