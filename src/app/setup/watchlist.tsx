import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { WatchChip } from '@/components/chips';
import { Icon } from '@/components/icon';
import { SearchField } from '@/components/search-field';
import { SetupStep } from '@/components/setup-step';
import { getPopularAssets } from '@/content/setup-options';
import { requestNotificationPermission } from '@/lib/notifications';
import { useAuth } from '@/state/auth-context';
import { useSetup } from '@/state/setup-context';
import { haptics } from '@/utils/haptics';
import { spacing, iconSize } from '@/theme';

export default function WatchlistSetupScreen() {
  const { session } = useAuth();
  const { watchlist, markets, toggleWatch, finishOnboarding } = useSetup();
  const [query, setQuery] = useState('');
  const matches = getPopularAssets(markets).filter((symbol) => symbol.toLowerCase().includes(query.trim().toLowerCase()));

  const finish = async () => {
    haptics.success();
    await requestNotificationPermission(session?.user.id);
    finishOnboarding();
    // Clear the sign-up and setup screens from the stack so Back from Home leaves the app instead of returning to them.
    if (router.canGoBack()) router.dismissAll();
    router.replace('/home');
  };

  return (
    <SetupStep
      step={3}
      hint="Please select all that apply"
      title="Build your watchlist"
      nextLabel="Complete"
      nextDisabled={watchlist.length === 0}
      onNext={finish}
      onSkip={finish}>
      <SearchField placeholder="Search pairs, coins, or stocks..." value={query} onChangeText={setQuery} />
      <View style={styles.popular}>
        <Icon source={require('@/assets/icons/fire.svg')} size={iconSize.md} />
        <AppText variant="bodyMedium" accessibilityRole="header">
          Popular
        </AppText>
      </View>
      <AppText variant="caption" color="textTertiary">
        Notifications cover watchlist signals, target and stop updates, and major market alerts.
      </AppText>
      {matches.length === 0 ? (
        <AppText variant="footnote" color="textSecondary" accessibilityLiveRegion="polite">
          {`Nothing matches “${query.trim()}”`}
        </AppText>
      ) : (
        <View style={styles.wrap}>
          {matches.map((symbol) => (
            <WatchChip
              key={symbol}
              symbol={symbol}
              watching={watchlist.includes(symbol)}
              onPress={() => toggleWatch(symbol)}
            />
          ))}
        </View>
      )}
    </SetupStep>
  );
}

const styles = StyleSheet.create({
  popular: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginTop: spacing.xs },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: spacing.sm },
});
