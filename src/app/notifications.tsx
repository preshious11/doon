import { useAuth } from '@/state/auth-context';
import { useEffect } from 'react';
import { useData } from '@/state/data-context';
import { useSetup } from '@/state/setup-context';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { NotificationEmpty } from '@/components/notification-empty';
import { NotificationRow } from '@/components/notification-row';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { useLive } from '@/data/live';
import { markAllNotificationsRead, useNotificationReadState } from '@/data/notification-read-store';
import { getNotificationGroups } from '@/data/notifications';
import { useRefresh } from '@/hooks/use-refresh';
import { spacing } from '@/theme';

export default function NotificationsScreen() {
  'use no memo'; // prices and notification read state update dynamically
  const { account } = useAuth();
  useLive();
  useNotificationReadState();
  const refreshControl = useRefresh();
  const { refresh } = useData();
  useEffect(() => {
    refresh().catch(() => undefined); // opening the list fetches the latest
  }, [refresh]);
  const { watchlist, markets } = useSetup();
  const groups = getNotificationGroups(watchlist, markets);
  const allItems = groups.flatMap((group) => group.items);
  const hasUnread = allItems.some((item) => item.unread);
  const latestAt = allItems.reduce((max, item) => Math.max(max, item.at), 0);

  return (
    <Screen scroll topOffset={spacing.lg} refreshControl={refreshControl}
      header={
        <View style={styles.header}>
          <BackButton />
          <View style={styles.titleRow}>
            <AppText variant="title" accessibilityRole="header">
              Notifications
            </AppText>
            {hasUnread ? (
              <PressableFeedback
                accessibilityRole="button"
                accessibilityLabel="Mark all notifications as read"
                onPress={() => markAllNotificationsRead(account, latestAt)}
                style={styles.markAll}>
                <AppText variant="subheadMedium" color="link">
                  Mark all as read
                </AppText>
              </PressableFeedback>
            ) : null}
          </View>
        </View>
      }>
      
      {groups.length === 0 ? (
        <NotificationEmpty />
      ) : (
        <View style={styles.groups}>
          {groups.map((group) => (
            <View key={group.label} style={styles.group}>
              <AppText variant="headlineMedium" accessibilityRole="header">
                {group.label}
              </AppText>
              <View style={styles.list}>
                {group.items.map((item) => (
                  <NotificationRow key={item.id} item={item} />
                ))}
              </View>
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.md },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  markAll: { paddingVertical: spacing.xs },
  groups: { marginTop: spacing.xxl, gap: spacing.xxl },
  group: { gap: spacing.sm },
  list: { gap: spacing.md },
});
