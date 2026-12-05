import type { CaptionChunk } from '../AnimatedWord';
import type { CaptionThemeName, WordTimestamp } from '../../lib/types';
import {
  CAPTION_HOLD_AFTER_SECONDS,
  CAPTION_LOOKAHEAD_SECONDS,
} from '../../lib/caption-layout';

export interface ThemeCaptionWord {
  text: string;
  start: number;
  end: number;
}

export interface ThemeCaptionLine {
  words: ThemeCaptionWord[];
}

export interface ThemeCaptionData {
  lines: ThemeCaptionLine[];
}

export interface SelectedThemeCaption {
  activeChunk: CaptionChunk;
  data: ThemeCaptionData;
}

export const THEME_CAPTION_HOLD_SECONDS = CAPTION_HOLD_AFTER_SECONDS;
export const THEME_CAPTION_LOOKAHEAD_SECONDS = CAPTION_LOOKAHEAD_SECONDS;

function toThemeWord(word: WordTimestamp): ThemeCaptionWord {
  return { text: word.word, start: word.start, end: word.end };
}

/**
 * Adapt ClipCraft's final, already-shifted/masked caption chunks to the upstream
 * theme contract (`lines[].words[].text`). Exactly one active chunk is supplied
 * to each theme composition.
 */
export function selectThemeCaptionData(
  chunks: CaptionChunk[],
  theme: CaptionThemeName,
  currentTime: number,
): SelectedThemeCaption | null {
  if (!Number.isFinite(currentTime)) return null;

  const activeIndex = chunks.findIndex((chunk) => {
    if (chunk.words.length === 0) return false;
    return (
      currentTime >= chunk.start - THEME_CAPTION_LOOKAHEAD_SECONDS &&
      currentTime <= chunk.end + THEME_CAPTION_HOLD_SECONDS
    );
  });
  let currentChunkIndex = -1;
  if (theme !== 'kinetic-01' && theme !== 'pull-quote') {
    for (let index = chunks.length - 1; index >= 0; index -= 1) {
      const chunk = chunks[index];
      if (
        chunk.words.length > 0 &&
        currentTime >= chunk.start &&
        currentTime <= chunk.end
      ) {
        currentChunkIndex = index;
        break;
      }
    }
  }
  const selectedActiveIndex = currentChunkIndex >= 0 ? currentChunkIndex : activeIndex;
  const upcomingIndex = selectedActiveIndex < 0
    ? chunks.findIndex((chunk) =>
        chunk.words.length > 0 &&
        chunk.start > currentTime &&
        chunk.start - currentTime <= THEME_CAPTION_LOOKAHEAD_SECONDS,
      )
    : -1;
  const selectedIndex = selectedActiveIndex >= 0 ? selectedActiveIndex : upcomingIndex;
  if (selectedIndex < 0) return null;

  const activeChunk = chunks[selectedIndex];
  const lines = [chunks[selectedIndex]]
    .map((chunk) => ({ words: chunk.words.map(toThemeWord) }))
    .filter((line) => line.words.length > 0);

  if (lines.length === 0) return null;
  return { activeChunk, data: { lines } };
}
