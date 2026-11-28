import { router } from 'expo-router';

import { AppText } from '@/components/app-text';
import { MediaImage } from '@/components/media-image';
import { PressableFeedback } from '@/components/pressable-feedback';
import type { Lesson } from '@/data/types';
import { useLayout } from '@/hooks/use-layout';
import { mediaAspect, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { trimToSentence } from '@/utils/text';

function useLessonCardWidth() {
  const { columnWidth, padding } = useLayout();
  return Math.round((columnWidth - padding * 2) * 0.62);
}

type LessonCardProps = {
  lesson: Lesson;
  full?: boolean;
};

export function LessonCard({ lesson, full = false }: LessonCardProps) {
  const styles = useStyles();
  const railWidth = useLessonCardWidth();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${lesson.title}, ${lesson.source}${lesson.minutes ? `, ${lesson.minutes} minute read` : ''}`}
      onPress={() => router.push({ pathname: '/learn/[id]', params: { id: lesson.id } })}
      style={[styles.card, full ? null : { width: railWidth }]}>
      <MediaImage uri={lesson.cover} style={full ? styles.imageFull : styles.imageRail} />
      <AppText variant="headline" numberOfLines={2}>
        {lesson.title}
      </AppText>
      {lesson.summary ? (
        <AppText variant="footnote" color="textSecondary" numberOfLines={2}>
          {trimToSentence(lesson.summary, 110)}
        </AppText>
      ) : null}
      <AppText variant="caption" color="textTertiary" numberOfLines={1} style={styles.source}>
        {lesson.source}
        {lesson.minutes ? ` · ${lesson.minutes} min read` : ''}
      </AppText>
    </PressableFeedback>
  );
}

const useStyles = createStyles((colors) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.md,
  },
  imageRail: { aspectRatio: mediaAspect },
  imageFull: { aspectRatio: mediaAspect },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  source: { flexShrink: 1 },
}));
