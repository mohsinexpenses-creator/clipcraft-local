import { spawn, spawnSync } from "child_process";
import { coreAwareFfmpegThreads } from "./core-defaults";
import fs from "fs";
import path from "path";
import { AppError, RenderCancelledError, toErrorMessage } from "./errors";
import { log } from "./logger";

/**
 * Static import (replaces the old `eval('require')('ffmpeg-static')` hack, which
 * trips `no-eval` and is fragile under Turbopack). `ffmpeg-static` is listed in
 * `serverExternalPackages` in next.config.ts so Next never tries to bundle it,
 * and its postinstall failure (common behind proxies) is tolerated: we verify the
 * binary actually exists before using it and fall back to PATH otherwise.
 */
import ffmpegStaticPath from "ffmpeg-static";
import { getStoredPathSettings } from "./app-settings";

/**
 * Warning shown at most ONCE per process. The old code re-printed it before
 * every single ffmpeg invocation, which turned the worker log into a wall of
 * the same yellow line even when a perfectly good ffmpeg was being used.
 */
let ffmpegWarnedOnce = false;
function warnFfmpegOnce(message: string): void {
  if (ffmpegWarnedOnce) return;
  ffmpegWarnedOnce = true;
  log.warn(message);
}

export function getFfmpegPath(): string {
  const isWin = process.platform === "win32";
  const exeExt = isWin ? ".exe" : "";

  // 1a) The value saved on the Settings page wins over everything else.
  const saved = getStoredPathSettings().ffmpegPath;
  if (saved) {
    if (fs.existsSync(saved)) return saved;
    warnFfmpegOnce(
      `Settings -> FFmpeg path "${saved}" does not exist - falling back to bundled/PATH ffmpeg.`,
    );
  }

  // 1b) Explicit user override (no warnings - this is what the user asked for).
  const configured = process.env.FFMPEG_PATH?.trim();
  if (configured && configured.toLowerCase() !== "your_ffmpeg_path") {
    if (fs.existsSync(configured)) return configured;
    warnFfmpegOnce(
      `FFMPEG_PATH="${configured}" does not exist - falling back to bundled/PATH ffmpeg.`,
    );
  }

  // 2) The binary bundled with ffmpeg-static.
  try {
    if (
      typeof ffmpegStaticPath === "string" &&
      ffmpegStaticPath &&
      fs.existsSync(ffmpegStaticPath)
    ) {
      return ffmpegStaticPath;
    }
  } catch {
    // Fall through to the other candidates.
  }

  // 3) Well-known local locations.
  const candidates = [
    path.join(process.cwd(), "bin", "ffmpeg", `ffmpeg.exe`),
    path.join(
      process.cwd(),
      "node_modules",
      "ffmpeg-static",
      `ffmpeg${exeExt}`,
    ),
    path.join(process.cwd(), "node_modules", "ffmpeg-static", "ffmpeg"),
    path.join(
      process.cwd(),
      "node_modules",
      "@ffmpeg-installer",
      "win32-x64",
      "ffmpeg.exe",
    ),
    path.join(
      process.cwd(),
      "node_modules",
      "@ffmpeg-installer",
      "linux-x64",
      "ffmpeg",
    ),
    path.join(
      process.cwd(),
      "node_modules",
      "@ffmpeg-installer",
      "darwin-x64",
      "ffmpeg",
    ),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ candidate)) return candidate;
  }

  // 4) Last resort: whatever is on PATH (Windows: `winget install Gyan.FFmpeg`).
  //    Only when NO binary could be found anywhere do we warn (once).
  warnFfmpegOnce(
    "No usable FFmpeg binary found - ffmpeg-static's postinstall downloads it from GitHub, which can fail behind proxies. " +
      "Install ffmpeg (`winget install Gyan.FFmpeg`), point Settings -> Paths & binaries (or FFMPEG_PATH in .env.local) at a binary, " +
      "or re-run `npm install` with network access. Trying bare `ffmpeg` on PATH.",
  );
  return isWin ? "ffmpeg.exe" : "ffmpeg";
}

/** Cached answer for "can this binary read a filter graph from a file?". */
let filterScriptSupport: boolean | null = null;

/**
 * Does this FFmpeg build accept `-filter_complex_script`?
 *
 * Long filter graphs (a pan expression with thousands of keyframes, or simply many
 * overlays) can exceed the OS command-line limit, and the supported workaround is
 * to write the graph to a file. That option lives in the `ffmpeg` program wrapper
 * (cmdutils), so a slimmed-down build can lack it - probing is one cheap
 * `-h full` call, cached for the process, and the pipeline only switches to the
 * script form when the answer is yes.
 */
export function ffmpegSupportsFilterScript(): boolean {
  if (filterScriptSupport !== null) return filterScriptSupport;
  try {
    const probe = spawnSync(/*turbopackIgnore: true*/ getFfmpegPath(), ["-hide_banner", "-h", "full"], {
      encoding: "utf8",
      timeout: 20_000,
      windowsHide: true,
    });
    const help = `${probe.stdout ?? ""}${probe.stderr ?? ""}`;
    filterScriptSupport = /-filter_complex_script\b/.test(help);
  } catch {
    filterScriptSupport = false;
  }
  return filterScriptSupport;
}

let ffprobeWarnedOnce = false;
function warnFfprobeOnce(message: string): void {
  if (ffprobeWarnedOnce) return;
  ffprobeWarnedOnce = true;
  log.warn(message);
}

function findExecutableOnPath(command: string): string | null {
  const extension =
    process.platform === "win32" && !/\.exe$/i.test(command) ? ".exe" : "";
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!directory) continue;
    const candidate = path.join(directory, `${command}${extension}`);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/** Resolve ffprobe from an explicit setting, beside FFmpeg, or from PATH. */
export function getFfprobePath(): string {
  const isWin = process.platform === "win32";
  const executable = isWin ? "ffprobe.exe" : "ffprobe";
  const configured = process.env.FFPROBE_PATH?.trim();
  if (configured && configured.toLowerCase() !== "your_ffprobe_path") {
    if (fs.existsSync(configured) || !/[\\/]/.test(configured))
      return configured;
    warnFfprobeOnce(
      `FFPROBE_PATH="${configured}" does not exist - searching beside FFmpeg and on PATH.`,
    );
  }

  const siblingDirs: string[] = [];
  // The Settings page override wins over the env override here exactly like in
  // getFfmpegPath(), so ffprobe is looked up beside the ffmpeg actually in use.
  const savedFfmpeg = getStoredPathSettings().ffmpegPath;
  if (savedFfmpeg && /[\\/]/.test(savedFfmpeg))
    siblingDirs.push(path.dirname(savedFfmpeg));
  const ffmpegOverride = process.env.FFMPEG_PATH?.trim();
  if (ffmpegOverride && /[\\/]/.test(ffmpegOverride))
    siblingDirs.push(path.dirname(ffmpegOverride));
  if (typeof ffmpegStaticPath === "string" && ffmpegStaticPath)
    siblingDirs.push(path.dirname(ffmpegStaticPath));
  siblingDirs.push(path.join(process.cwd(), "bin", "ffmpeg"));
  siblingDirs.push(path.join(process.cwd(), "node_modules", "ffmpeg-static"));
  for (const directory of siblingDirs) {
    const candidate = path.join(directory, executable);
    if (fs.existsSync(candidate)) return candidate;
  }

  return findExecutableOnPath("ffprobe") ?? executable;
}

export interface FfmpegProgress {
  frame?: number;
  fps?: number;
  timeSeconds?: number;
  percent?: number;
}

export interface RunFfmpegOptions {
  totalDurationSeconds?: number;
  onProgress?: (progress: FfmpegProgress) => void;
  /** Kill the process after this many ms. Default: 30 minutes. */
  timeoutMs?: number;
  /** Label used in logs/errors, e.g. "trim+crop". */
  label?: string;
  /**
   * Set to false to spawn FFmpeg with no injected `-threads` (probes, metadata
   * reads and short helper calls where the budget is irrelevant or the flag is
   * not accepted).
   */
  threadBudget?: boolean;
  /** Working directory for the process (used to feed libass a plain file name). */
  cwd?: string;
  /**
   * Poll for a user-requested cancellation (checked at most every 350ms
   * while FFmpeg is running). When it returns true the child is killed and the
   * promise rejects with RenderCancelledError.
   */
  isCancelled?: () => boolean;
  /** Immediate shared cancellation signal for worker jobs. */
  signal?: AbortSignal;
  /** Kill FFmpeg when it prints nothing (no -stats line) for this long. */
  stallTimeoutMs?: number;
  /** Diagnostic milestones parsed from FFmpeg stderr. */
  onDiagnostic?: (
    event:
      | "input-detected"
      | "stream-mapping"
      | "output-initialized"
      | "first-frame"
      | "frame-progress",
    detail: string,
  ) => void;
}

const DEFAULT_FFMPEG_TIMEOUT_MS = 30 * 60 * 1000;

/**
 * FFmpeg threads, injected only when the caller did not choose one.
 *
 * A final encode with `-threads 0` (automatic) claims every core while the worker
 * still has Remotion tabs or ASD workers waiting for the CPU, which is why the
 * encode is deliberately bounded to half the host (Phase 7). An explicit
 * `FFMPEG_THREADS` wins, and an explicit `-threads` in `args` is never touched.
 */
function withThreadBudget(args: string[]): string[] {
  if (args.some((arg) => arg === "-threads")) return args;
  const threads = coreAwareFfmpegThreads();
  return ["-threads", String(threads), ...args];
}

export function runFfmpeg(
  args: string[],
  options?: RunFfmpegOptions,
): Promise<{ stdout: string; stderr: string }> {
  const budgetedArgs = options?.threadBudget === false ? args : withThreadBudget(args);
  return new Promise((resolve, reject) => {
    if (options?.signal?.aborted) {
      reject(new RenderCancelledError());
      return;
    }
    const ffmpegBin = getFfmpegPath();
    const label = options?.label ? ` ${options.label}` : "";
    log.detail(`⚙ ffmpeg${label}: ${ffmpegBin} ${budgetedArgs.join(" ")}`);

    // Windows CreateProcess caps the full command line at ~32,767 chars
    // (Linux is much higher). Warn well below that so an over-long filter
    // graph (e.g. hundreds of keyframes in a pan expression) is visible in
    // the log instead of surfacing as an opaque spawn ENAMETOOLONG.
    const commandLength = budgetedArgs.join(" ").length;
    if (commandLength > 20000) {
      log.warn(
        `FFmpeg command line is ${commandLength.toLocaleString()} chars - close to the OS limit; layout output should be reduced.`,
      );
    }

    const child = spawn(/*turbopackIgnore: true*/ ffmpegBin, budgetedArgs, {
      windowsHide: true,
      // A process group lets cancellation reap FFmpeg descendants on Unix instead
      // of leaving a writer holding the partially rendered MP4 open.
      ...(process.platform !== "win32" ? { detached: true } : {}),
      ...(options?.cwd ? { cwd: options.cwd } : {}),
    });
    const terminate = (): void => {
      if (child.killed) return;
      try {
        if (process.platform !== "win32" && child.pid) {
          process.kill(-child.pid, "SIGKILL");
          return;
        }
      } catch {
        // The process can exit between the status check and group kill.
      }
      try { child.kill("SIGKILL"); } catch { /* best effort */ }
    };
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let cancelled = false;
    let settled = false;
    let lastActivity = Date.now();
    let lastSeconds = -1;
    let stalled = false;
    let diagnosticBuffer = "";
    let sawStreamMapping = false;
    let sawFirstFrame = false;
    let lastDiagnosticFrame = 0;
    let stallTimer: NodeJS.Timeout | null = null;
    if (options?.stallTimeoutMs && options.stallTimeoutMs > 0) {
      const limit = options.stallTimeoutMs;
      stallTimer = setInterval(() => {
        if (settled) return;
        if (Date.now() - lastActivity < limit) return;
        stalled = true;
        terminate();
      }, 5000);
    }

    const timeoutMs = options?.timeoutMs ?? DEFAULT_FFMPEG_TIMEOUT_MS;
    const timer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);

    // Cancellation: poll at most once per second; when the user asked to stop,
    // kill the child and reject with RenderCancelledError (never retried).
    let cancelTimer: NodeJS.Timeout | null = null;
    if (options?.isCancelled) {
      const pollCancel = options.isCancelled;
      cancelTimer = setInterval(() => {
        if (settled || cancelled) return;
        let wantsCancel = false;
        try {
          wantsCancel = pollCancel() === true;
        } catch {
          wantsCancel = false;
        }
        if (!wantsCancel) return;
        cancelled = true;
        settled = true;
        finishSettled();
        terminate();
        reject(new RenderCancelledError());
      }, 350);
    }

    const abortListener = (): void => {
      if (settled || cancelled) return;
      cancelled = true;
      settled = true;
      finishSettled();
      terminate();
      reject(new RenderCancelledError());
    };
    options?.signal?.addEventListener("abort", abortListener, { once: true });

    const finishSettled = () => {
      clearTimeout(timer);
      if (cancelTimer) clearInterval(cancelTimer);
      if (stallTimer) clearInterval(stallTimer);
      options?.signal?.removeEventListener("abort", abortListener);
    };

    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr?.on("data", (chunk) => {
      const text = chunk.toString();
      lastActivity = Date.now();
      stderr += text;
      if (options?.onDiagnostic) {
        diagnosticBuffer += text;
        const lines = diagnosticBuffer.split(/[\r\n]+/);
        diagnosticBuffer = lines.pop() ?? "";
        for (const line of lines) {
          const inputMatch = line.match(/^Input #(\d+),/);
          if (inputMatch) {
            options.onDiagnostic("input-detected", line.trim());
          } else if (/^Stream mapping:/i.test(line) && !sawStreamMapping) {
            sawStreamMapping = true;
            options.onDiagnostic("stream-mapping", line.trim());
          } else if (/^Output #(\d+),/.test(line)) {
            options.onDiagnostic("output-initialized", line.trim());
          }

          const frameMatch = line.match(/\bframe=\s*(\d+)/);
          if (frameMatch) {
            const frame = Number(frameMatch[1]);
            if (frame > 0 && !sawFirstFrame) {
              sawFirstFrame = true;
              options.onDiagnostic("first-frame", line.trim());
            } else if (frame >= lastDiagnosticFrame + 100) {
              lastDiagnosticFrame = frame;
              options.onDiagnostic("frame-progress", line.trim());
            }
          }
        }
      }
      const times = [...text.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
      const latest = times[times.length - 1];
      if (latest) {
        const seconds =
          Number(latest[1]) * 3600 + Number(latest[2]) * 60 + Number(latest[3]);
        if (seconds > lastSeconds + 0.01) {
          lastSeconds = seconds;
          lastActivity = Date.now();
        }
      }

      if (options?.onProgress) {
        const timeMatch = text.match(/time=(\d+):(\d+):(\d+\.\d+)/);
        if (timeMatch) {
          const hours = parseFloat(timeMatch[1]);
          const mins = parseFloat(timeMatch[2]);
          const secs = parseFloat(timeMatch[3]);
          const currentSeconds = hours * 3600 + mins * 60 + secs;

          let percent: number | undefined;
          if (
            options.totalDurationSeconds &&
            options.totalDurationSeconds > 0
          ) {
            percent = Math.min(
              100,
              Math.max(
                0,
                (currentSeconds / options.totalDurationSeconds) * 100,
              ),
            );
          }

          options.onProgress({ timeSeconds: currentSeconds, percent });
        }
      }
    });

    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      finishSettled();
      reject(
        new AppError("Failed to start FFmpeg.", {
          details: `${ffmpegBin}: ${error.message}`,
          resolution:
            "Install ffmpeg (`winget install Gyan.FFmpeg` on Windows), or point Settings -> Paths & binaries at your ffmpeg binary, then retry.",
        }),
      );
    });

    child.on("close", (code) => {
      finishSettled();

      if (settled) return; // cancelled path already rejected
      settled = true;

      if (timedOut) {
        reject(
          new AppError(
            `FFmpeg was killed after exceeding the timeout${label}.`,
            {
              details: `timeout=${Math.round(timeoutMs / 60000)} minutes`,
              resolution:
                "Shorten the clip, or raise the timeout for this step.",
            },
          ),
        );
        return;
      }

      if (stalled) {
        reject(
          new AppError(
            `FFmpeg stopped making progress${label} and was killed.`,
            {
              details: `No output for ${Math.round((options?.stallTimeoutMs ?? 0) / 1000)}s. ${stderr.slice(-800)}`,
              resolution:
                "Retry the render. If it repeats, report the FFmpeg command from the log.",
            },
          ),
        );
        return;
      }

      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      reject(
        new AppError(`FFmpeg exited with a non-zero status${label}.`, {
          details: `Exit code ${code}. ${stderr.slice(-2000)}`,
          resolution:
            "Inspect the FFmpeg command printed above, confirm the input file exists and is a readable video, and retry.",
        }),
      );
    });
  });
}

export interface FfprobeStreamMetadata {
  index: number | null;
  codecType: string | null;
  codecName: string | null;
  width: number | null;
  height: number | null;
  averageFrameRate: string | null;
  nominalFrameRate: string | null;
  startTime: number | null;
  duration: number | null;
  bitRate: number | null;
  sampleRate: number | null;
  channels: number | null;
  rotation: number | null;
}

export interface FfprobeMetadata {
  formatDuration: number | null;
  formatStartTime: number | null;
  formatBitRate: number | null;
  streams: FfprobeStreamMetadata[];
}

export interface VideoMetadata {
  duration: number;
  width: number;
  height: number;
  /** Average frame rate, which is the correct nominal output rate for VFR input. */
  fps: number;
  /** True when the file has at least one audio stream. */
  hasAudio: boolean;
  /** Display rotation in degrees (0/90/180/270) when the container stores one. */
  rotation: number;
  averageFrameRate: string | null;
  nominalFrameRate: string | null;
  /** Null means ffprobe was unavailable or did not report both rates. */
  isVariableFrameRate: boolean | null;
  videoStartTime: number;
  videoDuration: number;
  audioStartTime: number | null;
  audioDuration: number | null;
  formatBitRate: number | null;
  videoBitRate: number | null;
  audioBitRate: number | null;
}

interface RawFfprobeStream {
  index?: number | string;
  codec_type?: string;
  codec_name?: string;
  width?: number | string;
  height?: number | string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  start_time?: string;
  duration?: string;
  bit_rate?: string;
  sample_rate?: string;
  channels?: number | string;
  tags?: { rotate?: string };
  side_data_list?: Array<{ rotation?: number }>;
}

interface RawFfprobeOutput {
  streams?: RawFfprobeStream[];
  format?: { duration?: string; start_time?: string; bit_rate?: string };
}

function nullableNumber(value: number | string | undefined): number | null {
  if (value === undefined || value === null || value === "N/A") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Parse a rational or decimal FFprobe frame-rate field. */
export function parseFrameRate(
  value: string | null | undefined,
): number | null {
  if (!value || value === "N/A") return null;
  const parts = value.split("/");
  const numerator = Number(parts[0]);
  const denominator = parts.length > 1 ? Number(parts[1]) : 1;
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator === 0
  )
    return null;
  const rate = numerator / denominator;
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

/**
 * FFprobe reports the average and nominal/base rates. A material difference is
 * evidence of variable frame pacing; the 1% tolerance avoids classifying small
 * container/time-base rounding differences (for example 29.97 vs 30) as VFR.
 */
export function detectVariableFrameRate(
  averageFrameRate: string | null | undefined,
  nominalFrameRate: string | null | undefined,
  relativeTolerance = 0.01,
): boolean | null {
  const average = parseFrameRate(averageFrameRate);
  const nominal = parseFrameRate(nominalFrameRate);
  if (average === null || nominal === null) return null;
  return (
    Math.abs(average - nominal) / Math.max(average, nominal) > relativeTolerance
  );
}

export function parseFfprobeJsonOutput(stdout: string): FfprobeMetadata {
  const raw = JSON.parse(stdout) as RawFfprobeOutput;
  const streams = (raw.streams ?? []).map((stream): FfprobeStreamMetadata => {
    const sideDataRotation = stream.side_data_list?.find((item) =>
      Number.isFinite(item.rotation),
    )?.rotation;
    const taggedRotation = nullableNumber(stream.tags?.rotate);
    const rawRotation = sideDataRotation ?? taggedRotation;
    return {
      index: nullableNumber(stream.index),
      codecType: stream.codec_type ?? null,
      codecName: stream.codec_name ?? null,
      width: nullableNumber(stream.width),
      height: nullableNumber(stream.height),
      averageFrameRate: stream.avg_frame_rate ?? null,
      nominalFrameRate: stream.r_frame_rate ?? null,
      startTime: nullableNumber(stream.start_time),
      duration: nullableNumber(stream.duration),
      bitRate: nullableNumber(stream.bit_rate),
      sampleRate: nullableNumber(stream.sample_rate),
      channels: nullableNumber(stream.channels),
      rotation:
        rawRotation === null || rawRotation === undefined
          ? null
          : Math.abs(Math.round(rawRotation)) % 360,
    };
  });
  return {
    formatDuration: nullableNumber(raw.format?.duration),
    formatStartTime: nullableNumber(raw.format?.start_time),
    formatBitRate: nullableNumber(raw.format?.bit_rate),
    streams,
  };
}

export function parseVideoMetadataFromFfprobe(
  probe: FfprobeMetadata,
): VideoMetadata {
  const video = probe.streams.find((stream) => stream.codecType === "video");
  if (!video) throw new Error("ffprobe reported no video stream.");
  const audio =
    probe.streams.find((stream) => stream.codecType === "audio") ?? null;
  const averageFrameRate = video.averageFrameRate;
  const nominalFrameRate = video.nominalFrameRate;
  const fps =
    parseFrameRate(averageFrameRate) ?? parseFrameRate(nominalFrameRate) ?? 0;
  const duration = probe.formatDuration ?? video.duration ?? 0;
  return {
    duration,
    width: video.width ?? 0,
    height: video.height ?? 0,
    fps,
    hasAudio: audio !== null,
    rotation: video.rotation ?? 0,
    averageFrameRate,
    nominalFrameRate,
    isVariableFrameRate: detectVariableFrameRate(
      averageFrameRate,
      nominalFrameRate,
    ),
    videoStartTime: video.startTime ?? probe.formatStartTime ?? 0,
    videoDuration: video.duration ?? duration,
    audioStartTime: audio?.startTime ?? null,
    audioDuration: audio?.duration ?? null,
    formatBitRate: probe.formatBitRate,
    videoBitRate: video.bitRate,
    audioBitRate: audio?.bitRate ?? null,
  };
}

/** Parse `ffmpeg -i` stderr for installations without a standalone ffprobe. */
export function parseFfmpegProbeOutput(stderr: string): Partial<VideoMetadata> {
  const videoLine = stderr.match(/Stream[^\n]*?\bVideo:[^\n]*/i)?.[0] ?? "";
  const audioLine = stderr.match(/Stream[^\n]*?\bAudio:[^\n]*/i)?.[0] ?? "";
  const durationMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const duration = durationMatch
    ? parseInt(durationMatch[1], 10) * 3600 +
      parseInt(durationMatch[2], 10) * 60 +
      parseFloat(durationMatch[3])
    : undefined;
  const resolutionMatch =
    videoLine.match(/(\d{2,5})x(\d{2,5})(?![\dx])/) ??
    stderr.match(/,\s*(\d{2,5})x(\d{2,5})[\s,(]/);
  const fpsMatch =
    videoLine.match(/(\d+(?:\.\d+)?)\s+fps/i) ??
    videoLine.match(/(\d+(?:\.\d+)?)\s+tbr/i) ??
    stderr.match(/(\d+(?:\.\d+)?)\s+fps/i);
  const rotationMatch =
    stderr.match(/rotate\s*:\s*(-?\d+)/i) ??
    stderr.match(/displaymatrix:[^\n]*?(-?\d+(?:\.\d+)?)\s*degrees/i);
  return {
    duration,
    width: resolutionMatch ? parseInt(resolutionMatch[1], 10) : undefined,
    height: resolutionMatch ? parseInt(resolutionMatch[2], 10) : undefined,
    fps: fpsMatch ? parseFloat(fpsMatch[1]) : undefined,
    hasAudio: Boolean(audioLine),
    rotation: rotationMatch
      ? Math.abs(Math.round(parseFloat(rotationMatch[1]))) % 360
      : 0,
  };
}

/** Capture a structured FFprobe report for a local media file. */
export async function probeMediaWithFfprobe(
  inputPath: string,
): Promise<FfprobeMetadata> {
  if (!fs.existsSync(inputPath))
    throw new Error(`Media file does not exist: ${inputPath}`);
  const ffprobeBin = getFfprobePath();
  return new Promise((resolve, reject) => {
    const child = spawn(
      /*turbopackIgnore: true*/
      ffprobeBin,
      [
        "-v",
        "error",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        inputPath,
      ],
      { windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (data) => {
      stdout += data.toString();
    });
    child.stderr?.on("data", (data) => {
      stderr += data.toString();
    });
    child.on("error", (error) =>
      reject(new Error(`${ffprobeBin}: ${toErrorMessage(error)}`)),
    );
    child.on("close", (code) => {
      if (code !== 0) {
        reject(
          new Error(
            `ffprobe exited with status ${String(code)}: ${stderr.slice(-1500)}`,
          ),
        );
        return;
      }
      try {
        resolve(parseFfprobeJsonOutput(stdout));
      } catch (error) {
        reject(
          new Error(`Could not parse ffprobe JSON: ${toErrorMessage(error)}`),
        );
      }
    });
  });
}

function isValidVideoMetadata(metadata: VideoMetadata): boolean {
  return (
    Number.isFinite(metadata.duration) &&
    metadata.duration > 0 &&
    Number.isFinite(metadata.width) &&
    metadata.width > 0 &&
    Number.isFinite(metadata.height) &&
    metadata.height > 0 &&
    Number.isFinite(metadata.fps) &&
    metadata.fps > 0 &&
    metadata.fps <= 240
  );
}

export async function getVideoMetadata(
  inputPath: string,
): Promise<VideoMetadata> {
  if (!fs.existsSync(inputPath)) {
    throw new AppError(
      "Video metadata could not be read because the file does not exist.",
      {
        status: 404,
        details: inputPath,
        resolution: "Upload the source video again and retry.",
      },
    );
  }

  try {
    const metadata = parseVideoMetadataFromFfprobe(
      await probeMediaWithFfprobe(inputPath),
    );
    if (!isValidVideoMetadata(metadata))
      throw new Error("ffprobe returned incomplete video metadata.");
    return metadata;
  } catch (error) {
    warnFfprobeOnce(
      `ffprobe metadata unavailable (${toErrorMessage(error)}). VFR detection and stream timing diagnostics are unavailable; install a full FFmpeg build with ffprobe or set FFPROBE_PATH. Falling back to FFmpeg text probing.`,
    );
  }

  const ffmpegBin = getFfmpegPath();
  return new Promise((resolve, reject) => {
    const child = spawn(/*turbopackIgnore: true*/ ffmpegBin, ["-hide_banner", "-i", inputPath], {
      windowsHide: true,
    });
    let stderr = "";
    child.stderr?.on("data", (data) => {
      stderr += data.toString();
    });
    child.on("error", (error) => {
      reject(
        new AppError("FFmpeg failed while probing video metadata.", {
          details: `${ffmpegBin}: ${toErrorMessage(error)}`,
          resolution:
            "Install FFmpeg and ffprobe or set FFMPEG_PATH / FFPROBE_PATH in .env.local.",
        }),
      );
    });
    child.on("close", () => {
      const parsed = parseFfmpegProbeOutput(stderr);
      const metadata: VideoMetadata = {
        duration: parsed.duration ?? 0,
        width: parsed.width ?? 0,
        height: parsed.height ?? 0,
        fps: parsed.fps ?? 0,
        hasAudio: Boolean(parsed.hasAudio),
        rotation: parsed.rotation ?? 0,
        averageFrameRate: null,
        nominalFrameRate: null,
        isVariableFrameRate: null,
        videoStartTime: 0,
        videoDuration: parsed.duration ?? 0,
        audioStartTime: parsed.hasAudio ? 0 : null,
        audioDuration: parsed.hasAudio ? (parsed.duration ?? null) : null,
        formatBitRate: null,
        videoBitRate: null,
        audioBitRate: null,
      };
      if (!isValidVideoMetadata(metadata)) {
        reject(
          new AppError("FFmpeg could not detect complete video metadata.", {
            details: `duration=${metadata.duration}, size=${metadata.width}x${metadata.height}, fps=${metadata.fps} | ${stderr.slice(-1000)}`,
            resolution:
              "Confirm the uploaded file is a valid readable video and retry.",
          }),
        );
        return;
      }
      resolve(metadata);
    });
  });
}

/**
 * Pre-recorded Deepgram accepts all of these containers. MP3 is the default at
 * the caller because 16 kHz PCM WAV can become hundreds of MB for long podcasts
 * and trigger a provider-side SLOW_UPLOAD timeout on ordinary uplinks. WAV is
 * retained as the explicit legacy/diagnostic fallback.
 */
export type TranscriptionAudioFormat = "mp3" | "flac" | "wav";

export function transcriptionAudioCodecArgs(format: TranscriptionAudioFormat): string[] {
  switch (format) {
    case "mp3":
      // 32 kb/s mono is intentionally speech-oriented: it cuts 16 kHz PCM upload
      // bytes by about eight times while retaining the word-level signal Deepgram needs.
      return ["-acodec", "libmp3lame", "-b:a", "32k"];
    case "flac":
      return ["-acodec", "flac", "-compression_level", "8"];
    case "wav":
      return ["-acodec", "pcm_s16le"];
  }
}

export async function extractAudio16kMono(
  inputVideoPath: string,
  outputAudioPath: string,
  options: Pick<RunFfmpegOptions, 'signal' | 'isCancelled'> & {
    format?: TranscriptionAudioFormat;
  } = {},
): Promise<string> {
  const { format = "wav", ...runOptions } = options;
  const outputDir = path.dirname(outputAudioPath);
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-stats",
    "-i",
    inputVideoPath,
    "-vn",
    "-sn",
    "-dn",
    ...transcriptionAudioCodecArgs(format),
    "-ar",
    "16000",
    "-ac",
    "1",
    outputAudioPath,
  ];

  // Audio-only: thread budgeting is meaningless here, so keep the command as-is.
  await runFfmpeg(args, { label: `extract-audio-16k-mono-${format}`, threadBudget: false, ...runOptions });

  if (!fs.existsSync(outputAudioPath) || fs.statSync(outputAudioPath).size < 1024) {
    throw new AppError("Audio extraction produced an empty transcription file.", {
      details: outputAudioPath,
      resolution:
        "Confirm the source video actually contains an audio track, then retry.",
    });
  }

  return outputAudioPath;
}
