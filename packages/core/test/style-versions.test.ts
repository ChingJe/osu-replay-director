// Putting the version of a watched folder's style in the place of its earlier ones: which clips
// change, what they keep, and that nothing else is touched.
import { describe, expect, it } from 'vitest';
import {
  familyTarget,
  swapSceneStyles,
  swapThumbnailStyle,
  swapTimelineStyles,
} from '../src/edit/style-versions.ts';
import type { StyleVersionContext, StyleVersionSwap } from '../src/edit/style-versions.ts';
import { builtinSceneLooks } from '../src/style-packs/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import type { StylePlace } from '../src/styles/reference-frame.ts';
import type { OptionSchema } from '../src/styles/option-schema.ts';
import type { ThumbnailDesign } from '../src/thumbnail/design.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { element, scene, timeline, videoTrack } from './edit-fixtures.ts';

const V1 = 'draft-1111111111111111:combo.glow';
const V2 = 'draft-2222222222222222:combo.glow';
const OTHER = 'draft-3333333333333333:combo.other';
const SCENE_V1 = 'draft-4444444444444444:results.mine';
const SCENE_V2 = 'draft-5555555555555555:results.mine';

const size = (def: number): OptionSchema[number] => ({
  key: 'size',
  label: 'Size',
  kind: 'number',
  default: def,
  min: 0,
  max: 100,
  step: 1,
});

function definition(
  id: string,
  type: StyleDefinition['type'],
  options: OptionSchema,
): StyleDefinition {
  return { id, type, name: id, options, needs: [] };
}

const styles = createStyleRegistry([
  ...BUILTIN_STYLES.styles,
  definition(V1, 'combo', [size(10)]),
  definition(V2, 'combo', [size(20)]),
  definition(OTHER, 'combo', [size(10)]),
  definition(SCENE_V1, 'results', [size(10)]),
  definition(SCENE_V2, 'results', [size(20)]),
]);

const box = (width: number, height: number): StylePlace => ({
  placement: 'box',
  defaultBox: { width, height },
});
const places: Record<string, StylePlace> = {
  [V1]: box(200, 100),
  [V2]: box(400, 150),
  [OTHER]: box(200, 100),
};
const context: StyleVersionContext = { styles, placeOf: (id) => places[id] };
const swaps: StyleVersionSwap[] = [
  { family: new Set([V1, V2]), to: V2 },
  { family: new Set([SCENE_V1, SCENE_V2]), to: SCENE_V2 },
];

const familyPick = (clip: { styleId: string }) => familyTarget(swaps, clip.styleId);
const own = { x: 100, y: 100, width: 100, height: 50 };

describe('swapping the versions of a style in a time line', () => {
  const line = timeline({
    video: [
      videoTrack('a', [
        element('e1', 'combo', 0, 1000, { styleId: V1, options: { size: 10 } }),
        element('e2', 'combo', 1000, 1000, { styleId: V1, options: { size: 55 } }),
        element('e3', 'combo', 2000, 1000, { styleId: OTHER, options: { size: 10 } }),
        element('e4', 'combo', 3000, 1000, { styleId: 'builtin:combo.arc' }),
        element('e5', 'combo', 4000, 1000, { styleId: V2, options: { size: 20 } }),
      ]),
      videoTrack('b', [scene('c1', 0, 1000, { scene: 'results', styleId: SCENE_V1 })]),
    ],
  });
  line.video[0]!.clips[1] = {
    ...line.video[0]!.clips[1]!,
    transform: { ...(line.video[0]!.clips[1] as { transform: object }).transform, rect: own },
  } as never;

  const swapped = swapTimelineStyles(line, familyPick, context);
  const clip = (id: string) =>
    swapped.video.flatMap((track) => track.clips).find((c) => c.id === id)!;

  it('moves the clips of the family to the shown version and no others', () => {
    expect(clip('e1')).toMatchObject({ styleId: V2, options: { size: 20 } });
    expect(clip('e2')).toMatchObject({ styleId: V2, options: { size: 55 } });
    expect(clip('c1')).toMatchObject({ styleId: SCENE_V2, options: { size: 20 } });
    for (const id of ['e3', 'e4', 'e5']) {
      expect(clip(id)).toBe(line.video.flatMap((track) => track.clips).find((c) => c.id === id));
    }
  });

  it('scales the box a clip has of its own with the natural size, leaving a clip without one', () => {
    expect((clip('e2') as { transform: { rect: unknown } }).transform.rect).toEqual({
      x: 100,
      y: 100,
      width: 200,
      height: 50 * (150 / 100),
    });
    expect((clip('e1') as { transform: { rect: unknown } }).transform.rect).toBeNull();
  });

  it('changes nothing of a time line that has none, and returns it as it is', () => {
    expect(swapTimelineStyles(swapped, familyPick, context)).toBe(swapped);
    expect(swapTimelineStyles(line, () => null, context)).toBe(line);
  });

  it('moves only the clips a pick names, to the style it names', () => {
    const only = swapTimelineStyles(line, (c) => (c.id === 'e3' ? V2 : null), context);
    const ids = only.video.flatMap((track) => track.clips);
    expect(ids.find((c) => c.id === 'e3')).toMatchObject({ styleId: V2 });
    expect(ids.find((c) => c.id === 'e1')).toMatchObject({ styleId: V1 });
  });

  it('does not change the time line it was given', () => {
    expect(line.video[0]!.clips[0]).toMatchObject({ styleId: V1 });
  });
});

describe('swapping the versions of a style in the looks of cards and thumbnails', () => {
  it('moves the looks a project keeps for new cards', () => {
    const looks = builtinSceneLooks();
    looks.results = [
      { styleId: SCENE_V1, options: { size: 10 }, theme: CLASSIC_THEME },
      looks.results[0]!,
    ];
    const swapped = swapSceneStyles(looks, (id) => familyTarget(swaps, id), context);
    expect(swapped.results[0]).toMatchObject({ styleId: SCENE_V2, options: { size: 20 } });
    expect(swapped.results[1]).toBe(looks.results[1]);
    expect(swapped.playerCard).toBe(looks.playerCard);
    expect(swapSceneStyles(swapped, (id) => familyTarget(swaps, id), context)).toBe(swapped);
  });

  it('moves a thumbnail design drawn in an earlier version, and leaves another', () => {
    const thumb = (styleId: string): ThumbnailDesign =>
      ({ styleId, options: { size: 10 }, theme: CLASSIC_THEME, layers: [], fields: {} }) as never;
    const family: StyleVersionSwap[] = [{ family: new Set([V1, V2]), to: V2 }];
    expect(swapThumbnailStyle(thumb(V1), familyTarget(family, V1), context)).toMatchObject({
      styleId: V2,
      options: { size: 20 },
    });
    const other = thumb('builtin:thumbnail.arc');
    expect(swapThumbnailStyle(other, familyTarget(family, other.styleId), context)).toBe(other);
  });
});
