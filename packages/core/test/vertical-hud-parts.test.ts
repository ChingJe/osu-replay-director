import { describe, expect, it } from 'vitest';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { TIME } from '../src/style-folders/hud-states.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { byId, placed } from './card-fixtures.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { VERTICAL_LOOKS } from './vertical-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

const frameOf = (look: LookId, type: string, state: Partial<PackState> = {}): FrameNode[] => {
  const { manifest } = BUILTIN_PACKS.find(
    (pack) => pack.manifest.id === `builtin:${type}.${look}-vertical`,
  )!;
  return frameIn(manifest, { name: 'parts', ...state }, BUILTIN_THEMES[themeIdOfLook(look)]);
};
const textsOf = (frame: readonly FrameNode[]) =>
  placed(frame).flatMap(({ node }) => (node.type === 'text' ? [node] : []));

describe.each(VERTICAL_LOOKS)('the top of a vertical video in %s', (look) => {
  it('has the mods of the play, unless they are turned off', () => {
    const mods = (params: Record<string, boolean>) =>
      textsOf(frameOf(look, 'playerInfo', { params }))
        .filter(({ id }) => id === 'mod-acronym')
        .map(({ text }) => text);
    expect(mods({})).toEqual(['HD', 'DT']);
    expect(mods({ showMods: false })).toEqual([]);
  });

  it('has the name of the difficulty, unless it is turned off', () => {
    const difficulty = (params: Record<string, boolean>) =>
      textsOf(frameOf(look, 'mapInfo', { params, values: { 'beatmap.version': 'Extra' } }))
        .filter(({ id }) => id === 'difficulty')
        .map(({ text }) => text.toLowerCase().replaceAll(/[[\]]/gu, ''));
    expect(difficulty({})).toEqual(['extra']);
    expect(difficulty({ difficulty: false })).toEqual([]);
  });
});

it('shakes the numbers of the vertical Arcade combo when it breaks, and only then', () => {
  const shift = (since: number): number =>
    byId(
      frameOf('arcade', 'combo', {
        events: { 'combo.break': [{ time: TIME - since, data: { lost: 412 } }] },
      }),
      'shaken',
    )!.x;
  const during = Array.from({ length: 20 }, (_, step) => shift(step * 20));
  expect(Math.max(...during)).toBeGreaterThan(3);
  expect(Math.min(...during)).toBeLessThan(-3);
  expect(shift(5000)).toBe(0);
});

describe('the edge of the letters and lines of the vertical Hairline styles', () => {
  const edges = (type: string, ink: string): Set<string> => {
    const nodes = placed(frameOf('hairline', type, { params: { ink: colourOfHex(ink) } })).map(
      ({ node }) => node,
    );
    const colours = nodes.flatMap((node) => {
      if (node.type === 'text') return node.text === '' ? [] : [node.outline?.colour ?? null];
      const isEdge = node.type !== 'group' && node.id?.endsWith('-edge') === true;
      if (!isEdge || node.type === 'image' || node.type === 'polygon') return [];
      return [node.stroke?.colour ?? node.fill];
    });
    return new Set(
      colours.map((colour) =>
        colour !== null && 'r' in colour ? `${colour.r} ${colour.g} ${colour.b}` : 'none',
      ),
    );
  };

  it.each(['mapInfo', 'playerInfo', 'combo', 'pp', 'leaderboard'])(
    'is black round a light ink and white round a dark one (%s)',
    (type) => {
      expect(edges(type, '#ffffff')).toEqual(new Set(['0 0 0']));
      expect(edges(type, '#101418')).toEqual(new Set(['255 255 255']));
    },
  );
});
