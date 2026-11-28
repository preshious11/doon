import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { SheetButton, SheetFrame, SheetGroup, SheetSwitchRow } from '@/components/sheet-parts';
import {
  getNotificationPermission,
  openNotificationSettings,
  registerPushToken,
  requestNotificationPermission,
  type PermissionState,
} from '@/lib/notifications';
import { useAuth } from '@/state/auth-context';
import { useSetup } from '@/state/setup-context';
import { iconSize, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export default function NotificationsSheet() {
  const styles = useStyles();
  const { session } = useAuth();
  const { notifications, setNotification } = useSetup();
  const userId = session?.user.id;
  const [permission, setPermission] = useState<PermissionState>('granted');

  useEffect(() => {
    let cancelled = false;
    const check = () => {
      getNotificationPermission()
        .then((state) => {
          if (cancelled) return;
          setPermission(state);
          if (state === 'granted' && userId) registerPushToken(userId);
        })
        .catch(() => undefined);
    };
    check();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [userId]);

  const enableNotifications = async () => {
    const state = await requestNotificationPermission(userId);
    setPermission(state);
  };

  return (
    <SheetFrame title="Notifications" subtitle="Choose which updates trigger a push notification.">
      {permission === 'denied' ? (
        <SheetGroup>
          <View style={styles.noticeRow}>
            <Icon source={require('@/assets/icons/bell.svg')} size={iconSize.lg} color="warning" />
            <View style={styles.noticeText}>
              <AppText variant="bodyMedium">Notifications are off</AppText>
              <AppText variant="caption" color="sheetSubtitle">
                Turn them on in Settings to receive watchlist signals and market alerts.
              </AppText>
            </View>
          </View>
          <PressableFeedback
            accessibilityRole="button"
            accessibilityLabel="Open device settings"
            onPress={() => openNotificationSettings()}
            style={styles.actionRow}>
            <AppText variant="bodyMedium" color="link">
              Open Settings
            </AppText>
            <Icon source={require('@/assets/icons/chevron-right.svg')} size={iconSize.md} color="link" />
          </PressableFeedback>
        </SheetGroup>
      ) : permission === 'undetermined' ? (
        <SheetButton
          label="Enable push notifications"
          icon={require('@/assets/icons/bell.svg')}
          tone="primary"
          onPress={enableNotifications}
        />
      ) : null}

      <SheetGroup>
        <SheetSwitchRow
          label="New signals"
          caption="When a vetted setup is published"
          icon={require('@/assets/icons/zap.svg')}
          value={notifications.signals}
          onChange={(value) => setNotification('signals', value)}
        />
        <SheetSwitchRow
          label="Signal updates"
          caption="Target hit or stop loss reached"
          icon={require('@/assets/icons/refresh.svg')}
          value={notifications.updates}
          onChange={(value) => setNotification('updates', value)}
        />
        <SheetSwitchRow
          label="Market alerts"
          caption="Big moves in the markets you trade"
          icon={require('@/assets/icons/bell-sheet.svg')}
          value={notifications.alerts}
          onChange={(value) => setNotification('alerts', value)}
        />
      </SheetGroup>

      <AppText variant="caption" color="sheetSubtitle" style={styles.footnote}>
        Signal pushes apply to assets on your watchlist. Market alerts follow your selected markets.
      </AppText>
    </SheetFrame>
  );
}

const useStyles = createStyles(() => ({
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    // paddingVertical: spacing.md,
  },
  noticeText: {
    flex: 1,
    gap: 2,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: touchTarget,
    paddingVertical: spacing.sm,
  },
  footnote: {
    paddingHorizontal: spacing.xs,
  },
}));
