import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { MediaImage } from '@/components/media-image';
import { TypeChip } from '@/components/type-chip';
import { mediaAspect, spacing } from '@/theme';

type ArticleHeaderProps = {
  chip?: string;
  byline: string;
  title: string;
  image?: string | null;
};

export function ArticleHeader({ chip, byline, title, image }: ArticleHeaderProps) {
  return (
    <View style={styles.wrap}>
      <BackButton />
      <MediaImage uri={image} style={styles.image} />
      <View style={styles.meta}>
        {chip ? <TypeChip label={chip} /> : null}
        <AppText variant="caption" color="articleMeta" style={styles.byline}>
          {byline}
        </AppText>
      </View>
      <AppText variant="articleTitle" accessibilityRole="header">
        {title}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.lg, alignItems: 'flex-start' },
  image: { alignSelf: 'stretch', aspectRatio: mediaAspect },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  byline: { flexShrink: 1 },
});
