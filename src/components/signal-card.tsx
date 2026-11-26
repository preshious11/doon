import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { DirectionArrow } from '@/components/direction-badge';
import { LevelGrid } from '@/components/level-grid';
import { PairIcon } from '@/components/pair-icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import type { Signal } from '@/data/types';
import { radius, spacing } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

export function SignalCard({ signal }: { signal: Signal }) {
  const styles = useStyles();
  const colors = useColors();
  const sideWord = signal.side === 'buy' ? 'Buy' : 'Sell';
  const sideDirection = signal.side === 'buy' ? 'up' : 'down';
  const sideColor = signal.side === 'buy' ? 'positive' : 'negative';
  const changeColor = signal.direction === 'up' ? 'positive' : 'negative';
  const topRight = signal.isCrypto ? (signal.price ?? '—') : (signal.sinceEntryLabel ?? signal.statusLabel ?? 'Active');
  const subRight = signal.isCrypto
    ? (signal.changeLabel ?? '')
    : (signal.asOf ? `${signal.statusLabel ?? 'Active'} · as of ${signal.asOf}` : (signal.statusLabel ?? 'Active'));

  return (
    <PressableFeedback
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/signal/[id]', params: { id: signal.id } })}
      accessibilityLabel={`${sideWord} ${signal.pair}, ${signal.postedAgo}. ${topRight}, ${subRight}. ${signal.levels
        .map((l) => `${l.label} ${l.value}`)
        .join(', ')}. ${signal.progressPct} percent to ${signal.progressTarget}.`}
      style={styles.card}>
      <View style={styles.top}>
        <View style={styles.titleBlock}>
          <View style={styles.pairRow}>
            <PairIcon icon={signal.icon} />
            <AppText variant="bodyMedium">{signal.pair}</AppText>
          </View>
          <View style={styles.metaRow}>
            <DirectionArrow direction={sideDirection} />
            <AppText variant="footnote" color={sideColor}>
              {sideWord}
            </AppText>
            <View style={styles.dot} />
            <AppText variant="caption" color="textTertiary">
              {signal.postedAgo}
            </AppText>
          </View>
        </View>
        <View style={styles.priceBlock}>
          <AppText variant={signal.isCrypto ? 'bodyBold' : 'footnoteBold'} color={signal.isCrypto ? 'textPrimary' : changeColor} tabular>
            {topRight}
          </AppText>
          <AppText variant="footnoteMedium" color={signal.isCrypto ? changeColor : 'textTertiary'} tabular>
            {subRight}
          </AppText>
        </View>
      </View>

      <View style={styles.divider} />

      <LevelGrid
        labelColor="textTertiary"
        items={signal.levels.map((level) => ({
          label: level.label,
          value: level.value,
          color: level.upcoming ? 'textTertiary' : 'textPrimary',
        }))}
      />

      <View style={styles.progressRow}>
        <View style={styles.track}>
          <View
            style={[
              styles.fill,
              { width: `${signal.progressPct}%`, backgroundColor: signal.side === 'buy' ? colors.positive : colors.negative },
            ]}
          />
        </View>
        <AppText variant="caption" color="textTertiary" tabular>
          {signal.progressPct}% to {signal.progressTarget}
        </AppText>
      </View>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.md,
  },
  top: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  titleBlock: { gap: spacing.xs, flexShrink: 1 },
  pairRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  dot: { width: spacing.xs, height: spacing.xs, borderRadius: spacing.xs / 2, backgroundColor: colors.textTertiary },
  priceBlock: { alignItems: 'flex-end', gap: spacing.xs },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  track: {
    flex: 1,
    height: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  fill: { height: spacing.xs },
}));
