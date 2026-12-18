/** Hatt arayuz yapi taslari: yazi, dugme, liste satiri, bolum, sekme, alan. */
import { type ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  type PressableProps,
  StyleSheet,
  Switch,
  Text as RNText,
  type TextProps,
  type TextStyle,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';

import { Icon, type IconName } from './Icon';
import { bodyFamily, fonts, radius, type as typeScale, useTheme } from './theme';
import { tx } from '../i18n';

type Variant = keyof typeof typeScale;
/** Web'de tarayicinin odak cercevesi yerine kenar rengi kullanilir. */
const noOutline = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as unknown as TextStyle;
const DISPLAY: Variant[] = ['largeTitle', 'title'];

export function Text({ variant = 'body', color, style, ...rest }: TextProps & { variant?: Variant; color?: string }) {
  const t = useTheme();
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  const { fontWeight, ...restStyle } = flat;
  const base = typeScale[variant];
  // Ozel yazi tiplerinde kalinlik, dogru dosyanin secilmesiyle saglanir.
  const family = DISPLAY.includes(variant)
    ? fontWeight === '700' || fontWeight === 'bold'
      ? fonts.displayBold
      : base.fontFamily
    : fontWeight
      ? bodyFamily(fontWeight)
      : base.fontFamily;
  return <RNText {...rest} style={[{ color: color ?? t.label }, base, { fontFamily: family }, restStyle]} />;
}

export function Button({
  title,
  onPress,
  kind = 'filled',
  icon,
  disabled,
  loading,
  style,
  small,
}: {
  title: string;
  onPress?: () => void;
  kind?: 'filled' | 'tinted' | 'plain' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
  small?: boolean;
}) {
  const t = useTheme();
  const bg = kind === 'filled' ? t.ink : 'transparent';
  const border = kind === 'tinted' ? t.border : kind === 'danger' ? t.danger : 'transparent';
  const fg = kind === 'filled' ? t.onInk : kind === 'danger' ? t.danger : kind === 'plain' ? t.accent : t.label;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Icon name={icon} color={fg} size={small ? 17 : 19} />}
          <Text variant={small ? 'subhead' : 'headline'} color={fg} style={{ fontWeight: '600' }}>
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  name,
  onPress,
  active,
  color,
  size = 22,
  label,
  disabled,
  style,
}: {
  name: IconName;
  onPress?: () => void;
  active?: boolean;
  color?: string;
  size?: number;
  label: string;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      style={({ pressed }) => [
        styles.iconButton,
        active && { backgroundColor: t.ink },
        { opacity: disabled ? 0.3 : pressed ? 0.6 : 1 },
        style,
      ]}>
      <Icon name={name} size={size} color={active ? t.onInk : (color ?? t.label)} />
    </Pressable>
  );
}

export function Section({ title, footer, children, style }: { title?: string; footer?: string; children: ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <View style={[{ marginBottom: 26 }, style]}>
      {title && (
        <Text variant="overline" color={t.secondary} style={styles.sectionTitle}>
          {title.toLocaleUpperCase('tr')}
        </Text>
      )}
      <View style={[styles.sectionBody, { backgroundColor: t.surface, borderColor: t.border }]}>
        {/* Son satirin alt cizgisi karta tasmasin diye kirpilir (kosullu satirlarda da). */}
        <View style={{ marginBottom: -StyleSheet.hairlineWidth }}>{children}</View>
      </View>
      {footer && (
        <Text variant="footnote" color={t.secondary} style={styles.sectionFooter}>
          {footer}
        </Text>
      )}
    </View>
  );
}

export function Row({
  title,
  subtitle,
  value,
  icon,
  iconColor,
  onPress,
  chevron,
  switchValue,
  onSwitch,
  last,
  destructive,
  right,
}: {
  title: string;
  subtitle?: string;
  value?: string;
  icon?: IconName;
  iconColor?: string;
  onPress?: PressableProps['onPress'];
  chevron?: boolean;
  switchValue?: boolean;
  onSwitch?: (v: boolean) => void;
  last?: boolean;
  destructive?: boolean;
  right?: ReactNode;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? t.fill : 'transparent' }]}>
      {icon && (
        <View style={styles.rowIcon}>
          <Icon name={icon} size={20} color={iconColor ?? t.label} />
        </View>
      )}
      <View style={[styles.rowMain, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.separator }]}>
        <View style={{ flex: 1, paddingVertical: subtitle ? 10 : 13 }}>
          <Text variant="body" color={destructive ? t.danger : t.label}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="footnote" color={t.secondary} style={{ marginTop: 2 }}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {value ? (
          <Text variant="body" color={t.secondary} numberOfLines={1} style={{ maxWidth: 220 }}>
            {value}
          </Text>
        ) : null}
        {right}
        {onSwitch && (
          <Switch
            value={!!switchValue}
            onValueChange={onSwitch}
            trackColor={{ true: t.accent, false: t.surfaceAlt }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={t.surfaceAlt}
            {...(Platform.OS === 'web' ? ({ activeThumbColor: '#FFFFFF' } as object) : {})}
          />
        )}
        {chevron && <Icon name="chevronRight" size={16} color={t.tertiary} />}
      </View>
    </Pressable>
  );
}

export function Field({ label, last, revealable, ...rest }: TextInputProps & { label: string; last?: boolean; revealable?: boolean }) {
  const t = useTheme();
  // Gizli alanlarda (anahtar, sifre) goz dugmesi: istenirse yazilan gorulur.
  const [shown, setShown] = useState(false);
  const input = (
    <TextInput
      placeholderTextColor={t.tertiary}
      autoCapitalize="none"
      autoCorrect={false}
      accessibilityLabel={label}
      {...rest}
      secureTextEntry={revealable ? !shown : rest.secureTextEntry}
      style={[{ fontFamily: fonts.body, color: t.label, fontSize: 16, paddingVertical: 6 }, noOutline, revealable && { flex: 1 }, rest.style]}
    />
  );
  return (
    <View style={[styles.field, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.separator }]}>
      <Text variant="footnote" color={t.secondary}>
        {label}
      </Text>
      {revealable ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {input}
          <IconButton name={shown ? 'eyeOff' : 'eye'} label={shown ? tx('Gizle') : tx('Göster')} size={20} color={t.secondary} onPress={() => setShown((v) => !v)} />
        </View>
      ) : (
        input
      )}
    </View>
  );
}

/** Tek basina duran giris alani (giris ekrani gibi formlar icin). */
export function Input({
  label,
  error,
  invalid,
  right,
  onFocus,
  onBlur,
  ...rest
}: TextInputProps & { label: string; error?: string | null; /** Kenar kirmizi olur, alta yazi eklenmez. */ invalid?: boolean; right?: ReactNode }) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: 12 }}>
      <Text variant="footnote" color={t.secondary} style={{ marginBottom: 6 }}>
        {label}
      </Text>
      <TextInput
        placeholderTextColor={t.tertiary}
        autoCorrect={false}
        accessibilityLabel={label}
        {...rest}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          styles.input,
          noOutline,
          { fontFamily: fonts.body, color: t.label, borderColor: error || invalid ? t.danger : focused ? t.ink : t.border, backgroundColor: t.surface },
          right ? { paddingRight: 48 } : null,
          rest.style,
        ]}
      />
      {right ? <View style={styles.inputRight}>{right}</View> : null}
      {error ? (
        <Text variant="caption" color={t.danger} style={{ marginTop: 4 }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Bilgi ya da uyari karti. Hata ekranda duz kirmizi yazi olarak degil, bu
 * kartla gosterilir: ikon, kisa baslik, aciklama ve gerekirse bir eylem.
 */
export function Notice({
  tone = 'info',
  title,
  message,
  action,
  style,
}: {
  tone?: 'info' | 'danger' | 'success';
  title?: string;
  message: string;
  action?: { label: string; onPress: () => void };
  style?: ViewStyle;
}) {
  const t = useTheme();
  const color = tone === 'danger' ? t.danger : tone === 'success' ? t.success : t.accent;
  const bg = tone === 'danger' ? t.dangerSoft : tone === 'success' ? 'rgba(42,117,73,0.10)' : t.accentSoft;
  return (
    <View
      style={[styles.notice, { backgroundColor: bg, borderColor: color }, style]}
      accessibilityRole={tone === 'danger' ? 'alert' : undefined}
      accessibilityLiveRegion="polite">
      <Icon name={tone === 'danger' ? 'alert' : tone === 'success' ? 'checkCircle' : 'info'} size={20} color={color} />
      <View style={{ flex: 1, gap: 2 }}>
        {title ? (
          <Text variant="subhead" style={{ fontWeight: '600' }}>
            {title}
          </Text>
        ) : null}
        <Text variant="footnote" color={title ? t.secondary : t.label}>
          {message}
        </Text>
        {action ? (
          <Text variant="footnote" color={t.accent} style={{ fontWeight: '600', marginTop: 4, alignSelf: 'flex-start' }} onPress={action.onPress} accessibilityRole="button">
            {action.label}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Alt cizgili sekmeler (secenekler arasinda gecis). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  style?: ViewStyle;
}) {
  const t = useTheme();
  return (
    <View style={[styles.tabs, { borderBottomColor: t.separator }, style]} accessibilityRole="tablist">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(o.value)}
            style={[styles.tab, { borderBottomColor: active ? t.accent : 'transparent' }]}>
            <Text variant="subhead" color={active ? t.label : t.secondary} style={{ fontWeight: active ? '600' : '400' }} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Pill({ label, color, bg }: { label: string; color: string; bg: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text variant="caption" color={color} style={{ fontWeight: '600' }}>
        {label}
      </Text>
    </View>
  );
}

export function EmptyState({ icon, title, message, action }: { icon: IconName; title: string; message: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={40} color={t.tertiary} strokeWidth={1.4} />
      <Text variant="title" style={{ marginTop: 14, textAlign: 'center' }}>
        {title}
      </Text>
      <Text variant="callout" color={t.secondary} style={{ marginTop: 6, textAlign: 'center', maxWidth: 420 }}>
        {message}
      </Text>
      {action ? <View style={{ marginTop: 20 }}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  // Dokunma alani en az 44 px (Apple ve Google'in onerdigi alt sinir).
  buttonSmall: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.sm + 2, gap: 6 },
  iconButton: { width: 44, height: 44, borderRadius: radius.sm + 2, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { marginLeft: 2, marginBottom: 8 },
  sectionFooter: { marginHorizontal: 2, marginTop: 8 },
  sectionBody: { borderRadius: radius.md, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16 },
  rowIcon: { width: 24, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 14, minHeight: 46 },
  field: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  inputRight: { position: 'absolute', right: 2, top: 24, height: 48, justifyContent: 'center' },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, gap: 18 },
  tab: { minHeight: 44, minWidth: 44, paddingHorizontal: 4, justifyContent: 'center', alignItems: 'center', borderBottomWidth: 2, marginBottom: -StyleSheet.hairlineWidth },
  pill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 4, alignSelf: 'flex-start' },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 40, flex: 1 },
});
