import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, Linking, Platform, View } from 'react-native';

import { StateMessage } from '@/components/state-message';
import { appVersion, loadAppStatus, type AppStatus } from '@/lib/app-status';
import { isOlderVersion } from '@/lib/version-compare';
import { useCopy } from '@/lib/copy';
import { useColors } from '@/theme/theme-context';

const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.preshious11.doon';

// Shows a plain screen when maintenance is on or this version is below the minimum. Checked at start and whenever the app returns to the foreground.
export function AppStatusGate({ children }: { children: ReactNode }) {
  const t = useCopy();
  const colors = useColors();
  const [status, setStatus] = useState<AppStatus | null>(null);
  const check = useCallback(() => {
    void loadAppStatus().then(setStatus);
  }, []);
  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => sub.remove();
  }, [check]);

  const blocked = status?.maintenance ? 'maintenance' : status && isOlderVersion(appVersion(), status.minVersion) ? 'update' : null;
  if (!blocked) return <>{children}</>;
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
      {blocked === 'maintenance' ? (
        <StateMessage kind="empty" title={t('maintenance.title')} body={t('maintenance.body')} />
      ) : (
        <StateMessage
          kind="empty"
          title={t('update.title')}
          body={t('update.body')}
          actionLabel={Platform.OS === 'android' ? t('update.action') : undefined}
          onAction={Platform.OS === 'android' ? () => void Linking.openURL(PLAY_URL) : undefined}
        />
      )}
    </View>
  );
}
