/** The Theme rows of a card in a missing style: those its stand-in reads, in the video's shape. */
import { describe, expect, it, vi } from 'vitest';
import type { ThemeItemId } from '@ord/core';
import { clipPlaces } from '@ord/core/edit';
import type { EditTimeline, SceneClip } from '@ord/core/edit';
import type { StyleSectionInput } from '../src/studio/panel/style-section.ts';
import { sideBySide } from '../../core/test/two-plays-fixtures.ts';

const shown: StyleSectionInput[] = [];
vi.mock('../src/studio/panel/style-section.ts', () => ({
  styleSection: (input: StyleSectionInput) => {
    shown.push(input);
    return [];
  },
}));

const { cardStyleRows } = await import('../src/studio/panel/scene-inspector.ts');

/** A video of two plays in `shape` whose results card is in a style this version lacks. */
function video(shape: 'horizontal' | 'vertical'): { timeline: EditTimeline; card: SceneClip } {
  const made = sideBySide();
  const card = clipPlaces(made).get('card')!.clip as SceneClip;
  Object.assign(card, { styleId: 'example:results.gone', options: { 'left-play': 'first' } });
  return { timeline: shape === 'vertical' ? { ...made, shape } : made, card };
}

/** The theme items the Inspector's rows of the card are drawn from. */
function usedRows(shape: 'horizontal' | 'vertical'): ReadonlySet<ThemeItemId> {
  const { timeline, card } = video(shape);
  shown.length = 0;
  cardStyleRows({ state: { timeline }, undrawnLine: () => null } as never, [card]);
  return shown[0]!.themeSection!.used;
}

const HORIZONTAL_ONLY: readonly ThemeItemId[] = [
  'judgement.meh',
  'judgement.ok',
  'textOutline.accent',
  'textOutlineColour.accent',
];

describe('the Theme rows of a results card of two plays in a missing style', () => {
  it('are those the stand-in of a vertical video reads', () => {
    const vertical = usedRows('vertical');
    const horizontal = usedRows('horizontal');
    for (const item of HORIZONTAL_ONLY) {
      expect(horizontal.has(item), item).toBe(true);
      expect(vertical.has(item), item).toBe(false);
    }
  });
});
