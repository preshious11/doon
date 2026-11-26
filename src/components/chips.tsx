import { Image, type ImageSource } from 'expo-image';
import { Platform, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { iconSize, minTouchTarget, radius, spacing } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

const minHeight = Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android });

type PlatformChipProps = {
  label: string;
  logo: ImageSource | number;
  plate?: 'light' | 'dark';
  selected: boolean;
  onPress: () => void;
};

export function PlatformChip({ label, logo, plate, selected, onPress }: PlatformChipProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <PressableFeedback
      haptic="selection"
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      rippleColor={selected ? colors.rippleDark : colors.rippleLight}
      style={[styles.chip, styles.platformChip, selected ? styles.selectedFill : styles.idle]}>
      <View style={[styles.plate, plate === 'dark' && styles.plateDark]}>
        <Image source={logo} style={styles.plateLogo} contentFit="contain" accessible={false} />
      </View>
      <AppText variant="footnoteMedium" color={selected ? 'onBrandPrimary' : 'textSecondary'}>
        {label}
      </AppText>
    </PressableFeedback>
  );
}

type WatchChipProps = {
  symbol: string;
  watching: boolean;
  onPress: () => void;
};

export function WatchChip({ symbol, watching, onPress }: WatchChipProps) {
  const styles = useStyles();
  return (
    <PressableFeedback
      haptic="selection"
      accessibilityRole="checkbox"
      accessibilityLabel={symbol}
      accessibilityState={{ checked: watching }}
      accessibilityHint={watching ? 'Double tap to remove from your watchlist' : 'Double tap to add to your watchlist'}
      onPress={onPress}
      style={[styles.chip, styles.watchChip, watching ? styles.selectedFill : styles.idle]}>
      <AppText variant="footnoteMedium" color={watching ? 'onBrandPrimary' : 'textSecondary'}>
        {symbol}
      </AppText>
      <View>
        <Icon
          source={watching ? require('@/assets/icons/circle-check.svg') : require('@/assets/icons/add.svg')}
          size={iconSize.md}
          color={watching ? 'onBrandPrimary' : 'textTertiary'}
        />
      </View>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  plate: {
    width: iconSize.lg,
    height: iconSize.lg,
    borderRadius: radius.sm,
    backgroundColor: colors.logoPlate,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plateDark: { backgroundColor: colors.logoPlateDark },
  plateLogo: { width: iconSize.md, height: iconSize.md },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight,
    borderRadius: radius.pill,
    paddingVertical: spacing.sm,
    borderWidth: 2,
  },
  platformChip: { paddingHorizontal: spacing.xxl, gap: spacing.md },
  watchChip: { paddingHorizontal: spacing.md, gap: spacing.sm },
  idle: { backgroundColor: colors.surfaceOption, borderColor: colors.chipBorder },
  selectedFill: { backgroundColor: colors.brandPrimary, borderColor: colors.brandText },
}));
