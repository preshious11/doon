import { Image } from 'expo-image';
import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { JournalButton } from '@/components/journal-button';
import { SecondaryButton } from '@/components/secondary-button';
import { useCopy } from '@/lib/copy';
import { openPlatform } from '@/components/signal-detail-platform-row';
import type { SignalDetail } from '@/data/signal-detail-types';
import { iconSize, radius, spacing, touchTarget } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

export function SignalDetailActions({ detail }: { detail: SignalDetail }) {
  const t = useCopy();
  const styles = useStyles();
  const colors = useColors();
  const closed = detail.status === 'closed';
  // Once a target has been hit the entry is gone, so a still-open signal offers no trade link either.
  const tradeable = !closed && detail.entryOpen;
  const platform = detail.primaryPlatform;

  return (
    <View style={styles.wrap}>
      <AppText variant="caption" color="textSecondary" style={styles.note}>
        {closed
          ? 'This signal is closed.'
          : tradeable
            ? 'Not financial advice. Trading carries risk.'
            : 'A target has been hit, so this entry is no longer open.'}
      </AppText>
      {!closed ? (
        <View style={styles.row}>
          <SecondaryButton label={t('size.action')} onPress={() => router.push({ pathname: '/position-size-sheet', params: { id: detail.id } })} />
          <JournalButton signalId={detail.id} />
        </View>
      ) : null}
      <View style={styles.row}>
        {!tradeable ? (
          <PressableFeedback
            accessibilityRole="button"
            accessibilityLabel="See active signals"
            onPress={() => router.navigate('/signals')}
            rippleColor={colors.rippleDark}
            style={styles.primary}>
            <AppText variant="calloutSemibold" color="onBrandPrimary">
              See active signals
            </AppText>
            <Icon source={require('@/assets/icons/chevron-right.svg')} size={iconSize.xs} color="onBrandPrimary" />
          </PressableFeedback>
        ) : (
          <>
            <PressableFeedback
              accessibilityRole="button"
              accessibilityLabel={`Trade on ${platform.name}`}
              onPress={() => openPlatform(platform)}
              rippleColor={colors.rippleDark}
              style={styles.primary}>
              <Image source={platform.logo} style={styles.logo} contentFit="contain" accessible={false} />
              <AppText variant="calloutSemibold" color="onBrandPrimary" numberOfLines={1} style={styles.label}>
                Trade on {platform.name}
              </AppText>
              <Icon source={require('@/assets/icons/arrow-up-right.svg')} size={iconSize.xs} color="onBrandPrimary" />
            </PressableFeedback>
            {detail.otherPlatforms.length > 0 ? (
              <PressableFeedback
                accessibilityRole="button"
                accessibilityLabel="More platforms"
                onPress={() => router.push({ pathname: '/signal-platforms-sheet', params: { id: detail.id } })}
                style={styles.more}>
                <Icon source={require('@/assets/icons/more-horizontal.svg')} size={iconSize.md} color="textPrimary" />
              </PressableFeedback>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  wrap: { gap: spacing.md, paddingTop: spacing.lg },
  note: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  primary: {
    flex: 1,
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.brandPrimary,
  },
  logo: { width: iconSize.lg, height: iconSize.lg },
  label: { flexShrink: 1 },
  more: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.pill,
    backgroundColor: colors.sheetSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
