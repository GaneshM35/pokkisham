/**
 * Pokkisham design tokens — the single source of truth for brand colour,
 * type and spacing on web and mobile. Web consumes the generated theme.css;
 * mobile imports these objects directly.
 *
 * This file must stay free of imports so the CSS generator can run on Node.
 */

export const brand = {
  name: 'POKKISHAM',
  tamilName: 'பொக்கிஷம்',
  meaning: 'Treasure',
  tagline: 'Your family’s wealth. Your family’s future.',
} as const;

export interface ColorScheme {
  background: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  primary: string;
  primaryForeground: string;
  primarySoft: string;
  accent: string;
  accentSoft: string;
  positive: string;
  negative: string;
  warning: string;
  warningSoft: string;
  info: string;
}

export const colors: { light: ColorScheme; dark: ColorScheme } = {
  light: {
    background: '#f7f6f2',
    surface: '#ffffff',
    surfaceMuted: '#f1efe9',
    border: '#e5e2d9',
    borderStrong: '#cfcbbf',
    text: '#1b1e20',
    textMuted: '#555b60',
    textSubtle: '#80868b',
    primary: '#0f4c45',
    primaryForeground: '#ffffff',
    primarySoft: '#e2eeeb',
    accent: '#a8791f',
    accentSoft: '#f5ecd7',
    positive: '#1c7a4c',
    negative: '#b42318',
    warning: '#a14a06',
    warningSoft: '#fdf0dc',
    info: '#1d5fa8',
  },
  dark: {
    background: '#0e1113',
    surface: '#161a1d',
    surfaceMuted: '#1d2226',
    border: '#2a3035',
    borderStrong: '#3a4248',
    text: '#eceeef',
    textMuted: '#a6acb1',
    textSubtle: '#7b8288',
    primary: '#5fb8a8',
    primaryForeground: '#0b1f1c',
    primarySoft: '#15302c',
    accent: '#d9b45a',
    accentSoft: '#2e2715',
    positive: '#4cc38a',
    negative: '#f97066',
    warning: '#f5a524',
    warningSoft: '#33240c',
    info: '#6ca8f0',
  },
};

/**
 * Categorical palette for allocation charts, ordered for adjacent contrast.
 * One colour per asset class so no two classes ever share a colour.
 */
export const chartColors: { light: readonly string[]; dark: readonly string[] } = {
  light: [
    '#0f4c45',
    '#c0922f',
    '#3b6ea5',
    '#7a9e7e',
    '#a65d47',
    '#6b5b95',
    '#4f8a8b',
    '#9c8f6e',
    '#b5677d',
    '#5c6b7a',
    '#8a8f3c',
    '#6fa8c9',
  ],
  dark: [
    '#5fb8a8',
    '#d9b45a',
    '#6ca0d8',
    '#97bd9b',
    '#d08a73',
    '#9d8cc4',
    '#7fbcbd',
    '#c4b791',
    '#d6909f',
    '#8d9cab',
    '#b8bd6a',
    '#93c4e0',
  ],
};

export const fontFamily = {
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Tamil", "Helvetica Neue", Arial, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
} as const;

/** Type scale in px: [fontSize, lineHeight]. */
export const fontSize = {
  xs: [12, 16],
  sm: [14, 20],
  base: [16, 24],
  lg: [18, 28],
  xl: [20, 28],
  '2xl': [24, 32],
  '3xl': [30, 36],
} as const;

/** 4px spacing grid. */
export const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  full: 9999,
} as const;
