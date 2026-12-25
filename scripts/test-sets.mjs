// The unit-test files that `scripts/run-tests.mjs` and Vitest's sequencer treat apart.
import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseSync } from 'oxc-parser';
import { root } from './lib.mjs';

export const UNIT_TEST_GLOBS = [
  'packages/*/test/**/*.test.ts',
  'scripts/test/**/*.test.ts',
  'e2e/**/*.test.ts',
];

/**
 * The slow files that run without real data, longest first, with the seconds each took on a
 * Windows CI runner.
 *
 * @type {[file: string, seconds: number][]}
 */
export const SLOW_TEST_FILES = [
  ['packages/core/test/look-text-boxes-spaced-cards.test.ts', 271],
  ['packages/web/test/element-purity.test.ts', 163],
  ['packages/core/test/look-text-boxes-spaced-standalone.test.ts', 160],
  ['packages/core/test/look-text-boxes-spaced-hud.test.ts', 145],
  ['packages/web/test/look-links-model.test.ts', 144],
  ['packages/web/test/style-links-model.test.ts', 132],
  ['packages/web/test/look-links-one-file.test.ts', 105],
  ['packages/web/test/look-links-tracks.test.ts', 102],
  ['packages/core/test/look-fit-spacing-unchanged.test.ts', 95],
  ['packages/web/test/video-clips-at-rest.test.ts', 90],
  ['packages/core/test/set-packs-coverage.test.ts', 72],
  ['packages/core/test/look-text-boxes-spaced-removal.test.ts', 66],
  ['packages/core/test/builtin-json-copy.test.ts', 63],
  ['packages/web/test/video-clips-at-once.test.ts', 62],
  ['packages/web/test/clip-independence.test.ts', 37],
  ['packages/core/test/builtin-leaderboard-fit-themes.test.ts', 35],
  ['packages/server/test/style-folder-look-links.test.ts', 31],
  ['packages/server/test/local-sources-model.test.ts', 29],
  ['packages/server/test/style-folder-look-write-model.test.ts', 27],
  ['packages/core/test/look-text-boxes-spaced.test.ts', 26],
  ['packages/core/test/set-look-rank-chase-rows.test.ts', 26],
  ['packages/core/test/results-card-new.test.ts', 22],
  ['packages/core/test/results-facts-fit.test.ts', 21],
  ['packages/core/test/text-outline-chips.test.ts', 19],
  ['packages/web/test/incremental-measure.test.ts', 18],
  ['packages/server/test/library-move-killed.test.ts', 18],
  ['packages/server/test/helper-client.test.ts', 17],
  ['packages/core/test/natural-waits.test.ts', 16],
  ['packages/core/test/natural-frames.test.ts', 16],
  ['packages/core/test/vertical-looks.test.ts', 15],
  ['packages/core/test/frame-steps.test.ts', 14],
  ['packages/server/test/style-folder-look-model.test.ts', 12],
];

/**
 * The slow files that need real data, with the seconds each took on a machine that has it. A CI
 * runner skips them, so they take no part in dividing the shards.
 *
 * @type {[file: string, seconds: number][]}
 */
export const SLOW_REAL_DATA_FILES = [
  ['packages/core/test/stable-judgement-real.test.ts', 176],
  ['packages/core/test/auto-real.test.ts', 160],
  ['packages/web/test/timeline-markers-real.test.ts', 141],
  ['packages/core/test/judgement-digest-lazer-real.test.ts', 125],
  ['packages/core/test/replay-verification-lazer-real.test.ts', 105],
  ['packages/core/test/judgement-digest-stable-real.test.ts', 85],
  ['packages/core/test/replay-verification-hr-ez-real.test.ts', 54],
  ['packages/server/test/convert-real.test.ts', 52],
  ['packages/core/test/replay-verification-stable-real.test.ts', 45],
  ['packages/web/test/scene-slider-breaks-real.test.ts', 35],
  ['packages/core/test/hit-bins-real.test.ts', 34],
  ['packages/web/test/export-loudness-real.test.ts', 28],
  ['packages/core/test/hud-record-real.test.ts', 24],
  ['packages/core/test/auto-cursor-real.test.ts', 21],
  ['packages/web/test/pack-slider-breaks-real.test.ts', 21],
];

/** `check:quick` leaves out the slow files that take this long, in seconds. */
export const HEAVY_SECONDS = 30;

/** Short tests that read the source tree as text: `check` runs them right after the lint. */
export const EARLY_TEST_FILES = [
  'packages/core/test/reference-frame-source.test.ts',
  'packages/core/test/style-pack-schema.test.ts',
  'packages/desktop/test/app-icon.test.ts',
  'packages/desktop/test/default-skin.test.ts',
  'packages/desktop/test/development-env-vars.test.ts',
  'packages/desktop/test/third-party-notices.test.ts',
  'packages/server/test/library-removals.test.ts',
  'packages/web/test/font-files.test.ts',
  'packages/web/test/font-ligatures.test.ts',
  'packages/web/test/hard-coded-colours.test.ts',
  'packages/web/test/help-site-links.test.ts',
  'packages/web/test/help.test.ts',
  'packages/web/test/hidden-styles.test.ts',
  'scripts/test/dist-config.test.ts',
  'scripts/test/site-maps.test.ts',
  'scripts/test/site-screenshots.test.ts',
  'scripts/test/style-pack-catalogue-reference.test.ts',
];

const REAL_DATA_NAMES = ['**/*-real.test.ts', '**/*-real-data.test.ts'];

const LOCAL_DATA_MODULE = 'test-support/local-data.ts';
/** What `local-data.ts` exports that reads nothing of the local data folder. */
const READS_NOTHING = new Set(['noteSkipped', 'readSkippedSuites', 'REQUIRE_LOCAL_DATA']);
const LOCAL_DATA_VARIABLE = /process\.env\.ORD_(REQUIRE_)?LOCAL_DATA\b/;

const slashed = (file) => file.split(path.sep).join('/');

/** Every unit-test file under `folder`, relative to it, sorted. */
export function unitTestFiles(folder = root) {
  return globSync(UNIT_TEST_GLOBS, {
    cwd: folder,
    exclude: (name) => path.basename(name) === 'node_modules',
  })
    .map(slashed)
    .sort();
}

/**
 * The relative modules a file takes something from at run time, with the names it takes (`*`
 * for all of them).
 */
function takenBy(file, text) {
  const { module } = parseSync(file, text);
  const found = [];
  const add = (specifier, entries) => {
    if (!specifier?.startsWith('.')) return;
    if (entries.length > 0 && entries.every((entry) => entry.isType)) return;
    const names = entries
      .filter((entry) => !entry.isType)
      .map((entry) => entry.importName.name ?? '*');
    found.push({ specifier, names: names.length > 0 ? names : ['*'] });
  };
  for (const one of module.staticImports) add(one.moduleRequest.value, one.entries);
  for (const one of module.staticExports) {
    for (const entry of one.entries) add(entry.moduleRequest?.value, [entry]);
  }
  for (const one of module.dynamicImports) {
    const argument = text.slice(one.moduleRequest.start, one.moduleRequest.end);
    add(/^['"](.*)['"]$/.exec(argument)?.[1], []);
  }
  return found;
}

/**
 * The unit-test files that read the local data folder, themselves or through a helper they
 * import, whatever their name is. The packages' sources are not followed.
 *
 * @param {string} [folder] the repository
 * @returns {string[]} paths relative to it, sorted
 */
export function filesReadingLocalData(folder = root) {
  const data = path.join(folder, LOCAL_DATA_MODULE);
  const seen = new Map();
  const reads = (file) => {
    const known = seen.get(file);
    if (known !== undefined) return known;
    // Set before the imports are followed, which ends a cycle of imports.
    seen.set(file, false);
    const text = readFileSync(file, 'utf8');
    const found =
      (file !== data && LOCAL_DATA_VARIABLE.test(text)) ||
      takenBy(file, text).some(({ specifier, names }) => {
        const target = path.resolve(path.dirname(file), specifier);
        if (target === data) return names.some((name) => !READS_NOTHING.has(name));
        if (slashed(path.relative(folder, target)).includes('/src/')) return false;
        return /\.(ts|mjs)$/.test(target) && existsSync(target) && reads(target);
      });
    seen.set(file, found);
    return found;
  };
  return unitTestFiles(folder).filter((file) => reads(path.join(folder, file)));
}

export function setArguments(set, folder = root) {
  const without = (files) => files.flatMap((file) => ['--exclude', file]);
  const heavy = SLOW_TEST_FILES.filter(([, seconds]) => seconds >= HEAVY_SECONDS);
  if (set === 'early') return [...EARLY_TEST_FILES];
  if (set === 'rest') return without(EARLY_TEST_FILES);
  if (set === 'quick') {
    return without([...EARLY_TEST_FILES, ...heavy.map(([file]) => file), ...REAL_DATA_NAMES]);
  }
  if (set === 'real-data') {
    const files = filesReadingLocalData(folder);
    if (files.length === 0) throw new Error('No test that reads local data was found.');
    return files;
  }
  throw new Error(
    `Unknown set of tests: ${JSON.stringify(set)} (early, rest, quick or real-data).`,
  );
}
