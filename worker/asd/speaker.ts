import { Track, TrackPoint, effectiveFaceMotion, isLikelyLiveTrack } from './tracker';
import {
  SwitchControlState,
  SwitchDecisionLog,
  SpeakerEvidence,
  SwitchControlSettings,
  createSwitchControl,
  decideSpeaker,
  mergeSpeakerSegments,
  resolveSwitchControlSettings,
} from './switch-control';

/**
 * Active-speaker decision: fuses several INDEPENDENT cues with the audio voice
 * envelope into a per-time "who is speaking" timeline. This is the layer that
 * decides WHO the 9:16 frame follows; `./tracker` only keeps stable person ids.
 *
 * Cues (multi-method on purpose - a handheld mic, mask or hand can cover the
 * mouth and kill any single visual cue):
 *   - **voice-gated motion** (the strongest speaker-specific cue): motion that
 *     happens WHILE the shared audio is loud. The speaker's face moves in
 *     lockstep with their own speech, so their voice-gated motion is high and
 *     reactive; a non-speaker's random gestures land at uncorrelated times and
 *     their voice-gated motion stays low. It is a sum of products (not Pearson
 *     correlation), so it is stable even on the few samples a 0.6 s window
 *     holds at 4-8 fps - where raw correlation is essentially noise.
 *   - audio↔motion correlation (Pearson) - a secondary confirmation cue;
 *   - motion energy of the face region vs the other faces;
 *   - mouth-opening variance (only when a landmark cue exists - YuNet has no
 *     mouth landmarks, so this simply contributes 0 there);
 *   - prominence (face size) and continuity (incumbent keeps the frame).
 *
 * When mouths are covered the correlation and mouth terms flatten toward 0 and
 * the worst-case cues (continuity, prominence, voice-gated motion) decide -
 * which is exactly the desired behaviour. When audio is missing/unvoiced the
 * weights shift to the visual-only mix.
 *
 * Hysteresis + a minimum hold stop two people's scores from trading the label
 * back and forth on borderline windows. One REACTIVE override breaks that
 * stickiness exactly when it must: when the incumbent has clearly stopped
 * moving with the audio and the challenger is clearly moving with it, the
 * label flips on the next held window instead of waiting for the score margin
 * that prominence/continuity biases can eat up (the "frame lingers on the
 * non-speaker after a turn change" bug).
 */

export interface SpeakerSegment {
  /** Clip-relative seconds. */
  t0: number;
  t1: number;
  /** The person who is speaking, or null when no face is on screen. */
  trackId: number | null;
}

export interface SpeakerTimelineInput {
  /** Clip duration in seconds. */
  duration: number;
  /**
   * Source shot cuts (clip-relative seconds). When supplied, the timeline never
   * carries a speaker label across one: the audio says "someone is talking" but a
   * cut changes who is ON SCREEN, so a stale label would make the camera hold a
   * position from the previous camera angle. Default: none.
   */
  shotCuts?: number[];
  /** Sampling fps of `voice` and of the track points. */
  fps: number;
  /** Per-sample-frame voice energy 0..1 (length ≈ duration*fps). */
  voice: number[];
  /** All tracked people (points carry per-frame motion and optional mouthOpen). */
  tracks: Track[];
  /** Source frame width (for normalising face size). */
  frameWidth: number;
  /**
   * Per-analysis-frame motion of the WHOLE scene 0..1 (the sampled frames' own
   * frame-to-frame change). Used only for sightings that came from a person box
   * while the face was lost: those carry no face pixels, so "did this person move
   * with the audio" has to fall back to audio + how much the scene itself moved.
   */
  sceneMotion?: number[];
  /**
   * Optional audio-visual referee for the windows these cues cannot settle (see
   * ./lr-asd and ./index). Omitted = the historical behaviour, exactly.
   */
  referee?: SpeakerReferee;
  /**
   * Switch-stability knobs (see ./switch-control): how long a challenger must
   * lead before the frame moves, and how strongly it must lead while the
   * incumbent is still on screen. Omitted = the documented defaults, which are
   * the behaviour every render uses unless an env flag overrides them.
   */
  switchControl?: Partial<SwitchControlSettings>;
  /**
   * Minimum time the frame stays on a speaker after a confirmed switch. Kept a
   * separate knob from the raw decision cadence so a very short genuine turn can
   * still be framed without enabling per-window flicker.
   */
  minHoldSeconds?: number;
}

/** One window the cheap cues could not settle - the LR-ASD model's job. */
export interface AmbiguousWindow {
  /** Clip-relative window start/end (the decision window, not the step). */
  t0: number;
  t1: number;
  /** The people in contention (at most two), best cheap score first. */
  trackIds: number[];
  /** Why the window is ambiguous (logged once per clip). */
  reason:
    | 'top-two-close'
    | 'cues-disagree'
    | 'confirmed-speaker-switch'
    | 'initial-speaker-selection'
    | 'no-qualified-candidates';
}

const UNQUALIFIED_LR_ASD_WINDOW_SECONDS = 2.5;
const MIN_UNQUALIFIED_LR_ASD_LIKELIHOOD = 0.6;
const MIN_UNQUALIFIED_LR_ASD_LEAD = 0.25;

function noQualifiedSpeakerWindow(
  t: number,
  shotStart: number,
  shotEnd: number,
  candidates: Candidate[],
): AmbiguousWindow {
  const bucketStart =
    shotStart +
    Math.floor((t - shotStart) / UNQUALIFIED_LR_ASD_WINDOW_SECONDS) *
      UNQUALIFIED_LR_ASD_WINDOW_SECONDS;
  const start = Math.max(shotStart, bucketStart);
  const end = Math.min(shotEnd, start + UNQUALIFIED_LR_ASD_WINDOW_SECONDS);
  return {
    t0: Number(start.toFixed(3)),
    t1: Number(end.toFixed(3)),
    trackIds: [...candidates]
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map((candidate) => candidate.trackId),
    reason: 'no-qualified-candidates',
  };
}

/**
 * Optional audio-visual referee for ambiguous windows (see ./lr-asd). Supplied by
 * the caller with its own cost budget; the fusion asks for a verdict only when it
 * genuinely cannot decide.
 *
 * `likelihood(trackId)` returns 0..1 (1 = that person is speaking), or null when
 * the verdict is unavailable (model missing, budget spent, no audio).
 */
export interface SpeakerReferee {
  /**
   * Per-window likelihood lookup: trackId -> 0..1 (1 = definitely speaking).
   *
   * SYNCHRONOUS on purpose. The timeline must stay a pure, deterministic function
   * of its inputs: the caller that owns the (slow, async) model runs is
   * responsible for producing these verdicts before the timeline is built. A
   * referee that has nothing to say returns null and the window behaves exactly
   * as it did before.
   */
  judge: (window: AmbiguousWindow) => Map<number, number> | null;
  /** True when the caller already scored this exact window in its budget. */
  hasVerdict?: (window: AmbiguousWindow) => boolean;
  /** Weight of the verdict inside a window's score (0..0.5, default 0.25). */
  weight?: number;
}

export interface SpeakerTimelineResult {
  /** Merged runs of (time, active speaker). */
  segments: SpeakerSegment[];
  /** How many distinct people ever became the active speaker. */
  speakerCount: number;
  /** Windows handed to the audio-visual referee, in order. */
  ambiguousWindows: AmbiguousWindow[];
  /**
   * Every confirmed switch with its reason, plus how many windows were held back
   * by uncertainty or by the confirmation period. This is what `[SPEAKER]` prints:
   * a render can then answer "why did the camera move here?" for every move.
   */
  decisions: SwitchDecisionLog;
  /** Windows the fusion evaluated (decision opportunities, not frames). */
  windows: number;
}

/** Windows shorter than this are merged, longer ones split, in the decision. */
const WINDOW_SECONDS = 0.3;
const STEP_SECONDS = 0.1;
const INITIAL_SPEAKER_AUDIT_SECONDS = 3;
/** A window is "voiced" when the mean voice energy is at least this. */
const VOICE_THRESHOLD = 0.18;
/**
 * Voice level below which motion does NOT count as "while talking" for the
 * voice-gated motion cue (speech sits well above this after normalisation).
 */
const VOICE_GATE = 0.15;
/**
 * Once a speaker is chosen, the frame stays on them for at least this long - the
 * shortest genuine conversational turn the camera will follow. The real
 * anti-flicker gate is the switch CONFIRMATION period (./switch-control); this
 * only stops a single blip from being framed as a turn of its own.
 */
const MIN_HOLD_SECONDS = 0.8;
/**
 * Mean face motion below which a face is not even eligible for the frame (a
 * portrait, a poster, a completely still listener). Matches the scale
 * `isLikelyLiveTrack` uses for "this face really moved".
 */
const MIN_QUALIFYING_MOTION = 0.012;
/**
 * Score ratio between the top two people that counts as a CLEAR lead. Below it
 * the window is reported as uncertain and the frame stays where it is - the
 * cheap cues cannot honestly separate the two.
 */
const CONFIDENT_LEAD_RATIO = 1.15;
/** Mouth-opening std-dev that counts as "clearly articulating". */
const MOUTH_STD_SPEAKING = 0.05;
/** Face width (fraction of frame width) that counts as "maximally prominent". */
const PROMINENT_FACE_FRACTION = 0.28;
/**
 * Weight of the scene-motion proxy for a person-box sighting (face lost). Half of
 * a measured face motion: a body box moving proves the person moved, but says
 * nothing about their lips, so it must never outweigh a face we can actually see.
 */
const PERSON_HOLD_MOTION_WEIGHT = 0.5;
/**
 * The top two cheap scores are "close" when they are within this ratio - the
 * region where prominence/continuity quirks, not evidence, decide the winner.
 */
const AMBIGUOUS_SCORE_RATIO = 1.18;
/**
 * ...or when the audio+visual cues disagree: the leader is much bigger/more
 * continuous but the challenger has clearly MORE voice-gated motion.
 */
const DISAGREE_MOTION_GAP = 0.2;
/**
 * Default weight of the LR-ASD verdict in an ambiguous window's score. It is a
 * tie-breaker, not a replacement: the cheap cues keep 3/4 of the decision, so a
 * model that is wrong on an unusual framing cannot flip a clear case.
 */
const DEFAULT_REFEREE_WEIGHT = 0.25;

interface Candidate {
  trackId: number;
  score: number;
  /** Mean motion energy, normalised 0..1 ACROSS the people on screen this window. */
  motion: number;
  /** Absolute mean face motion (not normalised) - the "did this face move at all" test. */
  meanMotion: number;
  /** Voice-gated motion, normalised 0..1 across the candidates of this window. */
  vm: number;
  /** Absolute voice-gated motion before candidate normalisation. */
  rawVm: number;
  prominence: number;
  corr: number;
  mouth: number;
}

/**
 * Std-dev of a track's mouthOpen within a sample range, or null when the track
 * has no landmark cue (caller falls back to the motion/audio cues only).
 */
function mouthStd(track: Track, i0: number, i1: number, fps: number): number | null {
  const t0 = i0 / fps;
  const t1 = (i1 + 1) / fps;
  const values: number[] = [];
  for (const p of track.points) {
    if (p.t >= t0 && p.t <= t1 && p.mouthOpen !== null) values.push(p.mouthOpen);
  }
  if (values.length < 3) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Motion evidence for one point: the measured (background-relative) face motion,
 * or - for a sighting that came from a person box while the face was lost - a
 * damped share of the scene's own motion. Null when there is neither, so the
 * point contributes nothing at all (exactly as before).
 */
function motionEvidence(
  point: TrackPoint,
  fps: number,
  sceneMotion?: number[],
): number | null {
  const measured = effectiveFaceMotion(point);
  if (measured !== null) return measured;
  if (!point.personHold) return null;
  if (!sceneMotion || sceneMotion.length === 0) return null;
  const index = Math.max(
    0,
    Math.min(sceneMotion.length - 1, Math.round(point.t * fps)),
  );
  const value = sceneMotion[index];
  if (!Number.isFinite(value)) return null;
  return Math.max(0, value) * PERSON_HOLD_MOTION_WEIGHT;
}

function meanFaceWidth(track: Track, i0: number, i1: number, fps: number): number | null {
  const t0 = i0 / fps;
  const t1 = (i1 + 1) / fps;
  let sum = 0;
  let n = 0;
  for (const p of track.points) {
    if (p.t >= t0 && p.t <= t1) {
      sum += p.w;
      n += 1;
    }
  }
  return n > 0 ? sum / n : null;
}

/**
 * Voice-GATED motion of a track within a sample range: the sum of motion
 * weighted by how loud the voice is at that instant (below `VOICE_GATE` it
 * contributes 0). This is the cue that actually separates speakers: it is high
 * when a face articulates in step with the shared audio, and stays near zero
 * for a silent face no matter how big it is. Sum-of-products on purpose -
 * robust where Pearson correlation on 3-7 samples is not.
 */
function voicedMotion(
  track: Track,
  i0: number,
  i1: number,
  fps: number,
  voice: number[],
  sceneMotion?: number[],
): number {
  const t0 = i0 / fps;
  const t1 = (i1 + 1) / fps;
  let sum = 0;
  for (const p of track.points) {
    // Background-relative motion: rigid content (a poster, a photo on the wall)
    // that only moved because the CAMERA moved contributes nothing here. A
    // person-box sighting falls back to audio + scene motion.
    const motion = motionEvidence(p, fps, sceneMotion);
    if (p.t < t0 || p.t > t1 || motion === null) continue;
    const frameIdx = Math.max(0, Math.min(voice.length - 1, Math.round(p.t * fps)));
    const v = voice[frameIdx] ?? 0;
    if (v > VOICE_GATE) sum += (v - VOICE_GATE) * motion;
  }
  return sum;
}

/**
 * Mean full-face motion of a track within a sample range, plus its Pearson
 * correlation with the voice envelope over the SAME frames (pairs where motion
 * is null are dropped). Returns { mean, corr } with corr clamped to >= 0.
 */
function motionCues(
  track: Track,
  i0: number,
  i1: number,
  fps: number,
  voice: number[],
  sceneMotion?: number[],
): { mean: number; corr: number } {
  const t0 = i0 / fps;
  const t1 = (i1 + 1) / fps;
  const motions: number[] = [];
  const voiceAt: number[] = [];
  for (const p of track.points) {
    const motion = motionEvidence(p, fps, sceneMotion);
    if (p.t < t0 || p.t > t1 || motion === null) continue;
    motions.push(motion);
    const frameIdx = Math.max(0, Math.min(voice.length - 1, Math.round(p.t * fps)));
    voiceAt.push(voice[frameIdx] ?? 0);
  }
  if (motions.length === 0) return { mean: 0, corr: 0 };
  const mean = motions.reduce((a, b) => a + b, 0) / motions.length;

  if (motions.length < 3) return { mean, corr: 0 };
  const mMean = mean;
  const vMean = voiceAt.reduce((a, b) => a + b, 0) / voiceAt.length;
  let cov = 0;
  let mVar = 0;
  let vVar = 0;
  for (let i = 0; i < motions.length; i += 1) {
    const dm = motions[i] - mMean;
    const dv = voiceAt[i] - vMean;
    cov += dm * dv;
    mVar += dm * dm;
    vVar += dv * dv;
  }
  if (mVar <= 1e-9 || vVar <= 1e-9) return { mean, corr: 0 };
  return { mean, corr: Math.max(0, cov / Math.sqrt(mVar * vVar)) };
}

export function buildSpeakerTimeline(input: SpeakerTimelineInput): SpeakerTimelineResult {
  const { duration, fps, voice, tracks, frameWidth, sceneMotion } = input;
  const cuts = [...(input.shotCuts ?? [])]
    .filter((cut) => Number.isFinite(cut) && cut > 1e-6 && cut < duration - 1e-6)
    .sort((a, b) => a - b);
  const visibleTracks = tracks.filter((track) => track.points.length > 0);

  const frameCount = voice.length;
  const segments: SpeakerSegment[] = [];
  // Holder object: `current` is reassigned inside the `push` closure, and
  // TypeScript's flow analysis would otherwise narrow the outer `current` to
  // its initial `null` forever.
  const state: { current: SpeakerSegment | null } = { current: null };

  const push = (t0: number, t1: number, trackId: number | null) => {
    const cur = state.current;
    if (cur && cur.trackId === trackId && Math.abs(cur.t1 - t0) < 1e-6) {
      cur.t1 = t1; // merge with the previous run
    } else {
      state.current = { t0, t1, trackId };
      segments.push(state.current);
    }
  };

  const ambiguousWindows: AmbiguousWindow[] = [];
  let initialModelWinner: { trackId: number; until: number } | null = null;
  let windowsEvaluated = 0;
  // The switch controller owns "may the frame move to somebody else, and when".
  // It is stateful across windows on purpose: that is what turns a stream of
  // per-window scores into a stable speaker choice.
  const switchSettings = {
    ...resolveSwitchControlSettings({}),
    ...(input.switchControl ?? {}),
  };
  const minHold = Math.max(
    MIN_HOLD_SECONDS,
    input.minHoldSeconds ?? MIN_HOLD_SECONDS,
  );
  const switchController: SwitchControlState = createSwitchControl();
  const emptyDecisions = switchController.log;

  if (visibleTracks.length === 0) {
    return {
      segments: duration > 0 ? [{ t0: 0, t1: duration, trackId: null }] : [],
      speakerCount: 0,
      ambiguousWindows,
      decisions: emptyDecisions,
      windows: 0,
    };
  }

  for (let i0 = 0; i0 < frameCount; i0 += Math.max(1, Math.round(STEP_SECONDS * fps))) {
    const i1 = Math.min(frameCount, i0 + Math.max(1, Math.round(WINDOW_SECONDS * fps)));
    const t0 = i0 / fps;
    const t1 = Math.min(duration, i1 / fps);
    // Decision cadence: each window OWNS the following STEP interval, so the
    // pushed runs tile the timeline exactly and merge into clean segments
    // (overlapping window spans would break both the merge and the hold timer).
    const nextT = Math.min(duration, (i0 + Math.max(1, Math.round(STEP_SECONDS * fps))) / fps);
    if (t1 <= t0 || nextT <= t0) break;

    const decisionMidpoint = (t0 + nextT) / 2;
    const shotStart = [...cuts].reverse().find((cut) => cut <= decisionMidpoint) ?? 0;
    const shotEnd = cuts.find((cut) => cut > decisionMidpoint) ?? duration;
    const contextStart = Math.max(shotStart, t0 - 1);
    const contextEnd = Math.min(shotEnd, t1 + 1);
    const contextI0 = Math.max(0, Math.floor(contextStart * fps));
    const contextI1 = Math.min(frameCount, Math.ceil(contextEnd * fps));

    // 1) Audio gate: is anyone talking in this window?
    let voiceSum = 0;
    for (let i = i0; i < i1; i += 1) voiceSum += voice[i] ?? 0;
    const voiced = voiceSum / Math.max(1, i1 - i0) >= VOICE_THRESHOLD;

    // 2) Multi-cue candidates: everyone on screen during (or just before/after)
    //    the window.
    const raw: Array<{ track: Track; vm: number; corr: number; mean: number; prominence: number; mouth: number }> = [];
    let maxMotion = 1e-6;
    let maxVm = 1e-9;
    for (const track of visibleTracks) {
      const width = meanFaceWidth(track, contextI0, contextI1, fps);
      if (width === null) continue;
      const prominence = Math.max(0, Math.min(1, width / (frameWidth * PROMINENT_FACE_FRACTION)));
      const mouthRaw = mouthStd(track, contextI0, contextI1, fps);
      const mouth = mouthRaw === null ? 0 : Math.max(0, Math.min(1, mouthRaw / MOUTH_STD_SPEAKING));
      const { mean, corr } = motionCues(track, contextI0, contextI1, fps, voice, sceneMotion);
      const vm = voicedMotion(track, contextI0, contextI1, fps, voice, sceneMotion);
      maxMotion = Math.max(maxMotion, mean);
      maxVm = Math.max(maxVm, vm);
      raw.push({ track, vm, corr, mean, prominence, mouth });
    }

    const candidates: Candidate[] = raw.map(({ track, vm, corr, mean, prominence, mouth }) => {
      const energy = Math.max(0, Math.min(1, mean / maxMotion));
      const vmNorm = maxVm > 1e-9 ? vm / maxVm : 0;
      const continuity = state.current && state.current.trackId === track.id ? 1 : 0;
      // Voiced: the voice-gated motion dominates - it is the only cue that
      // says "this face moved because the audio is loud". Unvoiced / no-audio:
      // nobody is talking, so size + continuity + plain motion carry the
      // decision (the covered-mic / masked / hand-covered-face case).
      const score = voiced
        ? 0.4 * vmNorm + 0.15 * corr + 0.15 * energy + 0.1 * prominence + 0.15 * continuity + 0.05 * mouth
        : 0.3 * continuity + 0.3 * prominence + 0.2 * energy + 0.15 * vmNorm + 0.05 * corr;
      return {
        trackId: track.id,
        score,
        motion: energy,
        meanMotion: mean,
        vm: vmNorm,
        rawVm: vm,
        prominence,
        corr,
        mouth,
      };
    });

    if (candidates.length === 0) {
      // Nobody on screen at all: no label can be justified. The camera holds the
      // last valid framing for its grace period and then falls back on its own.
      push(t0, nextT, null);
      continue;
    }

    let modelVerifiedCandidates: Array<{ trackId: number; score: number }> | null = null;
    if (input.referee?.hasVerdict && candidates.length >= 2) {
      const window = noQualifiedSpeakerWindow(
        decisionMidpoint,
        shotStart,
        shotEnd,
        candidates,
      );
      if (input.referee.hasVerdict(window)) {
        try {
          const verdict = input.referee.judge(window);
          const ranked = candidates
            .flatMap((candidate) => {
              const score = verdict?.get(candidate.trackId);
              return score !== undefined && Number.isFinite(score)
                ? [{ trackId: candidate.trackId, score }]
                : [];
            })
            .sort((a, b) => b.score - a.score);
          const leader = ranked[0];
          const runnerUp = ranked[1];
          if (
            leader &&
            runnerUp &&
            leader.score >= MIN_UNQUALIFIED_LR_ASD_LIKELIHOOD &&
            leader.score - runnerUp.score >= MIN_UNQUALIFIED_LR_ASD_LEAD
          ) {
            modelVerifiedCandidates = ranked;
          }
        } catch {
          modelVerifiedCandidates = null;
        }
      }
    }
    if (modelVerifiedCandidates) {
      const decision = decideSpeaker(
        switchController,
        {
          t: decisionMidpoint,
          duration: nextT - t0,
          voiced,
          confident: true,
          modelVerified: true,
          candidates: modelVerifiedCandidates,
        },
        switchSettings,
        minHold,
      );
      push(t0, nextT, decision.trackId);
      continue;
    }

    // QUALIFICATION - "is this person even eligible for the frame?" - is an
    // ABSOLUTE test of how much the face itself moved, on the same 0.012+ scale
    // the liveness check uses. It used to be tested on `rawVm` (voice-gated
    // motion, a SUM over samples) and on relative energy, so a person who moved
    // only slightly was rejected for summing to a small number - even when they
    // were the only face on screen, which left the frame with no speaker at all
    // and made the camera fall back on a generic position.
    //
    // Eligibility is a floor, not a competition: the RELATIVE comparison that
    // decides between people happens above, in the scores.
    const qualifiedCandidates = candidates.filter(
      (candidate) => candidate.meanMotion >= MIN_QUALIFYING_MOTION || candidate.mouth >= 0.35,
    );
    if (qualifiedCandidates.length === 0) {
      let modelResolved = false;
      let modelTrackId: number | null = null;
      if (voiced && candidates.length >= 2 && input.referee) {
        const window = noQualifiedSpeakerWindow(
          decisionMidpoint,
          shotStart,
          shotEnd,
          candidates,
        );
        try {
          const verdict = input.referee.judge(window);
          const ranked = candidates
            .flatMap((candidate) => {
              const score = verdict?.get(candidate.trackId);
              return score !== undefined && Number.isFinite(score)
                ? [{ trackId: candidate.trackId, score }]
                : [];
            })
            .sort((a, b) => b.score - a.score);
          const leader = ranked[0];
          const runnerUp = ranked[1];
          if (
            leader &&
            leader.score >= MIN_UNQUALIFIED_LR_ASD_LIKELIHOOD &&
            (!runnerUp || leader.score - runnerUp.score >= MIN_UNQUALIFIED_LR_ASD_LEAD)
          ) {
            const decision = decideSpeaker(
              switchController,
              {
                t: decisionMidpoint,
                duration: nextT - t0,
                voiced,
                confident: true,
                modelVerified: true,
                candidates: ranked,
              },
              switchSettings,
              minHold,
            );
            modelResolved = true;
            modelTrackId = decision.trackId;
          }
        } catch {
          // A failed referee preserves the conservative incumbent/unknown result.
        }
      }

      // Do not promote the least-weak background portrait simply because it
      // ranked first. Hold the incumbent ONLY while they are still visible - a
      // label for a face that is no longer in this shot is what makes the camera
      // keep an outdated position; otherwise the speaker is unknown.
      const incumbentVisible =
        state.current !== null &&
        candidates.some((candidate) => candidate.trackId === state.current!.trackId);
      const soleTrack =
        candidates.length === 1
          ? visibleTracks.find((track) => track.id === candidates[0].trackId)
          : undefined;
      const soleLiveCandidate = soleTrack && isLikelyLiveTrack(soleTrack)
        ? candidates[0].trackId
        : null;
      push(
        t0,
        nextT,
        modelResolved
          ? modelTrackId
          : incumbentVisible
            ? state.current!.trackId
            : soleLiveCandidate,
      );
      continue;
    }

    qualifiedCandidates.sort((a, b) => b.score - a.score);
    const runnerUp = qualifiedCandidates[1];
    if (input.referee && state.current === null && runnerUp) {
      const window: AmbiguousWindow = {
        t0: shotStart,
        t1: Math.min(shotEnd, shotStart + INITIAL_SPEAKER_AUDIT_SECONDS),
        trackIds: qualifiedCandidates.slice(0, 2).map((candidate) => candidate.trackId),
        reason: 'initial-speaker-selection',
      };
      let verdict: Map<number, number> | null = null;
      try {
        verdict = input.referee.judge(window) ?? null;
      } catch {
        verdict = null;
      }
      const firstLikelihood = verdict?.get(qualifiedCandidates[0].trackId);
      const secondLikelihood = verdict?.get(runnerUp.trackId);
      if (
        firstLikelihood !== undefined &&
        secondLikelihood !== undefined &&
        Number.isFinite(firstLikelihood) &&
        Number.isFinite(secondLikelihood) &&
        Math.abs(firstLikelihood - secondLikelihood) >= 0.25
      ) {
        const winner = firstLikelihood > secondLikelihood
          ? qualifiedCandidates[0]
          : runnerUp;
        const loser = winner === qualifiedCandidates[0]
          ? runnerUp
          : qualifiedCandidates[0];
        qualifiedCandidates.splice(0, 2, winner, loser);
        initialModelWinner = { trackId: winner.trackId, until: window.t1 };
        ambiguousWindows.push(window);
      }
    }
    const best = qualifiedCandidates[0];

    // 3) AMBIGUOUS WINDOWS. Two people qualify and the cheap cues cannot tell
    //    them apart: the scores are within a few percent, or the leader wins on
    //    size/continuity while the challenger clearly has more voice-gated
    //    motion. That is exactly where an audio-visual model helps, so the
    //    caller-supplied referee gets asked - and only there.
    if (input.referee && runnerUp) {
      const ratio = best.score / Math.max(1e-6, runnerUp.score);
      const topTwo = qualifiedCandidates.slice(0, 2);
      const disagreement =
        best.vm + DISAGREE_MOTION_GAP < runnerUp.vm && best.prominence > runnerUp.prominence;
      if (ratio <= AMBIGUOUS_SCORE_RATIO || disagreement) {
        const window: AmbiguousWindow = {
          t0,
          t1,
          trackIds: topTwo.map((candidate) => candidate.trackId),
          reason: ratio <= AMBIGUOUS_SCORE_RATIO ? 'top-two-close' : 'cues-disagree',
        };
        let verdict: Map<number, number> | null = null;
        try {
          verdict = input.referee.judge(window) ?? null;
        } catch {
          verdict = null; // a broken referee must never break the timeline
        }
        if (verdict && verdict.size > 0) {
          ambiguousWindows.push(window);
          const weight = Math.max(0, Math.min(0.5, input.referee.weight ?? DEFAULT_REFEREE_WEIGHT));
          const fused = topTwo.map((candidate) => {
            const likelihood = verdict!.get(candidate.trackId);
            return {
              ...candidate,
              score:
                likelihood === undefined || !Number.isFinite(likelihood)
                  ? candidate.score
                  : (1 - weight) * candidate.score + weight * likelihood,
            };
          });
          // Re-rank only within the contended pair: everybody else was already
          // behind both of them on the cheap cues.
          const order = fused[0].score >= fused[1].score ? fused : [fused[1], fused[0]];
          qualifiedCandidates.splice(0, 2, ...order);
        }
      }
    }
    if (initialModelWinner && (t0 + nextT) / 2 < initialModelWinner.until) {
      const preferredIndex = qualifiedCandidates.findIndex(
        (candidate) => candidate.trackId === initialModelWinner!.trackId,
      );
      if (preferredIndex > 0) {
        const [preferred] = qualifiedCandidates.splice(preferredIndex, 1);
        qualifiedCandidates.unshift(preferred);
      }
    }

    // 4) THE SWITCH CONTROLLER. Every window is a VOTE, not a verdict: the
    //    controller in ./switch-control needs continuous, convincing evidence
    //    before the frame moves to somebody else, and it protects a
    //    just-confirmed speaker from being snatched straight back. This is the
    //    layer that stops one loud window (a laugh, a chair, a head turn) from
    //    dragging the camera across the picture.
    const ordered = qualifiedCandidates.map((candidate) => ({
      trackId: candidate.trackId,
      score: candidate.score,
    }));
    const evidence: SpeakerEvidence = {
      t: (t0 + nextT) / 2,
      duration: nextT - t0,
      voiced,
      // "Confident" = the lead is clear of the noise floor the cheap cues
      // actually produce. A near-tie is reported as uncertainty, which keeps the
      // current framing instead of picking a winner at random.
      confident: isConfidentLead(ordered),
      candidates: ordered,
    };
    windowsEvaluated += 1;
    const decision = decideSpeaker(switchController, evidence, switchSettings, minHold);
    let finalTrackId = decision.trackId;

    // LR-ASD verifies an actual cheap speaker switch, even when the cheap lead
    // was decisive. This is deliberately separate from close-score ambiguity:
    // switches are rare and are the moments a wrong identity is most visible.
    const previousTrackId = state.current?.trackId ?? null;
    if (
      input.referee &&
      previousTrackId !== null &&
      finalTrackId !== null &&
      finalTrackId !== previousTrackId &&
      qualifiedCandidates.length >= 2
    ) {
      const topTwo = qualifiedCandidates.slice(0, 2);
      const window: AmbiguousWindow = {
        t0: Math.max(0, t0 - 0.5),
        t1: Math.min(duration, nextT + 0.5),
        trackIds: topTwo.map((candidate) => candidate.trackId),
        reason: 'confirmed-speaker-switch',
      };
      let verdict: Map<number, number> | null = null;
      try {
        verdict = input.referee.judge(window) ?? null;
      } catch {
        verdict = null;
      }
      ambiguousWindows.push(window);
      if (verdict && verdict.size > 0) {
        const previousLikelihood = verdict.get(previousTrackId);
        const switchedLikelihood = verdict.get(finalTrackId);
        if (
          previousLikelihood !== undefined &&
          switchedLikelihood !== undefined &&
          Number.isFinite(previousLikelihood) &&
          Number.isFinite(switchedLikelihood)
        ) {
          // Only let a genuinely stronger visual/audio verdict reject or accept
          // the cheap switch. A weak/uncertain model result preserves the cheap
          // timeline and prevents camera ping-pong.
          const spread = Math.abs(switchedLikelihood - previousLikelihood);
          if (spread >= 0.25) {
            finalTrackId =
              switchedLikelihood > previousLikelihood
                ? finalTrackId
                : previousTrackId;
          }
        }
      }
    }
    push(t0, nextT, finalTrackId);
  }

  // Make sure the timeline always spans the whole clip.
  if (segments.length > 0) {
    segments[0].t0 = 0;
    segments[segments.length - 1].t1 = duration;
  } else {
    segments.push({ t0: 0, t1: duration, trackId: null });
  }

  // Never carry a speaker label across a SOURCE SHOT CUT. The window that spans a
  // cut belongs to the shot it starts in; the next shot decides its own speaker
  // from its own, freshly-detected faces. This is what stops the camera (and the
  // speaker overlay) from holding an old angle's decision into a new angle.
  const clipped = cuts.length === 0 ? segments : splitSegmentsAtCuts(segments, cuts);

  const merged = mergeSpeakerSegments(clipped, cuts);
  const speakerIds = new Set(merged.map((s) => s.trackId).filter((id): id is number => id !== null));
  return {
    segments: merged,
    speakerCount: speakerIds.size,
    ambiguousWindows,
    decisions: switchController.log,
    windows: windowsEvaluated,
  };
}

/**
 * Is the leader clear enough of the runner-up to justify ANY decision at all?
 *
 * The cheap cues are noisy at 4-8 fps, so a 10 % score gap means nothing; a
 * clear lead is ~15 % or more. When this returns false the controller keeps the
 * current framing and records the window as uncertain - the alternative (picking
 * whoever happens to be 3 % ahead this instant) is what made the camera flicker.
 */
function isConfidentLead(candidates: Array<{ score: number }>): boolean {
  const [best, second] = candidates;
  if (!best) return false;
  if (!second) return true;
  return best.score >= second.score * CONFIDENT_LEAD_RATIO;
}

/** Split speaker runs on every cut, keeping the same label either side. */
function splitSegmentsAtCuts(
  segments: SpeakerSegment[],
  cuts: number[],
): SpeakerSegment[] {
  const output: SpeakerSegment[] = [];
  for (const segment of segments) {
    let from = segment.t0;
    for (const cut of cuts) {
      if (cut <= from + 1e-6) continue;
      if (cut >= segment.t1 - 1e-6) break;
      output.push({ t0: from, t1: cut, trackId: segment.trackId });
      from = cut;
    }
    if (segment.t1 - from > 1e-6) output.push({ t0: from, t1: segment.t1, trackId: segment.trackId });
  }
  return output;
}

/** Convenience: active speaker at an arbitrary clip-relative time. */
export function speakerAtTime(segments: SpeakerSegment[], t: number): number | null {
  for (const seg of segments) {
    if (t >= seg.t0 && t < seg.t1) return seg.trackId;
  }
  return segments.length > 0 ? segments[segments.length - 1].trackId : null;
}
