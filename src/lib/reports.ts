/**
 * Yapay zeka icerigini bildirme (Google Play'in yapay zeka icerigi kurali).
 * Giris yapilmissa bildirim Supabase'deki content_reports tablosuna gider;
 * hesapsiz kullanimda yalnizca bu cihazda gizlenir.
 */
import { supabase, getSession } from './auth';

export type ReportReason = 'offensive' | 'wrong' | 'other';

export interface ReportInput {
  kind: 'answer' | 'reading';
  reason: ReportReason;
  question: string;
  content: string;
  model?: string;
}

/** Tablo sinirlariyla ayni uzunluklara kirpar. */
export function reportRow(r: ReportInput) {
  return {
    kind: r.kind,
    reason: r.reason,
    question: r.question.slice(0, 500),
    content: r.content.slice(0, 4000),
    model: (r.model ?? '').slice(0, 100) || null,
  };
}

/** 'sent': gelistiriciye ulasti; 'local': hesap yok, yalnizca cihazda gizlendi. */
export async function sendReport(r: ReportInput): Promise<'sent' | 'local'> {
  if (!supabase || !getSession()) return 'local';
  const { error } = await supabase.from('content_reports').insert(reportRow(r));
  if (error) throw new Error(error.message);
  return 'sent';
}
