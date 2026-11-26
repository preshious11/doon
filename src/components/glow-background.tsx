import { Image } from 'expo-image';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { createStyles, useScheme } from '@/theme/theme-context';

export type GlowVariant = 'top' | 'onboarding' | 'onboardingHero';

const topGlow = { source: require('@/assets/glow/top.png'), ratio: 804 / 558 };
const onboardingGlow = { source: require('@/assets/glow/onboarding-glow.png'), ratio: 804 / 1384 };
const heroFade = { source: require('@/assets/glow/onboarding-1-fade.png'), ratio: 804 / 1118 };
const heroFadeLight = require('@/assets/glow/onboarding-1-fade-light.png');
const heroViolet = require('@/assets/glow/hero-violet.png');
const heroOlive = require('@/assets/glow/hero-olive.png');

const FRAME_WIDTH = 402;
const FRAME_HEIGHT = 874;
const ORB_SIZE = 318 / FRAME_WIDTH;
const ORB_BLEED = 1.4151;
const ORB_SCALE = 1 + ORB_BLEED * 2;
const VIOLET_ORB = { left: 11 / FRAME_WIDTH, top: 241 / FRAME_HEIGHT };
const OLIVE_ORB = { left: 123 / FRAME_WIDTH, top: 10 / FRAME_HEIGHT };
const FADE_TOP = 315 / FRAME_HEIGHT;

function Orb({ source, origin }: { source: number; origin: { left: number; top: number } }) {
  const { width, height } = useWindowDimensions();
  const box = ORB_SIZE * width;
  const side = box * ORB_SCALE;
  return (
    <Image
      source={source}
      style={{
        position: 'absolute',
        width: side,
        height: side,
        left: origin.left * width - box * ORB_BLEED,
        top: origin.top * height - box * ORB_BLEED,
      }}
      contentFit="fill"
      accessible={false}
    />
  );
}

function HeroFade() {
  const styles = useStyles();
  const scheme = useScheme();
  const { height } = useWindowDimensions();
  return (
    <Image
      source={scheme === 'light' ? heroFadeLight : heroFade.source}
      style={[styles.layer, { bottom: 0, height: height * (1 - FADE_TOP) }]}
      contentFit="fill"
      accessible={false}
    />
  );
}

function Layer({ layer, position }: { layer: { source: number; ratio: number }; position: 'top' | 'bottom' }) {
  const styles = useStyles();
  return (
    <Image
      source={layer.source}
      style={[styles.layer, { aspectRatio: layer.ratio }, position === 'top' ? { top: 0 } : { bottom: 0 }]}
      contentFit="fill"
      accessible={false}
    />
  );
}

export function GlowBackground({ variant }: { variant: GlowVariant }) {
  const styles = useStyles();
  const scheme = useScheme();
  if (scheme === 'light') {
    return (
      <View style={styles.root} pointerEvents="none">
        {variant === 'onboardingHero' ? (
          <>
            <Orb source={heroViolet} origin={VIOLET_ORB} />
            <HeroFade />
            <Orb source={heroOlive} origin={OLIVE_ORB} />
          </>
        ) : (
          <Orb source={heroOlive} origin={OLIVE_ORB} />
        )}
      </View>
    );
  }
  return (
    <View style={styles.root} pointerEvents="none">
      {variant === 'top' ? <Layer layer={topGlow} position="top" /> : null}
      {variant === 'onboarding' ? <Layer layer={onboardingGlow} position="top" /> : null}
      {variant === 'onboardingHero' ? (
        <>
          <Orb source={heroViolet} origin={VIOLET_ORB} />
          <HeroFade />
          <Orb source={heroOlive} origin={OLIVE_ORB} />
        </>
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  root: { ...StyleSheet.absoluteFill, backgroundColor: colors.background, overflow: 'hidden' },
  layer: { position: 'absolute', left: 0, right: 0, width: '100%' },
}));
