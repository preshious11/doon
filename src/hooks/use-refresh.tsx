import { useCallback, useRef, useState } from 'react';
import { RefreshControl } from 'react-native';

import { useData } from '@/state/data-context';
import { useColors } from '@/theme/theme-context';
import { haptics } from '@/utils/haptics';

const MIN_REFRESH_MS = 400;

export function useRefresh() {
  const { refresh } = useData();
  const colors = useColors();
  const [refreshing, setRefreshing] = useState(false);
  const inFlight = useRef(false);

  const onRefresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    haptics.light();
    const started = Date.now();
    try {
      await refresh();
    } catch {
      // Keep cached data visible if network refresh fails.
    } finally {
      const elapsed = Date.now() - started;
      if (elapsed < MIN_REFRESH_MS) {
        await new Promise((resolve) => setTimeout(resolve, MIN_REFRESH_MS - elapsed));
      }
      inFlight.current = false;
      setRefreshing(false);
    }
  }, [refresh]);

  return (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      tintColor={colors.brandText}
      colors={[colors.brandText]}
      progressBackgroundColor={colors.surface}
    />
  );
}
