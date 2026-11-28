import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { HelpCategoryPill } from '@/components/help-category-pill';
import { Screen } from '@/components/screen';
import { feedbackCategories, feedbackCopy, feedbackMaxLength } from '@/data/help';
import { radius, spacing, typography } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

const messageLines = 6;

export default function FeedbackScreen() {
  const styles = useStyles();
  const colors = useColors();
  const [category, setCategory] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const submit = () => {
    setMessage('');
    setCategory(null);
  };

  return (
    <Screen scroll topOffset={spacing.lg}
      header={
        <View style={styles.header}>
          <BackButton />
          <AppText variant="title" accessibilityRole="header">
            {feedbackCopy.title}
          </AppText>
        </View>
      }>

      <View style={styles.stack}>
        <View style={styles.group}>
          <AppText variant="bodyMedium" accessibilityRole="header">
            {feedbackCopy.categoryHeading}
          </AppText>
          <View style={styles.pills} accessibilityRole="radiogroup">
            {feedbackCategories.map((item) => (
              <HelpCategoryPill
                key={item.id}
                label={item.label}
                selected={category === item.id}
                onPress={() => setCategory(item.id)}
              />
            ))}
          </View>
        </View>

        <View style={styles.group}>
          <AppText variant="bodyMedium" accessibilityRole="header">
            {feedbackCopy.messageHeading}
          </AppText>
          <TextInput
            multiline
            value={message}
            onChangeText={setMessage}
            maxLength={feedbackMaxLength}
            accessibilityLabel={feedbackCopy.messageHeading}
            placeholder={feedbackCopy.placeholder}
            placeholderTextColor={colors.placeholderText}
            selectionColor={colors.brandText}
            textAlignVertical="top"
            style={styles.input}
          />
          <AppText variant="footnote" color="textTertiary" tabular>
            {`${message.length} / ${feedbackMaxLength}`}
          </AppText>
        </View>

        <AppText variant="footnote" color="sheetSubtitle">
          {feedbackCopy.note}
        </AppText>

        <Button label={feedbackCopy.submit} disabled={message.trim().length === 0} onPress={submit} />
      </View>
    </Screen>
  );
}

const useStyles = createStyles((colors) => ({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  stack: { marginTop: spacing.xxl, gap: spacing.xxl },
  group: { gap: spacing.md },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  input: {
    ...typography.subhead,
    color: colors.textPrimary,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: typography.subhead.lineHeight * messageLines + spacing.xxl,
  },
}));
