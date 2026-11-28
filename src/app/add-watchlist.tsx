import { router } from 'expo-router';
import { Fragment, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { FilterPills } from '@/components/filter-pills';
import { Icon } from '@/components/icon';
import { PairIcon } from '@/components/pair-icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { SearchField } from '@/components/search-field';
import { StateMessage } from '@/components/state-message';
import { marketPills } from '@/data/market-pills';
import { includesMarket } from '@/data/market-scope';
import { getAssetCatalog, marketLabels } from '@/data/search';
import type { MarketKind } from '@/data/types';
import { useSetup } from '@/state/setup-context';
import { iconSize, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { hitSlopFor } from '@/utils/hit-slop';
import { useLive } from '@/data/live';
import { useCopy } from '@/lib/copy';

type Filter = 'all' | MarketKind;

const pillLabel: Record<Filter, string> = { all: 'All', crypto: 'Crypto', forex: 'Forex', stocks: 'Stocks', indices: 'Indices', commodities: 'Commodities' };

const TOGGLE_SIZE = spacing.xxxl;

export default function AddWatchlistScreen() {
  'use no memo'; // prices move every second; the compiler must not cache what this screen reads
  const t = useCopy();
  useLive();
  const styles = useStyles();
  const { watchlist, markets: userMarkets, toggleWatch } = useSetup();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  // Only the markets the person trades; everything else stays reachable through global search.
  const catalog = useMemo(() => getAssetCatalog().filter((asset) => asset.icon && includesMarket(userMarkets, asset.market)), [userMarkets]);
  const shownFilters = marketPills<MarketKind>(userMarkets).map((id) => ({ id, label: pillLabel[id] }));

  const visible = catalog.filter(
    (asset) =>
      (filter === 'all' || asset.market === filter) &&
      asset.symbol.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const done = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/watchlist');
  };

  return (
    <Screen
      scroll
      topOffset={spacing.lg}
      footer={<Button label="Done" onPress={done} />}
      header={
        <View style={styles.header}>
          <BackButton />
          <AppText variant="title" accessibilityRole="header">
            Add assets
          </AppText>
        </View>
      }>

      <View style={styles.block}>
        <SearchField placeholder="Search symbol or name" value={query} onChangeText={setQuery} />
      </View>

      <View style={styles.block}>
        {shownFilters.length > 0 ? <FilterPills options={shownFilters} selected={shownFilters.some((item) => item.id === filter) ? filter : 'all'} onSelect={setFilter} /> : null}
      </View>

      <View style={styles.block}>
        <AppText variant="headlineMedium" accessibilityRole="header">
          Popular
        </AppText>
        {visible.length === 0 ? (
          <StateMessage kind="empty" title={t('addWatchlist.empty.title')} body={t('addWatchlist.empty.body')} />
        ) : (
          <View style={styles.card}>
            {visible.map((asset, index) => {
              const added = watchlist.includes(asset.symbol);
              return (
                <Fragment key={asset.symbol}>
                  {index > 0 ? <View style={styles.divider} /> : null}
                  <View style={styles.row}>
                    <View style={styles.left}>
                      {asset.icon ? <PairIcon icon={asset.icon} /> : null}
                      <View style={styles.text}>
                        <AppText variant="bodyMedium" numberOfLines={1}>
                          {asset.symbol}
                        </AppText>
                        <AppText variant="caption" color="textTertiary" numberOfLines={1}>
                          {marketLabels[asset.market]}
                        </AppText>
                      </View>
                    </View>
                    <PressableFeedback
                      haptic="selection"
                      hitSlop={hitSlopFor(TOGGLE_SIZE, TOGGLE_SIZE)}
                      accessibilityRole="checkbox"
                      accessibilityLabel={`${asset.symbol}, ${marketLabels[asset.market]}`}
                      accessibilityState={{ checked: added }}
                      onPress={() => toggleWatch(asset.symbol)}
                      style={[styles.toggle, added ? styles.added : styles.idle]}>
                      <Icon
                        source={added ? require('@/assets/icons/watch-added.svg') : require('@/assets/icons/watch-add.svg')}
                        size={iconSize.md}
                        color={added ? 'brandText' : 'textPrimary'}
                      />
                    </PressableFeedback>
                  </View>
                </Fragment>
              );
            })}
          </View>
        )}
      </View>
    </Screen>
  );
}

const useStyles = createStyles((colors) => ({
  header: { gap: spacing.md, alignItems: 'flex-start' },
  block: { marginTop: spacing.lg, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: spacing.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexShrink: 1 },
  text: { gap: spacing.xs, flexShrink: 1 },
  toggle: { width: TOGGLE_SIZE, height: TOGGLE_SIZE, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  added: { backgroundColor: colors.watchAdded },
  idle: { backgroundColor: colors.sheetGroup },
}));
