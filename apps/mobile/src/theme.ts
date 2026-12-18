import { useColorScheme } from 'react-native';
import { chartColors, colors, radius, spacing } from '@pokkisham/ui-tokens';

export function useTheme() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { scheme, c: colors[scheme], chart: chartColors[scheme], radius, spacing } as const;
}

export type Theme = ReturnType<typeof useTheme>;
