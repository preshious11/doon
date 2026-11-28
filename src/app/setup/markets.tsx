import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { OptionCard } from '@/components/option-card';
import { SetupStep } from '@/components/setup-step';
import { marketOptions } from '@/content/setup-options';
import { useSetup } from '@/state/setup-context';
import { spacing } from '@/theme';
import { useCopy } from '@/lib/copy';

export default function MarketsScreen() {
  const t = useCopy();
  const { markets, toggleMarket } = useSetup();
  const rows = [marketOptions.slice(0, 2), marketOptions.slice(2, 4), marketOptions.slice(4, 5)];

  return (
    <SetupStep
      step={1}
      hint={t('setup.markets.line')}
      title={t('setup.markets.title')}
      nextLabel={t('setup.markets.button')}
      nextDisabled={markets.length === 0}
      onNext={() => router.push('/setup/platforms')}>
      {rows.map((row, i) => (
        <View key={i} style={styles.row}>
          {row.map((option) => (
            <OptionCard
              key={option.id}
              mode="checkbox"
              label={option.label}
              icon={option.icon}
              selected={markets.includes(option.id)}
              onPress={() => toggleMarket(option.id)}
            />
          ))}
          {row.length === 1 ? <View style={styles.spacer} /> : null}
        </View>
      ))}
    </SetupStep>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm },
  spacer: { flex: 1 },
});
