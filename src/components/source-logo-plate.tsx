import { Image } from 'expo-image';
import { View } from 'react-native';

import { sourceLogos } from '@/data/source-logos';
import { radius, spacing } from '@/theme';
import { createStyles } from '@/theme/theme-context';

// A plate with the publisher's logo, shown in the picture's place on a card whose feed has no picture.
// Renders nothing until the publisher's logo has been supplied.
export function SourceLogoPlate({ source }: { source: string }) {
  const styles = useStyles();
  const logo = sourceLogos[source];
  if (!logo) return null;
  return (
    <View style={styles.plate} accessible={false}>
      <Image source={logo} style={styles.logo} contentFit="contain" accessible={false} />
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  plate: {
    width: '26%',
    aspectRatio: 1,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.logoPlate,
  },
  logo: { width: '100%', height: '100%' },
}));
