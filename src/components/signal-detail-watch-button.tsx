import { StyleSheet } from 'react-native';

import { GlassSurface } from '@/components/glass-surface';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { useSetup } from '@/state/setup-context';
import { iconSize, radius, touchTarget } from '@/theme';

export function SignalDetailWatchButton({ pair }: { pair: string }) {
  const { watchlist, toggleWatch } = useSetup();
  const watched = watchlist.includes(pair);

  return (
    <GlassSurface style={styles.surface}>
      <PressableFeedback
        accessibilityRole="button"
        accessibilityLabel={watched ? `Remove ${pair} from watchlist` : `Add ${pair} to watchlist`}
        accessibilityState={{ selected: watched }}
        onPress={() => toggleWatch(pair)}
        style={styles.button}>
        <Icon
          source={watched ? require('@/assets/icons/star.svg') : require('@/assets/icons/star-outline.svg')}
          size={iconSize.md}
          color="textSecondary"
        />
      </PressableFeedback>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  surface: { width: touchTarget, height: touchTarget, borderRadius: radius.pill, overflow: 'hidden' },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
