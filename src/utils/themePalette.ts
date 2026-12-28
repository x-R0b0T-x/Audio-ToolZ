import { useEffect, useState } from 'react';
import { isValidTheme, type Theme } from './theme';

/**
 * Single source of truth for theme-aligned Canvas, SVG, graph, and band palettes.
 *
 * Permanent design rule:
 * - Zero inherited Studio Dark violet/green accents on foundry, candy, dream, and metallic.
 * - Functional audio level meter colors (green/yellow/orange/red) remain conventional.
 * - Default (Studio Dark) preserves 100% of its original colors unchanged.
 * - Zero em-dash (U+2014).
 */

export interface ThemePalette {
  id: Theme;
  isLight: boolean;
  scopeBg: string;
  scopeBgAlt: string;
  scopeBgDark: string;
  scopePrimary: string;
  scopeSecondary: string;
  scopeTertiary: string;
  scopeGridMajor: string;
  scopeGridMinor: string;
  scopeAxisText: string;
  gridMajor: string;
  gridMinor: string;
  axisText: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  primary: string;
  primaryRgb: string;
  secondary: string;
  secondaryRgb: string;
  tertiary: string;
  tertiaryRgb: string;
  knobRim: string;
  knobBody: string;
  knobStroke: string;
  eqBands: readonly [string, string, string, string, string, string, string];
  multiband3: readonly [string, string, string];
  multiband4: readonly [string, string, string, string];
  multiband5: readonly [string, string, string, string, string];
  multibandMaster: string;
  stereoBands: readonly [string, string, string, string];
  delayEven: string;
  delayOdd: string;
  delayCurve: string;
  delayGlow: string;
  modVoices: readonly [string, string, string, string];
  voxBlocks: {
    dynamics: string;
    tone: string;
    space: string;
    sfx: string;
  };
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  tooltipGlow: string;
  beatPrimaryRgb: readonly [number, number, number];
  beatSecondaryRgb: readonly [number, number, number];
}

export const THEME_PALETTES: Record<Theme, ThemePalette> = {
  default: {
    id: 'default',
    isLight: false,
    scopeBg: '#090711',
    scopeBgAlt: '#13151c',
    scopeBgDark: '#090612',
    scopePrimary: '#39ff14',
    scopeSecondary: '#b34dff',
    scopeTertiary: '#c84dff',
    scopeGridMajor: 'rgba(179, 77, 255, 0.24)',
    scopeGridMinor: 'rgba(255, 255, 255, 0.07)',
    scopeAxisText: 'rgba(232, 222, 248, 0.72)',
    gridMajor: 'rgba(196, 201, 220, 0.25)',
    gridMinor: 'rgba(146, 153, 173, 0.12)',
    axisText: '#9299ad',
    textPrimary: '#f8f8f2',
    textSecondary: '#c4c9dc',
    border: '#3d2466',
    primary: '#39ff14',
    primaryRgb: '57, 255, 20',
    secondary: '#b34dff',
    secondaryRgb: '179, 77, 255',
    tertiary: '#c84dff',
    tertiaryRgb: '200, 77, 255',
    knobRim: '#40136a',
    knobBody: '#922bec',
    knobStroke: '#c276ff',
    eqBands: ['#b34dff', '#f050b2', '#f27c45', '#e6d242', '#6ee045', '#3cd4c8', '#4792f2'],
    multiband3: ['#ff5555', '#ff9f43', '#8be9fd'],
    multiband4: ['#ff4757', '#ff9f43', '#39ff14', '#8be9fd'],
    multiband5: ['#ff3838', '#ff6b4a', '#ff9f43', '#39ff14', '#8be9fd'],
    multibandMaster: '#39ff14',
    stereoBands: ['#b34dff', '#f27c45', '#39ff14', '#3cd4c8'],
    delayEven: '#c84dff',
    delayOdd: '#39ff14',
    delayCurve: '#39ff14',
    delayGlow: 'rgba(57, 255, 20, 0.45)',
    modVoices: ['#39ff14', '#c86bff', '#4dbeff', '#ff5cc8'],
    voxBlocks: { dynamics: '#ff5cc8', tone: '#c86bff', space: '#39c878', sfx: '#4dbeff' },
    tooltipBg: '#17131f',
    tooltipBorder: '#39ff14',
    tooltipText: '#f8f8f2',
    tooltipGlow: 'rgba(57, 255, 20, 0.58)',
    beatPrimaryRgb: [57, 255, 20],
    beatSecondaryRgb: [196, 82, 255],
  },
  foundry: {
    id: 'foundry',
    isLight: false,
    scopeBg: '#0c0907',
    scopeBgAlt: '#15110d',
    scopeBgDark: '#0b0806',
    scopePrimary: '#ff922b',
    scopeSecondary: '#ff6b1a',
    scopeTertiary: '#ffd08a',
    scopeGridMajor: 'rgba(255, 160, 72, 0.26)',
    scopeGridMinor: 'rgba(215, 190, 155, 0.10)',
    scopeAxisText: '#e6d2b8',
    gridMajor: 'rgba(255, 160, 72, 0.24)',
    gridMinor: 'rgba(215, 190, 155, 0.11)',
    axisText: '#b8a68e',
    textPrimary: '#f2e4ce',
    textSecondary: '#c7b59c',
    border: '#5c4b3c',
    primary: '#ff7b00',
    primaryRgb: '255, 123, 0',
    secondary: '#d9480f',
    secondaryRgb: '217, 72, 15',
    tertiary: '#ffc078',
    tertiaryRgb: '255, 192, 120',
    knobRim: '#1e1916',
    knobBody: '#352f2a',
    knobStroke: '#ff7b00',
    // Distinct warm metallurgical/thermal spectrum: zero violet, zero neon green
    eqBands: ['#a83214', '#d9480f', '#ff6500', '#ff8c24', '#ffb13b', '#ffd06b', '#d9b589'],
    multiband3: ['#c8320c', '#ff7b00', '#ffd078'],
    multiband4: ['#a82c0a', '#e85200', '#ff8c24', '#ffd078'],
    multiband5: ['#992408', '#d43f08', '#ff6e00', '#ffa438', '#ffe09c'],
    multibandMaster: '#ff8c24',
    stereoBands: ['#d9480f', '#ff7b00', '#ffb84d', '#d9c3a3'],
    delayEven: '#ffb13b',
    delayOdd: '#ff5e00',
    delayCurve: '#ff7b00',
    delayGlow: 'rgba(255, 123, 0, 0.56)',
    modVoices: ['#ff7b00', '#ffd078', '#d9480f', '#e0b084'],
    voxBlocks: { dynamics: '#d9480f', tone: '#ff7b00', space: '#c78a3a', sfx: '#ffc078' },
    tooltipBg: '#16120e',
    tooltipBorder: '#ff7b00',
    tooltipText: '#f2e4ce',
    tooltipGlow: 'rgba(255, 101, 0, 0.62)',
    beatPrimaryRgb: [255, 123, 0],
    beatSecondaryRgb: [255, 200, 120],
  },
  matrix: {
    id: 'matrix',
    isLight: false,
    scopeBg: '#010803',
    scopeBgAlt: '#031207',
    scopeBgDark: '#020703',
    scopePrimary: '#00ff41',
    scopeSecondary: '#7dffa0',
    scopeTertiary: '#c8ffda',
    scopeGridMajor: 'rgba(0, 255, 65, 0.26)',
    scopeGridMinor: 'rgba(0, 168, 45, 0.12)',
    scopeAxisText: '#b8ffcf',
    gridMajor: 'rgba(0, 255, 65, 0.25)',
    gridMinor: 'rgba(0, 168, 45, 0.14)',
    axisText: '#6be08c',
    textPrimary: '#e4ffec',
    textSecondary: '#86e8a0',
    border: '#0f7a2a',
    primary: '#00ff41',
    primaryRgb: '0, 255, 65',
    secondary: '#00c868',
    secondaryRgb: '0, 200, 104',
    tertiary: '#b8ffcf',
    tertiaryRgb: '184, 255, 207',
    knobRim: '#041d0b',
    knobBody: '#0c3018',
    knobStroke: '#00ff41',
    // Pure CRT phosphor monochrome-to-emerald spectrum: zero purple
    eqBands: ['#006820', '#008c2b', '#00b438', '#00d842', '#00ff41', '#48ff7a', '#9effb8'],
    multiband3: ['#009e30', '#00ff41', '#8cffb0'],
    multiband4: ['#007a24', '#00b836', '#00ff41', '#98ffb8'],
    multiband5: ['#00681e', '#00962c', '#00c83a', '#00ff41', '#a0ffbe'],
    multibandMaster: '#00ff41',
    stereoBands: ['#008c2b', '#00c83a', '#00ff41', '#8cffb0'],
    delayEven: '#7dffa0',
    delayOdd: '#00ff41',
    delayCurve: '#00ff41',
    delayGlow: 'rgba(0, 255, 65, 0.50)',
    modVoices: ['#00ff41', '#00c868', '#7dffa0', '#c8ffda'],
    voxBlocks: { dynamics: '#00ff41', tone: '#00c868', space: '#48e898', sfx: '#9effb8' },
    tooltipBg: '#020e06',
    tooltipBorder: '#00ff41',
    tooltipText: '#e4ffec',
    tooltipGlow: 'rgba(0, 255, 65, 0.62)',
    beatPrimaryRgb: [0, 255, 65],
    beatSecondaryRgb: [0, 200, 120],
  },
};

export function getActiveTheme(): Theme {
  if (typeof document === 'undefined') return 'default';
  const raw = document.documentElement.getAttribute('data-theme');
  return raw && isValidTheme(raw) ? raw : 'default';
}

export function getThemePalette(theme?: Theme): ThemePalette {
  const key = theme ?? getActiveTheme();
  return THEME_PALETTES[key] ?? THEME_PALETTES.default;
}

export function useThemeId(): Theme {
  const [theme, setTheme] = useState<Theme>(() => getActiveTheme());
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => {
      const next = getActiveTheme();
      setTheme((prev) => (prev === next ? prev : next));
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  return theme;
}

export function useThemePalette(): ThemePalette {
  const id = useThemeId();
  return THEME_PALETTES[id] ?? THEME_PALETTES.default;
}
