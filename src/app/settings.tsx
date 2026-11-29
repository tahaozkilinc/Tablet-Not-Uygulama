/** Ayarlar: yapay zeka baglantisi, okuma, hatirlaticilar, kisisellestirme, MCP. */
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { testConnection } from '@/ai';
import { Header } from '@/components/Header';
import { font, useTheme } from '@/components/theme';
import { Button, Field, IconButton, Row, Section, Segmented, Text } from '@/components/ui';
import { calibrationProgress, removeCorrection, useCalibration } from '@/lib/calibration';
import { uid } from '@/lib/ink';
import {
  getApiKey,
  type McpServer,
  type ProviderId,
  setApiKey,
  setMcpToken,
  updateSettings,
  useSettings,
} from '@/lib/settings';

export default function SettingsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const s = useSettings();
  const calibration = useCalibration();
  const [key, setKey] = useState('');
  const [keyLoaded, setKeyLoaded] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [glossary, setGlossary] = useState(s.glossary.join(', '));
  const [showCorrections, setShowCorrections] = useState(false);

  useEffect(() => {
    setKeyLoaded(false);
    setTestMsg(null);
    void getApiKey(s.provider).then((k) => {
      setKey(k);
      setKeyLoaded(true);
    });
  }, [s.provider]);

  const saveKey = async () => {
    await setApiKey(s.provider, key);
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
        <Section
          title="Yapay zeka"
          footer={
            s.provider === 'server'
              ? 'Uygulamayı başkalarına açtığınızda önerilen yol: API anahtarı sizin sunucunuzda durur, uygulamada bulunmaz. Kurulum için rehbere bakın.'
              : 'Anahtar yalnızca bu cihazın güvenli deposunda saklanır. Kişisel kullanım içindir; uygulamayı başkalarına dağıtırken "Kendi sunucum" seçeneğini kullanın.'
          }>
          <View style={{ padding: 12 }}>
            <Segmented
              value={s.provider}
              onChange={(provider) => void updateSettings({ provider })}
              options={[
                { value: 'claude', label: 'Claude' },
                { value: 'openai', label: 'ChatGPT' },
                { value: 'server', label: 'Kendi sunucum' },
              ]}
            />
          </View>
          {s.provider === 'server' && (
            <Field
              label="Sunucu adresi"
              value={s.serverUrl}
              onChangeText={(serverUrl) => void updateSettings({ serverUrl: serverUrl.trim() })}
              placeholder="https://kalem-sunucu.ornek.com"
              keyboardType="url"
            />
          )}
          <Field
            label={keyLabel[s.provider]}
            value={key}
            onChangeText={setKey}
            secureTextEntry
            placeholder={keyLoaded ? (s.provider === 'claude' ? 'sk-ant-...' : s.provider === 'openai' ? 'sk-...' : 'isteğe bağlı') : 'yükleniyor'}
          />
          {s.provider !== 'server' && (
            <Field
              label="Model"
              value={s.provider === 'claude' ? s.claudeModel : s.openaiModel}
              onChangeText={(v) => void updateSettings(s.provider === 'claude' ? { claudeModel: v.trim() } : { openaiModel: v.trim() })}
              last
            />
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
            <Button title="Kaydet ve test et" small onPress={saveKey} loading={testing} />
            {testMsg && (
              <Text variant="footnote" color={testMsg.ok ? t.success : t.danger} style={{ flex: 1 }} numberOfLines={3}>
                {testMsg.text}
              </Text>
            )}
          </View>
        </Section>

        <Section title="Okuma" footer="Kalem siz yazmayı bıraktıktan bu kadar süre sonra notu okur. Sorular arka planda araştırılır ve cevap not panelinde görünür.">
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
          <Row title="Soruları otomatik cevapla" switchValue={s.autoAnswer} onSwitch={(autoAnswer) => void updateSettings({ autoAnswer })} />
          <Row title="Cevaplarken internette ara" switchValue={s.webSearch} onSwitch={(webSearch) => void updateSettings({ webSearch })} last />
        </Section>

        <Section
          title="Hatırlatıcılar ve takvim"
          footer={
            Platform.OS === 'ios'
              ? 'Görevler Hatırlatıcılar uygulamasına da eklenir; iPhone, iPad ve Mac arasında eşitlenir.'
              : 'Son tarihli görevler cihazınızın takvimine de eklenir (Google Takvim ile eşitlenir).'
          }>
          <Row
            title={Platform.OS === 'ios' ? 'Hatırlatıcılar uygulamasına ekle' : 'Takvime ekle'}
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

        <Section title="Sizi tanısın" footer="Kalem isimleri, kısaltmaları ve konuları bu bilgilere göre daha doğru okur. Notlarda geçen yeni isimler sözlüğe kendiliğinden eklenir.">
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

        <McpSection />

        <Section title="Hakkında">
          <Row title="Sürüm" value={Constants.expoConfig?.version ?? '1.0.0'} last />
        </Section>
      </ScrollView>
    </View>
  );
}

function McpSection() {
  const t = useTheme();
  const s = useSettings();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');

  const add = async () => {
    if (!name.trim() || !/^https:\/\//.test(url.trim())) return;
    const server: McpServer = { id: uid('m'), name: name.trim(), url: url.trim(), hasToken: !!token.trim(), enabled: true };
    if (token.trim()) await setMcpToken(server.id, token);
    await updateSettings({ mcpServers: [...s.mcpServers, server] });
    setName('');
    setUrl('');
    setToken('');
    setAdding(false);
  };

  return (
    <Section
      title="Bağlantılar (MCP)"
      footer="Gmail, Google Drive, Notion, Slack, Jira gibi servislerin uzak MCP sunucularını ekleyin. Kalem bir soruyu cevaplarken bu servislere bakabilir (örneğin: 'Ahmet'in son e-postasında teklif tutarı neydi?'). Adres https ile başlamalıdır.">
      {s.mcpServers.map((m) => (
        <Row
          key={m.id}
          title={m.name}
          subtitle={m.url}
          switchValue={m.enabled}
          onSwitch={(enabled) => void updateSettings({ mcpServers: s.mcpServers.map((x) => (x.id === m.id ? { ...x, enabled } : x)) })}
          right={
            <IconButton
              name="trash"
              label="Kaldır"
              size={18}
              color={t.danger}
              onPress={() => {
                void setMcpToken(m.id, '');
                void updateSettings({ mcpServers: s.mcpServers.filter((x) => x.id !== m.id) });
              }}
            />
          }
        />
      ))}
      {adding ? (
        <>
          <Field label="Ad" value={name} onChangeText={setName} placeholder="ör. gmail" />
          <Field label="Sunucu adresi" value={url} onChangeText={setUrl} placeholder="https://.../mcp" keyboardType="url" />
          <Field label="Erişim belirteci (isteğe bağlı)" value={token} onChangeText={setToken} secureTextEntry last />
          <View style={{ flexDirection: 'row', gap: 10, padding: 12 }}>
            <Button title="Ekle" small onPress={add} disabled={!name.trim() || !/^https:\/\//.test(url.trim())} />
            <Button title="Vazgeç" small kind="plain" onPress={() => setAdding(false)} />
          </View>
        </>
      ) : (
        <Row title="MCP sunucusu ekle" icon="plus" onPress={() => setAdding(true)} last />
      )}
    </Section>
  );
}
