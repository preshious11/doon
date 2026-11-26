import { LegalScreen } from '@/components/legal-screen';
import { privacyPolicy } from '@/data/legal';

export default function PrivacyScreen() {
  return <LegalScreen title="Privacy policy" document={privacyPolicy} />;
}
