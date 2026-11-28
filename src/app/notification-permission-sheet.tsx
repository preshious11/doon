import { router } from 'expo-router';
import { useEffect } from 'react';

import { SheetButton, SheetFrame } from '@/components/sheet-parts';
import { markPermissionSheetShown, requestNotificationPermission } from '@/lib/notifications';
import { useAuth } from '@/state/auth-context';

// Doon's own question, shown once per install. Allow asks the system straight away; it never sends anyone to Settings.
export default function NotificationPermissionSheet() {
  const { session } = useAuth();
  const userId = session?.user.id;

  useEffect(() => {
    void markPermissionSheetShown();
  }, []);

  const allow = () => {
    router.back();
    void requestNotificationPermission(userId);
  };

  return (
    <SheetFrame title="Doon would like to send you notifications">
      <SheetButton label="Allow" tone="primary" onPress={allow} />
      <SheetButton label="Don’t allow" tone="neutral" onPress={() => router.back()} />
    </SheetFrame>
  );
}
