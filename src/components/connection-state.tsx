import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';

type ConnectionStateProps = {
  onRetry: () => void;
  title?: string;
  body?: string;
  embedded?: boolean;
};

export function ConnectionState({
  onRetry,
  title = "You're offline",
  body = 'Signals and prices need a connection. Check your network and try again.',
  embedded = false,
}: ConnectionStateProps) {
  const message = (
    <StateMessage
      kind="error"
      icon={require('@/assets/icons/empty-offline.svg')}
      title={title}
      body={body}
      actionLabel="Try again"
      onAction={onRetry}
    />
  );
  if (embedded) return message;
  return (
    <Screen>
      <View style={styles.center}>{message}</View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
});
