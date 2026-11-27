import { router } from 'expo-router';
import { Alert } from 'react-native';

import { useAuth } from '@/state/auth-context';
import { SheetButton, SheetFrame } from '@/components/sheet-parts';

export default function DeleteAccountSheet() {
  const { deleteAccount } = useAuth();
  return (
    <SheetFrame
      title="Delete account?"
      subtitle="This permanently deletes your account, watchlist and preferences. It can't be undone.">
      <SheetButton
        label="Delete account"
        tone="destructive"
        icon={require('@/assets/icons/trash.svg')}
        onPress={async () => {
          const { error } = await deleteAccount();
          if (error) {
            Alert.alert('Could not delete your account', `${error} Your account was not deleted. Try again in a moment.`);
            return;
          }
          router.dismissAll();
          router.replace('/account-deleted');
        }}
      />
      <SheetButton label="Cancel" tone="neutral" icon={require('@/assets/icons/cancel-x.svg')} onPress={() => router.back()} />
    </SheetFrame>
  );
}
