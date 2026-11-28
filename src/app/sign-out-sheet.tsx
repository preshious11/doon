import { router } from 'expo-router';

import { useAuth } from '@/state/auth-context';
import { SheetButton, SheetFrame } from '@/components/sheet-parts';
import { useCopy } from '@/lib/copy';

export default function SignOutSheet() {
  const t = useCopy();
  const { signOut } = useAuth();
  return (
    <SheetFrame title="Sign out?" subtitle={t('signOut.subtitle')}>
      <SheetButton
        label="Sign out"
        tone="destructive"
        icon={require('@/assets/icons/logout.svg')}
        onPress={async () => {
          await signOut();
          router.dismissAll();
          router.replace('/sign-in');
        }}
      />
      <SheetButton label="Cancel" tone="neutral" icon={require('@/assets/icons/cancel-x.svg')} onPress={() => router.back()} />
    </SheetFrame>
  );
}
