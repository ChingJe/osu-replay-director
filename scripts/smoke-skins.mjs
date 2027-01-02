// The smoke test's comparison of a package's built-in files with the repository's.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { builtinSkinsFolder, builtinStylesFolder } from './dist-config.mjs';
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

async function compare(folder, packagedFolder) {
  const files = await filesUnder(folder);
  const packaged = new Set(await filesUnder(packagedFolder));
  return { files, missing: files.filter((file) => !packaged.has(file)) };
}

/** The pictures of the built-in styles: those of the build the package was made from. */
export async function compareBuiltinStyles(resources, repository = root) {
  const { files, missing } = await compare(
    builtinStylesFolder(repository),
    path.join(resources, 'builtin-styles'),
  );
  return { count: files.length, missing };
}

export async function compareBuiltinSkins(resources, repository = root) {
  const { files, missing } = await compare(
    builtinSkinsFolder(repository),
    path.join(resources, 'builtin-skins'),
  );
  return {
    count: files.length,
    missing,
    // As in the app's own list, a folder without a skin.ini is not a skin.
    ids: files
      .filter((file) => /^[^/]+\/skin\.ini$/i.test(file))
      .map((file) => `builtin:${file.split('/')[0]}`)
      .sort(),
  };
}
