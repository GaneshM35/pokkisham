import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ASSET_CLASSES } from '@pokkisham/shared-types';
import { renderThemeCss } from './css.ts';
import { chartColors, colors } from './tokens.ts';

describe('ui tokens', () => {
  it('keeps theme.css in sync with tokens.ts (run `npm run tokens:css` if this fails)', () => {
    const onDisk = readFileSync(new URL('../theme.css', import.meta.url), 'utf8');
    expect(onDisk).toBe(renderThemeCss());
  });

  it('defines every colour for both light and dark schemes', () => {
    expect(Object.keys(colors.dark).sort()).toEqual(Object.keys(colors.light).sort());
    expect(chartColors.dark.length).toBe(chartColors.light.length);
  });

  it('has a distinct chart colour for every asset class', () => {
    expect(new Set(chartColors.light).size).toBeGreaterThanOrEqual(ASSET_CLASSES.length);
    expect(new Set(chartColors.dark).size).toBeGreaterThanOrEqual(ASSET_CLASSES.length);
  });
});
