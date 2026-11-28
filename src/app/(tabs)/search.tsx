import { router } from 'expo-router';
import { getNetworkStateAsync } from 'expo-network';
import { useRef, useState } from 'react';
import { Platform, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { ConnectionState } from '@/components/connection-state';
import { GlassSurface } from '@/components/glass-surface';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { SearchResults } from '@/components/search-results';
import { StateMessage } from '@/components/state-message';
import { searchAll, type SearchResults as SearchResultsData } from '@/data/search';
import { getMarketSummaries, getRecentSearches } from '@/data/catalogue';
import { iconSize, radius, spacing, touchTarget, typography } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';
import { hitSlopFor } from '@/utils/hit-slop';
import { useLive } from '@/data/live';
import { useSetup } from '@/state/setup-context';
import { useCopy } from '@/lib/copy';

const rowHeight = touchTarget;

export default function SearchScreen() {
  'use no memo'; // prices move every second; the compiler must not cache what this screen reads
  const t = useCopy();
  useLive();
  const styles = useStyles();
  const colors = useColors();
  const [query, setQuery] = useState('');
  const [recents, setRecents] = useState(getRecentSearches);
  const { markets: userMarkets } = useSetup();
  const markets = getMarketSummaries(userMarkets);
  const [results, setResults] = useState<SearchResultsData | null>(null);
  const [failed, setFailed] = useState(false);
  const searching = query.trim().length > 0;
  const latest = useRef('');

  const runSearch = async (text: string) => {
    latest.current = text;
    if (text.trim().length === 0) {
      setResults(null);
      setFailed(false);
      return;
    }
    let offline = false;
    try {
      const state = await getNetworkStateAsync();
      offline = state.isConnected === false || state.isInternetReachable === false;
    } catch {
      offline = false;
    }
    if (latest.current !== text) return;
    if (offline) {
      setResults(null);
      setFailed(true);
      return;
    }
    try {
      setResults(searchAll(text));
      setFailed(false);
    } catch {
      setResults(null);
      setFailed(true);
    }
  };

  const updateQuery = (text: string) => {
    setQuery(text);
    runSearch(text);
  };

  const hasResults =
    results !== null && (results.assets.length > 0 || results.signals.length > 0 || results.news.length > 0);

  const cancel = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.navigate('/home');
    }
  };

  return (
    <Screen
      scroll
      topOffset={spacing.sm}
      footer={
        <GlassSurface style={styles.field}>
          <Icon source={require('@/assets/icons/search-bar.svg')} size={iconSize.md} color="textTertiary" />
          <TextInput
            accessibilityLabel="Search by symbol or market"
            placeholder="Symbol or market"
            placeholderTextColor={colors.textSecondary}
            selectionColor={colors.brandText}
            value={query}
            onChangeText={updateQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={styles.input}
          />
          {query.length > 0 ? (
            <PressableFeedback
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => updateQuery('')}
              hitSlop={hitSlopFor(iconSize.md)}
              style={styles.cancel}>
              <View style={styles.clearDisc}>
                <Icon source={require('@/assets/icons/cancel-x.svg')} size={iconSize.xs} color="onDestructive" />
              </View>
            </PressableFeedback>
          ) : (
            <PressableFeedback
              accessibilityRole="button"
              accessibilityLabel="Cancel search"
              onPress={cancel}
              style={styles.cancelText}>
              <AppText variant="bodyMedium" color="negativeText" numberOfLines={1}>
                Cancel
              </AppText>
            </PressableFeedback>
          )}
        </GlassSurface>
      }
      header={
        <AppText variant="title" accessibilityRole="header">
          Search
        </AppText>
      }>

      {searching ? (
        <View style={styles.results}>
          {failed ? (
            <ConnectionState
              embedded
              title={t('search.offline.title')}
              body={t('search.offline.body')}
              onRetry={() => runSearch(query)}
            />
          ) : hasResults && results ? (
            <SearchResults results={results} />
          ) : (
            <StateMessage
              kind="empty"
              icon={require('@/assets/icons/empty-search.svg')}
              title={`No results for “${query.trim()}”`}
              body={t('search.noResults.body')}
            />
          )}
        </View>
      ) : null}

      {!searching && recents.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <AppText variant="headlineMedium" accessibilityRole="header">
              Recent
            </AppText>
            <PressableFeedback
              accessibilityRole="button"
              accessibilityLabel="Clear recent searches"
              onPress={() => setRecents([])}
              style={styles.clear}>
              <AppText variant="calloutSemibold" color="negative">
                Clear
              </AppText>
            </PressableFeedback>
          </View>
          <View style={styles.card}>
            {recents.map((item, index) => (
              <View key={item.id}>
                {index > 0 ? <View style={styles.divider} /> : null}
                <PressableFeedback
                  accessibilityRole="button"
                  accessibilityLabel={`${item.label}, ${item.marketLabel}`}
                  onPress={() => updateQuery(item.label)}
                  style={styles.recentRow}>
                  <Icon source={require('@/assets/icons/clock.svg')} size={iconSize.md} color="textTertiary" />
                  <AppText variant="bodyMedium" style={styles.recentLabel}>
                    {item.label}
                  </AppText>
                  <AppText variant="footnote" color="textTertiary">
                    {item.marketLabel}
                  </AppText>
                </PressableFeedback>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.section}>
        <AppText variant="headlineMedium" accessibilityRole="header">
          Browse markets
        </AppText>
        <View style={styles.grid}>
          {markets.map((market) => (
            <PressableFeedback
              key={market.market}
              accessibilityRole="button"
              accessibilityLabel={`${market.label}, ${market.activeSignals} active signals`}
              onPress={() => updateQuery(market.label)}
              style={styles.marketCard}>
              <AppText variant="bodyMedium">{market.label}</AppText>
              <AppText variant="caption" color="textTertiary">
                {market.activeSignals} active signals
              </AppText>
            </PressableFeedback>
          ))}
        </View>
      </View>
    </Screen>
  );
}

const useStyles = createStyles((colors) => ({
  results: {
    marginTop: spacing.xxl,
    paddingTop: spacing.xs,
  },
  section: { marginTop: spacing.xxl, gap: spacing.md },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  clear: { minHeight: rowHeight, justifyContent: 'center', paddingLeft: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  recentRow: { minHeight: touchTarget + spacing.xs, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  recentLabel: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  marketCard: {
    width: '47.5%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.xs,
    justifyContent: 'center',
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: touchTarget,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  input: {
    ...typography.body,
    flex: 1,
    color: colors.textPrimary,
    paddingVertical: Platform.select({ ios: spacing.sm, android: spacing.xs }),
    paddingHorizontal: 0,
  },
  cancelText: {
    minHeight: touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  clearDisc: {
    width: iconSize.md,
    height: iconSize.md,
    borderRadius: radius.pill,
    backgroundColor: colors.negative,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancel: {
    width: touchTarget,
    height: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
}));
