import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { InternalThemeProps, WordTiming } from "../types";

export type ReferenceThemeId =
  | "style-02-clean-style"
  | "style-03-ready-to-post"
  | "style-04-cinematic-reel"
  | "style-05-minimalist-animations"
  | "style-06-captions-starter-pack"
  | "style-07-start-creating"
  | "style-08-faster-presets"
  | "style-09-glow-effect"
  | "style-10-clean-text"
  | "style-11-clean-text-animations"
  | "style-12-money-highlight"
  | "style-13-smooth-captions"
  | "style-14-comment-plugs"
  | "style-15-video-editing"
  | "style-16-editing-style"
  | "style-17-hook-anyone"
  | "style-18-super-smooth"
  | "style-19-drag-drop-presets";

type TextColor = "primary" | "accent" | "white" | "muted";
type MotionDirection = "up" | "down" | "left" | "right" | "none";

interface ReferenceRowStyle {
  fontFamily: string;
  fontWeight: number;
  size: number;
  color: TextColor;
  uppercase?: boolean;
  capitalize?: boolean;
  italic?: boolean;
  letterSpacing?: number;
  wordGap?: number;
  lineHeight?: number;
  motion?: MotionDirection;
  travel?: number;
  offsetX?: number;
  delaySeconds?: number;
  wordStaggerFrames?: number;
  bounceIn?: boolean;
  bounceDirection?: "up" | "down";
  stretchIn?: boolean;
  blurIn?: number;
  characterDirection?: "left" | "right";
  revealCharactersFromFirst?: boolean;
  characterStaggerFrames?: number;
  wordColors?: TextColor[];
  textShadow?: string;
  glow?: boolean;
  stroke?: string;
}

interface ReferenceThemeStyle {
  rowWordCounts: number[];
  rows: ReferenceRowStyle[];
  overlap: number;
  durationSeconds: number;
  gap: number;
  alignment?: "left" | "center" | "right";
  lastRowOnTop?: boolean;
  quoteLastRow?: boolean;
  accentDot?: boolean;
}

const REFERENCE_THEME_STYLES: Record<ReferenceThemeId, ReferenceThemeStyle> = {
  "style-02-clean-style": {
    rowWordCounts: [1, 1], overlap: 0.2, durationSeconds: 0.34, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 900, size: 1.02, color: "primary", motion: "right", travel: 2.7, offsetX: -1.05, delaySeconds: 0.07, revealCharactersFromFirst: true, characterStaggerFrames: 1 },
      { fontFamily: "Dancing Script, cursive", fontWeight: 700, size: 1.08, color: "accent", italic: true, motion: "left", travel: 0.35, offsetX: 1.3 },
    ],
  },
  "style-03-ready-to-post": {
    rowWordCounts: [4, 3], overlap: 0.04, durationSeconds: 0.44, gap: 0.02,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 700, size: 0.62, color: "primary", motion: "none", travel: 0.82, wordStaggerFrames: 2, bounceIn: true, wordGap: 0.15 },
      { fontFamily: "Dancing Script, cursive", fontWeight: 700, size: 0.98, color: "accent", italic: true, motion: "none", delaySeconds: 0.04, wordStaggerFrames: 4, stretchIn: true, wordGap: 0.15 },
    ],
  },
  "style-04-cinematic-reel": {
    rowWordCounts: [2, 1], overlap: 0.24, durationSeconds: 0.3, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 700, size: 0.62, color: "primary", capitalize: true, motion: "none", travel: 0.82, wordStaggerFrames: 2, bounceIn: true, wordColors: ["accent", "primary"] },
      { fontFamily: "DM Serif Display, serif", fontWeight: 400, size: 1.28, color: "primary", capitalize: true, italic: true, motion: "none", delaySeconds: 0.04, stretchIn: true },
    ],
    accentDot: true,
  },
  "style-05-minimalist-animations": {
    rowWordCounts: [1, 1], overlap: 0.2, durationSeconds: 0.34, gap: 0,
    rows: [
      { fontFamily: "DM Serif Display, serif", fontWeight: 400, size: 0.78, color: "primary", capitalize: true, motion: "none", travel: 0.42, bounceIn: true, bounceDirection: "up" },
      { fontFamily: "Outfit, sans-serif", fontWeight: 700, size: 0.82, color: "accent", capitalize: true, motion: "none", travel: 0.42, delaySeconds: 0.04, bounceIn: true, bounceDirection: "up" },
    ],
  },
  "style-06-captions-starter-pack": {
    rowWordCounts: [1, 2], overlap: 0.18, durationSeconds: 0.38, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 500, size: 0.62, color: "primary", capitalize: true, motion: "up", travel: 0.18, blurIn: 10 },
      { fontFamily: "Lobster, cursive", fontWeight: 700, size: 0.82, color: "accent", capitalize: true, motion: "up", travel: 0.18, delaySeconds: 0.04, blurIn: 10, wordGap: 0.12 },
    ],
  },
  "style-07-start-creating": {
    rowWordCounts: [2, 1], overlap: 0.4, durationSeconds: 0.36, gap: 0, alignment: "left", lastRowOnTop: true,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 800, size: 0.52, color: "primary", uppercase: true, motion: "none", wordStaggerFrames: 2, revealCharactersFromFirst: true, characterStaggerFrames: 1, characterDirection: "right", wordGap: 0.35 },
      { fontFamily: "Lobster, cursive", fontWeight: 700, size: 1.12, color: "accent", capitalize: true, motion: "none", delaySeconds: 0.05, revealCharactersFromFirst: true, characterStaggerFrames: 1, characterDirection: "left" },
    ],
  },
  "style-08-faster-presets": {
    rowWordCounts: [3, 1, 2], overlap: 0.04, durationSeconds: 0.28, gap: 0.04,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.43, color: "primary", motion: "left", travel: 0.1 },
      { fontFamily: "Anton, sans-serif", fontWeight: 400, size: 1.1, color: "accent", italic: true, uppercase: true, letterSpacing: 0.02, motion: "right", travel: 0.2 },
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.42, color: "primary", motion: "up", travel: 0.08 },
    ],
  },
  "style-09-glow-effect": {
    rowWordCounts: [1, 1, 1], overlap: 0.1, durationSeconds: 0.25, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.5, color: "primary", motion: "down", travel: 0.1 },
      { fontFamily: "Montserrat, sans-serif", fontWeight: 900, size: 1.15, color: "accent", italic: true, uppercase: true, motion: "up", travel: 0.16, glow: true },
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.5, color: "primary", motion: "up", travel: 0.08 },
    ],
  },
  "style-10-clean-text": {
    rowWordCounts: [2, 2, 1], overlap: 0.02, durationSeconds: 0.3, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.42, color: "primary", motion: "down", travel: 0.08 },
      { fontFamily: "Bebas Neue, sans-serif", fontWeight: 400, size: 1.08, color: "accent", uppercase: true, letterSpacing: 0.025, motion: "up", travel: 0.15, wordStaggerFrames: 1 },
      { fontFamily: "Outfit, sans-serif", fontWeight: 500, size: 0.36, color: "primary", motion: "up", travel: 0.07 },
    ],
  },
  "style-11-clean-text-animations": {
    rowWordCounts: [2, 1], overlap: 0.1, durationSeconds: 0.32, gap: 0,
    rows: [
      { fontFamily: "Bebas Neue, sans-serif", fontWeight: 400, size: 1.05, color: "primary", uppercase: true, letterSpacing: 0.02, motion: "down", travel: 0.14 },
      { fontFamily: "Dancing Script, cursive", fontWeight: 700, size: 0.82, color: "accent", italic: true, motion: "up", travel: 0.15 },
    ],
  },
  "style-12-money-highlight": {
    rowWordCounts: [3, 1], overlap: 0.16, durationSeconds: 0.32, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.48, color: "primary", motion: "down", travel: 0.08 },
      { fontFamily: "Montserrat, sans-serif", fontWeight: 900, size: 1.16, color: "accent", italic: true, uppercase: true, motion: "up", travel: 0.18, textShadow: "3px 4px 0 rgba(7, 37, 6, 0.9), 0 0 14px rgba(47, 255, 35, 0.35)" },
    ],
  },
  "style-13-smooth-captions": {
    rowWordCounts: [2, 1], overlap: 0.12, durationSeconds: 0.3, gap: 0,
    rows: [
      { fontFamily: "Montserrat, sans-serif", fontWeight: 800, size: 0.72, color: "primary", italic: true, motion: "down", travel: 0.1 },
      { fontFamily: "Poppins, sans-serif", fontWeight: 900, size: 0.82, color: "accent", motion: "up", travel: 0.12 },
    ],
  },
  "style-14-comment-plugs": {
    rowWordCounts: [1, 1], overlap: 0.14, durationSeconds: 0.34, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 700, size: 0.92, color: "primary", motion: "down", travel: 0.12, textShadow: "0 0 10px rgba(255,255,255,0.35)" },
      { fontFamily: "DM Serif Display, serif", fontWeight: 400, size: 1.02, color: "accent", italic: true, motion: "up", travel: 0.18, glow: true },
    ],
    quoteLastRow: true,
  },
  "style-15-video-editing": {
    rowWordCounts: [2, 2], overlap: 0.16, durationSeconds: 0.3, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 500, size: 0.86, color: "primary", motion: "down", travel: 0.12 },
      { fontFamily: "Dancing Script, cursive", fontWeight: 700, size: 1.02, color: "accent", italic: true, motion: "up", travel: 0.18 },
    ],
  },
  "style-16-editing-style": {
    rowWordCounts: [3, 1, 1], overlap: 0.02, durationSeconds: 0.28, gap: 0.02,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.42, color: "muted", motion: "down", travel: 0.08 },
      { fontFamily: "Archivo Black, sans-serif", fontWeight: 400, size: 1.02, color: "accent", uppercase: true, motion: "up", travel: 0.14, wordStaggerFrames: 1 },
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.34, color: "muted", motion: "up", travel: 0.06 },
    ],
  },
  "style-17-hook-anyone": {
    rowWordCounts: [2, 3], overlap: 0.02, durationSeconds: 0.28, gap: 0.06,
    rows: [
      { fontFamily: "Bangers, sans-serif", fontWeight: 400, size: 1.02, color: "accent", italic: true, uppercase: true, letterSpacing: 0.02, motion: "down", travel: 0.14 },
      { fontFamily: "Rajdhani, sans-serif", fontWeight: 700, size: 0.48, color: "primary", uppercase: true, motion: "up", travel: 0.08 },
    ],
  },
  "style-18-super-smooth": {
    rowWordCounts: [1, 1], overlap: 0.2, durationSeconds: 0.34, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 900, size: 1.12, color: "primary", motion: "down", travel: 0.16 },
      { fontFamily: "DM Serif Display, serif", fontWeight: 400, size: 1.08, color: "accent", italic: true, motion: "up", travel: 0.18 },
    ],
  },
  "style-19-drag-drop-presets": {
    rowWordCounts: [1, 3, 1], overlap: 0.04, durationSeconds: 0.3, gap: 0,
    rows: [
      { fontFamily: "Poppins, sans-serif", fontWeight: 900, size: 0.72, color: "primary", motion: "down", travel: 0.1 },
      { fontFamily: "Dancing Script, cursive", fontWeight: 700, size: 0.9, color: "accent", italic: true, motion: "left", travel: 0.2 },
      { fontFamily: "Outfit, sans-serif", fontWeight: 800, size: 0.52, color: "primary", motion: "up", travel: 0.08 },
    ],
  },
};

function partitionWords(words: WordTiming[], capacities: number[]): WordTiming[][] {
  let cursor = 0;
  return capacities.map((capacity, index) => {
    const remaining = words.length - cursor;
    const count = index === capacities.length - 1
      ? remaining
      : Math.min(capacity, remaining);
    const rowWords = words.slice(cursor, cursor + count);
    cursor += count;
    return rowWords;
  });
}

function resolveColor(color: TextColor, primary: string, secondary: string): string {
  if (color === "accent") return secondary;
  if (color === "muted") return "#C5C5C5";
  if (color === "white") return "#FFFFFF";
  return primary;
}

const ReferenceThemeContent: React.FC<InternalThemeProps & { variant: ReferenceThemeId }> = ({
  primaryColor,
  secondaryColor,
  data,
  fontSize,
  variant,
}) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const line = data.lines.find((candidate) => candidate.words.length > 0);
  if (!line) return null;

  const style = REFERENCE_THEME_STYLES[variant];
  const alignment = style.alignment ?? "center";
  const flexAlignment = alignment === "left"
    ? "flex-start"
    : alignment === "right"
      ? "flex-end"
      : "center";
  const rowWords = partitionWords(line.words, style.rowWordCounts);
  const baseSize = (typeof fontSize === "number" ? fontSize : 64) * (width / 1080);
  const phraseStartFrame = Math.round(line.words[0].start * fps);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: flexAlignment,
        justifyContent: "center",
        maxWidth: "94%",
        textAlign: alignment,
      }}
    >
      {rowWords.map((words, rowIndex) => {
        if (words.length === 0) return null;
        const rowStyle = style.rows[Math.min(rowIndex, style.rows.length - 1)];
        const rowStartFrame = phraseStartFrame + Math.round((rowStyle.delaySeconds ?? 0) * fps);
        const durationFrames = Math.max(1, Math.round(style.durationSeconds * fps));
        const textLength = words.map((word) => word.text).join(" ").length;
        const requestedSize = baseSize * rowStyle.size;
        const fittedSize = Math.min(requestedSize, (width * 0.9) / Math.max(1, textLength * 0.64));
        const travel = fittedSize * (rowStyle.travel ?? 0.15);
        const rowOpacity = interpolate(frame, [rowStartFrame, rowStartFrame + durationFrames], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.cubic),
        });
        const motionX = rowStyle.motion === "left"
          ? travel * (1 - rowOpacity)
          : rowStyle.motion === "right"
            ? -travel * (1 - rowOpacity)
            : 0;
        const motionY = rowStyle.motion === "up"
          ? travel * (1 - rowOpacity)
          : rowStyle.motion === "down"
            ? -travel * (1 - rowOpacity)
            : 0;
        const translate = `${(motionX + fittedSize * (rowStyle.offsetX ?? 0)).toFixed(2)}px ${motionY.toFixed(2)}px`;
        const glowSize = Math.max(4, fittedSize * 0.16);
        const textShadow = rowStyle.glow
          ? `0 0 ${glowSize}px ${secondaryColor}, 0 0 ${glowSize * 2}px ${secondaryColor}, ${rowStyle.textShadow ?? "0 2px 6px rgba(0,0,0,0.4)"}`
          : rowStyle.textShadow ?? "0 2px 6px rgba(0,0,0,0.45)";

        return (
          <div
            key={`${variant}-row-${rowIndex}`}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: flexAlignment,
              flexWrap: "nowrap",
              whiteSpace: "nowrap",
              columnGap: `${Math.max(2, fittedSize * (rowStyle.wordGap ?? 0.035))}px`,
              marginTop: rowIndex === 0 ? 0 : -baseSize * style.overlap,
              opacity: rowOpacity,
              translate,
              filter: rowStyle.blurIn
                ? `blur(${(rowStyle.blurIn * (1 - rowOpacity)).toFixed(2)}px)`
                : undefined,
              zIndex: style.lastRowOnTop ? rowIndex + 1 : style.rows.length - rowIndex,
              position: "relative",
            }}
          >
            {style.quoteLastRow && rowIndex === rowWords.length - 1 ? (
              <span
                aria-hidden="true"
                style={{
                  color: secondaryColor,
                  fontFamily: rowStyle.fontFamily,
                  fontSize: fittedSize,
                  fontStyle: rowStyle.italic ? "italic" : "normal",
                  lineHeight: rowStyle.lineHeight ?? 0.98,
                }}
              >
                "
              </span>
            ) : null}
            {words.map((word, wordIndex) => {
              const wordDelayFrames = rowStyle.wordStaggerFrames
                ? rowStyle.wordStaggerFrames * wordIndex
                : 0;
              const wordStartFrame = rowStartFrame + wordDelayFrames;
              const wordFrame = frame - wordStartFrame;
              const wordProgress = rowStyle.bounceIn || rowStyle.stretchIn
                ? wordFrame < 0
                  ? 0
                  : spring({
                      frame: wordFrame,
                      fps,
                      config: rowStyle.bounceIn
                        ? { damping: 8, stiffness: 190, mass: 0.55 }
                        : { damping: 14, stiffness: 180, mass: 0.65 },
                    })
                : interpolate(
                    frame,
                    [wordStartFrame, wordStartFrame + durationFrames],
                    [0, 1],
                    { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) },
                  );
              const wordOpacity = Math.min(1, Math.max(0, wordProgress));
              const colorRole = rowStyle.wordColors?.[wordIndex] ?? rowStyle.color;
              const displayText = rowStyle.uppercase
                ? word.text.toUpperCase()
                : rowStyle.capitalize
                  ? word.text.replace(/^./u, (character) => character.toUpperCase())
                  : word.text;
              const characters = rowStyle.revealCharactersFromFirst
                ? Array.from(displayText)
                : null;
              return (
                <span
                  key={`${word.start}-${wordIndex}`}
                  style={{
                    color: resolveColor(colorRole, primaryColor, secondaryColor),
                    fontFamily: rowStyle.fontFamily,
                    fontSize: fittedSize,
                    fontWeight: rowStyle.fontWeight,
                    fontStyle: rowStyle.italic ? "italic" : "normal",
                    textTransform: "none",
                    letterSpacing: `${(rowStyle.letterSpacing ?? 0) * fittedSize}px`,
                    lineHeight: rowStyle.lineHeight ?? 0.98,
                    textShadow,
                    WebkitTextStroke: rowStyle.stroke,
                    opacity: rowOpacity > 0 ? wordOpacity / Math.max(rowOpacity, 0.001) : 0,
                    whiteSpace: "pre",
                    display: rowStyle.bounceIn || rowStyle.stretchIn ? "inline-block" : undefined,
                    transformOrigin: rowStyle.stretchIn ? "left center" : undefined,
                    scale: rowStyle.stretchIn ? `${Math.max(0.02, wordProgress)} 1` : undefined,
                    translate: rowStyle.bounceIn
                      ? `0px ${((rowStyle.bounceDirection === "up" ? 1 : -1) * travel * (1 - wordProgress)).toFixed(2)}px`
                      : undefined,
                  }}
                >
                  {characters
                    ? characters.map((character, characterIndex) => {
                        const characterStart = rowStartFrame +
                          wordDelayFrames +
                          characterIndex * (rowStyle.characterStaggerFrames ?? 1);
                        const characterProgress = interpolate(
                          frame,
                          [characterStart, characterStart + 3],
                          [0, 1],
                          {
                            extrapolateLeft: "clamp",
                            extrapolateRight: "clamp",
                            easing: Easing.out(Easing.cubic),
                          },
                        );
                        const characterDirection = rowStyle.characterDirection === "right" ? 1 : -1;
                        const characterTravel = fittedSize * 0.58 * characterIndex;
                        return (
                          <span
                            key={`${word.start}-${wordIndex}-character-${characterIndex}`}
                            style={{
                              display: "inline-block",
                              opacity: rowOpacity > 0
                                ? characterProgress / Math.max(rowOpacity, 0.001)
                                : 0,
                              translate: `${(characterDirection * characterTravel * (1 - characterProgress)).toFixed(2)}px 0px`,
                            }}
                          >
                            {character}
                          </span>
                        );
                      })
                    : displayText}
                </span>
              );
            })}
            {style.quoteLastRow && rowIndex === rowWords.length - 1 ? (
              <span
                aria-hidden="true"
                style={{
                  color: secondaryColor,
                  fontFamily: rowStyle.fontFamily,
                  fontSize: fittedSize,
                  fontStyle: rowStyle.italic ? "italic" : "normal",
                  lineHeight: rowStyle.lineHeight ?? 0.98,
                }}
              >
                "
              </span>
            ) : null}
            {style.accentDot && rowIndex === rowWords.length - 1 ? (
              <span aria-hidden="true" style={{ color: secondaryColor, fontSize: fittedSize * 0.9, lineHeight: 0.8 }}>
                .
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
};

export function createReferenceTheme(variant: ReferenceThemeId): React.FC<InternalThemeProps> {
  const ReferenceTheme: React.FC<InternalThemeProps> = (props) => (
    <ReferenceThemeContent {...props} variant={variant} />
  );
  ReferenceTheme.displayName = `ReferenceTheme(${variant})`;
  return ReferenceTheme;
}