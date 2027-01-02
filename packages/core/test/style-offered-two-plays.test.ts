/** Which cards a video of two plays lists, and which a video of one does. */
import { describe, expect, it } from 'vitest';
import { projectMediaAvailable } from '../src/edit/project-media.ts';
import { onePlay } from '../src/edit/plays.ts';
import { videoKindOf } from '../src/edit/frame-shape.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { isForTwoPlays, isOfferedIn } from '../src/styles/style-shape.ts';
import type { FrameShape } from '../src/styles/reference-frame.ts';
import { sideBySide, BOTH } from './two-plays-fixtures.ts';

const cardStyle = (id: string, change: Partial<StyleDefinition>): StyleDefinition => ({
  id,
  type: 'results',
  name: 'Card',
  needs: [],
  options: [],
  ...change,
});
const ONE = cardStyle('example:results.one', {});
const TWO = cardStyle('example:results.two', { plays: 2 });
const TWO_TALL = cardStyle('example:results.two-vertical', { plays: 2, orientation: 'vertical' });
const STYLES = registryWithPacks(BUILTIN_STYLES, [ONE, TWO, TWO_TALL]);

const listed = (twoPlays: boolean, shape: FrameShape = 'horizontal'): string[] =>
  STYLES.stylesOf('results')
    .filter((style) => isOfferedIn(STYLES, style, { shape, twoPlays }))
    .map(({ id }) => id);

describe('the cards a project lists', () => {
  it('are those of two plays in a video of two, and the others in a video of one', () => {
    expect(listed(false)).toContain(ONE.id);
    expect(listed(false)).toContain('builtin:results.arc');
    expect(listed(false)).not.toContain(TWO.id);
    expect(listed(true)).toContain(TWO.id);
    expect(STYLES.stylesOf('results').filter(({ id }) => listed(true).includes(id))).toSatisfy(
      (styles: StyleDefinition[]) => styles.every(isForTwoPlays),
    );
  });

  it('are those of the shape of the video too', () => {
    expect(listed(true)).not.toContain(TWO_TALL.id);
    expect(listed(true, 'vertical')).toContain(TWO_TALL.id);
    expect(listed(true, 'vertical')).not.toContain(TWO.id);
  });

  it('list the styles of elements for two plays only in a video of two', () => {
    const pairs = STYLES.stylesOf('accuracy').filter(isForTwoPlays);
    expect(pairs.map(({ id }) => id)).toContain('builtin:accuracy.arc-pair');
    for (const style of pairs) {
      expect(isOfferedIn(STYLES, style, { shape: 'horizontal', twoPlays: false }), style.id).toBe(
        false,
      );
    }
    expect(
      isOfferedIn(STYLES, STYLES.get('builtin:accuracy.arc-pair')!, {
        shape: 'horizontal',
        twoPlays: true,
      }),
    ).toBe(true);
    const single = STYLES.get('builtin:accuracy.arc')!;
    expect(isOfferedIn(STYLES, single, { shape: 'horizontal', twoPlays: true })).toBe(
      isOfferedIn(STYLES, single, { shape: 'horizontal', twoPlays: false }),
    );
  });

  it('are asked for by the plays the time line has', () => {
    const { others: _, ...one } = sideBySide();
    expect(videoKindOf(sideBySide())).toEqual({ shape: 'horizontal', twoPlays: true });
    expect(videoKindOf(one)).toEqual({ shape: 'horizontal', twoPlays: false });
  });

  it('have no card of a player in a video of two', () => {
    expect(projectMediaAvailable('playerCard', onePlay(BOTH.first))).toBe(true);
    expect(projectMediaAvailable('playerCard', BOTH)).toBe(false);
    expect(projectMediaAvailable('beatmapCard', BOTH)).toBe(true);
    expect(projectMediaAvailable('results', BOTH)).toBe(true);
  });
});
