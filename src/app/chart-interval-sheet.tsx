import { router } from 'expo-router';

import { chartIntervals } from '@/components/chart-interval-menu';
import { SheetFrame, SheetGroup, SheetOption } from '@/components/sheet-parts';
import { useChartInterval } from '@/data/sort-store';

export default function ChartIntervalSheet() {
  const [interval, setInterval] = useChartInterval();
  return (
    <SheetFrame title="Time frame">
      <SheetGroup>
        {chartIntervals.map((option) => (
          <SheetOption
            key={option.id}
            label={option.label}
            selected={option.id === interval}
            selector="check"
            onPress={() => {
              setInterval(option.id);
              router.back();
            }}
          />
        ))}
      </SheetGroup>
    </SheetFrame>
  );
}
