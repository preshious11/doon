import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TermsAgreement } from '@/components/terms-agreement';
import { sheetRadius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

// The agreement for a new sign-up, in a modal that covers almost the whole screen. Nothing is created until Accept.
export function TermsModal({
  visible,
  busy,
  error,
  onAccept,
  onDecline,
}: {
  visible: boolean;
  busy: boolean;
  error?: string;
  onAccept: (version: string) => void;
  onDecline: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent onRequestClose={onDecline}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { marginTop: insets.top + spacing.lg, paddingBottom: insets.bottom }]}>
          <TermsAgreement mode="signUp" busy={busy} error={error} onAccept={onAccept} onDecline={onDecline} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = createStyles((colors) => ({
  backdrop: { flex: 1, backgroundColor: colors.scrim },
  sheet: { flex: 1, backgroundColor: colors.sheetSurface, borderTopLeftRadius: sheetRadius, borderTopRightRadius: sheetRadius, overflow: 'hidden' },
}));
