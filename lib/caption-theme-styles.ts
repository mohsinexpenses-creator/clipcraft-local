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
  /** Total transcript words grouped into each animated theme layout. */
  maxWords: number;
  defaultFontSize: number;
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
    label: 'Kinetic',
    description: 'Layered kinetic words, with a large focal word and animated side words.',
    captionFontFamily: 'Montserrat, sans-serif',
    captionPrimaryColor: '#FFFFFF',
    captionAccentColor: '#FFD700',
    maxWords: 3,
    defaultFontSize: 64,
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
    maxWords: 6,
    defaultFontSize: 64,
    reservedHeightMultiplier: 3.1,
    reservedHeightPadding: 56,
    overlayFontFamily: 'Outfit, sans-serif',
    hook: { backgroundColor: 'rgba(13, 17, 18, 0.96)', textColor: '#F7F7F2', borderRadius: 2, animationStyle: 'slide-up' },
    cta: { textColor: '#151A0A', borderRadius: 2, animationStyle: 'slide-up' },
  },
  {
    id: 'customize-everything',
    label: 'Customize Everything',
    description: 'Two-word captions with a handwritten white rise and bold cyan drop that ease into an overlap.',
    captionFontFamily: 'Outfit, sans-serif',
    captionPrimaryColor: '#FFFFFF',
    captionAccentColor: '#25C8E1',
    maxWords: 2,
    defaultFontSize: 96,
    reservedHeightMultiplier: 3.4,
    reservedHeightPadding: 44,
    overlayFontFamily: 'Outfit, sans-serif',
    hook: { backgroundColor: 'rgba(5, 12, 16, 0.96)', textColor: '#FFFFFF', borderRadius: 6, animationStyle: 'slide-up' },
    cta: { textColor: '#07151A', borderRadius: 6, animationStyle: 'slide-up' },
  },
  ...[
    referenceTheme('style-02-clean-style', 'Clean Style', 'Peach bold lettering paired with a white handwritten script word.', 'Outfit, sans-serif', '#F3B49F', '#FFFFFF', 2, 88),
    referenceTheme('style-03-ready-to-post', 'Ready to Post', 'White words bounce down above a red script phrase that stretches in from left to right.', 'Outfit, sans-serif', '#FFFFFF', '#F13A45', 7, 84),
    referenceTheme('style-04-cinematic-reel', 'Cinematic Reel', 'Title-case Outfit lettering paired with a fine italic serif focal word.', 'Outfit, sans-serif', '#FFFFFF', '#D8EF35', 3, 82),
    referenceTheme('style-05-minimalist-animations', 'Minimalist Animations', 'Two words animate as a pair: white serif first, cyan sans-serif second, both bouncing upward with a soft overlap.', 'DM Serif Display, serif', '#FFFFFF', '#21D4E5', 2, 74),
    referenceTheme('style-06-captions-starter-pack', 'Captions Starter Pack', 'One white sans word and two blue Lobster script words capitalize and slide upward through a clearing blur.', 'Outfit, sans-serif', '#FFFFFF', '#3598E8', 3, 72),
    referenceTheme('style-07-start-creating', 'Start Creating', 'A white Outfit pair overlaps a bold Lobster script word, with the two lines revealing from opposite sides.', 'Outfit, sans-serif', '#FFFFFF', '#45F97C', 3, 76),
    referenceTheme('style-08-faster-presets', 'Faster Presets', 'Three-tier caption with a vivid red condensed focal word.', 'Outfit, sans-serif', '#FFFFFF', '#F14B61', 6, 62),
    referenceTheme('style-09-glow-effect', 'Glow Effect', 'Red neon focal word with a soft illuminated edge.', 'Montserrat, sans-serif', '#FFFFFF', '#F22932', 3, 86),
    referenceTheme('style-10-clean-text', 'Clean Text', 'Tall gold display type framed by small white supporting words.', 'Bebas Neue, sans-serif', '#FFFFFF', '#F6B63F', 5, 72),
    referenceTheme('style-11-clean-text-animations', 'Clean Text Animations', 'Condensed white capitals with yellow handwritten lettering.', 'Bebas Neue, sans-serif', '#FFFFFF', '#F0E228', 3, 78),
    referenceTheme('style-12-money-highlight', 'Money Highlight', 'Bright green italic focal word with a deep outlined echo.', 'Montserrat, sans-serif', '#FFFFFF', '#37F02D', 4, 80),
    referenceTheme('style-13-smooth-captions', 'Smooth Captions', 'White italic lead line paired with heavy lime lettering.', 'Montserrat, sans-serif', '#FFFFFF', '#C5EB24', 3, 74),
    referenceTheme('style-14-comment-plugs', 'Comment Plugs', 'Soft white heading with a cyan italic quote and glow.', 'Outfit, sans-serif', '#FFFFFF', '#41DCEB', 2, 80),
    referenceTheme('style-15-video-editing', 'Video Editing', 'White sans heading above a blue script payoff.', 'Outfit, sans-serif', '#FFFFFF', '#39B2F6', 4, 76),
    referenceTheme('style-16-editing-style', 'Editing Style', 'A large purple display word with quiet white supporting text.', 'Archivo Black, sans-serif', '#FFFFFF', '#9A55F5', 5, 72),
    referenceTheme('style-17-hook-anyone', 'Hook Anyone', 'Red condensed headline above three spaced white words.', 'Bangers, sans-serif', '#FFFFFF', '#E23D2D', 5, 78),
    referenceTheme('style-18-super-smooth', 'Super Smooth', 'Heavy Poppins white lettering overlapped with cyan Lobster script.', 'Poppins, sans-serif', '#FFFFFF', '#3DD5E5', 2, 88),
    referenceTheme('style-19-drag-drop-presets', 'Drag and Drop Presets', 'Poppins bookend words around an orange Dancing Script phrase.', 'Poppins, sans-serif', '#FFFFFF', '#ECA731', 5, 72),
  ],
];

function referenceTheme(
  id: CaptionThemeName,
  label: string,
  description: string,
  captionFontFamily: string,
  captionPrimaryColor: string,
  captionAccentColor: string,
  maxWords: number,
  defaultFontSize: number,
): CaptionThemeDefinition {
  return {
    id,
    label,
    description,
    captionFontFamily,
    captionPrimaryColor,
    captionAccentColor,
    maxWords,
    defaultFontSize,
    reservedHeightMultiplier: 3.4,
    reservedHeightPadding: 44,
    overlayFontFamily: captionFontFamily,
    hook: {
      backgroundColor: 'rgba(8, 10, 14, 0.96)',
      textColor: captionPrimaryColor,
      borderRadius: 6,
      animationStyle: 'slide-up',
    },
    cta: {
      textColor: '#111111',
      borderRadius: 6,
      animationStyle: 'slide-up',
    },
  };
}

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
