/** Sade arayuz yapi taslari: yazi, dugme, liste satiri, bolum, secici. */
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  type PressableProps,
  StyleSheet,
  Switch,
  Text as RNText,
  type TextProps,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';

import { Icon, type IconName } from './Icon';
import { font, type as typeScale, useTheme } from './theme';

type Variant = keyof typeof typeScale;

export function Text({
  variant = 'body',
  color,
  style,
  ...rest
}: TextProps & { variant?: Variant; color?: string }) {
  const t = useTheme();
  return <RNText {...rest} style={[{ fontFamily: font, color: color ?? t.label }, typeScale[variant], style]} />;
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
  const bg =
    kind === 'filled' ? t.accent : kind === 'tinted' ? t.accentSoft : kind === 'danger' ? 'rgba(255,59,48,0.12)' : 'transparent';
  const fg = kind === 'filled' ? '#FFFFFF' : kind === 'danger' ? t.danger : t.accent;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Icon name={icon} color={fg} size={small ? 18 : 20} />}
          <Text variant={small ? 'subhead' : 'headline'} color={fg} style={small ? { fontWeight: '600' } : undefined}>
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
        active && { backgroundColor: t.accentSoft },
        { opacity: disabled ? 0.3 : pressed ? 0.6 : 1 },
        style,
      ]}>
      <Icon name={name} size={size} color={color ?? (active ? t.accent : t.label)} />
    </Pressable>
  );
}

export function Section({
  title,
  footer,
  children,
  style,
}: {
  title?: string;
  footer?: string;
  children: ReactNode;
  style?: ViewStyle;
}) {
  const t = useTheme();
  return (
    <View style={[{ marginBottom: 28 }, style]}>
      {title && (
        <Text variant="footnote" color={t.secondary} style={styles.sectionTitle}>
          {title.toLocaleUpperCase('tr')}
        </Text>
      )}
      <View style={[styles.sectionBody, { backgroundColor: t.surface }]}>{children}</View>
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
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? t.fill : 'transparent' }]}>
      {icon && (
        <View style={[styles.rowIcon, { backgroundColor: iconColor ?? t.accent }]}>
          <Icon name={icon} size={18} color="#FFFFFF" />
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
            trackColor={{ true: t.success, false: t.fill }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={t.fill}
          />
        )}
        {chevron && <Icon name="chevronRight" size={18} color={t.tertiary} />}
      </View>
    </Pressable>
  );
}

export function Field({ label, last, ...rest }: TextInputProps & { label: string; last?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.field, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.separator }]}>
      <Text variant="footnote" color={t.secondary}>
        {label}
      </Text>
      <TextInput
        placeholderTextColor={t.tertiary}
        autoCapitalize="none"
        autoCorrect={false}
        {...rest}
        style={[{ fontFamily: font, color: t.label, fontSize: 17, paddingVertical: 6 }, rest.style]}
      />
    </View>
  );
}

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
    <View style={[styles.segmented, { backgroundColor: t.fill }, style]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[styles.segment, active && { backgroundColor: t.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 }]}>
            <Text variant="subhead" style={{ fontWeight: active ? '600' : '400' }}>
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
      <Icon name={icon} size={44} color={t.tertiary} strokeWidth={1.4} />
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
    paddingHorizontal: 20,
    minHeight: 48,
    borderRadius: 14,
  },
  buttonSmall: { minHeight: 34, paddingHorizontal: 14, borderRadius: 10, gap: 6 },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { marginLeft: 16, marginBottom: 6 },
  sectionFooter: { marginHorizontal: 16, marginTop: 6 },
  sectionBody: { borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16 },
  rowIcon: { width: 30, height: 30, borderRadius: 7, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 14, minHeight: 46 },
  field: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 },
  segmented: { flexDirection: 'row', borderRadius: 9, padding: 2 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 7 },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, alignSelf: 'flex-start' },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 40, flex: 1 },
});
