/**
 * Ayarlar: once herkesin ihtiyac duydugu kisa liste (yapay zeka, okuma ve
 * sorular, hatirlaticilar, el yazisi, kisisellestirme). Sunucu, model adlari
 * ve MCP gibi teknik secenekler kapali "Gelismis" bolumunde durur.
 */
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { availableGeminiModels, researcherLabel, testConnection } from '@/ai';
import type { GeminiModelInfo } from '@/ai/gemini';
import { cleanApiKey } from '@/ai/keys';
import { AccountAiSection } from '@/components/AccountAiSection';
import { Header } from '@/components/Header';
import { Icon } from '@/components/Icon';
import { ResearchSettings } from '@/components/ResearchSettings';
import { font, useTheme } from '@/components/theme';
import { Button, Field, IconButton, Row, Section, Segmented, Text } from '@/components/ui';
import { useProfile } from '@/lib/account';
import { calibrationProgress, removeCorrection, useCalibration } from '@/lib/calibration';
import { accountsEnabled, config } from '@/lib/config';
import { resetOnboarding } from '@/lib/onboarding';
import { getApiKey, type ProviderId, setApiKey, updateSettings, useSettings } from '@/lib/settings';

export default function SettingsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const s = useSettings();
  const calibration = useCalibration();
  const isPro = useProfile()?.ent.plan === 'pro';
  // Anahtar ve test sonucu, hangi saglayiciya ait olduklariyla birlikte tutulur.
  const [keyState, setKeyState] = useState<{ provider: ProviderId; key: string } | null>(null);
  const keyLoaded = keyState?.provider === s.provider;
  const key = keyLoaded ? keyState.key : '';
  const setKey = (k: string) => setKeyState({ provider: s.provider, key: k });
  const [testState, setTestState] = useState<{ provider: ProviderId; ok: boolean; text: string } | null>(null);
  const testMsg = testState?.provider === s.provider ? testState : null;
  const setTestMsg = (m: { ok: boolean; text: string } | null) => setTestState(m ? { provider: s.provider, ...m } : null);
  const [testing, setTesting] = useState(false);
  const [glossary, setGlossary] = useState(s.glossary.join(', '));
  const [showCorrections, setShowCorrections] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const byok = !accountsEnabled || config.allowByok || (isPro && s.useOwnAi);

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

  const keyLabel: Record<ProviderId, string> = {
    gemini: 'Gemini API anahtarı (ücretsiz)',
    claude: 'Anthropic API anahtarı',
    openai: 'OpenAI API anahtarı',
    server: 'Sunucu erişim belirteci',
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header title="Ayarlar" onBack={() => router.back()} maxWidth={760} />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, maxWidth: 760, width: '100%', alignSelf: 'center' }}
        keyboardShouldPersistTaps="handled">
        {accountsEnabled && <AccountAiSection />}
        {byok && (
          <>
        <Section
          title="Yapay zeka (notu okuyan)"
          footer={
            s.provider === 'server'
              ? 'Uygulamayı başkalarına açtığınızda önerilen yol: API anahtarı sizin sunucunuzda durur, uygulamada bulunmaz. Kurulum için rehbere bakın.'
              : s.provider === 'gemini'
                ? 'Ücretsiz anahtar: aistudio.google.com/apikey adresinde Google hesabınızla "Create API key" deyin ve anahtarı buraya yapıştırın. Anahtar yalnızca bu cihazın güvenli deposunda saklanır.'
                : 'Anahtar yalnızca bu cihazın güvenli deposunda saklanır. Kişisel kullanım içindir; uygulamayı başkalarına dağıtırken "Kendi sunucum" seçeneğini kullanın.'
          }>
          <View style={{ padding: 12 }}>
            <Segmented
              value={s.provider}
              onChange={(provider) => void updateSettings({ provider })}
              options={[
                { value: 'gemini', label: 'Gemini (ücretsiz)' },
                { value: 'claude', label: 'Claude' },
                { value: 'openai', label: 'ChatGPT' },
                // Kendi sunucusu Gelismis bolumunden acilir; aciksa burada da gorunur.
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
            label={keyLabel[s.provider]}
            value={key}
            onChangeText={setKey}
            secureTextEntry
            placeholder={
              keyLoaded ? (s.provider === 'gemini' ? 'AIza...' : s.provider === 'claude' ? 'sk-ant-...' : s.provider === 'openai' ? 'sk-...' : 'isteğe bağlı') : 'yükleniyor'
            }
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
          </>
        )}

        <Section
          title="Okuma ve sorular"
          footer="Hatt siz yazmayı bıraktıktan bu kadar süre sonra el yazınızı okur. Soru işaretiyle biten satırların cevabı, kaynağıyla birlikte notun yanına yazılır.">
          <Row
            title="Soruları otomatik cevapla"
            subtitle={`Cevaplayan: ${researcherLabel(s)}`}
            switchValue={s.autoAnswer}
            onSwitch={(autoAnswer) => void updateSettings({ autoAnswer })}
          />
          <View style={{ padding: 12, gap: 8 }}>
            <Text variant="subhead" color={t.secondary}>
              Otomatik okuma
            </Text>
            <Segmented
              value={String(s.autoAnalyzeSeconds)}
              onChange={(v) => void updateSettings({ autoAnalyzeSeconds: Number(v) })}
              options={[
                { value: '0', label: 'Kapalı' },
                { value: '4', label: '4 sn' },
                { value: '6', label: '6 sn' },
                { value: '12', label: '12 sn' },
              ]}
            />
          </View>
        </Section>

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
            <Segmented
              value={String(s.reminderLeadMinutes)}
              onChange={(v) => void updateSettings({ reminderLeadMinutes: Number(v) })}
              options={[
                { value: '0', label: 'Zamanında' },
                { value: '15', label: '15 dk önce' },
                { value: '60', label: '1 saat önce' },
                { value: '1440', label: '1 gün önce' },
              ]}
            />
          </View>
        </Section>

        <Section title="El yazısı" footer="Kalibrasyon ve düzeltmeleriniz yalnızca bu cihazda saklanır ve sadece okuma isteğiyle birlikte yapay zekaya gönderilir.">
          <Row
            title="El yazısı kalibrasyonu"
            value={`Yüzde ${Math.round(calibrationProgress(calibration) * 100)}`}
            chevron
            onPress={() => router.push('/calibration')}
          />
          <Row
            title="Öğrenilen düzeltmeler"
            value={String(calibration.corrections.length)}
            chevron
            onPress={() => setShowCorrections((v) => !v)}
          />
          {showCorrections &&
            calibration.corrections.slice(0, 60).map((c) => (
              <Row
                key={c.read + c.correct}
                title={`${c.read}  ->  ${c.correct}`}
                subtitle={c.count > 1 ? `${c.count} kez` : undefined}
                right={<IconButton name="trash" label="Sil" size={18} color={t.danger} onPress={() => void removeCorrection(c.read, c.correct)} />}
              />
            ))}
          <Row
            title="Yalnızca kalemle yaz"
            subtitle="Parmak sayfayı kaydırır, avucunuz yazı bırakmaz"
            switchValue={s.pencilOnly}
            onSwitch={(pencilOnly) => void updateSettings({ pencilOnly })}
            last
          />
        </Section>

        <Section title="Sizi tanısın" footer="Hatt isimleri, kısaltmaları ve konuları bu bilgilere göre daha doğru okur. Notlarda geçen yeni isimler sözlüğe kendiliğinden eklenir.">
          <Field label="Adınız" value={s.profile.name} onChangeText={(name) => void updateSettings({ profile: { ...s.profile, name } })} autoCapitalize="words" />
          <Field label="Göreviniz / şirketiniz" value={s.profile.role} onChangeText={(role) => void updateSettings({ profile: { ...s.profile, role } })} autoCapitalize="sentences" />
          <Field
            label="Sık konuştuğunuz konular"
            value={s.profile.about}
            onChangeText={(about) => void updateSettings({ profile: { ...s.profile, about } })}
            placeholder="ör. vergi, e-ticaret, satış raporları"
            multiline
            autoCapitalize="sentences"
          />
          <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12 }}>
            <Text variant="footnote" color={t.secondary}>
              Kişisel sözlük (virgülle ayırın)
            </Text>
            <TextInput
              value={glossary}
              onChangeText={setGlossary}
              onBlur={() =>
                void updateSettings({
                  glossary: glossary
                    .split(',')
                    .map((g) => g.trim())
                    .filter(Boolean),
                })
              }
              multiline
              placeholder="KDV, Ayşe Yılmaz, Q3 raporu"
              placeholderTextColor={t.tertiary}
              style={{ fontFamily: font, color: t.label, fontSize: 16, minHeight: 60, paddingVertical: 6 }}
            />
          </View>
        </Section>

        <Section footer={advanced ? undefined : 'Kendi sunucunuz, model adları ve MCP ile başka bir yapay zekaya soru gönderme.'}>
          <Row title="Gelişmiş" icon="settings" value={advanced ? 'Gizle' : 'Göster'} onPress={() => setAdvanced((v) => !v)} last />
        </Section>
        {advanced && (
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
        )}

        <Section title="Hakkında">
          <Row
            title="Tanıtımı yeniden göster"
            icon="sparkle"
            chevron
            onPress={() => {
              void resetOnboarding().then(() => {
                router.back();
                router.push('/welcome');
              });
            }}
          />
          <Row title="Sürüm" value={Constants.expoConfig?.version ?? '1.0.0'} last />
        </Section>
      </ScrollView>
    </View>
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
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 4 }}>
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
