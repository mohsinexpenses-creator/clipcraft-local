import assert from 'node:assert/strict';
import test from 'node:test';
import { applyClipEdits, sanitizeClipEdits } from '../lib/clip-edits';
import type { ClipRecord } from '../lib/types';
import { validClip } from './viral-fixtures';
import {
  resolveBrollOptions,
  sanitizePipelineOptions,
  sanitizeViralOptions,
} from '../lib/pipeline-defaults';
import { DEFAULT_BROLL_OPTIONS, DEFAULT_VIRAL_OPTIONS } from '../lib/types';

/**
 * The automatic pipeline reads its settings from untrusted input in three
 * places (upload body, detect request body, video PATCH), all of which funnel
 * into these two validators.
 */

test('empty input still produces a complete, valid pipeline configuration', () => {
  const pipeline = sanitizePipelineOptions({});

  assert.deepEqual(pipeline, {
    autoDetect: true,
    autoRender: true,
    viral: { ...DEFAULT_VIRAL_OPTIONS },
    broll: { ...DEFAULT_BROLL_OPTIONS },
  });
});

test('b-roll options are clamped, de-duplicated and provider-filtered', () => {
  const resolved = resolveBrollOptions({
    autoBroll: 'false',
    enableFullscreen: false,
    enableLandscape: 'true',
    minImages: 40,
    maxImages: 2,
    sfx: 'nope',
    // Entity providers and legacy IDs are filtered; duplicates are dropped.
    providerOrder: ['unsplash', 'wikipedia', 'wikimedia', 'openverse', 'unsplash', 'bogus'],
  });

  assert.equal(resolved.autoBroll, false);
  assert.equal(resolved.enableFullscreen, false);
  assert.equal(resolved.enableLandscape, true);
  assert.equal(resolved.minImages, 30, 'the per-60s minimum setting is clamped');
  assert.equal('maxImages' in resolved, false, 'there is no maximum image setting');
  assert.equal(resolved.sfx, true, 'unparsable flag keeps the default');
  assert.deepEqual(resolved.providerOrder, ['unsplash']);
  const minimumBroll = resolveBrollOptions({ minImages: 1, maxImages: 1 });
  assert.equal(minimumBroll.minImages, 15, 'the per-60s target cannot be lowered below fifteen');
  assert.equal('maxImages' in minimumBroll, false, 'legacy maximum input is ignored');
  assert.deepEqual(
    resolveBrollOptions({ providerOrder: ['wikimedia', 'openverse'] }).providerOrder,
    ['pexels', 'pixabay', 'unsplash'],
    'legacy entity source IDs are filtered and default stock order is restored',
  );

  assert.deepEqual(resolveBrollOptions({ providerOrder: [] }).providerOrder, [
    'pexels',
    'pixabay',
    'unsplash',
  ]);
  assert.deepEqual(resolveBrollOptions(null), DEFAULT_BROLL_OPTIONS);
});

test('a pipeline document from before B-roll existed still gets valid b-roll defaults', () => {
  const legacy = sanitizePipelineOptions({ autoDetect: false, autoRender: false, viral: { clipCount: 4 } });
  assert.equal(legacy.autoDetect, false);
  assert.deepEqual(legacy.broll, DEFAULT_BROLL_OPTIONS);
});

test('garbage and out-of-range numbers are clamped, never trusted', () => {
  const options = sanitizeViralOptions({
    clipCount: 9999,
    minClipDuration: '3',
    includeHookText: 'false',
    includeCta: 'yes please',
  });

  assert.equal(options.clipCount, 25, 'clipCount is capped at the UI maximum');
  assert.equal(options.minClipDuration, 5, 'minClipDuration is clamped up to the floor');
  assert.equal(options.maxClipDuration, DEFAULT_VIRAL_OPTIONS.maxClipDuration, 'max stays fixed');
  assert.equal(options.includeHookText, false, '"false" means off');
  assert.equal(options.includeCta, true, 'unparsable flag keeps the default');
});

test('a nested { options } body is unwrapped the way the dashboard sends it', () => {
  const options = sanitizeViralOptions({ options: { clipCount: 4, minClipDuration: 45 } });

  assert.equal(options.clipCount, 4);
  assert.equal(options.minClipDuration, 45);
});

test('clip edits are validated and the empty-hook convention is enforced', () => {
  const edits = sanitizeClipEdits(
    { start: '10.5', end: '70.25', hookText: '  ', ctaText: ' FOLLOW FOR MORE ', layout: 'split-screen' },
    { duration: 600 }
  );

  assert.equal(edits.start, 10.5);
  assert.equal(edits.end, 70.25);
  assert.equal(edits.hookDuration, 0, 'empty hook text means no hook intro');
  assert.equal(edits.ctaText, 'FOLLOW FOR MORE');
  assert.equal(edits.layout, 'split-screen');
});

test('a non-empty hook text without an explicit duration re-enables the hook intro', () => {
  const edits = sanitizeClipEdits({ hookText: 'WATCH THIS' });

  assert.equal(edits.hookDuration, 3);
});

test('clip title edits update packaging without replacing other AI analysis', () => {
  const clip = { aiAnalysis: validClip() } as unknown as ClipRecord;
  const edits = sanitizeClipEdits({ title: 'The Stripper\'s Number Sparks a Love Is Blind Debate' });
  const updated = applyClipEdits(clip, edits);

  assert.equal(updated.aiAnalysis?.viral_packaging.video_title, 'The Stripper\'s Number Sparks a Love Is Blind Debate');
  assert.equal(updated.aiAnalysis?.rank, clip.aiAnalysis?.rank);
  assert.throws(() => sanitizeClipEdits({ title: '  ' }), /cannot be empty/);
});

test('hook timestamps are sanitized and applied to the existing AI analysis', () => {
  const clip = { aiAnalysis: validClip() } as unknown as ClipRecord;
  const edits = sanitizeClipEdits({ hookStart: '18.25', hookEnd: '22.5' });
  const updated = applyClipEdits(clip, edits);

  assert.deepEqual(updated.aiAnalysis?.hook_line_analysis.hook_timestamp, {
    start: '18.25s',
    end: '22.5s',
  });
  assert.equal(updated.aiAnalysis?.rank, clip.aiAnalysis?.rank);
});

test('hook timestamps must be a complete increasing pair, or both may be cleared', () => {
  assert.throws(() => sanitizeClipEdits({ hookStart: '4' }), /needs both/);
  assert.throws(() => sanitizeClipEdits({ hookStart: '8', hookEnd: '7' }), /after its start time/);
  assert.deepEqual(sanitizeClipEdits({ hookStart: '', hookEnd: '' }), {
    hookStart: '',
    hookEnd: '',
  });
});

test('impossible clip windows are rejected with an actionable error', () => {
  assert.throws(() => sanitizeClipEdits({ start: 30, end: 30 }), /after its start time/);
  assert.throws(() => sanitizeClipEdits({ start: -1, end: 20 }), /cannot be negative/);
  assert.throws(() => sanitizeClipEdits({ start: 0 }), /both "start" and "end"/);
  assert.throws(() => sanitizeClipEdits({ start: 0, end: 700 }, { duration: 600 }), /past the end of the source video/);
  assert.throws(() => sanitizeClipEdits({ start: 'abc', end: 20 }), /not a number/);
});
