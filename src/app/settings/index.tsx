/**
 * Ayarlar. Genis ekranda (tablet, bilgisayar) solda kenar menu, sagda secili
 * sayfa: Profil, Hesap ve uyelik, Yapay zeka, Yazma ve okuma, Takvim,
 * Gorunum ve dil, Gelismis, Hakkinda. Telefonda ayni menu bir liste olur ve
 * her satir kendi sayfasinda acilir.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isConfigured } from '@/ai';
import { Header } from '@/components/Header';
import { Icon } from '@/components/Icon';
import { askSignOut } from '@/components/settings/account';
import { isSettingsSection, sectionSummary, SettingsPage, type SettingsSection, settingsGroups, settingsPages } from '@/components/settings/pages';
import { radius, useTheme } from '@/components/theme';
import { Row, Section, Text } from '@/components/ui';
import { tx } from '@/i18n';
import { useProfile } from '@/lib/account';
import { accountsEnabled } from '@/lib/config';
import { useSettings } from '@/lib/settings';
import { goBack } from '@/lib/nav';
import { membersOnly } from '@/components/MembersOnly';

function SettingsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const s = useSettings();
  const params = useLocalSearchParams<{ section?: string }>();
  const wide = width >= 760;
  const [selected, setSelected] = useState<SettingsSection>(isSettingsSection(params.section) ? params.section : 'profile');
  const [aiReady, setAiReady] = useState(true);
  const groups = settingsGroups();
  const pages = settingsPages();
  const profile = useProfile();
  // Hesap satirinin altinda kim olarak giris yapildigi gorunur.
  const accountLine = profile?.guest
    ? `${tx('Misafir')} · ${tx('{0} soru hakkınız kaldı', profile.guestLeft ?? 0)}`
    : profile
      ? [profile.fullName, profile.email].filter(Boolean).join(' · ')
      : undefined;

  useEffect(() => {
    void isConfigured().then(setAiReady);
  }, [s]);

  if (!wide) {
    return (
      <View style={{ flex: 1, backgroundColor: t.background }}>
        <Header title={tx('Ayarlar')} onBack={() => goBack()} />
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}>
          {groups.map((g, gi) => (
            <Section key={gi} title={g.title}>
              {g.items.map((section, i) => (
                <Row
                  key={section}
                  title={pages[section].title}
                  subtitle={section === 'account' ? accountLine : undefined}
                  icon={pages[section].icon}
                  value={sectionSummary(section, s, aiReady)}
                  chevron
                  onPress={() => router.push({ pathname: '/settings/[section]', params: { section } })}
                  last={i === g.items.length - 1}
                />
              ))}
            </Section>
          ))}
          {accountsEnabled && (
            <Section>
              <Row title={tx('Çıkış yap')} icon="logout" iconColor={t.danger} destructive onPress={() => void askSignOut()} last />
            </Section>
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header title={tx('Ayarlar')} onBack={() => goBack()} maxWidth={1100} />
      <View style={styles.columns}>
        {/* Kenar menu */}
        <ScrollView style={[styles.sidebar, { borderRightColor: t.separator }]} contentContainerStyle={{ paddingVertical: 16, paddingBottom: insets.bottom + 24 }}>
          {groups.map((g, gi) => (
            <View key={gi} style={{ marginBottom: 14 }}>
              {g.title ? (
                <Text variant="overline" color={t.tertiary} style={styles.groupTitle}>
                  {g.title.toLocaleUpperCase('tr')}
                </Text>
              ) : null}
              {g.items.map((section) => {
                const active = section === selected;
                return (
                  <Pressable
                    key={section}
                    onPress={() => {
                      setSelected(section);
                      // Secim adreste de durur: dil degisince sayfa yeniden kurulsa da ayni bolum acik kalir.
                      router.setParams({ section });
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [styles.item, { backgroundColor: active ? t.accentSoft : pressed ? t.fill : 'transparent' }]}>
                    <Icon name={pages[section].icon} size={19} color={active ? t.accent : t.secondary} />
                    <Text variant="body" color={active ? t.label : t.secondary} style={{ fontWeight: active ? '600' : '400', flex: 1 }} numberOfLines={1}>
                      {pages[section].title}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
          {accountsEnabled && (
            <Pressable
              onPress={() => void askSignOut()}
              accessibilityRole="button"
              style={({ pressed }) => [styles.item, { marginTop: 8, backgroundColor: pressed ? t.fill : 'transparent' }]}>
              <Icon name="logout" size={19} color={t.danger} />
              <View style={{ flex: 1 }}>
                <Text variant="body" color={t.danger} numberOfLines={1}>
                  {tx('Çıkış yap')}
                </Text>
                {profile?.email ? (
                  <Text variant="caption" color={t.tertiary} numberOfLines={1}>
                    {profile.email}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          )}
        </ScrollView>

        {/* Secili sayfa */}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
          <Text variant="title" style={{ marginBottom: 18 }}>
            {pages[selected].title}
          </Text>
          <SettingsPage key={selected} section={selected} />
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  columns: { flex: 1, flexDirection: 'row', width: '100%', maxWidth: 1108, alignSelf: 'center' },
  sidebar: { width: 270, flexGrow: 0, borderRightWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
  groupTitle: { marginLeft: 12, marginBottom: 6, marginTop: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 12, borderRadius: radius.sm + 2, marginBottom: 2 },
  content: { padding: 24, maxWidth: 760, width: '100%' },
});

// Misafir bu ekrani acamaz (bkz. MembersOnly).
export default membersOnly(SettingsScreen);
