import { router } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { SettingsCard, SettingsRow, SettingsSection, SettingsSwitchRow } from '@/components/settings-list';
import { haptics } from '@/utils/haptics';
import { useCopy } from '@/lib/copy';
import { experienceOptions, marketShortLabels } from '@/content/setup-options';
import { getRecordSummary } from '@/data/catalogue';
import { windowSample } from '@/components/strict-record';
import { useRemote } from '@/hooks/use-remote';
import { formatPercent, formatR } from '@/lib/results-format';
import { loadStrictRows, pickStrictRow } from '@/lib/results-strict';
import { useSetup } from '@/state/setup-context';
import { iconSize, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { maskEmail } from '@/utils/email';

const themeLabels = { light: 'Light', dark: 'Dark', system: 'System' } as const;

export default function ProfileScreen() {
  const t = useCopy();
  const styles = useStyles();
  const { email, experience, markets, platforms, watchlist, theme, notifications, hapticsOn, setHapticsOn } = useSetup();
  const level = experienceOptions.find((option) => option.id === experience)?.label;
  const strict = useRemote(loadStrictRows, []).result;
  const strictRow = strict.state === 'ready' ? pickStrictRow(strict.data, '30d', 'full', 'all') : undefined;
  const record = getRecordSummary('30d');
  const notificationsOn = notifications.signals || notifications.updates || notifications.alerts;

  return (
    <Screen scroll topOffset={spacing.lg}
      header={
        <View style={styles.header}>
          <BackButton />
          <AppText variant="title" accessibilityRole="header">
            Profile
          </AppText>
        </View>
      }>

      <View style={styles.stack}>
        <View style={styles.identity}>
          <View style={styles.avatar}>
            <Icon source={require('@/assets/icons/profile-avatar.svg')} size={iconSize.lg} color="textSecondary" />
          </View>
          <View style={styles.identityText}>
            <AppText variant="bodyMedium" numberOfLines={1}>
              {email ? maskEmail(email) : 'Signed in'}
            </AppText>
            <AppText variant="footnote" color="textSecondary">
              {level ?? 'Trading level not set'}
            </AppText>
          </View>
        </View>

        <SettingsSection title="App">
          <SettingsRow
            label="Statistics"
            icon={require('@/assets/icons/analytics-01.svg')}
            value={record.closed === 0 ? 'No results yet' : '30D'}
            note={
              record.closed === 0 || !strictRow
                ? undefined
                : t('stats.profile', {
                    win: formatPercent(strictRow.win_rate),
                    avg: formatR(strictRow.avg_r_final_exit),
                    sample: windowSample(strictRow.closed_count, strictRow.closed_from, strictRow.closed_to, t),
                  })
            }
            onPress={() => router.push('/stats')}
          />
          <SettingsRow
            label={t('journal.title')}
            icon={require('@/assets/icons/book-open-02.svg')}
            onPress={() => router.push('/journal')}
          />
          <SettingsRow
            label="Trading level"
            icon={require('@/assets/icons/trading-level.svg')}
            value={level ?? 'Not set'}
            onPress={() => router.push('/trading-level-sheet')}
          />
          <SettingsRow
            label="Markets"
            icon={require('@/assets/icons/markets.svg')}
            value={markets.length ? markets.map((id) => marketShortLabels[id]).join(', ') : 'Not set'}
            onPress={() => router.push('/markets-sheet')}
          />
          <SettingsRow
            label="Trading platforms"
            icon={require('@/assets/icons/platforms.svg')}
            value={platforms.length ? `${platforms.length} selected` : 'Not set'}
            onPress={() => router.push('/platforms-sheet')}
          />
          <SettingsRow
            label="Watchlist"
            icon={require('@/assets/icons/watchlist.svg')}
            value={watchlist.length === 1 ? '1 asset' : `${watchlist.length} assets`}
            onPress={() => router.navigate('/watchlist')}
          />
        </SettingsSection>

        <SettingsSection title="Settings">
          <SettingsRow
            label="Notifications"
            icon={require('@/assets/icons/bell.svg')}
            value={notificationsOn ? 'On' : 'Off'}
            onPress={() => router.push('/notifications-sheet')}
          />
          <SettingsRow
            label="Theme"
            icon={require('@/assets/icons/theme.svg')}
            value={themeLabels[theme]}
            onPress={() => router.push('/theme-sheet')}
          />
          <SettingsSwitchRow
            label="Haptic feedback"
            icon={require('@/assets/icons/phone.svg')}
            value={hapticsOn}
            onChange={(value) => {
              setHapticsOn(value);
              if (value) haptics.selection();
            }}
          />
          <SettingsRow
            label="Profile"
            icon={require('@/assets/icons/profile.svg')}
            onPress={() => router.push('/profile-details')}
          />
        </SettingsSection>

        <SettingsSection title="Support">
          <SettingsRow
            label="Help and feedback"
            icon={require('@/assets/icons/help-feedback.svg')}
            onPress={() => router.push('/help')}
          />
          <SettingsRow
            label="Terms of use"
            icon={require('@/assets/icons/terms-of-use.svg')}
            onPress={() => router.push('/terms')}
          />
          <SettingsRow
            label="Privacy policy"
            icon={require('@/assets/icons/privacy-policy.svg')}
            onPress={() => router.push('/privacy')}
          />
        </SettingsSection>

        <SettingsSection title={t('about.section')}>
          <SettingsRow
            label={t('about.row')}
            icon={require('@/assets/icons/help-trading-platforms.svg')}
            onPress={() => router.push('/data-sources')}
          />
        </SettingsSection>

        <SettingsCard>
          <SettingsRow
            label="Sign out"
            icon={require('@/assets/icons/log-out.svg')}
            chevron={false}
            onPress={() => router.push('/sign-out-sheet')}
          />
          <SettingsRow
            label="Delete account"
            icon={require('@/assets/icons/delete-02.svg')}
            chevron={false}
            destructive
            onPress={() => router.push('/delete-account-sheet')}
          />
        </SettingsCard>
      </View>
    </Screen>
  );
}

const useStyles = createStyles((colors) => ({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  stack: { marginTop: spacing.xxl, gap: spacing.xxl },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  avatar: {
    width: spacing.xxxl + spacing.xxl,
    height: spacing.xxxl + spacing.xxl,
    borderRadius: radius.pill,
    backgroundColor: colors.avatar,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityText: { flexShrink: 1, gap: spacing.xs },
}));
