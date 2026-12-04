/**
 * Hatirlatici listesinin ustunde, yalnizca bir sorun varsa gorunen kisa uyari:
 * - Bildirim izni kapali: hatirlatmalar telefona hic gelmez ("Ac").
 * - Android "Alarmlar ve hatirlaticilar" izni kapali: hatirlatmalar bir saate
 *   kadar gecikebilir ("Izin ver").
 * Sorun yoksa hicbir sey gostermez; kullanici izin verip donunce kendiliginden kaybolur.
 */
import { useEffect, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';

import { tx } from '@/i18n';
import { notificationPermission, requestNotifications } from '@/lib/answerNotify';
import { exactAlarmsAllowed, requestExactAlarms } from '@/lib/reminders';

import { Icon } from './Icon';
import { radius, useTheme } from './theme';
import { Button, Text } from './ui';

type Health = 'ok' | 'off' | 'late';

async function readHealth(): Promise<Health> {
  if (Platform.OS === 'web') return 'ok';
  const perm = await notificationPermission();
  if (perm === 'unsupported') return 'ok';
  if (perm !== 'granted') return 'off';
  return (await exactAlarmsAllowed()) ? 'ok' : 'late';
}

export function ReminderNotice({ hasUpcoming }: { hasUpcoming: boolean }) {
  const t = useTheme();
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    void readHealth().then(setHealth);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void readHealth().then(setHealth);
    });
    return () => sub.remove();
  }, []);

  if (!hasUpcoming || !health || health === 'ok') return null;
  const off = health === 'off';
  const fix = async () => {
    if (off) await requestNotifications();
    else await requestExactAlarms();
    setHealth(await readHealth());
  };
  return (
    <View style={[styles.box, { backgroundColor: off ? t.dangerSoft : t.accentSoft }]} accessibilityRole="alert">
      <Icon name="bell" size={18} color={off ? t.danger : t.accent} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="footnote" style={{ fontWeight: '600' }}>
          {off ? tx('Bildirimler kapalı') : tx('Hatırlatmalar gecikebilir')}
        </Text>
        <Text variant="footnote" color={t.secondary}>
          {off ? tx('Hatırlatmalar telefonunuza gelmez.') : tx('Tam saatinde gelmesi için izin verin.')}
        </Text>
      </View>
      <Button title={off ? tx('Aç') : tx('İzin ver')} small kind="tinted" onPress={() => void fix()} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.md, marginTop: 12 },
});
