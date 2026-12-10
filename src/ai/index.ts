/**
 * Uygulamanin yapay zeka akisi:
 *
 *   el yazisi -> gorsel -> (kalibrasyon + duzeltmeler + sozluk) -> model
 *     -> temiz metin, ozet, sorular, gorevler, tarihler
 *     -> hatirlaticilar kurulur, sorular arka planda cevaplanir
 *
 * Okuma saglayicisi ayarlardan secilir: Claude (varsayilan), ChatGPT ya da kendi sunucunuz.
 *
 * Arastirma (soru isaretli satirlar) varsayilan olarak Hatt tarafindan yapilmaz:
 * soru, kullanicinin MCP ile bagladigi yapay zekaya gonderilir; o arastirir,
 * Hatt cevabi getirip nota yazar (bkz. research.ts, mcpClient.ts).
 */
import { useSyncExternalStore } from 'react';

import { addCorrections, correctionHints, getCalibration, loadCalibration, setSheet } from '@/lib/calibration';
import { nowContext, toLocalIso } from '@/lib/dates';
import { canAutoTitle, isActionable, isAnswerable, mergeGlossary, mergeInsights } from '@/lib/insights';
import { flushNote, getNote, updateNote } from '@/lib/notes';
import { addToSystem, cancelReminder, scheduleReminder } from '@/lib/reminders';
import { renderCalibrationSheet, renderNoteImageParts, renderStrokesPng } from '@/lib/render';
import { researchQuery, selectedTypedText } from '@/lib/lasso';
import { featuresActive, loadProfile, promptGuestSignup, promptPro, refreshGuestUsage } from '@/lib/account';
import { notifyAnswer, offerNotifications, setAnswerWorkCheck } from '@/lib/answerNotify';
import { accessToken } from '@/lib/auth';
import { accountsEnabled, config, serverEnabled } from '@/lib/config';
import { getApiKey, getMcpToken, getSettings, type McpServer, type Settings, updateSettings } from '@/lib/settings';
import { uid } from '@/lib/ink';
import { diffWords } from '@/lib/textdiff';
import type { Insight, Note, NoteText, Stroke } from '@/lib/types';

import { retryWhenBusy } from './busy';
import { clearAnswerPending, clearReadPending, markAnswerPending, markReadPending, pendingWork } from './pending';
import { AiError } from './aiError';
// Claude (Anthropic) SDK'si buyuktur ve yalnizca kullanici kendi Claude
// anahtarini bagladiginda gerekir; bu yuzden './claude' statik degil, kullanildigi
// anda tembel (dynamic import) yuklenir. Boylece acilis ve ilk indirme hafifler.
import {
  analyzeWithGemini,
  answerWithGemini,
  geminiFallbackOrder,
  type GeminiModelInfo,
  listGeminiModels,
  makeGeminiClient,
  pickGeminiModel,
  pingGemini,
  toGeminiError,
  withGeminiFallback,
} from './gemini';
import { modelLabel } from './models';
import { analyzeWithOpenAi, answerWithOpenAi, makeOpenAiClient, pingOpenAi } from './openai';
import { McpClient, McpError, type McpToolInfo } from './mcpClient';
import { analyzeRemote, answerRemote, answerStreamRemote, listModelsRemote, StreamUnsupported } from './remote';
import { answerStreamWithGemini } from './streamClient';
import { buildArguments, buildResearchPrompt, effectiveResearchMode, extractAnswer, isAllowedMcpUrl, pickDefaultTool } from './research';
import type { AnalysisResult, AnalyzeInput, AnswerInput, AnswerResult, PersonalContext } from './schema';
import { friendlyMessage } from '@/lib/errors';
import { interestLine, mergeInterests, ownInterestLine } from '@/lib/interests';
import { tx } from '../i18n';

/**
 * Yapay zekaya giden profil: kullanicinin kendi yazdigi ilgi alanlari, eski
 * surumlerden kalan "hakkinda" metni ve notlardan ogrenilen ilgi alanlari
 * ("hakkinda" metninde birlesir). Ogrenilenler arayuzde gosterilmez; yalnizca
 * baglam olarak gonderilir.
 */
export function promptProfile(s: Settings): PersonalContext['profile'] {
  const about = [ownInterestLine(s.profile.interests), s.profile.about.trim(), interestLine(s.interests)].filter(Boolean).join('. ');
  // Unvan ve sirket yapay zekaya tek satir olarak gider (ornek: "Finans Muduru, Hatt A.S.").
  const role = [s.profile.role.trim(), (s.profile.company ?? '').trim()].filter(Boolean).join(', ');
  return { name: s.profile.name, role, about: about.slice(0, 1000) };
}


/**
 * Okumada tercih edilen yazilislar: kullanicinin yazdigi ilgi alanlari ve
 * notlardan kendiliginden toplanan isim ve terimler (ayni kelime bir kez).
 */
export function readingGlossary(s: Settings): string[] {
  const seen = new Set<string>();
  return [...(s.profile.interests ?? []), ...s.glossary]
    .filter((w) => {
      const key = w.toLocaleLowerCase('tr');
      if (!w || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    // Sunucu sozlukte en fazla 300 terim kabul eder; kullanicinin yazdigi ilgi
    // alanlari basta oldugu icin once onlar korunur (remote.ts de ayrica kirpar).
    .slice(0, 300);
}

export { AiError };

// ---------------------------------------------------------------- durum

export type ReadState = { state: 'idle' } | { state: 'reading' } | { state: 'error'; message: string; code?: AiError['code'] };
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
  if (!ownAi()) return true;
  const s = getSettings();
  if (s.provider === 'server') return !!s.serverUrl;
  return !!(await getApiKey(s.provider));
}

/** Hesap modunda tum yapay zeka istekleri, oturum belireciyle Hatt sunucusuna gider. */
async function accountToken(): Promise<string> {
  const t = await accessToken();
  if (!t) throw new AiError(tx('Oturum bulunamadı. Lütfen yeniden giriş yapın.'), 'auth');
  return t;
}

// Anahtarin eristigi Gemini modelleri (anahtar degisince yenilenir).
let geminiCache: { key: string; models: GeminiModelInfo[] } | null = null;

/** Ayarlar ekrani icin: bu anahtarla kullanilabilen ucretsiz Gemini modelleri. */
export async function availableGeminiModels(refresh = false): Promise<GeminiModelInfo[]> {
  const key = await getApiKey('gemini');
  if (!key) return [];
  if (!refresh && geminiCache?.key === key) return geminiCache.models;
  const models = await listGeminiModels(makeGeminiClient(key));
  geminiCache = { key, models };
  return models;
}

/** Secili Gemini modeli; secilmemisse anahtarin eristigi en uygun model secilip kaydedilir. */
async function geminiModel(): Promise<string> {
  const s = getSettings();
  if (s.geminiModel) return s.geminiModel;
  const models = await availableGeminiModels();
  const id = pickGeminiModel(models.map((m) => m.id));
  await updateSettings({ geminiModel: id });
  return id;
}

/** Secili model yogunsa siradaki ucretsiz modellerle dener; kullanilan modeli de dondurur. */
async function runGemini<T>(run: (model: string) => Promise<T>): Promise<{ result: T; model: string }> {
  const first = await geminiModel();
  const available = (await availableGeminiModels().catch(() => [])).map((m) => m.id);
  return withGeminiFallback(geminiFallbackOrder(available, first), run);
}

const geminiLabel = (model: string) => tx('{0} · ücretsiz', modelLabel('gemini', model));

/** Ekranda "Okundu · ..." yaninda gosterilen model adi. */
/** Render icinde cagrilirken guncel ayarlar verilmeli (React Compiler degismeyen cagrilari onbellege alir). */
export function readerLabel(s: Settings = getSettings()): string {
  if (!ownAi()) return 'Hatt';
  if (s.provider === 'gemini') return tx('{0} · ücretsiz', modelLabel('gemini', s.geminiModel));
  if (s.provider === 'claude') return modelLabel('claude', s.claudeModel);
  if (s.provider === 'openai') return modelLabel('openai', s.openaiModel);
  return tx('Kendi sunucunuz');
}

/**
 * Kullanici "Kendi anahtarim" dediyse istekler cihazdan, kendi anahtariyla
 * gider. Aksi halde Hatt'in sunucusu okur: ucretsiz planda Hatt'in Gemini
 * anahtariyla (anahtar sunucudadir, kullanici gormez), Pro'da Claude ile.
 */
function ownAi(): boolean {
  return !accountsEnabled || !serverEnabled || getSettings().useOwnAi;
}

/** Hesapli surumde kullanilabilen modeller (ucretsiz plan icin secim listesi). */
export async function accountModels() {
  return listModelsRemote(config.apiUrl, await accountToken());
}

async function callAnalyze(input: Omit<AnalyzeInput, 'model'>): Promise<AnalysisResult & { readBy?: string }> {
  // Hangi modelin kullanilacagina sunucu karar verir (secim gosterilmez).
  // Yogunlukta sunucu 'busy' der; istek birazdan kendiliginden yeniden gonderilir.
  if (!ownAi()) return retryWhenBusy(async () => analyzeRemote(config.apiUrl, await accountToken(), { ...input, model: '' }));
  const s = getSettings();
  if (s.provider === 'server') {
    if (!s.serverUrl) throw new AiError(tx('Sunucu adresi girilmemiş (Ayarlar).'), 'auth');
    return retryWhenBusy(async () => analyzeRemote(s.serverUrl, await getApiKey('server'), { ...input, model: s.claudeModel }));
  }
  const key = await getApiKey(s.provider);
  if (!key) throw new AiError(tx('Yapay zeka bağlantısı yok. Ayarlar > Yapay zeka bölümünden anahtar girin.'), 'auth');
  if (s.provider === 'gemini') {
    const client = makeGeminiClient(key);
    const { result, model } = await runGemini((m) => analyzeWithGemini(client, { ...input, model: m }));
    return { ...result, readBy: geminiLabel(model) };
  }
  if (s.provider === 'openai') {
    return { ...(await analyzeWithOpenAi(makeOpenAiClient(key), { ...input, model: s.openaiModel })), readBy: readerLabel() };
  }
  const { makeClaudeClient, analyzeWithClaude } = await import('./claude');
  return { ...(await analyzeWithClaude(makeClaudeClient(key), { ...input, model: s.claudeModel })), readBy: readerLabel() };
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
  if (!ownAi()) return retryWhenBusy(async () => answerRemote(config.apiUrl, await accountToken(), { ...input, model: '', mcpServers }));
  if (s.provider === 'server') {
    if (!s.serverUrl) throw new AiError(tx('Sunucu adresi girilmemiş (Ayarlar).'), 'auth');
    return retryWhenBusy(async () => answerRemote(s.serverUrl, await getApiKey('server'), { ...input, model: s.claudeModel, mcpServers }));
  }
  const key = await getApiKey(s.provider);
  if (!key) throw new AiError(tx('Yapay zeka bağlantısı yok. Ayarlar > Yapay zeka bölümünden anahtar girin.'), 'auth');
  if (s.provider === 'gemini') {
    // Gemini cevaplarken Google aramasini kullanir (MCP baglantilari "Benim yapay zekam" modunda calisir).
    const client = makeGeminiClient(key);
    const { result, model } = await runGemini((m) => answerWithGemini(client, { ...input, model: m, mcpServers: [] }));
    const { searched, ...answer } = result;
    const label = geminiLabel(model) + (input.webSearch && !searched ? tx(' · internette aranmadı') : '');
    return { ...answer, answeredBy: label } as AnswerResult;
  }
  if (s.provider === 'openai') {
    return answerWithOpenAi(makeOpenAiClient(key), { ...input, model: s.openaiModel, mcpServers });
  }
  const { makeClaudeClient, answerWithClaude } = await import('./claude');
  return answerWithClaude(makeClaudeClient(key), { ...input, model: s.claudeModel, mcpServers });
}

/**
 * Soru cevabini AKIS (streaming) halinde dondurur: her parca geldiginde onDelta
 * o ana kadarki TUM cevapla cagrilir (arayuz dogrudan gosterir). Akis
 * yapilamayan her durumda sessizce bugunku akissiz cevaba (callAnswer) doner,
 * boylece hicbir gerileme olmaz:
 *  - Ucretsiz plan (Hatt): sunucuda akis ucu yoksa ya da Pro/Claude ise.
 *  - Kendi Gemini anahtari: akis ilk parcadan once basarisiz olursa.
 *  - Kendi sunucunuz / OpenAI / Claude: akis yok, dogrudan akissiz cevap.
 */
async function callAnswerStream(
  input: Omit<AnswerInput, 'model' | 'mcpServers'>,
  onDelta: (full: string) => void,
): Promise<AnswerResult> {
  const s = getSettings();
  if (!ownAi()) {
    try {
      return await retryWhenBusy(async () => answerStreamRemote(config.apiUrl, await accountToken(), { ...input, model: '', mcpServers: [] }, onDelta));
    } catch (e) {
      if (e instanceof StreamUnsupported) return callAnswer(input);
      throw e;
    }
  }
  if (s.provider === 'gemini') {
    const key = await getApiKey('gemini');
    if (!key) throw new AiError(tx('Yapay zeka bağlantısı yok. Ayarlar > Yapay zeka bölümünden anahtar girin.'), 'auth');
    const client = makeGeminiClient(key);
    let delivered = false;
    const relay = (full: string) => {
      delivered = true;
      onDelta(full);
    };
    try {
      const { result, model } = await runGemini((m) => answerStreamWithGemini(client, { ...input, model: m, mcpServers: [] }, relay));
      const { searched, ...answer } = result;
      const label = geminiLabel(model) + (input.webSearch && !searched ? tx(' · internette aranmadı') : '');
      return { ...answer, answeredBy: label } as AnswerResult;
    } catch (e) {
      // Ilk parca gorunmeden basarisiz oldu: tamamen test edilmis akissiz yola don.
      if (!delivered) return callAnswer(input);
      throw e;
    }
  }
  // Kendi sunucunuz, OpenAI ya da Claude: akis uygulanmadi; akissiz cevap verilir.
  return callAnswer(input);
}

/** Ayarlar ekranindaki "Baglantiyi test et": jeton harcamadan anahtari dogrular. */
export async function testConnection(): Promise<string> {
  const s = getSettings();
  if (s.provider === 'server') {
    if (!s.serverUrl) throw new AiError(tx('Sunucu adresi girilmemiş.'), 'auth');
    let res: Response;
    try {
      res = await fetch(s.serverUrl.replace(/\/$/, '') + '/health');
    } catch {
      throw new AiError(tx('Sunucuya bağlanılamadı.'), 'network');
    }
    if (!res.ok) throw new AiError(tx('Sunucu yanıtı: {0}', res.status), 'other');
    const j = (await res.json()) as { model?: string };
    return tx('Sunucu çalışıyor ({0}).', j.model ?? 'model bilinmiyor');
  }
  const key = await getApiKey(s.provider);
  if (!key) throw new AiError(tx('Önce API anahtarını girin.'), 'auth');
  // Gercek, cok kucuk bir istek: yalnizca anahtari degil, hesapta kredi
  // olup olmadigini ve modele erisimi de dogrular (maliyeti bir kurusun altinda).
  if (s.provider === 'gemini') {
    try {
      const models = await availableGeminiModels(true);
      if (!models.length) throw new AiError(tx('Bu anahtarla kullanılabilen bir Gemini modeli bulunamadı.'), 'other');
      const ids = models.map((m) => m.id);
      const preferred = pickGeminiModel(ids, s.geminiModel);
      const client = makeGeminiClient(key);
      const { model } = await withGeminiFallback(geminiFallbackOrder(ids, preferred), (m) => pingGemini(client, m));
      // Tercih edilen model kaydedilir; o an yogunsa istekler kendiliginden siradakine gider.
      await updateSettings({ geminiModel: preferred });
      const busyNote =
        model === preferred ? '' : tx(' {0} şu an çok yoğun; o açılana kadar {1} kullanılacak.', modelLabel('gemini', preferred), modelLabel('gemini', model));
      return tx('Bağlantı başarılı: {0} (ücretsiz). Hatt notlarınızı okumaya hazır.{1}', modelLabel('gemini', model), busyNote);
    } catch (e) {
      throw toGeminiError(e);
    }
  }
  if (s.provider === 'openai') {
    await pingOpenAi(makeOpenAiClient(key), s.openaiModel);
    return tx('Bağlantı başarılı. Hatt notlarınızı okumaya hazır.');
  }
  const { makeClaudeClient, toAiError } = await import('./claude');
  try {
    await makeClaudeClient(key).messages.create({
      model: s.claudeModel,
      max_tokens: 64,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: tx('Yalnızca "tamam" yaz.') }],
    });
    return tx('Bağlantı başarılı. Hatt notlarınızı okumaya hazır.');
  } catch (e) {
    throw toAiError(e);
  }
}

// ---------------------------------------------------------------- arastirma (MCP)

const mcpClients = new Map<string, { key: string; client: McpClient }>();

async function clientFor(server: McpServer): Promise<McpClient> {
  const token = server.hasToken ? await getMcpToken(server.id) : '';
  const key = `${server.url}|${token}`;
  const cached = mcpClients.get(server.id);
  if (cached && cached.key === key) return cached.client;
  const client = new McpClient({ url: server.url, token: token || undefined });
  mcpClients.set(server.id, { key, client });
  return client;
}

function researchServer(): McpServer | null {
  const r = getSettings().research;
  return getSettings().mcpServers.find((m) => m.id === r.serverId) ?? null;
}

/** MCP yalnizca baglanti ve arac seciliyse; aksi halde notu okuyan yapay zeka cevaplar. */
export function researchMode(s: Settings = getSettings()): 'mcp' | 'builtin' {
  return effectiveResearchMode(s.research, s.mcpServers);
}

/** Sorular cevaplanabilir durumda mi? */
export async function isResearchConfigured(): Promise<boolean> {
  return researchMode() === 'mcp' || isConfigured();
}

/** Panelde "Cevaplayan: ..." olarak gosterilen ad. */
export function researcherLabel(s: Settings = getSettings()): string {
  if (researchMode(s) === 'builtin') return readerLabel(s);
  const srv = s.mcpServers.find((m) => m.id === s.research.serverId);
  return srv ? `${srv.name}${s.research.tool ? ` (${s.research.tool})` : ''}` : 'MCP';
}

/**
 * MCP sunucusuna baglanir, araclarini getirir ve ayarlara kaydeder. Bu sunucu
 * arastirma icin seciliyse ve henuz arac secilmediyse en uygun araci secer.
 */
export async function refreshMcpTools(serverId: string): Promise<McpToolInfo[]> {
  const server = getSettings().mcpServers.find((m) => m.id === serverId);
  if (!server) throw new McpError(tx('Sunucu bulunamadı.'), 'protocol');
  if (!isAllowedMcpUrl(server.url)) throw new McpError(tx('MCP adresi https ile başlamalı.'), 'protocol');
  mcpClients.delete(serverId);
  const client = await clientFor(server);
  await client.initialize();
  const tools = await client.listTools();
  const s = getSettings();
  const patch: Partial<typeof s> = {
    mcpServers: s.mcpServers.map((m) => (m.id === serverId ? { ...m, tools } : m)),
  };
  if (s.research.serverId === serverId && (!s.research.tool || !tools.some((t) => t.name === s.research.tool))) {
    patch.research = { ...s.research, tool: pickDefaultTool(tools) };
  }
  await updateSettings(patch);
  return tools;
}

interface ResearchRequest {
  question: string;
  kind: 'question' | 'research';
  noteTitle: string;
  noteText: string;
}

/** Soruyu secili MCP aracina (kullanicinin yapay zekasina) gonderir. */
async function researchViaMcp(req: ResearchRequest): Promise<AnswerResult> {
  if (!featuresActive()) {
    throw new AiError(tx('Oturum bulunamadı. Lütfen yeniden giriş yapın.'), 'auth');
  }
  const s = getSettings();
  const server = researchServer();
  if (!server) {
    throw new AiError(tx('Araştırma için bir MCP bağlantısı seçilmedi. Ayarlar > Araştırma bölümünden ekleyin.'), 'auth');
  }
  if (!s.research.tool) {
    throw new AiError(tx('"{0}" için araç seçilmedi. Ayarlar > Araştırma > Araçları getir.', server.name), 'auth');
  }
  if (!isAllowedMcpUrl(server.url)) {
    throw new AiError(tx('MCP adresi güvenli değil (https olmalı). Ayarlar > Araştırma bölümünden düzeltin.'), 'auth');
  }
  const tool = server.tools?.find((t) => t.name === s.research.tool);
  const prompt = buildResearchPrompt({
    ...req,
    now: nowContext(),
    profile: promptProfile(s),
    glossary: readingGlossary(s),
    sendContext: s.research.sendContext,
  });
  const client = await clientFor(server);
  try {
    const result = await client.callTool(s.research.tool, buildArguments(tool?.inputSchema, prompt, s.research.argName));
    return extractAnswer(result);
  } catch (e) {
    if (e instanceof McpError) throw new AiError(e.message, e.code === 'auth' ? 'auth' : e.code === 'network' ? 'network' : 'other');
    throw new AiError(friendlyMessage(e), 'other');
  }
}

/** Ayarlar ekranindaki "Deneme sorusu gonder". */
export async function testResearch(question = tx('KDV ne demek?')): Promise<AnswerResult> {
  const req: ResearchRequest = { question, kind: 'question', noteTitle: 'Deneme', noteText: '' };
  if (researchMode() === 'mcp') return researchViaMcp(req);
  const s = getSettings();
  return callAnswer({ ...req, now: nowContext(), webSearch: s.webSearch, profile: promptProfile(s) });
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
    profile: promptProfile(s),
    glossary: readingGlossary(s),
    corrections: correctionHints(getCalibration()),
    calibrationSheet: sheet,
  };
}

// ---------------------------------------------------------------- okuma

const inFlight = new Set<string>();
const rerun = new Set<string>();
// Kullanici okumayi durdurunca: notun okuma sirasi artar, bekleyen okuma hemen biter
// ve gelen sonuc nota yazilmaz.
const readGen = new Map<string, number>();
const stopHooks = new Map<string, () => void>();
class ReadStopped extends Error {}

/** Suren okumayi durdurur (sonucu nota yazilmaz). Yeni yazi gelince okuma yine baslar. */
export function stopReading(noteId: string): void {
  readGen.set(noteId, (readGen.get(noteId) ?? 0) + 1);
  rerun.delete(noteId);
  void clearReadPending(noteId);
  stopHooks.get(noteId)?.();
  if (readStates.get(noteId)?.state !== 'idle') setReadState(noteId, IDLE);
}

/** Notta henuz okunmamis yazi (kalem ya da klavye) var mi? */
export function hasUnreadInk(note: Note): boolean {
  const since = note.analysis?.strokesUntil ?? 0;
  return note.strokes.some((s) => s.t > since) || (note.texts ?? []).some((x) => x.t > since && !!x.text.trim());
}

/**
 * Yazi geldi, not okunacak: okuma yapilana kadar not "bekleyen" listesinde kalir.
 * Internet yoksa ya da uygulama okumadan kapanirsa not baglanti gelince okunur.
 */
export function queueRead(noteId: string): void {
  void markReadPending(noteId);
}

/** Internet yok ya da sunucu yogun: is birazdan (baglanti gelince) yeniden denenir. */
const waitsForNetwork = (err: unknown) => err instanceof AiError && (err.code === 'network' || err.code === 'busy');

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

/** Klavyeyle yazilan satirlar: gorsellerin kapladigi yukseklikler ve her satirin yeri. */
function typedTextFor(typed: NoteText[], parts: { top: number; bottom: number }[]): string | null {
  if (!typed.length) return null;
  const sorted = [...typed].sort((a, b) => a.y - b.y || a.x - b.x);
  const imgs = parts.length ? `Handwriting images: ${parts.map((p, i) => `image ${i + 1} covers y ${p.top}-${p.bottom}`).join('; ')}.\n` : '';
  return `${imgs}Typed lines:\n${sorted.map((x) => `y=${Math.round(x.y)}: ${x.text.trim()}`).join('\n')}`;
}

async function readOnce(noteId: string) {
  const note = await getNote(noteId);
  const typed = (note?.texts ?? []).filter((x) => x.text.trim());
  if (!note || (note.strokes.length === 0 && typed.length === 0)) {
    await clearReadPending(noteId);
    return;
  }
  const gen = readGen.get(noteId) ?? 0;
  const stopped = () => (readGen.get(noteId) ?? 0) !== gen;
  setReadState(noteId, { state: 'reading' });
  try {
    const strokesUntil = Math.max(
      note.strokes.reduce((m, s) => Math.max(m, s.t), 0),
      typed.reduce((m, x) => Math.max(m, x.t), 0),
    );
    const parts = renderNoteImageParts(note.strokes);
    const pageImages = parts.map((p) => p.png);
    if (pageImages.length === 0 && typed.length === 0) {
      await clearReadPending(noteId);
      setReadState(noteId, IDLE);
      return;
    }
    const stop = new Promise<never>((_, reject) => stopHooks.set(noteId, () => reject(new ReadStopped())));
    const result = await Promise.race([
      callAnalyze({
        typedText: typedTextFor(typed, parts),
        pageImages,
        personal: await personalContext(),
        now: nowContext(),
        meeting: note.meeting,
        // Kullanici metni elle duzelttiyse onu baglam olarak ver.
        previousText: note.analysis ? note.analysis.text : null,
      }),
      stop,
    ]);
    if (stopped()) return;
    await applyAnalysis(noteId, result, strokesUntil);
    // Okuma surerken yeni yazi geldiyse not listede kalir (o da okunacak).
    const after = await getNote(noteId);
    if (!after || !hasUnreadInk(after)) await clearReadPending(noteId);
    setReadState(noteId, IDLE);
  } catch (err) {
    if (err instanceof ReadStopped || stopped()) return;
    if (waitsForNetwork(err)) await markReadPending(noteId);
    const message =
      err instanceof AiError && err.code === 'network'
        ? tx('İnternet bağlantısı yok. Yazmaya devam edin; bağlantı gelince not okunur.')
        : friendlyMessage(err);
    setReadState(noteId, { state: 'error', message, code: err instanceof AiError ? err.code : undefined });
    if (err instanceof AiError && err.code === 'guest') void promptGuestSignup();
    if (err instanceof AiError && err.code === 'daily_limit') void promptPro();
  } finally {
    stopHooks.delete(noteId);
  }
}

async function applyAnalysis(noteId: string, result: AnalysisResult, strokesUntil: number) {
  const note = await getNote(noteId);
  if (!note) return;
  const settings = getSettings();
  const merged = mergeInsights(note.insights, result.items, Date.now(), note.dismissed ?? [], strokesUntil || Date.now());

  for (const r of merged.removed) await cancelReminder(r.notificationId);

  // Baslik her okumada notun icerigine gore yenilenir; kullanici basligi
  // kendisi yazdiysa ona dokunulmaz.
  const autoTitle = canAutoTitle(note);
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
      readBy: (result as { readBy?: string }).readBy,
      strokesUntil,
    },
    textEdited: keepEdited ? true : false,
  });

  if (result.newTerms.length) {
    await updateSettings({ glossary: mergeGlossary(settings.glossary, result.newTerms) });
  }
  // Notun konulari gizli ilgi alanlarina eklenir (arayuzde gosterilmez).
  if (result.topics?.length) {
    await updateSettings({ interests: mergeInterests(getSettings().interests ?? [], result.topics) });
  }

  const fresh = (await getNote(noteId))!;
  for (const ins of [...merged.added, ...merged.rescheduled]) {
    if (isActionable(ins) && ins.due) await setupReminder(fresh, ins.id);
  }
  if (settings.autoAnswer && featuresActive() && (await isResearchConfigured())) {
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

/** Kullanici bir hatirlaticiyi duzenledi (metin, not): yeniden okumada korunur, bildirim yenilenir. */
export async function editInsight(noteId: string, insightId: string, patch: { text?: string; detail?: string }) {
  const text = patch.text?.trim();
  patchInsight(noteId, insightId, { ...(text ? { text } : {}), ...(patch.detail !== undefined ? { detail: patch.detail.trim() } : {}), edited: true });
  const note = await getNote(noteId);
  const ins = note?.insights.find((i) => i.id === insightId);
  if (note && ins?.due && ins.status !== 'done') await setupReminder(note, insightId);
  await flushNote(noteId);
}

/** Kagitta yazmayan yeni bir hatirlatici: kullanici elle ekler. */
export async function addManualReminder(noteId: string, text: string, due: Date | null, detail = ''): Promise<void> {
  const clean = text.trim();
  if (!clean) return;
  const ins: Insight = {
    id: uid('i'),
    kind: 'task',
    text: clean,
    original: clean,
    due: due ? toLocalIso(due) : null,
    assignee: null,
    status: 'open',
    createdAt: Date.now(),
    detail: detail.trim() || undefined,
    manual: true,
    edited: true,
  };
  updateNote(noteId, (n) => ({ insights: [...n.insights, ins] }));
  if (due) {
    const fresh = await getNote(noteId);
    if (fresh) await setupReminder(fresh, ins.id);
  }
  await flushNote(noteId);
}

/** Hatirlaticiyi siler; kurulu bildirimi de iptal eder. */
/**
 * Soruyu ya da hatirlaticiyi nottan siler. Kagitta yazili kalsa bile not
 * yeniden okundugunda geri eklenmez (kagittaki hali "silinenler" listesine girer).
 */
export async function deleteInsight(noteId: string, insightId: string) {
  const note = await getNote(noteId);
  const ins = note?.insights.find((i) => i.id === insightId);
  if (!note || !ins) return;
  await cancelReminder(ins.notificationId);
  const keys = [ins.original, ins.text].map((k) => k.trim()).filter(Boolean);
  updateNote(noteId, (n) => ({
    insights: n.insights.filter((i) => i.id !== insightId),
    dismissed: [...new Set([...(n.dismissed ?? []), ...keys])].slice(-200),
  }));
  await flushNote(noteId);
}

/** Soruyu klavyeyle duzeltir ya da ek yapar ve yeniden sorar. */
export async function rephraseQuestion(noteId: string, insightId: string, text: string): Promise<void> {
  const clean = text.trim();
  if (!clean) return;
  patchInsight(noteId, insightId, { text: clean, edited: true, answer: undefined, sources: undefined, reported: false });
  await flushNote(noteId);
  await answerInsight(noteId, insightId);
}

/** Gorevi bitir / yeniden ac. Bitince hatirlatmasi iptal edilir, acilinca yeniden kurulur. */
export async function toggleInsightDone(noteId: string, insightId: string) {
  const note = await getNote(noteId);
  const ins = note?.insights.find((i) => i.id === insightId);
  if (!note || !ins) return;
  const done = ins.status === 'done';
  if (!done) await cancelReminder(ins.notificationId);
  patchInsight(noteId, insightId, { status: done ? 'open' : 'done', notificationId: done ? ins.notificationId : undefined });
  if (done && ins.due) {
    const fresh = await getNote(noteId);
    if (fresh) await setupReminder(fresh, insightId);
  }
  await flushNote(noteId);
}

/** Goreve tarih ver (Hatt'ın takvimine dusurur ve hatirlatmayi kurar) ya da tarihi kaldir. */
export async function setInsightDue(noteId: string, insightId: string, date: Date | null) {
  const note = await getNote(noteId);
  const ins = note?.insights.find((i) => i.id === insightId);
  if (!note || !ins) return;
  await cancelReminder(ins.notificationId);
  patchInsight(noteId, insightId, { due: date ? toLocalIso(date) : null, notificationId: undefined, edited: true });
  const fresh = await getNote(noteId);
  if (fresh && date) await setupReminder(fresh, insightId);
  await flushNote(noteId);
}

const answering = new Set<string>();
// Cevap bildirimi: sorular cevaplanirken ya da bekleyen isler surerken beklenir,
// hepsi bitince tek bildirim gider (bkz. answerNotify.ts).
setAnswerWorkCheck(() => answering.size > 0 || resuming !== null);

export async function answerInsight(noteId: string, insightId: string): Promise<void> {
  if (answering.has(insightId)) return;
  const note = await getNote(noteId);
  const ins = note?.insights.find((i) => i.id === insightId);
  if (!note || !ins || !isAnswerable(ins)) return;
  answering.add(insightId);
  patchInsight(noteId, insightId, { status: 'answering' });
  // Telefonda ilk soruda: cevap gelince haber verebilmek icin bildirim izni (bir kez, aciklamayla).
  void offerNotifications();
  try {
    const s = getSettings();
    const req: ResearchRequest = {
      question: ins.text,
      kind: ins.kind === 'research' ? 'research' : 'question',
      noteText: note.analysis?.text ?? '',
      noteTitle: note.title,
    };
    // MCP baglantisi seciliyse soru kullanicinin kendi yapay zekasina gider;
    // degilse notu okuyan yapay zeka web aramasiyla cevaplar. Yerlesik yolda
    // cevap AKIS halinde gelir: her parca geldikce panelde yazilir.
    const res =
      researchMode() === 'mcp'
        ? await researchViaMcp(req)
        : await callAnswerStream({ ...req, now: nowContext(), webSearch: s.webSearch, profile: promptProfile(s) }, (full) =>
            patchInsight(noteId, insightId, { status: 'answering', answer: full, sources: undefined, reported: false }),
          );
    patchInsight(noteId, insightId, {
      status: 'answered',
      reported: false,
      answer: res.answer,
      sources: res.sources,
      answeredBy: (res as AnswerResult & { answeredBy?: string }).answeredBy ?? researcherLabel(),
    });
    void refreshGuestUsage();
    void clearAnswerPending(insightId);
    void notifyAnswer(noteId, insightId);
  } catch (err) {
    if (waitsForNetwork(err)) await markAnswerPending(noteId, insightId);
    patchInsight(noteId, insightId, {
      status: 'error',
      answer:
        err instanceof AiError && err.code === 'network'
          ? tx('İnternet bağlantısı yok. Bağlantı gelince bu soru cevaplanır.')
          : friendlyMessage(err),
    });
    if (err instanceof AiError && err.code === 'guest') {
      void refreshGuestUsage();
      void promptGuestSignup();
    }
    if (err instanceof AiError && err.code === 'daily_limit') void promptPro();
  } finally {
    answering.delete(insightId);
    await flushNote(noteId);
  }
}

// ---------------------------------------------------------------- bekleyen isler

let resuming: Promise<void> | null = null;

/**
 * Internet yokken yapilamayan isleri sirayla yapar: once okunamayan notlar (sorular
 * ve hatirlaticilar burada bulunur, sorular kendiliginden cevaplanir), sonra
 * cevaplanamayan sorular. Baglanti yine koparsa durur; sonraki denemede devam eder.
 * Baglanti gelince, uygulama one gelince ve acilista cagrilir.
 */
export function resumePendingWork(): Promise<void> {
  resuming ??= runPending().finally(() => {
    resuming = null;
  });
  return resuming;
}

async function runPending(): Promise<void> {
  const { reads, answers } = await pendingWork();
  if (!reads.length && !answers.length) return;
  // Uygulama internetsiz acildiysa hesap bilgisi alinamamistir: simdi alinir.
  if (!featuresActive()) await loadProfile().catch(() => null);
  if (!featuresActive() || !(await isConfigured())) return;
  for (const id of reads) {
    const note = await getNote(id);
    if (!note || !hasUnreadInk(note)) {
      await clearReadPending(id);
      continue;
    }
    await flushNote(id);
    await readNote(id);
    const st = readStates.get(id);
    if (st?.state === 'error' && (st.code === 'network' || st.code === 'busy')) return;
  }
  for (const a of answers) {
    const note = await getNote(a.noteId);
    const ins = note?.insights.find((i) => i.id === a.insightId);
    if (!ins || !isAnswerable(ins) || ins.status === 'answered') {
      await clearAnswerPending(a.insightId);
      continue;
    }
    await answerInsight(a.noteId, a.insightId);
    if ((await pendingWork()).answers.some((x) => x.insightId === a.insightId)) return;
  }
}

/**
 * Kalem tusuyla secilen yaziyi arastirir: yalnizca secilen parca okunur, nota
 * "arastirma" olarak eklenir ve cevaplanir. Notun kendi okumasi degismez.
 */
export async function researchSelection(noteId: string, strokes: Stroke[], texts: NoteText[]): Promise<void> {
  const typed = selectedTypedText(texts);
  const id = uid('i');
  const placeholder = tx('Seçilen yazı okunuyor…');
  const ins: Insight = {
    id,
    kind: 'research',
    text: typed || placeholder,
    original: typed,
    due: null,
    assignee: null,
    status: 'answering',
    createdAt: Date.now(),
    manual: true,
    edited: true,
  };
  updateNote(noteId, (n) => ({ insights: [...n.insights, ins] }));
  try {
    let read = '';
    const png = strokes.length ? renderStrokesPng(strokes) : null;
    if (png) {
      const res = await callAnalyze({
        pageImages: [png],
        personal: await personalContext(),
        now: nowContext(),
        meeting: null,
        previousText: null,
        typedText: null,
      });
      read = res.text.replace(/^\s*[-•]\s+/gm, '');
    }
    const query = researchQuery(read, typed);
    if (!query) throw new AiError(tx('Seçilen yazı okunamadı. Yazıyı daire içine alıp yeniden deneyin.'), 'bad_output');
    patchInsight(noteId, id, { text: query, original: query, status: 'open' });
    await flushNote(noteId);
    await answerInsight(noteId, id);
  } catch (err) {
    patchInsight(noteId, id, { status: 'error', text: typed || tx('Seçilen yazı'), answer: friendlyMessage(err) });
    if (err instanceof AiError && err.code === 'guest') {
      void refreshGuestUsage();
      void promptGuestSignup();
    }
    if (err instanceof AiError && err.code === 'daily_limit') void promptPro();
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
