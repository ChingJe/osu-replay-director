// What the pictures of the smooth shapes of the built-in styles take at 4K, where a picture is
// largest (a card at 1080p holds fewer bytes and draws no more pictures): every card case the look
// checks draw (the extreme data set among them) is drawn with the real `PackRenderer`, and the
// bytes the cache of the pictures holds once each moment is drawn are kept (the peak of a case is
// the largest of its moments, with what the case's earlier moments left in the cache). The table
// goes to test-results/e2e/shape-memory-4K.json (and to ORD_LOOK_SHOTS_DIR). The checks are that
// an ordinary card holds no more than its ceiling, and that the shapes of a card are pictures at
// all.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXITING_CARDS, exitsOf } from '../packages/core/test/card-exit-fixtures.ts';
import { lookCases } from '../packages/core/test/look-cases.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import type { CardRequest } from '../test-support/look-request.ts';
import { writeLookNumbers } from './shots.ts';

/**
 * What an ordinary card may hold live, bytes (texture and canvas both counted). The pictures' share
 * of the media memory is 192 MiB at its default limit; a picture a view shows is kept whatever the
 * share is, so this is the card's own size: the largest card at 4K is about 210 MiB.
 */
const CARD_CEILING_BYTES = 256 * 1024 * 1024;

/** The most pictures of shapes a card may draw over its entrance (see the check that uses it). */
const MOST_PICTURES_OF_AN_ENTRANCE = 30;

/** The cards cut like a gem draw a picture for each face: 51 and 36, and over 100 if every frame drew its own. */
const MOST_PICTURES_OF_A_GEM_ENTRANCE = 60;
const GEM_CARDS: readonly string[] = ['results.facet', 'results.facet-vertical'];

/**
 * The upright results card of two plays in Facet: 34 pictures, each of a shape of its own (the
 * faces of two grades, the corners of two cut pictures and the plates of five parts), all drawn
 * in its first frame.
 */
const MOST_PICTURES_OF_TWO_UPRIGHT_GEMS = 36;

const mostPicturesOf = (look: string): number => {
  if (GEM_CARDS.includes(look)) return MOST_PICTURES_OF_A_GEM_ENTRANCE;
  if (look === 'results.facet-pair-vertical') return MOST_PICTURES_OF_TWO_UPRIGHT_GEMS;
  return MOST_PICTURES_OF_AN_ENTRANCE;
};

let harness: HarnessPage;

beforeAll(async () => {
  harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

interface Entrance {
  readonly look: string;
  readonly where: string;
  readonly request: CardRequest;
}

/** The ways out a card offers that are its own and are not the one it starts with. */
function otherExits(pack: string): string[] {
  const manifest = EXITING_CARDS.find(({ id }) => id === pack);
  if (manifest === undefined) return [];
  const chosen = manifest.params!.find(({ key }) => key === 'exit')!.default;
  return exitsOf(manifest)
    .map(({ value }) => value)
    .filter((value) => value !== chosen && value !== 'fade');
}

/**
 * Every card pack's first ordinary case, drawn over its whole length frame by frame (60 a second),
 * leaving by each way out of its own (the program's fade draws no other picture).
 */
function entranceRequests(): Entrance[] {
  const seen = new Set<string>();
  const found: Entrance[] = [];
  for (const entry of lookCases()) {
    if (entry.surface !== 'card' || entry.tier !== 'ordinary' || seen.has(entry.pack)) continue;
    seen.add(entry.pack);
    const { request } = entry;
    if (request.surface !== 'card') continue;
    const times: Record<string, number> = {};
    for (let at = 0, frame = 0; at <= request.length; at = (++frame * 1000) / 60) {
      times[`frame-${frame}`] = at;
    }
    const look = entry.pack.replace('builtin:', '');
    found.push({ look, where: entry.where, request: { ...request, times } });
    for (const exit of otherExits(entry.pack)) {
      const options = { ...request.options, exit };
      found.push({ look, where: exit, request: { ...request, options, times } });
    }
  }
  return found;
}

interface Row {
  readonly surface: string;
  readonly look: string;
  readonly pack: string;
  readonly where: string;
  readonly tier: string;
  readonly bytes: number;
  readonly count: number;
  readonly largest: { readonly key: string; readonly bytes: number }[];
}

describe('the memory of the smooth shapes of the built-in styles', () => {
  for (const [name, density] of [['4K', 2]] as const) {
    it(`keeps an ordinary card within its memory ceiling at ${name}`, async () => {
      const rows: Row[] = [];
      for (const found of lookCases().filter((entry) => entry.surface === 'card')) {
        const moments = await harness.page.evaluate(
          ([request, options]) => window.__lookChecks!.run(request, options),
          [found.request, { pictures: false, density }] as const,
        );
        rows.push({
          surface: found.surface,
          look: found.look,
          pack: found.pack,
          where: found.where,
          tier: found.tier,
          bytes: Math.max(...moments.map((moment) => moment.shapes.bytes)),
          count: Math.max(...moments.map((moment) => moment.shapes.count)),
          largest: moments.reduce((most, moment) =>
            moment.shapes.bytes > most.shapes.bytes ? moment : most,
          ).shapes.largest,
        });
      }
      const peak = (surface: string): Row =>
        rows
          .filter((row) => row.surface === surface)
          .reduce((most, row) => (row.bytes > most.bytes ? row : most));
      const summary = {
        density,
        cases: rows.length,
        peakCard: peak('card'),
        rows,
      };
      await writeLookNumbers(
        'shape-memory',
        `shape-memory-${name}.json`,
        JSON.stringify(summary, null, 1),
      );
      const mib = (bytes: number): string => (bytes / 1024 / 1024).toFixed(2);
      console.info(
        `${name}: ${rows.length} cases; peak card ${mib(summary.peakCard.bytes)} MiB (${summary.peakCard.count} pictures, ${summary.peakCard.pack} ${summary.peakCard.where})`,
      );
      expect(summary.peakCard.count, 'the shapes of a card are pictures').toBeGreaterThan(0);
      // The extreme data set may take more; the cards as they are in a video fit the ceiling.
      const ordinary = rows.filter((row) => row.surface === 'card' && row.tier === 'ordinary');
      expect(ordinary.length).toBeGreaterThan(0);
      const over = ordinary
        .filter((row) => row.bytes > CARD_CEILING_BYTES)
        .map((row) => `${row.pack} ${row.where}: ${mib(row.bytes)} MiB`);
      expect(over, `ordinary cards over ${mib(CARD_CEILING_BYTES)} MiB at ${name}`).toEqual([]);
    }, 900_000);
  }
});

describe('the pictures of a card while its elements enter', () => {
  for (const [name, density] of [['4K', 2]] as const) {
    it(`draws a few pictures for what pops, grows or wipes in, at ${name}`, async () => {
      const rows = [];
      for (const found of entranceRequests()) {
        const moments = await harness.page.evaluate(
          ([request, options]) => window.__lookChecks!.run(request, options),
          [found.request, { pictures: false, density }] as const,
        );
        const last = moments[moments.length - 1]!;
        rows.push({
          look: found.look,
          where: found.where,
          frames: moments.length,
          // Pictures drawn over the whole entrance, and the most the cache held at a moment.
          drawn: last.shapes.drawn,
          peakBytes: Math.max(...moments.map((moment) => moment.shapes.bytes)),
          peakCount: Math.max(...moments.map((moment) => moment.shapes.count)),
          largest: moments.reduce((most, moment) =>
            moment.shapes.bytes > most.shapes.bytes ? moment : most,
          ).shapes.largest,
        });
      }
      await writeLookNumbers(
        'shape-memory',
        `shape-pop-${name}.json`,
        JSON.stringify(rows, null, 1),
      );
      console.info(
        `${name}: ${rows
          .map(
            (row) =>
              `${row.look} (${row.where}) ${row.drawn} pictures in ${row.frames} frames, peak ${(row.peakBytes / 1024 / 1024).toFixed(1)} MiB`,
          )
          .join('; ')}`,
      );
      expect(rows.map((row) => row.look)).toEqual(expect.arrayContaining([...GEM_CARDS]));
      expect(
        rows.filter((row) => row.drawn === 0).map((row) => `${row.look} (${row.where})`),
        'looks whose entrance draws no picture',
      ).toEqual([]);
      // A card draws the pictures of its distinct shapes once and a few more for the sizes a
      // popping group passes through (the density ladder: about three each). Measured: 1 to 23
      // pictures, the results cards (whose grade circle pops) the most. Drawn at the density of
      // every frame instead, the results cards made 67 to 101 (the other cards are the same as
      // now), so the bound sits between the two.
      expect(
        rows
          .filter((row) => row.drawn > mostPicturesOf(row.look))
          .map(
            (row) =>
              `${row.look} (${row.where}): ${row.drawn} pictures over ${row.frames} frames, at most ${mostPicturesOf(row.look)}`,
          ),
        'looks drawing too many pictures over their entrance',
      ).toEqual([]);
    }, 900_000);
  }
});
