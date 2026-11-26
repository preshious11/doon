import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { NotificationEmpty } from '@/components/notification-empty';
import { NotificationRow } from '@/components/notification-row';
import { Screen } from '@/components/screen';
import { getNotificationGroups } from '@/data/notifications';
import { spacing } from '@/theme';
import { useLive } from '@/data/live';

export default function NotificationsScreen() {
  'use no memo'; // prices move every second; the compiler must not cache what this screen reads
  useLive();
  const groups = getNotificationGroups();

  return (
    <Screen scroll topOffset={spacing.lg}>
      <View style={styles.header}>
        <BackButton />
        <AppText variant="title" accessibilityRole="header">
          Notifications
        </AppText>
      </View>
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
  groups: { marginTop: spacing.xl, gap: spacing.xl },
  group: { gap: spacing.sm },
  list: { gap: spacing.md },
});
