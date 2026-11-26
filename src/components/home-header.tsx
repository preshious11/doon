import { spacing } from '@/theme';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { HeaderActions, HeaderButton } from '@/components/header-actions';

type HomeHeaderProps = {
  dateLabel: string;
  onNotifications?: () => void;
  onProfile?: () => void;
};

export function HomeHeader({ dateLabel, onNotifications, onProfile }: HomeHeaderProps) {
  return (
    <View style={styles.row}>
      <View style={styles.left}>
        <AppText variant="footnote" color="textSecondary">
          {dateLabel}
        </AppText>
        <AppText variant="title" accessibilityRole="header">
          Today
        </AppText>
      </View>
      <HeaderActions>
        <HeaderButton
          accessibilityLabel="Notifications"
          icon={require('@/assets/icons/bell-dot.svg')}
          onPress={onNotifications ?? (() => router.push('/notifications'))}
        />
        <HeaderButton accessibilityLabel="Profile" icon={require('@/assets/icons/user.svg')} onPress={onProfile} />
      </HeaderActions>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  left: { gap: spacing.xs, flexShrink: 1 },
});
