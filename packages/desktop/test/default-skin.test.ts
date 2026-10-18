// The default skin id of the application must name a built-in skin that
// ships with it: the renderer falls back to that skin for anything another
// skin lacks.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { SKINS_DIR } from '@ord/builtin-skin/location';
import { DEFAULT_SKIN_ID, builtinSkinId } from '@ord/core';
import { describe, expect, it } from 'vitest';

describe('the default skin', () => {
  it('is a built-in skin that ships with the application', () => {
    const name = readdirSync(SKINS_DIR).find((entry) => builtinSkinId(entry) === DEFAULT_SKIN_ID);
    expect(name, `no folder in ${SKINS_DIR} for ${DEFAULT_SKIN_ID}`).toBeDefined();
    expect(existsSync(path.join(SKINS_DIR, name!, 'skin.ini'))).toBe(true);
  });
});
