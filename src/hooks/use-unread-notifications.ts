import { getNotificationGroups } from '@/data/notifications';
import { useNotificationReadState } from '@/data/notification-read-store';
import { useSetup } from '@/state/setup-context';

/** True when there is a notification the person has not opened yet. Redraws when something is read or new data arrives. */
export function useHasUnreadNotifications(): boolean {
  'use no memo'; // the unread flags live outside React state; the compiler must not cache the result
  const { watchlist, markets } = useSetup();
  useNotificationReadState();
  return getNotificationGroups(watchlist, markets).some((group) => group.items.some((item) => item.unread));
}
