import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import { SpecialGothicExpandedOne_400Regular } from '@expo-google-fonts/special-gothic-expanded-one';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';

import { StateMessage } from '@/components/state-message';
import { AuthProvider, useAuth } from '@/state/auth-context';
import { DataProvider, useData } from '@/state/data-context';
import { SetupProvider } from '@/state/setup-context';
import { sheetRadius } from '@/theme';
import { AppThemeProvider, useColors, useScheme } from '@/theme/theme-context';

SplashScreen.preventAutoHideAsync();

const compactSheetRoutes = [
  'theme-sheet',
  'notifications-sheet',
  'trading-level-sheet',
  'markets-sheet',
  'sign-out-sheet',
  'delete-account-sheet',
  'stats-sort-sheet',
  'stats-assets-sheet',
  'signals-sort-sheet',
  'chart-interval-sheet',
] as const;

const scrollableSheetRoutes = [
  'platforms-sheet',
  'signal-platforms-sheet',
] as const;

function ThemedStack() {
  const colors = useColors();
  const scheme = useScheme();
  const base = scheme === 'light' ? DefaultTheme : DarkTheme;
  const navigationTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.brandText,
      background: colors.background,
      card: colors.surface,
      text: colors.textPrimary,
      border: colors.surfaceAlt,
    },
  };
  const compactSheetOptions = {
    presentation: 'formSheet',
    sheetAllowedDetents: 'fitToContents',
    sheetGrabberVisible: true,
    sheetCornerRadius: sheetRadius,
    contentStyle: { backgroundColor: colors.sheetSurface },
  } as const;

  const scrollableSheetOptions = {
    presentation: 'formSheet' as const,
    sheetAllowedDetents: [0.85],
    sheetGrabberVisible: true,
    sheetCornerRadius: sheetRadius,
    contentStyle: { backgroundColor: colors.sheetSurface },
  };

  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}>
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="profile" />
        <Stack.Screen name="stats" />
        <Stack.Screen name="profile-details" />
        <Stack.Screen name="asset-chart" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        {compactSheetRoutes.map((name) => (
          <Stack.Screen key={name} name={name} options={compactSheetOptions} />
        ))}
        {scrollableSheetRoutes.map((name) => (
          <Stack.Screen key={name} name={name} options={scrollableSheetOptions} />
        ))}
        <Stack.Screen
          name="account-verified"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
            sheetCornerRadius: sheetRadius,
            contentStyle: { backgroundColor: colors.sheet },
          }}
        />
      </Stack>
    </ThemeProvider>
  );
}

// Holds the app back until the signed-in user's catalogue has loaded, and offers a retry if it can't.
function DataGate({ children }: { children: ReactNode }) {
  const { session, ready } = useAuth();
  const { status, reload } = useData();
  const colors = useColors();
  if (!ready) return null;
  if (!session || status === 'ready') return <>{children}</>;
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
      {status === 'error' ? (
        <StateMessage
          kind="error"
          title="Couldn't load Doon"
          body="Check your connection and try again."
          actionLabel="Try again"
          onAction={reload}
        />
      ) : (
        <StateMessage kind="loading" label="Loading your markets" />
      )}
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    SpecialGothicExpandedOne_400Regular,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <AuthProvider>
      <DataProvider>
        <SetupProvider>
          <AppThemeProvider>
            <DataGate>
              <ThemedStack />
            </DataGate>
          </AppThemeProvider>
        </SetupProvider>
      </DataProvider>
    </AuthProvider>
  );
}
