import { router } from 'expo-router';

import { AppText } from '@/components/app-text';
import { useCopy } from '@/lib/copy';

// "By tapping Sign up, you agree to Doon's Terms of use and Privacy policy." with the two document names as links that open the
// documents to read (no Accept buttons there). The wording and the link names come from app_copy.
export function LegalLine({ action }: { action: 'signUp' | 'signIn' }) {
  const t = useCopy();
  const parts = t(`legal.line.${action}`).split(/(\{terms\}|\{privacy\})/);
  return (
    <AppText variant="caption" color="textTertiary" style={{ textAlign: 'center' }}>
      {parts.map((part, index) => {
        if (part === '{terms}') {
          return (
            <AppText key={index} variant="caption" color="link" accessibilityRole="link" onPress={() => router.push('/terms')}>
              {t('legal.terms.link')}
            </AppText>
          );
        }
        if (part === '{privacy}') {
          return (
            <AppText key={index} variant="caption" color="link" accessibilityRole="link" onPress={() => router.push('/privacy')}>
              {t('legal.privacy.link')}
            </AppText>
          );
        }
        return part;
      })}
    </AppText>
  );
}
