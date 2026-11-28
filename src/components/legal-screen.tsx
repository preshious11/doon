import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import { useLegalForReading } from '@/lib/legal';
import { spacing } from '@/theme';

// A document to read, with nothing to agree to here. The text comes from the backend (the current version).
export function LegalScreen({ kind }: { kind: 'terms' | 'privacy' }) {
  const state = useLegalForReading();
  const view = state.status === 'ready' ? state.documents.find((doc) => doc.kind === kind) : undefined;
  return (
    <Screen scroll topOffset={spacing.lg}>
      <View style={styles.header}>
        <BackButton />
        {view ? (
          <AppText variant="title" accessibilityRole="header">
            {view.title}
          </AppText>
        ) : null}
      </View>
      {state.status === 'loading' ? <ActivityIndicator style={styles.stack} /> : null}
      {view ? (
        <View style={styles.stack}>
          <AppText variant="footnote" color="textTertiary">
            {view.document.updated}
          </AppText>
          {view.document.sections.map((section) => (
            <View key={section.heading} style={styles.section}>
              <AppText variant="bodyMedium" accessibilityRole="header">
                {section.heading}
              </AppText>
              <AppText variant="subheadMedium" color="textSecondary">
                {section.body}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  stack: { marginTop: spacing.xxl, gap: spacing.xxl },
  section: { gap: spacing.sm },
});
