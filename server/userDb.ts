/**
 * Kullanicinin KENDI oturumuyla Supabase'e erisim (PostgREST).
 *
 * Notlar ve arama parcalari icin sunucu service_role anahtarini KULLANMAZ:
 * istegi yapan kullanicinin erisim belirteci aynen iletilir, boylece
 * veritabanindaki satir duzeyi guvenlik (RLS) sunucu kodunda bir hata olsa
 * bile baska kullanicinin notuna erisimi engeller.
 */
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface IndexCandidate {
  id: string;
  title: string;
  body: unknown;
  deleted: boolean;
  created_at: number;
  client_updated_at: number;
  server_updated_at: string;
}

export interface ChunkRow {
  note_id: string;
  idx: number;
  kind: string;
  content: string;
}

export interface SearchRow {
  note_id: string;
  title: string;
  snippet: string;
  kind: string;
  score: number;
  lexical: boolean;
  semantic: boolean;
  client_updated_at: number;
}

export interface UserDb {
  notesToIndex(max: number): Promise<IndexCandidate[]>;
  replaceChunks(noteId: string, chunks: { idx: number; kind: string; content: string; embedding: number[] | null }[], seenAt: string): Promise<void>;
  chunksMissingEmbeddings(max: number): Promise<{ note_id: string; idx: number; content: string }[]>;
  setChunkEmbeddings(items: { note_id: string; idx: number; embedding: number[] }[]): Promise<void>;
  search(terms: string[], embedding: number[] | null, count: number, minSimilarity: number): Promise<SearchRow[]>;
  chunksOf(noteIds: string[]): Promise<ChunkRow[]>;
  recentNotes(limit: number): Promise<{ id: string; title: string; created_at: number }[]>;
}

const NOTE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function userDb(supabaseUrl: string, anonKey: string, accessToken: string, fetchImpl: Fetch = fetch): UserDb {
  const base = supabaseUrl.replace(/\/$/, '');
  const headers = { apikey: anonKey, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };

  async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const r = await fetchImpl(`${base}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`rpc ${fn} ${r.status}`);
    const text = await r.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  async function get<T>(path: string): Promise<T> {
    const r = await fetchImpl(`${base}/rest/v1/${path}`, { headers, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`rest ${r.status}`);
    return (await r.json()) as T;
  }

  const vecText = (v: number[]) => `[${v.join(',')}]`;

  return {
    notesToIndex: (max) => rpc<IndexCandidate[]>('notes_to_index', { max_count: max }),
    replaceChunks: (noteId, chunks, seenAt) =>
      rpc<void>('replace_note_chunks', {
        p_note_id: noteId,
        p_chunks: chunks.map((c) => ({ ...c, embedding: c.embedding })),
        p_seen_at: seenAt,
      }),
    chunksMissingEmbeddings: (max) => rpc('chunks_missing_embeddings', { max_count: max }),
    setChunkEmbeddings: (items) => rpc<void>('set_chunk_embeddings', { p_items: items }),
    search: (terms, embedding, count, minSimilarity) =>
      rpc<SearchRow[]>('search_notes', {
        terms,
        q_embedding: embedding ? vecText(embedding) : null,
        match_count: count,
        min_similarity: minSimilarity,
      }),
    chunksOf: (noteIds) => {
      const ids = noteIds.filter((id) => NOTE_ID.test(id)).slice(0, 20);
      if (!ids.length) return Promise.resolve([]);
      return get<ChunkRow[]>(`note_chunks?select=note_id,idx,kind,content&note_id=in.(${ids.join(',')})&order=note_id,idx&limit=400`);
    },
    recentNotes: (limit) =>
      get(`notes?select=id,title,created_at&deleted=eq.false&order=client_updated_at.desc&limit=${Math.min(Math.max(1, limit), 20)}`),
  };
}
