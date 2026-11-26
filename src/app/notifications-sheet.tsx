import { useEffect, useState } from 'react';
import { Linking } from 'react-native';

import { AppText } from '@/components/app-text';
import { SheetFrame, SheetGroup, SheetSwitchRow } from '@/components/sheet-parts';
import { TextLink } from '@/components/text-link';
import { getNotificationPermission, type PermissionState } from '@/lib/notifications';
import { useSetup } from '@/state/setup-context';

export default function NotificationsSheet() {
  const { notifications, setNotification } = useSetup();
  const [permission, setPermission] = useState<PermissionState>('granted');

  useEffect(() => {
    getNotificationPermission().then(setPermission).catch(() => undefined);
  }, []);

  return (
    <SheetFrame title="Notifications">
      {permission === 'denied' ? (
        <SheetGroup>
          <AppText variant="footnote" color="textSecondary">
            Notifications are turned off in your device settings. Enable them to receive watchlist signals and alerts.
          </AppText>
          <TextLink label="Open device settings" onPress={() => Linking.openSettings().catch(() => undefined)} />
        </SheetGroup>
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
    </SheetFrame>
  );
}
