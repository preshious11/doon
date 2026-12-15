import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import { SpecialGothicExpandedOne_400Regular } from '@expo-google-fonts/special-gothic-expanded-one';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';

import { Screen } from '@/components/screen';
import { AppStatusGate } from '@/components/app-status-gate';
import { StateMessage } from '@/components/state-message';
import { TermsGate } from '@/components/terms-gate';
import { TermsProvider } from '@/state/terms-context';
import { AuthProvider, useAuth } from '@/state/auth-context';
import { DataProvider, useData } from '@/state/data-context';
import { SetupProvider, useSetup } from '@/state/setup-context';
import { sheetRadius } from '@/theme';
import { AppThemeProvider, useColors, useScheme } from '@/theme/theme-context';
import { loadCopy, useCopy } from '@/lib/copy';
import '@/utils/navigation-guard';
import { installErrorReporting } from '@/lib/error-report';

installErrorReporting();

SplashScreen.preventAutoHideAsync();

const compactSheetRoutes = [
  'theme-sheet',
  'name-sheet',
  'notifications-sheet',
  'notification-settings-sheet',
  'trading-level-sheet',
  'markets-sheet',
  'sign-out-sheet',
  'delete-account-sheet',
  'stats-sort-sheet',
  'stats-assets-sheet',
  'chart-interval-sheet',
  'position-size-sheet',
] as const;

const scrollableSheetRoutes = [
  'signals-sort-sheet',
  'platforms-sheet',
  'signal-platforms-sheet',
] as const;

function ThemedStack() {
  const { account } = useAuth();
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
        <Stack.Screen name="index" />
        <Stack.Protected guard={!!account.userId} redirectTo="/sign-in">
          {(['add-watchlist', 'asset/[symbol]', 'data-sources', 'how-results-are-counted',
            'help', 'help/[topic]', 'help/contact', 'help/feedback', 'journal/index', 'journal/[id]', 'learn/[id]', 'news/[id]', 'notifications',
            'setup/experience', 'setup/markets', 'setup/platforms', 'setup/watchlist', 'signal/[id]'] as const)
            .map((name) => <Stack.Screen key={name} name={name} />)}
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
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}

// Holds the app back until the signed-in user's catalogue has loaded, and offers a retry if it can't.
function DataGate({ children }: { children: ReactNode }) {
  const t = useCopy();
  const { session, ready } = useAuth();
  const { status, reload } = useData();
  const { loadFailed } = useSetup();
  const route = useSegments().join('/');
  if (!ready) return null;
  const authRoute = ['forgot-password', 'reset-password', 'auth/callback', 'terms', 'privacy', 'notifications-sheet', 'notification-settings-sheet'].includes(route);
  if (!session || authRoute || (status === 'ready' && !loadFailed)) return <>{children}</>;
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        {status === 'error' || loadFailed ? (
          <StateMessage
            kind="error"
            title={t('boot.title')}
            body={t('boot.body')}
            actionLabel="Try again"
            onAction={reload}
          />
        ) : (
          <StateMessage kind="loading" label="Loading your markets" />
        )}
      </View>
    </Screen>
  );
}

function LegalGate({ children }: { children: ReactNode }) {
  const route = useSegments().join('/');
  return <TermsGate authRoute={['forgot-password', 'reset-password', 'auth/callback', 'terms', 'privacy', 'notifications-sheet', 'notification-settings-sheet'].includes(route)}>{children}</TermsGate>;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    SpecialGothicExpandedOne_400Regular,
  });

  // Load the saved wording at once and refresh it from the backend in the background.
  useEffect(() => {
    void loadCopy();
  }, []);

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
      <TermsProvider>
      <DataProvider>
        <SetupProvider>
          <AppThemeProvider>
            <AppStatusGate>
              <LegalGate><DataGate>
                <ThemedStack />
              </DataGate></LegalGate>
          </AppStatusGate>
          </AppThemeProvider>
        </SetupProvider>
      </DataProvider>
          </TermsProvider>
    </AuthProvider>
  );
}
