import { Redirect } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { StepIndicator } from '@/components/step-indicator';
import { useSetup } from '@/state/setup-context';
import { spacing, touchTarget } from '@/theme';

type SetupStepProps = {
  step: number;
  hint: string;
  title: string;
  nextLabel?: string;
  nextDisabled?: boolean;
  onNext: () => void;
  onSkip?: () => void;
  children: ReactNode;
};

export function SetupStep({
  step,
  hint,
  title,
  nextLabel = 'Next',
  nextDisabled = false,
  onNext,
  onSkip,
  children,
}: SetupStepProps) {
  const { loaded, onboardingDone, pending } = useSetup();
  // A person who has finished setup never sees these steps again, even by pressing Back.
  if (loaded && onboardingDone) return <Redirect href="/home" />;
  return (
    <Screen
      glow="top"
      scroll
      topOffset={spacing.xxxl * 2}
      footer={<Button label={nextLabel} onPress={onNext} disabled={nextDisabled || pending} />}>
      <View style={styles.progressRow}>
        <StepIndicator current={step} />
        {onSkip ? (
          <PressableFeedback accessibilityRole="button" accessibilityLabel="Skip this step" onPress={onSkip} style={styles.skip}>
            <AppText variant="footnoteMedium" color="textPrimary">
              Skip
            </AppText>
          </PressableFeedback>
        ) : null}
      </View>
      <AppText variant="footnote" color="textTertiary" style={styles.hint}>
        {hint}
      </AppText>
      <AppText variant="titleSans" style={styles.title} accessibilityRole="header">
        {title}
      </AppText>
      <View style={styles.content}>{children}</View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: touchTarget,
    marginVertical: -(touchTarget - spacing.sm) / 2,
  },
  skip: {
    minHeight: touchTarget,
    minWidth: touchTarget,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  hint: { marginTop: spacing.sm },
  title: { marginTop: spacing.sm, maxWidth: '90%' },
  content: { marginTop: spacing.xxl, gap: spacing.lg },
});
