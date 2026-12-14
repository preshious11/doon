import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { AppText } from '@/components/app-text';
import { tvInterval } from '@/components/chart-interval-menu';
import { StateMessage } from '@/components/state-message';
import { assetBySymbol, getSignals } from '@/data/catalogue';
import { useLive } from '@/data/live';
import { useChartInterval } from '@/data/sort-store';
import { spacing } from '@/theme';
import { createStyles, useColors, useScheme } from '@/theme/theme-context';

const hosts = ['tradingview.com', 'tradingview-widget.com', 's3.tradingview.com'];

function isAllowedChartUrl(url: string): boolean {
  if (url === 'about:blank') return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    return hosts.some((h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}
// If the widget has not reported ready by then, the connection is too poor to wait on.
const GIVE_UP_MS = 45000;
// The widget draws itself a few seconds after its page loads. It does not always say when, so assume ready by then.
const DRAW_MS = 6000;
// The chart frame paints its candles a moment after it finishes loading.
const FRAME_SETTLE_MS = 250;
// Relative heights of the placeholder candles: a chart shape, not data.
const PLACEHOLDER_BARS = [0.42, 0.55, 0.48, 0.63, 0.58, 0.72, 0.66, 0.6, 0.74, 0.69, 0.8, 0.76];

function widgetHtml(symbol: string, interval: string, theme: 'light' | 'dark', background: string, grid: string, fullscreen: boolean) {
  const safeSymbol = symbol.replace(/[^A-Za-z0-9:._/-]/g, '');
  const safeInterval = interval.replace(/[^A-Za-z0-9]/g, '');
  const config = JSON.stringify({
    autosize: true,
    symbol: safeSymbol,
    interval: safeInterval,
    timezone: 'Etc/UTC',
    theme,
    style: '1',
    locale: 'en',
    backgroundColor: background,
    gridColor: grid,
    hide_top_toolbar: true,
    hide_side_toolbar: !fullscreen,
    hide_legend: false,
    allow_symbol_change: false,
    save_image: false,
    withdateranges: false,
    calendar: false,
    details: false,
    container_id: 'tv',
  });
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><style>html,body,#tv{margin:0;padding:0;height:100%;width:100%;background:${background};overflow:hidden}</style></head><body><div id="tv"></div><script src="https://s3.tradingview.com/tv.js"></script><script>(function(){var post=function(m){window.ReactNativeWebView.postMessage(m)};var box=document.getElementById('tv');var watch=function(f){f.addEventListener('load',function(){setTimeout(function(){post('drawn')},${FRAME_SETTLE_MS})})};new MutationObserver(function(list,obs){var f=box.querySelector('iframe');if(f){watch(f);obs.disconnect()}}).observe(box,{childList:true,subtree:true});var widget=new TradingView.widget(${config});if(widget.onChartReady)widget.onChartReady(function(){post('ready')});})();</script></body></html>`;
}

type TradingViewChartProps = {
  symbol: string;
  interval: string;
  fullscreen?: boolean;
};

export function TradingViewChart({ symbol, interval, fullscreen = false }: TradingViewChartProps) {
  const styles = useStyles();
  const colors = useColors();
  const scheme = useScheme();
  const [loaded, setLoaded] = useState(false);
  const [pageLoaded, setPageLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const background = fullscreen ? colors.background : colors.surface;
  const html = useMemo(
    () => widgetHtml(symbol, interval, scheme, background, colors.border, fullscreen),
    [symbol, interval, scheme, background, colors.border, fullscreen],
  );

  useEffect(() => {
    if (!pageLoaded || loaded) return;
    const timer = setTimeout(() => setLoaded(true), DRAW_MS);
    return () => clearTimeout(timer);
  }, [pageLoaded, loaded]);

  useEffect(() => {
    if (pageLoaded || failed) return;
    const timer = setTimeout(() => setFailed(true), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [pageLoaded, failed, attempt]);

  if (failed) {
    return (
      <View style={styles.center}>
        <StateMessage
          kind="error"
          icon={require('@/assets/icons/empty-offline.svg')}
          iconSize="sm"
          title="Chart unavailable"
          body="Check your connection and try again."
          actionLabel="Try again"
          onAction={() => {
            setFailed(false);
            setLoaded(false);
            setPageLoaded(false);
            setAttempt((current) => current + 1);
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.fill}>
      <WebView
        key={`${attempt}-${scheme}-${interval}`}
        source={{ html, baseUrl: 'https://www.tradingview.com' }}
        style={[styles.fill, { backgroundColor: background }]}
        originWhitelist={['https://*', 'about:blank']}
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess={false}
        allowUniversalAccessFromFileURLs={false}
        geolocationEnabled={false}
        textZoom={100}
        scrollEnabled={false}
        nestedScrollEnabled
        overScrollMode="never"
        setSupportMultipleWindows={false}
        onLoadEnd={() => setPageLoaded(true)}
        onMessage={(event) => (event.nativeEvent.data === 'ready' || event.nativeEvent.data === 'drawn') && setLoaded(true)}
        onError={() => setFailed(true)}
        onHttpError={() => setFailed(true)}
        onShouldStartLoadWithRequest={(request) => isAllowedChartUrl(request.url)}
      />
      {loaded ? null : <ChartPlaceholder background={background} />}
    </View>
  );
}

// Shown at once, in the chart's own space, until the first candles are drawn.
function ChartPlaceholder({ background }: { background: string }) {
  const styles = useStyles();
  return (
    <View style={[styles.loading, { backgroundColor: background }]} pointerEvents="none" accessible accessibilityLabel="Loading chart">
      <View style={styles.bars}>
        {PLACEHOLDER_BARS.map((height, index) => (
          <View key={index} style={[styles.bar, { height: `${height * 100}%` }]} />
        ))}
      </View>
      <AppText variant="caption" color="textSecondary" style={styles.caption}>
        Loading chart
      </AppText>
    </View>
  );
}

let warmedUp = false;

// Loads the chart engine once per app session, out of sight, so the first chart a person opens draws quickly.
// It uses the same page as a real chart, so the engine's files are already in the web view's cache.
export function ChartWarmup() {
  const [interval] = useChartInterval();
  const scheme = useScheme();
  const colors = useColors();
  const [done, setDone] = useState(warmedUp);
  // Signals arrive after sign-in; useLive redraws this whenever the catalogue changes, so the lookup runs again.
  useLive();
  const found = getSignals()
    .map((signal) => assetBySymbol(signal.pair)?.tv_symbol)
    .find((tv): tv is string => Boolean(tv));
  // Keep the first symbol found, so a newer signal does not restart the warm-up page.
  const [symbol, setSymbol] = useState<string>();
  if (!symbol && found) setSymbol(found);
  useEffect(() => {
    if (done || !symbol) return;
    warmedUp = true;
    const timer = setTimeout(() => setDone(true), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [done, symbol]);
  if (done || !symbol) return null;
  const html = widgetHtml(symbol, tvInterval(interval), scheme, colors.surface, colors.border, false);
  return (
    <View style={warmupStyle.hidden} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <WebView
        source={{ html, baseUrl: 'https://www.tradingview.com' }}
        originWhitelist={['https://*', 'about:blank']}
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess={false}
        allowUniversalAccessFromFileURLs={false}
        geolocationEnabled={false}
        setSupportMultipleWindows={false}
        onMessage={() => setDone(true)}
        onError={() => setDone(true)}
        onHttpError={() => setDone(true)}
        onShouldStartLoadWithRequest={(request) => isAllowedChartUrl(request.url)}
      />
    </View>
  );
}

// A real size off screen: Android does not lay out or load a zero-sized web view.
const warmupStyle = StyleSheet.create({
  hidden: { position: 'absolute', width: 320, height: 320, left: -10000, top: 0, opacity: 0 },
});

const useStyles = createStyles((colors) => ({
  fill: { flex: 1 },
  loading: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', padding: spacing.lg, gap: spacing.md },
  bars: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  bar: { flex: 1, backgroundColor: colors.border },
  caption: { textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
}));
