import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { PressableFeedback } from '@/components/pressable-feedback';
import { SheetFrame, SheetGroup, SheetOption } from '@/components/sheet-parts';
import { getSignals } from '@/data/catalogue';
import { useSignalsFilters, useSignalsMarket, useSignalsSort, type SignalsSort } from '@/data/sort-store';
import { useCopy } from '@/lib/copy';
import { applyFilters, DEFAULT_FILTERS, filtersActive, REWARD_TO_RISK_OPTIONS, toggleTimeframe } from '@/lib/signal-filters';
import { useSetup } from '@/state/setup-context';
import { spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';

const sortOptions: readonly { id: SignalsSort; label: string; icon: number }[] = [
  { id: 'newest', label: 'Newest first', icon: require('@/assets/icons/sort-newest-first.svg') },
  { id: 'oldest', label: 'Oldest first', icon: require('@/assets/icons/sort-oldest-first.svg') },
  { id: 'closest', label: 'Closest to take profit', icon: require('@/assets/icons/sort-closest-target.svg') },
  { id: 'biggest', label: 'Biggest move', icon: require('@/assets/icons/sort-biggest-move.svg') },
];

export default function SignalsSortSheet() {
  const t = useCopy();
  const styles = useStyles();
  const { markets } = useSetup();
  const [sort, setSort] = useSignalsSort();
  const [filters, setFilters] = useSignalsFilters();
  const [pill] = useSignalsMarket();

  // The market pill applies first: the count is the number of signals the list would show.
  const market = pill === 'all' || markets.includes(pill) ? pill : 'all';
  const inMarket = getSignals(market === 'all' ? undefined : market, markets);
  const matching = applyFilters(inMarket, filters).length;
  const timeframes = [...new Set(getSignals(undefined, markets).map((signal) => signal.timeframe).filter((value): value is string => !!value))];

  return (
    <SheetFrame fill
      title={t('sort.signals.title')}
      subtitle={t('sort.signals.subtitle')}
      footer={
        <View style={styles.footer}>
          <Button label={t(matching === 1 ? 'filter.apply.one' : 'filter.apply', { n: matching })} onPress={() => router.back()} />
          {filtersActive(filters) ? (
            <PressableFeedback accessibilityRole="button" accessibilityLabel={t('filter.reset')} onPress={() => setFilters(DEFAULT_FILTERS)} style={styles.reset}>
              <AppText variant="bodyMedium" color="link">
                {t('filter.reset')}
              </AppText>
            </PressableFeedback>
          ) : null}
        </View>
      }>
      <View style={styles.stack}>
        <SheetGroup>
          {sortOptions.map((option) => (
            <SheetOption key={option.id} label={option.label} icon={option.icon} selected={option.id === sort} selector="check" onPress={() => setSort(option.id)} />
          ))}
        </SheetGroup>

        {timeframes.length > 0 ? (
          <View style={styles.section}>
            <AppText variant="footnoteBold" color="textSecondary" accessibilityRole="header">
              {t('filter.timeframe')}
            </AppText>
            <SheetGroup>
              {timeframes.map((timeframe) => (
                <SheetOption key={timeframe} label={timeframe} selected={filters.timeframes.includes(timeframe)} selector="checkbox" onPress={() => setFilters(toggleTimeframe(filters, timeframe))} />
              ))}
            </SheetGroup>
          </View>
        ) : null}

        <View style={styles.section}>
          <AppText variant="footnoteBold" color="textSecondary" accessibilityRole="header">
            {t('filter.rr')}
          </AppText>
          <SheetGroup>
            {REWARD_TO_RISK_OPTIONS.map((value) => (
              <SheetOption
                key={value}
                label={value === 0 ? t('filter.rr.any') : t('filter.rr.value', { n: value })}
                selected={filters.minRewardToRisk === value}
                selector="check"
                onPress={() => setFilters({ ...filters, minRewardToRisk: value })}
              />
            ))}
          </SheetGroup>
        </View>
      </View>
    </SheetFrame>
  );
}

const useStyles = createStyles(() => ({
  stack: { gap: spacing.xxl },
  section: { gap: spacing.sm },
  footer: { gap: spacing.sm },
  reset: { minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
}));
