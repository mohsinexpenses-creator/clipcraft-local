import React from "react";
import { InternalThemeProps } from "./types";
import { KaraokeTheme } from "./themes/karaoke";
import { Kinetic01 } from "./themes/kinetic-01";
import { CustomizeEverythingTheme } from "./themes/customize-everything";
import { createReferenceTheme } from "./themes/reference-styles";

// Import custom themes
import { GrapeTheme } from "./themes/grape";
import { PoppinTheme } from "./themes/poppin";
import { AaritTheme } from "./themes/aarit";
import { SoftAITheme } from "./themes/soft-ai";
import { GamingStreamTheme } from "./themes/gaming-stream";
import {
  FocusDialTheme,
  PullQuoteTheme,
  StaggeredStackTheme,
  VerticalTickerTheme,
  WaveformTheme,
} from "./themes/modern";
import { ADDITIONAL_THEME_COMPONENTS } from "./themes/additional";

export const themeRegistry: Record<string, React.FC<InternalThemeProps>> = {
  karaoke: KaraokeTheme,
  "kinetic-01": Kinetic01,

  // Custom Themes
  grape: GrapeTheme,
  poppin: PoppinTheme,
  aarit: AaritTheme,
  "soft-ai": SoftAITheme,
  "gaming-stream": GamingStreamTheme,
  "pull-quote": PullQuoteTheme,
  waveform: WaveformTheme,
  "staggered-stack": StaggeredStackTheme,
  "focus-dial": FocusDialTheme,
  "vertical-ticker": VerticalTickerTheme,
  "customize-everything": CustomizeEverythingTheme,
  "style-02-clean-style": createReferenceTheme("style-02-clean-style"),
  "style-03-ready-to-post": createReferenceTheme("style-03-ready-to-post"),
  "style-04-cinematic-reel": createReferenceTheme("style-04-cinematic-reel"),
  "style-05-minimalist-animations": createReferenceTheme("style-05-minimalist-animations"),
  "style-06-captions-starter-pack": createReferenceTheme("style-06-captions-starter-pack"),
  "style-07-start-creating": createReferenceTheme("style-07-start-creating"),
  "style-08-faster-presets": createReferenceTheme("style-08-faster-presets"),
  "style-09-glow-effect": createReferenceTheme("style-09-glow-effect"),
  "style-10-clean-text": createReferenceTheme("style-10-clean-text"),
  "style-11-clean-text-animations": createReferenceTheme("style-11-clean-text-animations"),
  "style-12-money-highlight": createReferenceTheme("style-12-money-highlight"),
  "style-13-smooth-captions": createReferenceTheme("style-13-smooth-captions"),
  "style-14-comment-plugs": createReferenceTheme("style-14-comment-plugs"),
  "style-15-video-editing": createReferenceTheme("style-15-video-editing"),
  "style-16-editing-style": createReferenceTheme("style-16-editing-style"),
  "style-17-hook-anyone": createReferenceTheme("style-17-hook-anyone"),
  "style-18-super-smooth": createReferenceTheme("style-18-super-smooth"),
  "style-19-drag-drop-presets": createReferenceTheme("style-19-drag-drop-presets"),
  ...ADDITIONAL_THEME_COMPONENTS,
} as const;

export type ThemeName = keyof typeof themeRegistry;
