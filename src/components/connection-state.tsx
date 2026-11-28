import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { useCopy } from '@/lib/copy';

type ConnectionStateProps = {
  onRetry: () => void;
  title?: string;
  body?: string;
  embedded?: boolean;
};

export function ConnectionState({ onRetry, title, body, embedded = false }: ConnectionStateProps) {
  const t = useCopy();
  const message = (
    <StateMessage
      kind="error"
      icon={require('@/assets/icons/empty-offline.svg')}
      title={title ?? t('offline.title')}
      body={body ?? t('offline.body')}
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
