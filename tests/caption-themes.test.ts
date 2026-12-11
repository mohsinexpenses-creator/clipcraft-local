import assert from "node:assert/strict";
import test from "node:test";
import {
  CAPTION_THEME_CATALOG,
  isCaptionThemeName,
  resolveCaptionThemeOverlayStyle,
} from "../lib/caption-theme-styles";
import { getCaptionChunkWordLimit } from "../lib/caption-layout";
import { captionReservedBand } from "../lib/overlay-stack";
import {
  DEFAULT_CAPTION_PRESETS,
  DEFAULT_OVERLAY_STYLE_PRESETS,
} from "../lib/presets";
import { selectThemeCaptionData } from "../remotion/caption-themes/data";
import { accentGradientTextStyle } from "../remotion/caption-themes/vendor/themes/reference-styles";
import { themeRegistry } from "../remotion/caption-themes/vendor/registry";
import type { CaptionChunk } from "../remotion/AnimatedWord";
import { CAPTION_THEME_NAMES } from "../lib/types";

function chunk(id: string, start: number, text: string): CaptionChunk {
  return {
    id,
    start,
    end: start + 0.4,
    words: [{ word: text, start, end: start + 0.4 }],
  };
}

test("accent gradients color only glyphs instead of painting a box behind the text", () => {
  for (const gradient of ["red", "gold", "purple"] as const) {
    const style = accentGradientTextStyle(gradient, "#F14B61");
    assert.equal(style.backgroundClip, "text", `${gradient} clips to glyphs`);
    assert.equal(style.WebkitBackgroundClip, "text", `${gradient} clips in WebKit`);
    assert.equal(style.WebkitTextFillColor, "transparent", `${gradient} reveals the gradient`);
  }
});

test("shipped Remotion themes are selectable caption themes", () => {
  assert.deepEqual(
    CAPTION_THEME_CATALOG.map((theme) => theme.id),
    CAPTION_THEME_NAMES,
  );
  assert.ok(CAPTION_THEME_NAMES.every((theme) => theme in themeRegistry));
  assert.equal(CAPTION_THEME_CATALOG.length, CAPTION_THEME_NAMES.length);
  assert.ok(isCaptionThemeName("kinetic-01"));
  assert.ok(isCaptionThemeName("customize-everything"));
  assert.ok(!isCaptionThemeName("unknown-theme"));

  assert.equal(
    DEFAULT_CAPTION_PRESETS.length,
    CAPTION_THEME_NAMES.length,
    "each selectable caption theme is shipped",
  );
  assert.equal(
    DEFAULT_CAPTION_PRESETS.filter((preset) => preset.captionTheme).length,
    CAPTION_THEME_NAMES.length,
    "each selectable theme has one caption preset",
  );
  assert.deepEqual(
    DEFAULT_CAPTION_PRESETS.map((preset) => preset.captionTheme).sort(),
    [...CAPTION_THEME_NAMES].sort(),
  );
  assert.equal(
    new Set(DEFAULT_CAPTION_PRESETS.map((preset) => preset.captionTheme)).size,
    CAPTION_THEME_NAMES.length,
  );
  assert.equal(DEFAULT_CAPTION_PRESETS[0].captionTheme, "kinetic-01");
  assert.equal(DEFAULT_CAPTION_PRESETS[0].name, "Kinetic");
  assert.equal(
    DEFAULT_CAPTION_PRESETS.find((preset) => preset.captionTheme === "customize-everything")?.lineStyles?.[0].maxWords,
    2,
  );
  assert.ok(
    DEFAULT_CAPTION_PRESETS.every((preset) =>
      preset._id.startsWith("caption-theme-"),
    ),
  );
});

test("Ready to Post keeps the reference seven-word split for older saved presets", () => {
  const preset = DEFAULT_CAPTION_PRESETS.find(
    (candidate) => candidate.captionTheme === "style-03-ready-to-post",
  )!;
  const olderSavedPreset = {
    ...preset,
    lineStyles: preset.lineStyles?.map((style) => ({ ...style, maxWords: 5 })),
  };

  assert.equal(
    CAPTION_THEME_CATALOG.find((theme) => theme.id === "style-03-ready-to-post")?.maxWords,
    7,
  );
  assert.equal(
    CAPTION_THEME_CATALOG.find((theme) => theme.id === "style-03-ready-to-post")?.defaultFontSize,
    84,
  );
  assert.equal(getCaptionChunkWordLimit(olderSavedPreset), 7);
});

test("Minimalist Animations groups exactly two words into its sans-serif and serif pair", () => {
  const preset = DEFAULT_CAPTION_PRESETS.find(
    (candidate) => candidate.captionTheme === "style-05-minimalist-animations",
  )!;

  assert.equal(
    CAPTION_THEME_CATALOG.find((theme) => theme.id === "style-05-minimalist-animations")?.maxWords,
    2,
  );
  assert.equal(getCaptionChunkWordLimit(preset), 2);
});

test("Captions Starter Pack groups three words into its white and blue caption layout", () => {
  const preset = DEFAULT_CAPTION_PRESETS.find(
    (candidate) => candidate.captionTheme === "style-06-captions-starter-pack",
  )!;

  assert.equal(
    CAPTION_THEME_CATALOG.find((theme) => theme.id === "style-06-captions-starter-pack")?.maxWords,
    3,
  );
  assert.equal(getCaptionChunkWordLimit(preset), 3);
});

test("Start Creating uses a three-word group and the reference green accent", () => {
  const preset = DEFAULT_CAPTION_PRESETS.find(
    (candidate) => candidate.captionTheme === "style-07-start-creating",
  )!;
  const theme = CAPTION_THEME_CATALOG.find(
    (candidate) => candidate.id === "style-07-start-creating",
  )!;

  assert.equal(theme.maxWords, 3);
  assert.equal(theme.captionAccentColor, "#45F97C");
  assert.equal(getCaptionChunkWordLimit(preset), 3);
});

test("ClipCraft caption words adapt to the theme data contract without changing masked text or timing", () => {
  const source = [chunk("a", 0.5, "W***"), chunk("b", 1.2, "next")];
  const selected = selectThemeCaptionData(source, "kinetic-01", 0.6);
  assert.deepEqual(selected?.data, {
    lines: [{ words: [{ text: "W***", start: 0.5, end: 0.9 }] }],
  });

  // The previous line is held briefly, then the next line appears and eventually clears.
  assert.equal(
    selectThemeCaptionData(source, "kinetic-01", 1.24)?.activeChunk.id,
    "a",
  );
  assert.equal(
    selectThemeCaptionData(source, "kinetic-01", 1.26)?.activeChunk.id,
    "b",
  );
  assert.equal(selectThemeCaptionData(source, "kinetic-01", 2.0), null);
});

test("new reference styles start each word pair before the previous hold expires", () => {
  const source = [chunk("a", 0.1, "first"), chunk("b", 0.5, "second")];

  for (const theme of CAPTION_THEME_NAMES.filter(
    (name) => name !== "kinetic-01" && name !== "pull-quote",
  )) {
    assert.equal(
      selectThemeCaptionData(source, theme, 0.5)?.activeChunk.id,
      "b",
      `${theme} selects the pair that has just started`,
    );
  }
});

test("all remaining themes receive one active caption line", () => {
  const source = [
    chunk("a", 0.1, "first"),
    chunk("b", 0.7, "second"),
    chunk("c", 1.3, "third"),
    chunk("d", 1.9, "fourth"),
  ];
  const kinetic = selectThemeCaptionData(source, "kinetic-01", 1.46);
  assert.deepEqual(
    kinetic?.data.lines.map((line) => line.words[0].text),
    ["third"],
  );
});

test("retired caption themes are absent from the catalog and registry", () => {
  const retired = [
    "pop", "kinetic-02", "hustle", "beast", "simple-one-word", "podcast",
    "flush-poster", "left-ladder", "right-ladder", "step-column", "arc-title",
    "wave-arc", "crescent-type", "tilted-run", "offset-columns", "duplex-type",
    "numbered-ledger", "index-list", "manifesto-list", "mosaic-grid",
    "mosaic-editorial", "mosaic-cutout", "mosaic-diagonal", "ribbon-sweep",
    "ribbon-offset", "ribbon-double", "ribbon-signal", "orbit-tilt", "orbit-index",
    "orbit-counter", "orbit-words", "corner-bracket", "open-frame", "caption-frame",
    "stencil-block", "stencil-outline", "stencil-stripe", "stencil-invert",
  ];
  for (const theme of retired) {
    assert.ok(!isCaptionThemeName(theme), `${theme} is no longer a caption theme`);
    assert.ok(!(theme in themeRegistry), `${theme} has no Remotion component`);
  }
});

test("theme color override is default-off and changes only background, border and main text", () => {
  const caption = {
    ...DEFAULT_CAPTION_PRESETS[0],
    captionTheme: "pull-quote" as const,
    themeColorOverride: true,
    highlightColor: "#00CC88",
  };
  const hook = DEFAULT_OVERLAY_STYLE_PRESETS.find(
    (style) => style.kind === "hook",
  )!;
  const cta = DEFAULT_OVERLAY_STYLE_PRESETS.find(
    (style) => style.kind === "cta",
  )!;
  const hookWithFont = {
    ...hook,
    fontFamily: "Georgia, 'Times New Roman', serif",
    borderWidth: 7,
    borderRadius: 33,
    animationStyle: "slide-up" as const,
    badgeBackgroundColor: "#123456",
  };
  const ctaWithFont = { ...cta, fontFamily: "Rajdhani, sans-serif", animationStyle: "none" as const };
  const matchedHook = resolveCaptionThemeOverlayStyle(caption, hookWithFont);
  const matchedCta = resolveCaptionThemeOverlayStyle(caption, ctaWithFont);

  assert.equal(matchedHook.borderColor, "#00CC88");
  assert.equal(matchedCta.backgroundColor, "#00CC88");
  assert.equal(matchedHook.textColor, "#F7F7F2");
  assert.equal(matchedCta.textColor, "#111111");
  for (const field of ["fontFamily", "fontWeight", "fontSize", "positionY", "borderWidth", "borderRadius", "animationStyle", "badgeBackgroundColor"] as const) {
    assert.equal(matchedHook[field], hookWithFont[field], `${field} remains style-owned`);
  }
  assert.equal(matchedCta.fontFamily, ctaWithFont.fontFamily);
  assert.equal(matchedCta.animationStyle, ctaWithFont.animationStyle);

  const disabled = { ...caption, themeColorOverride: false };
  assert.equal(resolveCaptionThemeOverlayStyle(disabled, hookWithFont), hookWithFont);
  const defaultOff = { ...caption, themeColorOverride: undefined };
  assert.equal(resolveCaptionThemeOverlayStyle(defaultOff, hookWithFont), hookWithFont);
});

test("caption themes reserve their own band; classic presets keep the classic band", () => {
  const base = { ...DEFAULT_CAPTION_PRESETS[0], captionTheme: undefined };
  const baseBand = captionReservedBand(base);

  for (const theme of CAPTION_THEME_NAMES) {
    const themed = {
      ...DEFAULT_CAPTION_PRESETS[0],
      captionTheme: theme,
      fontSize: 64,
    };
    const themedBand = captionReservedBand(themed);
    assert.ok(
      themedBand.bottom > themedBand.top,
      `${theme} has a visible reserved band`,
    );
    assert.ok(
      themedBand.bottom - themedBand.top <= 480,
      `${theme} stays within the safe reserve`,
    );
    assert.notDeepEqual(
      themedBand,
      baseBand,
      `${theme} uses theme-specific geometry`,
    );
  }
});
