/** A card of two plays in a style that is not on this computer. */
import { describe, expect, it } from 'vitest';
import { clipPlaces } from '../src/edit/clips.ts';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { resolveClipLooks } from '../src/edit/resolve-clip-looks.ts';
import { playerFieldsOf, readsBoard } from '../src/scenes/stored-options.ts';
import type { SceneKind } from '../src/scene-kinds.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { PAIR_STYLES, pairCard, withCards } from './two-plays-card-fixtures.ts';

const styleId = 'example:results.pair';
const video = (options: SceneClip['options'], shape?: 'vertical'): EditTimeline => ({
  ...withCards({
    ...pairCard('card', 63_000, 61_000, options),
    player: { name: 'Typed One' },
    secondPlayer: { name: 'Typed Two' },
  }),
  ...(shape === undefined ? {} : { shape }),
});
const cardOf = (timeline: EditTimeline) => clipPlaces(timeline).get('card')!.clip as SceneClip;

describe('a card of two plays whose style is missing', () => {
  it.each([
    ['results', undefined, 'builtin:results.arc-pair'],
    ['results', 'vertical', 'builtin:results.arc-pair-vertical'],
    ['beatmapCard', undefined, 'builtin:beatmapCard.arc-pair'],
    ['beatmapCard', 'vertical', 'builtin:beatmapCard.arc-pair-vertical'],
  ] as const)('is drawn in the plain card of two: %s, %s', (scene, shape, fallback) => {
    const stored = video({ 'left-play': 'second', own: 3 }, shape);
    const missing = styleId.replace('results', scene);
    Object.assign(cardOf(stored), { scene: scene satisfies SceneKind, styleId: missing });
    const before = structuredClone(stored);
    const { timeline, warnings } = resolveClipLooks(stored, BUILTIN_STYLES);
    const drawn = cardOf(timeline);
    expect(drawn.styleId).toBe(fallback);
    expect(drawn.options).toMatchObject({ 'left-play': 'second' });
    expect(drawn.options).not.toHaveProperty('own');
    expect(drawn).toMatchObject({
      player: { name: 'Typed One' },
      secondPlayer: { name: 'Typed Two' },
    });
    expect(warnings.find((warning) => warning.styleId === missing)?.style).toEqual({
      problem: 'unknown',
      styleId: missing,
      type: scene,
      fallback,
    });
    expect(stored).toEqual(before);
  });

  it('still compares what it compared, and is itself again once the style is back', () => {
    const stored = video({ compare: 'score', lines: false });
    const { timeline } = resolveClipLooks(stored, BUILTIN_STYLES);
    expect(cardOf(timeline).options).toMatchObject({ compare: 'score', 'left-play': 'first' });
    expect(
      editTimelineProblem(timeline, {
        looks: 'resolved',
        styles: BUILTIN_STYLES,
        assets: [],
        severalPlays: true,
      }),
    ).toBeNull();
    expect(cardOf(resolveClipLooks(stored, PAIR_STYLES).timeline)).toEqual(cardOf(stored));
  });

  it('asks for what the plain card of two shows', () => {
    const owner = {
      type: 'results',
      styleId,
      options: { 'left-play': 'first' },
      shape: 'horizontal',
    } as const;
    expect(readsBoard(BUILTIN_STYLES, owner)).toBe(false);
    expect(readsBoard(BUILTIN_STYLES, { ...owner, options: {} })).toBe(true);
    const plain = { ...owner, styleId: 'builtin:results.arc-pair' };
    expect(playerFieldsOf(BUILTIN_STYLES, owner)).toEqual(playerFieldsOf(BUILTIN_STYLES, plain));
  });

  it('is the card of one play for one of one', () => {
    const { 'left-play': _, ...options } = cardOf(video({})).options;
    const stored = withCards({ ...cardOf(video({})), options });
    delete cardOf(stored).secondPlayer;
    const { timeline } = resolveClipLooks(stored, BUILTIN_STYLES);
    expect(cardOf(timeline).styleId).toBe('builtin:results.arc');
  });
});
