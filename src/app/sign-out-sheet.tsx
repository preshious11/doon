import { router } from 'expo-router';
import { useRef, useState } from 'react';

import { useAuth } from '@/state/auth-context';
import { SheetButton, SheetFrame } from '@/components/sheet-parts';
import { useCopy } from '@/lib/copy';

export default function SignOutSheet() {
  const t = useCopy();
  const { signOut } = useAuth();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // The ref guards against a double tap landing before the busy state renders.
  const pending = useRef(false);
  return (
    <SheetFrame
      title="Sign out?"
      subtitle={failed ? 'Could not sign out. Check your connection and try again.' : t('signOut.subtitle')}
      locked={busy}>
      <SheetButton
        label="Sign out"
        tone="destructive"
        icon={require('@/assets/icons/logout.svg')}
        busy={busy}
        onPress={async () => {
          if (pending.current) return;
          pending.current = true;
          setBusy(true);
          setFailed(false);
          try {
            await signOut();
          } catch {
            setFailed(true);
          } finally {
            pending.current = false;
            setBusy(false);
          }
        }}
      />
      <SheetButton label="Cancel" tone="neutral" icon={require('@/assets/icons/cancel-x.svg')} disabled={busy} onPress={() => router.back()} />
    </SheetFrame>
  );
}
