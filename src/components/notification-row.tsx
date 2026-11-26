import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import type { NotificationItem, NotificationKind } from '@/data/notification-types';
import { badgeSize, iconSize, radius, spacing, type ColorRole } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

const kinds: Record<NotificationKind, { icon: number; tint: ColorRole; glyph: ColorRole }> = {
  signal: { icon: require('@/assets/icons/notification-signal.svg'), tint: 'positiveTint', glyph: 'positive' },
  result: { icon: require('@/assets/icons/notification-result.svg'), tint: 'positiveTint', glyph: 'positive' },
  alert: { icon: require('@/assets/icons/notification-alert.svg'), tint: 'warningTint', glyph: 'warning' },
  stop: { icon: require('@/assets/icons/notification-stop.svg'), tint: 'negativeTint', glyph: 'negative' },
  recap: { icon: require('@/assets/icons/notification-news.svg'), tint: 'brandTint', glyph: 'brandText' },
};

export function NotificationRow({ item }: { item: NotificationItem }) {
  const kind = kinds[item.kind];
  const colors = useColors();
  const styles = useStyles();
  return (
    <View
      accessible
      accessibilityLabel={`${item.unread ? 'Unread. ' : ''}${item.title}. ${item.detail}. ${item.timeLabel}`}
      style={styles.row}>
      <View style={[styles.icon, { backgroundColor: colors[kind.tint] }]}>
        <Icon source={kind.icon} size={iconSize.md} color={kind.glyph} />
      </View>
      <View style={styles.text}>
        <AppText variant="subheadMedium">{item.title}</AppText>
        <AppText variant="footnote" color="textSecondary">
          {item.detail}
        </AppText>
      </View>
      <View style={styles.meta}>
        <AppText variant="caption" color="textTertiary">
          {item.timeLabel}
        </AppText>
        {item.unread ? <Icon source={require('@/assets/icons/notification-unread.svg')} size={badgeSize.dot} color="brandText" /> : null}
      </View>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  icon: {
    width: badgeSize.icon,
    height: badgeSize.icon,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: spacing.xs },
  meta: { alignItems: 'flex-end', gap: spacing.sm },
}));
