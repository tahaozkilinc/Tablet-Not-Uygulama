/**
 * Akilli panel: notun yaninda durur. Yan yana dort sekme: Sorular (cevaplariyla),
 * Ozet (ozet, kararlar ve onemli noktalar), Hatirlaticilar (tarihli gorevler) ve
 * Metin (okunan temiz metin).
 */
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { router } from 'expo-router';

import {
  addManualReminder,
  answerInsight,
  deleteInsight,
  editInsight,
  isResearchConfigured,
  learnFromEdit,
  patchInsight,
  type ReadState,
  rephraseQuestion,
  setInsightDue,
  toggleInsightDone,
} from '@/ai';
import { accountsEnabled, serverEnabled } from '@/lib/config';
import { confirm, notify } from '@/lib/confirm';
import { formatRelative, formatTime, parseIso } from '@/lib/dates';
import { isAnswerable, kindLabel } from '@/lib/insights';
import { type ReportReason, sendReport } from '@/lib/reports';
import { purchasesAvailable } from '@/lib/purchases';
import { useSettings } from '@/lib/settings';
import type { Insight, Note } from '@/lib/types';

import { ReminderNotice } from './ReminderNotice';
import { Icon } from './Icon';
import { WhenPicker } from './WhenPicker';
import { font, useTheme } from './theme';
import { Button, IconButton, Segmented, Text } from './ui';
import { friendlyMessage } from '@/lib/errors';
import { becomeMember, useProfile } from '@/lib/account';
import { tx } from '@/i18n';

/** Panel sekmeleri yan yana: her biri tek bir konuyu gosterir, uzun bir liste olmaz. */
type Tab = 'questions' | 'summary' | 'tasks' | 'text';

export function SmartPanel({
  note,
  readState,
  onRead,
  onStop,
  hasNewInk,
  aiReady,
  newAnswers,
}: {
  note: Note;
  readState: ReadState;
  onRead: () => void;
  /** Suren okumayi durdurur. */
  onStop: () => void;
  hasNewInk: boolean;
  aiReady: boolean;
  /** Panel kapaliyken gelen cevaplar: kartlarinda "Yeni cevap" yazar. */
  newAnswers?: ReadonlySet<string>;
}) {
  const t = useTheme();
  const [tab, setTab] = useState<Tab>('questions');
  const a = note.analysis;
  const questions = note.insights.filter(isAnswerable);
  const tasks = note.insights.filter((i) => i.kind === 'task' || i.kind === 'reminder');
  const others = note.insights.filter((i) => i.kind === 'decision' || i.kind === 'note');
  const openTasks = tasks.filter((i) => i.status !== 'done').length;
  const count = (n: number) => (n ? ` ${n}` : '');

  const sampleBanner = note.sample ? (
    <View style={[styles.sampleNote, { backgroundColor: t.accentSoft }]}>
      <Text variant="subhead" style={{ fontWeight: '600' }}>
        {tx('Bu bir örnek not')}
      </Text>
      <Text variant="footnote" color={t.secondary} style={{ marginTop: 4 }}>
        {tx('Hatt soldaki sayfayı böyle okudu: soruyu cevapladı, tarihli işleri görev yapıp takvime ekledi, kararları ayırdı. Kendi notunuzda yazmayı bıraktığınızda aynısı olur.')}
      </Text>
    </View>
  ) : null;

  return (
    <View style={[styles.panel, { backgroundColor: t.background, borderLeftColor: t.separator }]}>
      <View style={styles.top}>
        <View style={{ flex: 1 }}>
          <StatusLine readState={readState} note={note} hasNewInk={hasNewInk} aiReady={aiReady} />
        </View>
        {/* Okunurken dugme "Durdur" olur: okuma baslatildigi gibi durdurulabilir. */}
        {readState.state === 'reading' ? (
          <Button title={tx('Durdur')} icon="x" small kind="tinted" onPress={onStop} />
        ) : (
          <Button
            title={a ? tx('Yeniden oku') : tx('Oku')}
            icon="sparkle"
            small
            kind="tinted"
            onPress={onRead}
            disabled={note.strokes.length === 0 && !(note.texts ?? []).some((x) => x.text.trim())}
          />
        )}
      </View>
      <Segmented
        style={{ marginHorizontal: 16, marginBottom: 8, gap: 14 }}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'questions', label: tx('Sorular{0}', count(questions.length)) },
          { value: 'summary', label: tx('Özet') },
          { value: 'tasks', label: tx('Hatırlatıcılar{0}', count(openTasks)) },
          { value: 'text', label: tx('Metin') },
        ]}
      />
      {tab === 'text' ? (
        <TextTab key={note.analysis?.text ?? ''} note={note} />
      ) : (
        <ScrollView contentContainerStyle={styles.scroll}>
          {sampleBanner}

          {tab === 'questions' &&
            (questions.length > 0 ? (
              <View style={{ gap: 8 }}>
                {questions.map((q) => (
                  <QuestionCard key={q.id} noteId={note.id} insight={q} fresh={!!newAnswers?.has(q.id)} />
                ))}
              </View>
            ) : (
              <Empty
                title={tx('Henüz soru yok')}
                text={tx('Bir satırın sonuna ? koyun ya da "araştır" yazın; Hatt cevabını kaynağıyla birlikte buraya yazar.')}
              />
            ))}

          {tab === 'summary' &&
            (!a && others.length === 0 ? (
              <Empty
                title={tx('Yazmaya başlayın')}
                text={tx('Hatt siz yazmayı bıraktığınızda notu kendisi okur; toplantının özeti, kararlar ve önemli noktalar burada görünür.')}
              />
            ) : (
              <>
                {a?.summary ? (
                  <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
                    <Text variant="subhead">{a.summary}</Text>
                  </View>
                ) : null}
                {others.length > 0 && (
                  <Group title={tx('Kararlar ve önemli noktalar')}>
                    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
                      {others.map((o) => (
                        <View key={o.id} style={styles.bulletRow}>
                          <Text variant="caption" color={o.kind === 'decision' ? t.success : t.accent} style={styles.kind}>
                            {kindLabel(o.kind)}
                          </Text>
                          <Text variant="subhead" style={{ flex: 1 }}>
                            {o.text}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </Group>
                )}
              </>
            ))}

          {tab === 'tasks' && <TasksTab note={note} tasks={tasks} />}
        </ScrollView>
      )}
    </View>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  const t = useTheme();
  return (
    <View style={styles.hint}>
      <Text variant="headline" style={{ marginBottom: 6 }}>
        {title}
      </Text>
      <Text variant="subhead" color={t.secondary}>
        {text}
      </Text>
    </View>
  );
}

function StatusLine({ readState, note, hasNewInk, aiReady }: { readState: ReadState; note: Note; hasNewInk: boolean; aiReady: boolean }) {
  const t = useTheme();
  if (!aiReady) {
    return (
      <Text variant="footnote" color={t.warning}>
        {tx('Yapay zeka bağlı değil (Ayarlar)')}
      </Text>
    );
  }
  if (readState.state === 'reading') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <ActivityIndicator size="small" color={t.secondary} />
        <Text variant="footnote" color={t.secondary}>
          {tx('Okunuyor')}
        </Text>
      </View>
    );
  }
  if (readState.state === 'error') {
    if (readState.code === 'network') {
      // Internet yok: hata degil; baglanti gelince not kendiliginden okunur.
      return (
        <Text variant="footnote" color={t.secondary} numberOfLines={4}>
          {readState.message}
        </Text>
      );
    }
    if (readState.code === 'guest') {
      return (
        <Pressable onPress={() => void becomeMember()} accessibilityRole="button">
          <Text variant="footnote" color={t.danger} numberOfLines={4}>
            {readState.message} <Text variant="footnote" color={t.accent} style={{ fontWeight: '600' }}>{tx('Ücretsiz üye ol')}</Text>
          </Text>
        </Pressable>
      );
    }
    if (readState.code === 'payment' && purchasesAvailable()) {
      return (
        <Pressable onPress={() => router.push('/paywall')}>
          <Text variant="footnote" color={t.accent} numberOfLines={3}>
            {readState.message} {tx('Hatt Pro planlarını görün.')}
          </Text>
        </Pressable>
      );
    }
    if ((readState.code === 'quota' || readState.code === 'auth') && (!accountsEnabled || !serverEnabled)) {
      // Kredi ya da anahtar sorunu: kullaniciyi dogrudan cozume goturur.
      return (
        <Pressable onPress={() => router.push({ pathname: '/settings/[section]', params: { section: 'ai' } })}>
          <Text variant="footnote" color={t.danger} numberOfLines={4}>
            {readState.message} <Text variant="footnote" color={t.accent} style={{ fontWeight: '600' }}>{tx('Ayarları aç')}</Text>
          </Text>
        </Pressable>
      );
    }
    return (
      <Text variant="footnote" color={t.danger} numberOfLines={4}>
        {readState.message}
      </Text>
    );
  }
  if (note.analysis) {
    return (
      <Text variant="footnote" color={t.secondary}>
        {hasNewInk
          ? tx('Yeni yazılar var, birazdan okunacak')
          : tx('Okundu {0}', formatTime(new Date(note.analysis.analyzedAt)))}
      </Text>
    );
  }
  return (
    <Text variant="footnote" color={t.secondary}>
      {note.strokes.length || (note.texts ?? []).some((x) => x.text.trim()) ? tx('Yazmayı bıraktığınızda okunacak') : tx('Boş sayfa')}
    </Text>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: 18 }}>
      <Text variant="footnote" color={t.secondary} style={{ marginLeft: 4, marginBottom: 6 }}>
        {title.toLocaleUpperCase('tr')}
      </Text>
      <View style={{ gap: 8 }}>{children}</View>
    </View>
  );
}

/** Arastirma baglantisi hazir mi (ayarlar degistikce yeniden bakilir). */
function useResearchReady(): boolean {
  const settings = useSettings();
  const [ready, setReady] = useState(true);
  useEffect(() => {
    void isResearchConfigured().then(setReady);
  }, [settings]);
  return ready;
}

function QuestionCard({ noteId, insight, fresh }: { noteId: string; insight: Insight; fresh?: boolean }) {
  const t = useTheme();
  // Daha once gorulmus cevaplar kapali baslar (nota yeniden girince liste derli toplu
  // olur); yeni gelen cevap ve henuz cevaplanmamis sorular acik gorunur.
  const [open, setOpen] = useState(() => !!fresh || insight.status !== 'answered');
  const [reporting, setReporting] = useState(false);
  const [sending, setSending] = useState(false);
  // Soruya dokununca klavyeyle duzeltme ya da ek yapma; "Sor" ile yeniden cevaplanir.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(insight.text);
  const startEdit = () => {
    setDraft(insight.text);
    setEditing(true);
  };
  const ask = () => {
    const text = draft.trim();
    setEditing(false);
    setOpen(true);
    if (text && text !== insight.text) void rephraseQuestion(noteId, insight.id, text);
    else if (text) void answerInsight(noteId, insight.id);
  };
  const remove = async () => {
    if (await confirm(tx('Soru silinsin mi?'), tx('Soru ve cevabı bu nottan kaldırılır. Kağıtta yazılı kalsa da yeniden eklenmez.'), tx('Sil'))) {
      await deleteInsight(noteId, insight.id);
    }
  };

  const report = async (reason: ReportReason) => {
    setSending(true);
    try {
      const where = await sendReport({ kind: 'answer', reason, question: insight.text, content: insight.answer ?? '', model: insight.answeredBy });
      patchInsight(noteId, insight.id, { reported: true });
      setReporting(false);
      notify(tx('Teşekkürler'), where === 'sent' ? tx('Bildiriminiz bize ulaştı. Bu cevap gizlendi.') : tx('Bu cevap gizlendi.'));
    } catch (e) {
      notify(tx('Bildirilemedi'), friendlyMessage(e));
    } finally {
      setSending(false);
    }
  };
  const researchReady = useResearchReady();
  const guest = useProfile()?.guest === true;
  const answering = insight.status === 'answering';
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: fresh ? t.success : t.border }, fresh && { borderWidth: 1.5 }]}>
      {fresh ? (
        <View style={[styles.freshTag, { backgroundColor: t.success }]}>
          <Text variant="caption" color="#FFFFFF" style={{ fontWeight: '700' }}>
            {tx('Yeni cevap')}
          </Text>
        </View>
      ) : null}
      {editing ? (
        <View style={{ gap: 8 }}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            autoFocus
            multiline
            maxLength={500}
            accessibilityLabel={tx('Soruyu düzenle')}
            placeholder={tx('Sorunuzu yazın')}
            placeholderTextColor={t.tertiary}
            style={[styles.editInput, { color: t.label, borderColor: t.accent, backgroundColor: t.background, fontFamily: font }]}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button small title={tx('Sor')} icon="refresh" onPress={ask} disabled={!draft.trim()} />
            <Button small kind="plain" title={tx('Vazgeç')} onPress={() => setEditing(false)} />
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
          <Icon name={insight.kind === 'research' ? 'search' : 'question'} size={20} color={t.accent} />
          {/* Soruya dokununca klavyeyle duzenlenir; cevabi acip kapatmak icin alttaki satir ya da ok. */}
          <View style={{ flex: 1 }}>
            <Pressable onPress={answering ? undefined : startEdit} accessibilityRole="button" accessibilityLabel={tx('Soruyu düzenle: {0}', insight.text)} accessibilityHint={tx('Soruya ekleme yapıp yeniden sorabilirsiniz')}>
              <Text variant="headline" style={{ fontSize: 16 }}>
                {insight.text}
              </Text>
            </Pressable>
            {!open && insight.status === 'answered' && insight.answer && !insight.reported ? (
              <Pressable onPress={() => setOpen(true)} accessibilityRole="button" hitSlop={6}>
                <Text variant="footnote" color={t.success} style={{ marginTop: 2 }}>
                  {tx('Cevaplandı · görmek için dokunun')}
                </Text>
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => setOpen((o) => !o)}
            accessibilityRole="button"
            accessibilityLabel={open ? tx('Cevabı gizle') : tx('Cevabı göster')}
            accessibilityState={{ expanded: open }}
            aria-expanded={open}
            hitSlop={10}
            style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }], marginTop: 1, padding: 2 }}>
            <Icon name="chevronRight" size={18} color={t.tertiary} />
          </Pressable>
        </View>
      )}
      {open && (
        <View style={{ marginTop: 8, marginLeft: 30 }}>
          {answering ? (
            // Akis: cevap parca parca geldikce burada yazilir; henuz parca
            // gelmediyse "hazirlaniyor" gosterilir.
            insight.answer ? (
              <>
                <Text variant="subhead" selectable style={{ lineHeight: 21 }}>
                  {insight.answer}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <ActivityIndicator size="small" color={t.secondary} />
                  <Text variant="footnote" color={t.secondary}>
                    {tx('Yazıyor…')}
                  </Text>
                </View>
              </>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ActivityIndicator size="small" color={t.secondary} />
                <Text variant="subhead" color={t.secondary}>
                  {tx('Cevap hazırlanıyor…')}
                </Text>
              </View>
            )
          ) : insight.status === 'answered' && insight.answer && insight.reported ? (
            <Text variant="footnote" color={t.secondary}>
              {tx('Bu cevabı bildirdiniz ve gizlendi. Yeniden sormak için "Tekrar sor"a dokunun.')}
            </Text>
          ) : insight.status === 'answered' && insight.answer ? (
            <>
              <Text variant="subhead" selectable style={{ lineHeight: 21 }}>
                {insight.answer}
              </Text>
              {insight.sources && insight.sources.length > 0 && (
                <View style={{ marginTop: 8, gap: 4 }}>
                  {insight.sources.map((s) => (
                    <Pressable key={s.url} onPress={() => WebBrowser.openBrowserAsync(s.url)} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                      <Icon name="globe" size={14} color={t.accent} />
                      <Text variant="footnote" color={t.accent} numberOfLines={1} style={{ flex: 1 }}>
                        {s.title}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </>
          ) : insight.status === 'error' ? (
            <>
              <Text variant="footnote" color={t.danger}>
                {insight.answer || tx('Cevaplanamadı.')}
              </Text>
              {guest ? <Button title={tx('Ücretsiz üye ol')} small onPress={() => void becomeMember()} style={{ alignSelf: 'flex-start', marginTop: 8 }} /> : null}
            </>
          ) : researchReady ? (
            <Text variant="footnote" color={t.secondary}>
              {tx('Henüz cevaplanmadı.')}
            </Text>
          ) : (
            <Pressable onPress={() => router.push({ pathname: '/settings/[section]', params: { section: 'ai' } })}>
              <Text variant="footnote" color={t.warning}>
                {tx('Soruları cevaplamak için yapay zekayı bağlayın: Ayarlar > Yapay zeka (ücretsiz Gemini anahtarı yeterli).')}
              </Text>
            </Pressable>
          )}
          <View style={styles.actions}>
            {!answering && researchReady && (
              <Button
                small
                kind="plain"
                icon="refresh"
                title={insight.status === 'answered' ? tx('Tekrar sor') : tx('Cevapla')}
                onPress={() => void answerInsight(noteId, insight.id)}
                style={{ paddingHorizontal: 0 }}
              />
            )}
            {!answering && <IconButton name="pen" label={tx('Soruyu düzenle')} size={18} color={t.secondary} onPress={startEdit} />}
            {!answering && <IconButton name="trash" label={tx('Soruyu sil')} size={18} color={t.secondary} onPress={() => void remove()} />}
            {insight.answer && insight.status === 'answered' && !insight.reported ? (
              <>
                <IconButton name="copy" label={tx('Kopyala')} size={18} color={t.secondary} onPress={() => Clipboard.setStringAsync(`${insight.text}\n\n${insight.answer}`)} />
                {/* Google Play kurali: yapay zeka cevabi uygulamadan cikmadan bildirilebilmeli. */}
                <IconButton name="flag" label={tx('Bu cevabı bildir')} size={18} color={t.secondary} onPress={() => setReporting((r) => !r)} />
              </>
            ) : null}
          </View>
          {reporting && (
            <View style={[styles.reportBox, { borderColor: t.border, backgroundColor: t.background }]}>
              <Text variant="footnote" color={t.secondary}>
                {tx('Bu cevapta ne sorun var?')}
              </Text>
              <View style={styles.chips}>
                {(
                  [
                    ['offensive', tx('Rahatsız edici ya da uygunsuz')],
                    ['wrong', tx('Yanlış bilgi')],
                    ['other', tx('Başka bir sorun')],
                  ] as [ReportReason, string][]
                ).map(([reason, label]) => (
                  <Button key={reason} small kind="tinted" title={label} disabled={sending} onPress={() => void report(reason)} />
                ))}
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

/** Acik isler once (en yakin tarih en ustte, tarihsizler sonda); bitenler ayri, kapali bir grupta. */
function sortTasks(tasks: Insight[]): { open: Insight[]; done: Insight[] } {
  const time = (i: Insight) => parseIso(i.due)?.getTime() ?? Number.POSITIVE_INFINITY;
  const open = tasks.filter((i) => i.status !== 'done').sort((x, y) => time(x) - time(y));
  return { open, done: tasks.filter((i) => i.status === 'done') };
}

function TasksTab({ note, tasks }: { note: Note; tasks: Insight[] }) {
  const t = useTheme();
  const [showDone, setShowDone] = useState(false);
  const { open, done } = sortTasks(tasks);
  const [now] = useState(() => Date.now());
  const hasUpcoming = open.some((task) => (parseIso(task.due)?.getTime() ?? 0) > now);
  return (
    <>
      <AddReminder noteId={note.id} />
      <ReminderNotice hasUpcoming={hasUpcoming} />
      {open.length > 0 ? (
        <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, paddingVertical: 4, paddingHorizontal: 0, marginTop: 12 }]}>
          {open.map((task, i) => (
            <TaskRow key={task.id} note={note} insight={task} last={i === open.length - 1} />
          ))}
        </View>
      ) : (
        <Empty
          title={done.length ? tx('Bütün işler tamamlandı') : tx('Hatırlatılacak iş yok')}
          text={tx('"Cumaya kadar bitsin", "yarın 15:00 Mehmet\'i ara" gibi tarihli işler görev olur, takvime düşer ve zamanı gelince hatırlatılır.')}
        />
      )}
      {done.length > 0 && (
        <>
          <Pressable onPress={() => setShowDone((v) => !v)} style={styles.doneToggle} accessibilityRole="button" accessibilityState={{ expanded: showDone }}>
            <Text variant="footnote" color={t.secondary} style={{ fontWeight: '600' }}>
              {tx('Tamamlananlar ({0})', done.length)}
            </Text>
            <Icon name={showDone ? 'chevronLeft' : 'chevronRight'} size={14} color={t.secondary} />
          </Pressable>
          {showDone && (
            <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, paddingVertical: 4, paddingHorizontal: 0 }]}>
              {done.map((task, i) => (
                <TaskRow key={task.id} note={note} insight={task} last={i === done.length - 1} />
              ))}
            </View>
          )}
        </>
      )}
    </>
  );
}

/** Tarih kutucugu: zil (hatirlatma kurulu) ya da takvim simgesi ve "Yarin 09:00"; gecmisse kirmizi. */
function DueChip({ insight, onPress }: { insight: Insight; onPress: () => void }) {
  const t = useTheme();
  const [renderedAt] = useState(() => Date.now());
  const due = parseIso(insight.due);
  const done = insight.status === 'done';
  if (done && !due) return null;
  const overdue = !!due && !done && due.getTime() < renderedAt;
  const color = !due ? t.secondary : overdue ? t.danger : t.accent;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={due ? tx('Hatırlatma zamanı: {0}', formatRelative(due)) : tx('Hatırlatma zamanı ekle')}
      style={[styles.dueChip, { backgroundColor: !due ? t.fill : overdue ? t.dangerSoft : t.accentSoft }]}>
      <Icon name={insight.notificationId ? 'bell' : 'calendar'} size={13} color={color} />
      <Text variant="footnote" color={color} style={{ fontWeight: '600' }}>
        {due ? (overdue ? tx('Gecikti · {0}', formatRelative(due)) : formatRelative(due)) : tx('Zaman ekle')}
      </Text>
    </Pressable>
  );
}

function TaskRow({ note, insight, last }: { note: Note; insight: Insight; last: boolean }) {
  const t = useTheme();
  // Satira dokununca ayni yerde duzenleme acilir: metin, not, zaman ve silme tek yerde.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(insight.text);
  const [detail, setDetail] = useState(insight.detail ?? '');
  const [when, setWhen] = useState<Date | null>(null);
  const done = insight.status === 'done';
  const divider = !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.separator };

  const startEdit = () => {
    setDraft(insight.text);
    setDetail(insight.detail ?? '');
    setWhen(parseIso(insight.due));
    setEditing(true);
  };
  const save = async () => {
    if (!draft.trim()) return;
    setEditing(false);
    const before = parseIso(insight.due)?.getTime() ?? null;
    const after = when?.getTime() ?? null;
    await editInsight(note.id, insight.id, { text: draft, detail });
    if (before !== after) await setInsightDue(note.id, insight.id, when);
  };
  const remove = async () => {
    if (await confirm(tx('Hatırlatıcı silinsin mi?'), insight.text, tx('Sil'))) await deleteInsight(note.id, insight.id);
  };

  if (editing) {
    return (
      <View style={[styles.taskRow, { flexDirection: 'column', alignItems: 'stretch', gap: 10 }, divider]}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          autoFocus
          multiline
          placeholder={tx('Hatırlatıcı')}
          placeholderTextColor={t.tertiary}
          accessibilityLabel={tx('Hatırlatıcı')}
          style={[styles.taskInput, { color: t.label, borderColor: t.border, backgroundColor: t.background, fontFamily: font, marginBottom: 0 }]}
        />
        <TextInput
          value={detail}
          onChangeText={setDetail}
          multiline
          placeholder={tx('Not ekleyin (isteğe bağlı)')}
          placeholderTextColor={t.tertiary}
          accessibilityLabel={tx('Hatırlatıcı notu')}
          style={[styles.taskInput, { color: t.label, borderColor: t.border, backgroundColor: t.background, fontFamily: font, minHeight: 48, marginBottom: 0 }]}
        />
        {!done && <WhenPicker value={when} onChange={setWhen} />}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Button title={tx('Kaydet')} small onPress={() => void save()} disabled={!draft.trim()} />
          <Button title={tx('Vazgeç')} small kind="plain" onPress={() => setEditing(false)} />
          <View style={{ flex: 1 }} />
          <IconButton name="trash" label={tx('Hatırlatıcıyı sil')} size={18} color={t.danger} onPress={() => void remove()} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.taskRow, divider]}>
      <Pressable
        onPress={() => void toggleInsightDone(note.id, insight.id)}
        hitSlop={8}
        style={{ paddingTop: 1 }}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={done ? tx('Yapılmadı olarak işaretle: {0}', insight.text) : tx('Tamamlandı olarak işaretle: {0}', insight.text)}>
        <Icon name={done ? 'checkCircle' : 'circle'} size={22} color={done ? t.success : t.tertiary} />
      </Pressable>
      <Pressable style={{ flex: 1, gap: 4 }} onPress={startEdit} accessibilityRole="button" accessibilityHint={tx('Düzenlemek için dokunun')}>
        <Text variant="subhead" color={done ? t.secondary : t.label} style={done ? { textDecorationLine: 'line-through' } : undefined}>
          {insight.text}
        </Text>
        {insight.detail ? (
          <Text variant="footnote" color={t.secondary}>
            {insight.detail}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <DueChip insight={insight} onPress={startEdit} />
          {insight.assignee ? (
            <Text variant="footnote" color={t.secondary}>
              {insight.assignee}
            </Text>
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

/** Kagitta yazmayan bir hatirlaticiyi elle ekleme: kutu hep acik, yazinca zaman secenekleri gorunur. */
function AddReminder({ noteId }: { noteId: string }) {
  const t = useTheme();
  const [text, setText] = useState('');
  const [due, setDue] = useState<Date | null>(null);
  const [focused, setFocused] = useState(false);
  const add = async () => {
    if (!text.trim()) return;
    await addManualReminder(noteId, text, due);
    setText('');
    setDue(null);
  };
  const expanded = focused || !!text.trim();
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: expanded ? t.accent : t.border, gap: 10, paddingVertical: 10 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="plus" size={18} color={t.accent} />
        <TextInput
          value={text}
          onChangeText={setText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={() => void add()}
          returnKeyType="done"
          placeholder={tx('Yeni hatırlatıcı ekleyin')}
          placeholderTextColor={t.tertiary}
          accessibilityLabel={tx('Yeni hatırlatıcı')}
          style={[styles.addInput, { color: t.label, fontFamily: font }]}
        />
      </View>
      {expanded && (
        <>
          <WhenPicker value={due} onChange={setDue} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title={tx('Ekle')} small onPress={() => void add()} disabled={!text.trim()} />
            <Button
              title={tx('Vazgeç')}
              small
              kind="plain"
              onPress={() => {
                setText('');
                setDue(null);
              }}
            />
          </View>
        </>
      )}
    </View>
  );
}

function TextTab({ note }: { note: Note }) {
  const t = useTheme();
  const original = note.analysis?.text ?? '';
  // Okunan metin degisince bilesen "key" ile yeniden kurulur (SmartPanel'e bakin).
  const [text, setText] = useState(original);
  const [saving, setSaving] = useState(false);
  const dirty = text !== original;

  if (!note.analysis) {
    return (
      <View style={styles.hint}>
        <Text variant="subhead" color={t.secondary}>
          {tx('Not okunduğunda temiz metin burada görünecek. Yanlış okunan kelimeleri burada düzeltebilirsiniz; Hatt düzeltmelerinizden öğrenir ve el yazınızı her seferinde daha iyi okur.')}
        </Text>
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, padding: 0 }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          scrollEnabled={false}
          style={[styles.textInput, { color: t.label, fontFamily: font }]}
        />
      </View>
      {dirty && (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <Button
            title={tx('Düzeltmeyi kaydet')}
            small
            icon="check"
            loading={saving}
            onPress={async () => {
              setSaving(true);
              try {
                await learnFromEdit(note.id, text);
              } catch (e) {
                notify(tx('Düzeltme kaydedilemedi'), friendlyMessage(e));
              } finally {
                setSaving(false);
              }
            }}
          />
          <Button title={tx('Vazgeç')} small kind="plain" onPress={() => setText(original)} />
        </View>
      )}
      {note.analysis.uncertain.length > 0 && (
        <View style={{ marginTop: 16 }}>
          <Text variant="footnote" color={t.secondary} style={{ marginBottom: 6 }}>
            {tx('EMİN OLUNAMAYAN KELİMELER')}
          </Text>
          <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
            {note.analysis.uncertain.map((u, i) => (
              <Text key={i} variant="subhead" style={{ marginVertical: 2 }}>
                <Text variant="subhead" style={{ fontWeight: '600' }}>
                  {u.read}
                </Text>
                {u.alternatives.length ? <Text variant="subhead" color={t.secondary}>{tx('  ya da  {0}', u.alternatives.join(', '))}</Text> : null}
              </Text>
            ))}
          </View>
        </View>
      )}
      <Text variant="footnote" color={t.secondary} style={{ marginTop: 14 }}>
        {tx('Düzelttiğiniz kelimeler isim ve terim listenize eklenir ve sonraki okumalarda kullanılır.')}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sampleNote: { borderRadius: 10, padding: 12, marginBottom: 16 },
  panel: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 },
  scroll: { padding: 14, paddingBottom: 60 },
  hint: { padding: 18 },
  card: { borderRadius: 10, padding: 14, borderWidth: StyleSheet.hairlineWidth },
  freshTag: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, marginBottom: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, flexWrap: 'wrap' },
  editInput: { borderWidth: 1.5, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 16, minHeight: 64, textAlignVertical: 'top' },
  bulletRow: { flexDirection: 'row', gap: 8, paddingVertical: 4, alignItems: 'flex-start' },
  kind: { fontWeight: '700', marginTop: 2, width: 58 },
  taskRow: { flexDirection: 'row', gap: 10, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'flex-start' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  reportBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 10, marginTop: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  doneToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 4, alignSelf: 'flex-start' },
  dueChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  addInput: { flex: 1, minWidth: 0, fontSize: 16, paddingVertical: 6, outlineStyle: 'none' } as object,
  taskInput: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15, minHeight: 40, marginBottom: 8, outlineStyle: 'none' } as object,
  textInput: { fontSize: 16, lineHeight: 24, padding: 14, minHeight: 240, textAlignVertical: 'top', outlineStyle: 'none' } as object,
});
