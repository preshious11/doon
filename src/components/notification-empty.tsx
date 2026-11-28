import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { badgeSize, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { useCopy } from '@/lib/copy';

export function NotificationEmpty() {
  const t = useCopy();
  const styles = useStyles();
  return (
    <View style={styles.wrap} accessibilityLiveRegion="polite">
      <View style={styles.icon}>
        <Icon source={require('@/assets/icons/notification-empty.svg')} size={badgeSize.glyph} color="textSecondary" />
      </View>
      <AppText variant="headline" style={styles.center}>
        {t('notifications.empty.title')}
      </AppText>
      <AppText variant="subheadMedium" color="textSecondary" style={styles.center}>
        {t('notifications.empty.body')}
      </AppText>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  wrap: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xxxl, paddingHorizontal: spacing.xxl },
  icon: {
    width: badgeSize.hero,
    height: badgeSize.hero,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { textAlign: 'center' },
}));
