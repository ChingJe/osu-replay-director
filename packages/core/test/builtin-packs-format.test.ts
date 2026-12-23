/**
 * The application's own packs are written in the public format and nothing more: each declares
 * the newest format version and passes every check a pack of anyone else passes. The only thing
 * that sets them apart in the validator is their namespace.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { STYLE_PACK_FORMAT_VERSION } from '../src/style-packs/types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { formatStylePackError, packReads, validateStylePack } from '../src/style-packs/validate.ts';

type Json = Record<string, unknown>;

/** The pack of `manifest` as someone else would publish it: under a namespace of their own. */
function asAnyones(manifest: StylePackManifest): Json {
  return { ...structuredClone(manifest), id: manifest.id.replace(/^builtin:/, 'test:') };
}

/** Every object in `value` (a node, a plate, …) that has the key `key`. */
function holders(value: unknown, key: string): Json[] {
  if (Array.isArray(value)) return value.flatMap((item) => holders(item, key));
  if (value === null || typeof value !== 'object') return [];
  const object = value as Json;
  return [
    ...(Object.hasOwn(object, key) ? [object] : []),
    ...Object.values(object).flatMap((inner) => holders(inner, key)),
  ];
}

describe('the format the built-in style packs are written in', () => {
  it('is the newest version, for every one of them', () => {
    expect(BUILTIN_PACKS.length).toBeGreaterThan(50);
    for (const { manifest } of BUILTIN_PACKS) {
      expect(manifest.formatVersion, manifest.id).toBe(STYLE_PACK_FORMAT_VERSION);
    }
  });

  it('is the public one: each pack is sound under the namespace of anyone else', () => {
    for (const { manifest, needs, reads } of BUILTIN_PACKS) {
      const result = validateStylePack(asAnyones(manifest), ['style.json']);
      const lines = result.ok ? [] : result.errors.map(formatStylePackError);
      expect(lines, manifest.id).toEqual([]);
      // And what the application derives from it is the same.
      if (result.ok)
        expect({ needs: result.pack.needs, reads: result.pack.reads }).toEqual({ needs, reads });
    }
  });

  it('uses the three properties of version 3, so the checks above are of something', () => {
    const using = (key: string): number =>
      BUILTIN_PACKS.filter(({ manifest }) => holders(manifest.root, key).length > 0).length;
    expect(using('overflow')).toBeGreaterThan(0);
    expect(using('textEdge')).toBeGreaterThan(0);
    expect(using('slant')).toBeGreaterThan(0);
  });

  it('needs version 3 for them like any pack: a built-in pack that said 2 would be refused', () => {
    const { manifest } = BUILTIN_PACKS.find(
      ({ manifest: { orientation, root } }) =>
        orientation === undefined && holders(root, 'textEdge').length > 0,
    )!;
    const result = validateStylePack(
      { ...structuredClone(manifest), formatVersion: 2 },
      ['style.json'],
      {
        allowBuiltin: true,
      },
    );
    const lines = result.ok ? [] : result.errors.map(formatStylePackError);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      // A pack that draws mod icons also reads names of version 3, which the line says in its own words.
      expect(line).toMatch(/needs formatVersion 3 or later \(this pack says 2\)$/);
    }
  });

  it('writes every ellipsis out with the room it is cut to, never as a parameter', () => {
    let found = 0;
    for (const { manifest } of BUILTIN_PACKS) {
      for (const node of holders(manifest.root, 'overflow')) {
        found += 1;
        expect(node.overflow, manifest.id).toBe('ellipsis');
        expect(
          Object.hasOwn(node, 'maxWidth') && Object.hasOwn(node, 'minShrink'),
          manifest.id,
        ).toBe(true);
        expect(node.wrap ?? false, manifest.id).toBe(false);
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('gives the same reads when a manifest is checked again without its namespace being open', () => {
    // An installed pack's reads are found from its manifest alone; the same is asked of a copy of
    // a built-in one, which is then checked as a pack of anyone is.
    for (const { manifest, reads } of BUILTIN_PACKS) {
      expect(packReads(structuredClone(manifest)), manifest.id).toEqual(reads);
    }
  });
});
