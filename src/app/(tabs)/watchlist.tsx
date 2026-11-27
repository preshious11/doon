import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { HeaderActions, HeaderButton, ScreenHeader } from '@/components/header-actions';
import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { WatchEditList } from '@/components/watch-edit-list';
import { WatchlistCard } from '@/components/watchlist-card';
import { getWatchlistItems } from '@/data/asset';
import { useWatchOrder } from '@/data/sort-store';
import { useSetup } from '@/state/setup-context';
import { spacing } from '@/theme';
import { useLive } from '@/data/live';

export default function WatchlistScreen() {
  'use no memo'; // prices move every second; the compiler must not cache what this screen reads
  useLive();
  const { watchlist, markets, toggleWatch } = useSetup();
  const [order, setOrder] = useWatchOrder();
  const [editing, setEditing] = useState(false);
  const rank = (symbol: string) => {
    const position = order.indexOf(symbol);
    return position === -1 ? order.length : position;
  };
  const items = getWatchlistItems(watchlist, markets).sort((a, b) => rank(a.symbol) - rank(b.symbol));
  const openAdd = () => router.push('/add-watchlist');

  const moveUp = (symbol: string) => {
    const symbols = items.map((item) => item.symbol);
    const index = symbols.indexOf(symbol);
    if (index === -1) {
      return;
    }
    symbols.splice(index, 1);
    symbols.splice(index === 0 ? symbols.length : index - 1, 0, symbol);
    setOrder(symbols);
  };

  return (
    <Screen scroll tabBarClearance topOffset={spacing.sm}>
      <ScreenHeader
        title="Watchlist"
        actions={
          <HeaderActions>
            {editing ? (
              <HeaderButton accessibilityLabel="Done editing watchlist" label="Done" onPress={() => setEditing(false)} />
            ) : (
              <>
                <HeaderButton accessibilityLabel="Edit watchlist" label="Edit" onPress={() => setEditing(true)} />
                <HeaderButton
                  accessibilityLabel="Add assets"
                  icon={require('@/assets/icons/plus-action.svg')}
                  onPress={openAdd}
                />
              </>
            )}
          </HeaderActions>
        }
      />
      <View style={styles.body}>
        {items.length === 0 ? (
          <StateMessage
            kind="empty"
            icon={require('@/assets/icons/empty-star.svg')}
            title="Your watchlist is empty"
            body="Add the assets you follow to see their prices and signals here."
            actionLabel="Add assets"
            onAction={openAdd}
          />
        ) : editing ? (
          <WatchEditList items={items} onRemove={toggleWatch} onMoveUp={moveUp} />
        ) : (
          <View style={{ gap: spacing.md }}>
            <WatchlistCard items={items} />
            {items.some((item) => item.side || item.signalStatus) ? (
              <AppText variant="caption" color="textTertiary">
                Not financial advice. Trading carries risk.
              </AppText>
            ) : null}
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { marginTop: spacing.xxxl },
});
