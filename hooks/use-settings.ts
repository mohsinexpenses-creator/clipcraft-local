"use client";

import * as React from "react";
import {
  AppSettings,
  AppSettingsSection,
  AppSettingsSnapshot,
  ResolvedPaths,
} from "@/lib/types";
import { useToast } from "@/components/ui/toaster";

/** One provider probe, mirrored from `lib/settings-verify.ts` (kept structural so the client needs no server import). */
export type VerifyTarget =
  | "gemini"
  | "deepgram"
  | "pexels"
  | "pixabay"
  | "unsplash";

export interface VerifyResult {
  target: VerifyTarget;
  status: "ok" | "rejected" | "limited" | "unreachable" | "error";
  label: string;
  message: string;
  latencyMs?: number;
  httpStatus?: number;
  models?: string[];
  notes?: string[];
}

export interface SettingsOptions {
  captionPresets: Array<{ id: string; name: string; isDefault: boolean }>;
  overlayPresets: Array<{
    id: string;
    kind: "hook" | "cta";
    name: string;
    isDefault: boolean;
  }>;
}

export interface SettingsPayload extends AppSettingsSnapshot {
  /** The lists the selects are built from, sent with the snapshot so the page is one request. */
  options: SettingsOptions;
  /** The directories/binaries in effect right now - placeholders for the path fields. */
  resolvedPaths?: ResolvedPaths;
}

export type SettingsBusy =
  | "load"
  | `save:${AppSettingsSection}`
  | `reset:${AppSettingsSection}`
  | "import-env"
  | "clear-render-caches"
  | "verify:gemini"
  | "verify:deepgram"
  | "verify:pexels"
  | "verify:pixabay"
  | "verify:unsplash"
  | "verify:all"
  | null;

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const text = await response.text();
  // A dev server that restarted mid-edit answers a /api path with an HTML 404, and
  // "Unexpected token '<'" is what that looks like in a toast. Say what happened instead:
  // the page is fine, the request never reached a handler.
  const parsed =
    text.trimStart().startsWith("{") || text.trimStart().startsWith("[")
      ? safeParse(text)
      : null;
  if (!response.ok) {
    const detail = parsed ? String(parsed.error ?? parsed.message ?? "") : "";
    throw new Error(
      detail ||
        (parsed
          ? `${url} failed (HTTP ${response.status}).`
          : `The app server answered ${url} with HTTP ${response.status} and no JSON. A dev server that was just restarted does this - reload the page.`),
    );
  }
  return (parsed ?? {}) as T;
}

function safeParse(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * The Settings page's only data source.
 *
 * One snapshot for the whole page: every card edits a local draft of its own section
 * and PUTs that section, and the server's answer (the recomputed snapshot, with the
 * `app` / `default` provenance per field) replaces the page state. That is why saving a
 * section you did not touch is impossible - and why what is on screen is exactly what
 * the app will do, with no hidden env tier to disagree with it.
 */
export function useSettings() {
  const { toast } = useToast();
  const [payload, setPayload] = React.useState<SettingsPayload | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<SettingsBusy>(null);
  const [results, setResults] = React.useState<VerifyResult[]>([]);
  // Bumped on every payload replace. The key-management card uses it as a React `key`,
  // so its local draft state is rebuilt from the fresh snapshot instead of being
  // re-synced from an effect.
  const [revision, setRevision] = React.useState(0);

  const load = React.useCallback(async () => {
    setBusy("load");
    try {
      const data = await requestJson<SettingsPayload>("/api/settings");
      setPayload(data);
      setRevision((current) => current + 1);
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not load settings.",
      );
    } finally {
      setBusy(null);
    }
  }, []);

  // Deferred one microtask so the effect body itself performs no state update.
  React.useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const save = React.useCallback(
    async (section: AppSettingsSection, value: object) => {
      setBusy(`save:${section}`);
      try {
        const data = await requestJson<{ snapshot: SettingsPayload }>(
          "/api/settings",
          {
            method: "PUT",
            body: JSON.stringify({ section, value }),
          },
        );
        // The response wraps the fresh snapshot; the page state IS the snapshot.
        setPayload(data.snapshot);
        setRevision((current) => current + 1);
        setError(null);
        toast({
          title: "Settings saved",
          description: settingsToastNote(section),
          tone: "success",
        });
        return true;
      } catch (caught) {
        toast({
          title: "Could not save",
          description:
            caught instanceof Error
              ? caught.message
              : "The server refused these settings.",
          tone: "error",
        });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [toast],
  );

  const reset = React.useCallback(
    async (section: AppSettingsSection) => {
      setBusy(`reset:${section}`);
      try {
        const data = await requestJson<{ snapshot: SettingsPayload }>(
          `/api/settings?section=${section}`,
          {
            method: "DELETE",
          },
        );
        setPayload(data.snapshot);
        setRevision((current) => current + 1);
        setResults((current) =>
          current.filter(
            (result) => section !== "ai" || result.target !== "gemini",
          ),
        );
        toast({
          title: "Reset to defaults",
          description: settingsResetNote(section),
          tone: "success",
        });
        return true;
      } catch (caught) {
        toast({
          title: "Could not reset",
          description:
            caught instanceof Error
              ? caught.message
              : "The server refused the reset.",
          tone: "error",
        });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [toast],
  );

  /**
   * The one env-file action on the page, and it is a write: it copies the keys
   * `.env.local` holds into Settings so an existing setup keeps working now that env is
   * not a fallback. Nothing reads env at the moment a value is used.
   */
  const importEnv = React.useCallback(async () => {
    setBusy("import-env");
    try {
      const data = await requestJson<{
        snapshot: SettingsPayload;
        copied: { geminiKeys: number; deepgram: boolean };
      }>("/api/settings", {
        method: "POST",
        body: JSON.stringify({ action: "import-env" }),
      });
      setPayload(data.snapshot);
      setRevision((current) => current + 1);
      toast({
        title: "Keys copied into Settings",
        description:
          `${data.copied.geminiKeys} Gemini key${data.copied.geminiKeys === 1 ? "" : "s"}` +
          `${data.copied.deepgram ? " and a Deepgram key" : ""} are stored here now. ` +
          "You can delete them from .env.local.",
        tone: "success",
      });
      return true;
    } catch (caught) {
      toast({
        title: "Nothing was copied",
        description:
          caught instanceof Error
            ? caught.message
            : "The server refused the import.",
        tone: "error",
      });
      return false;
    } finally {
      setBusy(null);
    }
  }, [toast]);

  /**
   * Removes only disposable render accelerators. This deliberately leaves source
   * media, B-roll downloads, custom fonts, finished clips, and Settings rows alone.
   */
  const clearRenderCaches = React.useCallback(async () => {
    setBusy("clear-render-caches");
    try {
      const data = await requestJson<{
        cleared: { overlayEntries: number; overlayBytes: number; asd: boolean };
      }>("/api/settings", {
        method: "POST",
        body: JSON.stringify({ action: "clear-render-caches" }),
      });
      const kib = Math.round(data.cleared.overlayBytes / 1024);
      toast({
        title: "Render caches cleared",
        description:
          `${data.cleared.overlayEntries} transparent overlay sequence${data.cleared.overlayEntries === 1 ? "" : "s"}` +
          `${kib ? ` (${kib.toLocaleString()} KB)` : ""} and reusable ASD results will rebuild only when needed.`,
        tone: "success",
      });
      return true;
    } catch (caught) {
      toast({
        title: "Could not clear render caches",
        description:
          caught instanceof Error
            ? caught.message
            : "The server could not remove the disposable cache entries.",
        tone: "error",
      });
      return false;
    } finally {
      setBusy(null);
    }
  }, [toast]);

  const verify = React.useCallback(
    async (input: {
      target: VerifyTarget | "all";
      candidates?: Record<string, string | undefined>;
      withGeneration?: boolean;
      keyIndex?: number;
    }) => {
      setBusy(`verify:${input.target}`);
      try {
        const data = await requestJson<{ results: VerifyResult[] }>(
          "/api/settings/verify",
          {
            method: "POST",
            body: JSON.stringify(input),
          },
        );
        setResults((current) => {
          const kept = current.filter(
            (result) =>
              !data.results.some(
                (fresh) =>
                  fresh.target === result.target &&
                  fresh.label === result.label,
              ),
          );
          return [...kept, ...data.results];
        });
        return data.results;
      } catch (caught) {
        toast({
          title: "Verification failed",
          description:
            caught instanceof Error
              ? caught.message
              : "The probe could not run.",
          tone: "error",
        });
        return [];
      } finally {
        setBusy(null);
      }
    },
    [toast],
  );

  const effective: AppSettings | null = payload?.effective ?? null;

  return {
    payload,
    effective,
    sources: payload?.sources ?? {},
    stored: payload?.stored ?? {},
    configured: payload?.configured ?? [],
    restartRequired: payload?.restartRequired ?? [],
    env: payload?.env ?? {},
    limits: payload?.limits,
    options: payload?.options ?? { captionPresets: [], overlayPresets: [] },
    revision,
    isLoading: payload === null && busy === "load",
    busy,
    error,
    results,
    clearResults: () => setResults([]),
    reload: load,
    save,
    reset,
    importEnv,
    clearRenderCaches,
    verify,
  };
}

/**
 * Resetting deletes the row, and a deleted row means the built-in default - NOT whatever
 * `.env.local` happens to hold. Saying "cleared" without that would send someone to edit
 * a file that the app stopped reading for these keys.
 */
function settingsResetNote(section: AppSettingsSection): string {
  switch (section) {
    case "pipeline":
      return "The next upload starts from the shipped defaults: auto-detect and auto-render on, 10 clips from 60s up.";
    case "render":
      return "Clips nobody has edited go back to the shipped render defaults.";
    case "ai":
      return "No provider keys are configured now - add them here; .env.local is not read for keys.";
    case "worker":
      return "Back to one clip and one detection at a time, applied when the worker restarts.";
    case "profanity":
      return "The spoken word is muted again from the next render; text stays masked either way.";
    case "paths":
      return "Back to the automatic locations: ./uploads, ./generated-clips and the bundled/auto-detected binaries.";
    default:
      return "";
  }
}

function settingsToastNote(section: AppSettingsSection): string {
  switch (section) {
    case "pipeline":
      return "Used for the next upload, and for videos that have no settings of their own.";
    case "render":
      return "Render defaults apply on the next render; face-box previews are dashboard-only.";
    case "ai":
      return "Used from the next AI call and the next transcription onwards.";
    case "worker":
      return "Clip and detection concurrency apply after the worker restarts.";
    case "profanity":
      return "Applies to the next render; captions and overlay text stay masked either way.";
    case "paths":
      return "New uploads and renders use these locations from now on - no restart needed.";
    default:
      return "";
  }
}
