import { expect, it, vi } from 'vitest';
import type * as Validate from '../src/style-packs/validate.ts';

const asked = vi.hoisted(() => [] as string[]);
vi.mock('../src/style-packs/validate.ts', async (importOriginal) => {
  const original = await importOriginal<typeof Validate>();
  return {
    ...original,
    validateStylePack: (...input: Parameters<typeof original.validateStylePack>) => {
      asked.push((input[0] as { id: string }).id);
      return original.validateStylePack(...input);
    },
    packNeeds: (manifest: Parameters<typeof original.packNeeds>[0]) => {
      asked.push(manifest.id);
      return original.packNeeds(manifest);
    },
    packReads: (manifest: Parameters<typeof original.packReads>[0]) => {
      asked.push(manifest.id);
      return original.packReads(manifest);
    },
  };
});

it('loading the package goes through no built-in pack; using a style goes through its own alone', async () => {
  const { BUILTIN_STYLES } = await import('../src/index.ts');
  expect(asked).toEqual([]);
  const style = BUILTIN_STYLES.get('builtin:strainGraph.arc')!;
  expect(style.needs).toContain('performance');
  expect(style.options.length).toBeGreaterThan(0);
  expect(new Set(asked)).toEqual(new Set(['builtin:strainGraph.arc']));
});
