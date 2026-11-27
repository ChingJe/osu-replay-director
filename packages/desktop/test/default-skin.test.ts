// The default skin id of the application must name a built-in skin that
// ships with it: the renderer falls back to that skin for anything another
// skin lacks.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKINS_DIR } from '@ord/builtin-skin/location';
import { DEFAULT_SKIN_ID, builtinSkinId } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { resolveAppPaths } from '../src/app/app-paths.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { builtinSkins } = resolveAppPaths({ isPackaged: false, resourcesPath: '', repoRoot });

describe('the built-in skins', () => {
  it('are read from the folder the generator writes them to', () => {
    expect(builtinSkins).toBe(SKINS_DIR);
  });

  it('include the default skin', () => {
    const name = readdirSync(builtinSkins).find(
      (entry) => builtinSkinId(entry) === DEFAULT_SKIN_ID,
    );
    expect(name, `no folder in ${builtinSkins} for ${DEFAULT_SKIN_ID}`).toBeDefined();
    expect(existsSync(path.join(builtinSkins, name!, 'skin.ini'))).toBe(true);
  });
});
