// Whether two prints of the same letters, one over the other in two inks, are ringed only once.
import { expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { withThemeItem } from '../src/theme/theme-items.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { cardFrame, lookOfCard } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { paintedOf, toFrame } from './painted-frame.ts';
import { PACK_STATES, appliesTo, checkedPacks, frameIn, withinRange } from './set-pack-states.ts';

/** How far apart two prints of the same letters can be, as a share of the letter height. */
const PRINT_OFFSET = 0.2;

function doubled(nodes: readonly FrameNode[]): string[] {
  const ringed: { node: TextFrame; at: readonly [number, number] }[] = [];
  const found: string[] = [];
  for (const { node, map, opacity } of paintedOf(nodes)) {
    if (node.type !== 'text' || node.outline === undefined || node.text === '') continue;
    if (opacity === 0 || node.colour.a === 0) continue;
    const at = toFrame(map, [0, 0]) as [number, number];
    const under = ringed.find(
      (other) =>
        other.node.text === node.text &&
        other.node.size === node.size &&
        Math.hypot(at[0] - other.at[0], at[1] - other.at[1]) < node.size * PRINT_OFFSET,
    );
    if (under !== undefined) found.push(`${under.node.id} and ${node.id}`);
    ringed.push({ node, at });
  }
  return found;
}

it('rings one of two prints of the same letters in the built-in styles', () => {
  const themes = new Map(checkedPacks().map(({ manifest, theme }) => [manifest.id, theme]));
  const found = new Set<string>();
  for (const { manifest } of BUILTIN_PACKS) {
    if (manifest.type === 'thumbnail') continue;
    const cards = statesOf(manifest);
    if (cards.length > 0) {
      const theme = withThemeItem(lookOfCard(manifest.id).theme, 'textOutline', 0.08);
      for (const state of cards) {
        const time = timeOf(state, manifest);
        const frame = cardFrame(manifest, state.data, state.options, time, theme);
        for (const pair of doubled(frame)) found.add(`${manifest.id}: ${pair}`);
      }
      continue;
    }
    const theme = withThemeItem(themes.get(manifest.id) ?? CLASSIC_THEME, 'textOutline', 0.08);
    for (const state of PACK_STATES.filter((one) => appliesTo(manifest, one))) {
      const frame = frameIn(manifest, withinRange(manifest, state), theme);
      for (const pair of doubled(frame)) found.add(`${manifest.id}: ${pair}`);
    }
  }
  expect([...found]).toEqual([]);
}, 120_000);
