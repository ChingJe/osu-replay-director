// Fails when the layering of the folders in a package's src (packages/web, packages/server and packages/desktop) is
// not the one in the package's folder-tiers.json, which lists every folder once, lowest tier first:
//  - a folder of src that the table does not list (or a listed folder that is gone);
//  - a tier's noRestrictedImports override in biome.jsonc that does not ban exactly the folders
//    of the tiers above it (or is missing), or the override of the modules at the top of src, or
//    that does not ban exactly the other packages the package may not import;
//  - an interface tier that is followed by one that is not;
//  - a folder that the package's own layering paragraph in docs/architecture.md does not name.
// The render window's page check in packages/web/vite.config.ts reads the web table itself.
import { readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { root } from './lib.mjs';

/** The packages whose folders are layered. */
const PACKAGES = ['web', 'server', 'desktop'];

/** The entry that tells an override's group of banned packages from its group of banned folders. */
const PACKAGE_MARKER = { web: 'electron', server: 'electron', desktop: '@ord/web' };

/** What each override of a package bans besides folders: the packages (and modules) it may not import. */
const PACKAGE_BANS = {
  web: [
    '@ord/server',
    '@ord/server/**',
    '**/server/src/**',
    '**/server/test/**',
    '@ord/desktop',
    '@ord/desktop/**',
    '**/desktop/src/**',
    '**/desktop/test/**',
    '@ord/builtin-skin',
    '@ord/builtin-skin/**',
    '**/builtin-skin/src/**',
    '**/builtin-skin/test/**',
    'electron',
  ],
  server: [
    '@ord/desktop',
    '@ord/desktop/**',
    '**/desktop/src/**',
    '**/desktop/test/**',
    '@ord/web',
    '@ord/web/**',
    '**/web/src/**',
    '**/web/test/**',
    '@ord/builtin-skin',
    '@ord/builtin-skin/**',
    '**/builtin-skin/src/**',
    '**/builtin-skin/test/**',
    'electron',
    'pixi.js',
  ],
  desktop: [
    '@ord/web',
    '@ord/web/**',
    '**/web/src/**',
    '**/web/test/**',
    '**/builtin-skin/src/**',
    '**/builtin-skin/test/**',
    'pixi.js',
  ],
};

const problems = [];

/** Biome's configuration is JSON with comments and trailing commas; this reads it as data. */
function parseJsonc(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '\\') out += text[++i];
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else {
      out += c;
    }
  }
  return JSON.parse(out.replace(/,(\s*[\]}])/g, '$1'));
}

const biome = parseJsonc(readFileSync(path.join(root, 'biome.jsonc'), 'utf8'));
// A checkout with Windows line endings must read like any other: paragraphs end at a blank line.
const architecture = readFileSync(path.join(root, 'docs', 'architecture.md'), 'utf8').replace(
  /\r\n/g,
  '\n',
);

/** Checks the folders of one package against its table, the overrides and docs/architecture.md. */
async function checkPackage(name) {
  const problemsBefore = problems.length;
  const SRC = `packages/${name}/src`;
  const table = JSON.parse(
    readFileSync(path.join(root, 'packages', name, 'folder-tiers.json'), 'utf8'),
  );
  const listed = table.tiers.flatMap((tier) => tier.folders);
  const duplicates = listed.filter((folder, i) => listed.indexOf(folder) !== i);
  for (const folder of new Set(duplicates))
    problems.push(`folder-tiers.json lists "${folder}" twice.`);

  // (a) The folders of src are the listed ones.
  const actual = (await readdir(path.join(root, SRC), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  for (const folder of actual) {
    if (!listed.includes(folder)) {
      problems.push(
        `${SRC}/${folder}/ is in no tier of packages/${name}/folder-tiers.json. Add it to the tier it belongs to, and add its override to biome.jsonc.`,
      );
    }
  }
  for (const folder of listed) {
    if (!actual.includes(folder)) {
      problems.push(`folder-tiers.json lists "${folder}", which is not a folder of ${SRC}.`);
    }
  }

  // The interface tiers are the last ones: the render window's page may bundle all the others.
  let seenInterface = false;
  for (const tier of table.tiers) {
    if (tier.interface === true) seenInterface = true;
    else if (seenInterface) {
      problems.push(`Tier "${tier.name}" is not an interface tier but follows one.`);
    }
  }

  // (b) The overrides of biome.jsonc.
  const overrides = biome.overrides.filter((override) =>
    override.includes.some((entry) => entry.startsWith(`${SRC}/`)),
  );

  /** The sorted entries of `includes` an override should have. */
  const sorted = (list) => [...list].sort();

  /** The folders an override bans, apart from the packages the package may not import. */
  function bannedFolders(override) {
    const patterns = override.linter.rules.style.noRestrictedImports.options.patterns;
    const folders = [];
    const packages = [];
    for (const { group } of patterns) {
      if (group.includes(PACKAGE_MARKER[name])) packages.push(...group);
      else folders.push(...group);
    }
    return { folders, packages };
  }

  /** Checks that the override with exactly these `includes` bans exactly `banned`. */
  function checkOverride(label, includes, banned) {
    const override = overrides.find(
      (entry) => JSON.stringify(sorted(entry.includes)) === JSON.stringify(sorted(includes)),
    );
    if (override === undefined) {
      problems.push(`biome.jsonc has no override for ${label} (includes ${includes.join(', ')}).`);
      return;
    }
    const found = bannedFolders(override);
    for (const pattern of PACKAGE_BANS[name]) {
      if (!found.packages.includes(pattern)) {
        problems.push(`biome.jsonc: the override for ${label} must ban ${pattern}.`);
      }
    }
    for (const pattern of found.packages) {
      if (!PACKAGE_BANS[name].includes(pattern)) {
        problems.push(`biome.jsonc: the override for ${label} must not ban ${pattern}.`);
      }
    }
    const want = banned.map((folder) => `**/${folder}/**`);
    for (const pattern of want) {
      if (!found.folders.includes(pattern)) {
        problems.push(`biome.jsonc: the override for ${label} must ban ${pattern}.`);
      }
    }
    for (const pattern of found.folders) {
      if (!want.includes(pattern)) {
        problems.push(`biome.jsonc: the override for ${label} must not ban ${pattern}.`);
      }
    }
  }

  table.tiers.forEach((tier, index) => {
    const banned = table.tiers.slice(index + 1).flatMap((above) => above.folders);
    if (banned.length === 0) return;
    const includes = [
      ...tier.folders.map((folder) => `${SRC}/${folder}/**`),
      ...(tier.files ?? []).map((file) => `${SRC}/${file}`),
    ];
    checkOverride(`the tier "${tier.name}"`, includes, banned);
  });
  checkOverride(
    'the modules at the top of src',
    [`${SRC}/*.ts`, ...table.entries.map((file) => `!${SRC}/${file}`)],
    listed,
  );

  // The package's own layering paragraph of docs/architecture.md names every folder (folders such as
  // `library/` exist in both packages, so the other package's paragraph does not count).
  const start = architecture.indexOf(`Inside \`${name}\` the folders are layered`);
  if (start === -1) {
    problems.push(
      `docs/architecture.md has no paragraph starting "Inside \`${name}\` the folders are layered".`,
    );
  } else {
    const end = architecture.indexOf('\n\n', start);
    const paragraph = architecture.slice(start, end === -1 ? undefined : end);
    for (const folder of listed) {
      if (!paragraph.includes(`\`${folder}/\``)) {
        problems.push(
          `docs/architecture.md does not name the folder \`${folder}/\` in its paragraph on the layers inside \`${name}\`.`,
        );
      }
    }
  }

  if (problems.length === problemsBefore) {
    console.log(
      `${name} folder layers OK (${listed.length} folders in ${table.tiers.length} tiers).`,
    );
  }
}

for (const name of PACKAGES) await checkPackage(name);

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exitCode = 1;
}
