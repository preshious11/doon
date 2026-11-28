import { useEffect, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, ScrollView, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { PressableFeedback } from '@/components/pressable-feedback';
import { useCopy } from '@/lib/copy';
import { useLegalForAccepting, type LegalView } from '@/lib/legal';
import { acceptEnabled } from '@/lib/terms';
import { spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

type Props = {
  mode: 'signUp' | 'returning';
  // The modal has its own header with the title, so the title is not repeated in the text.
  showTitle?: boolean;
  busy: boolean;
  error?: string;
  // Called with the version that was shown, so the account records exactly what was read.
  onAccept: (version: string) => void;
  onDecline: () => void;
};

// Terms of use and Privacy policy, read to the end before Accept turns on. Used for a new sign-up and, once, for someone who has an
// account but never accepted the current version.
export function TermsAgreement({ mode, showTitle = true, busy, error, onAccept, onDecline }: Props) {
  const t = useCopy();
  const styles = useStyles();
  const { state, reload } = useLegalForAccepting();
  const [metrics, setMetrics] = useState({ viewHeight: 0, contentHeight: 0, offsetY: 0 });
  const enabled = state.status === 'ready' && acceptEnabled(metrics);

  // Tell screen readers when Accept turns on.
  useEffect(() => {
    if (enabled) AccessibilityInfo.announceForAccessibility(t('legal.accept'));
  }, [enabled, t]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
    setMetrics({ viewHeight: layoutMeasurement.height, contentHeight: contentSize.height, offsetY: contentOffset.y });
  };
  const onLayout = (event: LayoutChangeEvent) => setMetrics((m) => ({ ...m, viewHeight: event.nativeEvent.layout.height }));
  const onContentSizeChange = (_width: number, height: number) => setMetrics((m) => ({ ...m, contentHeight: height }));

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        onScroll={onScroll}
        scrollEventThrottle={32}
        onLayout={onLayout}
        onContentSizeChange={onContentSizeChange}
        showsVerticalScrollIndicator>
        {showTitle ? (
          <AppText variant="title" accessibilityRole="header">
            {mode === 'returning' ? t('legal.returning.title') : t('legal.modal.title')}
          </AppText>
        ) : null}
        <AppText variant="subheadMedium" color="textSecondary">
          {mode === 'returning' ? t('legal.returning.intro') : t('legal.modal.intro')}
        </AppText>
        {state.status === 'loading' ? <ActivityIndicator /> : null}
        {state.status === 'error' ? (
          <View style={styles.stack}>
            <AppText variant="subheadMedium" color="negativeText" accessibilityRole="alert">
              {t('legal.loadError')}
            </AppText>
            <Button label={t('legal.retry')} onPress={reload} />
          </View>
        ) : null}
        {state.status === 'ready' ? state.documents.map((doc) => <Document key={doc.kind} view={doc} />) : null}
        {state.status === 'ready' ? (
          <AppText variant="footnote" color="textTertiary">
            {t('legal.endMarker')}
          </AppText>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {error ? (
          <AppText variant="footnote" color="negativeText" accessibilityRole="alert">
            {error}
          </AppText>
        ) : null}
        {state.status === 'ready' && !enabled ? (
          <AppText variant="footnote" color="textSecondary" accessibilityLiveRegion="polite" style={styles.hint}>
            {t('legal.scrollHint')}
          </AppText>
        ) : null}
        <View style={styles.buttons}>
          <View style={styles.button}>
            <PressableFeedback accessibilityRole="button" accessibilityLabel={t('legal.decline')} onPress={onDecline} disabled={busy} style={styles.decline}>
              <AppText variant="footnoteBold" color="textPrimary" maxFontSizeMultiplier={1.4}>
                {t('legal.decline')}
              </AppText>
            </PressableFeedback>
          </View>
          <View style={styles.button}>
            <Button label={t('legal.accept')} onPress={() => state.status === 'ready' && onAccept(state.version)} disabled={!enabled || busy} />
          </View>
        </View>
      </View>
    </View>
  );
}

function Document({ view }: { view: LegalView }) {
  const styles = useStyles();
  return (
    <View style={styles.document}>
      <AppText variant="headlineMedium" accessibilityRole="header">
        {view.title}
      </AppText>
      <AppText variant="footnote" color="textTertiary">
        {view.document.updated}
      </AppText>
      {view.document.sections.map((section) => (
        <View key={section.heading} style={styles.section}>
          <AppText variant="bodyMedium">{section.heading}</AppText>
          <AppText variant="subheadMedium" color="textSecondary">
            {section.body}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const useStyles = createStyles(() => ({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.xxl },
  stack: { gap: spacing.lg },
  document: { gap: spacing.lg },
  section: { gap: spacing.sm },
  footer: { padding: spacing.lg, gap: spacing.md },
  hint: { textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: spacing.md },
  button: { flex: 1 },
  decline: { minHeight: spacing.huge + spacing.sm, alignItems: 'center', justifyContent: 'center' },
}));
