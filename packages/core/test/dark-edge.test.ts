import { describe, expect, it } from 'vitest';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { checkTextBoxes } from '../src/style-folders/frame-text-boxes.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import type { LookId } from '../src/theme/looks.ts';
import { placed } from './card-fixtures.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

const EDGED = BUILTIN_PACKS.map(({ manifest }) => manifest).filter((manifest) =>
  manifest.params?.some(({ key }) => key === 'edge'),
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
      'health.hairline',
      'accuracy.hairline',
      'strainGraph.hairline',
      'hitError.hairline',
      'accuracy.arcade',
      'health.visor',
      'accuracy.visor',
      'strainGraph.visor',
      'hitError.visor',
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
      expect(vertical, id).toHaveLength(1);
      expect(vertical[0]!.transform.rect!.y, id).toBeGreaterThan(200);
      expect(CLIPS.filter(({ styleId }) => styleId === id).length, id).toBe(2);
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
    let seen = 0;
    for (const { styleId, transform, options } of CLIPS) {
      if (options.edge !== true || !/accuracy|hitError/u.test(styleId)) continue;
      const { box } = EDGED.find(({ id }) => id === styleId)!;
      const { x, y, height } = transform.rect!;
      const scale = height / box.height;
      const frame = frameOf(styleId, {
        params: { edge: true, ...(options.label === false ? { label: false } : {}) },
      });
      const most = Math.max(...outlines(frame).map((outline) => outline!.width));
      for (const text of checkTextBoxes(frame, box).texts) {
        seen += 1;
        expect(x + (text.x0 - most) * scale, styleId).toBeGreaterThanOrEqual(60);
        expect(x + (text.x1 + most) * scale, styleId).toBeLessThanOrEqual(970);
        expect(y + (text.y0 - most) * scale, styleId).toBeGreaterThanOrEqual(210);
        expect(y + (text.y1 + most) * scale, styleId).toBeLessThanOrEqual(1600);
      }
    }
    expect(seen).toBeGreaterThan(20);
  });
});
