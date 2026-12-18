/**
 * Anlamsal arama icin metin vektorleri (embedding). Anthropic'in kendi
 * embedding modeli yoktur; Anthropic'in onerdigi Voyage AI ya da OpenAI
 * kullanilabilir. Ikisi de cok dillidir (Turkce dahil) ve 1024 boyutlu vektor
 * uretecek sekilde ayarlanir (veritabanindaki sutun 1024 boyutludur).
 *
 * Saglayici ayarlanmazsa anlamsal arama kapali kalir; kelime ve yazim farki
 * aramasi calismaya devam eder.
 */
import OpenAI from 'openai';

export const EMBED_DIM = 1024;
const MAX_BATCH = 64;
const MAX_CHARS = 2000;

export type EmbedKind = 'query' | 'document';

export interface Embedder {
  name: string;
  embed(texts: string[], kind: EmbedKind): Promise<number[][]>;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

function check(vectors: number[][], count: number): number[][] {
  if (vectors.length !== count) throw new Error('embedding count mismatch');
  for (const v of vectors) {
    if (!Array.isArray(v) || v.length !== EMBED_DIM || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) {
      throw new Error('embedding shape');
    }
  }
  return vectors;
}

async function batched(texts: string[], fn: (batch: string[]) => Promise<number[][]>): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += MAX_BATCH) {
    const batch = texts.slice(i, i + MAX_BATCH).map((t) => t.slice(0, MAX_CHARS) || ' ');
    out.push(...check(await fn(batch), batch.length));
  }
  return out;
}

/** Voyage AI (https://api.voyageai.com). Model adi ortam degiskeniyle degistirilebilir. */
export function voyageEmbedder(apiKey: string, model = 'voyage-3.5', fetchImpl: Fetch = fetch): Embedder {
  return {
    name: `voyage:${model}`,
    embed: (texts, kind) =>
      batched(texts, async (batch) => {
        const r = await fetchImpl('https://api.voyageai.com/v1/embeddings', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: batch, model, input_type: kind, output_dimension: EMBED_DIM, truncation: true }),
          signal: AbortSignal.timeout(20_000),
        });
        if (!r.ok) throw new Error(`voyage ${r.status}`);
        const j = (await r.json()) as { data?: { embedding: number[]; index: number }[] };
        const data = [...(j.data ?? [])].sort((a, b) => a.index - b.index);
        return data.map((d) => d.embedding);
      }),
  };
}

/** OpenAI text-embedding-3 modelleri (boyut 1024'e indirilir). */
export function openaiEmbedder(apiKey: string, model = 'text-embedding-3-small', client?: OpenAI): Embedder {
  const c = client ?? new OpenAI({ apiKey, timeout: 20_000, maxRetries: 2 });
  return {
    name: `openai:${model}`,
    embed: (texts) =>
      batched(texts, async (batch) => {
        const r = await c.embeddings.create({ model, input: batch, dimensions: EMBED_DIM });
        return [...r.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
      }),
  };
}

/** Ortam degiskenlerinden saglayici (yoksa null: anlamsal arama kapali). */
export function embedderFromEnv(env: NodeJS.ProcessEnv): Embedder | null {
  const provider = (env.EMBEDDINGS_PROVIDER ?? '').toLowerCase();
  if (provider === 'voyage' && env.VOYAGE_API_KEY) return voyageEmbedder(env.VOYAGE_API_KEY, env.EMBEDDINGS_MODEL || undefined);
  if (provider === 'openai' && env.OPENAI_API_KEY) return openaiEmbedder(env.OPENAI_API_KEY, env.EMBEDDINGS_MODEL || undefined);
  return null;
}
