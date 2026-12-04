import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { useAuth } from '@/state/auth-context';
import { useCopy } from '@/lib/copy';

export default function AuthCallback() {
  const t = useCopy();
  const { session, oauthError } = useAuth();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), 30000);
    return () => clearTimeout(timer);
  }, []);

  if (session) return <Redirect href="/" />;

  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        {oauthError || timedOut ? (
          <StateMessage
            kind="error"
            title={t('callback.title')}
            body={oauthError ?? t('callback.body')}
            actionLabel={t('callback.button')}
            onAction={() => router.replace('/sign-in')}
          />
        ) : (
          <StateMessage kind="loading" label="Finishing sign-in" />
        )}
      </View>
    </Screen>
  );
}
