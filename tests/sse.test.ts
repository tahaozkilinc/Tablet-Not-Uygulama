/**
 * Saf SSE ayristirma yardimcilari (src/ai/sse.ts): artarak gelen metnin tam
 * olaylara bolunmesi, Gemini parcalarindan metin/kaynak cikarimi.
 */
import { describe, expect, it } from 'vitest';

import { createSseDecoder, geminiBlockReason, geminiChunkSources, geminiChunkText } from '@/ai/sse';

describe('createSseDecoder', () => {
  it('tam olaylari verir, yarim kalani iceride tutar', () => {
    const d = createSseDecoder();
    expect(d.push('data: bir\n\ndata: iki\n\n')).toEqual(['bir', 'iki']);
    expect(d.push('data: ya')).toEqual([]);
    expect(d.push('rim\n\n')).toEqual(['yarim']);
  });

  it('parcalar olay sinirlarina denk gelmese de dogru birlesir', () => {
    const d = createSseDecoder();
    expect(d.push('da')).toEqual([]);
    expect(d.push('ta: mer')).toEqual([]);
    expect(d.push('haba\n')).toEqual([]);
    expect(d.push('\n')).toEqual(['merhaba']);
  });

  it('cok satirli data birlesir; yorum ve bos cerceve atlanir; \\r\\n normallesir', () => {
    const d = createSseDecoder();
    expect(d.push(': yorum\n\n')).toEqual([]);
    expect(d.push('data: a\r\ndata: b\r\n\r\n')).toEqual(['a\nb']);
    // "data:" sonrasi tek bosluk soyulur ama ikincisi korunur.
    expect(d.push('data:  bosluk\n\n')).toEqual([' bosluk']);
  });

  it('flush akis sonundaki son cerceveyi (bos satirsiz) verir', () => {
    const d = createSseDecoder();
    expect(d.push('data: son')).toEqual([]);
    expect(d.flush()).toEqual(['son']);
    expect(d.flush()).toEqual([]);
  });

  it('JSON govdeli olaylar oldugu gibi gecer (uygulamanin kendi bicimi)', () => {
    const d = createSseDecoder();
    expect(d.push('data: {"delta":"KDV "}\n\ndata: {"done":true}\n\n')).toEqual(['{"delta":"KDV "}', '{"done":true}']);
  });
});

describe('Gemini parca cikarimi', () => {
  const chunk = (parts: { text?: string; thought?: boolean }[], extra: Record<string, unknown> = {}) => ({
    candidates: [{ content: { parts }, ...extra }],
  });

  it('dusunme parcalari metne karismaz', () => {
    expect(geminiChunkText(chunk([{ text: 'gizli', thought: true }, { text: 'KDV ' }, { text: 'vergidir.' }]))).toBe('KDV vergidir.');
  });

  it('bos / metinsiz parca bos dizge verir', () => {
    expect(geminiChunkText({})).toBe('');
    expect(geminiChunkText(chunk([]))).toBe('');
  });

  it('kaynaklar grounding metadata\'dan toplanir', () => {
    const c = chunk([{ text: 'x' }], {
      groundingMetadata: { groundingChunks: [{ web: { uri: 'https://gib.gov.tr', title: 'GİB' } }, { web: { uri: 'https://x' } }] },
    });
    expect(geminiChunkSources(c)).toEqual([
      { url: 'https://gib.gov.tr', title: 'GİB' },
      { url: 'https://x', title: 'https://x' },
    ]);
  });

  it('guvenlik/engel nedeni okunur', () => {
    expect(geminiBlockReason({ candidates: [{ finishReason: 'SAFETY' }] })).toBe('SAFETY');
    expect(geminiBlockReason({ promptFeedback: { blockReason: 'BLOCKLIST' } })).toBe('BLOCKLIST');
    expect(geminiBlockReason({})).toBeNull();
  });
});
