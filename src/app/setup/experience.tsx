import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { OptionCard } from '@/components/option-card';
import { SetupStep } from '@/components/setup-step';
import { experienceOptions } from '@/content/setup-options';
import { useSetup } from '@/state/setup-context';
import { spacing } from '@/theme';
import { useCopy } from '@/lib/copy';

export default function ExperienceScreen() {
  const t = useCopy();
  const { experience, setExperience } = useSetup();
  const rows = [experienceOptions.slice(0, 2), experienceOptions.slice(2, 4)];

  return (
    <SetupStep
      step={0}
      hint={t('setup.experience.line')}
      title={t('setup.experience.title')}
      nextLabel={t('setup.experience.button')}
      nextDisabled={experience === null}
      onNext={() => router.push('/setup/markets')}>
      {rows.map((row, i) => (
        <View key={i} style={styles.row}>
          {row.map((option) => (
            <OptionCard
              key={option.id}
              mode="radio"
              label={option.label}
              icon={option.icon}
              selected={experience === option.id}
              onPress={() => setExperience(option.id)}
            />
          ))}
        </View>
      ))}
    </SetupStep>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm },
});
