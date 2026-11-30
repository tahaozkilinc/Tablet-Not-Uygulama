/**
 * Hatt'ın kendi takvimi: notlardan cikan gorevler son tarihlerine gore,
 * toplanti notlari alindiklari gune gore gorunur. Hatirlatmalari Hatt kendisi
 * kurar; her ogede hangi toplantiya istinaden oldugu yazar.
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { setInsightDue, toggleInsightDone } from '@/ai';
import { Header } from '@/components/Header';
import { Icon } from '@/components/Icon';
import { useTheme } from '@/components/theme';
import { Button, IconButton, Text } from '@/components/ui';
import { type AgendaEntry, buildAgenda, relatedLabel } from '@/lib/agenda';
import { dayKey, days, formatDayMonth, formatTime, monthGrid, months, quickDueOptions, weekdaysShort } from '@/lib/dates';
import { loadAllNotes, useNoteList } from '@/lib/notes';
import type { Note } from '@/lib/types';
import { getLang, tx } from '@/i18n';
import { goBack } from '@/lib/nav';
import { membersOnly } from '@/components/MembersOnly';

function CalendarScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const metas = useNoteList();
  const [notes, setNotes] = useState<Note[]>([]);
  const [version, setVersion] = useState(0);
  const [today] = useState(() => new Date());
  const [selected, setSelected] = useState(() => dayKey(new Date()));
  const [month, setMonth] = useState(() => ({ y: new Date().getFullYear(), m: new Date().getMonth() }));

  useEffect(() => {
    void loadAllNotes().then(setNotes);
  }, [metas, version]);

  const agenda = useMemo(() => buildAgenda(notes, today), [notes, today]);
  const grid = useMemo(() => monthGrid(month.y, month.m), [month]);
  const todayKey = dayKey(today);
  const wide = width >= 900;

  const refresh = () => setVersion((v) => v + 1);
  const shiftMonth = (delta: number) =>
    setMonth(({ y, m }) => {
      const d = new Date(y, m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  const goToday = () => {
    setSelected(todayKey);
    setMonth({ y: today.getFullYear(), m: today.getMonth() });
  };

  const selDate = useMemo(() => {
    const [y, m, d] = selected.split('-').map(Number);
    return new Date(y, m - 1, d);
  }, [selected]);
  const dayTasks = agenda.tasksByDay.get(selected) ?? [];
  const dayNotes = agenda.notesByDay.get(selected) ?? [];
  const showOverdue = selected === todayKey && agenda.overdue.some((e) => dayKey(e.due!) !== todayKey);

  const monthView = (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }, wide && { width: 400 }]}>
      <View style={styles.monthHead}>
        <Text variant="headline">
          {months()[month.m]} {month.y}
        </Text>
        <View style={{ flexDirection: 'row' }}>
          <IconButton name="chevronLeft" label={tx('Önceki ay')} onPress={() => shiftMonth(-1)} color={t.accent} />
          <IconButton name="chevronRight" label={tx('Sonraki ay')} onPress={() => shiftMonth(1)} color={t.accent} />
        </View>
      </View>
      <View style={styles.week}>
        {weekdaysShort().map((d) => (
          <Text key={d} variant="caption" color={t.secondary} style={styles.weekday}>
            {d}
          </Text>
        ))}
      </View>
      <View style={styles.grid}>
        {grid.map((d) => {
          const k = dayKey(d);
          const inMonth = d.getMonth() === month.m;
          const isSel = k === selected;
          const isToday = k === todayKey;
          const tasks = agenda.tasksByDay.get(k) ?? [];
          const hasOpen = tasks.some((e) => e.insight.status !== 'done');
          const hasNotes = (agenda.notesByDay.get(k) ?? []).length > 0;
          return (
            <Pressable key={k} onPress={() => setSelected(k)} style={styles.day} accessibilityLabel={formatDayMonth(d)}>
              <View
                style={[
                  styles.dayNum,
                  isToday && !isSel && { borderColor: t.accent },
                  isSel && { backgroundColor: isToday ? t.accent : t.ink, borderColor: 'transparent' },
                ]}>
                <Text
                  variant="callout"
                  color={isSel ? t.onInk : isToday ? t.accent : inMonth ? t.label : t.tertiary}
                  style={(isSel || isToday) && { fontWeight: '600' }}>
                  {d.getDate()}
                </Text>
              </View>
              <View style={styles.dots}>
                {hasOpen && <View style={[styles.dot, { backgroundColor: t.accent }]} />}
                {hasNotes && <View style={[styles.dot, { backgroundColor: t.tertiary }]} />}
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.legend}>
        <View style={[styles.dot, { backgroundColor: t.accent }]} />
        <Text variant="caption" color={t.secondary}>
          {tx('Görev')}
        </Text>
        <View style={[styles.dot, { backgroundColor: t.tertiary, marginLeft: 12 }]} />
        <Text variant="caption" color={t.secondary}>
          {tx('Toplantı notu')}
        </Text>
      </View>
    </View>
  );

  const dayView = (
    <View style={{ flex: 1, gap: 18 }}>
      <Text variant="title">
        {getLang() === 'en' ? `${days()[selDate.getDay()]}, ${formatDayMonth(selDate)}` : `${formatDayMonth(selDate)} ${days()[selDate.getDay()]}`}
      </Text>

      {showOverdue && (
        <Block title={tx('Gecikmiş')} color={t.danger}>
          {agenda.overdue
            .filter((e) => dayKey(e.due!) !== todayKey)
            .map((e, i, arr) => (
              <TaskItem key={e.insight.id} entry={e} last={i === arr.length - 1} showDate onChange={refresh} />
            ))}
        </Block>
      )}

      <Block title={tx('Görevler')}>
        {dayTasks.length === 0 ? (
          <Text variant="subhead" color={t.secondary} style={styles.empty}>
            {tx('Bu gün için görev yok.')}
          </Text>
        ) : (
          dayTasks.map((e, i) => <TaskItem key={e.insight.id} entry={e} last={i === dayTasks.length - 1} onChange={refresh} />)
        )}
      </Block>

      {dayNotes.length > 0 && (
        <Block title={tx('Bu günün notları')}>
          {dayNotes.map((n, i) => (
            <Pressable
              key={n.id}
              onPress={() => router.push({ pathname: '/note/[id]', params: { id: n.id } })}
              style={[styles.row, { alignItems: 'flex-start' }, i < dayNotes.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.separator }]}>
              <Icon name="doc" size={20} color={t.secondary} />
              <View style={{ flex: 1 }}>
                <Text variant="headline">{n.title}</Text>
                <Text variant="footnote" color={t.secondary}>
                  {formatTime(new Date(n.meeting?.start ?? n.createdAt))}
                  {n.meeting?.attendees.length ? `  ·  ${n.meeting.attendees.slice(0, 3).join(', ')}` : ''}
                  {noteCounts(n)}
                </Text>
                {/* Toplantinin ozeti: notu acmadan ne konusuldugu gorulur. */}
                <Text variant="subhead" color={n.analysis ? t.label : t.secondary} style={{ marginTop: 4 }} numberOfLines={4}>
                  {noteSummary(n)}
                </Text>
              </View>
              <Icon name="chevronRight" size={16} color={t.tertiary} />
            </Pressable>
          ))}
        </Block>
      )}

      {agenda.undated.length > 0 && (
        <Block title={tx('Tarihsiz görevler')} footer={tx('Tarih verdiğiniz görev takvime düşer ve Hatt zamanı gelince hatırlatır.')}>
          {agenda.undated.map((e, i) => (
            <TaskItem key={e.insight.id} entry={e} last={i === agenda.undated.length - 1} onChange={refresh} />
          ))}
        </Block>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header
        title={tx('Takvim')}
        onBack={() => goBack()}
        maxWidth={1100}
        right={selected !== todayKey || month.m !== today.getMonth() ? <Button title={tx('Bugün')} small kind="plain" onPress={goToday} /> : null}
      />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 30 }]}>
        <View style={wide ? styles.columns : { gap: 18 }}>
          {monthView}
          {dayView}
        </View>
      </ScrollView>
    </View>
  );
}

/** Takvimde notun altinda gosterilen ozet (okunmadiysa kisa bilgi). */
function noteSummary(n: Note): string {
  if (!n.analysis) return n.strokes.length ? tx('Henüz okunmadı.') : tx('Boş not.');
  if (n.analysis.summary) return n.analysis.summary;
  return n.analysis.text.split('\n').filter(Boolean).slice(0, 3).join(' · ');
}

function noteCounts(n: Note): string {
  const q = n.insights.filter((i) => i.kind === 'question' || i.kind === 'research').length;
  const tk = n.insights.filter((i) => i.kind === 'task' || i.kind === 'reminder').length;
  const d = n.insights.filter((i) => i.kind === 'decision').length;
  const parts = [q && tx('{0} soru', q), tk && tx('{0} görev', tk), d && tx('{0} karar', d)].filter(Boolean);
  return parts.length ? `  ·  ${parts.join(', ')}` : '';
}

function Block({ title, footer, color, children }: { title: string; footer?: string; color?: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View>
      <Text variant="footnote" color={color ?? t.secondary} style={{ marginLeft: 4, marginBottom: 6, fontWeight: color ? '600' : '400' }}>
        {title.toLocaleUpperCase('tr')}
      </Text>
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, paddingVertical: 2 }]}>{children}</View>
      {footer ? (
        <Text variant="footnote" color={t.secondary} style={{ marginHorizontal: 4, marginTop: 6 }}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

function TaskItem({ entry, last, showDate, onChange }: { entry: AgendaEntry; last: boolean; showDate?: boolean; onChange: () => void }) {
  const t = useTheme();
  const { note, insight, due } = entry;
  const [choosing, setChoosing] = useState(false);
  const done = insight.status === 'done';
  const timeText = due ? (showDate ? `${formatDayMonth(due)} ${formatTime(due)}` : formatTime(due)) : null;
  return (
    <View style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.separator }]}>
      <Pressable
        hitSlop={8}
        accessibilityLabel={done ? tx('Yeniden aç') : tx('Tamamlandı')}
        onPress={async () => {
          await toggleInsightDone(note.id, insight.id);
          onChange();
        }}>
        <Icon name={done ? 'checkCircle' : 'circle'} size={24} color={done ? t.success : t.tertiary} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text variant="body" color={done ? t.secondary : t.label} style={done ? { textDecorationLine: 'line-through' } : undefined}>
          {insight.text}
        </Text>
        <Text variant="footnote" color={t.secondary} style={{ marginTop: 2 }}>
          {[timeText, insight.assignee ? tx('Sorumlu: {0}', insight.assignee) : null].filter(Boolean).join('  ·  ')}
        </Text>
        <Pressable onPress={() => router.push({ pathname: '/note/[id]', params: { id: note.id } })} hitSlop={4}>
          <Text variant="footnote" color={t.accent} style={{ marginTop: 2 }} numberOfLines={1}>
            {relatedLabel(note)}
          </Text>
        </Pressable>
        {choosing && (
          <View style={styles.chips}>
            {quickDueOptions().map((o) => (
              <Pressable
                key={o.label}
                onPress={async () => {
                  setChoosing(false);
                  await setInsightDue(note.id, insight.id, o.date);
                  onChange();
                }}
                style={[styles.chip, { backgroundColor: t.accentSoft }]}>
                <Text variant="footnote" color={t.accent} style={{ fontWeight: '600' }}>
                  {o.label}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      {!done && (
        <IconButton
          name={due ? 'bell' : 'calendar'}
          label={due ? tx('Hatırlatma zamanını değiştir') : tx('Tarih ver')}
          size={18}
          color={insight.notificationId || !due ? t.accent : t.tertiary}
          onPress={() => setChoosing((c) => !c)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, maxWidth: 1100, width: '100%', alignSelf: 'center' },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  card: { borderRadius: 10, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  monthHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 16, paddingRight: 4, paddingTop: 8 },
  week: { flexDirection: 'row', paddingHorizontal: 8, marginTop: 4 },
  weekday: { flex: 1, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8, paddingBottom: 6 },
  day: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 4 },
  dayNum: { width: 34, height: 34, borderRadius: 8, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', gap: 3, height: 6, marginTop: 2 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 16, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  empty: { padding: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
});

// Misafir bu ekrani acamaz (bkz. MembersOnly).
export default membersOnly(CalendarScreen);
