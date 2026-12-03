/**
 * "Ne zaman hatirlatilsin?" secici. Once hazir secenekler (Bugun 17:00, Yarin
 * 09:00, Cuma, Gelecek hafta) gorunur; "Baska zaman" ile gun ve saat
 * kutucuklari acilir. Saat ve gun yan yana kaydirilan tek satirlardir; klavye
 * ya da takvim penceresi gerekmez, kalemle ve parmakla kolay secilir.
 */
import { type ComponentRef, useRef, useState } from 'react';
import { type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { tx } from '@/i18n';
import { atDayTime, dayChipLabel, formatRelative, formatTime, quickDueOptions, sameDay, timeSlots, upcomingDays } from '@/lib/dates';

import { useTheme } from './theme';
import { Text } from './ui';

type ScrollRef = ComponentRef<typeof ScrollView>;

export function WhenPicker({ value, onChange }: { value: Date | null; onChange: (d: Date | null) => void }) {
  const t = useTheme();
  const [now] = useState(() => new Date());
  const quick = quickDueOptions(now);
  const matchesQuick = !!value && quick.some((o) => o.date.getTime() === value.getTime());
  const [custom, setCustom] = useState(!!value && !matchesQuick);
  const dayRow = useRef<ScrollRef>(null);
  const timeRow = useRef<ScrollRef>(null);
  // Secili gun ve saat ilk acilista gorunur alana kaydirilir (orn. 15:00 secili
  // bir hatirlatici duzenlenirken saat satiri 07:00'de kalmasin).
  // Yalnizca satir acildiginda bir kez; kullanici dokundukca satir ziplamaz.
  const revealed = useRef(new Set<string>());
  const scrollOnce = (which: 'day' | 'time', row: ScrollRef | null, e: LayoutChangeEvent) => {
    if (revealed.current.has(which)) return;
    revealed.current.add(which);
    row?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - 48), animated: false });
  };
  const onDayLayout = (e: LayoutChangeEvent) => scrollOnce('day', dayRow.current, e);
  const onTimeLayout = (e: LayoutChangeEvent) => scrollOnce('time', timeRow.current, e);

  const pickDay = (day: Date) => {
    const base = value ?? atDayTime(day, 9, 0);
    let next = atDayTime(day, base.getHours(), base.getMinutes());
    // Bugun secildi ve saat gecmisse bir sonraki yarim saate kayar.
    if (next.getTime() <= now.getTime()) {
      const slot = timeSlots().find((s) => atDayTime(day, s.h, s.m).getTime() > now.getTime());
      next = slot ? atDayTime(day, slot.h, slot.m) : atDayTime(day, 23, 30);
    }
    onChange(next);
  };
  const pickTime = (h: number, m: number) => {
    const day = value ?? now;
    const next = atDayTime(day, h, m);
    onChange(next.getTime() > now.getTime() ? next : atDayTime(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1), h, m));
  };

  return (
    <View style={{ gap: 8 }}>
      <Text variant="footnote" color={t.secondary}>
        {value ? tx('Hatırlatma: {0}', formatRelative(value, now)) : tx('Ne zaman hatırlatılsın?')}
      </Text>
      <View style={styles.wrap}>
        {quick.map((o) => (
          <Chip
            key={o.label}
            label={o.label}
            active={!custom && !!value && value.getTime() === o.date.getTime()}
            onPress={() => {
              setCustom(false);
              onChange(o.date);
            }}
          />
        ))}
        <Chip
          label={tx('Başka zaman')}
          active={custom}
          onPress={() => {
            revealed.current.clear();
            setCustom((c) => !c);
          }}
        />
        {value ? (
          <Pressable
            onPress={() => {
              setCustom(false);
              onChange(null);
            }}
            accessibilityRole="button"
            style={[styles.chip, { backgroundColor: t.fill }]}>
            <Text variant="footnote" color={t.secondary} style={{ fontWeight: '600' }}>
              {tx('Tarih yok')}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {custom && (
        <View style={{ gap: 8 }}>
          <ScrollView ref={dayRow} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} keyboardShouldPersistTaps="handled">
            {upcomingDays(21, now).map((d) => {
              const active = !!value && sameDay(value, d);
              return <Chip key={d.getTime()} label={dayChipLabel(d, now)} active={active} onPress={() => pickDay(d)} onLayout={active ? onDayLayout : undefined} />;
            })}
          </ScrollView>
          <ScrollView ref={timeRow} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} keyboardShouldPersistTaps="handled">
            {timeSlots().map(({ h, m }) => {
              const at = atDayTime(value ?? now, h, m);
              const active = !!value && value.getHours() === h && value.getMinutes() === m;
              const past = !!value && sameDay(value, now) && at.getTime() <= now.getTime();
              return (
                <Chip key={`${h}:${m}`} label={formatTime(at)} active={active} onPress={() => pickTime(h, m)} disabled={past} onLayout={active ? onTimeLayout : undefined} />
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

function Chip({
  label,
  active,
  onPress,
  disabled = false,
  onLayout,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  disabled?: boolean;
  onLayout?: (e: LayoutChangeEvent) => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      onLayout={onLayout}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: active, disabled }}
      aria-checked={active}
      style={[styles.chip, { backgroundColor: active ? t.accent : t.accentSoft, opacity: disabled ? 0.35 : 1 }]}>
      <Text variant="footnote" color={active ? t.onInk : t.accent} style={{ fontWeight: '600' }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  row: { flexDirection: 'row', gap: 6, paddingRight: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, minHeight: 34, justifyContent: 'center' },
});
