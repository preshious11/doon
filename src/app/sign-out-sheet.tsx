import { router } from 'expo-router';
import { useRef, useState } from 'react';

import { useAuth } from '@/state/auth-context';
import { SheetButton, SheetFrame } from '@/components/sheet-parts';
import { useCopy } from '@/lib/copy';

export default function SignOutSheet() {
  const t = useCopy();
  const { signOut } = useAuth();
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  return (
    <SheetFrame title="Sign out?" subtitle={failed ? 'Could not sign out. Check your connection and try again.' : t('signOut.subtitle')}>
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
            setFailed(true);
            return;
          } finally {
            busy.current = false;
          }
        }}
      />
      <SheetButton label="Cancel" tone="neutral" icon={require('@/assets/icons/cancel-x.svg')} onPress={() => router.back()} />
    </SheetFrame>
  );
}
