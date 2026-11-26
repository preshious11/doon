import { useLocalSearchParams } from 'expo-router';

import { AppText } from '@/components/app-text';
import { SheetFrame, SheetGroup } from '@/components/sheet-parts';
import { SignalDetailPlatformRow } from '@/components/signal-detail-platform-row';
import { getSignalDetail, platformsFor } from '@/data/signal-detail';
import type { SignalPlatform } from '@/data/signal-detail-types';
import type { MarketKind } from '@/data/types';

export default function SignalPlatformsSheet() {
  const { id, market, symbol, skip } = useLocalSearchParams<{ id?: string; market?: MarketKind; symbol?: string; skip?: string }>();
  const detail = id ? getSignalDetail(id) : null;

  let others: SignalPlatform[] = detail?.otherPlatforms ?? [];
  let pair = detail?.pair ?? symbol ?? '';
  if (!detail && market) {
    const { primary, others: rest } = platformsFor(market);
    others = [primary, ...rest].filter((platform) => platform.id !== skip);
    pair = symbol ?? '';
  }

  if (others.length === 0) {
    return (
      <SheetFrame title="More platforms" fill>
        <AppText variant="footnote" color="sheetSubtitle" accessibilityLiveRegion="polite">
          No other platforms list this pair.
        </AppText>
      </SheetFrame>
    );
  }

  return (
    <SheetFrame title="More platforms" subtitle={`Your other platforms that list ${pair}.`} fill>
      <SheetGroup>
        {others.map((platform) => (
          <SignalDetailPlatformRow key={platform.id} platform={platform} />
        ))}
      </SheetGroup>
    </SheetFrame>
  );
}
