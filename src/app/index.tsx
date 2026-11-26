import { Redirect } from 'expo-router';

import { useAuth } from '@/state/auth-context';
import { useSetup } from '@/state/setup-context';

export default function Index() {
  const { session } = useAuth();
  const { loaded, onboardingDone } = useSetup();

  if (!session) return <Redirect href="/onboarding" />;
  if (!loaded) return null;
  return <Redirect href={onboardingDone ? '/home' : '/setup/experience'} />;
}
