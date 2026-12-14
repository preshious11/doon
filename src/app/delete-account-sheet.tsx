import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';

import { useAuth } from '@/state/auth-context';
import { SheetButton, SheetFrame } from '@/components/sheet-parts';
import { useCopy } from '@/lib/copy';

export default function DeleteAccountSheet() {
  const t = useCopy();
  const { deleteAccount } = useAuth();
  const [busy, setBusy] = useState(false);
  // The ref guards against a double tap landing before the busy state renders.
  const pending = useRef(false);
  return (
    <SheetFrame
      title={t('deleteAccount.title')}
      subtitle={t('deleteAccount.subtitle')}
      locked={busy}>
      <SheetButton
        label={t('deleteAccount.button')}
        tone="destructive"
        icon={require('@/assets/icons/trash.svg')}
        busy={busy}
        onPress={async () => {
          if (pending.current) return;
          pending.current = true;
          setBusy(true);
          const { error } = await deleteAccount()
            .catch(() => ({ error: 'Something went wrong.' }))
            .finally(() => {
              pending.current = false;
              setBusy(false);
            });
          if (error) {
            Alert.alert('Account deletion', error);
            return;
          }
          router.dismissAll();
          router.replace('/account-deleted');
        }}
      />
      <SheetButton label="Cancel" tone="neutral" icon={require('@/assets/icons/cancel-x.svg')} disabled={busy} onPress={() => router.back()} />
    </SheetFrame>
  );
}
