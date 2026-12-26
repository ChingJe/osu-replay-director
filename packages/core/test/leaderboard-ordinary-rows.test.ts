/**
 * Rows with at most four digits of misses, none beside an accuracy of 100 %, draw as the published
 * looks drew them, in every built-in theme and numbers font: their frame trees are pinned.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { SET_MANIFESTS, VARIANT_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { BUILTIN_THEMES, FONT_IDS } from '../src/theme/theme.ts';
import { state } from './set-pack-draw.ts';
import { CHECKED_SETS, frameIn } from './set-pack-states.ts';

const PICTURED = new Set(['plain', 'blocks', 'cut']);

/** The sha256 of the recorded file: recording it again is only for a change meant to alter rows. */
const DIGEST = 'd5f57e5066d03b25df392dbc5798403cca0d7d7d366f7bd8b54c7eccb3045edb';

const ORDINARY: readonly (readonly [misses: number, accuracy: string, combo: number])[] = [
  [0, '100.00', 2_048],
  [1, '99.99', 12_345],
  [7, '98.76', 999],
  [99, '97.05', 1_500],
  [999, '95.50', 8_765],
  [1_234, '99.10', 432],
  [9_999, '88.88', 10_001],
  [0, '91.23', 77],
];

function row([misses, accuracy, combo]: (typeof ORDINARY)[number], index: number): Item {
  return {
    rank: index + 1,
    'rank.text': String(index + 1),
    name: `Made up ${index + 1}`,
    avatar: null,
    pp: 1_234 - 97 * index,
    score: 98_765_432 - 1_234_567 * index,
    'score.total': 98_765_432 - 1_234_567 * index,
    accuracy: Number(accuracy) / 100,
    'combo.max': combo,
    'count.miss': misses,
    mods: index % 2 === 0 ? 'HDDT' : '',
    grade: 'S',
    'grade.colour': colourOfHex('#f1c94a')!,
    'accuracy.text': accuracy,
    live: false,
  };
}

function allHashes(): Record<string, string> {
  const manifests = new Map(
    [...SET_MANIFESTS, ...VARIANT_MANIFESTS].map((manifest) => [manifest.id, manifest]),
  );
  const at = state('normal', { values: { 'leaderboard.rows': ORDINARY.map(row) } });
  const hashes: Record<string, string> = {};
  for (const { tokens } of CHECKED_SETS) {
    if (!PICTURED.has(tokens.leaderboard.shape.kind)) continue;
    for (const id of [
      `builtin:leaderboard.${tokens.id}`,
      `builtin:leaderboard.${tokens.id}-chase`,
    ]) {
      for (const [name, base] of Object.entries(BUILTIN_THEMES)) {
        for (const font of [null, ...FONT_IDS]) {
          const theme = font === null ? base : { ...base, fonts: { ...base.fonts, numbers: font } };
          const frame = frameIn(
            manifests.get(id)!,
            { ...at, measurer: fontMeasurer(theme.fonts) },
            theme,
          );
          hashes[`${id}|${name}|${font ?? 'own'}`] = createHash('sha256')
            .update(JSON.stringify(frame))
            .digest('hex')
            .slice(0, 16);
        }
      }
    }
  }
  return hashes;
}

describe('the ordinary rows of the leaderboards with pictures', () => {
  it('draw the recorded frames in every theme and numbers font', async () => {
    const text = `${JSON.stringify(allHashes(), null, 2)}\n`;
    expect(Object.keys(JSON.parse(text) as object)).toHaveLength(
      3 * 2 * Object.keys(BUILTIN_THEMES).length * (FONT_IDS.length + 1),
    );
    expect(createHash('sha256').update(text).digest('hex')).toBe(DIGEST);
    await expect(text).toMatchFileSnapshot('./__snapshots__/leaderboard-ordinary-rows.json');
  });
});
