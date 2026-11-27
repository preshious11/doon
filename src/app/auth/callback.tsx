import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { StateMessage } from '@/components/state-message';
import { useAuth } from '@/state/auth-context';

export default function AuthCallback() {
  const { session, oauthError } = useAuth();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), 30000);
    return () => clearTimeout(timer);
  }, []);

  if (session) return <Redirect href="/" />;

  return (
    <View style={{ flex: 1, justifyContent: 'center' }}>
      {oauthError || timedOut ? (
        <StateMessage
          kind="error"
          title="Couldn't finish Google sign-in"
          body={oauthError ?? 'Sign-in took too long. Please try again.'}
          actionLabel="Back to sign in"
          onAction={() => router.replace('/sign-in')}
        />
      ) : (
        <StateMessage kind="loading" label="Finishing sign-in" />
      )}
    </View>
  );
}
