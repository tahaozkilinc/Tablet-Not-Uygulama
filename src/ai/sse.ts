/**
 * Sunucu-gonderimli olaylar (SSE) icin saf ayristirma yardimcilari.
 *
 * Hem uygulama (XMLHttpRequest ile artarak gelen metin parcalari) hem sunucu
 * (Gemini akis yanitinin govdesi) ayni cozucuyu kullanir. Bu dosya React
 * Native'e ya da Node'a bagli degildir; yalnizca metin isler, boylece dogrudan
 * test edilebilir.
 *
 * Uygulamanin kendi (ucretsiz plan) akis bicimi:  her olay bir JSON satiridir:
 *   data: {"delta":"..."}           cevaba eklenecek metin parcasi
 *   data: {"done":true,"sources":[...],"answeredBy":"..."}   bitti
 *   data: {"error":"...","code":"..."}                        akis ortasinda hata
 * Google Gemini'nin ":streamGenerateContent?alt=sse" akisinda ise her olayin
 * "data" govdesi bir generateContent parcasidir (asagidaki GeminiChunk).
 */

/** Gemini akis parcasi (generateContent cevabiyla ayni bicim, akista parca parca gelir). */
export interface GeminiChunk {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    finishReason?: string;
    groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] };
  }[];
  promptFeedback?: { blockReason?: string };
}

/**
 * Bir SSE olay cercevesinden "data" govdesini cikarir. Yorum satirlari (":..."),
 * "event:" gibi alanlar ve bos cerceveler yok sayilir; birden cok "data:" satiri
 * SSE kuralina gore yeni satirla birlestirilir. Govde yoksa null.
 */
function frameData(frame: string): string | null {
  const data = frame
    .split('\n')
    .filter((l) => l === 'data:' || l.startsWith('data:'))
    .map((l) => {
      const v = l.slice(5);
      return v.startsWith(' ') ? v.slice(1) : v;
    })
    .join('\n');
  return data.length ? data : null;
}

/**
 * Artarak gelen bir SSE metnini tam olaylara boler. push(parca) her cagrildiginda
 * o ana kadar TAMAMLANMIS olaylarin "data" govdelerini sirayla dondurur; yarim
 * kalan son cerceve iceride tutulur ve sonraki parcayla birlestirilir. flush()
 * akis bitince iceride kalan son cerceveyi (varsa) verir.
 */
export function createSseDecoder(): { push(chunk: string): string[]; flush(): string[] } {
  let buffer = '';
  return {
    push(chunk: string): string[] {
      // \r\n ve tek \r, \n'e cevrilir (SSE cercevesi bos satirla ayrilir).
      buffer += chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const out: string[] = [];
      let idx: number;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const d = frameData(frame);
        if (d !== null) out.push(d);
      }
      return out;
    },
    flush(): string[] {
      const frame = buffer;
      buffer = '';
      const d = frame ? frameData(frame) : null;
      return d !== null ? [d] : [];
    },
  };
}

/** Gemini parcasindan dusunme olmayan metni toplar (cevaba eklenecek parca). */
export function geminiChunkText(chunk: GeminiChunk): string {
  return (chunk.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('');
}

/** Gemini parcasindaki web kaynaklari (varsa; akis boyunca birikir). */
export function geminiChunkSources(chunk: GeminiChunk): { url: string; title: string }[] {
  const out: { url: string; title: string }[] = [];
  for (const c of chunk.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
    if (c.web?.uri) out.push({ url: c.web.uri, title: c.web.title || c.web.uri });
  }
  return out;
}

/** Gemini parcasinin guvenlik/engel nedeni (akis hic metin getirmediyse aciksa). */
export function geminiBlockReason(chunk: GeminiChunk): string | null {
  return chunk.candidates?.[0]?.finishReason ?? chunk.promptFeedback?.blockReason ?? null;
}
