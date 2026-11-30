import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { PressableFeedback } from '@/components/pressable-feedback';
import { Screen } from '@/components/screen';
import { StateMessage } from '@/components/state-message';
import { TextField } from '@/components/text-field';
import { formatPrice } from '@/data/catalogue';
import { store } from '@/data/store';
import { useRemote } from '@/hooks/use-remote';
import { useCopy } from '@/lib/copy';
import { MAX_NOTE, parseResult, type JournalRow } from '@/lib/journal';
import { formatR, timeframeLabel } from '@/lib/results-format';
import { supabase } from '@/lib/supabase';
import { radius, spacing, touchTarget } from '@/theme';
import { createStyles } from '@/theme/theme-context';

async function loadEntry(id: string): Promise<JournalRow | null> {
  const { data, error } = await supabase.from('journal_view').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data ?? null) as JournalRow | null;
}

export default function JournalEntryScreen() {
  const t = useCopy();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { result, reload } = useRemote(() => loadEntry(id), [id]);

  return (
    <Screen
      scroll
      topOffset={spacing.lg}
      header={
        <View style={styles.header}>
          <BackButton />
        </View>
      }>
      {result.state === 'loading' ? <StateMessage kind="loading" label={t('journal.loading')} /> : null}
      {result.state === 'error' ? <StateMessage kind="error" title={t('journal.error')} actionLabel={t('results.retry')} onAction={reload} actionStyle="link" /> : null}
      {result.state === 'ready' && !result.data ? <StateMessage kind="empty" title={t('journal.missing')} /> : null}
      {result.state === 'ready' && result.data ? <Entry row={result.data} /> : null}
    </Screen>
  );
}

function Entry({ row }: { row: JournalRow }) {
  const t = useCopy();
  const styles = useStyles();
  const [note, setNote] = useState(row.note);
  const [result, setResult] = useState(row.user_result_r === null ? '' : String(row.user_result_r));
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const asset = store.get().assets.find((a) => a.symbol === row.symbol);
  const level = (value: number | null) => (value === null ? '-' : asset ? formatPrice(asset, value, false) : String(value));

  const save = async () => {
    const parsed = parseResult(result);
    if (!parsed.ok) return setError(t('journal.errResult'));
    if (note.length > MAX_NOTE) return setError(t('journal.errNote'));
    setBusy(true);
    const { error: failed } = await supabase.from('journal_entries').update({ note, user_result_r: parsed.value }).eq('id', row.id);
    setBusy(false);
    if (failed) return setError(t('journal.errSave'));
    router.back();
  };

  const remove = () =>
    Alert.alert(t('journal.delete.title'), t('journal.delete.body'), [
      { text: t('journal.delete.keep'), style: 'cancel' },
      {
        text: t('journal.delete.confirm'),
        style: 'destructive',
        onPress: async () => {
          const { error: failed } = await supabase.from('journal_entries').delete().eq('id', row.id);
          if (failed) setError(t('journal.errSave'));
          else router.back();
        },
      },
    ]);

  return (
    <View style={styles.stack}>
      <AppText variant="title" accessibilityRole="header">
        {row.symbol}
      </AppText>
      <AppText variant="footnote" color="textSecondary">
        {`${row.direction === 'buy' ? t('journal.buy') : t('journal.sell')} · ${timeframeLabel(row.timeframe)}`}
      </AppText>

      <View style={styles.card}>
        <Line label={t('journal.entry')} value={level(row.entry_price)} />
        <Line label={t('journal.stop')} value={level(row.stop_loss)} />
        <Line label={t('journal.target', { n: 1 })} value={level(row.tp1)} />
        {row.tp2 !== null ? <Line label={t('journal.target', { n: 2 })} value={level(row.tp2)} /> : null}
        {row.tp3 !== null ? <Line label={t('journal.target', { n: 3 })} value={level(row.tp3)} /> : null}
      </View>

      <View style={styles.card}>
        <Line label={t('journal.outcome')} value={row.is_closed ? formatR(row.outcome_r) : t('journal.open')} />
        <AppText variant="caption" color="textTertiary">
          {t('journal.outcomeNote')}
        </AppText>
      </View>

      <TextField label={t('journal.myResult')} value={result} onChangeText={(v) => { setResult(v); setError(undefined); }} keyboardType="numbers-and-punctuation" returnKeyType="done" />
      <TextField label={t('journal.note')} value={note} onChangeText={(v) => { setNote(v); setError(undefined); }} multiline maxLength={MAX_NOTE} style={styles.noteInput} />
      {error ? (
        <AppText variant="footnote" color="negativeText" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
      <Button label={t('journal.save')} onPress={save} disabled={busy} />
      <PressableFeedback accessibilityRole="button" accessibilityLabel={t('journal.delete')} onPress={remove} style={styles.remove}>
        <AppText variant="bodyMedium" color="link">
          {t('journal.delete')}
        </AppText>
      </PressableFeedback>
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.line}>
      <AppText variant="footnote" color="textSecondary" style={styles.lineLabel}>
        {label}
      </AppText>
      <AppText variant="footnoteBold" tabular>
        {value}
      </AppText>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  stack: { marginTop: spacing.lg, gap: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  lineLabel: { flexShrink: 1 },
  noteInput: { minHeight: touchTarget * 2, textAlignVertical: 'top', borderRadius: radius.md },
  remove: { minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
}));
