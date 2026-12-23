/**
 * Each place a built-in style says `fitSpacing` is there for a reason: take it away and the check
 * of the widest letter spacing finds the problem it prevents. A place is one piece of the code
 * that writes a label (a card's caption, a set's label, a standalone style's label), so it can be
 * several nodes in several looks and rows; the table says which, and which problem comes back in
 * each style. Another test makes sure no node says `fitSpacing` outside the table.
 */
import { describe, expect, it } from 'vitest';
import type { TextRule } from '../../../test-support/frame-text-boxes.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { THEMES, extraAtWidest, fittingNodes } from './look-spacing.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { lookOfPack } from '../../../test-support/look-of-pack.ts';

interface Place {
  readonly name: string;
  /** The ids of the nodes (in the packs of `expect`) the place writes. */
  readonly ids: RegExp;
  /** The problem that comes back in each pack, found in some combination of fonts of `fonts`. */
  readonly expect: readonly {
    readonly pack: string;
    readonly rule: TextRule;
    readonly a: string;
    readonly b?: string;
  }[];
  /**
   * The ids of the groups (in the packs of `expect`) that draw their row smaller as a whole when it
   * is wider than its room. They come off together with the label's `fitSpacing`, because the
   * row's own fit would otherwise hide the problem; so the test shows that the two together
   * prevent it, not that the label's `fitSpacing` alone does (the row fit would also catch these).
   */
  readonly rows?: RegExp;
  /** The combinations of fonts looked at (the theme's own when left out). */
  readonly fonts?: readonly string[];
}

const eachLook = (
  kind: string,
  looks: readonly string[],
  rest: Omit<Place['expect'][number], 'pack'>,
) => looks.map((look) => ({ pack: `builtin:${kind}.${look}`, ...rest }));

/** Every place a built-in style writes `fitSpacing`. */
const PLACES: readonly Place[] = [
  {
    name: 'the two labels of the top plays header of the results card',
    ids: /^best-(title|this)(-ink)?$/,
    expect: eachLook('results', LOOK_IDS, {
      rule: 'same-row',
      a: 'best-title',
      b: 'best-this',
    }),
  },
  {
    name: 'the date a beatmap was ranked, at the top right of the beatmap card',
    ids: /^ranked-text$/,
    expect: eachLook('beatmapCard', ['block', 'hairline', 'arcade'], {
      rule: 'same-row',
      a: 'creator',
      b: 'ranked-text',
    }),
  },
  {
    name: 'the labels of the facts of the beatmap card',
    ids: /^facts-[a-z]+-[1-9]$/,
    rows: /^facts$/,
    expect: eachLook('beatmapCard', LOOK_IDS, {
      rule: 'clipped',
      a: 'facts-ranked-1',
    }),
  },
  {
    name: 'the labels of the facts of the player card',
    ids: /^facts-[a-z]+-[1-9]$/,
    rows: /^facts$/,
    expect: [{ pack: 'builtin:playerCard.arcade', rule: 'outside-backing', a: 'facts-level-1' }],
    fonts: ['all=newsreader'],
  },
  {
    name: 'the now playing label of the player card',
    ids: /^now-playing$/,
    expect: eachLook('playerCard', LOOK_IDS, {
      rule: 'clipped',
      a: 'np-artist',
    }),
  },
  {
    name: 'the name and the skills of the title of the strain graph',
    ids: /^title-(name|skills)$/,
    rows: /^title-words$/,
    expect: eachLook('strainGraph', ['block', 'hairline', 'arcade'], {
      rule: 'outside-pack',
      a: 'title-skills',
    }),
  },
  {
    name: 'the title and the key of the difficulty chart of the results card on paper and in a frame',
    ids: /^(difficulty-title|graph-title|(legend|graph-key)-(aim|speed|speed-reading|reading|flashlight)-name)$/,
    expect: [
      {
        pack: 'builtin:results.riso',
        rule: 'same-row',
        a: 'difficulty-title',
        b: 'legend-aim-name',
      },
    ],
  },
  {
    name: 'the title and the legend of the strain graph on paper and of the one with shards',
    ids: /^(title|aim-name|speed-name|reading-name|rest-name)$/,
    // Held to a room (`maxWidth`), so nothing runs into anything without `fitSpacing` either.
    expect: [],
  },
  {
    name: 'the labels of the judgements of the hit error on paper',
    ids: /^(ok|meh|miss|break)-label$/,
    // Short labels with room beside them: nothing runs into anything without `fitSpacing` either.
    expect: [],
  },
  {
    name: 'the score, combo, misses, accuracy and mods of a row of the lines leaderboard',
    ids: /^(score|combo|misses|accuracy|mods)(-follow)?$/,
    expect: [
      { pack: 'builtin:leaderboard.hairline', rule: 'same-row', a: 'misses', b: 'accuracy' },
    ],
  },
  {
    name: 'the labels of the combo and the score of the results card for vertical videos',
    ids: /^(combo|score)-label$/,
    expect: [
      { pack: 'builtin:results.arcade-vertical', rule: 'same-row', a: 'score-label', b: 'score' },
    ],
    fonts: ['body=newsreader'],
  },
  {
    name: 'the unit of the speed of a key',
    ids: /^speed-unit-\d$/,
    // Ends before the count (`endBefore`), so nothing runs into anything without `fitSpacing`.
    expect: [],
  },
  {
    name: 'the label of a rank of the player info with blocks',
    ids: /^(global|country)-rank-label$/,
    expect: [{ pack: 'builtin:playerInfo.block', rule: 'squashed', a: 'global-rank-label' }],
    fonts: ['body=newsreader'],
  },
  {
    name: 'the label of the small combo',
    ids: /^label-text$/,
    rows: /^line$/,
    expect: [{ pack: 'builtin:combo.small', rule: 'outside-pack', a: 'label-text' }],
  },
  {
    name: 'the label of the combo box',
    ids: /^label$/,
    // Held to a room (`maxWidth`), so it does not run into the numbers without `fitSpacing` either.
    expect: [],
  },
  {
    name: 'the label of the pp box',
    ids: /^label$/,
    expect: [{ pack: 'builtin:pp.box', rule: 'same-row', a: 'label', b: 'value' }],
  },
  {
    name: 'the FC of the combo track in blocks',
    ids: /^fc$/,
    expect: [{ pack: 'builtin:combo.block-track', rule: 'outside-pack', a: 'fc' }],
    fonts: ['body=inter'],
  },
  {
    name: 'the labels of the histogram in blocks and slabs',
    ids: /^(early|late|ur-label|(ok|meh|miss|break)-label)$/,
    expect: [{ pack: 'builtin:hitError.arcade-histogram', rule: 'squashed', a: 'miss-label' }],
  },
  {
    name: 'the label of the difficulty badge in brackets',
    ids: /^label$/,
    // The states rate the play under 10 stars; set-look-badge.test.ts holds it with two digits.
    expect: [],
  },
  {
    name: 'the count of a key of the trail',
    ids: /^count-\d$/,
    expect: [{ pack: 'builtin:keys.trail', rule: 'outside-pack', a: 'count-1' }],
  },
  {
    name: 'the rank of a row of the compact leaderboard',
    ids: /^rank(-follow)?$/,
    expect: [{ pack: 'builtin:leaderboard.compact', rule: 'squashed', a: 'rank-follow' }],
  },
  {
    name: 'the stats and the accuracy of a row of the avatar leaderboard',
    ids: /^(stats|accuracy)(-follow)?$/,
    expect: [{ pack: 'builtin:leaderboard.avatar', rule: 'squashed', a: 'stats' }],
  },
  {
    name: 'the detail of a row of the Showcase cards (with the icons of its mods or without)',
    ids: /^detail(-line)?(-follow)?$/,
    // Ends before the value (`endBefore`), so nothing runs into anything without `fitSpacing`.
    expect: [],
  },
];

/**
 * `manifest` without the `fitSpacing` of the nodes whose id matches `ids` and without the
 * `fitWidth` of the groups whose id matches `rows`.
 */
function without(node: unknown, ids: RegExp, rows: RegExp | undefined): unknown {
  if (Array.isArray(node)) return node.map((entry) => without(entry, ids, rows));
  if (typeof node !== 'object' || node === null) return node;
  const record = node as Record<string, unknown>;
  const named = typeof record.id === 'string' ? record.id : '';
  const label = ids.test(named);
  const row = rows?.test(named) === true;
  return Object.fromEntries(
    Object.entries(record)
      .filter(([key]) => !(label && key === 'fitSpacing') && !(row && key === 'fitWidth'))
      .map(([key, value]) => [key, without(value, ids, rows)]),
  );
}

describe('where the built-in styles say fitSpacing', () => {
  it('is only where a place of the table writes it (and in the badges label, which has a test of its own)', () => {
    const outside: string[] = [];
    for (const { manifest } of BUILTIN_PACKS) {
      for (const { id } of fittingNodes(manifest.root)) {
        // The badges label is next to pictures, which the text box checks do not look at.
        if (id === 'badge-label' && manifest.id.startsWith('builtin:playerCard.')) continue;
        if (!PLACES.some((place) => place.ids.test(id))) outside.push(`${manifest.id} ${id}`);
      }
    }
    expect(outside).toEqual([]);
  });

  for (const place of PLACES) {
    it(`keeps ${place.name} from running into something (the problem is back without it)`, () => {
      for (const pack of new Set(place.expect.map((entry) => entry.pack))) {
        const ownTheme = lookOfPack(pack) !== null;
        const found = extraAtWidest(
          {
            filter: (one) => one.pack === pack,
            theme: ownTheme ? null : THEMES.get('director')!,
          },
          {
            dress: (manifest: StylePackManifest) =>
              manifest.id === pack
                ? ({
                    ...manifest,
                    root: without(manifest.root, place.ids, place.rows),
                  } as StylePackManifest)
                : manifest,
            only: place.fonts ?? ['own'],
            measurers: ['font', 'fixed-width', 'pessimistic'],
          },
        );
        const keys = [...found.extra.keys()];
        for (const wanted of place.expect.filter((entry) => entry.pack === pack)) {
          const named = (key: string): boolean => {
            const [, , rule, a, b] = key.split(' | ');
            return (
              rule === wanted.rule && a === wanted.a && (wanted.b === undefined || b === wanted.b)
            );
          };
          expect(
            keys.some(named),
            `${pack}: ${wanted.rule} ${wanted.a} ${wanted.b ?? ''} is not found without it (found: ${keys.join('; ')})`,
          ).toBe(true);
        }
      }
    }, 300_000);
  }
});
