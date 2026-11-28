import { router } from 'expo-router';

import { SheetButton, SheetFrame } from '@/components/sheet-parts';
import { openNotificationSettings } from '@/lib/notifications';
import { useCopy } from '@/lib/copy';

// Shown only from Profile > Notifications, when a switch is tapped while the phone has notifications off.
export default function NotificationSettingsSheet() {
  const t = useCopy();
  return (
    <SheetFrame title={t('notifications.off.title')} subtitle={t('notifications.off.subtitle')}>
      <SheetButton
        label={t('notifications.off.open')}
        tone="primary"
        onPress={() => {
          router.back();
          void openNotificationSettings();
        }}
      />
      <SheetButton label={t('notifications.off.later')} tone="neutral" onPress={() => router.back()} />
    </SheetFrame>
  );
}
