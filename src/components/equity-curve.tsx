import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { useCopy } from '@/lib/copy';
import { equityBars } from '@/lib/equity-chart';
import { formatR } from '@/lib/results-format';
import { chartHeight, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

/** The running total of R, one bar per signal (or per group of signals when there are many). The lowest and highest totals are written beside it, so colour is never the only cue. */
export function EquityCurve({ totals, sample }: { totals: readonly number[]; sample: string }) {
  const t = useCopy();
  const styles = useStyles();
  const { bars, zero, min, max } = equityBars(totals);
  const end = totals.length ? totals[totals.length - 1] : 0;

  return (
    <View style={styles.card}>
      <AppText variant="footnoteBold" color="textSecondary">
        {t('results.curve.title')}
      </AppText>
      {bars.length === 0 ? (
        <AppText variant="footnote" color="textTertiary">
          {t('results.curve.empty')}
        </AppText>
      ) : (
        <>
          <View style={styles.chart} accessible accessibilityRole="image" accessibilityLabel={t('results.curve.label', { n: totals.length, end: formatR(end) })}>
            {bars.map((bar, i) => {
              const low = Math.min(bar.from, bar.to);
              const high = Math.max(bar.from, bar.to);
              return (
                <View key={i} style={styles.slot}>
                  <View style={[styles.bar, bar.to >= bar.from ? styles.up : styles.down, { bottom: `${low * 100}%`, height: `${Math.max(high - low, 0.01) * 100}%` }]} />
                </View>
              );
            })}
            <View pointerEvents="none" style={[styles.zero, { bottom: `${zero * 100}%` }]} />
          </View>
          <View style={styles.scale}>
            <AppText variant="caption" color="textTertiary" tabular>
              {formatR(min)}
            </AppText>
            <AppText variant="caption" color="textTertiary" tabular>
              {formatR(max)}
            </AppText>
          </View>
        </>
      )}
      <AppText variant="caption" color="textTertiary">
        {sample}
      </AppText>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md },
  chart: { height: chartHeight, flexDirection: 'row', gap: 1 },
  slot: { flex: 1, height: '100%' },
  bar: { position: 'absolute', left: 0, right: 0, borderRadius: 1 },
  up: { backgroundColor: colors.positive },
  down: { backgroundColor: colors.negative },
  zero: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: colors.textTertiary },
  scale: { flexDirection: 'row', justifyContent: 'space-between' },
}));
