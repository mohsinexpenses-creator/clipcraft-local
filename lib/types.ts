export interface WordTimestamp {
  word: string;
  start: number; // in seconds
  end: number; // in seconds
  confidence?: number;
}

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  words?: WordTimestamp[];
}

export interface TranscriptData {
  text: string;
  segments: TranscriptSegment[];
  words: WordTimestamp[];
}

/**
 * What happens automatically once a video is on disk. Captured at upload time
 * (stored in `videos.pipeline_json`) so the whole chain - transcript -> viral
 * detection -> render - runs unattended with the settings the user picked, and a
 * later re-run reuses exactly the same configuration.
 */
export interface PipelineOptions {
  /** Start viral detection as soon as the transcript is ready. */
  autoDetect: boolean;
  /** Render every detected clip with the default render configuration. */
  autoRender: boolean;
  /** Options for the detection run (clip count, clip length, hook/CTA text). */
  viral: Required<ViralDetectionOptions>;
  /**
  * Automatic B-roll (images pulled from Wikipedia / stock providers and
   * composited under the captions). Snapshotted per video at upload, exactly like
   * the detection options, so a running pipeline is never changed under the worker.
   */
  broll: BrollOptions;
}

/* ==========================================================================
 * B-roll (images fetched from public providers - never generated)
 * ========================================================================== */

/** Where a B-roll image came from. Wikipedia needs no key, the rest do. */
export type BrollProviderId =
  | "wikipedia"
  | "pexels"
  | "pixabay"
  | "unsplash";

/** Full-screen 9:16 image, or a landscape card inside a rounded frame. */
export type BrollItemKind = "fullscreen" | "landscape";

export type BrollEntityType = "person" | "place" | "event";

/**
 * The per-video B-roll automation. Defined here (and sanitized in
 * `lib/pipeline-defaults.ts`) because both the browser and the worker read it.
 */
export interface BrollOptions {
  /** Run the B-roll step automatically after viral detection. */
  autoBroll: boolean;
  /** Whether named entities (people/places/events) may take the full screen. */
  enableFullscreen: boolean;
  /** Whether keyword images may be shown as landscape cards. */
  enableLandscape: boolean;
  /** Minimum images per 60 s of clip (15 at 60 s by default). */
  minImages: number;
  /** Mix the bundled whoosh/pop sound effects at each item's in/out. */
  sfx: boolean;
  /** Stock provider order for landscape cards (Wikipedia is entities only). */
  providerOrder: BrollProviderId[];
}

export const DEFAULT_BROLL_OPTIONS: BrollOptions = {
  autoBroll: true,
  enableFullscreen: true,
  enableLandscape: true,
  minImages: 15,
  sfx: true,
  providerOrder: ["pexels", "pixabay", "unsplash"],
};

/** Where an image came from - everything the UI and the licence require. */
export interface BrollAttribution {
  /** Legacy values remain readable from plans stored before the provider refactor. */
  provider: BrollProviderId | "wikimedia" | "openverse";
  /** Human page for the image (the attribution link). */
  sourceUrl: string;
  /** Direct image URL that was downloaded; also the cache identity. */
  imageUrl: string;
  author?: string;
  license?: string;
  licenseUrl?: string;
  title?: string;
  /** Provider-specific id, such as a Wikipedia article title or stock photo id. */
  providerId?: string;
}

/**
 * How a source image became a 1080x1920 frame. `crop` takes a 9:16 window out of
 * the image; `blur-fill` keeps the whole picture visible and fills the rest of the
 * frame with a blurred copy of itself. Never a stretch.
 */
export interface BrollCropPlan {
  mode: "crop" | "blur-fill";
  sourceWidth: number;
  sourceHeight: number;
  /** Crop rectangle in SOURCE pixels (the whole image for blur-fill). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** True when the crop was centred on a detected face. */
  faceCentered: boolean;
  outputWidth: number;
  outputHeight: number;
}

/** A landscape card's rectangle on the 1080x1920 canvas. */
export interface BrollCardRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrollItem {
  id: string;
  kind: BrollItemKind;
  /** FINAL render-timeline seconds (hook replay already added). */
  start: number;
  end: number;
  /** Desired mention window in CLIP-relative seconds (review UI / debugging). */
  desiredStart: number;
  desiredEnd: number;
  query: string;
  entityName?: string;
  entityType?: BrollEntityType;
  attribution: BrollAttribution;
  /** sha256 of the image URL - the cache identity. */
  cacheKey: string;
  /** Prepared JPEG in the B-roll cache directory (file name only). */
  renderFile: string;
  /** Downloaded original in the cache dir (thumbnail / re-crop). */
  sourceFile?: string;
  crop?: BrollCropPlan;
  /** The transcript words this picture illustrates (Phase 4a, exact sync). */
  anchorText?: string;
  /** Index of that word in the clip's transcript. */
  wordIndex?: number;
  /** Clip-relative start of the anchor word (before the hook replay). */
  wordStart?: number;
  /** 1-5 how much the picture matters; 5 = named thing or literal object. */
  relevance?: number;
  /** How the start was reached: exact anchor, or kept while the PREVIOUS card shrank. */
  syncAction?: "exact" | "truncated-prev";
  /** Landscape only: where the card sits on the canvas. */
  card?: BrollCardRect;
  /** Other fetched candidates the review UI can swap to. */
  alternatives?: BrollAttribution[];
}

/** One reason something was left out; surfaced in the clip tile and the log. */
export interface BrollSkip {
  stage: "analysis" | "search" | "download" | "schedule";
  entity?: string;
  reason: string;
}

/**
 * The stored B-roll plan. The render step only reads this - it never calls Gemini
 * or a provider - so a re-render is free and cannot change the images.
 */
export interface BrollPlan {
  version: 1;
  generatedAt: string;
  trigger: "auto" | "manual" | "recovered";
  /** Base clip duration (without the hook replay). */
  clipDuration: number;
  /** Hook replay length prepended to the clip. */
  hookDuration: number;
  /** clipDuration + hookDuration. */
  totalDuration: number;
  options: BrollOptions;
  items: BrollItem[];
  skipped: BrollSkip[];
  counts: {
    targetMin: number;
    fullscreen: number;
    landscape: number;
  };
  notes?: string[];
}

export interface VideoRecord {
  _id: string;
  originalName: string;
  /** Sanitised on-disk name inside UPLOAD_DIR (never user-controlled path parts). */
  fileName: string;
  /**
   * Stored file name without extension, e.g. `001_my_recording` - the
   * `NNN_` sequence prefix plus the user's original file name. Names the
   * per-video output folder (`generated-clips/001_my_recording/`). Optional
   * only because pre-convention uploads do not have it.
   */
  fileBase?: string;
  filePath: string;
  duration: number; // in seconds
  width: number;
  height: number;
  fileSize: number;
  status: "uploaded" | "transcribing" | "transcribed" | "failed";
  transcript?: TranscriptData;
  transcriptionProvider?: "deepgram";
  transcriptionModel?: string;
  /** Automatic chain configured for this video (see `PipelineOptions`). */
  pipeline?: PipelineOptions;
  /** Monotonic registration sequence used to keep B-roll/render queues in upload order. */
  queueOrder?: number;
  /** A user-requested pipeline stop; keeps automation choices intact for resume. */
  pipelineCancelled?: boolean;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * A video as the dashboard list needs it: everything except the (potentially
 * megabyte-sized) transcript JSON, plus the derived facts the library rows show.
 */
export interface VideoSummary extends Omit<VideoRecord, "transcript"> {
  transcriptReady: boolean;
  transcriptSegmentCount: number;
}

/** Per-status tally of one video's clips; `progress` averages all clip renders. */
export interface ClipCounts {
  clips: number;
  done: number;
  /** Clips the worker is rendering right now. */
  active: number;
  /** Clips waiting for a render job. */
  queued: number;
  failed: number;
  /** Mean render progress over all clips (done = 100, failed = 0). */
  progress: number;
}

/** One row of the dashboard library: the video, its clip tally and its stage. */
export interface VideoListEntry {
  video: VideoSummary;
  counts: ClipCounts;
}

/**
 * User-facing knobs for a viral detection run, collected on the dashboard
 * before the AI is called.
 */
export interface ViralDetectionOptions {
  /** How many clips to return, ranked by viral potential (highest first). */
  clipCount: number;
  /** Hard minimum clip length in seconds (clips shorter than this are dropped). */
  minClipDuration: number;
  /**
   * Hard maximum clip length in seconds (longer clips are trimmed to this).
   * Fixed internally at 90s (clips are packaged 60-90s) and NOT exposed in the
   * UI - users only configure the minimum.
   */
  maxClipDuration: number;
  /** When false, no on-screen hook text is generated or rendered. */
  includeHookText: boolean;
  /** When false, no on-screen CTA card is generated or rendered. */
  includeCta: boolean;
}

export const DEFAULT_VIRAL_OPTIONS: ViralDetectionOptions = {
  clipCount: 10,
  minClipDuration: 60,
  maxClipDuration: 90,
  includeHookText: true,
  includeCta: true,
};

/**
 * Defaults for the automatic upload pipeline: transcribe -> detect -> render.
 * `lib/viral-options.ts` clamps whatever the client sends into this shape.
 */
export const DEFAULT_PIPELINE_OPTIONS: PipelineOptions = {
  autoDetect: true,
  autoRender: true,
  viral: { ...DEFAULT_VIRAL_OPTIONS },
  broll: { ...DEFAULT_BROLL_OPTIONS },
};

/**
 * Render configuration a clip gets when the pipeline renders it automatically,
 * i.e. before the user ever opens the editor. Presets are resolved from the
 * database (their configured defaults) - these are the non-preset knobs.
 */
export const DEFAULT_RENDER_OPTIONS = {
  filterPreset: "vibrant",
  layout: "speaker-focus",
} as const;

/* ==========================================================================
 * App settings (Settings page -> `app_settings` table)
 *
 * Everything here follows one rule: a stored value wins, otherwise the value
 * from `.env.local` is used, otherwise the built-in default. Secrets are only
 * ever stored in the local SQLite file - the same place `.env.local` keeps them
 * - and are never returned by an API response in full (see `maskSecret`).
 * ========================================================================== */

/** One row of `app_settings`; the key is the section name. */
export const APP_SETTINGS_SECTIONS = [
  "pipeline",
  "render",
  "ai",
  "worker",
  "profanity",
  "paths",
] as const;
export type AppSettingsSection = (typeof APP_SETTINGS_SECTIONS)[number];

/**
 * Where an effective value came from. There is no `env` tier: a settings value is either
 * one you saved, or the built-in default - `.env.local` is not consulted for these
 * sections, so the page can never show one thing while the app does another.
 */
export type SettingsSource = "app" | "default";

export interface RenderDefaults {
  /** Show camera tracking diagnostics in dashboard previews only. */
  debugFaceBoxes?: boolean;
  layout: ClipLayout;
  /** Id from `DEFAULT_FILTER_PRESETS`. */
  filterPreset: string;
  /** null = whatever the caption-preset table marks as its default. */
  captionPresetId: string | null;
  /** null = the default overlay style preset of that kind. */
  hookStylePresetId: string | null;
  ctaStylePresetId: string | null;
  /**
   * Hook intro / CTA card length in seconds for clips nobody edited. 0 on the
   * hook means "no hook replay", which is also what a clip with no hook text gets.
   */
  hookDuration: number;
  ctaDuration: number;
  /** Final picture + mixed-audio fade length. 0 turns it off. */
  fadeOutSeconds: number;
}

export const DEFAULT_RENDER_SETTINGS: RenderDefaults = {
  debugFaceBoxes: false,
  layout: DEFAULT_RENDER_OPTIONS.layout,
  filterPreset: DEFAULT_RENDER_OPTIONS.filterPreset,
  captionPresetId: null,
  hookStylePresetId: null,
  ctaStylePresetId: null,
  hookDuration: 3,
  ctaDuration: 2.5,
  fadeOutSeconds: 1,
};

export type TranscriptionProviderChoice = "auto" | "deepgram";

export interface AiProviderSettings {
  /**
   * Google AI Studio keys, tried in order. Rotation is per key: a rate-limited key
   * moves on to the next one before the next model is tried. This is the only place
   * keys are configured, so an empty pool means "not configured" - the app then says
   * so instead of quietly using an env value you cannot see.
   */
  geminiApiKeys: string[];
  /** Pexels stock photos (landscape B-roll cards). Empty = provider unavailable. */
  pexelsApiKey: string;
  /** Pixabay stock photos (landscape B-roll cards). Empty = provider unavailable. */
  pixabayApiKey: string;
  /** Unsplash stock photos (landscape B-roll cards). Empty = provider unavailable. */
  unsplashApiKey: string;
  /** Empty means "no cloud transcription"; Deepgram must be configured. */
  deepgramApiKey: string;
  /** Empty means `nova-2`. */
  deepgramModel: string;
  /**
   * `auto` prefers Deepgram when a key is configured. `deepgram` forces the
   * cloud engine and surfaces a missing key as a real error.
   */
  transcriptionProvider: TranscriptionProviderChoice;
}

export const DEFAULT_AI_SETTINGS: AiProviderSettings = {
  geminiApiKeys: [],
  pexelsApiKey: "",
  pixabayApiKey: "",
  unsplashApiKey: "",
  deepgramApiKey: "",
  deepgramModel: "",
  transcriptionProvider: "auto",
};

export const CONCURRENCY_LIMITS = {
  clip: { min: 1, max: 8 },
  viral: { min: 1, max: 8 },
  /** Percentage of detected logical CPU threads granted to one Remotion render. */
  remotionPercent: { min: 10, max: 100, step: 5 },
  /** Legacy absolute Chrome-tab value accepted only while migrating old records. */
  remotion: { min: 1, max: 32 },
} as const;

export interface WorkerSettings {
  /** Simultaneous clip renders. Each one runs FFmpeg + headless Chrome. */
  clipConcurrency: number;
  /** Simultaneous viral-detection runs (LLM-bound, cheap). */
  viralConcurrency: number;
  /**
   * Percentage of logical CPU threads usable by one Remotion render. Legacy
   * `null`/absolute-tab records are migrated to the 50% shipped default or a
   * bounded percentage before this effective shape is exposed.
   */
  remotionConcurrencyPercent: number;
}

/**
 * One PC is not a render farm: a single clip render already runs FFmpeg plus a headless
 * Chrome, so "one at a time" is the honest default rather than a conservative guess.
 * A 50% logical-thread budget is the stable default: enough renderer parallelism
 * without taking every core away from FFmpeg and the worker.
 */
export const DEFAULT_WORKER_SETTINGS: WorkerSettings = {
  clipConcurrency: 1,
  viralConcurrency: 1,
  remotionConcurrencyPercent: 50,
};

export interface ProfanitySettings {
  /** What happens to the AUDIO of a profane word; on-screen text is always masked. */
  audioMode: "mute" | "beep" | "off";
  /** Optional provider-backed contextual review; static matching always remains on. */
  contextPassEnabled: boolean;
}

export const DEFAULT_PROFANITY_SETTINGS: ProfanitySettings = {
  audioMode: "mute",
  contextPassEnabled: false,
};

/**
 * Filesystem locations the worker uses. An empty string means "automatic": the
 * built-in location (`./uploads`, `./generated-clips`) or the bundled ffmpeg
 * resolution chain. A saved value wins over the automatic chain and applies from
 * the next upload/render onwards without a restart.
 */
export interface PathSettings {
  /** Where uploaded source videos are stored. */
  uploadDir: string;
  /** Where rendered 9:16 clips are written (one folder per video). */
  clipsDir: string;
  /** Where transient FFmpeg, ASD, and Remotion frame directories are written. */
  tempDir: string;
  /** Where uploaded custom font files are stored. Empty uses ./custom-fonts. */
  fontDir: string;
  /** Absolute path to the ffmpeg executable. */
  ffmpegPath: string;
}

export const DEFAULT_PATH_SETTINGS: PathSettings = {
  uploadDir: "",
  clipsDir: "",
  tempDir: "",
  fontDir: "",
  ffmpegPath: "",
};

export interface AppSettings {
  pipeline: PipelineOptions;
  render: RenderDefaults;
  ai: AiProviderSettings;
  worker: WorkerSettings;
  profanity: ProfanitySettings;
  paths: PathSettings;
}

/**
 * The locations/binary the app actually uses right now, resolved on the server.
 * Sent to the Settings page so a field's placeholder can show the live value.
 */
export interface ResolvedPaths {
  uploadDir: string;
  clipsDir: string;
  tempDir: string;
  fontDir: string;
  ffmpegPath: string;
  ffprobePath: string;
}

/** Per-key origin of every effective value, rendered as a chip on each row. */
export type SettingsSources = {
  [K in AppSettingsSection]?: Partial<Record<string, SettingsSource>>;
};

/** What `.env.local` contributes for one variable, without leaking its value. */
export interface EnvHint {
  name: string;
  /** True when this process can see the variable. */
  present: boolean;
  /** The value from the env file, masked - empty when it is not a usable secret. */
  masked: string;
  /** The name appears in `.env.local` even when this process has not loaded it. */
  inEnvFile: boolean;
}

export interface SettingsLimits {
  clipCount: { min: number; max: number };
  minClipDuration: { min: number; max: number };
  concurrency: typeof CONCURRENCY_LIMITS;
  overlayDuration: { min: number; max: number };
  brollImages: { min: number; max: number };
  maxKeyPool: number;
  filterPresets: Array<{ id: string; name: string; description: string }>;
  layouts: readonly string[];
  audioModes: readonly string[];
  transcriptionProviders: readonly string[];
}

/**
 * What `GET /api/settings` returns. Secrets are masked everywhere in here; `env` and
 * `limits` let the page explain where a value came from and what it may be set to.
 */
export interface AppSettingsSnapshot {
  /** Stored (raw) values per section - secrets are masked, never sent in full. */
  stored: Partial<Record<AppSettingsSection, unknown>>;
  effective: AppSettings;
  sources: SettingsSources;
  /** Sections the user has actually saved something for. */
  configured: AppSettingsSection[];
  /** Stored values a running worker only picks up again after it is restarted. */
  restartRequired: string[];
  env: Record<string, EnvHint>;
  limits: SettingsLimits;
}

/**
 * Allowed values of the AI's enum fields, exactly as the viral_detection prompt
 * schema lists them. lib/viral-response.ts rejects any other value.
 */
export const RETENTION_STRENGTHS = [
  "Weak",
  "Medium",
  "Strong",
  "Extreme",
] as const;
export type RetentionStrength = (typeof RETENTION_STRENGTHS)[number];

export const SAFETY_RISKS = ["Low", "Medium", "High"] as const;
export type SafetyRisk = (typeof SAFETY_RISKS)[number];

export const PSYCHOLOGICAL_TRIGGERS = [
  "Curiosity",
  "Anger",
  "Inspiration",
  "Shock",
  "Validation",
  "Fear",
  "Controversy",
  "Humor",
] as const;
export type PsychologicalTrigger = (typeof PSYCHOLOGICAL_TRIGGERS)[number];

export const RISKY_WORD_ACTIONS = [
  "censor",
  "replace",
  "mute",
  "remove",
] as const;
export type RiskyWordAction = (typeof RISKY_WORD_ACTIONS)[number];

/**
 * One clip exactly as the viral_detection prompt's JSON schema returns it:
 * `{ "clips": [ViralClip, ...] }`. Same field names, timestamps still strings.
 * lib/viral-response.ts validates it, the detect route stores it unchanged on
 * the clip record (`aiAnalysis`), and the dashboard and the worker read it
 * from there - there is no second copy of this data.
 */
export interface ViralClip {
  /** 1 = most viral. Renumbered 1, 2, 3... after overlapping clips are dropped. */
  rank: number;
  /** What the AI claimed; the window actually rendered is `ClipRecord.start`/`end`. */
  timestamp: { start: string; end: string };
  duration: { minutes: number; seconds: number; total_seconds: number };
  why_this_will_go_viral: string;
  hook_line_analysis: {
    hook_line: string;
    hook_timestamp: { start: string; end: string };
    /**
     * Where the hook interval came from: `transcript` is the hook line located in
     * the transcript's own word timings (the preferred source), `viral` the
     * interval viral detection returned, `picker` the fallback LLM call.
     */
    hook_moment_source?: "transcript" | "viral" | "picker" | "manual";
    why_it_works: string;
    /** Stored only - the renderer always prepends the hook intro when hook text is on. */
    place_before_clip: boolean;
  };
  retention_analysis: {
    curiosity_first_3_seconds: string;
    payoff_location: string;
    open_loop: boolean;
    likely_to_watch_till_end: boolean;
    predicted_retention: RetentionStrength;
  };
  psychological_trigger: {
    dominant_trigger: PsychologicalTrigger;
    explanation: string;
  };
  safety_analysis: {
    risk_level: SafetyRisk;
    monetization_risk: string;
    reused_content_risk: string;
    algorithm_suppression_risk: string;
    ineligible_for_fyf_risk: string;
    risky_words: {
      word_or_phrase: string;
      action: RiskyWordAction;
      safer_replacement: string;
    }[];
  };
  viral_packaging: {
    hook_text_on_video: string;
    video_title: string;
    cta_text: string;
    hashtags: string[];
    platform_safe: boolean;
    eligibility_or_reach_concerns: string;
    words_to_change: string[];
  };
  /** Each 0-10. */
  scores: {
    viral_score: number;
    retention_score: number;
    controversy_score: number;
    shareability_score: number;
  };
}

/** A validated AI clip with its numeric render window (seconds), ready to become a ClipRecord. */
export interface ViralSegment {
  start: number;
  end: number;
  clip: ViralClip;
}

export interface CropWindow {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CameraDebugTrackPoint {
  t: number;
  cx: number;
  cy: number;
  w: number;
  h?: number;
  personHold?: boolean;
}

export interface CameraDebugTrack {
  id: number;
  points: CameraDebugTrackPoint[];
  avgW: number;
  maxW: number;
  visibleTime: number;
}

export interface CameraDebugSpeakerSegment {
  trackId: number | null;
  t0: number;
  t1: number;
}

export interface CameraDebugMove {
  t: number;
  duration: number;
  x: number;
  y: number;
}

export interface CameraDebugCut {
  t: number;
  x: number;
  y: number;
}

export interface CameraDebugZoomMove {
  t: number;
  duration: number;
  zoom: number;
}

export interface CameraDebugData {
  srcW: number;
  srcH: number;
  cropW: number;
  cropH: number;
  faceAnchorY?: number;
  zoom?: { start: number; moves: CameraDebugZoomMove[] };
  hookDuration: number;
  hookStart: number;
  tracks: CameraDebugTrack[];
  speakerSegments: CameraDebugSpeakerSegment[];
  shotCuts: number[];
  camera: {
    x0: number;
    y0: number;
    moves: CameraDebugMove[];
    cuts: CameraDebugCut[];
  };
  splitCells?: Array<{
    trackId: number;
    cellX: number;
    cellY: number;
    cellW: number;
    cellH: number;
    cropW: number;
    cropH: number;
    camera: {
      x0: number;
      y0: number;
      moves: CameraDebugMove[];
      cuts: CameraDebugCut[];
    };
  }>;
}

/**
 * How the 9:16 output frames a multi-person clip.
 * - `speaker-focus`: a single window that smoothly pans to whoever is talking.
 * - `split-screen`: an adaptive 2/3/4-person grid that keeps everyone visible.
 */
export type ClipLayout = "speaker-focus" | "split-screen";

/** Visual styling for the hook intro overlay and the end-of-clip CTA overlay. */
export interface OverlayStylePreset {
  _id: string;
  kind: "hook" | "cta";
  name: string;
  description?: string;
  fontFamily: string;
  /** Overlay text size in composition pixels (1080x1920 canvas). */
  fontSize: number;
  fontWeight: "normal" | "bold" | "extra-bold" | "black";
  textColor: string;
  /** Card background behind the text (any CSS color, rgba or gradient). */
  backgroundColor: string;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  /** Flat cards omit the legacy elevation shadow. */
  surfaceStyle?: "flat" | "elevated";
  textTransform: "uppercase" | "none";
  /** Vertical position of the card, % from the TOP of the frame. */
  positionY: number;
  /** Gap from the caption block: above its top for hooks, below its bottom for CTAs. */
  captionOffsetPx?: number;
  animationStyle: "pop" | "fade" | "slide-up" | "typewriter" | "none";
  /** Hook only: small chip shown above the text ("Hook Intro"). */
  showBadge?: boolean;
  badgeText?: string;
  /** Optional theme-matched colors for the Hook chip; omitted styles retain the legacy red/white defaults. */
  badgeBackgroundColor?: string;
  badgeTextColor?: string;
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type CustomFontFormat = "ttf" | "otf" | "woff" | "woff2";

/** A locally uploaded font registry entry. Font bytes never leave the local app. */
export interface CustomFont {
  id: string;
  /** CSS family name chosen during upload (not an arbitrary CSS declaration). */
  family: string;
  weight: CaptionFontWeight;
  originalName: string;
  storageName: string;
  /** Absolute folder captured at upload time, so later folder changes do not orphan it. */
  directory: string;
  format: CustomFontFormat;
  mimeType: string;
  byteSize: number;
  createdAt: string;
}

/** Browser-safe source passed into the preview/Remotion composition. */
export interface RemotionCustomFontFace {
  family: string;
  weight: number;
  source: string;
  format?: CustomFontFormat;
}

export interface FilterPreset {
  id: string;
  name: string;
  description: string;
  ffmpegFilter: string; // e.g. "eq=saturation=1.3:contrast=1.1"
}

export type CaptionFontWeight = "normal" | "bold" | "extra-bold" | "black";
export type CaptionAnimationStyle =
  | "karaoke"
  | "word-pop"
  | "fade-in"
  | "static";

/** Theme-library caption animations available to presets (rendered by Remotion). */
export const CAPTION_THEME_NAMES = [
  "kinetic-01",
  "pull-quote",
  "customize-everything",
  "style-02-clean-style",
  "style-03-ready-to-post",
  "style-04-cinematic-reel",
  "style-05-minimalist-animations",
  "style-06-captions-starter-pack",
  "style-07-start-creating",
  "style-08-faster-presets",
  "style-09-glow-effect",
  "style-10-clean-text",
  "style-11-clean-text-animations",
  "style-12-money-highlight",
  "style-13-smooth-captions",
  "style-14-comment-plugs",
  "style-15-video-editing",
  "style-16-editing-style",
  "style-17-hook-anyone",
  "style-18-super-smooth",
  "style-19-drag-drop-presets",
] as const;

export type CaptionThemeName = (typeof CAPTION_THEME_NAMES)[number];

/** Optional per-visual-line overrides; missing fields inherit from CaptionPreset. */
export interface CaptionLineStyle {
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: CaptionFontWeight;
  textColor?: string;
  highlightColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  italic?: boolean;
  uppercase?: boolean;
  letterSpacing?: number;
  /** Maximum transcript words assigned to this visual line (clamped to 1..8). */
  maxWords?: number;
  animationStyle?: CaptionAnimationStyle;
  /** CSS/ASS line-height multiplier. */
  lineHeight?: number;
}

export interface CaptionPreset {
  _id: string;
  name: string;
  fontFamily: string;
  fontSize: number; // e.g. 48
  /** Global size multiplier applied to the whole caption block, 0-100%, default 70. */
  captionScale?: number;
  fontWeight: CaptionFontWeight;
  textColor: string; // hex or rgb
  highlightColor: string; // active word highlight hex or rgb
  strokeColor: string; // text outline stroke
  strokeWidth: number; // e.g. 2
  positionY: number; // percentage from bottom, e.g. 25
  /** Horizontal offset from center in percent of the frame (-30 left, 30 right). */
  positionX?: number;
  animationStyle: CaptionAnimationStyle;
  uppercase?: boolean;
  /** Optional rich multi-line styling. Omitted presets keep legacy one-line rendering. */
  lineStyles?: CaptionLineStyle[];
  /** Gap between rich visual lines in composition pixels. */
  lineGap?: number;
  /** Horizontal alignment for rich line blocks. */
  lineAlignment?: "left" | "center" | "right";
  /** One of the Remotion caption themes; theme selection is the only shipped preset mode. */
  captionTheme?: CaptionThemeName;
  /**
   * Opt-in only: apply the selected caption theme's colors to Hook and CTA
   * cards. It changes only their background, border, and text colors; font,
   * geometry, animation, badge and content stay owned by the style preset.
   */
  themeColorOverride?: boolean;
  /** @deprecated Phase-2/older records may contain this; it is ignored. */
  matchOverlayTheme?: boolean;
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PromptTemplate {
  _id: string;
  type: "viral_detection" | "hook_generation" | "cta_generation";
  name: string;
  description: string;
  systemPrompt: string;
  template: string; // Prompt text containing handlebars/variables like {{transcript}}
  updatedAt: string;
}

/**
 * A reusable on-screen text preset: either an intro HOOK line or an end CTA.
 * Stored in SQLite (table `text_presets`) and editable in the app - the
 * clip card offers them as quick-fill options next to the hook/CTA inputs.
 */
export interface TextPreset {
  _id: string;
  kind: "hook" | "cta";
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClipRecord {
  _id: string;
  videoId: string;
  videoTitle?: string;
  start: number; // start time in original video
  end: number; // end time in original video
  /** 0 disables the hook intro; positive enables it. A valid AI hook timestamp supplies its exact duration. */
  hookDuration: number;
  hookText: string; // short punchy text overlay during hook intro
  ctaText?: string; // short CTA text shown near the end of the clip
  ctaDuration?: number; // duration of CTA overlay in seconds
  filterPreset: string; // filter preset id
  captionPresetId?: string;
  captionPreset?: CaptionPreset;
  /**
   * Output framing mode:
   * - `speaker-focus`: the 9:16 window follows the active speaker.
   * - `split-screen`: everyone relevant is shown in an adaptive grid (2/3/4).
   */
  layout?: ClipLayout;
  /**
   * Set by the worker when the render did NOT use the requested layout (e.g. a
   * split screen was asked for but only one person could be found, so a single
   * speaker window was rendered). Empty/absent when the layout was applied.
   */
  layoutNote?: string;
  /** Overlay STYLE presets (font/colors/animation) chosen per clip. */
  hookStylePresetId?: string;
  ctaStylePresetId?: string;
  cropData?: CropWindow;
  /** Opt-in preview diagnostics: source-space face tracks and active-speaker timeline. */
  cameraDebug?: CameraDebugData;
  /**
   * Everything the AI said about this clip (score, rank, title, hook line,
   * retention, safety, packaging...). The single copy: the card, the analysis
   * panel and the worker (hook moment, output file name) all read it from here.
   * Absent on clips created before the new AI schema.
   */
  aiAnalysis?: ViralClip;
  /**
   * The stored B-roll plan (`clips.broll_json`): images, timing and attribution.
   * Written only by the `broll` job; the render reads it and never re-fetches.
   */
  broll?: BrollPlan;
  /** Progress of the B-roll step, kept separate from the render status. */
  brollStatus?: "pending" | "running" | "done" | "failed";
  brollError?: string;
  // relative path to output mp4, e.g. /generated-clips/001_my_recording/<clip title>.mp4
  outputPath?: string;
  outputFileSize?: number; // bytes, 0/undefined means the render did not produce a usable file
  outputFps?: number; // fps actually used for the render
  status: "pending" | "processing" | "done" | "failed";
  progress?: number; // 0-100
  error?: string;
  /** True once the user asked to stop a running render; the worker honours it. */
  cancelling?: boolean;
  /**
   * Durable per-clip cancellation fence. Automatic hand-offs must not requeue a
   * clip after its current work was cancelled; an explicit manual render/B-roll
   * request clears this flag inside the enqueue transaction.
   */
  workCancelled?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface JobData {
  clipId: string;
  videoId: string;
  /** Packaging title snapshot applied atomically with the render request. */
  packagingTitle?: string;
  start: number;
  end: number;
  /** 0 disables the hook intro; positive enables it (AI timestamps determine the duration when valid). */
  hookDuration: number;
  hookText?: string;
  ctaText?: string;
  ctaDuration?: number;
  filterPreset: string;
  captionPresetId: string;
  /** Framing mode for the 9:16 output (default `speaker-focus`). */
  layout?: ClipLayout;
  /** Overlay STYLE presets (font/colors/animation) chosen per clip. */
  hookStylePresetId?: string;
  ctaStylePresetId?: string;
}

/**
 * Queued by the upload/transcript API routes and consumed by the worker, so a
 * dev-server reload can no longer orphan an in-flight transcription.
 */
export interface TranscriptionJobData {
  videoId: string;
  filePath: string;
  /** Set when the user pressed "Transcribe again" on the dashboard. */
  retry?: boolean;
}

/**
 * Queued viral-segment detection. The detection options are read from the video
 * record rather than the payload, so a retry after an app reload still uses the
 * settings the upload was started with.
 */
export interface ViralDetectionJobData {
  videoId: string;
  /** Render every clip the run creates with the default configuration. */
  autoRender?: boolean;
  /** Set when the user re-ran detection by hand. */
  retry?: boolean;
}

/**
 * Queued B-roll planning for ONE clip: entity/keyword extraction, provider fetch,
 * face-aware crop and scheduling, written to
 * `clips.broll_json`. A queue row (not an inline promise) so a worker restart
 * resumes it, and so a single clip can be re-run without touching the others.
 */
export interface BrollJobData {
  clipId: string;
  videoId: string;
  /** Why the job was queued; carried into the stored plan. */
  trigger?: "auto" | "manual" | "recovered";
}
