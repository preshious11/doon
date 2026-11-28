import * as Linking from 'expo-linking';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { contactCopy } from '@/data/help';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export default function ContactSupportScreen() {
  const styles = useStyles();
  const openMail = () => {
    Linking.openURL(`mailto:${contactCopy.email}`).catch(() => undefined);
  };

  return (
    <Screen scroll topOffset={spacing.lg}
      header={
        <View style={styles.header}>
          <BackButton />
          <AppText variant="title" accessibilityRole="header">
            {contactCopy.title}
          </AppText>
        </View>
      }>

      <View style={styles.stack}>
        <View style={styles.card}>
          <AppText variant="footnote" color="sheetSubtitle">
            {contactCopy.cardLabel}
          </AppText>
          <AppText variant="headline" selectable>
            {contactCopy.email}
          </AppText>
          <AppText variant="footnote" color="sheetSubtitle">
            {contactCopy.reply}
          </AppText>
        </View>

        <View style={styles.group}>
          <AppText variant="bodyMedium" accessibilityRole="header">
            {contactCopy.includeHeading}
          </AppText>
          <View style={[styles.card, styles.list]}>
            {contactCopy.includeItems.map((item) => (
              <View key={item} style={styles.item}>
                <AppText variant="subhead">{'•'}</AppText>
                <AppText variant="subhead" style={styles.itemText}>
                  {item}
                </AppText>
              </View>
            ))}
          </View>
        </View>

        <Button label={contactCopy.submit} onPress={openMail} />

        <AppText variant="footnote" color="sheetSubtitle">
          {contactCopy.note}
        </AppText>
      </View>
    </Screen>
  );
}

const useStyles = createStyles((colors) => ({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  stack: { marginTop: spacing.xxl, gap: spacing.xxl },
  group: { gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.xs },
  list: { gap: spacing.sm },
  item: { flexDirection: 'row', gap: spacing.md },
  itemText: { flex: 1 },
}));
