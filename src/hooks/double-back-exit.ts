import { useFocusEffect, usePathname } from 'expo-router';
import { useCallback, useRef } from 'react';
import { BackHandler, Platform, ToastAndroid } from 'react-native';

import { copy } from '@/lib/copy';

const WINDOW_MS = 2000;

// Android only. On the Home tab, the first back press shows a short hint and a second one within two seconds closes the app.
// On any other tab, back still goes to Home as before.
export function useDoubleBackToExit() {
  const pathname = usePathname();
  const lastPress = useRef(0);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return undefined;
      const onBack = () => {
        if (pathname !== '/home') return false;
        const now = Date.now();
        if (now - lastPress.current < WINDOW_MS) return false;
        lastPress.current = now;
        ToastAndroid.show(copy('exit.hint'), ToastAndroid.SHORT);
        return true;
      };
      const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
      return () => sub.remove();
    }, [pathname]),
  );
}
