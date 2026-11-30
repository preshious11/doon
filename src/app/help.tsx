import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { ContactUsRow } from '@/components/contact-us-row';
import { Screen } from '@/components/screen';
import { SettingsRow, SettingsSection } from '@/components/settings-list';
import { helpTopics } from '@/data/help';
import { spacing } from '@/theme';

export default function HelpScreen() {
  return (
    <Screen scroll topOffset={spacing.lg}
      header={
        <View style={styles.header}>
          <BackButton />
          <AppText variant="title" accessibilityRole="header">
            Help and feedback
          </AppText>
        </View>
      }>

      <View style={styles.stack}>
        <SettingsSection title="Help topics">
          {helpTopics.map((topic) => (
            <SettingsRow
              key={topic.id}
              label={topic.label}
              icon={topic.icon}
              onPress={() => router.push({ pathname: '/help/[topic]', params: { topic: topic.id } })}
            />
          ))}
        </SettingsSection>

        <SettingsSection title="Get in touch">
          <SettingsRow
            label="Send feedback"
            icon={require('@/assets/icons/help-feedback.svg')}
            onPress={() => router.push('/help/feedback')}
          />
          <SettingsRow
            label="Contact support"
            icon={require('@/assets/icons/mail.svg')}
            onPress={() => router.push('/help/contact')}
          />
          <ContactUsRow />
        </SettingsSection>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  stack: { marginTop: spacing.xxl, gap: spacing.xxl },
});
