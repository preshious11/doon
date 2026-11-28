import { router } from 'expo-router';

import { SheetFrame, SheetGroup, SheetSwitchRow } from '@/components/sheet-parts';
import { getPermissionDetails, requestNotificationPermission } from '@/lib/notifications';
import { switchStep } from '@/lib/notification-permission';
import { useAuth } from '@/state/auth-context';
import { useSetup } from '@/state/setup-context';

export default function NotificationsSheet() {
  const { session } = useAuth();
  const { notifications, setNotification } = useSetup();
  const userId = session?.user.id;

  // A switch keeps the person's choice either way. If the phone has notifications off, the switch also asks the system (when it
  // still can) or offers Settings (when it cannot). Settings is never opened without this tap.
  const onSwitch = async (apply: () => void) => {
    apply();
    const step = switchStep(await getPermissionDetails());
    if (step === 'save') return;
    if (step === 'ask_system') {
      const state = await requestNotificationPermission(userId);
      if (state === 'granted') return;
    }
    router.push('/notification-settings-sheet');
  };

  return (
    <SheetFrame title="Notifications" subtitle="Choose what Doon sends you.">
      <SheetGroup>
        <SheetSwitchRow
          label="Signal alerts"
          caption="New setups, entries, targets and stops"
          icon={require('@/assets/icons/zap.svg')}
          value={notifications.signals}
          onChange={(value) =>
            onSwitch(() => {
              setNotification('signals', value);
              setNotification('updates', value);
            })
          }
        />
        <SheetSwitchRow
          label="Market alerts"
          caption="Big moves in the markets you trade"
          icon={require('@/assets/icons/bell-sheet.svg')}
          value={notifications.alerts}
          onChange={(value) => onSwitch(() => setNotification('alerts', value))}
        />
        <SheetSwitchRow
          label="News"
          caption="Headlines for your markets"
          icon={require('@/assets/icons/notification-news.svg')}
          value={notifications.news}
          onChange={(value) => onSwitch(() => setNotification('news', value))}
        />
      </SheetGroup>
    </SheetFrame>
  );
}

