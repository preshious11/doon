import { Image } from 'expo-image';
import type { ImageStyle, StyleProp } from 'react-native';

import { radius } from '@/theme';
import { createStyles } from '@/theme/theme-context';

type MediaImageProps = { uri?: string | null; style?: StyleProp<ImageStyle> };

// A story or lesson picture. Without one nothing is drawn, so there is never an empty grey box.
export function MediaImage({ uri, style }: MediaImageProps) {
  const styles = useStyles();
  if (!uri) return null;
  return <Image source={{ uri }} style={[styles.box, style]} contentFit="cover" transition={150} accessible={false} />;
}

const useStyles = createStyles((colors) => ({
  box: { backgroundColor: colors.surfaceAlt, borderRadius: radius.sm },
}));
