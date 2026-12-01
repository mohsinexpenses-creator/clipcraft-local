/**
 * Build one clip's B-roll plan.
 *
 * This is the orchestration layer: analysis -> Wikipedia/stock search -> download ->
 * preparation -> scheduling. Every side effect is injected as a small function,
 * so the whole flow is unit-tested offline.
 *
 * Order matters and follows the brief:
 *   1. named entities use their Wikipedia article image (a stock lookalike would
 *      be a different person/place, so it is never substituted);
 *   2. keyword moments are filled from stock providers, with the configured
 *      provider order and quota fall-through;
 *   3. the scheduler places what survived on the render timeline.
 *
 * The renderer only ever reads the resulting plan.
 */

import { RenderCancelledError } from "../errors";
import type {
  BrollEntityType,
  BrollItem,
  BrollOptions,
  BrollPlan,
  BrollSkip,
  WordTimestamp,
} from "../types";
import {
  concretePhraseMoments,
  deriveFallbackKeywords,
  type BrollAnalysis,
} from "./analysis";
import { planCardRect, type FaceZoneRect } from "./card";
import {
  brollImageBudget,
  SCHEDULE_RULES,
  scheduleBroll,
  type BrollCandidateInput,
} from "./scheduler";
import type { BrollCandidate } from "./providers/types";
import {
  attributionFor,
  candidateChoiceScore,
  isUsableCardImage,
  looksTextHeavy,
} from "./providers/types";
import { frameDeltaMs } from "./sync";
import type { StockSearchResult } from "./providers/stock";
import {
  getBrollImagePreparationConcurrency,
  mapWithConcurrency,
} from "./preparation";
import { log } from "../logger";

/** An image that is downloaded, prepared and ready to be painted. */
export interface PreparedBrollImage {
  cacheKey: string;
  /**
   * Original download in the cache dir (file name only). Filled in from
   * `download()` by the plan builder; a prepare step may omit it.
   */
  sourceFile?: string;
  /** Prepared JPEG the renderer paints (file name only). */
  renderFile: string;
  crop?: import("../types").BrollCropPlan;
}

export interface BrollPlanDeps {
  analyze(input: {
    clipDuration: number;
    words: WordTimestamp[];
    entityBudget: number;
    keywordBudget: number;
    keywordMin: number;
  }): Promise<BrollAnalysis>;
  findEntityImage(title: string): Promise<BrollCandidate | null>;
  searchStock(query: string): Promise<StockSearchResult>;
  download(
    candidate: BrollCandidate,
  ): Promise<{ cacheKey: string; sourceFile: string; bytes: Buffer }>;
  prepareFullscreen(
    bytes: Buffer,
    entityType: BrollEntityType,
    cacheKey: string,
  ): Promise<PreparedBrollImage>;
  prepareCard(bytes: Buffer, cacheKey: string): Promise<PreparedBrollImage>;
  now?: () => Date;
}

export interface BrollPlanInput {
  clipDuration: number;
  hookDuration: number;
  words: WordTimestamp[];
  options: BrollOptions;
  trigger: BrollPlan["trigger"];
  /** The caption block, so a card never covers it. */
  captionBand: { top: number; bottom: number };
  /** Face boxes on the canvas, so a card never covers one. */
  faceZones?: FaceZoneRect[];
  /** Output frame rate, so an anchor start lands on the frame grid (Phase 4a). */
  fps?: number;
  /** Worker-owned cancellation signal for CPU/network planning stages. */
  signal?: AbortSignal;
}

/** Full-screen images are worth more than a stock card (used for slot priority). */
export const ENTITY_PRIORITY = 100;
export const CARD_PRIORITY = 50;
/** Cards whose relevance is below this are not illustrated at all (Phase 4c). */
export const MIN_CARD_RELEVANCE = 4;
/** Limit named-entity images per clip. */
export const MAX_ENTITIES_PER_CLIP = 4;
/** Stock candidates kept per keyword (the first is used, the rest are replacements). */
export const CARD_CANDIDATES_PER_KEYWORD = 3;

const STOCK_QUERY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  america: ["American flag", "United States flag"],
  accountability: ["accountability meeting", "board meeting"],
  board: ["board meeting", "boardroom"],
  surgery: ["surgeon operating room", "operating room surgery", "surgical procedure"],
  "holy ghost": ["holy spirit", "Christian Holy Spirit", "Holy Spirit stained glass"],
  god: ["Christian church", "church", "holy spirit"],
  sunday: ["church service", "Sunday church service", "church"],
  surgeon: ["doctor", "surgery", "surgeon operating room"],
  spirit: ["holy spirit", "spirituality"],
  degrees: ["diploma", "graduation certificate"],
  degree: ["diploma", "graduation certificate"],
};

function stockQueryAliases(query: string): readonly string[] {
  return STOCK_QUERY_ALIASES[query.trim().toLowerCase()] ?? [];
}

/**
 * Build the plan. Provider failures skip only the affected item; the rest of the
 * clip still gets its B-roll.
 */
export async function buildBrollPlan(
  input: BrollPlanInput,
  deps: BrollPlanDeps,
): Promise<BrollPlan> {
  const throwIfCancelled = (): void => {
    if (input.signal?.aborted) throw new RenderCancelledError();
  };
  throwIfCancelled();
  const now = deps.now ?? (() => new Date());
  const options = input.options;
  const notes: string[] = [];
  const describe = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const skipped: BrollSkip[] = [];
  const budget = brollImageBudget(
    input.clipDuration,
    options.minImages,
  );
  const fallbackMinSpacingSeconds =
    input.clipDuration / Math.max(1, budget.targetMin);

  const entityBudget = options.enableFullscreen
    ? Math.min(budget.targetMin, MAX_ENTITIES_PER_CLIP)
    : 0;
  const keywordBudget = options.enableLandscape ? budget.targetMin : 0;

  /* ----------------------------- 1. analysis ---------------------------- */

  let analysis: BrollAnalysis;
  let analysisFailed = false;
  const analyzeOnce = () =>
    deps.analyze({
      clipDuration: input.clipDuration,
      words: input.words,
      entityBudget,
      keywordBudget,
      keywordMin: keywordBudget > 0 ? budget.targetMin : 0,
    });
  try {
    analysis = await analyzeOnce();
    log.tagged(
      `[broll] Analysis: ${analysis.entities.length} entit(ies), ${analysis.broll.length} keyword moment(s).`,
    );
  } catch (error) {
    if (error instanceof RenderCancelledError || input.signal?.aborted) throw new RenderCancelledError();
    const message = error instanceof Error ? error.message : String(error);
    // Phase 4d: ONE retry on the next model in the chain. `completeWithFallback`
    // walks the chain per request, but a parse failure or a truncated JSON answer
    // can still be model-specific, and a second try is far cheaper than a clip
    // with no B-roll.
    let retried: BrollAnalysis | null = null;
    try {
      log.tagged(`[broll] Analysis failed (${message}); retrying once on the next model.`);
      retried = await analyzeOnce();
    } catch (retryError) {
      if (retryError instanceof RenderCancelledError || input.signal?.aborted) {
        throw new RenderCancelledError();
      }
    }
    if (retried) {
      analysis = retried;
      notes.push(`AI analysis needed a retry (${message}).`);
      log.tagged(
        `[broll] Analysis (retry): ${retried.entities.length} entit(ies), ${retried.broll.length} keyword moment(s).`,
      );
    } else {
      analysisFailed = true;
      notes.push(
        `AI analysis failed twice (${message}); using concrete transcript nouns only.`,
      );
      skipped.push({ stage: "analysis", reason: message });
      analysis = deriveFallbackKeywords(
        input.words,
        input.clipDuration,
        keywordBudget,
        { minSpacingSeconds: fallbackMinSpacingSeconds },
      );
    }
  }

  if (analysisFailed && analysis.broll.length === 0) {
    log.tagged(
      `[broll] no relevant cards (analysis unavailable): ${
        input.words.length === 0 ? "no transcript words" : "no concrete noun in the clip"
      }.`,
    );
  }

  // A provider that answers with nothing usable still leaves the clip without
  // cards; top the keyword list up from the transcript when it is short.
  const eligibleKeywordCount = analysis.broll.filter(
    (moment) => moment.synthetic === true || (moment.relevance ?? 3) >= MIN_CARD_RELEVANCE,
  ).length;
  if (options.enableLandscape && eligibleKeywordCount < budget.targetMin) {
    const fallback = deriveFallbackKeywords(
      input.words,
      input.clipDuration,
      budget.targetMin - eligibleKeywordCount,
      { minSpacingSeconds: fallbackMinSpacingSeconds },
    );
    const existing = new Set(
      analysis.broll
        .filter((moment) => moment.synthetic === true || (moment.relevance ?? 3) >= MIN_CARD_RELEVANCE)
        .map((moment) => moment.visualKeywords[0]?.toLowerCase()),
    );
    const extra = fallback.broll.filter(
      (moment) => !existing.has(moment.visualKeywords[0]?.toLowerCase()),
    );
    if (extra.length > 0) {
      analysis = { ...analysis, broll: [...analysis.broll, ...extra] };
      notes.push(
        `Topped up ${extra.length} keyword moment(s) from the transcript.`,
      );
    }
  }

  /* --------------------------- 2. entities ------------------------------ */

  const prepared: Array<{
    id: string;
    kind: "fullscreen" | "landscape";
    priority: number;
    desiredStart: number;
    desiredEnd: number;
    candidate: BrollCandidate;
    alternatives?: import("../types").BrollAttribution[];
    prepared: PreparedBrollImage;
    entityName?: string;
    entityType?: BrollEntityType;
    query: string;
    /** The transcript words this picture illustrates (Phase 4a). */
    anchorText: string;
    wordIndex?: number;
    wordStart: number;
    relevance: number;
    /** The model's own start, kept only for the delta_ms log line. */
    modelStart: number;
  }> = [];

  const seenEntities = new Set<string>();
  const entities = analysis.entities
    .filter((entity) => {
      const key = entity.name.toLowerCase();
      if (seenEntities.has(key)) return false;
      seenEntities.add(key);
      return true;
    })
    .slice(0, entityBudget);

  const resolveEntity = async (
    entity: (typeof entities)[number],
  ): Promise<{ item?: (typeof prepared)[number]; skip?: BrollSkip }> => {
    throwIfCancelled();
    const query = entity.wikipediaTitle ?? entity.name;
    let candidate: BrollCandidate | null;
    try {
      candidate = await deps.findEntityImage(query);
    } catch (error) {
      return {
        skip: {
          stage: "search",
          entity: entity.name,
          reason: `Wikipedia image lookup failed: ${describe(error)}`.slice(0, 600),
        },
      };
    }
    if (!candidate) {
      return { skip: { stage: "search", entity: entity.name, reason: "No usable Wikipedia image." } };
    }

    let file: Awaited<ReturnType<BrollPlanDeps["download"]>>;
    try {
      file = await deps.download(candidate);
    } catch (error) {
      return {
        skip: {
          stage: "download",
          entity: entity.name,
          reason: `Could not download the Wikipedia image: ${describe(error)}`.slice(0, 600),
        },
      };
    }
    try {
      const preparedImage = {
        ...(await deps.prepareFullscreen(file.bytes, entity.type, file.cacheKey)),
        sourceFile: file.sourceFile,
      };
      return {
        item: {
          id: `entity-${entity.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
          kind: "fullscreen",
          priority: ENTITY_PRIORITY,
          desiredStart: entity.start,
          desiredEnd: entity.end,
          candidate,
          prepared: preparedImage,
          entityName: entity.name,
          entityType: entity.type,
          query,
          anchorText: entity.anchorText ?? entity.name,
          ...(typeof entity.wordIndex === "number" ? { wordIndex: entity.wordIndex } : {}),
          wordStart: entity.start,
          relevance: entity.relevance ?? 5,
          modelStart: entity.start,
        },
      };
    } catch (error) {
      return {
        skip: {
          stage: "download",
          entity: entity.name,
          reason: `Could not prepare the Wikipedia image: ${describe(error)}`.slice(0, 600),
        },
      };
    }
  };

  // All entities in parallel (the limiters in broll-sources.ts keep the APIs polite).
  const entityResults = await Promise.all(entities.map(resolveEntity));
  throwIfCancelled();
  for (const result of entityResults) {
    if (result.item) prepared.push(result.item);
    if (result.skip) skipped.push(result.skip);
  }

  /* --------------------------- 3. landscapes ---------------------------- */

  if (keywordBudget > 0) {
    // Relevance is a HARD bar: 1-2 is filler ("a phone", "some people") and a
    // picture for it is worse than no picture. Phase 4c.
    const moments = analysis.broll
      .filter(
        (moment) =>
          moment.synthetic === true || (moment.relevance ?? 3) >= MIN_CARD_RELEVANCE,
      );
    const usedQueries = new Set<string>();

    interface CardEntry {
      id: string;
      query: string;
      start: number;
      end: number;
      anchorText: string;
      wordIndex?: number;
      relevance: number;
      candidates: BrollCandidate[];
      cursor: number;
      file?: { cacheKey: string; sourceFile: string; bytes: Buffer };
    }
    const entries: CardEntry[] = [];

    // 3a. Search every keyword (cached), and choose WHICH returned photo to
    // show by token overlap with the keyword rather than by provider ranking.
    for (const moment of moments) {
      throwIfCancelled();
      const query = moment.visualKeywords.join(" ").trim();
      if (!query || usedQueries.has(query.toLowerCase())) continue;
      usedQueries.add(query.toLowerCase());

      const scoreCandidates = (candidates: BrollCandidate[], searchTerm: string) =>
        candidates
          .filter((candidate) => isUsableCardImage(candidate) && !looksTextHeavy(candidate))
          .map((candidate) => ({
            candidate,
            ...candidateChoiceScore(candidate, searchTerm),
          }))
          .sort((a, b) => b.score - a.score);
      let result: StockSearchResult | null = null;
      let scored: Array<{
        candidate: BrollCandidate;
        overlap: number;
        score: number;
      }> = [];
      let relevant: typeof scored = [];
      let bestOverlap = -1;
      const aliases = stockQueryAliases(query);
      const searchTerms = [...new Set([...aliases, query])];

      for (const searchTerm of searchTerms) {
        throwIfCancelled();
        try {
          const searched = await deps.searchStock(searchTerm);
          const candidateScores = scoreCandidates(searched.candidates, searchTerm);
          const candidateRelevant = candidateScores.filter((entry) => entry.overlap >= 0.6);
          const candidateBestOverlap = candidateScores[0]?.overlap ?? 0;
          if (
            result === null ||
            candidateRelevant.length > 0 ||
            candidateBestOverlap > bestOverlap
          ) {
            result = searched;
            scored = candidateScores;
            relevant = candidateRelevant;
            bestOverlap = candidateBestOverlap;
          }
          if (candidateRelevant.length > 0) break;
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          notes.push(`Stock search failed for "${searchTerm}": ${reason}`);
        }
      }

      if (relevant.length === 0 && query.includes(" ")) {
        const fallbackQuery = query.split(/\s+/).pop() as string;
        if (!searchTerms.includes(fallbackQuery)) {
          throwIfCancelled();
          try {
            const retry = await deps.searchStock(fallbackQuery);
            const retryScored = scoreCandidates(retry.candidates, fallbackQuery);
            const retryRelevant = retryScored.filter((entry) => entry.overlap >= 0.6);
            const retryBestOverlap = retryScored[0]?.overlap ?? 0;
            if (
              result === null ||
              retryRelevant.length > 0 ||
              retryBestOverlap > bestOverlap
            ) {
              result = retry;
              scored = retryScored;
              relevant = retryRelevant;
            }
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            notes.push(`Stock search failed for fallback "${fallbackQuery}": ${reason}`);
          }
        }
      }

      if (!result) {
        skipped.push({
          stage: "search",
          reason: `Stock search failed for "${query}" and its visual alternatives.`,
        });
        continue;
      }

      if (result.notes.length > 0)
        notes.push(...result.notes.map((note) => `${query}: ${note}`));
      if (result.candidates.length === 0) {
        skipped.push({
          stage: "search",
          reason: `No stock result for "${query}" or its visual alternatives.`,
        });
        continue;
      }

      // No photo shares a single meaningful word with the keyword: the card
      // would be a lie, so this moment is skipped rather than illustrated.
      if (relevant.length === 0) {
        skipped.push({
          stage: "search",
          reason: `No image relevant enough for "${query}" (best overlap ${
            scored.length > 0 ? Math.round(scored[0].overlap * 100) : 0
          }%).`,
        });
        continue;
      }

      const chosen = relevant.slice(0, CARD_CANDIDATES_PER_KEYWORD).map((entry) => entry.candidate);
      entries.push({
        id: `card-${query
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 40)}`,
        query,
        start: moment.start,
        end: moment.end,
        anchorText: moment.anchorText ?? moment.visualKeywords[0] ?? query,
        ...(typeof moment.wordIndex === "number" ? { wordIndex: moment.wordIndex } : {}),
        relevance: moment.relevance ?? 3,
        candidates: chosen,
        cursor: 0,
      });
    }

    // 3b. Download the current candidate of each entry (next one on failure), in
    // parallel. Reserve URLs synchronously so duplicate provider results cannot
    // race into the plan as separate cards.
    const usedUrls = new Set<string>();
    const load = async (entry: CardEntry): Promise<boolean> => {
      while (entry.cursor < entry.candidates.length) {
        throwIfCancelled();
        const candidate = entry.candidates[entry.cursor];
        if (usedUrls.has(candidate.imageUrl)) {
          entry.cursor += 1;
          continue;
        }
        usedUrls.add(candidate.imageUrl);
        try {
          const file = await deps.download(candidate);
          entry.file = file;
          return true;
        } catch (error) {
          usedUrls.delete(candidate.imageUrl);
          const reason = error instanceof Error ? error.message : String(error);
          notes.push(
            `Could not download a "${entry.query}" candidate: ${reason}`,
          );
          entry.cursor += 1;
        }
      }
      return false;
    };
    await Promise.all(entries.map((entry) => load(entry)));
    throwIfCancelled();
    const loaded = entries.filter((entry) => entry.file);
    for (const entry of entries) {
      if (!entry.file) {
        skipped.push({
          stage: "download",
          reason: `${entry.query}: no candidate could be downloaded.`,
        });
      }
    }

    // 3c. Prepare final cards with bounded Jimp concurrency. Downloading is
    // already parallel above, but serial decode/crop/JPEG encoding left a large
    // gap on a 10–15-image plan. Keep result order deterministic for scheduling
    // and share duplicate cache-key work so concurrent writes never collide.
    const imagePrepConcurrency = getBrollImagePreparationConcurrency();
    const preparedByCacheKey = new Map<string, Promise<PreparedBrollImage>>();
    log.tagged(
      `[broll] Preparing ${loaded.length} card image(s) with concurrency ${imagePrepConcurrency}.`,
    );
    const preparationResults = await mapWithConcurrency(
      loaded,
      imagePrepConcurrency,
      async (entry) => {
        throwIfCancelled();
        const file = entry.file;
        if (!file) return { entry, skip: undefined };
        try {
          let preparation = preparedByCacheKey.get(file.cacheKey);
          if (!preparation) {
            preparation = deps.prepareCard(file.bytes, file.cacheKey);
            preparedByCacheKey.set(file.cacheKey, preparation);
          }
          const preparedImage = {
            ...(await preparation),
            sourceFile: file.sourceFile,
          };
          throwIfCancelled();
          return {
            entry,
            item: {
              id: entry.id,
              kind: "landscape" as const,
              priority: CARD_PRIORITY + (entry.relevance - 3) * 5,
              desiredStart: entry.start,
              desiredEnd: entry.end,
              candidate: entry.candidates[entry.cursor],
              alternatives: entry.candidates
                .filter((_candidate, index) => index !== entry.cursor)
                .slice(0, 2)
                .map((candidate) => attributionFor(candidate)),
              prepared: preparedImage,
              query: entry.query,
              anchorText: entry.anchorText,
              ...(typeof entry.wordIndex === "number" ? { wordIndex: entry.wordIndex } : {}),
              wordStart: entry.start,
              relevance: entry.relevance,
              modelStart: entry.start,
            },
          };
        } catch (error) {
          if (error instanceof RenderCancelledError || input.signal?.aborted) {
            throw new RenderCancelledError();
          }
          const reason = error instanceof Error ? error.message : String(error);
          return {
            entry,
            skip: {
              stage: "download" as const,
              reason: `${entry.query}: ${reason}`,
            },
          };
        }
      },
      input.signal,
    );
    for (const result of preparationResults) {
      if (result.item) prepared.push(result.item);
      if (result.skip) skipped.push(result.skip);
    }
  }

  /* --------------------------- 4. scheduling ---------------------------- */

  const byId = new Map(prepared.map((item) => [item.id, item]));
  const candidatesForSchedule: BrollCandidateInput[] = prepared.map((item) => ({
    id: item.id,
    kind: item.kind,
    desiredStart: item.desiredStart,
    desiredEnd: item.desiredEnd,
    priority: item.priority,
    relevance: item.relevance,
  }));

  const scheduled = scheduleBroll({
    clipDuration: input.clipDuration,
    hookDuration: input.hookDuration,
    minCount:
      options.enableLandscape || options.enableFullscreen
        ? budget.targetMin
        : 0,
    fps: input.fps,
    candidates: candidatesForSchedule,
  });

  const items: BrollItem[] = [];
  for (const slot of scheduled.items) {
    const source = byId.get(slot.id);
    if (!source) continue;
    const item: BrollItem = {
      id: slot.id,
      kind: slot.kind,
      start: slot.start,
      end: slot.end,
      desiredStart: slot.desiredStart,
      desiredEnd: slot.desiredEnd,
      query: source.query,
      attribution: attributionFor(source.candidate),
      cacheKey: source.prepared.cacheKey,
      renderFile: source.prepared.renderFile,
      ...(source.prepared.sourceFile
        ? { sourceFile: source.prepared.sourceFile }
        : {}),
      ...(source.prepared.crop ? { crop: source.prepared.crop } : {}),
      ...(source.alternatives && source.alternatives.length > 0
        ? { alternatives: source.alternatives }
        : {}),
      ...(source.entityName ? { entityName: source.entityName } : {}),
      ...(source.entityType ? { entityType: source.entityType } : {}),
      anchorText: source.anchorText,
      ...(typeof source.wordIndex === "number" ? { wordIndex: source.wordIndex } : {}),
      wordStart: source.wordStart,
      relevance: source.relevance,
      syncAction: slot.action,
    };
    if (slot.kind === "landscape") {
      item.card = planCardRect({
        captionBand: input.captionBand,
        faceZones: input.faceZones,
      });
    }
    items.push(item);
  }

  let minimumFilled = false;
  if (
    items.length < budget.targetMin &&
    (options.enableLandscape || options.enableFullscreen) &&
    prepared.length > 0 &&
    input.words.length > 0
  ) {
    const sourcePool = [...new Map(
      prepared.map((source) => [source.prepared.cacheKey, source]),
    ).values()];
    const reusableSourceFor = (query: string) => {
      const terms = [query, ...stockQueryAliases(query)];
      return sourcePool
        .filter((source) => source.kind === "landscape")
        .map((source) => ({
          source,
          overlap: Math.max(
            ...terms.map((term) =>
              candidateChoiceScore(
                { ...source.candidate, description: "", categories: [] },
                term,
              ).overlap,
            ),
          ),
        }))
        .filter((entry) => entry.overlap >= 0.6)
        .sort(
          (a, b) =>
            b.overlap - a.overlap || a.source.query.localeCompare(b.source.query),
        )[0]?.source;
    };
    const spacing = input.clipDuration / budget.targetMin;
    const fillDuration = Math.max(
      SCHEDULE_RULES.minTrimmedDuration,
      Math.min(SCHEDULE_RULES.cardDuration, spacing - SCHEDULE_RULES.minGap),
    );
    const minimumStartGap = fillDuration + SCHEDULE_RULES.exitGap;
    const finalStartLimit =
      input.clipDuration - fillDuration - SCHEDULE_RULES.tailMargin;
    const fallbackMoments = concretePhraseMoments(input.words, input.clipDuration, {
      maxMoments: Math.max(budget.targetMin * 4, budget.targetMin),
      minSpacingSeconds: Math.max(1.5, spacing * 0.45),
    });
    const anchorWords = fallbackMoments
      .filter((moment) => Number.isInteger(moment.wordIndex))
      .map((moment) => ({
        word: input.words[moment.wordIndex],
        index: moment.wordIndex,
        start: moment.start,
        query: moment.visualKeywords.join(" ").trim(),
      }))
      .filter(
        (entry) =>
          Boolean(entry.query) &&
          Number.isFinite(entry.start) &&
          entry.start >= 0 &&
          entry.start <= finalStartLimit,
      );
    const anchorsByIndex = new Map(anchorWords.map((entry) => [entry.index, entry]));
    for (const [index, word] of input.words.entries()) {
      const query = word.word.replace(/[^A-Za-z0-9'-]/g, "").trim();
      if (
        !query ||
        word.start < 0 ||
        word.start > finalStartLimit ||
        !reusableSourceFor(query)
      ) {
        continue;
      }
      if (!anchorsByIndex.has(index)) {
        anchorsByIndex.set(index, { word, index, start: word.start, query });
      }
    }
    const fillAnchors = [...anchorsByIndex.values()].sort((a, b) => a.start - b.start);
    const needed = budget.targetMin - items.length;
    const selectedAnchors: typeof anchorWords = [];
    const usedWordIndexes = new Set<number>();
    let previousStart = Number.NEGATIVE_INFINITY;
    const fps = input.fps && input.fps > 0 ? input.fps : 30;
    const frame = (seconds: number) => Math.floor(seconds * fps + 1e-6) / fps;

    const selectedRanges: Array<{ start: number; end: number }> = [];
    const canPlace = (anchor: (typeof anchorWords)[number]): boolean => {
      const start = Number(frame(anchor.start + input.hookDuration).toFixed(3));
      const end = Number((start + fillDuration).toFixed(3));
      return ![...items, ...selectedRanges].some(
        (item) =>
          start < item.end + SCHEDULE_RULES.exitGap - 1e-6 &&
          end > item.start - SCHEDULE_RULES.exitGap + 1e-6,
      );
    };

    for (let slot = 0; slot < budget.targetMin && selectedAnchors.length < needed; slot += 1) {
      const targetStart = (slot + 0.5) * spacing;
      const remaining = needed - selectedAnchors.length - 1;
      const latestStart = finalStartLimit - remaining * minimumStartGap;
      const earliestStart = Number.isFinite(previousStart)
        ? previousStart + minimumStartGap
        : 0;
      const candidates = fillAnchors
        .filter(
          (entry) =>
            !usedWordIndexes.has(entry.index) &&
            entry.start >= earliestStart - 1e-6 &&
            entry.start <= latestStart + 1e-6 &&
            canPlace(entry),
        )
        .sort(
          (a, b) => {
            const reusableDifference =
              Number(Boolean(reusableSourceFor(b.query))) -
              Number(Boolean(reusableSourceFor(a.query)));
            return reusableDifference ||
              Math.abs(a.start - targetStart) - Math.abs(b.start - targetStart);
          },
        );
      const anchor = candidates[0];
      if (!anchor) break;
      selectedAnchors.push(anchor);
      usedWordIndexes.add(anchor.index);
      previousStart = anchor.start;
      const start = Number(frame(anchor.start + input.hookDuration).toFixed(3));
      selectedRanges.push({
        start,
        end: Number((start + fillDuration).toFixed(3)),
      });
    }

    if (selectedAnchors.length < needed) {
      for (const anchor of fillAnchors) {
        if (selectedAnchors.length >= needed) break;
        if (
          usedWordIndexes.has(anchor.index) ||
          (Number.isFinite(previousStart) && anchor.start < previousStart + minimumStartGap) ||
          !canPlace(anchor)
        ) {
          continue;
        }
        selectedAnchors.push(anchor);
        usedWordIndexes.add(anchor.index);
        previousStart = anchor.start;
        const start = Number(frame(anchor.start + input.hookDuration).toFixed(3));
        selectedRanges.push({
          start,
          end: Number((start + fillDuration).toFixed(3)),
        });
      }
    }

    if (selectedAnchors.length > 0) {
      const fillSources = new Map<number, (typeof prepared)[number]>();
      const seenImageUrls = new Set(sourcePool.map((source) => source.candidate.imageUrl));
      for (const anchor of selectedAnchors) {
        throwIfCancelled();
        try {
          let candidate: BrollCandidate | undefined;
          for (const searchTerm of [...stockQueryAliases(anchor.query), anchor.query]) {
            try {
              const result = await deps.searchStock(searchTerm);
              if (result.notes.length > 0) {
                notes.push(...result.notes.map((note) => `${anchor.query}: ${note}`));
              }
              candidate = result.candidates
                .filter(
                  (entry) =>
                    isUsableCardImage(entry) &&
                    !looksTextHeavy(entry) &&
                    !seenImageUrls.has(entry.imageUrl),
                )
                .map((entry) => ({
                  entry,
                  ...candidateChoiceScore(entry, searchTerm),
                }))
                .filter((entry) => entry.overlap >= 0.6)
                .sort((a, b) => b.score - a.score)[0]?.entry;
              if (candidate) break;
            } catch (error) {
              const reason = error instanceof Error ? error.message : String(error);
              notes.push(`Stock search failed for fallback "${searchTerm}": ${reason}`);
            }
            if (reusableSourceFor(anchor.query)) break;
          }
          if (!candidate) {
            const reusable = reusableSourceFor(anchor.query);
            if (reusable) {
              fillSources.set(anchor.index, {
                ...reusable,
                id: `minimum-source-${anchor.index}`,
                priority: CARD_PRIORITY,
                desiredStart: anchor.start,
                desiredEnd: anchor.start + fillDuration,
                query: anchor.query,
                anchorText: anchor.word.word,
                wordIndex: anchor.index,
                wordStart: anchor.start,
                relevance: 1,
                modelStart: anchor.start,
              });
              notes.push(
                `Reused the relevant "${reusable.query}" image for transcript word "${anchor.query}".`,
              );
              continue;
            }
            skipped.push({
              stage: "search",
              reason: `No distinct image for "${anchor.query}" or its visual alternatives.`,
            });
            continue;
          }

          seenImageUrls.add(candidate.imageUrl);
          const file = await deps.download(candidate);
          const preparedImage = {
            ...(await deps.prepareCard(file.bytes, file.cacheKey)),
            sourceFile: file.sourceFile,
          };
          const source = {
            id: `minimum-source-${anchor.index}`,
            kind: "landscape" as const,
            priority: CARD_PRIORITY,
            desiredStart: anchor.start,
            desiredEnd: anchor.start + fillDuration,
            candidate,
            prepared: preparedImage,
            query: anchor.query,
            anchorText: anchor.word.word,
            wordIndex: anchor.index,
            wordStart: anchor.start,
            relevance: 1,
            modelStart: anchor.start,
          };
          fillSources.set(anchor.index, source);
          sourcePool.push(source);
        } catch (error) {
          if (error instanceof RenderCancelledError || input.signal?.aborted) {
            throw new RenderCancelledError();
          }
          notes.push(
            `Could not find a distinct image for "${anchor.query}": ${describe(error)}`,
          );
        }
      }

      const filled = selectedAnchors.flatMap((anchor): BrollItem[] => {
        const source = fillSources.get(anchor.index);
        if (!source) return [];
        const start = Number(frame(anchor.start + input.hookDuration).toFixed(3));
        const end = Number((start + fillDuration).toFixed(3));
        const item: BrollItem = {
          id: `minimum-fill-${anchor.index}`,
          kind: source.kind,
          start,
          end,
          desiredStart: anchor.start,
          desiredEnd: anchor.start + fillDuration,
          query: source.query,
          attribution: attributionFor(source.candidate),
          cacheKey: source.prepared.cacheKey,
          renderFile: source.prepared.renderFile,
          ...(source.prepared.sourceFile
            ? { sourceFile: source.prepared.sourceFile }
            : {}),
          ...(source.prepared.crop ? { crop: source.prepared.crop } : {}),
          anchorText: anchor.word.word,
          wordIndex: anchor.index,
          wordStart: anchor.start,
          relevance: source.relevance,
          syncAction: "exact",
        };
        if (source.kind === "landscape") {
          item.card = planCardRect({
            captionBand: input.captionBand,
            faceZones: input.faceZones,
          });
        }
        return [item];
      });
      items.push(...filled);
      items.sort((a, b) => a.start - b.start);
      minimumFilled = items.length >= budget.targetMin;
      notes.push(
        `Added ${filled.length} B-roll placements at transcript-word anchors using ` +
          `${sourcePool.length} distinct prepared image source(s).`,
      );
    }

    if (items.length < budget.targetMin) {
      const compactDuration = Math.min(1.5, fillDuration);
      const windowEnd =
        input.hookDuration + input.clipDuration - SCHEDULE_RULES.tailMargin;
      let compactAdded = 0;
      const compactAnchors = fillAnchors
        .filter(
          (anchor) =>
            !items.some((item) => item.wordIndex === anchor.index) &&
            Boolean(reusableSourceFor(anchor.query)),
        )
        .sort(
          (a, b) =>
            Number(Boolean(reusableSourceFor(b.query))) -
              Number(Boolean(reusableSourceFor(a.query))) ||
            a.start - b.start,
        );

      for (const anchor of compactAnchors) {
        if (items.length >= budget.targetMin) break;
        const source = reusableSourceFor(anchor.query);
        if (!source) continue;
        const start = Number(frame(anchor.start + input.hookDuration).toFixed(3));
        if (start < input.hookDuration || start >= windowEnd) continue;

        const previous = [...items]
          .filter((item) => item.start < start - 1e-6)
          .sort((a, b) => b.start - a.start)[0];
        const next = [...items]
          .filter((item) => item.start >= start - 1e-6)
          .sort((a, b) => a.start - b.start)[0];
        const latestEnd = Math.min(
          windowEnd,
          next ? next.start - SCHEDULE_RULES.exitGap : windowEnd,
        );
        const end = Number(
          Math.min(start + compactDuration, latestEnd).toFixed(3),
        );
        if (end - start < SCHEDULE_RULES.minTrimmedDuration - 1e-6) continue;

        if (previous && previous.end + SCHEDULE_RULES.exitGap > start + 1e-6) {
          const trimmedEnd = Number((start - SCHEDULE_RULES.exitGap).toFixed(3));
          if (
            trimmedEnd - previous.start <
            SCHEDULE_RULES.minTrimmedDuration - 1e-6
          ) {
            continue;
          }
          previous.end = trimmedEnd;
        }

        const item: BrollItem = {
          id: `minimum-compact-${anchor.index}`,
          kind: "landscape",
          start,
          end,
          desiredStart: anchor.start,
          desiredEnd: anchor.start + (end - start),
          query: anchor.query,
          attribution: attributionFor(source.candidate),
          cacheKey: source.prepared.cacheKey,
          renderFile: source.prepared.renderFile,
          ...(source.prepared.sourceFile
            ? { sourceFile: source.prepared.sourceFile }
            : {}),
          anchorText: anchor.word.word,
          wordIndex: anchor.index,
          wordStart: anchor.start,
          relevance: 1,
          syncAction: "exact",
          card: planCardRect({
            captionBand: input.captionBand,
            faceZones: input.faceZones,
          }),
        };
        items.push(item);
        items.sort((a, b) => a.start - b.start);
        notes.push(
          `Reused the relevant "${source.query}" image for transcript word "${anchor.query}".`,
        );
        compactAdded += 1;
      }

      if (compactAdded > 0) {
        notes.push(
          `Added ${compactAdded} compact, exact-anchor B-roll placement(s) to fill remaining slots.`,
        );
      }
    }
    minimumFilled = items.length >= budget.targetMin;
  }

  // Anything prepared but not placed is reported, so the UI can explain a low
  // count. The scheduler already logged the ones IT refused; this only covers a
  // plan that dropped an item for another reason.
  if (!minimumFilled) {
    for (const item of prepared) {
      if (scheduled.droppedIds.has(item.id)) continue;
      if (!items.some((placed) => placed.id === item.id)) {
        skipped.push({
          stage: "schedule",
          ...(item.entityName ? { entity: item.entityName } : {}),
          reason: `No exact-start slot for "${item.query}" (another picture owns its anchor frame).`,
        });
      }
    }
  }

  for (const note of scheduled.notes) {
    if (minimumFilled && note.startsWith("Only ")) continue;
    notes.push(note);
  }

  /* ------------------------- 5. exact-sync log -------------------------- */

  // One line per placed card, machine-readable: the render's picture #id starts
  // on `anchorText` (#wordIndex, wordStart) and is drawn at finalStart. A large
  // |delta_ms| means the model's own timing was wrong and the anchor saved it.
  const modelStartFor = (item: BrollItem): number =>
    byId.get(item.id)?.modelStart ?? item.wordStart ?? item.start - input.hookDuration;
  if (syncLogEnabled()) {
    for (const item of items) {
      const source = byId.get(item.id);
      log.tagged(
        `[BROLL-SYNC] id=${item.id} keyword="${item.query}" anchorText="${
          item.anchorText ?? ""
        }" wordIndex=${item.wordIndex ?? "-"} wordStart=${
          item.wordStart !== undefined ? item.wordStart.toFixed(3) : "-"
        } finalStart=${item.start.toFixed(3)} delta_ms=${frameDeltaMs(
          source?.modelStart ?? item.start,
          item.start,
        )} action=${item.syncAction ?? "exact"} relevance=${item.relevance ?? "-"}`,
      );
    }
    const startedExactly = items.filter((item) => (item.syncAction ?? "exact") === "exact").length;
    const maxDelta = items.reduce(
      (worst, item) =>
        Math.max(
          worst,
          Math.abs(
            frameDeltaMs(
              modelStartFor(item) + input.hookDuration,
              item.start,
            ),
          ),
        ),
      0,
    );
    log.tagged(
      `[BROLL-SYNC] summary cards=${items.length} exact=${startedExactly} truncated=${
        items.length - startedExactly
      } dropped=${Math.max(0, prepared.length - scheduled.items.length)} max_delta_ms=${maxDelta} minimum=${
        budget.targetMin
      } below_min=${items.length < budget.targetMin}`,
    );
  }

  const counts = {
    targetMin: budget.targetMin,
    fullscreen: items.filter((item) => item.kind === "fullscreen").length,
    landscape: items.filter((item) => item.kind === "landscape").length,
  };

  log.tagged(
    `[broll] Plan: ${counts.fullscreen} full-screen + ${counts.landscape} card(s) ` +
    `(minimum ${counts.targetMin}), ${skipped.length} skipped.`,
  );

  for (const skip of skipped) {
    log.tagged(
      `[broll] skipped (${skip.stage})${skip.entity ? ` "${skip.entity}"` : ""}: ${skip.reason}`,
    );
  }
  for (const note of notes) log.tagged(`[broll] note: ${note}`);

  return {
    version: 1,
    generatedAt: now().toISOString(),
    trigger: input.trigger,
    clipDuration: input.clipDuration,
    hookDuration: input.hookDuration,
    totalDuration: input.clipDuration + input.hookDuration,
    options,
    items,
    skipped,
    counts,
    notes,
  };
}

/** `BROLL_SYNC_LOG=0` silences the per-card lines (the summary stays useful). */
function syncLogEnabled(): boolean {
  const raw = process.env.BROLL_SYNC_LOG;
  if (raw === undefined || raw.trim() === "") return true;
  return !["0", "false", "off", "no"].includes(raw.trim().toLowerCase());
}
