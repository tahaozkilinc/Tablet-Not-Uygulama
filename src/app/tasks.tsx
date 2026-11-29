/** Tum notlardaki gorevler tek listede: gecikmis, bugun, yaklasan, tarihsiz. */
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { patchInsight } from '@/ai';
import { Header } from '@/components/Header';
import { Icon } from '@/components/Icon';
import { useTheme } from '@/components/theme';
import { EmptyState, Segmented, Text } from '@/components/ui';
import { formatRelative, parseIso } from '@/lib/dates';
import { isActionable, isAnswerable } from '@/lib/insights';
import { flushNote, loadAllNotes, useNoteList } from '@/lib/notes';
import { cancelReminder } from '@/lib/reminders';
import type { Insight, Note } from '@/lib/types';

type Entry = { note: Note; insight: Insight; due: Date | null };

export default function TasksScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const metas = useNoteList();
  const [notes, setNotes] = useState<Note[]>([]);
  const [tab, setTab] = useState<'tasks' | 'questions'>('tasks');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    void loadAllNotes().then(setNotes);
  }, [metas, version]);

  const entries = useMemo(() => {
    const out: Entry[] = [];
    for (const n of notes) for (const i of n.insights) out.push({ note: n, insight: i, due: parseIso(i.due) });
    return out;
  }, [notes]);

  const groups = useMemo(() => {
    const now = new Date();
    const endToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).getTime();
    const tasks = entries.filter((e) => isActionable(e.insight));
    const open = tasks.filter((e) => e.insight.status !== 'done');
    const byDue = (a: Entry, b: Entry) => (a.due?.getTime() ?? 0) - (b.due?.getTime() ?? 0);
    return [
      { title: 'Gecikmiş', items: open.filter((e) => e.due && e.due.getTime() < now.getTime()).sort(byDue), color: t.danger },
      { title: 'Bugün', items: open.filter((e) => e.due && e.due.getTime() >= now.getTime() && e.due.getTime() <= endToday).sort(byDue), color: t.accent },
      { title: 'Yaklaşan', items: open.filter((e) => e.due && e.due.getTime() > endToday).sort(byDue), color: t.label },
      { title: 'Tarihsiz', items: open.filter((e) => !e.due), color: t.label },
      { title: 'Tamamlanan', items: tasks.filter((e) => e.insight.status === 'done').slice(0, 30), color: t.secondary },
    ].filter((g) => g.items.length > 0);
  }, [entries, t]);

  const questions = useMemo(
    () => entries.filter((e) => isAnswerable(e.insight)).sort((a, b) => b.insight.createdAt - a.insight.createdAt),
    [entries],
  );

  const toggle = async (e: Entry) => {
    const done = e.insight.status === 'done';
    if (!done) await cancelReminder(e.insight.notificationId);
    patchInsight(e.note.id, e.insight.id, { status: done ? 'open' : 'done', notificationId: done ? e.insight.notificationId : undefined });
    await flushNote(e.note.id);
    setVersion((v) => v + 1);
  };

  const openNote = (id: string) => router.push({ pathname: '/note/[id]', params: { id } });

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Header title="Görevler" onBack={() => router.back()} maxWidth={900} />
      <View style={{ maxWidth: 900, width: '100%', alignSelf: 'center', paddingHorizontal: 16, marginBottom: 10 }}>
        <Segmented
          style={{ maxWidth: 420 }}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'tasks', label: 'Görevler' },
            { value: 'questions', label: 'Sorular' },
          ]}
        />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30, maxWidth: 900, width: '100%', alignSelf: 'center' }}>
        {tab === 'tasks' ? (
          groups.length === 0 ? (
            <EmptyState icon="check" title="Görev yok" message="Notlarınızda yapılacak bir iş yazdığınızda burada listelenir ve son tarihi gelince hatırlatılır." />
          ) : (
            groups.map((g) => (
              <View key={g.title} style={{ marginBottom: 22 }}>
                <Text variant="headline" color={g.color} style={{ marginLeft: 4, marginBottom: 8 }}>
                  {g.title} <Text variant="headline" color={t.tertiary}>{g.items.length}</Text>
                </Text>
                <View style={[styles.card, { backgroundColor: t.surface }]}>
                  {g.items.map((e, i) => (
                    <View key={e.insight.id} style={[styles.row, i < g.items.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.separator }]}>
                      <Pressable onPress={() => toggle(e)} hitSlop={8}>
                        <Icon name={e.insight.status === 'done' ? 'checkCircle' : 'circle'} size={24} color={e.insight.status === 'done' ? t.success : t.tertiary} />
                      </Pressable>
                      <Pressable style={{ flex: 1 }} onPress={() => openNote(e.note.id)}>
                        <Text variant="body" color={e.insight.status === 'done' ? t.secondary : t.label} style={e.insight.status === 'done' ? { textDecorationLine: 'line-through' } : undefined}>
                          {e.insight.text}
                        </Text>
                        <Text variant="footnote" color={t.secondary} style={{ marginTop: 2 }}>
                          {[e.due ? formatRelative(e.due) : null, e.insight.assignee, e.note.title].filter(Boolean).join('  ·  ')}
                        </Text>
                      </Pressable>
                      {e.insight.notificationId ? <Icon name="bell" size={16} color={t.tertiary} /> : null}
                    </View>
                  ))}
                </View>
              </View>
            ))
          )
        ) : questions.length === 0 ? (
          <EmptyState icon="question" title="Soru yok" message={'Notunuza "KDV ne demek?" gibi soru işaretli bir satır yazdığınızda cevabıyla birlikte burada görünür.'} />
        ) : (
          questions.map((e) => (
            <Pressable key={e.insight.id} onPress={() => openNote(e.note.id)} style={[styles.card, styles.qCard, { backgroundColor: t.surface }]}>
              <Text variant="headline">{e.insight.text}</Text>
              <Text variant="subhead" color={e.insight.status === 'answered' ? t.label : t.secondary} style={{ marginTop: 6 }} numberOfLines={6}>
                {e.insight.status === 'answered' ? e.insight.answer : e.insight.status === 'answering' ? 'Araştırılıyor...' : 'Henüz cevaplanmadı'}
              </Text>
              <Text variant="footnote" color={t.tertiary} style={{ marginTop: 8 }}>
                {e.note.title}
              </Text>
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, overflow: 'hidden' },
  qCard: { padding: 16, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
});
