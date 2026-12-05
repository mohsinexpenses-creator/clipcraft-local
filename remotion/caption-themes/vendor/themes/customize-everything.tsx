import React from "react";
import { Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { InternalThemeProps } from "../types";

export const CustomizeEverythingTheme: React.FC<InternalThemeProps> = ({
  primaryColor,
  secondaryColor,
  data,
  fontSize,
}) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const time = frame / fps;

  const line = data.lines.find((candidate) => candidate.words.length > 0);
  if (!line) return null;

  const activeWordIndex = line.words.findIndex(
    (word) => time >= word.start && time < word.end,
  );
  const currentWordIndex = activeWordIndex < 0 ? 0 : activeWordIndex;
  const pairStartIndex = Math.floor(currentWordIndex / 2) * 2;
  const pair = line.words.slice(pairStartIndex, pairStartIndex + 2);
  if (pair.length === 0) return null;

  const firstWord = pair.length === 2 ? pair[0] : null;
  const secondWord = pair.length === 2 ? pair[1] : pair[0];
  const startFrame = Math.round(pair[0].start * fps);
  const relativeFrame = frame - startFrame;
  const entranceDurationFrames = Math.max(1, Math.round(fps * 0.27));
  const progress = interpolate(relativeFrame, [0, entranceDurationFrames], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const entrance = Easing.inOut(Easing.cubic)(progress);
  const opacity = entrance;

  const scaleFactor = width / 1080;
  const baseSize = typeof fontSize === "number" ? fontSize : 96;
  const longestWord = Math.max(...pair.map((word) => word.text.length));
  const fittedSize = Math.min(
    baseSize * scaleFactor,
    (width * 0.86) / Math.max(1, longestWord * 0.72),
  );
  const firstWordTravel = fittedSize * 0.72;
  const secondWordTravel = fittedSize * 0.14;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        maxWidth: "92%",
        textAlign: "center",
      }}
    >
      {firstWord && (
        <span
          style={{
            color: primaryColor,
            fontFamily: "'Dancing Script', cursive",
            fontSize: fittedSize * 0.86,
            fontWeight: 700,
            lineHeight: 0.94,
            whiteSpace: "nowrap",
            position: "relative",
            zIndex: 2,
            opacity,
            transform: `translateY(${((1 - entrance) * firstWordTravel).toFixed(2)}px)`,
            textShadow: "1px 2px 3px rgba(0,0,0,0.9)",
          }}
        >
          {firstWord.text}
        </span>
      )}
      <span
        style={{
          color: secondaryColor,
          fontFamily: "'Outfit', sans-serif",
          fontSize: fittedSize,
          fontWeight: 900,
          lineHeight: 0.9,
          whiteSpace: "nowrap",
          marginTop: firstWord ? -fittedSize * 0.22 : 0,
          position: "relative",
          zIndex: 1,
          opacity,
          transform: `translateY(${((entrance - 1) * secondWordTravel).toFixed(2)}px)`,
          textShadow: "0 2px 1px rgba(0,0,0,0.8), 0 4px 8px rgba(0,0,0,0.45)",
        }}
      >
        {secondWord.text}
      </span>
    </div>
  );
};