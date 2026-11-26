import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Platform, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { radius, sheetRadius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export default function AccountVerifiedScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  const setUp = () => {
    router.dismiss();
    router.replace('/setup/experience');
  };

  return (
    <SafeAreaView>
    <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.sm }]}>
      {Platform.OS === 'android' ? <View style={styles.grabber} /> : null}
      <Image
        source={require('@/assets/images/account-verified.png')}
        style={styles.art}
        contentFit="contain"
        accessible={false}
      />
      <View style={styles.copy}>
        <AppText variant="title3Sans" style={styles.center} accessibilityRole="header">
          Account verified
        </AppText>
        <AppText variant="footnote" color="textSecondary" style={styles.center}>
          Congratulations!! Your account has been verified successfully
        </AppText>
      </View>
      <View style={styles.button}>
        <Button label="Setup account" onPress={setUp} />
      </View>
    </View>
    </SafeAreaView>
  );
}

const useStyles = createStyles((colors) => ({
  sheet: {
    backgroundColor: colors.sheet,
    borderTopLeftRadius: sheetRadius,
    borderTopRightRadius: sheetRadius,
    overflow: 'hidden',
    paddingHorizontal: spacing.lg,
    paddingTop: Platform.OS === 'android' ? spacing.sm : spacing.xxxl,
    alignItems: 'center',
    gap: spacing.xl,
  },
  grabber: {
    width: 36,
    height: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.sheetDivider,
    alignSelf: 'center',
    marginBottom: spacing.xs,
  },
  art: { width: spacing.xxxl * 2.5, height: spacing.xxxl * 2.5 },
  copy: { gap: spacing.md, paddingHorizontal: spacing.xxl },
  center: { textAlign: 'center' },
  button: { alignSelf: 'stretch' },
}));
