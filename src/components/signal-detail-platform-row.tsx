import { Image } from 'expo-image';
import { Linking, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import type { SignalPlatform } from '@/data/signal-detail-types';
import { iconSize, radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { isSafeAppUrl, openWebUrl } from '@/utils/safe-open';

export async function openPlatform(platform: SignalPlatform) {
  try {
    if (!isSafeAppUrl(platform.appUrl)) throw new Error('no usable app link');
    await Linking.openURL(platform.appUrl);
  } catch {
    await openWebUrl(platform.url);
  }
}

export function SignalDetailPlatformRow({ platform }: { platform: SignalPlatform }) {
  const styles = useStyles();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`Trade on ${platform.name}`}
      onPress={() => openPlatform(platform)}
      style={styles.row}>
      <View style={styles.leading}>
        <View style={[styles.plate, platform.plate === 'dark' ? styles.plateDark : styles.plateLight]}>
          <Image source={platform.logo} style={styles.logo} contentFit="contain" accessible={false} />
        </View>
        <AppText variant="body" numberOfLines={1} style={styles.label}>
          Trade on {platform.name}
        </AppText>
      </View>
      <Icon source={require('@/assets/icons/arrow-up-right.svg')} size={iconSize.md} />
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: touchTarget + spacing.sm,
    paddingVertical: spacing.sm,
  },
  leading: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexShrink: 1 },
  plate: { width: spacing.xxxl, height: spacing.xxxl, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  plateLight: { backgroundColor: colors.logoPlate },
  plateDark: { backgroundColor: colors.logoPlateDark },
  logo: { width: spacing.xxxl - spacing.sm, height: spacing.xxxl - spacing.sm },
  label: { flexShrink: 1 },
}));
