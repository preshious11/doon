import { router, Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { spacing } from '@/theme';

const BADGE_SIZE = spacing.xxxl * 3;
const CHECK_SIZE = spacing.xxxl + spacing.sm;

export default function AccountDeletedScreen() {
  return (
    <Screen footer={<Button label="Back to start" onPress={() => router.replace('/onboarding')} />}>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <View style={styles.center}>
        <View style={styles.badge}>
          <Icon source={require('@/assets/icons/account-deleted-badge.svg')} size={BADGE_SIZE} />
          <View style={styles.check}>
            <Icon source={require('@/assets/icons/account-deleted-check.svg')} size={CHECK_SIZE} />
          </View>
        </View>
        <View style={styles.copy}>
          <AppText variant="titleSans" style={styles.text} accessibilityRole="header">
            Account deleted
          </AppText>
          <AppText variant="subhead" color="textSecondary" style={styles.text}>
            Your account, watchlist and settings have been removed. You can create a new account at any time.
          </AppText>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xxl },
  badge: { width: BADGE_SIZE, height: BADGE_SIZE, alignItems: 'center', justifyContent: 'center' },
  check: { position: 'absolute' },
  copy: { gap: spacing.lg, paddingHorizontal: spacing.lg },
  text: { textAlign: 'center' },
});
