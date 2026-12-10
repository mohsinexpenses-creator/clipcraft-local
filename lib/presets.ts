import {
  FilterPreset,
  CaptionPreset,
  OverlayStylePreset,
  PromptTemplate,
} from "./types";
import { CAPTION_THEME_CATALOG } from "./caption-theme-styles";

export const DEFAULT_FILTER_PRESETS: FilterPreset[] = [
  {
    id: "none",
    name: "Original",
    description: "No color filtering applied",
    ffmpegFilter: "null",
  },
  {
    id: "vibrant",
    name: "Vibrant Boost",
    description: "Boosts saturation and contrast for pop",
    ffmpegFilter: "eq=saturation=1.35:contrast=1.08:brightness=0.02",
  },
  {
    id: "warm",
    name: "Warm Sunset",
    description: "Warm golden tones with enhanced contrast",
    ffmpegFilter:
      "eq=saturation=1.2:contrast=1.05,colorbalance=rs=0.1:gs=0.05:bs=-0.1",
  },
  {
    id: "cinematic",
    name: "Cinematic Mood",
    description: "Rich contrast with slightly muted filmic saturation",
    ffmpegFilter:
      "eq=saturation=0.88:contrast=1.25,colorbalance=rs=-0.05:gs=0.02:bs=0.1",
  },
  {
    id: "cool",
    name: "Crisp Cool",
    description: "Clean cool tones with vibrant pop",
    ffmpegFilter:
      "eq=saturation=1.15:contrast=1.1,colorbalance=rs=-0.1:bs=0.15",
  },
  {
    id: "dramatic",
    name: "High Impact",
    description: "High contrast punch for maximum eye-catch",
    ffmpegFilter: "eq=contrast=1.35:saturation=1.1:brightness=-0.02",
  },
];

const THEME_CAPTION_PRESETS: CaptionPreset[] = CAPTION_THEME_CATALOG.filter(
  (theme) => theme.id !== "kinetic-01",
).map((theme) => ({
  _id: `caption-theme-${theme.id}`,
  name: theme.label,
  fontFamily: "Poppins, Arial, sans-serif",
  fontSize: theme.defaultFontSize,
  captionScale: 100,
  fontWeight: "black",
  textColor: theme.captionPrimaryColor,
  highlightColor: theme.captionAccentColor,
  strokeColor: "#000000",
  strokeWidth: 4,
  positionY: 28,
  animationStyle: "word-pop",
  uppercase: true,
  lineStyles: [
    {
      maxWords: theme.maxWords,
      fontFamily: "Poppins, Arial, sans-serif",
      fontSize: theme.defaultFontSize,
      fontWeight: "black",
      textColor: theme.captionPrimaryColor,
      highlightColor: theme.captionAccentColor,
      strokeColor: "#000000",
      strokeWidth: 4,
      uppercase: true,
      letterSpacing: 0,
      animationStyle: "word-pop",
      lineHeight: 1.1,
    },
  ],
  lineGap: 6,
  lineAlignment: "center",
  captionTheme: theme.id,
}));

/**
 * The shipped catalogue is theme-only: every built-in caption is one of the
 * Remotion caption themes, with Kinetic as the default entry.
 */
export const DEFAULT_CAPTION_PRESETS: CaptionPreset[] = [
  {
    _id: "caption-theme-kinetic-01",
    name: "Kinetic",
    fontFamily: "Poppins, Arial, sans-serif",
    fontSize: 64,
    captionScale: 100,
    fontWeight: "black",
    textColor: "#FFFFFF",
    highlightColor: "#FFD60A",
    strokeColor: "#000000",
    strokeWidth: 6,
    positionY: 28,
    animationStyle: "word-pop",
    uppercase: true,
    lineStyles: [
      {
        maxWords: 3,
        fontFamily: "Poppins, Arial, sans-serif",
        fontSize: 64,
        fontWeight: "black",
        textColor: "#FFFFFF",
        highlightColor: "#FFD60A",
        strokeColor: "#000000",
        strokeWidth: 6,
        uppercase: true,
        letterSpacing: 0,
        animationStyle: "word-pop",
        lineHeight: 1.1,
      },
    ],
    lineGap: 6,
    lineAlignment: "center",
    captionTheme: "kinetic-01",
      isDefault: true,
  },
  ...THEME_CAPTION_PRESETS,
];

/**
 * Modern overlay styles for the intro hook and end CTA. Dark glass cards,
 * solid accent blocks, and pills with restrained borders instead of heavy chrome.
 */
export const DEFAULT_OVERLAY_STYLE_PRESETS: OverlayStylePreset[] = [
  // Flat is intentionally the fresh-install default. `seedDefaults` only
  // promotes it when a kind has no existing default, so existing user-selected
  // Signal Stamp/Afterglow rows remain untouched until they explicitly reset.
  {
    _id: "hook-flat",
    kind: "hook",
    name: "Flat",
    description: "A clean, low-elevation headline card with no badge",
    fontFamily: "Poppins, Arial, sans-serif",
    fontSize: 38,
    fontWeight: "black",
    textColor: "#000000",
    backgroundColor: "#FFFFFF",
    borderColor: "#000000",
    borderWidth: 4,
    borderRadius: 999,
    surfaceStyle: "elevated",
    textTransform: "uppercase",
    positionY: 28,
    captionOffsetPx: 48,
    animationStyle: "typewriter",
    showBadge: false,
    isDefault: true,
  },
  {
    _id: "cta-flat",
    kind: "cta",
    name: "Flat",
    description: "A clean, low-elevation closing card with no gradient",
    fontFamily: "Poppins, Arial, sans-serif",
    fontSize: 34,
    fontWeight: "black",
    textColor: "#111827",
    backgroundColor: "#FFFFFF",
    borderColor: "#000000",
    borderWidth: 4,
    borderRadius: 999,
    surfaceStyle: "elevated",
    textTransform: "uppercase",
    positionY: 74,
    captionOffsetPx: 44,
    animationStyle: "fade",
    isDefault: true,
  },
  {
    _id: "hook-signal-stamp",
    kind: "hook",
    name: "Signal Stamp",
    description: "A sharp editorial headline with a compact signal label",
    fontFamily: "'Arial Black', Impact, sans-serif",
    fontSize: 38,
    fontWeight: "black",
    textColor: "#F8F8F2",
    backgroundColor: "rgba(19, 27, 24, 0.96)",
    borderColor: "#D6F36A",
    borderWidth: 2,
    borderRadius: 8,
    textTransform: "uppercase",
    positionY: 28,
    captionOffsetPx: 48,
    animationStyle: "typewriter",
    showBadge: true,
    badgeText: "The Moment",
    badgeBackgroundColor: "#D6F36A",
    badgeTextColor: "#18211A",
    isDefault: false,
  },
  {
    _id: "hook-paper-cut",
    kind: "hook",
    name: "Paper Cut",
    description: "Warm paper panel with an ink-blue serif headline",
    fontFamily: "Georgia, 'Times New Roman', serif",
    fontSize: 36,
    fontWeight: "bold",
    textColor: "#142A3A",
    backgroundColor: "rgba(248, 243, 224, 0.97)",
    borderColor: "#E46E4B",
    borderWidth: 3,
    borderRadius: 4,
    textTransform: "none",
    positionY: 28,
    captionOffsetPx: 48,
    animationStyle: "slide-up",
    showBadge: false,
    isDefault: false,
  },
  {
    _id: "cta-afterglow",
    kind: "cta",
    name: "Afterglow",
    description: "Electric coral close with a crisp, high-contrast frame",
    fontFamily: "Montserrat, system-ui, sans-serif",
    fontSize: 34,
    fontWeight: "black",
    textColor: "#171C20",
    backgroundColor: "linear-gradient(110deg, #FF8A65, #FFD166)",
    borderColor: "#F6F2E9",
    borderWidth: 2,
    borderRadius: 10,
    textTransform: "uppercase",
    positionY: 74,
    captionOffsetPx: 44,
    animationStyle: "typewriter",
    isDefault: false,
  },
  {
    _id: "cta-blueprint",
    kind: "cta",
    name: "Blueprint",
    description: "Technical cyan rulework on a deep green-blue panel",
    fontFamily: "Rajdhani, sans-serif",
    fontSize: 36,
    fontWeight: "extra-bold",
    textColor: "#E5F7F2",
    backgroundColor: "rgba(17, 47, 57, 0.97)",
    borderColor: "#5ED9C2",
    borderWidth: 2,
    borderRadius: 6,
    textTransform: "uppercase",
    positionY: 74,
    captionOffsetPx: 44,
    animationStyle: "slide-up",
    isDefault: false,
  },
];

export const DEFAULT_PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    _id: "prompt-viral-detection",
    type: "viral_detection",
    name: "Viral Short Segments Detection",
    description:
      "Expert social-strategy prompt: ranks transcript moments by viral potential and returns full clip packaging (hook, CTA, title, hashtags, safety, scores) as JSON",
    systemPrompt:
      "You are an expert Social Media Strategist and professional Short-Form Content Clipper for platforms like TikTok, Instagram Reels, and YouTube Shorts. You deeply analyze entire video conversations and extract the TOP most viral moments that can be turned into short-form clips. You always follow every strict rule exactly, you never invent timestamps, and you always return strict, valid JSON.",
    template: `IMPORTANT STRICT RULES (MUST FOLLOW):

- Every selected clip MUST be between {{minClipDuration}}–{{maxClipDuration}} seconds long.
- NEVER create clips shorter than {{minClipDuration}} seconds.
- Follow all instructions exactly as written.
- Use ONLY timestamps directly supported by the transcript. Do not invent or estimate timestamps.
- Do not skip any required section.
- Do not give generic answers.
- Carefully verify timestamps before selecting clips.
- Start clips as close as possible to the emotional trigger or curiosity point. Remove unnecessary setup unless it increases retention.
- Prioritize clips that create immediate emotional tension within the first 1–3 seconds.
- Use relevant emojis throughout the response to improve readability, visual organization, and emotional understanding.
- DO NOT number clips based on the order they appear in the transcript.
- First analyze all possible viral moments, then rank them by highest viral potential.
- Clip #1 MUST be the MOST viral clip.
- Clip #2 MUST be the second most viral clip.
- Continue numbering strictly based on viral ranking, not transcript order.

When selecting clips, focus on:

- High Emotion: anger, excitement, intense laughter, tension, or sadness.
- Controversy / Hot Takes: strong opinions or statements that can trigger debate in the comments.
- Storytelling: engaging stories with a strong setup and payoff.
- High Value: powerful advice, insights, lessons, or mindset shifts.

For each clip, provide the information in the exact format below:

Clip #[Number]

Timestamp: [Exact Start Time – Exact End Time]
Clip Duration: [Total duration in minutes and seconds]

Why This Will Go Viral:
[Explain the psychology behind why viewers will keep watching, comment, and share it]

Carefully analyze the transcript using verified timestamps and select only highly viral moments. (Lock)

Do not create clips with overlapping timestamps. Every clip must have completely different timings. (Lock)

Now, for each clip, perform these tasks separately:

1. Hook Line Analysis

Carefully read the clip and identify the single strongest line that can be used as a cold open hook at the start of the edited video.

Also provide:

- Exact hook timestamp (start and end)
- Why this hook works psychologically
- Whether the hook should be placed before the actual clip starts for retention

(Lock)

2. Retention Analysis

For every clip, explain:

- What creates curiosity in the first 3 seconds
- Where the payoff happens
- Whether the clip has an "open loop"
- Whether the viewer is likely to watch till the end
- Predicted retention strength: Weak / Medium / Strong / Extreme

(Lock)

3. Psychological Trigger Analysis

Identify the dominant psychological trigger:

- Curiosity
- Anger
- Inspiration
- Shock
- Validation
- Fear
- Controversy
- Humor

Explain why this trigger increases engagement.

(Lock)

4. TikTok / Shorts Safety & Eligibility Analysis

Carefully analyze the clip, including:

- Spoken words
- Captions/subtitles shown on screen
- Potential policy-sensitive wording

Check whether:

- The clip could become "Ineligible For You Feed"
- Any words may reduce reach, monetization, or distribution
- Any wording could trigger moderation or disqualification
- Check for monetization risk, reused-content risk, and algorithm suppression risk

Clearly mention:

- Risk Level: Low / Medium / High
- Exact risky words or phrases
- Which words should be censored, replaced, muted, or removed from captions/voice
- NEVER use hidden/censored references like "f-word", "s-word", "n-word", etc.
- Always write the exact risky word or phrase clearly so there is no confusion.
- If needed, also provide a safer replacement version beside it.

Mention this separately for every clip. (Lock)

5. Viral Packaging

After analyzing the clip, provide:

A. Hook Text On Video
A highly engaging text line for the first seconds of the video that makes viewers stop scrolling.

B. Video Title
A curiosity-driven, high-retention title optimized for TikTok/Reels/Shorts.

[Catchy and engaging title]

C. CTA Text (End Screen)
A short CTA text for the end of the clip that encourages comments, arguments, or engagement. Slightly controversial/questionable CTAs are preferred if they remain platform-safe.

D. Hashtags:
[3–5 highly relevant viral potential hashtags]

Also mention separately:

- Whether the wording is fully platform-safe
- Whether any text could affect eligibility or reach
- Any words that should be changed in captions or voiceover

(Lock)

6. Viral Scoring System

For every clip, provide:

- Viral Score: /10
- Retention Score: /10
- Controversy Score: /10
- Shareability Score: /10

(Lock)

Rank all clips based on viral potential, with the highest viral probability first.

For every clip, keep the same structure:

- Clip Number
- Timestamp
- Title
- Hook
- Viral Analysis
- Retention Analysis
- Psychological Trigger Analysis
- Safety Analysis
- Viral Packaging
- Viral Scores

Make the final output clean, highly organized, professional, and strictly follow every instruction above.

OUTPUT FORMAT (OVERRIDES ALL FORMATTING ABOVE):

Return ONLY a single valid JSON object. No markdown, no code fences, no explanations, no text before or after the JSON.

- All the sections, rules, and analysis above still apply in full. Only the output format changes: the "Clip #" text layout is replaced by the JSON schema below.
- Emojis are allowed ONLY inside string values.
- Use double quotes, escape internal quotes and newlines properly, and use no trailing commas.
- The "clips" array MUST be sorted by viral ranking (rank 1 = most viral), not by transcript order.
- Timestamps must be strings in the same format as the transcript (for example "125.5s"). Durations must be calculated from them.
- "rank", every "duration" value and the four "scores" are plain numbers (scores from 0 to 10, no "/10"). Every other value is a string, a boolean (true or false) or an array, exactly as in the schema.
- Where the schema lists options separated by "|" (predicted_retention, dominant_trigger, risk_level, action), output exactly ONE of those options, spelled exactly as shown - never the whole list.
- Never output null. Use "" or [] if something is not applicable.

JSON SCHEMA:
{
  "clips": [
    {
      "rank": 1,
      "timestamp": { "start": "", "end": "" },
      "duration": { "minutes": 0, "seconds": 0, "total_seconds": 0 },
      "why_this_will_go_viral": "",
      "hook_line_analysis": {
        "hook_line": "",
        "hook_timestamp": { "start": "", "end": "" },
        "why_it_works": "",
        "place_before_clip": true
      },
      "retention_analysis": {
        "curiosity_first_3_seconds": "",
        "payoff_location": "",
        "open_loop": true,
        "likely_to_watch_till_end": true,
        "predicted_retention": "Weak | Medium | Strong | Extreme"
      },
      "psychological_trigger": {
        "dominant_trigger": "Curiosity | Anger | Inspiration | Shock | Validation | Fear | Controversy | Humor",
        "explanation": ""
      },
      "safety_analysis": {
        "risk_level": "Low | Medium | High",
        "monetization_risk": "",
        "reused_content_risk": "",
        "algorithm_suppression_risk": "",
        "ineligible_for_fyf_risk": "",
        "risky_words": [
          { "word_or_phrase": "", "action": "censor | replace | mute | remove", "safer_replacement": "" }
        ]
      },
      "viral_packaging": {
        "hook_text_on_video": "",
        "video_title": "",
        "cta_text": "",
        "hashtags": ["", "", ""],
        "platform_safe": true,
        "eligibility_or_reach_concerns": "",
        "words_to_change": []
      },
      "scores": {
        "viral_score": 0,
        "retention_score": 0,
        "controversy_score": 0,
        "shareability_score": 0
      }
    }
  ]
}

The "clips" array must contain exactly {{clipCount}} items. Output the JSON object and nothing else.

TRANSCRIPT:
{{transcript}}`,
    updatedAt: new Date().toISOString(),
  },
];
