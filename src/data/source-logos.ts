import type { ImageSource } from 'expo-image';

// Logos for publishers whose feeds carry no pictures. The designer supplies the files (never redrawn here); each goes in
// assets/sources/ and is listed under the publisher's name exactly as it appears on a news card.
//   OilPrice:    require('@/assets/sources/oilprice.png')
//   MarketWatch: require('@/assets/sources/marketwatch.png')
//   CNBC:        require('@/assets/sources/cnbc.png')
export const sourceLogos: Record<string, ImageSource | number | undefined> = {};
