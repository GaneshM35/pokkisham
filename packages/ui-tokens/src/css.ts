import { chartColors, colors, fontFamily, radius, type ColorScheme } from './tokens.ts';

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function schemeVars(scheme: ColorScheme, charts: readonly string[]): string[] {
  return [
    ...Object.entries(scheme).map(([name, value]) => `--pk-${kebab(name)}: ${value};`),
    ...charts.map((value, i) => `--pk-chart-${i + 1}: ${value};`),
  ];
}

const indent = (lines: string[], depth: number) =>
  lines.map((l) => `${'  '.repeat(depth)}${l}`).join('\n');

/**
 * Renders the Tailwind v4 theme. Light is the default; dark follows the OS
 * unless `data-theme` on <html> forces a scheme.
 */
export function renderThemeCss(): string {
  const light = schemeVars(colors.light, chartColors.light);
  const dark = schemeVars(colors.dark, chartColors.dark);
  const themeColors = [
    ...Object.keys(colors.light).map((name) => `--color-${kebab(name)}: var(--pk-${kebab(name)});`),
    ...chartColors.light.map((_, i) => `--color-chart-${i + 1}: var(--pk-chart-${i + 1});`),
  ];

  return `/* Generated from packages/ui-tokens/src/tokens.ts — do not edit by hand.
   Regenerate with: npm run tokens:css */

:root {
${indent([...light, 'color-scheme: light;'], 1)}
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) {
${indent([...dark, 'color-scheme: dark;'], 2)}
  }
}

:root[data-theme='dark'] {
${indent([...dark, 'color-scheme: dark;'], 1)}
}

@theme inline {
${indent(
  [
    ...themeColors,
    `--font-sans: ${fontFamily.sans};`,
    `--font-mono: ${fontFamily.mono};`,
    `--radius-sm: ${radius.sm}px;`,
    `--radius-md: ${radius.md}px;`,
    `--radius-lg: ${radius.lg}px;`,
  ],
  1,
)}
}
`;
}
