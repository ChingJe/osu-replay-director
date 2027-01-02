// What a project remembers of the changes it was made with: an item still as remembered is not
// told, and the record is the same on every computer.
import { describe, expect, it } from 'vitest';
import { layoutPresetChanges, madeChangesOf } from '../src/layout-presets/layout-preset-changes.ts';
import type { LayoutPresetParts } from '../src/layout-presets/layout-preset.ts';
import { digestOf, readMadeChanges } from '../src/layout-presets/made-changes.ts';

const CONTEXT = { structure: {} as never, frameMs: 1000 / 60, shape: 'horizontal' as const };

const thumbnail = (ids: readonly string[], x = 0): LayoutPresetParts =>
  ({
    thumb: {
      styleId: 'mine',
      options: {},
      theme: {},
      styleHidden: false,
      layers: ids.map((id) => ({ id, x })),
    },
  }) as never;

const card = (styleId: string, size: number): LayoutPresetParts =>
  ({ scenes: { results: [{ styleId, options: { size } }] } }) as never;
const cards = (parts: LayoutPresetParts): LayoutPresetParts => ({
  scenes: { playerCard: [], beatmapCard: [], ...parts.scenes } as never,
});

/** Saved tracks in the order named: `p` is the playfield's place, the others hold nothing. */
const tracks = (order: string): LayoutPresetParts => ({
  tracks: {
    video: order
      .split(' ')
      .map((id) =>
        id === 'p'
          ? { role: 'playfield', id }
          : ({ id, kind: 'video', name: id, group: null, disabled: false, clips: [] } as never),
      ),
    audio: [],
    groups: [],
    links: [],
  },
});

const styled = (styleId: string, size: number): LayoutPresetParts => ({
  thumb: { styleId, options: { size }, theme: {}, styleHidden: false, layers: [] } as never,
});
const cursor = (style: string, size: number): LayoutPresetParts => ({
  cursor: { auto: { style, size } as never },
});
const video = (encoder: object, motionBlur: object): LayoutPresetParts => ({
  export: { video: { encoder, motionBlur }, fileNameTemplate: 'x' } as never,
});
const BLUR_OFF = { enabled: false, frames: 8 };
const BUILT_IN = { kind: 'webcodecs', codec: 'avc' };
const ffmpeg = (speed: string) => ({ kind: 'ffmpeg', encoder: 'libx264', speed });
const blurred = (shutter: number) => ({ enabled: true, frames: 16, shutter });

/** A choice unlike the layout preset's at the making, then an option under it changed. */
const CHOICES = [
  {
    label: 'Thumbnail style options',
    saved: styled('a', 1),
    made: styled('b', 2),
    changed: styled('b', 3),
  },
  {
    label: 'Auto cursor options',
    saved: cursor('a', 1),
    made: cursor('b', 1),
    changed: cursor('b', 2),
  },
  {
    label: 'Encoder options',
    saved: video(BUILT_IN, BLUR_OFF),
    made: video(ffmpeg('fast'), BLUR_OFF),
    changed: video(ffmpeg('slow'), BLUR_OFF),
  },
  {
    label: 'Motion blur shutter',
    saved: video(BUILT_IN, BLUR_OFF),
    made: video(BUILT_IN, blurred(180)),
    changed: video(BUILT_IN, blurred(90)),
  },
];

describe('the changes a project was made with', () => {
  it('does not tell an order as changed because an item of it was taken out', () => {
    const saved = thumbnail(['a', 'b', 'c']);
    const made = madeChangesOf(saved, thumbnail(['c', 'a', 'b']), CONTEXT);
    const told = (ids: readonly string[]) =>
      layoutPresetChanges(saved, thumbnail(ids), CONTEXT, undefined, made).map(({ to }) => to);
    expect(told(['c', 'a', 'b'])).toEqual([]);
    expect(told(['c', 'a'])).toEqual(['1 element taken out']);
    expect(told(['b', 'c', 'a'])).toEqual(['order changed']);
  });

  it('tells a layer the layout preset lacks as moved, and not once it is back or taken out', () => {
    const saved = thumbnail(['a', 'b']);
    const made = madeChangesOf(saved, thumbnail(['a', 'b', 'own']), CONTEXT);
    const told = (ids: readonly string[]) =>
      layoutPresetChanges(saved, thumbnail(ids), CONTEXT, undefined, made)
        .map(({ to }) => to)
        .join();
    expect(told(['own', 'a', 'b'])).toBe('order changed');
    expect(told(['a', 'own', 'b'])).toBe('order changed');
    expect(told(['a', 'b', 'own'])).toBe('');
    expect(told(['a', 'b'])).toBe('');
  });

  it('tells a track the layout preset lacks as moved, and not once it is back or taken out', () => {
    const made = madeChangesOf(tracks('p a b'), tracks('p a b own'), CONTEXT);
    const told = (order: string) =>
      layoutPresetChanges(tracks('p a b'), tracks(order), CONTEXT, undefined, made).map(
        ({ to }) => to,
      );
    expect(told('p a b own')).toEqual([]);
    expect(told('p a own b')).toEqual(['order changed']);
    expect(told('own p a b')).toEqual(['order changed']);
    expect(told('a p b own')).toEqual(['order changed']);
    expect(told('p b a own')).toEqual(['order changed']);
    expect(told('p a b')).toEqual([]);
    expect(told('p b a')).toEqual(['order changed']);
  });

  it('does not tell tracks put back in the order of the layout preset', () => {
    const made = madeChangesOf(tracks('p a b'), tracks('p b a own'), CONTEXT);
    const told = (order: string) =>
      layoutPresetChanges(tracks('p a b'), tracks(order), CONTEXT, undefined, made).map(
        ({ to }) => to,
      );
    expect(told('p b a own')).toEqual([]);
    expect(told('p a b own')).toEqual([]);
    expect(told('p own b a')).toEqual(['order changed']);
  });

  it('tells the options under a remembered choice', () => {
    for (const { saved, made: had, changed, label } of CHOICES) {
      const made = madeChangesOf(saved, had, CONTEXT);
      const told = (now: LayoutPresetParts) =>
        layoutPresetChanges(saved, now, CONTEXT, undefined, made).map((change) => change.label);
      expect(told(had), label).toEqual([]);
      expect(told(changed), label).toEqual([label]);
    }
  });

  it('does not take options chosen under another style for the remembered ones', () => {
    for (const [parts, label] of [
      [(style: string, size: number) => cards(card(style, size)), 'Results options'],
      [styled, 'Thumbnail style options'],
    ] as const) {
      const made = madeChangesOf(parts('a', 1), parts('b', 2), CONTEXT);
      const told = layoutPresetChanges(parts('a', 1), parts('a', 2), CONTEXT, undefined, made);
      expect(told.map((change) => change.label)).toEqual([label]);
    }
  });

  it('tells the options of a remembered style, and the style once it is another', () => {
    const saved = cards(card('a', 1));
    const made = madeChangesOf(saved, cards(card('b', 2)), CONTEXT);
    const told = (now: LayoutPresetParts) =>
      layoutPresetChanges(saved, cards(now), CONTEXT, undefined, made).map(({ label }) => label);
    expect(told(card('b', 2))).toEqual([]);
    expect(told(card('b', 3))).toEqual(['Results options']);
    expect(told(card('c', 2))).toEqual(['Results']);
    expect(told(card('a', 1))).toEqual([]);
  });

  it('has one digest for the same content in another order of keys, read back from a file', () => {
    const content = { b: [1 / 3, null], a: { d: 'x', c: true }, e: undefined };
    const read = JSON.parse(JSON.stringify({ a: { c: true, d: 'x' }, b: [1 / 3, null] })) as object;
    expect(digestOf(read)).toBe(digestOf(content));
    expect(digestOf({ ...content, a: { d: 'y', c: true } })).not.toBe(digestOf(content));
  });

  it('is read item by item, each a text or a list of texts', () => {
    const made = { 'thumb:order': ['a'], 'thumb:layer:a': digestOf(1) };
    expect(readMadeChanges(made)).toEqual(made);
    // Another version may store a kind of item this one does not know.
    const other = { 'thumb:later': 1, 'tracks:later': { a: 'b' }, 'skin:later': [1] };
    expect(readMadeChanges({ ...made, ...other })).toEqual(made);
    for (const damaged of [undefined, null, 'x', [], {}, { a: 1 }, { a: [1] }, { a: {} }]) {
      expect(readMadeChanges(damaged)).toBeNull();
    }
  });
});
