"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  Braces,
  Check,
  Clipboard,
  Cloud,
  Cpu,
  ChevronUp,
  FolderCog,
  FolderOpen,
  Gauge,
  ImageIcon,
  InfoIcon,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { cn } from "cn";
import type {
  AppSettingsSection,
  EnvHint,
  PathSettings,
  PipelineOptions,
  RenderDefaults,
} from "@/lib/types";
import { useSettings, type VerifyResult } from "@/hooks/use-settings";
import { AutomationPanel, NumberField } from "@/components/pipeline-settings";
import { RenderSettingsPanel } from "@/components/render-settings-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * One place for everything that used to need `.env.local`: how far the upload
 * automation goes, how a clip is rendered by default, which provider keys are used,
 * how hard the worker pushes, and what happens to profane audio.
 *
 * Two rules shape the whole page:
 *
 * 1. Each card owns one settings section and saves only that section, so a half-edited
 *    card can never overwrite another one.
 * 2. What you see is what runs. A field is either a value you saved here or the built-in
 *    default, and "Reset to defaults" goes back to the default - `.env.local` is not a
 *    fallback for any of these, so no value can come from a file you are not looking at.
 *    (Everything the page does *not* own - binary paths, models, CRF, upload limits,
 *    timeouts - still lives in `.env.local` exactly as before.)
 */

const SECTIONS = [
  { id: "pipeline", label: "Pipeline" },
  { id: "render", label: "Render defaults" },
  { id: "ai", label: "AI providers" },
  { id: "worker", label: "Worker & limits" },
  { id: "profanity", label: "Safety" },
  { id: "paths", label: "Paths & binaries" },
] as const;

export function SettingsWorkspace() {
  const settings = useSettings();
  const { payload, effective, error, busy, reload } = settings;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="animate-fade-up flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="flex items-center gap-2 text-[22px] leading-tight font-semibold tracking-tight">
            <Sparkles className="size-5 text-primary" />
            Settings
          </h1>
          <p className="max-w-2xl text-[13px] text-muted-foreground">
            Defaults for the automatic pipeline, how clips are rendered,
            provider keys and worker limits. Saved in the same SQLite file as
            everything else, and these values come from this page alone -
            nothing here falls back to
            <code className="rounded bg-muted px-1 py-0.5 text-[12px]">
              .env.local
            </code>
            .
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void reload()}
          disabled={busy === "load"}
        >
          {busy === "load" ? (
            <Loader2 className="animate-spin" />
          ) : (
            <RefreshCw />
          )}
          Reload
        </Button>
      </header>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-[12.5px] text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p className="min-w-0">
            {error}{" "}
            <span className="text-muted-foreground">
              The rest of the app keeps working with the values it already has.
            </span>
          </p>
        </div>
      )}

      {!payload && !error ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {SECTIONS.map((section) => (
            <div
              key={section.id}
              className="h-[260px] animate-pulse rounded-2xl border bg-card/40"
            />
          ))}
        </div>
      ) : null}

      {payload && effective ? (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <PipelineCard settings={settings} effective={effective} />
          <RenderCard settings={settings} effective={effective} />
          <ProvidersCard
            key={`ai-${settings.revision}`}
            settings={settings}
            effective={effective}
            className="lg:col-span-2"
          />
          <WorkerCard settings={settings} effective={effective} />
          <SafetyCard settings={settings} effective={effective} />
          <PathsCard settings={settings} effective={effective} />
        </div>
      ) : null}
    </div>
  );
}

type SettingsController = ReturnType<typeof useSettings>;

/* -------------------------------------------------------------------------- */
/* Shared pieces                                                              */
/* -------------------------------------------------------------------------- */

interface CardProps {
  title: string;
  description: string;
  icon: React.ReactNode;
  section: AppSettingsSection;
  settings: SettingsController;
  dirty: boolean;
  onSave: () => void | Promise<void>;
  children: React.ReactNode;
  className?: string;
  /** Extra hint under the save row, e.g. "needs a worker restart". */
  footnote?: React.ReactNode;
}

function SettingsCard({
  title,
  description,
  icon,
  section,
  settings,
  dirty,
  onSave,
  children,
  className,
  footnote,
}: CardProps) {
  const configured = settings.configured.includes(section);
  const busy =
    settings.busy === `save:${section}` || settings.busy === `reset:${section}`;

  return (
    <section
      className={cn(
        "animate-fade-up flex flex-col rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)]",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-2.5">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-[15px] leading-tight font-semibold tracking-tight">
              {title}
              {configured ? <SourceChip source="app" /> : null}
            </h2>
            <p className="mt-1 text-[12px] leading-snug text-muted-foreground">
              {description}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-4 flex-1 space-y-3.5">{children}</div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
        <Button size="sm" onClick={onSave} disabled={busy || !dirty}>
          {busy ? <Loader2 className="animate-spin" /> : <Save />}
          {dirty ? "Save changes" : "Saved"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void settings.reset(section)}
          disabled={busy || !configured}
        >
          Reset to defaults
        </Button>
        <p className="ml-auto min-w-0 text-[11px] leading-snug text-muted-foreground">
          {footnote}
        </p>
      </div>
    </section>
  );
}

/**
 * One chip, because there is one interesting state: a value this page saved. Anything
 * else is the built-in default, which needs no label - `.env.local` is not consulted
 * for any of these settings, so there is nothing to disambiguate.
 */
function SourceChip({
  source,
  className,
}: {
  source?: string;
  className?: string;
}) {
  if (source !== "app") return null;
  return (
    <span
      className={cn(
        "rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium tracking-wide whitespace-nowrap uppercase text-primary",
        className,
      )}
      title="Saved on this page"
    >
      settings
    </span>
  );
}

function Row({
  label,
  hint,
  source,
  children,
  className,
}: {
  label: string;
  /** Usually a sentence; a link is allowed because a few rows point at the page that owns the list. */
  hint?: React.ReactNode;
  source?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      <div className="min-w-0">
        <Label className="flex items-center gap-1.5 text-[12.5px] font-medium">
          <p className="flex items-center gap-2">
            {label}
            {hint && (
              <Tooltip>
                <TooltipTrigger>
                  <InfoIcon size={13} />
                </TooltipTrigger>
                <TooltipContent>
                  <p>{hint}</p>
                </TooltipContent>
              </Tooltip>
            )}
          </p>
          <SourceChip source={source} />
        </Label>
      </div>
      <div className="w-[190px] shrink-0">{children}</div>
    </div>
  );
}

/** Segmented control for short enums - faster than a dropdown and it shows the options. */
function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
  ariaLabel,
}: {
  value: T | undefined;
  options: Array<{ value: T; label: string; hint?: string }>;
  onChange: (next: T) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex rounded-lg border bg-muted/40 p-0.5"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            onClick={() => onChange(option.value)}
            title={option.hint}
            className={cn(
              "flex-1 rounded-md px-2 py-1 text-[11.5px] font-medium whitespace-nowrap transition-all outline-none",
              "focus-visible:ring-2 focus-visible:ring-ring/40",
              active
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
              disabled && "opacity-60",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A `.env.local` name that still holds a value this page now owns. Shown so a key that
 * stopped working is explained rather than mysterious - and so it is obvious which line
 * of the env file can be deleted. It is NOT a fallback: nothing here reads that value.
 */
function LeftoverEnvBadge({ hint }: { hint?: EnvHint }) {
  if (!hint) return null;
  if (!hint.present && !hint.inEnvFile) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="inline-flex cursor-help items-center gap-1 text-[10.5px] text-amber-600 dark:text-amber-400" />
        }
      >
        <AlertTriangle className="size-3" />
        left in .env.local
      </TooltipTrigger>
      <TooltipContent className="dark">
        {`This page is the source of truth now, so ${hint.name ?? "that variable"} is ignored`}
        {hint.masked ? ` (it holds ${hint.masked})` : ""}. Set the value here,
        then remove the line from .env.local.
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The compact version of the same message for a whole card: lists only the env names
 * that actually still hold a value, and disappears when the file is cleaned up.
 */
function LeftoverEnvList({
  env,
  names,
}: {
  env: Record<string, EnvHint | undefined>;
  names: string[];
}) {
  const leftovers = names.filter(
    (name) => env[name]?.present || env[name]?.inEnvFile,
  );
  if (leftovers.length === 0) return null;
  return (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-2.5 py-2">
      <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
        <AlertTriangle className="size-3.5 shrink-0" />
        Ignored now that Settings owns these values
      </p>
      <ul className="mt-1.5 space-y-1 text-[11px] text-muted-foreground">
        {leftovers.map((name) => (
          <li key={name} className="flex items-center justify-between gap-2">
            <code className="font-mono">{name}</code>
            <span>{env[name]?.masked || "set in .env.local"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Pipeline defaults                                                          */
/* -------------------------------------------------------------------------- */

function PipelineCard({
  settings,
  effective,
}: {
  settings: SettingsController;
  effective: NonNullable<SettingsController["effective"]>;
}) {
  const [draft, setDraft] = React.useState<PipelineOptions | null>(null);
  const value = draft ?? effective.pipeline;
  const saved = effective.pipeline;

  const save = async () => {
    if (!draft) return;
    // Only changed fields are sent; the server merges them into the stored row.
    const changed = diffFields(saved, draft);
    const ok = await settings.save("pipeline", changed);
    if (ok) setDraft(null);
  };

  return (
    <SettingsCard
      section="pipeline"
      title="Pipeline defaults"
      description="What an upload does on its own. Stored on each video at upload time, so changing this never rewrites a running pipeline."
      icon={<Wand2 className="size-4" />}
      settings={settings}
      dirty={draft !== null}
      onSave={() => void save()}
      footnote="New uploads only · per-video overrides win in the dashboard"
    >
      <AutomationPanel
        value={value}
        onChange={(next) => setDraft(next)}
        busy={settings.busy === "save:pipeline"}
      />
    </SettingsCard>
  );
}

/* -------------------------------------------------------------------------- */
/* Render clip defaults                                                       */
/* -------------------------------------------------------------------------- */

function RenderCard({
  settings,
  effective,
}: {
  settings: SettingsController;
  effective: NonNullable<SettingsController["effective"]>;
}) {
  const [draft, setDraft] = React.useState<RenderDefaults | null>(null);
  const value = draft ?? effective.render;
  const sources = settings.sources.render ?? {};
  const configured = Object.values(sources).some((source) => source === "app");

  const save = async () => {
    if (!draft) return;
    const ok = await settings.save("render", draft);
    if (ok) setDraft(null);
  };

  return (
    <SettingsCard
      section="render"
      title="Render clip defaults"
      description="The configuration every automatically rendered clip starts with. Editing a clip in the grid overrides it for that clip only."
      icon={<Braces className="size-4" />}
      settings={settings}
      dirty={draft !== null}
      onSave={() => void save()}
      footnote="Render defaults apply on the next render · face-box previews apply on the dashboard"
    >
      {configured ? <SourceChip source="app" className="-mb-1" /> : null}
      <RenderSettingsPanel
        value={value}
        onChange={(next) => setDraft(next)}
        limits={settings.limits}
        captionPresets={settings.options.captionPresets}
        overlayPresets={settings.options.overlayPresets}
        disabled={settings.busy === "save:render"}
      />
      <div className="flex items-center justify-between gap-4 border-t pt-3">
        <div className="min-w-0">
          <Label htmlFor="debug-face-boxes" className="text-[12.5px] font-medium">
            Face debug boxes in previews
          </Label>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            Show speaker and listener tracking labels on dashboard clips only. Exported videos are unchanged.
          </p>
        </div>
        <Switch
          id="debug-face-boxes"
          checked={value.debugFaceBoxes ?? false}
          onCheckedChange={(checked) =>
            setDraft({ ...value, debugFaceBoxes: checked })
          }
          disabled={settings.busy === "save:render"}
          aria-label="Show face debug boxes in previews"
        />
      </div>
    </SettingsCard>
  );
}

/* -------------------------------------------------------------------------- */
/* AI providers: Gemini pool + Deepgram                                       */
/* -------------------------------------------------------------------------- */

function ProvidersCard({
  settings,
  effective,
  className,
}: {
  settings: SettingsController;
  effective: NonNullable<SettingsController["effective"]>;
  className?: string;
}) {
  // Keys the user has staged but not saved yet. `null` = "unchanged from the server",
  // which is why nothing has to be re-synced when the snapshot refreshes: the whole
  // card is re-mounted with a new `key` after every save or reset (see `revision`).
  const storedKeys =
    (settings.stored.ai as { geminiApiKeys?: string[] } | undefined)
      ?.geminiApiKeys ?? [];
  const [staged, setStaged] = React.useState<string[] | null>(null);
  const pool = staged ?? storedKeys;
  const [candidate, setCandidate] = React.useState("");
  const [deepgramKey, setDeepgramKey] = React.useState("");
  // Stock keys are edited independently of the Gemini pool and of Deepgram: each
  // field saves only itself, so a pasted-but-unsaved Pexels key never blocks a
  // Deepgram change.
  const [stockDrafts, setStockDrafts] = React.useState<Record<string, string>>(
    {},
  );
  const storedDeepgramMasked = String(
    (settings.stored.ai as { deepgramApiKey?: string } | undefined)
      ?.deepgramApiKey ?? "",
  );

  const geminiFromEnv: EnvHint | undefined = settings.env.GEMINI_API_KEY;
  const deepgramFromEnv: EnvHint | undefined = settings.env.DEEPGRAM_API_KEY;
  // Only offered while nothing is stored: after one copy, this page owns the keys and
  // the env file is never consulted again.
  const canCopyKeysFromEnv =
    !settings.stored.ai &&
    Boolean(geminiFromEnv?.present || deepgramFromEnv?.present);

  // The Gemini pool's staged view. The Deepgram key has its own save below - the two
  // fields live in one section but are edited independently, so `dirty` deliberately
  // tracks only the pool and its banner never claims to save a pasted Deepgram key.
  const dirty = staged !== null || candidate.trim().length > 0;

  const addCandidate = () => {
    const key = candidate.trim();
    if (!key) return;
    setStaged([...pool, key]);
    setCandidate("");
  };

  const saveDeepgramKey = async () => {
    const key = deepgramKey.trim();
    if (!key) return;
    // Clearing the local field is what keeps the mask in the placeholder the only
    // representation of the key that survives a save.
    if (await settings.save("ai", { deepgramApiKey: key })) setDeepgramKey("");
  };

  const removeDeepgramKey = () => settings.save("ai", { deepgramApiKey: "" });

  const savePool = async () => {
    // Masked entries mean "keep that stored key" (the server resolves them); the new
    // ones are the typed values. Order is preserved, so reordering works too.
    const keys = [...pool, candidate.trim()].filter(Boolean);
    const ok = await settings.save("ai", { geminiApiKeys: keys });
    if (ok) {
      setCandidate("");
      setStaged(null);
    }
  };

  const verifyKey = (key: string, index: number) =>
    settings.verify({
      target: "gemini",
      ...(key ? { candidates: { geminiApiKey: key } } : { keyIndex: index }),
    });

  return (
    <section
      className={cn(
        "animate-fade-up rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)]",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-2.5">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <KeyRound className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-[15px] leading-tight font-semibold tracking-tight">
              AI providers
              {settings.configured.includes("ai") ? (
                <SourceChip source="app" />
              ) : null}
            </h2>
            <p className="mt-1 text-[12px] leading-snug text-muted-foreground">
              Viral detection runs on Google AI Studio. Keys are tried in order
              and rotate on a 429, so a second free key is real redundancy.
              Deepgram is optional: set a key only to transcribe in the cloud.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            void settings.verify({ target: "all" })
          }
          disabled={settings.busy !== null}
        >
          {settings.busy === "verify:all" ? (
            <Loader2 className="animate-spin" />
          ) : (
            <ShieldCheck />
          )}
          Test everything
        </Button>
      </div>

      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        {/* Gemini pool */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold">
              Gemini keys
              <LeftoverEnvBadge hint={settings.env.GEMINI_API_KEY} />
            </h3>
            <span className="text-[11px] text-muted-foreground">
              {effective.ai.geminiApiKeys.length
                ? `${effective.ai.geminiApiKeys.length} in effect`
                : "none configured — viral detection will fail"}
            </span>
          </div>

          {effective.ai.geminiApiKeys.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-muted/30 px-3 py-2.5 text-[11.5px] leading-snug text-muted-foreground">
              <p>
                No key yet. Paste one below,{" "}
                <span className="text-foreground">Test</span> it, then save.
                Create keys free at aistudio.google.com/apikey.
              </p>
              {canCopyKeysFromEnv ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                  <p className="min-w-0 flex-1">
                    <code className="font-mono">.env.local</code> already holds
                    {geminiFromEnv.masked
                      ? ` <span className="font-mono text-foreground">{geminiFromEnv.masked}</span>`
                      : " a key"}
                    {deepgramFromEnv.present ? " and a Deepgram key" : ""}. This
                    page does not read that file, so nothing works until the key
                    is stored here.
                  </p>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={settings.busy === "import-env"}
                    onClick={() => void settings.importEnv()}
                  >
                    {settings.busy === "import-env" ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <ArrowDown />
                    )}
                    Copy into Settings
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <ul className="space-y-1.5">
              {effective.ai.geminiApiKeys.map((masked, index) => {
                const result = settings.results.find(
                  (entry) =>
                    entry.target === "gemini" && entry.label.includes(masked),
                );
                return (
                  <li
                    key={`${masked}-${index}`}
                    className="flex items-center gap-2 rounded-lg border bg-muted/25 px-2.5 py-1.5"
                  >
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-background text-[10px] font-semibold ring-1 ring-border">
                      {index + 1}
                    </span>
                    <code className="min-w-0 flex-1 truncate font-mono text-[11.5px]">
                      {masked}
                    </code>
                    {result ? <ResultDot result={result} /> : null}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label="Test this key"
                          />
                        }
                      >
                        <BadgeCheck className="size-3.5" />
                      </TooltipTrigger>
                      <TooltipContent className="dark">
                        Ask Google AI Studio whether this key works
                      </TooltipContent>
                    </Tooltip>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Test key ${index + 1}`}
                      onClick={() => void verifyKey("", index)}
                      disabled={settings.busy !== null}
                    >
                      <RefreshCw className="size-3.5" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex items-center gap-1.5">
            <Input
              value={candidate}
              onChange={(event) => setCandidate(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addCandidate();
                }
              }}
              placeholder="Paste a new GEMINI_API_KEY"
              spellCheck={false}
              autoComplete="off"
              className="font-mono text-[12px]"
              aria-label="New Gemini API key"
            />
            <Button
              size="sm"
              variant="outline"
              onClick={addCandidate}
              disabled={!candidate.trim()}
            >
              <Plus />
              Add
            </Button>
          </div>

          {dirty ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-primary/5 px-2.5 py-2 text-[11px] text-muted-foreground">
              <span className="min-w-0 flex-1">
                {pool.length} key{pool.length === 1 ? "" : "s"} staged
                {candidate.trim() ? " (plus the pasted one)" : ""}
                {pool.length === 0 ? " - saving clears the stored pool" : ""}.
              </span>
              <Button
                size="xs"
                variant="soft"
                onClick={() => void savePool()}
                disabled={settings.busy === "save:ai"}
              >
                {settings.busy === "save:ai" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Save />
                )}
                Save pool
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setStaged(null);
                  setCandidate("");
                }}
              >
                Undo
              </Button>
            </div>
          ) : null}

          <GeminiPoolEditor
            pool={pool}
            storedKeys={storedKeys}
            setStaged={setStaged}
          />

          <details className="group rounded-lg border bg-muted/20 px-2.5 py-2">
            <summary className="cursor-pointer list-none text-[11px] font-medium text-muted-foreground transition-colors group-hover:text-foreground">
              Where do the keys come from right now?
            </summary>
            <div className="mt-2 space-y-1.5 text-[11px] leading-snug text-muted-foreground">
              <p className="flex items-center gap-1.5">
                <SourceChip source={settings.sources.ai?.geminiApiKeys} />
                {settings.sources.ai?.geminiApiKeys === "app"
                  ? "the pool saved on this page"
                  : "nothing yet - viral detection cannot run until you add a key here"}
              </p>
              <p>
                Keys live in the SQLite file next to your videos and never leave
                this machine except to the provider.{" "}
                <code className="font-mono">GEMINI_API_KEY</code> in .env.local
                is not read: this page is the only place keys are configured.
              </p>
            </div>
          </details>
        </div>

        {/* Deepgram */}
        <div className="space-y-2.5">
          <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold">
            Deepgram (optional)
            <LeftoverEnvBadge hint={settings.env.DEEPGRAM_API_KEY} />
          </h3>

          <div className="space-y-1.5">
            <Label
              htmlFor="deepgram-key"
              className="text-[11.5px] text-muted-foreground"
            >
              API key
            </Label>
            <div className="flex items-center gap-1.5">
              <Input
                id="deepgram-key"
                value={deepgramKey}
                onChange={(event) => setDeepgramKey(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void saveDeepgramKey();
                  }
                }}
                placeholder={
                  storedDeepgramMasked
                    ? storedDeepgramMasked
                    : "Paste to store a key here"
                }
                spellCheck={false}
                autoComplete="off"
                type="password"
                className="font-mono text-[12px]"
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!deepgramKey.trim() || settings.busy !== null}
                onClick={() =>
                  void settings.verify({
                    target: "deepgram",
                    candidates: {
                      deepgramApiKey: deepgramKey.trim(),
                      deepgramModel: effective.ai.deepgramModel,
                    },
                  })
                }
              >
                {settings.busy === "verify:deepgram" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <ShieldCheck />
                )}
                Test
              </Button>
              <Button
                size="sm"
                variant="soft"
                onClick={() => void saveDeepgramKey()}
                disabled={!deepgramKey.trim() || settings.busy !== null}
              >
                {settings.busy === "save:ai" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Save />
                )}
                Save
              </Button>
            </div>

            {effective.ai.deepgramApiKey ? (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] leading-snug text-muted-foreground">
                <span className="min-w-0 flex-1">
                  Saved as{" "}
                  <code className="font-mono text-foreground">
                    {effective.ai.deepgramApiKey}
                  </code>
                  <span className="ml-1.5 inline-flex align-middle">
                    <SourceChip source={settings.sources.ai?.deepgramApiKey} />
                  </span>
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={settings.busy !== null}
                  onClick={() => void settings.verify({ target: "deepgram" })}
                >
                  Test the saved key
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={settings.busy === "save:ai"}
                  onClick={() => void removeDeepgramKey()}
                >
                  Remove
                </Button>
              </div>
            ) : (
              <p className="text-[11px] leading-snug text-muted-foreground">
                    Nothing saved yet, so Deepgram is not configured. Test asks Deepgram
                    without storing anything; Save stores it for the next upload.
                  </p>
            )}
          </div>

          <Row
            label="Model"
            hint="Use a Deepgram model ID, such as nova-3, nova-3-general, nova-2-phonecall, or whisper-large."
            source={settings.sources.ai?.deepgramModel}
          >
            <ModelEditor
              save={(model) => settings.save("ai", { deepgramModel: model })}
              current={effective.ai.deepgramModel}
              busy={settings.busy === "save:ai"}
            />
          </Row>

          <Row
            label="Transcription engine"
            hint="Auto prefers Deepgram when a key exists. Forcing an engine makes a missing setup an error instead of a silent fallback."
            source={settings.sources.ai?.transcriptionProvider}
          >
            <EngineChoice
              save={(transcriptionProvider) =>
                settings.save("ai", { transcriptionProvider })
              }
              value={effective.ai.transcriptionProvider}
              busy={settings.busy === "save:ai"}
            />
          </Row>

          <ProviderSummary settings={settings} />
        </div>
      </div>

      <StockProviderCards
        settings={settings}
        effective={effective}
        drafts={stockDrafts}
        setDrafts={setStockDrafts}
      />

      <VerifyResults
        results={settings.results}
        onClear={settings.clearResults}
        busy={settings.busy}
      />
    </section>
  );
}

/** The three stock-photo providers, one card each: masked field, Test, Save. */
const STOCK_PROVIDERS = [
  {
    id: "pexels" as const,
    field: "pexelsApiKey" as const,
    label: "Pexels",
    host: "pexels.com/api",
    hint: "Free tier: 200 requests/hour. Landscape cards default to Pexels first.",
  },
  {
    id: "pixabay" as const,
    field: "pixabayApiKey" as const,
    label: "Pixabay",
    host: "pixabay.com/api/docs",
    hint: "Free tier: 100 requests/minute. Its photos are cached locally before use.",
  },
  {
    id: "unsplash" as const,
    field: "unsplashApiKey" as const,
    label: "Unsplash",
    host: "unsplash.com/developers",
    hint: "Demo apps are limited to 50 requests/hour. Photographer credit is stored with every photo.",
  },
];

function StockProviderCards({
  settings,
  effective,
  drafts,
  setDrafts,
}: {
  settings: SettingsController;
  effective: NonNullable<SettingsController["effective"]>;
  drafts: Record<string, string>;
  setDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}) {
  return (
    <div className="mt-5 border-t pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold">
          <ImageIcon className="size-3.5 text-muted-foreground" />
          B-roll image providers
        </h3>
        <p className="text-[11px] text-muted-foreground">
          Named people, places and events use Wikipedia article images; keyword
          cards use the keyed stock providers.
        </p>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        {STOCK_PROVIDERS.map((provider) => {
          const stored = String(effective.ai[provider.field] ?? "");
          const draft = drafts[provider.field] ?? "";
          const result = settings.results.find(
            (entry) => entry.target === provider.id,
          );
          const busyKey = `save:ai` as const;
          const saving = settings.busy === busyKey && draft.trim().length > 0;
          const testing = settings.busy === `verify:${provider.id}`;

          return (
            <div
              key={provider.id}
              className="space-y-2 rounded-xl border bg-muted/20 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-[12px] font-semibold">
                  {provider.label}
                  <LeftoverEnvBadge
                    hint={settings.env[`${provider.id.toUpperCase()}_API_KEY`]}
                  />
                </h4>
                <span className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                  <SourceChip source={settings.sources.ai?.[provider.field]} />
                  {result ? <ResultDot result={result} /> : null}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <Input
                  value={draft}
                  onChange={(event) =>
                    setDrafts((current) => ({
                      ...current,
                      [provider.field]: event.target.value,
                    }))
                  }
                  placeholder={stored || `Paste a ${provider.label} key`}
                  spellCheck={false}
                  autoComplete="off"
                  type="password"
                  className="font-mono text-[12px]"
                  aria-label={`${provider.label} API key`}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!draft.trim() || settings.busy !== null}
                  onClick={() =>
                    void settings.verify({
                      target: provider.id,
                      candidates: { [provider.field]: draft.trim() },
                    })
                  }
                >
                  {testing ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <ShieldCheck />
                  )}
                  Test
                </Button>
                <Button
                  size="sm"
                  variant="soft"
                  disabled={!draft.trim() || settings.busy !== null}
                  onClick={async () => {
                    const ok = await settings.save("ai", {
                      [provider.field]: draft.trim(),
                    });
                    if (ok)
                      setDrafts((current) => ({
                        ...current,
                        [provider.field]: "",
                      }));
                  }}
                >
                  {saving ? <Loader2 className="animate-spin" /> : <Save />}
                  Save
                </Button>
              </div>

              <div className="flex items-start justify-between gap-2 text-[10.5px] leading-snug text-muted-foreground">
                <p className="min-w-0">
                  {stored ? (
                    <>
                      Saved as{" "}
                      <code className="font-mono text-foreground">
                        {stored}
                      </code>
                      .{" "}
                    </>
                  ) : null}
                  {provider.hint}
                </p>
                {stored ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={settings.busy !== null}
                      onClick={() =>
                        void settings.verify({ target: provider.id })
                      }
                    >
                      Test saved
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={settings.busy !== null}
                      onClick={() =>
                        void settings.save("ai", { [provider.field]: "" })
                      }
                    >
                      Remove
                    </Button>
                  </div>
                ) : null}
              </div>

              {result ? (
                <p
                  className={cn(
                    "rounded-md px-2 py-1 text-[10.5px] leading-snug",
                    result.status === "ok"
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : result.status === "limited"
                        ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                        : "bg-destructive/10 text-destructive",
                  )}
                >
                  {result.message}
                  {result.latencyMs ? ` (${result.latencyMs} ms)` : ""}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

    </div>
  );
}

/**
 * Staged view of the key pool: remove, reorder and label what is new. Nothing is sent
 * until "Save pool", and a stored key is only ever represented by its mask.
 */
function GeminiPoolEditor({
  pool,
  storedKeys,
  setStaged,
}: {
  pool: string[];
  storedKeys: string[];
  setStaged: (next: (current: string[] | null) => string[] | null) => void;
}) {
  if (pool.length === 0) return null;

  const isStored = (entry: string) => storedKeys.includes(entry);
  const move = (index: number, delta: number) =>
    setStaged((current) => {
      const list = current ?? storedKeys;
      const next = [...list];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });

  return (
    <div className="space-y-1.5 rounded-lg border border-dashed bg-muted/20 p-2">
      <p className="text-[10.5px] font-medium tracking-wide text-muted-foreground uppercase">
        Unsaved pool · {pool.length} key{pool.length === 1 ? "" : "s"}
      </p>
      <ul className="space-y-1">
        {pool.map((entry, index) => (
          <li
            key={`${entry.slice(-6)}-${index}`}
            className="flex items-center gap-2 text-[11.5px]"
          >
            <span className="min-w-0 flex-1 truncate font-mono">
              {isStored(entry) ? entry : shorten(entry)}
            </span>
            {!isStored(entry) ? <Badge variant="outline">new</Badge> : null}
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Move up"
              onClick={() => move(index, -1)}
            >
              <ArrowUp className="size-3" />
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Move down"
              onClick={() => move(index, 1)}
            >
              <ArrowDown className="size-3" />
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Remove from pool"
              onClick={() =>
                setStaged((current) =>
                  (current ?? storedKeys).filter(
                    (_, position) => position !== index,
                  ),
                )
              }
            >
              <Trash2 className="size-3" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ModelEditor({
  save,
  current,
  busy,
}: {
  save: (model: string) => Promise<boolean>;
  current: string;
  busy: boolean;
}) {
  const [value, setValue] = React.useState(current);
  const dirty = value.trim() !== current;

  return (
    <div className="space-y-1.5">
      <Input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && dirty && !busy && value.trim()) {
            event.preventDefault();
            void save(value.trim());
          }
        }}
        disabled={busy}
        className="h-7 font-mono text-[12px]"
        aria-label="Deepgram model ID"
        placeholder="nova-3"
      />
      {dirty && (
        <div className="flex justify-end gap-1.5">
          <Button
            size="xs"
            variant="soft"
            disabled={busy || !value.trim()}
            onClick={() => void save(value.trim())}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Save />}
            Save
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => setValue(current)}
          >
            Undo
          </Button>
        </div>
      )}
    </div>
  );
}

function EngineChoice({
  value,
  save,
  busy,
}: {
  value: string;
  save: (next: "auto" | "deepgram") => Promise<boolean>;
  busy: boolean;
}) {
  return (
    <Segmented
      ariaLabel="Transcription engine"
      value={value as "auto" | "deepgram"}
      disabled={busy}
      onChange={(next) => void save(next)}
      options={[
        {
          value: "auto",
          label: "Auto",
          hint: "Deepgram when a key exists",
        },
        {
          value: "deepgram",
          label: "Deepgram",
          hint: "Always Deepgram - errors if no key",
        },
      ]}
    />
  );
}

function ProviderSummary({ settings }: { settings: SettingsController }) {
  const hasKey = Boolean(settings.effective?.ai.deepgramApiKey);
  if (!hasKey) {
    return (
      <p className="flex items-start gap-1.5 rounded-lg bg-muted/30 px-2.5 py-2 text-[11px] leading-snug text-muted-foreground">
        <Cpu className="mt-0.5 size-3.5 shrink-0" />
        Add a Deepgram key before a transcript can be generated.
      </p>
    );
  }
  return (
    <p className="flex items-start gap-1.5 rounded-lg bg-sky-500/10 px-2.5 py-2 text-[11px] leading-snug text-sky-700 dark:text-sky-300">
      <Cloud className="mt-0.5 size-3.5 shrink-0" />
      Audio is uploaded to Deepgram for transcription. Word timestamps come back
      and every later step stays local.
    </p>
  );
}

/* -------------------------------------------------------------------------- */
/* Worker & limits                                                            */
/* -------------------------------------------------------------------------- */

function WorkerCard({
  settings,
  effective,
}: {
  settings: SettingsController;
  effective: NonNullable<SettingsController["effective"]>;
}) {
  const [draft, setDraft] = React.useState<
    Partial<{
      clipConcurrency: number;
      viralConcurrency: number;
      remotionConcurrencyPercent: number;
    }>
  >({});
  const value = { ...effective.worker, ...draft };
  const limits = settings.limits?.concurrency;

  const save = async () => {
    if (Object.keys(draft).length === 0) return;
    const ok = await settings.save("worker", draft);
    if (ok) setDraft({});
  };

  return (
    <SettingsCard
      section="worker"
      title="Worker & limits"
      description="How hard the render process pushes. Each clip render runs FFmpeg plus a headless Chrome, so one slot per CPU-heavy core is the honest ceiling."
      icon={<Gauge className="size-4" />}
      settings={settings}
      dirty={Object.keys(draft).length > 0}
      onSave={() => void save()}
      footnote={
        settings.restartRequired.length ? (
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" />
            Saved here - the loops are sized at start, so restart{" "}
            <code className="rounded bg-muted px-1">npm run worker</code> to
            apply it
          </span>
        ) : (
          <span>
            Chrome tabs apply on the next render; the two loop sizes apply when{" "}
            <code className="rounded bg-muted px-1">npm run worker</code>{" "}
            starts.
          </span>
        )
      }
    >
      <Row
        label="Clip renders at once"
        hint="1 is the right value on a normal PC - each render runs FFmpeg plus a headless Chrome."
        source={settings.sources.worker?.clipConcurrency}
      >
        <NumberField
          id="clip-concurrency"
          value={value.clipConcurrency}
          min={limits?.clip.min ?? 1}
          max={limits?.clip.max ?? 8}
          onCommit={(clipConcurrency) =>
            setDraft((current) => ({ ...current, clipConcurrency }))
          }
          disabled={settings.busy === "save:worker"}
        />
      </Row>

      <Row
        label="Viral detections at once"
        hint="Detection is an LLM call, not a render - useful when several videos are uploaded together."
        source={settings.sources.worker?.viralConcurrency}
      >
        <NumberField
          id="viral-concurrency"
          value={value.viralConcurrency}
          min={limits?.viral.min ?? 1}
          max={limits?.viral.max ?? 8}
          onCommit={(viralConcurrency) =>
            setDraft((current) => ({ ...current, viralConcurrency }))
          }
          disabled={settings.busy === "save:worker"}
        />
      </Row>

      <div className="space-y-2">
        <Row
          label="Chrome thread budget"
          hint="The share of this machine’s logical CPU threads that one Remotion render may use. It is converted to a safe whole Chrome-tab count when each job starts, so the same setting travels cleanly between machines. Applied on the next render - no restart needed."
          source={settings.sources.worker?.remotionConcurrencyPercent}
          className="items-start"
        >
          <output
            htmlFor="remotion-concurrency-percent"
            className="min-w-11 rounded-md bg-muted px-2 py-1 text-right font-mono text-[12px] tabular-nums"
          >
            {value.remotionConcurrencyPercent}%
          </output>
        </Row>
        <Slider
          id="remotion-concurrency-percent"
          value={value.remotionConcurrencyPercent}
          min={limits?.remotionPercent.min ?? 10}
          max={limits?.remotionPercent.max ?? 100}
          step={limits?.remotionPercent.step ?? 5}
          disabled={settings.busy === "save:worker"}
          aria-label="Chrome thread budget"
          onValueChange={(remotionConcurrencyPercent) =>
            setDraft((current) => ({ ...current, remotionConcurrencyPercent }))
          }
        />
        <div className="flex justify-between text-[10.5px] text-muted-foreground">
          <span>{limits?.remotionPercent.min ?? 10}% minimum</span>
          <span>Default 50%</span>
          <span>{limits?.remotionPercent.max ?? 100}% maximum</span>
        </div>
      </div>

      <RenderCacheControl settings={settings} />

      <LeftoverEnvList
        env={settings.env}
        names={[
          "WORKER_CONCURRENCY",
          "VIRAL_CONCURRENCY",
          "REMOTION_CONCURRENCY",
        ]}
      />
    </SettingsCard>
  );
}

/** A narrow, explicitly non-media cleanup: only rebuildable render accelerators. */
function RenderCacheControl({ settings }: { settings: SettingsController }) {
  const busy = settings.busy === "clear-render-caches";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-[12.5px] font-medium">Render caches</p>
        <p className="mt-0.5 max-w-sm text-[11px] leading-snug text-muted-foreground">
          Reusable active-speaker results and transparent B-roll/caption frames speed
          repeat renders. Clearing them never deletes uploads, B-roll images, fonts,
          settings, or finished clips.
        </p>
      </div>
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="shrink-0"
        disabled={settings.busy !== null}
        onClick={() => void settings.clearRenderCaches()}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Trash2 />}
        Clear caches
      </Button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Safety                                                                     */
/* -------------------------------------------------------------------------- */

function SafetyCard({
  settings,
  effective,
}: {
  settings: SettingsController;
  effective: NonNullable<SettingsController["effective"]>;
}) {
  const [draft, setDraft] = React.useState<{
    audioMode: "mute" | "beep" | "off";
    contextPassEnabled: boolean;
  } | null>(null);
  const value = draft ?? effective.profanity;

  const save = async () => {
    if (!draft) return;
    const ok = await settings.save("profanity", draft);
    if (ok) setDraft(null);
  };

  return (
    <SettingsCard
      section="profanity"
      title="Profanity & masking"
      description="On-screen text is always masked (fuck → f**k, while class/pass/glass stay untouched). This only decides what happens to the spoken word."
      icon={<ShieldCheck className="size-4" />}
      settings={settings}
      dirty={draft !== null}
      onSave={() => void save()}
      footnote="Applies to the next render - no re-transcription needed"
    >
      <div className="grid gap-2">
        {AUDIO_MODES.map((mode) => {
          const active = value.audioMode === mode.value;
          return (
            <button
              key={mode.value}
              type="button"
              onClick={() => setDraft({ ...value, audioMode: mode.value })}
              className={cn(
                "flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition-all outline-none",
                "focus-visible:ring-2 focus-visible:ring-ring/40",
                active
                  ? "border-primary/40 bg-primary/5"
                  : "hover:border-primary/20 hover:bg-muted/40",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input",
                )}
              >
                {active ? <Check className="size-2.5" /> : null}
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[12.5px] font-medium">
                  {mode.label}
                  {settings.sources.profanity?.audioMode === "app" &&
                  mode.value === effective.profanity.audioMode &&
                  !draft ? (
                    <SourceChip source="app" />
                  ) : null}
                </span>
                <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                  {mode.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={() => setDraft({ ...value, contextPassEnabled: !value.contextPassEnabled })}
        className={cn(
          "flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition-all outline-none",
          "focus-visible:ring-2 focus-visible:ring-ring/40",
          value.contextPassEnabled
            ? "border-primary/40 bg-primary/5"
            : "hover:border-primary/20 hover:bg-muted/40",
        )}
      >
        <span className={cn(
          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
          value.contextPassEnabled ? "border-primary bg-primary text-primary-foreground" : "border-input",
        )}>
          {value.contextPassEnabled ? <Check className="size-2.5" /> : null}
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-[12.5px] font-medium">
            Context moderation pass
            {settings.sources.profanity?.contextPassEnabled === "app" && !draft ? <SourceChip source="app" /> : null}
          </span>
          <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
            {value.contextPassEnabled
              ? "Use the configured LLM as an extra review for policy language that static matching cannot recognize. Static safety matching stays on if the provider is unavailable."
              : "Optional LLM review is off. Static phrase, inflection and obfuscation matching still protects every render."}
          </span>
        </span>
      </button>
      <p className="text-[11px] leading-snug text-muted-foreground">
        Masking uses the word timestamps from the transcript, so changing this
        only needs a re-render - the stored text keeps the original words.
      </p>
    </SettingsCard>
  );
}

const AUDIO_MODES = [
  {
    value: "mute" as const,
    label: "Mute the word",
    description:
      "The offending word is silent. Default, and what most platforms expect.",
  },
  {
    value: "beep" as const,
    label: "Beep over the word",
    description:
      "A 1 kHz tone replaces it - unmistakably censored, which some audiences like.",
  },
  {
    value: "off" as const,
    label: "Leave the audio alone",
    description:
      "Only the text is masked. Use where you control the platform policy.",
  },
];

/* -------------------------------------------------------------------------- */
/* Paths & binaries                                                           */
/* -------------------------------------------------------------------------- */

const PATH_FIELDS = [
  {
    key: "uploadDir" as const,
    label: "Upload directory",
    hint: "Where uploaded source videos are stored. Already imported videos keep the location they were saved to - this only affects new uploads.",
  },
  {
    key: "clipsDir" as const,
    label: "Generated clips directory",
    hint: "Where rendered 9:16 clips are written, one folder per video. Already rendered clips keep playing - the player resolves this folder at request time.",
  },
  {
    key: "tempDir" as const,
    label: "Temporary frames & work directory",
    hint: "Where sampled frames, overlay PNGs, FFmpeg scratch files and local caches are created. Finished jobs clean their own work; changing this affects the next job only.",
  },
  {
    key: "fontDir" as const,
    label: "Custom font directory",
    hint: "Where future uploaded custom font files are stored. Existing registered fonts retain their original folder so changing this never silently breaks a saved style.",
  },
  {
    key: "ffmpegPath" as const,
    label: "FFmpeg path",
    hint: "Absolute path to the ffmpeg executable. Leave empty to use the bundled binary (ffmpeg-static) or whatever is on PATH. ffprobe is looked up beside it.",
  },
];

function PathsCard({
  settings,
  effective,
}: {
  settings: SettingsController;
  effective: NonNullable<SettingsController["effective"]>;
}) {
  const [draft, setDraft] = React.useState<Partial<PathSettings>>({});
  const [pickerField, setPickerField] = React.useState<
    "uploadDir" | "clipsDir" | "tempDir" | "fontDir" | null
  >(null);
  const value = { ...effective.paths, ...draft };
  const resolved = settings.payload?.resolvedPaths;
  const busy = settings.busy === "save:paths";

  const save = async () => {
    if (Object.keys(draft).length === 0) return;
    const ok = await settings.save("paths", draft);
    if (ok) setDraft({});
  };

  return (
    <SettingsCard
      section="paths"
      title="Paths & binaries"
      description="Default locations for uploads, rendered clips, transient frames and future custom fonts, plus the FFmpeg binary that does the work. Leave a field empty to keep the automatic value shown below it - a saved value takes over from the next upload or render, no restart needed. Folder changes are intentionally available only on localhost."
      icon={<FolderCog className="size-4" />}
      settings={settings}
      dirty={Object.keys(draft).length > 0}
      onSave={() => void save()}
      footnote="A saved value takes precedence over .env.local (UPLOAD_DIR, FFMPEG_PATH)"
    >
      <div className="grid gap-3.5">
        {PATH_FIELDS.map((field) => {
          const inUse =
            field.key === "uploadDir"
              ? resolved?.uploadDir
              : field.key === "clipsDir"
                ? resolved?.clipsDir
                : field.key === "tempDir"
                  ? resolved?.tempDir
                  : field.key === "fontDir"
                    ? resolved?.fontDir
                    : resolved?.ffmpegPath || "not found - ffmpeg path unavailable";
          const canBrowse = field.key !== "ffmpegPath";
          return (
            <div key={field.key} className="space-y-1">
              <Row
                label={field.label}
                hint={field.hint}
                source={settings.sources.paths?.[field.key]}
                className="items-start"
              >
                <div className="flex min-w-0 gap-1.5">
                  <Input
                    value={value[field.key]}
                    onChange={(event) =>
                      setDraft((currentDraft) => ({
                        ...currentDraft,
                        [field.key]: event.target.value,
                      }))
                    }
                    placeholder={inUse}
                    spellCheck={false}
                    autoComplete="off"
                    className="h-8 min-w-0 font-mono text-[11.5px]"
                    aria-label={field.label}
                    disabled={busy}
                  />
                  {canBrowse ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      className="shrink-0"
                      disabled={busy}
                      onClick={() => setPickerField(field.key)}
                    >
                      <FolderOpen />
                      Browse
                    </Button>
                  ) : null}
                </div>
              </Row>
              <p
                className="truncate font-mono text-[10.5px] text-muted-foreground/80"
                title={inUse}
              >
                <span className="text-muted-foreground/60">in use: </span>
                {inUse}
              </p>
            </div>
          );
        })}
      </div>
      <FolderBrowserDialog
        open={pickerField !== null}
        initialPath={
          pickerField
            ? value[pickerField] ||
              (pickerField === "uploadDir"
                ? resolved?.uploadDir
                : pickerField === "clipsDir"
                  ? resolved?.clipsDir
                  : pickerField === "tempDir"
                    ? resolved?.tempDir
                    : resolved?.fontDir) ||
                ""
            : ""
        }
        title={pickerField ? PATH_FIELDS.find((field) => field.key === pickerField)?.label ?? "Choose folder" : "Choose folder"}
        onOpenChange={(open) => {
          if (!open) setPickerField(null);
        }}
        onSelect={(selectedPath) => {
          if (!pickerField) return;
          setDraft((currentDraft) => ({ ...currentDraft, [pickerField]: selectedPath }));
          setPickerField(null);
        }}
      />
    </SettingsCard>
  );
}

interface FolderListing {
  path: string;
  parent: string | null;
  roots: string[];
  entries: Array<{ name: string; path: string; isSymlink: boolean }>;
}

function FolderBrowserDialog({
  open,
  initialPath,
  title,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  initialPath: string;
  title: string;
  onOpenChange: (open: boolean) => void;
  onSelect: (path: string) => void;
}) {
  const [listing, setListing] = React.useState<FolderListing | null>(null);
  const [pathText, setPathText] = React.useState("");
  const [newFolderName, setNewFolderName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async (requestedPath?: string) => {
    setBusy(true);
    setError(null);
    try {
      const query = requestedPath?.trim() ? `?path=${encodeURIComponent(requestedPath.trim())}` : "";
      const response = await fetch(`/api/settings/folders${query}`);
      const payload = (await response.json().catch(() => ({}))) as FolderListing & { error?: string };
      if (!response.ok) throw new Error(payload.error || "Could not browse that folder.");
      setListing(payload);
      setPathText(payload.path);
    } catch (caught) {
      setListing(null);
      setError(caught instanceof Error ? caught.message : "Could not browse that folder.");
    } finally {
      setBusy(false);
    }
  }, []);

  React.useEffect(() => {
    if (!open) return;
    // Defer the request state transition just like the page-level settings load:
    // the effect subscribes to dialog visibility, while the async request owns UI state.
    queueMicrotask(() => void load(initialPath));
  }, [initialPath, load, open]);

  const create = async () => {
    if (!listing || !newFolderName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/settings/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parent: listing.path, name: newFolderName }),
      });
      const payload = (await response.json().catch(() => ({}))) as FolderListing & { error?: string };
      if (!response.ok) throw new Error(payload.error || "Could not create that folder.");
      setListing(payload);
      setPathText(payload.path);
      setNewFolderName("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create that folder.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setNewFolderName("");
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent size="lg" className="max-h-[84dvh] shadow-none">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderOpen className="size-4 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-snug">
            Browse or create a local folder. This picker is intentionally available only when ClipCraft is opened directly on localhost.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void load(pathText);
            }}
          >
            <Input
              value={pathText}
              onChange={(event) => setPathText(event.target.value)}
              className="h-8 min-w-0 font-mono text-[11.5px]"
              aria-label="Folder path"
              spellCheck={false}
              autoComplete="off"
              disabled={busy}
            />
            <Button type="submit" size="xs" variant="outline" disabled={busy || !pathText.trim()}>
              {busy ? <Loader2 className="animate-spin" /> : <FolderOpen />}
              Go
            </Button>
          </form>

          {listing ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {listing.roots.map((root) => (
                  <Button
                    key={root}
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="max-w-full font-mono text-[10.5px]"
                    disabled={busy}
                    onClick={() => void load(root)}
                    title={root}
                  >
                    {root}
                  </Button>
                ))}
              </div>
              <div className="rounded-lg border">
                <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-2.5 py-2">
                  <code className="min-w-0 truncate text-[10.5px] text-muted-foreground" title={listing.path}>
                    {listing.path}
                  </code>
                  {listing.parent ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => void load(listing.parent ?? undefined)}
                    >
                      <ChevronUp />
                      Up
                    </Button>
                  ) : null}
                </div>
                <div className="max-h-56 overflow-y-auto p-1">
                  {listing.entries.length ? (
                    listing.entries.map((entry) => (
                      <Button
                        key={entry.path}
                        type="button"
                        variant="ghost"
                        className="h-8 w-full justify-start gap-2 px-2 text-left font-normal"
                        disabled={busy}
                        onClick={() => void load(entry.path)}
                        title={entry.path}
                      >
                        <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 truncate text-[12px]">{entry.name}</span>
                        {entry.isSymlink ? <span className="text-[10px] text-muted-foreground">link</span> : null}
                      </Button>
                    ))
                  ) : (
                    <p className="px-2 py-5 text-center text-[11.5px] text-muted-foreground">No child folders.</p>
                  )}
                </div>
              </div>
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void create();
                }}
              >
                <Input
                  value={newFolderName}
                  onChange={(event) => setNewFolderName(event.target.value)}
                  className="h-8 min-w-0 text-[11.5px]"
                  placeholder="New folder name"
                  maxLength={120}
                  disabled={busy}
                />
                <Button type="submit" size="xs" variant="outline" disabled={busy || !newFolderName.trim()}>
                  <Plus />
                  Create
                </Button>
              </form>
            </>
          ) : null}
          {error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-[11.5px] text-destructive">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={() => listing && onSelect(listing.path)} disabled={!listing || busy}>
            Use this folder
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* Verification results                                                       */
/* -------------------------------------------------------------------------- */

function ResultDot({ result }: { result: VerifyResult }) {
  const tone =
    result.status === "ok"
      ? "text-emerald-600 dark:text-emerald-400"
      : result.status === "limited"
        ? "text-amber-600 dark:text-amber-400"
        : "text-destructive";
  const Icon =
    result.status === "ok"
      ? Check
      : result.status === "limited"
        ? AlertTriangle
        : X;
  return <Icon className={cn("size-3.5 shrink-0", tone)} />;
}

function VerifyResults({
  results,
  onClear,
  busy,
}: {
  results: VerifyResult[];
  onClear: () => void;
  busy: string | null;
}) {
  if (results.length === 0) return null;
  const pending = busy?.startsWith("verify");

  return (
    <div className="mt-4 animate-fade-in space-y-2 rounded-xl border bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          {pending ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <ShieldCheck className="size-3" />
          )}
          Provider checks
        </p>
        <Button size="xs" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      </div>
      <ul className="space-y-1.5">
        {results.map((result) => (
          <li
            key={`${result.target}-${result.label}`}
            className="flex items-start gap-2 rounded-lg bg-background/60 px-2.5 py-2 ring-1 ring-border/60"
          >
            <ResultDot result={result} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-2 text-[11.5px]">
                <code className="min-w-0 truncate font-mono text-[11px]">
                  {result.label}
                </code>
                {result.httpStatus ? (
                  <span className="text-muted-foreground">
                    HTTP {result.httpStatus}
                  </span>
                ) : null}
                {typeof result.latencyMs === "number" ? (
                  <span className="text-muted-foreground">
                    {result.latencyMs} ms
                  </span>
                ) : null}
              </p>
              <p className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">
                {result.message}
              </p>
              {result.notes?.length ? (
                <ul className="mt-1 space-y-0.5">
                  {result.notes.map((note) => (
                    <li
                      key={note}
                      className="text-[11px] leading-snug text-muted-foreground"
                    >
                      · {note}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <p className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
        <Clipboard className="size-3" />A check contacts the provider directly
        with the real key - it never sends your videos.
      </p>
    </div>
  );
}

/** `AIzaSyC…9f3` - a typed key is never shown in full on this page. */
function shorten(value: string): string {
  if (value.length <= 12) return "•".repeat(value.length);
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

/** Shallow diff so a card only sends the fields the user actually touched. */
function diffFields<T extends object>(base: T, next: T): Partial<T> {
  const changed: Partial<T> = {};
  for (const key of Object.keys(next) as Array<keyof T>) {
    if (JSON.stringify(base[key]) !== JSON.stringify(next[key]))
      changed[key] = next[key];
  }
  return changed;
}
