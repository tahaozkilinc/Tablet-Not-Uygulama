/**
 * Ayarlar > Gelismis > Arastirma: soru isaretli satirlari kim arastiracak?
 * Varsayilan: notu okuyan yapay zeka, web aramasiyla. Istenirse soru MCP ile
 * baglanan baska bir yapay zekaya gonderilir; baglanti ya da arac secilmemisse
 * yine notu okuyan yapay zeka cevaplar (kullanici cevapsiz kalmaz).
 */
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { refreshMcpTools, researcherLabel, researchMode, testResearch } from '@/ai';
import { detectArgName, isAllowedMcpUrl } from '@/ai/research';
import { uid } from '@/lib/ink';
import { type McpServer, setMcpToken, updateSettings, useSettings } from '@/lib/settings';

import { Icon } from './Icon';
import { useTheme } from './theme';
import { Button, Field, IconButton, Row, Section, Segmented, Text } from './ui';

export function ResearchSettings() {
  const t = useTheme();
  const s = useSettings();
  const r = s.research;
  const selected = s.mcpServers.find((m) => m.id === r.serverId) ?? null;
  const tool = selected?.tools?.find((x) => x.name === r.tool);
  const [loading, setLoading] = useState<string | null>(null);
  const [toolError, setToolError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const setResearch = (patch: Partial<typeof r>) => updateSettings({ research: { ...r, ...patch } });

  const loadTools = async (serverId: string) => {
    setLoading(serverId);
    setToolError(null);
    try {
      const tools = await refreshMcpTools(serverId);
      if (tools.length === 0) setToolError('Bu sunucu hiç araç sunmuyor.');
    } catch (e) {
      setToolError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  };

  const select = async (m: McpServer) => {
    const sameTool = m.tools?.some((x) => x.name === r.tool);
    await setResearch({ serverId: m.id, tool: sameTool ? r.tool : null, argName: '' });
    if (!m.tools?.length) await loadTools(m.id);
  };

  const runTest = async () => {
    setTesting(true);
    setTestMsg(null);
    try {
      const res = await testResearch('KDV ne demek?');
      setTestMsg({ ok: true, text: res.answer.slice(0, 280) + (res.answer.length > 280 ? ' ...' : '') });
    } catch (e) {
      setTestMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <Section
        title="Araştırma"
        footer={
          r.mode === 'mcp'
            ? researchMode(s) === 'mcp'
              ? 'Soru (ve isterseniz not bağlamı) MCP ile bağladığınız yapay zekaya gider; onun bulduğu cevap notun yanına yazılır.'
              : 'Bir MCP bağlantısı ve aracı seçilene kadar soruları notu okuyan yapay zeka web aramasıyla cevaplar.'
            : 'Soruları notu okuyan yapay zeka web aramasıyla cevaplar. Aşağıdaki MCP bağlantıları açıksa onlara da bakabilir.'
        }>
        <View style={{ padding: 12 }}>
          <Segmented
            value={r.mode}
            onChange={(mode) => void setResearch({ mode })}
            options={[
              { value: 'builtin', label: 'Hatt (web araması)' },
              { value: 'mcp', label: 'Kendi yapay zekam (MCP)' },
            ]}
          />
        </View>
        {researchMode(s) === 'builtin' && (
          <Row title="Cevaplarken internette ara" switchValue={s.webSearch} onSwitch={(webSearch) => void updateSettings({ webSearch })} />
        )}
        <Row
          title="Not bağlamını da gönder"
          subtitle="Not metni ve 'Sizi tanısın' bilgileri; yapay zeka soruyu doğru anlasın"
          switchValue={r.sendContext}
          onSwitch={(sendContext) => void setResearch({ sendContext })}
          last
        />
      </Section>

      {r.mode === 'mcp' && (
        <>
          <Section title="Araştıran yapay zeka (MCP)" footer="Yapay zekanızın uzak MCP adresini (https ile başlar) ve gerekiyorsa erişim belirtecini ekleyin. Birden fazla bağlantı ekleyip hangisinin araştıracağını seçebilirsiniz.">
            {s.mcpServers.map((m) => (
              <Row
                key={m.id}
                title={m.name}
                subtitle={m.url}
                onPress={() => void select(m)}
                right={
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    {loading === m.id ? <ActivityIndicator size="small" /> : null}
                    <Icon name={m.id === r.serverId ? 'checkCircle' : 'circle'} size={22} color={m.id === r.serverId ? t.accent : t.tertiary} />
                    <IconButton
                      name="trash"
                      label="Kaldır"
                      size={18}
                      color={t.danger}
                      onPress={() => {
                        void setMcpToken(m.id, '');
                        void updateSettings({
                          mcpServers: s.mcpServers.filter((x) => x.id !== m.id),
                          research: m.id === r.serverId ? { ...r, serverId: null, tool: null } : r,
                        });
                      }}
                    />
                  </View>
                }
              />
            ))}
            <AddMcpServer
              onAdded={async (m) => {
                if (!r.serverId) {
                  await updateSettings({ research: { ...r, serverId: m.id, tool: null, argName: '' } });
                  await loadTools(m.id);
                }
              }}
            />
          </Section>

          {selected && (
            <Section
              title="Kullanılacak araç"
              footer={`Soru, ${selected.name} bağlantısındaki bu araca gönderilir. Genellikle 'ask', 'research' ya da 'search' gibi bir araçtır; Hatt en uygununu kendisi seçer, isterseniz değiştirin.`}>
              {(selected.tools ?? []).map((x) => (
                <Row
                  key={x.name}
                  title={x.name}
                  subtitle={x.description ? x.description.slice(0, 140) : undefined}
                  onPress={() => void setResearch({ tool: x.name, argName: '' })}
                  right={<Icon name={x.name === r.tool ? 'checkCircle' : 'circle'} size={22} color={x.name === r.tool ? t.accent : t.tertiary} />}
                />
              ))}
              <Row
                title={selected.tools?.length ? 'Araçları yenile' : 'Araçları getir'}
                icon="refresh"
                onPress={() => void loadTools(selected.id)}
                right={loading === selected.id ? <ActivityIndicator size="small" /> : undefined}
                last={!tool}
              />
              {toolError && (
                <Text variant="footnote" color={t.danger} style={styles.msg}>
                  {toolError}
                </Text>
              )}
              {tool && (
                <Field
                  label={`Soru alanı (boş bırakılırsa: ${detectArgName(tool.inputSchema)})`}
                  value={r.argName}
                  onChangeText={(argName) => void setResearch({ argName: argName.trim() })}
                  placeholder={detectArgName(tool.inputSchema)}
                  last
                />
              )}
            </Section>
          )}
        </>
      )}

      {r.mode === 'builtin' && <BuiltinMcpList />}

      <Section>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
          <Button title="Deneme sorusu gönder" small kind="tinted" icon="question" onPress={runTest} loading={testing} />
          <Text variant="footnote" color={t.secondary} style={{ flex: 1 }}>
            {`"KDV ne demek?" sorusunu ${researcherLabel(s)} cevaplar.`}
          </Text>
        </View>
        {testMsg && (
          <Text variant="footnote" color={testMsg.ok ? t.label : t.danger} style={styles.msg}>
            {testMsg.text}
          </Text>
        )}
      </Section>
    </>
  );
}

function AddMcpServer({ onAdded }: { onAdded: (m: McpServer) => void | Promise<void> }) {
  const s = useSettings();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const valid = !!name.trim() && isAllowedMcpUrl(url);

  const add = async () => {
    if (!valid) return;
    const server: McpServer = { id: uid('m'), name: name.trim(), url: url.trim(), hasToken: !!token.trim(), enabled: true };
    if (token.trim()) await setMcpToken(server.id, token);
    await updateSettings({ mcpServers: [...s.mcpServers, server] });
    setName('');
    setUrl('');
    setToken('');
    setAdding(false);
    await onAdded(server);
  };

  if (!adding) return <Row title="MCP bağlantısı ekle" icon="plus" onPress={() => setAdding(true)} last />;
  return (
    <>
      <Field label="Ad" value={name} onChangeText={setName} placeholder="ör. Perplexity, ChatGPT, şirket asistanı" autoCapitalize="words" />
      <Field label="MCP adresi" value={url} onChangeText={setUrl} placeholder="https://.../mcp" keyboardType="url" />
      <Field label="Erişim belirteci / API anahtarı (isteğe bağlı)" value={token} onChangeText={setToken} secureTextEntry last />
      <View style={{ flexDirection: 'row', gap: 10, padding: 12 }}>
        <Button title="Ekle ve bağlan" small onPress={add} disabled={!valid} />
        <Button title="Vazgeç" small kind="plain" onPress={() => setAdding(false)} />
      </View>
    </>
  );
}

/** "Hatt (web aramasi)" modunda, cevaplarken bakilabilecek MCP servisleri. */
function BuiltinMcpList() {
  const t = useTheme();
  const s = useSettings();
  return (
    <Section title="Cevaplarken bakılacak servisler (MCP)" footer="Gmail, Google Drive, Notion gibi servislerin MCP adreslerini ekleyin; Hatt'ın yapay zekası soruları cevaplarken bunlara da bakar.">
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
      <AddMcpServer onAdded={() => {}} />
    </Section>
  );
}

const styles = StyleSheet.create({
  msg: { paddingHorizontal: 16, paddingBottom: 12, paddingTop: 4 },
});
