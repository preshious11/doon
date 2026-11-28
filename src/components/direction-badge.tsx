import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import type { Direction } from '@/data/types';
import { iconSize } from '@/theme';

type DirectionArrowProps = {
  direction: Direction;
  size?: number;
  neutral?: boolean; // Buy or Sell, not profit or loss
};

export function DirectionArrow({ direction, size = iconSize.xs, neutral = false }: DirectionArrowProps) {
  return (
    <View style={direction === 'down' ? styles.down : undefined}>
      <Icon
        source={require('@/assets/icons/arrow-up-right.svg')}
        size={size}
        color={neutral ? 'textSecondary' : direction === 'up' ? 'positive' : 'negative'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  down: { transform: [{ rotate: '90deg' }] },
});
