import type { ImageSource } from 'expo-image';
import { ActivityIndicator, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { iconSize, radius, spacing, touchTarget, readingWidth } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';

const BADGE_SMALL = spacing.xxl * 2;
const BADGE_LARGE = spacing.xxxl * 2;

type StateMessageProps =
  | { kind: 'loading'; label?: string }
  | {
      kind: 'empty' | 'error';
      title: string;
      body?: string;
      actionLabel?: string;
      onAction?: () => void;
      icon?: ImageSource | number;
      iconSize?: 'sm' | 'lg';
      iconFill?: 'surface' | 'surfaceAlt';
      actionStyle?: 'button' | 'link';
    };

export function StateMessage(props: StateMessageProps) {
  const styles = useStyles();
  const colors = useColors();
  if (props.kind === 'loading') {
    return (
      <View style={styles.wrap} accessibilityLiveRegion="polite">
        <ActivityIndicator color={colors.brandText} />
        <AppText variant="footnote" color="textSecondary">
          {props.label ?? 'Loading'}
        </AppText>
      </View>
    );
  }

  const badge = props.iconSize === 'sm' ? BADGE_SMALL : BADGE_LARGE;
  const hasIcon = props.icon !== undefined;

  return (
    <View style={styles.wrap} accessibilityLiveRegion={props.kind === 'error' ? 'assertive' : 'polite'}>
      {hasIcon ? (
        <View
          style={[
            styles.badge,
            { width: badge, height: badge, backgroundColor: colors[props.iconFill ?? 'surface'] },
          ]}>
          <Icon source={props.icon as ImageSource | number} size={iconSize.lg} color="textSecondary" />
        </View>
      ) : null}
      <AppText variant="headline" balanced style={styles.center}>
        {props.title}
      </AppText>
      {props.body ? (
        <AppText variant="footnote" color="textSecondary" balanced style={[styles.center, { maxWidth: readingWidth.headline }]}>
          {props.body}
        </AppText>
      ) : null}
      {props.actionLabel && props.onAction ? (
        props.actionStyle === 'link' ? (
          <PressableFeedback
            accessibilityRole="link"
            accessibilityLabel={props.actionLabel}
            onPress={props.onAction}
            style={styles.link}>
            <AppText variant="calloutSemibold" color="brandText">
              {props.actionLabel}
            </AppText>
          </PressableFeedback>
        ) : (
          <View style={hasIcon ? styles.actionCentered : styles.action}>
            <Button label={props.actionLabel} onPress={props.onAction} />
          </View>
        )
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  wrap: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg },
  center: { textAlign: 'center' },
  badge: { alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  action: { alignSelf: 'stretch', marginTop: spacing.sm },
  actionCentered: { alignSelf: 'center', minWidth: BADGE_LARGE * 2, marginTop: spacing.sm },
  link: { minHeight: touchTarget, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.lg },
}));
