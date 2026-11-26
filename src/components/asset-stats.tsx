import { Fragment } from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import type { AssetStat } from '@/data/asset-profiles';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export function AssetStats({ stats }: { stats: AssetStat[] }) {
  const styles = useStyles();
  return (
    <View style={styles.card}>
      {stats.map((stat, index) => (
        <Fragment key={stat.label}>
          {index > 0 ? <View style={styles.divider} /> : null}
          <View accessible accessibilityLabel={`${stat.label} ${stat.value}`} style={styles.row}>
            <AppText variant="subhead" color="textSecondary" style={styles.label}>
              {stat.label}
            </AppText>
            <AppText variant="subheadMedium" tabular style={styles.value} numberOfLines={1}>
              {stat.value}
            </AppText>
          </View>
        </Fragment>
      ))}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg },
  divider: { height: 1, backgroundColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.md },
  label: { flexShrink: 1 },
  value: { flexShrink: 0 },
}));
