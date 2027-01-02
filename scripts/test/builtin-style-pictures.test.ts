import { expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../../packages/core/src/index.ts';
import drawn from '../../packages/builtin-skin/test/horns-pictures.json' with { type: 'json' };

it('has a picture drawn for each one a built-in style shows, and no other', () => {
  const styles = BUILTIN_PACKS.filter(({ manifest }) => manifest.assets !== undefined);
  expect(styles.map(({ manifest }) => manifest.id)).toEqual(['builtin:character.horns']);
  const files = Object.values(styles[0]!.manifest.assets!).map(({ file }) => file);
  expect(files.sort()).toEqual(
    Object.keys(drawn)
      .map((name) => `images/${name}.png`)
      .sort(),
  );
});
