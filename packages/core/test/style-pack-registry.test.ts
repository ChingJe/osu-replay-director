import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  acceptsValue,
  defaultOptions,
  resolveOptions,
  schemaProblem,
} from '../src/styles/option-schema.ts';
import { registryWithPacks, resolveStyle } from '../src/styles/registry.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { paramSpec } from '../src/style-packs/param-spec.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { examplePack, minimalPack } from './style-pack-fixtures.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';

const HASH = 'a'.repeat(64);

function definition(name: string) {
  const manifest = examplePack(name);
  const result = validateStylePack(manifest, ['style.json'], { allowBuiltin: true });
  if (!result.ok) throw new Error('example is not sound');
  return packStyleDefinition(manifest, result.pack.needs, HASH);
}

describe('a pack as a style of the registry', () => {
  it('turns parameters into options with their group, help and enabledIf', () => {
    const style = definition('health-avatar');
    expect(style).toMatchObject({
      id: 'builtin:health.avatar',
      type: 'health',
      name: 'Top bar with avatar',
      needs: ['online', 'hits'],
    });
    expect(style.pack).toMatchObject({
      sha256: HASH,
      version: '1.0.0',
      author: 'osu-replay-director',
      license: 'MIT',
    });
    const shape = style.options.find((option) => option.key === 'shape');
    expect(shape).toMatchObject({ kind: 'enum', group: 'Avatar', enabledIf: 'var(--avatar)' });
    expect(style.options.find((option) => option.key === 'danger')).toMatchObject({
      help: 'The bars take this colour below the threshold.',
    });
    expect(schemaProblem(style.options)).toBeNull();
    expect(defaultOptions(style.options)).toMatchObject({
      fill: 'accent',
      dangerAt: 25,
      avatar: true,
      shape: 'circle',
    });
  });

  it('keeps stored values and resolves them like those of a built-in style', () => {
    const style = definition('combo-pop');
    const { values, issues } = resolveOptions(style.options, { size: 50, pop: 9, gone: 1 });
    expect(values.size).toBe(50);
    expect(values.pop).toBe(1.2);
    expect(issues).toEqual([
      { key: 'pop', problem: 'invalid' },
      { key: 'gone', problem: 'unknown' },
    ]);
  });

  it('joins the registry after the built-in styles, which keep their order', () => {
    const style = { ...definition('combo-pop'), id: 'example:combo.pop' };
    const registry = registryWithPacks(BUILTIN_STYLES, [style]);
    expect(registry.styles.slice(0, BUILTIN_STYLES.styles.length)).toEqual(BUILTIN_STYLES.styles);
    expect(registry.get('example:combo.pop')).toBe(style);
    expect(registry.stylesOf('combo').at(-1)).toBe(style);
    expect(registry.defaultOf('combo')?.id).toBe('builtin:combo.classic');
  });

  it('refuses a pack that takes a built-in style id', () => {
    expect(() =>
      registryWithPacks(BUILTIN_STYLES, [
        { ...definition('combo-pop'), id: 'builtin:combo.classic' },
      ]),
    ).toThrow(/twice/);
  });

  it('refuses a pack whose options are unsound', () => {
    const style = definition('combo-pop');
    const options = [...style.options, style.options[0]!];
    expect(() => registryWithPacks(BUILTIN_STYLES, [{ ...style, options }])).toThrow(
      /is listed twice/,
    );
  });

  it('falls back to the default style when a pack is not installed', () => {
    const { style, warning } = resolveStyle(BUILTIN_STYLES, 'combo', 'example:combo.pop', {
      options: {},
      shape: 'horizontal',
    });
    expect(style?.id).toBe('builtin:combo.classic');
    expect(warning).toMatchObject({ problem: 'unknown', styleId: 'example:combo.pop' });
  });
});

describe('the options pack parameters add', () => {
  it('accepts a pack font in a font option, and refuses unknown ones', () => {
    const spec = paramSpec({ key: 'face', kind: 'font', label: 'Font', default: 'display' }, [
      'display',
    ]);
    expect(acceptsValue(spec, 'display')).toBe(true);
    expect(acceptsValue(spec, 'numbers')).toBe(true);
    expect(acceptsValue(spec, 'inter')).toBe(true);
    expect(acceptsValue(spec, 'other')).toBe(false);
    expect(spec.kind).toBe('packFont');
    const plain = paramSpec({ key: 'face', kind: 'font', label: 'Font', default: 'body' }, []);
    expect(plain.kind).toBe('font');
  });

  it('accepts the pack picture ids in an image option, and a library file in an asset one', () => {
    const own = paramSpec(
      { key: 'picture', kind: 'image', label: 'P', default: 'frame', choices: ['frame'] },
      [],
    );
    expect(acceptsValue(own, 'frame')).toBe(true);
    expect(acceptsValue(own, 'b'.repeat(64))).toBe(false);
    const library = paramSpec(
      { key: 'picture', kind: 'asset', label: 'P', default: '', types: ['png', 'gif'] },
      [],
    );
    expect(library).toMatchObject({ kind: 'asset', default: '', types: ['png', 'gif'] });
    expect(acceptsValue(library, '')).toBe(true);
    expect(acceptsValue(library, 'b'.repeat(64))).toBe(true);
    expect(acceptsValue(library, 'bad')).toBe(false);
  });

  it('derives nothing from the author: a pack that declares needs is refused', () => {
    const pack = { ...minimalPack(), needs: ['performance'] } as unknown as StylePackManifest;
    const result = validateStylePack(pack, ['style.json']);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors[0]).toEqual({
        path: 'needs',
        message: 'is not a property of a style pack',
      });
  });
});
