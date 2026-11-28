import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import type { LegalDocument } from '@/data/legal';
import { spacing } from '@/theme';

export function LegalScreen({ title, document }: { title: string; document: LegalDocument }) {
  return (
    <Screen scroll topOffset={spacing.lg}>
      <View style={styles.header}>
        <BackButton />
        <AppText variant="title" accessibilityRole="header">
          {title}
        </AppText>
      </View>
      <View style={styles.stack}>
        <AppText variant="footnote" color="textTertiary">
          {document.updated}
        </AppText>
        {document.sections.map((section) => (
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
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  stack: { marginTop: spacing.xxl, gap: spacing.xxl },
  section: { gap: spacing.sm },
});
