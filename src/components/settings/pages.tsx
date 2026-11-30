/**
 * Sistem ayarlarinin sayfalari. Her biri Ayarlar > Sistem ayarlari listesinden
 * kendi ekraninda acilir (src/app/settings/[section].tsx); boylece hicbir
 * ekranda butun ayarlar ust uste durmaz.
 */
import { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { availableGeminiModels, researcherLabel, testConnection } from '@/ai';
import type { GeminiModelInfo } from '@/ai/gemini';
import { cleanApiKey } from '@/ai/keys';
import { useProfile } from '@/lib/account';
import { accountsEnabled, config } from '@/lib/config';
import { getApiKey, type ProviderId, setApiKey, type Settings, updateSettings, useSettings } from '@/lib/settings';

import { AccountAiSection } from '../AccountAiSection';
import type { IconName } from '../Icon';
import { Icon } from '../Icon';
import { ResearchSettings } from '../ResearchSettings';
import { useTheme } from '../theme';
import { Button, Field, Row, Section, Segmented, Text } from '../ui';

export type SettingsSection = 'ai' | 'writing' | 'reminders' | 'advanced';

export const SETTINGS_PAGES: Record<SettingsSection, { title: string; icon: IconName }> = {
  ai: { title: 'Yapay zeka', icon: 'sparkle' },
  writing: { title: 'Yazma ve okuma', icon: 'pen' },
  reminders: { title: 'Takvim ve hatırlatmalar', icon: 'bell' },
  advanced: { title: 'Gelişmiş', icon: 'settings' },
};

export function isSettingsSection(v: unknown): v is SettingsSection {
  return typeof v === 'string' && v in SETTINGS_PAGES;
}

const READ_DELAYS = [
  { value: '0', label: 'Kapalı' },
  { value: '4', label: '4 sn' },
  { value: '6', label: '6 sn' },
  { value: '12', label: '12 sn' },
];

const REMINDER_LEADS = [
  { value: '0', label: 'Zamanında' },
  { value: '15', label: '15 dk önce' },
  { value: '60', label: '1 saat önce' },
  { value: '1440', label: '1 gün önce' },
];

/** Listede sayfa adinin yaninda gorunen kisa ozet. */
export function sectionSummary(section: SettingsSection, s: Settings, aiReady: boolean): string | undefined {
  if (section === 'ai') return aiReady ? researcherLabel(s) : 'Bağlı değil';
  if (section === 'writing') return s.autoAnalyzeSeconds ? `${s.autoAnalyzeSeconds} sn sonra okur` : 'Okuma elle';
  if (section === 'reminders') return REMINDER_LEADS.find((o) => o.value === String(s.reminderLeadMinutes))?.label;
  return undefined;
}

export function SettingsPage({ section }: { section: SettingsSection }) {
  if (section === 'ai') return <AiSettings />;
  if (section === 'writing') return <WritingSettings />;
  if (section === 'reminders') return <ReminderSettings />;
  return <AdvancedSettings />;
}

/** Kendi anahtariyla kullanim (hesapsiz surum, ya da Pro'da "kendi yapay zekam"). */
function useByok(): boolean {
  const s = useSettings();
  const isPro = useProfile()?.ent.plan === 'pro';
  return !accountsEnabled || config.allowByok || (isPro && s.useOwnAi);
}

// ---------------------------------------------------------------- yapay zeka

const KEY_LABEL: Record<ProviderId, string> = {
  gemini: 'Gemini API anahtarı (ücretsiz)',
  claude: 'Anthropic API anahtarı',
  openai: 'OpenAI API anahtarı',
  server: 'Sunucu erişim belirteci',
};

const KEY_HINT: Record<ProviderId, string> = {
  gemini: 'AIza... ya da AQ...',
  claude: 'sk-ant-...',
  openai: 'sk-...',
  server: 'isteğe bağlı',
};

function AiSettings() {
  const byok = useByok();
  return (
    <>
      {accountsEnabled && <AccountAiSection />}
      {byok && <KeySection />}
    </>
  );
}

function KeySection() {
  const t = useTheme();
  const s = useSettings();
  // Anahtar ve test sonucu, hangi saglayiciya ait olduklariyla birlikte tutulur.
  const [keyState, setKeyState] = useState<{ provider: ProviderId; key: string } | null>(null);
  const keyLoaded = keyState?.provider === s.provider;
  const key = keyLoaded ? keyState.key : '';
  const setKey = (k: string) => setKeyState({ provider: s.provider, key: k });
  const [testState, setTestState] = useState<{ provider: ProviderId; ok: boolean; text: string } | null>(null);
  const testMsg = testState?.provider === s.provider ? testState : null;
  const setTestMsg = (m: { ok: boolean; text: string } | null) => setTestState(m ? { provider: s.provider, ...m } : null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    const provider = s.provider;
    void getApiKey(provider).then((k) => setKeyState({ provider, key: k }));
  }, [s.provider]);

  const saveKey = async () => {
    let cleaned: string;
    try {
      cleaned = cleanApiKey(s.provider, key);
    } catch (e) {
      setTestMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
      return;
    }
    setKey(cleaned);
    await setApiKey(s.provider, cleaned);
    if (!cleaned) {
      setTestMsg({ ok: false, text: 'Anahtar silindi.' });
      return;
    }
    setTesting(true);
    setTestMsg(null);
    try {
      setTestMsg({ ok: true, text: await testConnection() });
    } catch (e) {
      setTestMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Section
      title="Notu okuyan yapay zeka"
      footer={
        s.provider === 'server'
          ? 'Uygulamayı başkalarına açtığınızda önerilen yol: API anahtarı sizin sunucunuzda durur, uygulamada bulunmaz. Kurulum için rehbere bakın.'
          : s.provider === 'gemini'
            ? 'Ücretsiz anahtar: aistudio.google.com/apikey adresinde Google hesabınızla "Create API key" deyin ve anahtarı buraya yapıştırın. Anahtar yalnızca bu cihazda saklanır.'
            : 'Anahtar yalnızca bu cihazda saklanır. Kişisel kullanım içindir; uygulamayı başkalarına dağıtırken Gelişmiş > "Kendi sunucumu kullan" seçeneğini kullanın.'
      }>
      <View style={{ padding: 12 }}>
        <Segmented
          value={s.provider}
          onChange={(provider) => void updateSettings({ provider })}
          options={[
            { value: 'gemini', label: 'Gemini (ücretsiz)' },
            { value: 'claude', label: 'Claude' },
            { value: 'openai', label: 'ChatGPT' },
            // Kendi sunucusu Gelismis sayfasindan acilir; aciksa burada da gorunur.
            ...(s.provider === 'server' ? [{ value: 'server' as const, label: 'Sunucu' }] : []),
          ]}
        />
      </View>
      {s.provider === 'gemini' && <GeminiNotice />}
      {s.provider === 'server' && (
        <Field
          label="Sunucu adresi"
          value={s.serverUrl}
          onChangeText={(serverUrl) => void updateSettings({ serverUrl: serverUrl.trim() })}
          placeholder="https://hatt-sunucu.ornek.com"
          keyboardType="url"
        />
      )}
      <Field
        label={KEY_LABEL[s.provider]}
        value={key}
        onChangeText={setKey}
        secureTextEntry
        placeholder={keyLoaded ? KEY_HINT[s.provider] : 'yükleniyor'}
      />
      {s.provider === 'gemini' && <GeminiModelPicker />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
        <Button title="Kaydet ve test et" small onPress={saveKey} loading={testing} />
        {testMsg && (
          <Text variant="footnote" color={testMsg.ok ? t.success : t.danger} style={{ flex: 1 }} numberOfLines={3}>
            {testMsg.text}
          </Text>
        )}
      </View>
    </Section>
  );
}

/** Gemini ucretsiz katman: notlarin Google tarafindan kullanilabilecegi uyarisi. */
function GeminiNotice() {
  const t = useTheme();
  return (
    <View style={{ marginHorizontal: 12, marginBottom: 8, padding: 12, borderRadius: 10, backgroundColor: t.warningSoft }}>
      <Text variant="footnote" style={{ fontWeight: '600' }}>
        Ücretsiz model hakkında
      </Text>
      <Text variant="footnote" color={t.secondary} style={{ marginTop: 4 }}>
        Google, ücretsiz kullanımda gönderilen not görüntülerini ve metinleri kendi ürünlerini geliştirmek için kullanabilir; bunlar Google çalışanlarınca incelenebilir. Gizli toplantılar için Claude ya da ChatGPT anahtarı kullanın.
      </Text>
    </View>
  );
}

/** Anahtarin eristigi ucretsiz Gemini modelleri; bos secim en uygununu otomatik secer. */
function GeminiModelPicker() {
  const t = useTheme();
  const s = useSettings();
  const [models, setModels] = useState<GeminiModelInfo[] | null>(null);
  useEffect(() => {
    void availableGeminiModels()
      .then(setModels)
      .catch(() => setModels([]));
  }, [s.geminiModel]);
  if (!models || !models.length) {
    return (
      <Text variant="footnote" color={t.secondary} style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
        Model: {s.geminiModel || 'anahtar test edilince en uygun ücretsiz model seçilir'}
      </Text>
    );
  }
  return (
    <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
      <Text variant="footnote" color={t.secondary} style={{ marginBottom: 6, marginLeft: 4 }}>
        Model (hepsi ücretsiz)
      </Text>
      {models.slice(0, 6).map((m) => {
        const active = m.id === s.geminiModel;
        return (
          <Pressable
            key={m.id}
            onPress={() => void updateSettings({ geminiModel: m.id })}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 4 }}>
            <Icon name={active ? 'checkCircle' : 'circle'} size={20} color={active ? t.accent : t.tertiary} />
            <Text variant="body" style={{ flex: 1 }}>
              {m.label}
            </Text>
            <Text variant="caption" color={t.tertiary}>
              ücretsiz
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------- yazma ve okuma

function WritingSettings() {
  const t = useTheme();
  const s = useSettings();
  return (
    <>
      <Section title="Yazma">
        <Row
          title="Yalnızca kalemle yaz"
          subtitle="Parmak sayfayı kaydırır, avucunuz yazı bırakmaz"
          switchValue={s.pencilOnly}
          onSwitch={(pencilOnly) => void updateSettings({ pencilOnly })}
          last
        />
      </Section>
      <Section title="Okuma" footer="Hatt siz yazmayı bıraktıktan bu kadar süre sonra el yazınızı okur ve temiz metne çevirir.">
        <View style={{ padding: 12, gap: 8 }}>
          <Text variant="subhead" color={t.secondary}>
            Otomatik okuma
          </Text>
          <Segmented value={String(s.autoAnalyzeSeconds)} onChange={(v) => void updateSettings({ autoAnalyzeSeconds: Number(v) })} options={READ_DELAYS} />
        </View>
      </Section>
      <Section title="Sorular" footer={'Soru işaretiyle biten ya da "araştır" yazan satırların cevabı, kaynağıyla birlikte notun yanına yazılır.'}>
        <Row
          title="Soruları otomatik cevapla"
          subtitle={`Cevaplayan: ${researcherLabel(s)}`}
          switchValue={s.autoAnswer}
          onSwitch={(autoAnswer) => void updateSettings({ autoAnswer })}
          last
        />
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- takvim

function ReminderSettings() {
  const t = useTheme();
  const s = useSettings();
  return (
    <Section
      title="Takvim ve hatırlatmalar"
      footer={`Görevler Hatt'ın kendi takvimine eklenir ve hatırlatmayı Hatt kurar; bildirimde işin ne olduğu ve hangi toplantıdan geldiği yazar. İsterseniz ${
        Platform.OS === 'ios' ? 'Hatırlatıcılar uygulamasına' : 'telefonun takvimine'
      } de kopyası eklenir.`}>
      <Row
        title={Platform.OS === 'ios' ? 'Hatırlatıcılar uygulamasına da ekle' : 'Telefonun takvimine de ekle'}
        switchValue={s.systemReminders}
        onSwitch={(systemReminders) => void updateSettings({ systemReminders })}
      />
      <Row
        title="Toplantı adını otomatik yaz"
        subtitle="Yeni not açarken takvimdeki güncel toplantı başlık olur"
        switchValue={s.meetingAutofill}
        onSwitch={(meetingAutofill) => void updateSettings({ meetingAutofill })}
      />
      <View style={{ padding: 12, gap: 8 }}>
        <Text variant="subhead" color={t.secondary}>
          Ne zaman hatırlatılsın
        </Text>
        <Segmented value={String(s.reminderLeadMinutes)} onChange={(v) => void updateSettings({ reminderLeadMinutes: Number(v) })} options={REMINDER_LEADS} />
      </View>
    </Section>
  );
}

// ---------------------------------------------------------------- gelismis

function AdvancedSettings() {
  const s = useSettings();
  const byok = useByok();
  return (
    <>
      {byok && (
        <Section
          title="Yapay zeka (gelişmiş)"
          footer="Uygulamayı başkalarına açtığınızda önerilen yol kendi sunucunuzdur: API anahtarı sunucuda durur, uygulamada bulunmaz. Kurulum için rehbere bakın.">
          <Row
            title="Kendi sunucumu kullan"
            switchValue={s.provider === 'server'}
            onSwitch={(on) => void updateSettings({ provider: on ? 'server' : 'gemini' })}
            last={s.provider !== 'claude' && s.provider !== 'openai'}
          />
          {(s.provider === 'claude' || s.provider === 'openai') && (
            <Field
              label="Model adı"
              value={s.provider === 'claude' ? s.claudeModel : s.openaiModel}
              onChangeText={(v) => void updateSettings(s.provider === 'claude' ? { claudeModel: v.trim() } : { openaiModel: v.trim() })}
              last
            />
          )}
        </Section>
      )}
      <ResearchSettings />
    </>
  );
}
