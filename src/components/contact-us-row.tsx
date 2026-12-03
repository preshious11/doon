import Constants from 'expo-constants';
import * as Linking from 'expo-linking';

import { SettingsRow } from '@/components/settings-list';
import { store } from '@/data/store';
import { useCopy } from '@/lib/copy';
import { readDevice, writeDevice } from '@/lib/device-store';
import { newInstanceId, supportEmail, supportMailUrl } from '@/lib/support-mail';

async function instanceId(): Promise<string> {
  const saved = await readDevice<{ id: string }>('instance', { id: '' });
  if (saved.id) return saved.id;
  const id = newInstanceId();
  await writeDevice('instance', { id });
  return id;
}

/** "Contact us": opens the mail app to the address in app_flags. When no address is set, the row is not shown at all. */
export function ContactUsRow() {
  const t = useCopy();
  const email = supportEmail(store.get().flags);
  if (!email) return null;
  const open = async () => {
    try {
      const url = supportMailUrl(email, {
        version: Constants.expoConfig?.version ?? 'unknown',
        instanceId: await instanceId(),
        subject: t('contact.subject'),
        intro: t('contact.intro'),
      });
      await Linking.openURL(url);
    } catch {
      // No mail app, or the stored id could not be read.
    }
  };
  return <SettingsRow label={t('contact.label')} icon={require('@/assets/icons/mail.svg')} onPress={open} />;
}
