import type { LayoutChangeEvent } from 'react-native';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useAnimatedScrollHandler, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { useRef } from 'react';
import { fitsOnScreen, initialHideState, settleTarget, stepHide, type HideState } from '@/lib/hide-on-scroll-core';

const DURATION = 200;

type HideContext = {
  translateY: SharedValue<number>;
  max: SharedValue<number>;
  state: SharedValue<HideState>;
  reduceMotion: boolean;
};

const Context = createContext<HideContext | null>(null);

// Lives in the tab layout. It owns the one shared value the tab bar reads and every tab screen writes to.
export function HideOnScrollProvider({ children }: { children: ReactNode }) {
  const translateY = useSharedValue(0);
  const max = useSharedValue(0);
  const state = useSharedValue<HideState>(initialHideState);
  const reduceMotion = useReducedMotion();
  const value = useMemo(() => ({ translateY, max, state, reduceMotion }), [translateY, max, state, reduceMotion]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useTabBarOffset(): HideContext {
  const context = useContext(Context);
  if (!context) throw new Error('useTabBarOffset needs HideOnScrollProvider');
  return context;
}

// Returns the scroll handler a tab screen's ScrollView uses, or undefined outside the tab layout. Runs on the UI thread.
export function useHideOnScroll() {
  const context = useContext(Context);
  const sizes = useRef({ content: 0, view: 0 });
  const onScroll = useAnimatedScrollHandler(
    {
      onScroll: (event) => {
        if (context) applyScroll(context, event.contentOffset.y, event.contentSize.height, event.layoutMeasurement.height);
      },
      onEndDrag: (event) => {
        // With momentum the scroll carries on; the bar settles when it stops.
        if (context && Math.abs(event.velocity?.y ?? 0) <= 0.15) settle(context);
      },
      onMomentumEnd: () => {
        if (context) settle(context);
      },
    },
    [context],
  );
  // Content that changes size (a filter, a refresh) never fires a scroll event, so the fit check also runs on size changes.
  const check = () => {
    if (context && fitsOnScreen(sizes.current.content, sizes.current.view)) showTabBar(context);
  };
  const onContentSizeChange = (_width: number, height: number) => {
    sizes.current.content = height;
    check();
  };
  const onLayout = (event: LayoutChangeEvent) => {
    sizes.current.view = event.nativeEvent.layout.height;
    check();
  };
  return { onScroll, onContentSizeChange, onLayout };
}

// Brings the bar back and clears the scroll tracking.
export function showTabBar(context: HideContext) {
  if (context.translateY.value === 0 && context.state.value.translate === 0) return;
  context.state.value = initialHideState;
  context.translateY.value = context.reduceMotion ? 0 : withTiming(0, { duration: DURATION });
}

function settle(context: HideContext) {
  'worklet';
  const { state, translateY, max } = context;
  const target = settleTarget(state.value.translate, max.value, state.value.direction);
  state.value = { ...state.value, translate: target, run: 0 };
  translateY.value = context.reduceMotion ? target : withTiming(target, { duration: DURATION });
}

function applyScroll(context: HideContext, y: number, contentHeight: number, viewHeight: number) {
  'worklet';
  const step = stepHide(context.state.value, y, contentHeight, viewHeight, context.max.value);
  context.state.value = step.state;
  if (step.forceShow) context.translateY.value = context.reduceMotion ? 0 : withTiming(0, { duration: DURATION });
  else context.translateY.value = step.state.translate;
}

export function setTabBarTravel(context: HideContext, travel: number) {
  context.max.value = travel;
}

export function resetTabBar(context: HideContext) {
  context.translateY.value = 0;
  context.state.value = initialHideState;
}
