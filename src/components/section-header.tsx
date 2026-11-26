import { Platform, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import { minTouchTarget, spacing } from '@/theme';

type SectionHeaderProps = {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function SectionHeader({ title, actionLabel = 'See all', onAction }: SectionHeaderProps) {
  return (
    <View style={styles.row}>
      <AppText variant="headlineMedium" accessibilityRole="header">
        {title}
      </AppText>
      {onAction ? (
        <PressableFeedback
          onPress={onAction}
          accessibilityRole="link"
          accessibilityLabel={`${actionLabel} ${title}`}
          hitSlop={spacing.sm}
          style={styles.action}>
          <AppText variant="bodyMedium" color="link">
            {actionLabel}
          </AppText>
        </PressableFeedback>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  action: {
    minHeight: Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android }),
    justifyContent: 'center',
    paddingLeft: spacing.md,
  },
});
