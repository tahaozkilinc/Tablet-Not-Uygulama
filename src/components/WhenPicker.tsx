/**
 * "Ne zaman hatirlatilsin?" secici. Once hazir secenekler (Bugun 17:00, Yarin
 * 09:00, Cuma, Gelecek hafta) gorunur; "Kendin sec" ile ay takvimi, saat ve
 * dakika kutucuklari acilir. Klavye ya da sistem penceresi gerekmez; kalemle ve
 * parmakla kolay secilir. Gecmis gunler ve saatler secilemez.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { tx } from '@/i18n';
import { atDayTime, defaultCustomDue, formatDate, formatRelative, futureAt, hourLabel, MINUTE_STEPS, months, monthWeeks, quickDueOptions, sameDay, weekdaysShort } from '@/lib/dates';

import { Icon } from './Icon';
import { useTheme } from './theme';
import { Text } from './ui';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const rows = <T,>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

export function WhenPicker({ value, onChange }: { value: Date | null; onChange: (d: Date | null) => void }) {
  const t = useTheme();
  const [now] = useState(() => new Date());
  const quick = quickDueOptions(now);
  const matchesQuick = !!value && quick.some((o) => o.date.getTime() === value.getTime());
  const [custom, setCustom] = useState(!!value && !matchesQuick);

  const toggleCustom = () => {
    const open = !custom;
    setCustom(open);
    // Acilinca hemen makul bir zaman secili gelir; kullanici gunu ve saati degistirir.
    if (open && !value) onChange(defaultCustomDue(now));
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
        <Chip label={tx('Kendin seç')} active={custom} onPress={toggleCustom} />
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
      {custom && value ? <CustomWhen value={value} now={now} onChange={onChange} /> : null}
    </View>
  );
}

/** Ay takvimi (gun), saat ve dakika: uc dokunusta istenen zaman. */
function CustomWhen({ value, now, onChange }: { value: Date; now: Date; onChange: (d: Date) => void }) {
  const t = useTheme();
  const [view, setView] = useState({ y: value.getFullYear(), m: value.getMonth() });
  const today = atDayTime(now, 0, 0);
  const canPrev = view.y > now.getFullYear() || (view.y === now.getFullYear() && view.m > now.getMonth());
  const shift = (by: number) =>
    setView((v) => {
      const d = new Date(v.y, v.m + by, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  const h = value.getHours();
  const m = value.getMinutes();
  const pick = (day: Date, hour: number, minute: number) => onChange(futureAt(day, hour, minute, now));

  return (
    <View style={[styles.box, { borderColor: t.border, backgroundColor: t.surface }]}>
      <View style={styles.monthHead}>
        <NavButton icon="chevronLeft" label={tx('Önceki ay')} disabled={!canPrev} onPress={() => shift(-1)} />
        <Text variant="subhead" style={{ fontWeight: '600' }}>{`${months()[view.m]} ${view.y}`}</Text>
        <NavButton icon="chevronRight" label={tx('Sonraki ay')} onPress={() => shift(1)} />
      </View>
      <View style={styles.row}>
        {weekdaysShort().map((w) => (
          <Text key={w} variant="caption" color={t.secondary} style={styles.weekday}>
            {w}
          </Text>
        ))}
      </View>
      {monthWeeks(view.y, view.m).map((week) => (
        <View key={week[0].getTime()} style={styles.row}>
          {week.map((d) => {
            if (d.getMonth() !== view.m) return <View key={d.getTime()} style={styles.dayCell} />;
            const past = d.getTime() < today.getTime() || (sameDay(d, now) && atDayTime(d, 23, 55).getTime() <= now.getTime());
            const active = sameDay(d, value);
            const isToday = sameDay(d, now);
            return (
              <Pressable
                key={d.getTime()}
                onPress={() => pick(d, h, m)}
                disabled={past}
                accessibilityRole="button"
                accessibilityLabel={formatDate(d)}
                accessibilityState={{ selected: active, disabled: past }}
                style={styles.dayCell}>
                <View style={[styles.dayDot, active ? { backgroundColor: t.accent } : isToday ? { borderWidth: 1.5, borderColor: t.accent } : null]}>
                  <Text variant="footnote" color={active ? t.onInk : past ? t.tertiary : t.label} style={{ fontWeight: active || isToday ? '700' : '500' }}>
                    {d.getDate()}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}

      <Text variant="footnote" color={t.secondary} style={styles.label}>
        {tx('Saat')}
      </Text>
      {rows(HOURS, 6).map((line) => (
        <View key={line[0]} style={styles.row}>
          {line.map((hour) => (
            <Cell key={hour} label={hourLabel(hour)} a11y={tx('Saat {0}', hourLabel(hour))} active={hour === h} disabled={atDayTime(value, hour, 55).getTime() <= now.getTime()} onPress={() => pick(value, hour, m)} />
          ))}
        </View>
      ))}

      <Text variant="footnote" color={t.secondary} style={styles.label}>
        {tx('Dakika')}
      </Text>
      {rows(MINUTE_STEPS, 6).map((line) => (
        <View key={line[0]} style={styles.row}>
          {line.map((minute) => (
            <Cell key={minute} label={`:${pad(minute)}`} a11y={tx('{0} dakika', minute)} active={minute === m} disabled={atDayTime(value, h, minute).getTime() <= now.getTime()} onPress={() => pick(value, h, minute)} />
          ))}
        </View>
      ))}
    </View>
  );
}

function NavButton({ icon, label, disabled = false, onPress }: { icon: 'chevronLeft' | 'chevronRight'; label: string; disabled?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={6}
      style={[styles.nav, { backgroundColor: t.accentSoft, opacity: disabled ? 0.35 : 1 }]}>
      <Icon name={icon} size={18} color={t.accent} />
    </Pressable>
  );
}

function Cell({ label, a11y, active, disabled, onPress }: { label: string; a11y: string; active: boolean; disabled: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={a11y}
      accessibilityRole="radio"
      accessibilityState={{ checked: active, disabled }}
      aria-checked={active}
      style={[styles.cell, { backgroundColor: active ? t.accent : t.accentSoft, opacity: disabled ? 0.35 : 1 }]}>
      <Text variant="footnote" color={active ? t.onInk : t.accent} style={{ fontWeight: '600' }}>
        {label}
      </Text>
    </Pressable>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      aria-checked={active}
      style={[styles.chip, { backgroundColor: active ? t.accent : t.accentSoft }]}>
      <Text variant="footnote" color={active ? t.onInk : t.accent} style={{ fontWeight: '600' }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, minHeight: 34, justifyContent: 'center' },
  box: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 10, gap: 4 },
  monthHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  nav: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 4 },
  weekday: { flex: 1, textAlign: 'center', paddingVertical: 2 },
  dayCell: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' },
  dayDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  label: { marginTop: 8, marginBottom: 2, fontWeight: '600' },
  cell: { flex: 1, minHeight: 38, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
});
