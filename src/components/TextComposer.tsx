/**
 * Klavyeyle yazi kutusu duzenleyicisi.
 *
 * Yazi sayfada dokunulan yerde canli gorunur; yazma ise tuvalin ustundeki bu
 * kartta, okunakli buyuklukte bir kutuda yapilir (sayfa telefonda kucuk
 * olceklendigi icin sayfanin icinde yazmak zordu). Kartta yazi boyutu, silme ve
 * "Bitti" bulunur. Kutu sayfada parmakla / kalemle surukleyerek tasinir.
 */
import { type ComponentRef, type RefObject, useRef } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { tx } from '@/i18n';

import { fonts, useTheme } from './theme';
import { Button, IconButton, Text } from './ui';

export type TextSizeKey = 'small' | 'medium' | 'large';

export interface TextComposerProps {
  value: string;
  size: TextSizeKey;
  color: string;
  onChange: (text: string) => void;
  onSize: (size: TextSizeKey) => void;
  onDelete: () => void;
  onDone: () => void;
  inputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  /** Sagdaki bosluk (telefonda panelin kenar sekmesi kutunun ustune binmesin). */
  rightInset?: number;
}

export function TextComposer({ value, size, color, onChange, onSize, onDelete, onDone, inputRef, rightInset = 0 }: TextComposerProps) {
  const t = useTheme();
  const sizeLabel = { small: tx('Küçük yazı'), medium: tx('Orta yazı'), large: tx('Büyük yazı') } as const;
  // Var olan bir yazi acilinca imlec sona gelir (eklemek icin); sonra kullanicinin yerlestirdigi yerde kalir.
  const placed = useRef(false);
  const caretToEnd = (target: unknown) => {
    if (placed.current) return;
    placed.current = true;
    const n = value.length;
    if (!n) return;
    if (Platform.OS === 'web') (target as { setSelectionRange?: (a: number, b: number) => void } | null)?.setSelectionRange?.(n, n);
    else (inputRef.current as { setSelection?: (a: number, b: number) => void } | null)?.setSelection?.(n, n);
  };
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderBottomColor: t.separator, paddingRight: 12 + rightInset }]}>
      <View style={styles.inputRow}>
        <View style={[styles.swatch, { backgroundColor: color, borderColor: t.swatchRing }]} />
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChange}
          onFocus={(e) => caretToEnd(e.target)}
          autoFocus
          multiline
          placeholder={tx('Yazın…')}
          placeholderTextColor={t.tertiary}
          accessibilityLabel={tx('Klavyeyle yazı')}
          style={[styles.input, { color: t.label, backgroundColor: t.background, borderColor: t.border, fontFamily: fonts.body }]}
        />
      </View>
      <View style={styles.actions}>
        <View style={styles.sizes} accessibilityRole="radiogroup">
          {(['small', 'medium', 'large'] as const).map((k, i) => {
            const active = size === k;
            return (
              <Pressable
                key={k}
                onPress={() => onSize(k)}
                accessibilityRole="radio"
                accessibilityLabel={sizeLabel[k]}
                accessibilityState={{ selected: active }}
                hitSlop={4}
                style={[styles.sizeBtn, { borderColor: active ? t.accent : t.border, backgroundColor: active ? t.accentSoft : 'transparent' }]}>
                <Text style={{ fontFamily: fonts.medium, fontSize: 12 + i * 4, color: t.label }}>A</Text>
              </Pressable>
            );
          })}
        </View>
        <Text variant="caption" color={t.tertiary} style={styles.hint} numberOfLines={2}>
          {tx('Kutuyu taşımak için sayfada sürükleyin')}
        </Text>
        <IconButton name="trash" label={tx('Yazıyı sil')} color={t.danger} onPress={onDelete} />
        <Button title={tx('Bitti')} small onPress={onDone} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  inputRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, maxWidth: 760, width: '100%', alignSelf: 'center' },
  swatch: { width: 14, height: 14, borderRadius: 7, borderWidth: StyleSheet.hairlineWidth, marginTop: 15 },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 132,
    fontSize: 17,
    lineHeight: 23,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    textAlignVertical: 'top',
  },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 760, width: '100%', alignSelf: 'center' },
  sizes: { flexDirection: 'row', gap: 6 },
  sizeBtn: { width: 40, height: 40, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  hint: { flex: 1 },
});
