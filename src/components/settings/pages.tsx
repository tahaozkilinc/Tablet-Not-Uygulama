/**
 * Sistem ayarlarinin sayfalari. Her biri Ayarlar > Sistem ayarlari listesinden
 * kendi ekraninda acilir (src/app/settings/[section].tsx); boylece hicbir
 * ekranda butun ayarlar ust uste durmaz.
 */
import { useEffect, useState } from 'react';
import { AppState, Linking, Platform, Pressable, View } from 'react-native';

import { availableGeminiModels, researcherLabel, testConnection } from '@/ai';
import type { GeminiModelInfo } from '@/ai/gemini';
import { cleanApiKey } from '@/ai/keys';
import { saveAiKey, setAiPreference } from '@/lib/account';
import { type NotificationPermission, notificationPermission, requestNotifications } from '@/lib/answerNotify';
import { getSession } from '@/lib/auth';
import { type CalendarAccess, calendarAccess, requestCalendarAccess } from '@/lib/calendarAccess';
import { accountsEnabled, serverEnabled } from '@/lib/config';
import { getApiKey, type ProviderId, type Settings, updateSettings, useSettings } from '@/lib/settings';
import { friendlyMessage } from '@/lib/errors';
import { exactAlarmsAllowed, requestExactAlarms, syncReminders } from '@/lib/reminders';

import { AccountAiSection } from '../AccountAiSection';
import { AccountPage } from './account';
import { AboutPage, AppearancePage } from './appearance';
import { ProfilePage } from './tabs';
import type { IconName } from '../Icon';
import { Icon } from '../Icon';
import { ResearchSettings } from '../ResearchSettings';
import { useTheme } from '../theme';
import { Button, Field, Row, Section, Segmented, Text } from '../ui';
import { tx } from '@/i18n';

export type SettingsSection = 'profile' | 'account' | 'ai' | 'writing' | 'reminders' | 'appearance' | 'advanced' | 'about';

/** Kenar menudeki gruplar (Hesap ve uyelik yalnizca hesapli surumde). */
export function settingsGroups(): { title?: string; items: SettingsSection[] }[] {
  return [
    { title: tx('Siz'), items: accountsEnabled ? ['profile', 'account'] : ['profile'] },
    { title: tx('Sistem'), items: ['ai', 'writing', 'reminders', 'appearance', 'advanced'] },
    { items: ['about'] },
  ];
}

/** Sayfa basliklari ve ikonlari (dil degisince yeniden olusturulur). */
export const settingsPages = (): Record<SettingsSection, { title: string; icon: IconName }> => ({
  profile: { title: tx('Profil'), icon: 'person' },
  account: { title: tx('Hesap ve üyelik'), icon: 'card' },
  ai: { title: tx('Yapay zeka'), icon: 'sparkle' },
  writing: { title: tx('Yazma ve okuma'), icon: 'pen' },
  reminders: { title: tx('Hatırlatmalar ve takvim'), icon: 'bell' },
  appearance: { title: tx('Görünüm ve dil'), icon: 'palette' },
  advanced: { title: tx('Gelişmiş'), icon: 'settings' },
  about: { title: tx('Hakkında'), icon: 'info' },
});

export function isSettingsSection(v: unknown): v is SettingsSection {
  return typeof v === 'string' && (Object.keys(settingsPages()) as string[]).includes(v) && (v !== 'account' || accountsEnabled);
}

const readDelays = () => [
  { value: '0', label: tx('Kapalı') },
  { value: '4', label: tx('4 sn') },
  { value: '6', label: tx('6 sn') },
  { value: '12', label: tx('12 sn') },
];

const reminderLeads = () => [
  { value: '0', label: tx('Tam zamanında') },
  { value: '15', label: tx('15 dk önce') },
  { value: '60', label: tx('1 saat önce') },
  { value: '1440', label: tx('1 gün önce') },
];

/** Listede sayfa adinin yaninda gorunen kisa ozet. */
export function sectionSummary(section: SettingsSection, s: Settings, aiReady: boolean): string | undefined {
  if (section === 'ai') return aiReady ? researcherLabel(s) : tx('Bağlı değil');
  if (section === 'writing') return s.autoAnalyzeSeconds ? tx('{0} sn sonra okur', s.autoAnalyzeSeconds) : tx('Okuma elle');
  if (section === 'reminders') return reminderLeads().find((o) => o.value === String(s.reminderLeadMinutes))?.label;
  return undefined;
}

export function SettingsPage({ section }: { section: SettingsSection }) {
  switch (section) {
    case 'profile':
      return <ProfilePage />;
    case 'account':
      return <AccountPage />;
    case 'ai':
      return <AiSettings />;
    case 'writing':
      return <WritingSettings />;
    case 'reminders':
      return <ReminderSettings />;
    case 'appearance':
      return <AppearancePage />;
    case 'about':
      return <AboutPage />;
    default:
      return <AdvancedSettings />;
  }
}

/** Kendi anahtariyla kullanim: hesapsiz surum ya da kullanici "Kendi anahtarim" dediyse. */
function useByok(): boolean {
  const s = useSettings();
  return !accountsEnabled || !serverEnabled || s.useOwnAi;
}

// ---------------------------------------------------------------- yapay zeka

const keyLabel = (): Record<ProviderId, string> => ({
  gemini: tx('Gemini API anahtarı (ücretsiz)'),
  claude: tx('Anthropic API anahtarı'),
  openai: tx('OpenAI API anahtarı'),
  server: tx('Sunucu erişim belirteci'),
});

const keyHint = (): Record<ProviderId, string> => ({
  gemini: tx('AIza... ya da AQ...'),
  claude: 'sk-ant-...',
  openai: 'sk-...',
  server: tx('isteğe bağlı'),
});

function AiSettings() {
  const byok = useByok();
  return (
    <>
      {accountsEnabled && serverEnabled && <AccountAiSection />}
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
  const signedIn = accountsEnabled && !!getSession();

  useEffect(() => {
    const provider = s.provider;
    void getApiKey(provider).then((k) => setKeyState({ provider, key: k }));
  }, [s.provider]);

  const saveKey = async () => {
    let cleaned: string;
    try {
      cleaned = cleanApiKey(s.provider, key);
    } catch (e) {
      setTestMsg({ ok: false, text: friendlyMessage(e) });
      return;
    }
    setKey(cleaned);
    try {
      await saveAiKey(s.provider, cleaned);
    } catch (e) {
      setTestMsg({ ok: false, text: friendlyMessage(e) });
      return;
    }
    if (!cleaned) {
      setTestMsg({ ok: false, text: tx('Anahtar silindi.') });
      return;
    }
    setTesting(true);
    setTestMsg(null);
    try {
      setTestMsg({ ok: true, text: await testConnection() });
    } catch (e) {
      setTestMsg({ ok: false, text: friendlyMessage(e) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Section
      title={accountsEnabled && serverEnabled ? tx('Kendi anahtarınız') : tx('Notu okuyan yapay zeka')}
      footer={
        s.provider === 'server'
          ? tx('Uygulamayı başkalarına açtığınızda önerilen yol: API anahtarı sizin sunucunuzda durur, uygulamada bulunmaz. Kurulum için rehbere bakın.')
          : [
              s.provider === 'gemini' ? tx('Ücretsiz anahtar: aistudio.google.com/apikey adresinde Google hesabınızla "Create API key" deyin ve anahtarı buraya yapıştırın.') : '',
              signedIn
                ? tx('Anahtarınız hesabınıza şifreli olarak kaydedilir; yalnızca siz görebilirsiniz. Başka cihazda giriş yapınca da gelir, çıkış yapınca bu cihazdan silinir.')
                : tx('Anahtar yalnızca bu cihazda saklanır.'),
            ]
              .filter(Boolean)
              .join(' ')
      }>
      <View style={{ padding: 12 }}>
        <Segmented
          value={s.provider}
          onChange={(provider) => void setAiPreference({ provider })}
          options={[
            { value: 'gemini', label: tx('Gemini (ücretsiz)') },
            { value: 'claude', label: tx('Claude') },
            { value: 'openai', label: tx('ChatGPT') },
            // Kendi sunucusu Gelismis sayfasindan acilir; aciksa burada da gorunur.
            ...(s.provider === 'server' ? [{ value: 'server' as const, label: tx('Sunucu') }] : []),
          ]}
        />
      </View>
      {s.provider === 'gemini' && <GeminiNotice />}
      {s.provider === 'server' && (
        <Field
          label={tx('Sunucu adresi')}
          value={s.serverUrl}
          onChangeText={(serverUrl) => void updateSettings({ serverUrl: serverUrl.trim() })}
          placeholder="https://hatt-sunucu.ornek.com"
          keyboardType="url"
        />
      )}
      <Field
        label={keyLabel()[s.provider]}
        value={key}
        onChangeText={setKey}
        revealable
        placeholder={keyLoaded ? keyHint()[s.provider] : tx('yükleniyor')}
      />
      {s.provider === 'gemini' && <GeminiModelPicker />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
        <Button title={tx('Kaydet ve test et')} small onPress={saveKey} loading={testing} />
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
        {tx('Ücretsiz model hakkında')}
      </Text>
      <Text variant="footnote" color={t.secondary} style={{ marginTop: 4 }}>
        {tx('Google, ücretsiz kullanımda gönderilen not görüntülerini ve metinleri kendi ürünlerini geliştirmek için kullanabilir; bunlar Google çalışanlarınca incelenebilir. Gizli toplantılar için Claude ya da ChatGPT anahtarı kullanın.')}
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
        {tx('Model:')} {s.geminiModel || tx('anahtar test edilince en uygun ücretsiz model seçilir')}
      </Text>
    );
  }
  return (
    <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
      <Text variant="footnote" color={t.secondary} style={{ marginBottom: 6, marginLeft: 4 }}>
        {tx('Model (hepsi ücretsiz)')}
      </Text>
      {models.slice(0, 6).map((m) => {
        const active = m.id === s.geminiModel;
        return (
          <Pressable
            key={m.id}
            onPress={() => void updateSettings({ geminiModel: m.id })}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
                aria-checked={active}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 4 }}>
            <Icon name={active ? 'checkCircle' : 'circle'} size={20} color={active ? t.accent : t.tertiary} />
            <Text variant="body" style={{ flex: 1 }}>
              {m.label}
            </Text>
            <Text variant="caption" color={t.tertiary}>
              {tx('ücretsiz')}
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
      <Section title={tx('Yazma')}>
        <Row
          title={tx('Yalnızca kalemle yaz')}
          subtitle={tx('Parmak sayfayı kaydırır, avucunuz yazı bırakmaz')}
          switchValue={s.pencilOnly}
          onSwitch={(pencilOnly) => void updateSettings({ pencilOnly })}
          last
        />
      </Section>
      {/* Apple Pencil'da yan tus yok; iPhone / iPad'de gosterilmez. */}
      {Platform.OS !== 'ios' ? (
        <Section
          title={tx('Kalem tuşu')}
          footer={
            s.penButton === 'research'
              ? tx('Kalemin yan tuşunu basılı tutup bir yazıyı daire içine alın ya da altını çizin: Hatt o yazıyı yapay zekayla araştırır, cevabı notun yanına yazar.')
              : s.penButton === 'eraser'
                ? tx('Kalemin yan tuşunu basılı tutarken kalem siler; tuşu bırakınca yazmaya devam eder. Kalemin silgi ucu her zaman siler.')
                : tx('Kalemin yan tuşu bir şey yapmaz. Kalemin silgi ucu her zaman siler.')
          }>
          <View style={{ padding: 12, gap: 8 }}>
            <Text variant="subhead" color={t.secondary}>
              {tx('Yan tuşu basılı tutunca')}
            </Text>
            <Segmented
              value={s.penButton}
              onChange={(penButton) => void updateSettings({ penButton })}
              options={[
                { value: 'eraser', label: tx('Silgi') },
                { value: 'research', label: tx('AI ile araştır') },
                { value: 'none', label: tx('Kapalı') },
              ]}
            />
          </View>
        </Section>
      ) : null}
      <Section title={tx('Okuma')} footer={tx('Hatt siz yazmayı bıraktıktan bu kadar süre sonra el yazınızı okur ve temiz metne çevirir.')}>
        <View style={{ padding: 12, gap: 8 }}>
          <Text variant="subhead" color={t.secondary}>
            {tx('Otomatik okuma')}
          </Text>
          <Segmented value={String(s.autoAnalyzeSeconds)} onChange={(v) => void updateSettings({ autoAnalyzeSeconds: Number(v) })} options={readDelays()} />
        </View>
      </Section>
      <Section title={tx('Sorular')} footer={tx('Soru işaretiyle biten ya da "araştır" yazan satırların cevabı, kaynağıyla birlikte notun yanına yazılır.')}>
        <Row
          title={tx('Soruları otomatik cevapla')}
          subtitle={tx('Cevaplayan: {0}', researcherLabel(s))}
          switchValue={s.autoAnswer}
          onSwitch={(autoAnswer) => void updateSettings({ autoAnswer })}
          last
        />
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- takvim

/** Telefonda bildirimler: izin durumu ve cevap bildirimi. Web surumunde gosterilmez. */
function NotificationSettings() {
  const s = useSettings();
  const [perm, setPerm] = useState<NotificationPermission | null>(null);
  const [exact, setExact] = useState(true);
  useEffect(() => {
    const read = () => {
      void notificationPermission().then(setPerm);
      void exactAlarmsAllowed().then(setExact);
    };
    read();
    // Kullanici telefonun ayarlarindan donunce guncel durum gosterilir.
    const sub = AppState.addEventListener('change', (st) => st === 'active' && read());
    return () => sub.remove();
  }, []);
  if (Platform.OS === 'web' || !perm || perm === 'unsupported') return null;
  const permText = perm === 'granted' ? tx('İzin verildi') : perm === 'blocked' ? tx('Kapalı (cihaz ayarlarından açın)') : tx('İzin ver');
  return (
    <Section
      title={tx('Bildirimler')}
      footer={tx('Hatırlatmalar ve cevaplar bildirimle gelir. Hatırlatmalar hiç gelmiyorsa telefonun pil ayarlarında Hatt için arka planda çalışmaya izin verin.')}>
      <Row
        title={tx('Bildirim izni')}
        value={permText}
        chevron={perm !== 'granted'}
        onPress={perm === 'granted' ? undefined : () => void requestNotifications().then(() => notificationPermission().then(setPerm))}
      />
      {Platform.OS === 'android' && perm === 'granted' ? (
        <Row
          title={tx('Tam saatinde hatırlat')}
          subtitle={exact ? undefined : tx('İzin verilmezse hatırlatmalar bir saate kadar gecikebilir')}
          value={exact ? tx('İzin verildi') : tx('İzin ver')}
          chevron={!exact}
          onPress={exact ? undefined : () => void requestExactAlarms().then(setExact)}
        />
      ) : null}
      {Platform.OS === 'android' ? (
        <Row title={tx('Pil ve arka plan ayarları')} subtitle={tx('Telefonun Hatt ayarlarını açar')} chevron onPress={() => void Linking.openSettings().catch(() => {})} />
      ) : null}
      <Row
        title={tx("Hatt'tan hatırlatmalar")}
        subtitle={tx('Günün planı, toplantıdan 1 saat önce ve uzun aradan sonra')}
        switchValue={s.nudges}
        onSwitch={(nudges) => void updateSettings({ nudges }).then(() => syncReminders())}
      />
      <Row
        title={tx('Cevap gelince bildirim gönder')}
        switchValue={s.answerNotifications}
        onSwitch={(answerNotifications) => void updateSettings({ answerNotifications })}
        last
      />
    </Section>
  );
}

/** Telefon takvimi izni: toplantiyi nota baglamak ve gorevleri takvime eklemek icin. */
function CalendarAccessRow({ access, onChange }: { access: CalendarAccess | null; onChange: (a: CalendarAccess) => void }) {
  if (Platform.OS === 'web' || !access || access === 'unsupported') return null;
  const value = access === 'granted' ? tx('İzin verildi') : access === 'blocked' ? tx('Kapalı (cihaz ayarlarından açın)') : tx('İzin ver');
  return (
    <Row
      title={tx('Cihaz takvimine erişim')}
      subtitle={tx('Toplantıları notlara bağlamak ve görevleri takvime eklemek için')}
      value={value}
      chevron={access !== 'granted'}
      onPress={access === 'granted' ? undefined : () => void requestCalendarAccess().then(onChange)}
    />
  );
}

function ReminderSettings() {
  const t = useTheme();
  const s = useSettings();
  const [access, setAccess] = useState<CalendarAccess | null>(null);
  useEffect(() => {
    void calendarAccess().then(setAccess);
  }, []);
  // Takvim kullanan bir secenek acilinca izin yoksa once izin istenir; verilmezse secenek kapali kalir.
  const withCalendar = async (on: boolean, apply: () => void) => {
    if (!on || Platform.OS === 'web') return apply();
    const a = await requestCalendarAccess();
    setAccess(a);
    if (a === 'granted') apply();
  };
  return (
    <>
      <NotificationSettings />
      <Section
        title={tx('Hatırlatmalar')}
        footer={tx('Notlarınızdaki tarihli işler için Hatt size bildirim gönderir; bildirimde işin ne olduğu ve hangi nottan geldiği yazar.')}>
        <View style={{ padding: 12, gap: 8 }}>
          <Text variant="subhead" color={t.secondary}>
            {tx('Ne zaman hatırlatılsın')}
          </Text>
          <Segmented value={String(s.reminderLeadMinutes)} onChange={(v) => void updateSettings({ reminderLeadMinutes: Number(v) }).then(() => syncReminders())} options={reminderLeads()} />
        </View>
      </Section>
      <Section title={tx('Takvim')}>
        <CalendarAccessRow access={access} onChange={setAccess} />
        <Row
          title={Platform.OS === 'ios' ? tx('Hatırlatıcılar uygulamasına da ekle') : tx('Telefonun takvimine de ekle')}
          subtitle={tx('Hatırlatmalar telefonunuzun kendi takviminde de görünür')}
          switchValue={s.systemReminders}
          onSwitch={(systemReminders) =>
            // iOS'ta Hatirlaticilar izni ayridir; gorev eklenirken sorulur.
            Platform.OS === 'ios'
              ? void updateSettings({ systemReminders })
              : void withCalendar(systemReminders, () => void updateSettings({ systemReminders }))
          }
        />
        <Row
          title={tx('Toplantı adını otomatik yaz')}
          subtitle={access === 'granted' ? tx('Yeni not açarken takvimdeki güncel toplantı başlık olur') : tx('Cihaz takvimine erişim izni gerekir')}
          switchValue={s.meetingAutofill && access === 'granted'}
          onSwitch={(meetingAutofill) => void withCalendar(meetingAutofill, () => void updateSettings({ meetingAutofill }))}
          last
        />
      </Section>
    </>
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
          title={tx('Yapay zeka (gelişmiş)')}
          footer={tx('Uygulamayı başkalarına açtığınızda önerilen yol kendi sunucunuzdur: API anahtarı sunucuda durur, uygulamada bulunmaz. Kurulum için rehbere bakın.')}>
          <Row
            title={tx('Kendi sunucumu kullan')}
            switchValue={s.provider === 'server'}
            onSwitch={(on) => void updateSettings({ provider: on ? 'server' : 'gemini' })}
            last={s.provider !== 'claude' && s.provider !== 'openai'}
          />
          {(s.provider === 'claude' || s.provider === 'openai') && (
            <Field
              label={tx('Model adı')}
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
