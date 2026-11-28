import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { AssetAbout, AssetLinks } from '@/components/asset-about';
import { AssetChart } from '@/components/asset-chart';
import { AssetHeader } from '@/components/asset-header';
import { AssetStats } from '@/components/asset-stats';
import { BackButton } from '@/components/back-button';
import { NewsCard } from '@/components/news-card';
import { Screen } from '@/components/screen';
import { SectionHeader } from '@/components/section-header';
import { SignalCard } from '@/components/signal-card';
import { SignalDetailWatchButton } from '@/components/signal-detail-watch-button';
import { StateMessage } from '@/components/state-message';
import { getAssetDetail } from '@/data/asset';
import { spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { useLive } from '@/data/live';
import { useCopy } from '@/lib/copy';

export default function AssetScreen() {
  'use no memo'; // prices move every second; the compiler must not cache what this screen reads
  const t = useCopy();
  useLive();
  const styles = useStyles();
  const { symbol } = useLocalSearchParams<{ symbol: string }>();
  const asset = symbol ? getAssetDetail(symbol) : null;

  if (!asset) {
    return (
      <Screen topOffset={spacing.sm}>
        <View style={styles.topRow}>
          <BackButton />
        </View>
        <StateMessage
          kind="error"
          title={t('asset.notFound.title')}
          body={t('asset.notFound.body')}
          actionLabel={t('asset.notFound.action')}
          onAction={() => router.navigate('/search')}
        />
      </Screen>
    );
  }

  return (
    <Screen scroll topOffset={spacing.sm} >
      <View style={styles.content}>
        <View style={styles.topRow}>
          <BackButton />
          <SignalDetailWatchButton pair={asset.symbol} />
        </View>

        <AssetHeader asset={asset} />

        <AssetChart key={asset.symbol} symbol={asset.tvSymbol} name={asset.name} label={asset.symbol} />

        {asset.signals.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title={asset.signals.length === 1 ? 'Active signal' : 'Active signals'} />
            <View style={styles.list}>
              {asset.signals.map((signal) => (
                <SignalCard key={signal.id} signal={signal} />
              ))}
            </View>
          </View>
        ) : null}

        {asset.stats.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title="Market data" />
            <AssetStats stats={asset.stats} />
          </View>
        ) : null}

        {asset.about ? (
          <View style={styles.section}>
            <SectionHeader title={`About ${asset.name}`} />
            <AssetAbout about={asset.about} />
          </View>
        ) : null}

        {asset.links.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title="Official links" />
            <AssetLinks links={asset.links} />
          </View>
        ) : null}

        {asset.news.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title="Related news" />
            <NewsCard items={asset.news} />
          </View>
        ) : null}

      </View>
    </Screen>
  );
}

const useStyles = createStyles((colors) => ({
  content: { gap: spacing.xxl },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  section: { gap: spacing.md },
  list: { gap: spacing.md },
}));
