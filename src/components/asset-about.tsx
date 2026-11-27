import { View } from 'react-native';
import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import type { AssetLink } from '@/data/asset-profiles';
import { iconSize, radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { openWebUrl } from '@/utils/safe-open';

const COLLAPSED_LINES = 4;
const COLLAPSED_CHARS = 170;

export function AssetAbout({ about }: { about: string }) {
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  const truncated = about.length > COLLAPSED_CHARS;

  return (
    <View style={styles.card}>
      <AppText
        variant="subhead"
        color="textSecondary"
        numberOfLines={expanded ? undefined : COLLAPSED_LINES}>
        {about}
      </AppText>
      {truncated ? (
        <PressableFeedback
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show less' : 'Read more'}
          onPress={() => setExpanded((current) => !current)}
          hitSlop={spacing.sm}
          style={styles.more}>
          <AppText variant="subheadMedium" color="link">
            {expanded ? 'Show less' : 'Read more'}
          </AppText>
        </PressableFeedback>
      ) : null}
    </View>
  );
}

export function AssetLinks({ links }: { links: AssetLink[] }) {
  const styles = useStyles();
  return (
    <View style={styles.linkCard}>
      {links.map((link, index) => (
        <PressableFeedback
          key={link.url}
          accessibilityRole="link"
          accessibilityLabel={`${link.label}, opens in your browser`}
          onPress={() => openWebUrl(link.url)}
          style={[styles.linkRow, index > 0 ? styles.linkDivider : null]}>
          <AppText variant="bodyMedium" style={styles.linkLabel} numberOfLines={1}>
            {link.label}
          </AppText>
          <Icon source={require('@/assets/icons/arrow-up-right.svg')} size={iconSize.md} color="textSecondary" />
        </PressableFeedback>
      ))}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.sm },
  more: { alignSelf: 'flex-start' },
  linkCard: { backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, minHeight: touchTarget },
  linkDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  linkLabel: { flexShrink: 1 },
}));
