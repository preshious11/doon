import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Icon } from '@/components/icon';
import { SheetButton, SheetFrame, SheetGroup, SheetOption } from '@/components/sheet-parts';
import { getPlatformOptions, type PlatformId } from '@/content/setup-options';
import { useSetup } from '@/state/setup-context';
import { iconSize, radius, spacing, touchTarget, typography } from '@/theme';
import { createStyles, useColors } from '@/theme/theme-context';
import { useCopy } from '@/lib/copy';

const LOGO = spacing.xxxl - spacing.xs;

function Logo({ source, plate }: { source: number; plate?: 'light' | 'dark' }) {
  const styles = useStyles();
  return (
    <View style={[styles.plate, plate === 'dark' && styles.plateDark]}>
      <Image source={source} style={styles.logo} contentFit="contain" accessible={false} />
    </View>
  );
}

export default function PlatformsSheet() {
  const t = useCopy();
  const styles = useStyles();
  const colors = useColors();
  const { platforms, setPlatforms, revision } = useSetup();
  const [draftRevision, setDraftRevision] = useState(revision);
  const [draft, setDraft] = useState<PlatformId[]>(platforms);
  const [query, setQuery] = useState('');

  const matches = getPlatformOptions().filter((p) => p.label.toLowerCase().includes(query.trim().toLowerCase()));
  const toggle = (id: PlatformId) =>
    setDraft((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  return (
    <SheetFrame
      title="Trading platforms"
      subtitle={t('platforms.sheet.subtitle')}
      fill
      footer={
        <SheetButton
          label="Save"
          tone="primary"
          onPress={async () => {
            const result = await setPlatforms(draft, draftRevision);
            if (result.status === 'conflict' && result.snapshot) {
              setDraft(result.snapshot.platforms);
              setDraftRevision(result.snapshot.revision);
            }
            if (result.status !== 'success') return;
            router.back();
          }}
        />
      }>
      <View style={styles.search}>
        <Icon source={require('@/assets/icons/search.svg')} size={iconSize.md} color="textSecondary" />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search platforms"
          placeholderTextColor={colors.sheetSubtitle}
          accessibilityLabel="Search platforms"
          autoCorrect={false}
          style={styles.input}
        />
      </View>
      {matches.length === 0 ? (
        <AppText variant="footnote" color="sheetSubtitle" accessibilityLiveRegion="polite">
          {`No platforms match "${query.trim()}"`}
        </AppText>
      ) : (
        <SheetGroup>
          {matches.map((platform) => (
            <SheetOption
              key={platform.id}
              label={platform.label}
              leading={<Logo source={platform.logo} plate={platform.plate} />}
              selected={draft.includes(platform.id)}
              selector="checkbox"
              onPress={() => toggle(platform.id)}
            />
          ))}
        </SheetGroup>
      )}
    </SheetFrame>
  );
}

const useStyles = createStyles((colors) => ({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.sheetGroup,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: touchTarget,
  },
  input: { flex: 1, color: colors.textPrimary, ...typography.body, paddingVertical: spacing.md },
  plate: {
    width: LOGO,
    height: LOGO,
    borderRadius: radius.sm,
    backgroundColor: colors.logoPlate,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plateDark: { backgroundColor: colors.logoPlateDark },
  logo: { width: LOGO - spacing.sm, height: LOGO - spacing.sm },
}));
