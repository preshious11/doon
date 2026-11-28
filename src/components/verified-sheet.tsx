import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { useCopy } from '@/lib/copy';
import { isNewAccount } from '@/lib/terms';
import { useAuth } from '@/state/auth-context';
import { useSetup } from '@/state/setup-context';
import { sheetRadius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

// A new account is made at most this long ago for the "Email confirmed" sheet to appear.
const FRESH_MS = 15 * 60_000;

// Figma frame "Account verified": a short sheet with the picture, a centred title and line, and the button. It appears once, right
// after a new account is confirmed, over the first setup step. It is an overlay, so it does not depend on which screen is open
// underneath (the app rebuilds its screens when the account's data loads, and a sheet cannot be the only screen).
export function VerifiedHost({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { loaded, onboardingDone } = useSetup();
  // Remembers which account has dismissed the sheet, so a different account is shown it again.
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const [openedAt] = useState(() => Date.now());
  const userId = session?.user.id;
  const visible = Boolean(userId) && loaded && !onboardingDone && dismissedFor !== userId && isNewAccount(session?.user.created_at, openedAt, FRESH_MS);
  return (
    <>
      {children}
      <VerifiedSheet visible={visible} onSetUp={() => setDismissedFor(userId ?? null)} />
    </>
  );
}

function VerifiedSheet({ visible, onSetUp }: { visible: boolean; onSetUp: () => void }) {
  const t = useCopy();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent onRequestClose={onSetUp}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
          <Image source={require('@/assets/images/account-verified.png')} style={styles.art} contentFit="contain" accessible={false} />
          <View style={styles.text}>
            <AppText variant="title3Semibold" accessibilityRole="header" style={styles.center}>
              {t('verified.title')}
            </AppText>
            <AppText variant="footnote" color="sheetSubtitle" style={styles.center}>
              {t('verified.subtitle')}
            </AppText>
          </View>
          <View style={styles.button}>
            <Button label={t('verified.button')} onPress={onSetUp} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = createStyles((colors) => ({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  sheet: {
    backgroundColor: colors.sheetSurface,
    borderTopLeftRadius: sheetRadius,
    borderTopRightRadius: sheetRadius,
    paddingTop: spacing.xxl,
    paddingHorizontal: spacing.lg,
    gap: spacing.xxl,
    alignItems: 'center',
  },
  art: { width: spacing.xxxl * 2.5, height: spacing.xxxl * 2.5 },
  text: { gap: spacing.sm, alignItems: 'center', alignSelf: 'stretch' },
  center: { textAlign: 'center' },
  button: { alignSelf: 'stretch' },
}));
