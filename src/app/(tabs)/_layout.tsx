import { BlurTargetView } from 'expo-blur';
import { Tabs } from 'expo-router/js-tabs';
import { useRef, type ComponentRef } from 'react';
import { View } from 'react-native';

import { FloatingTabBar } from '@/components/floating-tab-bar';
import { ChartWarmup } from '@/components/trading-view-chart';
import { useDoubleBackToExit } from '@/hooks/double-back-exit';
import { HideOnScrollProvider } from '@/hooks/hide-on-scroll';
import { createStyles, useColors } from '@/theme/theme-context';

export default function TabsLayout() {
  const styles = useStyles();
  useDoubleBackToExit();
  const colors = useColors();
  const blurTarget = useRef<ComponentRef<typeof View>>(null);

  return (
    <HideOnScrollProvider>
      <View style={styles.root}>
      <BlurTargetView ref={blurTarget} style={styles.root}>
        <Tabs
          tabBar={() => null}
          screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
          <Tabs.Screen name="home" />
          <Tabs.Screen name="signals" />
          <Tabs.Screen name="watchlist" />
          <Tabs.Screen name="explore" />
          <Tabs.Screen name="search" />
        </Tabs>
      </BlurTargetView>
      <FloatingTabBar blurTarget={blurTarget} />
      <ChartWarmup />
    </View>
    </HideOnScrollProvider>
  );
}

const useStyles = createStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
}));
