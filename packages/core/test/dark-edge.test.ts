import { describe, expect, it } from 'vitest';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import type { LayoutPresetParts } from '../src/layout-presets/layout-preset.ts';
import { readLayoutPresetJson } from '../src/layout-presets/read-layout-preset.ts';
import { newFolder } from '../src/style-folders/new-folder.ts';
import { checkTextBoxes } from '../src/style-folders/frame-text-boxes.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import type { LookId } from '../src/theme/looks.ts';
import { placed } from './card-fixtures.ts';
import { PACK_STATES, frameIn } from './set-pack-states.ts';
import { strays } from '../src/style-folders/shape-bounds.ts';
import type { PackState } from './set-pack-states.ts';

const EDGED = BUILTIN_PACKS.map(({ manifest }) => manifest).filter(
  ({ type, params }) => type !== 'results' && params?.some(({ key }) => key === 'edge'),
);
const lookOf = (id: string) => id.split(/[.-]/u)[1] as LookId;
const CLIPS = BUILTIN_LAYOUT_PRESETS.flatMap(({ parts }) => savedElementClips(parts.tracks));

const frameOf = (id: string, state: Partial<PackState> = {}): FrameNode[] =>
  frameIn(
    BUILTIN_PACKS.find(({ manifest }) => manifest.id === id)!.manifest,
    { name: 'edge', ...state },
    BUILTIN_THEMES[lookOf(id)],
  );
const nodesOf = (frame: readonly FrameNode[]) => placed(frame).map(({ node }) => node);
const outlines = (frame: readonly FrameNode[]) =>
  nodesOf(frame).flatMap((node) => (node.type === 'text' ? [node.outline ?? null] : []));

describe('the Dark edge option', () => {
  it('is of the elements that have no plate, off unless it is asked for', () => {
    expect(EDGED.map(({ id }) => id.replace('builtin:', ''))).toEqual([
      'accuracy.arc',
      'mapInfo.arc-vertical',
      'playerInfo.arc-vertical',
      'health.hairline',
      'accuracy.hairline',
      'strainGraph.hairline',
      'hitError.hairline',
      'hitError.hairline-vertical',
      'accuracy.arcade',
      'health.visor',
      'accuracy.visor',
      'strainGraph.visor',
      'hitError.visor',
      'hitError.visor-vertical',
    ]);
    for (const { params } of EDGED)
      expect(params!.find(({ key }) => key === 'edge')).toMatchObject({
        kind: 'boolean',
        label: 'Dark edge',
        default: false,
      });
  });

  it('is on in the vertical layout presets and in no horizontal one', () => {
    for (const { id } of EDGED) {
      const vertical = CLIPS.filter(
        ({ styleId, options }) => styleId === id && options.edge === true,
      );
      const own = id.endsWith('-vertical');
      const replaced = EDGED.some((other) => other.id === `${id}-vertical`);
      expect(vertical, id).toHaveLength(replaced ? 0 : 1);
      if (!own && !replaced) expect(vertical[0]!.transform.rect!.y, id).toBeGreaterThan(200);
      expect(CLIPS.filter(({ styleId }) => styleId === id).length, id).toBe(
        own || replaced ? 1 : 2,
      );
    }
  });

  it.each(EDGED)('of $id adds to the picture and leaves the rest where it is', ({ id }) => {
    const [off, on] = [false, true].map((edge) => frameOf(id, { params: { edge } }));
    expect(frameOf(id)).toEqual(off);
    const added = nodesOf(on!).length - nodesOf(off!).length;
    const thicker = outlines(on!).filter((outline, at) => {
      const before = outlines(off!)[at]?.width ?? 0;
      return outline !== null && outline.width > before;
    });
    expect(added + thicker.length).toBeGreaterThan(0);
    const texts = (frame: readonly FrameNode[]) =>
      nodesOf(frame).flatMap((node) => (node.type === 'text' ? [node.text] : []));
    expect(texts(on!)).toEqual(texts(off!));
  });

  it.each(['hairline', 'visor'])('goes with a layout preset of %s that is sent on', (look) => {
    const edges = (parts: LayoutPresetParts) =>
      savedElementClips(parts.tracks!).flatMap(({ type, options }) =>
        options.edge === true ? [type] : [],
      );
    const found = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === `builtin:${look}-vertical`)!;
    const read = readLayoutPresetJson(JSON.stringify(builtinAsLayoutPreset(found)));
    if ('error' in read) throw new Error(read.error);
    expect(edges(read.layoutPreset.parts)).toHaveLength(4);

    const made = newFolder(`${look}-vertical`);
    if ('error' in made) throw new Error(made.error);
    const { elements } = JSON.parse(made.files.get('layout.json')!) as {
      elements: Record<string, { options?: Record<string, unknown> }>;
    };
    expect(Object.values(elements).filter(({ options }) => options?.edge === true)).toHaveLength(4);
  });

  it.each(EDGED)('of $id keeps the edge inside the box, wherever the play is', ({ id, box }) => {
    for (const { name, values } of PACK_STATES.filter((state) => state.only === undefined))
      for (const params of [{ edge: true }, { edge: true, legend: false, label: false }]) {
        const known = EDGED.find((manifest) => manifest.id === id)!.params!.map(({ key }) => key);
        const own = Object.fromEntries(
          Object.entries(params).filter(([key]) => known.includes(key)),
        );
        const frame = frameOf(id, { ...(values === undefined ? {} : { values }), params: own });
        expect(strays(box, frame), name).toEqual([]);
      }
  });

  it('is light round a dark ink of Hairline', () => {
    const colours = (ink: string) =>
      new Set(
        outlines(
          frameOf('builtin:hitError.hairline', { params: { edge: true, ink: colourOfHex(ink) } }),
        ).map((outline) => outline?.colour.r),
      );
    expect(colours('#f2efe8')).toEqual(new Set([0]));
    expect(colours('#101418')).toEqual(new Set([255]));
  });

  it('keeps the texts with their edge clear of the sides and of the bottom of a phone', () => {
    const seen = new Set<string>();
    for (const { styleId, transform, options } of CLIPS) {
      if (options.edge !== true || !/accuracy|hitError/u.test(styleId)) continue;
      const { box, place } = EDGED.find(({ id }) => id === styleId)!;
      const { x, y, height } = transform.rect ?? { ...place!, height: box.height };
      const scale = height / box.height;
      const frame = frameOf(styleId, {
        params: { edge: true, ...(options.label === false ? { label: false } : {}) },
      });
      const most = Math.max(...outlines(frame).map((outline) => outline!.width));
      for (const text of checkTextBoxes(frame, box).texts) {
        seen.add(styleId.replace('builtin:', ''));
        expect(x + (text.x0 - most) * scale, styleId).toBeGreaterThanOrEqual(72);
        expect(x + (text.x1 + most) * scale, styleId).toBeLessThanOrEqual(880);
        expect(y + (text.y0 - most) * scale, styleId).toBeGreaterThanOrEqual(230);
        expect(y + (text.y1 + most) * scale, styleId).toBeLessThanOrEqual(1590);
      }
    }
    expect([...seen].sort()).toEqual([
      'accuracy.arc',
      'accuracy.arcade',
      'accuracy.hairline',
      'accuracy.visor',
      'hitError.hairline-vertical',
      'hitError.visor-vertical',
    ]);
  });
});
