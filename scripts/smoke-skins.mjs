// The smoke test's comparison of a package's built-in skins with the repository's.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { PLATFORMS, repoLayout } from './dist-config.mjs';
import { root } from './lib.mjs';

/** Relative to `folder`, spelled with `/`; none when the folder is not there. */
async function filesUnder(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .map((file) => file.split(path.sep).join('/'))
    .sort();
}

/**
 * How many files the repository's built-in skins have, those of them that the package under
 * `resources` lacks, and the library ids the app gives those skins.
 */
export async function compareBuiltinSkins(resources) {
  const files = await filesUnder(repoLayout(root, PLATFORMS.linux.helperRid).builtinSkins);
  const packaged = new Set(await filesUnder(path.join(resources, 'builtin-skins')));
  return {
    count: files.length,
    missing: files.filter((file) => !packaged.has(file)),
    // As in the app's own list, a folder without a skin.ini is not a skin.
    ids: files
      .filter((file) => /^[^/]+\/skin\.ini$/i.test(file))
      .map((file) => `builtin:${file.split('/')[0]}`)
      .sort(),
  };
}
