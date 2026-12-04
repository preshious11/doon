import type { ImageSource } from 'expo-image';
import { Children, Fragment, type ReactNode } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { iconSize, radius, spacing, touchTarget } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

export function SettingsSection({ title, children }: { title?: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      {title ? (
        <AppText variant="bodyMedium" color="textTertiary" accessibilityRole="header">
          {title}
        </AppText>
      ) : null}
      <SettingsCard>{children}</SettingsCard>
    </View>
  );
}

export function SettingsCard({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const items = Children.toArray(children);
  return (
    <View style={styles.card}>
      {items.map((child, index) => (
        <Fragment key={index}>
          {index > 0 ? <View style={styles.divider} /> : null}
          {child}
        </Fragment>
      ))}
    </View>
  );
}

type SettingsRowProps = {
  label: string;
  icon: ImageSource | number;
  value?: string;
  /** A wrapping line under the row, for text that does not fit beside the label (for example a result with its sample size). */
  note?: string;
  onPress: () => void;
  chevron?: boolean;
  destructive?: boolean;
};

export function SettingsRow({ label, icon, value, note, onPress, chevron = true, destructive = false }: SettingsRowProps) {
  const styles = useStyles();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={[label, value, note].filter(Boolean).join(', ')}
      onPress={onPress}
      style={note ? styles.rowNote : styles.row}>
      <View style={note ? styles.rowTop : styles.rowInner}>
      <View style={styles.label}>
        <Icon source={icon} size={iconSize.lg} color={destructive ? 'negativeText' : 'textSecondary'} />
        <AppText variant="bodyMedium" color={destructive ? 'negativeText' : 'textPrimary'} numberOfLines={1} style={styles.text}>
          {label}
        </AppText>
      </View>
      <View style={styles.value}>
        {value ? (
          <AppText variant="footnote" color="textSecondary" numberOfLines={1} style={styles.valueText}>
            {value}
          </AppText>
        ) : null}
        {chevron ? <Icon source={require('@/assets/icons/chevron-right.svg')} size={iconSize.xs} color="textTertiary" /> : null}
      </View>
      </View>
      {note ? (
        <AppText variant="caption" color="textTertiary">
          {note}
        </AppText>
      ) : null}
    </PressableFeedback>
  );
}

type SettingsSwitchRowProps = {
  label: string;
  icon: ImageSource | number;
  value: boolean;
  onChange: (value: boolean) => void;
};

export function SettingsSwitchRow({ label, icon, value, onChange }: SettingsSwitchRowProps) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View style={styles.label}>
        <Icon source={icon} size={iconSize.lg} color="textSecondary" />
        <AppText variant="bodyMedium" numberOfLines={1} style={styles.text}>
          {label}
        </AppText>
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colors.switchTrackOff, true: colors.positive }}
        thumbColor={colors.switchThumb}
        ios_backgroundColor={colors.switchTrackOff}
      />
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  section: { gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.lg,
    minHeight: touchTarget,
  },
  rowNote: { gap: spacing.sm, paddingVertical: spacing.lg, minHeight: touchTarget },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  rowInner: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  label: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexShrink: 1 },
  text: { flexShrink: 1 },
  value: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  valueText: { flexShrink: 1 },
}));
