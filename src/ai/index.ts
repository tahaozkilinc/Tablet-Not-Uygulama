/**
 * Uygulamanin yapay zeka akisi:
 *
 *   el yazisi -> gorsel -> (kalibrasyon + duzeltmeler + sozluk) -> model
 *     -> temiz metin, ozet, sorular, gorevler, tarihler
 *     -> hatirlaticilar kurulur, sorular arka planda cevaplanir
 *
 * Saglayici ayarlardan secilir: Claude (varsayilan), ChatGPT ya da kendi sunucunuz.
 */
import { useSyncExternalStore } from 'react';

import { addCorrections, correctionHints, getCalibration, loadCalibration, setSheet } from '@/lib/calibration';
import { nowContext } from '@/lib/dates';
import { isActionable, isAnswerable, mergeGlossary, mergeInsights } from '@/lib/insights';
import { flushNote, getNote, updateNote } from '@/lib/notes';
import { addToSystem, cancelReminder, scheduleReminder } from '@/lib/reminders';
import { renderCalibrationSheet, renderNoteImages } from '@/lib/render';
import { getApiKey, getMcpToken, getSettings, updateSettings } from '@/lib/settings';
import { diffWords } from '@/lib/textdiff';
import type { Insight, Note } from '@/lib/types';

import { AiError, analyzeWithClaude, answerWithClaude, makeClaudeClient } from './claude';
import { analyzeWithOpenAi, answerWithOpenAi, makeOpenAiClient } from './openai';
import { analyzeRemote, answerRemote } from './remote';
import type { AnalysisResult, AnalyzeInput, AnswerInput, AnswerResult, PersonalContext } from './schema';

export { AiError };

// ---------------------------------------------------------------- durum

export type ReadState = { state: 'idle' } | { state: 'reading' } | { state: 'error'; message: string };
const readStates = new Map<string, ReadState>();
const stateListeners = new Set<() => void>();
const IDLE: ReadState = { state: 'idle' };

function setReadState(id: string, s: ReadState) {
  readStates.set(id, s);
  stateListeners.forEach((l) => l());
}

export function useReadState(noteId: string): ReadState {
  return useSyncExternalStore(
    (cb) => {
      stateListeners.add(cb);
      return () => stateListeners.delete(cb);
    },
    () => readStates.get(noteId) ?? IDLE,
  );
}

// ---------------------------------------------------------------- saglayici

export async function isConfigured(): Promise<boolean> {
  const s = getSettings();
  if (s.provider === 'server') return !!s.serverUrl;
  return !!(await getApiKey(s.provider));
}

async function callAnalyze(input: Omit<AnalyzeInput, 'model'>): Promise<AnalysisResult> {
  const s = getSettings();
  if (s.provider === 'server') {
    if (!s.serverUrl) throw new AiError('Sunucu adresi girilmemiş (Ayarlar).', 'auth');
    return analyzeRemote(s.serverUrl, await getApiKey('server'), { ...input, model: s.claudeModel });
  }
  const key = await getApiKey(s.provider);
  if (!key) throw new AiError('Yapay zeka bağlantısı yok. Ayarlar > Yapay zeka bölümünden anahtar girin.', 'auth');
  if (s.provider === 'openai') {
    return analyzeWithOpenAi(makeOpenAiClient(key), { ...input, model: s.openaiModel });
  }
  return analyzeWithClaude(makeClaudeClient(key), { ...input, model: s.claudeModel });
}

async function callAnswer(input: Omit<AnswerInput, 'model' | 'mcpServers'>): Promise<AnswerResult> {
  const s = getSettings();
  const mcpServers = await Promise.all(
    s.mcpServers
      .filter((m) => m.enabled && m.url)
      .map(async (m) => ({
        name: m.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'mcp',
        url: m.url,
        token: m.hasToken ? await getMcpToken(m.id) : undefined,
      })),
  );
  if (s.provider === 'server') {
    if (!s.serverUrl) throw new AiError('Sunucu adresi girilmemiş (Ayarlar).', 'auth');
    return answerRemote(s.serverUrl, await getApiKey('server'), { ...input, model: s.claudeModel, mcpServers });
  }
  const key = await getApiKey(s.provider);
  if (!key) throw new AiError('Yapay zeka bağlantısı yok. Ayarlar > Yapay zeka bölümünden anahtar girin.', 'auth');
  if (s.provider === 'openai') {
    return answerWithOpenAi(makeOpenAiClient(key), { ...input, model: s.openaiModel, mcpServers });
  }
  return answerWithClaude(makeClaudeClient(key), { ...input, model: s.claudeModel, mcpServers });
}

/** Ayarlar ekranindaki "Baglantiyi test et": jeton harcamadan anahtari dogrular. */
export async function testConnection(): Promise<string> {
  const s = getSettings();
  if (s.provider === 'server') {
    if (!s.serverUrl) throw new AiError('Sunucu adresi girilmemiş.', 'auth');
    let res: Response;
    try {
      res = await fetch(s.serverUrl.replace(/\/$/, '') + '/health');
    } catch {
      throw new AiError('Sunucuya bağlanılamadı.', 'network');
    }
    if (!res.ok) throw new AiError(`Sunucu yanıtı: ${res.status}`, 'other');
    const j = (await res.json()) as { model?: string };
    return `Sunucu çalışıyor (${j.model ?? 'model bilinmiyor'}).`;
  }
  const key = await getApiKey(s.provider);
  if (!key) throw new AiError('Önce API anahtarını girin.', 'auth');
  if (s.provider === 'openai') {
    try {
      const m = await makeOpenAiClient(key).models.retrieve(s.openaiModel);
      return `Bağlantı başarılı: ${m.id}`;
    } catch (e) {
      throw new AiError(e instanceof Error ? e.message : String(e), 'auth');
    }
  }
  try {
    const m = await makeClaudeClient(key).models.retrieve(s.claudeModel);
    return `Bağlantı başarılı: ${m.display_name ?? m.id}`;
  } catch (e) {
    throw new AiError(e instanceof Error ? e.message : String(e), 'auth');
  }
}

// ---------------------------------------------------------------- kisisellestirme

async function personalContext(): Promise<PersonalContext> {
  const cal = await loadCalibration();
  let sheet: PersonalContext['calibrationSheet'] = null;
  if (cal.sheetPng && cal.sheetLegend) {
    sheet = { png: cal.sheetPng, legend: cal.sheetLegend };
  } else if (Object.keys(cal.samples).length > 0) {
    const r = renderCalibrationSheet(cal);
    if (r) {
      sheet = r;
      await setSheet(r.png, r.legend);
    }
  }
  const s = getSettings();
  return {
    profile: s.profile,
    glossary: s.glossary,
    corrections: correctionHints(getCalibration()),
    calibrationSheet: sheet,
  };
}

// ---------------------------------------------------------------- okuma

const inFlight = new Set<string>();
const rerun = new Set<string>();

/**
 * Notu okur ve sonucu nota yazar. Ayni not icin zaten okuma yapiliyorsa,
 * bittikten sonra bir kez daha calisir (aradaki yeni yazilar da okunur).
 */
export async function readNote(noteId: string): Promise<void> {
  if (inFlight.has(noteId)) {
    rerun.add(noteId);
    return;
  }
  inFlight.add(noteId);
  try {
    do {
      rerun.delete(noteId);
      await readOnce(noteId);
    } while (rerun.has(noteId));
  } finally {
    inFlight.delete(noteId);
  }
}

async function readOnce(noteId: string) {
  const note = await getNote(noteId);
  if (!note || note.strokes.length === 0) return;
  setReadState(noteId, { state: 'reading' });
  try {
    const strokesUntil = note.strokes.reduce((m, s) => Math.max(m, s.t), 0);
    const pageImages = renderNoteImages(note.strokes);
    if (pageImages.length === 0) {
      setReadState(noteId, IDLE);
      return;
    }
    const result = await callAnalyze({
      pageImages,
      personal: await personalContext(),
      now: nowContext(),
      meeting: note.meeting,
      // Kullanici metni elle duzelttiyse onu baglam olarak ver.
      previousText: note.analysis ? note.analysis.text : null,
    });
    await applyAnalysis(noteId, result, strokesUntil);
    setReadState(noteId, IDLE);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    setReadState(noteId, { state: 'error', message });
  }
}

async function applyAnalysis(noteId: string, result: AnalysisResult, strokesUntil: number) {
  const note = await getNote(noteId);
  if (!note) return;
  const settings = getSettings();
  const merged = mergeInsights(note.insights, result.items);

  for (const r of merged.removed) await cancelReminder(r.notificationId);

  // Basligi yalnizca kullanici degistirmediyse ve toplanti basligi yoksa guncelle.
  const autoTitle = !note.meeting && /^Not, /.test(note.title);
  // Kullanici metni elle duzelttiyse, yeni okuma yeni satirlar getirmedikce duzeltilmis metni koru.
  const keepEdited = note.textEdited && note.analysis && result.text.length <= note.analysis.text.length + 4;

  updateNote(noteId, {
    title: autoTitle && result.title ? result.title : note.title,
    insights: merged.insights,
    analysis: {
      title: result.title,
      text: keepEdited ? note.analysis!.text : result.text,
      rawText: result.text,
      summary: result.summary,
      uncertain: result.uncertain,
      analyzedAt: Date.now(),
      strokesUntil,
    },
    textEdited: keepEdited ? true : false,
  });

  if (result.newTerms.length) {
    await updateSettings({ glossary: mergeGlossary(settings.glossary, result.newTerms) });
  }

  const fresh = (await getNote(noteId))!;
  for (const ins of [...merged.added, ...merged.rescheduled]) {
    if (isActionable(ins) && ins.due) await setupReminder(fresh, ins.id);
  }
  if (settings.autoAnswer) {
    for (const ins of merged.added) {
      if (isAnswerable(ins)) void answerInsight(noteId, ins.id);
    }
  }
  await flushNote(noteId);
}

// ---------------------------------------------------------------- eylemler

export function patchInsight(noteId: string, insightId: string, patch: Partial<Insight>) {
  updateNote(noteId, (n) => ({
    insights: n.insights.map((i) => (i.id === insightId ? { ...i, ...patch } : i)),
  }));
}

export async function setupReminder(note: Note, insightId: string) {
  const ins = note.insights.find((i) => i.id === insightId);
  if (!ins) return;
  const s = getSettings();
  await cancelReminder(ins.notificationId);
  const notificationId = (await scheduleReminder(note, ins, s.reminderLeadMinutes)) ?? undefined;
  let calendarItemId = ins.calendarItemId;
  if (s.systemReminders && !calendarItemId) {
    calendarItemId = (await addToSystem(note, ins, s.reminderLeadMinutes)) ?? undefined;
  }
  patchInsight(note.id, insightId, { notificationId, calendarItemId });
}

const answering = new Set<string>();

export async function answerInsight(noteId: string, insightId: string): Promise<void> {
  if (answering.has(insightId)) return;
  const note = await getNote(noteId);
  const ins = note?.insights.find((i) => i.id === insightId);
  if (!note || !ins || !isAnswerable(ins)) return;
  answering.add(insightId);
  patchInsight(noteId, insightId, { status: 'answering' });
  try {
    const s = getSettings();
    const res = await callAnswer({
      question: ins.text,
      kind: ins.kind === 'research' ? 'research' : 'question',
      noteText: note.analysis?.text ?? '',
      noteTitle: note.title,
      now: nowContext(),
      webSearch: s.webSearch,
      profile: s.profile,
    });
    patchInsight(noteId, insightId, { status: 'answered', answer: res.answer, sources: res.sources });
  } catch (err) {
    patchInsight(noteId, insightId, {
      status: 'error',
      answer: err instanceof Error ? err.message : String(err),
    });
  } finally {
    answering.delete(insightId);
    await flushNote(noteId);
  }
}

/**
 * Kullanici panelde metni duzelttiginde cagrilir: degisen kelimeler
 * "okunan -> dogru" olarak ogrenilir ve sonraki okumalarda kullanilir.
 */
export async function learnFromEdit(noteId: string, editedText: string) {
  const note = await getNote(noteId);
  if (!note?.analysis) return;
  // Sadece bu duzenlemede degisen kelimeler (ayni duzeltme iki kez sayilmasin).
  const pairs = diffWords(note.analysis.text, editedText);
  await addCorrections(pairs);
  updateNote(noteId, { analysis: { ...note.analysis, text: editedText }, textEdited: true });
}
