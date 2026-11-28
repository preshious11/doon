import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { SheetButton, SheetFrame } from '@/components/sheet-parts';
import { spacing } from '@/theme';
import { useCopy } from '@/lib/copy';

export default function AccountVerifiedScreen() {
  const t = useCopy();
  const setUp = () => {
    router.dismiss();
    // The sign-up and code screens are done with; setup starts a fresh stack.
    if (router.canGoBack()) router.dismissAll();
    router.replace('/setup/experience');
  };

  return (
    <SheetFrame
      title={t('verified.title')}
      subtitle={t('verified.subtitle')}
      footer={
        <SheetButton
          label={t('verified.button')}
          tone="primary"
          onPress={setUp}
        />
      }>
      <View style={styles.artWrap}>
        <Image
          source={require('@/assets/images/account-verified.png')}
          style={styles.art}
          contentFit="contain"
          accessible={false}
        />
        <AppText variant="footnote" color="sheetSubtitle" style={styles.center}>
          {t('verified.body')}
        </AppText>
      </View>
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  artWrap: {
    alignItems: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  art: {
    width: spacing.xxxl * 2.5,
    height: spacing.xxxl * 2.5,
  },
  center: {
    textAlign: 'center',
  },
});
