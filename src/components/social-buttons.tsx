import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { useAuth } from '@/state/auth-context';
import { iconSize, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

export function SocialButtons() {
  const styles = useStyles();
  const { session, signInWithGoogle } = useAuth();
  const [loading, setLoading] = useState(false);
  const starting = useRef(false);

  useEffect(() => {
    if (session) router.replace('/');
  }, [session]);

  const handleGoogle = async () => {
    // A second tap before the first has started would open a second sign-in window.
    if (starting.current) return;
    starting.current = true;
    setLoading(true);
    try {
      const { error } = await signInWithGoogle();
      if (error) Alert.alert('Google Sign-In', error);
    } finally {
      starting.current = false;
      setLoading(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <AppText variant="footnote" color="textTertiary">
        Or continue with
      </AppText>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Continue with Google"
          onPress={handleGoogle}
          disabled={loading}
          style={[styles.circle, styles.activeCircle]}>
          {loading ? (
            <ActivityIndicator size="small" />
          ) : (
            <Icon source={require('@/assets/icons/google.svg')} size={iconSize.lg} />
          )}
        </Pressable>
        <Pressable
          disabled
          accessibilityRole="button"
          accessibilityLabel="Continue with Apple, coming soon"
          accessibilityState={{ disabled: true }}
          style={styles.circle}>
          <Icon source={require('@/assets/icons/apple.svg')} size={iconSize.lg} color="textPrimary" />
        </Pressable>
      </View>
      <AppText variant="caption" color="textTertiary">
        Apple sign in coming soon
      </AppText>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  wrap: { alignItems: 'center', gap: spacing.xxl },
  row: { flexDirection: 'row', gap: spacing.xxl },
  circle: {
    width: spacing.xxxl * 2,
    height: spacing.xxxl * 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.6,
    marginBottom: -spacing.sm,
  },
  activeCircle: {
    opacity: 1,
    borderColor: colors.border,
  },
}));
