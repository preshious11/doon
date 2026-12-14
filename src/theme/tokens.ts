import { Platform } from 'react-native';


export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xxl: 24,
  xxxl: 32,
  huge: 40,
} as const;

// Longest comfortable line for text that is not inside a card. Centred text and large headlines are narrower.
export const readingWidth = { body: 340, headline: 300 } as const;

export const radius = {
  sm: 8,
  md: 12,
  pill: 999,
} as const;

export const sheetRadius = 28;

export const mediaAspect = 16 / 9;

export const logoSize = { sm: 36, md: 40 } as const;

export const iconSize = {
  xs: 12,
  md: 20,
  lg: 24,
} as const;

export const tabBar = {
  height: 56,
  tabHeight: 48,
  searchSize: 56,
  bottomGap: spacing.sm,
  gap: spacing.sm,
} as const;

// Material 3 disabled-content opacity, for controls that are temporarily inactive.
export const disabledOpacity = 0.38;

export const controlHeight = 36;

/** Height of the running-total chart on the Stats screen. */
export const chartHeight = 96;

export const badgeSize = { dot: 8, icon: 40, glyph: 28, hero: 64 } as const;

export const layout = {
  tabletBreakpoint: 600,
  contentMaxWidth: 600,
  screenPadding: spacing.lg,
  screenPaddingTablet: spacing.xxl,
  minLevelColumn: 64,
} as const;

export const scaleRange = { referenceWidth: 390, min: 0.85, minFontSize: 11 } as const;

export const minTouchTarget = { ios: 44, android: 48 } as const;
export const touchTarget = Platform.select({ ios: minTouchTarget.ios, default: minTouchTarget.android });

export const fontFamily = {
  display: 'SpecialGothicExpandedOne_400Regular',
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

const bodySize = 17;
const bodyLine = 24;

export const typography = {
  largeTitle: { fontFamily: fontFamily.display, fontSize: 34, lineHeight: 40 },
  wordmark: { fontFamily: fontFamily.display, fontSize: 30, lineHeight: 36 },
  title: { fontFamily: fontFamily.display, fontSize: 28, lineHeight: 34 },
  titleSans: { fontFamily: fontFamily.medium, fontSize: 28, lineHeight: 34 },
  title2: { fontFamily: fontFamily.display, fontSize: 22, lineHeight: 28 },
  title3: { fontFamily: fontFamily.display, fontSize: 20, lineHeight: 26 },
  title3Sans: { fontFamily: fontFamily.medium, fontSize: 20, lineHeight: 26 },
  articleTitle: { fontFamily: fontFamily.bold, fontSize: 28, lineHeight: 36 },
  articleHeading: { fontFamily: fontFamily.semibold, fontSize: 18, lineHeight: 26 },
  articleBody: { fontFamily: fontFamily.regular, fontSize: 16, lineHeight: 24 },
  title3Semibold: { fontFamily: fontFamily.semibold, fontSize: 20, lineHeight: 26 },
  title3Bold: { fontFamily: fontFamily.bold, fontSize: 20, lineHeight: 26 },
  headline: { fontFamily: fontFamily.bold, fontSize: 17, lineHeight: 22 },
  headlineMedium: { fontFamily: fontFamily.medium, fontSize: 20, lineHeight: 26 },
  body: { fontFamily: fontFamily.regular, fontSize: bodySize, lineHeight: bodyLine },
  bodyMedium: { fontFamily: fontFamily.medium, fontSize: bodySize, lineHeight: bodyLine },
  bodyBold: { fontFamily: fontFamily.bold, fontSize: bodySize, lineHeight: bodyLine },
  subheadMedium: { fontFamily: fontFamily.medium, fontSize: 15, lineHeight: 22 },
  subhead: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 22 },
  calloutSemibold: { fontFamily: fontFamily.semibold, fontSize: 14, lineHeight: 21 },
  footnote: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 19 },
  footnoteMedium: { fontFamily: fontFamily.medium, fontSize: 13, lineHeight: 19 },
  footnoteBold: { fontFamily: fontFamily.bold, fontSize: 13, lineHeight: 19 },
  caption: { fontFamily: fontFamily.regular, fontSize: 12, lineHeight: 18 },
  captionSemibold: { fontFamily: fontFamily.semibold, fontSize: 12, lineHeight: 18 },
  captionMedium: { fontFamily: fontFamily.medium, fontSize: 12, lineHeight: 18 },
  otp: { fontFamily: fontFamily.display, fontSize: 24, lineHeight: 30 },
} as const;

export const maxFontScale = 1.5;

export type TypographyRole = keyof typeof typography;

export const maxDenseFontScale = 1.3;

export const newsThumb = { width: 96, height: 72 } as const;
