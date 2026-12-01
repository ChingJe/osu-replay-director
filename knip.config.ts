import type { KnipConfig } from 'knip';

// The default run counts test files as users, so an export that nothing but its own file uses is
// reported (a value should lose its `export`; interfaces and types stay, callers name them in
// signatures). The production run ignores tests, where an export used only by tests is tagged
// `@internal`; there an export used by its own file stays accepted.
const production = process.argv.includes('--production');

const config: KnipConfig = {
  ignoreExportsUsedInFile: production ? true : { interface: true, type: true },
  workspaces: {
    '.': {
      entry: [
        'scripts/*.mjs',
        'scripts/*.d.mts',
        'test-support/fake-helper.mjs',
        'site/.vitepress/config.ts!',
        'site/.vitepress/theme/index.ts!',
      ],
      ignoreDependencies: ['electron'],
      ignoreBinaries: ['reg.exe', 'Xvfb'],
      vitest: {
        config: ['vitest.config.ts', 'vitest.e2e.config.ts'],
      },
    },
    'packages/desktop': {
      entry: ['src/main.ts!', 'src/preload.ts!'],
    },
    'packages/server': {
      includeEntryExports: true,
      entry: ['src/media/inspect-worker.ts!', 'src/media/index-worker.ts!', 'test/fixtures/*.mjs'],
    },
    'packages/core': {
      includeEntryExports: true,
    },
    'packages/builtin-skin': {
      entry: ['src/generate.ts!'],
      includeEntryExports: true,
    },
  },
};

export default config;
