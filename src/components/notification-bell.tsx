import { router } from 'expo-router';

import { HeaderButton } from '@/components/header-actions';
import { useHasUnreadNotifications } from '@/hooks/use-unread-notifications';

// The bell, with a small dot when there is something new.
export function NotificationBell({ onPress }: { onPress?: () => void }) {
  const unread = useHasUnreadNotifications();
  return (
    <HeaderButton
      accessibilityLabel={unread ? 'Notifications, new' : 'Notifications'}
      icon={require('@/assets/icons/bell.svg')}
      badge={unread}
      onPress={onPress ?? (() => router.push('/notifications'))}
    />
  );
}
