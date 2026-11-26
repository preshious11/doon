import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { supabase } from '@/lib/supabase';

type AuthResult = { error: string | null };
type SignUpResult = AuthResult & { needsCode: boolean };

type AuthContextValue = {
  session: Session | null;
  ready: boolean;
  signIn: (email: string, password: string) => Promise<AuthResult>;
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

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null))
      .finally(() => setReady(true));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? friendly(error.message) : null };
  }, []);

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
    () => ({ session, ready, signIn, signUp, signOut, verifyCode, resendCode, requestReset, updatePassword, deleteAccount }),
    [session, ready, signIn, signUp, signOut, verifyCode, resendCode, requestReset, updatePassword, deleteAccount],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
