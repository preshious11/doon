import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { SheetButton, SheetFrame } from '@/components/sheet-parts';
import { spacing } from '@/theme';

export default function AccountVerifiedScreen() {
  const setUp = () => {
    router.dismiss();
    // The sign-up and code screens are done with; setup starts a fresh stack.
    if (router.canGoBack()) router.dismissAll();
    router.replace('/setup/experience');
  };

  return (
    <SheetFrame
      title="Account verified"
      subtitle="Congratulations! Your account has been verified successfully."
      footer={
        <SheetButton
          label="Setup account"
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
          You are all set to customize your experience, pick your preferred markets, and build your watchlist.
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
