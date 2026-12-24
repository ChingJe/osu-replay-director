// What a project remembers of the changes it was made with: an item still as remembered is not
// told, and the record is the same on every computer.
import { describe, expect, it } from 'vitest';
import { layoutPresetChanges, madeChangesOf } from '../src/layout-presets/layout-preset-changes.ts';
import type { LayoutPresetParts } from '../src/layout-presets/layout-preset.ts';
import { digestOf, readMadeChanges } from '../src/layout-presets/made-changes.ts';

const CONTEXT = { structure: {} as never, frameMs: 1000 / 60 };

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

  it('is read only when every item of it is a text or a list of texts', () => {
    const made = { 'thumb:order': ['a'], 'thumb:layer:a': digestOf(1) };
    expect(readMadeChanges(made)).toEqual(made);
    for (const damaged of [undefined, null, 'x', [], {}, { a: 1 }, { a: [1] }, { a: {} }]) {
      expect(readMadeChanges(damaged)).toBeNull();
    }
  });
});
