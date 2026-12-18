/**
 * Uygulama ayarlari. Gizli anahtarlar haric her sey AsyncStorage'da tutulur.
 */
import { useSyncExternalStore } from 'react';

import type { McpToolInfo } from '@/ai/mcpClient';

import { applyThemePref, type ColorMode, type ThemeId } from './themePref';
import { applyLangPref, type LangPref } from '../i18n';
import { getJson, setJson } from './kv';
import { getSecret, setSecret } from './secrets';

export type ProviderId = 'gemini' | 'claude' | 'openai' | 'server';

export interface McpServer {
  id: string;
  name: string;
  url: string;
  /** Erisim belirteci varsa guvenli depoda `mcp.<id>` anahtariyla saklanir (SecureStore sadece harf, rakam, nokta, tire ve alt cizgi kabul eder). */
  hasToken: boolean;
  /** "Hatt'ın yapay zekasi" modunda bu sunucu cevaplarken kullanilsin mi. */
  enabled: boolean;
  /** Sunucudan en son alinan arac listesi (onbellek). */
  tools?: McpToolInfo[];
}

/**
 * Soru isaretli satirlari kim arastirsin?
 * - mcp: kullanicinin MCP ile bagladigi yapay zeka (varsayilan). Hatt soruyu ve
 *   baglami o araca gonderir, cevabi getirip nota yazar; kendisi arastirmaz.
 * - builtin: notu okuyan yapay zeka (Claude / ChatGPT) web aramasiyla cevaplar.
 */
export interface ResearchSettings {
  mode: 'mcp' | 'builtin';
  serverId: string | null;
  tool: string | null;
  /** Sorunun yazilacagi arac alani; bos ise otomatik bulunur. */
  argName: string;
  /** Not metni ve "Sizi tanisin" bilgileri de gonderilsin mi. */
  sendContext: boolean;
}

export interface Settings {
  provider: ProviderId;
  claudeModel: string;
  openaiModel: string;
  /** Bos ise anahtarin eristigi en uygun ucretsiz Gemini modeli secilir. */
  geminiModel: string;
  /** Gemini ucretsiz katmanin veri kullanimi uyarisi okundu mu. */
  geminiNoticeSeen: boolean;
  /** Hesapli surum, ucretsiz plan: kullanicinin sectigi ucretsiz model (bos: sunucu secer). */
  freeModel: string;
  /** Hesapli surum, Pro plan: Hatt'in modeli yerine kendi anahtariyla calis. */
  useOwnAi: boolean;
  /** Kendi sunucunuz (server/ klasoru) kullanilacaksa adresi. */
  serverUrl: string;
  /** Yazmayi biraktiktan kac saniye sonra otomatik okusun. 0 = kapali. */
  autoAnalyzeSeconds: number;
  /** Sorulari ve arastirma maddelerini otomatik cevaplasin mi. */
  autoAnswer: boolean;
  webSearch: boolean;
  /** Gorevleri cihazin Hatirlaticilar / Takvim uygulamasina da eklesin mi (Hatt'ın kendi takvimine her zaman eklenir). */
  systemReminders: boolean;
  /** Telefonda: soru cevaplaninca bildirim gonder (not ekranda acik degilse). */
  answerNotifications: boolean;
  /** Hatt'tan hatirlatmalar: gunun plani (sabah), toplantidan 1 saat once, uzun aradan sonra. */
  nudges: boolean;
  /** Yeni not acarken takvimdeki guncel toplantiyi baslik olarak kullansin mi. */
  meetingAutofill: boolean;
  /** Hatirlaticinin teslim zamanindan kac dakika once calacagi. */
  reminderLeadMinutes: number;
  profile: {
    name: string;
    /** Unvan (ornek: Finans Muduru). */
    role: string;
    /** Calistigi sirket ya da kurum. */
    company: string;
    about: string;
    /**
     * Kullanicinin kendi yazdigi ilgi alanlari (kelime kelime; istege bagli).
     * Yapay zekaya baglam olarak gider, hesapla birlikte saklanir.
     */
    interests: string[];
  };
  /**
   * Sik kullanilan isim ve terimler: kisiler, kurumlar, kisaltmalar (okuma bunlara gore yapilir).
   * Notlardan kendiliginden toplanir; arayuzde gosterilmez.
   */
  glossary: string[];
  /**
   * Notlardan ogrenilen ilgi alanlari (konu ve kac notta gectigi). Arayuzde gosterilmez;
   * yapay zekaya yazanin ne ile ugrastigini anlatmak icin baglam olarak gider.
   */
  interests: { topic: string; count: number; last: number }[];
  mcpServers: McpServer[];
  research: ResearchSettings;
  penColor: string;
  penWidth: number;
  /** Klavyeyle yazinin boyutu. */
  textSize: 'small' | 'medium' | 'large';
  /** Acikken parmak yalnizca kaydirir, sadece kalem yazar (avuc reddi). */
  pencilOnly: boolean;
  /**
   * Kalemin yan tusu basili tutulurken ne olur: silgi, yapay zekayla arastirma
   * (daire icine alinan ya da alti cizilen yazi arastirilir) ya da hicbir sey.
   * Kalemin silgi ucu her zaman siler.
   */
  penButton: PenButtonAction;
  onboarded: boolean;
  /** Uygulamanin dili: cihazin dili (auto), Turkce ya da Ingilizce. */
  language: LangPref;
  /** Renk temasi ve acik / koyu / sistem. */
  theme: ThemeId;
  colorMode: ColorMode;
}

export type PenButtonAction = 'eraser' | 'research' | 'none';

export const DEFAULT_SETTINGS: Settings = {
  // Ucretsiz surum: Google Gemini (ucretsiz anahtar). Claude ve ChatGPT de secilebilir.
  provider: 'gemini',
  claudeModel: 'claude-opus-5-5',
  openaiModel: 'gpt-5.5',
  geminiModel: '',
  geminiNoticeSeen: false,
  freeModel: '',
  useOwnAi: false,
  serverUrl: '',
  autoAnalyzeSeconds: 6,
  autoAnswer: true,
  webSearch: true,
  systemReminders: false,
  answerNotifications: true,
  nudges: true,
  meetingAutofill: true,
  reminderLeadMinutes: 0,
  profile: { name: '', role: '', company: '', about: '', interests: [] },
  glossary: [],
  interests: [],
  mcpServers: [],
  research: { mode: 'builtin', serverId: null, tool: null, argName: '', sendContext: true },
  penColor: '#1C1C1E',
  penWidth: 2.6,
  textSize: 'medium',
  pencilOnly: false,
  penButton: 'eraser',
  onboarded: false,
  language: 'auto',
  theme: 'hatt',
  colorMode: 'light',
};

const KEY = 'settings:v1';

/** Kayitli profil eski surumden gelse de eksiksiz ve dogru tipte olsun. */
function cleanProfile(p: Partial<Settings['profile']> | undefined): Settings['profile'] {
  const merged = { ...DEFAULT_SETTINGS.profile, ...(p ?? {}) };
  return { ...merged, interests: Array.isArray(merged.interests) ? merged.interests.filter((x) => typeof x === 'string') : [] };
}
let current: Settings = DEFAULT_SETTINGS;
let loaded = false;
const listeners = new Set<() => void>();

export async function loadSettings(): Promise<Settings> {
  if (loaded) return current;
  const stored = await getJson<Partial<Settings>>(KEY, {});
  current = {
    ...DEFAULT_SETTINGS,
    ...stored,
    profile: cleanProfile(stored.profile),
    research: { ...DEFAULT_SETTINGS.research, ...(stored.research ?? {}) },
  };
  loaded = true;
  applyLangPref(current.language);
  applyThemePref(current.theme, current.colorMode);
  listeners.forEach((l) => l());
  return current;
}

export function getSettings(): Settings {
  return current;
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  current = { ...current, ...patch };
  if (patch.language) applyLangPref(patch.language);
  if (patch.theme || patch.colorMode) applyThemePref(current.theme, current.colorMode);
  listeners.forEach((l) => l());
  await setJson(KEY, current);
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

export const SECRET_KEYS = {
  gemini: 'key.gemini',
  claude: 'key.anthropic',
  openai: 'key.openai',
  server: 'key.server',
} as const;

export function getApiKey(provider: ProviderId): Promise<string> {
  return getSecret(SECRET_KEYS[provider]);
}

export function setApiKey(provider: ProviderId, value: string): Promise<void> {
  return setSecret(SECRET_KEYS[provider], value.trim());
}

export function getMcpToken(id: string): Promise<string> {
  return getSecret(`mcp.${id}`);
}

export function setMcpToken(id: string, value: string): Promise<void> {
  return setSecret(`mcp.${id}`, value.trim());
}
