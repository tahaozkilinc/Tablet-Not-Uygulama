/**
 * Uygulama ici onay penceresi: karartilmis zemin uzerinde sade bir kart,
 * baslik, aciklama ve sagda dugmeler (Chrome'un pencereleri gibi).
 * Esc ve zemine dokunma "Vazgec" sayilir.
 */
import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { useAndroidBack } from '@/lib/back';
import { closeDialog, useDialog } from '@/lib/dialog';

import { radius, useTheme } from './theme';
import { Button, Text } from './ui';

export function DialogHost() {
  const t = useTheme();
  const d = useDialog();

  // Android geri tusu: diyalog acikken once diyalogu kapatir (Vazgec), ekrani kapatmaz.
  useAndroidBack(() => {
    closeDialog(false);
    return true;
  }, !!d);

  useEffect(() => {
    if (!d || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDialog(false);
      if (e.key === 'Enter') closeDialog(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [d]);

  if (!d) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.wrap]} accessibilityViewIsModal>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.32)' }]} onPress={() => closeDialog(false)} accessibilityLabel={d.cancelLabel ?? d.okLabel} />
      <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, shadowColor: '#000' }]} accessibilityRole="alert">
        <Text variant="headline" style={{ fontSize: 17 }}>
          {d.title}
        </Text>
        {d.message ? (
          <Text variant="subhead" color={t.secondary} style={{ marginTop: 8, lineHeight: 20 }}>
            {d.message}
          </Text>
        ) : null}
        <View style={styles.buttons}>
          {d.cancelLabel ? <Button title={d.cancelLabel} kind="plain" small onPress={() => closeDialog(false)} /> : null}
          <Button
            title={d.okLabel}
            small
            kind={d.destructive ? 'danger' : 'filled'}
            onPress={() => closeDialog(true)}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { zIndex: 1000, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 22,
    shadowOpacity: 0.18,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 20 },
});
