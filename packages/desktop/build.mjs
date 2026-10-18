// Bundles the Electron main process and preload script with esbuild.
// `node build.mjs` builds once; scripts/dev.mjs uses buildDesktop({ watch }).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('esbuild').BuildOptions} */
const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  // `@ord/builtin-skin/location` finds the skin files relative to its own
  // file, so it is loaded from its package at run time instead of bundled.
  external: ['electron', '@ord/builtin-skin/location'],
  sourcemap: true,
  logLevel: 'warning',
};

/** @type {import('esbuild').BuildOptions[]} */
const targets = [
  {
    ...common,
    entryPoints: [path.join(here, 'src/main.ts')],
    outfile: path.join(here, 'dist/main.mjs'),
    format: 'esm',
    // CommonJS dependencies (such as yauzl) call require() for Node built-ins,
    // which an ES module bundle does not provide on its own.
    banner: {
      js: "import { createRequire as __ordCreateRequire } from 'node:module'; const require = __ordCreateRequire(import.meta.url);",
    },
  },
  {
    // Sandboxed preload scripts must be CommonJS.
    ...common,
    entryPoints: [path.join(here, 'src/preload.ts')],
    outfile: path.join(here, 'dist/preload.cjs'),
    format: 'cjs',
  },
];

/**
 * Builds main and preload. With `watch`, keeps rebuilding on changes and calls
 * `onRebuild` after each successful rebuild that follows the first build;
 * resolves once the first build is done, with a function that stops watching.
 *
 * @param {{ watch?: boolean, onRebuild?: () => void }} [options]
 */
export async function buildDesktop({ watch = false, onRebuild } = {}) {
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
