import { router } from 'expo-router';

import { AppText } from '@/components/app-text';
import { PressableFeedback } from '@/components/pressable-feedback';
import { store } from '@/data/store';
import { ruleLessonId } from '@/lib/rule-lessons';
import { useCopy } from '@/lib/copy';
import { touchTarget } from '@/theme';

/** "What is this?": opens the short lesson on the rule that produced the signal. Hidden when that rule has no lesson. */
export function RuleLessonLink({ signalId }: { signalId: string }) {
  const t = useCopy();
  const { signals, lessons } = store.get();
  const rule = signals.find((row) => row.id === signalId)?.rule;
  const lessonId = rule ? ruleLessonId(rule) : undefined;
  if (!lessonId || !lessons.some((lesson) => lesson.id === lessonId)) return null;
  return (
    <PressableFeedback
      accessibilityRole="link"
      accessibilityLabel={t('lesson.rule.link')}
      onPress={() => router.push({ pathname: '/learn/[id]', params: { id: lessonId } })}
      style={{ minHeight: touchTarget, justifyContent: 'center', alignSelf: 'flex-start' }}>
      <AppText variant="bodyMedium" color="link">
        {t('lesson.rule.link')}
      </AppText>
    </PressableFeedback>
  );
}
