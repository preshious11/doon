import { Image } from 'expo-image';
import { Text, View } from 'react-native';

import type { PairIconSpec } from '@/data/types';
import { fontFamily, iconSize } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

const OVERLAP = 0.4;
const REFERENCE_SIZE = 18;
const IMAGE_ASPECT = 25 / 18;

// Relative luminance of a #RRGGBB colour, used to pick readable text for a coin disc.
function luminance(hex: string): number {
  const channel = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

type PairIconProps = {
  icon: PairIconSpec;
  size?: number;
};

export function PairIcon({ icon, size = iconSize.md }: PairIconProps) {
  const styles = useStyles();
  const colors = useColors();
  if (icon.kind === 'image') {
    return (
      <Image
        source={require('@/assets/images/coin-btc-usdt.png')}
        style={{ width: size * IMAGE_ASPECT, height: size }}
        contentFit="contain"
        accessible={false}
      />
    );
  }

  const step = size * OVERLAP;
  const width = size + (icon.legs.length - 1) * step;
  return (
    <View style={{ width, height: size }} accessible={false}>
      {icon.legs.map((leg, i) => {
        const plate = leg.plate === 'dark' ? colors.logoPlateDark : leg.plate === 'light' ? colors.logoPlate : 'transparent';
        // Whichever of the light or dark text reads better on this disc.
        const discLuminance = luminance(leg.color);
        const contrast = (other: string) => {
          const [a, b] = [discLuminance, luminance(other)].sort((x, y) => y - x);
          return (a + 0.05) / (b + 0.05);
        };
        const textColor = contrast(colors.onCoin) >= contrast(colors.logoPlateDark) ? colors.onCoin : colors.logoPlateDark;
        return (
          <View
            key={`${leg.char}-${i}`}
            style={[
              styles.disc,
              {
                left: i * step,
                width: size,
                height: size,
                borderRadius: size / 2,
                backgroundColor: leg.logo ? plate : leg.color,
              },
            ]}>
            {leg.logo ? (
              <Image
                source={leg.logo}
                style={{ width: size, height: size, borderRadius: size / 2 }}
                contentFit={leg.plate ? 'contain' : 'cover'}
                accessible={false}
              />
            ) : (
              <Text
                style={[
                  styles.char,
                  { color: textColor },
                  { fontSize: leg.fontSize ? (leg.fontSize * size) / REFERENCE_SIZE : size * (leg.char.length > 1 ? 0.45 : 0.5) },
                ]}
                allowFontScaling={false}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}>
                {leg.char}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = createStyles(() => ({
  disc: { position: 'absolute', top: 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  char: { fontFamily: fontFamily.bold, textAlign: 'center', width: '90%' },
}));
