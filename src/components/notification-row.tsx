import { useAuth } from '@/state/auth-context';
import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { markNotificationRead } from '@/data/notification-read-store';
import type { NotificationItem, NotificationKind } from '@/data/notification-types';
import { badgeSize, iconSize, radius, spacing, type ColorRole } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

const kinds: Record<NotificationKind, { icon: number; tint: ColorRole; glyph: ColorRole }> = {
  // A new setup is not a result yet, so it is neutral. Only target and stop rows carry profit or loss colour.
  buy_signal: { icon: require('@/assets/icons/trend-up.svg'), tint: 'surfaceAlt', glyph: 'textSecondary' },
  sell_signal: { icon: require('@/assets/icons/sort-worst-result.svg'), tint: 'surfaceAlt', glyph: 'textSecondary' },
  target: { icon: require('@/assets/icons/target.svg'), tint: 'positiveTint', glyph: 'positive' },
  stopped: { icon: require('@/assets/icons/notification-stop.svg'), tint: 'negativeTint', glyph: 'negative' },
  expired: { icon: require('@/assets/icons/clock.svg'), tint: 'warningTint', glyph: 'warning' },
  closed: { icon: require('@/assets/icons/circle-check.svg'), tint: 'surfaceAlt', glyph: 'textSecondary' },
  alert: { icon: require('@/assets/icons/notification-alert.svg'), tint: 'warningTint', glyph: 'warning' },
  news: { icon: require('@/assets/icons/notification-news.svg'), tint: 'brandTint', glyph: 'brandText' },
};

export function NotificationRow({ item }: { item: NotificationItem }) {
  const { account } = useAuth();
  const kind = kinds[item.kind];
  const colors = useColors();
  const styles = useStyles();

  const onPress = () => {
    if (item.unread) markNotificationRead(account, item.id);
    if (item.route) {
      router.push({ pathname: item.route.pathname as never, params: item.route.params });
    }
  };

  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${item.unread ? 'Unread. ' : ''}${item.title}. ${item.detail}. ${item.timeLabel}`}
      onPress={onPress}
      style={styles.row}>
      <View style={[styles.icon, { backgroundColor: colors[kind.tint] }]}>
        <Icon source={kind.icon} size={iconSize.md} color={kind.glyph} />
      </View>
      <View style={styles.text}>
        <AppText variant="subheadMedium" numberOfLines={2}>
          {item.title}
        </AppText>
        <AppText variant="footnote" color="textSecondary" numberOfLines={2}>
          {item.detail}
        </AppText>
      </View>
      <View style={styles.meta}>
        <AppText variant="caption" color="textTertiary">
          {item.timeLabel}
        </AppText>
        {item.unread ? <Icon source={require('@/assets/icons/notification-unread.svg')} size={badgeSize.dot} color="brandText" /> : null}
      </View>
    </PressableFeedback>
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
