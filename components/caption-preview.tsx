'use client';

import React, { ComponentType, useState } from 'react';
import { Player } from '@remotion/player';
import { cn } from 'cn';
import { CaptionComposition } from '@/remotion/CaptionComposition';
import { CaptionPreset, OverlayStylePreset, RemotionCustomFontFace } from '@/lib/types';
import { Switch } from '@/components/ui/switch';

type PreviewBackground = 'default' | 'light-person' | 'dark-person';

interface CaptionPreviewProps {
  preset: CaptionPreset;
  hookText?: string;
  ctaText?: string;
  hookStyle?: OverlayStylePreset;
  ctaStyle?: OverlayStylePreset;
  /** Locally registered faces for deterministic Player preview loading. */
  customFonts?: RemotionCustomFontFace[];
  /** Extra classes for the outer 9:16 frame (e.g. sticky-panel sizing). */
  className?: string;
}

export const CaptionPreview: React.FC<CaptionPreviewProps> = ({
  preset,
  hookText = 'THE 1 SECRET YOU WERE NEVER TOLD',
  ctaText = 'FOLLOW FOR MORE BREAKDOWNS',
  hookStyle,
  ctaStyle,
  customFonts,
  className,
}) => {
  const [previewBackground, setPreviewBackground] = useState<PreviewBackground>('default');
  const [showTikTokOverlay, setShowTikTokOverlay] = useState(true);
  const sampleWords = [
    { word: 'Welcome', start: 0.2, end: 0.6 },
    { word: 'to', start: 0.7, end: 0.9 },
    { word: 'this', start: 1.0, end: 1.2 },
    { word: 'viral', start: 1.3, end: 1.7 },
    { word: 'clip', start: 1.8, end: 2.1 },
    { word: 'generator', start: 2.2, end: 2.8 },
    { word: 'with', start: 2.9, end: 3.2 },
    { word: 'styled', start: 3.3, end: 3.6 },
    { word: 'animated', start: 3.7, end: 4.2 },
    { word: 'captions', start: 4.3, end: 5.0 },
  ];

  return (
    // Height-first sizing: the 9:16 frame derives its width from the height, so
    // the preview always fits the viewport (a sticky side panel) instead of
    // pushing the page taller than the screen.
    <div className="w-full">
      <div className="mb-3 grid grid-cols-3 gap-1" role="group" aria-label="Preview background">
        {([
          { id: 'default', label: 'Default' },
          { id: 'light-person', label: 'Bright' },
          { id: 'dark-person', label: 'Dark' },
        ] as const).map((background) => (
          <button
            key={background.id}
            type="button"
            aria-pressed={previewBackground === background.id}
            onClick={() => setPreviewBackground(background.id)}
            className={cn(
              'flex min-h-9 items-center justify-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors',
              previewBackground === background.id
                ? 'border-primary bg-primary/10 text-foreground'
                : 'border-border bg-background/70 text-muted-foreground hover:bg-muted',
            )}
          >
            <span
              aria-hidden="true"
              className="size-4 shrink-0 rounded-sm border border-black/10"
              style={{
                background:
                  background.id === 'default'
                    ? 'linear-gradient(180deg, #1E293B, #0F172A)'
                    : `url('/caption-preview-${background.id === 'light-person' ? 'light' : 'dark'}.webp') center / cover`,
              }}
            />
            {background.label}
          </button>
        ))}
      </div>
      <div
        className={cn(
          'relative mx-auto aspect-[9/16] max-w-full overflow-hidden rounded-xl border bg-muted shadow-sm',
          className,
        )}
      >
        <Player
        key={(customFonts ?? []).map((font) => `${font.family}:${font.weight}:${font.source}`).sort().join('|')}
        component={CaptionComposition as unknown as ComponentType<Record<string, unknown>>}
        durationInFrames={30 * 8}
        fps={30}
        compositionWidth={1080}
        compositionHeight={1920}
        controls
        autoPlay
        loop
        acknowledgeRemotionLicense
        style={{
          width: '100%',
          height: '100%',
        }}
        inputProps={{
          hookText,
          hookDuration: 2.5,
          ctaText,
          ctaDuration: 2.2,
          words: sampleWords,
          preset,
          previewBackground,
          showTikTokOverlay,
          hookStyle,
          ctaStyle,
          customFonts,
        }}
        />
      </div>
      <div className="mt-2 flex items-center justify-end gap-2 text-xs text-muted-foreground">
        <label htmlFor="preview-tiktok-overlay">TikTok overlay</label>
        <Switch
          id="preview-tiktok-overlay"
          checked={showTikTokOverlay}
          onCheckedChange={setShowTikTokOverlay}
        />
      </div>
    </div>
  );
};
