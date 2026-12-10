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
type MotionDirection = "up" | "down" | "left" | "right" | "up-left" | "none";

interface ReferenceRowStyle {
  fontFamily: string;
  fontWeight: number;
  size: number;
  color: TextColor;
  uppercase?: boolean;
  capitalize?: boolean;
  caseStyle?: "sentence" | "lowercase";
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
  bounceDamping?: number;
  alignToRow?: number;
  alignEdge?: "start" | "end";
  stretchIn?: boolean;
  blurIn?: number;
  characterDirection?: "left" | "right";
  revealCharactersFromFirst?: boolean;
  characterStaggerFrames?: number;
  characterBounce?: boolean;
  characterTravel?: number;
  characterBounceGrowth?: number;
  wordColors?: TextColor[];
  textShadow?: string;
  glow?: boolean;
  glowScale?: number;
  stroke?: string;
  accentGradient?: "red" | "gold" | "purple";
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
    rowWordCounts: [3, 1, 2], overlap: 0.04, durationSeconds: 0.34, gap: 0.02,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 300, size: 0.43, color: "primary", wordGap: 0.2, motion: "left", travel: 0.2 },
      { fontFamily: "Montserrat, sans-serif", fontWeight: 900, size: 1.42, color: "accent", italic: true, uppercase: true, accentGradient: "red", textShadow: "0 3px 0 rgba(91, 8, 18, 0.5), 0 8px 18px rgba(0, 0, 0, 0.28)", motion: "right", travel: 0.28, delaySeconds: 0.04 },
      { fontFamily: "Outfit, sans-serif", fontWeight: 300, size: 0.42, color: "primary", wordGap: 0.2, motion: "up", travel: 0.16, delaySeconds: 0.08 },
    ],
  },
  "style-09-glow-effect": {
    rowWordCounts: [1, 1, 1], overlap: 0.12, durationSeconds: 0.34, gap: 0,
    rows: [
      { fontFamily: "Montserrat, sans-serif", fontWeight: 300, size: 0.55, color: "primary", letterSpacing: 0.025, motion: "down", travel: 0.12 },
      { fontFamily: "Montserrat, sans-serif", fontWeight: 900, size: 1.55, color: "accent", italic: true, uppercase: true, textShadow: "0 1px 4px rgba(0, 0, 0, 0.28)", motion: "up", travel: 0.18, glow: true, glowScale: 0.42 },
      { fontFamily: "Montserrat, sans-serif", fontWeight: 300, size: 0.55, color: "primary", letterSpacing: 0.025, motion: "up", travel: 0.1 },
    ],
  },
  "style-10-clean-text": {
    rowWordCounts: [2, 2, 1], overlap: 0.02, durationSeconds: 0.42, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.42, color: "primary", alignToRow: 1, alignEdge: "start", wordGap: 0.12, motion: "left", travel: 0.16, revealCharactersFromFirst: true, characterStaggerFrames: 1, characterDirection: "right" },
      { fontFamily: "Bebas Neue, sans-serif", fontWeight: 400, size: 1.28, color: "accent", uppercase: true, letterSpacing: 0.025, accentGradient: "gold", textShadow: "0 2px 6px rgba(0, 0, 0, 0.32), 0 0 16px rgba(255, 176, 0, 0.24)", motion: "none", travel: 0.36, wordStaggerFrames: 4, bounceIn: true, bounceDirection: "down", bounceDamping: 5 },
      { fontFamily: "Outfit, sans-serif", fontWeight: 500, size: 0.38, color: "primary", alignToRow: 1, alignEdge: "end", wordGap: 0.12, motion: "right", travel: 0.12, delaySeconds: 0.07, revealCharactersFromFirst: true, characterStaggerFrames: 1, characterDirection: "left" },
    ],
  },
  "style-11-clean-text-animations": {
    rowWordCounts: [2, 1], overlap: 0.52, durationSeconds: 0.38, gap: 0, lastRowOnTop: true,
    rows: [
      { fontFamily: "Bebas Neue, sans-serif", fontWeight: 400, size: 1.08, color: "primary", uppercase: true, letterSpacing: 0.015, wordGap: 0.12, motion: "none", travel: 0.5, wordStaggerFrames: 2, bounceIn: true, bounceDirection: "up", bounceDamping: 8 },
      { fontFamily: "Kalam, cursive", fontWeight: 700, size: 1.0, color: "accent", motion: "none", travel: 0.58, delaySeconds: 0.05, wordStaggerFrames: 2, bounceIn: true, bounceDirection: "up", bounceDamping: 8, textShadow: "0 2px 6px rgba(0, 0, 0, 0.42)" },
    ],
  },
  "style-12-money-highlight": {
    rowWordCounts: [3, 1], overlap: 0.2, durationSeconds: 0.46, gap: 0,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.48, color: "primary", wordGap: 0.24, wordStaggerFrames: 3, motion: "right", travel: 0.46, blurIn: 16 },
      { fontFamily: "Montserrat, sans-serif", fontWeight: 900, size: 1.22, color: "accent", italic: true, motion: "none", wordStaggerFrames: 2, bounceDamping: 5, travel: 0.46, revealCharactersFromFirst: true, characterStaggerFrames: 1, characterBounce: true, characterTravel: 0.1, characterBounceGrowth: 0.18, textShadow: "5px 4px 0 rgba(5, 31, 9, 0.82), 0 0 12px rgba(47, 255, 35, 0.24)", stroke: "0.5px rgba(6, 42, 12, 0.72)" },
    ],
  },
  "style-13-smooth-captions": {
    rowWordCounts: [2, 1], overlap: 0.38, durationSeconds: 0.46, gap: 0, lastRowOnTop: true,
    rows: [
      { fontFamily: "Poppins, sans-serif", fontWeight: 800, size: 0.82, color: "primary", capitalize: true, italic: true, wordGap: 0.08, motion: "none", revealCharactersFromFirst: true, characterStaggerFrames: 2, characterDirection: "right" },
      { fontFamily: "Poppins, sans-serif", fontWeight: 900, size: 1.12, color: "accent", capitalize: true, wordGap: 0.05, motion: "up", travel: 0.38, delaySeconds: 0.04, stretchIn: true, bounceIn: true, bounceDirection: "up", bounceDamping: 7, textShadow: "0 3px 8px rgba(197, 235, 36, 0.18)" },
    ],
  },
  "style-14-comment-plugs": {
    rowWordCounts: [1, 1], overlap: 0.34, durationSeconds: 0.46, gap: 0, lastRowOnTop: true,
    rows: [
      { fontFamily: "Montserrat, sans-serif", fontWeight: 900, size: 1.02, color: "primary", capitalize: true, motion: "right", travel: 0.75, revealCharactersFromFirst: true, characterStaggerFrames: 1, characterDirection: "right", blurIn: 6, textShadow: "0 4px 8px rgba(0, 0, 0, 0.32)" },
      { fontFamily: "DM Serif Display, serif", fontWeight: 400, size: 1.28, color: "accent", capitalize: true, italic: true, motion: "none", travel: 0.42, delaySeconds: 0.04, revealCharactersFromFirst: true, characterStaggerFrames: 1, characterDirection: "right", characterBounce: true, characterBounceGrowth: 0.12, bounceDamping: 10, textShadow: "none", stroke: "0.8px rgba(65, 220, 235, 0.48)" },
    ],
    quoteLastRow: true,
  },
  "style-15-video-editing": {
    rowWordCounts: [2, 2], overlap: 0.28, durationSeconds: 0.46, gap: 0, lastRowOnTop: true,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 600, size: 0.92, color: "primary", capitalize: true, wordGap: 0.12, motion: "up-left", travel: 0.82, revealCharactersFromFirst: true, characterStaggerFrames: 1, characterDirection: "right", textShadow: "0 3px 6px rgba(0, 0, 0, 0.28)" },
      { fontFamily: "Kalam, cursive", fontWeight: 700, size: 1.18, color: "accent", capitalize: true, wordGap: 0.08, motion: "up", travel: 0.38, delaySeconds: 0.08, stretchIn: true, wordStaggerFrames: 1, textShadow: "0 3px 8px rgba(57, 178, 246, 0.24)" },
    ],
  },
  "style-16-editing-style": {
    rowWordCounts: [3, 1, 1], overlap: 0.02, durationSeconds: 0.42, gap: 0.02,
    rows: [
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.42, color: "muted", caseStyle: "sentence", wordGap: 0.12, motion: "left", travel: 1.5, blurIn: 8, alignToRow: 1, alignEdge: "start" },
      { fontFamily: "Archivo Black, sans-serif", fontWeight: 400, size: 1.02, color: "accent", uppercase: true, letterSpacing: -0.015, motion: "none", textShadow: "none", wordStaggerFrames: 1, revealCharactersFromFirst: true, characterStaggerFrames: 2, characterDirection: "right", characterTravel: 0.26 },
      { fontFamily: "Outfit, sans-serif", fontWeight: 400, size: 0.34, color: "muted", caseStyle: "lowercase", motion: "right", travel: 1.5, blurIn: 8, alignToRow: 1, alignEdge: "end" },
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
    rowWordCounts: [1, 1], overlap: 0.34, durationSeconds: 0.34, gap: 0, lastRowOnTop: true,
    rows: [
      { fontFamily: "Poppins, sans-serif", fontWeight: 900, size: 1.12, color: "primary", capitalize: true, motion: "none", travel: 0.18, revealCharactersFromFirst: true, characterStaggerFrames: 2, characterDirection: "right", characterBounce: true, characterTravel: 0, characterBounceGrowth: 0.12, textShadow: "0 4px 8px rgba(0, 0, 0, 0.38)" },
      { fontFamily: "Lobster, cursive", fontWeight: 400, size: 1.08, color: "accent", capitalize: true, motion: "right", travel: 0.48, delaySeconds: 0.06, revealCharactersFromFirst: true, characterStaggerFrames: 2, characterDirection: "left", characterTravel: 0.22, textShadow: "0 3px 10px rgba(61, 213, 229, 0.22)" },
    ],
  },
  "style-19-drag-drop-presets": {
    rowWordCounts: [1, 3, 1], overlap: 0.08, durationSeconds: 0.42, gap: 0.04, lastRowOnTop: true,
    rows: [
      { fontFamily: "Poppins, sans-serif", fontWeight: 900, size: 0.72, color: "primary", capitalize: true, wordGap: 0.28, motion: "right", travel: 0.48, revealCharactersFromFirst: true, characterStaggerFrames: 2, characterDirection: "right", characterTravel: 0.12, textShadow: "0 3px 6px rgba(0, 0, 0, 0.28)" },
      { fontFamily: "Dancing Script, cursive", fontWeight: 700, size: 0.90, color: "accent", capitalize: true, italic: true, wordGap: 0.32, motion: "none", travel: 0.22, delaySeconds: 0.04, revealCharactersFromFirst: true, characterStaggerFrames: 2, characterDirection: "right", characterBounce: true, characterTravel: 0, characterBounceGrowth: 0.10, textShadow: "0 3px 8px rgba(236, 167, 49, 0.18)" },
      { fontFamily: "Poppins, sans-serif", fontWeight: 800, size: 0.52, color: "primary", capitalize: true, wordGap: 0.28, motion: "down", travel: 0.62, delaySeconds: 0.08, revealCharactersFromFirst: true, characterStaggerFrames: 2, characterDirection: "right", characterTravel: 0.10, textShadow: "0 3px 6px rgba(0, 0, 0, 0.28)" },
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

let textMeasureContext: CanvasRenderingContext2D | null = null;

function formatReferenceText(text: string, rowStyle: ReferenceRowStyle, wordIndex: number): string {
  if (rowStyle.uppercase) return text.toUpperCase();
  if (rowStyle.caseStyle === "lowercase") return text.toLowerCase();
  if (rowStyle.caseStyle === "sentence") {
    const normalized = text.toLowerCase();
    return wordIndex === 0
      ? normalized.replace(/^./u, (character) => character.toUpperCase())
      : normalized;
  }
  return rowStyle.capitalize
    ? text.replace(/^./u, (character) => character.toUpperCase())
    : text;
}

function measureRowWidth(words: WordTiming[], rowStyle: ReferenceRowStyle, fontSize: number): number {
  if (typeof document === "undefined") return 0;
  if (!textMeasureContext) textMeasureContext = document.createElement("canvas").getContext("2d");
  if (!textMeasureContext) return 0;

  textMeasureContext.font = `${rowStyle.italic ? "italic " : ""}${rowStyle.fontWeight} ${fontSize}px ${rowStyle.fontFamily}`;
  const letterSpacing = (rowStyle.letterSpacing ?? 0) * fontSize;
  const wordGap = Math.max(2, fontSize * (rowStyle.wordGap ?? 0.035));
  const textWidth = words.reduce((width, word, wordIndex) => {
    const text = formatReferenceText(word.text, rowStyle, wordIndex);
    return width + textMeasureContext!.measureText(text).width + Math.max(0, text.length - 1) * letterSpacing;
  }, 0);

  return textWidth + Math.max(0, words.length - 1) * wordGap;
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
        const anchorStyle = rowStyle.alignToRow === undefined
          ? undefined
          : style.rows[rowStyle.alignToRow];
        const anchorWords = rowStyle.alignToRow === undefined
          ? undefined
          : rowWords[rowStyle.alignToRow];
        const anchorSize = anchorStyle && anchorWords?.length
          ? Math.min(
              baseSize * anchorStyle.size,
              (width * 0.9) / Math.max(1, anchorWords.map((word) => word.text).join(" ").length * 0.64),
            )
          : 0;
        const anchorWidth = anchorStyle && anchorWords?.length
          ? measureRowWidth(anchorWords, anchorStyle, anchorSize)
          : 0;
        const currentWidth = rowStyle.alignToRow === undefined
          ? 0
          : measureRowWidth(words, rowStyle, fittedSize);
        const edgeOffset = rowStyle.alignEdge === "start"
          ? (currentWidth - anchorWidth) / 2
          : rowStyle.alignEdge === "end"
            ? (anchorWidth - currentWidth) / 2
            : 0;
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
            : rowStyle.motion === "up-left"
              ? -travel * (1 - rowOpacity)
              : 0;
        const motionY = rowStyle.motion === "up" || rowStyle.motion === "up-left"
          ? travel * (1 - rowOpacity)
          : rowStyle.motion === "down"
            ? variant === "style-19-drag-drop-presets"
              ? travel * (1 - rowOpacity)
              : -travel * (1 - rowOpacity)
            : 0;
        const translate = `${(motionX + fittedSize * (rowStyle.offsetX ?? 0) + edgeOffset).toFixed(2)}px ${motionY.toFixed(2)}px`;
        const glowSize = Math.max(4, fittedSize * 0.16 * (rowStyle.glowScale ?? 1));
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
                        ? { damping: rowStyle.bounceDamping ?? 8, stiffness: 190, mass: 0.55 }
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
              const displayText = formatReferenceText(word.text, rowStyle, wordIndex);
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
                    ...(rowStyle.accentGradient
                      ? {
                          backgroundImage: rowStyle.accentGradient === "gold"
                            ? `linear-gradient(180deg, color-mix(in srgb, ${secondaryColor} 50%, #fff36a) 0%, color-mix(in srgb, ${secondaryColor} 55%, #ffd000) 52%, color-mix(in srgb, ${secondaryColor} 45%, #ff8a00) 100%)`
                            : rowStyle.accentGradient === "purple"
                              ? "linear-gradient(90deg, #794DE9 0%, #906DE6 48%, #673CE3 100%)"
                              : `linear-gradient(90deg, color-mix(in srgb, ${secondaryColor} 74%, #720d18) 0%, color-mix(in srgb, ${secondaryColor} 44%, #ffffff) 50%, color-mix(in srgb, ${secondaryColor} 74%, #720d18) 100%)`,
                          backgroundClip: rowStyle.accentGradient === "purple" ? "text" : undefined,
                          WebkitBackgroundClip: rowStyle.accentGradient === "purple" ? "text" : undefined,
                          WebkitTextFillColor: rowStyle.accentGradient === "purple" ? "transparent" : undefined,
                        }
                      : {}),
                    opacity: rowOpacity > 0 ? wordOpacity / Math.max(rowOpacity, 0.001) : 0,
                    whiteSpace: "pre",
                    display: rowStyle.bounceIn || rowStyle.stretchIn || rowStyle.characterBounce ? "inline-flex" : undefined,
                    flexWrap: "nowrap",
                    transformOrigin: rowStyle.stretchIn ? "left center" : undefined,
                    scale: rowStyle.stretchIn ? `${Math.max(0.02, wordProgress)} 1` : undefined,
                    translate: rowStyle.bounceIn
                      ? `0px ${((rowStyle.bounceDirection === "up" ? 1 : -1) * travel * (1 - wordProgress)).toFixed(2)}px`
                      : undefined,
                  }}
                >
                  {characters
                    ? characters.map((character, characterIndex) => {
                        const lineCharacterIndex = variant === "style-19-drag-drop-presets"
                          ? words.slice(0, wordIndex).reduce((count, priorWord, priorIndex) =>
                              count + Array.from(formatReferenceText(priorWord.text, rowStyle, priorIndex)).length,
                            0) + characterIndex
                          : characterIndex;
                        const characterStart = rowStartFrame +
                          wordDelayFrames +
                          lineCharacterIndex * (rowStyle.characterStaggerFrames ?? 1);
                        const characterFrame = frame - characterStart;
                        const characterProgress = rowStyle.characterBounce
                          ? characterFrame < 0
                            ? 0
                            : interpolate(
                                characterFrame,
                                [0, 6],
                                [0, 1],
                                { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) },
                              )
                          : interpolate(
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
                        const characterTravel = fittedSize * (rowStyle.characterTravel ?? 0.58) * characterIndex;
                        const bounceTravel = travel * (1 + lineCharacterIndex * (rowStyle.characterBounceGrowth ?? 0)) *
                          (variant === "style-18-super-smooth"
                            ? 1.75
                            : variant === "style-19-drag-drop-presets"
                              ? 2.35
                              : 1);
                        const bounceOffsetY = rowStyle.characterBounce
                          ? interpolate(
                              characterFrame,
                              variant === "style-18-super-smooth"
                                ? [0, 3, 7, 11]
                                : variant === "style-19-drag-drop-presets"
                                  ? [0, 3, 7, 11]
                                  : [0, 3, 7],
                              variant === "style-18-super-smooth"
                                ? [0, -bounceTravel * 1.25, bounceTravel * 0.16, 0]
                                : variant === "style-19-drag-drop-presets"
                                  ? [0, -bounceTravel * 1.35, bounceTravel * 0.12, 0]
                                  : [bounceTravel, -bounceTravel * 0.16, 0],
                              { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) },
                            )
                          : 0;
                        return (
                          <span
                            key={`${word.start}-${wordIndex}-character-${characterIndex}`}
                            style={{
                              display: "inline-block",
                              opacity: rowOpacity > 0
                                ? Math.min(1, Math.max(0, characterProgress / Math.max(rowOpacity, 0.001)))
                                : 0,
                              whiteSpace: "pre",
                              ...(variant === "style-16-editing-style"
                                ? {
                                    color: "#794DE9",
                                    backgroundImage: "none",
                                    WebkitTextFillColor: "#794DE9",
                                    clipPath: `inset(0 ${(100 * (1 - characterProgress)).toFixed(1)}% 0 0)`,
                                  }
                                : rowStyle.accentGradient === "purple"
                                  ? {
                                      backgroundImage: "linear-gradient(90deg, #794DE9 0%, #906DE6 48%, #673CE3 100%)",
                                      backgroundClip: "text",
                                      WebkitBackgroundClip: "text",
                                      WebkitTextFillColor: "transparent",
                                    }
                                  : {}),
                              translate: variant === "style-16-editing-style"
                                ? `${(-characterTravel * (1 - characterProgress)).toFixed(2)}px ${bounceOffsetY.toFixed(2)}px`
                                : `${(characterDirection * characterTravel * (1 - characterProgress)).toFixed(2)}px ${bounceOffsetY.toFixed(2)}px`,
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