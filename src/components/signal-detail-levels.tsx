import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { LevelGrid } from '@/components/level-grid';
import { toneColor } from '@/components/signal-detail-tone';
import type { SignalDetail } from '@/data/signal-detail-types';
import { radius, spacing } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

export function SignalDetailLevels({ detail }: { detail: SignalDetail }) {
  const styles = useStyles();
  const colors = useColors();
  const fill = detail.progressTone === 'positive' ? colors.positive : detail.progressTone === 'negative' ? colors.negative : colors.textTertiary;

  return (
    <View style={styles.card}>
      <LevelGrid
        labelColor="textSecondary"
        items={detail.levels.map((level) => ({
          label: level.label,
          value: level.value,
          color: level.hit ? 'positive' : toneColor[level.tone],
          hit: level.hit,
        }))}
      />
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={detail.progressLabel}
        accessibilityValue={{ min: 0, max: 100, now: detail.progressPct }}
        style={styles.progress}>
        {detail.waiting ? null : (
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${detail.progressPct}%`, backgroundColor: fill }]} />
          </View>
        )}
        <AppText variant="caption" color="textSecondary" tabular>
          {detail.progressLabel}
        </AppText>
      </View>
      {detail.validUntilLabel ? (
        <AppText variant="caption" color="textSecondary">
          {detail.validUntilLabel}
        </AppText>
      ) : null}
      <View style={styles.summary}>
        <AppText variant="footnote" color="textSecondary">
          {detail.summaryLabel}
        </AppText>
        <AppText variant="footnoteMedium" tabular style={styles.summaryValue}>
          {detail.summaryValue}
        </AppText>
      </View>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.lg },
  progress: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  track: { flex: 1, height: spacing.xs, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  fill: { height: spacing.xs },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
  },
  summaryValue: { flexShrink: 1, textAlign: 'right' },
}));
