import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { FilterPills } from '@/components/filter-pills';
import { NotificationBell } from '@/components/notification-bell';
import { HeaderActions, HeaderButton, ScreenHeader } from '@/components/header-actions';
import { MarketAlertCard } from '@/components/market-alert-card';
import { Screen } from '@/components/screen';
import { SignalCard } from '@/components/signal-card';
import { StateMessage } from '@/components/state-message';
import { getMarketAlert, getSignals } from '@/data/catalogue';
import { sortSignals } from '@/data/sort-signals';
import { useSignalsSort } from '@/data/sort-store';
import { marketPills } from '@/data/market-pills';
import type { MarketKind } from '@/data/types';
import { useSetup } from '@/state/setup-context';
import { spacing } from '@/theme';
import { useLive } from '@/data/live';
import { useRefresh } from '@/hooks/use-refresh';
import { useCopy } from '@/lib/copy';
import { canShowAll, emptyReason, emptyWording } from '@/lib/empty-state';

type Filter = 'all' | MarketKind;

const pillLabel: Record<Filter, string> = { all: 'All', crypto: 'Crypto', forex: 'Forex', stocks: 'Stocks', indices: 'Indices', commodities: 'Commodities' };

export default function SignalsScreen() {
  'use no memo'; // prices move every second; the compiler must not cache what this screen reads
  const t = useCopy();
  useLive();
  const [filter, setFilter] = useState<Filter>('all');
  const refreshControl = useRefresh();
  const { markets: userMarkets, watchlist } = useSetup();
  const alert = getMarketAlert(userMarkets, watchlist);
  const [sort] = useSignalsSort();
  const pills = marketPills<MarketKind>(userMarkets);
  const selectedFilter = filter === 'all' || userMarkets.includes(filter) ? filter : 'all';
  const signals = sortSignals(getSignals(selectedFilter === 'all' ? undefined : selectedFilter, userMarkets), sort);
  const noneAtAll = signals.length === 0 && selectedFilter === 'all';
  const wording = signals.length === 0 ? emptyWording(emptyReason(selectedFilter, userMarkets, new Date()), t) : null;

  return (
    <Screen scroll tabBarClearance topOffset={spacing.sm} refreshControl={refreshControl}
      header={
        <ScreenHeader
          title="Signals"
          actions={
            noneAtAll ? null : (
              <HeaderActions>
                <HeaderButton
                  accessibilityLabel="Sort signals"
                  icon={require('@/assets/icons/sort.svg')}
                  onPress={() => router.push('/signals-sort-sheet')}
                />
                <NotificationBell />
              </HeaderActions>
            )
          }
        />
      }>

      {noneAtAll ? null : (
        <>
          {alert ? (
            <View style={styles.block}>
              <MarketAlertCard alert={alert} />
            </View>
          ) : null}

          {pills.length > 0 ? (
            <View style={styles.pills}>
              <FilterPills options={pills.map((id) => ({ id, label: pillLabel[id] }))} selected={selectedFilter} onSelect={setFilter} />
            </View>
          ) : null}

          <AppText variant="headlineMedium" accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.count}>
            {signals.length === 1 ? '1 signal' : `${signals.length} signals`}
          </AppText>
        </>
      )}

      {signals.length === 0 ? (
        <View style={noneAtAll ? styles.emptyAlone : null}>
          <StateMessage
            kind="empty"
            icon={require('@/assets/icons/empty-pulse.svg')}
            title={wording?.title ?? t('signals.empty.title')}
            body={wording?.body ?? t('signals.empty.body')}
            actionLabel={canShowAll(selectedFilter, userMarkets) ? t('signals.empty.action') : undefined}
            onAction={canShowAll(selectedFilter, userMarkets) ? () => setFilter('all') : undefined}
          />
        </View>
      ) : (
        <View style={styles.stack}>
          {signals.map((signal) => (
            <SignalCard key={signal.id} signal={signal} />
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: spacing.xxl },
  pills: { marginTop: spacing.xxl },
  count: { marginTop: spacing.xxl, marginBottom: spacing.md },
  stack: { gap: spacing.md },
  emptyAlone: { marginTop: spacing.xxxl },
});
