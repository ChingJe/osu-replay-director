// Fails when a file of packages/* imports what the layering of the repository does not allow. It
// reads the imports of every source file itself (`import`, `import type`, `export ... from`, a
// side-effect `import 'x'` and a dynamic `import()`), so the table is the only list of the layers:
//  - packages/<name>/folder-tiers.json lists the folders of that package's src, lowest tier first.
//    A file may import only the folders of its own tier and the ones below it, and not the folders
//    that the table bans for its tier (types count). A folder, or in core a module at the top of src,
//    that is in no tier, in two tiers, or listed but gone, fails too, and so does a docs/architecture.md
//    paragraph that does not name every folder of a package;
//  - packages/import-bans.json lists what each package may not import: other packages (by name and
//    by a path into their src or test folders), modules such as electron and pixi.js, its own name,
//    and in core and web Node.js modules.
// The render window's page check in packages/web/vite.config.ts reads the web table itself.
import { builtinModules } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findImports } from './read-imports.mjs';

const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const SKIPPED_FOLDERS = new Set(['node_modules', 'dist']);
const NODE_MODULES = new Set(builtinModules);

/** A table entry written with `*` as a pattern for a module name. */
const matches = (pattern, name) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`).test(name);

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
const slashes = (file) => file.split(path.sep).join('/');

/** Every source file below a folder, as absolute paths. */
async function sourceFiles(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.has(entry.name))
        files.push(...(await sourceFiles(path.join(dir, entry.name))));
    } else if (SOURCE_FILE.test(entry.name)) files.push(path.join(dir, entry.name));
  }
  return files;
}

/** Whether `specifier` is the module `name` or one of its subpaths. */
const isModule = (specifier, name) => specifier === name || specifier.startsWith(`${name}/`);

/**
 * The problems of one package's table: folders and modules that are in no tier, in two, or gone.
 * @returns {string[]}
 */
async function checkTable(name, table, srcDir) {
  const problems = [];
  const src = `packages/${name}/src`;
  const tiered = table.topLevelFiles === 'tiered';
  const entries = table.entries ?? [];
  const listed = table.tiers.flatMap((tier) => tier.folders);
  for (const folder of new Set(listed.filter((folder, i) => listed.indexOf(folder) !== i))) {
    problems.push(`packages/${name}/folder-tiers.json lists "${folder}" twice.`);
  }
  const dirEntries = await readdir(srcDir, { withFileTypes: true });
  const actual = dirEntries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  for (const folder of actual.filter((folder) => !listed.includes(folder))) {
    problems.push(
      `${src}/${folder}/ is in no tier of packages/${name}/folder-tiers.json. Add it to the tier it belongs to.`,
    );
  }
  for (const folder of listed.filter((folder) => !actual.includes(folder))) {
    problems.push(
      `packages/${name}/folder-tiers.json lists "${folder}", which is not a folder of ${src}.`,
    );
  }

  // In core the modules at the top of src belong to the tiers; elsewhere a tier may list some too.
  const tierFiles = table.tiers.flatMap((tier) => tier.files ?? []);
  const patterns = [...tierFiles, ...entries];
  const actualFiles = dirEntries
    .filter((entry) => entry.isFile() && SOURCE_FILE.test(entry.name))
    .map((entry) => entry.name);
  if (tiered) {
    for (const file of actualFiles) {
      const hits = patterns.filter((pattern) => matches(pattern, file));
      if (hits.length === 0) {
        problems.push(
          `${src}/${file} is in no tier of packages/${name}/folder-tiers.json. Add it to the tier it belongs to.`,
        );
      } else if (hits.length > 1) {
        problems.push(
          `${src}/${file} matches more than one entry of folder-tiers.json (${hits.join(', ')}); it belongs to exactly one.`,
        );
      }
    }
  }
  for (const pattern of patterns) {
    if (!actualFiles.some((file) => matches(pattern, file))) {
      problems.push(
        `packages/${name}/folder-tiers.json lists "${pattern}", which matches no module of ${src}.`,
      );
    }
  }
  // A module of a tier outside core may also be an entry (the render window's entry is in a tier).
  const counted = tiered ? patterns : tierFiles;
  for (const file of new Set(counted.filter((file, i) => counted.indexOf(file) !== i))) {
    problems.push(`packages/${name}/folder-tiers.json lists "${file}" twice.`);
  }

  // The interface tiers are the last ones: the render window's page may bundle all the others.
  let seenInterface = false;
  for (const tier of table.tiers) {
    if (tier.interface === true) seenInterface = true;
    else if (seenInterface)
      problems.push(`Tier "${tier.name}" is not an interface tier but follows one.`);
  }

  table.tiers.forEach((tier, index) => {
    const above = table.tiers
      .slice(index + 1)
      .flatMap((higher) => [...higher.folders, ...(higher.files ?? [])]);
    for (const item of tier.allowedAbove ?? []) {
      if (!above.some((candidate) => matches(item, candidate))) {
        problems.push(`Tier "${tier.name}" allows "${item}", which is in no tier above it.`);
      }
    }
    const below = table.tiers.slice(0, index).flatMap((lower) => lower.folders);
    for (const folder of tier.alsoBans ?? []) {
      if (!below.includes(folder)) {
        problems.push(`Tier "${tier.name}" also bans "${folder}", which is in no tier below it.`);
      }
    }
  });
  return problems;
}

/** Whether an import's path names a file: as written, with a known extension, or as a folder's index. */
function resolvesToFile(target) {
  const bare = target.replace(/[?#].*$/, '');
  const isFile = (file) => existsSync(file) && statSync(file).isFile();
  if (isFile(bare)) return true;
  const stem = bare.replace(/\.[cm]?[jt]sx?$/, '');
  return ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.jsx'].some(
    (extension) => isFile(stem + extension) || isFile(path.join(bare, `index${extension}`)),
  );
}

/** The place of a path under src: a folder or a module at the top of src (or nothing, for src itself). */
function unitOf(rel, folders) {
  const segments = rel.split(path.sep).filter((segment) => segment !== '');
  if (segments.length === 0 || segments[0] === '..') return null;
  const [first] = segments;
  return { name: first, isFolder: segments.length > 1 || folders.has(first) };
}

/**
 * The problems of the imports of one package's files against its table and its bans.
 * @returns {Promise<{ problems: string[]; files: number; imports: number }>}
 */
async function checkImports(repo, name, table, bans) {
  const problems = [];
  const packageDir = path.join(repo, 'packages', name);
  const srcDir = path.join(packageDir, 'src');
  const tiers = table?.tiers ?? [];
  const tiered = table?.topLevelFiles === 'tiered';
  const entries = table?.entries ?? [];
  const folders = new Set(tiers.flatMap((tier) => tier.folders));
  const tierOf = (unit) =>
    tiers.findIndex((tier) =>
      unit.isFolder
        ? tier.folders.includes(unit.name)
        : (tiered || tier.files?.includes(unit.name)) &&
          (tier.files ?? []).some((p) => matches(p, unit.name)),
    );

  let imports = 0;
  let computed = 0;
  const used = new Set();
  const files = await sourceFiles(packageDir);
  for (const file of files) {
    const fromSrc = !path.relative(srcDir, file).startsWith('..');
    const where = slashes(path.relative(repo, file));
    const text = await readFile(file, 'utf8');
    const own = fromSrc ? unitOf(path.relative(srcDir, file), folders) : null;
    const ownTier = own === null ? -1 : tierOf(own);
    let found;
    try {
      found = findImports(text, file);
    } catch (error) {
      problems.push(`${where}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    for (const { specifier, line, kind } of found) {
      imports++;
      if (specifier === null) {
        computed++;
        continue;
      }
      const fail = (rule) => problems.push(`${where}:${line}: ${kind} of "${specifier}": ${rule}`);
      const target = specifier.startsWith('.') ? path.resolve(path.dirname(file), specifier) : null;
      if (target !== null && !resolvesToFile(target)) {
        fail('the path resolves to no file, so its layer cannot be checked.');
        continue;
      }

      // What the package may not import: by name, by path, a module, a Node.js module.
      for (const other of [...(bans?.packages ?? []), ...(bans?.pathOnlyPackages ?? [])]) {
        if ((bans.packages ?? []).includes(other) && isModule(specifier, `@ord/${other}`)) {
          fail(`${name} may not import the package ${other} (${bans.why}).`);
        }
        const inOther = (base) =>
          target !== null &&
          !path.relative(path.join(repo, 'packages', other, base), target).startsWith('..');
        if (
          new RegExp(`(?:^|/)${other}/(?:src|test)/`).test(specifier) ||
          inOther('src') ||
          inOther('test')
        ) {
          fail(`${name} may not import the package ${other} by a path (${bans.why}).`);
        }
      }
      for (const module of bans?.modules ?? []) {
        if (isModule(specifier, module)) fail(`${name} may not import ${module} (${bans.why}).`);
      }
      if (fromSrc && bans?.srcOnly?.ownName === true && isModule(specifier, `@ord/${name}`)) {
        fail(`the source of ${name} may not import its own package by name (${bans.why}).`);
      }
      if (
        fromSrc &&
        bans?.srcOnly?.nodeModules === true &&
        (specifier.startsWith('node:') || NODE_MODULES.has(specifier))
      ) {
        fail(`the source of ${name} imports no Node.js module.`);
      }

      // The layers of the folders inside src.
      if (!fromSrc || own === null || target === null || tiers.length === 0) continue;
      const imported = unitOf(path.relative(srcDir, target), folders);
      if (imported === null || (imported.name === own.name && imported.isFolder === own.isFolder))
        continue;
      if (ownTier === -1) {
        // A module at the top of src that no tier lists: an entry may import anything, any other
        // imports no folder (in core such a module is reported as being in no tier).
        if (!tiered && !entries.includes(own.name) && imported.isFolder) {
          fail(
            `${where} is a module at the top of src, which imports no folder (it imports ${imported.name}/).`,
          );
        }
        continue;
      }
      const importedTier = tierOf(imported);
      const tier = tiers[ownTier];
      if (!imported.isFolder && entries.includes(imported.name) && importedTier === -1) {
        fail(`${imported.name} is an entry of the package, which nothing in src imports.`);
        continue;
      }
      if (importedTier === -1) continue;
      const label = imported.isFolder ? `${imported.name}/` : imported.name;
      const ownLabel = own.isFolder ? `${own.name}/` : own.name;
      const allowance = (tier.allowedAbove ?? []).find((p) => matches(p, imported.name));
      if (importedTier > ownTier && allowance !== undefined) used.add(`${ownTier}:${allowance}`);
      if (importedTier > ownTier && allowance === undefined) {
        fail(
          `${ownLabel} (tier "${tier.name}") may not import ${label} of the higher tier "${tiers[importedTier].name}".`,
        );
      } else if (
        importedTier < ownTier &&
        imported.isFolder &&
        (tier.alsoBans ?? []).includes(imported.name)
      ) {
        fail(
          `${ownLabel} (tier "${tier.name}") may not import ${label}: the table bans it for this tier.`,
        );
      }
    }
  }
  tiers.forEach((tier, index) => {
    for (const item of tier.allowedAbove ?? []) {
      if (!used.has(`${index}:${item}`)) {
        problems.push(
          `packages/${name}/folder-tiers.json: tier "${tier.name}" allows "${item}", but no file of it imports one. Remove the allowance.`,
        );
      }
    }
  });
  return { problems, files: files.length, imports, computed };
}

/** The package's paragraph of docs/architecture.md on its layers names every folder and module of its table. */
function checkDocs(name, table, architecture) {
  const problems = [];
  const start = architecture.indexOf(`Inside \`${name}\` the folders are layered`);
  if (start === -1) {
    return [
      `docs/architecture.md has no paragraph starting "Inside \`${name}\` the folders are layered".`,
    ];
  }
  const end = architecture.indexOf('\n\n', start);
  const paragraph = architecture.slice(start, end === -1 ? undefined : end);
  for (const folder of table.tiers.flatMap((tier) => tier.folders)) {
    if (!paragraph.includes(`\`${folder}/\``)) {
      problems.push(
        `docs/architecture.md does not name the folder \`${folder}/\` in its paragraph on the layers inside \`${name}\`.`,
      );
    }
  }
  const tiered = table.topLevelFiles === 'tiered';
  for (const file of tiered ? table.tiers.flatMap((tier) => tier.files ?? []) : []) {
    if (!paragraph.includes(`\`${file}\``)) {
      problems.push(
        `docs/architecture.md does not name the module \`${file}\` in its paragraph on the layers inside \`${name}\`.`,
      );
    }
  }
  return problems;
}

/**
 * Checks every package under `repo`.
 * @param {string} repo the root of the repository
 * @param {{ docs?: boolean }} [options] `docs: false` skips the check of docs/architecture.md
 * @returns {Promise<{ problems: string[]; summary: string[] }>}
 */
export async function checkLayers(repo, { docs = true } = {}) {
  const problems = [];
  const summary = [];
  const bans = await readJson(path.join(repo, 'packages', 'import-bans.json'));
  const packages = (await readdir(path.join(repo, 'packages'), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && !SKIPPED_FOLDERS.has(entry.name))
    .map((entry) => entry.name);
  for (const name of Object.keys(bans).filter((key) => key !== 'comment')) {
    if (!packages.includes(name))
      problems.push(`packages/import-bans.json lists "${name}", which is not a package.`);
  }
  const architecture = docs
    ? (await readFile(path.join(repo, 'docs', 'architecture.md'), 'utf8')).replace(/\r\n/g, '\n')
    : '';
  for (const name of packages) {
    if (bans[name] === undefined) {
      problems.push(
        `packages/${name} has no entry in packages/import-bans.json (an empty one if it may import anything).`,
      );
      continue;
    }
    const tableFile = path.join(repo, 'packages', name, 'folder-tiers.json');
    const table = existsSync(tableFile) ? await readJson(tableFile) : undefined;
    const before = problems.length;
    if (table !== undefined) {
      problems.push(...(await checkTable(name, table, path.join(repo, 'packages', name, 'src'))));
      if (docs) problems.push(...checkDocs(name, table, architecture));
    }
    const result = await checkImports(repo, name, table, bans[name]);
    problems.push(...result.problems);
    if (problems.length === before) {
      const layers =
        table === undefined
          ? 'no folder tiers'
          : `${table.tiers.flatMap((t) => t.folders).length} folders in ${table.tiers.length} tiers`;
      const computed =
        result.computed === 0 ? '' : `, ${result.computed} computed imports not checked`;
      summary.push(
        `${name} OK (${layers}; ${result.imports} imports in ${result.files} files${computed}).`,
      );
    }
  }
  return { problems, summary };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { root } = await import('./lib.mjs');
  const { problems, summary } = await checkLayers(root);
  for (const line of summary) console.log(line);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
