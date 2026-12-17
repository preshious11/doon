import { isCurrent } from '@/state/account-scope';
import { router } from 'expo-router';

import { SheetFrame, SheetGroup, SheetSwitchRow } from '@/components/sheet-parts';
import { getPermissionDetails, requestNotificationPermission } from '@/lib/notifications';
import { switchStep } from '@/lib/notification-permission';
import { useAuth } from '@/state/auth-context';
import { useSetup } from '@/state/setup-context';
import type { SaveResult } from '@/data/user-sync';
import { useCopy } from '@/lib/copy';
import { StateMessage } from '@/components/state-message';

export default function NotificationsSheet() {
  const t = useCopy();
  const { account } = useAuth();
  const { notifications, setNotification, setNotifications, loaded, loadFailed } = useSetup();

  // A switch keeps the person's choice either way. If the phone has notifications off, the switch also asks the system (when it
  // still can) or offers Settings (when it cannot). Settings is never opened without this tap.
  const onSwitch = async (apply: () => Promise<SaveResult>) => {
    if ((await apply()).status !== 'success' || !isCurrent(account)) return;
    let step: ReturnType<typeof switchStep>;
    try {
      step = switchStep(await getPermissionDetails());
    } catch {
      return;
    }
    if (!isCurrent(account) || step === 'save') return;
    if (step === 'ask_system') {
      const state = await requestNotificationPermission(account);
      if (state === 'granted') return;
    }
    if (isCurrent(account)) router.push('/notification-settings-sheet');
  };

  if (!loaded || loadFailed) return <SheetFrame title="Notifications">
    {loadFailed ? <StateMessage kind="error" title="Preferences unavailable" body="Go back and try again when your connection returns." />
      : <StateMessage kind="loading" label="Loading preferences" />}
  </SheetFrame>;
  return (
    <SheetFrame title="Notifications" subtitle={t('notifications.sheet.subtitle')}>
      <SheetGroup>
        <SheetSwitchRow
          label={t('notifications.signals.label')}
          caption={t('notifications.signals.caption')}
          icon={require('@/assets/icons/zap.svg')}
          value={notifications.signals}
          onChange={(value) =>
            onSwitch(() => setNotifications({ signals: value, updates: value }))
          }
        />
        <SheetSwitchRow
          label="Market alerts"
          caption={t('notifications.market.caption')}
          icon={require('@/assets/icons/bell-sheet.svg')}
          value={notifications.alerts}
          onChange={(value) => onSwitch(() => setNotification('alerts', value))}
        />
        <SheetSwitchRow
          label="News"
          caption={t('notifications.news.caption')}
          icon={require('@/assets/icons/notification-news.svg')}
          value={notifications.news}
          onChange={(value) => onSwitch(() => setNotification('news', value))}
        />
      </SheetGroup>
    </SheetFrame>
  );
}

