import { isCurrent, personalKey } from '@/state/account-scope';
import { useAuth } from '@/state/auth-context';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { SheetFrame } from '@/components/sheet-parts';
import { TextField } from '@/components/text-field';
import { store } from '@/data/store';
import { useCopy } from '@/lib/copy';
import { discardDevice, readDevice, writeDevice } from '@/lib/device-store';
import { DEFAULT_RISK_PERCENT, parseAmount, positionSize, WARN_RISK_PERCENT } from '@/lib/position-size';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

const KEY = 'position-size';
type Saved = { account: string; risk: string };

function plainNumber(value: number, digits: number): string {
  return Number(value.toFixed(digits)).toLocaleString('en-US', { maximumFractionDigits: digits });
}

// Opened from a signal. Uses that signal's own entry and stop; the last account size and risk are remembered on this phone only.
export default function PositionSizeSheet() {
  const { account: scope } = useAuth();
  const t = useCopy();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { signals, assets } = store.get();
  const signal = signals.find((row) => row.id === id);
  const asset = signal ? assets.find((row) => row.id === signal.asset_id) : undefined;

  const [account, setAccount] = useState('');
  const [risk, setRisk] = useState(String(DEFAULT_RISK_PERCENT));
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void discardDevice(KEY);
    if (!scope.userId) return;
    let mounted = true;
    readDevice<Saved>(personalKey(scope, KEY), { account: '', risk: String(DEFAULT_RISK_PERCENT) }).then((saved) => {
      if (!mounted || !isCurrent(scope)) return;
      setAccount(saved.account);
      setRisk(saved.risk);
      setLoaded(true);
    });
    return () => { mounted = false; };
  }, [scope]);
  useEffect(() => {
    if (loaded && scope.userId && isCurrent(scope)) void writeDevice(personalKey(scope, KEY), { account, risk });
  }, [account, risk, loaded, scope]);

  if (!signal || !asset) {
    return (
      <SheetFrame title={t('size.title')}>
        <AppText variant="subhead" color="textSecondary">
          {t('size.missing')}
        </AppText>
      </SheetFrame>
    );
  }

  const touched = account.trim() !== '';
  const result = positionSize({
    account: parseAmount(account),
    riskPercent: parseAmount(risk),
    entry: signal.entry_price,
    stop: signal.stop_loss,
    kind: asset.asset_class,
  });
  const problem = !result.ok ? { account: t('size.errAccount'), risk: t('size.errRisk'), riskCap: t('size.errCap'), distance: t('size.errDistance') }[result.reason] : undefined;
  const base = asset.symbol.split('/')[0];

  return (
    <SheetFrame title={t('size.title')} subtitle={t('size.subtitle')}>
      <View style={styles.stack}>
        <AppText variant="footnote" color="textSecondary">
          {t('risk.size')}
        </AppText>
        <View style={styles.field}>
          <AppText variant="footnoteBold" color="textSecondary">
            {t('size.account')}
          </AppText>
          <TextField label={t('size.account')} value={account} onChangeText={setAccount} keyboardType="decimal-pad" inputMode="decimal" returnKeyType="done" />
        </View>
        <View style={styles.field}>
          <AppText variant="footnoteBold" color="textSecondary">
            {t('size.risk')}
          </AppText>
          <TextField
            label={t('size.risk')}
            value={risk}
            onChangeText={setRisk}
            keyboardType="decimal-pad"
            inputMode="decimal"
            returnKeyType="done"
            error={result.ok === false && (result.reason === 'risk' || result.reason === 'riskCap') ? problem : undefined}
          />
        </View>

        {result.ok ? (
          <>
            {result.highRisk ? (
              <AppText variant="footnote" color="textSecondary" accessibilityLiveRegion="polite">
                {t('size.warn', { percent: WARN_RISK_PERCENT })}
              </AppText>
            ) : null}
            {touched ? (
              <View style={styles.card} accessibilityLiveRegion="polite">
                <Line label={t('size.riskAmount')} value={plainNumber(result.riskAmount, 2)} />
                <Line label={t('size.distance')} value={plainNumber(result.distance, asset.price_decimals + 2)} />
                <Line label={t('size.units')} value={`${plainNumber(result.units, 6)} ${asset.asset_class === 'forex' ? '' : base}`.trim()} />
                {result.lots !== undefined ? <Line label={t('size.lots')} value={result.lots.toFixed(2)} /> : null}
                {result.lots !== undefined ? (
                  <AppText variant="caption" color="textTertiary">
                    {t('size.lotsNote')}
                  </AppText>
                ) : null}
              </View>
            ) : null}
          </>
        ) : touched && problem && result.reason !== 'risk' && result.reason !== 'riskCap' ? (
          <AppText variant="footnote" color="negativeText" accessibilityLiveRegion="polite">
            {problem}
          </AppText>
        ) : null}

        <AppText variant="caption" color="textTertiary">
          {t('size.estimate')} {t('size.device')}
        </AppText>
      </View>
    </SheetFrame>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.line}>
      <AppText variant="footnote" color="textSecondary" style={styles.label}>
        {label}
      </AppText>
      <AppText variant="footnoteBold" tabular>
        {value}
      </AppText>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  stack: { gap: spacing.lg, paddingBottom: spacing.lg },
  field: { gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  label: { flexShrink: 1 },
}));
