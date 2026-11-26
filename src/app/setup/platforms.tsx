import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PlatformChip } from '@/components/chips';
import { SearchField } from '@/components/search-field';
import { SetupStep } from '@/components/setup-step';
import { getPlatformOptions } from '@/content/setup-options';
import { useSetup } from '@/state/setup-context';
import { spacing } from '@/theme';

export default function PlatformsScreen() {
  const { platforms, togglePlatform } = useSetup();
  const [query, setQuery] = useState('');
  const matches = getPlatformOptions().filter((p) => p.label.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <SetupStep
      step={2}
      hint="Please select all that apply"
      title="Where do you place your trades?"
      nextDisabled={platforms.length === 0}
      onNext={() => router.push('/setup/watchlist')}
      onSkip={() => router.push('/setup/watchlist')}>
      <SearchField placeholder="Search platform" value={query} onChangeText={setQuery} />
      {matches.length === 0 ? (
        <AppText variant="footnote" color="textSecondary" accessibilityLiveRegion="polite">
          {`No platforms match “${query.trim()}”`}
        </AppText>
      ) : (
        <View style={styles.wrap}>
          {matches.map((platform) => (
            <PlatformChip
              key={platform.id}
              label={platform.label}
              logo={platform.logo}
              plate={platform.plate}
              selected={platforms.includes(platform.id)}
              onPress={() => togglePlatform(platform.id)}
            />
          ))}
        </View>
      )}
    </SetupStep>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: spacing.sm, marginTop: spacing.sm },
});
