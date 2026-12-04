import { router } from 'expo-router';
import { Alert, Share, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BackButton } from '@/components/back-button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { SettingsRow, SettingsSection } from '@/components/settings-list';
import { copy, useCopy } from '@/lib/copy';
import { supabase } from '@/lib/supabase';
import { useSetup } from '@/state/setup-context';
import { iconSize, radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';
import { maskEmail } from '@/utils/email';

const AVATAR = spacing.xxxl * 2.75;

export default function ProfileDetailsScreen() {
  const styles = useStyles();
  const t = useCopy();
  const { email, displayName } = useSetup();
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

      <View style={styles.avatar} accessible={false}>
        <Icon source={require('@/assets/icons/avatar-large.svg')} size={iconSize.lg * 2} color="textSecondary" />
      </View>

      <View style={styles.stack}>
        <SettingsSection title="Details">
          <SettingsRow label="Name" icon={require('@/assets/icons/user-name.svg')} value={displayName || t('profile.name.add')} onPress={() => router.push('/name-sheet')} />
          <SettingsRow
            label="Email"
            icon={require('@/assets/icons/mail.svg')}
            value={email ? maskEmail(email) : 'Not set'}
            chevron={false}
            onPress={noop}
          />
        </SettingsSection>
        <SettingsSection title="Security">
          <SettingsRow label="Password" icon={require('@/assets/icons/lock.svg')} value="Change" onPress={noop} />
          <SettingsRow label={t('export.row')} icon={require('@/assets/icons/mail.svg')} chevron={false} onPress={exportData} />
        </SettingsSection>
      </View>
    </Screen>
  );
}

function noop() {}

async function exportData() {
  const { data, error } = await supabase.rpc('export_my_data');
  if (error || !data) {
    Alert.alert(copy('export.failed'));
    return;
  }
  await Share.share({ message: JSON.stringify(data, null, 2) }).catch(() => undefined);
}

const useStyles = createStyles((colors) => ({
  header: { gap: spacing.lg, alignItems: 'flex-start' },
  avatar: {
    alignSelf: 'center',
    width: AVATAR,
    height: AVATAR,
    borderRadius: radius.pill,
    backgroundColor: colors.avatar,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xxl,
  },
  stack: { marginTop: spacing.xxl, gap: spacing.xxl },
}));
