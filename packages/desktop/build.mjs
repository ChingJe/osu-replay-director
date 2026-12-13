// Bundles the Electron main process and preload script with esbuild.
// `node build.mjs` builds once; scripts/dev.mjs uses buildDesktop({ watch }).
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { TEST_HOOKS_MARKER, testHooksRequested } from '../../scripts/test-hooks-marker.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Where the bundles go; `ORD_DESKTOP_OUT_DIR` points a build elsewhere (for tests). */
const outDir = process.env.ORD_DESKTOP_OUT_DIR ?? path.join(here, 'dist');

/** @type {import('esbuild').BuildOptions} */
const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  // Everything else is bundled; the folders the main process reads at run
  // time are located by src/app/app-paths.ts, not relative to bundled modules.
  external: ['electron'],
  sourcemap: true,
  logLevel: 'warning',
  // Test builds (`ORD_TEST_HOOKS=1`, as the renderer's) allow the audio capture's file writes.
  define: { __ORD_TEST_HOOKS__: JSON.stringify(testHooksRequested()) },
};

/**
 * The worker threads of the media code, bundled into `folder` (the server starts each by its
 * file name). A worker has to run as plain JavaScript: Node's type stripping, run in a worker
 * thread, crashes the process now and then when the thread ends.
 *
 * @param {string} folder
 * @returns {import('esbuild').BuildOptions[]}
 */
function mediaWorkerTargets(folder) {
  return [
    {
      // Inspects media files.
      ...common,
      entryPoints: [path.join(here, '../server/src/media/inspect-worker.ts')],
      outfile: path.join(folder, 'media-inspect-worker.mjs'),
      format: 'esm',
    },
    {
      // Makes media indexes.
      ...common,
      entryPoints: [path.join(here, '../server/src/media/index-worker.ts')],
      outfile: path.join(folder, 'media-index-worker.mjs'),
      format: 'esm',
    },
  ];
}

/** @type {import('esbuild').BuildOptions[]} */
const targets = [
  {
    ...common,
    entryPoints: [path.join(here, 'src/main.ts')],
    outfile: path.join(outDir, 'main.mjs'),
    format: 'esm',
    // CommonJS dependencies (such as yauzl) call require() for Node built-ins,
    // which an ES module bundle does not provide on its own.
    banner: {
      js: "import { createRequire as __ordCreateRequire } from 'node:module'; const require = __ordCreateRequire(import.meta.url);",
    },
  },
  ...mediaWorkerTargets(outDir),
  {
    // The commands on a folder of styles; main.mjs loads it only when one runs.
    ...common,
    entryPoints: [path.join(here, 'src/cli/style-commands.ts')],
    outfile: path.join(outDir, 'style-commands.mjs'),
    format: 'esm',
    banner: {
      js: "import { createRequire as __ordCreateRequire } from 'node:module'; const require = __ordCreateRequire(import.meta.url);",
    },
  },
  {
    // Sandboxed preload scripts must be CommonJS.
    ...common,
    entryPoints: [path.join(here, 'src/preload.ts')],
    outfile: path.join(outDir, 'preload.cjs'),
    format: 'cjs',
  },
];

/**
 * Builds the media workers into `folder` (for tests, which have no desktop build); resolves to
 * the paths of the inspect and the index worker.
 *
 * @param {string} folder
 * @returns {Promise<{ inspect: string, index: string }>}
 */
export async function buildMediaWorkers(folder) {
  const builds = mediaWorkerTargets(folder);
  await Promise.all(builds.map((options) => esbuild.build(options)));
  return {
    inspect: path.join(folder, 'media-inspect-worker.mjs'),
    index: path.join(folder, 'media-index-worker.mjs'),
  };
}

/**
 * Builds main and preload. With `watch`, keeps rebuilding on changes and calls
 * `onRebuild` after each successful rebuild that follows the first build;
 * resolves once the first build is done, with a function that stops watching.
 *
 * @param {{ watch?: boolean, onRebuild?: () => void }} [options]
 */
export async function buildDesktop({ watch = false, onRebuild } = {}) {
  // The output folder records whether it was built with the test hooks (see the marker's module).
  const marker = path.join(outDir, TEST_HOOKS_MARKER);
  if (testHooksRequested()) {
    await mkdir(path.dirname(marker), { recursive: true });
    await writeFile(marker, '');
  } else {
    await rm(marker, { force: true });
  }
  if (!watch) {
    await Promise.all(targets.map((options) => esbuild.build(options)));
    return async () => {};
  }
  const firstBuilds = [];
  const contexts = await Promise.all(
    targets.map((options) => {
      let first = true;
      /** @type {(value?: unknown) => void} */
      let resolveFirst = () => {};
      firstBuilds.push(new Promise((resolve) => (resolveFirst = resolve)));
      /** @type {import('esbuild').Plugin} */
      const notify = {
        name: 'notify',
        setup(build) {
          build.onEnd((result) => {
            if (first) {
              first = false;
              resolveFirst();
            } else if (result.errors.length === 0) {
              onRebuild?.();
            }
          });
        },
      };
      return esbuild.context({ ...options, plugins: [notify] });
    }),
  );
  await Promise.all(contexts.map((context) => context.watch()));
  await Promise.all(firstBuilds);
  return async () => {
    await Promise.all(contexts.map((context) => context.dispose()));
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildDesktop();
}
