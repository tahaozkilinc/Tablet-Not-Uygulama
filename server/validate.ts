/**
 * Gelen isteklerin siki dogrulamasi: tipler, uzunluklar, adet sinirlari,
 * base64 bicimi, MCP adresleri (yalnizca https ve ic aga yonelmeyen adresler).
 * Bilinmeyen alanlar atilir; hicbir alan dogrudan guvenilmez.
 */
import { z } from 'zod';

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
const b64 = (max: number) => z.string().min(16).max(max).regex(B64, 'base64');
const text = (max: number) => z.string().max(max);

/** Ozel / ic ag adresleri (SSRF): localhost, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, .local, .internal */
export function isPublicHttpsUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h.includes('.') && !h.includes(':')) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(h)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
  if (h.includes(':')) {
    // IPv6: dongu, yerel ve benzersiz-yerel araliklar
    if (h === '::1' || h === '::' || /^(fc|fd|fe8|fe9|fea|feb)/.test(h) || h.startsWith('::ffff:')) return false;
  }
  return true;
}

const profile = z.object({ name: text(100), role: text(200), about: text(1000) });

/** Istemcinin istedigi model (yalnizca ucretsiz plandaki izinli listeden secilir). */
const modelHint = z.string().max(80).regex(/^[a-z0-9.-]*$/).optional();

export const AnalyzeSchema = z.object({
  model: modelHint,
  // El yazisi yoksa (yalnizca klavyeyle yazildiysa) gorsel olmayabilir.
  pageImages: z.array(b64(3_000_000)).max(8),
  personal: z.object({
    profile,
    glossary: z.array(text(60)).max(300),
    corrections: text(8000),
    calibrationSheet: z.object({ png: b64(3_000_000), legend: text(4000) }).nullable(),
  }),
  now: text(200),
  meeting: z
    .object({
      eventTitle: text(300),
      start: text(40),
      end: text(40),
      attendees: z.array(text(120)).max(40),
      location: text(300).nullable().optional(),
    })
    .nullable(),
  previousText: text(20_000).nullable(),
  typedText: text(20_000).nullable().optional(),
}).refine((v) => v.pageImages.length > 0 || !!v.typedText, { message: 'empty' });

export const AnswerSchema = z.object({
  model: modelHint,
  question: z.string().min(1).max(2000),
  kind: z.enum(['question', 'research']),
  noteText: text(20_000),
  noteTitle: text(300),
  now: text(200),
  webSearch: z.boolean(),
  profile,
  mcpServers: z
    .array(
      z.object({
        name: z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/),
        url: z.string().max(500).refine(isPublicHttpsUrl, 'url'),
        token: text(4000).optional(),
      }),
    )
    .max(5)
    .default([]),
});

export const WebhookSchema = z.object({
  event: z
    .object({
      type: z.string().max(60),
      environment: z.enum(['SANDBOX', 'PRODUCTION']).optional(),
      app_user_id: z.string().max(200).optional(),
    })
    .passthrough(),
});

export type AnalyzeBody = z.infer<typeof AnalyzeSchema>;
export type AnswerBody = z.infer<typeof AnswerSchema>;
