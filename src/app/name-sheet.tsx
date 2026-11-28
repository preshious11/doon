import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/button';
import { SheetFrame } from '@/components/sheet-parts';
import { TextField } from '@/components/text-field';
import { useCopy } from '@/lib/copy';
import { useSetup } from '@/state/setup-context';
import { spacing } from '@/theme';
import { haptics } from '@/utils/haptics';

const MAX_NAME = 50;

// Profile > Name. Saved through the same profile update as the person's other choices.
export default function NameSheet() {
  const t = useCopy();
  const { displayName, setDisplayName } = useSetup();
  const [value, setValue] = useState(displayName);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busy) return;
    const name = value.trim();
    if (name.length > MAX_NAME) {
      setError(t('profile.name.tooLong'));
      haptics.error();
      return;
    }
    setBusy(true);
    const saved = await setDisplayName(name);
    setBusy(false);
    if (!saved) {
      setError(t('profile.name.failed'));
      haptics.error();
      return;
    }
    router.back();
  };

  return (
    <SheetFrame
      title={t('profile.name.title')}
      subtitle={t('profile.name.line')}
      footer={<Button label={t('profile.name.save')} onPress={save} disabled={busy} />}>
      <View style={{ paddingBottom: spacing.lg }}>
        <TextField
          label={t('profile.name.label')}
          value={value}
          onChangeText={(text) => {
            setValue(text);
            if (error) setError(undefined);
          }}
          error={error}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          returnKeyType="done"
          onSubmitEditing={save}
        />
      </View>
    </SheetFrame>
  );
}
