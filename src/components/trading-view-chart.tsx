import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { AppText } from '@/components/app-text';
import { StateMessage } from '@/components/state-message';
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
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><style>html,body,#tv{margin:0;padding:0;height:100%;width:100%;background:${background};overflow:hidden}</style></head><body><div id="tv"></div><script src="https://s3.tradingview.com/tv.js"></script><script>var widget=new TradingView.widget(${config});widget.onChartReady(function(){window.ReactNativeWebView.postMessage('ready')});</script></body></html>`;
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
        onMessage={(event) => event.nativeEvent.data === 'ready' && setLoaded(true)}
        onError={() => setFailed(true)}
        onHttpError={() => setFailed(true)}
        onShouldStartLoadWithRequest={(request) => isAllowedChartUrl(request.url)}
      />
      {loaded ? null : (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color={colors.textSecondary} />
          <AppText variant="caption" color="textSecondary">
            Loading chart
          </AppText>
        </View>
      )}
    </View>
  );
}

const useStyles = createStyles(() => ({
  fill: { flex: 1 },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
}));
