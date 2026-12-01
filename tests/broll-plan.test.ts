import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBrollPlan, type BrollPlanDeps } from '../lib/broll/plan';
import type { BrollCandidate } from '../lib/broll/providers/types';
import { DEFAULT_BROLL_OPTIONS, type WordTimestamp } from '../lib/types';

/**
 * The orchestration, with every side effect faked. These are the rules that make
 * the feature trustworthy:
 *  - a named entity uses its Wikipedia image, never a stock lookalike;
 *  - nothing lands inside the hook replay window;
 *  - a full-screen image and a landscape card never overlap;
 *  - a provider outage degrades to fewer images, never to a failed clip.
 */

const words: WordTimestamp[] = Array.from({ length: 60 }, (_, index) => ({
  word: `word${index}`,
  start: index,
  end: index + 0.9,
}));

function candidate(provider: BrollCandidate['provider'], id: string): BrollCandidate {
  return {
    provider,
    providerId: id,
    pageUrl: `https://example.test/${provider}/${id}`,
    imageUrl: `https://cdn.example.test/${provider}/${id}.jpg`,
    thumbUrl: `https://cdn.example.test/${provider}/${id}-512.jpg`,
    width: 2000,
    height: 1500,
    mime: 'image/jpeg',
    author: 'A Photographer',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    title: `${id} title`,
  };
}

interface Options {
  entities?: Array<{ type: 'person' | 'place' | 'event'; name: string; wikipediaTitle?: string; searchQuery: string; start: number; end: number }>;
  keywords?: Array<{ visualKeywords: string[]; start: number; end: number; relevance?: number }>;
  entityResults?: BrollCandidate[];
  stockResults?: Array<BrollCandidate[]>;
  analyzeThrows?: boolean;
  entityMissing?: boolean;
  entityThrows?: boolean;
  stockThrows?: boolean;
  stockSearch?: (query: string, call: number) => BrollCandidate[];
}

function makeDeps(options: Options = {}) {
  const calls = { entity: 0, stock: 0, prepare: 0, stockQueries: [] as string[] };
  const deps: BrollPlanDeps & { calls: typeof calls } = {
    calls,
    async analyze() {
      if (options.analyzeThrows) throw new Error('LLM exploded');
      return {
        entities: options.entities ?? [],
        broll: (options.keywords ?? []).map((moment) => ({
          ...moment,
          relevance: moment.relevance ?? 5,
        })),
      };
    },
    async findEntityImage() {
      calls.entity += 1;
      if (options.entityThrows) throw new Error('Wikipedia unavailable');
      if (options.entityMissing) return null;
      return options.entityResults?.[0] ?? candidate('wikipedia', 'file-1');
    },
    async searchStock(query: string) {
      calls.stock += 1;
      calls.stockQueries.push(query);
      if (options.stockThrows) throw new Error('provider down');
      // A real provider's title/tags describe what was searched for; Phase 4c
      // rejects any photo that shares no word with the keyword, so the fixture
      // has to behave like a real search result.
      const list = options.stockSearch?.(query, calls.stock) ??
        options.stockResults?.[calls.stock - 1] ??
        [{ ...candidate('pexels', `pexels-${calls.stock}`), title: query, description: query }];
      return { candidates: list, provider: list[0]?.provider, notes: [] };
    },
    async download(item) {
      return { cacheKey: `img-${item.providerId}`, sourceFile: `${item.providerId}.jpg`, bytes: Buffer.from('fake') };
    },
    async prepareFullscreen(_bytes, _type, cacheKey) {
      calls.prepare += 1;
      return {
        cacheKey,
        sourceFile: `${cacheKey}.jpg`,
        renderFile: `fs-${cacheKey}.jpg`,
        crop: {
          mode: 'crop',
          sourceWidth: 2000,
          sourceHeight: 1500,
          x: 0,
          y: 0,
          width: 844,
          height: 1500,
          faceCentered: true,
          outputWidth: 1080,
          outputHeight: 1920,
        },
      };
    },
    async prepareCard(_bytes, cacheKey) {
      calls.prepare += 1;
      return { cacheKey, sourceFile: `${cacheKey}.jpg`, renderFile: `card-${cacheKey}.jpg` };
    },
    now: () => new Date('2026-10-22T00:00:00.000Z'),
  };
  return deps;
}

const baseInput = {
  clipDuration: 60,
  hookDuration: 3,
  words,
  options: { ...DEFAULT_BROLL_OPTIONS },
  trigger: 'auto' as const,
  captionBand: { top: 1300, bottom: 1500 },
};

const fallbackWords = Array.from({ length: 60 }, (_, index) => {
  const concepts = [
    'America', 'accountability', 'board', 'ghost', 'spirit', 'pastors', 'degrees',
    'church', 'faith', 'doctor', 'surgery', 'house', 'toilet', 'sermon', 'family',
  ];
  return {
    word: index % 4 === 0 ? concepts[index / 4] ?? 'the' : 'the',
    start: index,
    end: index + 0.9,
  };
});

test('an entity becomes one full-screen Wikipedia item without verification', async () => {
  const deps = makeDeps({
    entities: [{ type: 'person', name: 'Elon Musk', searchQuery: 'Elon Musk', start: 10, end: 14 }],
  });
  const plan = await buildBrollPlan(baseInput, deps);

  const fullscreen = plan.items.filter((item) => item.kind === 'fullscreen');
  assert.equal(fullscreen.length, 1);
  assert.ok(fullscreen[0].start >= 3, 'never inside the hook replay');
  assert.equal(fullscreen[0].entityName, 'Elon Musk');
  assert.equal(fullscreen[0].attribution.provider, 'wikipedia');
  assert.equal(fullscreen[0].attribution.author, 'A Photographer');
  assert.equal(fullscreen[0].attribution.license, 'CC BY-SA 4.0');
  assert.ok(fullscreen[0].renderFile.endsWith('.jpg'));
  assert.ok(fullscreen[0].crop);
});

test('a missing Wikipedia image skips the entity and never falls back to stock', async () => {
  const deps = makeDeps({
    entities: [{ type: 'person', name: 'Some Person', searchQuery: 'Some Person', start: 10, end: 14 }],
    entityMissing: true,
  });
  const plan = await buildBrollPlan(
    { ...baseInput, options: { ...baseInput.options, enableLandscape: false } },
    deps
  );

  assert.equal(plan.items.filter((item) => item.kind === 'fullscreen').length, 0);
  const skip = plan.skipped.find((entry) => entry.entity === 'Some Person');
  assert.ok(skip, 'the skip is recorded');
  assert.equal(skip!.stage, 'search');
  assert.match(skip!.reason, /No usable Wikipedia image/);
  // No stock image was fetched to replace the entity.
  assert.equal(deps.calls.stock, 0);
  assert.equal(deps.calls.prepare, 0, 'a missing image is never prepared');
});

test('words become landscape cards with a card rect clear of the captions', async () => {
  const keywords = Array.from({ length: 12 }, (_, index) => ({
    visualKeywords: [`city scene ${index}`],
    start: index * 4,
    end: index * 4 + 3,
  }));
  const plan = await buildBrollPlan({ ...baseInput, options: { ...baseInput.options, enableFullscreen: false } }, makeDeps({ keywords }));

  const cards = plan.items.filter((item) => item.kind === 'landscape');
  assert.ok(cards.length >= 10 && cards.length <= 15, `expected 10-15 cards, got ${cards.length}`);
  for (const card of cards) {
    assert.ok(card.start >= 3, `card at ${card.start} is inside the hook window`);
    assert.ok(card.end - card.start >= 2.4 && card.end - card.start <= 4.05);
    assert.ok(card.card, 'card placement is stored');
    assert.ok(card.card!.y + card.card!.height <= 1300, 'card never covers the caption band');
    assert.equal(card.attribution.provider, 'pexels');
  }
  // Sorted and non-overlapping.
  for (let index = 1; index < cards.length; index += 1) {
    assert.ok(cards[index].start >= cards[index - 1].end, 'cards never overlap');
  }
});

test('a stock image is not placed twice even when separate searches return it', async () => {
  const sameImage = candidate('pexels', 'shared-photo');
  const deps = makeDeps({
    keywords: [
      { visualKeywords: ['first shared scene'], start: 8, end: 11 },
      { visualKeywords: ['second shared scene'], start: 28, end: 31 },
    ],
    stockResults: [
      [{ ...sameImage, title: 'shared scene' }],
      [{ ...sameImage, title: 'shared scene' }],
    ],
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      options: {
        ...baseInput.options,
        enableFullscreen: false,
        minImages: 2,
      },
    },
    deps,
  );

  assert.equal(deps.calls.prepare, 1, 'the unique image is prepared once');
  assert.equal(plan.items.filter((item) => item.kind === 'landscape').length, 1);
});

test('a stock image may match the final noun after a multiword retry', async () => {
  const deps = makeDeps({
    keywords: [{ visualKeywords: ['church pastor'], start: 10, end: 13 }],
    stockResults: [[{ ...candidate('pexels', 'church-only'), title: 'church exterior', description: '' }]],
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      options: { ...baseInput.options, enableFullscreen: false, minImages: 1 },
    },
    deps,
  );

  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].query, 'church pastor');
  assert.match(plan.items[0].attribution.title ?? '', /pastor/i);
});

test('an irrelevant multiword search retries its final keyword', async () => {
  const deps = makeDeps({
    keywords: [{ visualKeywords: ['medical doctor'], start: 10, end: 13 }],
    stockResults: [
      [{ ...candidate('pexels', 'irrelevant'), title: 'sunset beach', description: '' }],
      [{ ...candidate('pexels', 'doctor'), title: 'medical doctor portrait', description: '' }],
    ],
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      options: { ...baseInput.options, enableFullscreen: false, minImages: 1 },
    },
    deps,
  );

  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].query, 'medical doctor');
});

test('fallback keyword relevance is scored against the actual retry term', async () => {
  const deps = makeDeps({
    keywords: [{ visualKeywords: ['holy ghost'], start: 10, end: 13 }],
    stockSearch: (query) => [
      {
        ...candidate('pexels', query === 'ghost' ? 'ghost-result' : 'unrelated-result'),
        title: query === 'ghost' ? 'ghost apparition' : 'sunset beach',
        description: '',
      },
    ],
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      options: { ...baseInput.options, enableFullscreen: false, minImages: 1 },
    },
    deps,
  );

  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].query, 'holy ghost');
  assert.match(plan.items[0].attribution.title ?? '', /ghost/i);
});

test('stock relevance accepts singular provider tags for plural transcript words', async () => {
  const deps = makeDeps({
    keywords: [{ visualKeywords: ['pastors'], start: 10, end: 13 }],
    stockResults: [[{ ...candidate('pexels', 'pastor-photo'), title: 'pastor preaching', description: '' }]],
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      options: { ...baseInput.options, enableFullscreen: false, minImages: 1 },
    },
    deps,
  );

  assert.equal(plan.items.length, 1);
});

test('low-relevance AI suggestions do not block fallback from reaching the minimum', async () => {
  const deps = makeDeps({
    keywords: Array.from({ length: 20 }, (_, index) => ({
      visualKeywords: [`weak scene ${index}`],
      start: index * 3,
      end: index * 3 + 2,
      relevance: 2,
    })),
  });
  const plan = await buildBrollPlan({ ...baseInput, words: fallbackWords }, deps);

  assert.ok(plan.items.length >= 15, `only ${plan.items.length} eligible items were scheduled`);
  assert.ok(plan.items.every((item) => !item.query.startsWith('weak scene')));
});

test('full-screen and landscape items never overlap', async () => {
  const deps = makeDeps({
    entities: [
      { type: 'person', name: 'Person A', searchQuery: 'A', start: 8, end: 12 },
      { type: 'place', name: 'Place B', searchQuery: 'B', start: 25, end: 29 },
    ],
    keywords: Array.from({ length: 10 }, (_, index) => ({
      visualKeywords: [`moment ${index}`],
      start: index * 5,
      end: index * 5 + 4,
    })),
  });
  const plan = await buildBrollPlan(baseInput, deps);
  const items = [...plan.items].sort((a, b) => a.start - b.start);
  assert.ok(items.length > 3);
  for (let index = 1; index < items.length; index += 1) {
    assert.ok(items[index].start >= items[index - 1].end, 'no overlap at all');
  }
  for (const item of items) {
    assert.ok(item.start >= 3, 'nothing in the hook window');
    assert.ok(item.end <= plan.totalDuration + 0.001);
  }
});

test('when the LLM fails, keyword moments are derived from the transcript', async () => {
  const deps = makeDeps({ analyzeThrows: true });
  const plan = await buildBrollPlan({ ...baseInput, words: fallbackWords }, deps);

  assert.ok(plan.items.filter((item) => item.kind === 'landscape').length >= 15,
    'a usable 60s transcript still reaches the fifteen-card target without AI analysis');
  assert.ok(plan.skipped.some((entry) => entry.stage === 'analysis'));
  assert.ok((plan.notes ?? []).some((note) => /analysis failed twice/i.test(note)));
  // Never a sentence fragment: every fallback card is a 1-3 word concrete phrase.
  for (const item of plan.items) {
    assert.ok(item.query.split(/\s+/).length <= 3, `fallback query "${item.query}" is a fragment`);
  }
});

test('entities work without a Gemini key and cards still work', async () => {
  const deps = makeDeps({
    entities: [{ type: 'person', name: 'Elon Musk', searchQuery: 'Elon Musk', start: 10, end: 14 }],
    keywords: [{ visualKeywords: ['city skyline'], start: 20, end: 24 }],
  });
  const plan = await buildBrollPlan(baseInput, deps);

  assert.equal(deps.calls.entity, 1);
  assert.equal(plan.items.filter((item) => item.kind === 'fullscreen').length, 1);
  assert.ok(plan.items.some((item) => item.kind === 'landscape'));
});

test('a provider outage produces a plan with fewer items, not an error', async () => {
  const deps = makeDeps({ stockThrows: true });
  const plan = await buildBrollPlan({ ...baseInput, words: fallbackWords }, deps);
  assert.equal(plan.items.length, 0);
  assert.ok(plan.skipped.length > 0);

test('a visual alias can find a distinct image while preserving the spoken anchor', async () => {
  const deps = makeDeps({
    keywords: [{ visualKeywords: ['America'], start: 10, end: 13 }],
    stockSearch: (query) => [
      {
        ...candidate('pexels', query === 'American flag' ? 'american-flag' : 'unrelated'),
        title: query === 'American flag' ? query : 'sunset beach',
        description: '',
      },
    ],
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      options: { ...baseInput.options, enableFullscreen: false, minImages: 1 },
    },
    deps,
  );

  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].query, 'America');
  assert.equal(plan.items[0].attribution.title, 'American flag');
});

test('a contextual stock alias wins over a literal but misleading keyword match', async () => {
  const deps = makeDeps({
    keywords: [
      { visualKeywords: ['surgery'], start: 10, end: 13 },
      { visualKeywords: ['holy ghost'], start: 20, end: 23 },
    ],
    stockSearch: (query) => {
      const title =
        query === 'surgeon operating room'
          ? 'Surgeon operating in a modern operating room'
          : query === 'holy spirit'
            ? 'Holy Spirit stained glass in a church'
            : query === 'surgery'
              ? 'Veterinarian bandaging a cat after surgery'
              : query === 'ghost'
                ? 'People wearing a ghost costume at Halloween'
                : 'Unrelated image';
      return [{ ...candidate('pexels', query), title, description: '' }];
    },
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      options: { ...baseInput.options, minImages: 2, enableFullscreen: false },
    },
    deps,
  );

  assert.match(plan.items.find((item) => item.query === 'surgery')?.attribution.title ?? '', /surgeon/i);
  assert.match(plan.items.find((item) => item.query === 'holy ghost')?.attribution.title ?? '', /holy spirit/i);
  assert.ok(deps.calls.stockQueries.includes('surgeon operating room'));
  assert.ok(deps.calls.stockQueries.includes('holy spirit'));
});
  assert.ok((plan.notes ?? []).length > 0);
  assert.equal(plan.trigger, 'auto');
});

test('legacy provider IDs remain readable in stored plan-shaped data', () => {
  const legacyPlan = JSON.parse('{"attribution":{"provider":"wikimedia"}}') as {
    attribution: { provider: import('../lib/types').BrollAttribution['provider'] };
  };
  assert.equal(legacyPlan.attribution.provider, 'wikimedia');
});

test('the 60 s minimum budget is carried into the plan', async () => {
  const deps = makeDeps({
    keywords: Array.from({ length: 20 }, (_, index) => ({
      visualKeywords: [`scene ${index}`],
      start: index * 3,
      end: index * 3 + 2,
    })),
  });
  const plan = await buildBrollPlan(baseInput, deps);
  assert.deepEqual(plan.counts.targetMin, 15);
  assert.equal(plan.clipDuration, 60);
  assert.equal(plan.totalDuration, 63);
  assert.equal(plan.version, 1);
});

test('a 3 s hook is excluded even when the first mention is inside it', async () => {
  const deps = makeDeps({
    entities: [{ type: 'person', name: 'Early Bird', searchQuery: 'Early Bird', start: 0.5, end: 2.2 }],
    keywords: [{ visualKeywords: ['opening shot'], start: 0, end: 2 }],
  });
  const plan = await buildBrollPlan(baseInput, deps);
  for (const item of plan.items) {
    assert.ok(item.start >= 3, `item starts at ${item.start}`);
  }
});

test('a busy 60 s clip keeps all eligible images when anchors allow it', async () => {
  // The realistic worst case: the detector reports more entities and keyword
  // moments than can be used. Exact sync means a start is an anchor word and is
  // never moved, so the budget is filled from material that does not collide.
  const deps = makeDeps({
    entities: Array.from({ length: 12 }, (_, index) => ({
      type: 'person' as const,
      name: `Speaker ${index}`,
      searchQuery: `speaker ${index}`,
      start: 4 + index * 4.5,
      end: 5 + index * 4.5,
    })),
    keywords: Array.from({ length: 12 }, (_, index) => ({
      visualKeywords: [`conference hall ${index}`],
      start: 6.5 + index * 4.5,
      end: 8.5 + index * 4.5,
    })),
  });

  const plan = await buildBrollPlan(baseInput, deps);

  assert.ok(plan.items.length >= 15, `only ${plan.items.length} items`);
  assert.ok(plan.items.some((item) => item.kind === 'fullscreen'), 'entities must not be crowded out');
  assert.ok(plan.items.some((item) => item.kind === 'landscape'));

  const sorted = [...plan.items].sort((a, b) => a.start - b.start);
  for (let index = 0; index < sorted.length; index += 1) {
    const item = sorted[index];
    assert.ok(item.start >= baseInput.hookDuration, `${item.id} starts inside the hook window`);
    assert.ok(
      item.end - item.start >= 1.2 - 1e-6,
      `${item.id} lasts ${item.end - item.start}s, below the 1.2 s floor`,
    );
    assert.ok(item.end - item.start <= 4.001, `${item.id} lasts ${item.end - item.start}s`);
    const previous = sorted[index - 1];
    if (previous) {
      assert.ok(
        item.start - previous.end >= 0.2 - 1e-6,
        `${previous.id} and ${item.id} violate the 0.2 s exit gap`,
      );
    }
  }
});

test('transcript top-up adds exact-word placements without moving existing anchors', async () => {
  const keywords = [{ visualKeywords: ['featured scene'], start: 10, end: 13 }];
  const concepts = [
    'America', 'accountability', 'board', 'ghost', 'spirit', 'pastors', 'degrees',
    'church', 'faith', 'doctor', 'surgery', 'house', 'toilet', 'sermon', 'family',
  ];
  const fillWords = words.map((word, index) => ({
    ...word,
    word: index % 4 === 0 ? concepts[index / 4] ?? 'the' : 'the',
  }));
  const deps = makeDeps({
    keywords,
    stockSearch: (query, call) => [
      { ...candidate('pexels', `photo-${call}`), title: query, description: query },
    ],
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      words: fillWords,
      options: { ...baseInput.options, enableFullscreen: false },
    },
    deps,
  );

  assert.equal(plan.counts.targetMin, 15);
  assert.equal(plan.items.length, 15);
  const original = plan.items.find((item) => item.id === 'card-featured-scene');
  assert.ok(original);
  assert.equal(original.start, 13, 'the original exact anchor remains untouched');

  const filled = plan.items.filter((item) => typeof item.wordIndex === 'number');
  assert.equal(filled.length, 14);
  assert.equal(new Set(plan.items.map((item) => item.cacheKey)).size, 15);
  assert.ok(deps.calls.stockQueries.some((query) => query.toLowerCase().includes('accountability')));
  assert.ok(deps.calls.stockQueries.some((query) => query.toLowerCase().includes('pastors')));
  for (const item of filled) {
    assert.equal(item.anchorText, fillWords[item.wordIndex!].word);
    assert.equal(item.start, item.wordStart! + baseInput.hookDuration);
  }
  for (let index = 1; index < plan.items.length; index += 1) {
    assert.ok(plan.items[index].start >= plan.items[index - 1].end);
  }
});

test('minimum fill does not reuse an image for unrelated transcript terms', async () => {
  const deps = makeDeps({
    keywords: [{ visualKeywords: ['featured scene'], start: 10, end: 13 }],
    stockSearch: (query) => [
      { ...candidate('pexels', 'same-photo'), title: query, description: query },
    ],
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      options: { ...baseInput.options, enableFullscreen: false },
    },
    deps,
  );

  assert.equal(plan.items.length, 1);
  assert.equal(new Set(plan.items.map((item) => item.cacheKey)).size, plan.items.length);
  assert.equal(new Set(plan.items.map((item) => item.attribution.imageUrl)).size, plan.items.length);
});

test('minimum fill reuses a prepared image for a repeated matching transcript word', async () => {
  const sameImage = candidate('pexels', 'doctor-photo');
  const deps = makeDeps({
    keywords: [{ visualKeywords: ['doctor'], start: 10, end: 13 }],
    stockSearch: (query) => [
      { ...sameImage, title: query, description: query },
    ],
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      words: [{ word: 'doctor', start: 30, end: 30.4 }],
      options: { ...baseInput.options, minImages: 2, enableFullscreen: false },
    },
    deps,
  );

  assert.equal(plan.counts.targetMin, 2);
  assert.equal(plan.items.length, 2);
  assert.equal(new Set(plan.items.map((item) => item.cacheKey)).size, 1);
  assert.equal(new Set(plan.items.map((item) => item.start)).size, 2);
  assert.ok((plan.notes ?? []).some((note) => /reused the relevant "doctor" image/i.test(note)));
});

test('minimum fill prefers a contextual alias over a misleading literal stock hit', async () => {
  const deps = makeDeps({
    keywords: [{ visualKeywords: ['surgery'], start: 10, end: 13 }],
    stockSearch: (query) => {
      const title = query === 'surgeon operating room'
        ? 'Surgeon operating in a modern operating room'
        : 'Veterinarian bandaging a cat after surgery';
      return [{ ...candidate('pexels', query), title, description: '' }];
    },
  });
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      words: [{ word: 'surgery', start: 30, end: 30.4 }],
      options: { ...baseInput.options, minImages: 2, enableFullscreen: false },
    },
    deps,
  );

  assert.equal(plan.items.length, 2);
  assert.ok(plan.items.every((item) => /surgeon/i.test(item.attribution.title ?? '')));
  assert.equal(new Set(plan.items.map((item) => item.cacheKey)).size, 1);
});

test('compact minimum fill uses a relevant image in a tight exact-anchor gap', async () => {
  const deps = makeDeps({
    keywords: [
      { visualKeywords: ['doctor'], start: 10, end: 13 },
      { visualKeywords: ['operating room'], start: 15, end: 18 },
    ],
  });
  const compactWords = Array.from({ length: 60 }, (_, index) => ({
    word: 'the',
    start: index,
    end: index + 0.2,
  }));
  compactWords[14] = { word: 'doctor', start: 13.5, end: 13.8 };
  const plan = await buildBrollPlan(
    {
      ...baseInput,
      words: compactWords,
      options: { ...baseInput.options, minImages: 3, enableFullscreen: false },
    },
    deps,
  );

  const compact = plan.items.find((item) => item.id === 'minimum-compact-14');
  assert.ok(compact);
  assert.equal(compact.start, 16.5, 'the transcript-word anchor is unchanged');
  assert.ok(compact.end - compact.start >= 1.2);
  assert.ok(compact.end - compact.start < 2.5);
  assert.equal(
    compact.cacheKey,
    plan.items.find((item) => item.id === 'card-doctor')?.cacheKey,
  );
  assert.equal(plan.items.length, plan.counts.targetMin);
});

test('dense anchors never move a start: the lower-relevance card loses its slot', async () => {
  // Every card wants the same second as an entity. Phase 4b: the full-screen
  // named thing wins, the card is dropped (or truncated to >= 1.2 s) - and both
  // keep their own anchor starts.
  const deps = makeDeps({
    entities: [{ type: 'person', name: 'Elon Musk', searchQuery: 'Elon Musk', start: 10, end: 14 }],
    keywords: Array.from({ length: 6 }, (_, index) => ({
      visualKeywords: [`electric car ${index}`],
      start: 10 + index * 0.1,
      end: 12 + index * 0.1,
    })),
  });
  const plan = await buildBrollPlan(baseInput, deps);
  const entity = plan.items.find((item) => item.kind === 'fullscreen');
  assert.ok(entity);
  assert.equal(entity!.start, 13, 'the hook offset is included exactly once');
  for (const card of plan.items.filter((item) => item.kind === 'landscape')) {
    assert.ok(card.end - card.start >= 1.2 - 1e-6, 'a surviving card is never a flicker');
    const before = card.end <= entity!.start - 0.2 + 1e-6;
    const after = card.start >= entity!.end + 0.2 - 1e-6;
    assert.ok(before || after, `card ${card.id} overlaps the entity`);
  }
  assert.ok(
    plan.skipped.some((entry) => /slot/i.test(entry.reason)) ||
      (plan.notes ?? []).some((note) => /slot|relevance|Dropped/i.test(note)),
    'the log explains what was dropped',
  );
});
