import { randomUUID } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import Database from "better-sqlite3";
import {
  APP_SETTINGS_SECTIONS,
  AppSettingsSection,
  BrollPlan,
  CaptionPreset,
  ClipRecord,
  CustomFont,
  OverlayStylePreset,
  PipelineOptions,
  PromptTemplate,
  TextPreset,
  TranscriptData,
  VideoListEntry,
  VideoRecord,
} from "./types";
import {
  DEFAULT_CAPTION_PRESETS,
  DEFAULT_OVERLAY_STYLE_PRESETS,
  DEFAULT_PROMPT_TEMPLATES,
  RETIRED_OVERLAY_STYLE_PRESET_IDS,
} from "./presets";
import { AppError } from "./errors";

export type SqliteDatabase = InstanceType<typeof Database>;

type GlobalDatabase = typeof globalThis & {
  __clipcraftSqliteDatabase?: SqliteDatabase;
  __clipcraftSqliteDatabasePath?: string;
};

const globalDatabase = globalThis as GlobalDatabase;
let databaseOverrideForTests: SqliteDatabase | null = null;

interface VideoRow {
  id: string;
  original_name: string;
  file_name: string;
  file_base: string | null;
  file_path: string;
  duration: number;
  width: number;
  height: number;
  file_size: number;
  status: VideoRecord["status"];
  transcript_json: string | null;
  transcription_provider: VideoRecord["transcriptionProvider"] | null;
  transcription_model: string | null;
  pipeline_json: string | null;
  queue_order: number;
  pipeline_cancelled: number;
  error: string | null;
  created_at: string;
  updated_at: string;
}

/** A `videos` row without the transcript blob, plus per-video clip aggregates. */
interface VideoSummaryRow {
  id: string;
  original_name: string;
  file_name: string;
  file_base: string | null;
  file_path: string;
  duration: number;
  width: number;
  height: number;
  file_size: number;
  status: VideoRecord["status"];
  transcription_provider: VideoRecord["transcriptionProvider"] | null;
  transcription_model: string | null;
  pipeline_json: string | null;
  queue_order: number;
  pipeline_cancelled: number;
  error: string | null;
  created_at: string;
  updated_at: string;
  transcript_ready: number;
  transcript_segments: number;
  clip_count: number;
  clip_done: number;
  clip_active: number;
  clip_queued: number;
  clip_failed: number;
  clip_progress: number;
}

interface ClipRow {
  id: string;
  video_id: string;
  start: number;
  end: number;
  output_path: string | null;
  status: ClipRecord["status"];
  progress: number | null;
  work_cancelled: number;
  record_json: string;
  /** Additive column (schema v6); NULL until the B-roll job has run. */
  broll_json: string | null;
  created_at: string;
  updated_at: string;
}

interface CaptionPresetRow {
  id: string;
  name: string;
  is_default: number | null;
  created_at: string | null;
  updated_at: string | null;
  config_json: string;
}

interface OverlayStylePresetRow extends CaptionPresetRow {
  kind: OverlayStylePreset["kind"];
}

interface CustomFontRow {
  id: string;
  family: string;
  font_weight: CustomFont["weight"];
  original_name: string;
  storage_name: string;
  directory: string;
  format: CustomFont["format"];
  mime_type: string;
  byte_size: number;
  sha256: string;
  created_at: string;
}

interface TextPresetRow {
  id: string;
  kind: TextPreset["kind"];
  text: string;
  created_at: string;
  updated_at: string;
}

interface PromptTemplateRow {
  id: string;
  type: PromptTemplate["type"];
  name: string;
  updated_at: string;
  config_json: string;
}

const VIDEO_COLUMNS = `
  id, original_name, file_name, file_base, file_path, duration, width, height,
  file_size, status, transcript_json, transcription_provider, transcription_model,
  pipeline_json, queue_order, pipeline_cancelled, error, created_at, updated_at
`;

const CLIP_COLUMNS = `
  id, video_id, start, end, output_path, status, progress, work_cancelled, record_json, broll_json,
  created_at, updated_at
`;

/** Everything the dashboard list needs, minus the transcript blob (it can be MBs). */
const VIDEO_SUMMARY_SELECT = `
  v.id, v.original_name, v.file_name, v.file_base, v.file_path, v.duration, v.width,
  v.height, v.file_size, v.status, v.transcription_provider, v.transcription_model,
  v.pipeline_json, v.queue_order, v.pipeline_cancelled, v.error, v.created_at, v.updated_at,
  (v.transcript_json IS NOT NULL) AS transcript_ready,
  CASE
    WHEN v.transcript_json IS NOT NULL AND json_valid(v.transcript_json)
      THEN COALESCE(json_array_length(json_extract(v.transcript_json, '$.segments')), 0)
    ELSE 0
  END AS transcript_segments,
  (SELECT COUNT(*) FROM clips c WHERE c.video_id = v.id) AS clip_count,
  (SELECT COUNT(*) FROM clips c WHERE c.video_id = v.id AND c.status = 'done') AS clip_done,
  (SELECT COUNT(*) FROM clips c WHERE c.video_id = v.id AND c.status = 'processing') AS clip_active,
  (SELECT COUNT(*) FROM clips c WHERE c.video_id = v.id AND c.status = 'pending') AS clip_queued,
  (SELECT COUNT(*) FROM clips c WHERE c.video_id = v.id AND c.status = 'failed') AS clip_failed,
  (SELECT COALESCE(ROUND(AVG(CASE c.status
      WHEN 'done' THEN 100 WHEN 'failed' THEN 0 ELSE COALESCE(c.progress, 0) END)), 0)
     FROM clips c WHERE c.video_id = v.id) AS clip_progress
`;

const CURRENT_SCHEMA_VERSION = 12;

/** Absolute path used by the web process and the worker. */
export function getDatabasePath(): string {
  const configured = process.env.DATABASE_PATH?.trim() || "./data/clipcraft.db";
  return configured === ":memory:"
    ? configured
    : path.resolve(/*turbopackIgnore: true*/ process.cwd(), configured);
}

function configureDatabase(filePath: string): SqliteDatabase {
  const resolvedPath =
    filePath === ":memory:" ? filePath : path.resolve(filePath);
  if (resolvedPath !== ":memory:") {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new Database(resolvedPath);
  try {
    db.pragma("busy_timeout = 5000");
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    initializeSchema(db);
    seedDefaults(db);
    return db;
  } catch (error) {
    if (db.open) db.close();
    throw error;
  }
}

/**
 * Open an independent initialized connection. Production code uses getDatabase();
 * tests use this helper to exercise real temporary SQLite files and two-connection claims.
 */
export function openDatabase(filePath: string): SqliteDatabase {
  return configureDatabase(filePath);
}

/** Module-level connection, shared across Next.js development hot reloads. */
export function getDatabase(): SqliteDatabase {
  if (databaseOverrideForTests) return databaseOverrideForTests;

  const filePath = getDatabasePath();
  if (globalDatabase.__clipcraftSqliteDatabase) {
    if (globalDatabase.__clipcraftSqliteDatabasePath !== filePath) {
      throw new AppError("DATABASE_PATH changed after SQLite was opened.", {
        status: 500,
        resolution:
          "Restart the web process and worker after changing DATABASE_PATH.",
      });
    }
    return globalDatabase.__clipcraftSqliteDatabase;
  }

  try {
    globalDatabase.__clipcraftSqliteDatabase = configureDatabase(filePath);
    globalDatabase.__clipcraftSqliteDatabasePath = filePath;
    return globalDatabase.__clipcraftSqliteDatabase;
  } catch (error) {
    throw new AppError("SQLite database could not be opened.", {
      status: 500,
      details: error instanceof Error ? error.message : String(error),
      resolution: `Check DATABASE_PATH (${filePath}) and make sure its parent directory is writable.`,
      cause: error,
    });
  }
}

/** Backward-compatible alias for callers that await a database accessor. */
export async function getDb(): Promise<SqliteDatabase> {
  return getDatabase();
}

/** Test-only connection override; the application singleton remains untouched. */
export function setDatabaseForTests(db: SqliteDatabase | null): void {
  databaseOverrideForTests = db;
}

/** Close and clear the process singleton (used on worker shutdown and in tests). */
export function closeDatabase(): void {
  databaseOverrideForTests = null;
  if (globalDatabase.__clipcraftSqliteDatabase?.open) {
    globalDatabase.__clipcraftSqliteDatabase.close();
  }
  delete globalDatabase.__clipcraftSqliteDatabase;
  delete globalDatabase.__clipcraftSqliteDatabasePath;
}

function migrateSchemaV1(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS videos (
      id TEXT PRIMARY KEY,
      original_name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_base TEXT,
      file_path TEXT NOT NULL,
      duration REAL NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      file_size INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('uploaded', 'transcribing', 'transcribed', 'failed')),
      transcript_json TEXT,
      transcription_provider TEXT,
      transcription_model TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clips (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      start REAL NOT NULL,
      end REAL NOT NULL,
      output_path TEXT,
      status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'done', 'failed')),
      progress INTEGER,
      work_cancelled INTEGER NOT NULL DEFAULT 0,
      record_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS caption_presets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      is_default INTEGER,
      created_at TEXT,
      updated_at TEXT,
      config_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS overlay_style_presets (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('hook', 'cta')),
      name TEXT NOT NULL,
      is_default INTEGER,
      created_at TEXT,
      updated_at TEXT,
      config_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS text_presets (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('hook', 'cta')),
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prompt_templates (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('viral_detection', 'hook_generation', 'cta_generation')),
      name TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      config_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 2,
      error TEXT,
      progress INTEGER NOT NULL DEFAULT 0,
      result_json TEXT,
      created_at TEXT NOT NULL,
      available_at TEXT NOT NULL,
      started_at TEXT,
      /** Opaque UUID fencing one running attempt from a later claim of the same job id. */
      claim_token TEXT,
      finished_at TEXT,
      retry_delay_ms INTEGER NOT NULL DEFAULT 2000,
      video_id TEXT,
      clip_id TEXT,
      FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
      FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS videos_created_at_idx ON videos(created_at DESC);
    CREATE INDEX IF NOT EXISTS videos_status_idx ON videos(status);
    CREATE INDEX IF NOT EXISTS clips_video_created_at_idx ON clips(video_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS clips_status_idx ON clips(status);
    CREATE INDEX IF NOT EXISTS caption_presets_default_idx ON caption_presets(is_default);
    CREATE INDEX IF NOT EXISTS overlay_style_kind_name_idx ON overlay_style_presets(kind, name);
    CREATE INDEX IF NOT EXISTS text_presets_kind_idx ON text_presets(kind);
    CREATE INDEX IF NOT EXISTS prompt_templates_type_idx ON prompt_templates(type);
    CREATE INDEX IF NOT EXISTS jobs_claim_idx ON jobs(status, type, available_at, created_at);
    CREATE INDEX IF NOT EXISTS jobs_video_idx ON jobs(video_id, status);
    CREATE INDEX IF NOT EXISTS jobs_clip_idx ON jobs(clip_id, status);
  `);
}

function normalizePresetDefaultGroup(
  db: SqliteDatabase,
  kind?: OverlayStylePreset["kind"],
): void {
  const rows = kind
    ? (db
        .prepare(
          "SELECT id, is_default, created_at, updated_at FROM overlay_style_presets WHERE kind = ? ORDER BY rowid",
        )
        .all(kind) as Array<{
        id: string;
        is_default: number | null;
        created_at: string | null;
        updated_at: string | null;
      }>)
    : (db
        .prepare(
          "SELECT id, is_default, created_at, updated_at FROM caption_presets ORDER BY rowid",
        )
        .all() as Array<{
        id: string;
        is_default: number | null;
        created_at: string | null;
        updated_at: string | null;
      }>);
  const flagged = rows.filter((row) => row.is_default === 1);
  const winner =
    flagged.sort((left, right) =>
      (right.updated_at ?? right.created_at ?? "").localeCompare(
        left.updated_at ?? left.created_at ?? "",
      ),
    )[0]?.id ?? rows[0]?.id;

  if (kind) {
    db.prepare(
      "UPDATE overlay_style_presets SET is_default = 0 WHERE kind = ?",
    ).run(kind);
    if (winner) {
      db.prepare(
        "UPDATE overlay_style_presets SET is_default = 1 WHERE id = ? AND kind = ?",
      ).run(winner, kind);
    }
  } else {
    db.prepare("UPDATE caption_presets SET is_default = 0").run();
    if (winner) {
      db.prepare("UPDATE caption_presets SET is_default = 1 WHERE id = ?").run(
        winner,
      );
    }
  }
}

/** Normalize legacy default flags before adding per-category uniqueness constraints. */
function migrateSchemaV2(db: SqliteDatabase): void {
  normalizePresetDefaultGroup(db);
  normalizePresetDefaultGroup(db, "hook");
  normalizePresetDefaultGroup(db, "cta");
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS caption_presets_single_default_idx
      ON caption_presets(is_default) WHERE is_default = 1;
    CREATE UNIQUE INDEX IF NOT EXISTS overlay_style_presets_single_default_idx
      ON overlay_style_presets(kind) WHERE is_default = 1;
  `);
}

/**
 * v3 - the automatic pipeline.
 *
 * Purely additive: one JSON column holding the per-video automation settings
 * captured at upload (auto-detect / auto-render + the AI clip options). The
 * pipeline stage itself is never stored; it is derived from the jobs and clip
 * rows that already exist (see lib/pipeline-status.ts), so an interrupted run
 * can never leave a half-written status behind.
 */
function migrateSchemaV3(db: SqliteDatabase): void {
  const hasVideos = db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'videos'`,
    )
    .get();
  if (!hasVideos) return;

  const columns = db.prepare(`PRAGMA table_info(videos)`).all() as Array<{
    name: string;
  }>;
  if (!columns.some((column) => column.name === "pipeline_json")) {
    db.exec(`ALTER TABLE videos ADD COLUMN pipeline_json TEXT`);
  }
}

/**
 * Schema v4: `app_settings`, one JSON document per Settings-page section.
 *
 * Only what the user saved lives here: no row for a section means "the built-in defaults",
 * because these five sections are NOT completed from `.env.local` (that file still owns
 * paths, models, CRF, upload limits and timeouts - everything without a form field).
 * Secrets are stored in this file for the same reason they used to live in `.env.local`:
 * the machine is the trust boundary. They are never read back out in full by an API
 * response (see `lib/app-settings.ts`).
 */
function migrateSchemaV4(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY CHECK (key IN ('pipeline', 'render', 'ai', 'worker', 'profanity')),
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

/**
 * Schema v5: the Settings page gained a sixth section - `paths` (upload /
 * generated-clips directories, FFmpeg and related runtime paths). SQLite CHECK
 * constraints cannot be altered in place, so the table is rebuilt with the
 * widened key list and the existing rows are carried over unchanged.
 */
function migrateSchemaV5(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE app_settings_v5 (
      key TEXT PRIMARY KEY CHECK (key IN ('pipeline', 'render', 'ai', 'worker', 'profanity', 'paths')),
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT INTO app_settings_v5 (key, value_json, updated_at)
      SELECT key, value_json, updated_at FROM app_settings;
    DROP TABLE app_settings;
    ALTER TABLE app_settings_v5 RENAME TO app_settings;
  `);
}

/**
 * Schema v6 - automatic B-roll.
 *
 * One additive JSON column on `clips`: the plan the `broll` job produced (images,
 * their time ranges, attribution and the crop that was applied). It lives on the
 * clip row because a clip is the review surface and the render's only input; the
 * transcript and the queue stay exactly as they were. A NULL column means "no
 * B-roll for this clip", which is what every pre-existing clip gets - their
 * rendering is unchanged.
 */
function migrateSchemaV6(db: SqliteDatabase): void {
  const hasClips = db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'clips'`,
    )
    .get();
  if (!hasClips) return;

  const columns = db.prepare(`PRAGMA table_info(clips)`).all() as Array<{
    name: string;
  }>;
  if (!columns.some((column) => column.name === "broll_json")) {
    db.exec(`ALTER TABLE clips ADD COLUMN broll_json TEXT`);
  }
}

/**
 * Schema v7: registration ordering and a cancel marker that does not mutate a
 * video's automation choices. Existing rows receive a deterministic order based
 * on their historical creation time.
 */
function migrateSchemaV7(db: SqliteDatabase): void {
  const exists = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'videos'`).get();
  if (!exists) return;
  const columns = db.prepare(`PRAGMA table_info(videos)`).all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'queue_order')) {
    db.exec(`ALTER TABLE videos ADD COLUMN queue_order INTEGER`);
    db.exec(`
      UPDATE videos AS current
      SET queue_order = (
        SELECT COUNT(*) + 1 FROM videos AS earlier
        WHERE earlier.created_at < current.created_at
           OR (earlier.created_at = current.created_at AND earlier.id < current.id)
      )
    `);
  }
  if (!columns.some((column) => column.name === 'pipeline_cancelled')) {
    db.exec(`ALTER TABLE videos ADD COLUMN pipeline_cancelled INTEGER NOT NULL DEFAULT 0`);
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS videos_queue_order_idx ON videos(queue_order);`);
  // Very old/minimal databases can contain the videos table before the queue
  // schema existed. Do not make the additive video migration depend on jobs.
  const jobsExists = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'jobs'`).get();
  if (jobsExists) {
    db.exec(`CREATE INDEX IF NOT EXISTS jobs_render_order_idx ON jobs(status, type, video_id, created_at);`);
  }
}

/**
 * Schema v8: Windows can briefly keep an FFmpeg/Chromium file handle after a
 * delete request. Persist failed removals so startup can retry rather than leaving
 * an untracked, DB-less source or output file behind.
 */
function migrateSchemaV8(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS file_cleanup (
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      last_error TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS file_cleanup_created_idx ON file_cleanup(created_at);
  `);
}

/**
 * Schema v9: an opaque claim UUID fences an old worker attempt from a newer
 * retry/re-render even when two claims happen inside the same millisecond.
 */
function migrateSchemaV9(db: SqliteDatabase): void {
  const jobs = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'jobs'`).get();
  if (!jobs) return;
  const columns = db.prepare(`PRAGMA table_info(jobs)`).all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'claim_token')) {
    db.exec(`ALTER TABLE jobs ADD COLUMN claim_token TEXT`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS jobs_claim_token_idx ON jobs(id, status, claim_token);`);
}

/**
 * Schema v10: a per-clip cancellation fence closes the hand-off race where an
 * upstream automatic job finishes just after the user cancels that clip. The
 * flag is physical (rather than presentation JSON) so queue claims can enforce
 * it atomically; only an explicit manual action clears it.
 */
function migrateSchemaV10(db: SqliteDatabase): void {
  const clips = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'clips'`).get();
  if (!clips) return;
  const columns = db.prepare(`PRAGMA table_info(clips)`).all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'work_cancelled')) {
    db.exec(`ALTER TABLE clips ADD COLUMN work_cancelled INTEGER NOT NULL DEFAULT 0`);
  }
}

/**
 * Schema v11: Settings used to persist an absolute `remotionConcurrency` tab
 * count. Phase 2 stores a portable percentage instead, so one user’s database
 * behaves proportionally after moving to a machine with a different CPU count.
 * This JSON-only migration is deliberately best effort: malformed settings keep
 * their normal defensive read fallback rather than blocking startup.
 */
function migrateSchemaV11(db: SqliteDatabase): void {
  const row = db
    .prepare(`SELECT value_json FROM app_settings WHERE key = 'worker'`)
    .get() as { value_json: string } | undefined;
  if (!row) return;

  let value: Record<string, unknown>;
  try {
    const parsed = JSON.parse(row.value_json) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    value = parsed as Record<string, unknown>;
  } catch {
    return;
  }
  if (Object.prototype.hasOwnProperty.call(value, 'remotionConcurrencyPercent')) return;
  if (!Object.prototype.hasOwnProperty.call(value, 'remotionConcurrency')) return;

  const legacy = Number(value.remotionConcurrency);
  const logicalThreads = Math.max(
    1,
    typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length,
  );
  const percent = Number.isFinite(legacy) && legacy > 0
    ? Math.max(10, Math.min(100, Math.ceil(((legacy / logicalThreads) * 100) / 5) * 5))
    : 50;
  delete value.remotionConcurrency;
  value.remotionConcurrencyPercent = percent;
  db.prepare(`UPDATE app_settings SET value_json = ?, updated_at = ? WHERE key = 'worker'`)
    .run(JSON.stringify(value), new Date().toISOString());
}

/**
 * Schema v12: locally uploaded custom font registry. Font metadata stays in
 * SQLite while the bytes live in the user-selected font directory. The unique
 * fingerprint and family/weight pair make duplicate uploads deterministic.
 */
function migrateSchemaV12(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS custom_fonts (
      id TEXT PRIMARY KEY,
      family TEXT NOT NULL,
      font_weight TEXT NOT NULL CHECK (font_weight IN ('normal', 'bold', 'extra-bold', 'black')),
      original_name TEXT NOT NULL,
      storage_name TEXT NOT NULL,
      directory TEXT NOT NULL,
      format TEXT NOT NULL CHECK (format IN ('ttf', 'otf', 'woff', 'woff2')),
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL CHECK (byte_size > 0),
      sha256 TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      UNIQUE(family COLLATE NOCASE, font_weight)
    );
    CREATE INDEX IF NOT EXISTS custom_fonts_family_idx
      ON custom_fonts(family COLLATE NOCASE, font_weight);
  `);
}

const SCHEMA_MIGRATIONS: Record<number, (db: SqliteDatabase) => void> = {
  1: migrateSchemaV1,
  2: migrateSchemaV2,
  3: migrateSchemaV3,
  4: migrateSchemaV4,
  5: migrateSchemaV5,
  6: migrateSchemaV6,
  7: migrateSchemaV7,
  8: migrateSchemaV8,
  9: migrateSchemaV9,
  10: migrateSchemaV10,
  11: migrateSchemaV11,
  12: migrateSchemaV12,
};

export function initializeSchema(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      version INTEGER NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const versionRow = db
    .prepare("SELECT version FROM schema_version WHERE id = 1")
    .get() as { version: number } | undefined;
  let version = versionRow?.version ?? 0;
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Database schema v${version} is newer than this application supports (v${CURRENT_SCHEMA_VERSION}).`,
    );
  }

  while (version < CURRENT_SCHEMA_VERSION) {
    const nextVersion = version + 1;
    const migrate = SCHEMA_MIGRATIONS[nextVersion];
    if (!migrate)
      throw new Error(`No SQLite migration exists for schema v${nextVersion}.`);

    const appliedAt = new Date().toISOString();
    version = db
      .transaction(() => {
        // Another process may have applied this migration while we waited for the
        // write lock; always re-read the version inside the transaction.
        const currentRow = db
          .prepare("SELECT version FROM schema_version WHERE id = 1")
          .get() as { version: number } | undefined;
        const currentVersion = currentRow?.version ?? 0;
        if (currentVersion >= nextVersion) return currentVersion;
        if (currentVersion !== nextVersion - 1) {
          throw new Error(
            `Unexpected SQLite schema version ${currentVersion} while applying v${nextVersion}.`,
          );
        }

        migrate(db);
        db.prepare(
          `
        INSERT INTO schema_version (id, version, applied_at)
        VALUES (1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET version = excluded.version, applied_at = excluded.applied_at
      `,
        ).run(nextVersion, appliedAt);
        return nextVersion;
      })
      .immediate();
  }
}

function serializeJson(value: unknown): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined)
    throw new Error("Cannot serialize undefined as JSON.");
  return serialized;
}

function parseJson<T>(value: string, label: string): T {
  try {
    return JSON.parse(value) as T;
  } catch (error) {
    throw new Error(
      `SQLite ${label} contains invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Stored settings, keyed by Settings-page section. Rows are written only when the user
 * saves something, and resetting a section deletes its row, which leaves the built-in
 * defaults - `.env.local` is not consulted for these keys at any point.
 *
 * A corrupt or unknown row must never take the app down, so reading is deliberately
 * forgiving: bad JSON or an unexpected shape is reported and skipped.
 */
export interface AppSettingsRow {
  key: AppSettingsSection;
  value: unknown;
  updatedAt: string;
}

export function readAppSettingsSections(): AppSettingsRow[] {
  const rows = getDatabase()
    .prepare(`SELECT key, value_json, updated_at FROM app_settings`)
    .all() as Array<{ key: string; value_json: string; updated_at: string }>;

  const sections: AppSettingsRow[] = [];
  for (const row of rows) {
    if (!APP_SETTINGS_SECTIONS.includes(row.key as AppSettingsSection))
      continue;
    try {
      sections.push({
        key: row.key as AppSettingsSection,
        value: parseJson<unknown>(row.value_json, `app_settings.${row.key}`),
        updatedAt: row.updated_at,
      });
    } catch {
      // Ignore a single broken row - the section just falls back to env/defaults.
    }
  }
  return sections;
}

/** One statement per call; `undefined` values are dropped, so rows never store noise. */
export function saveAppSettingsSection(
  key: AppSettingsSection,
  value: Record<string, unknown> | null,
): string {
  const updatedAt = new Date().toISOString();
  const db = getDatabase();

  if (!value) {
    db.prepare(`DELETE FROM app_settings WHERE key = ?`).run(key);
    return updatedAt;
  }

  const compact = Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  );

  db.prepare(
    `INSERT INTO app_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  ).run(key, serializeJson(compact), updatedAt);

  return updatedAt;
}

function seedDefaults(db: SqliteDatabase): void {
  const insertCaption = db.prepare(`
    INSERT OR IGNORE INTO caption_presets
      (id, name, is_default, created_at, updated_at, config_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertOverlay = db.prepare(`
    INSERT OR IGNORE INTO overlay_style_presets
      (id, kind, name, is_default, created_at, updated_at, config_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPrompt = db.prepare(`
    INSERT OR IGNORE INTO prompt_templates (id, type, name, updated_at, config_json)
    VALUES (?, ?, ?, ?, ?)
  `);
  const now = new Date().toISOString();

  db.transaction(() => {
    db.prepare(
      `DELETE FROM overlay_style_presets WHERE id IN (${RETIRED_OVERLAY_STYLE_PRESET_IDS.map(() => "?").join(",")})`,
    ).run(...RETIRED_OVERLAY_STYLE_PRESET_IDS);
    const shippedCaptionPresetIds = DEFAULT_CAPTION_PRESETS.map((preset) => preset._id);
    db.prepare(
      `DELETE FROM caption_presets WHERE id LIKE 'caption-theme-%' AND id NOT IN (${shippedCaptionPresetIds.map(() => "?").join(",")})`,
    ).run(...shippedCaptionPresetIds);

    let captionDefaultExists = Boolean(
      db
        .prepare("SELECT 1 FROM caption_presets WHERE is_default = 1 LIMIT 1")
        .get(),
    );
    const overlayDefaultKinds = new Set(
      (
        db
          .prepare(
            "SELECT DISTINCT kind FROM overlay_style_presets WHERE is_default = 1",
          )
          .all() as Array<{ kind: OverlayStylePreset["kind"] }>
      ).map((row) => row.kind),
    );

    for (const preset of DEFAULT_CAPTION_PRESETS) {
      const { _id, name, isDefault, createdAt, updatedAt, ...config } = preset;
      const makeDefault = isDefault === true && !captionDefaultExists;
      const result = insertCaption.run(
        _id,
        name,
        Number(makeDefault),
        createdAt ?? now,
        updatedAt ?? now,
        serializeJson(config),
      );
      if (makeDefault) {
        const promoted =
          result.changes > 0
            ? result
            : db
                .prepare(
                  `
                  UPDATE caption_presets SET is_default = 1 WHERE id = ?
                    AND NOT EXISTS (SELECT 1 FROM caption_presets WHERE is_default = 1)
                `,
                )
                .run(_id);
        if (promoted.changes > 0) captionDefaultExists = true;
      }
    }

    for (const preset of DEFAULT_OVERLAY_STYLE_PRESETS) {
      const { _id, kind, name, isDefault, createdAt, updatedAt, ...config } =
        preset;
      const makeDefault = isDefault === true && !overlayDefaultKinds.has(kind);
      const result = insertOverlay.run(
        _id,
        kind,
        name,
        Number(makeDefault),
        createdAt ?? now,
        updatedAt ?? now,
        serializeJson(config),
      );
      if (makeDefault) {
        const promoted =
          result.changes > 0
            ? result
            : db
                .prepare(
                  `
                  UPDATE overlay_style_presets SET is_default = 1 WHERE id = ? AND kind = ?
                    AND NOT EXISTS (
                      SELECT 1 FROM overlay_style_presets WHERE kind = ? AND is_default = 1
                    )
                `,
                )
                .run(_id, kind, kind);
        if (promoted.changes > 0) overlayDefaultKinds.add(kind);
      }
    }

    for (const template of DEFAULT_PROMPT_TEMPLATES) {
      const { _id, type, name, updatedAt, ...config } = template;
      insertPrompt.run(_id, type, name, updatedAt, serializeJson(config));
    }
  }).immediate();
}

function mapVideo(row: VideoRow): VideoRecord {
  return {
    _id: row.id,
    originalName: row.original_name,
    fileName: row.file_name,
    ...(row.file_base !== null ? { fileBase: row.file_base } : {}),
    filePath: row.file_path,
    duration: row.duration,
    width: row.width,
    height: row.height,
    fileSize: row.file_size,
    status: row.status,
    ...(typeof row.transcript_json === "string"
      ? {
          transcript: parseJson<TranscriptData>(
            row.transcript_json,
            "video transcript",
          ),
        }
      : {}),
    ...(row.transcription_provider !== null
      ? { transcriptionProvider: row.transcription_provider }
      : {}),
    ...(row.transcription_model !== null
      ? { transcriptionModel: row.transcription_model }
      : {}),
    ...(row.pipeline_json
      ? {
          pipeline: parseJson<PipelineOptions>(
            row.pipeline_json,
            "video pipeline",
          ),
        }
      : {}),
    queueOrder: row.queue_order,
    pipelineCancelled: row.pipeline_cancelled === 1,
    ...(row.error !== null ? { error: row.error } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** One library row: the video record (no transcript) plus its SQL clip tally. */
function mapVideoSummary(row: VideoSummaryRow): VideoListEntry {
  return {
    video: {
      _id: row.id,
      originalName: row.original_name,
      fileName: row.file_name,
      ...(row.file_base !== null ? { fileBase: row.file_base } : {}),
      filePath: row.file_path,
      duration: row.duration,
      width: row.width,
      height: row.height,
      fileSize: row.file_size,
      status: row.status,
      ...(row.transcription_provider !== null
        ? { transcriptionProvider: row.transcription_provider }
        : {}),
      ...(row.transcription_model !== null
        ? { transcriptionModel: row.transcription_model }
        : {}),
      ...(row.pipeline_json
        ? {
            pipeline: parseJson<PipelineOptions>(
              row.pipeline_json,
              "video pipeline",
            ),
          }
        : {}),
      queueOrder: row.queue_order,
      pipelineCancelled: row.pipeline_cancelled === 1,
      ...(row.error !== null ? { error: row.error } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      transcriptReady: row.transcript_ready === 1,
      transcriptSegmentCount: row.transcript_segments,
    },
    counts: {
      clips: row.clip_count,
      done: row.clip_done,
      active: row.clip_active,
      queued: row.clip_queued,
      failed: row.clip_failed,
      progress: row.clip_progress,
    },
  };
}

function mapClip(row: ClipRow): ClipRecord {
  const record = parseJson<Partial<ClipRecord>>(row.record_json, "clip record");
  // Cancellation is an operational fence, not presentation JSON. Older generic
  // record updates may have serialized this field, so the physical column is
  // always authoritative (including a deliberate false after manual resume).
  delete record.workCancelled;
  return {
    ...record,
    _id: row.id,
    videoId: row.video_id,
    start: row.start,
    end: row.end,
    ...(row.output_path !== null ? { outputPath: row.output_path } : {}),
    status: row.status,
    ...(row.progress !== null ? { progress: row.progress } : {}),
    ...(row.work_cancelled === 1 ? { workCancelled: true } : {}),
    // The plan lives in its own column, never in record_json: it is written by a
    // different job than the render, and a render must not be able to drop it.
    ...(row.broll_json
      ? { broll: parseJson<BrollPlan>(row.broll_json, "clip broll plan") }
      : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  } as ClipRecord;
}

function mapCaptionPreset(row: CaptionPresetRow): CaptionPreset {
  const config = parseJson<
    Omit<
      CaptionPreset,
      "_id" | "name" | "isDefault" | "createdAt" | "updatedAt"
    >
  >(row.config_json, "caption preset config");
  return {
    ...config,
    _id: row.id,
    name: row.name,
    ...(row.is_default !== null ? { isDefault: row.is_default === 1 } : {}),
    ...(row.created_at !== null ? { createdAt: row.created_at } : {}),
    ...(row.updated_at !== null ? { updatedAt: row.updated_at } : {}),
  };
}

function mapOverlayStylePreset(row: OverlayStylePresetRow): OverlayStylePreset {
  const config = parseJson<
    Omit<
      OverlayStylePreset,
      "_id" | "kind" | "name" | "isDefault" | "createdAt" | "updatedAt"
    >
  >(row.config_json, "overlay style preset config");
  return {
    ...config,
    _id: row.id,
    kind: row.kind,
    name: row.name,
    ...(row.is_default !== null ? { isDefault: row.is_default === 1 } : {}),
    ...(row.created_at !== null ? { createdAt: row.created_at } : {}),
    ...(row.updated_at !== null ? { updatedAt: row.updated_at } : {}),
  };
}

function mapCustomFont(row: CustomFontRow): CustomFont {
  return {
    id: row.id,
    family: row.family,
    weight: row.font_weight,
    originalName: row.original_name,
    storageName: row.storage_name,
    directory: row.directory,
    format: row.format,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    createdAt: row.created_at,
  };
}

function mapTextPreset(row: TextPresetRow): TextPreset {
  return {
    _id: row.id,
    kind: row.kind,
    text: row.text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPromptTemplate(row: PromptTemplateRow): PromptTemplate {
  const config = parseJson<
    Omit<PromptTemplate, "_id" | "type" | "name" | "updatedAt">
  >(row.config_json, "prompt template config");
  return {
    ...config,
    _id: row.id,
    type: row.type,
    name: row.name,
    updatedAt: row.updated_at,
  };
}

function serializeClipRecord(clip: ClipRecord): string {
  const record = { ...clip } as Partial<ClipRecord>;
  // Stored in the dedicated `broll_json` column (see saveClipBrollPlan).
  delete record.broll;
  delete record._id;
  delete record.videoId;
  delete record.start;
  delete record.end;
  delete record.outputPath;
  delete record.status;
  delete record.progress;
  delete record.createdAt;
  delete record.updatedAt;
  return serializeJson(record);
}

function removeJobsForRecord(
  db: SqliteDatabase,
  filter: "clip_id" | "video_id",
  id: string,
): void {
  // filter is selected from a closed union, never supplied by request data.
  db.prepare(`DELETE FROM jobs WHERE ${filter} = ?`).run(id);
}

/** All registered local custom fonts, ordered predictably for pickers. */
export async function listCustomFonts(): Promise<CustomFont[]> {
  const rows = getDatabase()
    .prepare(`SELECT * FROM custom_fonts ORDER BY family COLLATE NOCASE, font_weight, created_at`)
    .all() as CustomFontRow[];
  return rows.map(mapCustomFont);
}

export async function getCustomFont(id: string): Promise<CustomFont | null> {
  const row = getDatabase()
    .prepare(`SELECT * FROM custom_fonts WHERE id = ?`)
    .get(id) as CustomFontRow | undefined;
  return row ? mapCustomFont(row) : null;
}

/**
 * Insert one registry entry. The file writer creates the uniquely named file
 * first and removes it if this throws, so SQLite remains the source of truth.
 */
export async function saveCustomFont(font: CustomFont & { sha256: string }): Promise<CustomFont> {
  const db = getDatabase();
  try {
    db.prepare(`
      INSERT INTO custom_fonts
        (id, family, font_weight, original_name, storage_name, directory, format, mime_type, byte_size, sha256, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      font.id,
      font.family,
      font.weight,
      font.originalName,
      font.storageName,
      font.directory,
      font.format,
      font.mimeType,
      font.byteSize,
      font.sha256,
      font.createdAt,
    );
  } catch (error) {
    if ((error as { code?: string }).code?.startsWith('SQLITE_CONSTRAINT')) {
      throw new AppError('That custom font is already registered.', {
        status: 409,
        resolution: 'Use the existing family and weight in the picker, or upload a different font file.',
      });
    }
    throw error;
  }
  return { ...font };
}

/** Remove one registry entry and return it so the caller can remove its file safely. */
export async function deleteCustomFont(id: string): Promise<CustomFont | null> {
  const db = getDatabase();
  return db.transaction(() => {
    const row = db.prepare(`SELECT * FROM custom_fonts WHERE id = ?`).get(id) as CustomFontRow | undefined;
    if (!row) return null;
    db.prepare(`DELETE FROM custom_fonts WHERE id = ?`).run(id);
    return mapCustomFont(row);
  }).immediate();
}

export async function listOverlayStylePresets(
  kind?: "hook" | "cta",
): Promise<OverlayStylePreset[]> {
  const db = getDatabase();
  const rows = kind
    ? db
        .prepare(
          "SELECT * FROM overlay_style_presets WHERE kind = ? ORDER BY kind, name",
        )
        .all(kind)
    : db
        .prepare("SELECT * FROM overlay_style_presets ORDER BY kind, name")
        .all();
  return (rows as OverlayStylePresetRow[]).map(mapOverlayStylePreset);
}

export async function getOverlayStylePreset(
  id: string,
): Promise<OverlayStylePreset | null> {
  const row = getDatabase()
    .prepare("SELECT * FROM overlay_style_presets WHERE id = ?")
    .get(id) as OverlayStylePresetRow | undefined;
  return row ? mapOverlayStylePreset(row) : null;
}

export async function getDefaultOverlayStylePreset(
  kind: OverlayStylePreset["kind"],
  db: SqliteDatabase = getDatabase(),
): Promise<OverlayStylePreset | null> {
  const row = db
    .prepare(
      "SELECT * FROM overlay_style_presets WHERE kind = ? AND is_default = 1 LIMIT 1",
    )
    .get(kind) as OverlayStylePresetRow | undefined;
  return row ? mapOverlayStylePreset(row) : null;
}

export async function setDefaultOverlayStylePreset(
  id: string,
  db: SqliteDatabase = getDatabase(),
): Promise<OverlayStylePreset> {
  return db
    .transaction(() => {
      const current = db
        .prepare("SELECT kind FROM overlay_style_presets WHERE id = ?")
        .get(id) as { kind: OverlayStylePreset["kind"] } | undefined;
      if (!current) {
        throw new AppError(`Overlay style preset ${id} was not found.`, {
          status: 404,
        });
      }
      db.prepare(
        "UPDATE overlay_style_presets SET is_default = 0 WHERE kind = ? AND is_default = 1",
      ).run(current.kind);
      db.prepare(
        "UPDATE overlay_style_presets SET is_default = 1 WHERE id = ? AND kind = ?",
      ).run(id, current.kind);
      const row = db
        .prepare("SELECT * FROM overlay_style_presets WHERE id = ?")
        .get(id) as OverlayStylePresetRow;
      return mapOverlayStylePreset(row);
    })
    .immediate();
}

export async function saveOverlayStylePreset(
  preset: OverlayStylePreset,
): Promise<OverlayStylePreset> {
  const db = getDatabase();
  if (!preset._id)
    preset._id = `overlay-${Date.now()}-${Math.random().toString(36).substring(7)}`;
  preset.updatedAt = new Date().toISOString();
  if (!preset.createdAt) preset.createdAt = preset.updatedAt;
  const existing = db
    .prepare("SELECT kind FROM overlay_style_presets WHERE id = ?")
    .get(preset._id) as { kind: OverlayStylePreset["kind"] } | undefined;
  if (existing) preset.kind = existing.kind;
  const { _id, kind, name, createdAt, updatedAt, ...config } = preset;
  delete config.isDefault;

  db.prepare(
    `
    INSERT INTO overlay_style_presets
      (id, kind, name, is_default, created_at, updated_at, config_json)
    VALUES (?, ?, ?, 0, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      created_at = COALESCE(overlay_style_presets.created_at, excluded.created_at),
      updated_at = excluded.updated_at, config_json = excluded.config_json
  `,
  ).run(_id, kind, name, createdAt, updatedAt, serializeJson(config));

  return (await getOverlayStylePreset(_id)) ?? preset;
}

export async function deleteOverlayStylePreset(id: string): Promise<boolean> {
  const db = getDatabase();
  return db
    .transaction(() => {
      const existing = db
        .prepare("SELECT is_default FROM overlay_style_presets WHERE id = ?")
        .get(id) as { is_default: number | null } | undefined;
      if (!existing) return false;
      if (existing.is_default === 1) {
        throw new AppError("Default overlay style presets cannot be deleted.", {
          status: 400,
          resolution:
            "Set another preset as the default for this category before deleting this one.",
        });
      }
      db.prepare("DELETE FROM overlay_style_presets WHERE id = ?").run(id);
      return true;
    })
    .immediate();
}

/**
 * Restore the shipped overlay style presets (hook + CTA). Custom presets are kept, and so
 * is the row the user marked default; a kind with NO default at all gets its shipped one
 * back, because every render has to resolve a style for both kinds.
 */
export async function resetOverlayStylePresets(): Promise<
  OverlayStylePreset[]
> {
  const now = new Date().toISOString();
  const db = getDatabase();
  const upsert = db.prepare(`
    INSERT INTO overlay_style_presets
      (id, kind, name, is_default, created_at, updated_at, config_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      updated_at = excluded.updated_at, config_json = excluded.config_json
  `);

  db.transaction(() => {
    db.prepare(
      `DELETE FROM overlay_style_presets WHERE id IN (${RETIRED_OVERLAY_STYLE_PRESET_IDS.map(() => "?").join(",")})`,
    ).run(...RETIRED_OVERLAY_STYLE_PRESET_IDS);

    for (const preset of DEFAULT_OVERLAY_STYLE_PRESETS) {
      // The destructuring is not decoration: everything left in `config` is what lands in
      // `config_json`, so the columns and the default flag (handled below) are pulled out.
      const { _id, kind, name, isDefault, createdAt, ...config } = preset;
      void isDefault;
      upsert.run(
        _id,
        kind,
        name,
        0,
        createdAt ?? now,
        now,
        serializeJson(config),
      );
    }

    const kindsWithDefault = new Set(
      (
        db
          .prepare(
            "SELECT DISTINCT kind FROM overlay_style_presets WHERE is_default = 1",
          )
          .all() as Array<{ kind: OverlayStylePreset["kind"] }>
      ).map((row) => row.kind),
    );
    for (const preset of DEFAULT_OVERLAY_STYLE_PRESETS) {
      if (preset.isDefault !== true || kindsWithDefault.has(preset.kind))
        continue;
      db.prepare(
        "UPDATE overlay_style_presets SET is_default = 1 WHERE id = ?",
      ).run(preset._id);
      kindsWithDefault.add(preset.kind);
    }
  }).immediate();

  return listOverlayStylePresets();
}

function nextQueueOrder(db: SqliteDatabase): number {
  const row = db.prepare('SELECT COALESCE(MAX(queue_order), 0) AS value FROM videos').get() as { value: number };
  return Math.max(1, Number(row.value) + 1);
}

export async function saveVideo(video: VideoRecord): Promise<VideoRecord> {
  const db = getDatabase();
  if (!video._id) video._id = randomUUID();
  // Normalize the durable cancellation marker so callers that retain the object
  // receive the same public shape that a subsequent read returns.
  video.pipelineCancelled = Boolean(video.pipelineCancelled);
  video.updatedAt = new Date().toISOString();
  if (!video.createdAt) video.createdAt = video.updatedAt;

  db.transaction(() => {
    const existing = db.prepare('SELECT queue_order FROM videos WHERE id = ?').get(video._id) as { queue_order: number } | undefined;
    // Registration order is allocated under SQLite's write lock. An update preserves
    // its original position even if its metadata is edited later.
    video.queueOrder = existing?.queue_order ?? nextQueueOrder(db);
    db.prepare(
      `
      INSERT INTO videos (
        id, original_name, file_name, file_base, file_path, duration, width, height,
        file_size, status, transcript_json, transcription_provider, transcription_model,
        pipeline_json, queue_order, pipeline_cancelled, error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        original_name = excluded.original_name,
        file_name = excluded.file_name,
        file_base = excluded.file_base,
        file_path = excluded.file_path,
        duration = excluded.duration,
        width = excluded.width,
        height = excluded.height,
        file_size = excluded.file_size,
        status = excluded.status,
        transcript_json = COALESCE(excluded.transcript_json, videos.transcript_json),
        transcription_provider = excluded.transcription_provider,
        transcription_model = excluded.transcription_model,
        pipeline_json = COALESCE(excluded.pipeline_json, videos.pipeline_json),
        pipeline_cancelled = excluded.pipeline_cancelled,
        error = excluded.error,
        created_at = videos.created_at,
        updated_at = excluded.updated_at
    `,
    ).run(
      video._id,
      video.originalName,
      video.fileName,
      video.fileBase ?? null,
      video.filePath,
      video.duration,
      video.width,
      video.height,
      video.fileSize,
      video.status,
      video.transcript ? serializeJson(video.transcript) : null,
      video.transcriptionProvider ?? null,
      video.transcriptionModel ?? null,
      video.pipeline ? serializeJson(video.pipeline) : null,
      video.queueOrder,
      video.pipelineCancelled ? 1 : 0,
      video.error ?? null,
      video.createdAt,
      video.updatedAt,
    );
  }).immediate();

  return video;
}

/** Synchronous update helper for composing an atomic queue + video transaction. */
export function updateVideoRecordSync(
  db: SqliteDatabase,
  video: VideoRecord,
): boolean {
  video.updatedAt = new Date().toISOString();
  const result = db
    .prepare(
      `
    UPDATE videos SET
      original_name = ?, file_name = ?, file_base = ?, file_path = ?, duration = ?,
      width = ?, height = ?, file_size = ?, status = ?,
      transcript_json = COALESCE(?, transcript_json),
      transcription_provider = ?, transcription_model = ?,
      pipeline_json = COALESCE(?, pipeline_json),
      pipeline_cancelled = ?,
      error = ?, updated_at = ?
    WHERE id = ?
  `,
    )
    .run(
      video.originalName,
      video.fileName,
      video.fileBase ?? null,
      video.filePath,
      video.duration,
      video.width,
      video.height,
      video.fileSize,
      video.status,
      video.transcript ? serializeJson(video.transcript) : null,
      video.transcriptionProvider ?? null,
      video.transcriptionModel ?? null,
      video.pipeline ? serializeJson(video.pipeline) : null,
      video.pipelineCancelled ? 1 : 0,
      video.error ?? null,
      video.updatedAt,
      video._id,
    );
  return result.changes > 0;
}

/** Update-only variant for worker code; it must not resurrect a deleted video. */
export async function updateVideo(video: VideoRecord): Promise<boolean> {
  return updateVideoRecordSync(getDatabase(), video);
}

/**
 * Claim-fenced video update for a running transcription/detection attempt.
 * A stable job id can be re-used after cancellation, so both the timestamp and
 * opaque claim UUID must still match before a worker writes its result.
 */
export function updateVideoRecordForRunningJobSync(
  db: SqliteDatabase,
  video: VideoRecord,
  jobId: string,
  startedAt: string,
  claimToken?: string,
): boolean {
  video.updatedAt = new Date().toISOString();
  const result = db.prepare(`
    UPDATE videos SET
      original_name = ?, file_name = ?, file_base = ?, file_path = ?, duration = ?,
      width = ?, height = ?, file_size = ?, status = ?,
      transcript_json = COALESCE(?, transcript_json),
      transcription_provider = ?, transcription_model = ?,
      pipeline_json = COALESCE(?, pipeline_json),
      pipeline_cancelled = ?, error = ?, updated_at = ?
    WHERE id = ?
      AND EXISTS (
        SELECT 1 FROM jobs
        WHERE id = ? AND status = 'running' AND started_at = ?
          AND (? IS NULL OR claim_token = ?)
      )
  `).run(
    video.originalName,
    video.fileName,
    video.fileBase ?? null,
    video.filePath,
    video.duration,
    video.width,
    video.height,
    video.fileSize,
    video.status,
    video.transcript ? serializeJson(video.transcript) : null,
    video.transcriptionProvider ?? null,
    video.transcriptionModel ?? null,
    video.pipeline ? serializeJson(video.pipeline) : null,
    video.pipelineCancelled ? 1 : 0,
    video.error ?? null,
    video.updatedAt,
    video._id,
    jobId,
    startedAt,
    claimToken ?? null,
    claimToken ?? null,
  );
  return result.changes > 0;
}

export async function updateVideoForRunningJob(
  video: VideoRecord,
  jobId: string,
  startedAt: string,
  claimToken?: string,
): Promise<boolean> {
  return updateVideoRecordForRunningJobSync(getDatabase(), video, jobId, startedAt, claimToken);
}

export async function getVideo(id: string): Promise<VideoRecord | null> {
  const row = getDatabase()
    .prepare(`SELECT ${VIDEO_COLUMNS} FROM videos WHERE id = ?`)
    .get(id) as VideoRow | undefined;
  return row ? mapVideo(row) : null;
}

export async function listVideos(): Promise<VideoRecord[]> {
  const rows = getDatabase()
    .prepare(
      `
    SELECT ${VIDEO_COLUMNS} FROM videos ORDER BY created_at DESC
  `,
    )
    .all() as VideoRow[];
  return rows.map(mapVideo);
}

/**
 * Every video with its clip tally, without loading a single transcript. The
 * dashboard polls this, so keeping the transcript blob out of the query is what
 * makes a 2-second poll cheap on a three-hour podcast (tens of thousands of
 * words per video).
 */
export async function listVideoSummaries(): Promise<VideoListEntry[]> {
  const rows = getDatabase()
    .prepare(
      `SELECT ${VIDEO_SUMMARY_SELECT} FROM videos v ORDER BY v.created_at DESC`,
    )
    .all() as VideoSummaryRow[];
  return rows.map(mapVideoSummary);
}

/** One video + its clip tally (same cheap projection as `listVideoSummaries`). */
export async function getVideoSummary(
  id: string,
): Promise<VideoListEntry | null> {
  const row = getDatabase()
    .prepare(`SELECT ${VIDEO_SUMMARY_SELECT} FROM videos v WHERE v.id = ?`)
    .get(id) as VideoSummaryRow | undefined;
  return row ? mapVideoSummary(row) : null;
}

export async function deleteVideo(id: string): Promise<boolean> {
  const db = getDatabase();
  return db.transaction(() => {
    // Jobs can be older rows with only clip_id populated, so remove both forms
    // before FK cascade deletes the clips and hides their relationship.
    db.prepare(`DELETE FROM jobs WHERE video_id = ? OR clip_id IN (
      SELECT id FROM clips WHERE video_id = ?
    )`).run(id, id);
    return db.prepare("DELETE FROM videos WHERE id = ?").run(id).changes > 0;
  }).immediate();
}

interface RunningJobGuard {
  jobId: string;
  startedAt: string;
  claimToken?: string;
}

/**
 * Insert/update a clip while optionally fencing it to the exact running worker
 * attempt. The immediate transaction makes the guard check and the write one
 * SQLite critical section: a cancellation either happens first (no write) or
 * happens after it (and sees/cancels this newly created clip).
 */
function saveClipRecordSync(
  db: SqliteDatabase,
  clip: ClipRecord,
  guard?: RunningJobGuard,
): boolean {
  if (!clip._id) clip._id = randomUUID();
  clip.updatedAt = new Date().toISOString();
  if (!clip.createdAt) clip.createdAt = clip.updatedAt;

  let saved = false;
  db.transaction(() => {
    if (guard) {
      const current = db.prepare(`
        SELECT 1 FROM jobs
        WHERE id = ? AND status = 'running' AND started_at = ?
          AND (? IS NULL OR claim_token = ?)
      `).get(
        guard.jobId,
        guard.startedAt,
        guard.claimToken ?? null,
        guard.claimToken ?? null,
      );
      if (!current) return;
    }
    if (!clip.captionPresetId?.trim()) {
      const preset = db
        .prepare("SELECT id FROM caption_presets WHERE is_default = 1 LIMIT 1")
        .get() as { id: string } | undefined;
      if (!preset) {
        throw new AppError("No default caption preset is configured.", {
          status: 500,
        });
      }
      clip.captionPresetId = preset.id;
    }
    if (!clip.hookStylePresetId?.trim()) {
      const preset = db
        .prepare(
          "SELECT id FROM overlay_style_presets WHERE kind = 'hook' AND is_default = 1 LIMIT 1",
        )
        .get() as { id: string } | undefined;
      if (!preset) {
        throw new AppError("No default Hook style preset is configured.", {
          status: 500,
        });
      }
      clip.hookStylePresetId = preset.id;
    }
    if (!clip.ctaStylePresetId?.trim()) {
      const preset = db
        .prepare(
          "SELECT id FROM overlay_style_presets WHERE kind = 'cta' AND is_default = 1 LIMIT 1",
        )
        .get() as { id: string } | undefined;
      if (!preset) {
        throw new AppError("No default CTA style preset is configured.", {
          status: 500,
        });
      }
      clip.ctaStylePresetId = preset.id;
    }

    db.prepare(
      `
      INSERT INTO clips (${CLIP_COLUMNS})
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        video_id = excluded.video_id,
        start = excluded.start,
        end = excluded.end,
        output_path = excluded.output_path,
        status = excluded.status,
        progress = excluded.progress,
        record_json = excluded.record_json,
        -- Re-saving a clip must never delete a plan the broll job already wrote.
        broll_json = COALESCE(excluded.broll_json, clips.broll_json),
        created_at = clips.created_at,
        updated_at = excluded.updated_at
    `,
    ).run(
      clip._id,
      clip.videoId,
      clip.start,
      clip.end,
      clip.outputPath ?? null,
      clip.status,
      clip.progress ?? null,
      clip.workCancelled ? 1 : 0,
      serializeClipRecord(clip),
      clip.broll ? serializeJson(clip.broll) : null,
      clip.createdAt,
      clip.updatedAt,
    );
    saved = true;
  }).immediate();

  return saved;
}


export async function saveClip(clip: ClipRecord): Promise<ClipRecord> {
  saveClipRecordSync(getDatabase(), clip);
  return clip;
}

/** Save a detected clip only while the exact viral-detection claim is current. */
export async function saveClipForRunningJob(
  clip: ClipRecord,
  jobId: string,
  startedAt: string,
  claimToken?: string,
): Promise<boolean> {
  return saveClipRecordSync(getDatabase(), clip, { jobId, startedAt, claimToken });
}

/** Synchronous update helper for composing an atomic queue + clip transaction. */
export function updateClipRecordSync(
  db: SqliteDatabase,
  clip: ClipRecord,
): boolean {
  clip.updatedAt = new Date().toISOString();
  const result = db
    .prepare(
      `
    UPDATE clips SET
      video_id = ?, start = ?, end = ?, output_path = ?, status = ?, progress = ?,
      record_json = ?,
      broll_json = COALESCE(?, broll_json),
      updated_at = ?
    WHERE id = ?
  `,
    )
    .run(
      clip.videoId,
      clip.start,
      clip.end,
      clip.outputPath ?? null,
      clip.status,
      clip.progress ?? null,
      serializeClipRecord(clip),
      clip.broll ? serializeJson(clip.broll) : null,
      clip.updatedAt,
      clip._id,
    );
  return result.changes > 0;
}

/** Update-only variant for worker code; it must not resurrect a deleted clip. */
export async function updateClip(clip: ClipRecord): Promise<boolean> {
  return updateClipRecordSync(getDatabase(), clip);
}

/**
 * Update a clip only while this exact worker claim remains current. Re-rendering
 * reuses the stable job id, so `started_at` is the attempt token that stops an old
 * FFmpeg process from writing over a freshly queued clip.
 */
export function updateClipRecordForRunningJobSync(
  db: SqliteDatabase,
  clip: ClipRecord,
  jobId: string,
  startedAt: string,
  claimToken?: string,
): boolean {
  clip.updatedAt = new Date().toISOString();
  const result = db.prepare(`
    UPDATE clips SET
      video_id = ?, start = ?, end = ?, output_path = ?, status = ?, progress = ?,
      record_json = ?, broll_json = COALESCE(?, broll_json), updated_at = ?
    WHERE id = ?
      AND EXISTS (
        SELECT 1 FROM jobs
        WHERE id = ? AND status = 'running' AND started_at = ?
          AND (? IS NULL OR claim_token = ?)
      )
  `).run(
    clip.videoId,
    clip.start,
    clip.end,
    clip.outputPath ?? null,
    clip.status,
    clip.progress ?? null,
    serializeClipRecord(clip),
    clip.broll ? serializeJson(clip.broll) : null,
    clip.updatedAt,
    clip._id,
    jobId,
    startedAt,
    claimToken ?? null,
    claimToken ?? null,
  );
  return result.changes > 0;
}

export async function updateClipForRunningJob(
  clip: ClipRecord,
  jobId: string,
  startedAt: string,
  claimToken?: string,
): Promise<boolean> {
  return updateClipRecordForRunningJobSync(getDatabase(), clip, jobId, startedAt, claimToken);
}

export interface CancelledWorkResult {
  found: boolean;
  jobsFailed: number;
  clipsFailed: number;
}

function cancelledClipRecordJson(recordJson: string): string {
  const record = parseJson<Partial<ClipRecord>>(recordJson, 'clip record');
  record.error = 'Cancelled by user.';
  record.cancelling = false;
  return serializeJson(record);
}

/** Atomically terminally fail queued/running B-roll and render work for one clip. */
export function cancelClipWorkSync(db: SqliteDatabase, clipId: string): CancelledWorkResult {
  return db.transaction(() => {
    const row = db.prepare('SELECT record_json FROM clips WHERE id = ?').get(clipId) as { record_json: string } | undefined;
    if (!row) return { found: false, jobsFailed: 0, clipsFailed: 0 };
    const now = new Date().toISOString();
    const jobs = db.prepare(`
      UPDATE jobs SET status = 'failed', error = 'Cancelled by user.', progress = 0,
        finished_at = ?, started_at = NULL, claim_token = NULL
      WHERE clip_id = ? AND type IN ('clip-processing', 'broll')
        AND status IN ('queued', 'running')
    `).run(now, clipId).changes;
    const clips = db.prepare(`
      UPDATE clips SET status = 'failed', progress = 0, work_cancelled = 1,
        record_json = ?, updated_at = ?
      WHERE id = ?
    `).run(cancelledClipRecordJson(row.record_json), now, clipId).changes;
    return { found: true, jobsFailed: jobs, clipsFailed: clips };
  }).immediate();
}

/** Atomically cancel every queue step for one video without changing its saved automation options. */
export function cancelVideoPipelineSync(db: SqliteDatabase, videoId: string): CancelledWorkResult {
  return db.transaction(() => {
    const video = db.prepare('SELECT id FROM videos WHERE id = ?').get(videoId) as { id: string } | undefined;
    if (!video) return { found: false, jobsFailed: 0, clipsFailed: 0 };
    const now = new Date().toISOString();
    const jobs = db.prepare(`
      UPDATE jobs SET status = 'failed', error = 'Cancelled by user.', progress = 0,
        finished_at = ?, started_at = NULL, claim_token = NULL
      WHERE (video_id = ? OR clip_id IN (SELECT id FROM clips WHERE video_id = ?))
        AND type IN ('transcription', 'viral-detection', 'broll', 'clip-processing')
        AND status IN ('queued', 'running')
    `).run(now, videoId, videoId).changes;
    const clipRows = db.prepare(`SELECT id, record_json FROM clips WHERE video_id = ? AND status IN ('pending', 'processing')`).all(videoId) as Array<{ id: string; record_json: string }>;
    const updateClipCancelled = db.prepare(`
      UPDATE clips SET status = 'failed', progress = 0, work_cancelled = 1,
        record_json = ?, updated_at = ? WHERE id = ?
    `);
    for (const clip of clipRows) updateClipCancelled.run(cancelledClipRecordJson(clip.record_json), now, clip.id);
    db.prepare(`UPDATE videos SET pipeline_cancelled = 1, error = 'Cancelled by user.', updated_at = ? WHERE id = ?`).run(now, videoId);
    return { found: true, jobsFailed: jobs, clipsFailed: clipRows.length };
  }).immediate();
}

export async function getClip(id: string): Promise<ClipRecord | null> {
  const row = getDatabase()
    .prepare(`SELECT ${CLIP_COLUMNS} FROM clips WHERE id = ?`)
    .get(id) as ClipRow | undefined;
  return row ? mapClip(row) : null;
}

export async function listClips(videoId?: string): Promise<ClipRecord[]> {
  const rows = videoId
    ? getDatabase()
        .prepare(
          `SELECT ${CLIP_COLUMNS} FROM clips WHERE video_id = ? ORDER BY created_at DESC`,
        )
        .all(videoId)
    : getDatabase()
        .prepare(`SELECT ${CLIP_COLUMNS} FROM clips ORDER BY created_at DESC`)
        .all();
  return (rows as ClipRow[]).map(mapClip);
}

export async function deleteClip(id: string): Promise<boolean> {
  const db = getDatabase();
  return db.transaction(() => {
    removeJobsForRecord(db, "clip_id", id);
    return db.prepare("DELETE FROM clips WHERE id = ?").run(id).changes > 0;
  }).immediate();
}

/**
 * Write (or clear) the B-roll plan of one clip. Separate from `updateClip` so the
 * broll job and a concurrent render can never overwrite each other's fields: the
 * plan column is touched by exactly one writer.
 */
export function saveClipBrollPlanSync(
  db: SqliteDatabase,
  clipId: string,
  plan: BrollPlan | null,
  status: ClipRecord["brollStatus"] = plan ? "done" : "pending",
  error?: string,
): boolean {
  const result = db
    .prepare(
      `UPDATE clips SET broll_json = ?, updated_at = ? WHERE id = ?`,
    )
    .run(plan ? serializeJson(plan) : null, new Date().toISOString(), clipId);
  if (result.changes === 0) return false;

  // `brollStatus` / `brollError` are presentation fields on the clip record; keep
  // them in record_json so the grid does not need a second query per tile.
  const row = db
    .prepare(`SELECT record_json FROM clips WHERE id = ?`)
    .get(clipId) as { record_json: string } | undefined;
  if (!row) return true;
  const record = parseJson<Partial<ClipRecord>>(row.record_json, "clip record");
  record.brollStatus = status;
  if (error) record.brollError = error;
  else delete record.brollError;
  db.prepare(`UPDATE clips SET record_json = ? WHERE id = ?`).run(
    serializeJson(record),
    clipId,
  );
  return true;
}

export async function saveClipBrollPlan(
  clipId: string,
  plan: BrollPlan | null,
  status: ClipRecord["brollStatus"] = plan ? "done" : "pending",
  error?: string,
): Promise<boolean> {
  return saveClipBrollPlanSync(getDatabase(), clipId, plan, status, error);
}

/** B-roll equivalent of the render claim guard: stale planners cannot save a plan. */
export function saveClipBrollPlanForRunningJobSync(
  db: SqliteDatabase,
  clipId: string,
  plan: BrollPlan | null,
  status: ClipRecord["brollStatus"],
  error: string | undefined,
  jobId: string,
  startedAt: string,
  claimToken?: string,
): boolean {
  return db.transaction(() => {
    const row = db.prepare(`SELECT record_json FROM clips WHERE id = ? AND EXISTS (
      SELECT 1 FROM jobs
      WHERE id = ? AND status = 'running' AND started_at = ?
        AND (? IS NULL OR claim_token = ?)
    )`).get(clipId, jobId, startedAt, claimToken ?? null, claimToken ?? null) as { record_json: string } | undefined;
    if (!row) return false;
    const now = new Date().toISOString();
    const updated = db.prepare(`UPDATE clips SET broll_json = ?, updated_at = ? WHERE id = ? AND EXISTS (
      SELECT 1 FROM jobs
      WHERE id = ? AND status = 'running' AND started_at = ?
        AND (? IS NULL OR claim_token = ?)
    )`).run(
      plan ? serializeJson(plan) : null,
      now,
      clipId,
      jobId,
      startedAt,
      claimToken ?? null,
      claimToken ?? null,
    );
    if (updated.changes === 0) return false;
    const record = parseJson<Partial<ClipRecord>>(row.record_json, 'clip record');
    record.brollStatus = status;
    if (error) record.brollError = error;
    else delete record.brollError;
    return db.prepare(`UPDATE clips SET record_json = ? WHERE id = ? AND EXISTS (
      SELECT 1 FROM jobs
      WHERE id = ? AND status = 'running' AND started_at = ?
        AND (? IS NULL OR claim_token = ?)
    )`).run(
      serializeJson(record),
      clipId,
      jobId,
      startedAt,
      claimToken ?? null,
      claimToken ?? null,
    ).changes > 0;
  })();
}

export async function saveClipBrollPlanForRunningJob(
  clipId: string,
  plan: BrollPlan | null,
  status: ClipRecord["brollStatus"],
  error: string | undefined,
  jobId: string,
  startedAt: string,
  claimToken?: string,
): Promise<boolean> {
  return saveClipBrollPlanForRunningJobSync(
    getDatabase(), clipId, plan, status, error, jobId, startedAt, claimToken,
  );
}

/** The stored plan for one clip, without loading the whole record. */
export async function getClipBrollPlan(clipId: string): Promise<BrollPlan | null> {
  const row = getDatabase()
    .prepare(`SELECT broll_json FROM clips WHERE id = ?`)
    .get(clipId) as { broll_json: string | null } | undefined;
  if (!row?.broll_json) return null;
  return parseJson<BrollPlan>(row.broll_json, "clip broll plan");
}

export interface FileCleanupRecord {
  id: string;
  path: string;
  kind: string;
  lastError?: string;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

/** Persist a filesystem removal that Windows/AV/FFmpeg still has open. */
export function enqueueFileCleanupSync(
  db: SqliteDatabase,
  filePath: string,
  kind: string,
  error?: string,
): void {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO file_cleanup (id, path, kind, last_error, attempts, created_at, updated_at)
    VALUES (?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(path) DO UPDATE SET
      kind = excluded.kind,
      last_error = excluded.last_error,
      attempts = file_cleanup.attempts + 1,
      updated_at = excluded.updated_at
  `).run(randomUUID(), filePath, kind, error ?? null, now, now);
}

export async function enqueueFileCleanup(filePath: string, kind: string, error?: string): Promise<void> {
  enqueueFileCleanupSync(getDatabase(), filePath, kind, error);
}

export function listFileCleanupSync(db: SqliteDatabase, limit = 250): FileCleanupRecord[] {
  const rows = db.prepare(`
    SELECT id, path, kind, last_error, attempts, created_at, updated_at
    FROM file_cleanup ORDER BY created_at ASC LIMIT ?
  `).all(Math.max(1, Math.min(1000, Math.floor(limit)))) as Array<{
    id: string; path: string; kind: string; last_error: string | null;
    attempts: number; created_at: string; updated_at: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    path: row.path,
    kind: row.kind,
    ...(row.last_error ? { lastError: row.last_error } : {}),
    attempts: row.attempts,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function listFileCleanup(limit = 250): Promise<FileCleanupRecord[]> {
  return listFileCleanupSync(getDatabase(), limit);
}

export function clearFileCleanupSync(db: SqliteDatabase, id: string): boolean {
  return db.prepare('DELETE FROM file_cleanup WHERE id = ?').run(id).changes > 0;
}

export async function clearFileCleanup(id: string): Promise<boolean> {
  return clearFileCleanupSync(getDatabase(), id);
}

export async function listPromptTemplates(): Promise<PromptTemplate[]> {
  const rows = getDatabase()
    .prepare("SELECT * FROM prompt_templates ORDER BY rowid")
    .all() as PromptTemplateRow[];
  return rows.map(mapPromptTemplate);
}

export async function getPromptTemplate(
  typeOrId: string,
): Promise<PromptTemplate | null> {
  const row = getDatabase()
    .prepare(
      `
    SELECT * FROM prompt_templates
    WHERE id = ? OR type = ?
    ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, rowid
    LIMIT 1
  `,
    )
    .get(typeOrId, typeOrId, typeOrId) as PromptTemplateRow | undefined;
  return row ? mapPromptTemplate(row) : null;
}

export async function savePromptTemplate(
  template: PromptTemplate,
): Promise<PromptTemplate> {
  const db = getDatabase();
  template.updatedAt = new Date().toISOString();
  const { _id, type, name, updatedAt, ...config } = template;

  db.prepare(
    `
    INSERT INTO prompt_templates (id, type, name, updated_at, config_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      type = excluded.type, name = excluded.name, updated_at = excluded.updated_at,
      config_json = excluded.config_json
  `,
  ).run(_id, type, name, updatedAt, serializeJson(config));

  return template;
}

/** Restore built-ins; edits to unrelated/custom template rows are preserved. */
export async function resetPromptTemplates(): Promise<PromptTemplate[]> {
  const db = getDatabase();
  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO prompt_templates (id, type, name, updated_at, config_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      type = excluded.type, name = excluded.name, updated_at = excluded.updated_at,
      config_json = excluded.config_json
  `);

  db.transaction(() => {
    for (const template of DEFAULT_PROMPT_TEMPLATES) {
      const { _id, type, name, ...config } = template;
      upsert.run(_id, type, name, now, serializeJson(config));
    }
  })();

  return DEFAULT_PROMPT_TEMPLATES.map((template) => ({
    ...template,
    updatedAt: now,
  }));
}

export async function listCaptionPresets(): Promise<CaptionPreset[]> {
  const rows = getDatabase()
    .prepare("SELECT * FROM caption_presets ORDER BY rowid")
    .all() as CaptionPresetRow[];
  return rows.map(mapCaptionPreset);
}

export async function getCaptionPreset(
  id: string,
): Promise<CaptionPreset | null> {
  const row = getDatabase()
    .prepare("SELECT * FROM caption_presets WHERE id = ?")
    .get(id) as CaptionPresetRow | undefined;
  return row ? mapCaptionPreset(row) : null;
}

export async function getDefaultCaptionPreset(
  db: SqliteDatabase = getDatabase(),
): Promise<CaptionPreset | null> {
  const row = db
    .prepare("SELECT * FROM caption_presets WHERE is_default = 1 LIMIT 1")
    .get() as CaptionPresetRow | undefined;
  return row ? mapCaptionPreset(row) : null;
}

export async function setDefaultCaptionPreset(
  id: string,
  db: SqliteDatabase = getDatabase(),
): Promise<CaptionPreset> {
  return db
    .transaction(() => {
      const exists = db
        .prepare("SELECT 1 FROM caption_presets WHERE id = ?")
        .get(id);
      if (!exists) {
        throw new AppError(`Caption preset ${id} was not found.`, {
          status: 404,
        });
      }
      db.prepare(
        "UPDATE caption_presets SET is_default = 0 WHERE is_default = 1",
      ).run();
      db.prepare("UPDATE caption_presets SET is_default = 1 WHERE id = ?").run(
        id,
      );
      const row = db
        .prepare("SELECT * FROM caption_presets WHERE id = ?")
        .get(id) as CaptionPresetRow;
      return mapCaptionPreset(row);
    })
    .immediate();
}

export async function saveCaptionPreset(
  preset: CaptionPreset,
): Promise<CaptionPreset> {
  const db = getDatabase();
  const now = new Date().toISOString();
  preset.updatedAt = now;
  if (!preset.createdAt) preset.createdAt = now;
  const { _id, name, createdAt, updatedAt, ...config } = preset;
  delete config.isDefault;

  db.prepare(
    `
    INSERT INTO caption_presets (id, name, is_default, created_at, updated_at, config_json)
    VALUES (?, ?, 0, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      created_at = COALESCE(caption_presets.created_at, excluded.created_at),
      updated_at = excluded.updated_at, config_json = excluded.config_json
  `,
  ).run(_id, name, createdAt, updatedAt, serializeJson(config));

  return (await getCaptionPreset(_id)) ?? preset;
}

/** Replace every stored caption preset with the current shipped code defaults. */
export async function resetCaptionPresets(): Promise<CaptionPreset[]> {
  const db = getDatabase();
  const now = new Date().toISOString();
  const insert = db.prepare(`
    INSERT INTO caption_presets (id, name, is_default, created_at, updated_at, config_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  db.transaction(() => {
    db.prepare("DELETE FROM caption_presets").run();

    for (const preset of DEFAULT_CAPTION_PRESETS) {
      const { _id, name, isDefault, createdAt, updatedAt, ...config } = preset;
      void updatedAt;
      insert.run(
        _id,
        name,
        isDefault === true ? 1 : 0,
        createdAt ?? now,
        now,
        serializeJson(config),
      );
    }
  }).immediate();

  return listCaptionPresets();
}

export async function deleteCaptionPreset(id: string): Promise<boolean> {
  const db = getDatabase();
  return db
    .transaction(() => {
      const existing = db
        .prepare("SELECT is_default FROM caption_presets WHERE id = ?")
        .get(id) as { is_default: number | null } | undefined;
      if (!existing) return false;
      if (existing.is_default === 1) {
        throw new AppError("Default caption presets cannot be deleted.", {
          status: 400,
          resolution:
            "Set another caption preset as the default before deleting this one.",
        });
      }
      db.prepare("DELETE FROM caption_presets WHERE id = ?").run(id);
      return true;
    })
    .immediate();
}

export async function listTextPresets(
  kind?: TextPreset["kind"],
): Promise<TextPreset[]> {
  const rows = kind
    ? getDatabase()
        .prepare("SELECT * FROM text_presets WHERE kind = ? ORDER BY rowid")
        .all(kind)
    : getDatabase().prepare("SELECT * FROM text_presets ORDER BY rowid").all();
  return (rows as TextPresetRow[]).map(mapTextPreset);
}

export async function getTextPreset(id: string): Promise<TextPreset | null> {
  const row = getDatabase()
    .prepare("SELECT * FROM text_presets WHERE id = ?")
    .get(id) as TextPresetRow | undefined;
  return row ? mapTextPreset(row) : null;
}

export async function saveTextPreset(preset: TextPreset): Promise<TextPreset> {
  const db = getDatabase();
  const now = new Date().toISOString();
  preset.updatedAt = now;
  if (!preset.createdAt) preset.createdAt = now;

  db.prepare(
    `
    INSERT INTO text_presets (id, kind, text, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      kind = excluded.kind, text = excluded.text,
      created_at = text_presets.created_at, updated_at = excluded.updated_at
  `,
  ).run(
    preset._id,
    preset.kind,
    preset.text,
    preset.createdAt,
    preset.updatedAt,
  );

  return preset;
}

export async function deleteTextPreset(id: string): Promise<boolean> {
  getDatabase().prepare("DELETE FROM text_presets WHERE id = ?").run(id);
  return true;
}
