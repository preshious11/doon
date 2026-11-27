import type { Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

function getWebBrowser(): typeof import('expo-web-browser') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-web-browser') as typeof import('expo-web-browser');
    mod.maybeCompleteAuthSession();
    return mod;
  } catch {
    return null;
  }
}

type AuthResult = { error: string | null };
type SignUpResult = AuthResult & { needsCode: boolean };

type AuthContextValue = {
  session: Session | null;
  ready: boolean;
  oauthError: string | null;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signInWithGoogle: () => Promise<AuthResult>;
  signUp: (email: string, password: string) => Promise<SignUpResult>;
  signOut: () => Promise<void>;
  verifyCode: (email: string, code: string, flow: 'signup' | 'reset') => Promise<AuthResult>;
  resendCode: (email: string, flow: 'signup' | 'reset') => Promise<AuthResult>;
  requestReset: (email: string) => Promise<AuthResult>;
  updatePassword: (password: string) => Promise<AuthResult>;
  deleteAccount: () => Promise<AuthResult>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

// Supabase messages are written for developers. These are the ones a person can act on.
function friendly(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('provider is not enabled') || text.includes('unsupported provider')) {
    return 'Google sign-in is not enabled in Supabase yet. Please enable the Google provider in your Supabase Auth dashboard.';
  }
  if (text.includes('invalid login')) return 'Email or password is incorrect.';
  if (text.includes('already registered')) return 'An account with this email already exists. Sign in instead.';
  if (text.includes('password should')) return 'Use a longer password (at least 6 characters).';
  if (text.includes('expired') || text.includes('invalid')) return 'That code is wrong or has expired. Request a new one.';
  if (text.includes('rate limit') || text.includes('seconds')) return 'Too many attempts. Wait a minute and try again.';
  if (text.includes('network') || text.includes('fetch')) return 'No connection. Check your internet and try again.';
  return 'Something went wrong. Try again.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  const [oauthError, setOAuthError] = useState<string | null>(null);
  const lastCallback = useRef<{ url: string; result: Promise<AuthResult> } | null>(null);

  const exchangeOAuthFromUrl = useCallback(async (url: string): Promise<AuthResult> => {
    const parsed = Linking.parse(url);
    const queryError = parsed.queryParams?.error_description ?? parsed.queryParams?.error;
    if (typeof queryError === 'string' && queryError.length > 0) {
      return { error: friendly(queryError) };
    }

    const code = parsed.queryParams?.code;
    if (typeof code === 'string' && code.length > 0) {
      const flowId = parsed.queryParams?.sb_flow_id;
      const { error } = await supabase.auth.exchangeCodeForSession(
        code,
        typeof flowId === 'string' ? { flowId } : undefined,
      );
      if (__DEV__) console.info('[Google auth] Code exchange:', error ? error.code : 'success');
      return { error: error ? friendly(error.message) : null };
    }

    if (url.includes('#')) {
      const params = new URLSearchParams(url.split('#')[1]);
      const hashError = params.get('error_description') ?? params.get('error');
      if (hashError) return { error: friendly(hashError) };

      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token');
      if (accessToken && refreshToken) {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        return { error: error ? friendly(error.message) : null };
      }
    }

    return { error: 'Google did not return an authorization code. Please try again.' };
  }, []);

  // Android delivers the callback to both Linking and openAuthSessionAsync.
  // PKCE codes are single-use: both callers must await the same exchange.
  const completeOAuthFromUrl = useCallback((url: string): Promise<AuthResult> => {
    if (lastCallback.current?.url === url) return lastCallback.current.result;
    const result = exchangeOAuthFromUrl(url)
      .catch(() => ({ error: 'Unable to finish Google sign-in. Please try again.' }))
      .then((result) => {
        setOAuthError(result.error);
        return result;
      });
    lastCallback.current = { url, result };
    return result;
  }, [exchangeOAuthFromUrl]);

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null))
      .finally(() => setReady(true));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));

    if (Platform.OS === 'web') {
      return () => data.subscription.unsubscribe();
    }

    const handleUrl = (url: string | null) => {
      if (!url?.startsWith('doon://auth/callback')) return;
      if (__DEV__) console.info('[Google auth] App received callback');
      void completeOAuthFromUrl(url);
    };
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    // A callback may launch a new app process, before the listener exists.
    Linking.getInitialURL().then(handleUrl).catch(() => undefined);

    return () => {
      data.subscription.unsubscribe();
      sub.remove();
    };
  }, [completeOAuthFromUrl]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? friendly(error.message) : null };
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<AuthResult> => {
    try {
      if (Platform.OS === 'web') {
        const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/` : undefined;
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo,
          },
        });
        if (error) return { error: friendly(error.message) };
        return { error: null };
      }

      // Must match the Supabase Auth redirect allow list (doon://auth/callback or exp://.../--/auth/callback).
      const redirectUrl = Linking.createURL('auth/callback');
      if (__DEV__) console.log('[OAuth redirectTo]:', redirectUrl);
      setOAuthError(null);
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          skipBrowserRedirect: true,
        },
      });

      if (error) return { error: friendly(error.message) };
      if (!data?.url) return { error: 'Unable to start Google authentication.' };
      if (__DEV__) console.info('[Google auth] Opening browser; return URL:', redirectUrl);

      const webBrowser = getWebBrowser();
      if (!webBrowser) {
        return { error: 'Google sign-in requires a new development build with expo-web-browser installed.' };
      }

      const result = await webBrowser.openAuthSessionAsync(data.url, redirectUrl);
      if (__DEV__) console.info('[Google auth] Browser result:', result.type);

      if (result.type === 'success' && result.url) {
        return completeOAuthFromUrl(result.url);
      }

      if (result.type === 'cancel' || result.type === 'dismiss') {
        return { error: null };
      }

      return { error: 'Authentication was interrupted. Try again.' };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Google sign-in failed.';
      return { error: friendly(message) };
    }
  }, [completeOAuthFromUrl]);

  const signUp = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return { error: friendly(error.message), needsCode: false };
    return { error: null, needsCode: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const verifyCode = useCallback(async (email: string, code: string, flow: 'signup' | 'reset') => {
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: flow === 'reset' ? 'recovery' : 'signup' });
    return { error: error ? friendly(error.message) : null };
  }, []);

  const resendCode = useCallback(async (email: string, flow: 'signup' | 'reset') => {
    const { error } =
      flow === 'reset'
        ? await supabase.auth.resetPasswordForEmail(email)
        : await supabase.auth.resend({ type: 'signup', email });
    return { error: error ? friendly(error.message) : null };
  }, []);

  const requestReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    return { error: error ? friendly(error.message) : null };
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    return { error: error ? friendly(error.message) : null };
  }, []);

  const deleteAccount = useCallback(async () => {
    const { error } = await supabase.rpc('delete_my_account');
    if (error) return { error: friendly(error.message) };
    await supabase.auth.signOut();
    return { error: null };
  }, []);

  const value = useMemo(
    () => ({
      session,
      ready,
      oauthError,
      signIn,
      signInWithGoogle,
      signUp,
      signOut,
      verifyCode,
      resendCode,
      requestReset,
      updatePassword,
      deleteAccount,
    }),
    [
      session,
      ready,
      oauthError,
      signIn,
      signInWithGoogle,
      signUp,
      signOut,
      verifyCode,
      resendCode,
      requestReset,
      updatePassword,
      deleteAccount,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
