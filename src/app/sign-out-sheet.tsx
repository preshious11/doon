import { router } from 'expo-router';
import { useRef } from 'react';

import { useAuth } from '@/state/auth-context';
import { SheetButton, SheetFrame } from '@/components/sheet-parts';
import { useCopy } from '@/lib/copy';

export default function SignOutSheet() {
  const t = useCopy();
  const { signOut } = useAuth();
  const busy = useRef(false);
  return (
    <SheetFrame title="Sign out?" subtitle={t('signOut.subtitle')}>
      <SheetButton
        label="Sign out"
        tone="destructive"
        icon={require('@/assets/icons/logout.svg')}
        onPress={async () => {
          if (busy.current) return;
          busy.current = true;
          try {
            await signOut();
          } catch {
            busy.current = false;
            return;
          } finally {
            busy.current = false;
          }
          router.dismissAll();
          router.replace('/sign-in');
        }}
      />
      <SheetButton label="Cancel" tone="neutral" icon={require('@/assets/icons/cancel-x.svg')} onPress={() => router.back()} />
    </SheetFrame>
  );
}
