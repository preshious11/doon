import { LegalScreen } from '@/components/legal-screen';
import { termsOfUse } from '@/data/legal';

export default function TermsScreen() {
  return <LegalScreen title="Terms of use" document={termsOfUse} />;
}
