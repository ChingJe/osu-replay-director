// The smoke test's comparison of a package's built-in skins with the repository's.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { PLATFORMS, hostPlatform, repoLayout } from './dist-config.mjs';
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

export async function compareBuiltinSkins(resources, repository = root) {
  const platform = hostPlatform();
  if (platform === null) throw new Error('Packages run on Windows x64 and Linux x64 only.');
  const files = await filesUnder(
    repoLayout(repository, PLATFORMS[platform].helperRid).builtinSkins,
  );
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
