import { StyleSheet } from 'react-native';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import { spacing } from '@/theme';
import { hitSlopFor } from '@/utils/hit-slop';

const LINK_HEIGHT = spacing.xxxl + spacing.xs;

type TextLinkProps = {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
};

export function TextLink({ label, onPress, accessibilityLabel }: TextLinkProps) {
  return (
    <PressableFeedback
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      hitSlop={hitSlopFor(LINK_HEIGHT)}
      style={styles.link}>
      <AppText variant="footnote" color="brandText">
        {label}
      </AppText>
    </PressableFeedback>
  );
}

const styles = StyleSheet.create({
  link: {
    paddingVertical: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
  },
});
