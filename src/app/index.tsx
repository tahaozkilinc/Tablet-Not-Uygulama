/** Notlar: tum notlar ayri ayri kartlar halinde. */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isConfigured } from '@/ai';
import { Header } from '@/components/Header';
import { Icon } from '@/components/Icon';
import { font, fonts, useTheme } from '@/components/theme';
import { Tip } from '@/components/Tip';
import { Button, EmptyState, IconButton, Pill, Text } from '@/components/ui';
import { becomeMember, useProfile } from '@/lib/account';
import { useIsGuest } from '@/lib/auth';
import { calibrationProgress, useCalibration } from '@/lib/calibration';
import { accountsEnabled } from '@/lib/config';
import { confirm, notify } from '@/lib/confirm';
import { friendlyMessage } from '@/lib/errors';
import { formatRelative } from '@/lib/dates';
import { findCurrentMeeting } from '@/lib/meeting';
import { ensureSampleNote, useOnboarding } from '@/lib/onboarding';
import { type SearchHit, searchNotes } from '@/lib/searchCore';
import { useIntroDone } from '@/lib/launch';
import { createNote, deleteNote, loadAllNotes, useNoteList } from '@/lib/notes';
import { syncSoon } from '@/lib/noteSync';
import { useOnline } from '@/lib/online';
import { useSettings } from '@/lib/settings';
import { askStartupPermissions } from '@/lib/startupPermissions';
import type { Note, NoteMeta } from '@/lib/types';
import { tx } from '@/i18n';

export default function NotesScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const list = useNoteList();
  const guest = useIsGuest();
  const online = useOnline();
  const settings = useSettings();
  const calibration = useCalibration();
  const progress = calibrationProgress(calibration);
  const [query, setQuery] = useState('');
  // Arama icin yuklenen tam notlar; hangi listeye gore yuklendigi de saklanir.
  const [fullFor, setFullFor] = useState<{ list: NoteMeta[] | null; notes: Note[] } | null>(null);
  const full = fullFor && fullFor.list === list ? fullFor.notes : null;
  const [aiReady, setAiReady] = useState(true);
  const profile = useProfile();
  // Pro aboneligin bitmesine az kaldiysa sade bir uyari (son 3 gun).
  const planNotice =
    accountsEnabled && profile?.ent.plan === 'pro' && profile.ent.daysLeft > 0 && profile.ent.daysLeft <= 3 && !profile.ent.proExpiresAt?.startsWith('9999')
      ? { title: tx('Hatt Pro {0} gün sonra bitiyor', profile.ent.daysLeft), text: tx('Yenilenmezse ücretsiz sürüme geçersiniz; notlarınız olduğu gibi kalır.') }
      : null;
  const [creating, setCreating] = useState(false);
  const onboarding = useOnboarding();
  const welcomeShown = useRef(false);
  const introDone = useIntroDone();

  // Ilk acilis: ornek notu ekle ve kisa tanitimi goster.
  useEffect(() => {
    void ensureSampleNote();
  }, []);
  // Listeye donulunce baska cihazda yazilan notlara bakilir (kisa surede bir kez).
  useFocusEffect(
    useCallback(() => {
      syncSoon();
    }, []),
  );
  useEffect(() => {
    // Tam ekran tanitim, acilis animasyonu bittikten sonra acilir.
    if (introDone && onboarding && !onboarding.welcomeSeen && !welcomeShown.current) {
      welcomeShown.current = true;
      router.push('/welcome');
    }
  }, [onboarding, introDone]);
  // Tanitimdan sonra bildirim ve takvim izni bir kez istenir (ekran oturduktan sonra).
  const welcomeSeen = !!onboarding?.welcomeSeen;
  useEffect(() => {
    if (!introDone || !welcomeSeen) return;
    const timer = setTimeout(() => void askStartupPermissions(), 1200);
    return () => clearTimeout(timer);
  }, [introDone, welcomeSeen]);

  useEffect(() => {
    void isConfigured().then(setAiReady);
  }, [settings]);

  // Arama yapilirken notlarin tam metnini de tara.
  useEffect(() => {
    if (query && !full) void loadAllNotes().then((notes) => setFullFor({ list, notes }));
  }, [query, full, list]);

  // Arama: Turkce harf, ek ve yazim farklarina dayanikli; en ilgili not once.
  const hits = useMemo(() => (query.trim() && full ? searchNotes(full, query) : null), [full, query]);
  const filtered = useMemo(() => {
    if (!list) return [];
    if (!query.trim()) return list;
    if (!hits) return [];
    const byId = new Map(list.map((m) => [m.id, m]));
    return hits.map((h) => byId.get(h.noteId)).filter((m): m is NoteMeta => !!m);
  }, [list, query, hits]);
  const hitById = useMemo(() => new Map(hits?.map((h) => [h.noteId, h]) ?? []), [hits]);

  const columns = width >= 1100 ? 4 : width >= 760 ? 3 : width >= 520 ? 2 : 1;
  const cardWidth = (width - 40 - 12 * (columns - 1)) / columns;

  const newNote = async () => {
    if (creating) return;
    // Misafir tek bir notta dener; ikinci not icin uye olmasi istenir.
    const own = guest ? (list ?? []).find((m) => !m.sample) : undefined;
    if (own) {
      const signUp = await confirm(
        tx('Misafir olarak tek not açabilirsiniz'),
        tx('Denemeye mevcut notunuzda devam edin. İstediğiniz kadar not açmak için ücretsiz üye olun; bu not cihazınızda kalır.'),
        tx('Ücretsiz üye ol'),
        false,
        tx('Notuma dön'),
      );
      if (signUp) void becomeMember();
      else router.push({ pathname: '/note/[id]', params: { id: own.id } });
      return;
    }
    setCreating(true);
    try {
      const meeting = settings.meetingAutofill ? await findCurrentMeeting() : null;
      const note = await createNote(meeting);
      router.push({ pathname: '/note/[id]', params: { id: note.id } });
    } catch (e) {
      notify(tx('Yeni not açılamadı'), friendlyMessage(e));
    } finally {
      setCreating(false);
    }
  };

  const remove = async (m: NoteMeta) => {
    if (!(await confirm(tx('Not silinsin mi?'), tx('"{0}" kalıcı olarak silinecek.', m.title)))) return;
    await deleteNote(m.id).catch((e: unknown) => notify(tx('Not silinemedi'), friendlyMessage(e)));
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header
        title={tx('Notlar')}
        brand
        right={
          <>
            {guest ? (
              // Misafir ayarlari ve takvimi gormez; tek yolu ucretsiz uyelik (cikis da buradan).
              <Button title={tx('Ücretsiz üye ol')} kind="tinted" small onPress={() => void becomeMember()} />
            ) : (
              <>
                <IconButton name="calendar" label={tx('Takvim')} onPress={() => router.push('/calendar')} />
                {/* Profil ve sistem ayarlari ayni yerde: Ayarlar > Profil / Sistem ayarlari */}
                <IconButton name="settings" label={tx('Ayarlar')} onPress={() => router.push('/settings')} />
              </>
            )}
            <Button title={tx('Yeni not')} icon="pen" small onPress={newNote} loading={creating} style={{ marginLeft: 6 }} />
          </>
        }
      />
      <Tip id="home-new" text={tx('Toplantıya girerken buradan yeni bir not açın.')} arrow="up-right" style={{ top: insets.top + 66, right: 14 }} />
      <Tip
        id="home-search"
        after="home-new"
        text={tx('Notlarınızın içinde buradan arayın. Türkçe karakter ya da küçük yazım hatası olsa da bulur.')}
        arrow="up-left"
        style={{ top: insets.top + 122, left: 20 }}
      />
      <View style={[styles.search, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Icon name="search" size={18} color={t.secondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={tx('Notlarda ara')}
          placeholderTextColor={t.secondary}
          style={[styles.searchInput, { color: t.label, fontFamily: font }]}
          clearButtonMode="while-editing"
        />
      </View>

      {(!online || (progress < 1 && !guest) || !aiReady || planNotice || guest) && (
        <View style={styles.banners}>
          {/* Cevrimdisi: hata degil; yazmaya devam, notlar kaydedilir. Guven veren sakin bir bilgi. */}
          {!online && (
            <View style={[styles.banner, { backgroundColor: t.surface, borderColor: t.border }]} accessibilityLiveRegion="polite">
              <View style={[styles.bannerIcon, { backgroundColor: t.accentSoft }]}>
                <Icon name="wifiOff" color={t.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="headline">{tx('Çevrimdışısınız')}</Text>
                <Text variant="footnote" color={t.secondary}>
                  {guest
                    ? tx('Yazmaya devam edin; notlarınız bu cihaza kaydediliyor. İnternet gelince okunur.')
                    : tx('Yazmaya devam edin; notlarınız kaydediliyor. İnternet gelince hesabınıza eşitlenir ve okunur.')}
                </Text>
              </View>
            </View>
          )}
          {/* Misafir: kalan soru hakki ve ucretsiz uyelik */}
          {guest && profile?.guest && (
            <View style={[styles.banner, { backgroundColor: t.surface, borderColor: profile.guestLeft ? t.border : t.danger }]}>
              <View style={[styles.bannerIcon, { backgroundColor: profile.guestLeft ? t.accentSoft : t.dangerSoft }]}>
                <Icon name="person" color={profile.guestLeft ? t.accent : t.danger} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="headline">
                  {profile.guestLeft ? tx('Misafir olarak deniyorsunuz') : tx('Misafir deneme hakkınız doldu')}
                </Text>
                <Text variant="footnote" color={t.secondary}>
                  {profile.guestLeft
                    ? tx('{0} soru hakkınız kaldı. Ücretsiz üye olunca sınırsız devam edersiniz; notlarınız cihazda kalır.', profile.guestLeft)
                    : tx('Notlarınız bu cihazda kalır. Ücretsiz üye olarak sorularınızı sormaya devam edin.')}
                </Text>
              </View>
              <Button title={tx('Ücretsiz üye ol')} small onPress={() => void becomeMember()} />
            </View>
          )}
          {planNotice && (
            <Pressable onPress={() => router.push('/paywall')} style={[styles.banner, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={[styles.bannerIcon, { backgroundColor: t.accentSoft }]}>
                <Icon name="sparkle" color={t.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="headline">{planNotice.title}</Text>
                <Text variant="footnote" color={t.secondary}>
                  {planNotice.text}
                </Text>
              </View>
              <Icon name="chevronRight" color={t.tertiary} size={18} />
            </Pressable>
          )}
          {progress < 1 && !guest && (
            <Pressable onPress={() => router.push('/calibration')} style={[styles.banner, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={[styles.bannerIcon, { backgroundColor: t.accentSoft }]}>
                <Icon name="pen" color={t.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="headline">{tx('El yazınızı tanıtın')}</Text>
                <Text variant="footnote" color={t.secondary}>
                  {progress === 0
                    ? tx('Alfabeyi bir kez kendi elinizle yazın; Hatt notlarınızı çok daha doğru okusun. Yaklaşık 5 dakika.')
                    : tx('Yüzde {0} tamamlandı. Kaldığınız yerden devam edin.', Math.round(progress * 100))}
                </Text>
              </View>
              <Icon name="chevronRight" color={t.tertiary} size={18} />
            </Pressable>
          )}
          {!aiReady && (
            <Pressable onPress={() => router.push({ pathname: '/settings/[section]', params: { section: 'ai' } })} style={[styles.banner, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={[styles.bannerIcon, { backgroundColor: t.warningSoft }]}>
                <Icon name="sparkle" color={t.warning} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="headline">{tx('Yapay zekayı bağlayın')}</Text>
                <Text variant="footnote" color={t.secondary}>
                  {tx('Notlarınızın okunması için ücretsiz bir Gemini anahtarı bağlayın (1 dakika). İsterseniz Claude ya da ChatGPT de seçebilirsiniz.')}
                </Text>
              </View>
              <Icon name="chevronRight" color={t.tertiary} size={18} />
            </Pressable>
          )}
        </View>
      )}

      {list && list.length === 0 ? (
        <EmptyState
          icon="doc"
          title={tx('Henüz not yok')}
          message={tx('Toplantıya girdiğinizde yeni bir not açın ve kaleminizle yazın. Sorularınızı ? ile bitirin; Hatt cevabını bulup yanına yazsın.')}
          action={<Button title={tx('İlk notu aç')} icon="pen" onPress={newNote} loading={creating} />}
        />
      ) : (
        <FlatList
          key={columns}
          data={filtered}
          numColumns={columns}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 24 }}
          columnWrapperStyle={columns > 1 ? { gap: 12 } : undefined}
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          ListEmptyComponent={
            query ? (
              <Text variant="callout" color={t.secondary} style={{ textAlign: 'center', marginTop: 40 }}>
                {tx('"{0}" için sonuç yok', query)}
              </Text>
            ) : undefined
          }
          renderItem={({ item }) => (
            <View style={{ width: cardWidth }}>
              <NoteCard meta={item} hit={hitById.get(item.id)} onPress={() => router.push({ pathname: '/note/[id]', params: { id: item.id } })} onDelete={() => remove(item)} />
            </View>
          )}
        />
      )}
    </View>
  );
}

function Highlighted({ text, ranges, color }: { text: string; ranges: [number, number][]; color: string }) {
  const t = useTheme();
  const parts: { s: string; hl: boolean }[] = [];
  let pos = 0;
  for (const [a, b] of ranges) {
    if (a < pos) continue;
    if (a > pos) parts.push({ s: text.slice(pos, a), hl: false });
    parts.push({ s: text.slice(a, b), hl: true });
    pos = b;
  }
  if (pos < text.length) parts.push({ s: text.slice(pos), hl: false });
  return (
    <Text variant="subhead" color={color} numberOfLines={4} style={{ marginTop: 10, minHeight: 80 }}>
      {parts.map((p, i) =>
        p.hl ? (
          <Text key={i} variant="subhead" style={{ backgroundColor: t.accentSoft, fontWeight: '600' }}>
            {p.s}
          </Text>
        ) : (
          p.s
        ),
      )}
    </Text>
  );
}

function NoteCard({ meta, hit, onPress, onDelete }: { meta: NoteMeta; hit?: SearchHit; onPress: () => void; onDelete: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onDelete}
      style={({ pressed }) => [styles.card, { backgroundColor: t.surface, borderColor: pressed ? t.secondary : meta.sample ? t.accent : t.border }]}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
        <Text variant="headline" numberOfLines={1} style={{ fontFamily: fonts.display, fontSize: 18, flex: 1 }}>
          {meta.title}
        </Text>
        {/* Notu silme: kartin sag ustunde (uzun basma da siler). */}
        <IconButton name="trash" label={tx('Notu sil')} size={18} color={t.tertiary} onPress={onDelete} style={{ marginTop: -10, marginRight: -10 }} />
      </View>
      <Text variant="footnote" color={t.secondary} style={{ marginTop: 2 }}>
        {formatRelative(new Date(meta.updatedAt))}
      </Text>
      {hit ? (
        <Highlighted text={hit.snippet} ranges={hit.highlights} color={t.label} />
      ) : (
        <Text variant="subhead" color={meta.preview ? t.label : t.tertiary} numberOfLines={4} style={{ marginTop: 10, minHeight: 80 }}>
          {meta.preview || (meta.strokeCount ? tx('Henüz okunmadı') : tx('Boş not'))}
        </Text>
      )}
      {hit?.match === 'fuzzy' && (
        <Text variant="caption" color={t.tertiary} style={{ marginTop: 4 }}>
          {tx('Yaklaşık eşleşme')}
        </Text>
      )}
      <View style={styles.cardFoot}>
        {meta.sample && <Pill label={tx('Örnek')} color={t.onInk} bg={t.accent} />}
        {meta.meeting && <Pill label={tx('Toplantı')} color={t.accent} bg={t.accentSoft} />}
        {meta.openItems > 0 && <Pill label={tx('{0} açık öğe', meta.openItems)} color={t.warning} bg={t.warningSoft} />}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
    marginTop: 14,
    marginBottom: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    height: 42,
  },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 0, outlineStyle: 'none' } as object,
  banners: { paddingHorizontal: 20, gap: 10, marginTop: 6 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  bannerIcon: { width: 36, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  card: { padding: 16, borderRadius: 10, minHeight: 170, borderWidth: StyleSheet.hairlineWidth },
  cardFoot: { flexDirection: 'row', gap: 6, marginTop: 'auto', paddingTop: 10 },
});
