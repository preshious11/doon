import { router } from 'expo-router';

import { SheetButton, SheetFrame } from '@/components/sheet-parts';
import { openNotificationSettings } from '@/lib/notifications';

// Shown only from Profile > Notifications, when a switch is tapped while the phone has notifications off.
export default function NotificationSettingsSheet() {
  return (
    <SheetFrame title="Notifications are off" subtitle="Turn them on for Doon in your phone settings.">
      <SheetButton
        label="Open Settings"
        tone="primary"
        onPress={() => {
          router.back();
          void openNotificationSettings();
        }}
      />
      <SheetButton label="Not now" tone="neutral" onPress={() => router.back()} />
    </SheetFrame>
  );
}
