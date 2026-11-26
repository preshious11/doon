import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { GlassSurface } from '@/components/glass-surface';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { iconSize, radius, touchTarget } from '@/theme';

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/home');
}

export function BackButton() {
  return (
    <GlassSurface style={styles.surface}>
      <PressableFeedback
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={goBack}
        style={styles.button}>
        <Icon source={require('@/assets/icons/chevron-left.svg')} size={iconSize.md} color="textPrimary" />
      </PressableFeedback>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  surface: { width: touchTarget, height: touchTarget, borderRadius: radius.pill, overflow: 'hidden' },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
