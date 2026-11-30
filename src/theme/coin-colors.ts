// Colours of the currency and coin discs. They are coin identities, not interface colours, so they live here with the other
// colours and not inside data or components. A coin with no logo of its own falls back to a neutral grey.
export const coinColors = {
  USD: '#2E7D33',
  EUR: '#003399',
  GBP: '#C8102E',
  JPY: '#BC002D',
  AUD: '#00843D',
  CAD: '#D52B1E',
  XAU: '#D4B038',
  XAG: '#9AA0A6',
  USOIL: '#5B4B3A',
  index: '#3366CC',
  quote: '#26A17D',
  fallback: '#3A3A3C',
} as const;
