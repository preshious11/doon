import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import { SectionHeader } from '@/components/section-header';
import { RuleLessonLink } from '@/components/rule-lesson-link';
import { JournalButton } from '@/components/journal-button';
import { SecondaryButton } from '@/components/secondary-button';
import { SignalHistory } from '@/components/signal-history';
import { SignalDetailActions } from '@/components/signal-detail-actions';
import { AssetChart } from '@/components/asset-chart';
import { SignalDetailHeader } from '@/components/signal-detail-header';
import { SignalDetailLevels } from '@/components/signal-detail-levels';
import { SignalDetailNewsRow } from '@/components/signal-detail-news-row';
import { SignalDetailWatchButton } from '@/components/signal-detail-watch-button';
import { StateMessage } from '@/components/state-message';
import { assetBySymbol } from '@/data/catalogue';
import { getSignalDetail } from '@/data/signal-detail';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { useLive } from '@/data/live';
import { useCopy } from '@/lib/copy';

export default function SignalDetailScreen() {
  'use no memo'; // prices move every second; the compiler must not cache what this screen reads
  const t = useCopy();
  useLive();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const detail = id ? getSignalDetail(id) : null;

  if (!detail) {
    return (
      <Screen topOffset={spacing.sm}>
        <View style={styles.topRow}>
          <BackButton />
        </View>
        <StateMessage
          kind="error"
          title={t('signal.notFound.title')}
          body={t('signal.notFound.body')}
          actionLabel={t('signal.notFound.action')}
          onAction={() => router.navigate('/signals')}
        />
      </Screen>
    );
  }

  const chartAsset = assetBySymbol(detail.pair);

  return (
    <Screen scroll topOffset={spacing.sm} footer={<SignalDetailActions detail={detail} />}>
      <View style={styles.content}>
        <View style={styles.topRow}>
          <BackButton />
          <SignalDetailWatchButton pair={detail.pair} />
        </View>

        <SignalDetailHeader detail={detail} />

        {detail.proxyNote ? (
          <AppText variant="caption" color="textTertiary">
            {detail.proxyNote}
          </AppText>
        ) : null}

        {detail.stopMoveNote ? (
          <View style={styles.why}>
            <AppText variant="footnoteBold" color="positive">
              {detail.stopMoveNote}
            </AppText>
          </View>
        ) : null}

        {chartAsset?.tv_symbol ? (
          <AssetChart key={detail.id} symbol={chartAsset.tv_symbol} name={chartAsset.name} label={detail.pair} />
        ) : (
          <View style={styles.why} accessible accessibilityLabel={`The price chart for ${detail.pair} is not available`}>
            <AppText variant="subhead" color="textSecondary">
              {t('signal.chartMissing')}
            </AppText>
          </View>
        )}

        <View style={styles.section}>
          <SectionHeader title="Levels" />
          <SignalDetailLevels detail={detail} />
        </View>

        {detail.status === 'closed' && detail.closeSummary ? (
          <View style={styles.section}>
            <SectionHeader title="How it closed" />
            <View style={styles.why}>
              <AppText variant="subhead" color="textSecondary">
                {detail.closeSummary}
              </AppText>
              {detail.timeline && detail.timeline.length > 0
                ? detail.timeline.map((step) => (
                    <View key={`${step.label}-${step.when}`} style={styles.step}>
                      <AppText variant="footnote" color="textPrimary">
                        {step.label}
                      </AppText>
                      <AppText variant="footnote" color="textTertiary">
                        {step.when}
                      </AppText>
                    </View>
                  ))
                : null}
            </View>
          </View>
        ) : null}

        {detail.explanation.text || detail.explanation.lines.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title="Why this signal" />
            <View style={styles.why}>
              {detail.explanation.text ? (
                <AppText variant="subhead" color="textSecondary">
                  {detail.explanation.text}
                </AppText>
              ) : (
                detail.explanation.lines.map((line) => (
                  <AppText key={line} variant="subhead" color="textSecondary">
                    {line}
                  </AppText>
                ))
              )}
              {detail.explanation.caption ? (
                <AppText variant="footnote" color="textTertiary">
                  {detail.explanation.caption}
                </AppText>
              ) : null}
            </View>
          </View>
        ) : null}

        <RuleLessonLink signalId={detail.id} />

        {detail.status !== 'closed' ? (
          <View style={styles.tools}>
            <SecondaryButton label={t('size.action')} onPress={() => router.push({ pathname: '/position-size-sheet', params: { id: detail.id } })} />
            <JournalButton signalId={detail.id} />
          </View>
        ) : null}

        <SignalHistory signalId={detail.id} />

        {detail.news.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title="Related news" />
            <View style={styles.news}>
              {detail.news.map((item) => (
                <SignalDetailNewsRow key={item.id} item={item} />
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

const useStyles = createStyles((colors) => ({
  tools: { flexDirection: 'row', gap: spacing.sm },
  content: { gap: spacing.xxl },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  section: { gap: spacing.md },
  why: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md },
  step: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  news: { gap: spacing.md },
}));
