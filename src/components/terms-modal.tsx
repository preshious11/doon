import { Modal, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { PressableFeedback } from '@/components/pressable-feedback';
import { TermsAgreement } from '@/components/terms-agreement';
import { useCopy } from '@/lib/copy';
import { iconSize, minTouchTarget, sheetRadius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

// The agreement, presented the way the platform presents a sheet: a page sheet on iOS (standard top gap and grabber), and on Android a
// bottom sheet with a gap at the top and rounded top corners. It has a header with the title and a close control, and a bottom bar that
// respects the bottom inset. Closing is the same as Decline. Nothing is created until Accept.
export function TermsModal({
  visible,
  mode = 'signUp',
  busy,
  error,
  onAccept,
  onDecline,
}: {
  visible: boolean;
  mode?: 'signUp' | 'returning';
  busy: boolean;
  error?: string;
  onAccept: (version: string) => void;
  onDecline: () => void;
}) {
  const t = useCopy();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const ios = Platform.OS === 'ios';
  const title = mode === 'returning' ? t('legal.returning.title') : t('legal.modal.title');
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={!ios}
      presentationStyle={ios ? 'pageSheet' : undefined}
      statusBarTranslucent={!ios}
      onRequestClose={onDecline}>
      <View style={ios ? styles.iosRoot : styles.backdrop}>
        <View style={[styles.sheet, !ios && { marginTop: insets.top + spacing.xxl }, { paddingBottom: insets.bottom }]}>
          {ios ? null : <View style={styles.grabber} />}
          <View style={styles.header}>
            <AppText variant="title3Semibold" accessibilityRole="header" style={styles.title} numberOfLines={2}>
              {title}
            </AppText>
            <PressableFeedback accessibilityRole="button" accessibilityLabel={t('legal.close')} onPress={onDecline} disabled={busy} style={styles.close}>
              <Icon source={require('@/assets/icons/cancel-x.svg')} size={iconSize.md} color="textSecondary" />
            </PressableFeedback>
          </View>
          <TermsAgreement mode={mode} showTitle={false} busy={busy} error={error} onAccept={onAccept} onDecline={onDecline} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = createStyles((colors) => ({
  iosRoot: { flex: 1, backgroundColor: colors.sheetSurface },
  backdrop: { flex: 1, backgroundColor: colors.scrim },
  sheet: { flex: 1, backgroundColor: colors.sheetSurface, borderTopLeftRadius: sheetRadius, borderTopRightRadius: sheetRadius, overflow: 'hidden' },
  grabber: { alignSelf: 'center', width: spacing.xxxl, height: spacing.xs, borderRadius: spacing.xs / 2, backgroundColor: colors.sheetDivider, marginTop: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  title: { flex: 1 },
  close: {
    minWidth: Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android }),
    minHeight: Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android }),
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
