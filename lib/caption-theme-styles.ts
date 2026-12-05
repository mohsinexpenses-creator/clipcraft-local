import {
  CAPTION_THEME_NAMES,
  type CaptionPreset,
  type CaptionThemeName,
  type OverlayStylePreset,
} from './types';

export interface CaptionThemeDefinition {
  id: CaptionThemeName;
  label: string;
  description: string;
  /** Families installed by remotion/caption-fonts.ts for deterministic local renders. */
  captionFontFamily: string;
  captionPrimaryColor: string;
  captionAccentColor: string;
  /** Conservative vertical reserve for the theme's centered layout. */
  reservedHeightMultiplier: number;
  reservedHeightPadding: number;
  overlayFontFamily: string;
  hook: {
    backgroundColor: string;
    textColor: string;
    borderRadius: number;
    animationStyle: OverlayStylePreset['animationStyle'];
  };
  cta: {
    textColor: string;
    borderRadius: number;
    animationStyle: OverlayStylePreset['animationStyle'];
  };
}

/**
 * Human-facing catalog and the matching Hook/CTA treatment for each upstream theme.
 * The caption accent also drives the Hook border/chip and CTA fill, so changing the
 * selected caption palette stays coherent without coupling the editor to Remotion.
 */
export const CAPTION_THEME_CATALOG: readonly CaptionThemeDefinition[] = [
  {
    id: 'kinetic-01',
    label: 'Kinetic 01',
    description: 'Layered kinetic words, with a large focal word and animated side words.',
    captionFontFamily: 'Montserrat, sans-serif',
    captionPrimaryColor: '#FFFFFF',
    captionAccentColor: '#FFD700',
    reservedHeightMultiplier: 3.8,
    reservedHeightPadding: 40,
    overlayFontFamily: 'Montserrat, sans-serif',
    hook: { backgroundColor: 'rgba(8, 10, 18, 0.96)', textColor: '#FFFFFF', borderRadius: 8, animationStyle: 'slide-up' },
    cta: { textColor: '#111111', borderRadius: 8, animationStyle: 'slide-up' },
  },
  {
    id: 'pull-quote',
    label: 'Pull Quote',
    description: 'Magazine-style quote typography with a hanging mark and editorial accent rule.',
    captionFontFamily: 'Outfit, sans-serif',
    captionPrimaryColor: '#F7F7F2',
    captionAccentColor: '#D8FF68',
    reservedHeightMultiplier: 3.1,
    reservedHeightPadding: 56,
    overlayFontFamily: 'Outfit, sans-serif',
    hook: { backgroundColor: 'rgba(13, 17, 18, 0.96)', textColor: '#F7F7F2', borderRadius: 2, animationStyle: 'slide-up' },
    cta: { textColor: '#151A0A', borderRadius: 2, animationStyle: 'slide-up' },
  },
  {
    id: 'customize-everything',
    label: 'Customize Everything',
    description: 'Two-word captions with a handwritten first word, bold cyan second word, and spring entrance.',
    captionFontFamily: 'Outfit, sans-serif',
    captionPrimaryColor: '#FFFFFF',
    captionAccentColor: '#25C8E1',
    reservedHeightMultiplier: 3.4,
    reservedHeightPadding: 44,
    overlayFontFamily: 'Outfit, sans-serif',
    hook: { backgroundColor: 'rgba(5, 12, 16, 0.96)', textColor: '#FFFFFF', borderRadius: 6, animationStyle: 'slide-up' },
    cta: { textColor: '#07151A', borderRadius: 6, animationStyle: 'slide-up' },
  },
];

const CAPTION_THEME_MAP = new Map(CAPTION_THEME_CATALOG.map((theme) => [theme.id, theme]));

export function isCaptionThemeName(value: unknown): value is CaptionThemeName {
  return typeof value === 'string' && CAPTION_THEME_NAMES.some((name) => name === value);
}

export function getCaptionThemeDefinition(
  theme: CaptionThemeName | undefined,
): CaptionThemeDefinition | undefined {
  return theme ? CAPTION_THEME_MAP.get(theme) : undefined;
}

function contrastTextColor(background: string, fallback: string): string {
  const normalized = background.trim().replace(/^#/, '');
  const expanded = normalized.length === 3
    ? normalized.split('').map((part) => `${part}${part}`).join('')
    : normalized;
  if (!/^[\da-f]{6}$/i.test(expanded)) return fallback;

  const channels = [0, 2, 4].map((offset) => {
    const value = parseInt(expanded.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.42 ? '#111111' : '#FFFFFF';
}

/**
 * Optional shared palette for Hook/CTA cards. It is deliberately opt-in and
 * deliberately narrow: only the card background, border, and main text are
 * recolored. Font, weight, size, geometry, animation, badge and copy remain
 * the selected style preset's own decisions, which keeps the toggle reversible
 * and visually identical in the Player and worker composition.
 */
export function resolveCaptionThemeOverlayStyle(
  caption: CaptionPreset,
  overlay: OverlayStylePreset,
): OverlayStylePreset {
  if (!caption.captionTheme || caption.themeColorOverride !== true) return overlay;

  const theme = getCaptionThemeDefinition(caption.captionTheme);
  if (!theme) return overlay;
  const accent = caption.highlightColor || theme.captionAccentColor;
  const fallbackTextColor = overlay.kind === 'hook' ? theme.hook.textColor : theme.cta.textColor;
  const accentText = contrastTextColor(accent, fallbackTextColor);
  const isHook = overlay.kind === 'hook';

  return {
    ...overlay,
    textColor: isHook ? theme.hook.textColor : accentText,
    backgroundColor: isHook ? theme.hook.backgroundColor : accent,
    borderColor: accent,
  };
}

/** Height (px) reserved around the centered Remotion theme caption group. */
export function captionThemeReservedHeight(preset: CaptionPreset): number {
  const theme = getCaptionThemeDefinition(preset.captionTheme);
  if (!theme) return 0;
  const fontSize = Number.isFinite(preset.fontSize) && preset.fontSize > 0 ? preset.fontSize : 48;
  const estimated = fontSize * theme.reservedHeightMultiplier + theme.reservedHeightPadding;
  return Math.ceil(Math.max(120, Math.min(480, estimated)));
}
