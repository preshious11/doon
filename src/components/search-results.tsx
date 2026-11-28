import { router } from 'expo-router';
import { Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PairIcon } from '@/components/pair-icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { marketLabels, type SearchResults as Results } from '@/data/search';
import type { Direction, PairIconSpec } from '@/data/types';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

function ResultGroup({ title, children }: { title: string; children: ReactNode[] }) {
  const styles = useStyles();
  return (
    <View style={styles.group}>
      <AppText variant="headlineMedium" accessibilityRole="header">
        {title}
      </AppText>
      <View style={styles.card}>
        {children.map((child, index) => (
          <Fragment key={index}>
            {index > 0 ? <View style={styles.divider} /> : null}
            {child}
          </Fragment>
        ))}
      </View>
    </View>
  );
}

type RowProps = {
  icon?: PairIconSpec;
  title: string;
  subtitle: string;
  price?: string;
  changeLabel?: string;
  direction?: Direction;
  /** For a signal row: the trade result. When set it replaces the price arrow and colour. */
  resultTone?: 'positive' | 'negative' | 'neutral';
  onPress: () => void;
};

function ResultRow({ icon, title, subtitle, price, changeLabel, direction, resultTone, onPress }: RowProps) {
  const styles = useStyles();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}${price ? `. ${price}, ${resultTone ? '' : direction === 'up' ? 'up ' : 'down '}${changeLabel}` : ''}`}
      onPress={onPress}
      style={styles.row}>
      <View style={styles.left}>
        {icon ? <PairIcon icon={icon} /> : null}
        <View style={styles.text}>
          <AppText variant="bodyMedium" numberOfLines={1}>
            {title}
          </AppText>
          <AppText variant="caption" color="textTertiary" numberOfLines={1}>
            {subtitle}
          </AppText>
        </View>
      </View>
      {price ? (
        <View style={styles.right}>
          <AppText variant="bodyBold" tabular>
            {price}
          </AppText>
          {changeLabel ? (
            <AppText
              variant="footnoteMedium"
              color={resultTone ? (resultTone === 'positive' ? 'positive' : resultTone === 'negative' ? 'negative' : 'textTertiary') : direction === 'up' ? 'positive' : 'negative'}
              tabular>
              {resultTone ? '' : direction === 'up' ? '▲ ' : '▼ '}
              {changeLabel}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </PressableFeedback>
  );
}

export function SearchResults({ results }: { results: Results }) {
  const styles = useStyles();
  return (
    <View style={styles.wrap}>
      {results.assets.length > 0 ? (
        <ResultGroup title="Assets">
          {results.assets.map((asset) => (
            <ResultRow
              key={asset.symbol}
              icon={asset.icon}
              title={asset.title ?? asset.symbol}
              subtitle={asset.title ? `${asset.name ?? ''} · ${marketLabels[asset.market]}` : marketLabels[asset.market]}
              price={asset.price}
              changeLabel={asset.changeLabel}
              direction={asset.direction}
              onPress={() => router.push({ pathname: '/asset/[symbol]', params: { symbol: asset.symbol } })}
            />
          ))}
        </ResultGroup>
      ) : null}
      {results.signals.length > 0 ? (
        <ResultGroup title="Active signal">
          {results.signals.map((signal) => (
            <ResultRow
              key={signal.id}
              icon={signal.icon}
              title={signal.pair}
              subtitle={`${signal.side === 'buy' ? 'Buy' : 'Sell'} · ${signal.progressPct}% to ${signal.progressTarget}`}
              price={signal.isCrypto ? signal.price : (signal.sinceEntryLabel ?? signal.statusLabel)}
              changeLabel={signal.isCrypto ? signal.sinceEntryLabel : (signal.asOf ? `as of ${signal.asOf}` : undefined)}
              resultTone={signal.resultTone ?? 'neutral'}
              onPress={() => router.push({ pathname: '/signal/[id]', params: { id: signal.id } })}
            />
          ))}
        </ResultGroup>
      ) : null}
      {results.news.length > 0 ? (
        <ResultGroup title="News">
          {results.news.map((item) => (
            <PressableFeedback
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`${item.category}, ${item.postedAgo}. ${item.headline}`}
              onPress={() => router.push({ pathname: '/news/[id]', params: { id: item.id } })}
              style={styles.newsRow}>
              <AppText variant="caption" color="textSecondary">
                {`${item.category} · ${item.postedAgo}`.toUpperCase()}
              </AppText>
              <AppText variant="subheadMedium">{item.headline}</AppText>
            </PressableFeedback>
          ))}
        </ResultGroup>
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  wrap: { gap: spacing.xxl },
  group: { gap: spacing.md },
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
  right: { alignItems: 'flex-end', gap: spacing.xs },
  newsRow: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
}));
