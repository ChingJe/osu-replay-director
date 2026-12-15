/**
 * Pins the whole frame tree (every node, with `shrink`, `textWidth` and `letterSpacing`) of the
 * built-in styles: each card, each pack of the sets of styles, each thumbnail and each standalone
 * HUD style that reads the theme's letter spacing, in every state (the extreme data set among
 * them), in each theme the built-in layout presets draw it with, measured with the fixed-width
 * measurer, the pessimistic one and the one that knows the fonts of the theme. The existing frame
 * snapshots keep only the outline of the nodes, so they cannot show that a change to how text is
 * shrunk left the pictures of the built-in themes as they were; these hashes can.
 *
 * The hashes are a file snapshot: `vitest -u` writes them again, which is only for a change that
 * is meant to alter the frames.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { SET_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import { THUMBNAIL_MANIFESTS } from '../src/style-packs/builtin/thumbnails/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { lookCases } from './look-cases.ts';
import { PACK_STATES, appliesTo, frameIn, spacedStandalonePacks } from './set-pack-states.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';

/**
 * The sha256 of the recorded snapshot file (see the test that uses it). Recorded again when the
 * facts row of the beatmap and player cards, the mod chips of the card without website data and
 * the title row of the strain graph became groups that draw themselves smaller when too wide:
 * the trees of those packs gained a hugging group (the nodes inside stand where they stood, which
 * the checks of the texts' places confirm); no other pack changed. Recorded again when the mods
 * element was added: its lines are new and every other line is as it was. Recorded again when the
 * beatmap card's ranked status came to follow the beatmap's own website data: only the card of
 * the extreme set's play without a website player (its beatmap is the website's) changed, by
 * drawing the status and, on its results card, no longer saying `offline`. Recorded again when
 * the row of figures of the results card with the difficulty graph came to draw itself smaller
 * when too wide: only that row of the results cards changed. Recorded again when the names, values
 * and second lines of the Showcase's avatar, card and compact leaderboards ended before the node
 * beside them (`endBefore`; a value of more than nine digits has a width limit): only the frames
 * of those three styles changed, the long ones in the extreme data set above all, and the
 * pessimistic measurer, which draws values wider than the real fonts do, also shrinks some of the
 * ordinary ones. Recorded again when the columns of the charts were put on whole units and the
 * columns of stacked skills came to start where the one under them ends, a column being at least
 * two units wide (the narrow skills chart of the Block results card has fewer columns): only the
 * column charts of the Block and Arcade cards changed. Recorded again when the compact and card
 * leaderboards and the Broadcast bar came to write the mods (`showMods`): each of their cases is
 * hashed with it off under its old key, every one of which is as it was, and with it on under a
 * new key ending in `|mods`; no line changed, lines were only added. Recorded again when the bars
 * of the strain graph were put on whole units, a played bar starting where the reading part on it
 * ends: only the strain graphs of Block, Hairline and Arcade changed. Recorded again when the
 * small combo's line came to draw itself smaller when too wide: only that style changed, its line
 * being a hugging group now. Recorded again when the made-up play of the states came to have the
 * beatmap's highest combo: only the info box combo, which writes it after the combo, changed. Recorded again when that
 * style's numbers came to stand in a line of their own, drawn smaller where it would run into the
 * label: only that style changed. Recorded again when the results card came to draw the picture,
 * the rank and the profile values typed for an Auto play, and to treat the website's player data
 * like a typed value: only the results cards of the state of Auto with the website's data changed.
 */
const PINNED_DIGEST = '7f91bce89ce32cbe6bf2972ad778e7f760519e22881e5b777f5f927973350c9c';

/** The standalone styles are hashed below, in the two themes the layout presets give them. */
const SPACED_STANDALONE = new Set(spacedStandalonePacks().map(({ manifest }) => manifest.id));

type Measuring = (theme: ComponentTheme) => TextMeasurer;
const MEASURERS: readonly (readonly [string, Measuring])[] = [
  ['fixed-width', () => MEASURER],
  ['pessimistic', () => PESSIMISTIC_MEASURER],
  ['fonts', (theme) => fontMeasurer(theme.fonts)],
];

const hashOf = (frames: readonly FrameNode[][]): string =>
  createHash('sha256').update(JSON.stringify(frames)).digest('hex').slice(0, 16);

/** The hash of every case in every theme it is drawn with, by `theme|measurer|pack|state`. */
function allHashes(): Record<string, string> {
  const hashes: Record<string, string> = {};
  const put = (key: string, frames: FrameNode[][]): void => {
    if (key in hashes) throw new Error(`Two cases are called ${key}`);
    hashes[key] = hashOf(frames);
  };
  const lookPacks = (
    label: string,
    adapt: (theme: ComponentTheme) => ComponentTheme,
    keep: (surface: string, look: string) => boolean,
  ): void => {
    for (const found of lookCases(adapt).filter(
      (c) => !SPACED_STANDALONE.has(c.pack) && keep(c.surface, c.look),
    )) {
      const theme = found.request.theme;
      for (const [name, measuring] of MEASURERS) {
        put(
          `${label}|${name}|${found.pack}|${found.where}`,
          found.moments.map((moment) => found.frame(measuring(theme), moment)),
        );
      }
    }
  };
  // Each look in its own set's theme, then the cards of Arc in the themes of the presets that use
  // them: Stable+ and No HUD (classic) and Showcase (director).
  lookPacks(
    'own',
    (theme) => theme,
    () => true,
  );
  lookPacks(
    'classic',
    () => CLASSIC_THEME,
    (surface, look) => surface === 'card' && look === 'arc',
  );
  lookPacks(
    'director',
    () => DIRECTOR_THEME,
    (surface, look) => surface === 'card' && look === 'arc',
  );

  // The standalone styles that read the letter spacing (and the health avatar), in the two themes
  // the presets give them.
  const own = new Set(
    [...SET_MANIFESTS, ...CARD_MANIFESTS, ...THUMBNAIL_MANIFESTS].map((manifest) => manifest.id),
  );
  const standalone = BUILTIN_PACKS.map((pack) => pack.manifest).filter(
    (manifest) =>
      !own.has(manifest.id) &&
      (manifest.id === 'builtin:health.avatar' ||
        JSON.stringify(manifest).includes('theme.letterSpacing')),
  );
  for (const [label, theme] of [
    ['classic', CLASSIC_THEME],
    ['director', DIRECTOR_THEME],
  ] as const) {
    for (const manifest of standalone) {
      for (const state of PACK_STATES.filter((entry) => appliesTo(manifest, entry))) {
        for (const [name, measuring] of MEASURERS) {
          const at = { ...state, measurer: measuring(theme) };
          // A style that came to write the mods (`showMods`) is hashed with it off under the key
          // it always had, which is how its frames are known to be the ones it drew before, and
          // with it on under a key of its own.
          const gained = manifest.params?.some((param) => param.key === 'showMods') === true;
          const off = { ...at, params: { ...at.params, showMods: false } };
          put(`${label}|${name}|${manifest.id}|${state.name}`, [
            frameIn(manifest, gained ? off : at, theme),
          ]);
          if (gained) {
            put(`${label}|${name}|${manifest.id}|${state.name}|mods`, [
              frameIn(manifest, at, theme),
            ]);
          }
        }
      }
    }
  }
  return hashes;
}

describe('the frame trees of the built-in styles in the themes of the built-in layout presets', () => {
  const found = allHashes();

  it('cover cards, sets, thumbnails and the standalone styles that read the letter spacing', () => {
    const keys = Object.keys(found);
    expect(keys.length).toBeGreaterThan(1000);
    for (const part of [
      '|builtin:playerCard.',
      '|builtin:leaderboard.',
      '|builtin:thumbnail.',
      '|builtin:combo.small|',
      '|builtin:pp.box|',
      '|builtin:health.avatar|',
    ]) {
      expect(
        keys.some((key) => key.includes(part)),
        part,
      ).toBe(true);
    }
  });

  it('are the ones recorded before the spacing of labels was made to fit', async () => {
    const sorted = Object.fromEntries(Object.entries(found).sort(([a], [b]) => a.localeCompare(b)));
    const text = `${JSON.stringify(sorted, null, 2)}\n`;
    // `vitest -u` rewrites a file snapshot without a word, which would turn "the frames did not
    // change" into "the frames are whatever they are now". The digest is pinned here as a literal,
    // so recording again fails until someone changes it on purpose and says why.
    expect(createHash('sha256').update(text).digest('hex')).toBe(PINNED_DIGEST);
    await expect(text).toMatchFileSnapshot('./__snapshots__/frame-tree-hashes.json');
  });
});
