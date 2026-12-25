// The unit-test files that `scripts/run-tests.mjs` and Vitest's sequencer treat apart.
import { globSync } from 'node:fs';
import path from 'node:path';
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

export function setArguments(set) {
  if (set === 'early') return [...EARLY_TEST_FILES];
  if (set === 'rest') return EARLY_TEST_FILES.flatMap((file) => ['--exclude', file]);
  throw new Error(`Unknown set of tests: ${JSON.stringify(set)} (early or rest).`);
}
